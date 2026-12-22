import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Filter, Pause, Play, RotateCcw } from 'lucide-react';
import type { AudioAnalysis, AudioReference, AudioSection } from '../types';
import type { HorizontalViewport } from '../lib/horizontalViewport';
import { useZoomWheel } from '../hooks/useZoomWheel';
import { useTimelineSeek } from '../hooks/useTimelineSeek';
import { useAudioPreview, type AudioData } from '../hooks/useAudioPreview';
import { SECTION_ANALYSIS_VERSION } from '../lib/sectionAnalysis';
import { TRACK_PIPELINE_VERSION } from '../lib/trackStructure';
import { MUSIC_TYPE_VERSION } from '../lib/musicType';
import { getEndCue } from '../lib/endCue';
import { BAND_COLORS, BAND_NAMES, THREE_BAND_COLORS } from '../lib/audioBands';
import { claimPlayback, setPreviewShortcut, stopPlayback } from '../lib/playbackFocus';
import { drawWaveform } from '../lib/waveform';
import { drawColoredWaveform, type WaveformColorMode } from '../lib/coloredWaveform';
import { useEditorStore } from '../store/editorStore';
import BeatGrid from './BeatGrid';
import { Ruler } from './Timeline';
import AudioScrollbar from './AudioScrollbar';
import { sectionBeatCount, isPhraseAligned, moveCueBoundary, shiftCueChain } from '../lib/cueEditing';
import VoiceActivityPlot from './VoiceActivityPlot';
import { useViewportWidth } from './SectionLabel';
import { maxProjectTicks, ticksPerBar, ticksToPixels, ticksToSeconds } from '../lib/music';

