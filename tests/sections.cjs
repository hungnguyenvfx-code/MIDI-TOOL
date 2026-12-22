const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 120000);
  try {
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } }); await server.listen();
    window = new BrowserWindow({ show: !!process.env.CUE_DEMO, width: 1500, height: 1050,
      webPreferences: { preload: path.join(__dirname, 'analyzer-preload.cjs'), backgroundThrottling: false, offscreen: !process.env.CUE_DEMO } });
    await window.loadURL(server.resolvedUrls.local[0]);
    const result = await window.webContents.executeJavaScript(`(async () => {
      const assert = (ok, text) => { if (!ok) throw new Error(text); };
      const settle = async () => { for(let i=0;i<5;i++) await new Promise(r=>requestAnimationFrame(r)); };
      const wait = async predicate => { for(let i=0;i<2500;i++) { if(predicate()) return; await new Promise(r=>setTimeout(r,10)); } throw new Error('Timeout '+predicate); };
      const {analyzeSections,analyzeStructure,SECTION_ANALYSIS_VERSION}=await import('/src/lib/sectionAnalysis.ts');
      const rate=12000, offset=.25, bpm=120, bar=2, bars=40, duration=offset+bars*bar;
      const bands=Array.from({length:3},()=>[new Float32Array(Math.ceil(rate*duration))]);
      const levels=[[.14,.1,.025],[.65,.3,.15],[.14,.1,.025],[.65,.3,.15],[.06,.05,.01]];
      for(let beat=0;beat<bars*4;beat++) {
        const segment=Math.floor(beat/32), at=Math.round((offset+beat*.5)*rate);
        for(let band=0;band<3;band++) {
          const frequency=[90,1100,5000][band];
          for(let i=0;i<rate*.13&&at+i<bands[band][0].length;i++) bands[band][0][at+i]=levels[segment][band]*Math.sin(2*Math.PI*frequency*i/rate)*Math.exp(-i/rate*35);
        }
      }
      const grid={version:1,bpm,downbeatSeconds:offset,beatOffsetSeconds:offset,beatsPerBar:4,beatUnit:4,confidence:.9,downbeatConfidence:.9,variableTempo:false,manual:true};
      const {refinePhrases}=await import('/src/lib/phraseRefinement.ts');
      const kickBands=Array.from({length:3},()=>[new Float32Array(rate*54)]);
      // Sustained bass is present throughout, including kickless phrases/gaps.
      for(let i=0;i<rate*54;i++) kickBands[0][0][i]=.015*Math.sin(2*Math.PI*65*i/rate);
      for(const [from,to] of [[8,16],[19,35],[37.35,54]]) for(let t=from;t<to;t+=.5) {
        for(let i=0;i<rate*.13&&Math.round(t*rate)+i<rate*54;i++) kickBands[0][0][Math.round(t*rate)+i]+=.7*Math.sin(2*Math.PI*90*i/rate)*Math.exp(-i/rate*35);
      }
      const baseSections=[[0,16],[16,35],[35,54]].map(([startSeconds,endSeconds])=>({startSeconds,endSeconds,startBar:startSeconds/2+1,bars:(endSeconds-startSeconds)/2,group:'A',label:'Section',confidence:.8,reason:'Fixture',boundaryKind:'confirmed'}));
      const refined=refinePhrases(baseSections,kickBands,rate,grid);
      assert(refined.some(s=>Math.abs(s.startSeconds-8)<.02),'16-beat kickless/kick halves split');
      const gaps=refined.filter(s=>s.label==='Unknown');
      assert(gaps.length===3&&Math.abs(gaps[0].beats-6)<.06&&Math.abs(gaps[1].beats-4.7)<.06&&Math.abs(gaps[2].beats-1.3)<.06,'Repeated/irregular gaps and incomplete tail retain measured lengths: '+JSON.stringify(refined));
      assert(refined.some(s=>Math.abs(s.startSeconds-19)<.02&&Math.abs(s.localPhraseOriginSeconds-19)<.02)&&refined.some(s=>Math.abs(s.startSeconds-37.35)<.02&&Math.abs(s.localPhraseOriginSeconds-37.35)<.02),'Each recovered kick resets local phrase phase');
      assert(refined.every((s,i)=>i===0||Math.abs(s.startSeconds-refined[i-1].endSeconds)<1e-8),'No lost or overlapping audio after phase resets');
      const sustained=kickBands.map(ch=>[ch[0].map((v,i)=>.015*Math.sin(2*Math.PI*65*i/rate))]);
      assert(!refinePhrases(baseSections,sustained,rate,grid).some(s=>s.lowAnchor),'Sustained bass alone cannot manufacture Low anchors');
      const backBands=Array.from({length:3},()=>[new Float32Array(rate*40)]);
      for(let t=24;t<40;t+=.5)for(let i=0;i<rate*.13;i++)backBands[0][0][Math.round(t*rate)+i]=.7*Math.sin(2*Math.PI*90*i/rate)*Math.exp(-i/rate*35);
      const backSources=[[0,24],[24,40]].map(([startSeconds,endSeconds])=>({...baseSections[0],startSeconds,endSeconds,startBar:startSeconds/2+1}));
      const back=refinePhrases(backSources,backBands,rate,grid);
      assert(JSON.stringify(back.map(s=>s.beats))==='[16,32,32]'&&back[1].startSeconds===8&&back[1].reason.includes('backwards')&&back[2].lowAnchor,'48-beat intro backtracks 32 from Low anchor and leaves separate 16');
      assert(back[0].boundaryKind==='inferred'&&back[1].boundaryKind==='inferred','Counted intro boundaries remain inferred');
      const long=refinePhrases([{...backSources[0],endSeconds:40}],sustained,rate,grid);
      assert(long.every(s=>s.label==='Unknown'||s.beats===16||s.beats===32),'Long sections never retain 48/64/80 beats');
      const sections=analyzeSections(bands,rate,grid);
      const {getEndCue,normalizeEndSections}=await import('/src/lib/endCue.ts');
      assert(Math.abs(getEndCue(sections,grid).startSeconds-duration)<1e-8,'End Cue is first beat after final complete phrase');
      assert(!getEndCue([{...sections[0],endSeconds:offset+7}],grid),'Incomplete last phrase has no fabricated End Cue');
      const tailSources=[sections[0],{...sections[0],startSeconds:16.25,endSeconds:18.25,group:'?',label:'Unknown'},
        {...sections[0],startSeconds:18.25,endSeconds:20.28,group:'?',label:'Unknown'}];
      const endTail=normalizeEndSections(tailSources,grid);
      assert(endTail.length===2&&endTail[1].label==='End'&&endTail[1].startSeconds===16.25&&endTail[1].endSeconds===20.28,'Adjacent short tail fragments collapse into End at their first Cue, preserving audio duration');
      assert(getEndCue(endTail,grid).startSeconds===16.25,'End Cue lands at the beginning of short tail');
      assert(JSON.stringify(normalizeEndSections(endTail,grid))===JSON.stringify(endTail),'Tail normalization is idempotent');
      assert(!getEndCue([{...sections[0],startSeconds:0,endSeconds:4,group:'?',label:'Unknown'}],grid),'Exactly eight beats does not count as a short tail');
      const nine=Array.from({length:9},(_,i)=>({...sections[0],startSeconds:offset+i*16,endSeconds:offset+(i+1)*16}));
      assert(getEndCue(nine,grid).startSeconds===nine[8].endSeconds,'Recovering earlier phrases cannot move End to list index 9');
      assert(JSON.stringify(sections.map(s=>s.startBar))===JSON.stringify([1,9,17,25,33]),'Known transitions on bars 1/9/17/25/33: '+JSON.stringify(sections));
      assert(sections[0].group===sections[2].group && sections[1].group===sections[3].group && sections[0].group!==sections[1].group,'Repeated A/B sections grouped');
      const fill=bands.map(ch=>[ch[0].slice()]);
      // A one-bar energy collapse is a fill before the actual 32-beat boundary.
      for(let band=0;band<3;band++) for(let i=Math.round((offset+31*bar)*rate);i<Math.round((offset+32*bar)*rate);i++) fill[band][0][i]*=.015;
      const filled=analyzeSections(fill,rate,grid);
      assert(filled.some(s=>s.startBar===33&&s.boundaryKind==='confirmed')&&!filled.some(s=>s.startBar===32),'Early fill must not cut the last phrase to 28 beats: '+JSON.stringify(filled));
      const inferred=analyzeStructure(bands,rate,{...grid,manual:false,downbeatSeconds:offset+bar});
      assert(Math.abs(inferred.phraseOriginSeconds-offset)<1e-8&&inferred.sections[0].startBar===1,'Trusted phrases count backwards to the weak first 1.1');
      assert(analyzeStructure(bands,rate,grid).phraseOriginSeconds===undefined,'Manual 1.1 is never overwritten by backtracking');
      const scaled=analyzeSections(bands.map(ch=>[ch[0].map(v=>v*.3)]),rate,grid);
      assert(JSON.stringify(scaled.map(s=>s.startBar))===JSON.stringify(sections.map(s=>s.startBar)),'Global gain does not alter boundaries');
      const uniform=bands.map(ch=>[new Float32Array(ch[0].length)]);
      for(let i=0;i<5;i++) for(let band=0;band<3;band++) uniform[band][0].set(bands[band][0].subarray(Math.round(offset*rate),Math.round((offset+16)*rate)),Math.round((offset+i*16)*rate));
      const uniformSections=analyzeSections(uniform,rate,grid);
      assert(uniformSections.length===5&&uniformSections.every(s=>s.beats===32)&&uniformSections.slice(1).every(s=>s.boundaryKind==='inferred'),'Uniform audio uses counted 32-beat units with inferred internal boundaries');
      const irregular=bands.map(ch=>[new Float32Array(Math.ceil((offset+32)*rate))]);
      for(let b=0;b<16;b++) for(let band=0;band<3;band++) {
        const source=offset+(b<7?0:8)*bar;
        irregular[band][0].set(bands[band][0].subarray(Math.round(source*rate),Math.round((source+bar)*rate)),Math.round((offset+b*bar)*rate));
      }
      assert(analyzeSections(irregular,rate,grid).some(s=>s.startBar===8),'Strong off-phrase transition retained at bar 8, not forced to 16/32/64 beats');
      assert(analyzeSections(bands.map(ch=>[new Float32Array(ch[0].length)]),rate,grid).length===0,'Silence has no Cue');
      assert(analyzeSections(bands.map(ch=>[ch[0].subarray(0,rate*2)]),rate,grid).length===0,'Short audio has no invented section');
      const six=analyzeSections(bands,rate,{...grid,beatsPerBar:6,beatUnit:8});
      assert(six.every(s=>s.label==='Unknown'||(s.beats===16||s.beats===32)&&Math.abs(s.bars-s.beats/6)<1e-8),'6/8 phrase units retain correct beat and bar durations');
      const stereo=analyzeSections(bands.map(ch=>[ch[0],ch[0].map(v=>-v)]),rate,grid);
      assert(JSON.stringify(stereo.map(s=>s.startBar))===JSON.stringify(sections.map(s=>s.startBar)),'Antiphase stereo retains sections');
      const bytes=new ArrayBuffer(44+bands[0][0].length*2), view=new DataView(bytes);
      const word=(at,text)=>{for(let i=0;i<text.length;i++)view.setUint8(at+i,text.charCodeAt(i));};
      word(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);word(8,'WAVE');word(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,bytes.byteLength-44,true);
      for(let i=0;i<bands[0][0].length;i++) view.setInt16(44+i*2,Math.max(-32767,Math.min(32767,bands.reduce((sum,b)=>sum+b[0][i],0)*32767)),true);
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      const {createEmptyProject}=await import('/src/lib/midi.ts');
      const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
      const audio={id:'section-test',name:'Section demo · A B A B Outro.wav',filePath:'',sourceUrl:url,durationSeconds:duration,offsetTicks:1920,volume:.8,mute:false,solo:false,analysis:grid};
      store.getState().setProject({...createEmptyProject(),tempoBpm:bpm,audioReferences:[audio],selectedAudioId:audio.id});
      const button=name=>document.querySelector('button[aria-label="'+name+'"]');
      const analyzer=()=>[...document.querySelectorAll('.audio-info-toolbar button')].find(b=>b.getAttribute('aria-label')==='Analyzer Track');
      await wait(()=>analyzer()&&!analyzer().disabled);analyzer().click();
      await wait(()=>store.getState().project.audioReferences[0].analysis.sectionVersion===SECTION_ANALYSIS_VERSION);await settle();
      const analyzed=store.getState().project.audioReferences[0].analysis;
      assert(analyzed.bpm===120&&analyzed.manual&&analyzed.downbeatSeconds===offset,'Analyzer preserves manual grid');
      assert(analyzed.sections.length===5,'Worker produces five sections: '+JSON.stringify(analyzed.sections));
      button('Cue 2').click();await settle();
      let project=store.getState().project;
      assert(Math.abs(project.playheadTicks-(project.audioReferences[0].offsetTicks+16.25*bpm*project.ppq/60))<1e-6,'Cue includes clip placement in global playhead');
      assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-16.25)<1e-8,'Preview cursor follows Cue');
      button('Cue 3').click();await settle();
      assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-32.25)<1e-8,'Next Cue');
      button('Cue 2').click();await settle();
      assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-16.25)<1e-8,'Previous Cue');
      button('Play preview').click();await wait(()=>store.getState().previewPlaying);await settle();
      assert(Number(document.querySelector('.audio-detail').dataset.position)>=16.25,'Cue audition starts at section');
      button('Cue 3').click();await settle();
      assert(!store.getState().previewPlaying&&Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-32.25)<1e-8,'Cue stops audition and lands exactly at next section');
      store.getState().renameAudioSection(audio.id,1,'Custom Chorus');await settle();
      assert(document.querySelector('input[aria-label="Section 2 name"]').value==='Custom Chorus','Section name editable');
      store.getState().undo();await settle();
      assert(store.getState().project.audioReferences[0].analysis.sections[1].label!=='Custom Chorus','Rename undo');
      const saved=JSON.parse(JSON.stringify(store.getState().project));
      saved.audioReferences[0].sourceUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
      store.getState().setProject(saved);await settle();await wait(()=>document.querySelector('.audio-band-options'));await settle();
      assert(store.getState().project.audioReferences[0].analysis.sections.length===5&&button('Cue 5'),'Sections and Cue restored with project');
      [...document.querySelectorAll('.audio-grid-controls button')].find(b=>b.textContent==='Set 1.1').click();await settle();
      assert(!store.getState().project.audioReferences[0].analysis.sections&&!button('Cue 1')&&!analyzer().disabled,'Grid edit clears old Cues and enables Analyzer');
      store.getState().undo();await settle();
      assert(button('Cue 1'),'Undo restores grid and Cues together');
      const missing=JSON.parse(JSON.stringify(saved));delete missing.audioReferences[0].analysis.sections;delete missing.audioReferences[0].analysis.sectionVersion;
      missing.audioReferences[0].sourceUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
      store.getState().setProject(missing);await settle();await wait(()=>document.querySelector('.audio-band-options'));await settle();
      assert(!analyzer().disabled,'Legacy band cache permits section analysis upgrade');
      analyzer().click();await wait(()=>store.getState().project.audioReferences[0].analysis.sectionVersion===SECTION_ANALYSIS_VERSION);await settle();
      button('Cue 2').click();await settle();
      // Fit the demo into the visible viewport for visual QA.
      store.getState().setZoom(.075);await settle();button('Cue 1').click();await settle();
      assert(document.querySelectorAll('.audio-cue-arrow').length===6&&document.querySelectorAll('.audio-cue-line').length===6,'DJ arrows and vertical Cue lines include End marker');
      button('Cue End').click();await settle();
      assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-duration)<1e-8,'End Cue seeks to next phrase first beat');
      const flag=button('Waveform Cue 2');
      flag.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,pointerId:901}));window.dispatchEvent(new PointerEvent('pointerup',{button:0,bubbles:true,pointerId:901}));flag.click();await settle();
      assert(Math.abs(Number(document.querySelector('.audio-detail').dataset.position)-16.25)<1e-8,'Waveform tag click lands at Cue, without triggering waveform seek');
      return {sections:store.getState().project.audioReferences[0].analysis.sections,passed:['transition detection; repeated A/B grouping; gain invariance; uniform/silent/short audio; 6/8; antiphase stereo','Analyzer worker + manual grid; Cue/next/previous + clip offset; audition + stop','rename + undo; project restore; stale-grid invalidation + undo; legacy cache upgrade']};
    })()`);
    fs.writeFileSync(path.join(__dirname,'sections-preview.png'),(await window.webContents.capturePage()).toPNG());
    console.log(JSON.stringify(result,null,2));
    if (process.env.CUE_DEMO) { clearTimeout(timeout); return; }
  } catch(error) { console.error(error);app.exitCode=1; }
  clearTimeout(timeout);window?.destroy();await server?.close();app.exit(app.exitCode||0);
});

