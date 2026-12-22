import type { AudioAnalysis, AudioSection } from '../types';

export const sectionBeatCount = (s: AudioSection, grid: AudioAnalysis) =>
  (s.endSeconds - s.startSeconds) / (60 / grid.bpm * 4 / (grid.beatUnit ?? 4));
export const isPhraseAligned = (beats: number) => beats > 0 && Math.abs(beats / 32 - Math.round(beats / 32)) < .001;

// Move one shared boundary. Other Cues remain fixed; neighbouring lengths absorb the change.
export function moveCueBoundary(grid: AudioAnalysis, index: number, seconds: number): AudioSection[] | undefined {
  const source = grid.sections;
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  if (!source?.length || index < 0 || index > source.length || !Number.isFinite(seconds) || !(beat > 0)) return;
  if (index === source.length) {
    const last = source.at(-1)!;
    if (last.endCue || seconds <= last.startSeconds + beat * .01 || seconds >= last.endSeconds - beat * .01) return;
    return moveCueBoundary({ ...grid, sections: [...source, { ...last, startSeconds: last.endSeconds,
      label: 'End', group: 'END', endCue: true }] }, index, seconds);
  }
  const previous = source[index - 1], current = source[index];
  if (seconds < 0 || seconds <= (previous?.startSeconds ?? -beat) + beat * .01 ||
    seconds >= current.endSeconds - beat * .01 || Math.abs(seconds - current.startSeconds) < 1e-7) return;
  return source.map((s, i) => {
    if (i !== index && i !== index - 1) return s;
    const startSeconds = i === index ? seconds : s.startSeconds;
    const endSeconds = i === index - 1 ? seconds : s.endSeconds;
    const beats = (endSeconds - startSeconds) / beat;
    return { ...s, startSeconds, endSeconds, beats, bars: beats / grid.beatsPerBar,
      startBar: 1 + (startSeconds - (s.localPhraseOriginSeconds ?? grid.downbeatSeconds)) / beat / grid.beatsPerBar,
      naming: undefined, lowAnchor: false, dropAnchor: false, lowKickCoverage: undefined,
      buildUpRhythm: undefined, confidence: 1, boundaryKind: 'confirmed', reason: 'Cue adjusted manually' };
  });
}

// Translate following starts together; the fixed audio tail absorbs the final change.
export function shiftCueChain(grid: AudioAnalysis, index: number, seconds: number): AudioSection[] | undefined {
  const source = grid.sections, beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  if (!source?.length || index < 0 || index >= source.length || !Number.isFinite(seconds) || !(beat > 0)) return;
  const delta = seconds - source[index].startSeconds;
  if (Math.abs(delta) < 1e-7 || seconds < 0 || index > 0 && seconds <= source[index - 1].startSeconds + beat * .01 ||
    source.at(-1)!.startSeconds + delta >= source.at(-1)!.endSeconds - beat * .01) return;
  return source.map((s, i) => {
    if (i < index - 1) return s;
    const startSeconds = s.startSeconds + (i >= index ? delta : 0);
    const endSeconds = s.endSeconds + (i >= index - 1 && i < source.length - 1 ? delta : 0);
    const beats = (endSeconds - startSeconds) / beat;
    return {...s, startSeconds, endSeconds, beats, bars: beats / grid.beatsPerBar,
      startBar: s.startBar + (i >= index ? delta / beat / grid.beatsPerBar : 0),
      localPhraseOriginSeconds: s.localPhraseOriginSeconds === undefined ? undefined : s.localPhraseOriginSeconds + (i >= index ? delta : 0),
      naming: undefined, lowAnchor: false, dropAnchor: false, lowKickCoverage: undefined,
      buildUpRhythm: undefined, confidence: 1, boundaryKind: 'confirmed', reason: 'Cue chain shifted manually'};
  });
}
