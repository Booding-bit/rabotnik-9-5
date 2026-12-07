// Стійкість: що відбувається, коли все йде не так, як у простому сценарії.
// Дві вкладки, повернення кнопкою «Назад», сховище, яке раптом перестало приймати дані,
// шрифти, що не завантажилися, вимкнені скрипти й адреси, яких сервіс не знає.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startSite, openBrowser, newPage, textOf, seedCase, analysedCase, caseWithOperation, readyCase, layoutIssues, fakeBank, keyHash } from './helpers.mjs';
import { CONFIG } from '../src/js/config.js';
import { setField } from '../src/js/edit.js';
import { handlePay } from '../src/js/pay-server.js';

const KEY_PACKAGE = 'paket-kluch-7Q2fA9';
const LINKS = Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.test/${id}`]));
const PAID = {
  ...CONFIG,
  mode: 'paid',
  seller: { name: 'ФОП Продавець Тестовий', taxId: '1234567890', address: 'м. Київ' },
  contact: { email: 'hello@example.com', telegram: '' },
  pay: { provider: 'link', links: LINKS },
  keyHashes: { letter: [keyHash('lyst-kluch-3Hd8Wq')], package: [keyHash(KEY_PACKAGE)], extended: [keyHash('rozshyrenyi-kluch-X41mB8')] },
};

const BY_BANK = { ...PAID, pay: { provider: 'mono' }, keyHashes: undefined };
// Межа частоти рахунків перевіряється окремо (tests/pay.test.js). Тут вона вимкнена: інакше прогін залежав би від власної швидкості.
const limiter = { allow: () => true };

let site;
let paidSite;
let bankSite;
let browser;

before(async () => {
  site = await startSite();
  paidSite = await startSite({ config: PAID });
  bankSite = await startSite({ config: BY_BANK, api: () => new Response('{}', { status: 503 }) });
  browser = await openBrowser();
});

after(async () => {
  await browser.close();
  await site.close();
  await paidSite.close();
  await bankSite.close();
});

const savedCase = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('vb.case.v1')));
const waitForSaved = (page, check, arg) => page.waitForFunction(check, arg);

// Після кнопки «Назад» браузер часто показує попередню сторінку з пам'яті, не завантажуючи її знову.
// У такої сторінки в пам'яті стара справа, і перше ж виправлення на ній затерло б те, що людина ввела на наступній сторінці.
// Справжнього повернення з пам'яті браузер перевірок не вміє, тому відтворюємо його наслідок: сховище вже змінила
// наступна сторінка, і браузер повідомляє, що сторінку показано з пам'яті.
test('a page brought back by the Back button shows what was entered on the next page and does not overwrite it', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, analysedCase());
  await page.goto(`${site.base}/rozbir/`);
  await page.waitForSelector('#req-text');
  assert.equal(await page.isChecked('#sit-salary'), false);

  const newer = setField(caseWithOperation(), 'situations.salary', true);
  await page.evaluate((json) => window.localStorage.setItem('vb.case.v1', json), JSON.stringify(newer));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));

  // Сторінка показує нову справу...
  await page.waitForFunction(() => document.querySelector('#sit-salary').checked);
  // ...і зміна на ній дописується до нової справи, а не до старої.
  await page.fill('#req-received', '2026-11-26');
  await waitForSaved(page, () => JSON.parse(window.localStorage.getItem('vb.case.v1')).request.received === '2026-11-26');
  const saved = await savedCase(page);
  assert.equal(saved.ops.length, 1);
  assert.equal(saved.ops[0].party, 'Коваленко Марія Іванівна');
  assert.equal(saved.profile.name, 'Коваленко Олена Петрівна');
  assert.deepEqual([...saved.situations].sort(), ['family', 'salary']);
  assert.deepEqual(problems, []);
  await context.close();
});

// Звичайне завантаження сторінки теж викликає подію показу, але справу з диска сторінка щойно прочитала сама.
test('a page that was simply loaded does not redraw itself for nothing', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, analysedCase());
  await page.goto(`${site.base}/rozbir/`);
  await page.waitForSelector('#req-text');
  // Позначаємо поле: якщо екран перемалюють, позначка зникне разом зі старим полем.
  await page.evaluate(() => { document.querySelector('#req-text').dataset.kept = 'yes'; });
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  assert.equal(await page.getAttribute('#req-text', 'data-kept'), 'yes');

  // Те саме після власного запису сторінки: у сховищі лежить те, що вона сама щойно записала.
  await page.fill('#req-received', '2026-11-26');
  await waitForSaved(page, () => JSON.parse(window.localStorage.getItem('vb.case.v1')).request.received === '2026-11-26');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'vb.seen' })));
  assert.equal(await page.getAttribute('#req-text', 'data-kept'), 'yes');
  assert.deepEqual(problems, []);
  await context.close();
});

// Людина друкує, а запис відкладено на чверть секунди. Якщо саме в цю мить сховище змінить інша вкладка,
// надруковане не має зникнути: зміни цієї сторінки новіші.
test('what is being typed is not thrown away when another tab writes at the same moment', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, analysedCase());
  await page.goto(`${site.base}/servis/`);
  await page.waitForSelector('#p-name');
  const other = setField(analysedCase(), 'profile.bank', 'АТ «Ощадбанк»');
  await page.evaluate((json) => {
    const field = document.querySelector('#p-name');
    field.value = 'Коваленко Олена Петрівна';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    // Поки запис цієї сторінки чекає, інша вкладка кладе у сховище свою справу, і браузер повідомляє про це.
    window.localStorage.setItem('vb.case.v1', json);
    window.dispatchEvent(new StorageEvent('storage', { key: 'vb.case.v1' }));
  }, JSON.stringify(other));
  await waitForSaved(page, () => JSON.parse(window.localStorage.getItem('vb.case.v1')).profile.name === 'Коваленко Олена Петрівна');
  assert.equal(await page.inputValue('#p-name'), 'Коваленко Олена Петрівна');
  assert.deepEqual(problems, []);
  await context.close();
});

test('two tabs keep one case: what one tab saved is not lost when the other tab is edited', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, analysedCase());
  await page.goto(`${site.base}/rozbir/`);
  await page.waitForSelector('#req-text');

  // Друга вкладка: людина відкрила конструктор і вписала ім'я.
  const second = await context.newPage();
  second.on('pageerror', (error) => problems.push(`second tab: ${error.message}`));
  await second.goto(`${site.base}/servis/`);
  await second.waitForSelector('#p-name');
  await second.fill('#p-name', 'Коваленко Олена Петрівна');
  await waitForSaved(second, () => JSON.parse(window.localStorage.getItem('vb.case.v1')).profile.name === 'Коваленко Олена Петрівна');

  // Перша вкладка відкрита ще з того часу, коли імені не було. Людина повертається до неї й позначає ситуацію.
  await page.bringToFront();
  await page.check('#sit-salary');
  await waitForSaved(page, () => JSON.parse(window.localStorage.getItem('vb.case.v1')).situations.includes('salary'));
  assert.equal((await savedCase(page)).profile.name, 'Коваленко Олена Петрівна');

  // І навпаки: друга вкладка вже знає про позначену ситуацію й не скидає її.
  await second.bringToFront();
  await second.fill('#p-bank', 'АТ КБ «ПриватБанк»');
  await waitForSaved(second, () => JSON.parse(window.localStorage.getItem('vb.case.v1')).profile.bank === 'АТ КБ «ПриватБанк»');
  const saved = await savedCase(second);
  assert.deepEqual([...saved.situations].sort(), ['family', 'salary']);
  assert.equal(saved.profile.name, 'Коваленко Олена Петрівна');
  assert.deepEqual(problems, []);
  await context.close();
});

test('data wiped in one tab disappear from the other tab as well', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, readyCase());
  await page.goto(`${site.base}/servis/`);
  await page.waitForSelector('#p-name');
  assert.equal(await page.inputValue('#p-name'), 'Коваленко Олена Петрівна');

  const second = await context.newPage();
  await second.goto(`${site.base}/paket/`);
  await second.waitForSelector('#wipe');
  await second.click('#wipe');
  await second.click('#wipe-yes');
  await second.waitForFunction(() => window.localStorage.getItem('vb.case.v1') === null);

  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('#p-name').value === '');
  // Перша вкладка не повертає стерте назад у сховище.
  await page.fill('#p-bank', 'АТ «Ощадбанк»');
  await waitForSaved(page, () => (JSON.parse(window.localStorage.getItem('vb.case.v1')) || { profile: {} }).profile.bank === 'АТ «Ощадбанк»');
  const saved = await savedCase(page);
  assert.equal(saved.profile.name, '');
  assert.equal(saved.ops.length, 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('after the data were wiped here the page knows what the storage holds and does not redraw itself', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, readyCase());
  await page.goto(`${site.base}/paket/`);
  await page.waitForSelector('#wipe');
  await page.click('#wipe');
  await page.click('#wipe-yes');
  await page.waitForSelector('#wiped-note');
  await page.evaluate(() => { document.querySelector('#wiped-note').dataset.kept = 'yes'; });
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  assert.equal(await page.getAttribute('#wiped-note', 'data-kept'), 'yes');
  assert.deepEqual(problems, []);
  await context.close();
});

test('documents paid for in another tab open in this tab without a reload', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, paidSite.base, setField(readyCase(), 'truthConfirmed', true));
  await page.goto(`${paidSite.base}/paket/`);
  await page.waitForSelector('#gate');
  assert.equal(await page.locator('#dl-letter').count(), 0);

  // Після оплати банк повернув людину на сайт у новій вкладці.
  const second = await context.newPage();
  await second.goto(`${paidSite.base}/paket/?k=${KEY_PACKAGE}`);
  await second.waitForSelector('#dl-letter');

  await page.bringToFront();
  await page.waitForSelector('#dl-letter');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Людина натиснула «Оплатити», потрапила на сторінку банку й повернулася кнопкою «Назад». Браузер показує сторінку
// з пам'яті такою, якою вона була в мить переходу: з вимкненими кнопками й написом «Створюємо рахунок…».
// Справжнього повернення з пам'яті браузер перевірок не вміє, тому сторінка банку тут відповідає «вмісту немає»:
// людина лишається на сайті, і сторінка застигає саме в тому стані, у якому браузер зберіг би її.
test('a person who comes back from the bank with the Back button is not left with dead payment buttons', async () => {
  const bank = fakeBank();
  bankSite.setApi((request) => handlePay(request, { env: { MONO_TOKEN: 'test-token' }, config: BY_BANK, fetch: bank.fetch, limiter }));
  const { context, page, problems } = await newPage(browser);
  await page.route('https://pay.example.test/**', (route) => route.fulfill({ status: 204 }));
  await seedCase(page, bankSite.base, readyCase());
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#gate');

  await page.click('#pay-package');
  await page.waitForFunction(() => window.localStorage.getItem('vb.pay.v1') !== null);
  assert.equal(await page.isDisabled('#pay-package'), true);
  assert.equal(await textOf(page, '#pay-status'), 'Створюємо рахунок…');

  // Браузер повертає сторінку з пам'яті: рахунок ще не оплачено. Сторінка каже про це й веде назад до того самого рахунку.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForFunction(() => /Оплату не завершено/.test(document.querySelector('#pay-status').textContent));
  for (const id of ['#pay-letter', '#pay-package', '#pay-extended']) assert.equal(await page.isDisabled(id), false, id);
  assert.equal(await page.locator('#pay-check').count(), 1);
  assert.equal(await page.getAttribute('#pay-continue', 'href'), 'https://pay.example.test/inv1');
  // Сторінка повернулася прокрученою туди, де людина натискала кнопку: повідомлення саме потрапляє на екран.
  await page.waitForFunction(() => {
    const box = document.querySelector('#pay-status').getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pay-status');

  // Те саме повернення після успішної оплати: документи відкриваються без жодних дій.
  bank.invoices.get('inv1').status = 'success';
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForSelector('#paid-note');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});

// Рахунок міг закритися без цієї сторінки: людина відкрила сайт у новій вкладці, і та отримала від банку відмову.
// Сторінка, повернута кнопкою «Назад», тоді просто знову пропонує оплату.
test('a page brought back from the bank offers to pay again when its invoice is already closed', async () => {
  const bank = fakeBank();
  bankSite.setApi((request) => handlePay(request, { env: { MONO_TOKEN: 'test-token' }, config: BY_BANK, fetch: bank.fetch, limiter }));
  const { context, page, problems } = await newPage(browser);
  await page.route('https://pay.example.test/**', (route) => route.fulfill({ status: 204 }));
  await seedCase(page, bankSite.base, readyCase());
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#gate');
  await page.click('#pay-letter');
  await page.waitForFunction(() => window.localStorage.getItem('vb.pay.v1') !== null);
  assert.equal(await page.isDisabled('#pay-letter'), true);

  await page.evaluate(() => window.localStorage.removeItem('vb.pay.v1'));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForFunction(() => !document.querySelector('#pay-letter').disabled);
  assert.equal(await page.locator('#pay-status').count(), 0);
  assert.equal(await page.locator('#gate').count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test('when the browser stops keeping data in the middle of the work the person is told at once', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, analysedCase());
  await page.goto(`${site.base}/servis/`);
  await page.waitForSelector('#p-name');
  assert.equal(await page.locator('#save-note').count(), 0);

  // Сховище переповнилося або людина заборонила сайтам зберігати дані: запис тепер завершується помилкою.
  await page.evaluate(() => {
    window.__setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
  });
  await page.fill('#p-name', 'Коваленко Олена Петрівна');
  await page.waitForSelector('#save-note');
  assert.equal(await textOf(page, '#save-note'), 'Браузер перестав зберігати дані сайту, тому останні зміни є тільки на цій сторінці. Не закривайте й не оновлюйте її, доки не збережете документи або не скопіюєте потрібний текст.');
  assert.equal(await page.getAttribute('#save-note', 'role'), 'alert');
  // Введене лишається в полі, і попередження не дублюється після наступних змін.
  assert.equal(await page.inputValue('#p-name'), 'Коваленко Олена Петрівна');
  await page.fill('#p-bank', 'АТ КБ');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#save-note').count(), 1);
  assert.equal((await savedCase(page)).profile.name, '');

  // Запис знову працює: наступна зміна зберігається разом з усім попереднім, і попередження зникає.
  await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; });
  await page.fill('#p-bank', 'АТ КБ «ПриватБанк»');
  await page.waitForFunction(() => !document.querySelector('#save-note'));
  const saved = await savedCase(page);
  assert.equal(saved.profile.name, 'Коваленко Олена Петрівна');
  assert.equal(saved.profile.bank, 'АТ КБ «ПриватБанк»');
  assert.deepEqual(problems, []);
  await context.close();
});

test('an address with an anchor the service does not know opens the first step and the list of letters', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, caseWithOperation());
  await page.goto(`${site.base}/servis/#nema-takoho-kroku`);
  await page.waitForSelector('#step-title');
  assert.equal(await textOf(page, '#step-title'), 'Хто відповідає банку');
  assert.equal(await page.getAttribute('#step-link-dani', 'aria-current'), 'step');

  await page.goto(`${site.base}/lysty/#nema-takoho-lysta`);
  await page.waitForSelector('[data-mount="letters"] > *');
  assert.equal(await page.locator('#extra-preview').count(), 0);
  assert.equal(await page.locator('#extra-list .choice').count(), 6);
  assert.equal(await page.locator('#extra-list input:checked').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

function pagePaths(dir, prefix = '/') {
  const paths = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== 'assets') paths.push(...pagePaths(path.join(dir, entry.name), `${prefix}${entry.name}/`));
    } else if (entry.name === 'index.html') {
      paths.push(prefix);
    }
  }
  return paths.sort();
}

