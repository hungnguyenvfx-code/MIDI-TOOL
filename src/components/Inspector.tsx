import type { MidiTrack } from '../types';
import { pitchToName } from '../lib/music';
import { useEditorStore } from '../store/editorStore';

interface InspectorProps {
  track?: MidiTrack;
  audioActive?: boolean;
}

export default function Inspector({ track, audioActive }: InspectorProps) {
  const project = useEditorStore((state) => state.project);
  const setNoteVelocity = useEditorStore((state) => state.setNoteVelocity);
  const deleteNotes = useEditorStore((state) => state.deleteNotes);

  const selectedNotes = track?.notes.filter((note) => project.selectedNoteIds.includes(note.id)) || [];
  const first = selectedNotes[0];
  const velocity = first ? Math.round(first.velocity * 127) : 0;

  return (
    <aside className={`inspector${audioActive ? ' audio-inspector-active' : ''}`}>
      <div className="panel-heading">Inspector</div>
      <div id="audio-inspector" hidden={!audioActive} />
      {!audioActive && <>
      {!first && <div className="empty-state">Select a note to edit velocity or remove it.</div>}
      {first && (
        <>
          <div className="field">
            <span>Selected</span>
            <strong>{selectedNotes.length} note(s)</strong>
          </div>
          <div className="field">
            <span>Pitch</span>
            <strong>{pitchToName(first.pitch)}</strong>
          </div>
          <div className="field">
            <span>Start ticks</span>
            <strong>{first.startTicks}</strong>
          </div>
          <div className="field">
            <span>Duration</span>
            <strong>{first.durationTicks}</strong>
          </div>
          <label className="slider-field">
            Velocity {velocity}
            <input
              max={127}
              min={1}
              onChange={(event) => setNoteVelocity(project.selectedNoteIds, Number(event.target.value) / 127)}
              type="range"
              value={velocity}
            />
          </label>
          <button className="danger-button" onClick={() => deleteNotes(project.selectedNoteIds)} type="button">
            Delete note
          </button>
        </>
      )}
      </>}
    </aside>
  );
}
