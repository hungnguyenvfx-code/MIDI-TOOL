const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('midiTool', {
  onMenuAction: () => () => {},
  getFilePath: () => ''
});
