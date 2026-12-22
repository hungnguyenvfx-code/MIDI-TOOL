import { app, BrowserWindow, dialog, ipcMain, Menu, protocol } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { RecentProjects } from './recentProjects';
import { registerVocalSeparation } from './vocalSeparation';
import { registerFastVoice } from './fastVoice';
import { installAltZoomInput } from './altZoomInput';

registerVocalSeparation();
registerFastVoice();

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);
let mainWindow: BrowserWindow | null = null;
let recentProjects: RecentProjects;

function windowFromEvent(event: Electron.IpcMainInvokeEvent) {
  return BrowserWindow.fromWebContents(event.sender) || mainWindow || undefined;
}

function sendMenuAction(action: string, filePath?: string) {
  const window = BrowserWindow.getFocusedWindow() || mainWindow;
  window?.webContents.send('menu:action', action, filePath);
}

async function rememberProject(filePath: string) {
  await recentProjects.add(filePath).catch((error) => console.error('Could not save recent projects:', error));
  setupMenu();
}

function setupMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        { label: 'New Project', accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new-project') },
        { label: 'Open Project...', accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('open-project') },
        {
          label: 'Recent Projects',
          submenu: recentProjects.getPaths().length > 0 ? [
            ...recentProjects.getPaths().map((filePath, index) => ({
              label: `${index + 1}. ${path.basename(filePath)} (${path.dirname(filePath)})`.replace(/&/g, '&&'),
              click: () => sendMenuAction('open-recent-project', filePath)
            })),
            { type: 'separator' as const },
            { label: 'Clear Recent Projects', click: async () => {
              await recentProjects.clear().catch((error) => console.error('Could not clear recent projects:', error));
              setupMenu();
            } }
          ] : [{ label: 'No Recent Projects', enabled: false }]
        },
        { type: 'separator' },
        { label: 'Save Project', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save-project') },
        { label: 'Save Project As...', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendMenuAction('save-project-as') },
        { type: 'separator' },
        { label: 'Export MIDI...', accelerator: 'CmdOrCtrl+E', click: () => sendMenuAction('export-midi') },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [{ label: 'Restart App', click: () => sendMenuAction('restart-app') }]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'local-media',
    privileges: {
      standard: true,
      secure: true,
      corsEnabled: true,
      supportFetchAPI: true,
      stream: true
    }
  }
]);

function loadApp(window: BrowserWindow) {
  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    return window.loadURL(process.env.VITE_DEV_SERVER_URL);
  }
  return window.loadFile(path.join(__dirname, '../dist/index.html'));
}

