"""Combine where (susceptibility) and when (rainfall trigger) into one risk level."""

from typing import Literal

Level = Literal["bajo", "medio", "alto"]
LEVELS: tuple[Level, ...] = ("bajo", "medio", "alto")

# (susceptibility, trigger) -> risk. Without a rainfall trigger, no cell is above "bajo";
# a strong trigger raises even low-susceptibility cells to "medio".
RISK_MATRIX: dict[tuple[Level, Level], Level] = {
    ("bajo", "bajo"): "bajo",
    ("bajo", "medio"): "bajo",
    ("bajo", "alto"): "medio",
    ("medio", "bajo"): "bajo",
    ("medio", "medio"): "medio",
    ("medio", "alto"): "alto",
    ("alto", "bajo"): "bajo",
    ("alto", "medio"): "alto",
    ("alto", "alto"): "alto",
}


def level_from_thresholds(value: float, medium: float, high: float) -> Level:
    if medium > high:
        raise ValueError("medium threshold must not exceed high threshold")
    if value >= high:
        return "alto"
    if value >= medium:
        return "medio"
    return "bajo"


def combine(susceptibility: Level, trigger: Level) -> Level:
    return RISK_MATRIX[(susceptibility, trigger)]
