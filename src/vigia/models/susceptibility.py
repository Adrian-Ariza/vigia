"""Spatial susceptibility: where landslides happen, from terrain and the SGC inventory.

Positives are SGC inventory points inside Norte de Santander. Negatives are random points
inside the department, at least `NEGATIVE_MIN_DISTANCE_M` from any positive. Validation
holds out whole spatial blocks so the model is scored on terrain it never saw.

Usage: vigia-train-susceptibility
"""

import argparse
import json
import logging
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import pandas as pd
import xgboost as xgb
from shapely import prepare
from shapely.geometry import Point
from shapely.ops import unary_union
from shapely.strtree import STRtree
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from vigia.config import NORTE_DE_SANTANDER_CODE, PROCESSED_DIR, RAW_DIR
from vigia.geo import to_metric
from vigia.models.evaluation import Scores, score, summarize
from vigia.sources import sgc_inventory
from vigia.sources.copernicus_dem import download_tile, tiles_for_bbox
from vigia.sources.http import make_session
from vigia.sources.municipalities import load_municipalities
from vigia.terrain_features import FEATURES, sample_features

log = logging.getLogger("vigia.susceptibility")

SEED = 42
NEGATIVES_PER_POSITIVE = 10
NEGATIVE_MIN_DISTANCE_M = 500.0
BLOCK_DEG = 0.25
FOLDS = 5
MEDIUM_PERCENTILE = 70
HIGH_PERCENTILE = 90

XGB_PARAMS: dict[str, Any] = {
    "n_estimators": 300,
    "max_depth": 4,
    "learning_rate": 0.05,
    "subsample": 0.8,
    "colsample_bytree": 0.8,
    "min_child_weight": 5,
    "eval_metric": "aucpr",
    "random_state": SEED,
}


def _sample_negatives(
    region: Any, positives: list[Point], count: int, rng: np.random.Generator
) -> list[Point]:
    prepare(region)
    metric_positives = [to_metric(p) for p in positives]
    tree = STRtree(metric_positives)
    min_lon, min_lat, max_lon, max_lat = region.bounds
    negatives: list[Point] = []
    while len(negatives) < count:
        lon = rng.uniform(min_lon, max_lon, size=count)
        lat = rng.uniform(min_lat, max_lat, size=count)
        for x, y in zip(lon, lat, strict=True):
            candidate = Point(x, y)
            if not region.contains(candidate):
                continue
            near = tree.query(
                to_metric(candidate), predicate="dwithin", distance=NEGATIVE_MIN_DISTANCE_M
            )
            if len(near) == 0:
                negatives.append(candidate)
                if len(negatives) == count:
                    break
    return negatives


def build_training_table(raw_dir: Path) -> tuple[pd.DataFrame, list[Path]]:
    session = make_session()
    municipalities = load_municipalities(
        raw_dir / "desinventar" / "admin01", NORTE_DE_SANTANDER_CODE
    )
    region = unary_union([m.geometry for m in municipalities])
    bbox = tuple(round(v, 4) for v in region.bounds)
    assert len(bbox) == 4

    inventory = sgc_inventory.parse_inventory(sgc_inventory.fetch_inventory(session, bbox))
    prepare(region)
    positives = [Point(p.lon, p.lat) for p in inventory if region.contains(Point(p.lon, p.lat))]
    rng = np.random.default_rng(SEED)
    negatives = _sample_negatives(region, positives, NEGATIVES_PER_POSITIVE * len(positives), rng)
    log.info("%d positives, %d negatives", len(positives), len(negatives))

    tiles = [download_tile(session, name, raw_dir / "dem") for name in tiles_for_bbox(bbox)]
    points = positives + negatives
    table = sample_features(tiles, [p.x for p in points], [p.y for p in points])
    table["lon"] = [p.x for p in points]
    table["lat"] = [p.y for p in points]
    table["label"] = [1] * len(positives) + [0] * len(negatives)
    table["block"] = (
        np.floor(table["lon"] / BLOCK_DEG).astype(int).astype(str)
        + "_"
        + np.floor(table["lat"] / BLOCK_DEG).astype(int).astype(str)
    )
    dropped = int(table[list(FEATURES)].isna().any(axis=1).sum())
    if dropped:
        log.warning("Dropping %d points without DEM values", dropped)
    return table.dropna(subset=list(FEATURES)).reset_index(drop=True), tiles


def _xgb(positive_weight: float) -> xgb.XGBClassifier:
    return xgb.XGBClassifier(**XGB_PARAMS, scale_pos_weight=positive_weight)


def _logistic() -> Any:
    return make_pipeline(
        StandardScaler(), LogisticRegression(class_weight="balanced", max_iter=1000)
    )


def cross_validate(table: pd.DataFrame) -> dict[str, dict[str, float]]:
    X = table[list(FEATURES)].to_numpy()
    y = table["label"].to_numpy()
    groups = table["block"].to_numpy()
    results: dict[str, list[Scores]] = {"baseline_slope": [], "logistic": [], "xgboost": []}
    for train, test in GroupKFold(n_splits=FOLDS).split(X, y, groups):
        weight = float((y[train] == 0).sum() / max((y[train] == 1).sum(), 1))
        slope_index = FEATURES.index("slope_deg")
        results["baseline_slope"].append(score(y[test], X[test, slope_index]))
        logistic = _logistic().fit(X[train], y[train])
        results["logistic"].append(score(y[test], logistic.predict_proba(X[test])[:, 1]))
        model = _xgb(weight).fit(X[train], y[train])
        results["xgboost"].append(score(y[test], model.predict_proba(X[test])[:, 1]))
    return {name: summarize(folds) for name, folds in results.items()}


def train_final(table: pd.DataFrame) -> tuple[xgb.XGBClassifier, dict[str, float]]:
    X = table[list(FEATURES)].to_numpy()
    y = table["label"].to_numpy()
    model = _xgb(float((y == 0).sum() / (y == 1).sum())).fit(X, y)
    background = model.predict_proba(X[y == 0])[:, 1]
    thresholds = {
        "medium": float(np.percentile(background, MEDIUM_PERCENTILE)),
        "high": float(np.percentile(background, HIGH_PERCENTILE)),
    }
    return model, thresholds


def level(probability: npt.ArrayLike, thresholds: dict[str, float]) -> npt.NDArray[np.str_]:
    p = np.asarray(probability, dtype=float)
    return np.where(
        p >= thresholds["high"], "alto", np.where(p >= thresholds["medium"], "medio", "bajo")
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR)
    parser.add_argument("--out-dir", type=Path, default=PROCESSED_DIR)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    table, _ = build_training_table(args.raw_dir)
    table.to_csv(args.out_dir / "susceptibility_training.csv", index=False)
    cv = cross_validate(table)
    model, thresholds = train_final(table)
    model_dir = args.out_dir.parent / "models"
    model_dir.mkdir(parents=True, exist_ok=True)
    model.save_model(model_dir / "susceptibility_xgb.json")

    report = {
        "positives": int(table["label"].sum()),
        "negatives": int((table["label"] == 0).sum()),
        "spatial_blocks": int(table["block"].nunique()),
        "block_size_deg": BLOCK_DEG,
        "folds": FOLDS,
        "features": list(FEATURES),
        "cross_validation": cv,
        "level_thresholds": thresholds,
        "level_definition": (
            f"medio >= percentile {MEDIUM_PERCENTILE}, alto >= percentile {HIGH_PERCENTILE} "
            "of predicted probability over background (negative) points"
        ),
    }
    (model_dir / "susceptibility_report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
