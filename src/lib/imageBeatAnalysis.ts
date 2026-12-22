import { analyzeOnsets } from './beatAnalysis';
import type { AudioAnalysis } from '../types';

// Forward/reverse filtering removes phase delay. This affects the experiment's
// image only; saved/audio Low, Mid and Treble remain the complementary crossover.
export function focusImageLow(input: Float32Array, rate: number): Float32Array {
  const output = input.slice();
  const pass = (reverse: boolean) => {
    const high = Math.exp(-2 * Math.PI * 40 / rate), low = 1 - Math.exp(-2 * Math.PI * 160 / rate);
    let previous = 0, hp = 0, lp = 0;
    for (let n = 0; n < output.length; n++) {
      const i = reverse ? output.length - 1 - n : n, value = output[i];
      hp = high * (hp + value - previous); previous = value;
      lp += low * (hp - lp); output[i] = lp;
    }
  };
  pass(false); pass(true); return output;
}

// Render fixed-resolution 3 Band images, then read ONLY their pixels to recover
// envelopes. Timing cannot depend on the user's zoom, viewport or display scale.
export function analyzeBandImages(bands: Float32Array[][], rate: number, beatsPerBar = 4, beatUnit = 4, focusLow = true): AudioAnalysis | undefined {
  if (typeof OffscreenCanvas === 'undefined') throw Error('Image Analyzer requires OffscreenCanvas support.');
  const fps = 200, height = 128, length = bands[0][0].length, count = Math.ceil(length / rate * fps);
  if (length / rate < 4) return;
  const envelopes: Float32Array[] = [];
  for (let band = 0; band < 3; band++) {
    const channels = band === 0 && focusLow ? bands[0].map(c => focusImageLow(c, rate)) : bands[band];
    const peaks = new Float32Array(count);
    let max = 0;
    for (let x = 0; x < count; x++) {
      let peak = 0;
      const start = Math.floor(x * rate / fps), end = Math.min(length, Math.floor((x + 1) * rate / fps));
      for (const channel of channels) for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(channel[i]));
      peaks[x] = peak; max = Math.max(max, peak);
    }
    const envelope = new Float32Array(count);
    // Bounded tiles prevent canvas width limits on long files. One image column
    // represents 5 ms; linear vertical scaling quantizes to 127 amplitude steps.
    for (let start = 0; start < count; start += 2048) {
      const width = Math.min(2048, count - start), canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw Error('Cannot create waveform image for Image Analyzer.');
      ctx.fillStyle = ['#ffb400', '#225dff', '#ffffff'][band];
      if (max > 1e-7) for (let x = 0; x < width; x++) {
        const pixels = Math.round(peaks[start + x] / max * (height - 1));
        if (pixels) ctx.fillRect(x, height - pixels, 1, pixels);
      }
      const image = ctx.getImageData(0, 0, width, height);
      for (let x = 0; x < width; x++) {
        let pixels = 0;
        for (let y = 0; y < height; y++) if (image.data[(y * width + x) * 4 + 3] > 127) pixels++;
        envelope[start + x] = pixels / (height - 1);
      }
    }
    envelopes.push(envelope);
  }
  const flux = envelopes.map(envelope => {
    const result = new Float32Array(count); let mean = 0;
    for (let i = 0; i < count; i++) {
      mean += (envelope[i] - mean) * .025;
      result[i] = Math.max(0, envelope[i] - envelope[Math.max(0, i - 2)]) * Math.min(4, envelope[i] / (mean + .00001));
    }
    return result;
  });
  const result = analyzeOnsets(flux, fps, count, beatsPerBar, beatUnit, .18);
  if (!result) return;
  return { ...result.analysis, imageAnalysis: { version: 1, pixelsPerSecond: fps, height,
    lowFocus: focusLow, lowRangeHz: focusLow ? [40, 160] : [0, 250], source: '3band-raster' } };
}
