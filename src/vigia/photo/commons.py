"""Download a small, licence-checked training set of photos from Wikimedia Commons.

Only files whose licence allows modification and commercial use are kept (public domain,
CC0, CC BY, CC BY-SA); every kept photo is listed in manifest.json with its author,
licence and page, which is the attribution those licences require. Satellite and map
images are skipped by title, because citizens report photos taken from the ground.

The categories here are disjoint from the ones used for the evaluation sets, and titles
listed in --exclude-manifest files are skipped, so training never sees a test photo.

The download is resumable: photos already listed in DIR/manifest.json are kept, and
--max-seconds stops cleanly (saving the manifest) so it can be run in short sessions.

Usage: vigia-fetch-commons-photos --out DIR [--per-label N] [--exclude-manifest FILE ...]
"""

import argparse
import html
import json
import re
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import requests

from vigia.photo.prompts import LABELS, PhotoLabel

API = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "vigia-research/0.2 (student project; https://github.com/wilmer-FP/vigia)"
THUMB_WIDTH = 640

CATEGORIES: dict[PhotoLabel, tuple[str, ...]] = {
    "derrumbe": (
        "Category:Landslides in Brazil",
        "Category:Landslides in Japan",
        "Category:Landslides in Italy",
        "Category:Landslides in Indonesia",
        "Category:Landslides in the Philippines",
        "Category:Landslides in the United States",
        "Category:Landslides in China",
        "Category:Landslides in Taiwan",
    ),
    "inundacion": (
        "Category:Floods in Brazil",
        "Category:Floods in Argentina",
        "Category:Floods in Mexico",
        "Category:Floods in the Philippines",
    ),
    "incendio": (
        "Category:Wildfires in Portugal",
        "Category:Forest fires in Spain",
        "Category:Wildfires in Argentina",
        "Category:Wildfires in Greece",
        "Category:Wildfires in Australia",
        "Category:Wildfires in California",
        "Category:Grass fires",
        "Category:House fires",
        "Category:Wildfires in Canada",
        "Category:Wildfires in Turkey",
        "Category:Wildfires in Colombia",
        "Category:Wildfires in Indonesia",
        "Category:Forest fires in Russia",
        "Category:Forest fires in Germany",
        "Category:Prescribed burns in the United States",
        "Category:Controlled burns",
        "Category:Agricultural burning",
        "Category:Sugarcane burning",
        "Category:Bushfires in Australia",
        "Category:Building fires",
        "Category:Fires in Colombia",
        "Category:Wildfire smoke",
        "Category:Wildfires in Spain",
        "Category:Wildfires in Italy",
        "Category:Wildfires in Brazil",
        "Category:Wildfires in Mexico",
        "Category:Wildfires in Peru",
        "Category:Wildfires in Ecuador",
        "Category:Wildfires in Israel",
        "Category:Forest fires in Ukraine",
    ),
    "ninguno": (
        "Category:Sunsets in Colombia",
        "Category:Fog in mountains",
        "Category:Clouds over mountains",
        "Category:Autumn foliage",
        "Category:Streets in Bogotá",
        "Category:Streets in Medellín",
        "Category:Landscapes of Santander (Colombia)",
        "Category:Rivers of Colombia",
        "Category:Sunrises",
        "Category:Mist",
        "Category:Streets in Quito",
        "Category:Mountains of Peru",
        "Category:Landscapes of Ecuador",
        "Category:Street lights at night",
    ),
}

ALLOWED_LICENCE = re.compile(
    r"^(public domain|pd\b.*|cc0.*|cc[- ]by( |-)\d.*|cc[- ]by-sa( |-)\d.*|attribution)$",
    re.IGNORECASE,
)
NOT_FROM_THE_GROUND = re.compile(
    r"modis|satellite|landsat|sentinel|aqua|terra|iss0|astronaut|\bmap\b|mapa|diagram|chart|"
    r"logo|\.svg|\.tif",
    re.IGNORECASE,
)


def licence_allowed(name: str) -> bool:
    return bool(ALLOWED_LICENCE.match(name.strip())) and not re.search(
        r"\bnc\b|\bnd\b|-nc|-nd", name, re.IGNORECASE
    )


