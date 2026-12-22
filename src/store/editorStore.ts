import { create } from 'zustand';
import type { AudioAnalysis, AudioReference, AudioSection, GridDivision, MidiNote, MidiTrack, Project } from '../types';
import { createEmptyProject, createMidiNote, createMidiTrack } from '../lib/midi';
import { clampPitch, fileNameFromPath, gridTicks, maxHorizontalZoom, secondsToTicks, snapTick, ticksToSeconds } from '../lib/music';
import { clampLayerHeightZoom } from '../lib/timelineLayout';
import { moveCueBoundary, shiftCueChain } from '../lib/cueEditing';
import { normalizeEndSections } from '../lib/endCue';

interface EditorState {
  editorTab: 'midi' | 'audio';
  previewPlaying: boolean;
  setPreviewPlaying: (playing: boolean) => void;
  setEditorTab: (tab: 'midi' | 'audio') => void;
  project: Project;
  status: string;
  error?: string;
  history: Project[];
  future: Project[];
  setProject: (project: Project, status?: string) => void;
  mergeMidiProject: (midiProject: Project, insertIndex?: number, status?: string) => void;
  setStatus: (status: string) => void;
  setError: (error?: string) => void;
  selectTrack: (trackId?: string) => void;
  selectAudio: (audioId?: string) => void;
  selectNotes: (noteIds: string[]) => void;
  moveNotes: (noteIds: string[], deltaTicks: number, deltaPitch: number) => void;
  placeNotes: (notes: Array<Pick<MidiNote, 'id' | 'startTicks' | 'pitch' | 'durationTicks'>>) => void;
  resizeNote: (noteId: string, durationTicks: number) => void;
  addNote: (trackId: string, pitch: number, startTicks: number) => void;
  addMidiTrack: (name: string, insertIndex?: number) => void;
  renameTrack: (trackId: string, name: string) => void;
  renameAudioReference: (audioId: string, name: string) => void;
  deleteNotes: (noteIds: string[]) => void;
  deleteTrack: (trackId: string) => void;
  deleteAudioReference: (audioId: string) => void;
  moveLayer: (layerKey: string, targetIndex: number) => void;
  setNoteVelocity: (noteIds: string[], velocity: number) => void;
  setNoteVelocities: (notes: Array<Pick<MidiNote, 'id' | 'velocity'>>) => void;
  setGrid: (grid: GridDivision) => void;
  setZoom: (zoom: number) => void;
  setVerticalZoom: (zoom: number) => void;
  setTrackHeightZoom: (zoom: number) => void;
  setLayerHeightZoom: (layerKey: string, zoom: number) => void;
  setPlayheadTicks: (ticks: number) => void;
  setTrackMute: (trackId: string, mute: boolean) => void;
  setTrackSolo: (trackId: string, solo: boolean) => void;
  setTrackVolume: (trackId: string, volume: number) => void;
  addAudioReference: (filePath: string, sourceUrl: string, durationSeconds: number, insertIndex?: number) => void;
  setAudioOffset: (audioId: string, offsetTicks: number) => void;
  setAudioVolume: (audioId: string, volume: number) => void;
  setAudioMute: (audioId: string, mute: boolean) => void;
  setAudioSolo: (audioId: string, solo: boolean) => void;
  applyAudioAnalysis: (audioId: string, analysis: AudioAnalysis) => void;
  moveAudioCue: (audioId: string, index: number, seconds: number, chain?: boolean) => void;
  renameAudioSection: (audioId: string, index: number, label: string) => void;
  nameAudioSections: (audioId: string, sections: AudioSection[], expected: AudioSection[]) => void;
  setAudioAnalyzer: (audioId: string, patch: Pick<Partial<AudioReference>, 'analyzerCache' | 'analyzerSettings' | 'analysis'>) => void;
  undo: () => void;
  redo: () => void;
}

function cloneProject(project: Project): Project {
  // Share immutable compressed PCM across history snapshots.
  const copy: Project = structuredClone({ ...project, audioReferences: project.audioReferences.map(({ analyzerCache: _cache, ...audio }) => audio) });
  copy.audioReferences = copy.audioReferences.map((audio, i) => ({ ...audio, analyzerCache: project.audioReferences[i].analyzerCache }));
  return copy;
}

function mutateWithHistory(state: EditorState, mutator: (project: Project) => void): Partial<EditorState> {
  const project = cloneProject(state.project);
  mutator(project);
  project.zoom = Math.max(.05, Math.min(maxHorizontalZoom(project), project.zoom));
  return {
    project,
    history: [...state.history.slice(-49), cloneProject(state.project)],
    future: []
  };
}

