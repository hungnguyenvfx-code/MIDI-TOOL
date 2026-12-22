// Optional real .miditool fixture; never writes to the supplied project/audio.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
app.whenReady().then(async () => {
  let server, window;
  const timeout = setTimeout(() => { console.error('Project restore timed out'); app.exit(1); }, 90000);
  try {
    const filePath=process.argv[2];
    if(!filePath)throw new Error('Pass a saved .miditool project path');
    ipcMain.handle('analyzer-test-open', async () => ({filePath,text:await fs.readFile(filePath,'utf8')}));
    ipcMain.handle('analyzer-test-audio', async () => {
      const project=JSON.parse(await fs.readFile(filePath,'utf8')).project;
      const audio=project.audioReferences[0];
      return {filePath:audio.filePath,bytes:new Uint8Array(await fs.readFile(audio.filePath)),mimeType:'audio/mpeg'};
    });
    const {createServer}=await import('vite');
    server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen();
    window=new BrowserWindow({show:false,width:1500,height:1050,webPreferences:{preload:path.join(__dirname,'analyzer-preload.cjs'),offscreen:true,backgroundThrottling:false}});
    window.webContents.on('render-process-gone',(_event,details)=>console.error('Renderer exited:',details));
    window.webContents.on('console-message',(_event,level,message)=>{if(level>=3)console.error(message);});
    await window.loadURL(server.resolvedUrls.local[0]);
    await window.webContents.executeJavaScript(`window.restoreStarted=performance.now();window.restoreFrames=0;window.restoreTimer=setInterval(()=>window.restoreFrames++,50);`);
    const start=Date.now();window.webContents.send('analyzer-test-menu','open-project');
    const result=await window.webContents.executeJavaScript(`(async()=>{
      const {useEditorStore:store}=await import('/src/store/editorStore.ts');
      for(let i=0;i<1600;i++){
        if(document.querySelector('.audio-band-options')){
          clearInterval(window.restoreTimer);
          return {seconds:(performance.now()-window.restoreStarted)/1000,uiTicks:window.restoreFrames,
            bpm:store.getState().project.tempoBpm,cachePreserved:!!store.getState().project.audioReferences[0].analyzerCache,
            colorMode:document.querySelector('.band-waveform').dataset.colorMode};
        }
        if(store.getState().error)throw new Error(store.getState().error);
        await new Promise(r=>setTimeout(r,50));
      }
      throw new Error('No restored band waveform');
    })()`);
    if(!result.cachePreserved)throw new Error('Original Analyzer cache was lost');
    console.log(JSON.stringify({passed:'Real saved project restores band waveform',...result,wallSeconds:(Date.now()-start)/1000},null,2));
    app.exitCode=0;
  } catch(error){console.error(error);app.exitCode=1;}
  finally{clearTimeout(timeout);window?.destroy();await server?.close();app.exit(app.exitCode||0);}
});
