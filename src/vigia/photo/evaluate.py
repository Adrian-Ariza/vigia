"""Measure the photo classifier on a folder of labelled photos.

The labels file is a CSV with columns `file` (relative to the folder) and `label`
(derrumbe, inundacion, incendio or ninguno).

Usage: vigia-eval-photo --images DIR --labels DIR/labels.csv
"""

import argparse
import csv
import json
from collections import Counter
from pathlib import Path
from typing import Any

from vigia.config import DATA_DIR
from vigia.photo.classifier import InvalidImageError, PhotoClassifier
from vigia.photo.prompts import EVENT_LABELS, LABELS


def evaluate(
    classifier: PhotoClassifier, images: Path, labels_csv: Path, min_confidence: float = 0.6
) -> dict[str, Any]:
    with labels_csv.open(newline="", encoding="utf-8") as handle:
        rows = [(r["file"], r["label"]) for r in csv.DictReader(handle)]
    confusion: Counter[tuple[str, str]] = Counter()
    published: Counter[str] = Counter()  # what the app would publish as a reliable report
    skipped = []
    mistakes = []
    for file, truth in rows:
        try:
            result = classifier.classify((images / file).read_bytes())
        except (InvalidImageError, OSError):
            skipped.append(file)
            continue
        confusion[(truth, result.label)] += 1
        if result.is_event and result.confidence >= min_confidence:
            published["right_event" if result.label == truth else f"from_{truth}"] += 1
        if truth != result.label:
            mistakes.append(
                {
                    "file": file,
                    "truth": truth,
                    "predicted": result.label,
                    "confidence": result.confidence,
                }
            )

    total = sum(confusion.values())
    correct = sum(n for (t, p), n in confusion.items() if t == p)
    per_class = {}
    for label in LABELS:
        support = sum(n for (t, _), n in confusion.items() if t == label)
        predicted = sum(n for (_, p), n in confusion.items() if p == label)
        hits = confusion[(label, label)]
        per_class[label] = {
            "support": support,
            "recall": round(hits / support, 3) if support else None,
            "precision": round(hits / predicted, 3) if predicted else None,
        }
    event_truth = sum(n for (t, _), n in confusion.items() if t in EVENT_LABELS)
    event_detected = sum(
        n for (t, p), n in confusion.items() if t in EVENT_LABELS and p in EVENT_LABELS
    )
    false_alarms = sum(n for (t, p), n in confusion.items() if t == "ninguno" and p in EVENT_LABELS)
    none_truth = sum(n for (t, _), n in confusion.items() if t == "ninguno")
    return {
        "photos": total,
        "skipped": skipped,
        "accuracy": round(correct / total, 3) if total else None,
        "per_class": per_class,
        "event_vs_none": {
            "events_detected_as_some_event": f"{event_detected}/{event_truth}",
            "normal_photos_flagged_as_event": f"{false_alarms}/{none_truth}",
        },
        f"published_as_reliable_at_{min_confidence}": {
            "events_with_the_right_class": f"{published['right_event']}/{event_truth}",
            "normal_photos": f"{published['from_ninguno']}/{none_truth}",
        },
        "confusion": {f"{t}->{p}": n for (t, p), n in sorted(confusion.items())},
        "mistakes": mistakes,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--labels", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, default=DATA_DIR / "models" / "photo")
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()
    report = evaluate(PhotoClassifier(args.model_dir), args.images, args.labels)
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
