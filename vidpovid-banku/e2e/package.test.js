import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  startSite, openBrowser, newPage, textOf, seedCase, analysedCase, caseWithOperation, readyCase, fileHasText,
} from './helpers.mjs';
import { CONFIG } from '../src/js/config.js';
import { SOURCES } from '../src/js/sources.js';
import { setField, addOp } from '../src/js/edit.js';

let site;
let browser;

before(async () => {
  site = await startSite();
  browser = await openBrowser();
});

after(async () => {
  await browser.close();
  await site.close();
});

async function open(page, savedCase, base = site.base) {
  await seedCase(page, base, savedCase);
  await page.goto(`${base}/paket/`);
  await page.waitForSelector('#todo');
}

// Чекає, доки в буфері обміну з'явиться текст із потрібним початком, і повертає його.
async function copied(page, start) {
  let value = '';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    value = await page.evaluate(() => navigator.clipboard.readText());
    if (value.startsWith(start)) return value;
    await page.waitForTimeout(50);
  }
  return assert.fail(`the clipboard holds ${JSON.stringify(value.slice(0, 60))}, expected a text that starts with ${JSON.stringify(start)}`);
}

async function save(page, selector) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: download.suggestedFilename(), bytes: fs.readFileSync(await download.path()) };
}

test('after the click on the priced button the visitor learns that the package is free during the test', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());

  // Знахідка перевірки: на кнопках стояла ціна, а тут «безкоштовно», і було незрозуміло, чи треба платити. Тепер сторінка каже це першими словами.
  assert.equal(await textOf(page, '#prelaunch-note'), 'Платити зараз нічого не потрібно: поки триває тестовий запуск, пакет безкоштовний. Ціни з кнопок почнуть діяти після запуску оплати: пакет відповіді 349 грн, лише лист-пояснення 100 грн, розширений пакет із додатковими листами 690 грн.');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('#feedback').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the letter alone has its own page during the test: the letter, its future price and the way to the whole package', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, readyCase());
  await page.goto(`${site.base}/servis/#lyst`);
  await page.click('#to-letter');
  await page.waitForURL(`${site.base}/paket/lyst/`);
  await page.waitForSelector('#todo');

  assert.equal(await textOf(page, 'h1'), 'Ваш лист-пояснення');
  assert.equal(await textOf(page, '#prelaunch-note'), 'Платити зараз нічого не потрібно: поки триває тестовий запуск, лист-пояснення безкоштовний. Ціна з кнопки почне діяти після запуску оплати: 100 грн.');
  assert.equal(await page.locator('#doc-letter').count(), 1);
  assert.equal(await page.locator('#doc-checklist').count(), 0);
  assert.equal(await page.locator('#payers').count(), 0);
  assert.match(await textOf(page, '#how-to-send'), /Підпишіть лист/);
  assert.equal(await page.locator('#to-letters').count(), 1);

  // Лист видається за тим самим правилом, що й у пакеті: лише після підтвердження правдивості.
  assert.equal(await page.isDisabled('#dl-letter'), true);
  await page.check('#truth');
  const letter = await save(page, '#dl-letter');
  assert.equal(letter.name, 'Лист-пояснення Коваленко Олена Петрівна 2026-11-28.docx');
  assert.equal(fileHasText(letter.bytes, 'Клієнт: Коваленко Олена Петрівна'), true);

  // Увесь пакет поруч: на його сторінці нічого не сховано.
  assert.equal(await textOf(page, '#whole-package'), 'Потрібні ще документи? У пакеті відповіді, крім листа, є перелік документів під ваші операції та запити до платників. Після запуску оплати пакет коштуватиме 349 грн, а поки триває тестовий запуск, він теж безкоштовний. Відкрити весь пакет');
  await page.click('#to-whole-package');
  await page.waitForURL(`${site.base}/paket/`);
  await page.waitForSelector('#doc-checklist');
  assert.equal(await page.locator('#payers').count(), 1);
  assert.equal(await page.locator('#whole-package').count(), 0);
  assert.match(await textOf(page, '#prelaunch-note'), /пакет безкоштовний/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('on the page of the letter an unfinished case is told that the letter is not ready', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, analysedCase());
  await page.goto(`${site.base}/paket/lyst/`);
  await page.waitForSelector('#todo');

  assert.equal(await textOf(page, '#package-blocked .notice__title'), 'Лист ще не готовий');
  assert.equal(await textOf(page, '#package-blocked p:last-child'), 'Виправте зауваження зі списку нижче, і лист з’явиться на цій сторінці.');
  assert.match(await textOf(page, '#todo'), /Додайте хоча б одну операцію\./);
  assert.equal(await page.locator('#doc-letter').count(), 0);
  assert.equal(await page.locator('#whole-package').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an unfinished case gets a list of what to fix instead of the documents', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysedCase());

  const todo = await textOf(page, '#todo');
  assert.match(todo, /Вкажіть прізвище, ім’я та по батькові\./);
  assert.match(todo, /Додайте хоча б одну операцію\./);
  assert.equal(/Підтвердьте, що всі відомості/.test(todo), false);
  assert.equal(await textOf(page, '#package-blocked .notice__title'), 'Пакет ще не готовий');
  assert.equal(await textOf(page, '#package-blocked p:last-child'), 'Виправте зауваження зі списку нижче, і документи з’являться на цій сторінці.');
  assert.equal(await page.locator('#truth').count(), 0);
  assert.equal(await page.locator('#dl-letter').count(), 0);

  await page.click('#todo a[href$="servis/#dani"]');
  await page.waitForURL(`${site.base}/servis/#dani`);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an operation the service refuses to describe keeps the package closed', async () => {
  const { context, page, problems } = await newPage(browser);
  const added = addOp(readyCase(), 'crypto');
  await open(page, added.next);

  assert.match(await textOf(page, '#todo'), /Операція 2: такі випадки сервіс не розбирає\./);
  assert.equal(await page.locator('#package-refused').count(), 1);
  assert.equal(await page.locator('#package-blocked').count(), 0);
  assert.equal(await page.locator('#dl-letter').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: слово, схоже на назву монети, закривало пакет, і порада сайту не допомагала.
test('a word that only looks like a coin closes the package with a way out instead of a refusal', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = readyCase();
  c = setField(c, `ops.${c.ops[0].id}.note`, 'Оплата за групові TRX-тренування');
  await open(page, c);

  assert.match(await textOf(page, '#package-refused'), /^Уточніть, чи це про криптовалюту\s*У справі є слово, яке буває й про криптовалюту чи P2P-обмін, а таких пояснень сервіс не складає: для них потрібен юрист, який працює з банками\. Якщо ваші операції з криптовалютою не пов’язані, досить одного речення: зауваження нижче показують, де це слово і що дописати\.$/);
  assert.equal(await page.locator('#package-refused a').count(), 0);
  assert.match(await textOf(page, '#todo'), /Операція 1: в описі згадано «trx»: це слово буває й про криптовалюту\./);
  assert.equal(await page.locator('#dl-letter').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();

  const second = await newPage(browser);
  c = setField(c, `ops.${c.ops[0].id}.note`, 'Оплата за групові TRX-тренування. Операція не пов’язана з криптовалютою.');
  await open(second.page, c);
  assert.equal(await second.page.locator('#package-refused').count(), 0);
  assert.deepEqual(second.problems, []);
  await second.context.close();
});

test('a case that names cryptocurrency gets a refusal instead of the package', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = readyCase();
  c = setField(c, `ops.${c.ops[0].id}.note`, 'продаж USDT через P2P на Binance');
  await open(page, c);

  assert.equal(await page.locator('#package-blocked').count(), 0);
  assert.match(await textOf(page, '#package-refused'), /^Сервіс не оформлює таку відповідь\s*У справі є операції або згадки, з якими сервіс не працює: криптовалюта чи P2P-обмін\. Для них потрібен юрист, який працює з банками\. Зауваження нижче показують, де саме згадка і що з нею зробити\.\s*Адвоката можна шукати в Єдиному реєстрі адвокатів України на сайті Національної асоціації адвокатів України\. У розширеному пошуку є область і юридичні практики, серед них «Банківське та фінансове право», а ще позначки «Pro bono» і «Надає БПД» \(безоплатну правничу допомогу\)\. Джерело: Національна асоціація адвокатів України\.\s*Право на безоплатну вторинну правничу допомогу мають визначені категорії громадян\. Чи належите ви до них і які документи потрібні, можна з’ясувати за номером системи безоплатної правничої допомоги 0 800 213 103 \(безкоштовно, у будні з 8:00 до 18:00\)\. Джерело: Судова влада України, 21\.08\.2026\.\s*Поки шукаєте юриста, можна письмово попросити банк продовжити строк відповіді: «Клопотання про продовження строку»\.$/);
  assert.deepEqual(await page.locator('#package-refused a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url, '../lysty/#extension']);
  assert.match(await textOf(page, '#todo'), /Операція 1: в описі згадано «usdt», «binance»\. Приберіть цю операцію з пакета\./);
  assert.equal(/не складає|юрист/.test(await textOf(page, '#todo')), false);
  assert.equal(await page.locator('#letter-preview').count(), 0);
  assert.equal(await page.locator('#dl-letter').count(), 0);
  assert.equal(await page.locator('#truth').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the documents are released only after the person confirms that everything is true', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());

  assert.equal(await page.locator('#package-blocked').count(), 0);
  assert.equal(await textOf(page, 'label[for="truth"], label:has(#truth)'), 'Підтверджую, що всі відомості в листі правдиві');
  assert.equal(await page.isChecked('#truth'), false);
  assert.equal(await page.isDisabled('#dl-letter'), true);
  assert.equal(await page.isDisabled('#copy-letter'), true);
  assert.equal(await page.isDisabled('#dl-checklist'), true);
  assert.equal(await page.isDisabled('#dl-payers'), true);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);

  await page.check('#truth');
  assert.equal(await page.isDisabled('#dl-letter'), false);
  assert.equal(await page.isDisabled('#copy-letter'), false);
  assert.equal(await page.isDisabled('#dl-checklist'), false);
  assert.equal(await page.isDisabled('#dl-payers'), false);

  await page.reload();
  await page.waitForSelector('#truth');
  assert.equal(await page.isChecked('#truth'), true);

  // Після правки даних підтвердження треба дати знову.
  await page.goto(`${site.base}/servis/#lyst`);
  await page.fill('#extra-note', 'Переказ був разовим.');
  await page.goto(`${site.base}/paket/`);
  await page.waitForSelector('#truth');
  assert.equal(await page.isChecked('#truth'), false);
  assert.equal(await page.isDisabled('#dl-letter'), true);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a grey button says why it is grey, and the reason leads to the tick that switches it on', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());

  // Знахідка перевірки: сірі кнопки під переліком документів і запитами нічого не пояснювали,
  // а позначка, яка їх вмикає, лишилася далеко вгорі, під листом.
  const grey = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-mount] button[disabled]'), (button) => {
    const ids = (button.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    return { id: button.id, reason: ids.map((id) => (document.getElementById(id) ? document.getElementById(id).textContent.trim() : `no element #${id}`)).join(' ') };
  }));
  const before = await grey();
  assert.deepEqual(before.map((item) => item.id), [
    'dl-letter', 'copy-letter', 'print-letter', 'dl-checklist', 'copy-checklist', 'print-checklist', 'copy-payer-0', 'dl-payers', 'copy-payers', 'print-payers',
  ]);
  const hint = 'Поки позначки немає, кнопки нижче неактивні: сервіс видає документи лише після підтвердження, що лист описує те, що було насправді.';
  const why = 'Кнопки неактивні, доки ви не підтвердите, що відомості в листі правдиві: позначка стоїть під листом вище. Перейти до позначки';
  assert.equal(await textOf(page, '#truth-hint'), hint);
  assert.equal(await textOf(page, '#why-checklist'), why);
  assert.equal(await textOf(page, '#why-payers'), why);
  for (const item of before) assert.equal(item.reason, item.id.endsWith('-letter') ? hint : why, item.id);
  for (const id of ['truth-hint', 'why-checklist', 'why-payers']) assert.equal(await page.isVisible(`#${id}`), true, id);
  // Пояснення стоїть перед кнопками, яких воно стосується: людина читає його раніше, ніж доходить до сірої кнопки.
  assert.equal(await page.evaluate(() => {
    const comes = (first, second) => Boolean(document.getElementById(first).compareDocumentPosition(document.getElementById(second)) & Node.DOCUMENT_POSITION_FOLLOWING);
    return comes('truth-hint', 'dl-letter') && comes('why-checklist', 'dl-checklist') && comes('why-payers', 'copy-payer-0') && comes('why-payers', 'dl-payers');
  }), true);
  // Позначку теж описано: програма читання з екрана каже, навіщо вона, щойно на неї стали.
  assert.equal(await page.getAttribute('#truth', 'aria-describedby'), 'truth-hint');

  // Посилання з пояснення веде до самої позначки: вона перед очима й у фокусі, пробіл її ставить.
  await page.click('#why-payers a');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'truth');
  // Сторінка прокручується до позначки плавно, тож чекаємо, доки вона опиниться у вікні.
  await page.waitForFunction(() => {
    const box = document.getElementById('truth').getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });
  assert.equal(new URL(page.url()).hash, '');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !document.querySelector('[data-mount] button[disabled]'));

  // Кнопки ввімкнено: пояснень більше немає, і посилатися на них нема чому.
  assert.equal(await page.isChecked('#truth'), true);
  assert.equal(await page.locator('#truth-hint, [id^="why-"]').count(), 0);
  assert.equal(await page.locator('[data-mount] [aria-describedby]').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'truth');
  assert.deepEqual(problems, []);
  await context.close();
});

