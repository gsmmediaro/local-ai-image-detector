# Compliance and privacy boundary

## Runtime behavior

The extension performs image acquisition and inference locally. It has no analytics, cloud inference, API endpoint, telemetry, advertising, native messaging, or update downloader. HTTP(S) image bytes are fetched by the extension service worker under declared host permissions; data/blob bytes are read in the page origin by the content script. Neither path sends image bytes to a new destination.

Host access is broad because pages can embed images from arbitrary HTTP(S) origins. Requests omit credentials, reject literal loopback/link-local/private-network hosts and redirects, manually follow at most three redirects, accept image content types only, and apply 15-second, 12 MiB, and 40-megapixel caps. The browser still contacts the image's hosting origin; “offline inference” does not mean that loading or refetching web images causes no network traffic.

## Threat boundary

The content script sees page image URLs and rendered dimensions. The service worker sees fetched bytes. The offscreen document decodes bytes and runs the packaged model. Extension storage contains only per-origin pause booleans. The browser implementation, operating system, page, image hosts, and extension distribution channel remain outside this project's trust boundary. The release pins WASM because browser WebGPU validation produced material score drift for this graph.

Malformed images and models are handled by browser decoders and ONNX Runtime; caps reduce, but cannot eliminate, resource-exhaustion risk. A compromised packaged dependency/model or extension update can access analyzed content under granted permissions. Users should verify release hashes and inspect source builds.

## CSP and packages

Manifest V3 extension pages allow only self-hosted scripts and `wasm-unsafe-eval`, which is needed for packaged WebAssembly. No remote scripts or runtime imports are permitted. Release archives include the project MIT license and third-party notices alongside the extension artifact. `npm run verify:dist` checks built JS/HTML for remote executable references and dynamic evaluation.

## Model and claims

The FP32 model is separately supplied. Verify its license and SHA-256 before packaging. Experimental INT8 was rejected after real-image testing showed material logit drift despite synthetic parity. The transformed output is a public-validation operating-point score, not forensic proof and not necessarily a calibrated posterior. The fixed decision is AI-generated exactly when score `>= 0.65`. No claim is made that any private bounty benchmark passes.
