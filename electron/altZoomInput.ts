import type { BrowserWindow } from 'electron';

/** Reserve bare Alt for timeline zoom instead of Windows menu activation. */
export function installAltZoomInput(window: BrowserWindow) {
  window.webContents.on('before-input-event', (_event, input) => {
    // Let Chromium receive both key transitions, but keep Alt away from menus.
    // Ctrl/Cmd menu accelerators (open, save, etc.) continue to work.
    window.webContents.setIgnoreMenuShortcuts(!input.control && !input.meta);
    if (input.key !== 'Alt') return;
    // Forward state even when focus or a wheel driver omits DOM modifiers.
    window.webContents.send('input:zoom-alt', input.type === 'keyDown');
  });
  window.on('blur', () => {
    if (!window.webContents.isDestroyed()) window.webContents.send('input:zoom-alt', false);
  });
}
