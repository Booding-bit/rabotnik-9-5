import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, openBrowser, newPage, textOf, seedCase, caseWithOperation, BANK_TEXT, TODAY } from './helpers.mjs';
import { demoCase } from '../src/js/demo.js';
import { SOURCES } from '../src/js/sources.js';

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

async function startWithText(page) {
  await page.goto(`${site.base}/`);
  await page.fill('#start-text', BANK_TEXT);
  await page.fill('#start-received', '2026-11-27');
  await page.click('#start-go');
  await page.waitForURL(`${site.base}/rozbir/`);
}

test('a visitor pastes the message of the bank on the home page and gets the free analysis', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  assert.equal(await page.inputValue('#req-text'), BANK_TEXT);
  assert.equal(await page.inputValue('#req-received'), '2026-11-27');
  assert.equal(await textOf(page, '.deadline__headline'), 'Відповісти треба не пізніше 02.12.2026: лишилося 4 дні');
  assert.match(await textOf(page, '.deadline'), /Банк дав 3 робочі дні від дати отримання запиту\./);
  assert.equal(await textOf(page, '#analysis-kind h3'), 'Банк просить документи й пояснення');
  assert.match(await textOf(page, '#analysis-topics'), /Джерела походження коштів/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('letters suggested by the analysis say whether they are free', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  // Строк спливає за два дні: розбір радить клопотання про продовження строку. Воно з розширеного пакета, і це видно одразу.
  await page.fill('#req-received', '2026-11-25');
  await page.waitForSelector('#analysis-suggest');
  assert.equal(await textOf(page, '#analysis-suggest li'), 'Клопотання про продовження строку. Ви не встигаєте зібрати документи до строку, який назвав банк. розширений пакет, зараз безкоштовно');
  assert.equal(await textOf(page, '#analysis-suggest li .tag'), 'розширений пакет, зараз безкоштовно');

  // Банк обмежив операції й не назвав документів: розбір радить безкоштовний лист.
  await page.fill('#req-text', 'Операції за вашою карткою тимчасово призупинено. Зверніться до банку.');
  await page.waitForSelector('#analysis-suggest a[data-letter="reason"]');
  assert.equal(await textOf(page, '#analysis-suggest li:has(a[data-letter="reason"])'), 'Запит про причину обмеження. Банк обмежив операції, але не написав, які документи потрібні. безкоштовно');

  // Прохання перевірки: адвокат, який позначив гонорари, бачить тут і повідомлення про адвокатську таємницю.
  // Рядок сам каже, коли лист потрібний, і з якого він пакета.
  assert.equal(await page.locator('#analysis-suggest a[data-letter="secrecy"]').count(), 0);
  await page.check('#sit-advocate');
  await page.waitForSelector('#analysis-suggest a[data-letter="secrecy"]');
  assert.equal(await textOf(page, '#analysis-suggest li:has(a[data-letter="secrecy"])'), 'Повідомлення про адвокатську таємницю. Ви адвокат, і банк просить договори з клієнтами, акти чи відомості про клієнтів. розширений пакет, зараз безкоштовно');
  assert.deepEqual(await page.locator('#analysis-suggest a').evaluateAll((links) => links.map((link) => link.dataset.letter)), ['reason', 'secrecy']);
  // Посилання веде на сторінку листів, де цей лист уже обрано.
  await page.click('#analysis-suggest a[data-letter="secrecy"]');
  await page.waitForURL(`${site.base}/lysty/#secrecy`);
  await page.waitForSelector('#x-secrecy-license');
  assert.equal(await page.isChecked('#extra-pick-secrecy'), true);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the analysis follows the text and the dates as they are typed', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  await page.fill('#req-received', '2026-11-25');
  await page.waitForFunction(() => document.querySelector('.deadline__headline').textContent.includes('30.11.2026'));
  assert.equal(await textOf(page, '.deadline__headline'), 'Відповісти треба не пізніше 30.11.2026: лишилося 2 дні');
  assert.ok(await page.locator('.deadline.deadline--warn').count());
  assert.match(await textOf(page, '.deadline'), /письмово попросіть банк продовжити строк/);

  await page.fill('#req-text', 'Банк прийняв рішення про відмову від підтримання ділових відносин.');
  await page.waitForFunction(() => document.querySelector('#analysis-kind h3').textContent.includes('припиняє'));
  assert.equal(await textOf(page, '#analysis-kind h3'), 'Банк повідомив, що припиняє з вами відносини');
  // Фокус лишається в полі, де людина друкує.
  assert.equal(await page.evaluate(() => document.activeElement.id), 'req-text');

  // Банк назвав три способи відповіді: вони читаються як речення, з одним «або».
  await page.fill('#req-text', 'Просимо надати документи у застосунку банку, у чаті підтримки або у відділенні.');
  await page.waitForFunction(() => document.querySelector('[data-mount]').textContent.includes('Куди надсилати відповідь'));
  assert.match(await textOf(page, '[data-mount]'), /Куди надсилати відповідь: у застосунку банку, у чаті підтримки або у відділенні\./);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a day of receiving the request that has not come yet is pointed out on the home page and in the analysis', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/`);
  assert.equal(await page.getAttribute('#start-received', 'max'), '2026-11-28');
  await page.fill('#start-text', BANK_TEXT);
  await page.fill('#start-received', '2027-11-27');
  assert.equal(await textOf(page, '#start-received-error'), 'Ця дата ще не настала. Перевірте день, місяць і рік.');
  await page.click('#start-go');
  await page.waitForURL(`${site.base}/rozbir/`);

  // У розборі зауваження видно одразу, без жодного натискання.
  assert.equal(await textOf(page, '#req-received-error'), 'Ця дата ще не настала. Перевірте день, місяць і рік.');
  assert.equal(await page.getAttribute('#req-received', 'aria-invalid'), 'true');
  assert.equal(await page.getAttribute('#req-received', 'max'), '2026-11-28');
  await page.fill('#req-received', '2026-11-27');
  assert.equal(await page.locator('#req-received-error').isHidden(), true);
  // Строк, який назвав банк, якраз і буває в майбутньому: до нього зауваження немає.
  await page.selectOption('#req-deadline-mode', 'date');
  await page.fill('#req-deadline-date', '2026-12-10');
  assert.equal(await page.locator('#req-deadline-date-error').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a deadline given by the bank as a date can be entered by hand', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  await page.selectOption('#req-deadline-mode', 'date');
  assert.equal(await textOf(page, '.deadline'), 'Вкажіть дату, яку назвав банк.');
  await page.fill('#req-deadline-date', '2026-12-10');
  await page.waitForFunction(() => document.querySelector('.deadline__headline'));
  assert.equal(await textOf(page, '.deadline__headline'), 'Відповісти треба не пізніше 10.12.2026: лишилося 12 днів');
  assert.match(await textOf(page, '.deadline'), /Цю дату ви вказали самі\./);

  await page.selectOption('#req-deadline-mode', 'calendar');
  await page.fill('#req-deadline-days', '7');
  await page.waitForFunction(() => document.querySelector('.deadline__headline') && document.querySelector('.deadline__headline').textContent.includes('04.12.2026'));
  assert.equal(await textOf(page, '.deadline__headline'), 'Відповісти треба не пізніше 04.12.2026: лишилося 6 днів');
  assert.deepEqual(problems, []);
  await context.close();
});

test('when the bank named no term the analysis gives an estimate by the shortest usual term, the longest beside it and both sources', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  await page.selectOption('#req-deadline-mode', 'unknown');
  await page.waitForFunction(() => document.querySelector('.deadline__headline').textContent.startsWith('Орієнтовно'));
  assert.equal(await textOf(page, '.deadline__headline'), 'Орієнтовно відповісти треба не пізніше 01.12.2026: лишилося 3 дні');
  const card = await textOf(page, '.deadline');
  assert.match(card, /Банк не назвав строку, а закон його не встановлює/);
  assert.match(card, /найчастіше від 2 до 5 робочих днів/);
  assert.match(card, /за найдовшим відповісти треба було б до 04\.12\.2026/);
  // Оцінку взято з двох сторінок, і обидві названо.
  assert.equal(await textOf(page, '.deadline .source-list'), 'Джерела: Дебет-Кредит, 11.08.2026; НААУ (матеріал LIGA ZAKON), 26.11.2025.');
  // Три дні до найкоротшого строку ще не привід для тривоги.
  assert.equal(await page.locator('.deadline.deadline--warn, .deadline.deadline--danger').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('chosen situations bring their documents, and a refused situation brings the refusal', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  assert.equal(await page.locator('[id^="sit-card-"]').count(), 0);
  await page.check('#sit-family');
  assert.match(await textOf(page, '#sit-card-family'), /Банк хоче зрозуміти, хто відправник, ким він вам доводиться/);
  assert.match(await textOf(page, '#sit-card-family'), /Де взяти:/);

  await page.check('#sit-crypto');
  assert.ok(await page.locator('#sit-card-crypto .notice--warn').count());
  assert.equal(await page.locator('#sit-card-crypto .doc-item').count(), 0);
  // Банк про криптовалюту не писав, тож попередження вгорі немає: де шукати юриста і що зробити вже зараз, каже сама картка.
  assert.equal(await page.locator('#analysis-crypto').count(), 0);
  assert.match(await textOf(page, '#sit-card-crypto'), /Для операцій із криптовалютою та P2P-обміном потрібен юрист, який працює з банками\. Вигаданих пояснень сервіс не пише\.\s*Адвоката можна шукати в Єдиному реєстрі адвокатів України [^.]+\. У розширеному пошуку [^.]+\. Джерело: Національна асоціація адвокатів України\.\s*Право на безоплатну вторинну правничу допомогу [^.]+\. Чи належите ви до них [^.]+\. Джерело: Судова влада України, 21\.08\.2026\.\s*Поки шукаєте юриста, можна письмово попросити банк продовжити строк відповіді: «Клопотання про продовження строку»\.$/);
  // Банк у цьому тексті сам назвав, яких документів чекає: лист «Запит про причину обмеження» тут був би неправдою.
  assert.deepEqual(await page.locator('#sit-card-crypto a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url, '../lysty/#extension']);

  // Вибір зберігається, а кнопка веде до конструктора пакета.
  await page.reload();
  assert.equal(await page.isChecked('#sit-family'), true);
  assert.equal(await page.inputValue('#req-text'), BANK_TEXT);
  await page.click('#analysis-next');
  await page.waitForURL(`${site.base}/servis/`);
  assert.deepEqual(problems, []);
  await context.close();
});

const savedCase = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('vb.case.v1') || 'null'));

// Знахідка перевірки: зі сторінки «Гонорар адвоката» кнопка вела до розбору, де цю ситуацію треба було шукати й позначати знову.
test('coming from the page of a situation, the visitor finds this situation already ticked in the analysis', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/sytuatsii/honorar-advokata/`);
  await page.click('.cta a.btn');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForSelector('#sit-card-advocate');
  assert.equal(await page.isChecked('#sit-advocate'), true);
  assert.match(await textOf(page, '#sit-card-advocate'), /Гонорар адвоката/);
  assert.equal(await textOf(page, '#toast'), 'Позначено ситуацію «Гонорар адвоката»: документи під неї вже в розборі.');
  // Позначку записано у справу, і оновлення сторінки її не подвоює й не знімає.
  await page.reload();
  await page.waitForSelector('#sit-card-advocate');
  assert.deepEqual((await savedCase(page)).situations, ['advocate']);

  // Ще один прихід з тієї самої сторінки нічого не міняє й не повідомляє про позначку, яка вже стоїть.
  await page.goto(`${site.base}/sytuatsii/honorar-advokata/`);
  await page.click('.cta a.btn');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForSelector('#sit-card-advocate');
  assert.equal(await page.locator('#toast').count(), 0);
  assert.deepEqual((await savedCase(page)).situations, ['advocate']);

  // Позначку можна зняти: наступний прихід без посилання її не повертає.
  await page.uncheck('#sit-advocate');
  await page.goto(`${site.base}/`);
  await page.click('.site-header__cta');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForSelector('#sit-advocate');
  assert.equal(await page.isChecked('#sit-advocate'), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('from the page of an entrepreneur\'s situation an empty case becomes a case of an entrepreneur, and a started one is left as it is', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/sytuatsii/fop-oplata-vid-kliientiv/`);
  await page.click('.cta a.btn');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForSelector('#sit-card-fop_clients');
  assert.equal(await page.isChecked('#req-who-fop'), true);
  assert.equal(await page.isChecked('#sit-fop_clients'), true);

  // Розпочату справу особистого рахунку сторінка підприємця не переробляє на рахунок ФОП.
  await seedCase(page, site.base, caseWithOperation());
  await page.goto(`${site.base}/sytuatsii/fop-oplata-vid-kliientiv/`);
  await page.click('.cta a.btn');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForSelector('#sit-family');
  assert.equal(await page.isChecked('#req-who-person'), true);
  assert.deepEqual((await savedCase(page)).situations, ['family']);
  assert.equal(await page.locator('#toast').count(), 0);

  // У тій самій справі ситуація особистого рахунку додається до вже позначених.
  await page.goto(`${site.base}/sytuatsii/orenda/`);
  await page.click('.cta a.btn');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForSelector('#sit-card-rent');
  assert.equal(await page.isChecked('#sit-family'), true);
  assert.equal(await page.isChecked('#sit-rent'), true);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a note about a situation that is old, broken or names a case the service does not take ticks nothing, and an example is left as it is', async () => {
  const { context, page, problems } = await newPage(browser);
  // Примітку кладемо у сховище вкладки так, як її лишає кнопка на сторінці ситуації, і відкриваємо розбір.
  const arrive = async (make) => {
    await page.goto(`${site.base}/robots.txt`);
    await page.evaluate((source) => {
      // eslint-disable-next-line no-new-func
      window.sessionStorage.setItem('vb.pick', new Function(`return (${source})();`)());
    }, make.toString());
    await page.goto(`${site.base}/rozbir/`);
    await page.waitForSelector('#sit-family');
    const ticked = await page.$$eval('.choices input:checked', (found) => found.map((input) => input.id));
    // Примітку забрано: друге відкриття сторінки вже нічого від неї не візьме.
    assert.equal(await page.evaluate(() => window.sessionStorage.getItem('vb.pick')), null);
    return ticked;
  };

  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'advocate', at: Date.now() - 16000 })), [], 'old');
  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'advocate', at: Date.now() + 1000 })), [], 'from the future');
  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'advocate' })), [], 'no time');
  assert.deepEqual(await arrive(() => 'advocate'), [], 'not a note');
  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'no_such_situation', at: Date.now() })), [], 'unknown');
  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'crypto', at: Date.now() })), [], 'not taken by the service');
  assert.equal(await page.locator('#toast').count(), 0);
  // Свіжа примітка тим самим шляхом працює: отже, попередні не спрацювали не через спосіб перевірки.
  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'advocate', at: Date.now() })), ['sit-advocate']);

  // Приклад із вигаданими даними лишається прикладом: чужа ситуація в нього не додається.
  await seedCase(page, site.base, demoCase('person', TODAY));
  assert.deepEqual(await arrive(() => JSON.stringify({ id: 'advocate', at: Date.now() })), ['sit-family', 'sit-services', 'sit-sale_items']);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an entrepreneur sees the situations of an entrepreneur', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  assert.equal(await page.locator('#sit-family').count(), 1);
  assert.equal(await page.locator('#sit-fop_clients').count(), 0);
  await page.check('#req-who-fop');
  assert.equal(await page.locator('#sit-fop_clients').count(), 1);
  assert.equal(await page.locator('#sit-family').count(), 0);
  await page.check('#sit-fop_clients');
  assert.match(await textOf(page, '#sit-card-fop_clients'), /Де взяти:/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('without the text of the bank the analysis is built from the chosen situations', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/`);
  await page.click('#start-skip');
  await page.waitForURL(`${site.base}/rozbir/`);

  assert.equal(await page.inputValue('#req-text'), '');
  assert.equal(await page.locator('#analysis-kind').count(), 0);
  assert.equal(await page.locator('#analysis-next').count(), 0);
  await page.check('#sit-salary');
  assert.equal(await textOf(page, '#analysis-kind h3'), 'Розбір за ситуаціями, які ви позначили');
  assert.equal(await textOf(page, '.deadline'), 'Вкажіть дату, коли ви отримали запит: сервіс порахує строк відповіді.');
  assert.equal(await page.locator('#analysis-next').count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the example is clearly marked and can be cleared', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/`);
  await page.click('#start-demo');
  await page.waitForURL(`${site.base}/rozbir/`);

  assert.match(await textOf(page, '.demo-bar'), /Це приклад із вигаданими даними/);
  assert.notEqual(await page.inputValue('#req-text'), '');
  assert.ok(await page.locator('[id^="sit-card-"]').count() > 0);

  await page.click('#demo-clear');
  assert.equal(await page.locator('.demo-bar').count(), 0);
  assert.equal(await page.inputValue('#req-text'), '');
  assert.equal(await page.locator('[id^="sit-card-"]').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка повторної перевірки: «Подивитися на прикладі» мовчки затирала заповнену справу, і повернути її було нічим.
test('the example sets a started case aside and gives it back when the example is closed', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);
  await page.goto(`${site.base}/`);
  assert.equal(await textOf(page, '#start-demo-hint'), 'Вашу розпочату відповідь сервіс відкладе й поверне, щойно ви закриєте приклад.');
  await page.click('#start-demo');
  await page.waitForURL(`${site.base}/rozbir/`);

  assert.equal(await textOf(page, '.demo-bar span'), 'Це приклад із вигаданими даними. Вашу розпочату відповідь відкладено: вона повернеться, щойно ви закриєте приклад.');
  assert.equal(await textOf(page, '#demo-back'), 'Закрити приклад і повернути мою відповідь');
  assert.equal(await page.locator('#demo-clear').count(), 0);
  assert.notEqual(await page.inputValue('#req-text'), BANK_TEXT);

  // Приклад можна змінювати й оновлювати сторінку: відкладена справа чекає.
  await page.fill('#req-text', 'Змінений текст прикладу.');
  await page.reload();
  await page.waitForSelector('#demo-back');
  await page.goto(`${site.base}/`);
  assert.equal(await page.locator('#start-demo').count(), 0);
  await page.click('#demo-back');

  assert.equal(await page.locator('.demo-bar').count(), 0);
  assert.equal(await page.inputValue('#start-text'), BANK_TEXT);
  assert.equal(await page.inputValue('#start-received'), '2026-11-27');
  assert.equal(await page.locator('#start-continue').count(), 1);
  await page.waitForFunction(() => window.localStorage.getItem('vb.case.aside.v1') === null);
  assert.equal(await page.evaluate(() => JSON.parse(window.localStorage.getItem('vb.case.v1')).demo), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a visitor without a case of their own sees the example without any set-aside copy', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/`);
  assert.equal(await page.locator('#start-demo-hint').count(), 0);
  await page.click('#start-demo');
  await page.waitForURL(`${site.base}/rozbir/`);
  assert.equal(await page.locator('#demo-clear').count(), 1);
  assert.equal(await page.locator('#demo-back').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.case.aside.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: у прикладі кнопка «Стерти дані й почати нову справу» мовчки стирала й відкладену
// відповідь, хоча смуга прикладу обіцяла її повернути. Тепер блок каже, що відкладено, і першою пропонує повернути.
test('while the example is open the data box offers to give the own case back and says plainly what erasing takes away', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);
  await page.goto(`${site.base}/`);
  await page.click('#start-demo');
  await page.waitForURL(`${site.base}/rozbir/`);
  assert.notEqual(await page.evaluate(() => window.localStorage.getItem('vb.case.aside.v1')), null);

  assert.equal(await textOf(page, '#wipe-aside-note'), 'Зараз відкрито приклад, а вашу власну відповідь відкладено: вона повернеться, щойно ви закриєте приклад.');
  assert.deepEqual(await page.locator('#wipe-box button').evaluateAll((buttons) => buttons.map((button) => button.textContent.trim())), ['Закрити приклад і повернути мою відповідь', 'Стерти і приклад, і мою відкладену відповідь']);
  await page.click('#wipe');
  assert.match(await textOf(page, '#wipe-ask'), /^Стерти приклад і вашу відкладену відповідь\? Відповідь, яку ви заповнювали до прикладу, буде стерто, і повернути її не вдасться\. Завантажені файли лишаться на вашому пристрої\./);
  await page.click('#wipe-no');

  // Повернути свою відповідь можна просто звідси: нічого не стерто.
  await page.click('#wipe-back');
  await page.waitForFunction(() => document.querySelector('.demo-bar') === null);
  assert.equal(await page.inputValue('#req-text'), BANK_TEXT);
  await page.waitForFunction(() => window.localStorage.getItem('vb.case.aside.v1') === null);
  assert.equal(await textOf(page, '#wipe'), 'Стерти дані й почати нову справу');
  assert.equal(await page.locator('#wipe-back').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'wipe');

  // Хто все ж стирає, стирає все: на чужому комп'ютері відкладена відповідь лишатися не має.
  await page.goto(`${site.base}/`);
  await page.click('#start-demo');
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.click('#wipe');
  await page.click('#wipe-yes');
  assert.match(await textOf(page, '#wiped-note'), /Ваші дані стерто з цього браузера\./);
  assert.equal(await page.locator('.demo-bar').count(), 0);
  assert.deepEqual(await page.evaluate(() => [window.localStorage.getItem('vb.case.aside.v1'), window.localStorage.getItem('vb.case.v1')]), [null, null]);
  assert.deepEqual(problems, []);
  await context.close();
});

test('when the browser keeps no data the example is not opened over a text that was typed', async () => {
  const { context, page } = await newPage(browser, { storage: false });
  await page.goto(`${site.base}/`);
  await page.fill('#start-text', BANK_TEXT);
  await page.click('#start-demo');
  assert.equal(await textOf(page, '#start-demo-refused'), 'Приклад не відкрито: браузер не зберігає дані сайту, тож приклад затер би введене вами. Відкрийте приклад в іншому браузері або спершу завершіть свою відповідь.');
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(await page.inputValue('#start-text'), BANK_TEXT);
  await context.close();
});

test('the home page offers to continue a case that was started earlier', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/`);
  assert.equal(await page.locator('#start-continue').count(), 0);
  await startWithText(page);
  await page.goto(`${site.base}/`);
  assert.equal(await page.locator('#start-continue').count(), 1);
  assert.equal(await page.inputValue('#start-text'), BANK_TEXT);
  await page.click('#start-continue');
  await page.waitForURL(`${site.base}/rozbir/`);
  assert.deepEqual(problems, []);
  await context.close();
});

test('when the browser refuses to keep data the visitor is told about it', async () => {
  const { context, page } = await newPage(browser, { storage: false });
  await page.goto(`${site.base}/rozbir/`);
  assert.match(await textOf(page, '#storage-note'), /не дозволяє сайтам зберігати дані/);
  await context.close();

  const normal = await newPage(browser);
  await normal.page.goto(`${site.base}/rozbir/`);
  await normal.page.waitForSelector('#req-text');
  assert.equal(await normal.page.locator('#storage-note').count(), 0);
  await normal.context.close();
});

// Знахідка перевірки: перемикач «Особистий / ФОП» є не лише в конструкторі. На головній, у розборі й на сторінці листів
// він так само міняв вид уже введених операцій на «Інше», але там про це не було ні слова.
test('the account switch on the home page and in the analysis says what it did to the operations and how to undo it', async () => {
  const { context, page, problems } = await newPage(browser);
  const saved = caseWithOperation();
  const kind = saved.ops[0].situation;
  const note = 'Після перемикання типу рахунку вид 1 операції став «Інше», а позначки документів до неї приховано. Нічого не втрачено: поверніть перемикач, і все відновиться. Якщо тип рахунку тепер правильний, оберіть вид кожної операції заново на кроці «Операції».';
  const stored = () => page.evaluate(() => JSON.parse(window.localStorage.getItem('vb.case.v1')).ops[0].situation);

  for (const [address, prefix] of [['/rozbir/', 'req-who'], ['/', 'start-who']]) {
    await seedCase(page, site.base, saved);
    await page.goto(`${site.base}${address}`);
    await page.waitForSelector(`#${prefix}-person`);
    assert.equal(await page.locator('#switch-note').count(), 0, address);

    await page.check(`#${prefix}-fop`);
    await page.waitForSelector('#switch-note');
    assert.equal(await textOf(page, '#switch-note'), note, address);
    // Крок «Операції» названо посиланням: із цієї сторінки до нього ще треба дійти.
    assert.match(await page.getAttribute('#switch-note a', 'href'), /servis\/#operatsii$/, address);
    assert.equal(await textOf(page, '#switch-note a'), 'на кроці «Операції»', address);
    await page.waitForFunction(() => JSON.parse(window.localStorage.getItem('vb.case.v1')).ops[0].situation === 'fop_other');

    await page.check(`#${prefix}-person`);
    await page.waitForFunction(() => !document.querySelector('#switch-note'));
    await page.waitForFunction((expected) => JSON.parse(window.localStorage.getItem('vb.case.v1')).ops[0].situation === expected, kind);
    assert.equal(await stored(), kind, address);
  }

  // У справі без операцій перемикач нічого не ламає, тож і казати нема про що.
  await seedCase(page, site.base, demoCase('person', TODAY));
  await page.evaluate(() => window.localStorage.removeItem('vb.case.v1'));
  await page.goto(`${site.base}/rozbir/`);
  await page.waitForSelector('#req-who-fop');
  await page.check('#req-who-fop');
  await page.waitForFunction(() => document.querySelector('#req-who-fop').checked);
  assert.equal(await page.locator('#switch-note').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: тема про статус публічного діяча не вела на сторінку, написану для таких клієнтів.
test('the topic about a public figure leads to the page for public servants', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/rozbir/`);
  await page.waitForSelector('#req-text');

  await page.fill('#req-text', 'Оскільки ви є політично значущою особою, просимо протягом 5 робочих днів надати документи, що підтверджують джерела статків.');
  await page.waitForSelector('#topic-page-pep');
  assert.match(await textOf(page, '#analysis-topics'), /Статус публічного діяча\s*Банк перевіряє вас як політично значущу особу, члена її сім’ї або пов’язану особу\. Таких клієнтів він може питати про джерела статків\. Докладніше: Що банк має право питати в публічних службовців\./);
  assert.equal(await page.getAttribute('#topic-page-pep', 'href'), '../dlia-koho/derzhsluzhbovtsi/');
  // Інші теми посилань не мають.
  assert.equal(await page.locator('#analysis-topics dd a').count(), 1);
  await page.click('#topic-page-pep');
  await page.waitForURL(`${site.base}/dlia-koho/derzhsluzhbovtsi/`);
  assert.equal(await textOf(page, 'h1'), 'Публічним службовцям і політично значущим особам: що банк має право питати');
  // Там сказано й те, де декларант бачить подану декларацію.
  assert.match(await textOf(page, 'main'), /декларант може переглядати подані ним документи у своєму персональному електронному кабінеті/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('cryptocurrency in the message of the bank is pointed out with what the service does about it', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.goto(`${site.base}/rozbir/`);
  await page.waitForSelector('#req-text');

  await page.fill('#req-text', 'Просимо протягом 3 робочих днів пояснити надходження, пов’язані з продажем USDT через P2P-майданчики.');
  await page.waitForSelector('#analysis-crypto');
  assert.match(await textOf(page, '#analysis-crypto'), /^Криптовалюта або P2P-обмін\s*Банк згадує криптовалюту чи обмін через P2P-майданчики\. Пояснень про такі операції сервіс не складає: для них потрібен юрист, який працює з банками\. Якщо ваші операції з криптовалютою не пов’язані, так і напишіть у відповіді окремим реченням: «Операції не пов’язані з криптовалютою\.»\s*Адвоката можна шукати в Єдиному реєстрі адвокатів України/);
  // Серед звичайних тем цього пункту немає: його винесено в окреме попередження.
  assert.equal(/Криптовалюта/.test(await textOf(page, '#analysis-topics')), false);
  // Знахідка перевірки: попередження стояло під порадою «Напишіть лист-пояснення», а поруч була тема «Перекази між картками (P2P)».
  // Тепер воно йде першим, одразу після строку, а літери P2P з листа про обмін окремою темою не стають.
  assert.deepEqual(await page.locator('#analysis-result > *').evaluateAll((parts) => parts.map((part) => part.id || part.className)), ['deadline deadline--none', 'analysis-crypto', 'analysis-kind', 'analysis-topics']);
  assert.equal(/Перекази між картками/.test(await textOf(page, '#analysis-topics')), false);
  // Знахідка перевірки: відмова не казала, де шукати юриста і що можна зробити вже зараз.
  assert.match(await textOf(page, '#analysis-crypto'), /Адвоката можна шукати в Єдиному реєстрі адвокатів України на сайті Національної асоціації адвокатів України\. У розширеному пошуку є область і юридичні практики, серед них «Банківське та фінансове право», а ще позначки «Pro bono» і «Надає БПД» \(безоплатну правничу допомогу\)\. Джерело: Національна асоціація адвокатів України\.\s*Право на безоплатну вторинну правничу допомогу мають визначені категорії громадян\. Чи належите ви до них і які документи потрібні, можна з’ясувати за номером системи безоплатної правничої допомоги 0 800 213 103 \(безкоштовно, у будні з 8:00 до 18:00\)\. Джерело: Судова влада України, 21\.08\.2026\.\s*Поки шукаєте юриста, можна письмово попросити банк продовжити строк відповіді: «Клопотання про продовження строку»\.$/);
  assert.deepEqual(await page.locator('#analysis-crypto a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url, '../lysty/#extension']);
  // Знахідка другої повторної перевірки: лист про причину сайт радив і тому, кому банк назвав і причину, і що надати.
  // Коли банк лише обмежив операції й нічого не просить, цей лист доречний, і порада каже, за якої умови.
  await page.fill('#req-text', 'Операції за вашим рахунком обмежено через ознаки операцій з USDT.');
  await page.waitForFunction(() => document.querySelector('#analysis-crypto') !== null && document.querySelector('#analysis-crypto').textContent.includes('Запит про причину обмеження'));
  assert.match(await textOf(page, '#analysis-crypto'), /Якщо банк уже обмежив операції, але не написав, яких пояснень і документів чекає, спитайте про це: «Запит про причину обмеження»\.$/);
  assert.deepEqual(await page.locator('#analysis-crypto a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url, '../lysty/#extension', '../lysty/#reason']);

  // Людина ще й сама позначила таку ситуацію: картка відмови посилається на попередження вгорі й не повторює його порад.
  await page.check('#sit-crypto');
  await page.waitForSelector('#sit-card-crypto');
  assert.equal(await page.locator('#sit-card-crypto a').count(), 0);
  assert.equal((await textOf(page, '#analysis-result')).split('Адвоката можна шукати').length - 1, 1);
  await page.uncheck('#sit-crypto');

  await page.fill('#req-text', 'Просимо пояснити P2P-перекази від фізичних осіб за жовтень.');
  await page.waitForFunction(() => !document.querySelector('#analysis-crypto'));
  assert.match(await textOf(page, '#analysis-topics'), /Перекази між картками \(P2P\)/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідки перевірки: розбір показує ті самі переліки документів, які потім просить конструктор.
test('the card of a situation lists the documents by direction, and the documents about the source of the money stand apart', async () => {
  const { context, page, problems } = await newPage(browser);
  await startWithText(page);

  await page.check('#sit-purchase');
  const purchase = await textOf(page, '#sit-card-purchase');
  assert.match(purchase, /Головний документ Договір купівлі-продажу майна, за яке ви платите/);
  assert.match(purchase, /Документ про джерело коштів на покупку Джерело коштів підтверджують документи про те, звідки гроші взялися спочатку\. Візьміть ті, що відповідають вашому випадку: Документи про доходи минулих років/);
  assert.equal(await page.locator('#sit-card-purchase .doc-item').count(), 12);
  assert.equal(await page.locator('#sit-card-purchase details.more').count(), 0);

  await page.check('#req-who-fop');
  await page.check('#sit-fop_own');
  const own = await textOf(page, '#sit-card-fop_own');
  assert.match(own, /Коли ви поповнюєте рахунок ФОП своїми грошима: головний документ Виписка з особистого рахунку чи картки, з якої надійшли кошти/);
  assert.match(own, /Коли ви переказуєте гроші з рахунку ФОП собі: головний документ Виписка з рахунку ФОП/);
  assert.doesNotMatch(own, /в іншому банку/);

  // Кожен перелік має власну розгортку, і відкрита лишається відкритою після перемальовування.
  const more = page.locator('#sit-card-fop_own details.more');
  assert.equal(await more.count(), 2);
  await more.nth(1).locator('summary').click();
  await page.check('#sit-fop_clients');
  await page.waitForSelector('#sit-card-fop_clients');
  assert.deepEqual(await more.evaluateAll((items) => items.map((item) => item.open)), [false, true]);
  assert.deepEqual(problems, []);
  await context.close();
});
