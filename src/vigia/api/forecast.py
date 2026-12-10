"""Daily rainfall around today: the last 31 observed days plus a 3-day forecast.

The last successful download is saved as a snapshot, so the demo keeps working offline.
"""

import datetime as dt
import json
import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import requests

from vigia.sources.http import make_session

log = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
PAST_DAYS = 31
FORECAST_DAYS = 3
CACHE_TTL_S = 3600


@dataclass(frozen=True)
class RainSeries:
    dates: list[dt.date]
    precipitation_mm: list[float]
    today: dt.date
    source: str  # "open-meteo" or "snapshot"
    fetched_at: str


def parse_forecast(payload: dict[str, Any], source: str, fetched_at: str) -> RainSeries:
    daily = payload.get("daily") or {}
    times = daily.get("time")
    values = daily.get("precipitation_sum")
    if not times or values is None or len(times) != len(values):
        raise ValueError("Forecast payload has no usable daily precipitation")
    dates = [dt.date.fromisoformat(t) for t in times]
    if len(dates) < PAST_DAYS + FORECAST_DAYS:
        raise ValueError("Forecast payload is shorter than expected")
    return RainSeries(
        dates=dates,
        precipitation_mm=[float(v) if v is not None else 0.0 for v in values],
        today=dates[-FORECAST_DAYS],
        source=source,
        fetched_at=fetched_at,
    )


class ForecastProvider:
    def __init__(
        self, lat: float, lon: float, snapshot_path: Path, session: requests.Session | None = None
    ) -> None:
        self._lat = lat
        self._lon = lon
        self._snapshot_path = snapshot_path
        self._session = session or make_session()
        self._cached: RainSeries | None = None
        self._cached_at = 0.0

    def get(self) -> RainSeries:
        if self._cached and time.monotonic() - self._cached_at < CACHE_TTL_S:
            return self._cached
        try:
            series = self._download()
        except (requests.RequestException, ValueError) as error:
            log.warning("Forecast download failed (%s); using snapshot", error)
            series = self._load_snapshot()
        self._cached, self._cached_at = series, time.monotonic()
        return series

    def _download(self) -> RainSeries:
        params: dict[str, str | float] = {
            "latitude": self._lat,
            "longitude": self._lon,
            "daily": "precipitation_sum",
            "past_days": PAST_DAYS,
            "forecast_days": FORECAST_DAYS,
            "timezone": "America/Bogota",
        }
        response = self._session.get(FORECAST_URL, params=params, timeout=15)
        response.raise_for_status()
        payload = response.json()
        fetched_at = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
        series = parse_forecast(payload, "open-meteo", fetched_at)
        self._snapshot_path.parent.mkdir(parents=True, exist_ok=True)
        self._snapshot_path.write_text(json.dumps({"fetched_at": fetched_at, "payload": payload}))
        return series

    def _load_snapshot(self) -> RainSeries:
        if not self._snapshot_path.exists():
            raise RuntimeError("No forecast available and no offline snapshot saved yet")
        stored = json.loads(self._snapshot_path.read_text())
        return parse_forecast(stored["payload"], "snapshot", stored["fetched_at"])
