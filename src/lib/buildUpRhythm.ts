import type { AudioAnalysis, AudioSection } from '../types';

export interface BuildUpRhythm {
  /** Transient attacks per beat in beats 1–16, 17–24, 25–28, 29–32. */
  density: number[];
  acceleration: boolean;
  tailRelease: boolean;
  score: number;
  modulation?: number[][];
  subdivisions?: number[];
  band?: 'mid' | 'treble';
}

// Measure Mid/Treble modulation independently of kick and display settings.
// Increasing attack density followed by a release suggests a roll into Drop.
export function measureBuildUpRhythm(sections: AudioSection[], grid: AudioAnalysis,
  channels: Float32Array[], rate: number): BuildUpRhythm[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const hop = Math.max(1, Math.round(rate * .005)), step = hop / rate;
  if (!channels.length || !(beat > 0)) return sections.map(() => ({ density: [], acceleration: false, tailRelease: false, score: 0 }));
  const envelope: number[] = [];
  for (let at = 0; at < channels[0].length; at += hop) {
    let power = 0, n = 0;
    for (const ch of channels) for (let i = at; i < Math.min(ch.length, at + hop); i += 4) { power += ch[i] ** 2; n++; }
    envelope.push(Math.sqrt(power / Math.max(1, n)));
  }
  const flux = envelope.map((v, i) => Math.max(0, v - ((envelope[i - 1] ?? v) + (envelope[i - 2] ?? v) + (envelope[i - 3] ?? v)) / 3));
  return sections.map(s => {
    const start = Math.max(0, Math.floor(s.startSeconds / step));
    const end = Math.min(envelope.length, Math.ceil(s.endSeconds / step));
    const values = flux.slice(start, end).sort((a, b) => a - b);
    const floor = Math.max(.00001, (values[Math.floor(values.length * .95)] ?? 0) * .8);
    const attacks: number[] = [];
    for (let i = start + 1; i < end - 1; i++) {
      if (flux[i] < floor || flux[i] < Math.max(...flux.slice(Math.max(start, i - 3), i)) || flux[i] <= Math.max(...flux.slice(i + 1, Math.min(end, i + 4)))) continue;
      const t = i * step;
      if (!attacks.length || t - attacks.at(-1)! >= beat / 8) attacks.push(t);
    }
    const edges = [0, 16, 24, 28, 32];
    const modulation = edges.slice(0, -1).map((a, j) => [1, 2, 4, 8, 16].map(cycles => {
      let real = 0, imag = 0, n = 0;
      const from = Math.floor((s.startSeconds + a * beat) / step), to = Math.min(end, Math.ceil((s.startSeconds + edges[j + 1] * beat) / step));
      const mean = envelope.slice(from, to).reduce((sum, v) => sum + v, 0) / Math.max(1, to - from);
      let variance = 0;
      for (let k = from; k < to; k++) {
        const value = envelope[k] - mean, phase = (k * step - s.startSeconds) / beat * cycles * Math.PI * 2;
        real += value * Math.cos(phase); imag += value * Math.sin(phase); variance += value * value; n++;
      }
      return (real * real + imag * imag) / Math.max(1e-12, n * variance);
    }));
    const density = edges.slice(0, -1).map((a, j) => attacks.filter(t => t >= s.startSeconds + a * beat && t < s.startSeconds + edges[j + 1] * beat).length / (edges[j + 1] - a));
    const power = (a: number, b: number) => {
      const values = envelope.slice(Math.floor((s.startSeconds + a * beat) / step), Math.min(end, Math.ceil((s.startSeconds + b * beat) / step)));
      return values.reduce((sum, v) => sum + v * v, 0) / Math.max(1, values.length);
    };
    // Envelope modulation rejects the small noisy peaks in cymbals. A true
    // roll moves its dominant periodicity from 1x to 2x to 4x per beat.
    const subdivisions = modulation.map(row => 2 ** row.indexOf(Math.max(...row)));
    const periodicAcceleration = modulation.slice(0, 3).every(row => Math.max(...row) >= .05) &&
      subdivisions[1] >= subdivisions[0] * 2 && subdivisions[2] >= subdivisions[1] * 2;
    const acceleration = periodicAcceleration || density[1] >= density[0] * 1.2 && density[2] >= density[0] * 1.5 && density[2] >= 1.5;
    const tailRelease = density[3] < density[2] * .8 || power(28, 32) < power(24, 28) * .7;
    const regular = Math.abs((s.endSeconds - s.startSeconds) / beat - 32) < .25;
    return { density, modulation, subdivisions, acceleration: regular && acceleration, tailRelease: regular && tailRelease,
      score: regular && acceleration && tailRelease ? periodicAcceleration ? Math.min(1, Math.min(...modulation.slice(0, 3).map(row => Math.max(...row))) / .15) : Math.min(1, density[2] / Math.max(.25, density[0]) / 3) : 0 };
  });
}
