import { app, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { getVocalRuntime } from './vocalRuntime';

const jobs = new Map<number, ChildProcess>();
export function registerFastVoice() {
  ipcMain.handle('voice:cancel', event => jobs.get(event.sender.id)?.kill());
  ipcMain.handle('voice:detect', async (event, input: { sourceHash: string; wav: ArrayBuffer }) => {
    if (!/^[a-f0-9]{64}$/.test(input.sourceHash) || !(input.wav instanceof ArrayBuffer) || input.wav.byteLength > 256*1024*1024 || input.wav.byteLength < 44) throw Error('Invalid voice input');
    const folder = path.join(app.getPath('userData'), 'voice-activity-cache');
    const target = path.join(folder, `${input.sourceHash}-yamnet-v1.json`);
    try { return { ...JSON.parse(await fs.readFile(target, 'utf8')), cached: true }; } catch { /* Cache miss */ }
    if (jobs.has(event.sender.id)) throw Error('Voice detection is already running');
    const { root, python } = getVocalRuntime();
    const model = path.join(root, 'models', 'yamnet.onnx');
    try { await Promise.all([fs.access(python), fs.access(model)]); } catch { throw Error(app.isPackaged ? 'Voice detection files are missing. Reinstall MIDI Tool.' : 'Fast voice model missing. Run npm run setup:voice, then restart the app.'); }
    await fs.mkdir(folder, { recursive: true });
    const work = await fs.mkdtemp(path.join(folder, 'job-'));
    const cancel = () => jobs.get(event.sender.id)?.kill();
    event.sender.once('destroyed', cancel);
    try {
      await fs.writeFile(path.join(work, 'input.wav'), new Uint8Array(input.wav));
      await new Promise<void>((resolve, reject) => {
        const child = spawn(python, ['-B', path.join(root, 'scripts', 'detect_voice.py'), '--input', path.join(work,'input.wav'), '--output', path.join(work,'output.json'), '--model', model], { windowsHide: true });
        jobs.set(event.sender.id, child);
        let error = '';
        const timer = setTimeout(() => child.kill(), 180000);
        child.stderr.on('data', data => { error = (error + data).slice(-1500); });
        child.once('error', e => { clearTimeout(timer); reject(e); });
        child.once('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error(error || 'Voice detection cancelled or timed out')); });
      });
      const result = JSON.parse(await fs.readFile(path.join(work, 'output.json'), 'utf8'));
      await fs.rename(path.join(work, 'output.json'), target);
      return { ...result, cached: false };
    } finally {
      jobs.delete(event.sender.id); event.sender.removeListener('destroyed', cancel);
      await fs.rm(work, { recursive: true, force: true });
    }
  });
}
