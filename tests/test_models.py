import datetime as dt
from itertools import product

import numpy as np
import pandas as pd
import pytest
from shapely.geometry import box

from vigia.models.evaluation import precision_recall_at
from vigia.models.risk import LEVELS, RISK_MATRIX, combine, level_from_thresholds
from vigia.models.trigger import event_labels, rain_features
from vigia.pipeline.area_grid import grid_cells, subsample_points


def _daily(values: list[float]) -> pd.DataFrame:
    dates = pd.date_range("2011-04-01", periods=len(values), freq="D")
    return pd.DataFrame({"date": dates, "precipitation_mm": values})


def test_rain_window_covers_day_and_next_two_days() -> None:
    features = rain_features(_daily([1, 2, 4, 8, 16]))
    assert features.loc[0, "rain_window_mm"] == 7
    assert features.loc[0, "rain_window_max_mm"] == 4
    assert features.loc[2, "rain_window_mm"] == 28
    assert np.isnan(features.loc[3, "rain_window_mm"])


def test_antecedent_rain_uses_only_previous_days() -> None:
    features = rain_features(_daily([1, 2, 4, 8, 16]))
    assert np.isnan(features.loc[2, "rain_prev_3d_mm"])
    assert features.loc[3, "rain_prev_3d_mm"] == 7
    assert features.loc[4, "rain_prev_3d_mm"] == 14


def test_event_label_marks_event_day_and_two_days_before() -> None:
    dates = pd.Series(pd.date_range("2011-04-15", "2011-04-22"))
    labels = event_labels(dates, pd.Series([pd.Timestamp("2011-04-20")]))
    marked = [d.date() for d, label in zip(dates, labels, strict=True) if label]
    assert marked == [dt.date(2011, 4, 18), dt.date(2011, 4, 19), dt.date(2011, 4, 20)]


def test_risk_matrix_covers_every_combination() -> None:
    assert set(RISK_MATRIX) == set(product(LEVELS, LEVELS))


def test_dry_day_keeps_risk_low_even_on_susceptible_terrain() -> None:
    assert combine("alto", "bajo") == "bajo"


def test_strong_trigger_on_susceptible_terrain_is_high() -> None:
    assert combine("medio", "alto") == "alto"


def test_risk_never_decreases_when_trigger_increases() -> None:
    order = {level: i for i, level in enumerate(LEVELS)}
    for susceptibility in LEVELS:
        risks = [order[combine(susceptibility, trigger)] for trigger in LEVELS]
        assert risks == sorted(risks)


@pytest.mark.parametrize(("value", "expected"), [(0.1, "bajo"), (0.5, "medio"), (0.9, "alto")])
def test_level_from_thresholds(value: float, expected: str) -> None:
    assert level_from_thresholds(value, medium=0.4, high=0.8) == expected


def test_level_from_thresholds_rejects_inverted_thresholds() -> None:
    with pytest.raises(ValueError):
        level_from_thresholds(0.5, medium=0.8, high=0.4)


def test_precision_recall_at_threshold() -> None:
    result = precision_recall_at([1, 0, 1, 0], [0.9, 0.8, 0.2, 0.1], threshold=0.5)
    assert result["precision"] == 0.5
    assert result["recall"] == 0.5
    assert result["flagged_share"] == 0.5


def test_grid_cells_are_about_100_metres() -> None:
    cells = grid_cells((-72.650, 7.370, -72.645, 7.375), 100.0)
    assert 30 <= len(cells) <= 42


def test_subsample_points_fall_inside_cell() -> None:
    cell = box(-72.65, 7.37, -72.649, 7.371)
    points = subsample_points(cell, 3)
    assert len(points) == 9
    assert all(cell.bounds[0] < lon < cell.bounds[2] for lon, _ in points)
