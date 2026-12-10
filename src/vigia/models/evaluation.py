from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
from sklearn.metrics import average_precision_score, roc_auc_score


@dataclass(frozen=True)
class Scores:
    roc_auc: float
    pr_auc: float
    positives: int
    total: int

    @property
    def prevalence(self) -> float:
        return self.positives / self.total


def score(labels: npt.ArrayLike, predictions: npt.ArrayLike) -> Scores:
    y = np.asarray(labels)
    p = np.asarray(predictions, dtype=float)
    return Scores(
        roc_auc=round(float(roc_auc_score(y, p)), 4),
        pr_auc=round(float(average_precision_score(y, p)), 4),
        positives=int(y.sum()),
        total=int(y.size),
    )


def summarize(folds: Sequence[Scores]) -> dict[str, float]:
    roc = np.array([f.roc_auc for f in folds])
    pr = np.array([f.pr_auc for f in folds])
    prevalence = np.array([f.prevalence for f in folds])
    return {
        "roc_auc_mean": round(float(roc.mean()), 4),
        "roc_auc_std": round(float(roc.std()), 4),
        "pr_auc_mean": round(float(pr.mean()), 4),
        "pr_auc_std": round(float(pr.std()), 4),
        "prevalence_mean": round(float(prevalence.mean()), 4),
    }


def precision_recall_at(
    labels: npt.ArrayLike, predictions: npt.ArrayLike, threshold: float
) -> dict[str, float]:
    y = np.asarray(labels).astype(bool)
    flagged = np.asarray(predictions, dtype=float) >= threshold
    true_positives = int((flagged & y).sum())
    flagged_count = int(flagged.sum())
    positive_count = int(y.sum())
    return {
        "threshold": round(float(threshold), 6),
        "flagged_share": round(float(flagged.mean()), 4),
        "precision": round(true_positives / flagged_count, 4) if flagged_count else 0.0,
        "recall": round(true_positives / positive_count, 4) if positive_count else 0.0,
    }
