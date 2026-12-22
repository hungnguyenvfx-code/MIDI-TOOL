import { useTimelineSeek } from '../hooks/useTimelineSeek';
import { type CSSProperties, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AudioReference, MidiTrack, Project } from '../types';
import {
  gridTicks,
  maxProjectTicks,
  pitchToName,
  pixelsToTicks,
  snapTick,
  ticksPerBar,
  ticksToPixels
} from '../lib/music';
import {
  audioLayerKey,
  audioLayerProjectHeight,
  layerHeightZoom,
  midiLayerKey,
  midiLayerProjectHeight,
  midiPitchGridPadding,
  midiPitchRowHeight,
  usedMidiPitches
} from '../lib/timelineLayout';
import { useHorizontalViewport, type HorizontalViewport } from '../lib/horizontalViewport';
import { useEditorStore } from '../store/editorStore';
import { sectionForPitch } from '../lib/sections';
import WaveformCanvas from './WaveformCanvas';
import { useViewportWidth } from './SectionLabel';
import { ScrollPosition } from './AudioScrollbar';
import { useZoomWheel } from '../hooks/useZoomWheel';
import { beatMarkers } from '../lib/beatAnalysis';
import BeatGrid from './BeatGrid';

type Layer =
  | { key: string; type: 'midi'; track: MidiTrack }
  | { key: string; type: 'audio'; audio: AudioReference };

function orderedLayers(project: Project): Layer[] {
  const layers: Layer[] = [
    ...project.tracks.map((track) => ({ key: `midi:${track.id}`, type: 'midi' as const, track })),
    ...project.audioReferences.map((audio) => ({ key: `audio:${audio.id}`, type: 'audio' as const, audio }))
  ];
  const byKey = new Map(layers.map((layer) => [layer.key, layer]));
  const ordered = (project.layerOrder.length > 0 ? project.layerOrder : layers.map((layer) => layer.key))
    .map((key) => byKey.get(key))
    .filter(Boolean) as Layer[];
  const missing = layers.filter((layer) => !ordered.some((candidate) => candidate.key === layer.key));
  return [...ordered, ...missing];
}

function layerHeight(layer: Layer, project: Project) {
  return layer.type === 'audio' ? audioLayerProjectHeight(project, layer.audio) : midiLayerProjectHeight(project, layer.track);
}

function layerBoundaryTop(layers: Layer[], index: number, project: Project) {
  return 36 + layers.slice(0, index).reduce((total, layer) => total + layerHeight(layer, project), 0);
}

export function Ruler({ project, width, onSeek, viewport, viewportWidth }: {
  project: Project; width: number; onSeek: (clientX: number) => void; viewport: HorizontalViewport; viewportWidth: number;
}) {
  const startSeek = useTimelineSeek(onSeek);
  useSyncExternalStore(viewport.subscribe, viewport.getSnapshot);
  const barTicks = ticksPerBar(project);
  const bars = Math.ceil(maxProjectTicks(project) / barTicks) + 1;
  const pixelsPerSecond = 72 * project.zoom * project.tempoBpm / 60;
  const desired = 100 / pixelsPerSecond;
  const magnitude = 10 ** Math.floor(Math.log10(desired));
  const step = [1, 2, 5, 10].find(value => value * magnitude >= desired)! * magnitude;
  const first = Math.max(0, Math.floor(viewport.contentScrollLeft(viewportWidth) / pixelsPerSecond / step));
  const timeMarkers = project.audioReferences.length && project.zoom >= 6
    ? Array.from({ length: Math.ceil(viewportWidth / pixelsPerSecond / step) + 2 }, (_, i) => (first + i) * step) : [];
  const grid = { bpm: project.tempoBpm, downbeatSeconds: (project.gridOriginTicks ?? 0) / project.ppq * 60 / project.tempoBpm, beatsPerBar: project.timeSignature[0], beatUnit: project.timeSignature[1] };
  const from = Math.max(0, viewport.contentScrollLeft(viewportWidth) / pixelsPerSecond);
  const markers = project.gridSourceAudioId ? beatMarkers(grid, from, from + viewportWidth / pixelsPerSecond, viewportWidth) : [];
  return (
    <div
      className="ruler"
      onPointerDown={startSeek}
      style={{ width }}
    >
      {!project.gridSourceAudioId && Array.from({ length: bars }, (_, index) => (
        <span
          className="bar-marker"
          key={index}
          style={{ left: ticksToPixels(index * barTicks, project.zoom, project.ppq) }}
        >
          {index + 1}
        </span>
      ))}
      {markers.map(marker => <span className={`bar-marker analyzed-beat${marker.downbeat ? ' downbeat' : ''}`} key={marker.seconds}
        data-beat={marker.beat} data-bar={marker.bar} data-seconds={marker.seconds}
        style={{ left: marker.seconds * pixelsPerSecond }}>
        {marker.downbeat || pixelsPerSecond * 60 / project.tempoBpm > 42 ? marker.label : ''}
      </span>)}
      {timeMarkers.map(seconds => <span className="timeline-time-tick" key={seconds} style={{ left: seconds * pixelsPerSecond }}>
        {Math.floor(seconds / 60)}:{(seconds % 60).toFixed(step < .01 ? 6 : 3).padStart(step < .01 ? 9 : 6, '0')}
      </span>)}
    </div>
  );
}

