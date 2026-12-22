const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { build, Platform, Arch } = require('electron-builder');

const root = path.resolve(__dirname, '..');
const scratch = path.join(root, '.installer-build');
const release = path.join(root, 'MIDI Tool - Windows Installer');
const models = {
  'UVR-MDX-NET-Voc_FT.onnx': '534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111',
  'yamnet.onnx': '1510041dce24a2e9e84ec546807ac408ae496da6d1ed41bc3ccba649623f8e19'
};
const run = (exe, args, env = process.env) => execFileSync(exe, args, { encoding: 'utf8', windowsHide: true, env }).trim();
const copyTree = (source, destination) => fs.cp(source, destination, {
  recursive: true,
  filter: filename => !/^(?:__pycache__|.*\.(?:pyc|whl))$/.test(path.basename(filename))
});

async function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Build the Windows installer on Windows x64.');
  const sourcePython = path.join(root, '.vocal-runtime', 'Scripts', 'python.exe');
  const { base, packages, platform } = JSON.parse(run(sourcePython, ['-I', '-c',
    'import json, sys, sysconfig; print(json.dumps(dict(base=sys.base_prefix, packages=sysconfig.get_path("purelib"), platform=sysconfig.get_platform())))']));
  if (platform !== 'win-amd64') throw Error('Run setup:vocal with x64 Python.');
  const pythonTag = run(sourcePython, ['-I', '-c', 'import sys; print(f"python{sys.version_info[0]}{sys.version_info[1]}")']);
  for (const [filename, expected] of Object.entries(models)) {
    const hash = createHash('sha256').update(await fs.readFile(path.join(root, 'models', filename))).digest('hex');
    if (hash !== expected) throw Error(`Model checksum mismatch: ${filename}`);
  }

  // A venv's Windows launcher points to its original machine; ship the base executable and isolated search paths instead.
  await fs.mkdir(scratch, { recursive: true });
  const staged = await fs.mkdtemp(path.join(scratch, 'python-'));
  const lib = path.join(staged, 'Lib');
  const site = path.join(lib, 'site-packages');
  await fs.mkdir(site, { recursive: true });
  const omitStdlib = new Set(['site-packages', 'ensurepip', 'idlelib', 'tkinter', 'turtledemo', 'test', 'venv']);
  const omitPackages = /^(?:pip(?:-.*\.dist-info)?|setuptools(?:-.*\.dist-info)?|wheel(?:-.*\.dist-info)?|_distutils_hack|distutils-precedence\.pth)$/;
  for (const entry of await fs.readdir(path.join(base, 'Lib'))) {
    if (!omitStdlib.has(entry)) await copyTree(path.join(base, 'Lib', entry), path.join(lib, entry));
  }
  for (const entry of await fs.readdir(packages)) {
    if (!omitPackages.test(entry)) await copyTree(path.join(packages, entry), path.join(site, entry));
  }
  await copyTree(path.join(base, 'DLLs'), path.join(staged, 'DLLs'));
  for (const entry of ['python.exe', `${pythonTag}.dll`, 'python3.dll', 'LICENSE.txt']) {
    await fs.copyFile(path.join(base, entry), path.join(staged, entry));
  }
  // ONNX Runtime uses the MSVC C++ runtime in addition to Python's own DLLs.
  for (const dll of ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_2.dll', 'msvcp140_atomic_wait.dll', 'msvcp140_codecvt_ids.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcruntime140_threads.dll']) {
    await fs.copyFile(path.join(process.env.WINDIR, 'System32', dll), path.join(staged, dll));
  }
  await fs.writeFile(path.join(staged, `${pythonTag}._pth`), '.\nLib\nDLLs\nLib\\site-packages\n');
  console.log(run(path.join(staged, 'python.exe'), ['-B', '-c',
    'import sys, numpy, scipy.signal, onnxruntime, soundfile; assert sys.prefix == sys.base_prefix; print("Bundled vocal runtime:", sys.version.split()[0], onnxruntime.get_available_providers())']));

  const artifacts = await build({ projectDir: root, targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), config: {
    appId: 'local.miditool.editor',
    productName: 'MIDI Tool',
    artifactName: 'MIDI-Tool-Setup-${version}-win-${arch}.${ext}',
    directories: { output: scratch },
    electronDist: path.join(root, 'node_modules', 'electron', 'dist'),
    npmRebuild: false,
    files: ['dist/**/*', 'dist-electron/**/*.js', 'package.json'],
    extraResources: [
      { from: staged, to: 'vocal-python' },
      { from: 'scripts', to: 'scripts', filter: ['detect_voice.py', 'separate_vocal.py'] },
      { from: 'models', to: 'models', filter: [...Object.keys(models), 'README.md', 'yamnet_class_map.csv'] }
    ],
    win: { signAndEditExecutable: false },
    nsis: { oneClick: false, perMachine: false, allowElevation: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true }
  } });
  const installer = artifacts.find(artifact => path.extname(artifact) === '.exe');
  if (!installer) throw Error('electron-builder did not produce a Windows installer.');
  await fs.mkdir(release, { recursive: true });
  const destination = path.join(release, path.basename(installer));
  await fs.copyFile(installer, destination);
  console.log(`Installer: ${destination}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
