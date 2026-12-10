"""Citizen reports: storage, comparison with the predicted risk and the map adjustment rule."""

import datetime as dt
import io
import sqlite3
import threading
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal

from PIL import Image

from vigia.models.risk import LEVELS, Level

ReportResult = Literal["confirmado", "no_prevista", "sin_evento", "dudosa"]

MIN_CONFIDENCE = 0.6
REPORT_TTL = dt.timedelta(hours=72)
NEIGHBOUR_RADIUS_M = 200.0
PHOTO_MAX_SIDE = 1280

SCHEMA = """
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    barrio_id TEXT NOT NULL,
    cell_id TEXT NOT NULL,
    lat REAL,
    lon REAL,
    label TEXT NOT NULL,
    confidence REAL NOT NULL,
    severity TEXT,
    predicted_level TEXT NOT NULL,
    result TEXT NOT NULL,
    scenario_extra_rain_mm REAL NOT NULL,
    scenario_month_rain_mm REAL,
    source TEXT NOT NULL,
    photo TEXT NOT NULL
)
"""


@dataclass(frozen=True)
class Report:
    id: int
    created_at: str
    barrio_id: str
    cell_id: str
    lat: float | None
    lon: float | None
    label: str
    confidence: float
    severity: str | None
    predicted_level: str
    result: str
    scenario_extra_rain_mm: float
    scenario_month_rain_mm: float | None
    source: str
    photo: str

    @property
    def marks_map(self) -> bool:
        return self.result in ("confirmado", "no_prevista")

    def public(self) -> dict[str, Any]:
        data = asdict(self)
        data.pop("photo")
        data["photo_url"] = f"/api/reports/{self.id}/photo"
        return data


def compare(label: str, confidence: float, predicted: Level, is_event: bool) -> ReportResult:
    if not is_event:
        return "sin_evento"
    if confidence < MIN_CONFIDENCE:
        return "dudosa"
    return "confirmado" if predicted in ("medio", "alto") else "no_prevista"


def raise_level(level: Level) -> Level:
    return LEVELS[min(LEVELS.index(level) + 1, len(LEVELS) - 1)]


def save_photo(image: Image.Image, directory: Path, name: str) -> Path:
    """Re-encode as JPEG without metadata (drops any GPS position the phone stored)."""
    directory.mkdir(parents=True, exist_ok=True)
    copy = image.copy()
    copy.thumbnail((PHOTO_MAX_SIDE, PHOTO_MAX_SIDE))
    buffer = io.BytesIO()
    copy.save(buffer, format="JPEG", quality=85)
    path = directory / f"{name}.jpg"
    path.write_bytes(buffer.getvalue())
    return path


class ReportStore:
    def __init__(self, db_path: Path, photo_dir: Path) -> None:
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._connection = sqlite3.connect(db_path, check_same_thread=False)
        self._connection.row_factory = sqlite3.Row
        self._connection.execute(SCHEMA)
        self._connection.commit()
        self._lock = threading.Lock()
        self.photo_dir = photo_dir

    def add(self, image: Image.Image, **fields: Any) -> Report:
        created_at = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
        with self._lock:
            cursor = self._connection.execute(
                """INSERT INTO reports (created_at, barrio_id, cell_id, lat, lon, label, confidence,
                   severity, predicted_level, result, scenario_extra_rain_mm,
                   scenario_month_rain_mm, source, photo)
                   VALUES (:created_at, :barrio_id, :cell_id, :lat, :lon, :label, :confidence,
                   :severity, :predicted_level, :result, :scenario_extra_rain_mm,
                   :scenario_month_rain_mm, :source, '')""",
                {"created_at": created_at, **fields},
            )
            report_id = int(cursor.lastrowid or 0)
            photo = save_photo(image, self.photo_dir, f"report-{report_id}")
            self._connection.execute(
                "UPDATE reports SET photo = ? WHERE id = ?", (photo.name, report_id)
            )
            self._connection.commit()
        report = self.get(report_id)
        assert report is not None
        return report

    def get(self, report_id: int) -> Report | None:
        with self._lock:
            row = self._connection.execute(
                "SELECT * FROM reports WHERE id = ?", (report_id,)
            ).fetchone()
        return Report(**dict(row)) if row else None

    def recent(self, since_id: int = 0, now: dt.datetime | None = None) -> list[Report]:
        cutoff = (now or dt.datetime.now(dt.UTC)) - REPORT_TTL
        with self._lock:
            rows = self._connection.execute(
                "SELECT * FROM reports WHERE id > ? AND created_at >= ? ORDER BY id",
                (since_id, cutoff.isoformat(timespec="seconds")),
            ).fetchall()
        return [Report(**dict(row)) for row in rows]
