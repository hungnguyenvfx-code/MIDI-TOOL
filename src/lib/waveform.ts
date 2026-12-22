export interface WaveformLevel { stride: number; min: Float32Array; max: Float32Array }
export type WaveformData = WaveformLevel[][];

// Signed extrema, per channel. Small transients and stereo phase survive every LOD.
export function buildWaveform(channels: Float32Array[]): WaveformData {
  return channels.map(samples => {
    const levels: WaveformLevel[] = [];
    let stride = 64;
    const count = Math.ceil(samples.length / stride);
    let min = new Float32Array(count), max = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let lo = Infinity, hi = -Infinity;
      for (let j = i * stride; j < Math.min(samples.length, (i + 1) * stride); j++) {
        lo = Math.min(lo, samples[j]); hi = Math.max(hi, samples[j]);
      }
      min[i] = lo; max[i] = hi;
    }
    levels.push({ stride, min, max });
    while (min.length > 1) {
      const nextMin = new Float32Array(Math.ceil(min.length / 4));
      const nextMax = new Float32Array(nextMin.length);
      for (let i = 0; i < nextMin.length; i++) {
        let lo = Infinity, hi = -Infinity;
        for (let j = i * 4; j < Math.min(min.length, (i + 1) * 4); j++) {
          lo = Math.min(lo, min[j]); hi = Math.max(hi, max[j]);
        }
        nextMin[i] = lo; nextMax[i] = hi;
      }
      stride *= 4; min = nextMin; max = nextMax;
      levels.push({ stride, min, max });
    }
    return levels;
  });
}

export function waveformTransfers(data: WaveformData) {
  return data.flatMap(levels => levels.flatMap(level => [level.min.buffer, level.max.buffer]));
}

// Exact range extrema with coarse blocks in the middle and raw edge samples.
export function sampleRange(samples: Float32Array, levels: WaveformLevel[], from: number, to: number) {
  if (to <= 0 || from >= samples.length) return [0, 0];
  let lo = Infinity, hi = -Infinity;
  let i = Math.max(0, Math.floor(from));
  const end = Math.min(samples.length, Math.max(i + 1, Math.ceil(to)));
  while (i < end) {
    let found = false;
    for (let l = levels.length - 1; l >= 0; l--) {
      const level = levels[l];
      if (i % level.stride === 0 && i + level.stride <= end) {
        const index = i / level.stride;
        lo = Math.min(lo, level.min[index]); hi = Math.max(hi, level.max[index]);
        i += level.stride; found = true; break;
      }
    }
    if (!found) { lo = Math.min(lo, samples[i]); hi = Math.max(hi, samples[i]); i++; }
  }
  return [Number.isFinite(lo) ? lo : 0, Number.isFinite(hi) ? hi : 0];
}

export function prepareWaveformCanvas(canvas: HTMLCanvasElement, width: number, height: number, from: number, to: number) {
  // The backing surface is always viewport-sized, even for hour-long recordings.
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pixels = Math.max(1, Math.ceil(width * ratio));
  const pixelHeight = Math.max(1, Math.ceil(height * ratio));
  if (canvas.width !== pixels) canvas.width = pixels;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  canvas.dataset.from = String(from); canvas.dataset.to = String(to);
  return { ctx, ratio, pixels };
}

export function drawWaveform(canvas: HTMLCanvasElement, buffer: AudioBuffer, data: WaveformData,
  width: number, height: number, from: number, to: number, color: string, active = true, verticalScale = 1) {
  const surface = prepareWaveformCanvas(canvas, width, height, from, to); if (!surface) return;
  const { ctx, ratio, pixels } = surface;
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.globalAlpha = active ? .95 : .17;
  ctx.lineWidth = 1 / ratio; ctx.lineJoin = 'round';
  const start = from * buffer.length, end = to * buffer.length;
  const perPixel = (end - start) / pixels;
  const laneHeight = height / buffer.numberOfChannels;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    const center = laneHeight * (channel + .5), gain = Math.max(1, laneHeight / 2 - 3) * verticalScale;
    ctx.save(); ctx.beginPath(); ctx.rect(0, channel * laneHeight, width, laneHeight); ctx.clip();
    if (perPixel <= 2) {
      canvas.dataset.renderMode = 'samples';
      ctx.beginPath();
      const first = Math.max(0, Math.floor(start) - 1), last = Math.min(samples.length - 1, Math.ceil(end) + 1);
      for (let i = first; i <= last; i++) {
        const x = (i - start) / (end - start) * width, y = center - samples[i] * gain;
        if (i === first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (perPixel < .25) {
        for (let i = first; i <= last; i++) {
          ctx.beginPath(); ctx.arc((i - start) / (end - start) * width, center - samples[i] * gain, 1.4, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else {
      canvas.dataset.renderMode = 'envelope';
      ctx.beginPath();
      for (let x = 0; x < pixels; x++) {
        const [lo, hi] = sampleRange(samples, data[channel], start + x * perPixel, start + (x + 1) * perPixel);
        ctx.moveTo(x / ratio, center - hi * gain); ctx.lineTo(x / ratio, center - lo * gain);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = active ? .22 : .08;
    ctx.beginPath(); ctx.moveTo(0, center); ctx.lineTo(width, center); ctx.stroke();
    ctx.restore();
  }
}
