import datetime as dt
import logging
import time
from pathlib import Path

import pandas as pd
import requests

from vigia.sources import open_meteo

log = logging.getLogger(__name__)

REQUEST_PAUSE_S = 1.0


def fetch_rainfall(
    session: requests.Session,
    points: dict[str, tuple[float, float]],
    start: dt.date,
    end: dt.date,
    cache_dir: Path,
) -> pd.DataFrame:
    """Daily precipitation for each point, cached per point so interrupted runs can resume."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    frames = []
    for point_id, (lat, lon) in sorted(points.items()):
        cache_path = cache_dir / f"{point_id}_{start.isoformat()}_{end.isoformat()}.csv"
        if cache_path.exists():
            frame = pd.read_csv(cache_path, parse_dates=["date"])
            frame["date"] = frame["date"].dt.date
        else:
            log.info("Rainfall %s (%.3f, %.3f)", point_id, lat, lon)
            payload = open_meteo.fetch_daily_precipitation(session, lat, lon, start, end)
            frame = open_meteo.parse_daily_precipitation(payload)
            frame.insert(0, "point_id", point_id)
            frame.to_csv(cache_path, index=False)
            time.sleep(REQUEST_PAUSE_S)
        frames.append(frame)
    return pd.concat(frames, ignore_index=True)
