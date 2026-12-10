"""DesInventar Colombia: disaster records with dates, located by municipality (no coordinates)."""

import datetime as dt
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import requests

EXPORT_URL = "https://www.desinventar.net/DesInventar/download/DI_export_col.zip"
XML_NAME = "DI_export_col.xml"
BOUNDARY_FILES = ("admin01.shp", "admin01.shx", "admin01.dbf")


@dataclass(frozen=True)
class DisasterRecord:
    serial: str
    municipality_code: str
    municipality: str
    event: str
    date: dt.date | None
    place: str
    comments: str


def download_export(session: requests.Session, target_dir: Path) -> Path:
    """Download the national export and extract only the files the pipeline uses."""
    target_dir.mkdir(parents=True, exist_ok=True)
    xml_path = target_dir / XML_NAME
    if xml_path.exists() and all((target_dir / name).exists() for name in BOUNDARY_FILES):
        return xml_path

    archive_path = target_dir / "DI_export_col.zip"
    with session.get(EXPORT_URL, stream=True, timeout=300) as response:
        response.raise_for_status()
        with archive_path.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1 << 20):
                handle.write(chunk)

    with zipfile.ZipFile(archive_path) as archive:
        for name in (XML_NAME, *BOUNDARY_FILES):
            if name not in archive.namelist():
                raise FileNotFoundError(f"{name} missing from DesInventar export")
            (target_dir / name).write_bytes(archive.read(name))
    return xml_path


def _parse_date(year: str, month: str, day: str) -> dt.date | None:
    try:
        return dt.date(int(year), int(month), int(day))
    except (TypeError, ValueError):
        return None


def iter_records(xml_path: Path, department_code: str) -> Iterator[DisasterRecord]:
    """Stream disaster records for one department from the (large) export XML."""
    for _, element in ET.iterparse(xml_path, events=("end",)):
        if element.tag != "TR":
            continue
        if element.findtext("level0") == department_code and element.find("evento") is not None:
            yield DisasterRecord(
                serial=element.findtext("serial", ""),
                municipality_code=element.findtext("level1", ""),
                municipality=element.findtext("name1", ""),
                event=element.findtext("evento", ""),
                date=_parse_date(
                    element.findtext("fechano", ""),
                    element.findtext("fechames", ""),
                    element.findtext("fechadia", ""),
                ),
                place=element.findtext("lugar", "").strip(),
                comments=element.findtext("di_comments", "").strip(),
            )
        element.clear()
