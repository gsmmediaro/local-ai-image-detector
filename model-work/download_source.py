#!/usr/bin/env python3
"""Download and verify the pinned Sentry source checkpoint (build-time only)."""
from __future__ import annotations

import argparse
import hashlib
import urllib.request
from pathlib import Path

URL = "https://huggingface.co/InfImagine/Sentry_image_models/resolve/6410dbb09d42187e25af1cca371fac25b1ea8263/convnext_small_4xb256_fake5m-lr4e-4/epoch_15.pth"
SHA256 = "881567eae26008aae030e869c75d4d56b774d7e4e69d5b196496044b10357649"
BYTES = 798_151_136


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path, nargs="?", default=Path("model-work/source/epoch_15.pth"))
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if not args.output.exists():
        partial = args.output.with_suffix(args.output.suffix + ".partial")
        with urllib.request.urlopen(URL) as response, partial.open("wb") as target:
            while chunk := response.read(1024 * 1024):
                target.write(chunk)
        partial.replace(args.output)
    actual_size = args.output.stat().st_size
    actual_hash = sha256(args.output)
    if actual_size != BYTES or actual_hash != SHA256:
        raise SystemExit(f"Source checkpoint verification failed: bytes={actual_size}, sha256={actual_hash}")
    print(f"Verified source checkpoint: {args.output} ({actual_size} bytes, sha256 {actual_hash})")


if __name__ == "__main__":
    main()
