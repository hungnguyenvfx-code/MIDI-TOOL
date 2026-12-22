const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {registerFastVoice}=require('../dist-electron/fastVoice');registerFastVoice();
app.whenReady().then(async()=>{
 let server,win;const timer=setTimeout(()=>app.exit(1),150000);
 try{
  const {createServer}=await import('vite');server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen();
  win=new BrowserWindow({show:false,width:1700,height:1100,webPreferences:{preload:path.join(__dirname,'../dist-electron/preload.js'),backgroundThrottling:false,offscreen:true}});
  await win.loadURL(server.resolvedUrls.local[0]);
  const input=process.argv[2]||'C:/Users/hungn/Downloads/Midi_edit/PartyRockAnthem/PartyRockAnthem_LMFAO_bestcut.mp3';
  const result=await win.webContents.executeJavaScript(`(async()=>{
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   const wait=async fn=>{for(let i=0;i<9000;i++){if(fn())return;await new Promise(r=>setTimeout(r,10))}throw Error('Timeout '+fn)};
   const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>requestAnimationFrame(r))};
   const {analyzeBandImages,focusImageLow}=await import('/src/lib/imageBeatAnalysis.ts');
   const rate=12000,seconds=42;
   const make=(bpm,offset)=>{
    const bands=Array.from({length:3},()=>[new Float32Array(rate*seconds)]);
    for(let beat=0;offset+beat*60/bpm<seconds-.15;beat++)for(let b=0;b<3;b++){
     const at=Math.round((offset+beat*60/bpm)*rate);
     for(let j=0;j<rate*.1;j++)bands[b][0][at+j]=(beat%4===0?.9:.4)*Math.sin(2*Math.PI*[90,1100,4800][b]*j/rate)*Math.exp(-j/rate*45);
    }
    return bands;
   };
   for(const bpm of [90,128,138])for(const focus of [true,false]){
    const grid=analyzeBandImages(make(bpm,.275),rate,4,4,focus);
    check(grid&&Math.abs(grid.bpm-bpm)<.15,'Image tempo '+bpm+' '+focus+': '+JSON.stringify(grid));
    check(Math.abs(grid.downbeatSeconds-.275)<.035,'Raster downbeat timing');
   }
   check(!analyzeBandImages(Array.from({length:3},()=>[new Float32Array(rate*10)]),rate),'Silence yields no fabricated BPM');
   const response=f=>{
    const input=Float32Array.from({length:rate*2},(_,i)=>Math.sin(2*Math.PI*f*i/rate)),out=focusImageLow(input,rate);
    return Math.sqrt(out.slice(rate/2,rate*1.5).reduce((s,v)=>s+v*v,0)/rate);
   };
   check(response(90)>response(15)*2&&response(90)>response(500)*2,'Focused Low suppresses sub rumble and high bass');
   const {useEditorStore:store}=await import('/src/store/editorStore.ts');
   const {createEmptyProject}=await import('/src/lib/midi.ts');
   const {loadAudioData}=await import('/src/lib/audioData.ts');
   const blob=await(await fetch(${JSON.stringify('data:audio/mpeg;base64,'+fs.readFileSync(input).toString('base64'))})).blob();
   const url=URL.createObjectURL(blob),{buffer}=await loadAudioData(url);
   store.getState().setProject({...createEmptyProject(),audioReferences:[{id:'image',name:${JSON.stringify(path.basename(input))},sourceUrl:url,filePath:'',offsetTicks:0,durationSeconds:buffer.duration,volume:.8,mute:false,solo:false}],selectedAudioId:'image'});
   const audio=()=>store.getState().project.audioReferences[0];
   const button=()=>document.querySelector('[aria-label="Analyzer Track"]');
   await wait(()=>button()&&!button().disabled);
   const method=document.querySelector('[aria-label="Analysis method"]');
   check(method.value==='signal','Signal is default');
   check(!document.querySelector('.image-low-focus')&&!document.querySelector('.analysis-method-tag'),'Image options hidden by default');
   method.value='image';method.dispatchEvent(new Event('change',{bubbles:true}));await settle();
   check(!!document.querySelector('.image-low-focus')&&!!document.querySelector('.analysis-method-tag'),'Image options visible only when selected');
   check(button().textContent.includes('Thực thi'),'One execution button');button().click();
   await wait(()=>audio().analysis?.imageAnalysis&&audio().analysis?.musicType);await settle();
   const image=structuredClone(audio().analysis);
   check(image.sections.length>3&&image.sectionVersion&&image.trackPipelineVersion,'Image result feeds normal Cue pipeline');
   check(image.bpm>60&&image.bpm<200,'Real-track image BPM plausible');
   check(image.imageAnalysis.lowFocus&&image.imageAnalysis.source==='3band-raster','Focused raster source recorded');
   const verifyTetromino=grid=>{
    if(!${JSON.stringify(path.basename(input))}.includes('TETROMINO'))return;
    check(Math.abs(grid.bpm-141)<.05,'Tetromino consensus BPM 141');
    const beat=60/grid.bpm;
    for(const bar of [17,25]){
     const target=grid.downbeatSeconds+(bar-1)*4*beat;
     const section=grid.sections.find(s=>Math.abs(s.startSeconds-target)<.03);
     check(section&&Math.abs(section.beats-32)<.01,'Tetromino protected 32-beat Drop at '+bar+'.1');
    }
    check(!grid.sections.some(s=>!s.endCue&&s.beats<8),'No fabricated 4-beat section');
    for(const [bar,beats] of [[33,16],[37,16],[41,32],[49,32],[57,32],[65,16]]){
     const target=grid.downbeatSeconds+(bar-1)*4*beat;
     const section=grid.sections.find(s=>Math.abs(s.startSeconds-target)<.03);
     check(section&&Math.abs(section.beats-beats)<.01,'Tetromino paired phrase at '+bar+'.1 is '+beats+' beats');
     if(bar===41)check(section.label==='Build Up','Sustained 32-beat Mid is Build Up');
    }
   };
   verifyTetromino(image);

   const name=document.querySelector('[aria-label="Name Section"]');check(!name.disabled,'Image analysis unlocks Name Section');name.click();
   await wait(()=>audio().analysis.sections.every(s=>s.naming));
   check(document.querySelector('.audio-detail').dataset.analysisMethod==='image','Image source visible');
   check(!document.querySelector('[aria-label="Analyzer Track"]').disabled,'Can switch back to signal');
   method.value='signal';method.dispatchEvent(new Event('change',{bubbles:true}));await settle();
   check(!document.querySelector('.image-low-focus')&&!document.querySelector('.analysis-method-tag'),'Switching back hides image options');
   document.querySelector('[aria-label="Analyzer Track"]').click();
   await wait(()=>audio().analysis&&!audio().analysis.imageAnalysis&&audio().analysis.musicType);await settle();
   const signal=structuredClone(audio().analysis);verifyTetromino(signal);
   store.getState().undo();await settle();check(!!audio().analysis.imageAnalysis,'Undo restores image analysis');
   const saved=JSON.parse(JSON.stringify(store.getState().project));saved.audioReferences[0].sourceUrl=URL.createObjectURL(blob);store.getState().setProject(saved);await settle();
   await wait(()=>document.querySelector('.audio-band-options'));
   check(audio().analysis.imageAnalysis.lowFocus,'Image source survives project reload');
   return {image:{bpm:image.bpm,downbeat:image.downbeatSeconds,sections:image.sections.length},signal:{bpm:signal.bpm,downbeat:signal.downbeatSeconds,sections:signal.sections.length}};
  })()`);
  fs.writeFileSync(path.join(__dirname,'image-analyzer-preview.png'),(await win.webContents.capturePage()).toPNG());
  console.log('Image Analyzer passed',JSON.stringify(result));
 }catch(error){console.error(error);process.exitCode=1}
 clearTimeout(timer);win?.destroy();await server?.close();app.exit(process.exitCode||0);
});
