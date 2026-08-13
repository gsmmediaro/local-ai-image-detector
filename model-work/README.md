# Model conversion and public evaluation

These scripts are build/evaluation tools only. The Chrome extension never runs Python.

## Rebuild the deployed FP32 graph

Python 3.12 was used for the recorded artifact.

```sh
python -m venv .venv-model
# Windows: .venv-model\Scripts\activate
# macOS/Linux: source .venv-model/bin/activate
python -m pip install -r model-work/requirements.txt
python model-work/download_source.py
python model-work/export_sentry.py \
  model-work/source/epoch_15.pth \
  public/models/sentry-convnext-small.onnx
npm run verify:model
```

`download_source.py` pins the Hugging Face revision, expected byte length, and source SHA-256. `export_sentry.py` maps the MMPretrain checkpoint keys into `timm` ConvNeXt Small, exports ONNX opset 18, checks the graph, and verifies PyTorch/ONNX numerical parity. The expected deployed artifact identity is recorded in `public/models/model-metadata.json`.

The checkpoint contains MMEngine metadata. `export_sentry.py` first attempts PyTorch's restricted `weights_only=True` loader, then uses normal checkpoint loading when required. Only run conversion on the pinned, hash-verified source checkpoint; normal PyTorch pickle loading is unsafe for untrusted files.

## Why the release is not INT8

`quantize_sentry.py` and `compare_sentry_onnx.py` preserve the rejected experiment for auditability. Synthetic tensor checks looked good, but real-image comparison found material logit changes. Do not package that quantized graph. The release intentionally uses FP32.

## Reproduce the public benchmark

Download all four Tiny-GenImage validation parquet shards from `TheKernel01/Tiny-GenImage`, then run one report per shard:

```sh
python model-work/benchmark_parquet.py \
  /path/to/validation-00000-of-00004.parquet \
  public/models/sentry-convnext-small.onnx \
  --max-per-class 200 --batch-size 8 --seed 20260813 \
  --dataset-id TheKernel01/Tiny-GenImage:data/validation-00000-of-00004.parquet \
  --dataset-sha256 9f9d4803045f2bcd4815f4381fef65b80d923d75104775c3435e452c85460558 \
  --model-sha256 f368050f9ff804b59ab6610ba5c30393054f32a9b407f0e505089022fbee48b4 \
  --output benchmarks/tiny-genimage-fp32-shard0-400.json
```

Repeat for shards 1–3 with the dataset hashes recorded in the checked-in component reports, then reproduce the aggregate:

```sh
python model-work/aggregate_benchmarks.py \
  benchmarks/tiny-genimage-fp32-shard0-400.json \
  benchmarks/tiny-genimage-fp32-shard1-400.json \
  benchmarks/tiny-genimage-fp32-shard2-400.json \
  benchmarks/tiny-genimage-fp32-shard3-400.json \
  --output benchmarks/tiny-genimage-fp32-aggregate-1600.json
```

The checked-in component and aggregate reports record immutable shard hashes, deterministic selection parameters, and 1,600 balanced samples evaluated directly against the deployed FP32 ONNX graph at the fixed 0.65 rule. The calibration offset came from the separately published `lynote-ai/ai-image-detector` Sentry Tiny-GenImage calibration report used during development; its upstream commit was not pinned, so that provenance weakness is explicit in the aggregate report rather than presented as an independent calibration study. Tiny-GenImage is CC-BY-NC-SA-4.0; no dataset images are redistributed here. The public result is evidence, not a claim about the private bounty benchmark or new generators.
