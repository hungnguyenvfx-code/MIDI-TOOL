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
        for (let i = 0; i < 500; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
        throw new Error('Timed out: ' + predicate.toString());
      };
      const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve)); };
      const { buildWaveform, sampleRange, drawWaveform } = await import('/src/lib/waveform.ts');
      const samples = Float32Array.from({ length: 19437 }, (_, i) => .4 * Math.sin(i * .37));
      samples[0] = -.95; samples[127] = .98; samples[19436] = -.99;
      const levels = buildWaveform([samples, samples.map(x => -x)]);
      for (let i = 0; i < 1000; i++) {
        const first = (i * 7919) % samples.length;
        const last = Math.min(samples.length, first + 1 + i * 199 % 6000);
        const expected = [Infinity, -Infinity];
        for (let j = first; j < last; j++) { expected[0] = Math.min(expected[0], samples[j]); expected[1] = Math.max(expected[1], samples[j]); }
        const actual = sampleRange(samples, levels[0], first, last);
        assert(actual[0] === expected[0] && actual[1] === expected[1], 'Exact extrema, transients and partial final blocks');
      }
      const checks = ['signed min/max hierarchy preserves all transients, stereo phase, partial final blocks and exact range extrema'];
      const rate = 48000, seconds = 120, count = rate * seconds;
      const bytes = new ArrayBuffer(44 + count * 2), view = new DataView(bytes);
      const word = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
      word(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); word(8, 'WAVE'); word(12, 'fmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      word(36, 'data'); view.setUint32(40, count * 2, true);
      for (let i = 0; i < count; i++) {
        const t = i / rate;
        const amplitude = .2 + .5 * Math.exp(-((t * 2) % 1) * 7);
        view.setInt16(44 + i * 2, 32767 * amplitude * (Math.sin(2 * Math.PI * 110 * t) * .7 + Math.sin(2 * Math.PI * 2200 * t) * .3), true);
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      const { useEditorStore: store } = await import('/src/store/editorStore.ts');
      const { createEmptyProject } = await import('/src/lib/midi.ts');
      const { loadAudioData } = await import('/src/lib/audioData.ts');
      const { maxHorizontalZoom, ticksToPixels, secondsToTicks } = await import('/src/lib/music.ts');
      const audio = { id: 'long', name: '120-second rendering regression.wav', sourceUrl: url, filePath: '', durationSeconds: seconds, offsetTicks: 960, volume: .8, mute: false, solo: false };
      store.getState().setProject({ ...createEmptyProject(), audioReferences: [audio], selectedAudioId: audio.id });
      await wait(() => document.querySelector('.band-waveform') && !document.querySelector('.audio-waveform-status'));
      const data = await loadAudioData(url);
      assert(await loadAudioData(url) === data, 'Shared decoded audio cache');
      const scroller = document.querySelector('.timeline-scroll');
      const canvas = () => document.querySelector('.waveform-canvas');
      store.getState().setZoom(6); await settle();
      assert(document.querySelector('.audio-waveform').clientWidth > 100000, 'Reproduce original huge canvas case');
      const hasInk = element => {
        const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
        let count = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] && Math.abs(Math.floor(i / 4 / element.width) - element.height / 2) > 4) count++;
        return count > element.width / 3;
      };
      assert(canvas().width <= scroller.clientWidth * 2 + 2 && hasInk(canvas()), 'Visible canvas bounded and nonblank at old maximum zoom');
      scroller.scrollLeft = scroller.scrollWidth * .55; await settle();
      assert(hasInk(canvas()), 'Middle of long clip remains visible after panning');
      store.getState().setZoom(maxHorizontalZoom(store.getState().project)); await settle();
      const project = store.getState().project;
      scroller.scrollLeft = ticksToPixels(secondsToTicks(60, project.tempoBpm, project.ppq) + audio.offsetTicks, project.zoom, project.ppq);
      await settle();
      assert(scroller.scrollWidth <= 8_001_000, 'Virtual extent stays within Chromium layout limits');
      assert(canvas().dataset.renderMode === 'samples' && hasInk(canvas()), 'Track deepest zoom draws actual PCM sample trace');
      assert(canvas().width <= scroller.clientWidth * 2 + 2, 'Track sample trace canvas remains viewport-sized');
      const cachedCanvas = canvas();
      const oldWidth = cachedCanvas.width;
      const assertCurrentRange = () => {
        const clip = document.querySelector('.waveform-canvas-wrap').getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        const from = Math.max(0, view.left - clip.left) / clip.width;
        const to = Math.min(clip.width, view.left + scroller.clientWidth - clip.left) / clip.width;
        if (to <= from) { assert(canvas().style.display === 'none', 'Offscreen clips hide in the same frame'); return; }
        assert(Math.abs(Number(canvas().dataset.from) - from) < 1e-10 && Math.abs(Number(canvas().dataset.to) - to) < 1e-10,
          'Waveform sample range matches final zoom and scroll in the very first animation frame: ' + JSON.stringify({ from, to, actualFrom: canvas().dataset.from, actualTo: canvas().dataset.to }));
        assert(canvas().parentElement.classList.contains('timeline-waveform-overlay'), 'Canvas stays outside the large scrolling clip');
      };
      for (let i = 0; i < 24; i++) {
        const bounds = scroller.getBoundingClientRect();
        for (let j = 0; j < 3; j++) scroller.dispatchEvent(new WheelEvent('wheel', {
          deltaY: i % 2 ? -100 : 100, altKey: true, bubbles: true, cancelable: true,
          clientX: bounds.left + bounds.width * .6
        }));
        await new Promise(resolve => requestAnimationFrame(resolve));
        assertCurrentRange();
      }
      // At scrollLeft=0, a zoom still needs a paint even though no scroll event fires.
      store.getState().setZoom(.5); await settle();
      scroller.scrollLeft = 0; await settle();
      const bounds = scroller.getBoundingClientRect();
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, altKey: true, bubbles: true,
        cancelable: true, clientX: bounds.left }));
      await new Promise(resolve => requestAnimationFrame(resolve));
      assertCurrentRange();
      assert(canvas().style.display !== 'none' && scroller.scrollLeft === 0, 'Unchanged-scroll zoom regression uses a visible clip');
      checks.push('rapid Alt-wheel bursts repaint the final sample range in the same frame, including unchanged scroll offsets');
      scroller.scrollLeft = ticksToPixels(secondsToTicks(60, project.tempoBpm, project.ppq) + audio.offsetTicks, store.getState().project.zoom, project.ppq);
      await settle();
      store.getState().setPlayheadTicks(60000); await settle();
      assert(canvas() === cachedCanvas && canvas().width === oldWidth, 'Playback updates preserve waveform surface');
      const marker = label => document.querySelector('[aria-label="' + label + '"]');
      assert(Number(marker('Track scrollbar playhead').dataset.position) > .1, 'Track red scrollbar marker follows project cursor');
      const timeline = document.querySelector('.audio-preview-timeline'), rect = timeline.getBoundingClientRect();
      const wheel = (deltaY, shiftKey = false) => timeline.dispatchEvent(new WheelEvent('wheel', { deltaY, shiftKey, altKey: !shiftKey, clientX: rect.left + rect.width / 2, bubbles: true, cancelable: true }));
      for (let i = 0; i < 180; i++) wheel(-100);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const detail = document.querySelector('.audio-detail');
      const band = document.querySelector('.band-waveform');
      assert(Math.abs(Number(band.dataset.from) - Number(detail.dataset.start)) < 1e-10 &&
        Math.abs(Number(band.dataset.to) - Number(detail.dataset.start) - 1 / Number(detail.dataset.zoom)) < 1e-10,
        'Audio Info waveform and zoom geometry commit in the same frame');
      checks.push('Audio Info rapid zoom commits ruler and waveform together before paint');
      assert(document.querySelector('.band-waveform').dataset.renderMode === 'samples', 'Audio Info deepest zoom draws actual samples');
      assert(hasInk(document.querySelector('.band-waveform')), 'Audio Info detailed waveform has visible ink');
      assert(!document.querySelector('.audio-preview-seek') && !document.querySelector('.audio-preview-pan'), 'No legacy scroll/seek sliders');
      const bar = marker('Audio waveform horizontal scroll');
      assert(bar.tagName === 'DIV' && getComputedStyle(bar).overflowX === 'scroll', 'Audio Info uses native horizontal scrollbar');
      const projectBar = getComputedStyle(scroller, '::-webkit-scrollbar-thumb');
      const audioBar = getComputedStyle(bar, '::-webkit-scrollbar-thumb');
      assert(projectBar.backgroundColor === audioBar.backgroundColor && projectBar.borderRadius === audioBar.borderRadius, 'Native scrollbar styling matches track layer');
      const oldStart = Number(document.querySelector('.audio-detail').dataset.start);
      const positionBeforePan = Number(document.querySelector('.audio-detail').dataset.position);
      bar.scrollLeft = bar.scrollWidth * .7;
      await wait(() => Number(document.querySelector('.audio-detail').dataset.start) > oldStart);
      const beforeSeek = Number(document.querySelector('.audio-detail').dataset.position);
      assert(beforeSeek === positionBeforePan, 'Scrollbar pans without seeking');
      timeline.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: rect.left + rect.width / 2, clientY: rect.top + 50, bubbles: true }));
      await settle();
      assert(Number(marker('Audio preview scrollbar playhead').dataset.position) > .65, 'Audio Info red marker follows own seek position');
      const mainPosition = marker('Track scrollbar playhead').dataset.position;
      document.querySelector('[aria-label="Play preview"]').click();
      await wait(() => document.querySelector('[aria-label="Pause preview"]'));
      const markerStart = Number(marker('Audio preview scrollbar playhead').dataset.position);
      await new Promise(resolve => setTimeout(resolve, 120));
      assert(Number(marker('Audio preview scrollbar playhead').dataset.position) > markerStart, 'Red marker runs during playback');
      assert(Number(marker('Track scrollbar playhead').dataset.position) > Number(mainPosition), 'Preview playback advances Track scrollbar marker');
      document.querySelector('[aria-label="Pause preview"]').click();
      // Profile repeated full-song and sample views against the cached hierarchy.
      const surface = document.createElement('canvas');
      const fresh = document.createElement('canvas');
      drawWaveform(surface, data.buffer, data.waveform, 1200, 150, 0, 1, '#37cf7d');
      drawWaveform(surface, data.buffer, data.waveform, 1200, 150, .5, .5001, '#37cf7d');
      drawWaveform(fresh, data.buffer, data.waveform, 1200, 150, .5, .5001, '#37cf7d');
      const oldPixels = surface.getContext('2d').getImageData(0, 0, surface.width, surface.height).data;
      const freshPixels = fresh.getContext('2d').getImageData(0, 0, fresh.width, fresh.height).data;
      assert(oldPixels.every((value, index) => value === freshPixels[index]), 'Reused canvas clears every old pixel and matches a fresh draw');
      checks.push('same-size canvas redraw clears the old waveform without ghost pixels');
      const timings = [];
      for (let i = 0; i < 20; i++) {
        const from = i % 2 ? .5 : 0, to = i % 2 ? .5001 : 1;
        const before = performance.now();
        drawWaveform(surface, data.buffer, data.waveform, 1200, 150, from, to, '#37cf7d');
        timings.push(performance.now() - before);
      }
      timings.sort((a, b) => a - b);
      checks.push('120-second audio: nonblank at old/new max zoom, viewport-sized canvas, accurate sample traces and panning at middle of file');
      checks.push('matching native scrollbar, no seek slider, red markers share playback time including clip offset');
      checks.push('cached waveform draw timing: median ' + timings[10].toFixed(1) + ' ms, p95 ' + timings[18].toFixed(1) + ' ms (1200×150 px)');
      return checks;
    })()`);
    const image = await window.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, 'waveform-detail-preview.png'), image.toPNG());
    console.log(JSON.stringify({ passed: result }, null, 2)); app.exitCode = 0;
  } catch (error) { console.error(error); app.exitCode = 1; }
  finally { clearTimeout(timeout); window?.destroy(); await server?.close(); app.exit(app.exitCode || 0); }
});
