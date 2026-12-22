const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 60000);
  try {
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } }); await server.listen();
    window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    await window.loadURL(server.resolvedUrls.local[0]);
    const result = await window.webContents.executeJavaScript(`(async()=>{
      const {nameSections}=await import('/src/lib/sectionNaming.ts');
      const check=(ok,msg)=>{if(!ok)throw Error(msg)};
      const rate=4000,beat=.5;
      const specs=[
        {beats:32,voice:true}, {beats:4,unknown:true}, {beats:16},
        {beats:16,voice:true}, {beats:16,voice:true}, {beats:16,voice:true,noKick:true},
        {beats:32,voice:true}, {beats:16,sparse:true}, {beats:16,voice:true},
        {beats:16,lowOnly:true}, {beats:16,noKick:true}, {beats:16,voice:true,noKick:true}
      ];
      const seconds=specs.reduce((n,s)=>n+s.beats*beat,0),length=seconds*rate;
      const low=new Float32Array(length),mid=new Float32Array(length),vocal=new Float32Array(length);
      let cursor=0;
      const sections=specs.map(s=>{
        const start=cursor,end=start+s.beats*beat;cursor=end;
        for(let i=start*rate;i<end*rate;i++) {
          const t=i/rate,local=t-start,phase=local%beat;
          low[i]=.045*Math.sin(2*Math.PI*65*t)+(s.noKick?0:.7*Math.sin(2*Math.PI*90*phase)*Math.exp(-phase*35));
          mid[i]=s.lowOnly?0:.25*Math.sin(2*Math.PI*700*t);
          if(s.voice||(s.sparse&&local>2&&local<2.3))vocal[i]=.15*Math.sin(2*Math.PI*240*t);
        }
        return {startSeconds:start,endSeconds:end,startBar:1+start/2,bars:s.beats/4,beats:s.beats,group:s.unknown?'?':'A',
          label:s.unknown?'Unknown':'Section',confidence:.85,reason:'synthetic fixture',boundaryKind:'confirmed'};
      });
      const grid={version:1,bpm:120,beatOffsetSeconds:0,downbeatSeconds:0,beatsPerBar:4,confidence:1,downbeatConfidence:1,variableTempo:false};
      // Opposite-phase stereo must retain power and onset evidence.
      const named=nameSections(sections,grid,[low,low.map(x=>-x)],[mid],[vocal],rate);
      const expected=['Build Up','Unknown','Drop','Verse','Verse','Break Down','Build Up','Drop','Verse','Outro','Section','Section'];
      check(JSON.stringify(named.map(s=>s.label))===JSON.stringify(expected),'Context, repeated Verse, sparse voice and kickless cases: '+JSON.stringify(named.map(s=>s.label)));
      const geometry=items=>JSON.stringify(items.map(({label,naming,...rest})=>rest));
      check(geometry(sections)===geometry(named),'All Cue geometry and confidence preserved');
      check(sections.every(s=>!s.naming),'Input sections are immutable');
      check(named[5].naming.kickCoverage===0,'Sustained bass is not a kick');
      check(named[5].naming.lowRms<named[4].naming.lowRms*.6,'Break Down has a sharp measured bass-energy fall');
      const immediateLow=low.slice(),immediate=sections[4];
      for(let i=immediate.startSeconds*rate;i<immediate.endSeconds*rate;i++)immediateLow[i]=.045*Math.sin(2*Math.PI*65*i/rate);
      check(nameSections(sections,grid,[immediateLow],[mid],[vocal],rate)[4].label==='Break Down','One Verse can lead directly to Break Down');
      const unchangedBass=low.slice(),quiet=sections[5];
      for(let i=quiet.startSeconds*rate;i<quiet.endSeconds*rate;i++)unchangedBass[i]=.22*Math.sin(2*Math.PI*65*i/rate);
      check(nameSections(sections,grid,[unchangedBass],[mid],[vocal],rate)[5].label!=='Break Down','Missing kick alone is insufficient without a bass-energy fall');
      const differentEnergy=low.slice();
      for(let i=immediate.startSeconds*rate;i<immediate.endSeconds*rate;i++)differentEnergy[i]*=2;
      check(nameSections(sections,grid,[differentEnergy],[mid],[vocal],rate)[4].label!=='Verse','Consecutive Verse requires comparable bass energy');
      const missingKicks=low.slice();
      for(let b=0;b<5;b++)for(let i=(immediate.startSeconds+b*beat)*rate;i<(immediate.startSeconds+(b+1)*beat)*rate;i++)missingKicks[i]=.045*Math.sin(2*Math.PI*65*i/rate);
      check(nameSections(sections,grid,[missingKicks],[mid],[vocal],rate)[4].label!=='Verse','Consecutive Verse still requires at least 80 percent actual kick coverage');
      check(named[9].naming.lowMidCoverage===0,'Low alone cannot qualify as Drop');
      check(named[7].naming.vocalCoverage>0&&named[7].naming.vocalCoverage<.25,'Sporadic vocal permitted in Drop');
      check(JSON.stringify(nameSections(named,grid,[low,low.map(x=>-x)],[mid],[vocal],rate))===JSON.stringify(named),'Repeated naming is deterministic');
      // A continuous vocal phrase is not a Drop even with low overall duty cycle.
      const longVoice=new Float32Array(length);longVoice.set(vocal);
      const target=sections[7];
      for(let i=(target.startSeconds+1)*rate;i<(target.startSeconds+3.5)*rate;i++)longVoice[i]=.15*Math.sin(2*Math.PI*240*i/rate);
      check(nameSections(sections,grid,[low],[mid],[longVoice],rate)[7].label!=='Drop','Continuous vocal excludes Drop');
      check(nameSections(sections,grid,[low],[mid],[longVoice],rate)[6].label==='Build Up','Post-Break Down Build Up uses acoustic recovery even without a later confirmed Drop');
      const noRecovery=low.slice(),build=sections[6];
      for(let i=build.startSeconds*rate;i<build.endSeconds*rate;i++)noRecovery[i]=.045*Math.sin(2*Math.PI*65*i/rate);
      check(nameSections(sections,grid,[noRecovery],[mid],[longVoice],rate)[6].label!=='Build Up','Post-Break Down position alone cannot force Build Up without acoustic recovery');
      const prefix=32,prefixLength=prefix*rate;
      const extend=(samples,amplitude,frequency)=>{
        const output=new Float32Array(prefixLength+samples.length);output.set(samples,prefixLength);
        for(let i=0;i<prefixLength;i++)output[i]=amplitude*Math.sin(2*Math.PI*frequency*i/rate);
        return output;
      };
      const introSources=[0,16].map(start=>({...sections[0],startSeconds:start,endSeconds:start+16}));
      const withIntro=[...introSources,...sections.map(s=>({...s,startSeconds:s.startSeconds+prefix,endSeconds:s.endSeconds+prefix}))];
      const intros=nameSections(withIntro,grid,[extend(low,.02,65)],[extend(mid,.25,700)],[extend(vocal,.15,240)],rate);
      check(intros[0].label==='Intro'&&intros[1].label==='Intro'&&intros[2].label==='Build Up','Only two low-energy vocal opening phrases before first Build Up become Intro');
      const loudIntro=nameSections(withIntro,grid,[extend(low,.6,65)],[extend(mid,.25,700)],[extend(vocal,.15,240)],rate);
      check(loudIntro[0].label!=='Intro'&&loudIntro[1].label!=='Intro','Position alone cannot classify loud opening phrases as Intro');
      const {prepareTrackSections}=await import('/src/lib/trackStructure.ts');
      let phraseCursor=0;
      const fragments=[32,32,16,12,4,32].map(beats=>{
        const start=phraseCursor;phraseCursor+=beats*beat;
        return {...sections[0],startSeconds:start,endSeconds:phraseCursor,startBar:1+start/2,beats,bars:beats/4,
          label:beats<16?'Unknown':'Section',group:beats<16?'?':'A',reason:'acoustic boundary'};
      });
      const repairLow=low.map((_,i)=>.045*Math.sin(2*Math.PI*65*i/rate)+.7*Math.sin(2*Math.PI*90*(i/rate%beat))*Math.exp(-(i/rate%beat)*35));
      const repaired=prepareTrackSections(fragments,grid,[repairLow],rate);
      check(JSON.stringify(repaired.map(s=>s.beats))===JSON.stringify([32,32,32,32]),'Merge 16+12+4 acoustic fragments into modal 32');
      check(repaired.slice(0,2).every(s=>!s.dropAnchor&&s.label!=='Drop'),'First two phrases cannot be premature Drop anchors');
      check(JSON.stringify(prepareTrackSections(repaired,grid,[repairLow],rate))===JSON.stringify(repaired),'Phrase repair is idempotent');
      const genuineGap=fragments.map((s,i)=>i===3?{...s,reason:'Short weak/kickless lead-in followed by recovered kick'}:s);
      check(prepareTrackSections(genuineGap,grid,[repairLow],rate).length===genuineGap.length,'Never merge a recovered off-grid gap');
      const halves=fragments.map((s,i)=>i===3?{...s,beats:16,bars:4,endSeconds:s.startSeconds+8,group:'A',label:'Section'}:s).filter((_,i)=>i!==4);
      halves[3].endSeconds=fragments[4].endSeconds;
      check(prepareTrackSections(halves,grid,[repairLow],rate).every(s=>Math.abs(s.beats-32)<.01),'Continuous strong Low over 24 beats upgrades adjacent 16-beat Drop halves to one 32-beat phrase');
      const fillLow=repairLow.slice();
      fillLow.fill(0,Math.round((64+24)*beat*rate),Math.round(96*beat*rate));
      const fillProtected=prepareTrackSections(halves,grid,[fillLow],rate);
      check(fillProtected.some(s=>Math.abs(s.startSeconds-64*beat)<.001&&Math.abs(s.beats-32)<.01),'24 strong consecutive beats protect 32-beat Drop including final 8-beat fill');
      const lessLow=repairLow.slice();
      lessLow.fill(0,Math.round((64+23)*beat*rate),Math.round(96*beat*rate));
      const unprotected=prepareTrackSections(halves,grid,[lessLow],rate);
      check(unprotected.some(s=>Math.abs(s.startSeconds-64*beat)<.001&&Math.abs(s.beats-16)<.01),'23 consecutive beats do not falsely certify full 32-beat Drop');
      let phaseCursor=0;
      const displaced=[32,32,16,8,32,32,32,8,9].map(beats=>{
        const start=phaseCursor;phaseCursor+=beats*beat;
        return {...sections[0],startSeconds:start,endSeconds:phaseCursor,startBar:1+start/2,beats,bars:beats/4,
          group:beats<16?'?':'A',label:beats<16?'Unknown':'Section',reason:'Internal acoustic change'};
      });
      const phaseFixed=prepareTrackSections(displaced,grid,[repairLow],rate);
      check(JSON.stringify(phaseFixed.map(s=>Math.round(s.startBar)))===JSON.stringify([1,9,17,25,33,41,49]),'Two established 32-beat phrases prevent an internal 8-beat fill from shifting later Cues');
      check(phaseFixed.slice(0,-1).every(s=>Math.abs(s.beats-32)<.01),'Recount entire downstream chain at 32 beats');
      check(JSON.stringify(prepareTrackSections(phaseFixed,grid,[repairLow],rate))===JSON.stringify(phaseFixed),'Established-phase repair is idempotent');
      const internalFill=fragments.map((s,i)=>i===4?{...s,reason:'Short weak/kickless lead-in followed by recovered kick'}:s);
      check(JSON.stringify(prepareTrackSections(internalFill,grid,[repairLow],rate).map(s=>s.beats))==='[32,32,32,32]','Recovered kick exactly at next established boundary keeps preceding 4-beat fill inside phrase');
      const fading=repairLow.slice();
      const tail=phaseFixed.at(-1);
      for(let i=Math.floor(tail.startSeconds*rate);i<fading.length;i++)fading[i]*=Math.exp(-(i/rate-tail.startSeconds)*3);
      const withEnd=prepareTrackSections(phaseFixed,grid,[fading],rate);
      check(withEnd.at(-1).endCue&&withEnd.at(-1).startSeconds===tail.startSeconds,'Measured 9-beat fading tail becomes End at the established boundary');
      check(!phaseFixed.at(-1).endCue,'Equally loud 9-beat tail must not be called End by duration alone');
      // A true 16-beat Drop followed by 32 coherent Mid beats must outrank
      // the old 32-beat ruler. No filenames or absolute times in this rule.
      let pairCursor=0;
      const pairInput=[32,32,32,32,32,32,5].map(beats=>{
        const start=pairCursor;pairCursor+=beats*beat;
        return {...sections[0],startSeconds:start,endSeconds:pairCursor,startBar:1+start/2,beats,bars:beats/4,
          group:beats<8?'?':'A',label:'Section',reason:'paired phrase fixture'};
      });
      const pairLow=new Float32Array(Math.ceil(pairCursor*rate)),pairMid=new Float32Array(pairLow.length);
      for(let i=0;i<pairLow.length;i++){
        const t=i/rate,b=t/beat,phase=t%beat,quiet=b>=80&&b<112;
        pairLow[i]=quiet?.025*Math.sin(2*Math.PI*65*t):.7*Math.sin(2*Math.PI*90*phase)*Math.exp(-phase*35);
        pairMid[i]=.25*Math.sin(2*Math.PI*700*t);
      }
      const paired=prepareTrackSections(pairInput,grid,[pairLow],rate,[],[pairMid]);
      check(JSON.stringify(paired.map(s=>Math.round(s.beats)))==='[32,32,16,32,32,32,16,5]','Coherent 16+32 pair rechains suffix as 32+32+16 before End');
      check(paired[2].label==='Drop'&&paired[3].label==='Build Up'&&paired[3].buildUpAnchor,'Short Drop and long Mid build have independent anchors');
      check(paired.at(-1).endCue&&paired.at(-1).startSeconds===192*beat,'End stays fixed after paired repair');
      check(JSON.stringify(prepareTrackSections(paired,grid,[pairLow],rate,[],[pairMid]))===JSON.stringify(paired),'Paired repair including metadata is idempotent');
      const pairNamed=nameSections(paired,{...grid,trackPipelineVersion:6},[pairLow],[pairMid],[new Float32Array(pairLow.length)],rate);
      check(pairNamed[3].label==='Build Up','Manual naming retains measured Mid build anchor');
      check(JSON.stringify(pairNamed.map(s=>[s.startSeconds,s.endSeconds]))===JSON.stringify(paired.map(s=>[s.startSeconds,s.endSeconds])),'Naming preserves paired geometry');
      const noMid=prepareTrackSections(pairInput,grid,[pairLow],rate,[],[new Float32Array(pairLow.length)]);
      check(!noMid.some(s=>s.buildUpAnchor),'Low collapse alone without sustained Mid cannot rephase');
      const noReturn=pairLow.slice();noReturn.fill(0,112*beat*rate);
      check(!prepareTrackSections(pairInput,grid,[noReturn],rate,[],[pairMid]).some(s=>s.buildUpAnchor),'No rephase without confirmed kick return');
      const holeMid=pairMid.slice();holeMid.fill(0,88*beat*rate,104*beat*rate);
      check(!prepareTrackSections(pairInput,grid,[pairLow],rate,[],[holeMid]).some(s=>s.buildUpAnchor),'Two sparse Mid islands are not one continuous 32-beat phrase');
      const filled=pairLow.slice();
      for(let i=80*beat*rate;i<88*beat*rate;i++) {const t=i/rate,p=t%beat;filled[i]=.7*Math.sin(2*Math.PI*90*p)*Math.exp(-p*35);}
      check(!prepareTrackSections(pairInput,grid,[filled],rate,[],[pairMid]).some(s=>s.buildUpAnchor),'24 Low beats and 8-beat fill cannot be shortened to 16');
      check(prepareTrackSections(pairInput,{...grid,manualCues:true},[pairLow],rate,[],[pairMid])===pairInput,'Paired repair never overrides manual Cues');
      const blocked=pairInput.map((s,i)=>i===3?{...s,reason:'Short weak/kickless lead-in followed by recovered kick'}:s);
      check(!prepareTrackSections(blocked,grid,[pairLow],rate,[],[pairMid]).some(s=>s.buildUpAnchor),'Paired repair does not cross a real off-grid barrier');
      const {measureBuildUpRhythm}=await import('/src/lib/buildUpRhythm.ts');
      const roll=new Float32Array(16*rate),steady=new Float32Array(16*rate);
      for(let i=0;i<roll.length;i++) {
        const t=i/rate,b=t/beat,multiple=b<16?1:b<24?2:4;
        roll[i]=(b<28?.5+.45*Math.cos(2*Math.PI*b*multiple):.02)*Math.sin(2*Math.PI*1100*t);
        steady[i]=(.5+.45*Math.cos(2*Math.PI*b))*Math.sin(2*Math.PI*1100*t);
      }
      const measure=signal=>measureBuildUpRhythm([sections[0]],grid,[signal],rate)[0];
      const rollMetric=measure(roll);
      check(rollMetric.score>0&&JSON.stringify(rollMetric.subdivisions.slice(0,3))==='[1,2,4]'&&rollMetric.tailRelease,'1x/2x/4x Mid/Treble roll and final release support Build Up');
      check(measure(steady).score===0,'Steady high energy alone is not an accelerating Build Up');
      const noRelease=roll.slice();
      for(let i=14*rate;i<noRelease.length;i++) {const t=i/rate;noRelease[i]=(.5+.45*Math.cos(2*Math.PI*t/beat*4))*Math.sin(2*Math.PI*1100*t);}
      check(measure(noRelease).score===0,'Acceleration without a final release is insufficient for roll override');
      const {classifyMusicType,selectSectionVocabulary}=await import('/src/lib/musicType.ts');
      const typeFixture=(bpm,voice,kick)=>({grid:{...grid,bpm},sections:['Intro','Build Up','Drop','Verse','Verse','Break Down','Build Up','Drop'].map((label,i)=>({
        ...sections[0],startSeconds:i*16,endSeconds:(i+1)*16,beats:32,label,
        naming:{...named[0].naming,vocalCoverage:label==='Drop'?0:voice,longestVocalBeats:label==='Drop'?0:voice*24,kickCoverage:kick,kickVariation:.1}
      }))});
      const instrumental=typeFixture(130,.05,.9),remix=typeFixture(130,.95,.9),slowVoice=typeFixture(100,.95,.3);
      check(classifyMusicType(instrumental.sections,instrumental.grid).type==='track','Fast steady kick with sparse Vocal is Track Type');
      check(classifyMusicType(remix.sections,remix.grid).type==='hybrid','Full Vocal plus dance arrangement is Hybrid Type');
      check(classifyMusicType(slowVoice.sections,slowVoice.grid).type==='song','Vocal with sparse kick is Song Type, even in a stored 4/4 grid');
      check(classifyMusicType(slowVoice.sections,{...slowVoice.grid,bpm:130}).type==='song','BPM alone cannot force Hybrid or Track Type');
      const vocalBuild=selectSectionVocabulary(remix.sections,remix.grid);
      check(vocalBuild[1].label==='Chorus'&&vocalBuild[5].label==='Chorus'&&vocalBuild[6].label==='Chorus','Hybrid pre-Drop build chains use Chorus, including the quieter vocal phrase');
      check(classifyMusicType(vocalBuild,remix.grid).type==='hybrid','Chorus terminology preserves Hybrid classification');
      const fullOpening=remix.sections.map(s=>({...s,naming:{...s.naming,lowMidCoverage:.9,midCoverage:.95,trebleCoverage:.9}}));
      const openingNamed=selectSectionVocabulary(fullOpening,remix.grid);
      check(openingNamed[0].label==='Verse'&&openingNamed[1].label==='Chorus','Hybrid sung opening with all three bands is Verse before Chorus');
      for(const missing of ['vocalCoverage','lowMidCoverage','midCoverage','trebleCoverage']) {
        const sparse=fullOpening.map(s=>({...s,naming:{...s.naming}}));
        sparse[0].naming[missing]=.1;
        check(selectSectionVocabulary(sparse,remix.grid)[0].label==='Intro','Hybrid opening retains Intro without full '+missing);
      }
      check(selectSectionVocabulary(openingNamed,remix.grid)[0].label==='Verse','Repeated vocabulary selection keeps opening Verse');
      check(JSON.stringify(openingNamed.map(s=>[s.startSeconds,s.endSeconds,s.beats]))===JSON.stringify(fullOpening.map(s=>[s.startSeconds,s.endSeconds,s.beats])),'Opening Verse conversion preserves Cues');
      const pickup=remix.sections.map(s=>({...s}));
      pickup.splice(7,0,{...pickup[0],label:'Unknown',group:'?',beats:6});
      check(selectSectionVocabulary(pickup,remix.grid)[6].label==='Chorus','Existing pickup gap before Drop does not break the Chorus chain');
      const noDrop=remix.sections.map(s=>({...s,label:s.label==='Drop'?'Verse':s.label}));
      check(!selectSectionVocabulary(noDrop,remix.grid).some(s=>s.label==='Drop'),'Vocabulary never invents a Drop');
      const instrumentalBreak=selectSectionVocabulary(instrumental.sections,instrumental.grid);
      check(instrumentalBreak[5].label==='Break Down','Instrumental Track does not inherit Hybrid vocal-build exception');
      check(instrumentalBreak[1].label==='Build Up'&&instrumentalBreak[6].label==='Build Up','Track Type keeps Build Up terminology');
      const song=slowVoice.sections.slice(0,7).map((s,i)=>({...s,label:'Verse',naming:{...s.naming,
        vocalCoverage:i?1:0,longestVocalBeats:i?24:0,lowRms:.1,midRms:[.05,.1,.2,.4,.1,.2,.4][i]}}));
      const songNamed=selectSectionVocabulary(song,slowVoice.grid);
      check(songNamed.every(s=>!['Drop','Build Up','Break Down'].includes(s.label)),'Song Type uses its own section vocabulary');
      check(songNamed[0].label==='Intro'&&songNamed[3].label==='Chorus'&&songNamed[6].label==='Chorus'&&songNamed[2].label==='Pre-Chorus','Song Type supports repeated high-energy vocal Chorus and rising Pre-Chorus');
      const cueGeometryForType=items=>JSON.stringify(items.map(s=>[s.startSeconds,s.endSeconds,s.beats]));
      check(cueGeometryForType(song)===cueGeometryForType(songNamed),'Vocabulary changes preserve every Cue');
      const {voicePresence}=await import('/src/lib/voiceActivity.ts');
      const mask=voicePresence({scores:[1,0,1,0,0,0,1],threshold:.5,hopSeconds:.48});
      check(mask[1]&&!mask[3]&&!mask[4]&&!mask[5],'Short vocal pause bridges but long instrumental gap remains');
      return named.map(s=>({label:s.label,beats:s.beats,kick:s.naming.kickCoverage}));
    })()`);
    assert.equal(result.length, 12);
    console.log('Section naming rules passed:', JSON.stringify(result));
  } catch (error) { console.error(error); app.exitCode = 1; }
  clearTimeout(timeout); window?.destroy(); await server?.close(); app.exit(app.exitCode || 0);
});
