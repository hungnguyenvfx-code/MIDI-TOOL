/// <reference types="vite/client" />

interface MidiToolApi {
  detectVoice?: (payload: {sourceHash: string; wav: ArrayBuffer}) => Promise<import('./types').VoiceActivity>;
  cancelVoice?: () => Promise<void>;
  onZoomAlt?: (callback: (held: boolean) => void) => () => void;
  separateVocal?: (payload: { requestId: string; sourceHash: string; wav?: ArrayBuffer; cacheOnly?: boolean }) => Promise<{ bytes: Uint8Array; model: string; cached: boolean } | null>;
  cancelVocal?: (requestId: string) => Promise<void>;
  onVocalProgress?: (callback: (status: { requestId: string; progress: number; stage: string }) => void) => () => void;
  openMidi: () => Promise<{ filePath: string; bytes: number[] } | null>;
  openAudio: () => Promise<{ filePath: string; bytes: number[]; mimeType: string } | null>;
  saveMidi: (payload: { suggestedName: string; bytes: number[] }) => Promise<{ filePath: string } | null>;
  openProject: (filePath?: string) => Promise<{ filePath: string; text: string } | null>;
  projectOpened: (filePath: string) => Promise<void>;
  confirmProjectChange: () => Promise<'save' | 'discard' | 'cancel'>;
  saveProject: (payload: { suggestedName: string; text: string; filePath?: string }) => Promise<{ filePath: string } | null>;
  readAudioFile: (filePath: string) => Promise<{ filePath: string; bytes: number[]; mimeType: string } | null>;
  getFilePath: (file: File) => string;
  onMenuAction: (callback: (action: string, filePath?: string) => void) => () => void;
  restartApp: () => Promise<void>;
}

interface Window {
  midiTool: MidiToolApi;
}
