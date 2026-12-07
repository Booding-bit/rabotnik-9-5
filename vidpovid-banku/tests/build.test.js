import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { build } from '../tools/build-lib.mjs';
import { CONFIG } from '../src/js/config.js';
import { EXTRA_LETTERS } from '../src/js/extra.js';
import { SOURCES, checkedDates, checkedText, checkedSpanText } from '../src/js/sources.js';
import { SITUATIONS, DOCS, situationById, allDocIds } from '../src/js/kb.js';
import { SITUATION_PAGES } from '../src/pages/situation-pages.mjs';
import { demoCase } from '../src/js/demo.js';
import { buildAnalysis } from '../src/js/analysis.js';

const TODAY = '2026-11-28';

function buildInto(config = CONFIG) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-build-'));
  const outDir = path.join(dir, 'site');
  const previewFile = path.join(dir, 'preview.html');
  const result = build({ config, outDir, previewFile, today: TODAY });
  return { dir, outDir, previewFile, result };
}

// Текст сторінки, який бачить людина: без скриптів, стилів і розмітки.
function shownText(html) {
  return html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');
}

function htmlFiles(dir, base = dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...htmlFiles(full, base));
    else if (entry.name.endsWith('.html')) found.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return found.sort();
}

const shared = buildInto();

test('the site is built as separate pages with the service files', () => {
  const { outDir } = shared;
  const pages = htmlFiles(outDir);
  assert.equal(pages.length, 48);
  for (const file of [
    'index.html', 'rozbir/index.html', 'servis/index.html', 'paket/index.html', 'paket/lyst/index.html', 'lysty/index.html',
    'sytuatsii/index.html', 'sytuatsii/zarplata/index.html', 'sytuatsii/kryptovaliuta/index.html',
    'sytuatsii/kupivlia-maina/index.html', 'sytuatsii/honorar-advokata/index.html',
    'pytannia/index.html', 'pro-servis/index.html', 'oferta/index.html', 'konfidentsiinist/index.html', '404.html',
  ]) {
    assert.ok(pages.includes(file), `${file} is missing`);
  }
  for (const file of ['favicon.svg', 'robots.txt', '_headers']) {
    assert.ok(fs.existsSync(path.join(outDir, file)), `${file} is missing`);
  }
  // Без домену карта сайту була б із вигаданими адресами, тому її немає.
  assert.equal(fs.existsSync(path.join(outDir, 'sitemap.xml')), false);
});

test('styles and the script get names that change with their content', () => {
  const { outDir, result } = shared;
  assert.match(result.assets.css, /^assets\/app\.[0-9a-f]{10}\.css$/);
  assert.match(result.assets.js, /^assets\/app\.[0-9a-f]{10}\.js$/);
  assert.deepEqual(fs.readdirSync(path.join(outDir, 'assets')).sort(), [result.assets.css, result.assets.js, 'assets/fonts'].map((name) => name.slice(7)).sort());

  const home = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  assert.ok(home.includes(`href="${result.assets.css}"`));
  assert.ok(home.includes(`src="${result.assets.js}"`));
  const nested = fs.readFileSync(path.join(outDir, 'sytuatsii/zarplata/index.html'), 'utf8');
  assert.ok(nested.includes(`href="../../${result.assets.css}"`));
  const notFound = fs.readFileSync(path.join(outDir, '404.html'), 'utf8');
  assert.ok(notFound.includes(`href="/${result.assets.css}"`));
});

