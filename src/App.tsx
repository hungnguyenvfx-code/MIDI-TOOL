import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, FileAudio, FileMusic, Pause, Play, Power, RotateCcw, RotateCw, Save, ZoomIn, ZoomOut, ScanLine, Grid2X2, Maximize2, Minimize2 } from 'lucide-react';
import { createEmptyProject, parseMidi, serializeMidi } from './lib/midi';
import type { Project } from './types';
import { projectEndTicks, fileNameFromPath, nextZoom } from './lib/music';
import { useMetronome } from './hooks/useMetronome';
import Toolbar from './components/Toolbar';
import VolumeKnob from './components/VolumeKnob';
import { usePlayback } from './hooks/usePlayback';
import { useEditorStore } from './store/editorStore';
import { audioLayerProjectHeight } from './lib/timelineLayout';
import { createHorizontalViewport } from './lib/horizontalViewport';
import Timeline from './components/Timeline';
import PianoRoll from './components/PianoRoll';
import TrackList from './components/TrackList';
import Inspector from './components/Inspector';
import AudioDetail from './components/AudioDetail';
import { handlePreviewShortcut, stopPlayback } from './lib/playbackFocus';

function projectContentKey(project: Project) {
  return JSON.stringify({
    name: project.name,
    sourceMidiPath: project.sourceMidiPath,
    ppq: project.ppq,
    tempoBpm: project.tempoBpm,
    gridOriginTicks: project.gridOriginTicks,
    gridSourceAudioId: project.gridSourceAudioId,
    timeSignature: project.timeSignature,
    layerOrder: project.layerOrder,
    tracks: project.tracks,
    audioReferences: project.audioReferences.map(({ sourceUrl: _sourceUrl, analyzerCache, ...audio }) => ({ ...audio, analyzerSource: analyzerCache?.sourceHash }))
  });
}

function releaseProjectAudio(project: Project) {
  project.audioReferences.forEach((audio) => {
    if (audio.sourceUrl.startsWith('blob:')) URL.revokeObjectURL(audio.sourceUrl);
  });
}

