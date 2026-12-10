"""Train a flood detector on top of CLIP image embeddings (a "linear probe").

Expects the AlleyFloodNet layout: <root>/{train,test}/{flooded,non_flooded}/*.jpg.
The test split is only used once, for the final report.

Usage: vigia-train-flood-head --data DIR
"""

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, precision_score, recall_score
from sklearn.model_selection import GridSearchCV, StratifiedKFold

from vigia.config import DATA_DIR
from vigia.photo.classifier import PhotoClassifier, load_image
from vigia.photo.prompts import LABELS

CLASSES = {"flooded": 1, "non_flooded": 0}
SEED = 42


def embed_split(
    classifier: PhotoClassifier, root: Path, split: str
) -> tuple[npt.NDArray[np.float32], npt.NDArray[np.int_]]:
    vectors, labels = [], []
    for folder, label in CLASSES.items():
        for path in sorted((root / split / folder).glob("*")):
            if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            vectors.append(classifier.embed(load_image(path.read_bytes())))
            labels.append(label)
    if not vectors:
        raise FileNotFoundError(f"No images found in {root / split}")
    return np.stack(vectors), np.array(labels)


def _binary(y: npt.NDArray[np.int_], p: npt.NDArray[np.int_]) -> dict[str, float]:
    return {
        "accuracy": round(float(accuracy_score(y, p)), 3),
        "precision": round(float(precision_score(y, p, zero_division=0)), 3),
        "recall": round(float(recall_score(y, p, zero_division=0)), 3),
    }


def train(data: Path, model_dir: Path) -> dict[str, Any]:
    classifier = PhotoClassifier(model_dir, use_flood_head=False)
    X_train, y_train = embed_split(classifier, data, "train")
    X_test, y_test = embed_split(classifier, data, "test")

    search = GridSearchCV(
        LogisticRegression(max_iter=2000),
        {"alpha": [0.1, 0.3, 1.0, 3.0, 10.0]},
        cv=StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED),
        scoring="accuracy",
    ).fit(X_train, y_train)
    head = search.best_estimator_
    head_pred = head.predict(X_test)

    # Zero-shot baseline on the same test photos: "flooded" when CLIP's top class is inundacion.
    flood_index = LABELS.index("inundacion")
    zero_shot_pred = np.array(
        [int(np.argmax(classifier.zero_shot(v)) == flood_index) for v in X_test]
    )

    (model_dir / "flood_head.json").write_text(
        json.dumps(
            {
                "coef": [float(c) for c in head.coef_[0]],
                "intercept": float(head.intercept_[0]),
                "trained_on": "AlleyFloodNet compact subset (160 train images)",
                "alpha": float(search.best_params_["alpha"]),
            }
        )
    )
    report = {
        "train_images": len(y_train),
        "test_images": len(y_test),
        "cross_validation_accuracy": round(float(search.best_score_), 3),
        "best_alpha": float(search.best_params_["alpha"]),
        "test_flood_head": _binary(y_test, head_pred),
        "test_zero_shot_baseline": _binary(y_test, zero_shot_pred),
    }
    (model_dir / "flood_head_report.json").write_text(json.dumps(report, indent=2))
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, default=DATA_DIR / "models" / "photo")
    args = parser.parse_args()
    print(json.dumps(train(args.data, args.model_dir), indent=2))


if __name__ == "__main__":
    main()
