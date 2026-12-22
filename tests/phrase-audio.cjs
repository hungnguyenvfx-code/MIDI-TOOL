const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const source = process.argv[2];
if (!source) throw new Error('Usage: electron tests/phrase-audio.cjs <audio file>');
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 120000);
  try {
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } }); await server.listen();
    window = new BrowserWindow({ show: false, width: 1500, height: 1050,
      webPreferences: { preload: path.join(__dirname, 'analyzer-preload.cjs'), backgroundThrottling: false, offscreen: true } });
    await window.loadURL(server.resolvedUrls.local[0]);
    const dataUrl = 'data:audio/mpeg;base64,' + fs.readFileSync(source).toString('base64');
    const result = await window.webContents.executeJavaScript(`(async () => {
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      const {createEmptyProject}=await import('/src/lib/midi.ts');
      const {SECTION_ANALYSIS_VERSION}=await import('/src/lib/sectionAnalysis.ts');
      const url=URL.createObjectURL(await (await fetch(${JSON.stringify(dataUrl)})).blob());
      const ctx=new AudioContext();const buffer=await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());await ctx.close();
      const audio={id:'real-phrase',name:${JSON.stringify(path.basename(source))},filePath:'',sourceUrl:url,durationSeconds:buffer.duration,offsetTicks:0,volume:.8,mute:false,solo:false};
      store.getState().setProject({...createEmptyProject(),audioReferences:[audio],selectedAudioId:audio.id});
      const wait=async predicate=>{for(let i=0;i<5000;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw new Error('Timeout '+predicate);};
      const analyzer=()=>[...document.querySelectorAll('.audio-info-toolbar button')].find(b=>b.getAttribute('aria-label')==='Analyzer Track');
      await wait(()=>analyzer()&&!analyzer().disabled);analyzer().click();
      await wait(()=>store.getState().project.audioReferences[0].analysis?.sectionVersion===SECTION_ANALYSIS_VERSION);
      store.getState().setZoom(.05);for(let i=0;i<5;i++)await new Promise(r=>requestAnimationFrame(r));
      const sections=store.getState().project.audioReferences[0].analysis.sections;
      for (let i=0;i<sections.length;i++) {
        document.querySelector('button[aria-label="Cue '+(i+1)+'"]').click();
        for(let frame=0;frame<3;frame++)await new Promise(r=>requestAnimationFrame(r));
        if(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-sections[i].startSeconds)>.001)throw new Error('Real-audio Cue '+(i+1)+' did not seek to section');
      }
      const endButton=document.querySelector('button[aria-label="Cue End"]');
      if(endButton){
        endButton.click();for(let frame=0;frame<3;frame++)await new Promise(r=>requestAnimationFrame(r));
        const {getEndCue}=await import('/src/lib/endCue.ts');
        const expected=getEndCue(sections,store.getState().project.audioReferences[0].analysis);
        if(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-expected.startSeconds)>.001)throw new Error('Cue End seek failed');
        if(${process.argv.includes('--party-rock-regression')}&&Math.abs(expected.startSeconds-113.5692308)>.03)throw new Error('Wrong inferred section 9 first beat');
      }else if(${process.argv.includes('--party-rock-regression')})throw new Error('Missing Cue End');
      return store.getState().project.audioReferences[0].analysis;
    })()`);
    if (process.argv.includes('--party-rock-regression')) {
      const expected=[.0394195,7.4240349,22.1932657,36.9624965,51.7317272,66.500958,81.2701888,96.0394195,98.8];
      for (let index=0;index<expected.length;index++) {
        if (Math.abs(result.sections[index]?.startSeconds-expected[index])>.03 || !result.sections[index]) throw new Error('Party Rock Cue '+(index+1)+' moved: '+JSON.stringify(result.sections));
      }
      if (result.sections[0].beats!==16 || result.sections[1].beats!==32 || result.sections[1].boundaryKind!=='inferred') throw new Error('Intro must count backwards 32 from trusted Cue and leave separate 16');
      if(result.sections.some(s=>s.label!=='Unknown'&&s.beats!==16&&s.beats!==32))throw new Error('Nonstandard musical phrase length');
      for(const index of [2,3,4,6,8])if(!result.sections[index].lowAnchor||result.sections[index].boundaryKind!=='confirmed')throw new Error('Strong kick section missing Low anchor: '+index);
      if(result.sections[0].lowAnchor||result.sections[1].lowAnchor||result.sections[5].lowAnchor)throw new Error('Kickless phrases cannot be Low anchors');
      if (!result.sections.some(s=>Math.abs(s.startSeconds-81.27019)<.03)) throw new Error('Missing kick-density split in long fifth section');
      const gap=result.sections.find(s=>s.label==='Unknown');
      if (!gap || Math.abs(gap.startSeconds-96.03942)>.03 || Math.abs(gap.endSeconds-98.8)>.04) throw new Error('Expected measured kickless lead-in before recovered Cue');
      const recovered=result.sections.find(s=>Math.abs(s.startSeconds-98.8)<.04);
      if (!recovered || Math.abs(recovered.localPhraseOriginSeconds-98.8)>.04 || Math.abs(recovered.endSeconds-113.5692308)>.03) throw new Error('Recovered kick must anchor final complete phrase before encoding tail');
    }
    fs.writeFileSync(path.join(__dirname,'phrase-audio-result.json'),JSON.stringify(result,null,2));
    fs.writeFileSync(path.join(__dirname,'phrase-audio-preview.png'),(await window.webContents.capturePage()).toPNG());
    console.log(JSON.stringify(result,null,2));
  } catch(error) { console.error(error);app.exitCode=1; }
  clearTimeout(timeout);window?.destroy();await server?.close();app.exit(app.exitCode||0);
});