function TrackBeatGrid({ project, viewport, width }: { project: Project; viewport: HorizontalViewport; width: number }) {
  useSyncExternalStore(viewport.subscribe, viewport.getSnapshot);
  if (!project.gridSourceAudioId || !width) return null;
  const pixelsPerSecond = 72 * project.zoom * project.tempoBpm / 60;
  const from = viewport.contentScrollLeft(width) / pixelsPerSecond;
  return <div className="track-beat-grid" style={{ width }}><BeatGrid
    analysis={{ bpm: project.tempoBpm, downbeatSeconds: (project.gridOriginTicks ?? 0) / project.ppq * 60 / project.tempoBpm, beatsPerBar: project.timeSignature[0], beatUnit: project.timeSignature[1] }}
    from={from} to={from + width / pixelsPerSecond} width={width} /></div>;
}

function AudioWaveform({
  audio,
  onStartResize,
  project,
  width,
  viewport
}: {
  audio: AudioReference;
  onStartResize: (event: React.PointerEvent, layerKey: string, startZoom: number) => void;
  project: Project;
  width: number;
  viewport: HorizontalViewport;
}) {
  const selectAudio = useEditorStore((state) => state.selectAudio);
  const layerKey = audioLayerKey(audio);
  const zoom = layerHeightZoom(project, layerKey);
  const waveformHeight = Math.max(38, Math.round(audioLayerProjectHeight(project, audio) - 20));

  return (
    <div className="timeline-row audio-row" onClick={() => selectAudio(audio.id)} style={{ width, height: audioLayerProjectHeight(project, audio) }}>
      <div
        className="audio-waveform"
        style={{
          left: ticksToPixels(audio.offsetTicks, project.zoom, project.ppq),
          width: Math.max(1, (audio.durationSeconds || 0) * project.tempoBpm / 60 * 72 * project.zoom)
        }}
      >
        <WaveformCanvas audio={audio} height={waveformHeight} viewport={viewport} />
      </div>
      <span
        className="layer-height-handle timeline-layer-height-handle"
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => onStartResize(event, layerKey, zoom)}
      />
    </div>
  );
}

interface TimelineProps {
  compactAudio?: boolean;
  horizontalViewport: HorizontalViewport;
  verticalScrollTop: number;
  onVerticalScrollChange: (scrollTop: number) => void;
  onDropFiles: (files: FileList | File[], insertIndex?: number) => Promise<void>;
}

