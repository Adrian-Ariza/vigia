"""Build the stage 1 dataset for one road corridor.

Usage: vigia-build-dataset [--rain-start YYYY-MM-DD] [--rain-end YYYY-MM-DD] [--skip-rainfall]
"""

import argparse
import datetime as dt
import json
import logging
from collections import Counter
from dataclasses import asdict
from pathlib import Path
from typing import Any

import pandas as pd

from vigia.config import (
    EVENT_BUFFER_M,
    LANDSLIDE_EVENT,
    NORTE_DE_SANTANDER_CODE,
    PAMPLONA_CUCUTA,
    PROCESSED_DIR,
    RAW_DIR,
    SEGMENT_LENGTH_M,
    TERRAIN_BUFFER_M,
    Corridor,
)
from vigia.pipeline.rainfall import fetch_rainfall
from vigia.pipeline.segments import Segment, build_segments
from vigia.pipeline.spatial_join import assign_municipality, count_points_near
from vigia.pipeline.terrain import segment_terrain
from vigia.sources import copernicus_dem, desinventar, osrm, sgc_inventory
from vigia.sources.http import make_session
from vigia.sources.municipalities import Municipality, load_municipalities

log = logging.getLogger("vigia.build")

RAIN_CELL_DEG = 0.1


def _bbox(segments: list[Segment], margin_deg: float) -> tuple[float, float, float, float]:
    lons = [c[0] for s in segments for c in s.geometry.coords]
    lats = [c[1] for s in segments for c in s.geometry.coords]
    return (
        round(min(lons) - margin_deg, 4),
        round(min(lats) - margin_deg, 4),
        round(max(lons) + margin_deg, 4),
        round(max(lats) + margin_deg, 4),
    )


def _rain_cell(lat: float, lon: float) -> tuple[str, float, float]:
    cell_lat = round(round(lat / RAIN_CELL_DEG) * RAIN_CELL_DEG, 2)
    cell_lon = round(round(lon / RAIN_CELL_DEG) * RAIN_CELL_DEG, 2)
    return f"cell_{cell_lat}_{cell_lon}", cell_lat, cell_lon


