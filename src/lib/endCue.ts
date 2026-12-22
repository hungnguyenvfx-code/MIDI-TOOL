import type { AudioAnalysis, AudioSection } from '../types';

// Several short Unknown fragments can describe one ending (e.g. 4 + 4 beats).
// Preserve its first Cue and all audio time, with no sections after that End.
export function normalizeEndSections(sections: AudioSection[], grid: AudioAnalysis): AudioSection[] {
  if (grid.manualCues) return sections;
  const last = sections.at(-1), beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  if (!last || last.endCue || !Number.isFinite(beat) || beat <= 0) return sections;
  const short = (s: AudioSection) => s.endSeconds > s.startSeconds && (s.endSeconds - s.startSeconds) / beat < 8 - 1e-7;
  if (!short(last)) return sections;
  let first = sections.length - 1;
  while (first > 0 && short(sections[first - 1]) && sections[first - 1].group === '?' && sections[first].group === '?' &&
    Math.abs(sections[first - 1].endSeconds - sections[first].startSeconds) < .001) first--;
  const source = sections[first], beats = (last.endSeconds - source.startSeconds) / beat;
  return [...sections.slice(0, first), { ...source, endSeconds: last.endSeconds, beats, bars: beats / grid.beatsPerBar,
    label: 'End', group: 'END', endCue: true, lowAnchor: false, lowKickCoverage: undefined,
    reason: 'End at the first Cue of the short final tail; following short Unknown fragments absorbed',
    ...(source.naming ? { naming: { ...source.naming, version: 3 as const, rule: 'End' as const } } : {}) }];
}

// End is a marker, not a zero-length section. Keep the inferred next phrase
// boundary before a short encoding tail instead of using the file duration.
export function getEndCue(sections: AudioSection[], grid: AudioAnalysis): AudioSection | undefined {
  // Section numbers change when earlier missing phrases are recovered.
  // End always follows the final phrase, never a fixed list index.
  const last = normalizeEndSections(sections, grid).at(-1);
  if (last?.endCue) return { ...last, endSeconds: last.startSeconds, bars: 0, beats: 0, label: 'Cue End' };
  if (!last || last.label === 'Unknown') return;
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  if (!Number.isFinite(beat) || beat <= 0) return;
  const beats = (last.endSeconds - last.startSeconds) / beat;
  const phrase = Math.round(beats / 16) * 16;
  const startSeconds = last.startSeconds + phrase * beat;
  if (phrase < 16 || startSeconds > last.endSeconds + 1e-7 || last.endSeconds - startSeconds >= beat) return;
  return { ...last, startSeconds, endSeconds: startSeconds, startBar: last.startBar + phrase / grid.beatsPerBar,
    bars: 0, beats: 0, label: 'Cue End', lowAnchor: false, lowKickCoverage: undefined,
    boundaryKind: 'inferred', reason: 'Next phrase first beat inferred from the final complete phrase and BPM' };
}
