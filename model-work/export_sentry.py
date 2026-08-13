from __future__ import annotations

import argparse
from pathlib import Path
import numpy as np
import torch
import timm


def convert_state_dict(state_dict: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    converted: dict[str, torch.Tensor] = {}
    for key, value in state_dict.items():
        if not key.startswith(("backbone.", "head.")):
            continue
        new_key = key
        new_key = new_key.replace("backbone.downsample_layers.0.0.", "stem.0.")
        new_key = new_key.replace("backbone.downsample_layers.0.1.", "stem.1.")
        for stage_index in range(1, 4):
            new_key = new_key.replace(
                f"backbone.downsample_layers.{stage_index}.0.",
                f"stages.{stage_index}.downsample.0.",
            )
            new_key = new_key.replace(
                f"backbone.downsample_layers.{stage_index}.1.",
                f"stages.{stage_index}.downsample.1.",
            )
        for stage_index in range(4):
            new_key = new_key.replace(
                f"backbone.stages.{stage_index}.",
                f"stages.{stage_index}.blocks.",
            )
        new_key = new_key.replace(".depthwise_conv.", ".conv_dw.")
        new_key = new_key.replace(".pointwise_conv1.", ".mlp.fc1.")
        new_key = new_key.replace(".pointwise_conv2.", ".mlp.fc2.")
        new_key = new_key.replace("backbone.norm3.", "head.norm.")
        converted[new_key] = value
    return converted


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    model = timm.create_model("convnext_small", pretrained=False, num_classes=2)
    try:
        checkpoint = torch.load(args.checkpoint, map_location="cpu", weights_only=True)
    except Exception as exc:
        print(f"weights_only load failed: {exc}")
        checkpoint = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
    state_dict = checkpoint["state_dict"] if isinstance(checkpoint, dict) and "state_dict" in checkpoint else checkpoint
    converted = convert_state_dict(state_dict)
    missing, unexpected = model.load_state_dict(converted, strict=False)
    required_missing = [key for key in missing if not key.startswith("head.norm")]
    if required_missing or unexpected:
        raise RuntimeError(f"state mismatch missing={required_missing[:20]} unexpected={unexpected[:20]}")
    model.eval()

    args.output.parent.mkdir(parents=True, exist_ok=True)
    example = torch.zeros(1, 3, 224, 224, dtype=torch.float32)
    torch.onnx.export(
        model,
        (example,),
        str(args.output),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=18,
        do_constant_folding=True,
        dynamo=False,
    )

    import onnx
    import onnxruntime as ort

    onnx.checker.check_model(onnx.load(str(args.output)))
    session = ort.InferenceSession(str(args.output), providers=["CPUExecutionProvider"])
    x = np.random.default_rng(7).normal(size=(1, 3, 224, 224)).astype(np.float32)
    with torch.inference_mode():
        expected = model(torch.from_numpy(x)).numpy()
    actual = session.run(None, {"input": x})[0]
    max_abs = float(np.max(np.abs(expected - actual)))
    print(f"exported={args.output} bytes={args.output.stat().st_size} max_abs_error={max_abs:.8g}")
    if max_abs > 1e-4:
        raise RuntimeError(f"ONNX parity error too high: {max_abs}")


if __name__ == "__main__":
    main()
