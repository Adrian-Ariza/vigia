from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = PROJECT_ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"

WGS84 = "EPSG:4326"
METRIC_CRS = "EPSG:32618"  # UTM zone 18N, covers Norte de Santander

SEGMENT_LENGTH_M = 1000.0
EVENT_BUFFER_M = 500.0
TERRAIN_BUFFER_M = 150.0

NORTE_DE_SANTANDER_CODE = "54"
LANDSLIDE_EVENT = "Deslizamiento"


@dataclass(frozen=True)
class Corridor:
    name: str
    origin: tuple[float, float]  # (lon, lat)
    destination: tuple[float, float]  # (lon, lat)


PAMPLONA_CUCUTA = Corridor(
    name="Pamplona-Cúcuta",
    origin=(-72.6479, 7.3757),
    destination=(-72.5047, 7.8939),
)
