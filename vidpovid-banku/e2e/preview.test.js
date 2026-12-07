// Перегляд одним файлом: усі екрани в одному документі, перехід за якорем адреси.
// Файл відкривається так, як його показує переглядач: у готовій обгортці сторінки.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite, openBrowser, newPage, textOf, readyCase, layoutIssues } from './helpers.mjs';
import { emptyCase } from '../src/js/case.js';
import { setField } from '../src/js/edit.js';
import { palette } from '../tools/palette.mjs';

const ORIGIN = 'https://preview.example.test';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Обгортка, у яку переглядач загортає файл під час публікації (взято з опублікованої сторінки).
const SKELETON = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}html{scroll-padding-top:env(safe-area-inset-top,0px)}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>\n';

let site;
let browser;
let html;

before(async () => {
  site = await startSite();
  browser = await openBrowser();
  const fragment = fs.readFileSync(site.previewFile, 'utf8');
  html = `${SKELETON}${fragment}\n</body></html>`;
});

after(async () => {
  await browser.close();
  await site.close();
});

// savedCase: справа, яка вже лежить у браузері (тоді перегляд не підставляє приклад).
async function openPreview(page, { hash = '', savedCase = null } = {}) {
  await page.route(`${ORIGIN}/**`, (route) => {
    const blank = new URL(route.request().url()).pathname === '/blank';
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: blank ? '<!doctype html><title>.</title>' : html });
  });
  if (savedCase) {
    await page.goto(`${ORIGIN}/blank`);
    await page.evaluate((json) => {
      window.localStorage.setItem('vb.case.v1', json);
      window.localStorage.setItem('vb.seen', '1');
    }, JSON.stringify(savedCase));
  }
  await page.goto(`${ORIGIN}/${hash}`);
  await page.waitForSelector('main > section[data-screen]:not([hidden])');
}

const shownScreens = (page) => page.evaluate(() => Array.from(document.querySelectorAll('main > section[data-screen]')).filter((section) => !section.hidden).map((section) => section.dataset.screen));
const repeatedIds = (page) => page.evaluate(() => {
  const ids = Array.from(document.querySelectorAll('[id]'), (element) => element.id);
  return ids.filter((id, index) => ids.indexOf(id) !== index);
});

// Екран змінюється трохи пізніше за адресу, тому чекаємо саме на екран.
async function screenIs(page, name) {
  await page.waitForFunction((expected) => {
    const shown = Array.from(document.querySelectorAll('main > section[data-screen]')).filter((section) => !section.hidden);
    return shown.length === 1 && shown[0].dataset.screen === expected;
  }, name);
}

async function goTo(page, hash, screen = hash.slice(1)) {
  await page.evaluate((value) => { window.location.hash = value; }, hash);
  await screenIs(page, screen);
}

test('the first visit shows the home screen with an example that is marked as an example', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPreview(page);

  assert.deepEqual(await shownScreens(page), ['home']);
  assert.match(await textOf(page, '#demo-bar'), /Це приклад із вигаданими даними\./);
  assert.notEqual(await page.inputValue('#start-text'), '');
  assert.equal(await page.title(), 'Відповідь банку: розбір запиту фінмоніторингу і лист-пояснення банку');

  // Очищений приклад не повертається після оновлення сторінки.
  await page.click('#demo-clear');
  assert.equal(await page.locator('#demo-bar').count(), 0);
  assert.equal(await page.inputValue('#start-text'), '');
  await page.reload();
  await page.waitForSelector('#start-go');
  assert.equal(await page.locator('#demo-bar').count(), 0);
  assert.equal(await page.inputValue('#start-text'), '');
  assert.deepEqual(problems, []);
  await context.close();
});

