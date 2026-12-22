import type { AudioAnalysis } from '../types';
import { kickEnvelope } from './phraseRefinement';

// Repeated Low recoveries identify bar phase; the loudest individual beat may
// be a backbeat or syncopated bass. Never move a user-supplied manual grid.
export function verifyLowBeatGrid(grid: AudioAnalysis, low: Float32Array[], rate: number): AudioAnalysis {
  if (grid.manual) return grid;
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4), bar = beat * grid.beatsPerBar;
  const { events, envelope, step } = kickEnvelope(low, rate);
  if (events.length < 32) return grid;
  const energy = (a: number, b: number) => {
    let sum = 0, n = 0;
    for (let i = Math.max(0, Math.floor(a / step)); i < Math.min(envelope.length, Math.ceil(b / step)); i++) { sum += envelope[i] ** 2; n++; }
    return sum / Math.max(1, n);
  };
  const phaseIndex = (time: number) => ((Math.round((time - grid.beatOffsetSeconds) / beat) % grid.beatsPerBar) + grid.beatsPerBar) % grid.beatsPerBar;
  const recoveries = events.filter((time, i) => {
    if (!i || time - events[i - 1] < beat * 1.5 || time + 8 * beat > envelope.length * step) return false;
    const error = time - grid.beatOffsetSeconds - Math.round((time - grid.beatOffsetSeconds) / beat) * beat;
    if (Math.abs(error) > .08 || energy(time - 4 * beat, time) > energy(time, time + 4 * beat) * .4) return false;
    let hits = 0;
    for (let b = 0; b < 8; b++) if (events.some(t => Math.abs(t - time - b * beat) < beat * .24)) hits++;
    return hits >= 6;
  });
  const groups = Array.from({ length: grid.beatsPerBar }, (_, index) => {
    const times = recoveries.filter(t => phaseIndex(t) === index);
    // Each vote needs an independent recovery a whole phrase away.
    const supported = times.filter(t => times.some(other => other !== t && [16, 32, 64, 128].some(n => Math.abs(Math.abs(t - other) / beat - n) < .2)));
    return { index, times: supported };
  }).sort((a, b) => b.times.length - a.times.length);
  const best = groups[0];
  if (best.times.length < 3 || best.times.length < (groups[1]?.times.length ?? 0) * 2) return grid;
  const downbeat = ((grid.beatOffsetSeconds + best.index * beat) % bar + bar) % bar;
  const priorPhase = ((grid.downbeatSeconds % bar) + bar) % bar;
  const shift = Math.abs(priorPhase - downbeat);
  // An already-correct bar grid needs no structural override: Low recovery
  // can also occur at a Verse, and must not replace its established Cue chain.
  if (Math.min(shift, bar - shift) < beat * .25) return grid;
  return { ...grid, downbeatSeconds: downbeat,
    downbeatConfidence: Math.max(grid.downbeatConfidence, Math.min(.9, .5 + best.times.length * .04)),
    lowGridAnchors: best.times };
}
