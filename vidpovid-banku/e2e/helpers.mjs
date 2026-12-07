// Допоміжні функції для перевірок у справжньому браузері:
// збирають сайт у тимчасову папку, піднімають локальний сервер і відкривають сторінки з «замороженою» датою.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from '../tools/build-lib.mjs';
import { createSiteServer } from '../tools/serve.mjs';
import { CONFIG } from '../src/js/config.js';
import { emptyCase } from '../src/js/case.js';
import { setField, addOp } from '../src/js/edit.js';
import { createHash } from 'node:crypto';
import { normalizeKey } from '../src/js/access.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const TODAY = '2026-11-28'; // субота
export const NOW = new Date('2026-11-28T10:00:00+02:00');

export const BANK_TEXT = 'Шановний клієнте! У межах фінансового моніторингу просимо протягом 3 робочих днів надати документи, що підтверджують джерела походження коштів, які надійшли на Ваш рахунок.';

export async function startSite({ config = CONFIG, api = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-e2e-'));
  const outDir = path.join(dir, 'site');
  const previewFile = path.join(dir, 'preview.html');
  build({ config, outDir, previewFile, today: TODAY });
  const holder = { api };
  const server = createSiteServer({ dir: outDir, api: api ? (request) => holder.api(request) : null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    dir,
    outDir,
    previewFile,
    setApi: (next) => { holder.api = next; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// Без UTF-8 у налаштуваннях системи браузер на Linux замінює кириличну назву завантаженого файлу словом «download».
// На пристроях людей кодування UTF-8 є, тож і перевірки запускаємо з ним.
export function openBrowser() {
  return chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
}

export async function newPage(browser, { viewport = { width: 1280, height: 900 }, colorScheme = 'light', storage = true } = {}) {
  const context = await browser.newContext({
    locale: 'uk-UA',
    timezoneId: 'Europe/Kyiv',
    viewport,
    colorScheme,
    acceptDownloads: true,
  });
  await context.clock.setFixedTime(NOW);
  if (!storage) {
    // Браузер, у якому сайтам заборонено зберігати дані.
    await context.addInitScript(() => {
      const refuse = { get() { throw new DOMException('denied', 'SecurityError'); } };
      Object.defineProperty(window, 'localStorage', refuse);
      Object.defineProperty(window, 'sessionStorage', refuse);
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return { context, page, problems };
}

// Текст елемента без зайвих пробілів.
export async function textOf(page, selector) {
  const text = await page.locator(selector).first().textContent();
  return (text || '').replace(/\s+/g, ' ').trim();
}

// Відбиток ключа доступу для налаштувань сайту (keyHashes).
export const keyHash = (key) => createHash('sha256').update(normalizeKey(key)).digest('hex');

// Підставний банк: пам'ятає рахунки й віддає їхній стан так, як це робить API еквайрингу monobank.
// asked — номери рахунків, про які питала серверна функція; paid() додає рахунок, оплачений раніше.
export function fakeBank() {
  const invoices = new Map();
  const asked = [];
  let created = 0;
  const answer = (json, status = 200) => new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  return {
    invoices,
    asked,
    paid(invoiceId, plan, amount, extra = {}) {
      invoices.set(invoiceId, { status: 'success', amount, reference: `vb-${plan}-k3j9x0q2ab1c`, ...extra });
      return invoiceId;
    },
    fetch: async (url, init = {}) => {
      const address = new URL(String(url));
      if (address.pathname === '/api/merchant/invoice/create') {
        const body = JSON.parse(init.body);
        created += 1;
        const invoiceId = `inv${created}`;
        invoices.set(invoiceId, { status: 'created', amount: body.amount, reference: body.merchantPaymInfo.reference, basket: body.merchantPaymInfo.basketOrder, redirectUrl: body.redirectUrl });
        return answer({ invoiceId, pageUrl: `https://pay.example.test/${invoiceId}` });
      }
      const invoiceId = address.searchParams.get('invoiceId');
      asked.push(invoiceId);
      const invoice = invoices.get(invoiceId);
      if (!invoice) return answer({ errCode: 'NOT_FOUND' }, 404);
      const stamp = invoice.modifiedDate || new Date().toISOString();
      return answer({
        invoiceId,
        status: invoice.status,
        amount: invoice.amount,
        ccy: 980,
        finalAmount: invoice.finalAmount === undefined ? invoice.amount : invoice.finalAmount,
        reference: invoice.reference,
        createdDate: stamp,
        modifiedDate: stamp,
      });
    },
  };
}

// Кладе готову справу у сховище браузера, ніби людина вже заповнила попередні кроки.
export async function seedCase(page, base, savedCase) {
  await page.goto(`${base}/robots.txt`);
  await page.evaluate((json) => window.localStorage.setItem('vb.case.v1', json), JSON.stringify(savedCase));
}

// Справа після розбору: є текст банку, дата і позначена ситуація.
export function analysedCase(who = 'person', situation = 'family') {
  let c = emptyCase();
  c = setField(c, 'who', who);
  c = setField(c, 'request.text', BANK_TEXT);
  c = setField(c, 'request.received', '2026-11-27');
  c = setField(c, `situations.${situation}`, true);
  return c;
}

// Справа з однією заповненою операцією: переказ від матері, документів ще не позначено.
export function caseWithOperation() {
  let c = analysedCase();
  c = setField(c, 'profile.name', 'Коваленко Олена Петрівна');
  c = setField(c, 'profile.bank', 'АТ КБ «ПриватБанк»');
  const added = addOp(c, 'family');
  c = added.next;
  c = setField(c, `ops.${added.id}.date`, '2026-11-05');
  c = setField(c, `ops.${added.id}.amount`, '10000');
  c = setField(c, `ops.${added.id}.party`, 'Коваленко Марія Іванівна');
  c = setField(c, `ops.${added.id}.relation`, 'мати');
  c = setField(c, `ops.${added.id}.note`, 'допомога на ремонт квартири');
  return c;
}

// Те саме, але з позначеним документом: справа готова до пакета, лишилося підтвердити правдивість.
export function readyCase() {
  const c = caseWithOperation();
  return setField(c, `ops.${c.ops[0].id}.docs.kinship`, 'have');
}

// Чи містить файл цей текст (файли Word сервіс не стискає, тому текст видно в байтах як є).
export function fileHasText(bytes, text) {
  return Buffer.from(bytes).includes(Buffer.from(text, 'utf8'));
}

// Запускається в браузері: шукає текст, якого погано видно на його тлі (норма WCAG AA: 4,5 для звичайного тексту, 3 для великого).
function lowContrast() {
  const parse = (value) => {
    const match = /rgba?\(([^)]+)\)/.exec(value);
    if (!match) return null;
    const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  });
  const luminance = (color) => {
    const channel = (value) => {
      const share = value / 255;
      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
  };
  const backgroundOf = (element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color && color.a > 0) {
        layers.push(color);
        if (color.a === 1) break;
      }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (const layer of layers.reverse()) base = blend(layer, base);
    return base;
  };

  const found = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!node.nodeValue.trim() || !element || seen.has(element)) continue;
    seen.add(element);
    if (element.closest('script, style, noscript, option, [hidden], [disabled], .sr-only, #print-root')) continue;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    if (style.visibility === 'hidden' || style.display === 'none' || box.width === 0 || box.height === 0) continue;
    let opacity = 1;
    for (let item = element; item; item = item.parentElement) opacity *= Number(getComputedStyle(item).opacity);
    if (opacity < 1) continue;

    const background = backgroundOf(element);
    const color = blend(parse(style.color), background);
    const light = luminance(color);
    const dark = luminance(background);
    const ratio = (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) {
      found.push(`${ratio.toFixed(2)}: ${style.color} on rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)}) in <${element.tagName.toLowerCase()} class="${element.className}"> "${node.nodeValue.trim().slice(0, 40)}"`);
    }
  }
  return [...new Set(found)];
}

// Запускається в браузері: шукає текст, поля й кнопки, що стоять упритул до краю вікна (ближче за 16 пікселів).
function nearEdges() {
  const GUTTER = 16;
  const width = document.documentElement.clientWidth;
  const skip = 'script, style, noscript, option, [hidden], .sr-only, .skip, #print-root, #toast';
  const found = [];
  // Те, що прокручується всередині власної рамки, міряємо за рамкою.
  const clipOf = (element) => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (getComputedStyle(node).overflowX !== 'visible') return node;
    }
    return null;
  };
  const check = (rect, element, what) => {
    if (rect.width === 0 || rect.height === 0) return;
    let { left, right } = rect;
    const clip = clipOf(element);
    if (clip) {
      const box = clip.getBoundingClientRect();
      left = Math.max(left, box.left);
      right = Math.min(right, box.right);
      if (right <= left) return;
    }
    if (left < GUTTER - 0.5 || right > width - GUTTER + 0.5) {
      found.push(`${Math.round(left)}..${Math.round(right)} of ${width} in <${element.tagName.toLowerCase()} class="${element.className}"> "${what.slice(0, 40)}"`);
    }
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!node.nodeValue.trim() || !element || element.closest(skip)) continue;
    const style = getComputedStyle(element);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) check(rect, element, node.nodeValue.trim());
  }
  for (const control of document.querySelectorAll('input, select, textarea, button, a.btn')) {
    if (control.closest(skip) || control.type === 'hidden') continue;
    check(control.getBoundingClientRect(), control, control.id || control.textContent.trim());
  }
  return [...new Set(found)];
}

