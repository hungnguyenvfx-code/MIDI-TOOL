import type { MidiTrack, Project } from '../types';
import { pitchToName } from '../lib/music';
import { sectionForPitch } from '../lib/sections';
import { layerHeightZoom, midiLayerKey, midiLayerProjectHeight, midiPitchGridPadding, midiPitchRowHeight, usedMidiPitches } from '../lib/timelineLayout';
import { useEditorStore } from '../store/editorStore';

export default function TrackPitchHeader({ track, project }: { track: MidiTrack; project: Project }) {
  const selectTrack = useEditorStore((state) => state.selectTrack);
  const selectNotes = useEditorStore((state) => state.selectNotes);
  const zoom = layerHeightZoom(project, midiLayerKey(track));
  const rowHeight = midiPitchRowHeight(zoom);
  const padding = midiPitchGridPadding(zoom);
  return (
    <div className="track-pitch-header" style={{ height: midiLayerProjectHeight(project, track) }}>
      {usedMidiPitches(track).map((pitch, index) => {
        const section = sectionForPitch(track, pitch);
        const name = section?.name ?? pitchToName(pitch);
        const notes = track.notes.filter((note) => note.pitch === pitch);
        const selected = project.selectedTrackId === track.id && notes.some((note) => project.selectedNoteIds.includes(note.id));
        return (
          <button
            className={`track-pitch-key ${section ? 'section-key' : ''} ${selected ? 'selected' : ''}`}
            key={pitch}
            style={{ top: padding + index * rowHeight, height: rowHeight, borderLeftColor: section?.color ?? track.color }}
            title={`${name} (${pitchToName(pitch)})`}
            onClick={() => {
              selectTrack(track.id);
              selectNotes(notes.map((note) => note.id));
            }}
            type="button"
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
