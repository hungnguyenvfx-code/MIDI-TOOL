import type { AudioAnalysis, AudioSection } from '../types';
import { refinePhrases } from './phraseRefinement';

// Features come from channel power (never a stereo sum or display pixels).
// Fixed phrase lengths are priors, not evidence that a transition happened.
export const SECTION_ANALYSIS_VERSION = 4;

export function analyzeSections(bands: Float32Array[][], sampleRate: number, grid: AudioAnalysis): AudioSection[] {
  return analyzeStructure(bands, sampleRate, grid).sections;
}

export function analyzeStructure(bands: Float32Array[][], sampleRate: number, grid: AudioAnalysis): { sections: AudioSection[]; phraseOriginSeconds?: number } {
  const duration = bands[0]?.[0]?.length / sampleRate;
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const bar = beat * grid.beatsPerBar;
  // Include earlier bars for the backward pass, but never move a manual 1.1.
  const origin = grid.manual ? grid.downbeatSeconds : ((grid.downbeatSeconds % bar) + bar) % bar;
  if (!Number.isFinite(duration) || !Number.isFinite(bar) || bar <= 0 || origin >= duration) return { sections: [] };
  const count = Math.ceil((duration - origin) / bar);
  if (count < 4) return { sections: [] };
  const hop = Math.max(1, Math.round(sampleRate * .02));
  const rms = Array.from({ length: count }, () => [0, 0, 0]);
  const density = Array.from({ length: count }, () => [0, 0, 0]);
  for (let band = 0; band < 3; band++) {
    const channels = bands[band];
    let previous = 0, baseline = 0, lastOnset = -Infinity;
    const frames = new Uint32Array(count);
    for (let start = Math.floor(origin * sampleRate); start < bands[0][0].length; start += hop) {
      const index = Math.min(count - 1, Math.floor((start / sampleRate - origin) / bar));
      if (index < 0) continue;
      const end = Math.min(bands[0][0].length, start + hop);
      let power = 0;
      for (const channel of channels) for (let i = start; i < end; i++) power += channel[i] ** 2;
      const value = Math.sqrt(power / ((end - start) * channels.length));
      baseline += (value - baseline) * .08;
      if (value > .0001 && value - previous > Math.max(.00005, baseline * .35) && start - lastOnset > sampleRate * .075) {
        density[index][band]++; lastOnset = start;
      }
      previous = value; rms[index][band] += value ** 2; frames[index]++;
    }
    for (let i = 0; i < count; i++) {
      rms[i][band] = Math.sqrt(rms[i][band] / Math.max(1, frames[i]));
      density[i][band] /= Math.max(beat, Math.min(bar, duration - origin - i * bar)) / beat;
    }
  }
  const peak = Math.max(...rms.map(values => Math.hypot(...values)));
  if (peak < .0001) return { sections: [] };
  const features = rms.map((values, i) => {
    const total = values.reduce((sum, value) => sum + value, 0) + .000001;
    return [...values.map(value => Math.log1p(value / peak * 30) / Math.log(31)),
      ...values.map(value => value / total), ...density[i].map(value => Math.min(1, value / 4))];
  });
  const average = (from: number, to: number) => {
    const values = new Array(9).fill(0);
    for (let i = Math.floor(from); i < Math.ceil(to); i++) {
      const weight = Math.max(0, Math.min(to, i + 1) - Math.max(from, i)) / (to - from);
      for (let j = 0; j < 9; j++) values[j] += features[i][j] * weight;
    }
    return values;
  };
  const distance = (a: number[], b: number[]) => Math.sqrt(a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0) / a.length);
  const context = 8 / grid.beatsPerBar;
  // Compare the next eight beats to the previous eight, and require the first
  // bar of the next section to support that change. A fill alone is insufficient.
  const contrast = features.map((_, i) => i < context || i > count - 1 ? 0 :
    distance(average(i - context, i), average(i, Math.min(count, i + context))));
  const endpoint = contrast.map((score, i) => i < context || !score ? 0 :
    Math.min(score, distance(average(i - context, i), features[i])));
  // The coarse pass stays symmetric: it locates the basic sections before
  // phrase validation. Endpoint evidence is checked separately when snapping.
  const novelty = contrast;
  const sorted = [...novelty].sort((a, b) => a - b);
  const threshold = Math.max(.105, sorted[Math.floor(sorted.length * .5)] * 2.2);
  const minimum = Math.max(2, Math.ceil(16 / grid.beatsPerBar));
  const candidates = novelty.map((score, index) => ({ index, score }))
    .filter(item => item.index >= minimum && count - item.index >= 1 && item.score >= threshold &&
      item.score >= (novelty[item.index - 1] ?? 0) && item.score >= (novelty[item.index + 1] ?? 0));
  const raw: number[] = [];
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score)) {
    if (raw.every(index => Math.abs(candidate.index - index) >= minimum)) raw.push(candidate.index);
  }
  raw.sort((a, b) => a - b);
  const phraseLengths = [16, 32, 64].map(beats => beats / grid.beatsPerBar).filter(Number.isInteger);
  const isPhrase = (length: number) => phraseLengths.some(value => Math.abs(value - length) < .001);
  // Trust a pair only when both edges have acoustic evidence and their spacing
  // is a complete phrase. All subsequent rounding is relative to this pair.
  const pairs = raw.flatMap((a, index) => raw.slice(index + 1, index + 2).filter(b => isPhrase(b - a))
    .map(b => ({ a, b, score: novelty[a] + novelty[b] })));
  const shortest = Math.min(...phraseLengths);
  const support = (index: number) => raw.filter(other => Math.abs((other - index) % shortest) < .001).length;
  pairs.sort((a, b) => support(b.a) - support(a.a) || a.a - b.a || b.score - a.score);
  // Low recoveries already verified across repeated full phrases outrank a
  // novelty peak in the fill bar immediately before the actual kick return.
  const lowEdges = !grid.manual ? (grid.lowGridAnchors ?? []).map(t => Math.round((t - origin) / bar))
    .filter(i => i >= minimum && i < count) : [];
  const lowPair = lowEdges.flatMap((a, i) => lowEdges.slice(i + 1).filter(b => isPhrase(b - a)).map(b => ({ a, b, score: 1 })))[0];
  const anchor = lowPair ?? pairs[0];
  const evidence = new Map<number, 'confirmed' | 'inferred' | 'tentative'>();
  const boundaries: number[] = [];
  const add = (index: number, kind: 'confirmed' | 'inferred' | 'tentative') => {
    if (!boundaries.includes(index)) boundaries.push(index);
    evidence.set(index, kind);
  };
  if (anchor) {
    add(anchor.a, 'confirmed'); add(anchor.b, 'confirmed');
    if (lowPair) lowEdges.forEach(i => add(i, 'confirmed'));
    // A 64-beat anchor interval can contain a quieter 16/32-beat transition
    // that missed the coarse threshold. Recover it only with local evidence.
    for (let index = anchor.a + shortest; index <= anchor.b - shortest; index += shortest) {
      const localPeak = [index - 1, index, index + 1].some(at => novelty[at] >= threshold * .7 &&
        novelty[at] >= (novelty[at - 1] ?? 0) && novelty[at] >= (novelty[at + 1] ?? 0));
      if (localPeak && endpoint[index] >= threshold * .35 && contrast[index] >= threshold * .55) add(index, 'confirmed');
    }
    function extend(initial: number, direction: 1 | -1) {
      let trusted = initial;
      const remaining = raw.filter(index => direction > 0 ? index > initial : index < initial).sort((a, b) => (a - b) * direction);
      for (const index of remaining) {
        if (boundaries.some(value => Math.abs(value - index) < minimum)) continue;
        const nearby = phraseLengths.map(length => trusted + direction * length).filter(target =>
          target >= minimum && target < count && Math.abs(target - index) <= 1 &&
          (lowPair || endpoint[target] >= threshold * .35 && contrast[target] >= threshold * .45 && endpoint[target] >= novelty[index] * .18));
        nearby.sort((a, b) => Math.abs(a - index) - Math.abs(b - index) || novelty[b] - novelty[a]);
        const target = nearby[0];
        if (target !== undefined) { add(target, 'confirmed'); trusted = target; }
        else if (!lowPair) add(index, 'tentative');
      }
    }
    extend(anchor.b, 1); extend(anchor.a, -1);
  } else raw.forEach(index => add(index, 'tentative'));
  // Back-chain whole phrases from the earliest trusted edge. The earliest
  // non-negative bar on that phase is Cue 1.1, even if its energy is weak.
  const earliest = anchor ? Math.min(...boundaries.filter(index => evidence.get(index) === 'confirmed')) : undefined;
  const first = earliest !== undefined && phraseLengths.length ? earliest % Math.min(...phraseLengths) :
    Math.max(0, Math.round((grid.downbeatSeconds - origin) / bar));
  add(grid.manual ? 0 : first, grid.manual ? 'confirmed' : anchor ? 'inferred' : 'tentative');
  boundaries.sort((a, b) => a - b);
  // Never display tentative pre-roll before the inferred first phrase.
  while (boundaries.length && boundaries[0] < (grid.manual ? 0 : first)) boundaries.shift();
  const phraseOriginSeconds = !grid.manual && anchor ? origin + first * bar : undefined;
  const sectionOrigin = phraseOriginSeconds ?? grid.downbeatSeconds;
  const descriptors = boundaries.map((start, i) => average(start, boundaries[i + 1] ?? count));
  const groups: { vector: number[]; id: string; members: number[] }[] = [];
  const assignments = descriptors.map((vector, index) => {
    let match = groups.reduce<typeof groups[number] | undefined>((best, item) =>
      !best || distance(vector, item.vector) < distance(vector, best.vector) ? item : best, undefined);
    if (!match || distance(vector, match.vector) > .105) {
      const number = groups.length;
      match = { vector, id: number < 26 ? String.fromCharCode(65 + number) : `G${number + 1}`, members: [] };
      groups.push(match);
    }
    match.members.push(index); return match;
  });
  const energy = descriptors.map(values => values.slice(0, 3).reduce((sum, value) => sum + value, 0));
  const maxEnergy = Math.max(...energy);
  const recurring = groups.filter(group => group.members.length > 1).map(group => ({
    group, energy: group.members.reduce((sum, index) => sum + energy[index], 0) / group.members.length
  })).sort((a, b) => b.energy - a.energy);
  // Avoid calling every loud section a chorus in a compressed/mastered mix.
  const chorus = recurring.length > 1 && recurring[0].energy > recurring[1].energy * 1.1 ? recurring[0].group : undefined;
  const sections = boundaries.map((start, index): AudioSection => {
    const end = boundaries[index + 1] ?? count;
    const vector = descriptors[index], group = assignments[index];
    const previous = descriptors[index - 1];
    const firstEnergy = Math.hypot(...rms[start]);
    const lastEnergy = Math.hypot(...rms[end - 1]);
    let label = 'Section';
    const boundaryKind = evidence.get(start)!;
    let reason = boundaryKind === 'confirmed' ? 'Acoustic boundary linked to trusted Cue; energy compared with previous 8 beats' :
      boundaryKind === 'inferred' ? 'Cue 1.1 inferred by counting complete phrases backwards from trusted Cues' : 'Acoustic change; phrase length not yet confirmed';
    if (index === 0 && grid.manual) reason = 'Manually adjusted first downbeat';
    else if (index === 0 && !anchor) reason = 'First downbeat; no trusted phrase chain available';
    if (boundaries.length > 1) {
      if (index === 0 && energy[index] < maxEnergy * .8) label = 'Intro';
      else if (index === boundaries.length - 1 && energy[index] < maxEnergy * .75) label = 'Outro';
      else if (previous && vector[0] > previous[0] + .2 && energy[index] > energy[index - 1] * 1.25) label = 'Drop';
      else if (lastEnergy > firstEnergy * 1.5 && energy[index] < maxEnergy * .9) label = 'Build-Up';
      else if (group === chorus) label = 'Chorus';
      else if (group.members.length > 1 && energy[index] < maxEnergy * .8) label = 'Verse';
      else if (previous && energy[index] < energy[index - 1] * .7) label = 'Breakdown';
    }
    if (group.members.length > 1) reason += `; similar to ${group.id} sections`;
    if (label !== 'Section') reason += `; ${label} is a tentative name`;
    if (boundaries.length === 1) reason = 'No clear internal transition; one continuous section';
    if (grid.variableTempo || (!grid.manual && grid.downbeatConfidence < .25)) reason += '; check beatgrid before using Cue';
    const gridReliability = grid.variableTempo ? .4 : grid.manual ? 1 : Math.max(.35, Math.min(grid.confidence, grid.downbeatConfidence));
    const beats = Math.min((end - start) * grid.beatsPerBar, (duration - origin - start * bar) / beat);
    return { startSeconds: origin + start * bar, endSeconds: Math.min(duration, origin + end * bar), startBar: Math.round((origin + start * bar - sectionOrigin) / bar) + 1,
      bars: Math.min(end - start, (duration - origin) / bar - start), group: group.id, label,
      beats, boundaryKind,
      confidence: Math.min(.9, (boundaryKind === 'inferred' ? .35 : boundaryKind === 'confirmed' ? .65 + novelty[start] : .35 + novelty[start]) * gridReliability), reason };
  });
  return { sections: refinePhrases(sections, bands, sampleRate, grid), phraseOriginSeconds };
}
