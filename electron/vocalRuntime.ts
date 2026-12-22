import { app } from 'electron';
import path from 'node:path';

export function getVocalRuntime() {
  const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
  const python = app.isPackaged
    ? path.join(root, 'vocal-python', 'python.exe')
    : process.env.MIDI_TOOL_VOCAL_PYTHON || path.join(root, '.vocal-runtime', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  return { root, python };
}
