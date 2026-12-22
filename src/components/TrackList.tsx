import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, GripVertical, Maximize2, Minimize2, Headphones, MoreVertical, Music2, Plus, Volume2 } from 'lucide-react';
import type { AudioReference, MidiTrack, Project } from '../types';
import {
  audioLayerKey,
  audioLayerProjectHeight,
  layerHeightZoom,
  midiLayerKey,
  midiLayerProjectHeight
} from '../lib/timelineLayout';
import { useEditorStore } from '../store/editorStore';
import TrackPitchHeader from './TrackPitchHeader';

type Layer =
  | { key: string; type: 'midi'; track: MidiTrack; midiIndex: number }
  | { key: string; type: 'audio'; audio: AudioReference; audioIndex: number };

function orderedLayers(project: Project): Layer[] {
  const midiLayers = project.tracks.map((track, midiIndex) => ({
    key: `midi:${track.id}`,
    type: 'midi' as const,
    track,
    midiIndex
  }));
  const audioLayers = project.audioReferences.map((audio, audioIndex) => ({
    key: `audio:${audio.id}`,
    type: 'audio' as const,
    audio,
    audioIndex
  }));
  const byKey = new Map([...midiLayers, ...audioLayers].map((layer) => [layer.key, layer]));
  const fallback = [...midiLayers, ...audioLayers];
  const ordered = (project.layerOrder.length > 0 ? project.layerOrder : fallback.map((layer) => layer.key))
    .map((key) => byKey.get(key))
    .filter(Boolean) as Layer[];
  const missing = fallback.filter((layer) => !ordered.some((candidate) => candidate.key === layer.key));
  return [...ordered, ...missing];
}

interface TrackListProps {
  compactAudio?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  verticalScrollTop: number;
  onVerticalScrollChange: (scrollTop: number) => void;
  onAddAudio?: () => Promise<void>;
  onDropFiles?: (files: FileList | File[], insertIndex?: number) => Promise<void>;
}

