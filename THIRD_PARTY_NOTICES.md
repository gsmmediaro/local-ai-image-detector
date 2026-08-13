# Third-party notices

## ONNX Runtime Web

This project packages `onnxruntime-web`, Copyright (c) Microsoft Corporation, under the MIT License. The complete license text is included at `THIRD_PARTY_LICENSES/ONNX_RUNTIME_MIT.txt`.

## Sentry AI model

The packaged FP32 `sentry-convnext-small.onnx` is converted from `InfImagine/Sentry_image_models` revision `6410dbb09d42187e25af1cca371fac25b1ea8263`, checkpoint `convnext_small_4xb256_fake5m-lr4e-4/epoch_15.pth`. The source model card identifies Apache-2.0; the complete license text is included at `THIRD_PARTY_LICENSES/SENTRY_MODEL_APACHE-2.0.txt` and must be preserved when redistributing. Exact source/artifact hashes and graph details are recorded in `public/models/model-metadata.json`, and conversion/quantization/comparison tooling is under `model-work/`. Confirm upstream terms independently; a hash verifies identity, not redistribution rights.

## Public benchmark dataset

The checked-in JSON reports were computed from `TheKernel01/Tiny-GenImage`, whose model card identifies CC-BY-NC-SA-4.0. No dataset images are redistributed in this repository; reports contain only labels, generator names, scores, and aggregate metrics.

## Build and test dependencies

Vite, TypeScript, ESLint, Vitest, typescript-eslint, Playwright Core, and yazl are development dependencies and retain their respective upstream licenses. `npm` lockfile metadata provides exact package identities.
