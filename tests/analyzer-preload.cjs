const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('midiTool', {
  // Simulate a renderer/preload update while the old main process is still running.
  separateVocal: payload => ipcRenderer.invoke('vocal:separate', payload),
  cancelVocal: requestId => ipcRenderer.invoke('vocal:cancel', requestId),
  getFilePath: () => '',
  onMenuAction: callback => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('analyzer-test-menu', listener);
    return () => ipcRenderer.removeListener('analyzer-test-menu', listener);
  },
  saveProject: payload => ipcRenderer.invoke('analyzer-test-save', payload),
  openProject: () => ipcRenderer.invoke('analyzer-test-open'),
  readAudioFile: () => ipcRenderer.invoke('analyzer-test-audio'),
  confirmProjectChange: async () => 'discard',
  projectOpened: async () => {}
});
