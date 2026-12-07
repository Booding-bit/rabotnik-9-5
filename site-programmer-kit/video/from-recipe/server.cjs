// Static server with Range support, a request log and optional per-path delays.
// Standalone: node server.cjs [port]   (default 8622, serves this folder)
const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.cjs': 'text/javascript',
  '.css': 'text/css', '.mp4': 'video/mp4', '.webm': 'video/webm', '.webp': 'image/webp', '.json': 'application/json' };

function start(port = 8622, root = __dirname) {
  const log = [];
  const delays = []; // [{re, ms}]
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.join(root, rel);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    const entry = { t: Date.now(), path: url.pathname, range: req.headers.range || null };
    log.push(entry);
    const delay = (delays.find(d => d.re.test(url.pathname)) || {}).ms || 0;
    setTimeout(() => {
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
        const type = TYPES[path.extname(file)] || 'application/octet-stream';
        const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
        if (m) {
          const startB = m[1] ? +m[1] : st.size - +m[2];
          const endB = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
          res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
            'Content-Range': `bytes ${startB}-${endB}/${st.size}`, 'Content-Length': endB - startB + 1 });
          fs.createReadStream(file, { start: startB, end: endB }).pipe(res);
        } else {
          res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Content-Length': st.size });
          fs.createReadStream(file).pipe(res);
        }
      });
    }, delay);
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({
    server, log,
    clear() { log.length = 0; },
    delay(re, ms) { delays.push({ re, ms }); },
    undelay() { delays.length = 0; },
    close() { return new Promise(r => { server.closeAllConnections?.(); server.close(r); }); },
  })));
}

module.exports = { start };
if (require.main === module) {
  const port = +(process.argv[2] || 8622);
  start(port).then(() => console.log(`serving ${__dirname} on http://127.0.0.1:${port}/ (Ctrl+C to stop)`));
}