// Шрифти сайту лежать окремими файлами. Якщо вони не завантажилися (слабкий зв'язок, блокувальник), браузер бере
// системні шрифти з іншою шириною літер. Сторінки мають це витримати: нічого не вилазить і не наїжджає одне на одне.
for (const [device, viewport] of [['narrowest phone', { width: 320, height: 568 }], ['phone', { width: 360, height: 740 }], ['tablet', { width: 768, height: 1024 }], ['desktop', { width: 1280, height: 900 }]]) {
  test(`without the fonts of the site every page still fits the ${device}`, async () => {
    const { context, page } = await newPage(browser, { viewport });
    let blocked = 0;
    await page.route('**/*.woff2', (route) => { blocked += 1; return route.abort(); });
    const issues = [];
    await seedCase(page, site.base, readyCase());
    for (const address of [...pagePaths(site.outDir), '/servis/#operatsii', '/servis/#dokumenty', '/servis/#lyst', '/lysty/#followup']) {
      await page.goto('about:blank');
      await page.goto(`${site.base}${address}`);
      issues.push(...await layoutIssues(page, address));
    }
    assert.ok(blocked > 0, 'the fonts were requested and refused');
    assert.deepEqual(await page.evaluate(() => [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family)), []);
    assert.deepEqual(issues, []);
    await context.close();
  });
}

