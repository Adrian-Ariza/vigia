"""Rainfall for every Norte de Santander municipality with dated landslide records.

Usage: vigia-build-trigger-data  (run vigia-build-dataset first)
"""

import argparse
import datetime as dt
import json
import logging
from pathlib import Path

import pandas as pd

from vigia.config import LANDSLIDE_EVENT, NORTE_DE_SANTANDER_CODE, PROCESSED_DIR, RAW_DIR
from vigia.pipeline.rainfall import fetch_rainfall
from vigia.sources.http import make_session
from vigia.sources.municipalities import load_municipalities

log = logging.getLogger("vigia.trigger_data")

PERIOD_START = dt.date(1981, 1, 1)
PERIOD_END = dt.date(2017, 12, 31)
ANTECEDENT_DAYS = 31


def build_trigger_data(raw_dir: Path, out_dir: Path) -> dict[str, object]:
    records = pd.read_csv(
        out_dir / "desinventar_norte_de_santander.csv",
        dtype={"municipality_code": str},
        parse_dates=["date"],
    )
    landslides = records[
        (records["event"] == LANDSLIDE_EVENT)
        & records["date"].between(pd.Timestamp(PERIOD_START), pd.Timestamp(PERIOD_END))
        & records["municipality_code"].notna()
    ]
    codes = sorted(landslides["municipality_code"].unique())

    municipalities = {
        m.code: m
        for m in load_municipalities(raw_dir / "desinventar" / "admin01", NORTE_DE_SANTANDER_CODE)
    }
    missing = [code for code in codes if code not in municipalities]
    if missing:
        log.warning("No boundary for municipality codes %s; skipped", missing)

    points = {}
    for code in codes:
        if code in municipalities:
            point = municipalities[code].geometry.representative_point()
            points[f"mun_{code}"] = (round(point.y, 4), round(point.x, 4))

    rain_start = PERIOD_START - dt.timedelta(days=ANTECEDENT_DAYS)
    rainfall = fetch_rainfall(make_session(), points, rain_start, PERIOD_END, raw_dir / "rainfall")
    rainfall.to_csv(out_dir / "trigger_rainfall.csv", index=False)

    events = landslides[landslides["municipality_code"].isin(municipalities)][
        ["serial", "municipality_code", "municipality", "date", "place", "comments"]
    ]
    events.to_csv(out_dir / "trigger_events.csv", index=False)

    summary: dict[str, object] = {
        "period": [PERIOD_START.isoformat(), PERIOD_END.isoformat()],
        "municipalities": len(points),
        "skipped_municipalities": missing,
        "events": len(events),
        "rainfall_rows": len(rainfall),
    }
    (out_dir / "trigger_data_report.json").write_text(json.dumps(summary, indent=2))
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR)
    parser.add_argument("--out-dir", type=Path, default=PROCESSED_DIR)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    print(json.dumps(build_trigger_data(args.raw_dir, args.out_dir), indent=2))


if __name__ == "__main__":
    main()