export default function Timeline({ horizontalViewport, verticalScrollTop, onVerticalScrollChange, onDropFiles, compactAudio = false }: TimelineProps) {
  const isZoomWheel = useZoomWheel();
  const project = useEditorStore((state) => state.project);
  const selectTrack = useEditorStore((state) => state.selectTrack);
  const setPlayheadTicks = useEditorStore((state) => state.setPlayheadTicks);
  const setTrackHeightZoom = useEditorStore((state) => state.setTrackHeightZoom);
  const setLayerHeightZoom = useEditorStore((state) => state.setLayerHeightZoom);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useHorizontalViewport(horizontalViewport, scrollRef);
  const viewportWidth = useViewportWidth(scrollRef);
  const [fileDropIndex, setFileDropIndex] = useState<number | null>(null);
  const width = useMemo(() => ticksToPixels(maxProjectTicks(project) + ticksPerBar(project), project.zoom, project.ppq), [project]);
  const playheadLeft = ticksToPixels(project.playheadTicks, project.zoom, project.ppq);
  const activeSolo = project.tracks.some((track) => track.solo);
  const layers = useMemo(() => compactAudio ? orderedLayers(project).filter(layer => layer.type === 'audio' && layer.audio.id === project.audioReferences[0]?.id) : orderedLayers(project), [project, compactAudio]);

  function seekFromClientX(clientX: number) {
    if (!scrollRef.current) return;
    const rect = scrollRef.current.getBoundingClientRect();
    const inset = parseFloat(scrollRef.current.style.getPropertyValue('--viewport-inset')) || 0;
    const x = clientX - rect.left + scrollRef.current.scrollLeft - inset;
    setPlayheadTicks(Math.max(0, pixelsToTicks(x, project.zoom, project.ppq)));
  }
  const startSeek = useTimelineSeek(seekFromClientX);

  function isScrollbarPoint(clientX: number, clientY: number) {
    if (!scrollRef.current) return false;
    const element = scrollRef.current;
    const rect = element.getBoundingClientRect();
    const horizontalScrollbarHeight = element.offsetHeight - element.clientHeight;
    const verticalScrollbarWidth = element.offsetWidth - element.clientWidth;
    const onHorizontal = horizontalScrollbarHeight > 0 && clientY >= rect.bottom - horizontalScrollbarHeight;
    const onVertical = verticalScrollbarWidth > 0 && clientX >= rect.right - verticalScrollbarWidth;
    return onHorizontal || onVertical;
  }

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const scroller = element;
    function handleWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      const amount = event.deltaY || event.deltaX;
      if (amount === 0) return;
      if (isZoomWheel(event)) {
        horizontalViewport.zoomAt(scroller, event.clientX, amount < 0 ? 1 : -1);
      } else if (event.ctrlKey) {
        const current = useEditorStore.getState().project;
        const step = amount < 0 ? 0.08 : -0.08;
        const audio = compactAudio ? current.audioReferences[0] : undefined;
        if (audio) {
          const key = audioLayerKey(audio);
          setLayerHeightZoom(key, layerHeightZoom(current, key) + step);
        } else {
          setTrackHeightZoom(current.trackHeightZoom + step);
        }
      } else {
        const pixels = amount * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1);
        horizontalViewport.panTo(scroller.scrollLeft + pixels);
      }
    }
    scroller.addEventListener('wheel', handleWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', handleWheel);
  }, [horizontalViewport, isZoomWheel, compactAudio, setLayerHeightZoom, setTrackHeightZoom]);

  function startLayerResize(event: React.PointerEvent, layerKey: string, startZoom: number) {
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const handleMove = (moveEvent: PointerEvent) => {
      setLayerHeightZoom(layerKey, startZoom + (moveEvent.clientY - startY) / 92);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  }

  function dropIndexFromClientY(clientY: number) {
    if (!scrollRef.current) return layers.length;
    const rect = scrollRef.current.getBoundingClientRect();
    const y = clientY - rect.top + scrollRef.current.scrollTop - 36;
    if (y <= 0) return 0;
    let top = 0;
    for (let index = 0; index < layers.length; index += 1) {
      const height = layerHeight(layers[index], project);
      if (y < top + height / 2) return index;
      top += height;
    }
    return layers.length;
  }

  useEffect(() => {
    const scrollerElement = scrollRef.current;
    if (!scrollerElement) return undefined;
    const scroller = scrollerElement;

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
      scroller.classList.add('panning');
      window.addEventListener('mousemove', moveMiddlePan, { passive: false });
      window.addEventListener('mouseup', stopMiddlePan);
    }

    function moveMiddlePan(event: MouseEvent) {
      if (!middlePan) return;
      event.preventDefault();
      event.stopPropagation();
      horizontalViewport.scrollTo(middlePan.startLeft - (event.clientX - middlePan.startX));
      scroller.scrollTop = middlePan.startTop - (event.clientY - middlePan.startY);
    }

    function stopMiddlePan() {
      middlePan = null;
      scroller.classList.remove('panning');
      window.removeEventListener('mousemove', moveMiddlePan);
      window.removeEventListener('mouseup', stopMiddlePan);
    }

    function preventMiddleAuxClick(event: MouseEvent) {
      if (event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
    }

    scroller.addEventListener('mousedown', startMiddlePan, { passive: false });
    scroller.addEventListener('auxclick', preventMiddleAuxClick);
    return () => {
      scroller.removeEventListener('mousedown', startMiddlePan);
      scroller.removeEventListener('auxclick', preventMiddleAuxClick);
      window.removeEventListener('mousemove', moveMiddlePan);
      window.removeEventListener('mouseup', stopMiddlePan);
      scroller.classList.remove('panning');
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current && Math.abs(scrollRef.current.scrollTop - verticalScrollTop) > 1) {
      scrollRef.current.scrollTop = verticalScrollTop;
    }
  }, [verticalScrollTop]);

  return (
    <section className="timeline-wrap">
      <div
        className="timeline-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          onVerticalScrollChange(event.currentTarget.scrollTop);
        }}
        onDragOver={(event) => {
          if (Array.from(event.dataTransfer.types).includes('Files')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setFileDropIndex(dropIndexFromClientY(event.clientY));
          }
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) {
            setFileDropIndex(null);
          }
        }}
        onDrop={(event) => {
          if (event.dataTransfer.files.length > 0) {
            event.preventDefault();
            const insertIndex = fileDropIndex ?? dropIndexFromClientY(event.clientY);
            setFileDropIndex(null);
            void onDropFiles(event.dataTransfer.files, compactAudio ? undefined : insertIndex);
          }
        }}
        onContextMenu={(event) => event.preventDefault()}
        onMouseDown={(event) => {
          if (event.button === 1) {
            event.preventDefault();
            return;
          }
        }}
        onPointerDown={(event) => {
          if (!isScrollbarPoint(event.clientX, event.clientY)) startSeek(event);
        }}
      >
        <div className="horizontal-content timeline-content" style={{ width }}>
        <Ruler onSeek={seekFromClientX} project={project} width={width} viewport={horizontalViewport} viewportWidth={viewportWidth} />
        {fileDropIndex !== null && (
          <div
            className="timeline-drop-line"
            style={{
              top: layerBoundaryTop(layers, fileDropIndex, project),
              width
            }}
          />
        )}
        <div
          className="playhead"
          onPointerDown={startSeek}
          style={{ left: `calc(${playheadLeft}px + var(--viewport-inset, 0px))` }}
        />

        {layers.map((layer) => {
          if (layer.type === 'audio') {
            return (
              <AudioWaveform
                audio={layer.audio}
                key={layer.key}
                onStartResize={startLayerResize}
                project={project}
                width={width}
                viewport={horizontalViewport}
              />
            );
          }
          const track = layer.track;
          const layerKey = midiLayerKey(track);
          const layerZoom = layerHeightZoom(project, layerKey);
          const pitchRows = usedMidiPitches(track);
          const rowHeight = midiPitchRowHeight(layerZoom);
          const rowPadding = midiPitchGridPadding(layerZoom);
          const laneHeight = layerHeight(layer, project);
          const pitchIndex = new Map(pitchRows.map((pitch, index) => [pitch, index]));
          const gridWidth = Math.max(1, ticksToPixels(gridTicks(project), project.zoom, project.ppq));
          const barWidth = Math.max(1, ticksToPixels(ticksPerBar(project), project.zoom, project.ppq));
          return (
            <div
              className={`timeline-row midi-row ${project.selectedTrackId === track.id ? 'active' : ''} ${
                track.mute || (activeSolo && !track.solo) ? 'muted' : ''
              }`}
              key={track.id}
              onClick={(event) => {
                event.stopPropagation();
                selectTrack(track.id);
              }}
              style={{ width, height: laneHeight }}
            >
              <span
                className="midi-mini-grid"
                style={{
                  top: rowPadding,
                  height: Math.max(rowHeight, pitchRows.length * rowHeight),
                  '--grid-x': `${gridWidth}px`,
                  '--grid-y': `${rowHeight}px`,
                  '--bar-x': `${barWidth}px`,
                  '--grid-origin': `${ticksToPixels(project.gridOriginTicks ?? 0, project.zoom, project.ppq)}px`,
                  '--bar-pair-x': `${barWidth * 2}px`
                } as CSSProperties}
              />
              {track.notes.map((note) => {
                const section = sectionForPitch(track, note.pitch);
                const noteWidth = Math.max(12, ticksToPixels(note.durationTicks, project.zoom, project.ppq));
                const noteLeft = ticksToPixels(note.startTicks, project.zoom, project.ppq);
                const rowTop = rowPadding + (pitchIndex.get(note.pitch) ?? 0) * rowHeight;
                return (
                  <span
                    className={`note-overview ${section ? 'section-note' : ''}`}
                    key={note.id}
                    data-note-id={note.id}
                    title={section ? `${section.name} (${pitchToName(note.pitch)})` : pitchToName(note.pitch)}
                    style={{
                      left: noteLeft,
                      width: noteWidth,
                      top: rowTop,
                      height: rowHeight,
                      background: section?.color ?? track.color
                    }}
                  >
                    {pitchToName(note.pitch)}
                  </span>
                );
              })}
              <span
                className="layer-height-handle timeline-layer-height-handle"
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => startLayerResize(event, layerKey, layerZoom)}
              />
            </div>
          );
        })}
        </div>
      </div>
      <div className="timeline-waveform-overlay" aria-hidden="true">
        <TrackBeatGrid project={project} viewport={horizontalViewport} width={viewportWidth} />
      </div>
      <div className="timeline-scroll-position" style={{ width: viewportWidth || '100%' }}>
        <ScrollPosition label="Track scrollbar playhead" fraction={(playheadLeft + (parseFloat(scrollRef.current?.style.getPropertyValue('--viewport-inset') || '') || 0)) / Math.max(1, viewportWidth, width + 2 * (parseFloat(scrollRef.current?.style.getPropertyValue('--viewport-inset') || '') || 0))} />
      </div>
    </section>
  );
}
