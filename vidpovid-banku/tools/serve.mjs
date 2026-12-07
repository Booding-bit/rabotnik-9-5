// Локальный просмотр сайта: `npm run serve`, затем откройте адрес из консоли.
// Сервер ведёт себя как хостинг Cloudflare Pages: отдаёт папки, страницу 404, заголовки из файла _headers
// и передаёт адрес /api/pay функции оплаты из собранного файла site/_worker.js (он есть только в платном
// режиме с оплатой через банк). Токен банка функция берёт из переменной окружения MONO_TOKEN.
// Другой адрес банка (MONO_API) она принимает только вместе с MONO_REHEARSAL=1: так запускается репетиция
// с подставным банком. Одна переменная MONO_API без этого флага ничего не меняет.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const API_PATH = '/api/pay';
// Служебные файлы хостинга: страницами они не являются и наружу не отдаются.
const SERVICE_FILES = ['_headers', '_worker.js', '_routes.json'];

// Сравниваем сам файл, а не запись адреса: «/%5Fworker.js» ведёт к тому же файлу, что и «/_worker.js».
function isServiceFile(root, file) {
  return SERVICE_FILES.includes(path.relative(root, file).toLowerCase());
}

export function parseHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = { pattern: line.trim(), headers: [] };
      rules.push(current);
    } else if (current) {
      const colon = line.indexOf(':');
      if (colon > 0) current.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
    }
  }
  return rules;
}

function ruleMatches(pattern, pathname) {
  return pattern.endsWith('*') ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Возвращает путь к файлу внутри папки сайта или null, если адрес ведёт наружу.
function safeFile(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (decoded.split('/').includes('..')) return null;
  const file = path.join(root, decoded);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

export function createSiteServer({ dir, api = null }) {
  const root = path.resolve(dir);
  const headersFile = path.join(root, '_headers');
  const rules = fs.existsSync(headersFile) ? parseHeadersFile(fs.readFileSync(headersFile, 'utf8')) : [];

  function send(res, pathname, status, type, body) {
    const headers = { 'content-type': type, 'cache-control': 'no-cache' };
    for (const rule of rules) {
      if (!ruleMatches(rule.pattern, pathname)) continue;
      for (const [name, value] of rule.headers) headers[name.toLowerCase()] = value;
    }
    res.writeHead(status, headers);
    res.end(body);
  }

  function notFound(res, pathname) {
    const page = path.join(root, '404.html');
    if (fs.existsSync(page)) send(res, pathname, 404, TYPES['.html'], fs.readFileSync(page));
    else send(res, pathname, 404, TYPES['.txt'], 'Not found');
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const { pathname } = url;

      if (pathname === API_PATH && api) {
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        const request = new Request(url.href, {
          method: req.method,
          headers: Object.entries(req.headers).filter(([, value]) => typeof value === 'string'),
          body: hasBody ? await readBody(req) : undefined,
        });
        const response = await api(request);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }

      const file = safeFile(root, pathname);
      if (!file || isServiceFile(root, file) || !fs.existsSync(file)) {
        notFound(res, pathname);
        return;
      }

      if (fs.statSync(file).isDirectory()) {
        if (!pathname.endsWith('/')) {
          res.writeHead(308, { location: `${pathname}/${url.search}` });
          res.end();
          return;
        }
        const index = path.join(file, 'index.html');
        if (fs.existsSync(index)) send(res, pathname, 200, TYPES['.html'], fs.readFileSync(index));
        else notFound(res, pathname);
        return;
      }

      send(res, pathname, 200, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', fs.readFileSync(file));
    } catch (error) {
      res.writeHead(500, { 'content-type': TYPES['.txt'] });
      res.end(`Server error: ${error.message}`);
    }
  });
}

// Запуск из командной строки: node tools/serve.mjs [порт]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = path.join(projectRoot, 'site');
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    console.error('Папка site/ пуста. Сначала выполните: npm run build');
    process.exit(1);
  }
  // Функция оплаты: тот самый файл, который уйдёт на хостинг. Без него (тестовый режим) адрес /api/pay не работает.
  const workerFile = path.join(dir, '_worker.js');
  const worker = fs.existsSync(workerFile) ? (await import(pathToFileURL(workerFile).href)).default : null;
  const env = { ...process.env, ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) } };
  const port = Number(process.argv[2] || process.env.PORT || 8788);
  createSiteServer({ dir, api: worker ? (request) => worker.fetch(request, env) : null }).listen(port, '127.0.0.1', () => {
    console.log(`Сайт открыт по адресу http://127.0.0.1:${port}/ (остановить: Ctrl+C)`);
  });
}
