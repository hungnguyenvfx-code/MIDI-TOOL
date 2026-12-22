import type { AudioAnalysis } from '../types';
import { beatMarkers } from '../lib/beatAnalysis';

export default function BeatGrid({ analysis, from, to, width, ruler = false }: {
  analysis: Pick<AudioAnalysis, 'bpm' | 'downbeatSeconds' | 'beatsPerBar' | 'beatUnit'>;
  from: number; to: number; width: number; ruler?: boolean;
}) {
  const markers = beatMarkers(analysis, from, to, width);
  const pixelsPerBeat = width * 60 / analysis.bpm * 4 / (analysis.beatUnit ?? 4) / Math.max(.000001, to - from);
  return <div className={ruler ? 'beat-grid-ruler' : 'beat-grid-lines'} aria-hidden="true">
    {markers.map(marker => <span key={marker.seconds} className={`beat-grid-marker${marker.downbeat ? ' downbeat' : ''}`}
      data-seconds={marker.seconds} data-beat={marker.beat} data-bar={marker.bar}
      style={{ left: `${(marker.seconds - from) / (to - from) * 100}%` }}>
      {ruler && (marker.downbeat || pixelsPerBeat > 42) ? marker.label : ''}
    </span>)}
  </div>;
}
