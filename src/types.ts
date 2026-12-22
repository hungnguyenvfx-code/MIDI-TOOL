export type GridDivision = '1/4' | '1/8' | '1/16' | '1/32';

export interface MidiNote {
  id: string;
  pitch: number;
  startTicks: number;
  durationTicks: number;
  velocity: number;
}

export interface MidiTrack {
  id: string;
  name: string;
  color: string;
  channel: number;
  mute: boolean;
  solo: boolean;
  volume: number;
  notes: MidiNote[];
}

export interface AudioReference {
  id: string;
  filePath: string;
  sourceUrl: string;
  name: string;
  offsetTicks: number;
  durationSeconds: number;
  volume: number;
  mute: boolean;
  solo: boolean;
  analysis?: AudioAnalysis;
  analyzerCache?: AnalyzerCache;
  analyzerSettings?: { imageLowFocus?: boolean; listenFull?: boolean; enabled: boolean[]; volume: number; colorMode: 'rgb' | '3band'; verticalScale: number };
}

export interface AnalyzerCache {
  version: 1;
  sourceHash: string;
  sampleRate: number;
  length: number;
  channels: number;
  pcm: string;
}

export interface AudioAnalysis {
  imageAnalysis?: { version: 1; source: '3band-raster'; pixelsPerSecond: number; height: number; lowFocus: boolean; lowRangeHz: [number, number] };
  voiceActivity?: VoiceActivity;
  manualCues?: boolean;
  musicType?: { version: 1 | 2 | 3; type: 'track' | 'song' | 'hybrid'; vocalCoverage: number; sustainedVocalPhrases: number;
    kickCoverage: number; danceEvidence: number; reason: string; sectionNames: string[]; voiceSource?: 'activity' | 'stem' };
  trackPipelineVersion?: number;
  beatMethod?: 'onset-kick-consensus';
  lowGridAnchors?: number[];
  version: 1;
  bpm: number;
  beatOffsetSeconds: number;
  downbeatSeconds: number;
  confidence: number;
  downbeatConfidence: number;
  variableTempo: boolean;
  beatsPerBar: number;
  beatUnit?: number;
  manual?: boolean;
  sections?: AudioSection[];
  sectionVersion?: 1 | 2 | 3 | 4;
  phraseOriginSeconds?: number;
}

export interface VoiceActivity {
  version: 1; model: string; hopSeconds: number; duration: number; threshold: number;
  scores: number[]; elapsedSeconds: number; cached?: boolean;
}
export interface AudioSection {
  /** Coherent Mid phrase between a half-phrase Low collapse and kick recovery. */
  buildUpAnchor?: boolean;
  buildUpRhythm?: { density: number[]; modulation?: number[][]; subdivisions?: number[]; band?: 'mid' | 'treble'; acceleration: boolean; tailRelease: boolean; score: number };
  outroCandidate?: boolean;
  dropAnchor?: boolean;
  endCue?: boolean;
  naming?: { version: 1 | 2 | 3 | 4; originalLabel: string; rule?: 'Drop' | 'Build Up' | 'Verse' | 'Break Down' | 'Intro' | 'End' | 'Bridge' | 'Outro' | 'Offset' | 'Pre-Chorus' | 'Chorus' | 'Instrumental (Interlude)'; lowMidCoverage: number; lowRms?: number; midRms?: number; trebleRms?: number; trebleCoverage?: number;
    midCoverage: number; vocalCoverage: number; longestVocalBeats: number; kickCoverage: number; kickVariation: number };
  lowAnchor?: boolean;
  lowKickCoverage?: number;
  localPhraseOriginSeconds?: number;
  startSeconds: number;
  endSeconds: number;
  startBar: number;
  bars: number;
  group: string;
  label: string;
  confidence: number;
  reason: string;
  beats?: number;
  boundaryKind?: 'confirmed' | 'inferred' | 'tentative';
}

export interface Project {
  name: string;
  sourceMidiPath?: string;
  ppq: number;
  tempoBpm: number;
  gridOriginTicks?: number;
  gridSourceAudioId?: string;
  timeSignature: [number, number];
  layerOrder: string[];
  tracks: MidiTrack[];
  audioReferences: AudioReference[];
  playheadTicks: number;
  selectedTrackId?: string;
  selectedAudioId?: string;
  selectedNoteIds: string[];
  grid: GridDivision;
  zoom: number;
  verticalZoom: number;
  trackHeightZoom: number;
  layerHeightZooms: Record<string, number>;
}

export interface DragStart {
  clientX: number;
  clientY: number;
  noteIds: string[];
  noteSnapshots: Array<Pick<MidiNote, 'id' | 'pitch' | 'startTicks' | 'durationTicks'>>;
  mode: 'move' | 'resize-right';
  moved: boolean;
}
