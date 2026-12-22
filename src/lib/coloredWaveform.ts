import type { WaveformData } from './waveform';
import { prepareWaveformCanvas, sampleRange } from './waveform';
import { THREE_BAND_COLORS } from './audioBands';

export type WaveformColorMode = 'rgb' | '3band';
export function drawColoredWaveform(canvas: HTMLCanvasElement, original: AudioBuffer, originalWaveform: WaveformData,
  bands: AudioBuffer[], waveforms: WaveformData[], width: number, height: number,
  from: number, to: number, enabled: boolean[], mode: WaveformColorMode, verticalScale = 1) {
  const surface = prepareWaveformCanvas(canvas, width, height, from, to); if (!surface) return;
  const { ctx, ratio } = surface;
  ctx.globalAlpha = 1; ctx.lineWidth = 1 / ratio; ctx.lineJoin = 'round';
  const start = from * original.length, end = to * original.length;
  const perPixel = (end - start) / canvas.width;
  // Sample traces need a readable CSS-pixel stroke; envelope columns stay
  // one physical pixel wide and centered on the raster to avoid faded edges.
  ctx.lineWidth = perPixel <= 2 ? 1.25 : 1 / ratio;
  canvas.dataset.renderMode = perPixel <= 2 ? 'samples' : 'envelope';
  const laneHeight = height / original.numberOfChannels;
  const gain = Math.max(1, laneHeight / 2 - 3) * verticalScale;
  const rgb = (amplitudes: number[]) => {
    const max = Math.max(.00001, ...amplitudes);
    // Emphasize the dominant frequency instead of lifting every component
    // toward white. Equally strong bands can still mix to white naturally.
    const values = amplitudes.map((a, i) => Math.pow(a / max, 1.65) * (enabled[i] ? 1 : .07));
    // 5 bits/channel is visually smooth and lets us batch equal-color strokes.
    const quantized = values.map(a => Math.round(Math.min(1, a) * 31));
    return quantized[0] << 10 | quantized[1] << 5 | quantized[2];
  };
  for (let channel = 0; channel < original.numberOfChannels; channel++) {
    const center = laneHeight * (channel + .5);
    const samples = original.getChannelData(channel);
    const channels = bands.map(band => band.getChannelData(channel));
    const paths = new Map<number, Path2D>();
    const rgbLine = (amplitudes: number[], x1: number, y1: number, x2: number, y2: number) => {
      const color = rgb(amplitudes);
      let path = paths.get(color);
      if (!path) { path = new Path2D(); paths.set(color, path); }
      path.moveTo(x1, y1); path.lineTo(x2, y2);
    };
    ctx.save(); ctx.beginPath(); ctx.rect(0, channel * laneHeight, width, laneHeight); ctx.clip();
    if (perPixel <= 2) {
      const first = Math.max(0, Math.floor(start) - 1), last = Math.min(samples.length - 1, Math.ceil(end) + 1);
      if (mode === 'rgb') {
        for (let i = first; i < last; i++) {
          rgbLine(channels.map(values => Math.max(Math.abs(values[i]), Math.abs(values[i + 1]))),
            (i - start) / (end - start) * width, center - samples[i] * gain,
            (i + 1 - start) / (end - start) * width, center - samples[i + 1] * gain);
        }
      } else channels.forEach((values, band) => {
        ctx.strokeStyle = THREE_BAND_COLORS[band]; ctx.globalAlpha = enabled[band] ? 1 : .08;
        ctx.beginPath();
        for (let i = first; i <= last; i++) {
          const x = (i - start) / (end - start) * width, y = center - values[i] * gain;
          if (i === first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      });
    } else {
      for (let x = 0; x < canvas.width; x++) {
        const a = start + x * perPixel, b = start + (x + 1) * perPixel;
        const ranges = channels.map((values, band) => sampleRange(values, waveforms[band][channel], a, b));
        const amplitudes = ranges.map(([lo, hi]) => Math.max(Math.abs(lo), Math.abs(hi)));
        if (mode === 'rgb') {
          const [lo, hi] = sampleRange(samples, originalWaveform[channel], a, b);
          rgbLine(amplitudes, (x + .5) / ratio, center - hi * gain, (x + .5) / ratio, center - lo * gain);
        } else {
          // Paint large envelopes first, keeping smaller bands visible at the center.
          const order = [0, 1, 2].sort((a, b) => amplitudes[b] - amplitudes[a]);
          for (const band of order) {
            ctx.strokeStyle = THREE_BAND_COLORS[band]; ctx.globalAlpha = enabled[band] ? 1 : .08;
            ctx.beginPath(); ctx.moveTo((x + .5) / ratio, center - ranges[band][1] * gain);
            ctx.lineTo((x + .5) / ratio, center - ranges[band][0] * gain); ctx.stroke();
          }
        }
      }
    }
    if (mode === 'rgb') {
      ctx.globalAlpha = 1;
      for (const [color, path] of paths) {
        ctx.strokeStyle = `rgb(${Math.round((color >> 10) * 255 / 31)},${Math.round((color >> 5 & 31) * 255 / 31)},${Math.round((color & 31) * 255 / 31)})`;
        ctx.stroke(path);
      }
    }
    ctx.globalAlpha = .18; ctx.strokeStyle = '#c2d2df';
    ctx.beginPath(); ctx.moveTo(0, center); ctx.lineTo(width, center); ctx.stroke(); ctx.restore();
  }
  canvas.dataset.colorMode = mode;
}
