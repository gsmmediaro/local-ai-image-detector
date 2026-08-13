#!/usr/bin/env python3
"""Evaluate the deployed ONNX artifact on a local Tiny-GenImage parquet shard.

This is build/evaluation tooling only. It is not used by the extension at runtime.
"""
from __future__ import annotations

import argparse
import io
import json
import math
import random
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
import pyarrow.parquet as pq
from PIL import Image

MEAN = np.array([123.675 / 255.0, 116.28 / 255.0, 103.53 / 255.0], dtype=np.float32)[:, None, None]
STD = np.array([58.395 / 255.0, 57.12 / 255.0, 57.375 / 255.0], dtype=np.float32)[:, None, None]
CALIBRATION_OFFSET = 10.02739302028289
THRESHOLD = 0.65
GENERATORS = ["Real", "ADM", "BigGAN", "GLIDE", "Midjourney", "SD14", "SD15", "VQDM", "Wukong"]


def sigmoid(x: float) -> float:
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    e = math.exp(x)
    return e / (1.0 + e)


def calibrated_score(raw: float) -> float:
    raw = min(1.0 - np.finfo(float).eps, max(np.finfo(float).eps, raw))
    return sigmoid(math.log(raw / (1.0 - raw)) + CALIBRATION_OFFSET)


def preprocess(raw: bytes) -> np.ndarray:
    with Image.open(io.BytesIO(raw)) as source:
        image = source.convert("RGB")
        width, height = image.size
        scale = 256.0 / min(width, height)
        resized = image.resize((round(width * scale), round(height * scale)), Image.Resampling.BICUBIC)
        left = (resized.width - 224) // 2
        top = (resized.height - 224) // 2
        crop = resized.crop((left, top, left + 224, top + 224))
        pixels = np.asarray(crop, dtype=np.float32).transpose(2, 0, 1) / 255.0
        return ((pixels - MEAN) / STD).astype(np.float32)


def image_bytes(value) -> bytes:
    if isinstance(value, dict):
        if value.get("bytes") is not None:
            return value["bytes"]
        if value.get("path"):
            return Path(value["path"]).read_bytes()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value)
    raise TypeError(f"Unsupported parquet image value: {type(value)!r}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("parquet", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("--max-per-class", type=int, default=200)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--seed", type=int, default=20260813)
    parser.add_argument("--dataset-id", required=True, help="Immutable dataset/revision/shard identifier stored in the report")
    parser.add_argument("--dataset-sha256", required=True, help="Expected SHA-256 of the local parquet shard")
    parser.add_argument("--model-sha256", required=True, help="Expected SHA-256 of the deployed ONNX graph")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()

    import hashlib
    def file_sha256(path: Path) -> str:
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()
    dataset_hash = file_sha256(args.parquet)
    model_hash = file_sha256(args.model)
    if dataset_hash != args.dataset_sha256.lower(): raise SystemExit(f"Dataset SHA-256 mismatch: {dataset_hash}")
    if model_hash != args.model_sha256.lower(): raise SystemExit(f"Model SHA-256 mismatch: {model_hash}")
    table = pq.read_table(args.parquet, columns=["image", "label", "generator"])
    rows = table.to_pylist()
    rng = random.Random(args.seed)
    by_class = {0: [], 1: []}
    for row in rows:
        by_class[int(row["label"])].append(row)
    selected = []
    for label in (0, 1):
        rng.shuffle(by_class[label])
        selected.extend(by_class[label][: args.max_per_class])
    rng.shuffle(selected)

    session = ort.InferenceSession(str(args.model), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    tp = tn = fp = fn = 0
    per_generator: dict[str, dict[str, int]] = {}
    predictions = []
    start = time.perf_counter()
    for offset in range(0, len(selected), args.batch_size):
        batch_rows = selected[offset : offset + args.batch_size]
        batch = np.stack([preprocess(image_bytes(row["image"])) for row in batch_rows])
        logits = session.run(None, {input_name: batch})[0]
        logits -= logits.max(axis=1, keepdims=True)
        probs = np.exp(logits)
        probs /= probs.sum(axis=1, keepdims=True)
        for row, probability in zip(batch_rows, probs[:, 0], strict=True):
            raw = float(probability)
            score = calibrated_score(raw)
            predicted = int(score >= THRESHOLD)
            truth = int(row["label"])
            generator = GENERATORS[int(row["generator"])]
            group = per_generator.setdefault(generator, {"n": 0, "correct": 0})
            group["n"] += 1
            group["correct"] += int(predicted == truth)
            if truth and predicted: tp += 1
            elif truth: fn += 1
            elif predicted: fp += 1
            else: tn += 1
            predictions.append({"truth": truth, "predicted": predicted, "generator": generator, "raw_fake_probability": raw, "operating_point_score": score})
    elapsed = time.perf_counter() - start
    sensitivity = tp / (tp + fn)
    specificity = tn / (tn + fp)
    report = {
        "dataset": args.dataset_id,
        "dataset_sha256": dataset_hash,
        "model": "public/models/sentry-convnext-small.onnx",
        "model_sha256": model_hash,
        "selection": {"seed": args.seed, "max_per_class": args.max_per_class, "algorithm": "Python random.Random shuffle per class, then prefix"},
        "n": len(selected),
        "n_real": tn + fp,
        "n_fake": tp + fn,
        "threshold": THRESHOLD,
        "calibration_offset": CALIBRATION_OFFSET,
        "balanced_accuracy": (sensitivity + specificity) / 2,
        "sensitivity": sensitivity,
        "specificity": specificity,
        "confusion": {"tp": tp, "tn": tn, "fp": fp, "fn": fn},
        "seconds": elapsed,
        "images_per_second": len(selected) / elapsed,
        "per_generator": {name: values | {"accuracy": values["correct"] / values["n"]} for name, values in per_generator.items()},
        "predictions": predictions,
        "limitations": "Public Tiny-GenImage validation shard; not the private bounty benchmark. Calibration was selected from a separate public report and is not re-fit here.",
    }
    encoded = json.dumps(report, indent=2) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(encoded, encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "predictions"}, indent=2))


if __name__ == "__main__":
    main()