// Запускається в браузері: шукає текст, який закрито чужим елементом (наприклад, кнопка наїхала на назву поруч).
// Браузер каже, що лежить у точці, лише для видимої частини сторінки, тому сторінку прокручуємо екран за екраном.
function coveredText() {
  const skip = 'script, style, noscript, option, [hidden], .sr-only, .skip, #print-root, #toast';
  const startY = window.scrollY;
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Те, що прокручується всередині власної рамки, міряємо за рамкою.
  const clipOf = (element) => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (getComputedStyle(node).overflowX !== 'visible') return node;
    }
    return null;
  };
  const marks = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!node.nodeValue.trim() || !element || element.closest(skip)) continue;
    // Згорнутий блок браузер тримає в розмітці, але не малює: його текст нічим не закрито, його просто немає на екрані.
    if (!element.checkVisibility({ visibilityProperty: true })) continue;
    const clip = clipOf(element);
    const box = clip ? clip.getBoundingClientRect() : null;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      let { left, right, top, bottom } = rect;
      if (box) {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
      if (right - left < 3 || bottom - top < 3) continue;
      // Три точки на рядок: початок, середина й кінець. Так видно й те, що закрито лише з краю.
      marks.push({ xs: [left + 1, (left + right) / 2, right - 1], y: (top + bottom) / 2, element, what: node.nodeValue.trim() });
    }
  }
  marks.sort((a, b) => a.y - b.y);

  const describe = (element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute('class') || ''}">`;
  const found = [];
  const height = window.innerHeight;
  // Під шапкою, приклеєною до верху вікна, нічого не перевіряємо: вона й має закривати сторінку.
  const HEADER = 80;
  const step = Math.max(100, height - HEADER - 20);
  const last = Math.max(0, document.documentElement.scrollHeight - height);
  let index = 0;
  for (let scroll = 0; index < marks.length; scroll += step) {
    window.scrollTo({ top: Math.min(scroll, last), behavior: 'instant' });
    const at = window.scrollY;
    const from = at === 0 ? 0 : at + HEADER;
    while (index < marks.length && marks[index].y <= at + height - 1) {
      const mark = marks[index];
      index += 1;
      if (mark.y < from) continue;
      for (const x of mark.xs) {
        const hit = document.elementFromPoint(x, mark.y - at);
        // Точка поза вікном: сторінка ширша за вікно, а це ловить інша перевірка.
        if (!hit) continue;
        if (hit === mark.element || mark.element.contains(hit) || hit.contains(mark.element)) continue;
        // Невидиме поле перемикача лежить поверх власного підпису: це один елемент керування.
        const control = mark.element.closest('label, button, a, summary');
        if (control && control.contains(hit)) continue;
        found.push(`"${mark.what.slice(0, 40)}" in ${describe(mark.element)} at ${Math.round(x)},${Math.round(mark.y)} lies under ${describe(hit)}`);
        break;
      }
    }
    if (at >= last) break;
  }
  window.scrollTo({ top: startY, behavior: 'instant' });
  return [...new Set(found)];
}

