"""Servicio Geológico Colombiano landslide inventory (ArcGIS FeatureServer).

The public layer has point locations and movement type, but no event dates.
"""

from dataclasses import dataclass
from typing import Any

import requests

from vigia.sources.http import DEFAULT_TIMEOUT_S

INVENTORY_URL = (
    "https://services1.arcgis.com/Og2nrTKe5bptW02d/arcgis/rest/services/"
    "Inventario_de_movimientos_en_masa/FeatureServer/0/query"
)
PAGE_SIZE = 1000


@dataclass(frozen=True)
class InventoryPoint:
    source_id: int
    movement_type: str
    subtype: str
    lon: float
    lat: float


def fetch_inventory(
    session: requests.Session, bbox: tuple[float, float, float, float]
) -> list[dict[str, Any]]:
    """Return raw features inside (min_lon, min_lat, max_lon, max_lat)."""
    features: list[dict[str, Any]] = []
    offset = 0
    while True:
        params: dict[str, str | int] = {
            "where": "1=1",
            "geometry": ",".join(str(v) for v in bbox),
            "geometryType": "esriGeometryEnvelope",
            "inSR": "4326",
            "outSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "ID,TIPO,SUBTIPO",
            "resultOffset": offset,
            "resultRecordCount": PAGE_SIZE,
            "f": "json",
        }
        response = session.get(INVENTORY_URL, params=params, timeout=DEFAULT_TIMEOUT_S)
        response.raise_for_status()
        payload = response.json()
        if "error" in payload:
            raise RuntimeError(f"ArcGIS error: {payload['error']}")
        page = payload.get("features", [])
        features.extend(page)
        if not payload.get("exceededTransferLimit") or not page:
            return features
        offset += len(page)


def parse_inventory(features: list[dict[str, Any]]) -> list[InventoryPoint]:
    points = []
    for feature in features:
        attributes = feature.get("attributes", {})
        geometry = feature.get("geometry") or {}
        if "x" not in geometry or "y" not in geometry:
            continue
        points.append(
            InventoryPoint(
                source_id=int(attributes["ID"]),
                movement_type=(attributes.get("TIPO") or "").strip(),
                subtype=(attributes.get("SUBTIPO") or "").strip(),
                lon=float(geometry["x"]),
                lat=float(geometry["y"]),
            )
        )
    return points
