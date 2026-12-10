from dataclasses import dataclass

from shapely.geometry import LineString

from vigia.geo import split_line, to_metric, to_wgs84


@dataclass(frozen=True)
class Segment:
    segment_id: str
    start_km: float
    end_km: float
    geometry: LineString  # WGS84 lon/lat
    metric_geometry: LineString  # METRIC_CRS, metres

    @property
    def length_m(self) -> float:
        return float(self.metric_geometry.length)


def build_segments(route: LineString, segment_length_m: float) -> list[Segment]:
    metric_route = to_metric(route)
    assert isinstance(metric_route, LineString)
    pieces = split_line(metric_route, segment_length_m)
    width = max(2, len(str(len(pieces))))
    segments = []
    position = 0.0
    for index, piece in enumerate(pieces, start=1):
        geometry = to_wgs84(piece)
        assert isinstance(geometry, LineString)
        segments.append(
            Segment(
                segment_id=f"T-{index:0{width}d}",
                start_km=round(position / 1000, 3),
                end_km=round((position + piece.length) / 1000, 3),
                geometry=geometry,
                metric_geometry=piece,
            )
        )
        position += piece.length
    return segments
