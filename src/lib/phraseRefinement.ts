import type { AudioAnalysis, AudioSection } from '../types';

// Low-band transients are a kick proxy, not an instrument classifier. Require
// attack, decay and repeated beat spacing so sustained bass cannot act as a Cue.
export function kickEnvelope(channels: Float32Array[], rate: number, floorRatio = .7) {
  const hop = Math.max(1, Math.round(rate * .01));
  const envelope: number[] = [];
  for (let at = 0; at < channels[0].length; at += hop) {
    let power = 0;
    const end = Math.min(channels[0].length, at + hop);
    for (const channel of channels) for (let i = at; i < end; i++) power += channel[i] ** 2;
    envelope.push(Math.sqrt(power / ((end - at) * channels.length)));
  }
  const sorted = [...envelope].sort((a, b) => a - b);
  const floor = Math.max(.00001, sorted[Math.floor(sorted.length * .95)] * floorRatio);
  const candidates: { time: number; peak: number }[] = [];
  for (let i = 6; i < envelope.length - 12; i++) {
    const peak = envelope[i];
    if (peak < floor || peak < envelope[i - 1] || peak <= envelope[i + 1]) continue;
    const before = Math.min(...envelope.slice(i - 6, i));
    const after = Math.min(...envelope.slice(i + 4, i + 13));
    if (peak - before < Math.max(floor * .45, peak * .3) || after > peak * .8) continue;
    let onset = i;
    while (onset > i - 6 && envelope[onset - 1] > before + (peak - before) * .15) onset--;
    const time = onset * hop / rate;
    candidates.push({ time, peak });
  }
  const events: number[] = [];
  for (const candidate of candidates.sort((a, b) => b.peak - a.peak)) {
    if (events.every(time => Math.abs(time - candidate.time) > .17)) events.push(candidate.time);
  }
  events.sort((a, b) => a - b);
  return { envelope, events, step: hop / rate };
}

export function refinePhrases(sections: AudioSection[], bands: Float32Array[][], rate: number, grid: AudioAnalysis): AudioSection[] {
  if (!sections.length) return sections;
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const { events, envelope, step } = kickEnvelope(bands[0], rate);
  const energy = (a: number, b: number) => {
    const values = envelope.slice(Math.max(0, Math.floor(a / step)), Math.min(envelope.length, Math.ceil(b / step)));
    return values.reduce((sum, v) => sum + v * v, 0) / Math.max(1, values.length);
  };
  const coverage = (a: number, beats: number) => {
    let hits = 0;
    for (let i = 0; i < beats; i++) if (events.some(t => Math.abs(t - (a + i * beat)) < beat * .2)) hits++;
    return hits / beats;
  };
  const result: AudioSection[] = [];
  let localAnchor: number | undefined;
  const append = (source: AudioSection, start: number, end: number, reason?: string, unknown = false) => {
    if (end - start < .001) return;
    const measured = (end - start) / beat;
    const beats = Math.abs(measured - Math.round(measured)) < 1e-8 ? Math.round(measured) : measured;
    result.push({ ...source, startSeconds: start, endSeconds: end, beats, bars: beats / grid.beatsPerBar,
      startBar: localAnchor === undefined ? source.startBar + (start - source.startSeconds) / beat / grid.beatsPerBar :
        1 + (start - localAnchor) / beat / grid.beatsPerBar,
      ...(localAnchor === undefined ? {} : { localPhraseOriginSeconds: localAnchor }),
      ...(reason ? { reason, boundaryKind: unknown ? 'tentative' as const : 'confirmed' as const } : {}),
      ...(unknown ? { label: 'Unknown', group: '?', confidence: Math.min(source.confidence, .35) } : {}) });
  };
  for (let index = 0; index < sections.length; index++) {
    const source = sections[index];
    // After a gap, phase belongs to the recovered kick, never the global ruler.
    let start = localAnchor === undefined ? source.startSeconds : result.at(-1)?.endSeconds ?? source.startSeconds;
    let end = source.endSeconds;
    if (localAnchor !== undefined && index < sections.length - 1) {
      end = localAnchor + Math.max(16, Math.round((end - localAnchor) / beat / 16) * 16) * beat;
      end = Math.min(end, sections.at(-1)!.endSeconds);
    }
    if (end <= start) continue;
    // Only a short weak lead-in followed by a sustained kick train is a gap.
    // Long kickless breakdowns remain musical sections.
    if (index > 0 && end - start >= 12 * beat && coverage(start, 4) <= .25) {
      const recovery = events.find(t => t >= start + 3.5 * beat && t <= start + 8.75 * beat &&
        coverage(t, 4) >= .75 && coverage(t, 8) >= .625 &&
        energy(start, t) < energy(t, Math.min(end, t + 8 * beat)) * .5);
      if (recovery !== undefined) {
        append(source, start, recovery, 'Short weak/kickless lead-in outside the phrase; duration retained without rounding', true);
        localAnchor = recovery; start = recovery;
        if (index < sections.length - 1) end = Math.min(sections.at(-1)!.endSeconds, start + Math.max(16, Math.round((end - start) / beat / 16) * 16) * beat);
      }
    }
    let previous = start;
    for (let split = start + 16 * beat; split <= end - 15.9 * beat; split += 16 * beat) {
      const left = coverage(split - 16 * beat, 16), right = coverage(split, 16);
      if (Math.max(left, right) >= .65 && Math.min(left, right) <= .3 && Math.abs(left - right) >= .4) {
        append(source, previous, split, '16-beat comparison: sustained kick presence changes between adjacent phrases');
        previous = split;
      }
    }
    append(source, previous, end, localAnchor === undefined ? undefined : 'Phrase counted from recovered kick onset using BPM; independent of the global ruler');
  }
  // A sub-beat file tail is not another musical section.
  const tail = result.at(-1), prior = result.at(-2);
  if (tail && prior && tail.endSeconds - tail.startSeconds < beat && tail.label !== 'Unknown') {
    prior.endSeconds = tail.endSeconds;
    prior.beats = (prior.endSeconds - prior.startSeconds) / beat;
    prior.bars = prior.beats / grid.beatsPerBar;
    result.pop();
  }
  return completePhraseChain(result, grid, energy, coverage);
}

