"""YAMNet AudioSet voice activity on the mix; never produces a vocal stem."""
import argparse, json, time
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly
from math import gcd
import onnxruntime as ort

p = argparse.ArgumentParser()
p.add_argument('--input', required=True)
p.add_argument('--output', required=True)
p.add_argument('--model', required=True)
a = p.parse_args()
started = time.perf_counter()
x, rate = sf.read(a.input, dtype='float32', always_2d=True)
duration = len(x) / rate
# A single channel avoids cancelling antiphase stereo material.
x = x[:, int(np.argmax(np.mean(x*x, axis=0)))]
g = gcd(rate, 16000)
x = resample_poly(x, 16000//g, rate//g).astype(np.float32)
opts = ort.SessionOptions()
opts.intra_op_num_threads = 2
s = ort.InferenceSession(a.model, sess_options=opts, providers=['CPUExecutionProvider'])
values = []
# 0.96 s receptive field; 0.48 s hop. Overlap chunks by one half-window.
hop = 7680
for at in range(0, len(x), hop*16):
    chunk = x[at:at+hop*17]
    if len(chunk) < hop*17:
        chunk = np.pad(chunk, (0, hop*17-len(chunk)))
    scores = s.run(['output_0'], {'waveform': chunk})[0][:16]
    # Speech, singing, choir, chant, synthetic singing, rap and humming.
    voice = np.max(scores[:, [0, 1, 2, 3, 24, 25, 26, 27, 28, 29, 30, 31, 32]], axis=1)
    for i, score in enumerate(voice):
        if at/16000+i*.48 < duration:
            values.append(round(float(score), 4))
result = {'version': 1, 'model': 'YAMNet-AudioSet-v1', 'hopSeconds': .48,
          'duration': duration, 'threshold': .004, 'scores': values,
          'elapsedSeconds': round(time.perf_counter()-started, 3)}
with open(a.output, 'w', encoding='utf-8') as f:
    json.dump(result, f)
