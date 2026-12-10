from typing import Any

import requests
from shapely.geometry import LineString

from vigia.sources.http import DEFAULT_TIMEOUT_S

OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving/{o_lon},{o_lat};{d_lon},{d_lat}"


class RouteError(RuntimeError):
    pass


def fetch_route(
    session: requests.Session,
    origin: tuple[float, float],
    destination: tuple[float, float],
) -> dict[str, Any]:
    url = OSRM_ROUTE_URL.format(
        o_lon=origin[0], o_lat=origin[1], d_lon=destination[0], d_lat=destination[1]
    )
    response = session.get(
        url,
        params={"overview": "full", "geometries": "geojson", "steps": "true"},
        timeout=DEFAULT_TIMEOUT_S,
    )
    response.raise_for_status()
    payload: dict[str, Any] = response.json()
    return payload


def route_geometry(payload: dict[str, Any]) -> LineString:
    if payload.get("code") != "Ok" or not payload.get("routes"):
        raise RouteError(f"OSRM returned no route: {payload.get('code')}")
    coordinates = payload["routes"][0]["geometry"]["coordinates"]
    if len(coordinates) < 2:
        raise RouteError("OSRM route has fewer than two points")
    return LineString(coordinates)
