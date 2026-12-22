const {app,BrowserWindow}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
app.whenReady().then(async()=>{
  let server,window;
  const timeout=setTimeout(()=>app.exit(1),120000);
  try {
    if(process.argv.length<3)throw Error('Usage: npm run test:beat-regression -- <audio file> [more audio files]');
    const {createServer}=await import('vite');
    server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen();
    window=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,preload:path.join(__dirname,'viewport-preload.cjs')}});
    await window.loadURL(server.resolvedUrls.local[0]);
    for(const file of process.argv.slice(2)) {
      const result=await window.webContents.executeJavaScript(`(async()=>{
        const check=(ok,msg)=>{if(!ok)throw Error(msg)};
        const wait=async fn=>{for(let i=0;i<6000;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('Timeout '+fn)};
        const {useEditorStore:store}=await import('/src/store/editorStore.ts');
        const {createEmptyProject}=await import('/src/lib/midi.ts');
        const {loadAudioData}=await import('/src/lib/audioData.ts');
        const blob=await(await fetch(${JSON.stringify('data:audio/mpeg;base64,'+fs.readFileSync(file).toString('base64'))})).blob();
        const url=URL.createObjectURL(blob),{buffer}=await loadAudioData(url);
        store.getState().setProject({...createEmptyProject(),audioReferences:[{id:'beat-regression',name:${JSON.stringify(path.basename(file))},
          sourceUrl:url,filePath:'',offsetTicks:0,durationSeconds:buffer.duration,volume:.8,mute:false,solo:false}],selectedAudioId:'beat-regression'});
        const analyzer=()=>[...document.querySelectorAll('.audio-info-toolbar button')].find(b=>b.getAttribute('aria-label')==='Analyzer Track');
        await wait(()=>analyzer()&&!analyzer().disabled);analyzer().click();
        await wait(()=>store.getState().project.audioReferences[0].analysis?.sections?.length);
        await new Promise(r=>requestAnimationFrame(r));
        const grid=store.getState().project.audioReferences[0].analysis;
        check(store.getState().project.tempoBpm===grid.bpm,'Detected tempo applied to project');
        check(![...document.querySelectorAll('.audio-info-error')].some(e=>e.textContent.includes('No reliable beat')),'Original failure recovered');
        document.querySelector('button[aria-label="Cue 1"]').click();
        await wait(()=>document.querySelectorAll('.audio-cue-markers button').length>0);
        const musical=grid.sections.filter(s=>s.group!=='?'&&!s.endCue);
        check(musical.every(s=>Math.abs(s.beats-16)<.01||Math.abs(s.beats-32)<.01),'Musical phrases retain 16/32-beat lengths');
        if(${JSON.stringify(path.basename(file))}==='2PhutHon_Phao.mp3') {
          check(Math.abs(grid.bpm-128)<.1,'2 Phut Hon tempo near 128 BPM');
          check(grid.beatMethod==='onset-kick-consensus','Syncopated arrangement recovered by two-detector consensus');
          check(grid.confidence<.5,'Recovery does not inflate confidence');
        }
        if(${JSON.stringify(path.basename(file))}.includes('Cukak Remix')) {
          check(Math.abs(grid.bpm-128)<.05,'Ai Dua Em Ve tempo is 128, not a forced project default');
          check(grid.lowGridAnchors?.length>=3,'Repeated Low recovery anchors verify bar phase');
          const starts=musical.map(s=>s.startSeconds);
          check(starts.length===10&&musical.every(s=>Math.abs(s.beats-32)<.01),'Ten complete 32-beat musical phrases, no fill-derived fragments');
          for(let i=0;i<starts.length;i++) check(Math.abs(starts[i]-(1.04+i*15))<.05,'Cue '+(i+1)+' matches measured kick-return phase through the whole song');
          for(const t of grid.lowGridAnchors) check(starts.some(s=>Math.abs(s-t)<.05),'Trusted kick recovery is a section Cue');
        }
        document.querySelector('button[aria-label="Cue 2"]').click();
        await new Promise(r=>requestAnimationFrame(r));
        check(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-grid.sections[1].startSeconds)<.001,'Recovered Cue is seekable');
        return {duration:buffer.duration,bpm:grid.bpm,confidence:grid.confidence,beatMethod:grid.beatMethod,downbeat:grid.downbeatSeconds,lowGridAnchors:grid.lowGridAnchors,sections:grid.sections.length};
      })()`);
      console.log(file,JSON.stringify(result));
      if(!result.sections)throw Error('No automatic beat/section result');
      if(path.basename(file).includes('Cukak Remix')) fs.writeFileSync(path.join(__dirname,'beat-grid-preview.png'),(await window.webContents.capturePage()).toPNG());
    }
  } catch(error) {console.error(error);app.exitCode=1;}
  clearTimeout(timeout);window?.destroy();await server?.close();app.exit(app.exitCode||0);
});
