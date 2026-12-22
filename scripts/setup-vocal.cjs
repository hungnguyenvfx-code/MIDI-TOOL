const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { download } = require('./download-file.cjs');
const root = path.resolve(__dirname, '..');
const runtime = path.join(root, '.vocal-runtime');
const python = path.join(runtime, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const run = (cmd, args) => new Promise((resolve, reject) => {
  const child = spawn(cmd, args, { stdio: 'inherit', windowsHide: true });
  child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`)));
});
async function main() {
  try { await fs.access(python); } catch {
    const at = process.argv.indexOf('--python');
    let base = at >= 0 ? process.argv[at + 1] : process.env.MIDI_TOOL_VOCAL_PYTHON;
    if (!base) {
      for (const [cmd, args] of process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []]]) {
        const result = spawnSync(cmd, [...args, '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8', windowsHide: true });
        if (result.status === 0) { base = result.stdout.trim(); break; }
      }
    }
    if (!base) throw new Error('Install Python 3.10–3.12, or pass --python <absolute python executable>');
    await run(base, ['-m', 'venv', runtime]);
  }
  await run(python, ['-m', 'pip', 'install', '--timeout', '300', '-r', path.join(__dirname, 'vocal-requirements.txt')]);
  await fs.mkdir(path.join(root, 'models'), { recursive: true });
  const model = path.join(root, 'models', 'UVR-MDX-NET-Voc_FT.onnx');
  const verify = file => run(python, ['-c', "import sys,hashlib; assert hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest()==sys.argv[2], 'Model checksum mismatch'", file, '534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111']);
  try { await verify(model); } catch {
    const temporary = `${model}.part`;
    await download('https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx', temporary);
    await verify(temporary);
    await fs.rename(temporary, model);
  }
  console.log('Vocal separation ready. Restart the desktop app, then press Analyzer / Separate Vocal.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
