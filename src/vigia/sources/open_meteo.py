"""Open-Meteo historical weather API (reanalysis-based, no API key)."""

import datetime as dt
from typing import Any

import pandas as pd
import requests

from vigia.sources.http import DEFAULT_TIMEOUT_S

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
TIMEZONE = "America/Bogota"


def fetch_daily_precipitation(
    session: requests.Session,
    lat: float,
    lon: float,
    start: dt.date,
    end: dt.date,
) -> dict[str, Any]:
    if end < start:
        raise ValueError("end must not be before start")
    params: dict[str, str | float] = {
        "latitude": lat,
        "longitude": lon,
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "daily": "precipitation_sum",
        "timezone": TIMEZONE,
    }
    response = session.get(ARCHIVE_URL, params=params, timeout=DEFAULT_TIMEOUT_S)
    response.raise_for_status()
    payload: dict[str, Any] = response.json()
    return payload


def parse_daily_precipitation(payload: dict[str, Any]) -> pd.DataFrame:
    daily = payload.get("daily")
    if not daily or "time" not in daily or "precipitation_sum" not in daily:
        raise ValueError("Open-Meteo payload has no daily precipitation")
    if len(daily["time"]) != len(daily["precipitation_sum"]):
        raise ValueError("Open-Meteo payload has mismatched lengths")
    frame = pd.DataFrame(
        {
            "date": pd.to_datetime(daily["time"]).date,
            "precipitation_mm": pd.to_numeric(daily["precipitation_sum"], errors="coerce"),
        }
    )
    frame["grid_lat"] = payload.get("latitude")
    frame["grid_lon"] = payload.get("longitude")
    return frame