// Приклад першого відвідування не має затирати справу, яка вже лежить у браузері
// (позначку «вже бачив» могли стерти окремо від справи).
test('the example of the first visit never replaces a case that is already in the browser', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.route(`${ORIGIN}/**`, (route) => {
    const blank = new URL(route.request().url()).pathname === '/blank';
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: blank ? '<!doctype html><title>.</title>' : html });
  });
  await page.goto(`${ORIGIN}/blank`);
  await page.evaluate((json) => window.localStorage.setItem('vb.case.v1', json), JSON.stringify(setField(emptyCase(), 'request.text', 'Мій текст від банку.')));
  await page.goto(`${ORIGIN}/`);
  await page.waitForSelector('#start-go');
  assert.equal(await page.locator('#demo-bar').count(), 0);
  assert.equal(await page.inputValue('#start-text'), 'Мій текст від банку.');

  // Приклад у перегляді одним файлом теж відкладає справу й повертає її.
  await page.click('#start-demo');
  await screenIs(page, 'rozbir');
  assert.equal(await textOf(page, '#demo-back'), 'Закрити приклад і повернути мою відповідь');
  await page.click('#demo-back');
  assert.equal(await page.locator('#demo-bar').count(), 0);
  assert.equal(await page.inputValue('#req-text'), 'Мій текст від банку.');
  assert.deepEqual(problems, []);
  await context.close();
});

test('screens are switched by the anchor of the address, one at a time', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPreview(page);

  await page.click('.site-header__cta');
  await screenIs(page, 'rozbir');
  assert.equal(await page.evaluate(() => window.location.hash), '#rozbir');
  assert.equal(await page.locator('#analysis-result').count(), 1);
  assert.equal(await page.locator('#start-text').count(), 0);
  assert.equal(await page.title(), 'Розбір запиту банку: строк, суть і документи');
  assert.deepEqual(await repeatedIds(page), []);

  // Сторонній якір (посилання «Перейти до змісту») екран не змінює.
  await goTo(page, '#main', 'rozbir');
  await page.waitForTimeout(150);
  assert.deepEqual(await shownScreens(page), ['rozbir']);
  assert.equal(await page.locator('#analysis-result').count(), 1);

  await page.click('#analysis-next');
  await screenIs(page, 'servis');
  assert.equal(await textOf(page, '#step-title'), 'Хто відповідає банку');
  await page.click('#step-next');
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Операції'));
  assert.equal(await page.evaluate(() => window.location.hash), '#servis-operatsii');
  assert.deepEqual(await repeatedIds(page), []);
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Хто'));

  await goTo(page, '#servis-lyst', 'servis');
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Лист'));
  await page.click('#to-package');
  await screenIs(page, 'paket');
  assert.match(await textOf(page, '#prelaunch-note'), /пакет безкоштовний/);
  assert.deepEqual(await repeatedIds(page), []);

  // Дешевший варіант має власний екран, і з нього можна перейти до всього пакета.
  await goTo(page, '#servis-lyst', 'servis');
  await page.click('#to-letter');
  await screenIs(page, 'paket-lyst');
  assert.equal(await page.evaluate(() => window.location.hash), '#paket-lyst');
  assert.match(await textOf(page, '#prelaunch-note'), /лист-пояснення безкоштовний/);
  assert.equal(await page.locator('#doc-checklist').count(), 0);
  assert.deepEqual(await repeatedIds(page), []);
  await page.click('#to-whole-package');
  await screenIs(page, 'paket');
  assert.equal(await page.locator('#doc-checklist').count(), 1);
  assert.deepEqual(await repeatedIds(page), []);

  await page.click('.brand');
  await screenIs(page, 'home');
  assert.deepEqual(problems, []);
  await context.close();
});

