"""Demo neighbourhoods (barrios) and their grid cells.

Hotspots are clusters of high-susceptibility cells near the town centre. Each hotspot is
assigned to the barrio whose reference point (a school named after the barrio, or the OSM
neighbourhood node) is nearest to the hotspot centroid, within `MAX_SEED_DISTANCE_M`;
hotspots far from every reference point are left out. Barrio outlines are therefore
approximate: they cover the risky slopes, not the official boundary.

Usage: vigia-build-demo-area
"""

import argparse
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import xgboost as xgb
from scipy.ndimage import binary_dilation, label
from shapely.geometry import Point, mapping, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from vigia.config import DATA_DIR
from vigia.geo import to_metric
from vigia.terrain_features import FEATURES

TOWN_CENTRE = (-72.6479, 7.3757)
HOTSPOT_RADIUS_M = 1300.0
MIN_HOTSPOT_CELLS = 3
MAX_SEED_DISTANCE_M = 400.0
TOP_FACTORS = 3
CONTEXT_BUFFER_M = 150.0  # also show neighbouring cells, so the map has contrast


@dataclass(frozen=True)
class Barrio:
    barrio_id: str
    name: str
    seed: tuple[float, float]  # (lon, lat)
    seed_source: str
    evidence: str


BARRIOS = (
    Barrio(
        "santa-marta",
        "Santa Marta",
        (-72.65213, 7.3808),
        "Escuela Urbano Santa Marta (OpenStreetMap)",
        "PBOT de Pamplona: remoción en masa alta. Tesis UIS: deslizamientos activos.",
    ),
    Barrio(
        "el-progreso",
        "El Progreso",
        (-72.64281, 7.3705),
        "Nodo Barrio El Progreso (OpenStreetMap)",
        "Tesis UIS: evidencia de deslizamientos anteriores en sus laderas.",
    ),
    Barrio(
        "brighton",
        "Brighton",
        (-72.65387, 7.37897),
        "Centro Educativo Bethlemitas Brighton (OpenStreetMap)",
        "Ladera occidental con susceptibilidad alta según el modelo.",
    ),
    Barrio(
        "santa-cruz",
        "Santa Cruz",
        (-72.65335, 7.37529),
        "Escuela Urbano Santa Cruz (OpenStreetMap)",
        "Ladera occidental con susceptibilidad alta según el modelo.",
    ),
)

FEATURE_LABELS = {
    "elevation_m": "altitud",
    "slope_deg": "pendiente",
    "relief_m": "relieve local",
    "curvature": "forma de la ladera",
    "aspect_sin": "orientación de la ladera",
    "aspect_cos": "orientación de la ladera",
}


def _grid_shape(cells: list[BaseGeometry]) -> tuple[int, int]:
    first_row_y = round(to_metric(cells[0].centroid).y)
    columns = sum(1 for c in cells if abs(round(to_metric(c.centroid).y) - first_row_y) < 1)
    if len(cells) % columns:
        raise ValueError("Grid cells are not a full rectangle")
    return len(cells) // columns, columns


def hotspots(grid: dict[str, Any]) -> list[BaseGeometry]:
    cells = [shape(f["geometry"]) for f in grid["features"]]
    rows, columns = _grid_shape(cells)
    levels = np.array([f["properties"]["susceptibility_level"] for f in grid["features"]])
    levels = levels.reshape(rows, columns)
    centre = to_metric(Point(*TOWN_CENTRE))
    distance = np.array([to_metric(c.centroid).distance(centre) for c in cells]).reshape(
        rows, columns
    )

    high = (levels == "alto") & (distance < HOTSPOT_RADIUS_M)
    medium_or_high = (levels == "alto") | (levels == "medio")
    labelled, count = label(high)
    polygons = []
    for k in range(1, count + 1):
        core = labelled == k
        if core.sum() < MIN_HOTSPOT_CELLS:
            continue
        grown = binary_dilation(core) & medium_or_high
        polygons.append(unary_union([cells[i] for i in np.flatnonzero(grown.ravel())]))
    return polygons


