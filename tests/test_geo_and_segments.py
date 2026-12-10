from itertools import pairwise

import pytest
from shapely.geometry import LineString

from vigia.geo import split_line, to_metric
from vigia.pipeline.segments import build_segments


def _lengths(pieces: list[LineString]) -> list[float]:
    return [round(p.length, 6) for p in pieces]


def test_split_line_keeps_trailing_piece_of_at_least_half_length() -> None:
    assert _lengths(split_line(LineString([(0, 0), (2500, 0)]), 1000)) == [1000, 1000, 500]


def test_split_line_merges_short_trailing_piece() -> None:
    assert _lengths(split_line(LineString([(0, 0), (2400, 0)]), 1000)) == [1000, 1400]


def test_split_line_shorter_than_segment_returns_whole_line() -> None:
    assert _lengths(split_line(LineString([(0, 0), (300, 0)]), 1000)) == [300]


@pytest.mark.parametrize("length", [0, -5])
def test_split_line_rejects_non_positive_length(length: float) -> None:
    with pytest.raises(ValueError):
        split_line(LineString([(0, 0), (10, 0)]), length)


def test_build_segments_is_contiguous_and_preserves_length() -> None:
    route = LineString([(-72.6479, 7.3757), (-72.64, 7.39), (-72.63, 7.40)])
    segments = build_segments(route, 1000)

    total = to_metric(route).length
    assert [s.segment_id for s in segments] == [f"T-{i:02d}" for i in range(1, len(segments) + 1)]
    assert segments[0].start_km == 0
    for previous, current in pairwise(segments):
        assert current.start_km == pytest.approx(previous.end_km, abs=1e-3)
    assert sum(s.length_m for s in segments) == pytest.approx(total, rel=1e-6)
