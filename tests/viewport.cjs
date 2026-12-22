// Run with: node_modules/.bin/electron tests/viewport.cjs
// Uses an isolated, hidden Electron window and synthetic MIDI data.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { installAltZoomInput } = require('../dist-electron/altZoomInput.js');

app.whenReady().then(async () => {
  const timeout = setTimeout(() => { console.error('Interaction tests timed out'); app.exit(1); }, 60000);
  let server;
  let window;
  try {
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
    await server.listen();
    window = new BrowserWindow({
      show: false, width: 1500, height: 1000,
      webPreferences: { preload: path.join(__dirname, '../dist-electron/preload.js'), backgroundThrottling: false, offscreen: true }
    });
    installAltZoomInput(window);
    window.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) console.error('Renderer:', message);
    });
    await window.loadURL(server.resolvedUrls.local[0]);
    console.log('Test renderer loaded');
    const result = await window.webContents.executeJavaScript(`(async () => {
      const { useEditorStore: store } = await import('/src/store/editorStore.ts');
      const { createEmptyProject } = await import('/src/lib/midi.ts');
      const { projectEndTicks, maxProjectTicks } = await import('/src/lib/music.ts');
      const assert = (condition, message) => { if (!condition) throw new Error(message); };
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const settle = async () => { await frame(); await frame(); await frame(); };
      const track = {
        id: 'test', name: 'Test', color: '#66aaff', channel: 0, mute: false, solo: false, volume: 1,
        notes: Array.from({ length: 2000 }, (_, index) => ({
          id: 'note-' + index, startTicks: index * 120, durationTicks: 100, pitch: 48 + index % 24, velocity: 0.8
        }))
      };
      store.getState().setProject({ ...createEmptyProject(), tracks: [track], selectedTrackId: track.id });
      await settle();
      const panes = () => Array.from(document.querySelectorAll('.timeline-scroll, .roll-scroll, .velocity-scroll'));
      const synced = (message) => {
        const offsets = panes().map(pane => pane.scrollLeft);
        assert(offsets.length === 3 && Math.max(...offsets) - Math.min(...offsets) <= 1, message + ': ' + offsets);
      };
      const wheel = (pane, deltaY, shiftKey = false) => pane.dispatchEvent(new WheelEvent('wheel', {
        deltaY, shiftKey, altKey: !shiftKey, clientX: pane.getBoundingClientRect().left + 250, bubbles: true, cancelable: true
      }));
      const key = (target, value) => target.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
      const checks = [];
      const trackPane = panes()[0];
      const originalZoom = store.getState().project.zoom;
      const plainWheel = deltaY => trackPane.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
      plainWheel(180); await settle();
      assert(trackPane.scrollLeft === 180 && store.getState().project.zoom === originalZoom, 'Plain wheel down scrolls track toward end without zoom');
      plainWheel(-180); await settle();
      assert(trackPane.scrollLeft === 0 && store.getState().project.zoom === originalZoom, 'Plain wheel up scrolls track toward start without zoom');
      checks.push('plain wheel scrolls track horizontally in both directions; Alt-wheel zooms');
      const scaleBefore=store.getState().project.trackHeightZoom;
      trackPane.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,ctrlKey:true,bubbles:true,cancelable:true}));await settle();
      assert(store.getState().project.trackHeightZoom>scaleBefore&&store.getState().project.zoom===originalZoom,'Ctrl-wheel scales track height without horizontal zoom');
      const verticalBefore=store.getState().project.verticalZoom;
      panes()[1].dispatchEvent(new WheelEvent('wheel',{deltaY:-100,ctrlKey:true,bubbles:true,cancelable:true}));await settle();
      assert(store.getState().project.verticalZoom>verticalBefore&&store.getState().project.zoom===originalZoom,'Ctrl-wheel scales MIDI pitches vertically');

      for (const pane of panes()) {
        wheel(pane, 220, true);
        synced('Immediate Shift-scroll synchronization');
        await settle();
        synced('No scroll feedback');
        pane.scrollLeft = 700;
        await settle();
        synced('Native scrollbar synchronization');
        const previous = store.getState().project.zoom;
        let zoomCommits = 0;
        const unsubscribe = store.subscribe((state, previousState) => {
          if (state.project.zoom !== previousState.project.zoom) zoomCommits++;
        });
        for (let index = 0; index < 6; index++) wheel(pane, -100);
        await frame();
        unsubscribe();
        assert(zoomCommits === 1, 'Rapid wheel events share one zoom commit');
        assert(Math.abs(store.getState().project.zoom - previous * Math.pow(1.08, 6)) < 0.00001, 'Rapid zoom retains all wheel steps');
        synced('Zoom synchronization in first animation frame');
        assert(store.getState().project.zoom > previous, 'Zoom applied');
        await settle();
        checks.push(pane.className + ': scroll, native scrollbar, rapid zoom');
      }
      const pane = panes()[1];
      const localX = 250;
      const before = (pane.scrollLeft + localX) / store.getState().project.zoom;
      wheel(pane, -100);
      await settle();
      const after = (pane.scrollLeft + localX) / store.getState().project.zoom;
      assert(Math.abs(before - after) < 2, 'Cursor anchor preserved');
      for (let index = 0; index < 100; index++) wheel(pane, -100);
      await settle();
      assert(store.getState().project.zoom === 6, 'Maximum zoom clamped');
      synced('Maximum zoom');
      for (let index = 0; index < 200; index++) wheel(pane, 100);
      await settle();
      assert(store.getState().project.zoom === 0.05, 'Minimum zoom clamped');
      synced('Minimum zoom');
      checks.push('cursor anchor and zoom limits');
      store.getState().setZoom(1);
      await settle();
      key(document.body, 'End');
      await settle();
      assert(store.getState().project.playheadTicks === projectEndTicks(store.getState().project), 'End seeks to final note');
      synced('End reveal');
      assert(panes()[0].scrollLeft > 0, 'End reveals playhead');
      key(document.body, 'Home');
      await settle();
      assert(store.getState().project.playheadTicks === 0, 'Home seeks to start');
      assert(panes().every(pane => pane.scrollLeft === 0), 'Home scrolls all panes to start');
      const input = document.createElement('input');
      document.body.append(input);
      key(input, 'End');
      assert(store.getState().project.playheadTicks === 0, 'Typing fields retain Home/End');
      input.remove();
      const slider = document.querySelector('.velocity-column');
      assert(slider, 'Velocity keyboard control exists');
      key(slider, 'End');
      assert(store.getState().project.playheadTicks === 0, 'Consumed widget Home/End stays local');
      checks.push('Home/End and typing guards');
      document.querySelector('button[aria-label="Hide velocity panel"]').click();
      await settle();
      assert(panes().length === 2, 'Velocity pane unregisters when hidden');
      wheel(panes()[1], 160, true);
      await settle();
      document.querySelector('button[aria-label="Show velocity panel"]').click();
      await settle();
      synced('Remounted velocity pane adopts common scroll offset');
      checks.push('velocity pane remount');
      const follow = document.querySelector('.follow-toggle input');
      assert(follow && !follow.checked, 'Follow is off by default');
      const centered = (message) => {
        for (const viewport of panes()) {
          const playhead = viewport.classList.contains('roll-scroll') ? viewport.parentElement.querySelector('.roll-playhead-overlay .roll-playhead') : viewport.querySelector('.playhead, .roll-playhead');
          const actual = playhead.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
          assert(Math.abs(actual - viewport.clientWidth / 2) <= 1.5, message + ': ' + actual + ' / ' + viewport.clientWidth);
        }
        synced(message);
      };
      follow.click();
      await settle();
      centered('Follow starts centered at the beginning');
      for (const ticks of [480, 960, 7200, 12000]) {
        store.getState().setPlayheadTicks(ticks);
        await settle();
        centered('Follow advances with the playhead');
      }
      wheel(panes()[1], -100);
      await settle();
      centered('Zoom keeps followed playhead centered');
      key(document.body, 'End');
      await settle();
      centered('Follow stays centered at the final note');
      const stopped = panes().map(viewport => viewport.scrollLeft);
      follow.click();
      await settle();
      assert(panes().every((viewport, index) => viewport.scrollLeft === stopped[index]), 'Disabling Follow does not jump');
      store.getState().setPlayheadTicks(10000);
      await settle();
      assert(panes().every((viewport, index) => viewport.scrollLeft === stopped[index]), 'Disabled Follow leaves the view frozen while playhead advances');
      wheel(panes()[0], -160, true);
      await settle();
      assert(panes()[0].scrollLeft < stopped[0], 'Manual scrolling works after disabling Follow');
      synced('Normal scrolling remains synchronized after Follow');
      const frozenRects = panes().map(viewport => viewport.querySelector('.horizontal-content').getBoundingClientRect().left);
      store.getState().setPlayheadTicks(11000);
      await settle();
      assert(panes().every((viewport, index) => viewport.querySelector('.horizontal-content').getBoundingClientRect().left === frozenRects[index]), 'Disabled Follow keeps content in the same screen position');
      follow.click();
      await settle();
      centered('Re-enabling Follow catches up');
      key(document.body, 'Home');
      await settle();
      centered('Follow stays centered at Home');
      follow.click();
      await settle();
      const startAligned = message => {
        for (const viewport of panes()) {
          const inset=parseFloat(viewport.style.getPropertyValue('--viewport-inset'))||0;
          assert(Math.abs(inset-viewport.scrollLeft)<1.5,message+': '+viewport.className);
        }
      };
      startAligned('Disabling Follow at Home aligns tick zero to the left edge');
      for(let i=0;i<6;i++){wheel(panes()[0],100);await settle();}
      startAligned('Zoom out keeps tick zero against the left edge after Follow');
      wheel(panes()[0],-10000,true);await settle();
      startAligned('Panning toward the beginning cannot expose empty leading space');
      checks.push('Follow centering, zoom, Home/End, exact freeze and manual scrolling');
      key(document.body, 'f');
      await settle();
      assert(follow.checked, 'F enables Follow');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', repeat: true, bubbles: true, cancelable: true }));
      await settle();
      assert(follow.checked, 'Holding F does not repeatedly toggle Follow');
      key(follow, 'F');
      await settle();
      assert(!follow.checked, 'F disables Follow while its checkbox is focused');
      document.body.append(input);
      key(input, 'f');
      await settle();
      assert(!follow.checked, 'Typing F does not toggle Follow');
      input.remove();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', altKey: true, bubbles: true, cancelable: true }));
      await settle();
      assert(!follow.checked, 'Ctrl+F does not toggle Follow');
      checks.push('F shortcut, repeat and typing guards');
      store.getState().setPlayheadTicks(12000);
      await settle();
      for (const viewport of panes()) {
        key(document.body, 'f');
        await settle();
        const initialLeft = viewport.scrollLeft;
        const rect = viewport.getBoundingClientRect();
        viewport.dispatchEvent(new MouseEvent('mousedown', { button: 1, buttons: 4, clientX: rect.left + 250, clientY: rect.top + 30, bubbles: true, cancelable: true }));
        await settle();
        assert(!follow.checked, 'Middle-button pan disables Follow: ' + viewport.className);
        assert(viewport.scrollLeft === initialLeft, 'Starting pan does not jump');
        window.dispatchEvent(new MouseEvent('mousemove', { buttons: 4, clientX: rect.left + 330, clientY: rect.top + 30, bubbles: true, cancelable: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { button: 1, clientX: rect.left + 330, clientY: rect.top + 30, bubbles: true }));
        await settle();
        assert(viewport.scrollLeft < initialLeft, 'Mouse pan moves the viewport');
        synced('Pan stays synchronized');
        const pannedLeft = viewport.scrollLeft;
        store.getState().setPlayheadTicks(store.getState().project.playheadTicks + 480);
        await settle();
        assert(viewport.scrollLeft === pannedLeft, 'Playback does not recapture manual pan');
        key(document.body, 'f');
        await settle();
        wheel(viewport, -120, true);
        await settle();
        assert(!follow.checked, 'Shift-wheel pan disables Follow: ' + viewport.className);
        key(document.body, 'f');
        await settle();
        const scrollRect = viewport.getBoundingClientRect();
        const horizontalBar = viewport.offsetHeight > viewport.clientHeight;
        viewport.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: horizontalBar ? scrollRect.left + 250 : scrollRect.right - 2, clientY: horizontalBar ? scrollRect.bottom - 2 : scrollRect.top + 30, bubbles: true, cancelable: true }));
        await settle();
        assert(!follow.checked, 'Scrollbar interaction disables Follow: ' + viewport.className + ' height ' + viewport.offsetHeight + '/' + viewport.clientHeight);
      }
      checks.push('middle mouse, Shift-wheel and scrollbar pan cancel Follow in every pane');
      const short = { ...createEmptyProject(), tracks: [{ ...track, notes: [track.notes[0]] }] };
      assert(projectEndTicks(short) === 100 && maxProjectTicks(short) === short.ppq * 16, 'End excludes empty grid padding');
      const audio = { id: 'audio', offsetTicks: 1200, durationSeconds: 2, volume: 1, mute: false, solo: false, name: 'Audio', filePath: '', sourceUrl: '' };
      assert(projectEndTicks({ ...short, audioReferences: [audio] }) === 3120, 'End includes audio offset and duration');
      assert(projectEndTicks(createEmptyProject()) === 0, 'Empty project end is zero');
      checks.push('short MIDI, audio offsets and empty project end');
      return checks;
    })()`);
    // Use native Electron key input so the checkbox's Space default action is tested.
    await window.webContents.executeJavaScript(`(async () => {
      const { useEditorStore: store } = await import('/src/store/editorStore.ts');
      store.getState().setTrackMute('test', true);
      store.getState().setPlayheadTicks(12000);
      const follow = document.querySelector('.follow-toggle input');
      if (!follow.checked) follow.click();
      follow.focus();
    })()`);
    const waitFor = async (expression) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        if (await window.webContents.executeJavaScript(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('Timed out: ' + expression);
    };
    const pressSpace = () => {
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
    };
    pressSpace();
    await waitFor(`!!document.querySelector('.transport button[aria-label="Pause"]') && document.querySelector('.follow-toggle input').checked`);
    pressSpace();
    await waitFor(`!!document.querySelector('.transport button[aria-label="Play"]') && document.querySelector('.follow-toggle input').checked`);
    result.push('native Space starts and stops playback without changing focused Follow checkbox');
    const wheelPoint = await window.webContents.executeJavaScript(`(async () => {
      const { useEditorStore: store } = await import('/src/store/editorStore.ts');
      window.__wheelStore = store;
      const follow = document.querySelector('.follow-toggle input');
      if (follow.checked) follow.click();
      store.getState().setZoom(1);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const pane = document.querySelector('.timeline-scroll'); pane.scrollLeft = 500;
      const rect = pane.getBoundingClientRect();
      return { x: Math.round(rect.left + 300), y: Math.round(rect.top + 70) };
    })()`);
    const wheelInput = modifiers => window.webContents.sendInputEvent({ type: 'mouseWheel', x: wheelPoint.x, y: wheelPoint.y, deltaY: 100, deltaX: 0, modifiers, canScroll: true });
    window.webContents.sendInputEvent({ type: 'mouseMove', x: wheelPoint.x, y: wheelPoint.y });
    wheelInput(['alt']);
    await waitFor(`window.__wheelStore.getState().project.zoom > 1`);
    const explicitZoom = await window.webContents.executeJavaScript('window.__wheelStore.getState().project.zoom');
    // Windows drivers may omit wheel modifiers even though Alt is held.
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Alt' });
    await new Promise(resolve => setTimeout(resolve, 40));
    wheelInput([]);
    await waitFor(`window.__wheelStore.getState().project.zoom > ${explicitZoom}`);
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' });
    await new Promise(resolve => setTimeout(resolve, 40));
    const released = await window.webContents.executeJavaScript(`({ zoom: window.__wheelStore.getState().project.zoom, left: document.querySelector('.timeline-scroll').scrollLeft })`);
    wheelInput([]);
    await waitFor(`document.querySelector('.timeline-scroll').scrollLeft !== ${released.left}`);
    const zoomAfterRelease = await window.webContents.executeJavaScript('window.__wheelStore.getState().project.zoom');
    if (zoomAfterRelease !== released.zoom) throw new Error('Released Alt must restore horizontal scrolling: ' + released.zoom + ' -> ' + zoomAfterRelease);
    result.push('native Alt-wheel zooms track with explicit modifiers or held-key fallback; key release restores scrolling');
    for (const selector of ['.timeline-scroll', '.roll-scroll', '.velocity-scroll']) {
      const point = await window.webContents.executeJavaScript(`(async () => {
        window.__wheelStore.getState().setZoom(1);
        await new Promise(resolve => requestAnimationFrame(resolve));
        const rect = document.querySelector('${selector}').getBoundingClientRect();
        return { x: Math.round(rect.left + 150), y: Math.round(rect.top + 20) };
      })()`);
      window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Alt' });
      await new Promise(resolve => setTimeout(resolve, 40));
      window.webContents.sendInputEvent({ type: 'mouseWheel', ...point, deltaY: 100, deltaX: 0, modifiers: [], canScroll: true });
      await waitFor('window.__wheelStore.getState().project.zoom > 1');
      window.webContents.sendInputEvent({ type: 'mouseWheel', ...point, deltaY: -100, deltaX: 0, modifiers: [], canScroll: true });
      await waitFor('window.__wheelStore.getState().project.zoom < 1');
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' });
      result.push(selector + ': native held Alt zooms in and out through main/preload bridge');
    }
    console.log(JSON.stringify({ passed: result }, null, 2));
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  } finally {
    clearTimeout(timeout);
    window?.destroy();
    await server?.close();
  }
});