def assign_hotspots(polygons: list[BaseGeometry]) -> dict[str, BaseGeometry]:
    assigned: dict[str, list[BaseGeometry]] = {b.barrio_id: [] for b in BARRIOS}
    for polygon in polygons:
        centroid = to_metric(polygon.centroid)
        distances = {b.barrio_id: centroid.distance(to_metric(Point(*b.seed))) for b in BARRIOS}
        nearest = min(distances, key=lambda k: distances[k])
        if distances[nearest] <= MAX_SEED_DISTANCE_M:
            assigned[nearest].append(polygon)
    missing = [k for k, v in assigned.items() if not v]
    if missing:
        raise ValueError(f"No hotspot found near barrios: {missing}")
    return {k: unary_union(v) for k, v in assigned.items()}


def top_factors(contributions: np.ndarray, values: dict[str, float]) -> list[dict[str, Any]]:
    """Largest positive SHAP contributions, merging the two aspect components."""
    merged: dict[str, float] = {}
    for name, contribution in zip(FEATURES, contributions, strict=True):
        merged[FEATURE_LABELS[name]] = merged.get(FEATURE_LABELS[name], 0.0) + float(contribution)
    raw = {
        "pendiente": f"{values['slope_deg']:.0f}°",
        "relieve local": f"{values['relief_m']:.0f} m",
        "altitud": f"{values['elevation_m']:.0f} m",
        "forma de la ladera": "cóncava" if values["curvature"] > 0 else "convexa",
        "orientación de la ladera": "",
    }
    ranked = sorted(merged.items(), key=lambda item: item[1], reverse=True)[:TOP_FACTORS]
    return [
        {"factor": name, "value": raw[name], "contribution": round(value, 3)}
        for name, value in ranked
    ]


def build_demo_area(data_dir: Path) -> dict[str, Any]:
    grid = json.loads((data_dir / "processed" / "pamplona_grid.geojson").read_text())
    barrio_shapes = assign_hotspots(hotspots(grid))

    model = xgb.XGBClassifier()
    model.load_model(data_dir / "models" / "susceptibility_xgb.json")
    booster = model.get_booster()

    metric_shapes = {k: to_metric(v) for k, v in barrio_shapes.items()}
    cells_out = []
    for feature in grid["features"]:
        centroid = to_metric(shape(feature["geometry"]).centroid)
        distances = {k: s.distance(centroid) for k, s in metric_shapes.items()}
        nearest = min(distances, key=lambda k: distances[k])
        barrio_id = nearest if distances[nearest] <= CONTEXT_BUFFER_M else None
        if barrio_id is None:
            continue
        props = feature["properties"]
        values = {name: float(props[name]) for name in FEATURES}
        row = xgb.DMatrix(np.array([[values[n] for n in FEATURES]]))
        contributions = booster.predict(row, pred_contribs=True)[0][:-1]
        cells_out.append(
            {
                "type": "Feature",
                "geometry": feature["geometry"],
                "properties": {
                    "cell_id": props["cell_id"],
                    "barrio_id": barrio_id,
                    "susceptibility": props["susceptibility"],
                    "susceptibility_level": props["susceptibility_level"],
                    "slope_deg": round(values["slope_deg"], 1),
                    "elevation_m": round(values["elevation_m"]),
                    "terrain_factors": top_factors(contributions, values),
                },
            }
        )

    barrios_out = [
        {
            "type": "Feature",
            "geometry": mapping(barrio_shapes[b.barrio_id]),
            "properties": {
                "barrio_id": b.barrio_id,
                "name": b.name,
                "seed": list(b.seed),
                "seed_source": b.seed_source,
                "evidence": b.evidence,
                "cells": sum(1 for c in cells_out if c["properties"]["barrio_id"] == b.barrio_id),
            },
        }
        for b in BARRIOS
    ]

    out_dir = data_dir / "demo"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "barrios.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": barrios_out}, ensure_ascii=False)
    )
    (out_dir / "cells.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": cells_out}, ensure_ascii=False)
    )
    return {b["properties"]["name"]: b["properties"]["cells"] for b in barrios_out}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    args = parser.parse_args()
    print(json.dumps(build_demo_area(args.data_dir), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
