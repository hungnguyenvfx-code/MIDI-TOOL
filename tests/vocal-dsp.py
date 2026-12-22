"""DSP contract checks, run with .vocal-runtime/Scripts/python.exe."""
import sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import separate_vocal as vocal

length = vocal.HOP * (vocal.FRAMES - 1)
time = np.arange(length) / vocal.RATE
# Opposite polarity must survive the stereo packing; an impulse inside the
# retained band must return to its original sample, not shift by FFT padding.
left = (.3 * np.sin(2 * np.pi * 440 * time)).astype(np.float32)
mix = np.stack((left, -left))
restored = vocal.istft(vocal.stft(mix))
assert restored.shape == mix.shape
assert np.max(np.abs(restored[:, vocal.FFT:-vocal.FFT] - mix[:, vocal.FFT:-vocal.FFT])) < 1e-5
assert np.max(np.abs(restored[0] + restored[1])) < 1e-7
impulse = np.zeros((2, length), dtype=np.float32)
impulse[0, length // 2] = 1
impulse[1, length // 2 + 97] = .7
recovered = vocal.istft(vocal.stft(impulse))
assert np.argmax(np.abs(recovered[0])) == length // 2
assert np.argmax(np.abs(recovered[1])) == length // 2 + 97
assert np.isfinite(recovered).all()
print('Vocal DSP: STFT amplitude, stereo polarity and sample alignment passed')
