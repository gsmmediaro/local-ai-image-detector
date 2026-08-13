#!/usr/bin/env python3
"""Validate and aggregate balanced shard reports emitted by benchmark_parquet.py."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

REQUIRED_MODEL_SHA256 = "f368050f9ff804b59ab6610ba5c30393054f32a9b407f0e505089022fbee48b4"
REQUIRED_THRESHOLD = 0.65
REQUIRED_OFFSET = 10.02739302028289


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("reports", type=Path, nargs="+")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    reports = [json.loads(path.read_text(encoding="utf-8")) for path in args.reports]
    if len(reports) != 4: raise SystemExit("Exactly four validation shard reports are required")
    seen_datasets: set[str] = set()
    for report in reports:
        if report.get("model") != "public/models/sentry-convnext-small.onnx" or report.get("model_sha256") != REQUIRED_MODEL_SHA256:
            raise SystemExit("Component model identity mismatch")
        if report.get("threshold") != REQUIRED_THRESHOLD or report.get("calibration_offset") != REQUIRED_OFFSET:
            raise SystemExit("Component decision-rule mismatch")
        if report.get("n_real") != 200 or report.get("n_fake") != 200 or report.get("n") != 400:
            raise SystemExit("Component class/sample-count mismatch")
        if report.get("selection") != {"seed": 20260813, "max_per_class": 200, "algorithm": "Python random.Random shuffle per class, then prefix"}:
            raise SystemExit("Component sample-selection mismatch")
        if not isinstance(report.get("dataset_sha256"), str) or len(report["dataset_sha256"]) != 64:
            raise SystemExit("Component dataset hash missing")
        if report["dataset"] in seen_datasets: raise SystemExit("Duplicate component dataset")
        seen_datasets.add(report["dataset"])
        confusion = report["confusion"]
        if confusion["tp"] + confusion["fn"] != report["n_fake"] or confusion["tn"] + confusion["fp"] != report["n_real"]:
            raise SystemExit("Component confusion-count mismatch")

    confusion = {key: sum(report["confusion"][key] for report in reports) for key in ("tp", "tn", "fp", "fn")}
    sensitivity = confusion["tp"] / (confusion["tp"] + confusion["fn"])
    specificity = confusion["tn"] / (confusion["tn"] + confusion["fp"])
    groups: dict[str, dict[str, int | float]] = {}
    for report in reports:
        for name, values in report["per_generator"].items():
            group = groups.setdefault(name, {"n": 0, "correct": 0})
            group["n"] += values["n"]
            group["correct"] += values["correct"]
    for group in groups.values(): group["accuracy"] = group["correct"] / group["n"]
    aggregate = {
        "dataset": "TheKernel01/Tiny-GenImage validation, deterministic balanced samples across all 4 shards",
        "component_dataset_sha256": [report["dataset_sha256"] for report in reports],
        "model": "public/models/sentry-convnext-small.onnx",
        "model_sha256": REQUIRED_MODEL_SHA256,
        "n": sum(report["n"] for report in reports),
        "n_real": sum(report["n_real"] for report in reports),
        "n_fake": sum(report["n_fake"] for report in reports),
        "threshold": REQUIRED_THRESHOLD,
        "calibration_offset": REQUIRED_OFFSET,
        "calibration_provenance": "Operating point derived from the separately published ai-image-detector Sentry Tiny-GenImage calibration report (commit/revision not immutable upstream); the 1,600 samples here are evaluation-only and are not used to refit it.",
        "balanced_accuracy": (sensitivity + specificity) / 2,
        "sensitivity": sensitivity,
        "specificity": specificity,
        "confusion": confusion,
        "per_generator": groups,
        "component_reports": [str(path.as_posix()) for path in args.reports],
        "method": "Each hashed shard selects 200 real + 200 fake using Python random.Random seed 20260813; the deployed FP32 graph is evaluated at the fixed 0.65 rule.",
        "limitations": "Public Tiny-GenImage evidence only; not the private bounty benchmark. Browser runtime parity is validated separately by npm run smoke:extension."
    }
    args.output.write_text(json.dumps(aggregate, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in aggregate.items() if key != "per_generator"}, indent=2))


if __name__ == "__main__":
    main()
