import { Midi } from '@tonejs/midi';
import type { MidiNote, MidiTrack, Project } from '../types';
import { DEFAULT_PPQ, fileNameFromPath } from './music';

const COLORS = ['#4f8cff', '#35c983', '#48c9d9', '#f59e42', '#b982ff', '#f45f74', '#e8d04d'];

function id(prefix: string) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;
}

export function createEmptyProject(): Project {
  return {
    name: 'Untitled MIDI Project',
    ppq: DEFAULT_PPQ,
    tempoBpm: 120,
    timeSignature: [4, 4],
    layerOrder: [],
    tracks: [],
    audioReferences: [],
    playheadTicks: 0,
    selectedNoteIds: [],
    grid: '1/16',
    zoom: 1,
    verticalZoom: 1,
    trackHeightZoom: 1,
    layerHeightZooms: {}
  };
}

export function parseMidi(bytes: Uint8Array, filePath: string): Project {
  const midi = new Midi(bytes);
  const tempo = midi.header.tempos[0]?.bpm || 120;
  const timeSig = midi.header.timeSignatures[0]?.timeSignature || [4, 4];
  const ppq = midi.header.ppq || DEFAULT_PPQ;

  const tracks: MidiTrack[] = midi.tracks
    .map((track, index) => {
      const notes: MidiNote[] = track.notes.map((note, noteIndex) => ({
        id: id(`note-${index}-${noteIndex}`),
        pitch: note.midi,
        startTicks: Math.max(0, Math.round(note.ticks)),
        durationTicks: Math.max(1, Math.round(note.durationTicks)),
        velocity: Math.max(0, Math.min(1, note.velocity))
      }));

      return {
        id: id(`track-${index}`),
        name: track.name || `Track ${index + 1}`,
        color: COLORS[index % COLORS.length],
        channel: track.channel ?? 0,
        mute: false,
        solo: false,
        volume: 1,
        notes
      };
    })
    .filter((track) => track.notes.length > 0);

  return {
    ...createEmptyProject(),
    name: fileNameFromPath(filePath).replace(/\.(mid|midi)$/i, ''),
    sourceMidiPath: filePath,
    ppq,
    tempoBpm: tempo,
    timeSignature: [timeSig[0] || 4, timeSig[1] || 4],
    layerOrder: tracks.map((track) => `midi:${track.id}`),
    tracks,
    selectedTrackId: tracks[0]?.id
  };
}

export function createMidiNote(partial: Omit<MidiNote, 'id'>): MidiNote {
  return {
    id: id('note'),
    ...partial
  };
}

export function createMidiTrack(name: string, index: number): MidiTrack {
  return {
    id: id('track'),
    name,
    color: COLORS[index % COLORS.length],
    channel: 0,
    mute: false,
    solo: false,
    volume: 1,
    notes: []
  };
}

export function serializeMidi(project: Project): Uint8Array {
  const midi = new Midi();
  midi.header.fromJSON({
    keySignatures: [],
    meta: [],
    name: project.name || 'MIDI Tool Export',
    ppq: project.ppq || DEFAULT_PPQ,
    tempos: [{ bpm: project.tempoBpm, ticks: 0 }],
    timeSignatures: [{
      ticks: 0,
      timeSignature: project.timeSignature,
      measures: 0
    }]
  });

  project.tracks.forEach((projectTrack) => {
    const track = midi.addTrack();
    track.name = projectTrack.name;
    projectTrack.notes
      .slice()
      .sort((a, b) => a.startTicks - b.startTicks || a.pitch - b.pitch)
      .forEach((note) => {
        track.addNote({
          midi: note.pitch,
          ticks: Math.max(0, Math.round(note.startTicks)),
          durationTicks: Math.max(1, Math.round(note.durationTicks)),
          velocity: Math.max(0, Math.min(1, note.velocity))
        });
      });
  });

  return midi.toArray();
}

export { ticksToSeconds, secondsToTicks } from './music';
