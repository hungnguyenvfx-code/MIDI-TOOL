import { unpackBands } from './analyzerCache';
import { buildWaveform, waveformTransfers } from './waveform';
import type { AnalyzerCache } from '../types';

self.onmessage = async (event: MessageEvent<AnalyzerCache>) => {
  try {
    let lastProgress = -1;
    const bands = await unpackBands(event.data, progress => {
      if (progress !== lastProgress) { self.postMessage({ progress }); lastProgress = progress; }
    });
    const waveforms = bands.map(buildWaveform);
    // Channels share the decompressed backing buffer.
    self.postMessage({ bands, waveforms }, { transfer: [bands[0][0].buffer, ...waveforms.flatMap(waveformTransfers)] });
  } catch (error) { self.postMessage({ error: String(error) }); }
};
