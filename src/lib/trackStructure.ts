import type { AudioAnalysis, AudioSection } from '../types';
import { kickEnvelope } from './phraseRefinement';
import { normalizeEndSections } from './endCue';
import { measureBuildUpRhythm } from './buildUpRhythm';

export const TRACK_PIPELINE_VERSION = 6;

// Compare 16+32 against 32+16 over the same 48 beats. A sustained Low
// collapse at 16, coherent Mid for 32 and kick recovery at 48 outrank the old
// phrase phase. A final 4/8-beat fill cannot satisfy these conditions.
function alignPairedPhrases(input: AudioSection[], grid: AudioAnalysis,
  power: (a: number, b: number) => number, events: number[], mid: Float32Array[], rate: number): AudioSection[] {
  if (!mid.length) return input;
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const midPower = (a: number, b: number) => {
    let sum = 0, count = 0;
    for (const channel of mid) for (let i = Math.max(0, Math.floor(a * rate)); i < Math.min(channel.length, Math.ceil(b * rate)); i++) {
      sum += channel[i] ** 2; count++;
    }
    return sum / Math.max(1, count);
  };
  const hits = (at: number, n: number) => Array.from({ length: n }, (_, b) =>
    events.some(t => Math.abs(t - at - b * beat) < beat * .22)).filter(Boolean).length;
  const peak = Math.max(...input.filter(s => !s.endCue).map(s => power(s.startSeconds, s.endSeconds)));
  let result = input;
  for (let i = 2; i < result.length; i++) {
    const source = result[i], at = source.startSeconds, split = at + 16 * beat, recovery = split + 32 * beat;
    const length = (source.endSeconds - at) / beat;
    if (source.endCue || source.group === '?' || result.slice(0, i).filter(s => !s.endCue && s.group !== '?').length < 2 ||
      ![16, 32].some(n => Math.abs(length - n) < .1)) continue;
    const barrier = result.slice(i).find((s, j) => s.endCue || s.reason.includes('Short weak/kickless lead-in') ||
      j > 0 && Math.abs(s.startSeconds - result[i + j - 1].endSeconds) > .001);
    const until = barrier?.startSeconds ?? result.at(-1)!.endSeconds;
    if (recovery + 8 * beat > until + .001) continue;
    const loud = power(at, split), quiet = power(split, recovery);
    if (loud < peak * .5 || hits(at, 16) < 12 || quiet > loud * .4 ||
      power(split, split + 8 * beat) > power(split - 8 * beat, split) * .45 ||
      power(recovery, recovery + 8 * beat) < loud * .6 || hits(recovery, 8) < 6 ||
      power(recovery, recovery + 8 * beat) < power(recovery - 8 * beat, recovery) * 2.5) continue;
    const midBeats = Array.from({ length: 32 }, (_, b) => midPower(split + b * beat, split + (b + 1) * beat));
    const median = [...midBeats].sort((a, b) => a - b)[16];
    const first = midBeats.slice(0, 16).reduce((a, b) => a + b, 0);
    const second = midBeats.slice(16).reduce((a, b) => a + b, 0);
    let run = 0, longest = 0;
    for (const p of midBeats) { if (p >= median * .25) longest = Math.max(longest, ++run); else run = 0; }
    if (median < 1e-8 || longest < 24 ||
      Math.min(first, second) < Math.max(first, second) * .4) continue;
    const make = (start: number, end: number, label: string, reason: string): AudioSection => {
      const original = result.find(s => start >= s.startSeconds - .001 && start < s.endSeconds - .001) ?? source;
      const beats = (end - start) / beat;
      return { ...original, startSeconds: start, endSeconds: end, beats, bars: beats / grid.beatsPerBar,
        startBar: source.startBar + (start - at) / beat / grid.beatsPerBar,
        localPhraseOriginSeconds: recovery, label, group: label === 'Unknown' ? '?' : source.group, reason,
        boundaryKind: 'confirmed', naming: undefined, buildUpRhythm: undefined,
        dropAnchor: label === 'Drop', lowAnchor: label === 'Drop', lowKickCoverage: undefined,
        buildUpAnchor: label === 'Build Up', outroCandidate: false, endCue: false };
    };
    const replacements = [make(at, split, 'Drop', '16-beat Drop ends at sustained Low collapse; adjacent coherent Mid phrase takes 32 beats'),
      make(split, recovery, 'Build Up', '32-beat Mid phrase confirmed between Low collapse and strong kick recovery; 16+32 preferred over 32+16')];
    // Recount only the uninterrupted suffix; actual gaps and End are barriers.
    for (let cursor = recovery; until - cursor > beat * .1;) {
      const remaining = (until - cursor) / beat;
      const n = remaining >= 31.9 ? 32 : remaining >= 15.9 ? 16 : remaining;
      const end = Math.min(until, cursor + n * beat);
      replacements.push(make(cursor, end, n >= 15.9 ? 'Section' : 'Unknown',
        'Phrase counted from acoustically confirmed recovery after adjacent 16+32 pair'));
      cursor = end;
    }
    result = [...result.slice(0, i), ...replacements, ...result.filter(s => s.startSeconds >= until - .001)];
    i++; // Do not reinterpret the confirmed Mid phrase as another Drop.
  }
  return result;
}

