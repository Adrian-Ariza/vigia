"""Rainfall trigger: how likely a landslide report is in the next 72 hours, given rainfall.

One row per municipality and day. The label is 1 when DesInventar records a landslide in
that municipality on the day or the two days after. Rainfall features combine the 3-day
window itself (a forecast in operation) with the observed rainfall before it.

Splits are by time: train 1981-2005, validation 2006-2009, test 2010-2017.

Usage: vigia-train-trigger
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
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler

from vigia.config import LANDSLIDE_EVENT, PROCESSED_DIR, RAW_DIR
from vigia.models.evaluation import precision_recall_at, score

log = logging.getLogger("vigia.trigger")

SEED = 42
WINDOW_DAYS = 3
ANTECEDENT_WINDOWS = (3, 7, 15, 30)
FEATURES = (
    "rain_window_mm",
    "rain_window_max_mm",
    "rain_prev_3d_mm",
    "rain_prev_7d_mm",
    "rain_prev_15d_mm",
    "rain_prev_30d_mm",
    "month_sin",
    "month_cos",
)
TRAIN_END = pd.Timestamp("2005-12-31")
VALID_END = pd.Timestamp("2009-12-31")
PERIOD = (pd.Timestamp("1981-01-01"), pd.Timestamp("2017-12-31"))
MEDIUM_QUANTILE = 0.90
HIGH_QUANTILE = 0.97

XGB_PARAMS: dict[str, Any] = {
    "n_estimators": 600,
    "max_depth": 3,
    "learning_rate": 0.03,
    "subsample": 0.8,
    "colsample_bytree": 0.8,
    "min_child_weight": 10,
    "eval_metric": "aucpr",
    "early_stopping_rounds": 50,
    "random_state": SEED,
}


def rain_features(daily: pd.DataFrame) -> pd.DataFrame:
    """Features for one rainfall series with columns `date` and `precipitation_mm`.

    For day d the window is d..d+2; antecedent sums use only days before d.
    """
    series = daily.sort_values("date").set_index("date")["precipitation_mm"].asfreq("D")
    window = series[::-1].rolling(WINDOW_DAYS, min_periods=WINDOW_DAYS)
    frame = pd.DataFrame(index=series.index)
    frame["rain_window_mm"] = window.sum()[::-1]
    frame["rain_window_max_mm"] = window.max()[::-1]
    previous = series.shift(1)
    for days in ANTECEDENT_WINDOWS:
        frame[f"rain_prev_{days}d_mm"] = previous.rolling(days, min_periods=days).sum()
    month = pd.DatetimeIndex(frame.index).month
    frame["month_sin"] = np.sin(2 * np.pi * month / 12)
    frame["month_cos"] = np.cos(2 * np.pi * month / 12)
    return frame.reset_index()


def event_labels(dates: pd.Series, event_dates: pd.Series) -> npt.NDArray[np.int_]:
    """1 when any event falls on the day or within the next WINDOW_DAYS - 1 days."""
    events = set(pd.to_datetime(event_dates).dt.normalize())
    offsets = [pd.Timedelta(days=k) for k in range(WINDOW_DAYS)]
    return np.array(
        [int(any(d + o in events for o in offsets)) for d in pd.to_datetime(dates)], dtype=int
    )


def load_rainfall(raw_dir: Path, processed_dir: Path) -> pd.DataFrame:
    frames = [
        pd.read_csv(p, parse_dates=["date"])
        for p in sorted((raw_dir / "rainfall").glob("mun_*.csv"))
    ]
    corridor = processed_dir / "rainfall_daily.csv"
    if corridor.exists():
        frame = pd.read_csv(corridor, parse_dates=["date"])
        frames.append(frame[frame["point_id"].str.startswith("mun_")])
    rainfall = pd.concat(frames, ignore_index=True)
    rainfall = rainfall.drop_duplicates(subset=["point_id", "date"])
    rainfall["municipality_code"] = rainfall["point_id"].str.removeprefix("mun_")
    return rainfall[["municipality_code", "date", "precipitation_mm"]]


def build_table(rainfall: pd.DataFrame, events: pd.DataFrame) -> pd.DataFrame:
    tables = []
    for code, daily in rainfall.groupby("municipality_code"):
        features = rain_features(daily)
        features = features[features["date"].between(*PERIOD)]
        municipality_events = events.loc[events["municipality_code"] == code, "date"]
        features["label"] = event_labels(features["date"], municipality_events)
        features["municipality_code"] = code
        tables.append(features)
    return pd.concat(tables, ignore_index=True).dropna(subset=list(FEATURES))


def _logistic() -> Any:
    log_rain = FunctionTransformer(np.log1p)
    return make_pipeline(
        log_rain, StandardScaler(), LogisticRegression(class_weight="balanced", max_iter=2000)
    )


def _positive_rain_features(X: npt.NDArray[np.float64]) -> npt.NDArray[np.float64]:
    # month_sin/cos can be negative; shift them so log1p is defined for every column
    shifted = X.copy()
    shifted[:, -2:] = shifted[:, -2:] + 1.0
    return shifted


def train_and_evaluate(table: pd.DataFrame) -> tuple[xgb.XGBClassifier, dict[str, Any]]:
    train = table[table["date"] <= TRAIN_END]
    valid = table[(table["date"] > TRAIN_END) & (table["date"] <= VALID_END)]
    test = table[table["date"] > VALID_END]
    cols = list(FEATURES)

    def xy(part: pd.DataFrame) -> tuple[npt.NDArray[np.float64], npt.NDArray[np.int_]]:
        return part[cols].to_numpy(dtype=float), part["label"].to_numpy()

    X_train, y_train = xy(train)
    X_valid, y_valid = xy(valid)
    X_test, y_test = xy(test)
    weight = float((y_train == 0).sum() / max((y_train == 1).sum(), 1))

    model = xgb.XGBClassifier(**XGB_PARAMS, scale_pos_weight=weight)
    model.fit(X_train, y_train, eval_set=[(X_valid, y_valid)], verbose=False)
    logistic = _logistic().fit(_positive_rain_features(X_train), y_train)

    window_index = cols.index("rain_window_mm")
    predictions = {
        "baseline_rain_window": (X_valid[:, window_index], X_test[:, window_index]),
        "logistic": (
            logistic.predict_proba(_positive_rain_features(X_valid))[:, 1],
            logistic.predict_proba(_positive_rain_features(X_test))[:, 1],
        ),
        "xgboost": (model.predict_proba(X_valid)[:, 1], model.predict_proba(X_test)[:, 1]),
    }

    results: dict[str, Any] = {}
    for name, (valid_pred, test_pred) in predictions.items():
        medium = float(np.quantile(valid_pred, MEDIUM_QUANTILE))
        high = float(np.quantile(valid_pred, HIGH_QUANTILE))
        results[name] = {
            "validation": score(y_valid, valid_pred).__dict__,
            "test": score(y_test, test_pred).__dict__,
            "test_at_medium_or_above": precision_recall_at(y_test, test_pred, medium),
            "test_at_high": precision_recall_at(y_test, test_pred, high),
        }

    valid_prob = predictions["xgboost"][0]
    report = {
        "rows": {"train": len(train), "validation": len(valid), "test": len(test)},
        "positive_rows": {
            "train": int(y_train.sum()),
            "validation": int(y_valid.sum()),
            "test": int(y_test.sum()),
        },
        "municipalities": int(table["municipality_code"].nunique()),
        "features": cols,
        "best_iteration": int(model.best_iteration),
        "models": results,
        "level_thresholds": {
            "medium": float(np.quantile(valid_prob, MEDIUM_QUANTILE)),
            "high": float(np.quantile(valid_prob, HIGH_QUANTILE)),
        },
        "level_definition": (
            f"medio >= quantile {MEDIUM_QUANTILE}, alto >= quantile {HIGH_QUANTILE} "
            "of XGBoost probability over validation days (2006-2009)"
        ),
    }
    return model, report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR)
    parser.add_argument("--out-dir", type=Path, default=PROCESSED_DIR)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    records = pd.read_csv(
        args.out_dir / "desinventar_norte_de_santander.csv",
        dtype={"municipality_code": str},
        parse_dates=["date"],
    )
    events = records[(records["event"] == LANDSLIDE_EVENT) & records["date"].notna()]
    table = build_table(load_rainfall(args.raw_dir, args.out_dir), events)
    model, report = train_and_evaluate(table)

    model_dir = args.out_dir.parent / "models"
    model_dir.mkdir(parents=True, exist_ok=True)
    model.save_model(model_dir / "trigger_xgb.json")
    (model_dir / "trigger_report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
