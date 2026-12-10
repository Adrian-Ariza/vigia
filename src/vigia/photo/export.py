"""Export CLIP's image encoder to ONNX and pre-compute the prompt embeddings.

Needs the heavy `photo-export` extra (torch, transformers, onnx). The runtime only needs
onnxruntime, numpy and Pillow.

Usage: vigia-export-photo-model [--out-dir data/models/photo]
"""

import argparse
import json
from pathlib import Path

import numpy as np

from vigia.config import DATA_DIR
from vigia.photo.prompts import CLASS_PROMPTS, LABELS, SEVERITY_PROMPTS

MODEL_ID = "openai/clip-vit-base-patch32"
MODEL_REVISION = "3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268"  # pinned for reproducibility
IMAGE_SIZE = 224


def _normalized(vectors: np.ndarray) -> np.ndarray:
    return vectors / np.linalg.norm(vectors, axis=-1, keepdims=True)


def export(out_dir: Path) -> Path:
    import torch
    from transformers import CLIPModel, CLIPTokenizer

    model = CLIPModel.from_pretrained(MODEL_ID, revision=MODEL_REVISION).eval()
    tokenizer = CLIPTokenizer.from_pretrained(MODEL_ID, revision=MODEL_REVISION)

    def embed(texts: tuple[str, ...]) -> np.ndarray:
        tokens = tokenizer(list(texts), padding=True, return_tensors="pt")
        with torch.no_grad():
            features = model.get_text_features(**tokens)
        if not isinstance(features, torch.Tensor):
            features = features.pooler_output
        mean = _normalized(features.numpy()).mean(axis=0)
        return mean / np.linalg.norm(mean)

    class ImageEncoder(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.clip = model

        def forward(self, pixel_values: torch.Tensor) -> torch.Tensor:
            features = self.clip.get_image_features(pixel_values=pixel_values)
            if not isinstance(features, torch.Tensor):
                features = features.pooler_output
            return features

    out_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = out_dir / "clip_image_encoder.onnx"
    torch.onnx.export(
        ImageEncoder().eval(),
        (torch.zeros(1, 3, IMAGE_SIZE, IMAGE_SIZE),),
        str(onnx_path),
        input_names=["pixel_values"],
        output_names=["image_embeds"],
        dynamic_axes={"pixel_values": {0: "batch"}, "image_embeds": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )

    class_embeddings = np.stack([embed(CLASS_PROMPTS[label]) for label in LABELS])
    severity = {
        f"{label}:{level}": embed(prompts)
        for label, levels in SEVERITY_PROMPTS.items()
        for level, prompts in levels.items()
    }
    np.savez(out_dir / "text_embeddings.npz", classes=class_embeddings, **severity)
    (out_dir / "meta.json").write_text(
        json.dumps(
            {
                "model_id": MODEL_ID,
                "revision": MODEL_REVISION,
                "labels": list(LABELS),
                "logit_scale": float(model.logit_scale.exp().item()),
                "image_size": IMAGE_SIZE,
            },
            indent=2,
        )
    )
    return onnx_path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=DATA_DIR / "models" / "photo")
    args = parser.parse_args()
    print(export(args.out_dir))


if __name__ == "__main__":
    main()