function audioMimeType(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();
  return extension === '.mp3'
    ? 'audio/mpeg'
    : extension === '.wav'
      ? 'audio/wav'
      : extension === '.ogg'
        ? 'audio/ogg'
        : extension === '.flac'
          ? 'audio/flac'
          : extension === '.m4a'
            ? 'audio/mp4'
            : 'application/octet-stream';
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0c0f12',
    title: 'MIDI Tool',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  installAltZoomInput(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void loadApp(mainWindow);
}

app.whenReady().then(async () => {
  recentProjects = new RecentProjects(path.join(app.getPath('userData'), 'recent-projects.json'));
  await recentProjects.load();
  setupMenu();

  protocol.handle('local-media', async (request) => {
    const filePath = decodeURIComponent(request.url.replace('local-media://', ''));
    const buffer = await fs.readFile(filePath);
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': audioMimeType(filePath),
        'Access-Control-Allow-Origin': '*'
      }
    });
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('dialog:open-midi', async (event) => {
  const window = windowFromEvent(event);
  const result = await dialog.showOpenDialog(window!, {
    title: 'Import MIDI file',
    properties: ['openFile'],
    filters: [{ name: 'MIDI files', extensions: ['mid', 'midi'] }]
  });

  if (result.canceled || !result.filePaths[0]) {
    return null;
  }

  const filePath = result.filePaths[0];
  const bytes = await fs.readFile(filePath);
  return { filePath, bytes: Array.from(bytes) };
});

ipcMain.handle('dialog:open-audio', async (event) => {
  const window = windowFromEvent(event);
  const result = await dialog.showOpenDialog(window!, {
    title: 'Import audio reference',
    properties: ['openFile'],
    filters: [{ name: 'Audio files', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a'] }]
  });

  if (result.canceled || !result.filePaths[0]) {
    return null;
  }

  const filePath = result.filePaths[0];
  const bytes = await fs.readFile(filePath);
  return { filePath, bytes: Array.from(bytes), mimeType: audioMimeType(filePath) };
});

ipcMain.handle('file:read-audio', async (_event, filePath: string) => {
  try {
    const bytes = await fs.readFile(filePath);
    return { filePath, bytes: Array.from(bytes), mimeType: audioMimeType(filePath) };
  } catch {
    return null;
  }
});

ipcMain.handle('dialog:save-midi', async (event, payload: { suggestedName: string; bytes: number[] }) => {
  const window = windowFromEvent(event);
  const result = await dialog.showSaveDialog(window!, {
    title: 'Export MIDI file',
    defaultPath: payload.suggestedName || 'edited.mid',
    filters: [{ name: 'MIDI files', extensions: ['mid'] }]
  });

  if (result.canceled || !result.filePath) {
    return null;
  }

  await fs.writeFile(result.filePath, Buffer.from(payload.bytes));
  return { filePath: result.filePath };
});

ipcMain.handle('dialog:open-project', async (event, recentFilePath?: string) => {
  const window = windowFromEvent(event);
  let filePath = recentFilePath;
  if (filePath && !recentProjects.getPaths().includes(filePath)) throw new Error('Project is not in the recent projects list.');
  if (!filePath) {
    const result = await dialog.showOpenDialog(window!, {
      title: 'Open MIDI Tool project',
      properties: ['openFile'],
      filters: [{ name: 'MIDI Tool project', extensions: ['miditool', 'json'] }]
    });

    if (result.canceled || !result.filePaths[0]) return null;
    filePath = result.filePaths[0];
  }

  try {
    const text = await fs.readFile(filePath, 'utf8');
    return { filePath, text };
  } catch (error) {
    if (recentFilePath && (error as NodeJS.ErrnoException).code === 'ENOENT') {
      await recentProjects.remove(filePath).catch(() => undefined);
      setupMenu();
    }
    throw error;
  }
});

ipcMain.handle('project:opened', async (_event, filePath: string) => rememberProject(filePath));

ipcMain.handle('dialog:confirm-project-change', async (event) => {
  const result = await dialog.showMessageBox(windowFromEvent(event)!, {
    type: 'question',
    title: 'Unsaved project',
    message: 'Save changes to the current project?',
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  });
  return ['save', 'discard', 'cancel'][result.response];
});

ipcMain.handle('dialog:save-project', async (event, payload: { suggestedName: string; text: string; filePath?: string }) => {
  const window = windowFromEvent(event);
  let filePath = payload.filePath;

  if (!filePath) {
    const result = await dialog.showSaveDialog(window!, {
      title: 'Save MIDI Tool project',
      defaultPath: payload.suggestedName || 'project.miditool',
      filters: [{ name: 'MIDI Tool project', extensions: ['miditool'] }]
    });

    if (result.canceled || !result.filePath) {
      return null;
    }
    filePath = result.filePath;
  }

  await fs.writeFile(filePath, payload.text, 'utf8');
  await rememberProject(filePath);
  return { filePath };
});

ipcMain.handle('app:restart', async (event) => {
  const window = BrowserWindow.fromWebContents(event.sender) || mainWindow;

  if (!window || window.isDestroyed()) {
    createWindow();
    return;
  }

  window.webContents.stop();
  await window.webContents.session.clearCache();
  await loadApp(window);
  window.focus();
});
