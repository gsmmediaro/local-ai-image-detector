from __future__ import annotations
import argparse
from pathlib import Path
import numpy as np
import onnxruntime as ort


def softmax(x: np.ndarray) -> np.ndarray:
    x = x - np.max(x, axis=-1, keepdims=True)
    e = np.exp(x)
    return e / np.sum(e, axis=-1, keepdims=True)


def main():
    p=argparse.ArgumentParser();p.add_argument('fp32',type=Path);p.add_argument('int8',type=Path);a=p.parse_args()
    s1=ort.InferenceSession(str(a.fp32),providers=['CPUExecutionProvider']);s2=ort.InferenceSession(str(a.int8),providers=['CPUExecutionProvider'])
    rng=np.random.default_rng(20260813); diffs=[]; labels=0
    for i in range(32):
        # normalized structured image-like samples
        x=rng.uniform(-2.1,2.6,size=(1,3,224,224)).astype(np.float32)
        f=s1.run(None,{'input':x})[0];q=s2.run(None,{'input':x})[0]
        pf=softmax(f)[0,0];pq=softmax(q)[0,0];diffs.append(abs(float(pf-pq)));labels+=int(np.argmax(f)==np.argmax(q))
    print({'mean_probability_abs_error':sum(diffs)/len(diffs),'max_probability_abs_error':max(diffs),'label_agreement':labels/32})

if __name__=='__main__':main()
