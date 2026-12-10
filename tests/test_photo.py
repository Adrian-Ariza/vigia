import json
from pathlib import Path

import numpy as np
import pytest

from vigia.photo.classifier import HEAD_FILE, PhotoClassifier
from vigia.photo.commons import NOT_FROM_THE_GROUND, licence_allowed, plain_text
from vigia.photo.head import alleyfloodnet_split, commons_samples
from vigia.photo.prompts import LABELS, SEVERITIES

DIM = 8


def _unit(index: int) -> np.ndarray:
    vector = np.zeros(DIM, dtype=np.float32)
    vector[index] = 1.0
    return vector


def _model_dir(tmp_path: Path, with_head: bool) -> Path:
    """A model folder without the ONNX encoder: enough to test the decision logic."""
    (tmp_path / "meta.json").write_text(
        json.dumps({"labels": list(LABELS), "logit_scale": 100.0, "image_size": 224})
    )
    arrays = {"classes": np.stack([_unit(i) for i in range(len(LABELS))])}
    for label in LABELS[:-1]:
        for severity in SEVERITIES:
            arrays[f"{label}:{severity}"] = _unit(4 + SEVERITIES.index(severity))
    np.savez(tmp_path / "text_embeddings.npz", **arrays)
    if with_head:
        # The head reads dimension 6 as "fire", whatever zero-shot says.
        coef = np.zeros((len(LABELS), DIM))
        coef[LABELS.index("incendio"), 6] = 20.0
        coef[LABELS.index("ninguno"), :4] = 5.0
        (tmp_path / HEAD_FILE).write_text(
            json.dumps({"classes": list(LABELS), "coef": coef.tolist(), "intercept": [0.0] * 4})
        )
    return tmp_path


def test_head_decides_the_class_and_reports_its_probabilities(tmp_path: Path) -> None:
    classifier = PhotoClassifier(_model_dir(tmp_path, with_head=True))
    assert classifier.has_head
    fire = _unit(6) + 0.3 * _unit(5)
    result = classifier.classify_vector(fire / np.linalg.norm(fire))
    assert result.label == "incendio"
    assert result.is_event
    assert result.severity == "grave"  # severity stays zero-shot
    assert set(result.scores) == set(LABELS)
    assert result.confidence == max(result.scores.values())

    landscape = classifier.classify_vector(_unit(0))  # zero-shot alone would say derrumbe
    assert landscape.label == "ninguno"
    assert landscape.severity is None


def test_without_a_head_the_classifier_falls_back_to_zero_shot(tmp_path: Path) -> None:
    classifier = PhotoClassifier(_model_dir(tmp_path, with_head=False))
    assert not classifier.has_head
    assert classifier.classify_vector(_unit(1)).label == "inundacion"


def test_head_with_other_classes_is_rejected(tmp_path: Path) -> None:
    model_dir = _model_dir(tmp_path, with_head=True)
    head = json.loads((model_dir / HEAD_FILE).read_text())
    head["classes"] = ["a", "b", "c", "d"]
    (model_dir / HEAD_FILE).write_text(json.dumps(head))
    with pytest.raises(ValueError):
        PhotoClassifier(model_dir)


@pytest.mark.parametrize(
    ("licence", "allowed"),
    [
        ("CC BY-SA 4.0", True),
        ("CC BY 2.0", True),
        ("Public domain", True),
        ("CC0", True),
        ("CC BY-NC 2.0", False),
        ("CC BY-NC-SA 4.0", False),
        ("CC BY-ND 3.0", False),
        ("All rights reserved", False),
        ("", False),
    ],
)
def test_only_licences_that_allow_reuse_are_kept(licence: str, allowed: bool) -> None:
    assert licence_allowed(licence) is allowed


def test_satellite_and_map_titles_are_skipped() -> None:
    assert NOT_FROM_THE_GROUND.search("File:Fires in Bolivia MODIS 2019.jpg")
    assert NOT_FROM_THE_GROUND.search("File:Mapa de incendios.png")
    assert not NOT_FROM_THE_GROUND.search("File:Incendio forestal en Pamplona.jpg")


def test_author_html_is_flattened() -> None:
    assert plain_text('<a href="x">Ana &amp; Luis</a>\n') == "Ana & Luis"


def test_both_alleyfloodnet_layouts_are_read(tmp_path: Path) -> None:
    for root, split in ((tmp_path / "compact", "train"), (tmp_path / "full", "flood_train_")):
        for folder in ("flooded", "non_flooded"):
            (root / split / folder).mkdir(parents=True)
            (root / split / folder / "a.jpg").write_bytes(b"x")
        (root / split / "flooded" / "notes.txt").write_text("skip me")
        samples = alleyfloodnet_split(root, "train")
        assert sorted(label for _, label in samples) == ["inundacion", "ninguno"]
    with pytest.raises(FileNotFoundError):
        alleyfloodnet_split(tmp_path / "compact", "test")


def test_reviewed_commons_photos_must_exist(tmp_path: Path) -> None:
    curation = tmp_path / "curation.json"
    curation.write_text(
        json.dumps(
            {
                "commons_train": [
                    {"title": "File:x.jpg", "label": "incendio", "file": "incendio/x.jpg"}
                ]
            }
        )
    )
    with pytest.raises(FileNotFoundError):
        commons_samples(tmp_path, curation)
    (tmp_path / "incendio").mkdir()
    (tmp_path / "incendio" / "x.jpg").write_bytes(b"x")
    assert commons_samples(tmp_path, curation) == [(tmp_path / "incendio" / "x.jpg", "incendio")]
