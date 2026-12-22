import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('midiTool', {
  detectVoice: (payload: {sourceHash: string; wav: ArrayBuffer}) => ipcRenderer.invoke('voice:detect',payload),
  cancelVoice: () => ipcRenderer.invoke('voice:cancel'),
  onZoomAlt: (callback: (held: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, held: boolean) => callback(held);
    ipcRenderer.on('input:zoom-alt', listener);
    return () => ipcRenderer.removeListener('input:zoom-alt', listener);
  },
  separateVocal: (payload: { requestId: string; sourceHash: string; wav?: ArrayBuffer; cacheOnly?: boolean }) => ipcRenderer.invoke('vocal:separate', payload),
  cancelVocal: (requestId: string) => ipcRenderer.invoke('vocal:cancel', requestId),
  onVocalProgress: (callback: (status: { requestId: string; progress: number; stage: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: { requestId: string; progress: number; stage: string }) => callback(status);
    ipcRenderer.on('vocal:progress', listener);
    return () => ipcRenderer.removeListener('vocal:progress', listener);
  },
  openMidi: () => ipcRenderer.invoke('dialog:open-midi'),
  openAudio: () => ipcRenderer.invoke('dialog:open-audio'),
  saveMidi: (payload: { suggestedName: string; bytes: number[] }) =>
    ipcRenderer.invoke('dialog:save-midi', payload),
  openProject: (filePath?: string) => ipcRenderer.invoke('dialog:open-project', filePath),
  projectOpened: (filePath: string) => ipcRenderer.invoke('project:opened', filePath),
  confirmProjectChange: () => ipcRenderer.invoke('dialog:confirm-project-change'),
  saveProject: (payload: { suggestedName: string; text: string; filePath?: string }) =>
    ipcRenderer.invoke('dialog:save-project', payload),
  readAudioFile: (filePath: string) => ipcRenderer.invoke('file:read-audio', filePath),
  getFilePath: (file: File) => webUtils.getPathForFile(file),
  onMenuAction: (callback: (action: string, filePath?: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string, filePath?: string) => callback(action, filePath);
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
  restartApp: () => ipcRenderer.invoke('app:restart')
});