test('on the page of the letter alone the grey buttons are explained by the line under the tick', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, readyCase());
  await page.goto(`${site.base}/paket/lyst/`);
  await page.waitForSelector('#truth');

  assert.match(await textOf(page, '#truth-hint'), /^Поки позначки немає, кнопки нижче неактивні/);
  assert.equal(await page.locator('[id^="why-"]').count(), 0);
  for (const id of ['dl-letter', 'copy-letter', 'print-letter']) assert.equal(await page.getAttribute(`#${id}`, 'aria-describedby'), 'truth-hint', id);
  assert.deepEqual(problems, []);
  await context.close();
});

test('buttons with the same words name their document for a screen reader, and the visible words stay as they were', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());
  await page.check('#truth');

  // Знахідка перевірки: «Завантажити у Word» двічі, «Скопіювати текст» і «Друк або PDF» тричі.
  // У переліку кнопок програми читання з екрана їх було не розрізнити.
  const party = await textOf(page, '#payers article h3');
  const names = {
    'dl-letter': 'Завантажити у Word: лист-пояснення',
    'copy-letter': 'Скопіювати текст: лист-пояснення',
    'print-letter': 'Друк або PDF: лист-пояснення',
    'dl-checklist': 'Завантажити у Word: перелік документів',
    'copy-checklist': 'Скопіювати текст: перелік документів',
    'print-checklist': 'Друк або PDF: перелік документів',
    'copy-payer-0': `Скопіювати повідомлення: ${party}`,
    'dl-payers': 'Завантажити бланки у Word',
    'copy-payers': 'Скопіювати текст: бланки підтверджень',
    'print-payers': 'Друк або PDF: бланки підтверджень',
  };
  for (const [id, name] of Object.entries(names)) {
    const found = page.getByRole('button', { name, exact: true });
    assert.equal(await found.count(), 1, name);
    assert.equal(await found.getAttribute('id'), id, name);
  }
  // Назви всіх кнопок на картках документів різні.
  const all = await page.locator('#doc-letter button, #doc-checklist button, #payers button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') || button.textContent.trim()));
  assert.equal(all.length, Object.keys(names).length);
  assert.equal(new Set(all).size, all.length, all.join(' | '));

  // Те, що бачить око, не змінилося, і назва для програми читання починається з видимого напису:
  // хто керує голосом, називає кнопку тим, що на ній написано.
  assert.equal(await textOf(page, '#dl-letter'), 'Завантажити у Word');
  assert.equal(await textOf(page, '#copy-checklist'), 'Скопіювати текст');
  assert.equal(await textOf(page, '#print-payers'), 'Друк або PDF');
  assert.equal(await textOf(page, '#copy-payer-0'), 'Скопіювати повідомлення');
  for (const [id, name] of Object.entries(names)) assert.equal(name.startsWith(await textOf(page, `#${id}`)), true, id);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a button that was switched on by hand still gives nothing without the confirmation', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.base });
  await open(page, readyCase());
  await page.evaluate(() => navigator.clipboard.writeText('порожньо'));
  await page.evaluate(() => {
    for (const button of document.querySelectorAll('button[disabled]')) button.disabled = false;
  });

  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await page.click('#copy-letter');
  await page.click('#payers [data-action="copy-payer"]');
  await page.click('#dl-letter');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'порожньо');
  assert.equal(downloads, 0);
  assert.equal(await page.locator('#toast').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the letter, the list of documents and the confirmations for payers are saved as Word files', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());
  await page.check('#truth');

  const letter = await save(page, '#dl-letter');
  assert.equal(letter.name, 'Лист-пояснення Коваленко Олена Петрівна 2026-11-28.docx');
  assert.equal(letter.bytes.subarray(0, 2).toString('latin1'), 'PK');
  assert.equal(fileHasText(letter.bytes, 'ЛИСТ-ПОЯСНЕННЯ'), true);
  assert.equal(fileHasText(letter.bytes, 'Клієнт: Коваленко Олена Петрівна'), true);
  assert.equal(fileHasText(letter.bytes, 'допомога на ремонт квартири'), true);
  assert.equal(fileHasText(letter.bytes, 'Копія мого свідоцтва про народження'), true);

  const checklist = await save(page, '#dl-checklist');
  assert.equal(checklist.name, 'Перелік документів Коваленко Олена Петрівна 2026-11-28.docx');
  assert.equal(fileHasText(checklist.bytes, 'ПЕРЕЛІК ДОКУМЕНТІВ'), true);
  assert.equal(fileHasText(checklist.bytes, 'Строк відповіді банку: 02.12.2026.'), true);

  // Людині, яка переказала гроші, іде повідомлення разом із бланком підтвердження.
  assert.equal(await textOf(page, '#payers h2'), 'Запити до платників');
  assert.equal(await textOf(page, '#payers-intro'), 'Попросіть людей, які переказували вам гроші, надіслати квитанції й підписати коротке підтвердження. Сервіс нічого не надсилає сам.');
  assert.equal(await textOf(page, '#payers article .small'), 'Операція 1. Надішліть це повідомлення в месенджер і додайте бланк підтвердження.');
  assert.equal(await page.locator('#payers details').count(), 1);

  const payers = await save(page, '#dl-payers');
  assert.equal(payers.name, 'Підтвердження для платників Коваленко Олена Петрівна 2026-11-28.docx');
  assert.equal(fileHasText(payers.bytes, 'ПІДТВЕРДЖЕННЯ'), true);
  assert.equal(fileHasText(payers.bytes, 'Я, Коваленко Марія Іванівна, підтверджую'), true);
  assert.equal(await page.locator('#dl-status').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the texts can be copied instead of being saved as files', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.base });
  await open(page, readyCase());
  await page.check('#truth');

  await page.click('#copy-letter');
  const letter = await copied(page, 'АТ КБ «ПриватБанк»');
  assert.match(letter, /ЛИСТ-ПОЯСНЕННЯ/);
  assert.match(letter, /Клієнт: Коваленко Олена Петрівна/);
  assert.equal(await textOf(page, '#toast'), 'Текст скопійовано.');

  await page.click('#copy-checklist');
  await copied(page, 'ПЕРЕЛІК ДОКУМЕНТІВ');

  await page.click('#copy-payers');
  await copied(page, 'ПІДТВЕРДЖЕННЯ');

  // Запит платникові: коротке повідомлення для месенджера.
  const message = await textOf(page, '#payers .copy-box');
  assert.match(message, /^Добрий день! Мій банк перевіряє операції за рахунком і просить підтвердити переказ від вас: 05\.11\.2026, 10 000,00 грн\./);
  assert.match(await textOf(page, '#payers'), /Коваленко Марія Іванівна/);
  await page.click('#payers [data-action="copy-payer"]');
  // textOf замінює нерозривні пробіли в сумі звичайними, тому так само робимо зі скопійованим.
  assert.equal((await copied(page, 'Добрий день!')).replace(/\s+/g, ' '), message);
  assert.equal(await textOf(page, '#toast'), 'Повідомлення скопійовано.');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the letter is sent to the printer without the rest of the page', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.addInitScript(() => {
    window.print = () => {
      window.__printed = {
        text: document.getElementById('print-root').textContent,
        printing: document.documentElement.classList.contains('is-printing'),
      };
    };
  });
  await open(page, readyCase());
  await page.check('#truth');

  await page.click('#print-letter');
  const printed = await page.evaluate(() => window.__printed);
  assert.equal(printed.printing, true);
  assert.match(printed.text, /ЛИСТ-ПОЯСНЕННЯ/);
  assert.match(printed.text, /Коваленко Олена Петрівна/);
  assert.equal(/Перелік документів/i.test(printed.text), false);

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('is-printing')), false);
  assert.equal(await page.evaluate(() => document.getElementById('print-root').textContent), '');

  await page.click('#print-checklist');
  assert.match(await page.evaluate(() => window.__printed.text), /ПЕРЕЛІК ДОКУМЕНТІВ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a case without payers to ask has no requests to payers', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = caseWithOperation();
  c = setField(c, `ops.${c.ops[0].id}.situation`, 'salary');
  // Довідка з роботи має готову назву для листа; довідку ОК людина мусила б назвати сама.
  c = setField(c, `ops.${c.ops[0].id}.docs.employer`, 'have');
  await open(page, c);

  assert.equal(await page.locator('#payers').count(), 0);
  assert.equal(await page.locator('#dl-payers').count(), 0);
  assert.equal(await page.locator('#dl-letter').count(), 1);

  // На сторінці «лише лист» про пакет сказано рівно те, що в ньому буде для цієї справи.
  await page.goto(`${site.base}/paket/lyst/`);
  await page.waitForSelector('#whole-package');
  assert.equal(await textOf(page, '#whole-package p'), 'У пакеті відповіді, крім листа, є перелік документів під ваші операції. Запитів до платників у цій справі немає: сервіс складає їх для названої людини, яка переказала вам гроші (рідні, друзі, позикодавець), і для документів, які підприємець ще має отримати від клієнта. Після запуску оплати пакет коштуватиме 349 грн, а поки триває тестовий запуск, він теж безкоштовний.');
  assert.deepEqual(problems, []);
  await context.close();
});

