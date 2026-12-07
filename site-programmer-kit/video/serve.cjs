// Мини-сервер статики с поддержкой Range (видео в браузере перематывается/зацикливается через Range-запросы).
// Запуск отдельно: node serve.cjs 8621  → http://127.0.0.1:8621/
// Для замеров: ?norange=1 — отдавать без Range (как python -m http.server), ?rate=500000 — скорость, байт/с.
const http = require('http'), fs = require('fs'), path = require('path');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.cjs': 'text/javascript', '.css': 'text/css',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };

// Отдать кусок файла с ограничением скорости (rate байт/с; 0 — без ограничения)
function send(res, file, s, e, rate) {
  if (!rate) return fs.createReadStream(file, { start: s, end: e }).pipe(res);
  const fd = fs.openSync(file, 'r'), chunk = Math.max(1024, Math.round(rate / 50)); let pos = s;
  const tick = () => {
    if (res.destroyed || pos > e) { fs.closeSync(fd); return res.end(); }
    const buf = Buffer.alloc(Math.min(chunk, e - pos + 1)); fs.readSync(fd, buf, 0, buf.length, pos); pos += buf.length;
    res.write(buf); setTimeout(tick, 20);
  };
  res.on('close', () => { pos = e + 1; });
  tick();
}

function start(port, root = __dirname, log = null) {
  const srv = http.createServer((req, res) => {
    const [p, q = ''] = req.url.split('?'), qs = new URLSearchParams(q);
    const url = decodeURIComponent(p), noRange = qs.has('norange'), rate = +(qs.get('rate') || 0);
    const file = path.join(root, url.endsWith('/') ? url + 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('404'); }
    const size = fs.statSync(file).size, type = TYPES[path.extname(file)] || 'application/octet-stream';
    const m = !noRange && /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (log) log({ url, range: req.headers.range || null });
    if (m) {
      const s = m[1] ? +m[1] : size - +m[2], e = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${size}`, 'Content-Length': e - s + 1 });
      return send(res, file, s, e, rate);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, ...(noRange ? {} : { 'Accept-Ranges': 'bytes' }) });
    send(res, file, 0, size - 1, rate);
  });
  return new Promise(ok => srv.listen(port, '127.0.0.1', () => ok(srv)));
}

module.exports = { start };
if (require.main === module) start(+(process.argv[2] || 8621)).then(() => console.log('serving on', process.argv[2] || 8621));