// Слова, які браузер розірвав посеред рядка без знака переносу. Де перенос за правилами мови ввімкнено
// (hyphens: auto, попередній перегляд листа), розрив має дефіс і помилкою не є.
function cutWords() {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('script, style, [hidden], datalist, option, select, textarea')) continue;
    const style = getComputedStyle(parent);
    if (style.display === 'none' || style.visibility === 'hidden' || style.hyphens === 'auto') continue;
    for (const match of node.data.matchAll(/[\p{L}’']{3,}/gu)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
      if (lines.size > 1) found.push(`"${match[0]}" in <${parent.tagName.toLowerCase()} class="${parent.className}">`);
    }
  }
  return [...new Set(found)];
}

export async function cutWordIssues(page, label) {
  return (await page.evaluate(cutWords)).map((line) => `${label}: a word is cut in the middle ${line}`);
}

// Що не так із виглядом сторінки: вона ширша за вікно, текст стоїть упритул до краю, його закрито або погано видно.
export async function layoutIssues(page, label) {
  const issues = [];
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) issues.push(`${label}: the page is ${overflow}px wider than the window`);
  for (const line of await page.evaluate(nearEdges)) issues.push(`${label}: too close to the edge ${line}`);
  for (const line of await page.evaluate(coveredText)) issues.push(`${label}: covered text ${line}`);
  for (const line of await page.evaluate(lowContrast)) issues.push(`${label}: low contrast ${line}`);
  return issues;
}