test('an entrepreneur gets messages for clients about the documents still to be collected, without forms to sign', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = analysedCase('fop', 'fop_clients');
  c = setField(c, 'profile.name', 'Коваленко Олена Петрівна');
  c = setField(c, 'profile.bank', 'АТ КБ «ПриватБанк»');
  const added = addOp(c, 'fop_clients');
  c = added.next;
  c = setField(c, `ops.${added.id}.date`, '2026-11-05');
  c = setField(c, `ops.${added.id}.amount`, '12000');
  c = setField(c, `ops.${added.id}.party`, 'ТОВ «Приклад»');
  c = setField(c, `ops.${added.id}.note`, 'оплата за розробку сайту');
  c = setField(c, `ops.${added.id}.docs.fop_invoice`, 'have');
  c = setField(c, `ops.${added.id}.docs.fop_act`, 'will');
  c = setField(c, `ops.${added.id}.docsText.fop_act`, 'Копія акта наданих послуг');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, c);

  assert.equal(await textOf(page, '#payers h2'), 'Запити до клієнтів');
  assert.equal(await textOf(page, '#payers-intro'), 'Попросіть клієнтів надіслати підписані документи, які ви позначили «Надам пізніше». Сервіс нічого не надсилає сам.');
  assert.equal(await textOf(page, '#payers h3'), 'ТОВ «Приклад»');
  assert.equal(await textOf(page, '#payers article .small'), 'Операція 1. Надішліть це повідомлення клієнтові.');
  assert.match(await textOf(page, '#payers .copy-box'), /^Добрий день! Мій банк перевіряє операції за рахунком ФОП і просить документи за вашою оплатою: 05\.11\.2026, 12 000,00 грн\. Будь ласка, надішліть мені підписаний з вашого боку примірник документа: акт наданих послуг або видаткову накладну\./);
  // Бланка підтвердження для фірми немає, тож немає й файла з бланками.
  assert.equal(await page.locator('#payers details').count(), 0);
  assert.equal(await page.locator('#dl-payers').count(), 0);
  assert.equal(await page.locator('#copy-payers').count(), 0);

  await page.check('#truth');
  await page.click('#copy-payer-0');
  assert.match(await copied(page, 'Добрий день! Мій банк перевіряє операції за рахунком ФОП'), /Документи потрібні лише для відповіді банку\. Дякую!$/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the page tells how to send the answer and reminds of the deadline', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());

  assert.match(await textOf(page, '#package-deadline'), /Відповісти треба не пізніше 02\.12\.2026/);
  const how = await textOf(page, '#how-to-send');
  assert.match(how, /Підпишіть лист/);
  assert.match(how, /Збережіть підтвердження, що відповідь надіслано/);

  // Банк назвав три способи відповіді: вони читаються як речення, з одним «або».
  await open(page, setField(readyCase(), 'request.text', 'Просимо протягом 3 робочих днів надати документи у застосунку банку, у чаті підтримки або у відділенні.'));
  assert.match(await textOf(page, '#how-to-send'), /тим способом, який назвав банк: у застосунку банку, у чаті підтримки або у відділенні\./);
  await page.click('#to-letters');
  await page.waitForURL(`${site.base}/lysty/`);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the person can wipe everything that was entered', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, readyCase());

  await page.click('#wipe');
  await page.click('#wipe-no');
  assert.equal(await page.locator('#wipe-yes').count(), 0);
  assert.equal(await page.locator('#truth').count(), 1);

  await page.click('#wipe');
  await page.click('#wipe-yes');
  assert.match(await textOf(page, '#wiped-note'), /Ваші дані стерто з цього браузера\./);
  assert.equal(await page.locator('#truth').count(), 0);
  assert.equal(await page.locator('#letter-preview').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.case.v1')), null);

  await page.reload();
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#todo'), /Додайте хоча б одну операцію\./);
  assert.deepEqual(problems, []);
  await context.close();
});