function time(seconds: number, digits = 3) {
  const scale = 10 ** digits;
  const value = Math.max(0, Math.round(seconds * scale));
  return `${Math.floor(value / (60 * scale))}:${((value % (60 * scale)) / scale).toFixed(digits).padStart(3 + digits, '0')}`;
}
const CUE_COLORS = ['#ff655f', '#f4d35e', '#4dc7ef', '#9ce34c', '#c48cff', '#ff9f45', '#46dbc0'];
const cueColor = (index: number) => CUE_COLORS[index % CUE_COLORS.length];
const BandWaveform = memo(function BandWaveform({ data, enabled, mode, zoom, start, verticalScale, viewport, offset, duration, color = '#37cf7d' }: {
  data: AudioData; enabled: boolean[]; mode: WaveformColorMode; zoom: number; start: number; verticalScale: number;
  viewport: HorizontalViewport; offset: number; duration: number;
  color?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current!;
    const lane = element.parentElement!;
    const draw = () => {
      const { width, height } = lane.getBoundingClientRect();
      if (width <= 0 || height <= 0 || duration <= 0) return;
      const project = useEditorStore.getState().project;
      const pixelsPerSecond = 72 * project.zoom * project.tempoBpm / 60;
      const from = (viewport.contentScrollLeft(width) / pixelsPerSecond - offset) / duration;
      const to = from + width / pixelsPerSecond / duration;
      if (data.bands) drawColoredWaveform(element, data.original, data.originalWaveform, data.bands, data.waveforms,
        width, Math.max(1, height - 1), from, to, enabled, mode, verticalScale);
      else drawWaveform(element, data.original, data.originalWaveform, width, Math.max(1, height - 1), from, to, color, true, verticalScale);
    };
    const unsubscribe = viewport.subscribePaint(draw);
    draw(); const observer = new ResizeObserver(draw); observer.observe(lane);
    return () => { observer.disconnect(); unsubscribe(); };
  }, [data, enabled, mode, zoom, start, verticalScale, viewport, offset, duration, color]);
  return <canvas ref={canvas} className="band-waveform" aria-hidden="true" />;
});
export default function AudioDetail({ audio, active = true, projectPlaying = false, horizontalViewport }: {
  audio: AudioReference; active?: boolean; projectPlaying?: boolean; horizontalViewport: HorizontalViewport;
}) {
  const isZoomWheel = useZoomWheel();
  useSyncExternalStore(horizontalViewport.subscribe, horizontalViewport.getSnapshot);
  const project = useEditorStore(state => state.project);
  const { zoom: projectZoom, timeSignature, tempoBpm: projectTempo, playheadTicks, ppq } = project;
  const gridOrigin = project.gridOriginTicks ?? 0;
  const [inspector, setInspector] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setInspector(document.getElementById('audio-inspector')); }, []);
  const applyAnalysis = useEditorStore(state => state.applyAudioAnalysis);
  const setPreviewPlaying = useEditorStore(state => state.setPreviewPlaying);
  const setAudioAnalyzer = useEditorStore(state => state.setAudioAnalyzer);
  const preview = useAudioPreview(audio.sourceUrl, analysis => { claimPlayback(() => {}); applyAnalysis(audio.id, analysis); }, timeSignature[0], timeSignature[1], seconds => {
    const state = useEditorStore.getState();
    state.setPlayheadTicks(audio.offsetTicks + seconds * state.project.tempoBpm * state.project.ppq / 60);
  }, { saved: audio.analyzerCache, analysis: audio.analysis, settings: audio.analyzerSettings,
    onVoice: voiceActivity => {
      const current = useEditorStore.getState().project.audioReferences.find(a=>a.id===audio.id);
      if(current?.sourceUrl===audio.sourceUrl && current.analysis) setAudioAnalyzer(audio.id,{analysis:{...current.analysis,voiceActivity,musicType:undefined}});
    },
    onCache: analyzerCache => setAudioAnalyzer(audio.id, analyzerCache ? { analyzerCache } : { analyzerCache: undefined, analysis: undefined }) });
  const [imageLowFocus, setImageLowFocus] = useState(audio.analyzerSettings?.imageLowFocus ?? true);
  const [analysisMode, setAnalysisMode] = useState<'signal' | 'image'>('signal');
  const [colorMode, setColorMode] = useState<WaveformColorMode>(audio.analyzerSettings?.colorMode ?? 'rgb');
  const { data, enabled, position, playing, progress } = preview;
  const voiceActivity = data?.activity ?? audio.analysis?.voiceActivity;
  const hasVoiceData = !!data?.vocal || !!voiceActivity;
  const voiceSource = data?.vocal ? 'stem' : 'activity';
  const hovered = useRef(false);
  const transportPlaying = playing || projectPlaying;
  useEffect(() => {
    if (!playing && data) preview.syncPosition(ticksToSeconds(playheadTicks - audio.offsetTicks, projectTempo, ppq));
  }, [playing, data, playheadTicks, audio.offsetTicks, projectTempo, ppq]);
  useEffect(() => { setPreviewPlaying(playing); return () => setPreviewPlaying(false); }, [playing, setPreviewPlaying]);
  useEffect(() => { if (!active) { hovered.current = false; setPreviewShortcut(); } }, [active]);
  const analysis = audio.analysis ?? data?.analysis;
  const currentAnalysis = analysis?.sectionVersion === SECTION_ANALYSIS_VERSION && analysis.trackPipelineVersion === TRACK_PIPELINE_VERSION;
  const [dragSections, setDragSections] = useState<AudioSection[]>();
  const [selectedCue, setSelectedCue] = useState<number>();
  const cueDrag = useRef<{pointerId: number; x: number; index: number; grid: AudioAnalysis; seconds: number; chain: boolean}>();
  const suppressCueClick = useRef(false);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.cue-tag-row, [data-cue-index]')) setSelectedCue(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelectedCue(undefined); cueDrag.current = undefined; setDragSections(undefined);
    };
    document.addEventListener('pointerdown', outside, true); window.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', escape, true); };
  }, []);

  const sections = dragSections ?? (currentAnalysis ? analysis.sections ?? [] : []);
  useEffect(() => { setDragSections(undefined); cueDrag.current = undefined; setSelectedCue(undefined); }, [audio.id, audio.sourceUrl]);
  useEffect(() => {
    const cancel = () => { cueDrag.current = undefined; setDragSections(undefined); };
    window.addEventListener('blur', cancel);
    return () => window.removeEventListener('blur', cancel);
  }, []);
  const [typingError, setTypingError] = useState('');
  useEffect(() => {
    setTypingError('');
    if (!currentAnalysis || analysis.musicType?.version === MUSIC_TYPE_VERSION && analysis.musicType.voiceSource === voiceSource || !data?.bands || !hasVoiceData || progress !== null) return;
    const worker = new Worker(new URL('../lib/sectionNaming.worker.ts', import.meta.url), { type: 'module' });
    let cancelled = false;
    worker.onerror = () => { if (!cancelled) setTypingError('Không xác định được Type. Bấm Thực thi để thử lại.'); worker.terminate(); };
    worker.onmessage = event => {
      if (cancelled) return;
      if (event.data.error) setTypingError('Không xác định được Type. Hãy bấm Thực thi để phân tích lại.');
      else {
        const current = useEditorStore.getState().project.audioReferences.find(a => a.id === audio.id);
        if (current?.sourceUrl === audio.sourceUrl && current.analysis === analysis) {
          const checked: AudioSection[] = event.data.sections;
          if (checked.length !== sections.length || checked.some((s, i) =>
            Math.abs(s.startSeconds - sections[i].startSeconds) > .001 || Math.abs(s.endSeconds - sections[i].endSeconds) > .001)) {
            setTypingError('Ranh giới section đã thay đổi. Bấm Thực thi trước khi xác định Type.'); worker.terminate(); return;
          }
          // Type validation never changes Cue geometry or performs manual naming.
          const validated = sections.map((s, i) => {
            const label = checked[i]?.label;
            const corrected = label === 'Build Up' || label === 'Chorus' ||
              ['Drop', 'Intro', 'Section', 'Verse'].includes(s.label) && label === 'Verse';
            return { ...s, label: corrected ? label : s.label,
              ...(corrected && s.naming && { naming: { ...s.naming, rule: label as NonNullable<AudioSection['naming']>['rule'] } }) };
          });
          setAudioAnalyzer(audio.id, { analysis: { ...analysis, sections: validated, musicType: event.data.musicType } });
        }
      }
      worker.terminate();
    };
    const channels = (buffer: AudioBuffer) => Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    worker.postMessage({ sections, grid: analysis, low: channels(data.bands[0]), mid: channels(data.bands[1]),
      treble: channels(data.bands[2]), vocal: data.vocal ? channels(data.vocal.buffer) : [], activity: data.vocal ? undefined : voiceActivity, rate: data.original.sampleRate });
    return () => { cancelled = true; worker.terminate(); };
  }, [audio.id, audio.sourceUrl, analysis, currentAnalysis, data?.bands, data?.vocal, voiceActivity, hasVoiceData, voiceSource, progress, setAudioAnalyzer]);
  const [naming, setNaming] = useState(false);
  const [namingError, setNamingError] = useState('');
  const namingWorker = useRef<Worker>();
  useEffect(() => {
    setNaming(false); setNamingError('');
    return () => { namingWorker.current?.terminate(); namingWorker.current = undefined; };
  }, [audio.sourceUrl, analysis, data?.vocal, voiceActivity]);
  function renameSections() {
    if (!analysis || !sections.length || !data?.bands || !hasVoiceData || naming) return;
    setNaming(true); setNamingError('');
    const worker = new Worker(new URL('../lib/sectionNaming.worker.ts', import.meta.url), { type: 'module' });
    namingWorker.current = worker;
    const finish = () => { worker.terminate(); namingWorker.current = undefined; setNaming(false); };
    worker.onerror = () => { setNamingError('Không đặt tên được section. Hãy thử lại.'); finish(); };
    worker.onmessage = event => {
      if (event.data.error) setNamingError('Không đặt tên được section. Hãy phân tích lại rồi thử đặt tên.');
      else useEditorStore.getState().nameAudioSections(audio.id, event.data.sections, sections);
      finish();
    };
    const channels = (buffer: AudioBuffer) => Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    worker.postMessage({ sections, grid: analysis, low: channels(data.bands[0]), mid: channels(data.bands[1]),
      vocal: data.vocal ? channels(data.vocal.buffer) : [], activity: data.vocal ? undefined : voiceActivity,
      treble: channels(data.bands[2]), rate: data.original.sampleRate });
  }
  const endCue = analysis ? getEndCue(sections, analysis) : undefined;
  const cuePoints = endCue && !sections.some(section => Math.abs(section.startSeconds - endCue.startSeconds) < .001) ? [...sections, endCue] : sections;
  const cueIndex = sections.findIndex(section => position >= section.startSeconds - .001 && position < section.endSeconds);
  function cue(section: AudioSection, audition = false) {
    stopPlayback();
    preview.seek(section.startSeconds);
    horizontalViewport.reveal(audio.offsetTicks + section.startSeconds * projectTempo * ppq / 60);
    if (audition) void preview.play(section.startSeconds);
  }
  function selectCue(index: number, section: AudioSection) {
    setSelectedCue(index); cue(section);
    document.querySelector(`[data-cue-index="${index}"]`)?.scrollIntoView({block:'nearest', inline:'nearest'});
  }
  function beginCueDrag(event: React.PointerEvent<HTMLButtonElement>, index: number) {
    event.stopPropagation();
    if ((event.button !== 0 && event.button !== 2) || !analysis || naming || progress !== null) return;
    event.preventDefault(); stopPlayback(); setSelectedCue(index); suppressCueClick.current = false;
    cueDrag.current = {pointerId:event.pointerId, x:event.clientX, index, grid:analysis,
      seconds:cuePoints[index].startSeconds, chain:event.button === 2};
  }
  function dragCue(event: PointerEvent) {
    const drag = cueDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation(); event.preventDefault();
    const beat = 60 / drag.grid.bpm * 4 / (drag.grid.beatUnit ?? 4);
    const original = drag.grid.sections?.[drag.index]?.startSeconds ?? endCue?.startSeconds;
    if (original === undefined) return;
    const seconds = original + Math.round((event.clientX-drag.x) / pixelsPerSecond / beat) * beat;
    const next = (drag.chain ? shiftCueChain : moveCueBoundary)(drag.grid, drag.index, seconds);
    if (next) { drag.seconds = seconds; setDragSections(next); suppressCueClick.current = true; }
    else if (Math.abs(seconds-original)<1e-7) { drag.seconds=original; setDragSections(undefined); }
  }
  function finishCueDrag(event: PointerEvent, cancel = false) {
    const drag = cueDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation(); cueDrag.current = undefined; setDragSections(undefined);
    if (!cancel) {
      const current = useEditorStore.getState().project.audioReferences.find(a => a.id === audio.id)?.analysis;
      if (current === drag.grid) useEditorStore.getState().moveAudioCue(audio.id, drag.index, drag.seconds, drag.chain);
    }
  }
  useEffect(() => {
    const move = (event: PointerEvent) => dragCue(event);
    const up = (event: PointerEvent) => finishCueDrag(event);
    const cancel = (event: PointerEvent) => finishCueDrag(event, true);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); };
  });
  const duration = data?.original.duration ?? audio.durationSeconds;
  const all = enabled.every(Boolean);
  const fullCheck = useRef<HTMLInputElement>(null);
  const [verticalScale, setVerticalScale] = useState(audio.analyzerSettings?.verticalScale ?? .4);
  useEffect(() => {
    setAudioAnalyzer(audio.id, { analyzerSettings: { enabled, imageLowFocus, listenFull: preview.listenFull, volume: preview.volume, colorMode, verticalScale } });
  }, [audio.id, enabled, imageLowFocus, preview.listenFull, preview.volume, colorMode, verticalScale, setAudioAnalyzer]);
  const timelineRef = useRef<HTMLDivElement>(null);
  const timelineWidth = useViewportWidth(timelineRef);
  const pixelsPerSecond = 72 * projectZoom * projectTempo / 60;
  const from = horizontalViewport.contentScrollLeft(timelineWidth) / pixelsPerSecond;
  const offset = ticksToSeconds(audio.offsetTicks, projectTempo, ppq);
  const zoom = duration * pixelsPerSecond / Math.max(1, timelineWidth);
  const start = duration > 0 ? (from - offset) / duration : 0;
  const grid = { bpm: projectTempo, downbeatSeconds: ticksToSeconds(gridOrigin, projectTempo, ppq), beatsPerBar: timeSignature[0], beatUnit: timeSignature[1] };
  const primary = horizontalViewport.primaryElement();
  const extent = primary?.scrollWidth ?? timelineWidth;
  const scrollZoom = Math.max(1, extent / Math.max(1, timelineWidth));
  const [gutter, setGutter] = useState(0);
  useLayoutEffect(() => {
    if (!primary || !active) return;
    const measure = () => setGutter(primary.offsetWidth - primary.clientWidth);
    measure(); const observer = new ResizeObserver(measure); observer.observe(primary);
    return () => observer.disconnect();
  }, [primary, active]);
  const contentWidth = ticksToPixels(maxProjectTicks(project) + ticksPerBar(project), projectZoom, ppq);
  function seekGlobal(clientX: number) {
    const element = timelineRef.current;
    if (!element) return;
    const seconds = (horizontalViewport.contentScrollLeft(element.clientWidth) + clientX - element.getBoundingClientRect().left) / pixelsPerSecond;
    if (playing) preview.seek(seconds - offset);
    else useEditorStore.getState().setPlayheadTicks(Math.max(0, seconds * projectTempo * ppq / 60));
  }
  const startSeek = useTimelineSeek(seekGlobal);
  const dragRef = useRef<{ pointerId: number; x: number }>();
  const [panning, setPanning] = useState(false);
  function correctGrid(patch: Partial<AudioAnalysis>) {
    preview.cancelFilter();
    claimPlayback(preview.pause); preview.pause();
    const next: AudioAnalysis = { version: 1, bpm: projectTempo, beatOffsetSeconds: 0, downbeatSeconds: 0,
      confidence: 0, downbeatConfidence: 0, variableTempo: false, beatsPerBar: timeSignature[0], beatUnit: timeSignature[1], ...analysis, ...patch, manual: true, manualCues: undefined,
      sections: undefined, sectionVersion: undefined, phraseOriginSeconds: undefined, musicType: undefined };
    next.beatOffsetSeconds = next.downbeatSeconds % (60 / next.bpm * 4 / (next.beatUnit ?? 4));
    applyAnalysis(audio.id, next);
  }
  function endPan() {
    const drag = dragRef.current;
    dragRef.current = undefined; setPanning(false);
    if (drag && timelineRef.current?.hasPointerCapture(drag.pointerId)) timelineRef.current.releasePointerCapture(drag.pointerId);
  }
  useEffect(() => {
    const element = timelineRef.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault(); event.stopPropagation();
      const width = element.clientWidth;
      if (!width) return;
      const amount = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!amount) return;
      if (event.ctrlKey && event.target instanceof Element && event.target.closest('.audio-band-lanes')) {
        setVerticalScale(value => Math.max(.1, Math.min(8, value * (amount < 0 ? 1.12 : 1 / 1.12)))); return;
      }
      if (!isZoomWheel(event)) {
        const pixels = amount * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1);
        horizontalViewport.panTo(horizontalViewport.getSnapshot() + pixels);
      } else horizontalViewport.zoomAt(element, event.clientX, amount < 0 ? 1 : -1);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('blur', endPan);
    const release = (event: PointerEvent) => { if (dragRef.current?.pointerId === event.pointerId) endPan(); };
    window.addEventListener('pointerup', release); window.addEventListener('pointercancel', release);
    return () => {
      element.removeEventListener('wheel', wheel); window.removeEventListener('blur', endPan);
      window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release);
    };
  }, [horizontalViewport, isZoomWheel]);
  const toggleRef = useRef(() => {});
  toggleRef.current = () => {
    if (!active || !data || progress !== null || preview.restoreProgress !== null) return;
    if (projectPlaying) stopPlayback(); else if (playing) preview.pause(); else void preview.play();
  };
  useEffect(() => {
    const leave = () => { hovered.current = false; setPreviewShortcut(); };
    window.addEventListener('blur', leave);
    return () => { leave(); window.removeEventListener('blur', leave); };
  }, []);
  useEffect(() => { if (fullCheck.current) fullCheck.current.indeterminate = !all && enabled.some(Boolean); }, [enabled, all, data]);
  return <section className="audio-detail" aria-label="Audio Anazyler" data-audio-id={audio.id}
    data-analysis-method={analysis?.imageAnalysis ? 'image' : 'signal'} data-position={position} data-zoom={zoom} data-start={start} data-vertical-scale={verticalScale}
    onPointerEnter={() => { hovered.current = true; setPreviewShortcut(() => toggleRef.current()); }}
    onPointerLeave={() => { hovered.current = false; setPreviewShortcut(); }}
    onPointerMove={() => { if (!hovered.current) { hovered.current = true; setPreviewShortcut(() => toggleRef.current()); } }}
    onKeyDown={event => {
      if (event.ctrlKey || event.metaKey) return;
      event.stopPropagation();
      if ((event.key === 'Home' || event.key === 'End') && (event.target as HTMLElement).tagName !== 'INPUT') {
        event.preventDefault(); preview.seek(event.key === 'Home' ? 0 : duration);
      }
    }}>
    <div className="audio-info-toolbar">
      <button title={transportPlaying ? 'Pause preview' : 'Play preview'} aria-label={transportPlaying ? 'Pause preview' : 'Play preview'} disabled={!data || progress !== null || preview.restoreProgress !== null} onClick={() => toggleRef.current()}>{transportPlaying ? <Pause size={16} /> : <Play size={16} />}</button>
      <button title="Return preview to start" aria-label="Return preview to start" disabled={!data} onClick={() => preview.seek(0)}><RotateCcw size={15} /></button>
      <output className="audio-preview-time">{time(position)} / {time(duration)}</output>
      {(data?.bands || analysis) && <div className="audio-grid-controls">
        <label>BPM <input key={analysis?.bpm ?? projectTempo} aria-label="Analyzed BPM" type="number" min="30" max="300" step="0.01" defaultValue={analysis?.bpm ?? projectTempo} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={event => { const bpm = Number(event.target.value); if (bpm >= 30 && bpm <= 300 && bpm !== analysis?.bpm) correctGrid({ bpm }); }} /></label>
        <button disabled={!data || progress !== null} title="Use the preview cursor as bar 1, beat 1" onClick={() => correctGrid({ downbeatSeconds: position })}>Set 1.1</button>
      </div>}
      <div className="analyzer-tool-group" role="group" aria-label="Step Work Flow">
      <select className="analyzer-method-select" aria-label="Analysis method" value={analysisMode} disabled={progress !== null || preview.restoreProgress !== null || preview.detectingVoice || naming} onChange={event => setAnalysisMode(event.target.value as 'signal' | 'image')}>
        <option value="signal">1A · Bằng tín hiệu</option>
        <option value="image">1B · Bằng ảnh</option>
      </select>
      <button aria-label="Analyzer Track" disabled={!data || progress !== null || preview.detectingVoice || preview.restoreProgress !== null || naming} onClick={() => { claimPlayback(preview.pause); preview.filter(analysisMode, imageLowFocus); }} title="Thực thi phương án Analyzer đang chọn; chạy lại sẽ tính lại Cue. Undo để quay lại."><Filter size={15} />{preview.restoreProgress !== null ? `Khôi phục ${preview.restoreProgress}%` : progress !== null ? `Đang phân tích ${progress}%` : 'Thực thi'}</button>
      {analysisMode === 'image' && <>
        <label className="image-low-focus" title="Chỉ lọc thêm Low khoảng 40–160 Hz cho ảnh thử nghiệm, không đổi âm thanh hoặc waveform Low chính"><input aria-label="Focus Low for image analysis" type="checkbox" checked={imageLowFocus} disabled={progress !== null} onChange={event => setImageLowFocus(event.target.checked)} />Low 40–160 Hz</label>
        <span className="analysis-method-tag" title="Thử nghiệm đọc pixel ảnh 3 Band để tính BPM/grid; chưa thay toàn bộ phân loại section bằng ảnh.">Ảnh · thử nghiệm</span>
      </>}
      {progress !== null && <button onClick={preview.cancelFilter}>Cancel</button>}
      {preview.vocalProgress !== null && <><span role="status">Vocal · {preview.vocalStage} {preview.vocalProgress}%</span><button onClick={preview.cancelVocal}>Cancel Vocal</button></>}
      <button aria-label="Name Section" disabled={naming || !analysis?.musicType || analysis.musicType.voiceSource !== voiceSource || !hasVoiceData || !sections.length || progress !== null || preview.restoreProgress !== null || preview.detectingVoice}
        title="Bước 2: đặt tên section từ phổ âm thanh và mức hiện diện giọng hát."
        onClick={renameSections}>{naming ? 'Đang đặt tên…' : '2 · Name Section'}</button>
      {data?.bands && !data.vocal && preview.vocalProgress === null && <button aria-label="Separate Vocal" disabled={progress !== null || preview.detectingVoice} onClick={() => void preview.separateVocal()}>3 · Tách Vocal / Solo</button>}
      {data?.vocal && <button aria-label="Solo Vocal" aria-pressed={preview.vocalSolo} onClick={preview.toggleVocalSolo}>{preview.vocalSolo ? 'Vocal Solo ✓' : 'Solo Vocal'}</button>}
      {preview.detectingVoice&&<><span role="status">Đang nhận biết giọng hát nhanh…</span><button onClick={preview.cancelVoice}>Hủy nhận biết giọng</button></>}
      </div>
      <div className="analyzer-tool-group" role="group" aria-label="Waveform and listening">
      {data?.bands && <div className="audio-band-options">
        <label><input ref={fullCheck} tabIndex={-1} type="checkbox" checked={all} onChange={event => preview.setEnabled([event.target.checked, event.target.checked, event.target.checked])} />Play full</label>
        {BAND_NAMES.map((name, i) => <label key={name} style={{ color: (colorMode === 'rgb' ? BAND_COLORS : THREE_BAND_COLORS)[i] }}><input tabIndex={-1} type="checkbox" checked={enabled[i]} style={{ accentColor: (colorMode === 'rgb' ? BAND_COLORS : THREE_BAND_COLORS)[i] }} onChange={event => preview.setEnabled(enabled.map((value, index) => index === i ? event.target.checked : value))} />{name}</label>)}
      </div>}
      {data?.bands && <div className="waveform-mode" role="group" aria-label="Waveform color mode"><button aria-pressed={colorMode === 'rgb'} onClick={() => setColorMode('rgb')}>RGB</button><button aria-pressed={colorMode === '3band'} onClick={() => setColorMode('3band')}>3 Band</button></div>}      {data?.bands && <label className="listen-full-toggle" title="Nghe bản mix đầy đủ, độc lập với các lớp màu đang bật"><input aria-label="Listen full audio" type="checkbox" checked={preview.listenFull} onChange={event => preview.setListenFull(event.target.checked)} />Nghe Full</label>}
      </div>
      <label className="audio-preview-volume">Vol<input aria-label="Preview volume" type="range" min="0" max="1" step="0.01" value={preview.volume} onChange={event => preview.setVolume(Number(event.target.value))} /></label>

    </div>
    {inspector && createPortal(<>
      <div className="audio-track-heading">
        <strong title={audio.name}>{audio.name}</strong>
        {currentAnalysis && <span className={`audio-type-tag ${analysis.musicType?.type ?? 'pending'}`} data-testid="music-type" tabIndex={0}>
          {analysis.musicType ? ({track:'Track',song:'Song',hybrid:'Hybrid'}[analysis.musicType.type]) : 'Type…'}
          <span className="audio-type-tooltip" role="tooltip">{analysis.musicType ? `${analysis.musicType.voiceSource === 'activity' ? 'Ước lượng nhanh' : 'Phân tích stem'} · Vocal ${Math.round(analysis.musicType.vocalCoverage * 100)}% · Drum kick ${Math.round(analysis.musicType.kickCoverage * 100)}% — ${analysis.musicType.reason}` : 'Đang xác định Type'}</span>
        </span>}
        {analysis?.musicType && <small>Kick {Math.round(analysis.musicType.kickCoverage * 100)}%</small>}
      </div>
      {typingError && <div className="audio-info-error" role="alert">{typingError}</div>}
      {preview.voiceError&&<div className="audio-info-error" role="alert">{preview.voiceError}</div>}
      {data?.bands&&!voiceActivity&&!preview.detectingVoice&&<button onClick={()=>void preview.detectVoice()}>Nhận biết giọng nhanh / thử lại</button>}
      {currentAnalysis && <div className="audio-section-controls">
        <datalist id={`section-names-${audio.id}`}>
          {[...(analysis.musicType?.sectionNames ?? []), 'Offset', 'End', 'Unknown', 'Section'].map(label => <option key={label} value={label} />)}
        </datalist>
        <strong>Section Cues · {sections.length}</strong>
        {(analysis.variableTempo || (!analysis.manual && analysis.downbeatConfidence < .25)) && <p className="cue-warning">BPM hoặc nhịp đầu có độ tin cậy thấp; cần kiểm tra grid.</p>}
        {!sections.length && <p>Chưa có Cue: bài quá ngắn hoặc tín hiệu sau nhịp đầu chưa đủ để chia section.</p>}
        {endCue && !sections.some(s => s.endCue) && <div className="audio-section-actions" title={endCue.reason}>
          <button aria-label="Cue End" disabled={progress !== null || preview.restoreProgress !== null || !data} onClick={() => selectCue(sections.length, endCue)}>Cue End</button>
          <span>{time(endCue.startSeconds, 2)}</span>
          <button aria-label="Move End earlier" title="−1 beat" disabled={progress !== null || naming || !sections.length || endCue.startSeconds - 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4) <= sections.at(-1)!.startSeconds} onClick={() => useEditorStore.getState().moveAudioCue(audio.id, sections.length, endCue.startSeconds - 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4))}>←</button>
          <button aria-label="Move End later" title="+1 beat" disabled={progress !== null || naming || !sections.length || endCue.startSeconds + 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4) >= sections.at(-1)!.endSeconds} onClick={() => useEditorStore.getState().moveAudioCue(audio.id, sections.length, endCue.startSeconds + 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4))}>→</button>
        </div>}
        <div className="audio-section-list">
          {sections.map((section, index) => {
            const beats = sectionBeatCount(section, analysis);
            const aligned = isPhraseAligned(beats);
            const beat = 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4);
            const move = (seconds: number) => useEditorStore.getState().moveAudioCue(audio.id, index, seconds);
            const blocked = progress !== null || naming || preview.restoreProgress !== null;
            return <div className={`audio-section-item${index === selectedCue ? ' selected' : ''}${index === cueIndex ? ' current' : ''}${!section.endCue && !aligned ? ' off-phrase' : ''}`} key={index} data-cue-index={index} onPointerDown={() => setSelectedCue(index)}>
              <div className="audio-section-actions">
                <button aria-label={`Cue ${index + 1}`} disabled={blocked || !data} onClick={() => selectCue(index, section)}>{section.endCue ? 'End' : `Cue ${index + 1}`}</button>
                <input aria-label={`Section ${index + 1} name`} list={`section-names-${audio.id}`} disabled={blocked} key={section.label} defaultValue={section.label} maxLength={48} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={event => {
                  const label = event.currentTarget.value.trim() || 'Section';
                  if (label !== section.label) useEditorStore.getState().renameAudioSection(audio.id, index, label);
                }} />

                <time>{time(section.startSeconds, 2)}</time>
                <button aria-label={`Move Cue ${index + 1} earlier`} title="−1 beat" disabled={blocked || section.startSeconds - beat < Math.max(0, sections[index - 1]?.startSeconds ?? 0) + (index ? beat * .01 : 0)} onClick={() => move(section.startSeconds - beat)}>←</button>
                <button aria-label={`Move Cue ${index + 1} later`} title="+1 beat" disabled={blocked || section.startSeconds + beat >= section.endSeconds - beat * .01} onClick={() => move(section.startSeconds + beat)}>→</button>
                {!section.endCue && <label className={`cue-beats ${aligned ? 'aligned' : 'irregular'}`} title={aligned ? 'Đủ bội số 32 beat' : 'Độ dài lệch mốc 32 beat'}>
                  <input aria-label={`Section ${index + 1} beats`} type="number" min="1" step="1" key={beats} defaultValue={Number(beats.toFixed(2))} disabled={blocked} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={event => {
                    const value = Number(event.currentTarget.value);
                    if (Number.isFinite(value) && value > 0) useEditorStore.getState().moveAudioCue(audio.id, index + 1, section.startSeconds + value * beat);
                    event.currentTarget.value = String(Number(sectionBeatCount(useEditorStore.getState().project.audioReferences.find(a => a.id === audio.id)!.analysis!.sections![index], analysis).toFixed(2)));
                  }} />beat
                </label>}
              </div>
            </div>;
          })}
        </div>
      </div>}
      {analysis && !currentAnalysis && <p className="audio-section-pending">Bấm Thực thi để tính section và Drop theo grid hiện tại.</p>}
      {preview.error && <div className="audio-info-error" role="alert">{preview.error}</div>}
      {preview.vocalError && <div className="audio-info-error" role="alert">Vocal: {preview.vocalError}</div>}
      {namingError && <div className="audio-info-error" role="alert">Đặt tên section: {namingError}</div>}
    </>, inspector)}
    <div className="audio-detail-body" style={{ paddingRight: gutter }}>
      <div ref={timelineRef} className={`audio-preview-timeline${panning ? ' panning' : ''}`} tabIndex={0} aria-label="Audio preview timeline"
        onContextMenu={event => event.preventDefault()}
        title="Wheel: horizontal scroll · Alt + wheel: zoom · Ctrl + wheel over waveform: vertical scale · Shift + wheel / middle mouse drag: pan"
        onAuxClick={event => { if (event.button === 1) event.preventDefault(); }}
        onPointerMove={event => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          if (!(event.buttons & 4)) { endPan(); return; }
          event.preventDefault(); horizontalViewport.panTo(horizontalViewport.getSnapshot() - (event.clientX - drag.x)); drag.x = event.clientX;
        }}
        onPointerUp={event => { if (dragRef.current?.pointerId === event.pointerId) endPan(); }}
        onPointerCancel={endPan} onLostPointerCapture={endPan}
        onPointerDown={event => {
          if (event.button === 1) {
            event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
            dragRef.current = { pointerId: event.pointerId, x: event.clientX };
            event.currentTarget.setPointerCapture(event.pointerId); setPanning(true); return;
          }
          if (event.button !== 0 || !data || (event.target as HTMLElement).tagName === 'INPUT') return;
          event.currentTarget.focus(); startSeek(event);
        }}>
        <div className="audio-time-ruler"><div style={{ transform: `translateX(${-horizontalViewport.contentScrollLeft(timelineWidth)}px)` }}><Ruler project={project} width={contentWidth} onSeek={seekGlobal} viewport={horizontalViewport} viewportWidth={timelineWidth} /></div><div className="audio-preview-playhead ruler-playhead" onPointerDown={startSeek} style={{ left: `${(ticksToSeconds(playheadTicks, projectTempo, ppq) - from) * pixelsPerSecond}px` }} /></div>
        <div className="audio-band-lanes">
          {data && <div className="audio-band-lane"><span className="audio-band-caption">{data.bands ? colorMode === 'rgb' ? 'RGB · Low / Mid / Treble' : '3 Band · Low / Mid / Treble' : 'Full audio'}</span><BandWaveform data={data} enabled={enabled} mode={colorMode} zoom={zoom} start={start} verticalScale={verticalScale} viewport={horizontalViewport} offset={offset} duration={duration} /><BeatGrid analysis={grid} from={from} to={from + timelineWidth / pixelsPerSecond} width={timelineWidth || 1000} /></div>}
          {data?.bands && <div className="audio-band-lane vocal-waveform-lane" aria-label="Separated Vocal waveform" data-ready={!!data.vocal}>
            <span className="audio-band-caption">{data.vocal?'Vocal · AI':'Giọng hát · ước lượng nhanh'} {preview.vocalSolo ? '· SOLO' : ''}</span>
            {data.vocal ? <BandWaveform data={{ original: data.vocal.buffer, originalWaveform: data.vocal.waveform, waveforms: [data.vocal.waveform] }} enabled={[true]} mode="rgb" color="#d6a0ff" zoom={zoom} start={start} verticalScale={verticalScale} viewport={horizontalViewport} offset={offset} duration={duration} /> :
              voiceActivity ? <VoiceActivityPlot activity={voiceActivity} from={from-offset} pixelsPerSecond={pixelsPerSecond} viewport={horizontalViewport}/> : <span className="vocal-placeholder">{preview.detectingVoice?'Đang nhận biết giọng hát…':preview.vocalProgress !== null ? `${preview.vocalStage} · ${preview.vocalProgress}%` : 'Bước 1: nhận biết giọng nhanh. Bước 3: tách stem khi cần Solo.'}</span>}
            <BeatGrid analysis={grid} from={from} to={from + timelineWidth / pixelsPerSecond} width={timelineWidth || 1000} />
          </div>}
          {sections.length > 0 && <div className="audio-cue-markers" aria-label="Waveform Cue flags">
            {cuePoints.map((section, index) => {
              const left = (offset + section.startSeconds - from) * pixelsPerSecond;
              if (left < 0 || left > timelineWidth) return null;
              const next = cuePoints[index + 1];
              const available = Math.min(timelineWidth - left, next ? (next.startSeconds - section.startSeconds) * pixelsPerSecond - 3 : 150);
              return <div key={index} className={`audio-cue-flag ${section.boundaryKind ?? 'tentative'}${index === selectedCue ? ' selected' : ''}${index === cueIndex ? ' current' : ''}`} style={{ left, color: cueColor(index) }} data-seconds={section.startSeconds} data-low-anchor={section.lowAnchor || undefined}>
                <div className="cue-tag-row">
                <button aria-label={`Waveform Cue ${index + 1}`} title={`Cue ${index + 1} · ${section.label} · ${time(section.startSeconds)} · ${section.reason}`} disabled={progress !== null || !data || preview.restoreProgress !== null} style={{ maxWidth: Math.max(20, available), backgroundColor: cueColor(index) }} onContextMenu={event => event.preventDefault()} onPointerDown={event => beginCueDrag(event, index)} onClick={() => { if (suppressCueClick.current) { suppressCueClick.current = false; return; } selectCue(index, section); }}><span>{endCue && Math.abs(section.startSeconds - endCue.startSeconds) < .001 ? 'END' : `${index + 1}${section.lowAnchor ? ' ✓' : ''}`}</span>{available > 65 && <span>{section.label}</span>}</button>
                {index === selectedCue && <div className="waveform-cue-edit" onPointerDown={event => event.stopPropagation()}>
                  {!section.endCue && index < sections.length && <div className="waveform-beat-arrows">
                    {[1, -1].map(delta => {
                      const target = section.endSeconds + delta * 60 / analysis!.bpm * 4 / (analysis!.beatUnit ?? 4);
                      return <button key={delta} aria-label={`Waveform Section ${index + 1} ${delta > 0 ? 'increase' : 'decrease'} beats`} title={delta > 0 ? 'Tăng độ dài section 1 beat' : 'Giảm độ dài section 1 beat'} disabled={naming || progress !== null || !moveCueBoundary(analysis!, index + 1, target)} onClick={() => useEditorStore.getState().moveAudioCue(audio.id, index + 1, target)}>{delta > 0 ? '▲' : '▼'}</button>;
                    })}
                  </div>}
                  <span>{section.endCue || index >= sections.length ? 'End' : `${Number(sectionBeatCount(section, analysis!).toFixed(1))} beat`}</span>
                </div>}
                </div>
                <span className="audio-cue-arrow" />
                <span className="audio-cue-line" />
              </div>;
            })}
          </div>}
          <div className="audio-preview-playhead" style={{ left: `${(ticksToSeconds(playheadTicks, projectTempo, ppq) - from) * pixelsPerSecond}px` }} />
        </div>
        {sections.length > 0 && <div className="audio-section-ruler" aria-label="Section Cue markers" onPointerDown={event => event.stopPropagation()}>
          {sections.map((section, index) => {
            const left = (offset + section.startSeconds - from) * pixelsPerSecond;
            const right = (offset + section.endSeconds - from) * pixelsPerSecond;
            if (right < 0 || left > timelineWidth) return null;
            return <button key={section.startSeconds} className={index === cueIndex ? 'current' : ''} disabled={progress !== null || !data || preview.restoreProgress !== null} style={{ left: Math.max(0, left), width: Math.max(2, right - Math.max(0, left)), backgroundColor: cueColor(index), color: '#10191e' }} title={`Cue ${index + 1}: ${section.group} · ${section.label} (suggested) · ${time(section.startSeconds)} · ${section.reason}`} onClick={() => selectCue(index, section)}>{index + 1} · {section.group} · {section.label}</button>;
          })}
        </div>}
        <AudioScrollbar zoom={scrollZoom} start={horizontalViewport.getSnapshot() / Math.max(1, extent)} position={(playheadTicks / ppq * 72 * projectZoom + (primary ? horizontalViewport.getSnapshot() - horizontalViewport.contentScrollLeft(primary.clientWidth) : 0)) / Math.max(1, extent)} onPan={value => horizontalViewport.panTo(value * extent)} />
      </div>
    </div>
  </section>;
}