export default function App() {
  const [sidePanelWidth, setSidePanelWidth] = useState(400);
  const [workspaceHeight, setWorkspaceHeight] = useState(444);
  const [metronome, setMetronome] = useState(false);
  const [metronomeVolume, setMetronomeVolume] = useState(75);
  const [followPlayhead, setFollowPlayhead] = useState(false);
  const [horizontalViewport] = useState(() => createHorizontalViewport(() => setFollowPlayhead(false)));
  useEffect(() => () => horizontalViewport.dispose(), [horizontalViewport]);
  const [timelineScrollTop, setTimelineScrollTop] = useState(0);
  const [expandedArea, setExpandedArea] = useState<'none' | 'editor' | 'tracks'>('none');
  const pointerArea = useRef<'editor' | 'tracks' | null>(null);
  const savedTrackScroll = useRef(0);
  const toggleArea = useRef<(area: 'editor' | 'tracks') => void>(() => {});
  toggleArea.current = area => {
    const next = expandedArea === area ? 'none' : area;
    if (expandedArea !== 'editor' && next === 'editor') { savedTrackScroll.current = timelineScrollTop; setTimelineScrollTop(0); }
    if (expandedArea === 'editor' && next !== 'editor') setTimelineScrollTop(savedTrackScroll.current);
    setExpandedArea(next);
  };
  const [projectFilePath, setProjectFilePath] = useState<string | undefined>();
  const savedProjectKeyRef = useRef(projectContentKey(createEmptyProject()));
  const projectChangePendingRef = useRef(false);
  const project = useEditorStore((state) => state.project);
  const status = useEditorStore((state) => state.status);
  const error = useEditorStore((state) => state.error);
  const setProject = useEditorStore((state) => state.setProject);
  const mergeMidiProject = useEditorStore((state) => state.mergeMidiProject);
  const setStatus = useEditorStore((state) => state.setStatus);
  const setError = useEditorStore((state) => state.setError);
  const addAudioReference = useEditorStore((state) => state.addAudioReference);
  const setGrid = useEditorStore((state) => state.setGrid);
  const setZoom = useEditorStore((state) => state.setZoom);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const deleteNotes = useEditorStore((state) => state.deleteNotes);
  const { isPlaying: projectPlaying, play: playProject, stop: stopProject } = usePlayback(project);
  const previewPlaying = useEditorStore(state => state.previewPlaying);
  const isPlaying = projectPlaying || previewPlaying;
  useMetronome(project, metronome, isPlaying, metronomeVolume);
  const stop = () => { stopProject(); stopPlayback(); };
  const play = () => { if (previewPlaying) stopPlayback(); else return playProject(); };
  const editorTab = useEditorStore(state => state.editorTab);
  const setEditorTab = useEditorStore(state => state.setEditorTab);

  useLayoutEffect(() => {
    horizontalViewport.setFollowing(followPlayhead);
  }, [horizontalViewport, followPlayhead, project.playheadTicks, project.zoom]);

  const selectedTrack = useMemo(
    () => project.tracks.find((track) => track.id === project.selectedTrackId) ?? project.tracks[0],
    [project.selectedTrackId, project.tracks]
  );
  const selectedAudio = useMemo(
    () => project.audioReferences.find((audio) => audio.id === project.selectedAudioId) ?? project.audioReferences[0],
    [project.audioReferences, project.selectedAudioId]
  );
  const trackRowStyle = {
    '--midi-row-height': `${92 * project.trackHeightZoom}px`,
    '--audio-row-height': `${92 * project.trackHeightZoom}px`
  } as CSSProperties;

  async function decodeAudioDuration(buffer: ArrayBuffer) {
    try {
      const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return 0;
      const context = new AudioContextCtor();
      const decoded = await context.decodeAudioData(buffer.slice(0));
      await context.close();
      return decoded.duration;
    } catch {
      return 0;
    }
  }

  function hasPathDirectory(filePath: string) {
    return /^[a-zA-Z]:[\\/]/.test(filePath) || filePath.startsWith('\\\\') || filePath.includes('/') || filePath.includes('\\');
  }

  function projectSiblingPath(projectPath: string, fileName: string) {
    const separatorIndex = Math.max(projectPath.lastIndexOf('\\'), projectPath.lastIndexOf('/'));
    if (separatorIndex < 0) return fileName;
    return `${projectPath.slice(0, separatorIndex + 1)}${fileName}`;
  }

  async function importDroppedFiles(files: FileList | File[], insertIndex?: number) {
    const fileArray = Array.from(files);
    let imported = 0;
    let nextInsertIndex = insertIndex;
    for (const file of fileArray) {
      const lowerName = file.name.toLowerCase();
      const buffer = await file.arrayBuffer();
      if (lowerName.endsWith('.mid') || lowerName.endsWith('.midi')) {
        const filePath = window.midiTool.getFilePath(file) || file.name;
        const parsed = parseMidi(new Uint8Array(buffer), filePath);
        mergeMidiProject(parsed, nextInsertIndex, `Imported ${parsed.tracks.length} MIDI track(s)`);
        if (nextInsertIndex !== undefined) nextInsertIndex += parsed.tracks.length;
        imported += 1;
      } else if (lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') || lowerName.endsWith('.ogg') || lowerName.endsWith('.flac') || lowerName.endsWith('.m4a')) {
        const filePath = window.midiTool.getFilePath(file) || file.name;
        const durationSeconds = await decodeAudioDuration(buffer);
        const sourceUrl = URL.createObjectURL(new Blob([buffer], { type: file.type || 'audio/mpeg' }));
        addAudioReference(filePath, sourceUrl, durationSeconds, nextInsertIndex);
        if (nextInsertIndex !== undefined) nextInsertIndex += 1;
        imported += 1;
      }
    }
    if (imported > 0) {
      setStatus(`Imported ${imported} dropped file(s)`);
    }
  }

  useEffect(() => {
    function isTypingTarget(target: EventTarget | null) {
      const element = target as HTMLElement | null;
      return Boolean(element?.closest('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]'));
    }

    function handleSpace(event: KeyboardEvent) {
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target)) {
        if (event.code === 'Backquote' || event.key === '~' || event.key === '`') {
          if (!pointerArea.current) return;
          event.preventDefault(); event.stopPropagation();
          if (!event.repeat) toggleArea.current(pointerArea.current);
          return;
        }
        if (event.key.toLowerCase() === 'v' && useEditorStore.getState().editorTab === 'midi') {
          event.preventDefault(); event.stopPropagation();
          if (!event.repeat) document.querySelector<HTMLButtonElement>('.velocity-toggle')?.click();
          return;
        }
      }
      if (event.key.toLowerCase() === 'm' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target)) {
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat) setMetronome(value => !value);
        return;
      }
      if ((event.code === 'Space' || event.key === ' ') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        if (target?.closest('textarea, select, [contenteditable="true"], input:not([type="checkbox"]):not([type="range"])')) return;
        event.preventDefault(); event.stopPropagation();
        if (event.repeat) return;
        if (handlePreviewShortcut()) return;
        if (isPlaying) stop(); else void play();
        return;
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        void newProject();
        return;
      }
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (!event.repeat) setFollowPlayhead((enabled) => !enabled);
        return;
      }
      if (['Home', 'End'].includes(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        const ticks = event.key === 'Home' ? 0 : projectEndTicks(useEditorStore.getState().project);
        useEditorStore.getState().setPlayheadTicks(ticks);
        horizontalViewport.reveal(ticks);
        return;
      }

      if (event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        if (event.repeat) return;
        if (isPlaying) {
          stop();
        } else {
          void play();
        }
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (project.selectedNoteIds.length > 0) {
          event.preventDefault();
          deleteNotes(project.selectedNoteIds);
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
      }
    }

    window.addEventListener('keydown', handleSpace, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleSpace, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [deleteNotes, isPlaying, play, project, projectFilePath, redo, stop, undo]);

  async function importMidi() {
    try {
      stop();
      const result = await window.midiTool.openMidi();
      if (!result) return;
      const parsed = parseMidi(new Uint8Array(result.bytes), result.filePath);
      if (project.tracks.length === 0 && project.audioReferences.length === 0) {
        setProject(parsed, `Imported ${parsed.tracks.length} MIDI track(s)`);
      } else {
        mergeMidiProject(parsed, undefined, `Imported ${parsed.tracks.length} MIDI track(s)`);
      }
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Could not import MIDI file.');
    }
  }

  async function importAudio() {
    try {
      const result = await window.midiTool.openAudio();
      if (!result) return;
      const bytes = new Uint8Array(result.bytes);
      const durationSeconds = await decodeAudioDuration(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      const blob = new Blob([bytes], { type: result.mimeType });
      const sourceUrl = URL.createObjectURL(blob);
      addAudioReference(result.filePath, sourceUrl, durationSeconds);
      setStatus('Audio reference added');
    } catch (audioError) {
      setError(audioError instanceof Error ? audioError.message : 'Could not import audio file.');
    }
  }

  async function exportMidi() {
    try {
      if (project.tracks.length === 0) {
        setError('Import a MIDI file before exporting.');
        return;
      }
      setStatus('Choose where to export MIDI...');
      const bytes = serializeMidi(project);
      const result = await window.midiTool.saveMidi({
        suggestedName: `${project.name || 'edited'}-edited.mid`,
        bytes: Array.from(bytes)
      });
      if (result) {
        setStatus(`Exported MIDI: ${result.filePath}`);
      } else {
        setStatus('MIDI export canceled');
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not export MIDI file.');
    }
  }

  function projectJson() {
    const projectToSave = {
      ...project,
      audioReferences: project.audioReferences.map((audio) => ({
        ...audio,
        sourceUrl: ''
      }))
    };

    return JSON.stringify(
      {
        version: 1,
        app: 'MIDI Tool',
        savedAt: new Date().toISOString(),
        project: projectToSave
      },
      null,
      2
    );
  }

  async function saveProject(saveAs = false) {
    try {
      const savedKey = projectContentKey(project);
      setStatus('Saving project...');
      const result = await window.midiTool.saveProject({
        suggestedName: `${project.name || 'project'}.miditool`,
        text: projectJson(),
        filePath: saveAs ? undefined : projectFilePath
      });
      if (result) {
        savedProjectKeyRef.current = savedKey;
        setProjectFilePath(result.filePath);
        setStatus(`Project saved: ${result.filePath}`);
        return true;
      } else {
        setStatus('Project save canceled');
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save project.');
    }
    return false;
  }

  async function canReplaceProject() {
    if (savedProjectKeyRef.current === projectContentKey(useEditorStore.getState().project)) return true;
    const choice = await window.midiTool.confirmProjectChange();
    if (choice === 'save') return saveProject();
    return choice === 'discard';
  }

  async function newProject() {
    if (projectChangePendingRef.current) return;
    projectChangePendingRef.current = true;
    try {
      if (!(await canReplaceProject())) return;
      stop();
      releaseProjectAudio(useEditorStore.getState().project);
      const empty = createEmptyProject();
      setProject(empty, 'New project');
      savedProjectKeyRef.current = projectContentKey(empty);
      setProjectFilePath(undefined);
      horizontalViewport.reveal(0);
      setTimelineScrollTop(0);
    } catch (newError) {
      setError(newError instanceof Error ? newError.message : 'Could not create a new project.');
    } finally {
      projectChangePendingRef.current = false;
    }
  }

  async function openProject(recentFilePath?: string) {
    if (projectChangePendingRef.current) return;
    projectChangePendingRef.current = true;
    try {
      const result = await window.midiTool.openProject(recentFilePath);
      if (!result) return;
      const parsed = JSON.parse(result.text);
      const loadedProject = parsed.project || parsed;
      if (!loadedProject || !Array.isArray(loadedProject.tracks) || !Array.isArray(loadedProject.audioReferences)) {
        throw new Error('Project file is not valid.');
      }
      if (!(await canReplaceProject())) return;

      stop();
      setProject(
        {
          ...loadedProject,
          name: loadedProject.name || fileNameFromPath(result.filePath).replace(/\.(miditool|json)$/i, ''),
          layerHeightZooms: loadedProject.layerHeightZooms || {},
          audioReferences: await Promise.all(loadedProject.audioReferences.map(async (audio: typeof project.audioReferences[number]) => {
            const filePath = audio.filePath && hasPathDirectory(audio.filePath)
              ? audio.filePath
              : audio.filePath
                ? projectSiblingPath(result.filePath, audio.filePath)
                : '';
            const audioFile = filePath ? await window.midiTool.readAudioFile(filePath) : null;
            const sourceUrl = audioFile
              ? URL.createObjectURL(new Blob([new Uint8Array(audioFile.bytes)], { type: audioFile.mimeType }))
              : '';
            return {
              ...audio,
              filePath,
              sourceUrl
            };
          }))
        },
        `Project opened: ${result.filePath}`
      );
      savedProjectKeyRef.current = projectContentKey(useEditorStore.getState().project);
      setProjectFilePath(result.filePath);
      horizontalViewport.reveal(0);
      setTimelineScrollTop(0);
      await window.midiTool.projectOpened(result.filePath);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : 'Could not open project.');
    } finally {
      projectChangePendingRef.current = false;
    }
  }

  async function restartApp() {
    try {
      setStatus('Restarting app...');
      await window.midiTool.restartApp();
      setStatus('App restarted');
    } catch (restartError) {
      setError(restartError instanceof Error ? restartError.message : 'Could not restart app.');
    }
  }

  useEffect(() => {
    return window.midiTool.onMenuAction((action, filePath) => {
      if (action === 'new-project') {
        void newProject();
      } else if (action === 'open-project' || action === 'open-recent-project') {
        void openProject(filePath);
      } else if (action === 'save-project') {
        void saveProject(false);
      } else if (action === 'save-project-as') {
        void saveProject(true);
      } else if (action === 'export-midi') {
        void exportMidi();
      } else if (action === 'restart-app') {
        void restartApp();
      }
    });
  }, [project, projectFilePath]);

  return (
    <main
      className={`app-shell layout-${expandedArea}`} data-expanded-area={expandedArea}
      style={{
        gridTemplateRows: expandedArea === 'editor'
          ? `70px 30px ${52 + (project.audioReferences[0] ? audioLayerProjectHeight(project, project.audioReferences[0]) : 0)}px 6px minmax(0, 1fr) 28px`
          : expandedArea === 'tracks' ? '70px 30px minmax(0, 1fr) 6px 42px 28px'
          : `70px 30px minmax(180px, ${workspaceHeight}px) 6px minmax(220px, 1fr) 28px`
      }}
    >
      <Toolbar>
        <div className="brand">
          <span className="brand-mark">M</span>
          <div>
            <strong>MIDI Tool</strong>
            <span>{project.name}</span>
          </div>
        </div>

        <div className="toolbar-group">
          <button onClick={importMidi} aria-label="Import MIDI" data-tooltip={"Import MIDI\nAdd MIDI tracks to the project"}>
            <FileMusic size={18} />
          </button>
          <button onClick={importAudio} aria-label="Import audio" data-tooltip={"Import audio\nAdd an MP3 or WAV reference track"}>
            <FileAudio size={18} />
          </button>
          <button onClick={exportMidi} aria-label="Export MIDI" data-tooltip={"Export MIDI\nCtrl + E"}>
            <Download size={18} />
          </button>
        </div>

        <div className="transport">
          <button className={`transport-play${isPlaying ? ' active' : ''}`} onClick={isPlaying ? stop : play} aria-label={isPlaying ? 'Pause' : 'Play'} data-tooltip={`${isPlaying ? 'Pause' : 'Play'}\nSpace`}>
            {isPlaying ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <label className="follow-toggle tool-toggle" data-tooltip={"Follow playhead\nF - Pan manually to turn off"}>
            <input
              type="checkbox" aria-label="Follow playhead"
              checked={followPlayhead}
              aria-keyshortcuts="F"
              onChange={(event) => setFollowPlayhead(event.target.checked)}
            />
            <ScanLine size={18} aria-hidden="true" />
          </label>
          <div className="meter" data-tooltip={"Project tempo (BPM)\nAnalyzer Track applies detected BPM"}>
            <strong>{project.tempoBpm}</strong>
            <span>bpm</span>
          </div>
          <div className="meter" data-tooltip={"Time signature\nBeats per bar / beat unit"}>
            <strong>{project.timeSignature.join(' / ')}</strong>
            <span>meter</span>
          </div>
          <label className="follow-toggle tool-toggle metronome-toggle" data-tooltip={"Metronome\nM · Tick/tok follows the project beat grid"}>
            <input type="checkbox" checked={metronome} aria-label="Metronome" aria-keyshortcuts="M" onChange={event => setMetronome(event.target.checked)} />
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 3h6l4 18H5L9 3Z" /><path d="m12 17 6-12M8 17h8M10 7h3" />
            </svg>
          </label>
          <VolumeKnob value={metronomeVolume} onChange={setMetronomeVolume} />
        </div>

        <div className="toolbar-group compact">
          <button onClick={undo} aria-label="Undo" data-tooltip={"Undo\nCtrl + Z"}>
            <RotateCcw size={17} />
          </button>
          <button onClick={redo} aria-label="Redo" data-tooltip={"Redo\nCtrl + Shift + Z / Ctrl + Y"}>
            <RotateCw size={17} />
          </button>
          <label className="grid-picker" data-tooltip={"Grid snap\nSet note editing resolution"}>
            <Grid2X2 size={16} aria-hidden="true" />
            <select aria-label="Grid snap" value={project.grid} onChange={(event) => setGrid(event.target.value as typeof project.grid)}>
              <option value="1/4">1/4</option>
              <option value="1/8">1/8</option>
              <option value="1/16">1/16</option>
              <option value="1/32">1/32</option>
            </select>
          </label>
          <button onClick={() => setZoom(nextZoom(project.zoom, -1))} aria-label="Zoom out" data-tooltip={"Zoom out\nAlt + wheel down over a timeline"}>
            <ZoomOut size={17} />
          </button>
          <button onClick={() => setZoom(nextZoom(project.zoom, 1))} aria-label="Zoom in" data-tooltip={"Zoom in\nAlt + wheel up over a timeline"}>
            <ZoomIn size={17} />
          </button>
          <button onClick={restartApp} aria-label="Restart app" data-tooltip={"Restart app\nReload the application"}>
            <Power size={17} />
          </button>
        </div>
      </Toolbar>

      <section className="statusbar">
        <span>{error || status}</span>
        <span>{project.tracks.length} MIDI tracks Â· {project.audioReferences.length} audio refs</span>
      </section>

      <section
        className="workspace"
        onPointerEnter={() => { pointerArea.current = 'tracks'; }}
        onPointerMove={() => { pointerArea.current = 'tracks'; }}
        onPointerLeave={() => { pointerArea.current = null; }}
        style={{
          ...trackRowStyle,
          gridTemplateColumns: `${sidePanelWidth}px 6px minmax(0, 1fr)`
        }}
      >
        <TrackList
          compactAudio={expandedArea === 'editor'} expanded={expandedArea === 'tracks'} onToggleExpand={() => toggleArea.current('tracks')}
          onAddAudio={importAudio}
          onDropFiles={importDroppedFiles}
          verticalScrollTop={timelineScrollTop}
          onVerticalScrollChange={setTimelineScrollTop}
        />
        <div
          className="resize-handle vertical"
          onPointerDown={(event) => {
            const startX = event.clientX;
            const startWidth = sidePanelWidth;
            const handleMove = (moveEvent: PointerEvent) => {
              setSidePanelWidth(Math.max(352, Math.min(640, startWidth + moveEvent.clientX - startX)));
            };
            const handleUp = () => {
              window.removeEventListener('pointermove', handleMove);
              window.removeEventListener('pointerup', handleUp);
            };
            window.addEventListener('pointermove', handleMove);
            window.addEventListener('pointerup', handleUp);
          }}
        />
        <Timeline
          compactAudio={expandedArea === 'editor'}
          horizontalViewport={horizontalViewport}
          verticalScrollTop={timelineScrollTop}
          onVerticalScrollChange={setTimelineScrollTop}
          onDropFiles={importDroppedFiles}
        />
      </section>

      <div
        className="resize-handle horizontal"
        onPointerDown={(event) => {
          if (expandedArea !== 'none') return;
          const startY = event.clientY;
          const startHeight = workspaceHeight;
          const handleMove = (moveEvent: PointerEvent) => {
            setWorkspaceHeight(Math.max(180, Math.min(window.innerHeight - 350, startHeight + moveEvent.clientY - startY)));
          };
          const handleUp = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleUp);
          };
          window.addEventListener('pointermove', handleMove);
          window.addEventListener('pointerup', handleUp);
        }}
      />

      <section
        className="editor-pane inspector-left"
        onPointerEnter={() => { pointerArea.current = 'editor'; }}
        onPointerMove={() => { pointerArea.current = 'editor'; }}
        onPointerLeave={() => { pointerArea.current = null; }}
        style={{ '--inspector-width': `${sidePanelWidth}px` } as CSSProperties}
      >
        <Inspector track={selectedTrack} audioActive={editorTab === 'audio'} />
        <div
          className="resize-handle vertical inspector-resizer"
          onPointerDown={(event) => {
            const startX = event.clientX;
            const startWidth = sidePanelWidth;
            const handleMove = (moveEvent: PointerEvent) => {
              setSidePanelWidth(Math.max(352, Math.min(640, startWidth + moveEvent.clientX - startX)));
            };
            const handleUp = () => {
              window.removeEventListener('pointermove', handleMove);
              window.removeEventListener('pointerup', handleUp);
            };
            window.addEventListener('pointermove', handleMove);
            window.addEventListener('pointerup', handleUp);
          }}
        />
        <div className="editor-surface">
          <div className="content-tabs" role="tablist" aria-label="Track content" onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const next = event.key === 'Home' ? 'midi' : event.key === 'End' ? 'audio' : editorTab === 'midi' ? 'audio' : 'midi';
            setEditorTab(next);
            document.getElementById(next === 'midi' ? 'midi-content-tab' : 'audio-anazyler-tab')?.focus();
          }}>
            <button id="midi-content-tab" role="tab" tabIndex={editorTab === 'midi' ? 0 : -1} aria-selected={editorTab === 'midi'} aria-controls="midi-content-panel" onClick={() => setEditorTab('midi')}>Midi Content</button>
            <button id="audio-anazyler-tab" role="tab" tabIndex={editorTab === 'audio' ? 0 : -1} aria-selected={editorTab === 'audio'} aria-controls="audio-anazyler-panel" onClick={() => setEditorTab('audio')}>Audio Anazyler</button>
            <button className="panel-expand-button editor-expand-button" type="button" aria-label={expandedArea === 'editor' ? 'Restore editor area' : 'Expand editor area'} title="Expand / restore editor (~)" onClick={() => toggleArea.current('editor')}>{expandedArea === 'editor' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
          </div>
          <div id="midi-content-panel" className="content-tab-panel" role="tabpanel" aria-labelledby="midi-content-tab" hidden={editorTab !== 'midi'}>
            {editorTab === 'midi' && <PianoRoll horizontalViewport={horizontalViewport} track={selectedTrack} />}
          </div>
          <div id="audio-anazyler-panel" className="content-tab-panel" role="tabpanel" aria-labelledby="audio-anazyler-tab" hidden={editorTab !== 'audio'}>
            {selectedAudio ? <AudioDetail key={`${selectedAudio.id}:${selectedAudio.sourceUrl}`} audio={selectedAudio} horizontalViewport={horizontalViewport} active={editorTab === 'audio'} projectPlaying={projectPlaying} />
              : <section className="empty-editor"><strong>Audio Anazyler</strong><span>Add an audio track, then double-click its header.</span></section>}
          </div>
        </div>
      </section>

      <footer className="footer-note">
        MP3/WAV references are for listening and alignment only. MIDI export contains edited note data.
        <Save size={14} />
      </footer>
    </main>
  );
}

