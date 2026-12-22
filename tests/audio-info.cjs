// Hidden Electron integration tests using generated stereo WAV, no external files.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 60000);
  try {
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
    await server.listen();
    window = new BrowserWindow({ show: false, width: 1500, height: 1050,
      webPreferences: { preload: path.join(__dirname, 'viewport-preload.cjs'), backgroundThrottling: false, offscreen: true } });
    await window.loadURL(server.resolvedUrls.local[0]);
    const result = await window.webContents.executeJavaScript(`(async () => {
      const assert = (condition, message) => { if (!condition) throw new Error(message); };
      const wait = async predicate => {
        for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 20)); }
        throw new Error('Timed out: ' + predicate.toString());
      };
      const checks = [];
      const { splitAudioBands } = await import('/src/lib/audioBands.ts');
      for (const rate of [44100, 48000, 96000]) {
        const n = rate;
        const tones = [80, 1000, 8000].map(f => Float32Array.from({ length: n }, (_, i) => .3 * Math.sin(2 * Math.PI * f * i / rate)));
        for (let tone = 0; tone < 3; tone++) {
          const bands = splitAudioBands([tones[tone]], rate);
          const rms = bands.map(band => Math.sqrt(band[0].slice(4096, n - 4096).reduce((sum, x) => sum + x * x, 0) / (n - 8192)));
          assert(rms[tone] > .20, 'Passband amplitude at ' + rate);
          rms.forEach((value, band) => assert(band === tone || value < .0002, 'Stopband isolation at ' + rate + ': ' + rms));
        }
        const original = Float32Array.from({ length: n + 173 }, (_, i) => .3 * Math.sin(i * 2.17) + .2 * Math.cos(i * .0123));
        original[0] = .9; original[original.length - 1] = -.8;
        const output = splitAudioBands([original, new Float32Array(original.length)], rate);
        let maxError = 0;
        for (let i = 0; i < original.length; i++) {
          maxError = Math.max(maxError, Math.abs(output[0][0][i] + output[1][0][i] + output[2][0][i] - original[i]));
          assert(output.every(band => band[1][i] === 0), 'No stereo channel leakage');
        }
        assert(maxError < 1e-7, 'Full reconstruction including edges/block seams: ' + maxError);
      }
      checks.push('44.1/48/96 kHz: band isolation, unity reconstruction, exact length, stereo separation, file edges and FFT block seams');
      // Capture actual Web Audio nodes to verify independent sources and mute gains.
      const contexts = [];
      const NativeContext = window.AudioContext;
      window.AudioContext = class extends NativeContext {
        constructor(options) { super(options); this.sources = []; this.gains = []; contexts.push(this); }
        createBufferSource() { const node = super.createBufferSource(); this.sources.push(node); return node; }
        createGain() { const node = super.createGain(); this.gains.push(node); return node; }
      };
      const rate = 48000, length = rate * 3;
      const bytes = new ArrayBuffer(44 + length * 4), view = new DataView(bytes);
      const word = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
      word(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); word(8, 'WAVE'); word(12, 'fmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
      view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true);
      word(36, 'data'); view.setUint32(40, length * 4, true);
      for (let i = 0; i < length; i++) for (let channel = 0; channel < 2; channel++) {
        const sample = [80, 1000, 8000].reduce((sum, f) => sum + .18 * Math.sin(2 * Math.PI * f * i / rate + channel), 0);
        view.setInt16(44 + i * 4 + channel * 2, sample * 32767, true);
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      const { useEditorStore: store } = await import('/src/store/editorStore.ts');
      const { createEmptyProject } = await import('/src/lib/midi.ts');
      const audio = { id: 'audio-test', name: 'Stereo crossover test.wav', sourceUrl: url, filePath: '', durationSeconds: 3, offsetTicks: 960, volume: .3, mute: true, solo: false };
      store.getState().setProject({ ...createEmptyProject(), playheadTicks: 123, audioReferences: [audio], selectedAudioId: audio.id });
      const button = title => document.querySelector('[aria-label="' + title + '"]');
      const filter = () => [...document.querySelectorAll('.audio-info-toolbar button')].find(b => b.getAttribute('aria-label') === 'Analyzer Track');
      await wait(() => filter() && !filter().disabled);
      button('Play preview').click();
      await wait(() => button('Pause preview'));
      await new Promise(resolve => setTimeout(resolve, 120));
      button('Pause preview').click();
      const seek = () => ({ value: document.querySelector('.audio-detail').dataset.position });
      assert(Number(seek().value) > 0, 'Preview advances even when main track is muted');
      await wait(() => Math.abs(store.getState().project.playheadTicks - audio.offsetTicks - Number(seek().value) * 960) < 1);
      assert(Math.abs(store.getState().project.playheadTicks - audio.offsetTicks - Number(seek().value) * 960) < 1, 'Preview updates main playhead including clip offset');
      filter().click();
      await wait(() => document.querySelectorAll('.audio-band-options input').length === 4);
      await new Promise(resolve => requestAnimationFrame(resolve));
      for (const lane of document.querySelectorAll('.audio-band-lane')) {
        assert(lane.querySelector('canvas').getBoundingClientRect().height <= lane.getBoundingClientRect().height, 'Waveform fits resized band lane without spilling into next band');
      }
      assert(document.querySelectorAll('.audio-band-options input').length === 4, 'Full + three band checkboxes');
      const labels = () => [...document.querySelectorAll('.audio-band-options label')];
      const box = name => labels().find(label => label.textContent === name).querySelector('input');
      const pixels = () => {
        const canvas = document.querySelector('.band-waveform');
        return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.reduce((sum, value, i) => sum + value * (i % 17), 0);
      };
      const fullPixels = pixels();
      box('Mid').click();
      await wait(() => !box('Mid').checked && pixels() !== fullPixels);
      assert(!box('Play full').checked && box('Play full').indeterminate, 'Full checkbox reflects mixed selection');
      button('Play preview').click(); await wait(() => button('Pause preview'));
      const context = contexts.find(context => context.sources.length === 4);
      assert(context, 'One original source and three filtered sources in independent context');
      assert(context.sources.slice(-3).every(source => source.buffer.numberOfChannels === 2), 'Filtered player preserves stereo');
      assert(context.gains.slice(-3).map(g => g.gain.value).join(',') === '1,0,1', 'Only enabled bands audible');
      box('Low').click(); box('Treble').click();
      await new Promise(resolve => setTimeout(resolve, 150));
      assert(context.gains.slice(-3).every(gain => gain.gain.value < .001), 'Live mute silences all bands');
      box('Play full').click(); await new Promise(resolve => setTimeout(resolve, 150));
      assert(context.gains.slice(-3).every(gain => gain.gain.value > .999), 'Play full restores all bands live');
      button('Pause preview').click();
      const seekPanel = document.querySelector('.audio-preview-timeline');
      const seekRect = seekPanel.getBoundingClientRect();
      seekPanel.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: seekRect.left + seekRect.width * .95, clientY: seekRect.top + 50 }));
      await wait(() => Number(seek().value) > 2.8);
      button('Play preview').click(); await wait(() => button('Pause preview')); await wait(() => button('Play preview'));
      assert(Number(seek().value) === 0, 'Natural end resets local cursor');
      const timeline = document.querySelector('.audio-preview-timeline');
      document.querySelector('.audio-detail').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      await wait(() => button('Pause preview'));
      assert(store.getState().previewPlaying, 'Local Space starts the preview audio owner');
      button('Pause preview').click();
      // Space follows pointer region even while a checkbox retains keyboard focus.
      const before = box('Mid').checked;
      box('Mid').focus();
      box('Mid').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      await wait(() => button('Pause preview'));
      assert(box('Mid').checked === before, 'Space cannot toggle focused band checkbox');
      const mainPlay = () => document.querySelector('.transport button');
      mainPlay().click();
      await wait(() => mainPlay().getAttribute('aria-label') === 'Play');
      assert(button('Play preview'), 'Main Pause stops the preview owner');
      mainPlay().click(); await wait(() => mainPlay().getAttribute('aria-label') === 'Pause');
      assert(button('Pause preview') && !store.getState().previewPlaying, 'Project playback mirrors transport state without a second preview');
      button('Pause preview').click(); await wait(() => mainPlay().getAttribute('aria-label') === 'Play');
      button('Play preview').click();
      await wait(() => button('Pause preview'));
      assert(mainPlay().getAttribute('aria-label') === 'Pause', 'Main transport mirrors preview playback');
      document.querySelector('.audio-detail').dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
      box('Mid').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      await wait(() => mainPlay().getAttribute('aria-label') === 'Play');
      assert(button('Play preview') && box('Mid').checked === before, 'Pointer outside Space pauses the shared transport without changing focused checkbox');
      box('Mid').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      await wait(() => mainPlay().getAttribute('aria-label') === 'Pause');
      mainPlay().click(); await wait(() => mainPlay().getAttribute('aria-label') === 'Play');
      const projectZoom = store.getState().project.zoom;
      const info = () => document.querySelector('.audio-detail');
      const waveform = document.querySelector('.band-waveform');
      const beforeScale = { zoom: info().dataset.zoom, start: info().dataset.start, volume: button('Preview volume').value };
      assert(Number(info().dataset.verticalScale) === .4, 'Default waveform amplitude is 40% for both stereo channels');
      waveform.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }));
      await wait(() => Number(info().dataset.verticalScale) > .4);
      assert(Math.abs(Number(info().dataset.verticalScale) - .448) < 1e-9, 'Ctrl-wheel up increases vertical scale');
      assert(info().dataset.zoom === beforeScale.zoom && info().dataset.start === beforeScale.start && button('Preview volume').value === beforeScale.volume && store.getState().project.zoom === projectZoom,
        'Vertical display scaling does not change horizontal viewport, volume or project zoom');
      waveform.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true }));
      await wait(() => Math.abs(Number(info().dataset.verticalScale) - .4) < 1e-9);
      timeline.querySelector('.audio-time-ruler').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise(resolve => requestAnimationFrame(resolve));
      assert(Math.abs(Number(info().dataset.verticalScale) - .4) < 1e-9, 'Ctrl-wheel outside waveform does not scale amplitude');
      checks.push('Ctrl-wheel scales both stereo channels only over waveform, starts at 40%, preserves audio volume and horizontal view');
      const zoomWheel = (deltaY, shiftKey = false, fraction = 0) => {
        const rect = timeline.getBoundingClientRect();
        const event = new WheelEvent('wheel', { deltaY, shiftKey, altKey: !shiftKey, clientX: rect.left + rect.width * fraction, bubbles: true, cancelable: true });
        timeline.dispatchEvent(event);
        assert(event.defaultPrevented, 'Wheel prevents page scroll');
      };
      const settle=async()=>{for(let i=0;i<4;i++)await new Promise(r=>requestAnimationFrame(r));};
      const initialZoom=Number(info().dataset.zoom);
      for (let i = 0; i < 10; i++) zoomWheel(-100);
      await settle();
      const {nextZoom}=await import('/src/lib/music.ts');
      let expected=projectZoom;for(let i=0;i<10;i++)expected=nextZoom(expected,1);
      assert(Math.abs(store.getState().project.zoom-expected)<1e-9,'Analyzer wheel retains all shared zoom steps');
      const zoom=Number(info().dataset.zoom);
      assert(zoom>initialZoom,'Analyzer waveform zoom increases');
      const pan=button('Audio waveform horizontal scroll');
      const mainScroller=document.querySelector('.timeline-scroll');
      const plainWheel=(target,deltaY)=>target.dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}));
      const mainLeft=mainScroller.scrollLeft;
      plainWheel(timeline,100);await settle();
      assert(Math.abs(mainScroller.scrollLeft-mainLeft-100)<1,'Analyzer pans shared viewport');
      assert(Number(info().dataset.zoom)===zoom,'Plain wheel does not zoom');
      plainWheel(timeline,-100);await settle();
      const audioStart=info().dataset.start;
      plainWheel(mainScroller,80);await settle();
      assert(info().dataset.start!==audioStart,'Track pans Analyzer');
      plainWheel(mainScroller,-80);await settle();
      const still=info().dataset.start;
      plainWheel(document.body,100);await settle();
      assert(info().dataset.start===still,'Wheel outside both regions leaves viewport alone');
      zoomWheel(-100000,true);await settle();
      assert(mainScroller.scrollLeft===0,'Shift wheel clamps at project start');
      zoomWheel(300,true);await settle();
      const beforeAnchor=Number(info().dataset.start)+.5/Number(info().dataset.zoom);
      zoomWheel(-100,false,.5);await settle();
      assert(Math.abs(Number(info().dataset.start)+.5/Number(info().dataset.zoom)-beforeAnchor)<1/timeline.clientWidth/Number(info().dataset.zoom),'Zoom anchored at cursor within one pixel');
      for(let i=0;i<100;i++)zoomWheel(100);await settle();
      assert(store.getState().project.zoom===.05,'Analyzer uses project minimum zoom');
      for(let i=0;i<100;i++)zoomWheel(-100);await settle();
      assert(Number(info().dataset.zoom)>32,'Shared zoom reaches sample detail');
      store.getState().setZoom(1);await settle();
      zoomWheel(-100000,true);await settle();
      checks.push('shared Analyzer/Track zoom and pan, cursor anchor, region scoped input and project zoom limits');
      assert(!button('Audio preview position'), 'Extra seek slider removed');
      assert(!button('Zoom in audio waveform') && !button('Zoom out audio waveform') && !button('Fit audio waveform'), 'Zoom toolbar buttons removed');
      checks.push('wheel zoom through sample detail, rapid steps, cursor anchor, Shift pan limits, zoomed seek, pointer-based Space, mouse-only checks and exclusive playback');
      checks.push('real WAV decode, worker scan, stereo preview, independent transport, pause/resume, seeking, natural end, live mute, full selection and local Space');
      box('Mid').click();
      await new Promise(resolve => setTimeout(resolve, 100));
      const panel = document.querySelector('.audio-detail');
      assert(panel.scrollWidth <= panel.clientWidth, 'No toolbar overflow at default size');
      checks.push('one combined RGB waveform updates color when Mid is muted');
      // Switching tabs retains the running audio engine and scanned waveform.
      button('Play preview').click(); await wait(() => button('Pause preview'));
      store.getState().setEditorTab('midi');
      await wait(() => document.querySelector('#audio-anazyler-panel').hidden);
      assert(context.state !== 'closed' && store.getState().previewPlaying, 'Tab switch retains preview playback');
      assert(document.querySelector('.piano-roll').textContent.includes('Midi Content'), 'Midi Content heading');
      store.getState().setEditorTab('audio');
      await wait(() => !document.querySelector('#audio-anazyler-panel').hidden);
      assert(button('Pause preview'), 'Reopened tab retains playback');
      button('Pause preview').click();
      const missing = { ...audio, id: 'missing', sourceUrl: 'blob:http://127.0.0.1/missing' };
      store.getState().setProject({ ...createEmptyProject(), audioReferences: [missing], selectedAudioId: missing.id });
      await wait(() => document.querySelector('.audio-info-error'));
      assert(button('Play preview').disabled, 'Load failure keeps player disabled');
      store.getState().setProject({ ...createEmptyProject(), audioReferences: [audio], selectedAudioId: audio.id });
      await wait(() => document.querySelectorAll('.audio-band-options input').length === 4);
      // A new source is decoded independently; cancellation can immediately retry.
      const url2 = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      const nextAudio = { ...audio, id: 'next', sourceUrl: url2 };
      store.getState().setProject({ ...createEmptyProject(), audioReferences: [nextAudio], selectedAudioId: nextAudio.id });
      await wait(() => document.querySelector('.audio-detail')?.dataset.audioId === 'next' && filter() && !filter().disabled);
      filter().click();
      await wait(() => [...document.querySelectorAll('.audio-info-toolbar button')].some(b => b.textContent === 'Cancel'));
      [...document.querySelectorAll('.audio-info-toolbar button')].find(b => b.textContent === 'Cancel').click();
      await wait(() => filter() && !filter().disabled);
      assert(document.querySelectorAll('.audio-band-lane').length === 1, 'Cancel does not publish incomplete bands');
      filter().click(); await wait(() => document.querySelectorAll('.audio-band-options input').length === 4);
      box('Mid').click();
      await new Promise(resolve => setTimeout(resolve, 100));
      checks.push('tabs retain playback and cached waveform; source switch releases audio; missing file handling, cancel and retry');
      return checks;
    })()`);
    const nativeWait = async expression => {
      for (let i = 0; i < 150; i++) {
        if (await window.webContents.executeJavaScript(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw new Error('Native interaction timed out: ' + expression);
    };
    const point = await window.webContents.executeJavaScript(`(() => {
      const box = [...document.querySelectorAll('.audio-band-options label')].find(l => l.textContent === 'Mid').querySelector('input');
      box.focus(); const rect = box.getBoundingClientRect(); return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), checked: box.checked };
    })()`);
    const pressSpace = () => {
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
    };
    window.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
    await new Promise(resolve => setTimeout(resolve, 50));
    pressSpace();
    await nativeWait(`!!document.querySelector('[aria-label="Pause preview"]')`);
    await nativeWait(`document.querySelectorAll('.audio-band-options input')[2].checked === ${point.checked}`);
    pressSpace(); await nativeWait(`!!document.querySelector('[aria-label="Play preview"]')`);
    window.webContents.sendInputEvent({ type: 'mouseMove', x: 100, y: 40 });
    await new Promise(resolve => setTimeout(resolve, 50));
    pressSpace(); await nativeWait(`document.querySelector('.transport button').getAttribute('aria-label') === 'Pause'`);
    await nativeWait(`!!document.querySelector('[aria-label="Pause preview"]') && document.querySelectorAll('.audio-band-options input')[2].checked === ${point.checked}`);
    pressSpace(); await nativeWait(`document.querySelector('.transport button').getAttribute('aria-label') === 'Play'`);
    result.push('native pointer movement and Space keydown/keyup route playback correctly and leave focused checkbox unchanged');
    const dragPoint = await window.webContents.executeJavaScript(`(() => {
      const timeline = document.querySelector('.audio-preview-timeline');
      const rect = timeline.getBoundingClientRect();
      for (let i = 0; i < 20; i++) timeline.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, altKey: true, clientX: rect.left, bubbles: true, cancelable: true }));
      return { x: Math.round(rect.left + 100), y: Math.round(rect.top + 70), seek: document.querySelector('.audio-detail').dataset.position, left: document.querySelector('.timeline-scroll').scrollLeft };
    })()`);
    await nativeWait(`!!document.querySelector('[aria-label="Audio waveform horizontal scroll"]')`);
    window.webContents.sendInputEvent({ type: 'mouseMove', x: dragPoint.x, y: dragPoint.y });
    window.webContents.sendInputEvent({ type: 'mouseDown', button: 'middle', x: dragPoint.x, y: dragPoint.y, clickCount: 1 });
    await nativeWait(`document.querySelector('.audio-preview-timeline').classList.contains('panning')`);
    window.webContents.sendInputEvent({ type: 'mouseMove', x: dragPoint.x - 80, y: dragPoint.y, modifiers: ['middleButtonDown'] });
    await nativeWait(`document.querySelector('.timeline-scroll').scrollLeft > ${dragPoint.left}`);
    // Continue past the panel edge: pointer capture must keep panning and release cleanly.
    window.webContents.sendInputEvent({ type: 'mouseMove', x: 200, y: dragPoint.y, modifiers: ['middleButtonDown'] });
    window.webContents.sendInputEvent({ type: 'mouseUp', button: 'middle', x: 200, y: dragPoint.y, clickCount: 1 });
    await nativeWait(`!document.querySelector('.audio-preview-timeline').classList.contains('panning')`);
    await nativeWait(`document.querySelector('.audio-detail').dataset.position === ${JSON.stringify(dragPoint.seek)}`);
    result.push('native middle-button drag pans across panel edge, releases capture and never seeks');
    const image = await window.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, 'audio-info-preview.png'), image.toPNG());
    console.log(JSON.stringify({ passed: result }, null, 2));
    app.exitCode = 0;
  } catch (error) { console.error(error); app.exitCode = 1; }
  finally { clearTimeout(timeout); window?.destroy(); await server?.close(); app.exit(app.exitCode || 0); }
});
