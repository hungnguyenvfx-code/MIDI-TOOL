const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { download } = require('./download-file.cjs');
(async()=>{
  const target=path.resolve(__dirname,'../models/yamnet.onnx');
  await fs.mkdir(path.dirname(target),{recursive:true});
  const valid=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')==='1510041dce24a2e9e84ec546807ac408ae496da6d1ed41bc3ccba649623f8e19';
  if(!await valid(target).catch(()=>false)) {
    await download('https://huggingface.co/zeropointnine/yamnet-onnx/resolve/main/yamnet.onnx',target+'.part');
    if(!await valid(target+'.part')) throw Error('YAMNet checksum mismatch');
    await fs.rename(target+'.part',target);
  }
  console.log('YAMNet ready. Uses the Python runtime from npm run setup:vocal.');
})().catch(e=>{console.error(e);process.exitCode=1});
