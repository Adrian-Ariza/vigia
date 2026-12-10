"""Train the photo classifier's head: a 4-class logistic regression on CLIP embeddings.

Training data:
- AlleyFloodNet (flooded -> inundacion, non_flooded -> ninguno). Both layouts are accepted:
  <root>/{train,test}/... (compact subset) and <root>/flood_{train,test}_/... (full set).
- Commons photos downloaded with vigia-fetch-commons-photos, restricted to the titles a
  person reviewed in data/photo_training/curation.json ("commons_train").

The regularisation (alpha) is chosen by 5-fold cross-validation on the training data only
(macro F1); classes are weighted by frequency because floods far outnumber the others. The
AlleyFloodNet test split is used once, for the report. Evaluate on the Commons dev and
holdout sets afterwards with vigia-eval-photo.

Usage: vigia-train-photo-head --alleyfloodnet DIR --commons DIR
"""

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, precision_score, recall_score
from sklearn.model_selection import GridSearchCV, StratifiedKFold

from vigia.config import DATA_DIR, PROJECT_ROOT
from vigia.photo.classifier import HEAD_FILE, PhotoClassifier, load_image
from vigia.photo.prompts import LABELS, PhotoLabel

ALLEY_CLASSES: dict[str, PhotoLabel] = {"flooded": "inundacion", "non_flooded": "ninguno"}
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
ALPHA_GRID = [0.01, 0.033, 0.1, 0.33, 1.0, 3.3]  # alpha = 1/C, the regularisation strength
SEED = 42
CURATION = PROJECT_ROOT / "data" / "photo_training" / "curation.json"

Sample = tuple[Path, PhotoLabel]


def alleyfloodnet_split(root: Path, split: str) -> list[Sample]:
    folder = next(
        (root / name for name in (split, f"flood_{split}_") if (root / name).is_dir()), None
    )
    if folder is None:
        raise FileNotFoundError(f"No {split} split in {root}")
    return [
        (path, label)
        for name, label in ALLEY_CLASSES.items()
        for path in sorted((folder / name).iterdir())
        if path.suffix.lower() in IMAGE_SUFFIXES
    ]


def commons_samples(root: Path, curation: Path, key: str = "commons_train") -> list[Sample]:
    reviewed = json.loads(curation.read_text(encoding="utf-8"))[key]
    samples = [(root / item["file"], item["label"]) for item in reviewed]
    missing = [str(path) for path, _ in samples if not path.exists()]
    if missing:
        raise FileNotFoundError(f"{len(missing)} reviewed photos are missing, e.g. {missing[0]}")
    return samples


def embed(
    classifier: PhotoClassifier, samples: list[Sample]
) -> tuple[npt.NDArray[np.float32], npt.NDArray[np.str_]]:
    vectors = [classifier.embed(load_image(path.read_bytes())) for path, _ in samples]
    return np.stack(vectors), np.array([label for _, label in samples])


def _flood_metrics(
    truth: npt.NDArray[np.str_], predicted: npt.NDArray[np.str_]
) -> dict[str, float]:
    y = truth == "inundacion"
    p = predicted == "inundacion"
    return {
        "accuracy": round(float(accuracy_score(truth, predicted)), 3),
        "flood_precision": round(float(precision_score(y, p, zero_division=0)), 3),
        "flood_recall": round(float(recall_score(y, p, zero_division=0)), 3),
        "normal_photos_called_an_event": round(float(np.mean(predicted[~y] != "ninguno")), 3),
    }


def train(alley: Path, commons: Path, model_dir: Path, curation: Path = CURATION) -> dict[str, Any]:
    classifier = PhotoClassifier(model_dir, use_head=False)
    train_samples = alleyfloodnet_split(alley, "train") + commons_samples(commons, curation)
    test_samples = alleyfloodnet_split(alley, "test")
    X, y = embed(classifier, train_samples)
    X_test, y_test = embed(classifier, test_samples)

    search = GridSearchCV(
        LogisticRegression(max_iter=5000, class_weight="balanced"),
        {"alpha": ALPHA_GRID},
        cv=StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED),
        scoring="f1_macro",
    ).fit(X, y)
    head: LogisticRegression = search.best_estimator_
    order = [list(head.classes_).index(label) for label in LABELS]
    (model_dir / HEAD_FILE).write_text(
        json.dumps(
            {
                "classes": list(LABELS),
                "coef": head.coef_[order].round(6).tolist(),
                "intercept": head.intercept_[order].round(6).tolist(),
                "alpha": float(search.best_params_["alpha"]),
                "trained_on": "AlleyFloodNet train split + reviewed Wikimedia Commons photos",
            }
        )
    )

    zero_shot = np.array([LABELS[int(np.argmax(classifier.zero_shot(v)))] for v in X_test])
    report = {
        "train_images": dict(Counter(y.tolist())),
        "train_sources": {
            "alleyfloodnet": len(train_samples) - len(commons_samples(commons, curation)),
            "commons_reviewed": len(commons_samples(commons, curation)),
        },
        "cross_validation_macro_f1_by_alpha": {
            str(params["alpha"]): round(float(score), 3)
            for params, score in zip(
                search.cv_results_["params"], search.cv_results_["mean_test_score"], strict=True
            )
        },
        "best_alpha": float(search.best_params_["alpha"]),
        "alleyfloodnet_test_images": len(y_test),
        "alleyfloodnet_test_head": _flood_metrics(y_test, head.predict(X_test)),
        "alleyfloodnet_test_zero_shot": _flood_metrics(y_test, zero_shot),
    }
    (model_dir / "event_head_report.json").write_text(json.dumps(report, indent=2))
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--alleyfloodnet", type=Path, required=True)
    parser.add_argument("--commons", type=Path, required=True)
    parser.add_argument("--curation", type=Path, default=CURATION)
    parser.add_argument("--model-dir", type=Path, default=DATA_DIR / "models" / "photo")
    args = parser.parse_args()
    print(
        json.dumps(train(args.alleyfloodnet, args.commons, args.model_dir, args.curation), indent=2)
    )


if __name__ == "__main__":
    main()
