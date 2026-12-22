import { splitAudioBands } from './audioBands';
import { buildWaveform, waveformTransfers } from './waveform';
import { analyzeBeats } from './beatAnalysis';
import { packBands } from './analyzerCache';
import { analyzeStructure, SECTION_ANALYSIS_VERSION } from './sectionAnalysis';
import type { AudioAnalysis } from '../types';
import { prepareTrackSections, TRACK_PIPELINE_VERSION } from './trackStructure';
import { analyzeBandImages } from './imageBeatAnalysis';

self.onmessage = async (event: MessageEvent<{ channels: Float32Array[]; sampleRate: number; beatsPerBar?: number; beatUnit?: number; grid?: AudioAnalysis; mode?: 'signal' | 'image'; focusLow?: boolean }>) => {
  try {
    let lastProgress = -1;
    const bands = splitAudioBands(event.data.channels, event.data.sampleRate, value => {
      const percent = Math.floor(value * 75);
      if (percent !== lastProgress) { self.postMessage({ progress: percent }); lastProgress = percent; }
    });
    const waveforms = bands.map(channels => buildWaveform(channels));
    self.postMessage({ progress: 80 });
    const analysis = event.data.mode === 'image'
      ? analyzeBandImages(bands, event.data.sampleRate, event.data.beatsPerBar, event.data.beatUnit, event.data.focusLow)
      : event.data.grid?.manual ? { ...event.data.grid } : analyzeBeats(bands, event.data.sampleRate, event.data.beatsPerBar, event.data.beatUnit);
    if (event.data.mode === 'image' && !analysis) throw Error('Image Analyzer: chưa tìm được nhịp đủ tin cậy từ ảnh. Kết quả trước được giữ; thử bỏ lọc Low hoặc dùng Analyzer tín hiệu.');
    if (analysis) {
      delete analysis.musicType;
      delete analysis.manualCues;
      self.postMessage({ progress: 88 });
      const structure = analyzeStructure(bands, event.data.sampleRate, analysis);
      analysis.sections = prepareTrackSections(structure.sections, analysis, bands[0], event.data.sampleRate, bands[2], bands[1]);
      analysis.trackPipelineVersion = TRACK_PIPELINE_VERSION;
      analysis.phraseOriginSeconds = structure.phraseOriginSeconds;
      if (structure.phraseOriginSeconds !== undefined) analysis.downbeatSeconds = structure.phraseOriginSeconds;
      analysis.sectionVersion = SECTION_ANALYSIS_VERSION;
    }
    self.postMessage({ progress: 94 });
    const pcm = await packBands(bands);
    self.postMessage({ bands, waveforms, analysis, pcm }, { transfer: [...bands.flat().map(channel => channel.buffer), ...waveforms.flatMap(waveformTransfers)] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Audio filtering failed' });
  }
};
