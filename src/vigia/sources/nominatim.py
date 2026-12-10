"""OpenStreetMap Nominatim, used to find neighbourhood (barrio) names and locations.

Usage policy: at most one request per second and an identifying User-Agent.
"""

import json
import time
from pathlib import Path
from typing import Any

import requests

from vigia.sources.http import DEFAULT_TIMEOUT_S

BASE_URL = "https://nominatim.openstreetmap.org"
MIN_INTERVAL_S = 1.1


class Nominatim:
    def __init__(self, session: requests.Session, cache_path: Path) -> None:
        self._session = session
        self._cache_path = cache_path
        self._cache: dict[str, Any] = (
            json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
        )
        self._last_request = 0.0

    def _get(self, endpoint: str, params: dict[str, str | float]) -> Any:
        key = endpoint + "?" + "&".join(f"{k}={params[k]}" for k in sorted(params))
        if key in self._cache:
            return self._cache[key]
        wait = MIN_INTERVAL_S - (time.monotonic() - self._last_request)
        if wait > 0:
            time.sleep(wait)
        response = self._session.get(
            f"{BASE_URL}/{endpoint}",
            params={**params, "format": "jsonv2"},
            timeout=DEFAULT_TIMEOUT_S,
        )
        self._last_request = time.monotonic()
        response.raise_for_status()
        payload = response.json()
        self._cache[key] = payload
        self._cache_path.parent.mkdir(parents=True, exist_ok=True)
        self._cache_path.write_text(json.dumps(self._cache, ensure_ascii=False), encoding="utf-8")
        return payload

    def reverse_neighbourhood(self, lat: float, lon: float) -> str | None:
        payload = self._get(
            "reverse", {"lat": round(lat, 5), "lon": round(lon, 5), "zoom": 17, "addressdetails": 1}
        )
        address = payload.get("address", {}) if isinstance(payload, dict) else {}
        name = address.get("neighbourhood") or address.get("suburb")
        return str(name) if name else None

    def find_place(self, query: str) -> list[dict[str, Any]]:
        payload = self._get("search", {"q": query, "limit": 5})
        return payload if isinstance(payload, list) else []
