# Local AI Image Detector

A Manifest V3 Chrome extension that analyzes visible webpage images on-device with a packaged Sentry ConvNeXt Small ONNX model. It never sends image data to a detector API and never downloads a replacement model.

## Clean-source build

Requirements: Node.js 20+ and npm.

```sh
npm ci
npm run typecheck
npm test
npm run lint
npm run build
```

`npm ci` installs exactly from `package-lock.json`. A development build intentionally succeeds without the large model and prints `MODEL ABSENT`; the loaded extension then displays a clear model-missing error rather than downloading anything. `npm run release` is stricter and refuses to create a release unless the verified model is present and the clean-profile Chrome smoke test passes (set `CHROME_PATH` if Chrome is not installed in a standard location).

### Supply and verify the model

A separate authorized conversion process must produce an FP32 ONNX file at:

`public/models/sentry-convnext-small.onnx`

Set its lowercase SHA-256 in `public/models/model-metadata.json`, then run:

```sh
npm run verify:model
npm run build
```

The reproducible conversion lane, pinned Python dependencies, source checkpoint downloader/hash verification, and exact commands are documented in [`model-work/README.md`](model-work/README.md). These are build-time Python tools, never extension runtime dependencies. The released FP32 artifact is 197,976,412 bytes with SHA-256 `f368050f9ff804b59ab6610ba5c30393054f32a9b407f0e505089022fbee48b4`; PyTorch-to-ONNX maximum absolute logit error was `1.6689301e-6`. Experimental static INT8 was rejected because real-image testing found material logit drift despite favorable synthetic parity; releases intentionally use FP32. This parity evidence is not an accuracy benchmark. The graph accepts `[batch,3,224,224]` float32 NCHW and outputs `[batch,2]` logits: class 0 fake, class 1 real. Never substitute or download another model silently.

## Load unpacked

1. Build and verify the model as above.
2. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist/`.
3. Visit an HTTP(S) page. Visible qualifying images receive compact overlay badges.
4. Use the toolbar popup for model/backend/offline status and a per-site pause control.

The extension asks for all HTTP(S) hosts because cross-origin page images must be fetched in extension context. It rejects literal loopback, link-local, and private-network targets and redirects; see [compliance details](docs/COMPLIANCE.md).

## Detection and exact rule

Preprocessing is RGB, resize shortest side to 256, center crop 224, float32 NCHW, normalized with means `[123.675/255, 116.28/255, 103.53/255]` and standard deviations `[58.395/255, 57.12/255, 57.375/255]`. Softmax over `[fake, real]` produces raw fake probability `p`.

The displayed operating-point score is:

`sigmoid(logit(p) + 10.02739302028289)`

The decision is **AI-generated exactly when calibrated score >= 0.65**; otherwise it is **likely real**. The offset was derived during development from the separately published `lynote-ai/ai-image-detector` Sentry Tiny-GenImage calibration report; its upstream commit was not pinned, so treat this as weak provenance rather than a new independent calibration study. This transformation is grounded only as a public-validation operating point. It is not proof of origin or a perfectly calibrated posterior probability. Domain shift, resizing, compression, screenshots, editing, new generators, and benchmark composition can produce false positives/negatives. This project does **not** claim to pass a private bounty benchmark.

## Architecture

- **Content script:** observes ordinary `<img>` elements after load and through lazy/dynamic insertion using `IntersectionObserver` and `MutationObserver`; enforces minimum size, stable per-element/source deduplication, a 64-item queue, and idempotent accessible overlays. Only intersecting/near-visible images are analyzed by default.
- **Service worker:** owns routing, pause status, bounded HTTP(S) acquisition, and creation of the packaged offscreen document. It omits credentials, limits redirects to three, checks type, applies a 15-second timeout and 12 MiB cap, and returns structured errors.
- **Offscreen document:** decodes with a 40-megapixel cap, uses high-quality deterministic browser resizing, preprocesses, and runs ONNX Runtime Web through packaged single-thread WASM with explicit `ort/` paths. WebGPU was deliberately disabled after golden-image testing found material score drift from CPU/WASM for this graph; accuracy takes priority over an unsafe speedup.
- **Popup:** reports model/backend/offline state and controls pause for the active origin.

All executable JS and WASM are packaged under `dist/`; there are no remote scripts, imports, analytics, or cloud/server inference. Web image acquisition can still contact the image's existing host. Blob/data bytes are captured in the content-script origin under strict limits.

## Offline verification and releases

```sh
npm run verify:dist
npm run release
```

`verify:dist` checks required MV3 assets, model hash/size, packaged ORT WASM, license/notices, CSP, and absence of remote executable references/eval. For a practical offline check, load a model-bearing build, disconnect networking, open a previously saved local HTML page containing data/blob images, and confirm inference still works (ordinary `file:` pages are not injected by the default manifest). DevTools should show no detector API traffic.

`npm run release` rebuilds and creates deterministic `release/local-ai-image-detector.zip` plus `release/SHA256SUMS.txt`. Repeated releases from identical inputs have fixed entry order, timestamps, modes, and compression settings.

## Tests and demo

`npm test` covers calibration/threshold equality, candidate/queue/dedup policy, bounded acquisition validation, and manifest privacy/CSP invariants. `fixtures/demo.html` is a manual page; serve it using any development-only static server. Its remote images are third-party test content and require network access.

After `npm run build`, run a real headless-Chrome smoke test (initial image, dynamically inserted image, packaged WASM inference, badges, and popup status):

```sh
# Set this only when Chrome is not on a standard path.
CHROME_PATH=/path/to/chrome npm run smoke:extension
```

## Public benchmark evidence

The deployed FP32 ONNX artifact was evaluated on deterministic balanced samples from all four Tiny-GenImage validation shards, without fitting calibration on those samples: **80.8125% balanced accuracy on 1,600 images at the required 0.65 rule** (sensitivity 80.625%, specificity 81.0%). See [`benchmarks/tiny-genimage-fp32-aggregate-1600.json`](benchmarks/tiny-genimage-fp32-aggregate-1600.json), component reports, and [`model-work/README.md`](model-work/README.md) for reproduction. Tiny-GenImage contains older, partly overlapping generator families and is not the private bounty benchmark; this result does not establish private-benchmark performance or robustness to current generators.

## Provenance, licensing, and privacy

Source code is MIT licensed; see [LICENSE](LICENSE). The model is Apache-2.0 according to its source model card and may carry terms distinct from this code. Review [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before conversion or distribution. Full privacy/threat-boundary analysis is in [docs/COMPLIANCE.md](docs/COMPLIANCE.md); executed gates and residual risks are recorded in [docs/VALIDATION.md](docs/VALIDATION.md).
