import numpy as np
import pytest

from vigia.pipeline.terrain import METRES_PER_DEGREE_LAT, slope_degrees

RES_DEG = 1 / 3600


def test_flat_surface_has_zero_slope() -> None:
    elevation = np.full((10, 10), 1500.0)
    slope = slope_degrees(elevation, RES_DEG, -RES_DEG, np.full(10, 7.5))
    assert np.allclose(slope, 0.0)


def test_surface_rising_one_metre_per_metre_northward_is_45_degrees() -> None:
    dy = RES_DEG * METRES_PER_DEGREE_LAT
    rows = np.arange(10, dtype=float)
    elevation = np.tile((-rows * dy)[:, np.newaxis], (1, 10))
    slope = slope_degrees(elevation, RES_DEG, -RES_DEG, np.full(10, 7.5))
    assert slope == pytest.approx(np.full((10, 10), 45.0))


def test_east_west_pixel_size_shrinks_with_latitude() -> None:
    columns = np.arange(10, dtype=float)
    elevation = np.tile(columns * 10.0, (2, 1))
    slope = slope_degrees(elevation, RES_DEG, -RES_DEG, np.array([0.0, 60.0]))
    assert slope[1, 5] > slope[0, 5]