// Retain acoustic anchors; fill the space between them in 16/32-beat units.
// Backward counting makes 48 beats = 16 + 32 before the next trusted Cue.
function completePhraseChain(sections: AudioSection[], grid: AudioAnalysis,
  energy: (a: number, b: number) => number, coverage: (a: number, beats: number) => number): AudioSection[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const reference = Math.max(1e-12, ...sections.filter(s => s.label !== 'Unknown').map(s =>
    energy(s.startSeconds, Math.min(s.endSeconds, s.startSeconds + 8 * beat))));
  const validate = (s: AudioSection) => s.label !== 'Unknown' &&
    (s.endSeconds - s.startSeconds) / beat >= 15.9 &&
    energy(s.startSeconds, Math.min(s.endSeconds, s.startSeconds + 8 * beat)) >= reference * .4 &&
    coverage(s.startSeconds, 8) >= .5 && coverage(s.startSeconds, 16) >= .625;
  const trusted = sections.map(validate);
  const completed: AudioSection[] = [];
  for (let index = 0; index < sections.length; index++) {
    const source = sections[index];
    if (source.label === 'Unknown') { completed.push(source); continue; }
    const length = (source.endSeconds - source.startSeconds) / beat;
    const units = Math.floor((length + 1e-7) / 16);
    const backward = trusted[index + 1] || (!trusted[index] && sections[index + 1]?.boundaryKind === 'confirmed');
    const remainder = Math.max(0, length - units * 16);
    const cuts: { beats: number; unknown?: boolean }[] = [];
    // Unknown is the explicit exception for non-phrase audio. Sub-frame
    // encoding tails remain outside the musical sections and End Cue.
    if (backward && remainder > .1) cuts.push({ beats: remainder, unknown: true });
    let remaining = units;
    if (backward && remaining % 2) { cuts.push({ beats: 16 }); remaining--; }
    while (remaining > 0) { const take = Math.min(2, remaining); cuts.push({ beats: take * 16 }); remaining -= take; }
    if (!backward && remainder > .1) cuts.push({ beats: remainder, unknown: true });
    let start = source.startSeconds;
    for (const cut of cuts) {
      const inserted = start > source.startSeconds + 1e-7;
      const inferred = inserted || (cuts.length > 1 && !trusted[index]);
      const lowAnchor = !cut.unknown && !inserted && trusted[index];
      const section: AudioSection = { ...source, startSeconds: start, endSeconds: start + cut.beats * beat,
        beats: cut.beats, bars: cut.beats / grid.beatsPerBar,
        startBar: source.startBar + (start - source.startSeconds) / beat / grid.beatsPerBar,
        lowAnchor, lowKickCoverage: cut.unknown ? undefined : coverage(start, Math.min(16, cut.beats)),
        boundaryKind: cut.unknown ? 'tentative' : lowAnchor ? 'confirmed' : inferred ? 'inferred' : source.boundaryKind,
        reason: cut.unknown ? 'Non-16/32-beat remainder outside the phrase chain' : lowAnchor ?
          `${source.reason}; Low anchor: strong Low power and repeated beat-aligned kick attacks` : inferred ?
          `16/32-beat phrase counted ${backward ? 'backwards from the next trusted Cue' : 'forwards from the preceding Cue'}; boundary inferred by BPM` : source.reason,
        ...(cut.unknown ? { label: 'Unknown', group: '?', confidence: Math.min(.35, source.confidence) } : {}) };
      completed.push(section); start = section.endSeconds;
    }
  }
  return completed;
}
