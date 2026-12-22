import type { AudioAnalysis } from '../types';
import { kickEnvelope } from './phraseRefinement';
import { verifyLowBeatGrid } from './lowBeatGrid';

// Analyze time-aligned crossover PCM, not display pixels. 5 ms energy frames
// retain onset timing while keeping tempo search independent of file sample rate.
export function analyzeBeats(bands: Float32Array[][], sampleRate: number, beatsPerBar = 4, beatUnit = 4): AudioAnalysis | undefined {
  const hop = Math.max(1, Math.round(sampleRate / 200));
  const fps = sampleRate / hop;
  const length = bands[0][0].length;
  const count = Math.ceil(length / hop);
  if (length / sampleRate < 4) return;
  const flux = bands.map(channels => {
    const energy = new Float32Array(count);
    for (let frame = 0; frame < count; frame++) {
      let sum = 0;
      const end = Math.min(length, (frame + 1) * hop);
      for (const channel of channels) for (let i = frame * hop; i < end; i++) sum += channel[i] * channel[i];
      energy[frame] = Math.sqrt(sum / Math.max(1, (end - frame * hop) * channels.length));
    }
    const onset = new Float32Array(count);
    let mean = 0;
    for (let i = 0; i < count; i++) {
      mean += (energy[i] - mean) * .025;
      // Relative change plus absolute energy suppresses quiet noise and sustained tones.
      const difference = Math.max(0, energy[i] - (energy[Math.max(0, i - 2)] ?? 0));
      onset[i] = difference * Math.min(4, energy[i] / (mean + .00001));
    }
    return onset;
  });
  const combined = analyzeOnsets(flux, fps, count, beatsPerBar, beatUnit, .18);
  if (!combined) return;
  if (combined.score >= .25) return verifyLowBeatGrid(combined.analysis, bands[0], sampleRate);
  // Dense syncopated arrangements dilute the all-band score. Accept a weaker
  // pulse only when an attack/decay Low detector independently agrees on tempo
  // over a substantial span. Never substitute the project's default BPM.
  const kicks = kickEnvelope(bands[0], sampleRate);
  if (kicks.events.length < 32 || kicks.events.at(-1)! - kicks.events[0] < 16) return;
  const kickFlux = new Float32Array(count);
  for (const time of kicks.events) {
    const at = Math.round(time * fps);
    kickFlux[at] = Math.max(...kicks.envelope.slice(Math.floor(time / kicks.step), Math.ceil((time + .12) / kicks.step)));
  }
  const supported = analyzeOnsets([kickFlux, new Float32Array(count), new Float32Array(count)], fps, count, beatsPerBar, beatUnit, .18);
  if (!supported || Math.abs(supported.analysis.bpm - combined.analysis.bpm) / combined.analysis.bpm > .002) return;
  // A chance periodicity in random Low attacks can fool both correlated inputs.
  // Require a distinct tempo peak and independent agreement in local windows.
  // A syncopated full mix may have competing accents even when a clear kick
  // train independently supports its tempo AND phase. Do not lower the global
  // threshold: require a strong, distinct kick candidate for this exception.
  const phaseError = Math.abs(combined.analysis.beatOffsetSeconds - supported.analysis.beatOffsetSeconds);
  const period = 60 / combined.analysis.bpm * 4 / beatUnit;
  const kickCorroborated = supported.score >= .45 && supported.prominence >= 1.3 &&
    Math.min(phaseError, Math.abs(period - phaseError)) <= .04;
  if (combined.prominence < 1.25 && !kickCorroborated) return;
  let agreeingWindows = 0;
  for (let part = 0; part < 3; part++) {
    const from = Math.floor(count * part / 3), to = Math.floor(count * (part + 1) / 3);
    const local = analyzeOnsets(flux.map(values => values.subarray(from, to)), fps, to - from, beatsPerBar, beatUnit, .18);
    if (local && [1, 2, .5].some(multiplier => Math.abs(local.analysis.bpm * multiplier / combined.analysis.bpm - 1) <= .01)) agreeingWindows++;
  }
  if (agreeingWindows < 2) return;
  return verifyLowBeatGrid({ ...combined.analysis, beatMethod: 'onset-kick-consensus',
    variableTempo: kickCorroborated ? combined.analysis.variableTempo && supported.analysis.variableTempo : combined.analysis.variableTempo }, bands[0], sampleRate);
}

