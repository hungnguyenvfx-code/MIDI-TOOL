const fs = require('node:fs/promises');

// Bounded parallel range requests help slow model-host connections. Servers
// without Range support fall back to one ordinary streaming download.
async function download(url, target) {
  const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(60000) });
  if (!head.ok) throw new Error(`Download HTTP ${head.status}`);
  const size = Number(head.headers.get('content-length'));
  const file = await fs.open(target, 'w');
  try {
    if (size > 1024 * 1024 && head.headers.get('accept-ranges') === 'bytes') {
      let cursor = 0, completed = 0;
      const results = await Promise.allSettled(Array.from({ length: 16 }, async () => {
        while (cursor < size) {
          const start = cursor, end = Math.min(size, start + 512 * 1024) - 1; cursor = end + 1;
          let lastError;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const response = await fetch(head.url, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(180000) });
              if (response.status !== 206) throw new Error(`Range HTTP ${response.status}`);
              const bytes = Buffer.from(await response.arrayBuffer());
              if (bytes.length !== end - start + 1) throw new Error('Incomplete download range');
              await file.write(bytes, 0, bytes.length, start); lastError = undefined; break;
            } catch (error) { lastError = error; }
          }
          if (lastError) throw lastError;
          completed += end - start + 1;
          if (completed === size) process.stdout.write(`Downloaded ${target} (${size} bytes)\n`);
        }
      }));
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    } else {
      const response = await fetch(url, { signal: AbortSignal.timeout(600000) });
      if (!response.ok) throw new Error(`Download HTTP ${response.status}`);
      for await (const chunk of response.body) await file.write(chunk);
    }
  } finally { await file.close(); }
}
module.exports = { download };
if (require.main === module) download(process.argv[2], process.argv[3]).catch(error => { console.error(error); process.exitCode = 1; });
