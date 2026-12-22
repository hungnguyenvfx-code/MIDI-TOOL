import type { AnalyzerCache } from '../types';

// Lossless compressed PCM preserves exact samples for close zoom and band playback.
// Both operations run in workers, never on the UI thread.
export async function packBands(bands: Float32Array[][]): Promise<string> {
  const compressed = await new Response(new Blob(bands.flat().map(channel => channel.buffer as ArrayBuffer)).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const bytes = new Uint8Array(compressed);
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  return btoa(chunks.join(''));
}

export async function unpackBands(cache: AnalyzerCache, progress: (percent: number) => void = () => {}) {
  if (cache.version !== 1 || !Number.isInteger(cache.length) || cache.length < 1 ||
      !Number.isInteger(cache.channels) || cache.channels < 1 || cache.channels > 32 ||
      !Number.isFinite(cache.sampleRate) || cache.sampleRate < 8000 || cache.sampleRate > 384000) throw new Error('Invalid Analyzer cache');
  // Uint8Array.from(base64String, callback) first materializes an enormous
  // iterable array. A real stereo song can exhaust the worker's JS heap.
  // Decode aligned chunks directly into one byte buffer instead.
  const padding = cache.pcm.endsWith('==') ? 2 : cache.pcm.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(cache.pcm.length / 4 * 3 - padding);
  const chunkSize = 256 * 1024;
  for (let i = 0; i < cache.pcm.length; i += chunkSize) {
    const raw = atob(cache.pcm.slice(i, i + chunkSize));
    const offset = i / 4 * 3;
    for (let j = 0; j < raw.length; j++) bytes[offset + j] = raw.charCodeAt(j);
    progress(Math.min(75, Math.round((i + chunkSize) / cache.pcm.length * 75)));
  }
  const pcm = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (pcm.byteLength !== 3 * cache.channels * cache.length * 4) throw new Error('Incomplete Analyzer cache');
  progress(90);
  return Array.from({ length: 3 }, (_, band) => Array.from({ length: cache.channels }, (_, channel) =>
    new Float32Array(pcm, (band * cache.channels + channel) * cache.length * 4, cache.length)));
}