// An aligned 4/8-beat kickless fill is inside the phrase, not an offset. Only
// absorb it when the preceding fragment and the recovery complete 16/32 beats.
function absorbAlignedFills(input: AudioSection[], grid: AudioAnalysis): AudioSection[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const result: AudioSection[] = [];
  let shift = 0;
  for (const [index, original] of input.entries()) {
    const s = { ...original, startSeconds: original.startSeconds + shift,
      endSeconds: original.endSeconds + (index < input.length - 1 ? shift : 0),
      ...(original.localPhraseOriginSeconds === undefined ? {} : { localPhraseOriginSeconds: original.localPhraseOriginSeconds + shift }) };
    if (shift) {
      s.startBar += shift / beat / grid.beatsPerBar;
      s.beats = (s.endSeconds - s.startSeconds) / beat; s.bars = s.beats / grid.beatsPerBar;
    }
    const prior = result.at(-1), length = (s.endSeconds - s.startSeconds) / beat;
    const combined = prior ? (s.endSeconds - prior.startSeconds) / beat : 0;
    const whole = [16, 32].find(n => Math.abs(combined - n) < .1);
    const origin = prior?.localPhraseOriginSeconds ?? grid.phraseOriginSeconds ?? input[0]?.startSeconds;
    const phase = (s.endSeconds - origin) / beat / 16;
    if (prior && !prior.endCue && s.reason.includes('Short weak/kickless lead-in') &&
      Math.min(Math.abs(length - 4), Math.abs(length - 8)) < .1 && whole &&
      Math.abs(phase - Math.round(phase)) < .1 / 16 && Math.abs(prior.endSeconds - s.startSeconds) < .001) {
      const end = prior.startSeconds + whole * beat;
      result[result.length - 1] = { ...prior, endSeconds: end, beats: whole, bars: whole / grid.beatsPerBar,
        group: prior.group === '?' ? 'A' : prior.group, label: 'Section', naming: undefined,
        reason: 'Aligned 4/8-beat fill retained inside a complete phrase; no off-grid recovery' };
      shift += end - s.endSeconds;
    } else result.push(s);
  }
  return result;
}

