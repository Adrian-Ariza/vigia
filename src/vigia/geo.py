from functools import cache
from itertools import pairwise

import numpy as np
import numpy.typing as npt
import shapely
from pyproj import Transformer
from shapely.geometry import LineString
from shapely.geometry.base import BaseGeometry
from shapely.ops import substring

from vigia.config import METRIC_CRS, WGS84


@cache
def _transformer(source: str, target: str) -> Transformer:
    return Transformer.from_crs(source, target, always_xy=True)


def _reproject(geom: BaseGeometry, source: str, target: str) -> BaseGeometry:
    transformer = _transformer(source, target)

    def project(coords: npt.NDArray[np.float64]) -> npt.NDArray[np.float64]:
        x, y = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack([x, y])

    result: BaseGeometry = shapely.transform(geom, project)
    return result


def to_metric(geom: BaseGeometry, crs: str = METRIC_CRS) -> BaseGeometry:
    return _reproject(geom, WGS84, crs)


def to_wgs84(geom: BaseGeometry, crs: str = METRIC_CRS) -> BaseGeometry:
    return _reproject(geom, crs, WGS84)


def split_line(line: LineString, segment_length: float) -> list[LineString]:
    """Split a line into pieces of `segment_length`.

    A trailing piece shorter than half the target length is merged into the previous one,
    so no segment is shorter than half of `segment_length` unless the whole line is.
    """
    if segment_length <= 0:
        raise ValueError("segment_length must be positive")
    if line.length == 0:
        raise ValueError("cannot split a line of zero length")

    breaks = [float(b) for b in np.arange(0.0, line.length, segment_length)] + [line.length]
    if len(breaks) > 2 and breaks[-1] - breaks[-2] < segment_length / 2:
        del breaks[-2]
    return [substring(line, start, end) for start, end in pairwise(breaks)]
