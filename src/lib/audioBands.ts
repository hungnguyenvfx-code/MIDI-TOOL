// Complementary, linear-phase FIR crossover. All bands have the same time origin;
// Bass + Middle + Treble reconstruct the input, including the first/last sample.
export const BAND_NAMES = ['Low', 'Mid', 'Treble'] as const;
export const BAND_COLORS = ['#ff2828', '#16ff40', '#306bff'];
export const THREE_BAND_COLORS = ['#ffb400', '#225dff', '#ffffff'];
export const CROSSOVERS = [250, 4000] as const;
const SIZE = 8192;
const TAPS = 2049;
const DELAY = (TAPS - 1) / 2;
const STEP = SIZE - TAPS + 1;

function fft(real: Float64Array, imag: Float64Array, inverse = false) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
  }
  for (let length = 2; length <= n; length *= 2) {
    const angle = (inverse ? 2 : -2) * Math.PI / length;
    const wr = Math.cos(angle), wi = Math.sin(angle);
    for (let start = 0; start < n; start += length) {
      let ur = 1, ui = 0;
      for (let j = 0; j < length / 2; j++) {
        const a = start + j, b = a + length / 2;
        const vr = real[b] * ur - imag[b] * ui;
        const vi = real[b] * ui + imag[b] * ur;
        real[b] = real[a] - vr; imag[b] = imag[a] - vi;
        real[a] += vr; imag[a] += vi;
        const next = ur * wr - ui * wi;
        ui = ur * wi + ui * wr; ur = next;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { real[i] /= n; imag[i] /= n; }
}

function kernel(cutoff: number, sampleRate: number) {
  const real = new Float64Array(SIZE), imag = new Float64Array(SIZE);
  const frequency = Math.min(cutoff / sampleRate, 0.499);
  let sum = 0;
  for (let i = 0; i < TAPS; i++) {
    const x = i - DELAY;
    const sinc = x === 0 ? 2 * frequency : Math.sin(2 * Math.PI * frequency * x) / (Math.PI * x);
    const window = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (TAPS - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (TAPS - 1));
    real[i] = sinc * window; sum += real[i];
  }
  for (let i = 0; i < TAPS; i++) real[i] /= sum;
  fft(real, imag);
  return { real, imag };
}

export function splitAudioBands(channels: Float32Array[], sampleRate: number, progress: (value: number) => void = () => {}) {
  const filters = CROSSOVERS.map(cutoff => kernel(cutoff, sampleRate));
  const bands = BAND_NAMES.map(() => channels.map(channel => new Float32Array(channel.length)));
  const real = new Float64Array(SIZE), imag = new Float64Array(SIZE);
  const workReal = new Float64Array(SIZE), workImag = new Float64Array(SIZE);
  channels.forEach((input, channel) => {
    for (let start = 0; start < input.length; start += STEP) {
      real.fill(0); imag.fill(0);
      for (let i = 0; i < SIZE; i++) {
        const index = start - DELAY + i;
        if (index >= 0 && index < input.length) real[i] = input[index];
      }
      fft(real, imag);
      const count = Math.min(STEP, input.length - start);
      filters.forEach((filter, filterIndex) => {
        for (let i = 0; i < SIZE; i++) {
          workReal[i] = real[i] * filter.real[i] - imag[i] * filter.imag[i];
          workImag[i] = real[i] * filter.imag[i] + imag[i] * filter.real[i];
        }
        fft(workReal, workImag, true);
        for (let i = 0; i < count; i++) {
          const value = workReal[TAPS - 1 + i];
          if (filterIndex === 0) bands[0][channel][start + i] = value;
          else {
            bands[1][channel][start + i] = value - bands[0][channel][start + i];
            bands[2][channel][start + i] = input[start + i] - value;
          }
        }
      });
      progress((channel + Math.min(1, (start + STEP) / input.length)) / channels.length);
    }
  });
  return bands;
}

