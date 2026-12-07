// Сборка сайта: проверяет настройки, склеивает скрипты и пишет готовые страницы.
// Результат: папка с сайтом для хостинга и один файл предварительного просмотра.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { bundle } from './bundle.mjs';
import { pageDocument, singleDocument, sitemapXml, robotsTxt, headersFile } from './site.mjs';
import { FONT_FACES, FONT_PRELOAD, fontFile, fontFaceCss } from './fonts.mjs';
import { palette, faviconSvg, browserBar } from './palette.mjs';
import { buildPages } from '../src/pages/content.mjs';
import { validateConfig } from '../src/js/access.js';
import { checkedSpanText } from '../src/js/sources.js';
import { todayIso } from '../src/js/format.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'src/js/ui/main.js';
const WORKER_ENTRY = 'src/js/worker.js';
const CONFIG_FILE = 'src/js/config.js';

// Функция сервера нужна только платному режиму с оплатой через банк. Она запускается для адресов /api/*,
// остальное хостинг отдаёт сам, поэтому бесплатный лимит запросов к функциям тратится только на оплату.
const ROUTES = { version: 1, include: ['/api/*'], exclude: [] };

function needsWorker(config) {
  return config.mode === 'paid' && config.pay.provider === 'mono';
}

// Файл _worker.js: один самодостаточный модуль без импортов, чтобы его можно было загрузить на хостинг как есть.
function workerFile(read) {
  const code = bundle(WORKER_ENTRY, read, { expose: 'site' });
  return `// Собрано автоматически из src/js/worker.js командой npm run build. Не правьте этот файл руками.
${code}
export default {
  fetch(request, env) {
    return site.handleRequest(request, env, (input, init) => fetch(input, init));
  },
};
`;
}

function hashOf(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 10);
}

// Шрифты получают имена с отпечатком содержимого, как стили и скрипт: браузер может хранить их сколько угодно.
function prepareFonts() {
  return FONT_FACES.map((face) => {
    const bytes = fontFile(face.file);
    return { face, bytes, name: face.file.replace(/\.woff2$/, `.${hashOf(bytes)}.woff2`) };
  });
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// Папку сайта перед сборкой очищаем, но только если это точно прежняя сборка: чужие файлы не трогаем.
function prepareOutDir(outDir) {
  if (fs.existsSync(outDir)) {
    const entries = fs.readdirSync(outDir);
    const looksBuilt = entries.includes('_headers') && entries.includes('assets') && entries.includes('index.html');
    if (entries.length > 0 && !looksBuilt) {
      throw new Error(`Папка ${outDir} не пуста и не похожа на прежнюю сборку сайта. Укажите другую папку или очистите её сами.`);
    }
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });
}

export function build({ config, outDir, previewFile, today = todayIso() }) {
  const problems = validateConfig(config);
  if (problems.length) {
    const error = new Error(`Настройки не прошли проверку:\n- ${problems.join('\n- ')}`);
    error.problems = problems;
    throw error;
  }

  // Скрипт получает те же настройки, что и страницы: файл настроек подменяется готовым объектом.
  const read = (file) => (
    file === CONFIG_FILE
      ? `export const CONFIG = ${JSON.stringify(config)};\n`
      : fs.readFileSync(path.join(ROOT, file), 'utf8')
  );
  const js = bundle(ENTRY, read);
  // Стили сайта ссылаются на файлы шрифтов рядом с собой, а предпросмотр одним файлом несёт шрифты внутри себя.
  const fonts = prepareFonts();
  const nameOf = new Map(fonts.map((font) => [font.face.file, font.name]));
  const baseCss = fs.readFileSync(path.join(ROOT, 'src/css/app.css'), 'utf8');
  const css = `${fontFaceCss((face) => `fonts/${nameOf.get(face.file)}`)}\n${baseCss}`;
  const previewCss = `${fontFaceCss((face) => `data:font/woff2;base64,${fontFile(face.file).toString('base64')}`)}\n${baseCss}`;
  const assets = {
    css: `assets/app.${hashOf(css)}.css`,
    js: `assets/app.${hashOf(js)}.js`,
    preload: FONT_PRELOAD.map((file) => `assets/fonts/${nameOf.get(file)}`),
  };

  const pages = buildPages(config, { today });
  const known = new Set(pages.filter((page) => !page.file).map((page) => page.path));
  const colours = palette(baseCss);
  const shared = { config, known, checked: checkedSpanText(), bar: browserBar(colours) };

  prepareOutDir(outDir);
  write(path.join(outDir, assets.css), css);
  write(path.join(outDir, assets.js), js);
  for (const font of fonts) write(path.join(outDir, 'assets/fonts', font.name), font.bytes);
  for (const page of pages) {
    write(path.join(outDir, page.file || `${page.path}index.html`), pageDocument(page, { ...shared, assets }));
  }
  write(path.join(outDir, 'favicon.svg'), faviconSvg(colours.light));
  write(path.join(outDir, 'robots.txt'), robotsTxt(config.domain));
  if (config.domain) write(path.join(outDir, 'sitemap.xml'), sitemapXml(pages, config.domain));

  const counter = config.analytics === 'cloudflare';
  write(path.join(outDir, '_headers'), headersFile({
    scriptHosts: counter ? ['https://static.cloudflareinsights.com'] : [],
    connectHosts: counter ? ['https://cloudflareinsights.com'] : [],
  }));

  if (needsWorker(config)) {
    write(path.join(outDir, '_worker.js'), workerFile(read));
    write(path.join(outDir, '_routes.json'), `${JSON.stringify(ROUTES, null, 2)}\n`);
  }

  write(previewFile, singleDocument(pages.filter((page) => !page.file), { ...shared, css: previewCss, js }));

  return { pages: pages.length, assets, outDir, previewFile, worker: needsWorker(config) };
}
