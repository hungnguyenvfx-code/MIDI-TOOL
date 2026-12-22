const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 90000);
  try {
    let savedText, audioBytes;
    ipcMain.handle('analyzer-test-save', (_event, payload) => { savedText=payload.text;return {filePath:'E:/analyzer-test.miditool'}; });
    ipcMain.handle('analyzer-test-open', () => ({filePath:'E:/analyzer-test.miditool',text:savedText}));
    ipcMain.handle('analyzer-test-audio', () => ({filePath:'E:/analyzer-test.wav',bytes:audioBytes,mimeType:'audio/wav'}));
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } }); await server.listen();
    window = new BrowserWindow({ show: false, width: 1500, height: 1050,
      webPreferences: { preload: path.join(__dirname, 'analyzer-preload.cjs'), backgroundThrottling: false, offscreen: true } });
    await window.loadURL(server.resolvedUrls.local[0]);
    const result = await window.webContents.executeJavaScript(`(async () => {
      const assert = (ok, text) => { if (!ok) throw new Error(text); };
      const wait = async predicate => { for (let i=0; i<1500; i++) { if (predicate()) return; await new Promise(r=>setTimeout(r,10)); } throw new Error('Timed out: '+predicate); };
      const settle = async () => { for (let i=0;i<4;i++) await new Promise(r=>requestAnimationFrame(r)); };
      const { analyzeBeats, beatMarkers } = await import('/src/lib/beatAnalysis.ts');
      const { splitAudioBands } = await import('/src/lib/audioBands.ts');
      const { buildWaveform } = await import('/src/lib/waveform.ts');
      const { drawColoredWaveform } = await import('/src/lib/coloredWaveform.ts');
      const makeBeat = (bpm, offset, seconds=28, rate=24000) => {
        const bands = Array.from({length:3},()=>[new Float32Array(seconds*rate)]);
        for (let beat=0; offset+beat*60/bpm<seconds-.1; beat++) {
          const at = Math.round((offset+beat*60/bpm)*rate);
          for (let i=0;i<rate*.1 && at+i<bands[0][0].length;i++) {
            const t=i/rate;
            bands[0][0][at+i] += (beat%4===0?.9:.4)*Math.sin(2*Math.PI*95*t)*Math.exp(-t*65);
            bands[1][0][at+i] += (beat%4===0?.12:.08)*Math.sin(2*Math.PI*1000*t)*Math.exp(-t*100);
          }
          const hat = Math.round((offset+(beat+.5)*60/bpm)*rate);
          for (let i=0;i<rate*.025 && hat+i<bands[2][0].length;i++) bands[2][0][hat+i]=.12*Math.sin(i*2.17)*Math.exp(-i/rate*200);
        }
        return bands;
      };
      const checks=[];
      const {verifyLowBeatGrid}=await import('/src/lib/lowBeatGrid.ts');
      const recoveryBands=makeBeat(120,.2,96);
      // Four-beat fills before repeated 32-beat kick returns. Wrong accent on
      // beat two must not shift the entire bar grid to that backbeat.
      for(let b=28;b<190;b+=32) recoveryBands[0][0].fill(0,Math.round((.2+b*.5)*24000),Math.round((.2+(b+4)*.5)*24000));
      const wrongGrid={version:1,bpm:120,beatOffsetSeconds:.2,downbeatSeconds:.7,beatsPerBar:4,beatUnit:4,confidence:.4,downbeatConfidence:.1,variableTempo:false};
      const recovered=verifyLowBeatGrid(wrongGrid,recoveryBands[0],24000);
      assert(Math.abs(recovered.downbeatSeconds-.2)<.02&&recovered.lowGridAnchors.length>=3,'Repeated Low recoveries repair one-beat bar-phase error');
      assert(verifyLowBeatGrid({...wrongGrid,manual:true},recoveryBands[0],24000).downbeatSeconds===.7,'Low verification preserves manual grid');
      assert(verifyLowBeatGrid(wrongGrid,makeBeat(120,.2,96)[0],24000).downbeatSeconds===.7,'Uniform kick train cannot invent unique bar phase');
      checks.push('Low recovery consensus repairs bar phase; uniform kicks and manual grids remain unchanged');
      for (const [bpm,offset] of [[90,.237],[120,.413],[128,.175],[172,.317],[123.45,.613]]) {
        const analysis=analyzeBeats(makeBeat(bpm,offset),24000);
        assert(analysis && Math.abs(analysis.bpm-bpm)<.15,'BPM '+bpm+': '+JSON.stringify(analysis));
        assert(Math.abs(analysis.downbeatSeconds-offset)<.025,'Downbeat '+bpm+': '+JSON.stringify(analysis));
        checks.push(bpm+' BPM / offset '+offset+' s detected: '+analysis.bpm+' BPM, 1.1 @ '+analysis.downbeatSeconds.toFixed(3));
      }
      assert(!analyzeBeats([[new Float32Array(24000*10)],[new Float32Array(24000*10)],[new Float32Array(24000*10)]],24000),'Silence has no invented BPM');
      const steady = Float32Array.from({ length: 24000*10 }, (_, i) => .3*Math.sin(2*Math.PI*1000*i/24000));
      assert(!analyzeBeats([[new Float32Array(steady.length)],[steady],[new Float32Array(steady.length)]],24000),'Sustained tone has no invented BPM');
      const irregular=Array.from({length:3},()=>[new Float32Array(24000*40)]);
      let randomSeed=1367;
      const random=()=>{randomSeed=(Math.imul(randomSeed,1664525)+1013904223)>>>0;return randomSeed/4294967296;};
      for(let t=.1;t<39.8;t+=.17+random()*.67) {
        const at=Math.round(t*24000),amplitude=.2+random()*.6;
        for(let i=0;i<2400;i++)irregular[0][0][at+i]+=amplitude*Math.sin(2*Math.PI*90*i/24000)*Math.exp(-i/24000*40);
      }
      assert(!analyzeBeats(irregular,24000),'Irregular Low attacks are not accepted by the beat consensus fallback');
      const long = analyzeBeats(makeBeat(126.37,.287,180,12000),12000);
      assert(long && Math.abs(long.bpm-126.37)<.03,'Three-minute tempo precision: '+JSON.stringify(long));
      const lastBeat = Math.floor((179-.287)*126.37/60);
      assert(Math.abs(long.downbeatSeconds+lastBeat*60/long.bpm-(.287+lastBeat*60/126.37))<.02,'Grid stays aligned at the end of a three-minute recording');
      const antiphase = makeBeat(110,.271).map(([channel])=>[channel,channel.map(x=>-x)]);
      const stereo = analyzeBeats(antiphase,24000);
      assert(stereo && Math.abs(stereo.bpm-110)<.1,'Stereo opposite-phase channels do not cancel onset analysis');
      const eighths=beatMarkers({bpm:60,downbeatSeconds:0,beatsPerBar:6,beatUnit:8},0,4,1000);
      assert(eighths.some(m=>m.label==='2.1' && m.seconds===3),'6/8 bar length respects beat denominator');
      checks.push('silence and sustained tone rejected; stereo opposite phase retained; 3-minute grid drift <20 ms; 6/8 ruler');
      const flat = makeBeat(120,.2);
      // Equal-strength kicks cannot uniquely identify beat 1 of a four-beat bar.
      for (let beat=0;.2+beat*.5<27.9;beat+=4) {
        const at=Math.round((.2+beat*.5)*24000);
        for(let i=0;i<2400 && at+i<flat[0][0].length;i++) flat[0][0][at+i]*=.4/.9;
      }
      assert(analyzeBeats(flat,24000).downbeatConfidence<.25,'Ambiguous downbeats are flagged for correction');
      const changing=makeBeat(110,.2), faster=makeBeat(143,.31);
      changing.forEach((channels,band)=>channels[0].set(faster[band][0].subarray(14*24000),14*24000));
      const variable=analyzeBeats(changing,24000);
      assert(!variable || variable.variableTempo,'Tempo change is flagged rather than presented as a stable full-song grid: '+JSON.stringify(variable));
      const toneRate=24000, tone=Float32Array.from({length:toneRate*3},(_,i)=>.5*Math.sin(2*Math.PI*[80,1000,8000][Math.floor(i/toneRate)]*i/toneRate));
      const toneBands=splitAudioBands([tone],toneRate);
      const source=new AudioBuffer({length:tone.length,sampleRate:toneRate,numberOfChannels:1});source.getChannelData(0).set(tone);
      const colorBuffers=toneBands.map(([values])=>{const b=new AudioBuffer({length:tone.length,sampleRate:toneRate,numberOfChannels:1});b.getChannelData(0).set(values);return b;});
      const sourceWaveform=buildWaveform([tone]), colorWaveforms=toneBands.map(buildWaveform);
      const surface=document.createElement('canvas');
      for(let band=0;band<3;band++) {
        drawColoredWaveform(surface,source,sourceWaveform,colorBuffers,colorWaveforms,800,150,(band+.1)/3,(band+.9)/3,[true,true,true],'rgb');
        const pixels=surface.getContext('2d').getImageData(0,0,surface.width,surface.height).data;
        const sums=[0,0,0];for(let i=0;i<pixels.length;i+=4) for(let c=0;c<3;c++) sums[c]+=pixels[i+c]*pixels[i+3];
        assert(sums.every((value,index)=>index===band||sums[band]>value*5),'RGB Low=red / Mid=green / Treble=blue: '+sums);
      }
      const timings=[];
      for(let i=0;i<20;i++) {
        const before=performance.now();
        drawColoredWaveform(surface,source,sourceWaveform,colorBuffers,colorWaveforms,1200,180,i%2?.5:0,i%2?.5001:1,[true,true,true],i%3?'rgb':'3band');
        timings.push(performance.now()-before);
      }
      timings.sort((a,b)=>a-b);
      checks.push('RGB pure-band color mapping; combined draw median '+timings[10].toFixed(1)+' ms / p95 '+timings[18].toFixed(1)+' ms at 1200x180');
      const markers=beatMarkers({bpm:120,downbeatSeconds:.413,beatsPerBar:4},0,5,1000);
      assert(markers.some(m=>m.label==='1.1' && Math.abs(m.seconds-.413)<1e-9),'Grid starts on detected downbeat');
      assert(markers.some(m=>m.label==='2.1' && Math.abs(m.seconds-2.413)<1e-9),'Four beats per bar');
      assert(beatMarkers({bpm:120,downbeatSeconds:.413,beatsPerBar:4},0,3600,1000).length<100,'Long-file marker virtualization');
      // Exercise real PCM decoding, background worker, atomic project synchronization and colored rendering.
      const rate=24000, bands=makeBeat(128,.375,28,rate), count=bands[0][0].length;
      const bytes=new ArrayBuffer(44+count*2), view=new DataView(bytes);
      const word=(at,s)=>{for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i));};
      word(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);word(8,'WAVE');word(12,'fmt ');view.setUint32(16,16,true);
      view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,count*2,true);
      for(let i=0;i<count;i++) view.setInt16(44+i*2,Math.max(-32767,Math.min(32767,bands.reduce((s,b)=>s+b[0][i],0)*32767)),true);
      const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      const {createEmptyProject}=await import('/src/lib/midi.ts');
      const audio={id:'analyzer',name:'128 BPM · downbeat 0.375 s.wav',sourceUrl:url,filePath:'',durationSeconds:28,offsetTicks:960,volume:.8,mute:false,solo:false};
      store.getState().setProject({...createEmptyProject(),audioReferences:[audio],selectedAudioId:audio.id});
      const analyzer=()=>[...document.querySelectorAll('.audio-info-toolbar button')].find(b=>b.getAttribute('aria-label')==='Analyzer Track');
      await wait(()=>analyzer()&&!analyzer().disabled);analyzer().click();
      await wait(()=>store.getState().project.audioReferences[0].analysis);await settle();
      const project=store.getState().project, analysis=project.audioReferences[0].analysis;
      assert(Math.abs(project.tempoBpm-128)<.15,'Worker applies detected BPM: '+JSON.stringify(analysis));
      assert(Math.abs(analysis.downbeatSeconds-.375)<.025,'Worker identifies first downbeat');
      assert(Math.abs(project.audioReferences[0].offsetTicks/project.ppq*60/project.tempoBpm-1)<1e-9,'Tempo adoption preserves audio offset in seconds');
      assert(Math.abs(project.gridOriginTicks-project.audioReferences[0].offsetTicks-analysis.downbeatSeconds*project.tempoBpm*project.ppq/60)<1e-7,'Global grid includes clip placement');
      assert(document.querySelectorAll('.audio-band-lane:not(.vocal-waveform-lane)').length===1&&document.querySelector('.vocal-waveform-lane'),'Combined band waveform plus separate Vocal lane');
      const retryVocal=document.querySelector('button[aria-label="Separate Vocal"]');
      assert(retryVocal&&!retryVocal.disabled,'Vocal failure leaves retry available');
      retryVocal.click();
      await wait(()=>[...document.querySelectorAll('.audio-info-error')].some(e=>e.textContent.includes('Bộ tách Vocal cần khởi động lại hoàn toàn')));
      checks.push('old Electron main / missing Vocal IPC gives full-restart guidance, retains bands/Cues and permits retry');
      assert(document.querySelector('.band-waveform').dataset.colorMode==='rgb','Default RGB colors');
      assert(document.querySelectorAll('.audio-detail .audio-time-ruler .downbeat').length>0,'Bar/beat ruler present');
      assert(document.querySelector('.ruler .analyzed-beat.downbeat'),'Track ruler synchronized to analysis');
      const mode=[...document.querySelectorAll('.waveform-mode button')].find(b=>b.textContent==='3 Band');mode.click();await settle();
      assert(document.querySelector('.band-waveform').dataset.colorMode==='3band','3 Band switch renders combined waveform');
      const low=[...document.querySelectorAll('.audio-band-options label')].find(l=>l.textContent==='Low');
      assert(low,'Bass renamed Low');low.querySelector('input').click();await settle();
      assert(!low.querySelector('input').checked,'Band mute retained in combined mode');
      const controls=[...document.querySelectorAll('.audio-grid-controls button')];
      controls.find(b=>b.textContent==='Set 1.1').click();await settle();
      assert(store.getState().project.audioReferences[0].analysis.downbeatSeconds===0,'Manual 1.1 at preview cursor');
      store.getState().undo();await settle();
      assert(Math.abs(store.getState().project.audioReferences[0].analysis.downbeatSeconds-.375)<.025,'Grid corrections undo atomically');
      const bpmInput=document.querySelector('[aria-label="Analyzed BPM"]');
      bpmInput.focus();bpmInput.value='64';bpmInput.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));await settle();
      assert(Math.abs(store.getState().project.tempoBpm-64)<.075,'BPM input updates project');
      store.getState().undo();await settle();
      checks.push('worker: BPM and phase applied atomically, clip seconds preserved; combined RGB / 3 Band, mute, grid ruler, manual 1.1 / BPM input and undo');
      assert(!analyzer().disabled,'Execute remains available for reanalysis');
      const NativeWorker=window.Worker;let analysisRuns=0;
      window.Worker=class extends NativeWorker{constructor(url,options){super(url,options);if(String(url).includes('audioBands.worker'))analysisRuns++;}};
      const saved=JSON.parse(JSON.stringify(store.getState().project));
      assert(saved.audioReferences[0].analyzerCache.pcm.length>0,'Project contains compressed band samples');
      const {unpackBands}=await import('/src/lib/analyzerCache.ts');
      const {loadAudioData}=await import('/src/lib/audioData.ts');
      const persisted=await unpackBands(saved.audioReferences[0].analyzerCache);
      const restoredSum=persisted[0][0][10000]+persisted[1][0][10000]+persisted[2][0][10000];
      assert(Math.abs(restoredSum-(await loadAudioData(url)).buffer.getChannelData(0)[10000])<1e-6,'Saved samples reconstruct original PCM exactly');
      saved.audioReferences[0].sourceUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
      store.getState().setProject(saved);await settle();
      await wait(()=>document.querySelector('.band-waveform')?.dataset.colorMode==='3band'&&document.querySelector('.audio-band-options'));await settle();
      assert(!analyzer().disabled&&analysisRuns===0,'Fresh audio URL restores bands without running Analyzer worker; Execute remains available');
      assert(!document.querySelectorAll('.audio-band-options input')[1].checked,'Saved band mute restored');
      assert(store.getState().project.audioReferences[0].analyzerSettings.colorMode==='3band','Saved color mode restored');
      assert(store.getState().project.gridOriginTicks===saved.gridOriginTicks && store.getState().project.audioReferences[0].analysis.bpm===saved.audioReferences[0].analysis.bpm,'Analysis and grid survive serialization/reload');
      const timeline=document.querySelector('.audio-preview-timeline'), rect=timeline.getBoundingClientRect();
      const rgb=[...document.querySelectorAll('.waveform-mode button')].find(b=>b.textContent==='RGB');rgb.click();
      document.querySelectorAll('.audio-band-options input')[1].click();await settle();
      for(let i=0;i<14;i++) timeline.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,altKey:true,bubbles:true,cancelable:true,clientX:rect.left+rect.width*.1}));
      await new Promise(r=>requestAnimationFrame(r));
      const detail=document.querySelector('.audio-detail'), canvas=document.querySelector('.band-waveform');
      assert(Math.abs(Number(canvas.dataset.from)-Number(detail.dataset.start))<1e-10 && Math.abs(Number(canvas.dataset.to)-Number(detail.dataset.start)-1/Number(detail.dataset.zoom))<1e-10,'Analyzed RGB zoom still paints final viewport in the same frame');
      await settle();
      const changed=JSON.parse(JSON.stringify(store.getState().project));
      view.setInt16(44+10000*2,12345,true);
      changed.audioReferences[0].sourceUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
      store.getState().setProject(changed);await settle();await wait(()=>analyzer()&&!analyzer().disabled);await settle();
      assert(!store.getState().project.audioReferences[0].analyzerCache&&!document.querySelector('.audio-band-options'),'Changed audio discards stale bands and re-enables Analyzer');
      const corrupt=JSON.parse(JSON.stringify(saved));corrupt.audioReferences[0].analyzerCache.pcm='corrupt';
      corrupt.audioReferences[0].sourceUrl=URL.createObjectURL(new Blob([new Uint8Array(await (await fetch(url)).arrayBuffer())],{type:'audio/wav'}));
      store.getState().setProject(corrupt);await settle();await wait(()=>analyzer()&&!analyzer().disabled);await settle();
      assert(!store.getState().project.audioReferences[0].analyzerCache,'Corrupt saved cache permits recovery via Analyzer');
      saved.audioReferences[0].sourceUrl=URL.createObjectURL(new Blob([await (await fetch(url)).arrayBuffer()],{type:'audio/wav'}));
      store.getState().setProject(saved);await settle();await wait(()=>document.querySelector('.audio-band-options'));await settle();
      checks.push('lossless project band cache, fresh-URL restore without reanalysis, saved colors/mutes/grid, changed-file invalidation and corrupt-cache recovery');
      return checks;
    })()`);
    audioBytes=await window.webContents.executeJavaScript(`(async()=>{
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      const audio=store.getState().project.audioReferences[0];
      store.setState(s=>({project:{...s.project,audioReferences:[{...audio,filePath:'E:/analyzer-test.wav'}]}}));
      return Array.from(new Uint8Array(await (await fetch(audio.sourceUrl)).arrayBuffer()));
    })()`);
    window.webContents.send('analyzer-test-menu','save-project');
    for(let i=0;i<100&&!savedText;i++)await new Promise(r=>setTimeout(r,20));
    if(!JSON.parse(savedText).project.audioReferences[0].analyzerCache?.pcm)throw new Error('Save Project omitted Analyzer cache');
    window.webContents.send('analyzer-test-menu','new-project');
    await new Promise(r=>setTimeout(r,100));
    window.webContents.send('analyzer-test-menu','open-project');
    await window.webContents.executeJavaScript(`(async()=>{
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      for(let i=0;i<500;i++){
        if(document.querySelector('.audio-band-options')&&store.getState().status.startsWith('Project opened:'))return;
        await new Promise(r=>setTimeout(r,20));
      }
      throw new Error('Open Project did not restore Analyzer bands');
    })()`);
    result.push('App Save Project / New Project / Open Project restores embedded Analyzer data through the file API');
    fs.writeFileSync(path.join(__dirname, 'analyzer-preview.png'), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`(async()=>{[...document.querySelectorAll('.waveform-mode button')].find(b=>b.textContent==='3 Band').click();for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));})()`);
    fs.writeFileSync(path.join(__dirname, 'analyzer-3band-preview.png'), (await window.webContents.capturePage()).toPNG());
    console.log(JSON.stringify({ passed: result }, null, 2)); app.exitCode=0;
  } catch(error) { console.error(error);app.exitCode=1; }
  finally { clearTimeout(timeout); window?.destroy();await server?.close();app.exit(app.exitCode||0); }
});
