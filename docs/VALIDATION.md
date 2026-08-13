# Validation record

This record distinguishes verified release evidence from unresolved private-benchmark risk.

## Source/build gates

Validated on Windows with Node 24 (project minimum is Node 20):

- `npm ci` — passed; exact `package-lock.json` present.
- `npm run verify:model` — passed; 197,976,412 bytes, SHA-256 `f368050f9ff804b59ab6610ba5c30393054f32a9b407f0e505089022fbee48b4`.
- `npm run typecheck` — passed.
- `npm test` — 3 files, 9 tests passed.
- `npm run lint` — passed with zero warnings.
- `npm run build` — passed; MV3 artifact and packaged WASM audited.
- `npm audit` — zero known vulnerabilities after pinned build-tool updates.
- `npm run release` twice from identical inputs — identical deterministic archive/hash output. Release now gates on the verified model and Chrome smoke; set `CHROME_PATH` when Chrome is non-standard.

The build was also exercised with the model temporarily absent: build succeeded and the extension exposed the intended model-missing state instead of downloading a substitute.

## Real Chrome product smoke

`npm run smoke:extension` launches an unpacked MV3 extension in a clean temporary Chrome profile, serves an initial and dynamically inserted local PNG, waits for two content-script badges, exercises the packaged model through the offscreen document, checks the popup, and verifies a golden score range.

Observed with Chrome 147:

```text
badges: Likely real 22.5%, Likely real 22.5%
Model: ready
Backend: wasm
Inference: on-device
```

CPU ONNX Runtime scored the same fixture at 22.34%; the smoke accepts 18–28% to allow bounded decoder/version variation. This gate caught and fixed two real integration defects before release: an ESM import in a classic MV3 content script and missing packaged ORT `.mjs` runtime assets.

WebGPU is not used in the release. A Chrome comparison produced a materially different score for the same golden fixture (about 69.8% versus CPU/WASM 22–24%), crossing the 65% decision boundary. The release therefore pins packaged WASM until a graph/runtime combination passes parity tests.

## Public model evidence

The deployed FP32 graph was evaluated directly on 1,600 deterministic balanced samples across all four Tiny-GenImage validation shards at the fixed score threshold 0.65:

- balanced accuracy: **0.808125**
- sensitivity: **0.80625**
- specificity: **0.81**
- confusion: TP 645, TN 648, FP 152, FN 155

Evidence: `benchmarks/tiny-genimage-fp32-aggregate-1600.json` and four component reports with shard hashes and deterministic selection parameters. Calibration was not fit on those 1,600 samples; the offset came from the separately published `lynote-ai/ai-image-detector` Sentry Tiny-GenImage calibration report, whose upstream commit was not pinned.

## Residual risks

- This is not the maintainers' private benchmark. Tiny-GenImage contains older generators and overlapping source families.
- ADM and VQDM are weak public slices (60.1% and 53.3% fake recall respectively); new commercial generators may be harder.
- Authenticated/hotlink-protected images can fail because image acquisition intentionally omits credentials.
- Browser decode differences can move borderline scores; the golden smoke bounds one reproducible PNG path, not every codec/device.
- The Sentry model is Apache-2.0 per its model card while project-authored source is MIT; maintainers should confirm that compatible third-party model licensing meets the bounty's interpretation.
