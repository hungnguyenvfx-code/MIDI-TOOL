const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { registerVocalSeparation, separateVocal, cancelVocal } = require('../dist-electron/vocalSeparation');
registerVocalSeparation();
require('../dist-electron/fastVoice').registerFastVoice();
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 25 * 60 * 1000);
  try {
    const input = process.argv[2];
    if (!input) throw new Error('Usage: npm run test:vocal -- <audio file>');
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } }); await server.listen();
    window = new BrowserWindow({ show: false, width: 1500, height: 1050, webPreferences: {
      preload: path.join(__dirname, '../dist-electron/preload.js'), backgroundThrottling: false, offscreen: true
    } });
    window.webContents.on('console-message', (_e, _level, message) => { if (message.startsWith('Vocal test:')) console.log(message); });
    await window.loadURL(server.resolvedUrls.local[0]);
    const result = await window.webContents.executeJavaScript(`(async()=>{
      const assert=(ok,message)=>{if(!ok)throw Error(message)};
      const wait=async fn=>{for(let i=0;i<14000;i++){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+fn)};
      const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>requestAnimationFrame(r))};
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      const {createEmptyProject}=await import('/src/lib/midi.ts');
      const {loadAudioData}=await import('/src/lib/audioData.ts');
      const {encodeVocalInput}=await import('/src/lib/vocalAudio.ts');
      const blob=await(await fetch(${JSON.stringify('data:audio/mpeg;base64,' + fs.readFileSync(input).toString('base64'))})).blob();
      const url=URL.createObjectURL(blob),original=await loadAudioData(url);
      const audio={id:'vocal-test',name:${JSON.stringify(path.basename(input))},filePath:'',sourceUrl:url,durationSeconds:original.buffer.duration,offsetTicks:1920,volume:.8,mute:false,solo:false};
      store.getState().setProject({...createEmptyProject(),audioReferences:[audio],selectedAudioId:audio.id});
      const analyzer=()=>[...document.querySelectorAll('.audio-info-toolbar button')].find(b=>b.getAttribute('aria-label')==='Analyzer Track');
      await wait(()=>analyzer()&&!analyzer().disabled);analyzer().click();
      await wait(()=>store.getState().project.audioReferences[0].analysis?.sections?.length);
      let before=JSON.stringify(store.getState().project.audioReferences[0].analysis.sections);
      const cueGeometry=items=>JSON.stringify(items.map(s=>[s.startSeconds,s.endSeconds,s.beats]));
      const initialGeometry=cueGeometry(JSON.parse(before));
      assert(JSON.parse(before).slice(0,2).every(s=>s.label!=='Drop'),'Opening phrases are not premature Drop anchors');
      console.log('Vocal test: bands/Cues ready, waiting for AI vocal');
      const separate=()=>document.querySelector('button[aria-label="Separate Vocal"]');
      await wait(()=>separate()&&!separate().disabled);separate().click();
      await wait(()=>document.querySelector('.vocal-waveform-lane[data-ready="true"]')||document.querySelector('.audio-info-error')?.textContent.includes('Vocal:'));
      assert(document.querySelector('.vocal-waveform-lane[data-ready="true"]'),document.querySelector('.audio-info-error')?.textContent||'Vocal not ready');
      await wait(()=>store.getState().project.audioReferences[0].analysis.musicType?.voiceSource==='stem');
      assert(initialGeometry===cueGeometry(store.getState().project.audioReferences[0].analysis.sections),'Vocal type validation must not modify Cues');
      before=JSON.stringify(store.getState().project.audioReferences[0].analysis.sections);
      const musicType=store.getState().project.audioReferences[0].analysis.musicType;
      assert(document.querySelector('[data-testid="music-type"]').textContent.includes('Type'),'Inspector shows Type tag');
      console.log('Vocal test: Type '+JSON.stringify(musicType));
      const naming=document.querySelector('button[aria-label="Name Section"]');
      assert(naming&&!naming.disabled,'Manual section naming available beside Solo Vocal');
      naming.click();await wait(()=>store.getState().project.audioReferences[0].analysis.sections.every(s=>s.naming));await settle();
      const named=store.getState().project.audioReferences[0].analysis.sections;
      console.log('Vocal test: labels '+JSON.stringify(named.map(s=>s.label)));
      if(${JSON.stringify(path.basename(input))}==='Astral Projection.mp3') {
        assert(JSON.stringify(named.map(s=>s.label))===JSON.stringify(['Verse','Verse','Chorus','Drop','Drop','Outro','End']),'Astral vocal opening is Verse, roll is Chorus and final continuation is Outro');
        assert(named.slice(0,-1).every(s=>Math.abs(s.beats-32)<.01),'Astral musical phrases are all 32 beats');
        assert(JSON.stringify(named.map(s=>Math.round(s.startBar)))===JSON.stringify([1,9,17,25,33,41,49]),'Astral keeps established 32-beat Cue phase through fill');
        const initial=JSON.parse(before);
        assert(initial.length===7&&initial[2].label==='Chorus'&&!initial[2].dropAnchor,'Analyzer identifies spectral Build Up before manual naming');
        assert(initial[3].dropAnchor&&initial[4].dropAnchor&&!initial[5].dropAnchor,'Analyzer anchors exactly two Drops before final continuation');
        assert(JSON.stringify(initial[2].buildUpRhythm.subdivisions.slice(0,3))===JSON.stringify([1,2,4]),'Measured Treble periodicity doubles then quadruples');
        assert(named[6].endCue&&!document.querySelector('button[aria-label="Cue 8"]'),'Astral fading tail is End with no later section');
      }
      if(${JSON.stringify(path.basename(input))}==='Rivals BounceZ Version (audio).mp3') {
        assert(JSON.stringify(named.map(s=>s.label))===JSON.stringify(['Intro','Intro','Break Down','Bridge','Build Up','Drop','Drop','End']),'Rival instrumental Breakdown / Bridge and repeated Drop');
        assert(named.slice(0,-1).every(s=>Math.abs(s.beats-32)<.01),'Rival fragments 16+12+4 become one complete 32-beat phrase');
        const initial=JSON.parse(before);
        assert(initial.length===8&&initial[5].dropAnchor&&initial[6].dropAnchor,'Stage 1 repairs phrases and establishes both final Low anchors');
      }
      if(${JSON.stringify(path.basename(input))}==='PartyRockAnthem_LMFAO_bestcut.mp3') {
        assert(JSON.stringify(named.map(s=>s.label))===JSON.stringify(['Intro','Chorus','Drop','Verse','Verse','Chorus','Chorus','Unknown','Drop']),'Party Rock repeated Verse, two-stage vocal Chorus and genuine off-grid gap survive');
        const validated=JSON.parse(before);
        assert(validated[3].label==='Verse'&&validated[4].label==='Verse'&&validated[1].label==='Chorus'&&validated[5].label==='Chorus'&&validated[6].label==='Chorus','Analyzer corrects provisional Drops after Vocal, before Name Section');
        assert(musicType.type==='hybrid','Party Rock is Hybrid Type');
      }
      const {normalizeEndSections}=await import('/src/lib/endCue.ts');
      const geometry=sections=>JSON.stringify(sections.map(({label,naming,...rest})=>rest));
      assert(geometry(named)===geometry(normalizeEndSections(JSON.parse(before),store.getState().project.audioReferences[0].analysis)),'Naming preserves musical Cues and only consolidates the short End tail');
      if(${JSON.stringify(path.basename(input))}==='2PhutHon_Phao.mp3') {
        console.log('Vocal test: Hybrid opening evidence '+JSON.stringify(named.slice(0,2).map(s=>s.naming)));
        assert(named[0].label==='Verse'&&named[1].label==='Verse','Hybrid full-vocal opening phrases before Chorus are Verse');
        const validated=JSON.parse(before);
        assert(validated[0].label==='Verse'&&validated[1].label==='Verse','Analyzer validates opening Verse after Vocal before manual naming');
        assert(named.length===7&&named[6].label==='End'&&named[6].endCue,'End replaces section 7 and absorbs former Unknown section 8');
        assert(!document.querySelector('button[aria-label="Cue 8"]'),'No Cue/section after End');
        document.querySelector('button[aria-label="Cue End"]').click();await settle();
        assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-named[6].startSeconds)<.001,'End Cue seeks the start of original section 7');
      }
      console.log('Vocal test: section names '+JSON.stringify(named.map(s=>({label:s.label,start:s.startSeconds,...s.naming}))));
      const historyLength=store.getState().history.length;
      naming.click();await wait(()=>store.getState().history.length===historyLength+1);await settle();
      assert(JSON.stringify(named)===JSON.stringify(store.getState().project.audioReferences[0].analysis.sections),'Naming is deterministic on repeated clicks');
      store.getState().undo();store.getState().undo();await settle();
      assert(before===JSON.stringify(store.getState().project.audioReferences[0].analysis.sections),'Naming undo restores original names in one step per click');
      store.getState().redo();await settle();
      assert(JSON.stringify(named)===JSON.stringify(store.getState().project.audioReferences[0].analysis.sections),'Naming redo restores labels and evidence');
      store.getState().setZoom(.05);await settle();
      const solo=document.querySelector('button[aria-label="Solo Vocal"]');solo.click();await settle();
      assert(solo.getAttribute('aria-pressed')==='true','Solo Vocal enabled');
      document.querySelector('button[aria-label="Play preview"]').click();await wait(()=>store.getState().previewPlaying);
      document.querySelector('button[aria-label="Cue 3"]').click();await settle();
      assert(!store.getState().previewPlaying,'Cue stops Solo playback');
      const cue=store.getState().project.audioReferences[0].analysis.sections[2];
      assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-cue.startSeconds)<.001,'Vocal shares Cue cursor and clip offset');
      solo.click();await settle();assert(solo.getAttribute('aria-pressed')==='false','Return to band mix');
      const cached=await window.midiTool.separateVocal({requestId:crypto.randomUUID(),sourceHash:original.sourceHash,cacheOnly:true});
      assert(cached?.cached,'Completed vocal restored from disk without inference');
      const context=new AudioContext({sampleRate:original.buffer.sampleRate});
      const vocal=await context.decodeAudioData(new Uint8Array(cached.bytes).buffer);await context.close();
      assert(vocal.length===original.buffer.length,'Sample-exact duration after resampling');
      let power=0,difference=0,peak=0;
      for(let c=0;c<vocal.numberOfChannels;c++){const v=vocal.getChannelData(c),mix=original.buffer.getChannelData(Math.min(c,original.buffer.numberOfChannels-1));for(let i=0;i<v.length;i++){assert(Number.isFinite(v[i]),'Finite vocal samples');power+=v[i]*v[i];difference+=(v[i]-mix[i])**2;peak=Math.max(peak,Math.abs(v[i]));}}
      assert(power>1e-6&&difference>power*.01,'Nonempty actual separated signal, not copied mix');
      const saved=JSON.parse(JSON.stringify(store.getState().project));saved.audioReferences[0].sourceUrl=URL.createObjectURL(blob);
      store.getState().setProject(saved);await settle();
      await wait(()=>document.querySelector('button[aria-label="Separate Vocal"]')&&!document.querySelector('button[aria-label="Separate Vocal"]').disabled);
      document.querySelector('button[aria-label="Separate Vocal"]').click();
      await wait(()=>document.querySelector('.vocal-waveform-lane[data-ready="true"]')&&store.getState().project.audioReferences[0].analysis.musicType?.voiceSource==='stem');await settle();
      assert(JSON.stringify(named)===JSON.stringify(store.getState().project.audioReferences[0].analysis.sections),'Section names and evidence survive JSON project reload and Vocal restoration');
      assert(JSON.stringify(musicType)===JSON.stringify(store.getState().project.audioReferences[0].analysis.musicType),'Type evidence survives project reload');
      return {sourceHash:original.sourceHash,duration:original.buffer.duration,peak,rms:Math.sqrt(power/(vocal.length*vocal.numberOfChannels)),model:cached.model,
        sectionNames:named.map(s=>({label:s.label,startSeconds:s.startSeconds,metrics:s.naming}))};
    })()`);
    console.log('Vocal test: inference, stereo length, cache, Solo and Cue alignment passed', result);
    const cached = await separateVocal(window.webContents, { requestId: 'test-cache', sourceHash: result.sourceHash, cacheOnly: true });
    const folder = path.join(__dirname, 'vocal-output'); fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'vocals.wav'), cached.bytes);
    fs.writeFileSync(path.join(folder, 'result.json'), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(folder, 'preview.png'), (await window.webContents.capturePage()).toPNG());
    const changed = await separateVocal(window.webContents, { requestId: 'test-changed', sourceHash: 'f'.repeat(64), cacheOnly: true });
    assert.equal(changed, null, 'Different source cannot restore old vocal');
    const running = separateVocal(window.webContents, { requestId: 'test-cancel', sourceHash: 'e'.repeat(64), wav: new Uint8Array(cached.bytes).buffer });
    setTimeout(() => cancelVocal(window.webContents.id, 'test-cancel'), 500);
    await assert.rejects(running, /cancelled/);
    assert.equal(await separateVocal(window.webContents, { requestId: 'test-after-cancel', sourceHash: 'e'.repeat(64), cacheOnly: true }), null);
    console.log('Vocal test: source isolation and cancellation leave no partial cache');
  } catch (error) { console.error(error); app.exitCode = 1; }
  clearTimeout(timeout); window?.destroy(); await server?.close(); app.exit(app.exitCode || 0);
});
