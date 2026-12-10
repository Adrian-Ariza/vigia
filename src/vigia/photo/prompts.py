"""Text prompts that define each class for CLIP. English works best with this model."""

from typing import Literal

PhotoLabel = Literal["derrumbe", "inundacion", "incendio", "ninguno"]
Severity = Literal["leve", "grave"]

EVENT_LABELS: tuple[PhotoLabel, ...] = ("derrumbe", "inundacion", "incendio")
LABELS: tuple[PhotoLabel, ...] = (*EVENT_LABELS, "ninguno")
SEVERITIES: tuple[Severity, ...] = ("leve", "grave")

CLASS_PROMPTS: dict[PhotoLabel, tuple[str, ...]] = {
    "derrumbe": (
        "a photo of a landslide",
        "a photo of a mudslide",
        "a photo of a road blocked by a landslide",
        "a photo of mud and rocks fallen onto a road",
        "a photo of a collapsed hillside",
        "a photo of a house damaged by a landslide",
    ),
    "inundacion": (
        "a photo of a flood",
        "a photo of a flooded street",
        "a photo of an overflowing river",
        "a photo of houses under flood water",
    ),
    "incendio": (
        "a photo of a wildfire",
        "a photo of a forest fire",
        "a photo of a burning hillside with smoke",
        "a photo of flames in the vegetation",
    ),
    "ninguno": (
        "a selfie of a person",
        "a photo of a normal city street",
        "a photo of people indoors",
        "a photo of a building",
        "a photo of a green mountain landscape",
        "a photo of rocky mountains",
        "a photo of a valley with mountains and no damage",
        "a photo of a coastline with cliffs",
        "a photo of a river in nature",
        "a photo of a church or a monument",
        "a photo of a flag",
        "a photo of a pet",
        "a photo of food",
        "a photo of a classroom",
        "a screenshot of a phone",
    ),
}

SEVERITY_PROMPTS: dict[PhotoLabel, dict[Severity, tuple[str, ...]]] = {
    "derrumbe": {
        "leve": ("a photo of a small amount of soil fallen on the side of a road",),
        "grave": (
            "a photo of a large landslide blocking a road",
            "a photo of houses destroyed by a landslide",
        ),
    },
    "inundacion": {
        "leve": ("a photo of a puddle on a street", "a photo of a shallow flooded street"),
        "grave": ("a photo of a deep flood covering cars and houses",),
    },
    "incendio": {
        "leve": ("a photo of a small grass fire",),
        "grave": ("a photo of a large wildfire burning a whole hillside",),
    },
}
