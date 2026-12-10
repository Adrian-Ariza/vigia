from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import numpy.typing as npt
import rasterio
from rasterio.features import geometry_mask
from rasterio.merge import merge
from rasterio.transform import Affine

from vigia.geo import to_wgs84
from vigia.pipeline.segments import Segment

METRES_PER_DEGREE_LAT = 110_574.0
METRES_PER_DEGREE_LON_EQUATOR = 111_320.0

FloatArray = npt.NDArray[np.float64]


@dataclass(frozen=True)
class TerrainStats:
    slope_mean_deg: float
    slope_p90_deg: float
    elevation_mean_m: float
    elevation_range_m: float


def slope_degrees(
    elevation: FloatArray, res_lon_deg: float, res_lat_deg: float, row_lats: FloatArray
) -> FloatArray:
    """Slope in degrees for a DEM in geographic coordinates.

    The east-west pixel size shrinks with latitude, so it is computed per row.
    """
    dy = abs(res_lat_deg) * METRES_PER_DEGREE_LAT
    dx = abs(res_lon_deg) * METRES_PER_DEGREE_LON_EQUATOR * np.cos(np.radians(row_lats))
    dz_dy = np.gradient(elevation, dy, axis=0)
    dz_dx = np.gradient(elevation, axis=1) / dx[:, np.newaxis]
    slope: FloatArray = np.degrees(np.arctan(np.hypot(dz_dx, dz_dy)))
    return slope


def _read_dem(
    paths: Sequence[Path], bbox: tuple[float, float, float, float]
) -> tuple[FloatArray, Affine]:
    sources = [rasterio.open(path) for path in paths]
    try:
        mosaic, transform = merge(sources, bounds=bbox)
        nodata = sources[0].nodata
    finally:
        for source in sources:
            source.close()
    elevation = mosaic[0].astype(np.float64)
    if nodata is not None:
        elevation[elevation == nodata] = np.nan
    return elevation, transform


def segment_terrain(
    segments: Sequence[Segment], dem_paths: Sequence[Path], buffer_m: float
) -> dict[str, TerrainStats]:
    margin_deg = 0.01
    lons = [c[0] for s in segments for c in s.geometry.coords]
    lats = [c[1] for s in segments for c in s.geometry.coords]
    bbox = (
        min(lons) - margin_deg,
        min(lats) - margin_deg,
        max(lons) + margin_deg,
        max(lats) + margin_deg,
    )

    elevation, transform = _read_dem(dem_paths, bbox)
    rows = np.arange(elevation.shape[0])
    row_lats = transform.f + (rows + 0.5) * transform.e
    slope = slope_degrees(elevation, transform.a, transform.e, row_lats)

    stats: dict[str, TerrainStats] = {}
    for segment in segments:
        area = to_wgs84(segment.metric_geometry.buffer(buffer_m))
        inside = ~geometry_mask([area], out_shape=elevation.shape, transform=transform)
        segment_slope = slope[inside & np.isfinite(slope)]
        segment_elevation = elevation[inside & np.isfinite(elevation)]
        if segment_slope.size == 0 or segment_elevation.size == 0:
            raise ValueError(f"No DEM pixels found for {segment.segment_id}")
        stats[segment.segment_id] = TerrainStats(
            slope_mean_deg=round(float(segment_slope.mean()), 2),
            slope_p90_deg=round(float(np.percentile(segment_slope, 90)), 2),
            elevation_mean_m=round(float(segment_elevation.mean()), 1),
            elevation_range_m=round(float(segment_elevation.max() - segment_elevation.min()), 1),
        )
    return stats