export default function TrackList({ verticalScrollTop, onVerticalScrollChange, onAddAudio, onDropFiles, compactAudio = false, expanded = false, onToggleExpand }: TrackListProps) {
  const scrollRef = useRef<HTMLElement>(null);
  const [openMenu, setOpenMenu] = useState<{ id: string; type: 'midi' | 'audio'; x: number; y: number } | null>(null);
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const [nameDialog, setNameDialog] = useState<
    | { mode: 'add-midi'; title: string; value: string }
    | { mode: 'rename'; id: string; type: 'midi' | 'audio'; title: string; value: string }
    | null
  >(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const project = useEditorStore((state) => state.project);
  const selectTrack = useEditorStore((state) => state.selectTrack);
  const addMidiTrack = useEditorStore((state) => state.addMidiTrack);
  const setLayerHeightZoom = useEditorStore((state) => state.setLayerHeightZoom);
  const renameTrack = useEditorStore((state) => state.renameTrack);
  const renameAudioReference = useEditorStore((state) => state.renameAudioReference);
  const setTrackMute = useEditorStore((state) => state.setTrackMute);
  const setTrackSolo = useEditorStore((state) => state.setTrackSolo);
  const setTrackVolume = useEditorStore((state) => state.setTrackVolume);
  const deleteTrack = useEditorStore((state) => state.deleteTrack);
  const deleteAudioReference = useEditorStore((state) => state.deleteAudioReference);
  const moveLayer = useEditorStore((state) => state.moveLayer);
  const setAudioVolume = useEditorStore((state) => state.setAudioVolume);
  const setAudioMute = useEditorStore((state) => state.setAudioMute);
  const setAudioSolo = useEditorStore((state) => state.setAudioSolo);
  const selectAudio = useEditorStore((state) => state.selectAudio);
  const setEditorTab = useEditorStore(state => state.setEditorTab);
  const layers = useMemo(() => compactAudio ? orderedLayers(project).filter(layer => layer.type === 'audio' && layer.audio.id === project.audioReferences[0]?.id) : orderedLayers(project), [project, compactAudio]);

  useLayoutEffect(() => {
    if (scrollRef.current && Math.abs(scrollRef.current.scrollTop - verticalScrollTop) > 1) {
      scrollRef.current.scrollTop = verticalScrollTop;
    }
  }, [verticalScrollTop]);

  function handleDrop(event: React.DragEvent, targetIndex: number) {
    event.preventDefault();
    if (event.dataTransfer.files.length > 0) {
      void onDropFiles?.(event.dataTransfer.files, compactAudio ? undefined : targetIndex);
      setDragOverIndex(null);
      return;
    }

    const draggedLayerKey = event.dataTransfer.getData('text/plain');
    if (draggedLayerKey) {
      moveLayer(draggedLayerKey, targetIndex);
    }
    setDragOverIndex(null);
  }

  function handleLayerWheel(event: React.WheelEvent, layerKey: string) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    const currentZoom = layerHeightZoom(useEditorStore.getState().project, layerKey);
    setLayerHeightZoom(layerKey, currentZoom + (event.deltaY < 0 ? 0.08 : -0.08));
  }

  function startLayerResize(event: React.PointerEvent, layerKey: string) {
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const startZoom = layerHeightZoom(project, layerKey);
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

  function openAddMidiDialog() {
    setNameDialog({
      mode: 'add-midi',
      title: 'New MIDI Track',
      value: `Track ${project.tracks.length + 1}`
    });
  }

  function openRenameDialog(id: string, type: 'midi' | 'audio') {
    const currentName =
      type === 'midi'
        ? project.tracks.find((track) => track.id === id)?.name
        : project.audioReferences.find((audio) => audio.id === id)?.name;
    setNameDialog({
      mode: 'rename',
      id,
      type,
      title: 'Rename Track',
      value: currentName || ''
    });
  }

  function submitNameDialog(event: React.FormEvent) {
    event.preventDefault();
    if (!nameDialog) return;
    const name = nameDialog.value.trim();
    if (!name) return;

    if (nameDialog.mode === 'add-midi') {
      addMidiTrack(name);
    } else if (nameDialog.type === 'midi') {
      renameTrack(nameDialog.id, name);
    } else {
      renameAudioReference(nameDialog.id, name);
    }
    setNameDialog(null);
  }

  function dragHandle(key: string) {
    return <button className="layer-reorder-handle" draggable={!compactAudio} type="button"
      aria-label="Drag to reorder layer" title="Drag to reorder layer"
      onClick={event => event.stopPropagation()}
      onDragStart={event => {
        if (compactAudio) { event.preventDefault(); return; }
        event.stopPropagation();
        setOpenMenu(null); setAddMenu(null);
        event.dataTransfer.setData('text/plain', key); event.dataTransfer.effectAllowed = 'move';
      }} onDragEnd={() => setDragOverIndex(null)}><GripVertical size={16} /></button>;
  }
  return (
    <aside className="track-list" ref={scrollRef} onScroll={(event) => onVerticalScrollChange(event.currentTarget.scrollTop)}>
      <div className="panel-heading">
        <span>Tracks</span>
        <span className="panel-heading-actions">
        <button className="panel-expand-button" type="button" aria-label={expanded ? 'Restore track area' : 'Expand track area'} title="Expand / restore Tracks (~)" onClick={onToggleExpand}>{expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
        <button
          className="panel-add-button"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setOpenMenu(null);
            setAddMenu((current) => (current ? null : { x: rect.right + 8, y: rect.top }));
          }}
          title="Add track"
          type="button"
        >
          <Plus size={16} />
        </button>
        </span>
      </div>
      {layers.length === 0 && (
        <div className="empty-state">
          Import a MIDI file to start editing notes. Add MP3 later as a reference layer.
        </div>
      )}

      {layers.map((layer, index) => (
        <div
          className={`layer-drop-zone with-pitch-header ${dragOverIndex === index ? 'drop-before' : ''}`}
          key={layer.key}
          onDragLeave={() => setDragOverIndex(null)}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = event.dataTransfer.files.length > 0 ? 'copy' : 'move';
            setDragOverIndex(index);
          }}
          onDrop={(event) => handleDrop(event, index)}
        >
          {layer.type === 'midi' ? (
            <div
              className={`track-card ${project.selectedTrackId === layer.track.id ? 'active' : ''}`}
              draggable={false}
              onClick={() => selectTrack(layer.track.id)}
              onDoubleClick={event => {
                if ((event.target as HTMLElement).closest('button, input, label, .layer-height-handle')) return;
                selectTrack(layer.track.id); setEditorTab('midi');
              }}
              onDragStart={(event) => {
                if (!(event.target as Element).closest('.layer-reorder-handle')) event.preventDefault();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  selectTrack(layer.track.id);
                }
              }}
              onWheel={(event) => handleLayerWheel(event, midiLayerKey(layer.track))}
              role="button"
              style={{ height: midiLayerProjectHeight(project, layer.track) }}
              tabIndex={0}
            >
              <span className="track-color" style={{ background: layer.track.color }} />
              {dragHandle(layer.key)}
              <span className="track-index">{String(layer.midiIndex + 1).padStart(2, '0')}</span>
              <span className="track-name">
                <Music2 size={14} />
                {layer.track.name}
              </span>
              <span className="track-actions" onClick={(event) => event.stopPropagation()}>
                <button
                  className={layer.track.mute ? 'toggle on' : 'toggle'}
                  onClick={() => setTrackMute(layer.track.id, !layer.track.mute)}
                  title="Mute"
                  type="button"
                >
                  M
                </button>
                <button
                  className={layer.track.solo ? 'toggle on' : 'toggle'}
                  onClick={() => setTrackSolo(layer.track.id, !layer.track.solo)}
                  title="Solo"
                  type="button"
                >
                  S
                </button>
                <span className="menu-anchor">
                  <button
                    className="icon-button"
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setAddMenu(null);
                      setOpenMenu((current) =>
                        current?.type === 'midi' && current.id === layer.track.id
                          ? null
                          : { id: layer.track.id, type: 'midi', x: rect.right + 8, y: rect.top }
                      );
                    }}
                    title="Track settings" aria-label="Track settings"
                    type="button"
                  >
                    <MoreVertical size={16} />
                  </button>
                </span>
              </span>
              <label className="volume-strip" onClick={(event) => event.stopPropagation()}>
                <span
                  className="volume-knob"
                  style={{
                    background: `conic-gradient(#4ad7e7 ${Math.min(100, layer.track.volume * 100) * 3.6}deg, #24313c 0deg)`
                  }}
                />
                <input
                  max={150}
                  min={0}
                  onChange={(event) => setTrackVolume(layer.track.id, Number(event.target.value) / 100)}
                  type="range"
                  value={Math.round(layer.track.volume * 100)}
                />
                <input
                  className="volume-number"
                  max={150}
                  min={0}
                  onChange={(event) => setTrackVolume(layer.track.id, Number(event.target.value) / 100)}
                  type="number"
                  value={Math.round(layer.track.volume * 100)}
                />
                <span>%</span>
              </label>
              <span
                className="layer-height-handle track-layer-height-handle"
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => startLayerResize(event, midiLayerKey(layer.track))}
              />
            </div>
          ) : (
            <div
              className={`audio-card ${project.selectedAudioId === layer.audio.id ? 'active' : ''}`}
              draggable={false}
              onClick={() => selectAudio(layer.audio.id)}
              onDoubleClick={event => {
                if ((event.target as HTMLElement).closest('button, input, label, .layer-height-handle')) return;
                selectAudio(layer.audio.id); setEditorTab('audio');
              }}
              onDragStart={(event) => {
                if (!(event.target as Element).closest('.layer-reorder-handle')) event.preventDefault();
              }}
              onWheel={(event) => handleLayerWheel(event, audioLayerKey(layer.audio))}
              style={{ height: audioLayerProjectHeight(project, layer.audio) }}
            >
              <span className="track-color audio" />
              {dragHandle(layer.key)}
              <span className="track-index">A{layer.audioIndex + 1}</span>
              <span className="track-name">
                <AudioLines size={14} />
                {layer.audio.name}
              </span>
              <span className="track-actions" onClick={(event) => event.stopPropagation()}>
                <button
                  className={layer.audio.mute ? 'toggle on' : 'toggle'}
                  onClick={() => setAudioMute(layer.audio.id, !layer.audio.mute)}
                  title="Mute"
                  type="button"
                >
                  M
                </button>
                <button
                  className={layer.audio.solo ? 'toggle on' : 'toggle'}
                  onClick={() => setAudioSolo(layer.audio.id, !layer.audio.solo)}
                  title="Solo"
                  type="button"
                >
                  S
                </button>
                <span className="menu-anchor">
                  <button
                    className="icon-button"
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setAddMenu(null);
                      setOpenMenu((current) =>
                        current?.type === 'audio' && current.id === layer.audio.id
                          ? null
                          : { id: layer.audio.id, type: 'audio', x: rect.right + 8, y: rect.top }
                      );
                    }}
                    title="Audio settings" aria-label="Audio settings"
                    type="button"
                  >
                    <MoreVertical size={16} />
                  </button>
                </span>
              </span>
              <label className="volume-strip audio-volume" onClick={(event) => event.stopPropagation()}>
                <Volume2 size={13} />
                <input
                  max={150}
                  min={0}
                  onChange={(event) => setAudioVolume(layer.audio.id, Number(event.target.value) / 100)}
                  type="range"
                  value={Math.round(layer.audio.volume * 100)}
                />
                <input
                  className="mini-volume"
                  max={150}
                  min={0}
                  onChange={(event) => setAudioVolume(layer.audio.id, Number(event.target.value) / 100)}
                  type="number"
                  value={Math.round(layer.audio.volume * 100)}
                />
                <span>%</span>
                <Headphones size={13} />
              </label>
              <span
                className="layer-height-handle track-layer-height-handle"
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => startLayerResize(event, audioLayerKey(layer.audio))}
              />
            </div>
          )}
          {layer.type === 'midi' ? (
            <TrackPitchHeader track={layer.track} project={project} />
          ) : (
            <div className="track-pitch-header" style={{ height: audioLayerProjectHeight(project, layer.audio) }} />
          )}
        </div>
      ))}

      <div
        className={`layer-drop-zone tail ${dragOverIndex === layers.length ? 'drop-before' : ''}`}
        onDragLeave={() => setDragOverIndex(null)}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = event.dataTransfer.files.length > 0 ? 'copy' : 'move';
          setDragOverIndex(layers.length);
        }}
        onDrop={(event) => handleDrop(event, layers.length)}
      />
      {openMenu &&
        createPortal(
          <span className="track-menu floating" style={{ left: openMenu.x, top: openMenu.y }}>
            <button
              className="menu-item"
              onClick={() => {
                openRenameDialog(openMenu.id, openMenu.type);
                setOpenMenu(null);
              }}
              type="button"
            >
              Rename
            </button>
            <button
              className="menu-item danger"
              onClick={() => {
                if (openMenu.type === 'midi') {
                  deleteTrack(openMenu.id);
                } else {
                  deleteAudioReference(openMenu.id);
                }
                setOpenMenu(null);
              }}
              type="button"
            >
              Delete
            </button>
          </span>,
          document.body
        )}
      {addMenu &&
        createPortal(
          <span className="track-menu floating" style={{ left: addMenu.x, top: addMenu.y }}>
            <button
              className="menu-item"
              onClick={() => {
                setAddMenu(null);
                void onAddAudio?.();
              }}
              type="button"
            >
              Audio
            </button>
            <button
              className="menu-item"
              onClick={() => {
                setAddMenu(null);
                openAddMidiDialog();
              }}
              type="button"
            >
              MIDI
            </button>
          </span>,
          document.body
        )}
      {nameDialog &&
        createPortal(
          <div className="name-dialog-backdrop" onMouseDown={() => setNameDialog(null)}>
            <form
              className="name-dialog"
              onMouseDown={(event) => event.stopPropagation()}
              onSubmit={submitNameDialog}
            >
              <strong>{nameDialog.title}</strong>
              <input
                autoFocus
                onChange={(event) => setNameDialog({ ...nameDialog, value: event.target.value })}
                onFocus={(event) => event.currentTarget.select()}
                value={nameDialog.value}
              />
              <span className="name-dialog-actions">
                <button onClick={() => setNameDialog(null)} type="button">
                  Cancel
                </button>
                <button className="primary-button" disabled={!nameDialog.value.trim()} type="submit">
                  OK
                </button>
              </span>
            </form>
          </div>,
          document.body
        )}
    </aside>
  );
}
