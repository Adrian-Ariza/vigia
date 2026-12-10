from shapely.geometry import LineString, box

from vigia.geo import to_metric, to_wgs84
from vigia.pipeline.segments import Segment
from vigia.pipeline.spatial_join import assign_municipality, count_points_near
from vigia.sources.municipalities import Municipality


def _segment() -> Segment:
    metric = to_metric(LineString([(-72.60, 7.50), (-72.59, 7.50)]))
    assert isinstance(metric, LineString)
    geometry = to_wgs84(metric)
    assert isinstance(geometry, LineString)
    return Segment("T-01", 0.0, 1.1, geometry, metric)


def test_counts_only_points_within_radius() -> None:
    near = (-72.595, 7.5009)  # about 100 m north of the line
    far = (-72.595, 7.5090)  # about 1 km north of the line
    assert count_points_near([_segment()], [near, far], radius_m=500) == {"T-01": 1}


def test_assigns_municipality_containing_midpoint() -> None:
    inside = Municipality("54001", "A", box(-72.70, 7.40, -72.50, 7.60))
    outside = Municipality("54002", "B", box(-72.40, 7.40, -72.30, 7.60))
    assigned = assign_municipality([_segment()], [outside, inside])
    assert assigned["T-01"] == inside


def test_segment_outside_all_municipalities_gets_none() -> None:
    other = Municipality("54002", "B", box(-72.40, 7.40, -72.30, 7.60))
    assert assign_municipality([_segment()], [other]) == {"T-01": None}
