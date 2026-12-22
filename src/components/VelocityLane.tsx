import { useTimelineSeek } from '../hooks/useTimelineSeek';
import { useZoomWheel } from '../hooks/useZoomWheel';
import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MidiTrack } from '../types';
import { gridTicks, pitchToName, pixelsToTicks, snapTick, ticksPerBar, ticksToPixels } from '../lib/music';
import { useHorizontalViewport, type HorizontalViewport } from '../lib/horizontalViewport';
import { useEditorStore } from '../store/editorStore';
import { sectionForPitch } from '../lib/sections';

interface VelocityLaneProps {
  track: MidiTrack;
  contentWidth: number;
  horizontalViewport: HorizontalViewport;
}

type Point = { x: number; y: number };
type VelocityGesture = {
  mode: 'velocity';
  pointerId: number;
  startY: number;
  clientY: number;
  moved: boolean;
  height: number;
  notes: Array<{ id: string; velocity: number }>;
};
type Gesture =
  | VelocityGesture
  | { mode: 'select'; pointerId: number; start: Point; originalIds: string[] };

const clampVelocity = (value: number) => Math.max(1, Math.min(127, value));

export default function VelocityLane({ track, contentWidth, horizontalViewport }: VelocityLaneProps) {
  const project = useEditorStore((state) => state.project);
  const selectNotes = useEditorStore((state) => state.selectNotes);
  const setNoteVelocities = useEditorStore((state) => state.setNoteVelocities);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const startSeek = useTimelineSeek(clientX => {
    const grid = gridRef.current;
    if (!grid) return;
    const state = useEditorStore.getState();
    state.setPlayheadTicks(Math.max(0, pixelsToTicks(clientX - grid.getBoundingClientRect().left, state.project.zoom, state.project.ppq)));
  });
  const gestureRef = useRef<Gesture | null>(null);
  const previewRef = useRef<Record<string, number>>({});
  const [preview, setPreview] = useState<Record<string, number>>({});
  const [selection, setSelection] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const isZoomWheel = useZoomWheel();
  useHorizontalViewport(horizontalViewport, scrollerRef);

  useLayoutEffect(() => {
    gestureRef.current = null;
    previewRef.current = {};
    setPreview({});
    setSelection(null);
  }, [track.id]);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) return;
    const scroller = element;
    function handleWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      const amount = event.deltaY || event.deltaX;
      if (amount === 0) return;
      if (!isZoomWheel(event) || event.shiftKey) {
        horizontalViewport.panTo(scroller.scrollLeft + amount);
        return;
      }
      horizontalViewport.zoomAt(scroller, event.clientX, amount < 0 ? 1 : -1);
    }
    scroller.addEventListener('wheel', handleWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', handleWheel);
  }, [horizontalViewport, isZoomWheel]);

  useEffect(() => {
    const scrollerElement = scrollerRef.current;
    if (!scrollerElement) return;
    const scroller = scrollerElement;
    let middlePan: { startX: number; startLeft: number } | null = null;

    function stopMiddlePan() {
      middlePan = null;
      scroller.classList.remove('panning');
      window.removeEventListener('mousemove', moveMiddlePan);
      window.removeEventListener('mouseup', endMiddlePan);
      window.removeEventListener('blur', stopMiddlePan);
    }

    function moveMiddlePan(event: MouseEvent) {
      if (!middlePan) return;
      if ((event.buttons & 4) === 0) {
        stopMiddlePan();
        return;
      }
      event.preventDefault();
      horizontalViewport.scrollTo(middlePan.startLeft - (event.clientX - middlePan.startX));
    }

    function endMiddlePan(event: MouseEvent) {
      if (event.button === 1) stopMiddlePan();
    }

    function startMiddlePan(event: MouseEvent) {
      if (event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
      if (gestureRef.current) return;
      horizontalViewport.beginPan();
      middlePan = { startX: event.clientX, startLeft: scroller.scrollLeft };
      scroller.classList.add('panning');
      window.addEventListener('mousemove', moveMiddlePan, { passive: false });
      window.addEventListener('mouseup', endMiddlePan);
      window.addEventListener('blur', stopMiddlePan);
    }

    function preventMiddleAuxClick(event: MouseEvent) {
      if (event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
    }

    scroller.addEventListener('mousedown', startMiddlePan, { passive: false });
    scroller.addEventListener('auxclick', preventMiddleAuxClick);
    return () => {
      stopMiddlePan();
      scroller.removeEventListener('mousedown', startMiddlePan);
      scroller.removeEventListener('auxclick', preventMiddleAuxClick);
    };
  }, []);

  useEffect(() => {
    function updateSnap(event: KeyboardEvent) {
      const gesture = gestureRef.current;
      if (event.key === 'Control' && gesture?.mode === 'velocity' && gesture.moved) {
        updateVelocityPreview(gesture, event.type === 'keydown');
      }
    }
    window.addEventListener('keydown', updateSnap);
    window.addEventListener('keyup', updateSnap);
    return () => {
      window.removeEventListener('keydown', updateSnap);
      window.removeEventListener('keyup', updateSnap);
    };
  }, []);

  function updateVelocityPreview(gesture: VelocityGesture, snap: boolean) {
    const delta = Math.round((gesture.startY - gesture.clientY) / Math.max(1, gesture.height) * 127);
    const next = Object.fromEntries(gesture.notes.map((note) => {
      const value = Math.round(note.velocity * 127) + delta;
      const velocity = snap
        ? Math.max(10, Math.min(120, Math.round(value / 10) * 10)) / 127
        : delta === 0 ? note.velocity : clampVelocity(value) / 127;
      return [note.id, velocity];
    }));
    previewRef.current = next;
    setPreview(next);
  }

  function startVelocity(event: PointerEvent<HTMLElement>, noteId: string) {
    if (event.button !== 0 || !gridRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const selected = project.selectedNoteIds.includes(noteId);
    const additive = event.shiftKey || event.metaKey;
    const ids = additive
      ? selected ? project.selectedNoteIds.filter((id) => id !== noteId) : [...project.selectedNoteIds, noteId]
      : selected ? project.selectedNoteIds : [noteId];
    selectNotes(ids);
    if (additive && selected) return;
    gestureRef.current = {
      mode: 'velocity',
      pointerId: event.pointerId,
      startY: event.clientY,
      clientY: event.clientY,
      moved: false,
      height: gridRef.current.clientHeight - 12,
      notes: track.notes.filter((note) => ids.includes(note.id)).map(({ id, velocity }) => ({ id, velocity }))
    };
    gridRef.current.setPointerCapture(event.pointerId);
  }

  function updateGesture(event: PointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.mode === 'velocity') {
      gesture.clientY = event.clientY;
      gesture.moved ||= gesture.clientY !== gesture.startY;
      if (gesture.moved) updateVelocityPreview(gesture, event.ctrlKey);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const box = { x: Math.min(gesture.start.x, x), y: Math.min(gesture.start.y, y), width: Math.abs(x - gesture.start.x), height: Math.abs(y - gesture.start.y) };
    setSelection(box);
    const height = event.currentTarget.clientHeight - 12;
    const ids = track.notes.filter((note) => {
      const noteX = ticksToPixels(note.startTicks, project.zoom, project.ppq);
      const noteY = 6 + (1 - note.velocity) * height;
      const noteWidth = Math.max(12, ticksToPixels(note.durationTicks, project.zoom, project.ppq));
      const stemHit = noteX + 5 >= box.x && noteX - 5 <= box.x + box.width && noteY <= box.y + box.height && noteY + note.velocity * height >= box.y;
      const handleHit = noteX + noteWidth >= box.x && noteX <= box.x + box.width && noteY + 5 >= box.y && noteY - 5 <= box.y + box.height;
      return stemHit || handleHit;
    }).map((note) => note.id);
    selectNotes(Array.from(new Set([...gesture.originalIds, ...ids])));
  }

  function finishGesture(event: PointerEvent<HTMLDivElement>, cancel = false) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.mode === 'velocity' && !cancel) {
      setNoteVelocities(Object.entries(previewRef.current).map(([id, velocity]) => ({ id, velocity })));
    }
    if (cancel && gesture.mode === 'select') selectNotes(gesture.originalIds);
    previewRef.current = {};
    setPreview({});
    setSelection(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  const values = track.notes.filter((note) => project.selectedNoteIds.includes(note.id)).map((note) => Math.round((preview[note.id] ?? note.velocity) * 127));
  const valueLabel = values.length === 0 ? '' : Math.min(...values) === Math.max(...values) ? `${values[0]}` : `${Math.min(...values)} - ${Math.max(...values)}`;

  return (
    <div className="velocity-lane" role="region" aria-label="Note velocity">
      <div className="velocity-heading"><strong>Velocity</strong><output>{valueLabel}</output><span>1 - 127</span></div>
      <div className="velocity-scroll" ref={scrollerRef}>
        <div className="horizontal-content" style={{ width: contentWidth }}>
        <div
          className="velocity-grid"
          ref={gridRef}
          style={{ width: contentWidth, '--grid-origin': `${ticksToPixels(project.gridOriginTicks ?? 0, project.zoom, project.ppq)}px`, '--grid-x': `${ticksToPixels(gridTicks(project), project.zoom, project.ppq)}px`, '--bar-x': `${ticksToPixels(ticksPerBar(project), project.zoom, project.ppq)}px`, '--velocity-color': track.color } as CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            if (!event.shiftKey && !event.ctrlKey && !event.metaKey) { startSeek(event); return; }
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            const start = { x: event.clientX - rect.left, y: event.clientY - rect.top };
            const originalIds = event.shiftKey || event.ctrlKey || event.metaKey ? project.selectedNoteIds : [];
            gestureRef.current = { mode: 'select', pointerId: event.pointerId, start, originalIds };
            selectNotes(originalIds);
            setSelection({ ...start, width: 0, height: 0 });
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={updateGesture}
          onPointerUp={(event) => finishGesture(event)}
          onPointerCancel={(event) => finishGesture(event, true)}
          onLostPointerCapture={(event) => finishGesture(event, true)}
        >
          <div className="roll-playhead draggable-playhead" onPointerDown={startSeek} style={{ left: ticksToPixels(project.playheadTicks, project.zoom, project.ppq) }} />
          {track.notes.map((note) => {
            const velocity = preview[note.id] ?? note.velocity;
            const selected = project.selectedNoteIds.includes(note.id);
            return (
              <div
                key={note.id}
                className={`velocity-column ${selected ? 'selected' : ''}`}
                data-note-id={note.id}
                style={{ left: ticksToPixels(note.startTicks, project.zoom, project.ppq), top: `calc(6px + (100% - 12px) * ${1 - velocity})`, bottom: 6, zIndex: selected ? 5 : 3, '--velocity-color': sectionForPitch(track, note.pitch)?.color ?? track.color } as CSSProperties}
                role="slider"
                tabIndex={0}
                aria-label={`${pitchToName(note.pitch)} velocity`}
                aria-valuemin={1}
                aria-valuemax={127}
                aria-valuenow={Math.round(velocity * 127)}
                title={`${pitchToName(note.pitch)} · Velocity ${Math.round(velocity * 127)}`}
                onPointerDown={(event) => startVelocity(event, note.id)}
                onKeyDown={(event) => {
                  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  const ids = selected ? project.selectedNoteIds : [note.id];
                  selectNotes(ids);
                  setNoteVelocities(track.notes.filter((candidate) => ids.includes(candidate.id)).map((candidate) => ({
                    id: candidate.id,
                    velocity: (event.key === 'Home' ? 1 : event.key === 'End' ? 127 : clampVelocity(Math.round(candidate.velocity * 127) + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1))) / 127
                  })));
                }}
              >
                <i />
                <span className="velocity-handle" style={{ width: Math.max(12, ticksToPixels(note.durationTicks, project.zoom, project.ppq)) }} />
                <b />
              </div>
            );
          })}
          {selection && <div className="selection-box" style={{ left: selection.x, top: selection.y, width: selection.width, height: selection.height }} />}
        </div>
        </div>
      </div>
    </div>
  );
}