test('every screen of the preview opens without errors and without repeated ids', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPreview(page);

  const screens = await page.evaluate(() => Array.from(document.querySelectorAll('main > section[data-screen]'), (section) => section.dataset.screen));
  assert.equal(screens.length, 47);
  for (const screen of screens) {
    await goTo(page, `#${screen}`);
    assert.deepEqual(await shownScreens(page), [screen]);
    assert.deepEqual(await repeatedIds(page), [], `repeated ids on the screen ${screen}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, `the screen ${screen} is wider than the window`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test('a file is handed to the viewer through its own way of saving, and printing is not offered', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.addInitScript(() => {
    window.claude = {
      use: async (name) => (name === 'downloads'
        ? { save: async ({ filename, data }) => { window.__saved = { filename, size: data.size, type: data.type }; } }
        : null),
    };
  });
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await openPreview(page, { hash: '#paket', savedCase: readyCase() });

  assert.equal(await page.locator('#print-letter').count(), 0);
  assert.equal(await page.locator('#print-checklist').count(), 0);
  await page.check('#truth');
  await page.click('#dl-letter');
  await page.waitForFunction(() => window.__saved);
  const saved = await page.evaluate(() => window.__saved);
  assert.equal(saved.filename, 'Лист-пояснення Коваленко Олена Петрівна 2026-11-28.docx');
  assert.equal(saved.type, DOCX);
  assert.ok(saved.size > 2000, `the file has only ${saved.size} bytes`);
  assert.equal(downloads, 0);
  assert.equal(await page.locator('#dl-status').count(), 0);

  await goTo(page, '#lysty');
  await page.check('#extra-pick-reason');
  assert.equal(await page.locator('#print-extra').count(), 0);
  await page.check('#extra-truth');
  await page.click('#dl-extra');
  await page.waitForFunction(() => window.__saved.filename === 'Запит про причину обмеження Коваленко Олена Петрівна 2026-11-28.docx');
  assert.deepEqual(problems, []);
  await context.close();
});

test('when the viewer cannot save files the person is told to copy the text', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.addInitScript(() => {
    window.claude = { use: async () => null };
  });
  await openPreview(page, { hash: '#paket', savedCase: readyCase() });

  await page.check('#truth');
  await page.click('#dl-letter');
  await page.waitForSelector('#dl-status');
  assert.match(await textOf(page, '#dl-status'), /^Тут зберегти файл не вдається\. Скопіюйте текст кнопкою «Скопіювати текст»/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a person who declines to save a file sees no error', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.addInitScript(() => {
    window.claude = {
      use: async () => ({
        save: async () => {
          window.__asked = (window.__asked || 0) + 1;
          throw Object.assign(new Error('declined'), { code: 'declined' });
        },
      }),
    };
  });
  await openPreview(page, { hash: '#paket', savedCase: readyCase() });

  await page.check('#truth');
  await page.click('#dl-letter');
  await page.waitForFunction(() => window.__asked === 1);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#dl-status').count(), 0);
  assert.equal(await page.evaluate(() => window.__asked), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a letter suggested by the analysis is already chosen on the screen of letters', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = setField(emptyCase(), 'request.text', 'Операції за вашою карткою тимчасово призупинено. Зверніться до банку.');
  c = setField(c, 'request.received', '2026-11-27');
  await openPreview(page, { hash: '#rozbir', savedCase: c });

  await page.click('#analysis-suggest a[data-letter="reason"]');
  await screenIs(page, 'lysty');
  assert.equal(await page.isChecked('#extra-pick-reason'), true);
  assert.match(await textOf(page, '#extra-preview'), /ЗВЕРНЕННЯ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('in the preview the button on the screen of a situation opens the analysis with this situation ticked', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPreview(page, { hash: '#sytuatsii-honorar-advokata', savedCase: emptyCase() });
  await page.click('section[data-screen="sytuatsii-honorar-advokata"] .cta a.btn');
  await screenIs(page, 'rozbir');
  await page.waitForSelector('#sit-card-advocate');
  assert.equal(await page.isChecked('#sit-advocate'), true);
  // Той самий екран, відкритий з меню, нічого сам не позначає.
  await page.uncheck('#sit-advocate');
  await page.goto(`${ORIGIN}/#home`);
  await screenIs(page, 'home');
  await page.goto(`${ORIGIN}/#rozbir`);
  await screenIs(page, 'rozbir');
  await page.waitForSelector('#sit-advocate');
  assert.equal(await page.isChecked('#sit-advocate'), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('in the preview the link «Виправити» brings the field into view', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = readyCase();
  const id = saved.ops[0].id;
  saved = setField(saved, `ops.${id}.note`, '');
  const inView = (field) => page.waitForFunction((target) => {
    const box = document.getElementById(target);
    if (!box || document.activeElement !== box) return false;
    const rect = box.getBoundingClientRect();
    return rect.top > 80 && rect.bottom <= window.innerHeight;
  }, field);

  // З останнього кроку конструктора: екран той самий, змінюється крок.
  await openPreview(page, { hash: '#servis-lyst', savedCase: saved });
  await page.waitForSelector('#todo');
  await page.locator('#todo li', { hasText: 'опишіть суть операції' }).getByRole('link', { name: 'Виправити' }).click();
  await inView(`op-${id}-note`);

  // З екрана пакета: конструктор відкривається заново.
  await goTo(page, '#paket');
  await page.waitForSelector('#todo');
  await page.locator('#todo li', { hasText: 'опишіть суть операції' }).getByRole('link', { name: 'Виправити' }).click();
  await screenIs(page, 'servis');
  await inView(`op-${id}-note`);

  // Звичайний перехід на інший екран, як і раніше, показує його з початку.
  await goTo(page, '#paket');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('opened as a plain file outside the viewer the preview saves files in the usual way', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPreview(page, { hash: '#paket', savedCase: readyCase() });

  await page.check('#truth');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#dl-letter')]);
  assert.equal(download.suggestedFilename(), 'Лист-пояснення Коваленко Олена Петрівна 2026-11-28.docx');
  assert.deepEqual(problems, []);
  await context.close();
});

const background = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const chooseTheme = (page, theme) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);

test('the theme chosen in the viewer wins over the theme of the system', async () => {
  // Кольори тла беремо з тих самих стилів, що й сайт: так перевірка не застаріває, коли змінюється палітра.
  const colours = palette(fs.readFileSync(new URL('../src/css/app.css', import.meta.url), 'utf8'));
  const rgb = (hex) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;
  const light = rgb(colours.light['--bg']);
  const dark = rgb(colours.dark['--bg']);
  assert.notEqual(light, dark);
  for (const [system, chosen, before, after] of [
    ['dark', 'light', dark, light],
    ['light', 'dark', light, dark],
  ]) {
    const { context, page, problems } = await newPage(browser, { colorScheme: system });
    await openPreview(page);
    assert.equal(await background(page), before);
    await chooseTheme(page, chosen);
    assert.equal(await background(page), after);
    assert.deepEqual(problems, []);
    await context.close();
  }
});

test('every screen of the preview fits a phone and is readable in either chosen theme', async () => {
  for (const [system, chosen] of [['light', 'dark'], ['dark', 'light']]) {
    const { context, page, problems } = await newPage(browser, { viewport: { width: 360, height: 740 }, colorScheme: system });
    // Кнопки змінюють колір плавно; без анімації колір після зміни теми одразу остаточний.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPreview(page);
    await chooseTheme(page, chosen);

    const issues = [];
    const screens = await page.evaluate(() => Array.from(document.querySelectorAll('main > section[data-screen]'), (section) => section.dataset.screen));
    assert.equal(screens.length, 47);
    for (const screen of screens) {
      await goTo(page, `#${screen}`);
      issues.push(...await layoutIssues(page, `${chosen} #${screen}`));
    }
    for (const [step, title] of [['operatsii', 'Операції'], ['dokumenty', 'Документи'], ['lyst', 'Лист']]) {
      await goTo(page, `#servis-${step}`, 'servis');
      await page.waitForFunction((expected) => document.querySelector('#step-title').textContent.startsWith(expected), title);
      issues.push(...await layoutIssues(page, `${chosen} #servis-${step}`));
    }
    assert.deepEqual(issues, []);
    assert.deepEqual(problems, []);
    await context.close();
  }
});