def _write_json(path: Path, payload: Any) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def build(
    corridor: Corridor,
    raw_dir: Path,
    out_dir: Path,
    rain_start: dt.date,
    rain_end: dt.date,
    skip_rainfall: bool,
) -> dict[str, Any]:
    session = make_session()
    out_dir.mkdir(parents=True, exist_ok=True)
    raw_dir.mkdir(parents=True, exist_ok=True)

    route_payload = osrm.fetch_route(session, corridor.origin, corridor.destination)
    _write_json(raw_dir / "osrm_route.json", route_payload)
    segments = build_segments(osrm.route_geometry(route_payload), SEGMENT_LENGTH_M)
    log.info("Built %d segments", len(segments))

    bbox = _bbox(segments, margin_deg=0.02)
    dem_paths = [
        copernicus_dem.download_tile(session, name, raw_dir / "dem")
        for name in copernicus_dem.tiles_for_bbox(bbox)
    ]
    terrain = segment_terrain(segments, dem_paths, TERRAIN_BUFFER_M)

    inventory = sgc_inventory.parse_inventory(sgc_inventory.fetch_inventory(session, bbox))
    sgc_counts = count_points_near(segments, [(p.lon, p.lat) for p in inventory], EVENT_BUFFER_M)

    xml_path = desinventar.download_export(session, raw_dir / "desinventar")
    municipalities = load_municipalities(xml_path.parent / "admin01", NORTE_DE_SANTANDER_CODE)
    segment_municipality = assign_municipality(segments, municipalities)
    records = list(desinventar.iter_records(xml_path, NORTE_DE_SANTANDER_CODE))

    features = []
    rain_points: dict[str, tuple[float, float]] = {}
    for segment in segments:
        municipality = segment_municipality[segment.segment_id]
        mid = segment.geometry.interpolate(0.5, normalized=True)
        cell_id, cell_lat, cell_lon = _rain_cell(mid.y, mid.x)
        rain_points[cell_id] = (cell_lat, cell_lon)
        features.append(
            {
                "type": "Feature",
                "geometry": segment.geometry.__geo_interface__,
                "properties": {
                    "segment_id": segment.segment_id,
                    "start_km": segment.start_km,
                    "end_km": segment.end_km,
                    "length_m": round(segment.length_m, 1),
                    "municipality_code": municipality.code if municipality else None,
                    "municipality": municipality.name if municipality else None,
                    "rain_cell": cell_id,
                    "sgc_events_within_m": EVENT_BUFFER_M,
                    "sgc_events": sgc_counts[segment.segment_id],
                    **asdict(terrain[segment.segment_id]),
                },
            }
        )
    _write_json(out_dir / "segments.geojson", {"type": "FeatureCollection", "features": features})

    _write_json(
        out_dir / "sgc_inventory.geojson",
        {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [p.lon, p.lat]},
                    "properties": {
                        "source_id": p.source_id,
                        "movement_type": p.movement_type,
                        "subtype": p.subtype,
                    },
                }
                for p in inventory
            ],
        },
    )

    corridor_codes = sorted({m.code for m in segment_municipality.values() if m is not None})
    corridor_municipalities: list[Municipality] = [
        m for m in municipalities if m.code in corridor_codes
    ]
    records_frame = pd.DataFrame([asdict(r) for r in records])
    records_frame["on_corridor"] = records_frame["municipality_code"].isin(corridor_codes)
    records_frame.to_csv(out_dir / "desinventar_norte_de_santander.csv", index=False)

    for municipality in corridor_municipalities:
        point = municipality.geometry.representative_point()
        rain_points[f"mun_{municipality.code}"] = (round(point.y, 4), round(point.x, 4))

    rainfall_rows: int | None = None
    if not skip_rainfall:
        rainfall = fetch_rainfall(session, rain_points, rain_start, rain_end, raw_dir / "rainfall")
        rainfall.to_csv(out_dir / "rainfall_daily.csv", index=False)
        rainfall_rows = len(rainfall)
    _write_json(
        out_dir / "rain_points.json",
        {k: {"lat": v[0], "lon": v[1]} for k, v in sorted(rain_points.items())},
    )

    landslides = records_frame[records_frame["event"] == LANDSLIDE_EVENT]
    corridor_landslides = landslides[landslides["on_corridor"]]
    dated = corridor_landslides[corridor_landslides["date"].notna()]
    report = {
        "generated_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "corridor": corridor.name,
        "route_km": round(sum(s.length_m for s in segments) / 1000, 2),
        "segments": len(segments),
        "segments_without_municipality": sum(v is None for v in segment_municipality.values()),
        "corridor_municipalities": {m.code: m.name for m in corridor_municipalities},
        "sgc_inventory_points_in_bbox": len(inventory),
        "sgc_inventory_types": dict(Counter(p.movement_type for p in inventory)),
        "segments_with_sgc_events": sum(1 for c in sgc_counts.values() if c > 0),
        "desinventar_records_department": len(records_frame),
        "desinventar_landslides_department": len(landslides),
        "desinventar_landslides_corridor": len(corridor_landslides),
        "desinventar_landslides_corridor_dated": len(dated),
        "desinventar_corridor_date_range": [
            str(dated["date"].min()) if len(dated) else None,
            str(dated["date"].max()) if len(dated) else None,
        ],
        "desinventar_corridor_landslides_by_municipality": (
            corridor_landslides["municipality"].value_counts().to_dict()
        ),
        "rain_points": len(rain_points),
        "rainfall_skipped": skip_rainfall,
        "rainfall_rows": rainfall_rows,
        "rainfall_period": [rain_start.isoformat(), rain_end.isoformat()],
    }
    _write_json(out_dir / "dataset_report.json", report)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rain-start", type=dt.date.fromisoformat, default=dt.date(1980, 1, 1))
    parser.add_argument("--rain-end", type=dt.date.fromisoformat, default=dt.date(2025, 11, 30))
    parser.add_argument("--skip-rainfall", action="store_true")
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR)
    parser.add_argument("--out-dir", type=Path, default=PROCESSED_DIR)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    report = build(
        PAMPLONA_CUCUTA,
        args.raw_dir,
        args.out_dir,
        args.rain_start,
        args.rain_end,
        args.skip_rainfall,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