function fallbackLayerOrder(project: Project) {
  return [
    ...project.tracks.map((track) => `midi:${track.id}`),
    ...project.audioReferences.map((audio) => `audio:${audio.id}`)
  ];
}

function normalizedLayerOrder(project: Project) {
  const fallback = fallbackLayerOrder(project);
  const known = new Set(fallback);
  const ordered = (project.layerOrder.length > 0 ? project.layerOrder : fallback).filter((key) => known.has(key));
  const missing = fallback.filter((key) => !ordered.includes(key));
  return [...ordered, ...missing];
}

function insertLayerKeys(project: Project, keys: string[], insertIndex?: number) {
  const order = normalizedLayerOrder(project).filter((key) => !keys.includes(key));
  const target = insertIndex ?? order.length;
  order.splice(Math.max(0, Math.min(order.length, target)), 0, ...keys);
  project.layerOrder = order;
}

function scaleTrackTicks(track: MidiTrack, ratio: number): MidiTrack {
  if (ratio === 1) return track;
  return {
    ...track,
    notes: track.notes.map((note) => ({
      ...note,
      startTicks: Math.round(note.startTicks * ratio),
      durationTicks: Math.max(1, Math.round(note.durationTicks * ratio))
    }))
  };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  editorTab: 'midi',
  previewPlaying: false,
  setPreviewPlaying: previewPlaying => set({ previewPlaying }),
  setEditorTab: editorTab => set({ editorTab }),
  setAudioAnalyzer: (audioId, patch) => set(state => ({ project: { ...state.project,
    audioReferences: state.project.audioReferences.map(audio => audio.id === audioId ? { ...audio, ...patch } : audio) } })),
  moveAudioCue: (audioId, index, seconds, chain = false) => set(state => {
    const analysis = state.project.audioReferences.find(a => a.id === audioId)?.analysis;
    const sections = analysis && (chain ? shiftCueChain : moveCueBoundary)(analysis, index, seconds);
    if (!sections) return state;
    return mutateWithHistory(state, project => {
      const target = project.audioReferences.find(a => a.id === audioId)!.analysis!;
      target.sections = sections; target.manualCues = true;
    });
  }),
  renameAudioSection: (audioId, index, label) => set(state => {
    const section = state.project.audioReferences.find(audio => audio.id === audioId)?.analysis?.sections?.[index];
    if (!section || section.label === label) return state;
    return mutateWithHistory(state, project => {
      const target = project.audioReferences.find(audio => audio.id === audioId)!.analysis!.sections![index];
      target.label = label; target.naming = undefined;
    });
  }),
  nameAudioSections: (audioId, sections, expected) => set(state => {
    const analysis = state.project.audioReferences.find(audio => audio.id === audioId)?.analysis;
    const current = analysis?.sections && normalizeEndSections(analysis.sections, analysis);
    if (!current?.length || !sections.length || JSON.stringify(analysis?.sections) !== JSON.stringify(expected) ||
      sections[0].startSeconds !== current[0].startSeconds || sections.at(-1)!.endSeconds !== current.at(-1)!.endSeconds ||
      sections.some((s, i) => !Number.isFinite(s.startSeconds) || !Number.isFinite(s.endSeconds) || s.endSeconds <= s.startSeconds ||
        i > 0 && (sections[i - 1].endCue || Math.abs(sections[i - 1].endSeconds - s.startSeconds) > .001))) return state;
    return { ...mutateWithHistory(state, project => {
      project.audioReferences.find(audio => audio.id === audioId)!.analysis!.sections = structuredClone(sections);
    }), status: `Section names: ${['Intro', 'Verse', 'Break Down', 'Bridge', 'Build Up', 'Drop', 'Outro', 'End'].map(label => `${sections.filter(s => s.naming?.rule === label).length} ${label}`).join(', ')}` };
  }),
  project: createEmptyProject(),
  status: 'Ready',
  history: [],
  future: [],
  setProject: (project, status = 'Project loaded') =>
    set({
      editorTab: project.selectedAudioId ? 'audio' : 'midi',
      project: { ...project, zoom: Math.max(.05, Math.min(maxHorizontalZoom(project), project.zoom)) },
      status,
      error: undefined,
      history: [],
      future: []
    }),
  applyAudioAnalysis: (audioId, analysis) => set(state => {
    if (!state.project.audioReferences.some(audio => audio.id === audioId) || !Number.isFinite(analysis.bpm) || analysis.bpm < 30 || analysis.bpm > 300 ||
      !Number.isFinite(analysis.downbeatSeconds) || analysis.downbeatSeconds < 0) return state;
    return { ...mutateWithHistory(state, project => {
      const previousTempo = project.tempoBpm;
      // Preserve audio placements and the cursor in seconds when adopting a tempo.
      for (const audio of project.audioReferences) audio.offsetTicks *= analysis.bpm / previousTempo;
      project.playheadTicks *= analysis.bpm / previousTempo;
      project.tempoBpm = analysis.bpm;
      project.timeSignature = [analysis.beatsPerBar, analysis.beatUnit ?? 4];
      const audio = project.audioReferences.find(item => item.id === audioId)!;
      audio.analysis = { ...analysis };
      project.gridSourceAudioId = audioId;
      project.gridOriginTicks = audio.offsetTicks + analysis.downbeatSeconds * analysis.bpm * project.ppq / 60;
    }), status: `Analyzer Track: ${analysis.bpm.toFixed(2)} BPM applied to project` };
  }),
  mergeMidiProject: (midiProject, insertIndex, status = 'MIDI added') =>
    set((state) => {
      const hadMidi = state.project.tracks.length > 0;
      return {
        ...mutateWithHistory(state, (project) => {
          const previousTempo = project.tempoBpm;
          const previousPpq = project.ppq;

          if (!hadMidi && !project.gridSourceAudioId) {
            project.name = midiProject.name || project.name;
            project.sourceMidiPath = midiProject.sourceMidiPath;
            project.ppq = midiProject.ppq;
            project.tempoBpm = midiProject.tempoBpm;
            project.timeSignature = midiProject.timeSignature;
            project.audioReferences.forEach((audio) => {
              audio.offsetTicks = secondsToTicks(ticksToSeconds(audio.offsetTicks, previousTempo, previousPpq), project.tempoBpm, project.ppq);
            });
          }

          const ratio = project.ppq / midiProject.ppq;
          const addedTracks = midiProject.tracks.map((track) => scaleTrackTicks(track, ratio));
          project.tracks.push(...addedTracks);
          project.layerHeightZooms = project.layerHeightZooms || {};
          addedTracks.forEach((track) => {
            project.layerHeightZooms[`midi:${track.id}`] = project.trackHeightZoom;
          });
          insertLayerKeys(
            project,
            addedTracks.map((track) => `midi:${track.id}`),
            insertIndex
          );
          project.selectedTrackId = addedTracks[0]?.id || project.selectedTrackId;
          project.selectedNoteIds = [];
        }),
        status,
        error: undefined
      };
    }),
  setStatus: (status) => set({ status }),
  setError: (error) => set({ error }),
  selectTrack: (trackId) =>
    set((state) => ({
      project: {
        ...state.project,
        selectedTrackId: trackId,
        selectedNoteIds: []
      }
    })),
  selectAudio: (audioId) =>
    set((state) => ({
      project: {
        ...state.project,
        selectedAudioId: audioId,
        selectedNoteIds: []
      }
    })),
  selectNotes: (noteIds) =>
    set((state) => ({
      project: {
        ...state.project,
        selectedNoteIds: noteIds
      }
    })),
  moveNotes: (noteIds, deltaTicks, deltaPitch) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.tracks.forEach((track) => {
          track.notes.forEach((note) => {
            if (noteIds.includes(note.id)) {
              note.startTicks = snapTick(note.startTicks + deltaTicks, project);
              note.pitch = clampPitch(note.pitch + deltaPitch);
            }
          });
        });
      })
    ),
  placeNotes: (notes) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.tracks.forEach((track) => {
          track.notes.forEach((note) => {
            const placed = notes.find((candidate) => candidate.id === note.id);
            if (placed) {
              note.startTicks = snapTick(placed.startTicks, project);
              note.pitch = clampPitch(placed.pitch);
              note.durationTicks = Math.max(gridTicks(project), snapTick(placed.durationTicks, { ...project, gridOriginTicks: 0 }));
            }
          });
        });
      })
    ),
  resizeNote: (noteId, durationTicks) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.tracks.forEach((track) => {
          const note = track.notes.find((candidate) => candidate.id === noteId);
          if (note) {
            note.durationTicks = Math.max(gridTicks(project), snapTick(durationTicks, { ...project, gridOriginTicks: 0 }));
          }
        });
      })
    ),
  addNote: (trackId, pitch, startTicks) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        const track = project.tracks.find((candidate) => candidate.id === trackId);
        if (!track) return;
        const note = createMidiNote({
          pitch: clampPitch(pitch),
          startTicks: snapTick(startTicks, project),
          durationTicks: gridTicks(project),
          velocity: 0.75
        });
        track.notes.push(note);
        project.selectedTrackId = trackId;
        project.selectedNoteIds = [note.id];
      })
    ),
  addMidiTrack: (name, insertIndex) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        const cleanName = name.trim() || `Track ${project.tracks.length + 1}`;
        const track = createMidiTrack(cleanName, project.tracks.length);
        project.tracks.push(track);
        insertLayerKeys(project, [`midi:${track.id}`], insertIndex);
        project.layerHeightZooms = project.layerHeightZooms || {};
        project.layerHeightZooms[`midi:${track.id}`] = project.trackHeightZoom;
        project.selectedTrackId = track.id;
        project.selectedNoteIds = [];
      })
    ),
  renameTrack: (trackId, name) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        const cleanName = name.trim();
        if (!cleanName) return;
        const track = project.tracks.find((candidate) => candidate.id === trackId);
        if (track) {
          track.name = cleanName;
        }
      })
    ),
  renameAudioReference: (audioId, name) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        const cleanName = name.trim();
        if (!cleanName) return;
        const audio = project.audioReferences.find((candidate) => candidate.id === audioId);
        if (audio) {
          audio.name = cleanName;
        }
      })
    ),
  deleteNotes: (noteIds) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.tracks.forEach((track) => {
          track.notes = track.notes.filter((note) => !noteIds.includes(note.id));
        });
        project.selectedNoteIds = [];
      })
    ),
  deleteTrack: (trackId) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.tracks = project.tracks.filter((track) => track.id !== trackId);
        project.layerOrder = project.layerOrder.filter((layerKey) => layerKey !== `midi:${trackId}`);
        delete project.layerHeightZooms?.[`midi:${trackId}`];
        if (project.selectedTrackId === trackId) {
          project.selectedTrackId = project.tracks[0]?.id;
          project.selectedNoteIds = [];
        }
      })
    ),
  deleteAudioReference: (audioId) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.audioReferences = project.audioReferences.filter((audio) => audio.id !== audioId);
        if (project.gridSourceAudioId === audioId) { project.gridSourceAudioId = undefined; project.gridOriginTicks = undefined; }
        project.layerOrder = project.layerOrder.filter((layerKey) => layerKey !== `audio:${audioId}`);
        delete project.layerHeightZooms?.[`audio:${audioId}`];
        if (project.selectedAudioId === audioId) {
          project.selectedAudioId = undefined;
        }
      })
    ),
  moveLayer: (layerKey, targetIndex) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        const order = normalizedLayerOrder(project);
        const fromIndex = order.indexOf(layerKey);
        if (fromIndex < 0) return;
        const [moved] = order.splice(fromIndex, 1);
        order.splice(Math.max(0, Math.min(order.length, targetIndex)), 0, moved);
        project.layerOrder = order;
      })
    ),
  setNoteVelocity: (noteIds, velocity) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        project.tracks.forEach((track) => {
          track.notes.forEach((note) => {
            if (noteIds.includes(note.id)) {
              note.velocity = Math.max(0, Math.min(1, velocity));
            }
          });
        });
      })
    ),
  setNoteVelocities: (notes) =>
    set((state) => {
      const velocities = new Map(
        notes.filter((note) => Number.isFinite(note.velocity)).map((note) => [note.id, Math.max(0, Math.min(1, note.velocity))])
      );
      const changed = state.project.tracks.some((track) =>
        track.notes.some((note) => velocities.has(note.id) && velocities.get(note.id) !== note.velocity)
      );
      if (!changed) return state;
      return mutateWithHistory(state, (project) => {
        project.tracks.forEach((track) => {
          track.notes.forEach((note) => {
            const velocity = velocities.get(note.id);
            if (velocity !== undefined) note.velocity = velocity;
          });
        });
      });
    }),
  setGrid: (grid) => set((state) => ({ project: { ...state.project, grid } })),
  setZoom: (zoom) => set((state) => ({ project: { ...state.project, zoom: Math.max(0.05, Math.min(maxHorizontalZoom(state.project), zoom)) } })),
  setVerticalZoom: (verticalZoom) =>
    set((state) => ({ project: { ...state.project, verticalZoom: Math.max(0.65, Math.min(2.4, verticalZoom)) } })),
  setTrackHeightZoom: (trackHeightZoom) =>
    set((state) => {
      const nextZoom = clampLayerHeightZoom(trackHeightZoom);
      const currentZoom = clampLayerHeightZoom(state.project.trackHeightZoom);
      const ratio = nextZoom / currentZoom;
      const layerHeightZooms = Object.fromEntries(
        Object.entries(state.project.layerHeightZooms || {}).map(([key, value]) => [key, clampLayerHeightZoom(value * ratio)])
      );
      return {
        project: {
          ...state.project,
          trackHeightZoom: nextZoom,
          layerHeightZooms
        }
      };
    }),
  setLayerHeightZoom: (layerKey, zoom) =>
    set((state) => ({
      project: {
        ...state.project,
        layerHeightZooms: {
          ...(state.project.layerHeightZooms || {}),
          [layerKey]: clampLayerHeightZoom(zoom)
        }
      }
    })),
  setPlayheadTicks: (ticks) => set((state) => ({ project: { ...state.project, playheadTicks: Math.max(0, ticks) } })),
  setTrackMute: (trackId, mute) =>
    set((state) => ({
      project: {
        ...state.project,
        tracks: state.project.tracks.map((track) => (track.id === trackId ? { ...track, mute } : track))
      }
    })),
  setTrackSolo: (trackId, solo) =>
    set((state) => ({
      project: {
        ...state.project,
        tracks: state.project.tracks.map((track) => (track.id === trackId ? { ...track, solo } : track))
      }
    })),
  setTrackVolume: (trackId, volume) =>
    set((state) => ({
      project: {
        ...state.project,
        tracks: state.project.tracks.map((track) =>
          track.id === trackId ? { ...track, volume: Math.max(0, Math.min(1.5, volume)) } : track
        )
      }
    })),
  addAudioReference: (filePath, sourceUrl, durationSeconds, insertIndex) =>
    set((state) =>
      ({ ...mutateWithHistory(state, (project) => {
        const audio: AudioReference = {
          id: `audio-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`,
          filePath,
          sourceUrl,
          name: fileNameFromPath(filePath),
          offsetTicks: 0,
          durationSeconds,
          volume: 0.8,
          mute: false,
          solo: false
        };
        project.audioReferences.push(audio);
        insertLayerKeys(project, [`audio:${audio.id}`], insertIndex);
        project.layerHeightZooms = project.layerHeightZooms || {};
        project.layerHeightZooms[`audio:${audio.id}`] = project.trackHeightZoom;
        project.selectedAudioId = audio.id;
        project.selectedNoteIds = [];
      }), editorTab: 'audio' })
    ),
  setAudioOffset: (audioId, offsetTicks) =>
    set((state) =>
      mutateWithHistory(state, (project) => {
        const audio = project.audioReferences.find((candidate) => candidate.id === audioId);
        if (audio) {
          audio.offsetTicks = snapTick(offsetTicks, project);
          if (project.gridSourceAudioId === audioId && audio.analysis)
            project.gridOriginTicks = audio.offsetTicks + audio.analysis.downbeatSeconds * project.tempoBpm * project.ppq / 60;
        }
      })
    ),
  setAudioVolume: (audioId, volume) =>
    set((state) => ({
      project: {
        ...state.project,
        audioReferences: state.project.audioReferences.map((audio) =>
          audio.id === audioId ? { ...audio, volume: Math.max(0, Math.min(1.5, volume)) } : audio
        )
      }
    })),
  setAudioMute: (audioId, mute) =>
    set((state) => ({
      project: {
        ...state.project,
        audioReferences: state.project.audioReferences.map((audio) =>
          audio.id === audioId ? { ...audio, mute } : audio
        )
      }
    })),
  setAudioSolo: (audioId, solo) =>
    set((state) => ({
      project: {
        ...state.project,
        audioReferences: state.project.audioReferences.map((audio) =>
          audio.id === audioId ? { ...audio, solo } : audio
        )
      }
    })),
  undo: () => {
    const state = get();
    const previous = state.history.at(-1);
    if (!previous) return;
    set({
      project: previous,
      history: state.history.slice(0, -1),
      future: [cloneProject(state.project), ...state.future]
    });
  },
  redo: () => {
    const state = get();
    const next = state.future[0];
    if (!next) return;
    set({
      project: next,
      history: [...state.history, cloneProject(state.project)],
      future: state.future.slice(1)
    });
  }
}));
