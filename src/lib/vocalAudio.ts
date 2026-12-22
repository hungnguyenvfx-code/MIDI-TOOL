import type { WaveformData } from './waveform';

export interface VocalAudio { buffer: AudioBuffer; waveform: WaveformData; model: string; cached: boolean }

// Float WAV preserves timing, stereo and level without lossy encoding.
export function encodeVocalInput(buffer: AudioBuffer): ArrayBuffer {
  const channels = Math.min(2, buffer.numberOfChannels);
  const bytes = new ArrayBuffer(44 + buffer.length * channels * 4), view = new DataView(bytes);
  const word = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  word(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); word(8, 'WAVE'); word(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 3, true); view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 4, true);
  view.setUint16(32, channels * 4, true); view.setUint16(34, 32, true); word(36, 'data'); view.setUint32(40, bytes.byteLength - 44, true);
  const samples = Array.from({ length: channels }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < buffer.length; i++) for (let c = 0; c < channels; c++) view.setFloat32(44 + (i * channels + c) * 4, samples[c][i], true);
  return bytes;
}

export async function decodeVocal(bytes: Uint8Array, original: AudioBuffer, signal: AbortSignal): Promise<{ buffer: AudioBuffer; waveform: WaveformData }> {
  const context = new AudioContext({ sampleRate: original.sampleRate });
  let decoded: AudioBuffer;
  try { decoded = await context.decodeAudioData(new Uint8Array(bytes).buffer); } finally { await context.close(); }
  if (signal.aborted) throw new Error('Vocal separation cancelled');
  if (Math.abs(decoded.duration - original.duration) > .02) throw new Error('Vocal duration does not match source');
  const buffer = new AudioBuffer({ length: original.length, sampleRate: original.sampleRate, numberOfChannels: decoded.numberOfChannels });
  for (let i = 0; i < decoded.numberOfChannels; i++) buffer.getChannelData(i).set(decoded.getChannelData(i).subarray(0, buffer.length));
  const waveform = await new Promise<WaveformData>((resolve, reject) => {
    const worker = new Worker(new URL('./waveform.worker.ts', import.meta.url), { type: 'module' });
    const cancel = () => { worker.terminate(); reject(new Error('Vocal separation cancelled')); };
    signal.addEventListener('abort', cancel, { once: true });
    const done = () => { signal.removeEventListener('abort', cancel); worker.terminate(); };
    worker.onerror = () => { done(); reject(new Error('Could not draw vocal waveform')); };
    worker.onmessage = (event: MessageEvent<{ waveform: WaveformData; error?: string }>) => {
      done(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data.waveform);
    };
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());
    worker.postMessage(channels, channels.map(channel => channel.buffer));
  });
  return { buffer, waveform };
}
