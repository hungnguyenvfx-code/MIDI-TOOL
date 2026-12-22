import { Ruler } from './Timeline';
import { useTimelineSeek } from '../hooks/useTimelineSeek';
import { useZoomWheel } from '../hooks/useZoomWheel';
import { type CSSProperties, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChartColumn } from 'lucide-react';
import VelocityLane from './VelocityLane';
import type { DragStart, MidiTrack } from '../types';
import {
  BASE_PITCH_HEIGHT,
  MAX_PITCH,
  MIN_PITCH,
  gridTicks,
  maxProjectTicks,
  pitchToName,
  pixelsToTicks,
  snapTick,
  ticksPerBar,
  ticksToPixels
} from '../lib/music';
import { useHorizontalViewport, type HorizontalViewport } from '../lib/horizontalViewport';
import { useEditorStore } from '../store/editorStore';
import { sectionForPitch } from '../lib/sections';
import SectionLabel, { useViewportWidth } from './SectionLabel';

interface PianoRollProps {
  horizontalViewport: HorizontalViewport;
  track?: MidiTrack;
}

export default function PianoRoll({ horizontalViewport, track }: PianoRollProps) {
  useSyncExternalStore(horizontalViewport.subscribe, horizontalViewport.getSnapshot);
  const project = useEditorStore((state) => state.project);
  const selectNotes = useEditorStore((state) => state.selectNotes);
  const placeNotes = useEditorStore((state) => state.placeNotes);
  const addNote = useEditorStore((state) => state.addNote);
  const deleteNotes = useEditorStore((state) => state.deleteNotes);
  const setPlayheadTicks = useEditorStore((state) => state.setPlayheadTicks);
  const setVerticalZoom = useEditorStore((state) => state.setVerticalZoom);
  const [drag, setDrag] = useState<DragStart | null>(null);
  const [preview, setPreview] = useState<Record<string, { startTicks: number; pitch: number; durationTicks: number }>>({});
  const [scrollTop, setScrollTop] = useState(0);
  const [auditionPitch, setAuditionPitch] = useState<number | null>(null);
  const [selectedPitch, setSelectedPitch] = useState<number | null>(null);
  const [showUsedPitchesOnly, setShowUsedPitchesOnly] = useState(true);
  const isZoomWheel = useZoomWheel();
  const [showVelocity, setShowVelocity] = useState(true);
  const [velocityHeight, setVelocityHeight] = useState<number | null>(null);
  const [isResizingVelocity, setIsResizingVelocity] = useState(false);
  const velocityResizeRef = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const [selectionRect, setSelectionRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [selectionStart, setSelectionStart] = useState<{ x: number; y: number } | null>(null);
  const [isErasing, setIsErasing] = useState(false);
  const [erasingNoteIds, setErasingNoteIds] = useState<string[]>([]);
  const erasedNoteIdsRef = useRef(new Set<string>());
  const gridRef = useRef<HTMLDivElement | null>(null);
  const keyboardRef = useRef<HTMLDivElement | null>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const rollScrollRef = useRef<HTMLDivElement | null>(null);
  useHorizontalViewport(horizontalViewport, rollScrollRef, Boolean(track));
  const viewportWidth = useViewportWidth(rollScrollRef, Boolean(track));
  function seekTimeline(clientX: number) {
    const element = rollScrollRef.current;
    if (!element) return;
    const p = useEditorStore.getState().project;
    const x = clientX - element.getBoundingClientRect().left + horizontalViewport.contentScrollLeft(element.clientWidth);
    setPlayheadTicks(Math.max(0, pixelsToTicks(x, p.zoom, p.ppq)));
  }
  const startSeek = useTimelineSeek(seekTimeline);
  const rowHeight = BASE_PITCH_HEIGHT * project.verticalZoom;
  const contentTicks = maxProjectTicks(project) + ticksPerBar(project);
  const contentWidth = ticksToPixels(contentTicks, project.zoom, project.ppq);
  const gridWidth = Math.max(1, ticksToPixels(gridTicks(project), project.zoom, project.ppq));
  const barWidth = Math.max(1, ticksToPixels(ticksPerBar(project), project.zoom, project.ppq));
  const allPitches = useMemo(() => {
    const result: number[] = [];
    for (let pitch = MAX_PITCH; pitch >= MIN_PITCH; pitch -= 1) result.push(pitch);
    return result;
  }, []);
  const usedPitches = useMemo(() => {
    if (!track) return [];
    return Array.from(new Set(track.notes.map((note) => note.pitch))).sort((a, b) => b - a);
  }, [track]);
  const pitches = showUsedPitchesOnly && usedPitches.length > 0 ? usedPitches : allPitches;
  const pitchIndex = useMemo(() => new Map(pitches.map((pitch, index) => [pitch, index])), [pitches]);
  const isCompactPitchView = showUsedPitchesOnly && usedPitches.length > 0;
  const pitchContentHeight = Math.max(rowHeight, pitches.length * rowHeight);
  const activePitchTop = pitchToTop(auditionPitch ?? selectedPitch ?? -1);

  function pitchToTop(pitch: number) {
    const index = pitchIndex.get(pitch);
    return index === undefined ? null : index * rowHeight;
  }

  function pitchFromY(y: number) {
    const index = Math.max(0, Math.min(pitches.length - 1, Math.floor(y / rowHeight)));
    return pitches[index] ?? MIN_PITCH;
  }

  function pitchAfterVerticalDrag(pitch: number, rowDelta: number) {
    if (!showUsedPitchesOnly) {
      return Math.max(0, Math.min(127, pitch + rowDelta));
    }
    const currentIndex = pitchIndex.get(pitch);
    if (currentIndex === undefined) return pitch;
    const nextIndex = Math.max(0, Math.min(pitches.length - 1, currentIndex - rowDelta));
    return pitches[nextIndex] ?? pitch;
  }

  useEffect(() => {
    if (!track || track.notes.length === 0 || !rollScrollRef.current) return;
    const highestPitch = Math.max(...track.notes.map((note) => note.pitch));
    const lowestPitch = Math.min(...track.notes.map((note) => note.pitch));
    const centerPitch = (highestPitch + lowestPitch) / 2;
    const targetTop = (pitchToTop(Math.round(centerPitch)) ?? pitchToTop(highestPitch) ?? 0) - rollScrollRef.current.clientHeight / 2;
    rollScrollRef.current.scrollTop = Math.max(0, targetTop);
    setScrollTop(rollScrollRef.current.scrollTop);
  }, [showUsedPitchesOnly, track?.id]);

  useEffect(() => {
    if (!rollScrollRef.current) return;
    const scroller = rollScrollRef.current;
    const maxScrollTop = Math.max(0, pitchContentHeight - scroller.clientHeight);
    if (isCompactPitchView || scroller.scrollTop > maxScrollTop) {
      scroller.scrollTop = Math.min(scroller.scrollTop, maxScrollTop);
      setScrollTop(scroller.scrollTop);
    }
  }, [isCompactPitchView, pitchContentHeight]);

  useEffect(() => {
    if (!isErasing) return undefined;
    window.addEventListener('pointerup', finishErasing);
    return () => window.removeEventListener('pointerup', finishErasing);
  }, [isErasing]);

  function zoomVerticallyAt(clientY: number, nextVerticalZoom: number) {
    const clampedZoom = Math.max(0.65, Math.min(2.4, nextVerticalZoom));
    if (rollScrollRef.current) {
      const element = rollScrollRef.current;
      const rect = element.getBoundingClientRect();
      const localY = clientY - rect.top;
      const pitchPosition = (element.scrollTop + localY) / rowHeight;
      const nextRowHeight = BASE_PITCH_HEIGHT * clampedZoom;
      requestAnimationFrame(() => {
        if (!rollScrollRef.current) return;
        rollScrollRef.current.scrollTop = Math.max(0, pitchPosition * nextRowHeight - localY);
        setScrollTop(rollScrollRef.current.scrollTop);
      });
    }
    setVerticalZoom(clampedZoom);
  }

  function markErasedNote(noteId: string) {
    if (erasedNoteIdsRef.current.has(noteId)) return;
    erasedNoteIdsRef.current.add(noteId);
    setErasingNoteIds(Array.from(erasedNoteIdsRef.current));
  }

  function finishErasing() {
    const ids = Array.from(erasedNoteIdsRef.current);
    erasedNoteIdsRef.current.clear();
    setErasingNoteIds([]);
    setIsErasing(false);
    if (ids.length > 0) {
      deleteNotes(ids);
    }
  }

  useEffect(() => {
    const scrollerElement = rollScrollRef.current;
    const keyboardElement = keyboardRef.current;
    const rulerElement = rulerRef.current;
    if (!scrollerElement) return undefined;
    const scroller = scrollerElement;

    function wheelAmount(event: WheelEvent) {
      return Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    }

    function wheelDirection(event: WheelEvent): 1 | -1 {
      const amount = event.deltaY || event.deltaX;
      return amount < 0 ? 1 : -1;
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();

      const previousTop = scroller.scrollTop;
      const amount = wheelAmount(event);
      const target = event.target instanceof Node ? event.target : null;
      const isOverKeyboard = Boolean(target && keyboardElement?.contains(target));

      if (event.ctrlKey) {
        zoomVerticallyAt(event.clientY, project.verticalZoom + (wheelDirection(event) > 0 ? 0.08 : -0.08));
        return;
      }

      if (event.shiftKey) {
        scroller.scrollTop = previousTop;
        horizontalViewport.panTo(scroller.scrollLeft + amount);
        setScrollTop(previousTop);
        return;
      }

      if (isOverKeyboard && !isZoomWheel(event)) {
        scroller.scrollTop = previousTop + amount;
        setScrollTop(scroller.scrollTop);
        return;
      }

      if (amount === 0) return;
      if (isZoomWheel(event)) horizontalViewport.zoomAt(scroller, event.clientX, wheelDirection(event));
      else horizontalViewport.panTo(scroller.scrollLeft + amount);
      scroller.scrollTop = previousTop;
      setScrollTop(previousTop);
    }

    let middlePan:
      | {
          startX: number;
          startY: number;
          startLeft: number;
          startTop: number;
        }
      | null = null;

    function startMiddlePan(event: MouseEvent) {
      if (event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
      horizontalViewport.beginPan();
      middlePan = {
        startX: event.clientX,
        startY: event.clientY,
        startLeft: scroller.scrollLeft,
        startTop: scroller.scrollTop
      };
      window.addEventListener('mousemove', moveMiddlePan, { passive: false });
      window.addEventListener('mouseup', stopMiddlePan);
    }

    function moveMiddlePan(event: MouseEvent) {
      if (!middlePan) return;
      event.preventDefault();
      event.stopPropagation();
      horizontalViewport.scrollTo(middlePan.startLeft - (event.clientX - middlePan.startX));
      scroller.scrollTop = middlePan.startTop - (event.clientY - middlePan.startY);
      setScrollTop(scroller.scrollTop);
    }

    function stopMiddlePan() {
      middlePan = null;
      window.removeEventListener('mousemove', moveMiddlePan);
      window.removeEventListener('mouseup', stopMiddlePan);
    }

    function preventMiddleAuxClick(event: MouseEvent) {
      if (event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
    }

    scroller.addEventListener('wheel', handleWheel, { passive: false });
    keyboardElement?.addEventListener('wheel', handleWheel, { passive: false });
    rulerElement?.addEventListener('wheel', handleWheel, { passive: false });
    scroller.addEventListener('mousedown', startMiddlePan, { passive: false });
    keyboardElement?.addEventListener('mousedown', startMiddlePan, { passive: false });
    rulerElement?.addEventListener('mousedown', startMiddlePan, { passive: false });
    scroller.addEventListener('auxclick', preventMiddleAuxClick);
    keyboardElement?.addEventListener('auxclick', preventMiddleAuxClick);
    return () => {
      scroller.removeEventListener('wheel', handleWheel);
      keyboardElement?.removeEventListener('wheel', handleWheel);
      rulerElement?.removeEventListener('wheel', handleWheel);
      scroller.removeEventListener('mousedown', startMiddlePan);
      keyboardElement?.removeEventListener('mousedown', startMiddlePan);
      rulerElement?.removeEventListener('mousedown', startMiddlePan);
      scroller.removeEventListener('auxclick', preventMiddleAuxClick);
      keyboardElement?.removeEventListener('auxclick', preventMiddleAuxClick);
      window.removeEventListener('mousemove', moveMiddlePan);
      window.removeEventListener('mouseup', stopMiddlePan);
    };
  }, [horizontalViewport, isZoomWheel, project.verticalZoom, rowHeight, setVerticalZoom, Boolean(track)]);

  function startDrag(event: React.PointerEvent, noteId: string, mode: DragStart['mode']) {
    if (!track) return;
    event.stopPropagation();
    if (event.button === 1) {
      event.preventDefault();
      return;
    }
    if (event.button === 2) {
      event.preventDefault();
      setIsErasing(true);
      markErasedNote(noteId);
      gridRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    const selected = project.selectedNoteIds.includes(noteId) ? project.selectedNoteIds : [noteId];
    selectNotes(selected);
    const noteSnapshots = track.notes
      .filter((note) => selected.includes(note.id))
      .map((note) => ({
        id: note.id,
        pitch: note.pitch,
        startTicks: note.startTicks,
        durationTicks: note.durationTicks
      }));
    setDrag({ clientX: event.clientX, clientY: event.clientY, noteIds: selected, noteSnapshots, mode, moved: false });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function updateDrag(event: React.PointerEvent) {
    if (!drag || !track) return;
    const rawDeltaTicks = pixelsToTicks(event.clientX - drag.clientX, project.zoom, project.ppq);
    const rowDelta = drag.mode === 'move' ? Math.round((drag.clientY - event.clientY) / rowHeight) : 0;
    const minDuration = gridTicks(project);
    const nextPreview: typeof preview = {};
    const moved = Math.abs(event.clientX - drag.clientX) > 2 || Math.abs(event.clientY - drag.clientY) > 2;

    drag.noteSnapshots.forEach((snapshot) => {
      const nextRightEdge = snapTick(snapshot.startTicks + snapshot.durationTicks + rawDeltaTicks, project);

      nextPreview[snapshot.id] = {
        startTicks: drag.mode === 'move' ? snapTick(snapshot.startTicks + rawDeltaTicks, project) : snapshot.startTicks,
        pitch: pitchAfterVerticalDrag(snapshot.pitch, rowDelta),
        durationTicks:
          drag.mode === 'resize-right' ? Math.max(minDuration, nextRightEdge - snapshot.startTicks) : snapshot.durationTicks
      };
    });

    setPreview(nextPreview);
    if (moved && !drag.moved) {
      setDrag({ ...drag, moved: true });
    }
  }

  function finishDrag() {
    if (!drag) return;
    if (!drag.moved) {
      setDrag(null);
      setPreview({});
      return;
    }
    const next = drag.noteSnapshots.map((snapshot) => ({
      ...snapshot,
      ...preview[snapshot.id]
    }));
    placeNotes(next);
    setDrag(null);
    setPreview({});
  }

  function updateSelection(event: React.PointerEvent<HTMLDivElement>) {
    if (!selectionStart || !track) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const nextRect = {
      x: Math.min(selectionStart.x, x),
      y: Math.min(selectionStart.y, y),
      width: Math.abs(x - selectionStart.x),
      height: Math.abs(y - selectionStart.y)
    };
    setSelectionRect(nextRect);

    const selected = track.notes
      .filter((note) => {
        const noteX = ticksToPixels(note.startTicks, project.zoom, project.ppq);
        const rowTop = pitchToTop(note.pitch);
        if (rowTop === null) return false;
        const noteY = rowTop;
        const noteW = Math.max(12, ticksToPixels(note.durationTicks, project.zoom, project.ppq));
        const noteH = rowHeight;
        return (
          noteX < nextRect.x + nextRect.width &&
          noteX + noteW > nextRect.x &&
          noteY < nextRect.y + nextRect.height &&
          noteY + noteH > nextRect.y
        );
      })
      .map((note) => note.id);
    selectNotes(selected);
  }

  function finishSelection(event: React.PointerEvent<HTMLDivElement>) {
    if (!selectionStart) return;
    if (!selectionRect || (selectionRect.width < 3 && selectionRect.height < 3)) {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      setPlayheadTicks(snapTick(pixelsToTicks(x, project.zoom, project.ppq), project));
      selectNotes([]);
    }
    setSelectionStart(null);
    setSelectionRect(null);
  }

  function eraseNoteAtPoint(clientX: number, clientY: number) {
    if (!track || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const hit = track.notes.find((note) => {
      const noteX = ticksToPixels(note.startTicks, project.zoom, project.ppq);
      const rowTop = pitchToTop(note.pitch);
      if (rowTop === null) return false;
      const noteY = rowTop;
      const noteW = Math.max(12, ticksToPixels(note.durationTicks, project.zoom, project.ppq));
      return x >= noteX && x <= noteX + noteW && y >= noteY && y < noteY + rowHeight;
    });
    if (hit) {
      markErasedNote(hit.id);
    }
  }

  function resizeVelocity(height: number, handle: HTMLDivElement) {
    const maxHeight = Math.max(82, (handle.parentElement?.clientHeight ?? 220) - 148);
    setVelocityHeight(Math.max(82, Math.min(maxHeight, height)));
  }

  function finishVelocityResize(event: React.PointerEvent<HTMLDivElement>, cancel = false) {
    const resize = velocityResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    velocityResizeRef.current = null;
    setIsResizingVelocity(false);
    if (cancel) setVelocityHeight(resize.startHeight);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  if (!track) {
    return (
      <section className="piano-roll empty-editor">
        <strong>Midi Content</strong>
        <span>Import a MIDI file and choose a track to edit its notes.</span>
      </section>
    );
  }

  return (
    <section
      className={`piano-roll ${showVelocity ? 'with-velocity' : ''} ${isResizingVelocity ? 'resizing-velocity' : ''}`}
      style={{ '--velocity-height': velocityHeight === null ? '34%' : `${velocityHeight}px` } as CSSProperties}
    >
      <div className="editor-title">
        <strong title={track.name}>Midi Content · {track.name}</strong>
        <button
          className={`velocity-toggle ${showVelocity ? 'active' : ''}`}
          type="button"
          title={showVelocity ? 'Hide velocity panel (V)' : 'Show velocity panel (V)'}
          aria-keyshortcuts="V"
          aria-label={showVelocity ? 'Hide velocity panel' : 'Show velocity panel'}
          aria-expanded={showVelocity}
          onClick={() => setShowVelocity((visible) => !visible)}
        >
          <ChartColumn size={15} />
          Velocity
        </button>
        <label className="note-filter-toggle" title="Only show pitches that contain MIDI notes">
          <input
            checked={showUsedPitchesOnly}
            disabled={usedPitches.length === 0}
            onChange={(event) => setShowUsedPitchesOnly(event.target.checked)}
            type="checkbox"
          />
          <span>Filter notes</span>
        </label>
        <span>{track.notes.length} notes</span>
      </div>
      <div ref={rulerRef} className="midi-time-ruler" onAuxClick={event => { if (event.button === 1) event.preventDefault(); }} style={{ width: viewportWidth || '100%' }}>
        <div style={{ transform: `translateX(${-horizontalViewport.contentScrollLeft(viewportWidth)}px)` }}>
          <Ruler project={project} width={contentWidth} onSeek={seekTimeline} viewport={horizontalViewport} viewportWidth={viewportWidth} />
        </div>
        <div className="roll-playhead draggable-playhead ruler-playhead" onPointerDown={startSeek} style={{ left: ticksToPixels(project.playheadTicks, project.zoom, project.ppq) - horizontalViewport.contentScrollLeft(viewportWidth) }} />
      </div>
      <div className="roll-body">
        <div
          className={`keyboard ${isCompactPitchView ? 'compact-pitches' : ''}`}
          onMouseLeave={() => setAuditionPitch(null)}
          ref={keyboardRef}
        >
          {pitches.map((pitch) => (
            <button
              className={`key ${pitch % 12 === 0 ? 'c' : ''} ${
                auditionPitch === pitch || selectedPitch === pitch ? 'pressed' : ''
              }`}
              key={pitch}
              onMouseDown={() => {
                setAuditionPitch(pitch);
                setSelectedPitch(pitch);
              }}
              onMouseEnter={() => setAuditionPitch(pitch)}
              onMouseUp={() => setAuditionPitch(null)}
              style={{ height: rowHeight, transform: `translateY(-${scrollTop}px)` }}
              type="button"
            >
              {pitchToName(pitch)}
            </button>
          ))}
        </div>
        <div
          className={`roll-scroll ${isCompactPitchView ? 'compact-pitches' : ''}`}
          ref={rollScrollRef}
          onScroll={(event) => {
            setScrollTop(event.currentTarget.scrollTop);
          }}
        >
          <div className="horizontal-content" style={{ width: contentWidth }}>
          <div
            className={`roll-grid ${isCompactPitchView ? 'compact-pitches' : ''}`}
            ref={gridRef}
            style={{
              width: contentWidth,
              height: pitchContentHeight,
              '--grid-x': `${gridWidth}px`,
              '--grid-y': `${rowHeight}px`,
              '--bar-x': `${barWidth}px`,
              '--grid-origin': `${ticksToPixels(project.gridOriginTicks ?? 0, project.zoom, project.ppq)}px`,
              '--bar-pair-x': `${barWidth * 2}px`
            } as CSSProperties}
            onContextMenu={(event) => event.preventDefault()}
            onDoubleClick={(event) => {
              if (!track || event.target !== event.currentTarget) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const x = event.clientX - rect.left;
              const y = event.clientY - rect.top;
              const pitch = pitchFromY(y);
              const startTicks = snapTick(pixelsToTicks(x, project.zoom, project.ppq), project);
              addNote(track.id, pitch, startTicks);
            }}
            onPointerMove={updateDrag}
            onPointerMoveCapture={(event) => {
              if (isErasing) {
                eraseNoteAtPoint(event.clientX, event.clientY);
              }
              if (selectionStart) {
                updateSelection(event);
              }
            }}
            onPointerUp={(event) => {
              finishDrag();
              finishSelection(event);
              if (isErasing) finishErasing();
            }}
            onPointerCancel={(event) => {
              finishDrag();
              finishSelection(event);
              if (isErasing) finishErasing();
            }}
            onPointerDown={(event) => {
              if ((event.target as HTMLElement).closest('.piano-note')) return;
              if (event.button === 2) {
                event.preventDefault();
                setIsErasing(true);
                eraseNoteAtPoint(event.clientX, event.clientY);
                event.currentTarget.setPointerCapture(event.pointerId);
                return;
              }
              if (event.button !== 0) return;
              if (!event.shiftKey && !event.ctrlKey && !event.metaKey) { startSeek(event); return; }
              const rect = event.currentTarget.getBoundingClientRect();
              const x = event.clientX - rect.left;
              const y = event.clientY - rect.top;
              setSelectionStart({ x, y });
              setSelectionRect({ x, y, width: 0, height: 0 });
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
          >
            {(auditionPitch !== null || selectedPitch !== null) && activePitchTop !== null && (
              <div
                className="pitch-guide"
                style={{
                  top: activePitchTop,
                  height: rowHeight
                }}
              />
            )}
            {selectionRect && (
              <div
                className="selection-box"
                style={{
                  left: selectionRect.x,
                  top: selectionRect.y,
                  width: selectionRect.width,
                  height: selectionRect.height
                }}
              />
            )}
            {track.notes.map((note) => {
              if (erasingNoteIds.includes(note.id)) return null;
              const current = preview[note.id] || note;
              const noteTop = pitchToTop(current.pitch);
              if (noteTop === null) return null;
              const isSelected = project.selectedNoteIds.includes(note.id);
              const section = sectionForPitch(track, current.pitch);
              const noteWidth = Math.max(12, ticksToPixels(current.durationTicks, project.zoom, project.ppq));
              return (
                <div
                  className={`piano-note ${isSelected ? 'selected' : ''} ${section ? 'section-note' : ''}`}
                  key={note.id}
                  data-note-id={note.id}
                  onContextMenu={(event) => event.preventDefault()}
                  onPointerEnter={() => {
                    if (isErasing) markErasedNote(note.id);
                  }}
                  onPointerDown={(event) => startDrag(event, note.id, 'move')}
                  style={{
                    left: ticksToPixels(current.startTicks, project.zoom, project.ppq),
                    top: noteTop,
                    width: noteWidth,
                    height: rowHeight,
                    background: section?.color ?? track.color
                  }}
                  title={`${section?.name ?? pitchToName(current.pitch)} · velocity ${Math.round(note.velocity * 127)}`}
                >
                  <span>{pitchToName(current.pitch)}</span>
                  <i onPointerDown={(event) => startDrag(event, note.id, 'resize-right')} />
                </div>
              );
            })}
            {track.notes.map((note) => {
              if (erasingNoteIds.includes(note.id)) return null;
              const current = preview[note.id] || note;
              const section = sectionForPitch(track, current.pitch);
              const noteTop = pitchToTop(current.pitch);
              return section && noteTop !== null ? (
                <SectionLabel
                  key={note.id}
                  noteId={note.id}
                  name={section.name}
                  left={ticksToPixels(current.startTicks, project.zoom, project.ppq)}
                  width={Math.max(12, ticksToPixels(current.durationTicks, project.zoom, project.ppq))}
                  top={Math.max(0, noteTop - 16)}
                  zoom={project.zoom}
                  viewport={horizontalViewport}
                  viewportWidth={viewportWidth}
                />
              ) : null;
            })}
          </div>
          </div>
        </div>
        <div className="roll-playhead-overlay" style={{ width: viewportWidth }}>
          <div className="roll-playhead draggable-playhead" onPointerDown={startSeek} style={{ left: ticksToPixels(project.playheadTicks, project.zoom, project.ppq) - horizontalViewport.contentScrollLeft(viewportWidth) }} />
        </div>
      </div>
      {showVelocity && (
        <>
        <div
          className="resize-handle horizontal velocity-resizer"
          role="separator"
          aria-label="Resize velocity panel"
          aria-orientation="horizontal"
          aria-valuemin={82}
          aria-valuenow={velocityHeight ?? undefined}
          tabIndex={0}
          title="Resize velocity panel"
          onDoubleClick={() => setVelocityHeight(null)}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.focus();
            velocityResizeRef.current = {
              pointerId: event.pointerId,
              startY: event.clientY,
              startHeight: event.currentTarget.nextElementSibling?.getBoundingClientRect().height ?? 82
            };
            setIsResizingVelocity(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const resize = velocityResizeRef.current;
            if (!resize || resize.pointerId !== event.pointerId) return;
            resizeVelocity(resize.startHeight + resize.startY - event.clientY, event.currentTarget);
          }}
          onPointerUp={(event) => finishVelocityResize(event)}
          onPointerCancel={(event) => finishVelocityResize(event, true)}
          onLostPointerCapture={(event) => finishVelocityResize(event)}
          onKeyDown={(event) => {
            if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const height = event.currentTarget.nextElementSibling?.getBoundingClientRect().height ?? 82;
            resizeVelocity(
              event.key === 'Home' ? 82 : event.key === 'End' ? Infinity : height + (event.key === 'ArrowUp' ? 10 : -10),
              event.currentTarget
            );
          }}
        />
        <VelocityLane
          key={track.id}
          track={{ ...track, notes: track.notes.filter((note) => !erasingNoteIds.includes(note.id)).map((note) => ({ ...note, ...preview[note.id] })) }}
          contentWidth={contentWidth}
          horizontalViewport={horizontalViewport}
        />
        </>
      )}
    </section>
  );
}
