from collections.abc import Sequence

from shapely.geometry import Point
from shapely.strtree import STRtree

from vigia.geo import to_metric
from vigia.pipeline.segments import Segment
from vigia.sources.municipalities import Municipality


def count_points_near(
    segments: Sequence[Segment], points_lonlat: Sequence[tuple[float, float]], radius_m: float
) -> dict[str, int]:
    """Number of points within `radius_m` of each segment (a point may count for two segments)."""
    metric_points = [to_metric(Point(lon, lat)) for lon, lat in points_lonlat]
    tree = STRtree(metric_points)
    counts = {}
    for segment in segments:
        hits = tree.query(segment.metric_geometry, predicate="dwithin", distance=radius_m)
        counts[segment.segment_id] = len(hits)
    return counts


def assign_municipality(
    segments: Sequence[Segment], municipalities: Sequence[Municipality]
) -> dict[str, Municipality | None]:
    """Municipality containing each segment's midpoint."""
    assigned: dict[str, Municipality | None] = {}
    for segment in segments:
        midpoint = segment.geometry.interpolate(0.5, normalized=True)
        assigned[segment.segment_id] = next(
            (m for m in municipalities if m.geometry.covers(midpoint)), None
        )
    return assigned