// Protect a full 32-beat Drop before accepting a tempting 16-beat boundary.
// The last quarter can be a fill: at least 24 consecutive beat windows must
// retain strong Low, with a real repeated kick train supporting the full span.
function protectDropWindows(input: AudioSection[], grid: AudioAnalysis, power: (a: number, b: number) => number,
  events: number[], peak: number): AudioSection[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  let result = input;
  const end = input.at(-1)?.endSeconds ?? 0;
  const measured = (start: number) => {
    if (start + 32 * beat > end + .001) return false;
    // Unabsorbed recoveries are genuine off-grid barriers, even if a proxy
    // waveform happens to stay loud. A confirmed phrase cannot bridge them.
    if (input.some(s => s.reason.includes('Short weak/kickless lead-in') &&
      s.startSeconds < start + 32 * beat - .001 && s.endSeconds > start + .001)) return false;
    let run = 0, longest = 0, hits = 0;
    for (let b = 0; b < 32; b++) {
      const at = start + b * beat;
      if (power(at, at + beat) >= peak * .16) longest = Math.max(longest, ++run); else run = 0;
      if (events.some(t => Math.abs(t - at) < beat * .22)) hits++;
    }
    return longest >= 24 && hits >= 20 && power(start, start + 32 * beat) >= peak * .45;
  };
  for (let i = 0; i < result.length; i++) {
    const source = result[i];
    const lowLed = source.lowAnchor && i > 0 && Math.abs((result[i - 1].endSeconds - result[i - 1].startSeconds) / beat - 32) < .1;
    if (!(source.dropAnchor || lowLed) || (source.endSeconds - source.startSeconds) / beat >= 31.9 || !measured(source.startSeconds)) continue;
    let until = source.startSeconds;
    const replacements: AudioSection[] = [];
    // Continue counting from this anchor; an acoustic boundary at beat 16
    // cannot reset the following Drop's phase to a different half phrase.
    while (measured(until)) {
      replacements.push({ ...source, startSeconds: until, endSeconds: until + 32 * beat, beats: 32,
        bars: 32 / grid.beatsPerBar, startBar: source.startBar + (until - source.startSeconds) / beat / grid.beatsPerBar,
        label: source.dropAnchor || replacements.length > 0 ? 'Drop' : 'Section', group: source.group,
        dropAnchor: !!source.dropAnchor || replacements.length > 0, lowAnchor: true, naming: undefined,
        boundaryKind: 'confirmed', reason: '32-beat Drop confirmed by at least 24 consecutive strong Low beats; final fill kept inside phrase' });
      until += 32 * beat;
    }
    let j = i;
    while (j < result.length && result[j].endSeconds <= until + .001) j++;
    const suffix = result.slice(j);
    if (suffix[0] && suffix[0].startSeconds < until - .001) {
      const s = suffix[0], beats = (s.endSeconds - until) / beat;
      suffix[0] = { ...s, startSeconds: until, beats, bars: beats / grid.beatsPerBar,
        startBar: s.startBar + (until - s.startSeconds) / beat / grid.beatsPerBar,
        label: 'Section', dropAnchor: false, lowAnchor: false, naming: undefined, buildUpRhythm: undefined,
        reason: 'Section begins after a verified complete 32-beat Drop' };
    }
    result = [...result.slice(0, i), ...replacements, ...suffix];
    i += replacements.length - 1;
  }
  return result;
}

// Once two consecutive 32-beat phrases establish phase, an acoustic fragment
// inside the next phrase must not move every later Cue. Actual recovered gaps
// remain explicit barriers and establish their own local phase.
function restoreEstablishedPhrases(input: AudioSection[], grid: AudioAnalysis): AudioSection[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const result: AudioSection[] = [];
  let run = 0;
  for (let i = 0; i < input.length; i++) {
    const s = input[i];
    const gap = (section: AudioSection) => section.reason.includes('Short weak/kickless lead-in');
    if (s.endCue || gap(s)) { result.push(s); run = 0; continue; }
    const length = (s.endSeconds - s.startSeconds) / beat;
    if (run >= 2 && Math.abs(length - 32) > .1) {
      const internalFill = (x: AudioSection) => {
        const duration = (x.endSeconds - x.startSeconds) / beat;
        const position = (x.endSeconds - s.startSeconds) / beat / 32;
        return gap(x) && Math.min(Math.abs(duration - 4), Math.abs(duration - 8)) < .15 &&
          position >= 1 && Math.abs(position - Math.round(position)) < .003;
      };
      let end = i;
      while (end + 1 < input.length && (!gap(input[end + 1]) || internalFill(input[end + 1])) && !input[end + 1].endCue &&
        Math.abs(input[end].endSeconds - input[end + 1].startSeconds) < .001) end++;
      const broken = input.slice(i, end + 1).some(x => x.group === '?' && (x.endSeconds - x.startSeconds) / beat < 16 && (!gap(x) || internalFill(x)));
      if (broken && (input[end].endSeconds - s.startSeconds) / beat >= 32) {
        let at = s.startSeconds;
        const until = input[end].endSeconds;
        while (until - at > beat * .1) {
          const remaining = (until - at) / beat;
          const beats = remaining >= 32 - .1 ? 32 : remaining >= 16 - .1 ? 16 : remaining;
          const finish = Math.min(until, at + beats * beat);
          const source = input.slice(i, end + 1).find(x => at >= x.startSeconds - .001 && at < x.endSeconds - .001) ?? s;
          const musical = beats >= 15.9;
          result.push({ ...source, startSeconds: at, endSeconds: finish, beats: (finish - at) / beat,
            bars: (finish - at) / beat / grid.beatsPerBar, startBar: s.startBar + (at - s.startSeconds) / beat / grid.beatsPerBar,
            label: musical ? 'Section' : 'Unknown', group: musical ? s.group === '?' ? 'A' : s.group : '?',
            naming: undefined, dropAnchor: false, lowAnchor: false, lowKickCoverage: undefined, boundaryKind: 'inferred',
            reason: '32-beat phase retained after two complete phrases; internal acoustic changes and pre-Drop fill do not reset Cue phase' });
          at = finish;
        }
        i = end; run = 0; continue;
      }
    }
    result.push(s);
    run = s.group !== '?' && Math.abs(length - 32) < .1 ? run + 1 : 0;
  }
  return result;
}

