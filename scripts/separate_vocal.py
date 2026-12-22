"""CPU MDX vocal inference. No audio upload; stdout is JSON-line progress.

UVR-MDX-NET-Voc_FT: stereo 44100 Hz, hop=1024, periodic Hann,
centered STFT, channel order L.real/L.imag/R.real/R.imag. Only context
padding is trimmed; input/output keep exactly the same time origin.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np
import onnxruntime as ort
import soundfile as sf
from scipy.fft import rfft, irfft
from scipy.signal import resample_poly

RATE, HOP, FFT, FREQ, FRAMES = 44100, 1024, 7680, 3072, 256
MODEL = "UVR-MDX-NET-Voc_FT"


def emit(progress, stage):
    print(json.dumps({"progress": progress, "stage": stage}), flush=True)


def stft(audio):
    window = np.hanning(FFT + 1)[:-1].astype(np.float32)
    padded = np.pad(audio, ((0, 0), (FFT // 2, FFT // 2)), mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, FFT, axis=-1)[:, ::HOP]
    spectrum = rfft(frames * window, axis=-1).transpose(0, 2, 1)
    return np.stack((spectrum.real, spectrum.imag), axis=1).reshape(1, 4, FFT // 2 + 1, -1)[:, :, :FREQ].copy()


def istft(tensor):
    frames = tensor.shape[-1]
    spectrum = np.zeros((2, FFT // 2 + 1, frames), dtype=np.complex64)
    spectrum[:, :FREQ] = tensor[0, 0::2] + 1j * tensor[0, 1::2]
    waves = irfft(spectrum.transpose(0, 2, 1), n=FFT, axis=-1)
    window = np.hanning(FFT + 1)[:-1].astype(np.float32)
    size = HOP * (frames - 1) + FFT
    audio = np.zeros((2, size), dtype=np.float32)
    norm = np.zeros(size, dtype=np.float32)
    for i in range(frames):
        at = i * HOP
        audio[:, at:at + FFT] += waves[:, i] * window
        norm[at:at + FFT] += window * window
    audio /= np.maximum(norm, 1e-8)
    return audio[:, FFT // 2:-FFT // 2]


def separate(input_path, output_path, model_path):
    emit(0, "Loading vocal model")
    # Pin the entire released file; the corresponding UVR catalog entry is
    # 77d07b2667ddf05b9e3175941b4454a0 (MD5 of the final 10 MB).
    with open(model_path, "rb") as model:
        model_hash = hashlib.sha256(model.read()).hexdigest()
    if model_hash != "534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111":
        raise ValueError("Vocal model checksum mismatch; run setup:vocal again")
    audio, source_rate = sf.read(input_path, dtype="float32", always_2d=True)
    if audio.shape[1] > 2 or not len(audio) or not np.isfinite(audio).all():
        raise ValueError("Vocal input must be finite mono/stereo PCM")
    source_length = len(audio)
    if audio.shape[1] == 1:
        audio = np.repeat(audio, 2, axis=1)
    if source_rate != RATE:
        divisor = math.gcd(source_rate, RATE)
        audio = resample_poly(audio, RATE // divisor, source_rate // divisor, axis=0)
    mix = audio.T.copy()
    peak = float(np.max(np.abs(mix)))
    scale = max(peak, 1e-6)
    mix /= scale
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(model_path), options, providers=["CPUExecutionProvider"])
    name = session.get_inputs()[0].name
    if session.get_inputs()[0].shape[1:] != [4, FREQ, FRAMES]:
        raise ValueError("Unexpected vocal model input shape")
    chunk = HOP * (FRAMES - 1)
    trim = FFT // 2
    generated = chunk - 2 * trim
    length = mix.shape[-1]
    padded = np.pad(mix, ((0, 0), (trim, generated + trim)))
    output = np.zeros((2, length), dtype=np.float32)
    for at in range(0, length, generated):
        spectrum = stft(padded[:, at:at + chunk])
        spectrum[:, :, :3] = 0
        estimate = session.run(None, {name: spectrum})[0]
        if not np.isfinite(estimate).all():
            raise ValueError("Vocal model produced invalid samples")
        recovered = istft(estimate)[:, trim:-trim]
        take = min(generated, length - at)
        output[:, at:at + take] = recovered[:, :take]
        emit(min(98, round((at + take) / length * 98)), "Separating vocal")
    output = output.T * scale
    if source_rate != RATE:
        divisor = math.gcd(source_rate, RATE)
        output = resample_poly(output, source_rate // divisor, RATE // divisor, axis=0)
    output = output[:source_length]
    if len(output) < source_length:
        output = np.pad(output, ((0, source_length - len(output)), (0, 0)))
    # Float WAV avoids clipping/normalization hiding relative vocal activity.
    sf.write(output_path, output, source_rate, subtype="FLOAT", format="WAV")
    emit(100, "Vocal ready")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--model", required=True)
    args = parser.parse_args()
    separate(args.input, args.output, args.model)
