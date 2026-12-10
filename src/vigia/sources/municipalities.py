"""Municipal boundaries shipped with the DesInventar export (WGS84 lon/lat)."""

from dataclasses import dataclass
from pathlib import Path

import shapefile
from shapely.geometry import shape
from shapely.geometry.base import BaseGeometry


@dataclass(frozen=True)
class Municipality:
    code: str
    name: str
    geometry: BaseGeometry


def load_municipalities(shapefile_stem: Path, department_code: str) -> list[Municipality]:
    reader = shapefile.Reader(str(shapefile_stem))
    municipalities = []
    for record, geometry in zip(reader.records(), reader.shapes(), strict=True):
        code = str(record["CODDANE"]).strip()
        if code.startswith(department_code):
            municipalities.append(
                Municipality(
                    code=code,
                    name=str(record["NOMBRE"]).strip(),
                    geometry=shape(geometry.__geo_interface__),
                )
            )
    return municipalities