test('with a contact address in the settings the visitor is asked what was missing', async () => {
  const contacts = await startSite({ config: { ...CONFIG, contact: { email: 'hello@example.com', telegram: 'vidpovid_banku' } } });
  try {
    const { context, page, problems } = await newPage(browser);
    await open(page, readyCase(), contacts.base);

    assert.match(await textOf(page, '#feedback'), /Розкажіть, що було незрозуміло або чого бракувало/);
    assert.equal(await page.getAttribute('#feedback a[href^="mailto:"]', 'href'), 'mailto:hello@example.com');
    assert.equal(await page.getAttribute('#feedback a[href^="https://t.me/"]', 'href'), 'https://t.me/vidpovid_banku');
    assert.deepEqual(problems, []);
    await context.close();
  } finally {
    await contacts.close();
  }
});

// Знахідка повторної перевірки: зі сторінки пакета «Виправити» вело на початок кроку.
test('from the package page the link «Виправити» leads to the field that needs the fix', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = readyCase();
  const id = saved.ops[0].id;
  saved = setField(saved, `ops.${id}.note`, '');
  await open(page, saved);
  await page.locator('#todo li', { hasText: 'опишіть суть операції' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForSelector('#step-title');
  await page.waitForFunction((field) => document.activeElement && document.activeElement.id === field, `op-${id}-note`);
  // Поле видно у вікні: сторінка не лишається на своєму початку.
  await page.waitForFunction((field) => {
    const rect = document.getElementById(field).getBoundingClientRect();
    return rect.top > 80 && rect.bottom <= window.innerHeight;
  }, `op-${id}-note`);
  assert.deepEqual(problems, []);
  await context.close();
});
