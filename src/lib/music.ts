import type { GridDivision, Project } from '../types';

export const DEFAULT_PPQ = 480;
export const BASE_PITCH_HEIGHT = 18;
export const PITCH_HEIGHT = BASE_PITCH_HEIGHT;
export const MIN_PITCH = 0;
export const MAX_PITCH = 127;

export function ticksPerBeat(project: Pick<Project, 'ppq'>) {
  return project.ppq || DEFAULT_PPQ;
}

export function ticksPerBar(project: Pick<Project, 'ppq' | 'timeSignature'>) {
  return ticksPerBeat(project) * project.timeSignature[0] * 4 / project.timeSignature[1];
}

export function gridTicks(project: Pick<Project, 'ppq' | 'grid'>) {
  const ppq = ticksPerBeat(project);
  const denominator = Number(project.grid.split('/')[1]);
  return Math.max(1, Math.round((ppq * 4) / denominator));
}

export function snapTick(value: number, project: Pick<Project, 'ppq' | 'grid' | 'gridOriginTicks'>) {
  const step = gridTicks(project);
  const origin = project.gridOriginTicks ?? 0;
  return Math.max(0, Math.round(origin + Math.round((value - origin) / step) * step));
}

export function ticksToSeconds(ticks: number, tempoBpm: number, ppq = DEFAULT_PPQ) {
  return (ticks / ppq) * (60 / tempoBpm);
}

export function secondsToTicks(seconds: number, tempoBpm: number, ppq = DEFAULT_PPQ) {
  return Math.round((seconds * tempoBpm * ppq) / 60);
}

export function ticksToPixels(ticks: number, zoom: number, ppq = DEFAULT_PPQ) {
  return (ticks / ppq) * 72 * zoom;
}

export function pixelsToTicks(px: number, zoom: number, ppq = DEFAULT_PPQ) {
  return Math.round((px / (72 * zoom)) * ppq);
}

export function nextZoom(zoom: number, direction: 1 | -1) {
  const step = Math.max(0.005, zoom * 0.08);
  return zoom + direction * step;
}

export function maxHorizontalZoom(project: Project) {
  if (!project.audioReferences.length) return 6;
  const baseWidth = ticksToPixels(maxProjectTicks(project) + ticksPerBar(project), 1, project.ppq);
  // Enough for individual samples without exceeding Chromium's layout extent.
  return Math.max(.05, Math.min(2048, 8_000_000 / Math.max(1, baseWidth)));
}

export function pitchToName(pitch: number) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const octave = Math.floor(pitch / 12) - 1;
  return `${names[pitch % 12]}${octave}`;
}

export function clampPitch(pitch: number) {
  return Math.max(0, Math.min(127, pitch));
}

export function fileNameFromPath(filePath: string) {
  return filePath.split(/[\\/]/).pop() || filePath;
}

export function filePathToUrl(filePath: string) {
  return `local-media://${encodeURIComponent(filePath)}`;
}

export function projectEndTicks(project: Project) {
  const midiMax = project.tracks.reduce((max, track) => {
    const trackMax = track.notes.reduce((noteMax, note) => Math.max(noteMax, note.startTicks + note.durationTicks), 0);
    return Math.max(max, trackMax);
  }, 0);

  const audioMax = project.audioReferences.reduce(
    (max, audio) =>
      Math.max(max, audio.offsetTicks + secondsToTicks(audio.durationSeconds || 0, project.tempoBpm, project.ppq)),
    0
  );
  return Math.max(midiMax, audioMax);
}

export function maxProjectTicks(project: Project) {
  return Math.max(projectEndTicks(project), project.ppq * 16);
}
