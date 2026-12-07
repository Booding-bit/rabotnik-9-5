// Статический сервер для папки pointer/ (родитель from-recipe/): node serve.cjs [port]
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.cjs': 'text/plain', '.webp': 'image/webp',
  '.png': 'image/png', '.webm': 'video/webm', '.mp4': 'video/mp4', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };
function start(port) {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.join(ROOT, path.normalize(u));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise((ok, bad) => { srv.once('error', bad); srv.listen(port, '127.0.0.1', () => ok(srv)); });
}
module.exports = { start };
if (require.main === module) start(+(process.argv[2] || process.env.PORT || 8602)).then(() => console.log('serving', ROOT));