// Repair phrase fragments, never real recovered off-grid gaps. Modal length is
// a prior supported by neighbouring boundaries, not a ruler imposed on a song.
export function prepareTrackSections(input: AudioSection[], grid: AudioAnalysis, low: Float32Array[], rate: number,
  rhythmChannels: Float32Array[] = [], midChannels: Float32Array[] = []): AudioSection[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  if (grid.manualCues) return input;
  if (!input.length || !low.length || !(beat > 0)) return input;
  input = absorbAlignedFills(input, grid);
  const { envelope, step, events } = kickEnvelope(low, rate, .3);
  const power = (a: number, b: number) => {
    let sum = 0, count = 0;
    for (let i = Math.max(0, Math.floor(a / step)); i < Math.min(envelope.length, Math.ceil(b / step)); i++) { sum += envelope[i] ** 2; count++; }
    return sum / Math.max(1, count);
  };
  const votes = [16, 32].map(beats => ({ beats, votes: input.filter(s => s.group !== '?' && Math.abs((s.endSeconds - s.startSeconds) / beat - beats) < .1).length }));
  const songPeak = Math.max(...input.map(s => power(s.startSeconds, s.endSeconds)));
  votes.sort((a, b) => b.votes - a.votes || b.beats - a.beats);
  const modal = votes[0].beats;
  const merged: AudioSection[] = [];
  for (let i = 0; i < input.length; i++) {
    const source = input[i];
    let endIndex = i;
    const length = (source.endSeconds - source.startSeconds) / beat;
    if (!source.endCue && !(i === 0 && source.group === '?') && length < modal - .1 && !source.reason.includes('Short weak/kickless lead-in')) {
      for (let j = i + 1; j < input.length; j++) {
        if (input[j].endCue || input[j].reason.includes('Short weak/kickless lead-in') ||
          Math.abs(input[j].startSeconds - input[j - 1].endSeconds) > .001) break;
        const duration = (input[j].endSeconds - source.startSeconds) / beat;
        if (duration > modal + .1) break;
        const energies = input.slice(i, j + 1).map(s => power(s.startSeconds, s.endSeconds));
        const similar = Math.max(...energies) < Math.max(1e-10, Math.min(...energies)) * 4 || Math.max(...energies) < songPeak * .12;
        const fragments = input.slice(i + 1, j + 1).some(s => s.group === '?' || (s.endSeconds - s.startSeconds) / beat < 15.9);
        if (Math.abs(duration - modal) < .1 && similar && fragments) { endIndex = j; break; }
      }
    }
    if (endIndex > i) {
      merged.push({ ...source, endSeconds: input[endIndex].endSeconds, beats: modal, bars: modal / grid.beatsPerBar,
        group: source.group === '?' ? 'A' : source.group, label: 'Section', naming: undefined,
        reason: 'Track phrase repair: adjacent fragments share Low energy and complete the modal phrase; fills remain inside the section' });
      i = endIndex;
    } else merged.push({ ...source });
  }
  const repaired = alignPairedPhrases(normalizeEndSections(restoreEstablishedPhrases(merged, grid), grid), grid,
    power, events, midChannels, rate);
  const powers = repaired.map(s => power(s.startSeconds, s.endSeconds));
  const peak = Math.max(...powers);
  let musicalIndex = -1;
  let sections: AudioSection[] = repaired.map((s, i) => {
    const beats = (s.endSeconds - s.startSeconds) / beat;
    let hits = 0;
    for (let at = s.startSeconds; at < s.endSeconds - beat * .1; at += beat) if (events.some(t => Math.abs(t - at) < beat * .22)) hits++;
    const coverage = hits / Math.max(1, Math.round(beats));
    if (!s.endCue && s.group !== '?') musicalIndex++;
    const strong = !s.endCue && s.group !== '?' && musicalIndex >= 2 && beats >= 15.9 &&
      powers[i] >= peak * .5 && coverage >= .625;
    return { ...s, label: s.buildUpAnchor ? 'Build Up' : strong ? 'Drop' : s.group === '?' ? 'Unknown' : s.endCue ? 'End' : 'Section',
      dropAnchor: strong && !s.buildUpAnchor, naming: s.naming,
      lowAnchor: strong || s.lowAnchor, lowKickCoverage: strong ? coverage : s.lowKickCoverage };
  });
  sections = protectDropWindows(sections, grid, power, events, peak);
  const highs = rhythmChannels.length ? measureBuildUpRhythm(sections, grid, rhythmChannels, rate).map(r => ({ ...r, band: 'treble' as const })) : sections.map(s => s.buildUpRhythm);
  const mids = midChannels.length ? measureBuildUpRhythm(sections, grid, midChannels, rate).map(r => ({ ...r, band: 'mid' as const })) : [];
  const rhythms = highs.map((r, i) => (mids[i]?.score ?? 0) > (r?.score ?? 0) ? mids[i] : r);
  for (let i = sections.length - 1; i >= 0; i--) {
    const s = sections[i], rhythm = rhythms[i];
    if (rhythm) s.buildUpRhythm = rhythm;
    if (rhythm && rhythm.score > 0 && !(s.dropAnchor && s.reason.startsWith('32-beat Drop confirmed')) && sections[i + 1]?.dropAnchor && !s.endCue && s.group !== '?') {
      s.label = 'Build Up'; s.dropAnchor = false;
    }
  }
  // Track Type Drop runs normally span one or two phrases. A final continuation
  // after two Drops is an Outro/Verse candidate; Vocal resolves it at step 2.
  let dropRun = 0;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (s.endCue || s.group === '?' || s.label === 'Build Up') { dropRun = 0; continue; }
    if (s.dropAnchor) {
      dropRun++;
      const finalContinuation = dropRun > 2 && sections.slice(i + 1).every(x => x.endCue || x.group === '?' || x.dropAnchor);
      s.outroCandidate = finalContinuation;
      if (finalContinuation) { s.dropAnchor = false; s.label = 'Section'; }
    } else { dropRun = 0; s.outroCandidate = false; }
  }
  const last = sections.at(-1);
  // A reverb/encoding tail can exceed eight beats. Require measured decay,
  // rather than classifying a quiet but still musical final phrase as End.
  if (last && !last.endCue && last.group === '?' && last.beats! >= 8 && last.beats! < 16 && sections.length > 1 &&
    power(last.startSeconds, last.endSeconds) < peak * .15 &&
    power(Math.max(last.startSeconds, last.endSeconds - 4 * beat), last.endSeconds) < peak * .005) {
    sections[sections.length - 1] = { ...last, label: 'End', group: 'END', endCue: true, dropAnchor: false,
      reason: 'End at established next phrase boundary; remaining audio is a measured fading tail', lowAnchor: false };
  }
  return normalizeEndSections(sections, grid);
}