// Без скриптів інструменти не працюють, і сторінка каже про це прямо; статті читаються як звичайно.
test('with scripts switched off the tools say what to do and the articles stay readable', async () => {
  const context = await browser.newContext({ locale: 'uk-UA', viewport: { width: 360, height: 740 }, javaScriptEnabled: false });
  const page = await context.newPage();
  for (const address of ['/', '/rozbir/', '/servis/', '/paket/', '/paket/lyst/', '/lysty/']) {
    await page.goto(`${site.base}${address}`);
    const notice = page.locator('[data-mount] .notice--warn').first();
    assert.equal(await notice.isVisible(), true, address);
    assert.match(await notice.innerText(), /^Сервіс працює у вашому браузері, тому йому потрібен JavaScript\. Увімкніть його в налаштуваннях браузера й оновіть сторінку\.$/, address);
  }
  await page.goto(`${site.base}/sytuatsii/zarplata/`);
  assert.match(await textOf(page, 'h1'), /Зарплата/);
  assert.equal(await page.locator('main h2').count() >= 3, true);
  // Посилання шапки працюють без скриптів.
  await page.click('.site-nav a[href$="pytannia/"]');
  await page.waitForURL(`${site.base}/pytannia/`);
  assert.equal(await page.locator('details.faq').count() > 5, true);
  await context.close();
});
