import { app, ipcMain, type WebContents } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getVocalRuntime } from './vocalRuntime';

const MODEL_ID = 'UVR-MDX-NET-Voc_FT-v1';
interface Request { requestId: string; sourceHash: string; wav?: ArrayBuffer; cacheOnly?: boolean }
interface Job { requestId: string; cancelled: boolean; child?: ChildProcess }
const jobs = new Map<number, Job>();

export function cancelVocal(senderId: number, requestId?: string) {
  const job = jobs.get(senderId);
  if (!job || (requestId && job.requestId !== requestId)) return;
  job.cancelled = true;
  job.child?.kill();
}

export async function separateVocal(sender: WebContents, request: Request, cacheRoot = path.join(app.getPath('userData'), 'vocal-cache')) {
  if (!/^[a-f0-9]{64}$/.test(request.sourceHash) || !/^[a-zA-Z0-9-]{1,100}$/.test(request.requestId)) throw new Error('Invalid vocal request');
  const output = path.join(cacheRoot, `${request.sourceHash}-${MODEL_ID}.wav`);
  const respond = async (cached: boolean) => {
    const stat = await fs.stat(output);
    if (stat.size < 44 || stat.size > 256 * 1024 * 1024) throw new Error('Invalid vocal cache');
    const bytes = await fs.readFile(output);
    if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Invalid vocal cache');
    return { bytes: new Uint8Array(bytes), model: MODEL_ID, cached };
  };
  try { return await respond(true); } catch { /* Cache miss. */ }
  if (request.cacheOnly) return null;
  if (!request.wav || request.wav.byteLength < 44 || request.wav.byteLength > 256 * 1024 * 1024) throw new Error('Vocal input must be a WAV smaller than 256 MB');
  if (jobs.has(sender.id)) throw new Error('Vocal separation is already running; wait for cancellation to finish');
  const job: Job = { requestId: request.requestId, cancelled: false };
  jobs.set(sender.id, job);
  const { root, python } = getVocalRuntime();
  const model = path.join(root, 'models', 'UVR-MDX-NET-Voc_FT.onnx');
  let work: string | undefined;
  const onDestroyed = () => cancelVocal(sender.id);
  sender.once('destroyed', onDestroyed);
  try {
    try { await Promise.all([fs.access(python), fs.access(model)]); }
    catch { throw new Error(app.isPackaged ? 'Vocal separation files are missing. Reinstall MIDI Tool.' : 'Vocal model/runtime missing. Run npm run setup:vocal, then retry Analyzer.'); }
    await fs.mkdir(cacheRoot, { recursive: true });
    work = await fs.mkdtemp(path.join(cacheRoot, 'job-'));
    const input = path.join(work, 'input.wav'), temporary = path.join(work, `${randomUUID()}.wav`);
    await fs.writeFile(input, new Uint8Array(request.wav));
    if (job.cancelled) throw new Error('Vocal separation cancelled');
    await new Promise<void>((resolve, reject) => {
      const child = spawn(python, ['-B', path.join(root, 'scripts', 'separate_vocal.py'), '--input', input, '--output', temporary, '--model', model], {
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONUNBUFFERED: '1' }
      });
      job.child = child;
      let pending = '', stderr = '';
      let timedOut = false;
      const timeout = setTimeout(() => { timedOut = true; child.kill(); }, 30 * 60 * 1000);
      child.stdout!.on('data', chunk => {
        pending += chunk.toString();
        const lines = pending.split('\n'); pending = lines.pop()!;
        for (const line of lines) {
          try {
            const status = JSON.parse(line);
            if (!sender.isDestroyed() && !job.cancelled) sender.send('vocal:progress', { requestId: request.requestId, progress: status.progress, stage: status.stage });
          } catch { /* Ignore non-protocol output. */ }
        }
      });
      child.stderr!.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-4000); });
      child.once('error', error => { clearTimeout(timeout); reject(error); });
      child.once('close', code => {
        clearTimeout(timeout);
        if (job.cancelled) reject(new Error('Vocal separation cancelled'));
        else if (timedOut) reject(new Error('Vocal separation timed out after 30 minutes'));
        else if (code !== 0) reject(new Error(`Vocal separation failed: ${stderr.trim() || `exit ${code}`}`));
        else resolve();
      });
    });
    if (job.cancelled) throw new Error('Vocal separation cancelled');
    // Publish only completed output; interrupted runs can never be restored.
    await fs.rename(temporary, output);
    return await respond(false);
  } finally {
    sender.removeListener('destroyed', onDestroyed);
    if (jobs.get(sender.id) === job) jobs.delete(sender.id);
    if (work && path.dirname(path.resolve(work)) === path.resolve(cacheRoot) && path.basename(work).startsWith('job-')) {
      await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export function registerVocalSeparation() {
  ipcMain.handle('vocal:separate', (event, request: Request) => separateVocal(event.sender, request));
  ipcMain.handle('vocal:cancel', (event, requestId: string) => cancelVocal(event.sender.id, requestId));
  app.on('before-quit', () => { for (const id of jobs.keys()) cancelVocal(id); });
}
