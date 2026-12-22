import type { MidiTrack } from '../types';

interface SectionDefinition {
  name: string;
  color: string;
}

// NoteData.Phase uses zero-based section codes, independent of MIDI octave labels.
export const SECTIONS: Readonly<Record<number, SectionDefinition>> = {
  0: { name: 'Intro', color: '#3478d4' },
  1: { name: 'Verse', color: '#2b9faa' },
  2: { name: 'Pre-Chorus', color: '#f1b51b' },
  3: { name: 'Chorus', color: '#ff801f' },
  4: { name: 'Bridge', color: '#9862d3' },
  5: { name: 'Outro', color: '#f47b27' },
  6: { name: 'Build-Up', color: '#78b82a' },
  7: { name: 'Drop', color: '#ff3b3b' },
  8: { name: 'Breakdown', color: '#9853d5' },
  9: { name: 'Fill', color: '#ffffff' },
  10: { name: 'Other', color: '#95a5ad' },
  11: { name: 'Ending', color: '#ed2779' },
  18: { name: 'Verse Vocal', color: '#2b9faa' }
};

export function sectionForPitch(track: MidiTrack, pitch: number) {
  return isSectionTrack(track) ? SECTIONS[pitch] : undefined;
}

export function isSectionTrack(track: MidiTrack) {
  return /^sections?$/i.test(track.name.trim());
}

export function showSectionLabel(name: string, width: number, zoom: number) {
  return zoom >= 0.2 && width >= name.length * 7 + 16;
}
