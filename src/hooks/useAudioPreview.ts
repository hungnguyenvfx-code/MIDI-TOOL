import { useEffect, useRef, useState } from 'react';
import { loadAudioData } from '../lib/audioData';
import type { WaveformData } from '../lib/waveform';
import { claimPlayback } from '../lib/playbackFocus';
import type { AudioAnalysis, AnalyzerCache, AudioReference, VoiceActivity } from '../types';
import { encodeVocalInput, decodeVocal, type VocalAudio } from '../lib/vocalAudio';

export interface AudioData { original: AudioBuffer; originalWaveform: WaveformData; waveforms: WaveformData[]; bands?: AudioBuffer[]; analysis?: AudioAnalysis; sourceHash?: string; vocal?: VocalAudio; activity?: VoiceActivity }
// Bound memory to one inspected file, including when switching editor panels.
let cache: { url: string; data: AudioData } | undefined;

export function useAudioPreview(url: string, onAnalyzed?: (analysis: AudioAnalysis) => void, beatsPerBar = 4, beatUnit = 4,
  onPreviewPosition?: (seconds: number) => void,
  persistence?: { saved?: AnalyzerCache; analysis?: AudioAnalysis; settings?: AudioReference['analyzerSettings']; onVoice?: (activity: VoiceActivity) => void; onCache: (cache?: AnalyzerCache) => void }) {
  const persistenceRef = useRef(persistence); persistenceRef.current = persistence;
  const analyzedRef = useRef(onAnalyzed); analyzedRef.current = onAnalyzed;
  const positionRef = useRef(onPreviewPosition); positionRef.current = onPreviewPosition;
  const [data, setData] = useState<AudioData>();
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [restoreProgress, setRestoreProgress] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [enabled, setEnabled] = useState(persistence?.settings?.enabled ?? [true, true, true]);
  const [listenFull, setListenFull] = useState(persistence?.settings?.listenFull ?? true);
  const [volume, setVolume] = useState(persistence?.settings?.volume ?? 0.8);
  const [vocalProgress, setVocalProgress] = useState<number | null>(null);
  const [vocalStage, setVocalStage] = useState('');
  const [vocalError, setVocalError] = useState('');
  const [vocalSolo, setVocalSolo] = useState(false);
  const [detectingVoice, setDetectingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const voiceJob = useRef<AbortController>();
  function cancelVoice() { if(!voiceJob.current)return;voiceJob.current.abort(); voiceJob.current = undefined; setDetectingVoice(false); void window.midiTool?.cancelVoice?.().catch(() => undefined); }
  async function detectVoice(source = dataRef.current) {
    if (!source?.sourceHash || voiceJob.current) return;
    if (source.activity) { persistenceRef.current?.onVoice?.(source.activity); return; }
    if (!window.midiTool?.detectVoice) { setVoiceError('Cần khởi động lại ứng dụng sau khi cập nhật bộ nhận biết giọng hát.'); return; }
    const controller = new AbortController(); voiceJob.current = controller; setDetectingVoice(true); setVoiceError('');
    try {
      const activity = await window.midiTool.detectVoice({ sourceHash: source.sourceHash, wav: encodeVocalInput(source.original) });
      if (controller.signal.aborted || !alive.current || Math.abs(activity.duration-source.original.duration)>.05) return;
      const current = cache?.url === url ? cache.data : source;
      const loaded = { ...current, activity }; cache = { url, data: loaded }; dataRef.current = loaded; setData(loaded);
      persistenceRef.current?.onVoice?.(activity);
    } catch (e) { if(!controller.signal.aborted && alive.current) setVoiceError(/No handler registered/.test(String(e)) ? 'Hãy lưu dự án, đóng hoàn toàn MIDI Tool rồi mở lại để dùng bộ nhận biết giọng hát.' : 'Không nhận biết được giọng hát. Hãy kiểm tra bộ xử lý giọng hát và thử lại.'); }
    finally { if(voiceJob.current === controller) { voiceJob.current = undefined; setDetectingVoice(false); } }
  }
  const vocalJob = useRef<{ id: string; controller: AbortController }>();
  const vocalSoloRef = useRef(false);
  const dataRef = useRef(data); dataRef.current = data;
  const engine = useRef<{
    context?: AudioContext; sources: AudioBufferSourceNode[]; gains: GainNode[]; master?: GainNode;
    offset: number; started: number; running: boolean; generation: number;
  }>({ sources: [], gains: [], offset: 0, started: 0, running: false, generation: 0 });
  const workerRef = useRef<Worker>();
  const alive = useRef(true);
  function publishPosition(seconds: number) { setPosition(seconds); positionRef.current?.(seconds); }
  function syncPosition(seconds: number) {
    const e = engine.current; if (e.running) return;
    e.offset = Math.max(0, Math.min(data?.original.duration ?? 0, seconds));
    setPosition(e.offset);
  }
  function currentTime() {
    const e = engine.current;
    return e.running && e.context ? e.offset + e.context.currentTime - e.started : e.offset;
  }
  function pause() {
    const e = engine.current; e.generation++; const wasRunning = e.running;
    e.offset = Math.max(0, Math.min(data?.original.duration ?? 0, currentTime())); e.running = false;
    e.sources.forEach(source => { source.onended = null; source.stop(); source.disconnect(); });
    e.gains.forEach(gain => gain.disconnect()); e.sources = []; e.gains = [];
    setPlaying(false); if (wasRunning) publishPosition(e.offset); else setPosition(e.offset);
  }
  async function play(offset = engine.current.offset) {
    if (!data) return;
    const ownsPlayback = claimPlayback(pause);
    pause(); const e = engine.current, generation = e.generation;
    try {
      if (!e.context) {
        e.context = new AudioContext({ sampleRate: data.original.sampleRate });
        e.master = e.context.createGain(); e.master.connect(e.context.destination);
      }
      await e.context.resume();
      if (!alive.current || generation !== e.generation || !ownsPlayback()) return;
      const context = e.context;
      e.offset = offset >= data.original.duration ? 0 : Math.max(0, offset);
      e.started = context.currentTime + 0.015; e.master!.gain.value = volume;
      const vocalOnly = vocalSoloRef.current && !!data.vocal;
      e.sources = (vocalOnly ? [data.vocal!.buffer] : [data.original, ...(data.bands ?? [])]).map((buffer, i) => {
        const source = context.createBufferSource(); source.buffer = buffer;
        const gain = context.createGain(); gain.gain.value = vocalOnly || (i === 0 ? listenFull || !data.bands : !listenFull && enabled[i - 1]) ? 1 : 0;
        source.connect(gain); gain.connect(e.master!); e.gains.push(gain);
        source.start(e.started, e.offset); return source;
      });
      e.running = true; setPlaying(true); publishPosition(e.offset); setError('');
      e.sources[0].onended = () => {
        if (!alive.current || generation !== e.generation) return;
        pause(); e.offset = 0; publishPosition(0);
      };
    } catch (reason) { pause(); setError('Không phát được âm thanh. Hãy thử lại.'); }
  }
  function seek(seconds: number) {
    const next = Math.max(0, Math.min(data?.original.duration ?? 0, seconds));
    if (data && next >= data.original.duration) {
      pause(); engine.current.offset = next; publishPosition(next); return;
    }
    if (engine.current.running) void play(next);
    else { engine.current.offset = next; publishPosition(next); }
  }
  function cancelVocal() {
    const job = vocalJob.current;
    if (!job) return;
    job.controller.abort();
    // An older main process may not have the Vocal IPC handlers yet.
    void window.midiTool?.cancelVocal?.(job.id)?.catch(() => undefined);
    vocalJob.current = undefined; setVocalProgress(null); setVocalStage('Đã hủy');
  }
  async function separateVocal(source = dataRef.current, cacheOnly = false) {
    if (!source?.sourceHash || source.vocal || vocalJob.current) return;
    const api = window.midiTool;
    if (!api?.separateVocal) {
      if (!cacheOnly) setVocalError('Tách Vocal cần ứng dụng máy tính. Hãy khởi động lại ứng dụng sau khi cập nhật.');
      return;
    }
    const id = crypto.randomUUID(), controller = new AbortController();
    vocalJob.current = { id, controller }; setVocalError('');
    if (!cacheOnly) { setVocalProgress(0); setVocalStage('Đang chuẩn bị Vocal'); }
    const unsubscribe = api.onVocalProgress?.(status => {
      if (status.requestId === id && !controller.signal.aborted) { setVocalProgress(status.progress); setVocalStage(({ 'Loading vocal model': 'Đang nạp mô hình Vocal', 'Separating vocal': 'Đang tách Vocal', 'Vocal ready': 'Vocal đã sẵn sàng' } as Record<string, string>)[status.stage] ?? 'Đang xử lý Vocal'); }
    });
    try {
      const result = await api.separateVocal({ requestId: id, sourceHash: source.sourceHash,
        cacheOnly, ...(cacheOnly ? {} : { wav: encodeVocalInput(source.original) }) });
      if (!result || controller.signal.aborted || !alive.current) return;
      setVocalStage('Đang dựng sóng Vocal');
      const decoded = await decodeVocal(result.bytes, source.original, controller.signal);
      if (controller.signal.aborted || !alive.current) return;
      // Band worker may have finished in the meantime; merge into latest data.
      const current = cache?.url === url ? cache.data : source;
      const loaded = { ...current, vocal: { ...decoded, model: result.model, cached: result.cached } };
      cache = { url, data: loaded }; dataRef.current = loaded; setData(loaded);
      setVocalStage('Vocal đã sẵn sàng');
    } catch (reason) {
      if (!controller.signal.aborted && alive.current) {
        const message = String(reason);
        setVocalError(/No handler registered for ['"]vocal:/.test(message)
          ? 'Bộ tách Vocal cần khởi động lại hoàn toàn. Hãy lưu dự án, đóng MIDI Tool rồi mở lại và bấm Tách Vocal; chỉ tải lại giao diện sẽ chưa đủ.'
          : /duration does not match/.test(message) ? 'Thời lượng Vocal không khớp bản gốc. Hãy tách lại.' : 'Không tách được Vocal. Hãy kiểm tra bộ tách và thử lại.');
      }
    } finally {
      unsubscribe?.();
      if (vocalJob.current?.id === id) { vocalJob.current = undefined; setVocalProgress(null); }
    }
  }
  function toggleVocalSolo() {
    if (!data?.vocal) return;
    const running = engine.current.running, at = currentTime();
    pause(); vocalSoloRef.current = !vocalSoloRef.current; setVocalSolo(vocalSoloRef.current);
    if (running) void play(at);
  }
  useEffect(() => {
    alive.current = true; const controller = new AbortController();
    setData(undefined); setError(''); setProgress(null); setRestoreProgress(null);
    setVocalProgress(null); setVocalError(''); setVocalStage(''); setVocalSolo(false); vocalSoloRef.current = false;
    setVoiceError(''); setDetectingVoice(false);
    let restoreWorker: Worker | undefined;
    let restoreTimeout: number | undefined;
    async function load() {
      try {
        if (cache?.url === url) { setData(cache.data); return; }
        const { buffer: original, waveform, sourceHash } = await loadAudioData(url);
        if (controller.signal.aborted) return;
        let loaded: AudioData = { original, originalWaveform: waveform, waveforms: [waveform], sourceHash };
        const saved = persistenceRef.current?.saved;
        if (saved) {
          if (saved.sourceHash === sourceHash && saved.length === original.length && saved.channels === original.numberOfChannels && saved.sampleRate === original.sampleRate) {
            setData(loaded); setRestoreProgress(0);
            try {
              const restored = await new Promise<{ bands: Float32Array[][]; waveforms: WaveformData[] }>((resolve, reject) => {
                restoreWorker = new Worker(new URL('../lib/analyzerRestore.worker.ts', import.meta.url), { type: 'module' });
                restoreTimeout = window.setTimeout(() => { restoreWorker?.terminate(); reject(new Error('Analyzer restore timed out')); }, 120000);
                restoreWorker.onerror = () => { clearTimeout(restoreTimeout); reject(new Error('Could not restore Analyzer')); };
                restoreWorker.onmessage = event => {
                  if (event.data.progress !== undefined) { setRestoreProgress(event.data.progress); return; }
                  clearTimeout(restoreTimeout);
                  if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data);
                };
                restoreWorker.postMessage(saved);
              });
              if (controller.signal.aborted) return;
              const bands = restored.bands.map(channels => {
                const buffer = new AudioBuffer({ length: original.length, numberOfChannels: channels.length, sampleRate: original.sampleRate });
                channels.forEach((channel, i) => buffer.getChannelData(i).set(channel)); return buffer;
              });
              loaded = { ...loaded, bands, waveforms: restored.waveforms, analysis: persistenceRef.current?.analysis, activity: persistenceRef.current?.analysis?.voiceActivity };
            } catch { if (!controller.signal.aborted) { persistenceRef.current?.onCache(undefined); setError('Không khôi phục được dữ liệu phân tích đã lưu. Hãy bấm Thực thi để phân tích lại.'); } }
            finally { restoreWorker?.terminate(); if (!controller.signal.aborted) setRestoreProgress(null); }
          } else persistenceRef.current?.onCache(undefined);
        }
        if (controller.signal.aborted) return;
        cache = { url, data: loaded }; dataRef.current = loaded; setData(loaded);
      } catch (reason) {
        if (!controller.signal.aborted) setError('Không đọc được file âm thanh. Hãy kiểm tra file và định dạng rồi thử lại.');
      }
    }
    void load();
    return () => {
      alive.current = false; controller.abort(); cancelVocal(); cancelVoice(); workerRef.current?.terminate(); restoreWorker?.terminate(); clearTimeout(restoreTimeout);
      const e = engine.current; e.generation++; e.running = false;
      e.sources.forEach(source => { source.onended = null; source.stop(); source.disconnect(); });
      void e.context?.close();
    };
  }, [url]);
  useEffect(() => {
    const e = engine.current; if (!e.context) return;
    e.gains.forEach((gain, i) => {
      gain.gain.cancelScheduledValues(e.context!.currentTime);
      gain.gain.setTargetAtTime(vocalSoloRef.current || (i === 0 ? listenFull || !data?.bands : !listenFull && enabled[i - 1]) ? 1 : 0, e.context!.currentTime, 0.008);
    });
  }, [enabled, data, listenFull]);
  useEffect(() => {
    const e = engine.current;
    if (e.master && e.context) e.master.gain.setTargetAtTime(volume, e.context.currentTime, 0.008);
  }, [volume]);
  useEffect(() => {
    if (!playing) return;
    let frame: number;
    let last = 0;
    function update(timestamp: number) {
      if (timestamp - last >= 30) { last = timestamp; publishPosition(Math.max(0, Math.min(data!.original.duration, currentTime()))); }
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update); return () => cancelAnimationFrame(frame);
  }, [playing, data]);
  function filter(mode: 'signal' | 'image' = 'signal', focusLow = true) {
    if (!data || progress !== null) return;
    pause(); setError(''); setProgress(0);
    try {
      const worker = new Worker(new URL('../lib/audioBands.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const fail = (message: string) => { worker.terminate(); workerRef.current = undefined; setProgress(null); setError(message); };
      worker.onerror = () => fail('Không lọc được âm thanh. Hãy thử lại hoặc dùng file ngắn hơn.');
      worker.onmessage = (event: MessageEvent<{ progress?: number; error?: string; bands?: Float32Array[][]; waveforms?: WaveformData[]; analysis?: AudioAnalysis; pcm?: string }>) => {
        if (!alive.current) return;
        if (event.data.error) { fail(event.data.error.includes('chưa tìm được') ? event.data.error.replace('Image Analyzer:', 'Phân tích ảnh:') : 'Không thể hoàn tất phân tích âm thanh. Hãy thử lại hoặc chọn phương án phân tích khác.'); return; }
        if (event.data.bands && event.data.waveforms) {
          try {
            const bands = event.data.bands.map(channels => {
              const buffer = new AudioBuffer({ length: data.original.length, numberOfChannels: channels.length, sampleRate: data.original.sampleRate });
              channels.forEach((channel, i) => buffer.getChannelData(i).set(channel)); return buffer;
            });
            const loaded = { ...data, bands, waveforms: event.data.waveforms, analysis: event.data.analysis };
            cache = { url, data: loaded }; dataRef.current = loaded; setData(loaded); setProgress(null);
            if (event.data.analysis) analyzedRef.current?.({...event.data.analysis,voiceActivity:loaded.activity});
            else setError('Đã đọc file và tách Low/Mid/Treble, nhưng chưa xác định được BPM/nhịp đầu đủ tin cậy. Hãy thử Bằng ảnh hoặc chỉnh BPM và Set 1.1 rồi bấm Thực thi.');
            void detectVoice(loaded);
            if (event.data.pcm && data.sourceHash) persistenceRef.current?.onCache({ version: 1, sourceHash: data.sourceHash,
              sampleRate: data.original.sampleRate, length: data.original.length, channels: data.original.numberOfChannels, pcm: event.data.pcm });
            worker.terminate(); workerRef.current = undefined;
          } catch (reason) { fail('Không chuẩn bị được các dải âm. Hãy thử phân tích lại.'); }
        } else if (event.data.progress !== undefined) setProgress(event.data.progress);
      };
      const channels = Array.from({ length: data.original.numberOfChannels }, (_, i) => data.original.getChannelData(i).slice());
      worker.postMessage({ channels, sampleRate: data.original.sampleRate, beatsPerBar, beatUnit, grid: persistenceRef.current?.analysis, mode, focusLow }, channels.map(channel => channel.buffer));
    } catch (reason) {
      workerRef.current?.terminate(); workerRef.current = undefined;
      setProgress(null); setError('Lọc âm thanh thất bại. Hãy thử lại.');
    }
  }
  function cancelFilter() { workerRef.current?.terminate(); workerRef.current = undefined; setProgress(null); }
  return { data, error, progress, restoreProgress, playing, position, enabled, listenFull, setListenFull, volume, setVolume, setEnabled, play, pause, seek, syncPosition, filter, cancelFilter,
    detectingVoice, voiceError, detectVoice, cancelVoice,
    vocalProgress, vocalStage, vocalError, vocalSolo, toggleVocalSolo, separateVocal, cancelVocal };
}
