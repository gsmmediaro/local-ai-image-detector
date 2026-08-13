from __future__ import annotations

import argparse
from pathlib import Path
import numpy as np
from onnxruntime.quantization import (
    CalibrationDataReader,
    CalibrationMethod,
    QuantFormat,
    QuantType,
    quantize_static,
)

MEAN = np.array([123.675 / 255.0, 116.28 / 255.0, 103.53 / 255.0], dtype=np.float32)[:, None, None]
STD = np.array([58.395 / 255.0, 57.12 / 255.0, 57.375 / 255.0], dtype=np.float32)[:, None, None]


class SyntheticNaturalReader(CalibrationDataReader):
    """Deterministic structured calibration tensors spanning natural-image ranges."""

    def __init__(self, count: int = 64):
        rng = np.random.default_rng(20260813)
        self.samples: list[dict[str, np.ndarray]] = []
        yy, xx = np.mgrid[0:224, 0:224].astype(np.float32)
        xx /= 223.0
        yy /= 223.0
        for index in range(count):
            # Low-frequency color fields plus bounded texture; closer to images than white noise.
            base = rng.uniform(0.05, 0.95, size=(3, 1, 1)).astype(np.float32)
            gx = rng.uniform(-0.55, 0.55, size=(3, 1, 1)).astype(np.float32)
            gy = rng.uniform(-0.55, 0.55, size=(3, 1, 1)).astype(np.float32)
            freq = int(rng.integers(1, 12))
            phase = rng.uniform(0, 2 * np.pi, size=(3, 1, 1)).astype(np.float32)
            wave = 0.12 * np.sin(2 * np.pi * freq * (xx[None] + yy[None]) + phase)
            noise = rng.normal(0, 0.035, size=(3, 224, 224)).astype(np.float32)
            image = np.clip(base + gx * (xx[None] - 0.5) + gy * (yy[None] - 0.5) + wave + noise, 0, 1)
            if index < 4:
                image = np.full_like(image, index / 3.0)
            tensor = ((image - MEAN) / STD)[None].astype(np.float32)
            self.samples.append({"input": tensor})
        self.iterator = iter(self.samples)

    def get_next(self):
        return next(self.iterator, None)

    def rewind(self):
        self.iterator = iter(self.samples)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    quantize_static(
        model_input=str(args.input),
        model_output=str(args.output),
        calibration_data_reader=SyntheticNaturalReader(),
        quant_format=QuantFormat.QDQ,
        per_channel=True,
        reduce_range=False,
        activation_type=QuantType.QUInt8,
        weight_type=QuantType.QInt8,
        calibrate_method=CalibrationMethod.Percentile,
        op_types_to_quantize=["Conv", "MatMul", "Gemm"],
        extra_options={
            "ActivationSymmetric": False,
            "WeightSymmetric": True,
            "CalibPercentile": 99.999,
        },
    )
    print(f"quantized={args.output} bytes={args.output.stat().st_size}")


if __name__ == "__main__":
    main()
