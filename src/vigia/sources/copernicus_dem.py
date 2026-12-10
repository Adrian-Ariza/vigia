"""Copernicus DEM GLO-30 tiles from the public AWS Open Data bucket."""

import math
from pathlib import Path

import requests

TILE_URL = "https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif"


def tile_name(lat: float, lon: float) -> str:
    """Name of the 1°x1° tile whose south-west corner contains (lat, lon)."""
    lat_floor = math.floor(lat)
    lon_floor = math.floor(lon)
    ns = "N" if lat_floor >= 0 else "S"
    ew = "E" if lon_floor >= 0 else "W"
    return f"Copernicus_DSM_COG_10_{ns}{abs(lat_floor):02d}_00_{ew}{abs(lon_floor):03d}_00_DEM"


def tiles_for_bbox(bbox: tuple[float, float, float, float]) -> list[str]:
    min_lon, min_lat, max_lon, max_lat = bbox
    names = []
    for lat in range(math.floor(min_lat), math.floor(max_lat) + 1):
        for lon in range(math.floor(min_lon), math.floor(max_lon) + 1):
            names.append(tile_name(lat, lon))
    return names


def download_tile(session: requests.Session, name: str, target_dir: Path) -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    path = target_dir / f"{name}.tif"
    if path.exists():
        return path
    with session.get(TILE_URL.format(name=name), stream=True, timeout=300) as response:
        response.raise_for_status()
        partial = path.with_suffix(".part")
        with partial.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1 << 20):
                handle.write(chunk)
        partial.rename(path)
    return path
