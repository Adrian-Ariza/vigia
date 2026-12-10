"""Susceptibility on a regular grid of square cells over a demo area.

Usage: vigia-build-area-grid --name pamplona --bbox MIN_LON MIN_LAT MAX_LON MAX_LAT
"""

import argparse
import json
from pathlib import Path

import numpy as np
import xgboost as xgb
from shapely.geometry import Polygon, box

from vigia.config import PROCESSED_DIR, RAW_DIR
from vigia.geo import to_metric, to_wgs84
from vigia.models.susceptibility import level
from vigia.sources.copernicus_dem import download_tile, tiles_for_bbox
from vigia.sources.http import make_session
from vigia.terrain_features import FEATURES, sample_features

CELL_SIZE_M = 100.0
SUBSAMPLES_PER_SIDE = 3


def grid_cells(bbox: tuple[float, float, float, float], cell_size_m: float) -> list[Polygon]:
    metric = to_metric(box(*bbox))
    min_x, min_y, max_x, max_y = metric.bounds
    cells = []
    for y in np.arange(min_y, max_y, cell_size_m):
        for x in np.arange(min_x, max_x, cell_size_m):
            cell = to_wgs84(box(x, y, x + cell_size_m, y + cell_size_m))
            assert isinstance(cell, Polygon)
            cells.append(cell)
    return cells


def subsample_points(cell: Polygon, per_side: int) -> list[tuple[float, float]]:
    min_lon, min_lat, max_lon, max_lat = cell.bounds
    offsets = (np.arange(per_side) + 0.5) / per_side
    return [
        (min_lon + fx * (max_lon - min_lon), min_lat + fy * (max_lat - min_lat))
        for fy in offsets
        for fx in offsets
    ]


def build_area_grid(name: str, bbox: tuple[float, float, float, float], data_dir: Path) -> Path:
    model_dir = data_dir / "models"
    model = xgb.XGBClassifier()
    model.load_model(model_dir / "susceptibility_xgb.json")
    thresholds = json.loads((model_dir / "susceptibility_report.json").read_text())[
        "level_thresholds"
    ]

    session = make_session()
    tiles = [download_tile(session, t, data_dir / "raw" / "dem") for t in tiles_for_bbox(bbox)]
    cells = grid_cells(bbox, CELL_SIZE_M)
    points = [p for cell in cells for p in subsample_points(cell, SUBSAMPLES_PER_SIDE)]
    table = sample_features(tiles, [p[0] for p in points], [p[1] for p in points])
    if table[list(FEATURES)].isna().any().any():
        raise ValueError("Some grid points have no DEM value")

    per_cell = SUBSAMPLES_PER_SIDE**2
    probability = model.predict_proba(table[list(FEATURES)].to_numpy())[:, 1]
    cell_probability = probability.reshape(len(cells), per_cell).mean(axis=1)
    means = {
        name: table[name].to_numpy().reshape(len(cells), per_cell).mean(axis=1) for name in FEATURES
    }
    levels = level(cell_probability, thresholds)

    features = [
        {
            "type": "Feature",
            "geometry": cell.__geo_interface__,
            "properties": {
                "cell_id": f"{name}-{index:05d}",
                "susceptibility": round(float(cell_probability[index]), 4),
                "susceptibility_level": str(levels[index]),
                **{f: round(float(means[f][index]), 3) for f in FEATURES},
            },
        }
        for index, cell in enumerate(cells)
    ]
    out_path = data_dir / "processed" / f"{name}_grid.geojson"
    out_path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--name", required=True)
    parser.add_argument("--bbox", type=float, nargs=4, required=True)
    args = parser.parse_args()
    if not RAW_DIR.exists() or not PROCESSED_DIR.exists():
        raise SystemExit("Run vigia-build-dataset first")
    bbox = (args.bbox[0], args.bbox[1], args.bbox[2], args.bbox[3])
    print(build_area_grid(args.name, bbox, PROCESSED_DIR.parent))


if __name__ == "__main__":
    main()
