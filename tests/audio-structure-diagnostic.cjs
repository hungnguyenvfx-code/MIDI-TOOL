const {app,BrowserWindow}=require('electron');const fs=require('node:fs');
app.whenReady().then(async()=>{
 let server,win;const timer=setTimeout(()=>app.exit(1),150000);
 try{
  const {createServer}=await import('vite');server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen();
  win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await win.loadURL(server.resolvedUrls.local[0]);
  for(const file of process.argv.slice(2)){
   const result=await win.webContents.executeJavaScript(`(async()=>{
    const {splitAudioBands}=await import('/src/lib/audioBands.ts');const {analyzeBeats,analyzeOnsets}=await import('/src/lib/beatAnalysis.ts');
    const {analyzeBandImages}=await import('/src/lib/imageBeatAnalysis.ts');const {analyzeStructure}=await import('/src/lib/sectionAnalysis.ts');
    const {prepareTrackSections}=await import('/src/lib/trackStructure.ts');const {kickEnvelope}=await import('/src/lib/phraseRefinement.ts');
    const ctx=new AudioContext();const audio=await ctx.decodeAudioData(await(await fetch(${JSON.stringify('data:audio/mpeg;base64,'+fs.readFileSync(file).toString('base64'))})).arrayBuffer());await ctx.close();
    const rate=audio.sampleRate,bands=splitAudioBands(Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i)),rate);
    const hop=Math.round(rate/200),fps=rate/hop,count=Math.ceil(audio.length/hop);
    const flux=bands.map(channels=>{
      const energy=new Float32Array(count),out=new Float32Array(count);let mean=0;
      for(let f=0;f<count;f++){let sum=0;const end=Math.min(audio.length,(f+1)*hop);for(const c of channels)for(let i=f*hop;i<end;i++)sum+=c[i]*c[i];energy[f]=Math.sqrt(sum/((end-f*hop)*channels.length));}
      for(let i=0;i<count;i++){mean+=(energy[i]-mean)*.025;out[i]=Math.max(0,energy[i]-energy[Math.max(0,i-2)])*Math.min(4,energy[i]/(mean+.00001));}return out;
    });
    const combined=analyzeOnsets(flux,fps,count,4,4,.18),kick=kickEnvelope(bands[0],rate),kflux=new Float32Array(count);
    for(const t of kick.events)kflux[Math.round(t*fps)]=Math.max(...kick.envelope.slice(Math.floor(t/kick.step),Math.ceil((t+.12)/kick.step)));
    const supported=analyzeOnsets([kflux,new Float32Array(count),new Float32Array(count)],fps,count,4,4,.18);
    const methods={signal:analyzeBeats(bands,rate),image:analyzeBandImages(bands,rate)};const details={};
    const sorted=[...kick.envelope].sort((a,b)=>a-b),floor=sorted[Math.floor(sorted.length*.95)]*.2;
    for(const [mode,grid] of Object.entries(methods))if(grid){
      const structure=analyzeStructure(bands,rate,grid),sections=prepareTrackSections(structure.sections,grid,bands[0],rate,bands[2],bands[1]);
      const metrics=sections.map(s=>{
       const beat=60/grid.bpm;let active=0,hits=0,run=0,longest=0;const powers=[];
       for(let b=0;b<32;b++){const t=s.startSeconds+b*beat,part=kick.envelope.slice(Math.floor(t/kick.step),Math.floor((t+beat)/kick.step));
        const rms=Math.sqrt(part.reduce((sum,v)=>sum+v*v,0)/Math.max(1,part.length));powers.push(+rms.toFixed(3));if(rms>=floor){active++;longest=Math.max(longest,++run)}else run=0;
        if(kick.events.some(e=>Math.abs(e-t)<beat*.22))hits++;
       }
       return {start:s.startSeconds,end:s.endSeconds,beats:s.beats,label:s.label,reason:s.reason,low32:{active,longest,hits,powers}};
      });
      const repeated=prepareTrackSections(sections,{...grid,phraseOriginSeconds:structure.phraseOriginSeconds,downbeatSeconds:structure.phraseOriginSeconds??grid.downbeatSeconds},bands[0],rate,bands[2],bands[1]);
      const beat=60/grid.bpm,origin=structure.phraseOriginSeconds??grid.downbeatSeconds;
      const beatBands=Array.from({length:Math.floor((audio.duration-origin)/beat)},(_,b)=>bands.map(cs=>{
        let sum=0,n=0;for(const c of cs)for(let i=Math.max(0,Math.floor((origin+b*beat)*rate));i<Math.min(c.length,Math.floor((origin+(b+1)*beat)*rate));i++){sum+=c[i]*c[i];n++;}return +Math.sqrt(sum/Math.max(1,n)).toFixed(4);
      }));
      details[mode]={grid,beatBands,idempotent:JSON.stringify(sections.map(s=>[s.startSeconds,s.endSeconds]))===JSON.stringify(repeated.map(s=>[s.startSeconds,s.endSeconds])),phraseOrigin:structure.phraseOriginSeconds,raw:structure.sections.map(s=>({start:s.startSeconds,beats:s.beats,reason:s.reason})),sections:metrics};
    }
    return {duration:audio.duration,rate,kicks:kick.events.length,combined,supported,details};
   })()`);
   fs.writeFileSync('tests/'+require('node:path').basename(file)+'.diagnostic.json',JSON.stringify(result,null,2));
   console.log(file,JSON.stringify({duration:result.duration,combined:result.combined&&{bpm:result.combined.analysis.bpm,score:result.combined.score,prominence:result.combined.prominence},supported:result.supported&&{bpm:result.supported.analysis.bpm,score:result.supported.score,prominence:result.supported.prominence},methods:Object.fromEntries(Object.entries(result.details).map(([k,v])=>[k,{bpm:v.grid.bpm,idempotent:v.idempotent,sections:v.sections.map(s=>[+s.start.toFixed(3),+s.beats.toFixed(3),s.label])}]))}));
   if(Object.values(result.details).some(v=>!v.idempotent))throw Error('Non-idempotent Cue geometry');
  }
 }catch(e){console.error(e);process.exitCode=1}
 clearTimeout(timer);win?.destroy();await server?.close();app.exit(process.exitCode||0);
});