def plain_text(value: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", value))).strip()


def safe_name(title: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "_", title.removeprefix("File:"))[:90]


class CommonsClient:
    def __init__(self, pause_s: float = 1.0) -> None:
        self._session = requests.Session()
        self._session.headers.update({"User-Agent": USER_AGENT})
        self._pause = pause_s

    def _get(self, url: str, params: dict[str, Any] | None = None) -> requests.Response | None:
        for attempt in range(5):
            response = self._session.get(url, params=params, timeout=60)
            if response.status_code == 200:
                return response
            if response.status_code in (429, 503):
                time.sleep(15 * (attempt + 1))
                continue
            return None
        return None

    def category_files(self, category: str, limit: int) -> list[dict[str, Any]]:
        files: list[dict[str, Any]] = []
        params: dict[str, Any] = {
            "action": "query",
            "generator": "categorymembers",
            "gcmtitle": category,
            "gcmtype": "file",
            "gcmlimit": 50,
            "prop": "imageinfo",
            "iiprop": "url|mime|extmetadata",
            "iiurlwidth": THUMB_WIDTH,
            "format": "json",
            "maxlag": 5,
        }
        while len(files) < limit:
            response = self._get(API, params)
            if response is None:
                break
            body = response.json()
            files.extend((body.get("query") or {}).get("pages", {}).values())
            if "continue" not in body:
                break
            params.update(body["continue"])
        return files

    def download(self, url: str) -> bytes | None:
        response = self._get(url)
        time.sleep(self._pause)
        return response.content if response is not None else None


def excluded_titles(manifests: Iterable[Path]) -> set[str]:
    titles: set[str] = set()
    for path in manifests:
        titles.update(item["title"] for item in json.loads(path.read_text(encoding="utf-8")))
    return titles


def fetch(
    out: Path,
    per_label: int,
    exclude: set[str],
    client: CommonsClient | None = None,
    max_seconds: float | None = None,
    labels: tuple[PhotoLabel, ...] = LABELS,
) -> list[dict[str, str]]:
    client = client or CommonsClient()
    manifest_path = out / "manifest.json"
    manifest: list[dict[str, str]] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else []
    )
    seen = set(exclude) | {item["title"] for item in manifest}
    done_categories = {item["category"] for item in manifest}
    deadline = time.monotonic() + max_seconds if max_seconds else None

    def save() -> None:
        manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8"
        )

    for label in labels:
        (out / label).mkdir(parents=True, exist_ok=True)
        kept = sum(item["label"] == label for item in manifest)
        per_category = max(1, -(-per_label // len(CATEGORIES[label])))
        for category in CATEGORIES[label]:
            kept_here = sum(item["category"] == category for item in manifest)
            if kept >= per_label or (category in done_categories and kept_here >= per_category):
                continue
            for page in client.category_files(category, limit=per_category * 4):
                if deadline is not None and time.monotonic() > deadline:
                    save()
                    print("stopped at the time limit; run again to continue")
                    return manifest
                if kept >= per_label or kept_here >= per_category:
                    break
                title = page.get("title", "")
                info = (page.get("imageinfo") or [{}])[0]
                meta = info.get("extmetadata") or {}
                licence = (meta.get("LicenseShortName") or {}).get("value", "")
                if (
                    title in seen
                    or info.get("mime") not in ("image/jpeg", "image/png")
                    or NOT_FROM_THE_GROUND.search(title)
                    or not licence_allowed(licence)
                ):
                    continue
                dest = out / label / safe_name(title)
                if not dest.exists():
                    data = client.download(info.get("thumburl") or info["url"])
                    if not data:
                        continue
                    dest.write_bytes(data)
                seen.add(title)
                kept += 1
                kept_here += 1
                manifest.append(
                    {
                        "label": label,
                        "file": f"{label}/{dest.name}",
                        "title": title,
                        "author": plain_text((meta.get("Artist") or {}).get("value", "")),
                        "license": licence,
                        "source": info.get("descriptionurl", ""),
                        "category": category,
                    }
                )
            save()
        print(f"{label}: {kept}")
    save()
    print("complete")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--per-label", type=int, default=120)
    parser.add_argument("--exclude-manifest", type=Path, action="append", default=[])
    parser.add_argument("--max-seconds", type=float, default=None)
    parser.add_argument("--pause", type=float, default=1.0, help="seconds between downloads")
    parser.add_argument("--labels", nargs="+", choices=LABELS, default=list(LABELS))
    args = parser.parse_args()
    fetch(
        args.out,
        args.per_label,
        excluded_titles(args.exclude_manifest),
        CommonsClient(pause_s=args.pause),
        args.max_seconds,
        tuple(args.labels),
    )


if __name__ == "__main__":
    main()
