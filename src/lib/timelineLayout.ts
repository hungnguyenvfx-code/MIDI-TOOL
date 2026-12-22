import type { AudioReference, MidiTrack, Project } from '../types';

export const AUDIO_ROW_BASE_HEIGHT = 92;
const MIDI_PITCH_ROW_BASE_HEIGHT = 20;
export const MIN_LAYER_HEIGHT_ZOOM = 0.5;
export const MAX_LAYER_HEIGHT_ZOOM = 3.2;

export function usedMidiPitches(track: MidiTrack) {
  return Array.from(new Set(track.notes.map((note) => note.pitch))).sort((a, b) => b - a);
}

export function midiPitchRowHeight(zoom: number) {
  return Math.max(14, Math.round(MIDI_PITCH_ROW_BASE_HEIGHT * zoom));
}

export function midiPitchGridPadding(zoom: number) {
  return Math.max(6, Math.round(8 * zoom));
}

export function audioLayerHeight(zoom: number) {
  return Math.max(56, AUDIO_ROW_BASE_HEIGHT * zoom);
}

export function midiLayerHeight(track: MidiTrack, zoom: number) {
  const pitchCount = Math.max(1, usedMidiPitches(track).length);
  return Math.max(audioLayerHeight(zoom), pitchCount * midiPitchRowHeight(zoom) + midiPitchGridPadding(zoom) * 2);
}

export function clampLayerHeightZoom(zoom: number) {
  return Math.max(MIN_LAYER_HEIGHT_ZOOM, Math.min(MAX_LAYER_HEIGHT_ZOOM, zoom));
}

export function midiLayerKey(track: MidiTrack) {
  return `midi:${track.id}`;
}

export function audioLayerKey(audio: AudioReference) {
  return `audio:${audio.id}`;
}

export function layerHeightZoom(project: Pick<Project, 'layerHeightZooms' | 'trackHeightZoom'>, key: string) {
  return clampLayerHeightZoom(project.layerHeightZooms?.[key] ?? project.trackHeightZoom);
}

export function midiLayerProjectHeight(project: Project, track: MidiTrack) {
  return midiLayerHeight(track, layerHeightZoom(project, midiLayerKey(track)));
}

export function audioLayerProjectHeight(project: Project, audio: AudioReference) {
  return audioLayerHeight(layerHeightZoom(project, audioLayerKey(audio)));
}