export function analyzeOnsets(flux: Float32Array[], fps: number, count: number, beatsPerBar: number, beatUnit: number,
  minimumScore: number): { analysis: AudioAnalysis; score: number; prominence: number } | undefined {
  const envelope = new Float32Array(count);
  let maximum = 0;
  for (let i = 0; i < count; i++) {
    envelope[i] = flux[0][i] + flux[1][i] * .65 + flux[2][i] * .4;
    maximum = Math.max(maximum, envelope[i]);
  }
  if (maximum < .0001) return;
  const peaks: { frame: number; weight: number }[] = [];
  for (let i = 1; i < count - 1; i++) {
    if (envelope[i] < maximum * .035 || envelope[i] < envelope[i - 1] || envelope[i] <= envelope[i + 1]) continue;
    const last = peaks[peaks.length - 1];
    const peak = { frame: i, weight: Math.sqrt(envelope[i] / maximum) };
    if (last && i - last.frame < fps * .075) { if (peak.weight > last.weight) peaks[peaks.length - 1] = peak; }
    else peaks.push(peak);
  }
  if (peaks.length < 6) return;
  // Sparse impulse train: candidate scores cannot be dominated by a loud sustained note.
  const impulses = new Float32Array(count);
  for (const peak of peaks) {
    for (let d = -3; d <= 3; d++) if (peak.frame + d >= 0 && peak.frame + d < count)
      impulses[peak.frame + d] = Math.max(impulses[peak.frame + d], peak.weight * Math.exp(-d * d / 4));
  }
  const score = (bpm: number) => {
    const period = fps * 60 / bpm;
    let matched = 0, possible = 0;
    const bins = new Float64Array(240);
    let total = 0;
    for (const peak of peaks) {
      total += peak.weight;
      const bin = Math.floor((peak.frame % period) / period * bins.length);
      bins[bin] += peak.weight;
      for (const [multiple, weight] of [[1, .55], [2, .3], [4, .15]]) {
        const target = peak.frame + multiple * period;
        if (target >= count - 1) continue;
        const a = Math.floor(target), f = target - a;
        matched += peak.weight * (impulses[a] * (1 - f) + impulses[a + 1] * f) * weight;
        possible += peak.weight * weight;
      }
    }
    const radius = Math.max(1, Math.round(.022 * fps / period * bins.length));
    let best = 0, phase = 0;
    for (let i = 0; i < bins.length; i++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) sum += bins[(i + d + bins.length) % bins.length];
      if (sum > best) { best = sum; phase = i / bins.length * period; }
    }
    return { bpm, value: .5 * matched / Math.max(.001, possible) + .5 * best / total, phase };
  };
  let best = score(120);
  const candidates: ReturnType<typeof score>[] = [];
  for (let bpm = 60; bpm <= 200; bpm += .5) {
    const candidate = score(bpm); candidates.push(candidate);
    if (candidate.value > best.value) best = candidate;
  }
  const coarse = best.bpm;
  for (let bpm = coarse - .5; bpm <= coarse + .5; bpm += .01) {
    const candidate = score(bpm); if (candidate.value > best.value) best = candidate;
  }
  if (best.value < minimumScore) return;
  let bpm = Math.round(best.bpm * 100) / 100;
  // Snap near-integer results only if the complete-file evidence still fits.
  if (Math.abs(bpm - Math.round(bpm)) < .04 && score(Math.round(bpm)).value >= best.value * .99) bpm = Math.round(bpm);
  best = score(bpm);
  let period = fps * 60 / bpm;
  // Refine phase from actual peaks; the energy frame starts before its center.
  let phase = best.phase, weightedError = 0, weightSum = 0;
  for (const peak of peaks) {
    const error = peak.frame - phase - Math.round((peak.frame - phase) / period) * period;
    if (Math.abs(error) < fps * .035) { weightedError += error * peak.weight; weightSum += peak.weight; }
  }
  phase = ((phase + weightedError / Math.max(.001, weightSum)) % period + period) % period;
  // Fit the slope over the complete recording rather than accepting the tempo
  // search's tolerance plateau. A small BPM error otherwise drifts late in a song.
  for (let pass = 0; pass < 2; pass++) {
    const aligned = peaks.map(peak => ({ ...peak, beat: Math.round((peak.frame - phase) / period) }))
      .filter(peak => Math.abs(peak.frame - phase - peak.beat * period) < fps * .045);
    const total = aligned.reduce((sum, peak) => sum + peak.weight, 0);
    if (aligned.length < 6 || total === 0) break;
    const mx = aligned.reduce((sum, peak) => sum + peak.beat * peak.weight, 0) / total;
    const my = aligned.reduce((sum, peak) => sum + peak.frame * peak.weight, 0) / total;
    const variance = aligned.reduce((sum, peak) => sum + (peak.beat - mx) ** 2 * peak.weight, 0);
    if (!variance) break;
    const slope = aligned.reduce((sum, peak) => sum + (peak.beat - mx) * (peak.frame - my) * peak.weight, 0) / variance;
    if (Math.abs(slope - period) / period > .02) break;
    period = slope;
    phase = ((my - slope * mx) % period + period) % period;
  }
  bpm = Math.round(fps * 60 / period * 100) / 100;
  if (Math.abs(bpm - Math.round(bpm)) < .015) bpm = Math.round(bpm);
  period = fps * 60 / bpm;
  // Score bar accents across the whole file. Downbeat inference is explicitly
  // tentative: identical four-on-the-floor kicks contain no unique bar phase.
  const accents = new Float64Array(beatsPerBar), hits = new Float64Array(beatsPerBar);
  for (const peak of peaks) {
    const beat = Math.round((peak.frame - phase) / period);
    if (Math.abs(peak.frame - phase - beat * period) > fps * .04) continue;
    const index = ((beat % beatsPerBar) + beatsPerBar) % beatsPerBar;
    accents[index] += flux[0][peak.frame] + flux[1][peak.frame] * .2 + flux[2][peak.frame] * .1;
    hits[index]++;
  }
  const averages = [...accents].map((value, i) => value / Math.max(1, hits[i]));
  const order = averages.map((value, index) => ({ value, index })).sort((a, b) => b.value - a.value);
  const barPhase = order[0].index;
  let firstBeat = Math.round((peaks[0].frame - phase) / period);
  firstBeat += ((barPhase - firstBeat) % beatsPerBar + beatsPerBar) % beatsPerBar;
  const downbeatSeconds = Math.max(0, (phase + firstBeat * period) / fps);
  const runner = Math.max(0, ...candidates.filter(c => Math.abs(c.bpm - bpm) > 2).map(c => c.value));
  const confidence = Math.min(1, best.value * .7 + Math.max(0, best.value - runner) * 1.5);
  const sectionFits: number[] = [];
  for (let section = 0; section < 4; section++) {
    const local = peaks.filter(p => p.frame >= count * section / 4 && p.frame < count * (section + 1) / 4);
    if (local.length < 4) continue;
    const aligned = local.filter(p => Math.abs(p.frame - phase - Math.round((p.frame - phase) / period) * period) < fps * .04);
    sectionFits.push(aligned.length / local.length);
  }
  return { score: best.value, prominence: best.value / Math.max(.00001, runner), analysis: { version: 1, bpm: Math.round(bpm * 4 / beatUnit * 100) / 100, beatOffsetSeconds: phase / fps, downbeatSeconds,
    confidence, downbeatConfidence: Math.max(0, (order[0].value - (order[1]?.value ?? 0)) / Math.max(.00001, order[0].value)),
    variableTempo: sectionFits.length > 1 && Math.min(...sectionFits) < .35,
    beatsPerBar, beatUnit } };
}

export interface BeatMarker { seconds: number; beat: number; bar: number; downbeat: boolean; label: string }
export function beatMarkers(analysis: Pick<AudioAnalysis, 'bpm' | 'downbeatSeconds' | 'beatsPerBar' | 'beatUnit'>,
  from: number, to: number, width: number): BeatMarker[] {
  const period = 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4);
  const pixels = width * period / Math.max(.000001, to - from);
  const stride = pixels >= 12 ? 1 : analysis.beatsPerBar * Math.max(1, Math.ceil(55 / (pixels * analysis.beatsPerBar)));
  const first = Math.ceil((from - analysis.downbeatSeconds) / period / stride) * stride;
  const last = Math.floor((to - analysis.downbeatSeconds) / period);
  const result: BeatMarker[] = [];
  for (let index = first; index <= last && result.length < 2000; index += stride) {
    const beat = ((index % analysis.beatsPerBar) + analysis.beatsPerBar) % analysis.beatsPerBar + 1;
    const bar = Math.floor(index / analysis.beatsPerBar) + 1;
    result.push({ seconds: analysis.downbeatSeconds + index * period, beat, bar, downbeat: beat === 1,
      label: bar > 0 ? `${bar}.${beat}` : `↑${beat}` });
  }
  return result;
}
