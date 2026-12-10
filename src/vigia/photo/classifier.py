"""Runtime photo classifier: ONNX image encoder + pre-computed prompt embeddings."""

import io
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import numpy.typing as npt
import onnxruntime as ort
from PIL import Image, ImageOps, UnidentifiedImageError

from vigia.photo.prompts import EVENT_LABELS, LABELS, SEVERITIES, PhotoLabel, Severity

HEAD_FILE = "event_head.json"
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 40_000_000
CLIP_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
CLIP_STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)

FloatArray = npt.NDArray[np.float32]


class InvalidImageError(ValueError):
    pass


@dataclass(frozen=True)
class Classification:
    label: PhotoLabel
    confidence: float
    severity: Severity | None
    scores: dict[str, float]

    @property
    def is_event(self) -> bool:
        return self.label in EVENT_LABELS


def load_image(data: bytes) -> Image.Image:
    if not data:
        raise InvalidImageError("La imagen está vacía")
    if len(data) > MAX_IMAGE_BYTES:
        raise InvalidImageError("La imagen supera 8 MB")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in {"JPEG", "PNG", "WEBP"}:
                raise InvalidImageError("Formato no admitido; usa JPG, PNG o WEBP")
            if probe.width * probe.height > MAX_PIXELS:
                raise InvalidImageError("La imagen tiene demasiados píxeles")
            image = ImageOps.exif_transpose(probe).convert("RGB")
    except (UnidentifiedImageError, OSError) as error:
        raise InvalidImageError("El archivo no es una imagen válida") from error
    return image


def preprocess(image: Image.Image, size: int) -> FloatArray:
    """CLIP preprocessing: resize the short side, centre-crop, normalise, CHW."""
    scale = size / min(image.size)
    resized = image.resize(
        (max(size, round(image.width * scale)), max(size, round(image.height * scale))),
        Image.Resampling.BICUBIC,
    )
    left = (resized.width - size) // 2
    top = (resized.height - size) // 2
    cropped = resized.crop((left, top, left + size, top + size))
    array = np.asarray(cropped, dtype=np.float32) / 255.0
    array = (array - CLIP_MEAN) / CLIP_STD
    return array.transpose(2, 0, 1)[np.newaxis].astype(np.float32)


def _softmax(logits: FloatArray) -> FloatArray:
    shifted = np.exp(logits - np.max(logits))
    result: FloatArray = (shifted / shifted.sum()).astype(np.float32)
    return result


class PhotoClassifier:
    """CLIP image encoder + a trained linear head over the four classes.

    The head (event_head.json, see vigia.photo.head) decides the class. Without it the
    classifier falls back to CLIP zero-shot with the text prompts. Severity is always
    zero-shot, because there is no labelled severity data.
    """

    def __init__(self, model_dir: Path, use_head: bool = True) -> None:
        meta = json.loads((model_dir / "meta.json").read_text())
        if tuple(meta["labels"]) != LABELS:
            raise ValueError("Photo model labels do not match the code; re-export the model")
        self._image_size = int(meta["image_size"])
        self._logit_scale = float(meta["logit_scale"])
        self._encoder_path = model_dir / "clip_image_encoder.onnx"
        self._session: ort.InferenceSession | None = None  # loaded on first use (350 MB)
        embeddings = np.load(model_dir / "text_embeddings.npz")
        self._classes: FloatArray = embeddings["classes"].astype(np.float32)
        self._severity: dict[str, FloatArray] = {
            key: embeddings[key].astype(np.float32) for key in embeddings.files if ":" in key
        }
        self._head: tuple[FloatArray, FloatArray] | None = None
        head_path = model_dir / HEAD_FILE
        if use_head and head_path.exists():
            head = json.loads(head_path.read_text())
            if tuple(head["classes"]) != LABELS:
                raise ValueError(f"{HEAD_FILE} classes do not match the code; retrain the head")
            self._head = (
                np.array(head["coef"], dtype=np.float32),
                np.array(head["intercept"], dtype=np.float32),
            )

    @property
    def has_head(self) -> bool:
        return self._head is not None

    def embed(self, image: Image.Image) -> FloatArray:
        if self._session is None:
            self._session = ort.InferenceSession(
                str(self._encoder_path), providers=["CPUExecutionProvider"]
            )
        output = self._session.run(None, {"pixel_values": preprocess(image, self._image_size)})
        vector: FloatArray = np.asarray(output[0][0], dtype=np.float32)
        return vector / np.linalg.norm(vector)

    def zero_shot(self, vector: FloatArray) -> FloatArray:
        return _softmax(self._logit_scale * (self._classes @ vector))

    def probabilities(self, vector: FloatArray) -> FloatArray:
        if self._head is None:
            return self.zero_shot(vector)
        coef, intercept = self._head
        return _softmax((coef @ vector + intercept).astype(np.float32))

    def classify(self, data: bytes) -> Classification:
        return self.classify_image(load_image(data))

    def classify_image(self, image: Image.Image) -> Classification:
        return self.classify_vector(self.embed(image))

    def classify_vector(self, vector: FloatArray) -> Classification:
        probabilities = self.probabilities(vector)
        index = int(np.argmax(probabilities))
        label = LABELS[index]
        severity: Severity | None = None
        if label in EVENT_LABELS:
            severity_logits = np.array(
                [self._logit_scale * (self._severity[f"{label}:{s}"] @ vector) for s in SEVERITIES],
                dtype=np.float32,
            )
            severity = SEVERITIES[int(np.argmax(_softmax(severity_logits)))]
        scores: dict[str, float] = {
            name: round(float(p), 4) for name, p in zip(LABELS, probabilities, strict=True)
        }
        return Classification(
            label=label,
            confidence=round(float(probabilities[index]), 4),
            severity=severity,
            scores=scores,
        )
