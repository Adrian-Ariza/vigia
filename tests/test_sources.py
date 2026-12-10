import datetime as dt
import math
from pathlib import Path

import pytest

from vigia.sources import copernicus_dem, desinventar, open_meteo, osrm, sgc_inventory

DESINVENTAR_SAMPLE = """<?xml version="1.0" encoding="UTF-8" ?>
<DESINVENTAR>
<eventos><TR><serial>1</serial><nombre>Deslizamiento</nombre></TR></eventos>
<fichas>
<TR><serial>A</serial><level0>54</level0><level1>54518</level1><name1>Pamplona</name1>
<evento>Deslizamiento</evento><lugar> Vía </lugar><fechano>2011</fechano><fechames>4</fechames>
<fechadia>20</fechadia><di_comments>Cierre</di_comments></TR>
<TR><serial>B</serial><level0>54</level0><level1>54001</level1><name1>Cúcuta</name1>
<evento>Inundación</evento><lugar></lugar><fechano>2010</fechano><fechames>12</fechames>
<fechadia>0</fechadia><di_comments></di_comments></TR>
<TR><serial>C</serial><level0>68</level0><level1>68001</level1><name1>Bucaramanga</name1>
<evento>Deslizamiento</evento><lugar></lugar><fechano>2011</fechano><fechames>4</fechames>
<fechadia>20</fechadia><di_comments></di_comments></TR>
</fichas>
</DESINVENTAR>
"""


def test_desinventar_filters_department_and_parses_dates(tmp_path: Path) -> None:
    path = tmp_path / "sample.xml"
    path.write_text(DESINVENTAR_SAMPLE, encoding="utf-8")

    records = list(desinventar.iter_records(path, "54"))

    assert [r.serial for r in records] == ["A", "B"]
    assert records[0].date == dt.date(2011, 4, 20)
    assert records[0].place == "Vía"
    assert records[1].date is None


def test_open_meteo_parses_daily_precipitation_and_keeps_gaps() -> None:
    payload = {
        "latitude": 7.4,
        "longitude": -72.6,
        "daily": {"time": ["2011-04-19", "2011-04-20"], "precipitation_sum": [12.5, None]},
    }
    frame = open_meteo.parse_daily_precipitation(payload)
    assert list(frame["date"]) == [dt.date(2011, 4, 19), dt.date(2011, 4, 20)]
    assert frame["precipitation_mm"].iloc[0] == 12.5
    assert math.isnan(frame["precipitation_mm"].iloc[1])


def test_open_meteo_rejects_mismatched_payload() -> None:
    payload = {"daily": {"time": ["2011-04-19"], "precipitation_sum": []}}
    with pytest.raises(ValueError):
        open_meteo.parse_daily_precipitation(payload)


def test_osrm_rejects_payload_without_route() -> None:
    with pytest.raises(osrm.RouteError):
        osrm.route_geometry({"code": "NoRoute", "routes": []})


def test_osrm_builds_line_from_route() -> None:
    payload = {"code": "Ok", "routes": [{"geometry": {"coordinates": [[0, 0], [1, 1]]}}]}
    assert osrm.route_geometry(payload).length == pytest.approx(math.sqrt(2))


def test_copernicus_tile_name_uses_south_west_corner() -> None:
    assert copernicus_dem.tile_name(7.4, -72.6) == "Copernicus_DSM_COG_10_N07_00_W073_00_DEM"


def test_copernicus_tiles_cover_bbox_crossing_degree_lines() -> None:
    names = copernicus_dem.tiles_for_bbox((-72.2, 7.9, -71.9, 8.1))
    assert len(names) == 4


def test_sgc_inventory_skips_features_without_geometry() -> None:
    features = [
        {
            "attributes": {"ID": 1, "TIPO": "Deslizamiento", "SUBTIPO": "Rotacional"},
            "geometry": {"x": -72.6, "y": 7.5},
        },
        {"attributes": {"ID": 2, "TIPO": "Flujo", "SUBTIPO": None}, "geometry": None},
    ]
    points = sgc_inventory.parse_inventory(features)
    assert [p.source_id for p in points] == [1]
    assert points[0].movement_type == "Deslizamiento"