test('the site carries its own fonts and asks no other server for them', () => {
  const { outDir, result } = shared;
  const fonts = fs.readdirSync(path.join(outDir, 'assets/fonts')).sort();
  assert.equal(fonts.length, 10);
  for (const file of fonts) assert.match(file, /^(inter|spectral)-(cyrillic|latin)-\d{3}-normal\.[0-9a-f]{10}\.woff2$/);
  // Стилі лежать у папці assets, тому адреса шрифту в них починається з fonts/.
  const css = fs.readFileSync(path.join(outDir, result.assets.css), 'utf8');
  for (const file of fonts) assert.ok(css.includes(`url(fonts/${file}) format("woff2")`), file);
  assert.equal((css.match(/@font-face/g) || []).length, 10);
  assert.equal(/url\(\s*["']?(https?:)?\/\//.test(css), false, 'the stylesheet refers to another server');
  assert.equal(css.includes('data:font'), false);

  // Шрифти першого екрана сторінка просить заздалегідь, і адреса веде від місця сторінки.
  const ahead = (file) => fonts.find((name) => name.startsWith(file.replace('.woff2', '.')));
  const preload = (root, file) => `<link rel="preload" href="${root}assets/fonts/${ahead(file)}" as="font" type="font/woff2" crossorigin>`;
  const home = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  for (const file of ['inter-cyrillic-400-normal.woff2', 'inter-cyrillic-600-normal.woff2', 'spectral-cyrillic-500-normal.woff2']) {
    assert.ok(home.includes(preload('', file)), file);
  }
  assert.equal((home.match(/rel="preload"/g) || []).length, 3);
  assert.ok(fs.readFileSync(path.join(outDir, 'sytuatsii/zarplata/index.html'), 'utf8').includes(preload('../../', 'inter-cyrillic-400-normal.woff2')));
  assert.ok(fs.readFileSync(path.join(outDir, '404.html'), 'utf8').includes(preload('/', 'inter-cyrillic-400-normal.woff2')));
});

test('the single-file preview holds the fonts inside itself, because the viewer lets no other file in', () => {
  const html = fs.readFileSync(shared.previewFile, 'utf8');
  assert.equal((html.match(/url\(data:font\/woff2;base64,[A-Za-z0-9+/=]+\) format\("woff2"\)/g) || []).length, 10);
  assert.equal(html.includes('url(fonts/'), false);
  assert.equal(html.includes('rel="preload"'), false);
  // Файл лишається далеко від межі розміру, яку ставить вікно перегляду.
  assert.ok(fs.statSync(shared.previewFile).size < 2 * 1024 * 1024);
});

test('every link and file reference on every page leads to a file that exists', () => {
  const { outDir } = shared;
  const broken = [];
  for (const file of htmlFiles(outDir)) {
    const html = fs.readFileSync(path.join(outDir, file), 'utf8');
    assert.equal(html.includes('{{'), false, `${file} has an unexpanded placeholder`);
    for (const match of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      const target = match[1];
      if (/^(https?:|mailto:|data:)/.test(target)) continue;
      const [rawPath, anchor] = target.split('#');
      if (rawPath === '' && anchor !== undefined) {
        if (anchor && !html.includes(`id="${anchor}"`)) broken.push(`${file}: #${anchor}`);
        continue;
      }
      const resolved = rawPath.startsWith('/')
        ? path.join(outDir, rawPath)
        : path.resolve(path.join(outDir, path.dirname(file)), rawPath);
      const real = rawPath.endsWith('/') || rawPath === '.' || rawPath === '..' ? path.join(resolved, 'index.html') : resolved;
      if (!real.startsWith(outDir) || !fs.existsSync(real) || fs.statSync(real).isDirectory()) broken.push(`${file}: ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('pages carry no inline scripts or inline styles, so the strict content policy holds', () => {
  const { outDir } = shared;
  for (const file of htmlFiles(outDir)) {
    const html = fs.readFileSync(path.join(outDir, file), 'utf8');
    assert.equal(/<script(?![^>]*\ssrc=)[^>]*>/.test(html), false, `${file} has an inline script`);
    assert.equal(/\sstyle="/.test(html), false, `${file} has an inline style`);
    assert.equal(/<style[\s>]/.test(html), false, `${file} has a style block`);
    assert.equal(/\son[a-z]+="/.test(html), false, `${file} has an inline event handler`);
  }
});

test('tool pages are kept out of search and content pages are not', () => {
  const { outDir } = shared;
  const robots = (file) => fs.readFileSync(path.join(outDir, file), 'utf8').includes('<meta name="robots" content="noindex">');
  assert.equal(robots('servis/index.html'), true);
  assert.equal(robots('paket/index.html'), true);
  assert.equal(robots('paket/lyst/index.html'), true);
  assert.equal(robots('404.html'), true);
  assert.equal(robots('index.html'), false);
  assert.equal(robots('rozbir/index.html'), false);
  assert.equal(robots('sytuatsii/zarplata/index.html'), false);
  // Юридичні сторінки з порожніми даними продавця є чернетками й у пошук не йдуть.
  assert.equal(robots('oferta/index.html'), true);
  assert.equal(robots('konfidentsiinist/index.html'), true);
});

test('the letter alone has its own address, so the visit counter tells this choice from the package', () => {
  const read = (file) => fs.readFileSync(path.join(shared.outDir, file), 'utf8');
  const letter = read('paket/lyst/index.html');
  assert.ok(letter.includes('<title>Ваш лист-пояснення</title>'));
  assert.ok(letter.includes('<h1>Ваш лист-пояснення</h1>'));
  assert.ok(letter.includes('<div class="section--tight" data-mount="package" data-scope="letter">'));
  assert.ok(letter.includes('<body data-screen="paket-lyst" data-root="../../">'));
  // Сторінка пакета лишається без обмеження.
  assert.ok(read('paket/index.html').includes('<div class="section--tight" data-mount="package">'));
  assert.equal(read('paket/index.html').includes('data-scope'), false);
});

test('the content policy allows the visit counter only when it is switched on', () => {
  const headers = fs.readFileSync(path.join(shared.outDir, '_headers'), 'utf8');
  assert.ok(headers.includes("script-src 'self' https://static.cloudflareinsights.com;"));
  assert.ok(headers.includes("connect-src 'self' https://cloudflareinsights.com;"));

  const off = buildInto({ ...CONFIG, analytics: 'none' });
  const strict = fs.readFileSync(path.join(off.outDir, '_headers'), 'utf8');
  assert.ok(strict.includes("script-src 'self';"));
  assert.ok(strict.includes("connect-src 'self';"));
  assert.equal(strict.includes('cloudflare'), false);
  const privacy = fs.readFileSync(path.join(off.outDir, 'konfidentsiinist/index.html'), 'utf8');
  assert.ok(privacy.includes('Аналітики відвідувань на сайті немає.'));
});

test('with a domain the site gets a sitemap, canonical addresses and a robots file that names the sitemap', () => {
  const { outDir } = buildInto({ ...CONFIG, domain: 'example.com' });
  const sitemap = fs.readFileSync(path.join(outDir, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://example.com/</loc>'));
  assert.ok(sitemap.includes('<loc>https://example.com/sytuatsii/zarplata/</loc>'));
  assert.equal(sitemap.includes('/servis/'), false);
  assert.equal(sitemap.includes('/paket/'), false);
  assert.equal(sitemap.includes('404'), false);
  assert.ok(fs.readFileSync(path.join(outDir, 'robots.txt'), 'utf8').includes('Sitemap: https://example.com/sitemap.xml'));
  assert.ok(fs.readFileSync(path.join(outDir, 'rozbir/index.html'), 'utf8').includes('<link rel="canonical" href="https://example.com/rozbir/">'));
});

test('the preview is one file with every screen, its own styles and script, and no page skeleton', () => {
  const preview = fs.readFileSync(shared.previewFile, 'utf8');
  assert.ok(preview.startsWith('<title>Відповідь банку</title>'));
  assert.equal(/<!doctype|<html[\s>]|<head[\s>]|<body[\s>]/i.test(preview), false);
  assert.equal(preview.includes('{{'), false);
  const screens = [...preview.matchAll(/<section data-screen="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(screens.length, 47); // усі сторінки, крім «не знайдено»
  assert.deepEqual(screens.slice(0, 8), ['home', 'rozbir', 'servis', 'paket', 'paket-lyst', 'lysty', 'dlia-koho', 'dlia-koho-fop']);
  assert.ok(screens.includes('sytuatsii-zarplata'));

  // Кожне посилання в розмітці веде на екран, який є у файлі, або на крок конструктора.
  // Текст скрипта не перевіряємо: посилання в ньому збираються під час роботи.
  const markup = preview.replace(/<script>[\s\S]*<\/script>/, '');
  assert.ok(markup.length < preview.length);
  const steps = ['servis-dani', 'servis-operatsii', 'servis-dokumenty', 'servis-lyst'];
  const ids = new Set([...markup.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  const broken = [];
  for (const match of markup.matchAll(/\shref="([^"]*)"/g)) {
    const target = match[1];
    if (/^(https:|mailto:)/.test(target)) continue;
    const name = target.replace(/^#/, '');
    if (!target.startsWith('#') || !(screens.includes(name) || steps.includes(name) || ids.has(name))) broken.push(target);
  }
  assert.deepEqual(broken, []);
  assert.equal(/<script[^>]*\ssrc=/.test(preview), false);
  assert.equal(/<link[^>]*stylesheet/.test(preview), false);
});

test('the script is valid and stays quiet where there is no browser', () => {
  const js = fs.readFileSync(path.join(shared.outDir, shared.result.assets.js), 'utf8');
  assert.doesNotThrow(() => new vm.Script(js));
  assert.doesNotThrow(() => vm.runInNewContext(js, {}));
});

test('a build with wrong settings stops and names every problem', () => {
  const SELLER = [
    'seller.name: для платного режима нужно имя продавца (ФОП)',
    'seller.taxId: для платного режима нужен РНОКПП продавца',
    'seller.address: для платного режима нужен адрес регистрации продавца (его требует закон об электронной коммерции)',
    'contact.email: для платного режима нужен адрес для обращений',
  ];
  // Оплата по умолчанию идёт через банк: ссылок и ключей для неё не нужно, только продавец и почта.
  assert.equal(CONFIG.pay.provider, 'mono');
  assert.throws(() => buildInto({ ...CONFIG, mode: 'paid' }), (error) => {
    assert.deepEqual(error.problems, SELLER);
    return true;
  });
  // С оплатой по постоянным ссылкам сборка просит ещё ссылки и ключи.
  assert.throws(
    () => buildInto({ ...CONFIG, mode: 'paid', pay: { ...CONFIG.pay, provider: 'link' } }),
    (error) => {
      assert.deepEqual(error.problems, [
        ...SELLER,
        'pay.links.letter: нужна ссылка на оплату, которая начинается с https://',
        'pay.links.package: нужна ссылка на оплату, которая начинается с https://',
        'pay.links.extended: нужна ссылка на оплату, которая начинается с https://',
        "pay.links['letter-package']: нужна ссылка на доплату, которая начинается с https://",
        "pay.links['letter-extended']: нужна ссылка на доплату, которая начинается с https://",
        "pay.links['package-extended']: нужна ссылка на доплату, которая начинается с https://",
        'keyHashes.letter: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)',
        'keyHashes.package: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)',
        'keyHashes.extended: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)',
      ]);
      return true;
    },
  );
});

test('every paid option and the rule of paying the difference are named wherever prices are explained', () => {
  const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  const links = Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.com/${id}`]));
  const paid = buildInto({
    ...CONFIG,
    mode: 'paid',
    seller: { name: 'ФОП Приклад Іван Іванович', taxId: '1234567890', address: 'м. Київ' },
    contact: { email: 'help@example.com', telegram: '' },
    pay: { provider: 'link', links },
    keyHashes: { letter: [hash.replace(/^ba/, 'cd')], package: [hash], extended: [hash.replace(/^ba/, 'ab')] },
  });
  const read = (built, file) => fs.readFileSync(path.join(built.outDir, file), 'utf8');
  // Між числом і «грн» стоїть нерозривний пробіл, щоб ціна не розривалася між рядками.
  const inTerms = '<p>Лише лист-пояснення коштує 100\u00a0грн, пакет відповіді 349\u00a0грн, розширений пакет 690\u00a0грн. Ціна остаточна й включає всі податки, оплата разова, підписки немає.</p>\n<p>Якщо дешевший варіант уже оплачено, дорожчий можна отримати з доплатою різниці в ціні.</p>';
  const inAnswer = '<p>Розбір запиту безкоштовний. Лише лист-пояснення коштує 100\u00a0грн, пакет відповіді 349\u00a0грн, розширений пакет 690\u00a0грн. Це разовий платіж, підписки немає.</p><p>Почати можна з дешевшого варіанта: до дорожчого доплачують лише різницю в ціні.</p>';
  assert.ok(read(paid, 'oferta/index.html').includes(inTerms));
  assert.ok(read(paid, 'pytannia/index.html').includes(inAnswer));
  // До запуску оплати ціни показано так само, як після нього; в оферті платних послуг ще немає.
  assert.ok(read(shared, 'pytannia/index.html').includes(inAnswer));
  assert.equal(read(shared, 'oferta/index.html').includes('доплат'), false);
  assert.equal(shownText(read(shared, 'oferta/index.html')).includes('100\u00a0грн'), false);
  const open = buildInto({ ...CONFIG, mode: 'open' });
  for (const file of ['pytannia/index.html', 'oferta/index.html']) {
    const text = shownText(read(open, file));
    for (const price of ['100\u00a0грн', '349', '690', 'різницю в ціні']) assert.equal(text.includes(price), false, `${file}: ${price}`);
  }
});

test('the home page lists the free analysis and the three paid options from the cheapest to the dearest', () => {
  const home = fs.readFileSync(path.join(shared.outDir, 'index.html'), 'utf8');
  const plans = home.slice(home.indexOf('id="plans"'));
  const cards = [...plans.matchAll(/<h3>([^<]+)<\/h3><p class="plan__price">([^<]+)<\/p>/g)].map((match) => [match[1], match[2]]);
  assert.deepEqual(cards, [
    ['Розбір запиту', '0 грн'],
    ['Лише лист', '100\u00a0грн'],
    ['Пакет відповіді', '349\u00a0грн'],
    ['Розширений пакет', '690\u00a0грн'],
  ]);
  assert.ok(home.includes('<div class="card plan"><h3>Лише лист</h3><p class="plan__price">100\u00a0грн</p><ul><li>Лист-пояснення у Word</li><li>Реєстр операцій: аркуш-додаток у файлі листа</li></ul></div>'));
  assert.ok(shownText(home).includes('Почнете з дешевшого варіанта, і до дорожчого доплатите лише різницю в ціні.'));
  // Знахідка перевірки: «Реєстр операцій» у цінах виглядав окремим документом, а це аркуш того самого файлу, що й лист.
  const plain = shownText(home).replace(/\s+/g, ' ');
  assert.equal(home.includes('<li>Реєстр операцій</li>'), false);
  assert.equal((home.match(/<li>Реєстр операцій: аркуш-додаток у файлі листа<\/li>/g) || []).length, 2);
  assert.ok(plain.includes('Реєстр операцій. Таблиця окремим аркушем у тому самому файлі, що й лист: вмикається прапорцем на останньому кроці, зручно, коли операцій багато.'));
});

test('under the prices the home page leads to the free analysis, where every option starts', () => {
  const home = fs.readFileSync(path.join(shared.outDir, 'index.html'), 'utf8');
  const start = home.indexOf('id="tsiny"');
  const section = home.slice(start, home.indexOf('</section>', start));
  const tail = section.slice(section.indexOf('<h3>Розширений пакет</h3>'));
  assert.ok(tail.includes('<a class="btn" href="rozbir/">Почати з безкоштовного розбору</a>'), tail);
  assert.ok(shownText(tail).includes('Оплата потрібна лише тоді, коли ви відкриваєте готові документи.'));
  // Де все безкоштовно, цін і цього рядка немає.
  const open = buildInto({ ...CONFIG, mode: 'open' });
  assert.equal(fs.readFileSync(path.join(open.outDir, 'index.html'), 'utf8').includes('Почати з безкоштовного розбору'), false);
});

// Кольори беремо зі стилів тим самим способом, що й перевірка тем: перший запис :root і темний запис.
function paletteOf(selector) {
  const css = fs.readFileSync(new URL('../src/css/app.css', import.meta.url), 'utf8');
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `the stylesheet has no block ${selector}`);
  const text = css.slice(start + selector.length + 2, css.indexOf('}', start));
  return Object.fromEntries([...text.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]));
}

test('the icon of the site and the colour of the browser bar are taken from the palette of the styles', () => {
  const { outDir } = shared;
  const light = paletteOf('\n:root');
  const dark = paletteOf(':root[data-theme="dark"]');
  for (const name of ['--deep', '--deep-ink', '--brass-deep', '--surface']) assert.match(light[name] || '', /^#[0-9a-f]{6}$/, `the light theme has no ${name}`);

  // Значок: глибокий синій аркуш, світлі рядки, латунна позначка. Старого синього в ньому вже немає.
  const icon = fs.readFileSync(path.join(outDir, 'favicon.svg'), 'utf8');
  assert.ok(icon.includes(`<rect width="32" height="32" rx="7" fill="${light['--deep']}"/>`), icon);
  assert.ok(icon.includes(`stroke="${light['--deep-ink']}"`), icon);
  assert.ok(icon.includes(`stroke="${light['--brass-deep']}"`), icon);
  assert.equal(icon.includes('#1f4b8f'), false);

  // Смуга браузера на телефоні зливається з шапкою сайту у світлій і в темній темі.
  for (const file of ['index.html', 'sytuatsii/zarplata/index.html', '404.html']) {
    const html = fs.readFileSync(path.join(outDir, file), 'utf8');
    assert.deepEqual([...html.matchAll(/<meta name="theme-color"[^>]*>/g)].map((match) => match[0]), [
      `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${light['--surface']}">`,
      `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${dark['--surface']}">`,
    ], file);
  }
});

test('the first screen of the home page counts what the site really holds', () => {
  const { outDir } = shared;
  const home = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  const hero = home.slice(home.indexOf('<section class="hero">'), home.indexOf('</section>'));
  const list = hero.match(/<ul class="hero__facts">([\s\S]*?)<\/ul>/);
  assert.ok(list, 'the first screen has no list of facts');
  const facts = [...list[1].matchAll(/<li><strong>([^<]+)<\/strong> <span>([^<]+)<\/span><\/li>/g)].map((match) => [match[1], match[2]]);

  // Рахуємо самі: сторінки ситуацій із документами (без сторінки-відмови), сторінки груп клієнтів, листи на сторінці листів.
  const pages = htmlFiles(outDir);
  const withDocs = pages
    .filter((file) => /^sytuatsii\/[^/]+\/index\.html$/.test(file))
    .filter((file) => fs.readFileSync(path.join(outDir, file), 'utf8').includes('<h2>Які документи зібрати</h2>'));
  const groups = pages.filter((file) => /^dlia-koho\/[^/]+\/index\.html$/.test(file));
  assert.equal(withDocs.length, 25);
  assert.equal(groups.length, 9);
  assert.equal(EXTRA_LETTERS.length, 6);
  assert.deepEqual(facts, [
    ['25', 'ситуацій з документами й прикладом формулювання'],
    ['9', 'груп клієнтів, для кожної своя сторінка'],
    ['6', 'листів для ситуацій до й після основної відповіді'],
    ['0 грн', 'коштує розбір запиту'],
  ]);
  // Перший екран звертається до обох груп, для яких працює сервіс.
  assert.ok(hero.includes('<p class="eyebrow">Для фізичних осіб і підприємців</p>'));
  assert.ok(hero.indexOf('<p class="eyebrow">') < hero.indexOf('<h1>'));
});

test('the settings given to the build are the settings the script works with', () => {
  const { outDir, result } = buildInto({ ...CONFIG, mode: 'open', analytics: 'none' });
  const js = fs.readFileSync(path.join(outDir, result.assets.js), 'utf8');
  assert.ok(js.includes('"mode":"open"'));
  assert.equal(js.includes('"mode":"prelaunch"'), false);
  // У відкритому режимі цін на сайті немає. Дивимося на текст для людини: у назвах файлів стилів трапляються будь-які цифри.
  const home = shownText(fs.readFileSync(path.join(outDir, 'index.html'), 'utf8'));
  assert.ok(home.includes('Відповідь банку'));
  assert.equal(home.includes('349'), false);
  assert.equal(home.includes('690'), false);
  assert.equal(home.includes('100\u00a0грн'), false);
  assert.equal(home.includes('Лише лист'), false);
});

test('a rebuild removes pages that are no longer produced', () => {
  const { outDir, previewFile } = buildInto();
  const stale = path.join(outDir, 'stara-storinka');
  fs.mkdirSync(stale);
  fs.writeFileSync(path.join(stale, 'index.html'), 'old');
  build({ config: CONFIG, outDir, previewFile, today: TODAY });
  assert.equal(fs.existsSync(stale), false);
});

test('the build refuses to clean a folder that does not look like an earlier build', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-build-'));
  const outDir = path.join(dir, 'documents');
  fs.mkdirSync(outDir);
  fs.writeFileSync(path.join(outDir, 'important.txt'), 'keep me');
  assert.throws(() => build({ config: CONFIG, outDir, previewFile: path.join(dir, 'preview.html'), today: TODAY }), /не похожа на прежнюю сборку/);
  assert.equal(fs.readFileSync(path.join(outDir, 'important.txt'), 'utf8'), 'keep me');
});

test('every page with sources says when exactly those pages were read', () => {
  const raw = (file) => fs.readFileSync(path.join(shared.outDir, file), 'utf8');
  const read = (file) => shownText(raw(file)).replace(/\s+/g, ' ');
  // Дати під переліком джерел мають бути саме датами читання сторінок із цього переліку: ні більше, ні менше.
  const sourcesOf = (file) => {
    const list = raw(file).match(/<h2>Джерела<\/h2><ul class="source-list">([\s\S]*?)<\/ul>/);
    assert.ok(list, `${file} has no list of sources`);
    const urls = [...list[1].matchAll(/href="([^"]+)"/g)].map((found) => found[1].replace(/&amp;/g, '&'));
    assert.ok(urls.length > 0, file);
    const ids = urls.map((url) => Object.keys(SOURCES).find((id) => SOURCES[id].url === url));
    assert.equal(ids.includes(undefined), false, `${file} links to a page that is not in the list of sources`);
    return ids;
  };
  const several = [];
  for (const file of ['sytuatsii/povernennia-borhu/index.html', 'sytuatsii/zarplata/index.html', 'sytuatsii/novyi-fop/index.html', 'dlia-koho/fop/index.html', 'dlia-koho/kupivlia-zhytla/index.html']) {
    const ids = sourcesOf(file);
    assert.ok(read(file).includes(`Сторінки перечитано ${checkedText(ids)}. Вимоги банків змінюються`), file);
    if (checkedDates(ids).length > 1) several.push(file);
  }
  // Сторінки, джерела яких читали в різні дні, називають усі ці дні.
  assert.ok(several.length > 0);
  // Унизу кожної сторінки й на сторінці про сервіс названо проміжок для всього переліку.
  const footer = `Правила й поради звірено з відкритими джерелами: сторінки перечитано ${checkedSpanText()}.`;
  assert.match(checkedSpanText(), /^з \d{2}\.\d{2}\.\d{4} по \d{2}\.\d{2}\.\d{4}$/);
  assert.ok(read('index.html').includes(footer));
  assert.ok(read('sytuatsii/zarplata/index.html').includes(footer));
  assert.ok(read('pro-servis/index.html').includes(`Кожну сторінку зі списку було відкрито й прочитано. Останнє читання: ${checkedSpanText()}.`));
  assert.equal(read('pro-servis/index.html').includes('undefined'), false);
});

test('a situation page says in its own words who the other side of the operation is', () => {
  const read = (file) => shownText(fs.readFileSync(path.join(shared.outDir, file), 'utf8')).replace(/\s+/g, ' ');
  const lead = 'Пишіть від першої особи й тільки те, що було насправді: дата, сума, ';
  const tail = ' і чим це підтверджено. Ось приклад формулювання.';

  // Покупка завжди є оплатою продавцеві.
  const purchase = read('sytuatsii/kupivlia-maina/index.html');
  assert.ok(purchase.includes('Купівля житла чи авто: що відповісти банку про походження коштів'));
  assert.ok(purchase.includes(`${lead}кому ви заплатили, за що${tail}`));
  assert.ok(purchase.includes('14.10.2026, списання 2 400 000,00 грн. Продавець: Мельничук Оксана Василівна. Суть операції: оплата за квартиру за договором купівлі-продажу'));
  // Сторінка називає дати читання всіх своїх джерел, і тих, на які спираються поради про документи.
  assert.ok(purchase.includes('Сторінки перечитано 28.11.2026, 01.12.2026, 02.12.2026 і 03.12.2026. Вимоги банків змінюються'));

  // Адвокат може не називати клієнта, тому платника немає ні в підказці, ні в прикладі.
  const advocate = read('sytuatsii/honorar-advokata/index.html');
  assert.ok(advocate.includes('Гонорар адвоката: що відповісти банку і як зберегти адвокатську таємницю'));
  assert.ok(advocate.includes(`${lead}за що надійшли гроші${tail}`));
  assert.ok(advocate.includes('05.10.2026, надходження 20 000,00 грн. Суть операції: гонорар за правничу допомогу; відомості про клієнта становлять адвокатську таємницю.'));
  assert.equal(advocate.includes('Платник:'), false);
  assert.ok(advocate.includes('Чесно про цю ситуацію Поради для цієї ситуації є позицією Ради адвокатів України, а не банку.'));
  // Рішення ради адвокатів перечитано ще раз 02.12.2026, того ж дня прочитано сторінки про облік доходів і про реєстр адвокатів.
  assert.ok(advocate.includes('Сторінки перечитано 28.11.2026, 01.12.2026, 02.12.2026 і 03.12.2026. Вимоги банків змінюються'));

  // Решта сторінок говорить, як і раніше.
  assert.ok(read('sytuatsii/zarplata/index.html').includes(`${lead}хто переказав гроші, за що${tail}`));
  assert.ok(read('sytuatsii/fop-vytraty/index.html').includes(`${lead}хто платник чи отримувач, за що${tail}`));
});

// Знахідка перевірки: сторінка про криптовалюту обіцяла сказати, куди звернутися, а казала лише «до юриста».
test('the page about cryptocurrency says where advocates are listed and what can be done while looking for one', () => {
  const html = fs.readFileSync(path.join(shared.outDir, 'sytuatsii/kryptovaliuta/index.html'), 'utf8');
  const list = html.match(/<h2>Що можна зробити<\/h2>\s*<ul>([\s\S]*?)<\/ul>/);
  assert.ok(list, 'the page has no «Що можна зробити» list');
  const items = [...list[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((found) => found[1]);
  assert.equal(items.length, 6);
  assert.equal(items[0], 'Зверніться до юриста, який працює з банками й фінансовим моніторингом.');
  assert.ok(items[1].startsWith('Адвоката можна шукати в Єдиному реєстрі адвокатів України на сайті Національної асоціації адвокатів України.'), items[1]);
  assert.ok(items[1].includes(`href="${SOURCES.erau.url}"`), items[1]);
  // Друга повторна перевірка: і слово про безоплатну правничу допомогу, з його власним джерелом.
  assert.ok(items[2].startsWith('Право на безоплатну вторинну правничу допомогу мають визначені категорії громадян.'), items[2]);
  assert.ok(items[2].includes('0 800 213 103'), items[2]);
  assert.ok(items[2].includes(`href="${SOURCES.legal_aid.url}"`), items[2]);
  assert.equal(items[3], 'Поки шукаєте юриста, письмово попросіть банк продовжити строк відповіді. Наприклад: «Прошу продовжити строк відповіді на ваш запит: мені потрібен час, щоб отримати правову допомогу». Якщо банк уже обмежив операції, спитайте про причину: «Запит про причину обмеження» сервіс складає безкоштовно на сторінці <a href="../../lysty/">«Додаткові листи»</a>.');
  assert.equal(items[4].replace(/<[^>]+>/g, ''), 'Не вигадуйте іншого пояснення для таких надходжень: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні (Дебет-Кредит, 21.04.2021).');
  assert.ok(items[4].includes(`href="${SOURCES.dtkt_art15.url}"`), items[4]);
  assert.equal(items[5], 'Якщо банк питає й про інші операції, для них сервіс працює як зазвичай.');
  // Джерела названо й унизу сторінки, з датою, коли їх перечитували.
  assert.match(html, /<h2>Джерела<\/h2><ul class="source-list">[\s\S]*?Єдиний реєстр адвокатів України: пошук адвоката[\s\S]*?консультація Міністерства юстиції України/);
  // Кнопки до розбору на цій сторінці, як і раніше, немає.
  assert.equal(/data-pick=/.test(html), false);
});

// Знахідка перевірки: на сторінці «Спадщина» не було ні слова про декларацію й податок.
test('the page about inheritance says who files a declaration, with the page it comes from, and where to ask about the tax', () => {
  const html = fs.readFileSync(path.join(shared.outDir, 'sytuatsii/spadshchyna/index.html'), 'utf8');
  const know = html.match(/<h2>Варто знати<\/h2><ul>([\s\S]*?)<\/ul>/);
  assert.ok(know, 'the page has no «Варто знати» block');
  const items = [...know[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((found) => found[1]);
  assert.equal(items.length, 2);
  assert.match(items[0], /^Серед тих, хто подає декларацію про майновий стан і доходи, податкова називає людей, які отримали спадщину не від родичів першого та другого ступеня споріднення\./);
  assert.match(items[0], new RegExp(`href="${SOURCES.buh_decl.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  assert.equal(items[1], 'Чи треба подавати декларацію й сплачувати податок саме з вашої спадщини, уточніть у нотаріуса, який вів спадкову справу, або в податковій: податкових порад сервіс не дає.');
});

// Знахідка перевірки: зі сторінки ситуації кнопка вела до розбору, де ту саму ситуацію треба було шукати й позначати знову.
test('the button on a situation page carries its situation to the analysis, and no other page does', () => {
  const picks = (file) => {
    const html = fs.readFileSync(path.join(shared.outDir, file), 'utf8');
    return [...html.matchAll(/<a\b[^>]*\bdata-pick="([^"]*)"[^>]*>/g)].map((found) => ({ id: found[1], tag: found[0] }));
  };
  const pages = new Set();
  // «Інше» власної сторінки не має: воно є лише в переліку розбору.
  const withPage = SITUATIONS.filter((s) => SITUATION_PAGES[s.id]);
  assert.equal(withPage.length, 26);
  for (const s of withPage) {
    const file = `sytuatsii/${SITUATION_PAGES[s.id].slug}/index.html`;
    pages.add(file);
    const found = picks(file);
    // Сторінка випадку, якого сервіс не бере, до розбору не кличе й нічого з собою не несе.
    if (s.supported === false) {
      assert.deepEqual(found, [], s.id);
      continue;
    }
    assert.deepEqual(found.map((item) => item.id), [s.id], s.id);
    assert.match(found[0].tag, /class="btn" href="\.\.\/\.\.\/rozbir\/"/, s.id);
  }
  for (const file of htmlFiles(shared.outDir)) {
    if (!pages.has(file)) assert.deepEqual(picks(file), [], file);
  }
  // У перегляді одним файлом ті самі кнопки несуть ті самі ситуації.
  const preview = fs.readFileSync(shared.previewFile, 'utf8');
  const inPreview = [...preview.matchAll(/<a\b[^>]*\bdata-pick="([^"]*)"[^>]*>/g)].map((found) => found[1]).sort();
  assert.deepEqual(inPreview, withPage.filter((s) => s.supported !== false).map((s) => s.id).sort());
});

test('the page of additional letters names every letter it offers, the notice about advocate secrecy too', () => {
  const html = fs.readFileSync(path.join(shared.outDir, 'lysty/index.html'), 'utf8');
  assert.ok(html.includes('<meta name="description" content="Запит про причину обмеження, клопотання про продовження строку, відповідь на повторний запит, скарга керівництву банку, заява про залишок коштів і повідомлення про адвокатську таємницю.">'));
  // У переліку розширеного пакета на головній лист з’являється сам, бо перелік складається з того самого списку.
  const home = fs.readFileSync(path.join(shared.outDir, 'index.html'), 'utf8');
  assert.ok(home.includes('<li>Повідомлення про адвокатську таємницю</li>'));
});

test('every group of clients has its own page, and the home page, the header and the footer lead to them', () => {
  const read = (file) => fs.readFileSync(path.join(shared.outDir, file), 'utf8');
  const slugs = ['fop', 'it-i-fryilans', 'advokaty-i-yurysty', 'kupivlia-zhytla', 'prodazh-maina', 'deklaratsiia-pro-dokhody', 'perekazy-vid-ridnykh', 'derzhsluzhbovtsi', 'volontery'];
  const hub = read('dlia-koho/index.html');
  assert.ok(hub.includes('<h1>Кому допоможе сервіс</h1>'));
  const home = read('index.html');
  for (const slug of slugs) {
    assert.ok(fs.existsSync(path.join(shared.outDir, `dlia-koho/${slug}/index.html`)), slug);
    assert.ok(hub.includes(`href="../dlia-koho/${slug}/"`), `the hub does not lead to ${slug}`);
    assert.ok(home.includes(`href="dlia-koho/${slug}/"`), `the home page does not lead to ${slug}`);
  }
  // На головній групи стоять окремим розділом, вище за перелік операцій.
  assert.ok(home.indexOf('id="audiences"') > 0);
  assert.ok(home.indexOf('id="audiences"') < home.indexOf('Про які операції питає банк'));

  const nested = read('dlia-koho/derzhsluzhbovtsi/index.html');
  assert.ok(home.includes('<a href="dlia-koho/">Для кого</a>'));
  assert.ok(nested.includes('<a href="../../dlia-koho/">Для кого</a>'));
  assert.ok(nested.includes('<title>Публічним службовцям і політично значущим особам: що банк має право питати</title>'));
  assert.equal(nested.includes('<meta name="robots" content="noindex">'), false);
  const footer = home.slice(home.indexOf('<footer'));
  assert.ok(footer.includes('<a href="dlia-koho/">Для кого сервіс</a>'));

  const withDomain = buildInto({ ...CONFIG, domain: 'example.com' });
  const sitemap = fs.readFileSync(path.join(withDomain.outDir, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://example.com/dlia-koho/</loc>'));
  assert.ok(sitemap.includes('<loc>https://example.com/dlia-koho/derzhsluzhbovtsi/</loc>'));
});

test('a situation page leads to the groups it matters to, and the questions cover the new groups', () => {
  const read = (file) => fs.readFileSync(path.join(shared.outDir, file), 'utf8');
  const purchase = read('sytuatsii/kupivlia-maina/index.html');
  assert.ok(purchase.includes('<h2>Кому це близько</h2>'));
  assert.ok(purchase.includes('<a href="../../dlia-koho/kupivlia-zhytla/">Тим, хто купує житло чи авто</a>'));
  const advocate = read('sytuatsii/honorar-advokata/index.html');
  assert.ok(advocate.includes('<a href="../../dlia-koho/advokaty-i-yurysty/">Адвокатам, юристам і бухгалтерам</a>'));
  // Ситуацію, якої немає в жодній групі, цей розділ не обтяжує.
  assert.equal(read('sytuatsii/kryptovaliuta/index.html').includes('Кому це близько'), false);

  const faq = shownText(read('pytannia/index.html')).replace(/\s+/g, ' ');
  for (const question of [
    'Я купую квартиру чи авто. Чи допоможе сервіс підтвердити походження коштів?',
    'Я державний службовець. Що банк має право в мене питати?',
    'Чи заповнює сервіс декларацію про доходи?',
    'Я адвокат. Чи мушу я показувати банку договори з клієнтами?',
  ]) assert.ok(faq.includes(question), question);
  assert.ok(faq.includes('Ні. Декларацію про майновий стан і доходи ви подаєте самі'));
  assert.ok(read('pytannia/index.html').includes('href="../dlia-koho/advokaty-i-yurysty/"'));
});

// Відповідь на одне питання зі сторінки питань: розмітка і те, що бачить людина.
function faqAnswer(html, question) {
  const start = html.indexOf(`<summary><span>${question}</span></summary>`);
  assert.notEqual(start, -1, question);
  const answer = html.slice(start, html.indexOf('</details>', start));
  return { html: answer, text: shownText(answer).replace(/\s+/g, ' ').trim() };
}

test('the answer about the time to respond says that the law sets no term and names the usual range with its sources', () => {
  const page = fs.readFileSync(path.join(shared.outDir, 'pytannia/index.html'), 'utf8');
  const answer = faqAnswer(page, 'Скільки часу є на відповідь?');
  assert.ok(answer.text.includes('закон строку не встановлює'), answer.text);
  assert.ok(answer.text.includes('від 2 до 5 робочих днів'), answer.text);
  assert.ok(answer.text.includes('чотири робочі дні'), answer.text);
  // Чотири дні названо лише як одну з оцінок, а не як типовий строк.
  assert.equal(answer.text.includes('типовим'), false);
  // Кожна з двох оцінок має посилання на сторінку, з якої її взято.
  assert.ok(answer.html.includes(`href="${SOURCES.dtkt_guide.url}"`));
  assert.ok(answer.html.includes(`href="${SOURCES.unba.url}"`));
  // Що робить сервіс, коли строку в тексті банку немає.
  assert.ok(answer.text.includes('рахує за найкоротшим'), answer.text);
});

test('the example letter on the home page is a figure with a name, so a screen reader announces what it is', () => {
  const home = fs.readFileSync(path.join(shared.outDir, 'index.html'), 'utf8');
  // Підпис на блоці без ролі читачі екрана не озвучують: тому блок має роль ілюстрації.
  assert.ok(home.includes('<div class="paper paper--clip" role="figure" aria-label="Приклад листа-пояснення">'));
});

// Знахідки перевірки: сторінки ситуацій показують ті самі переліки документів, які потім просить конструктор.
test('a situation page lists the documents by direction and sets the documents about the source of the money apart', () => {
  const { outDir } = shared;
  const docsOf = (slug) => {
    const html = fs.readFileSync(path.join(outDir, 'sytuatsii', slug, 'index.html'), 'utf8');
    const from = html.indexOf('<h2>Які документи зібрати</h2>');
    const to = html.indexOf('<h2>Як пояснити операцію в листі</h2>');
    assert.ok(from !== -1 && to > from, slug);
    return html.slice(from, to);
  };
  const headings = (html) => [...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map((match) => match[1]);

  const own = docsOf('fop-vlasni-koshty');
  assert.deepEqual(headings(own), ['Коли ви поповнюєте рахунок ФОП своїми грошима', 'Коли ви переказуєте гроші з рахунку ФОП собі']);
  const second = own.indexOf('<h3>Коли ви переказуєте гроші з рахунку ФОП собі</h3>');
  assert.ok(own.indexOf('<strong>Виписка з особистого рахунку чи картки, з якої надійшли кошти</strong>') < second);
  assert.ok(own.indexOf('<strong>Виписка з рахунку ФОП</strong>', second) > second);
  // Особиста картка буває в тому самому банку: слів «в іншому банку» на сторінці більше немає.
  assert.equal(own.includes('в іншому банку'), false);
  assert.ok(own.includes('Які саме, залежить від того, надійшли гроші на рахунок чи списані з нього.'));

  const purchase = docsOf('kupivlia-maina');
  assert.deepEqual(headings(purchase), []);
  assert.ok(purchase.includes('Для цієї ситуації головний такий:'));
  assert.ok(purchase.includes('<p>Джерело коштів підтверджують документи про те, звідки гроші взялися спочатку. Візьміть ті, що відповідають вашому випадку:</p>'));
  assert.equal(purchase.includes('будь-який із цих документів'), false);
  assert.equal(purchase.includes('Можуть знадобитися додатково:'), false);
  const lead = purchase.indexOf('Джерело коштів підтверджують');
  assert.ok(purchase.indexOf('<strong>Договір купівлі-продажу майна, за яке ви платите</strong>') < lead);
  assert.ok(purchase.indexOf('<strong>Документи про доходи минулих років, з яких складалися заощадження</strong>') > lead);
  assert.ok(purchase.indexOf('<strong>Кредитний договір</strong>') > lead);

  const fund = docsOf('zbir-koshtiv');
  assert.deepEqual(headings(fund), ['Для внесків, що надійшли на рахунок', 'Для оплат із зібраних коштів']);

  // Сторінка ситуації з одним переліком лишається без підзаголовків.
  const family = docsOf('perekaz-vid-blyzkykh');
  assert.deepEqual(headings(family), []);
  assert.ok(family.includes('Для цієї ситуації головні такі:'));
  assert.ok(family.includes('Можуть знадобитися додатково:'));
});

// Чотири доповнення головної за референсами (07.12.2026): блок про дані, мітки ціни над кроками,
// позначка рекомендованого пакета і друга половина заголовка окремим кольором.
test('the home page says what happens to the data, marks which steps are free and which package is recommended', () => {
  const home = fs.readFileSync(path.join(shared.outDir, 'index.html'), 'utf8');
  assert.ok(home.includes('<h1>Банк надіслав запит фінмоніторингу? <span class="hero__accent">Розберемо його і зберемо відповідь</span></h1>'));
  const steps = home.slice(home.indexOf('<ol class="numbered numbered--path">'), home.indexOf('</ol>', home.indexOf('<ol class="numbered numbered--path">')));
  assert.deepEqual([...steps.matchAll(/<span class="step-tag[^"]*">([^<]+)<\/span>/g)].map((m) => m[1].replace(/\u00a0/g, " ")), ["Безкоштовно", "Безкоштовно", "Від 100 грн"]);
  const start = home.indexOf('<section class="section section--deep" id="dani">');
  assert.ok(start > home.indexOf('Як це працює') && start < home.indexOf('Що входить у пакет відповіді'));
  const data = shownText(home.slice(start, home.indexOf('</section>', start))).replace(/\s+/g, ' ');
  for (const words of ['Що відбувається з вашими даними', 'Обробка у вашому браузері', 'На сервер вони не надсилаються.', 'Без реєстрації', 'Стираєте самі, коли схочете', 'сервіс перепитає й зітре справу', 'Кнопка «Стерти дані й почати нову справу» є внизу кожного екрана сервісу', 'Як сервіс поводиться з даними']) {
    assert.ok(data.includes(words), words);
  }
  assert.match(home, /<p class="trust-more"><a href="[^"]*konfidentsiinist\/">/);
  // Третя повторна перевірка: стирання має два натиски, а за 100 грн дають лист, а не пакет.
  assert.equal(data.includes('одним натиском'), false);
  assert.ok(steps.includes('<h3>Отримайте лист або пакет</h3>'));
  assert.ok(home.includes('<div class="card plan plan--main"><p class="plan__badge">Рекомендуємо</p><h3>Пакет відповіді</h3>'));
  assert.equal((home.match(/plan__badge/g) || []).length, 1);
});

// Приклад на головній: запит банку і те, що з нього покаже сервіс. Блок не намальовано руками: його пише той самий
// розбір, який працює в сервісі, тож обіцянка на головній і результат на екрані розбору не розійдуться.
test('the home page shows a worked example that the real analysis produced', () => {
  const home = fs.readFileSync(path.join(shared.outDir, 'index.html'), 'utf8');
  const start = home.indexOf('<section class="section showcase" id="example">');
  assert.ok(start > 0, 'the example section is on the page');
  assert.ok(start > home.indexOf('<section class="hero">') && start < home.indexOf('id="audiences"'), 'right after the first screen');
  const section = home.slice(start, home.indexOf('</section>', start));
  const text = shownText(section.replace(/<\/?mark>/g, '')).replace(/\s+/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const demo = demoCase('person', TODAY);
  const analysis = buildAnalysis(demo, TODAY);
  assert.ok(text.includes(demo.request.text), 'the message of the bank is shown whole');
  // Дату відповіді показано поруч із датою отримання, без «лишилося N днів»: сторінку збирають один раз,
  // і лічильник днів на ній застарів би наступного ж дня.
  assert.ok(text.includes('Повідомлення банку, отримане 27.11.2026'));
  assert.ok(text.includes('Відповісти треба не пізніше 02.12.2026 Банк дав 3 робочі дні від дати отримання запиту.'), text.slice(0, 900));
  assert.equal(/лишил/.test(text), false);
  assert.ok(text.includes(analysis.kindTitle));
  for (const topic of analysis.topics) assert.ok(text.includes(topic.title), topic.title);
  const docs = analysis.situations[0].sections[0].docs;
  assert.ok(docs.length >= 2);
  for (const doc of docs) assert.ok(text.includes(doc.title), doc.title);
  assert.ok(text.includes(`Документи для ситуації «${analysis.situations[0].title}»`));
  // Слова банку, з яких сервіс бере строк і тему, виділено в тексті.
  assert.match(section, /<mark>протягом 3 \(трьох\) робочих днів<\/mark>/);
  assert.match(section, /<mark>джерела походження коштів<\/mark>/);
  assert.ok(text.includes('Це приклад: повідомлення, дати й обставини вигадані.'));
  assert.equal(section.includes('undefined'), false);
});

// Знахідка другої повторної перевірки: сторінки показують документи з порадами «де взяти», а джерел цих порад унизу не було.
test('every situation page lists the sources of the documents it shows', () => {
  for (const [id, meta] of Object.entries(SITUATION_PAGES)) {
    const situation = situationById(id);
    if (situation.supported === false) continue;
    const html = fs.readFileSync(path.join(shared.outDir, `sytuatsii/${meta.slug}/index.html`), 'utf8');
    const list = html.match(/<h2>Джерела<\/h2><ul class="source-list">([\s\S]*?)<\/ul>/);
    const docs = allDocIds(situation).filter((doc) => DOCS[doc].src.length > 0);
    if (docs.length === 0) continue;
    assert.ok(list, `${id} shows documents with sources and has no list of sources`);
    for (const doc of docs) {
      for (const src of DOCS[doc].src) assert.ok(list[1].includes(`href="${SOURCES[src].url.replace(/&/g, '&amp;')}"`), `${id}: «${DOCS[doc].title}» rests on ${src}`);
    }
  }
});

test('the answers and the page about the service say what the read pages say', () => {
  const read = (file) => fs.readFileSync(path.join(shared.outDir, file), 'utf8');
  const tidy = (html) => shownText(html).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')');
  const faq = tidy(read('pytannia/index.html'));
  assert.equal(faq.includes('неохоче'), false);
  // Друга повторна перевірка: заголовок «Яких документів банки не приймають?» був сильніший за джерела.
  assert.equal(faq.includes('Яких документів банки не приймають?'), false);
  assert.match(faq, /Які документи банк може не взяти до розгляду\?/);
  assert.match(faq, /Розписок і договорів позики у простій письмовій формі немає в переліку документів, якими, за 7eminar, підтверджують походження коштів \(7eminar, 20\.07\.2026\)\. Скановані копії або фото документів ПриватБанк, наприклад, приймає, а фото чи знімки екрана виписок з інших банків до розгляду не бере \(ПриватБанк\)\. Вимоги свого банку уточніть у нього\./);
  assert.equal(faq.includes('сформовані установою'), false);
  // Слова про обов’язок банку відмовити за неправдиві відомості стоять із джерелом усюди, де їх сказано.
  const cited = 'За неправдиві відомості банк зобов’язаний відмовити в обслуговуванні (Дебет-Кредит, 21.04.2021).';
  assert.ok(faq.includes(cited), 'the FAQ');
  assert.ok(read('pytannia/index.html').includes(`href="${SOURCES.dtkt_art15.url}"`));
  assert.equal(read('pytannia/index.html').includes('які документи банки приймають неохоче'), false);
  // Частину документів сервіс радить сам, і сторінка про сервіс це каже.
  const about = shownText(read('pro-servis/index.html')).replace(/\s+/g, ' ');
  const home = tidy(read('index.html'));
  assert.ok(home.includes(`Оплату за послуги він не назве подарунком чи поверненням боргу. ${cited}`), 'the home page');
  assert.ok(read('index.html').includes(`href="${SOURCES.dtkt_art15.url}"`));
  assert.match(about, /Частину документів у переліках сервіс радить сам/);
  assert.match(about, /банк може попросити замість них інші/);
});

test('the terms of the paid service say what one payment opens and when money is returned', () => {
  const paid = buildInto({
    ...CONFIG,
    mode: 'paid',
    seller: { name: 'ФОП Приклад Іван Іванович', taxId: '1234567890', address: 'м. Київ' },
    contact: { email: 'help@example.com', telegram: '' },
    pay: { provider: 'mono', links: {} },
  });
  const terms = shownText(fs.readFileSync(path.join(paid.outDir, 'oferta/index.html'), 'utf8')).replace(/\s+/g, ' ');
  assert.match(terms, /Оплата відкриває обраний варіант у браузері, з якого ви платили/);
  assert.match(terms, /Доступ не обмежено однією справою/);
  assert.match(terms, /На звернення відповідаємо протягом трьох робочих днів/);
  assert.match(terms, /повертаємо кошти протягом семи днів від звернення/);
  // Згода на негайне надання послуги лишається: без неї діяли б 14 днів на відмову від договору, укладеного на відстані.
  assert.match(terms, /до закінчення 14 днів/);
  const faq = shownText(fs.readFileSync(path.join(paid.outDir, 'pytannia/index.html'), 'utf8')).replace(/\s+/g, ' ');
  assert.match(faq, /Оплата відкриває обраний варіант у вашому браузері, а не одну справу/);
});

// Перевірка вёрстки 07.12.2026: форма з'являлася після першого малювання й зсувала сторінку (CLS до 0,86).
// Місце під неї тримаємо заздалегідь: підвал не видно до появи форми, картка першого екрана має свою висоту.
test('the place for the form is reserved before the script fills it', () => {
  const css = fs.readFileSync(path.join(import.meta.dirname, '../src/css/app.css'), 'utf8');
  assert.match(css, /\[data-mount\]:not\(\[data-mount="start"\]\) \{ min-height: 100vh; \}/);
  assert.match(css, /\.hero__card\[data-mount="start"\] \{ min-height: [\d.]+rem; \}/);
  assert.match(css, /html \{[^}]*scrollbar-gutter: stable/);
});
