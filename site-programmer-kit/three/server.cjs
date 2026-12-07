// Мини-сервер для демо: раздаёт public/, сжимает текст gzip, по ?csp=<политика> ставит заголовок CSP на HTML.
// Запуск отдельно: node server.cjs 8631   (тест test.cjs запускает его сам)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png', '.ktx2': 'image/ktx2', '.svg': 'image/svg+xml',
};
const GZIP = new Set(['.html', '.js', '.mjs', '.css', '.json', '.wasm', '.svg']);
const gzCache = new Map();

function start(port = 8631) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404'); return; }
      const ext = path.extname(file);
      const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' };
      if (ext === '.html' && url.searchParams.has('csp')) headers['Content-Security-Policy'] = url.searchParams.get('csp');
      if (GZIP.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
        let gz = gzCache.get(file);
        if (!gz || gz.mtime !== fs.statSync(file).mtimeMs) {
          gz = { mtime: fs.statSync(file).mtimeMs, body: zlib.gzipSync(body, { level: 6 }) };
          gzCache.set(file, gz);
        }
        headers['Content-Encoding'] = 'gzip';
        body = gz.body;
      }
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

module.exports = { start, ROOT };
if (require.main === module) start(+process.argv[2] || 8631).then(() => console.log('http://127.0.0.1:' + (+process.argv[2] || 8631) + '/'));
