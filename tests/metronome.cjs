const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => app.exit(1), 30000);
  try {
    const { createServer } = await import('vite');
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } }); await server.listen();
    window = new BrowserWindow({ show: false, width: 1600, height: 1000, webPreferences: {
      preload: path.join(__dirname, 'viewport-preload.cjs'), backgroundThrottling: false, offscreen: true } });
    await window.loadURL(server.resolvedUrls.local[0]);
    const result = await window.webContents.executeJavaScript(`(async () => {
      const assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const key=(target,repeat=false)=>target.dispatchEvent(new KeyboardEvent('keydown',{key:'m',code:'KeyM',repeat,bubbles:true,cancelable:true}));
      const clicks=[],contexts=[],Native=window.AudioContext;
      window.AudioContext=class extends Native {
        constructor(...args){super(...args);this.gains=[];contexts.push(this);}
        createGain(){const node=super.createGain();this.gains.push(node);return node;}
        createOscillator(){const node=super.createOscillator(),start=node.start.bind(node),set=node.frequency.setValueAtTime.bind(node.frequency);let frequency=440;
          node.frequency.setValueAtTime=(v,t)=>{frequency=v;return set(v,t);};
          node.start=at=>{clicks.push({at,f:frequency});start(at);};return node;}
      };
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      const {createEmptyProject}=await import('/src/lib/midi.ts');
      store.getState().setProject({...createEmptyProject(),tempoBpm:120,timeSignature:[6,8],gridOriginTicks:120,playheadTicks:120});
      await sleep(60);
      const box=document.querySelector('[aria-label="Metronome"]');
      assert(box&&!box.checked,'Metronome defaults off beside meter');
      const knobUI=document.querySelector('[aria-label="Metronome volume"]');
      const knobRect=knobUI.getBoundingClientRect(),svgRect=knobUI.querySelector('svg').getBoundingClientRect();
      assert(knobRect.width===28&&knobRect.height===28&&svgRect.width===28&&svgRect.height===28,'Knob and SVG share a square frame');
      const output=knobUI.nextElementSibling.getBoundingClientRect();
      assert(output.top>=knobRect.bottom-1,'Knob percentage does not overlap dial');
      for(const item of document.querySelectorAll('.topbar button,.topbar .tool-toggle')){
        const rect=item.getBoundingClientRect();assert(rect.width===40&&rect.height===40,'Tool icons share 40px size');
        assert(item.dataset.tooltip,'Every toolbar icon has a hint');
      }
      const exportIcon=document.querySelector('[aria-label="Export MIDI"]');
      exportIcon.querySelector('svg').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));
      await sleep(650);assert(!document.querySelector('[role="tooltip"]'),'Tooltip waits before displaying');
      await sleep(500);assert(document.querySelector('[role="tooltip"]')?.textContent.includes('Ctrl + E'),'Tooltip appears after one second with shortcut');
      exportIcon.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.body}));
      await sleep(30);assert(!document.querySelector('[role="tooltip"]'),'Tooltip dismisses on leave');

      store.getState().setPreviewPlaying(true);await sleep(100);
      assert(clicks.length===0,'Disabled metronome stays silent during playback');
      const input=document.createElement('input');document.body.append(input);key(input);await sleep(30);
      assert(!box.checked,'Typing M does not toggle metronome');input.remove();
      key(document.body);await sleep(60);assert(box.checked,'M enables metronome');
      key(document.body,true);await sleep(30);assert(box.checked,'Held M does not retrigger');
      // Drive the same shared cursor used by either playback owner.
      let start=performance.now();
      const timer=setInterval(()=>store.getState().setPlayheadTicks(120+(performance.now()-start)/1000*960),15);
      await sleep(1750);clearInterval(timer);
      const beats=clicks.filter(c=>c.f===1500||c.f===950);
      assert(beats.length>=7,'Schedules metronome beats during shared preview playback');
      assert(beats.some(c=>c.f===1500)&&beats.some(c=>c.f===950),'Different tick/tok for downbeat and other beats');
      const intervals=beats.slice(2).map((c,i)=>c.at-beats[i+1].at);
      assert(intervals.every(d=>Math.abs(d-.25)<.055),'6/8 at 120 BPM follows eighth-note beats');
      const knob=document.querySelector('[aria-label="Metronome volume"]');
      assert(knob?.getAttribute('aria-valuenow')==='75','Volume defaults to 75%');
      const master=contexts[0].gains[0];
      assert(Math.abs(master.gain.value-.75)<.001,'Default master volume is applied');
      const contextCount=contexts.length;
      knob.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));await sleep(90);
      assert(knob.getAttribute('aria-valuenow')==='0'&&master.gain.value<.001,'Volume zero mutes clicks live: '+knob.getAttribute('aria-valuenow')+' / '+master.gain.value+' / '+contexts[0].state);
      knob.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));await sleep(90);
      assert(knob.getAttribute('aria-valuenow')==='100'&&master.gain.value>.99,'Knob reaches full volume');
      assert(contexts.length===contextCount,'Volume changes preserve playback clock and audio context');
      knob.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));await sleep(60);
      assert(knob.getAttribute('aria-valuenow')==='75','Double-click resets volume');
      store.getState().setPreviewPlaying(false);await sleep(60);
      const count=clicks.length;await sleep(160);assert(clicks.length===count,'Stop cancels metronome');
      assert(contexts.every(c=>c.state==='closed'),'Playback stop releases metronome audio context');
      box.click();await sleep(40);assert(!box.checked,'Checkbox disables metronome');
      key(document.querySelector('.piano-roll'));await sleep(40);assert(box.checked,'M works inside editor');
      assert(clicks.length===count,'Enabling while stopped stays silent');
      store.getState().setProject({...createEmptyProject(),tempoBpm:120,playheadTicks:0});await sleep(60);
      const before=clicks.length;
      document.querySelector('.transport button').click();await sleep(750);
      const projectBeats=clicks.slice(before).filter(c=>c.f===1500||c.f===950);
      assert(projectBeats.length>=2,'Project playback also drives metronome');
      assert(projectBeats[0].f===1500&&Math.abs(projectBeats[1].at-projectBeats[0].at-.5)<.055,'4/4 project starts accented and ticks each quarter note');
      document.querySelector('.transport button').click();await sleep(60);
      const after=clicks.length;await sleep(140);assert(clicks.length===after,'Project pause stops ticks');
      return ['default off, checkbox and M shortcut, typing/repeat guards','shared transport, grid phase, accented downbeats and 6/8 beat spacing','stop cancels scheduling and releases audio context','volume knob default, live mute/full gain, reset, no audio restart','square knob, separated readout, consistent icon sizes and one-second shortcut tooltips'];
    })()`);
    fs.writeFileSync(path.join(__dirname,'metronome-preview.png'),(await window.webContents.capturePage()).toPNG());
    const point=await window.webContents.executeJavaScript(`(()=>{const r=document.querySelector('[aria-label="Metronome volume"]').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
    window.webContents.sendInputEvent({type:'mouseMove',x:point.x,y:point.y});
    window.webContents.sendInputEvent({type:'mouseDown',button:'left',x:point.x,y:point.y,clickCount:1});
    await new Promise(r=>setTimeout(r,60));
    window.webContents.sendInputEvent({type:'mouseMove',x:point.x,y:point.y+20,modifiers:['leftButtonDown']});
    await new Promise(r=>setTimeout(r,60));
    window.webContents.sendInputEvent({type:'mouseUp',button:'left',x:point.x,y:point.y+20,clickCount:1});
    await new Promise(r=>setTimeout(r,80));
    const dragged=await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Metronome volume"]').getAttribute('aria-valuenow')`);
    if(dragged!=='55')throw new Error('Native knob drag should reach 55%, got '+dragged);
    window.setContentSize(1024,800);await new Promise(r=>setTimeout(r,100));
    await window.webContents.executeJavaScript(`(()=>{const items=[...document.querySelector('.topbar').children].map(e=>e.getBoundingClientRect());for(let i=1;i<items.length;i++)if(items[i].left<items[i-1].right-1||items[i].right>innerWidth)throw new Error('Toolbar groups overlap at 1024px');})()`);
    result.push('native mouse drag and compact 1024px toolbar layout');

    console.log(JSON.stringify({passed:result},null,2));
  } catch(error) { console.error(error);process.exitCode=1; }
  finally { clearTimeout(timeout);window?.destroy();await server?.close();app.exit(process.exitCode||0); }
});

