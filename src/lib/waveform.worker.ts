import { buildWaveform, waveformTransfers } from './waveform';
self.onmessage = (event: MessageEvent<Float32Array[]>) => {
  try {
    const waveform = buildWaveform(event.data);
    self.postMessage({ waveform }, { transfer: waveformTransfers(waveform) });
  } catch (error) { self.postMessage({ error: String(error) }); }
};
