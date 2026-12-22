import type { WaveformData } from './waveform';
export interface DecodedAudio { buffer: AudioBuffer; waveform: WaveformData; sourceHash: string }
// Share decoding and LOD preparation between the two windows; bound idle cache.
const cache = new Map<string, Promise<DecodedAudio>>();
export function loadAudioData(url: string): Promise<DecodedAudio> {
  const cached = cache.get(url);
  if (cached) { cache.delete(url); cache.set(url, cached); return cached; }
  const pending = (async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const sourceHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    const context = new AudioContext();
    let buffer: AudioBuffer;
    try { buffer = await context.decodeAudioData(bytes); } finally { await context.close(); }
    const waveform = await new Promise<WaveformData>((resolve, reject) => {
      const worker = new Worker(new URL('./waveform.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = () => { worker.terminate(); reject(new Error('Could not prepare waveform')); };
      worker.onmessage = (event: MessageEvent<{ waveform: WaveformData; error?: string }>) => {
        worker.terminate();
        if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data.waveform);
      };
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());
      worker.postMessage(channels, channels.map(channel => channel.buffer));
    });
    return { buffer, waveform, sourceHash };
  })();
  cache.set(url, pending);
  while (cache.size > 2) cache.delete(cache.keys().next().value!);
  pending.catch(() => { if (cache.get(url) === pending) cache.delete(url); });
  return pending;
}
