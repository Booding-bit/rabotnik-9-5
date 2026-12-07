import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, openBrowser, newPage, textOf, seedCase, readyCase, analysedCase, fakeBank, keyHash } from './helpers.mjs';
import { CONFIG } from '../src/js/config.js';
import { SOURCES } from '../src/js/sources.js';
import { handlePay } from '../src/js/pay-server.js';
import { setField, addOp } from '../src/js/edit.js';

const KEY_LETTER = 'lyst-kluch-3Hd8Wq';
const KEY_PACKAGE = 'paket-kluch-7Q2fA9';
const KEY_EXTENDED = 'rozshyrenyi-kluch-X41mB8';

const PAID = {
  ...CONFIG,
  mode: 'paid',
  seller: { name: 'ФОП Продавець Тестовий', taxId: '1234567890', address: 'м. Київ' },
  contact: { email: 'hello@example.com', telegram: '' },
};

const LINKS = {
  letter: 'https://pay.example.test/lyst',
  package: 'https://pay.example.test/paket',
  extended: 'https://pay.example.test/rozshyrenyi',
  'letter-package': 'https://pay.example.test/lyst-paket',
  'letter-extended': 'https://pay.example.test/lyst-rozshyrenyi',
  'package-extended': 'https://pay.example.test/doplata',
};

const BY_LINK = {
  ...PAID,
  pay: { provider: 'link', links: LINKS },
  keyHashes: { letter: [keyHash(KEY_LETTER)], package: [keyHash(KEY_PACKAGE)], extended: [keyHash(KEY_EXTENDED)] },
};

const BY_BANK = { ...PAID, pay: { provider: 'mono' } };
// Межа частоти рахунків перевіряється окремо (tests/pay.test.js). Тут вона вимкнена: інакше прогін залежав би від власної швидкості.
const limiter = { allow: () => true };

// Сайт із власним доменом, відкритий за іншою адресою (як назва.pages.dev): серверна функція там в оплаті відмовляє.
const WITH_DOMAIN = { ...BY_BANK, domain: 'vidpovid.example' };
const wrongHost = () => new Response(JSON.stringify({ error: 'wrong_host' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });

let linkSite;
let bankSite;
let foreignSite;
let browser;

before(async () => {
  linkSite = await startSite({ config: BY_LINK });
  bankSite = await startSite({ config: BY_BANK, api: () => new Response('{}', { status: 503 }) });
  foreignSite = await startSite({ config: WITH_DOMAIN, api: wrongHost });
  browser = await openBrowser();
});

after(async () => {
  await browser.close();
  await linkSite.close();
  await bankSite.close();
  await foreignSite.close();
});

// Справа, у якій нема кого просити про підтвердження: зарплата від роботодавця.
function caseWithoutRequests() {
  let c = readyCase();
  c = setField(c, `ops.${c.ops[0].id}.situation`, 'salary');
  return setField(c, `ops.${c.ops[0].id}.docs.employer`, 'have');
}

// Справа підприємця, якому клієнт ще має надіслати підписаний акт: тут є запит до клієнта, але без бланка.
function caseWithClientRequest() {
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
  return setField(c, `ops.${added.id}.docs.fop_act`, 'will');
}

// Сторінка банку: людина «платить» і повертається на сайт за адресою, яку сайт назвав банку під час створення рахунку.
async function bankPage(page, bank, result) {
  await page.route('https://pay.example.test/**', async (route) => {
    const invoiceId = new URL(route.request().url()).pathname.slice(1);
    const invoice = bank.invoices.get(invoiceId);
    if (invoice) invoice.status = result;
    // Функція сайту бачить запит як https://site.example/…: шлях беремо з її адреси, а вузол — зі стенду.
    const back = invoice && invoice.redirectUrl ? new URL(invoice.redirectUrl).pathname : '/paket/';
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><title>Банк</title><a id="back" href="${bankSite.base}${back}">Повернутися на сайт</a>`,
    });
  });
}

function connectBank(bank) {
  bankSite.setApi((request) => handlePay(request, { env: { MONO_TOKEN: 'test-token' }, config: BY_BANK, fetch: bank.fetch, limiter, lookups: limiter }));
}

async function openPackage(page, base, query = '') {
  await seedCase(page, base, readyCase());
  await page.goto(`${base}/paket/${query}`);
  await page.waitForSelector('#todo');
}

// Чи стоїть перший елемент на сторінці раніше за другий.
function above(page, first, second) {
  return page.evaluate(([a, b]) => Boolean(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING), [first, second]);
}

// Чи видно елемент цілком без прокручування.
function inSight(page, selector) {
  return page.evaluate((name) => {
    const box = document.querySelector(name).getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  }, selector);
}

test('in the paid mode the package page asks for a payment and gives no documents', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base);

  assert.equal(await page.locator('#prelaunch-note').count(), 0);
  assert.match(await textOf(page, '#gate h2'), /^Документи відкриваються після оплати$/);
  assert.match(await textOf(page, '#gate'), /Почнете з дешевшого варіанта, і до дорожчого доплатите лише різницю в ціні\./);
  // Три варіанти від дешевшого до дорожчого, кожен зі своєю ціною й посиланням.
  assert.deepEqual(await page.locator('#gate .plan h3').allTextContents(), ['Лише лист', 'Пакет відповіді', 'Розширений пакет']);
  assert.deepEqual(await page.locator('#gate .plan__price').allTextContents(), ['100\u00a0грн', '349\u00a0грн', '690\u00a0грн']);
  assert.deepEqual(await page.locator('#plan-letter li').allTextContents(), ['Лист-пояснення у Word', 'Реєстр операцій: аркуш-додаток у файлі листа']);
  // У цій справі є переказ від матері, тож пакет справді дасть запит до платника.
  assert.deepEqual(await page.locator('#plan-package li').allTextContents(), ['Лист-пояснення у Word', 'Реєстр операцій: аркуш-додаток у файлі листа', 'Перелік документів під ваші операції', 'Запити й бланки підтверджень для платників']);
  assert.equal(await page.locator('#gate .plan__note').count(), 0);
  assert.equal(await textOf(page, '#pay-letter'), 'Оплатити 100 грн');
  assert.equal(await page.getAttribute('#pay-letter', 'href'), 'https://pay.example.test/lyst');
  assert.equal(await textOf(page, '#pay-package'), 'Оплатити 349 грн');
  assert.equal(await page.getAttribute('#pay-package', 'href'), 'https://pay.example.test/paket');
  assert.equal(await textOf(page, '#pay-extended'), 'Оплатити 690 грн');
  assert.equal(await page.getAttribute('#pay-extended', 'href'), 'https://pay.example.test/rozshyrenyi');
  assert.match(await textOf(page, '#todo'), /Обов’язкове заповнено\./);
  // Головним виділено пакет: сюди приходять за всіма документами.
  assert.deepEqual(await page.locator('#gate .plan--main').evaluateAll((cards) => cards.map((card) => card.id)), ['plan-package']);
  // Кому писати, якщо гроші списано, а документи не відкрилися.
  assert.equal(await textOf(page, '#gate #pay-help'), 'Оплатили, а документи не відкрилися? Напишіть нам: hello@example.com. Назвіть час і суму оплати; номер картки надсилати не потрібно.');
  assert.equal(await page.getAttribute('#pay-help a', 'href'), 'mailto:hello@example.com');
  // Згода на те, що послугу буде надано одразу: без неї закон дає 14 днів на відмову від договору.
  assert.equal(await textOf(page, '#gate #offer-note'), 'Оплачуючи, ви приймаєте умови публічної оферти й погоджуєтеся, що послуга надається одразу: документи відкриваються відразу після оплати. Після цього відмовитися від послуги й повернути кошти можна лише у випадках, названих в оферті. Сервіс не гарантує рішення банку: він допомагає оформити те, що відбулося насправді.');
  assert.equal(await page.getAttribute('#offer-note a', 'href'), '../oferta/');
  assert.equal(await page.locator('#code-box').count(), 0); // коди оплати є лише з оплатою через банк
  assert.equal(await page.locator('#letter-preview').count(), 0);
  assert.equal(await page.locator('#truth').count(), 0);
  assert.equal(await page.locator('#dl-letter').count(), 0);
  assert.equal(await page.locator('#payers').count(), 0);
  assert.equal(await page.locator('#upgrade').count(), 0);

  // Лист із розширеного пакета називає повну ціну й веде до оплати.
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#extra-gate');
  assert.match(await textOf(page, '#extra-gate'), /^Цей лист входить до розширеного пакета\s*Пакет коштує 690 грн\. Після оплати лист відкриється повністю, і його можна буде завантажити\. Перейти до оплати$/);
  assert.equal(await page.getAttribute('#to-gate', 'href'), '../paket/'); // без якоря: пропозиції доплати ця людина не побачить
  assert.deepEqual(problems, []);
  await context.close();
});

test('nobody is asked to pay for a case the service refuses', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = readyCase();
  c = setField(c, `ops.${c.ops[0].id}.note`, 'продаж USDT через P2P на Binance');
  await seedCase(page, linkSite.base, c);
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#todo');

  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('[id^="pay-"]').count(), 0);
  assert.match(await textOf(page, '#package-refused'), /^Сервіс не оформлює таку відповідь\s*У справі є операції або згадки, з якими сервіс не працює: криптовалюта чи P2P-обмін\. Для них потрібен юрист, який працює з банками\. Зауваження нижче показують, де саме згадка і що з нею зробити\. Оплату вимкнено, доки в справі є такі зауваження\.\s*Адвоката можна шукати в Єдиному реєстрі адвокатів України на сайті Національної асоціації адвокатів України\. У розширеному пошуку є область і юридичні практики, серед них «Банківське та фінансове право», а ще позначки «Pro bono» і «Надає БПД» \(безоплатну правничу допомогу\)\. Джерело: Національна асоціація адвокатів України\.\s*Право на безоплатну вторинну правничу допомогу мають визначені категорії громадян\. Чи належите ви до них і які документи потрібні, можна з’ясувати за номером системи безоплатної правничої допомоги 0 800 213 103 \(безкоштовно, у будні з 8:00 до 18:00\)\. Джерело: Судова влада України, 21\.08\.2026\.\s*Поки шукаєте юриста, письмово попросіть банк продовжити строк відповіді\. Наприклад: «Прошу продовжити строк відповіді на ваш запит: мені потрібен час, щоб отримати правову допомогу»\.$/);
  // Клопотання про продовження строку входить до розширеного пакета, а оплату для цієї справи вимкнено:
  // посилання на лист, якого не купити, тут немає. Листа про причину теж: банк у цій справі сам назвав, чого чекає.
  assert.deepEqual(await page.locator('#package-refused a').evaluateAll((links) => links.map((a) => a.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url]);
  // Коли тексту банку немає, безкоштовний лист про причину лишається, і порада каже, за якої умови він доречний.
  await seedCase(page, linkSite.base, setField(c, 'request.text', ''));
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#package-refused');
  assert.match(await textOf(page, '#package-refused'), /Поки шукаєте юриста, письмово попросіть банк продовжити строк відповіді\. Наприклад: «Прошу продовжити строк відповіді на ваш запит: мені потрібен час, щоб отримати правову допомогу»\. Якщо банк уже обмежив операції, але не написав, яких пояснень і документів чекає, спитайте про це: «Запит про причину обмеження», цей лист безкоштовний\.$/);
  assert.deepEqual(await page.locator('#package-refused a').evaluateAll((links) => links.map((a) => a.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url, '../lysty/#reason']);

  // Те саме з операцією виду, який сервіс не розбирає.
  await seedCase(page, linkSite.base, addOp(readyCase(), 'crypto').next);
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.match(await textOf(page, '#package-refused'), /Оплату вимкнено, доки в справі є такі зауваження\.\s*Адвоката можна шукати в Єдиному реєстрі адвокатів України [^.]+\. У розширеному пошуку [^.]+\. Джерело: Національна асоціація адвокатів України\.\s*Право на безоплатну вторинну правничу допомогу [^.]+\. Чи належите ви до них [^.]+\. Джерело: Судова влада України, 21\.08\.2026\.\s*Поки шукаєте юриста/);

  // Звичайна неповна справа оплату не ховає: заплатити можна й до того, як усе заповнено.
  await seedCase(page, linkSite.base, setField(readyCase(), 'profile.name', ''));
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.locator('#package-refused').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Перевірка правок 07.12.2026: банк питав про P2P-обмін, відповіді на це немає, а кнопки «Оплатити» були активні.
// Продавець криптовалюти платив і лише потім дізнавався, що без заперечення листа немає.
test('nobody is asked to pay while the question of the bank about cryptocurrency has no answer', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = readyCase();
  c = setField(c, 'request.text', 'Просимо пояснити надходження, які мають ознаки P2P-обміну віртуальних активів.');
  c = setField(c, `ops.${c.ops[0].id}.note`, 'Продаж токенів покупцям');
  await seedCase(page, linkSite.base, c);
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('[id^="pay-"]').count(), 0);
  assert.match(await textOf(page, '#package-unanswered'), /Оплату вимкнено, доки у відповіді немає речення про криптовалюту чи P2P-обмін/);

  // Чесній людині досить одного речення: оплата з'являється.
  c = setField(c, 'extraNote', 'Операції не пов’язані з криптовалютою чи P2P-обміном.');
  await seedCase(page, linkSite.base, c);
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#gate');
  assert.equal(await page.locator('#package-unanswered').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a locked letter of a case the service refuses says that the payment is off and does not send to pay', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = readyCase();
  c = setField(c, `ops.${c.ops[0].id}.note`, 'продаж USDT через P2P на Binance');
  await seedCase(page, linkSite.base, c);
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#extra-gate');

  // Знахідка перевірки: посилання «Перейти до оплати» вело на сторінку, де оплату вимкнено.
  assert.match(await textOf(page, '#extra-gate'), /^Цей лист входить до розширеного пакета\s*Оплату вимкнено, доки у справі є операції або згадки, з якими сервіс не працює: криптовалюта чи P2P-обмін\. Де саме згадка і що з нею зробити, показує перевірка на сторінці пакета\.$/);
  assert.equal(await page.locator('#to-gate').count(), 0);
  assert.equal(await page.getAttribute('#extra-gate a', 'href'), '../paket/');
  assert.equal(await page.locator('#dl-extra').count(), 0);

  // Власникові листа-пояснення доплату теж не пропонують.
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'letter' })));
  await page.reload();
  await page.waitForSelector('#extra-gate');
  assert.match(await textOf(page, '#extra-gate'), /Оплату вимкнено, доки у справі є операції або згадки/);
  assert.equal(await page.locator('#to-gate').count(), 0);

  // Безкоштовний лист відкритий і для такої справи.
  await page.check('#extra-pick-reason');
  assert.equal(await page.locator('#extra-gate').count(), 0);
  assert.equal(await page.locator('#dl-extra').count(), 1);

  // Знахідка другої повторної перевірки: про лист «Запит про причину обмеження» екран нагадував і тому, кому банк
  // сам назвав, чого чекає. Тепер нагадує лише тоді, коли такого переліку в тексті банку немає, і каже умову.
  await seedCase(page, linkSite.base, setField(c, 'request.text', ''));
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#extra-gate');
  assert.match(await textOf(page, '#extra-gate'), /показує перевірка на сторінці пакета\. Якщо банк обмежив операції й не написав, яких пояснень і документів чекає, безкоштовний лист «Запит про причину обмеження» зі списку вище можна скласти й зараз\.$/);

  // Щойно згадку прибрано, лист знову можна оплатити.
  await seedCase(page, linkSite.base, readyCase());
  await page.evaluate(() => window.localStorage.removeItem('vb.unlock.v1'));
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#to-gate');
  assert.equal(await page.getAttribute('#to-gate', 'href'), '../paket/');
  assert.deepEqual(problems, []);
  await context.close();
});

test('with the payment on, the marks of the additional letters name the price that is left to pay', async () => {
  const { context, page, problems } = await newPage(browser);
  const tag = (id) => textOf(page, `label:has(#extra-pick-${id}) .tag`);
  await seedCase(page, linkSite.base, readyCase());
  await page.goto(`${linkSite.base}/lysty/`);
  await page.waitForSelector('#extra-list');
  assert.equal(await tag('reason'), 'безкоштовно');
  assert.equal(await tag('extension'), 'розширений пакет, 690 грн');

  for (const [tier, text] of [['letter', 'розширений пакет, доплата 590 грн'], ['package', 'розширений пакет, доплата 341 грн'], ['extended', 'розширений пакет, оплачено']]) {
    await page.evaluate((value) => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: value })), tier);
    await page.reload();
    await page.waitForSelector('#extra-list');
    assert.equal(await tag('extension'), text, tier);
    assert.equal(await tag('reason'), 'безкоштовно');
  }

  // Розбір радить лист із тією самою позначкою: видно, що «вже зараз» не означає «безкоштовно».
  await page.evaluate(() => window.localStorage.removeItem('vb.unlock.v1'));
  const c = setField(readyCase(), 'request.received', '2026-11-25');
  await seedCase(page, linkSite.base, c);
  await page.goto(`${linkSite.base}/rozbir/`);
  await page.waitForSelector('#analysis-suggest');
  assert.equal(await textOf(page, '#analysis-suggest li'), 'Клопотання про продовження строку. Ви не встигаєте зібрати документи до строку, який назвав банк. розширений пакет, 690 грн');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a return link with the key of the package opens the package and takes the key out of the address', async () => {
  const { context, page, problems } = await newPage(browser);
  // Ключ стоїть після знака #: ця частина адреси на сервер не йде.
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await openPackage(page, linkSite.base, `#k=${KEY_PACKAGE}`);

  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.equal(page.url(), `${linkSite.base}/paket/`);
  assert.deepEqual(requests.filter((url) => url.includes(KEY_PACKAGE)), []);
  // Кнопка «Назад» теж не поверне адресу з ключем: запис в історії замінено.
  assert.equal(await page.evaluate(() => window.location.hash), '');
  // Після оплати за посиланням коду оплати немає; сервіс каже, що робити в іншому браузері.
  assert.equal(await page.locator('#pay-code').count(), 0);
  assert.equal(await textOf(page, '#paid-elsewhere'), 'Доступ діє в цьому браузері. Щоб відкрити оплачене в іншому, напишіть нам: hello@example.com.');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  await page.check('#truth');
  assert.equal(await page.isDisabled('#dl-letter'), false);

  await page.reload();
  await page.waitForSelector('#paid-note');
  assert.equal(await page.locator('#gate').count(), 0);

  // Ключ пакета не відкриває листи з розширеного пакета, а безкоштовний лист відкритий завжди.
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#extra-gate');
  assert.match(await textOf(page, '#extra-gate'), /^Цей лист входить до розширеного пакета\s*Пакет відповіді ви вже оплатили, тож доплата становить 341 грн\. Після оплати лист відкриється повністю, і його можна буде завантажити\. Перейти до доплати$/);
  assert.equal(await page.locator('#dl-extra').count(), 0);
  assert.equal(await page.locator('#extra-preview.paper--clip').count(), 1);
  // Із платного листа до оплати видно заголовок і перший абзац; саме прохання є лише в оплаченому листі.
  assert.match(await textOf(page, '#extra-preview'), /КЛОПОТАННЯ\s*про продовження строку надання документів\s*Банк надіслав мені запит/);
  assert.equal((await page.content()).includes('Прошу продовжити строк'), false);
  assert.match(await textOf(page, '#extra-clip-note'), /^Повний текст листа відкриється після оплати\.$/);
  await page.check('#extra-pick-reason');
  assert.equal(await page.locator('#extra-gate').count(), 0);
  assert.equal(await page.locator('#dl-extra').count(), 1);
  assert.equal(await page.locator('#extra-preview.paper--clip').count(), 0);

  assert.deepEqual(problems, []);
  await context.close();
});

test('the link in a letter of the extended package brings the owner of the package straight to the offer', async () => {
  const { context, page, problems } = await newPage(browser);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // без плавного прокручування кінцеве положення сторінки видно одразу
  await seedCase(page, linkSite.base, readyCase());
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package' })));
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#extra-gate');
  assert.equal(await page.getAttribute('#to-gate', 'href'), '../paket/#upgrade');

  await page.click('#to-gate');
  await page.waitForURL(`${linkSite.base}/paket/#upgrade`);
  await page.waitForSelector('#upgrade');
  await page.waitForLoadState('load');
  // Пропозиція стоїть під документами: сторінка сама прокручується до неї, шапка її не закриває, і фокус переходить на неї.
  const place = await page.evaluate(() => {
    const offer = document.querySelector('#upgrade');
    const box = offer.getBoundingClientRect();
    return {
      scrolled: window.scrollY > 0,
      belowHeader: box.top >= document.querySelector('.site-header').getBoundingClientRect().bottom,
      titleInWindow: offer.querySelector('h2').getBoundingClientRect().bottom <= window.innerHeight,
      focused: document.activeElement === offer,
      name: offer.getAttribute('aria-labelledby') && document.getElementById(offer.getAttribute('aria-labelledby')).textContent,
    };
  });
  assert.deepEqual(place, { scrolled: true, belowHeader: true, titleInWindow: true, focused: true, name: 'Розширений пакет: доплата 341\u00a0грн' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('the offer of the extended package is shown even while the case is not complete', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, linkSite.base, analysedCase()); // після розбору: ще немає ні імені, ні банку, ні операцій
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package' })));
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#todo');

  assert.equal(await page.locator('#package-blocked').count(), 1);
  assert.equal(await page.locator('#doc-letter').count(), 0);
  assert.equal(await textOf(page, '#upgrade #pay-extended'), 'Доплатити 341 грн');
  assert.equal(await page.evaluate(() => document.querySelector('#upgrade').nextElementSibling.id), 'wipe-box');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the owner of the package is offered the extended package for the difference in price', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, `?k=${KEY_PACKAGE}`);
  await page.waitForSelector('#paid-note');

  assert.match(await textOf(page, '#upgrade h2'), /^Розширений пакет: доплата 341 грн$/);
  assert.match(await textOf(page, '#upgrade'), /Пакет відповіді ви вже оплатили, тому платите лише різницю в ціні\./);
  for (const title of ['Клопотання про продовження строку', 'Відповідь на повторний запит', 'Скарга керівництву банку', 'Заява про перерахування залишку коштів']) {
    assert.ok((await textOf(page, '#upgrade')).includes(title), `the offer does not name the letter ${title}`);
  }
  assert.equal(await textOf(page, '#upgrade #pay-extended'), 'Доплатити 341 грн');
  assert.equal(await page.getAttribute('#pay-extended', 'href'), 'https://pay.example.test/doplata');
  assert.equal(await page.locator('#pay-package').count(), 0);
  assert.equal(await page.locator('#pay-letter').count(), 0);
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('#doc-checklist').count(), 1);
  // Спершу оплачені документи, пропозиція нижче: одразу після картки з додатковими листами.
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.equal(await page.evaluate(() => document.querySelector('#paid-note').nextElementSibling.id), 'package-deadline');
  assert.equal(await page.evaluate(() => document.querySelector('#upgrade').previousElementSibling.contains(document.querySelector('#to-letters'))), true);
  assert.equal(await page.evaluate(() => document.querySelector('#upgrade').nextElementSibling.id), 'wipe-box');

  // Після доплати людина повертається за посиланням із ключем розширеного пакета.
  await page.goto(`${linkSite.base}/paket/?k=${KEY_EXTENDED}`);
  await page.waitForFunction(() => document.querySelector('#paid-note') && document.querySelector('#paid-note').textContent.startsWith('Розширений пакет оплачено.'));
  assert.equal(page.url(), `${linkSite.base}/paket/`);
  assert.equal(await page.locator('#upgrade').count(), 0);
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#dl-extra');
  assert.equal(await page.locator('#extra-gate').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('in the offer of the extended package a key typed by hand works, and the key of the plain package is explained', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, `?k=${KEY_PACKAGE}`);
  await page.waitForSelector('#upgrade');

  await page.click('#upgrade #key-box summary');
  await page.fill('#key-input', KEY_PACKAGE);
  await page.click('#key-apply');
  await page.waitForSelector('#pay-status');
  assert.equal(await textOf(page, '#pay-status'), 'Цей ключ нічого нового не відкриває: пакет відповіді у вас уже відкрито. Для дорожчого варіанта потрібен ключ, який ви отримали після доплати.');
  // Відповідь про ключ стоїть поруч із полем, у яке його вставили.
  assert.equal(await page.locator('#upgrade #key-box #pay-status').count(), 1);
  assert.equal(await page.locator('#upgrade').count(), 1);

  await page.fill('#key-input', 'chuzhyi-kluch');
  await page.click('#key-apply');
  await page.waitForFunction(() => document.querySelector('#pay-status').textContent.startsWith('Ключ не підійшов.'));
  assert.equal(await page.locator('#upgrade').count(), 1);
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);

  // Ключ дешевшого варіанта теж нічого не змінює й не знижує оплачене.
  await page.fill('#key-input', KEY_LETTER);
  await page.click('#key-apply');
  await page.waitForFunction(() => document.querySelector('#pay-status').textContent.startsWith('Цей ключ нічого нового'));
  assert.equal(await textOf(page, '#pay-status'), 'Цей ключ нічого нового не відкриває: пакет відповіді у вас уже відкрито. Для дорожчого варіанта потрібен ключ, який ви отримали після доплати.');
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), '{"tier":"package"}');

  await page.fill('#key-input', KEY_EXTENDED);
  await page.click('#key-apply');
  await page.waitForFunction(() => document.querySelector('#paid-note').textContent.startsWith('Розширений пакет оплачено.'));
  assert.equal(await page.locator('#upgrade').count(), 0);
  assert.equal(await page.locator('#pay-status').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the key of the extended package opens the additional letters as well', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, `?k=${KEY_EXTENDED}`);

  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Розширений пакет оплачено\./);
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#dl-extra');
  assert.equal(await page.locator('#extra-gate').count(), 0);
  await page.check('#extra-truth');
  assert.equal(await page.isDisabled('#dl-extra'), false);
  assert.equal(await page.locator('#extra-free-note').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Сторінка пакета вже відкрита, і людина вставляє в цю саму вкладку адресу повернення з ключем:
// браузер сторінку не перезавантажує, тож ключ має спрацювати й без цього.
test('a return address with a key works in a tab where the package page is already open', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base);
  await page.waitForSelector('#gate');

  await page.evaluate((key) => { window.location.hash = `#k=${key}`; }, KEY_PACKAGE);
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.equal(page.url(), `${linkSite.base}/paket/`);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a wrong key opens nothing, and a key typed by hand works', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, '?k=chuzhyi-kluch');

  await page.waitForSelector('#pay-status');
  assert.equal(await textOf(page, '#pay-status'), 'Ключ не підійшов. Перевірте, чи скопійовано його повністю.');
  // Ключ прийшов з адреси: про нього сказано над варіантами оплати, на першому екрані.
  assert.equal(await above(page, '#pay-status', '#gate'), true);
  assert.equal(page.url(), `${linkSite.base}/paket/`);
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.locator('#letter-preview').count(), 0);

  await page.click('#key-box summary');
  await page.fill('#key-input', 'shche-odyn-chuzhyi');
  await page.click('#key-apply');
  await page.waitForSelector('#key-box #pay-status');
  await page.waitForFunction(() => document.querySelector('#key-box').open);
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.inputValue('#key-input'), 'shche-odyn-chuzhyi');

  // Ключ підходить, як би його не набрали: малими літерами, з пробілами замість дефісів.
  await page.fill('#key-input', ' paket kluch 7q2fa9 ');
  await page.click('#key-apply');
  await page.waitForSelector('#paid-note');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('#pay-status').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('while the package is locked the builder shows a part of the letter and names the price', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, linkSite.base, readyCase());
  await page.goto(`${linkSite.base}/servis/#lyst`);
  await page.waitForSelector('#letter-preview');

  assert.equal(await page.locator('#letter-preview.paper--clip').count(), 1);
  // До оплати на сторінці є лише початок листа. Решти немає й у коді сторінки: стилями її не дістати.
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.match(await textOf(page, '#letter-preview'), /надаю пояснення щодо операцій за моїм рахунком/);
  const hidden = ['Суть операції: допомога на ремонт квартири', 'Пояснення щодо операцій', 'Додатки'];
  const html = await page.content();
  for (const text of hidden) assert.equal(html.includes(text), false, text);
  assert.equal(await textOf(page, '#to-package'), 'Отримати пакет відповіді за 349 грн');
  assert.equal(await textOf(page, '#to-letter'), 'Лише лист за 100 грн');
  assert.equal(await page.getAttribute('#to-letter', 'href'), '../paket/lyst/');
  assert.match(await textOf(page, '#clip-note'), /^Повний текст листа відкриється після оплати\.$/);

  // Хто оплатив лише лист, бачить його повністю й переходить до листа, а не до пакета.
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'letter' })));
  await page.reload();
  await page.waitForSelector('#letter-preview');
  assert.equal(await page.locator('#letter-preview.paper--clip').count(), 0);
  assert.equal(await page.locator('#clip-note').count(), 0);
  assert.match(await textOf(page, '#letter-preview'), /Суть операції: допомога на ремонт квартири\./);
  assert.equal(await textOf(page, '#to-package'), 'Перейти до листа');
  assert.equal(await page.locator('#to-letter').count(), 0);
  assert.match(await textOf(page, '#package-pitch'), /^Лист-пояснення ви вже оплатили\. Перелік документів і запити до платників є в пакеті відповіді: до нього можна доплатити різницю в ціні\.$/);

  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package' })));
  await page.reload();
  await page.waitForSelector('#letter-preview');
  assert.equal(await page.locator('#letter-preview.paper--clip').count(), 0);
  assert.equal(await textOf(page, '#to-package'), 'Перейти до пакета');
  assert.equal(await page.locator('#to-letter').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('with the payment on, the address of the letter alone works as the package page does', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, linkSite.base, readyCase());
  await page.goto(`${linkSite.base}/paket/lyst/`);
  await page.waitForSelector('#gate');
  // Хто ще не платив, обирає з усіх трьох варіантів. Виділено лист: людина прийшла саме по нього.
  assert.equal(await page.locator('#gate .plan').count(), 3);
  assert.deepEqual(await page.locator('#gate .plan--main').evaluateAll((cards) => cards.map((card) => card.id)), ['plan-letter']);
  assert.equal(await page.locator('#pay-letter.btn--ghost').count(), 0);
  assert.equal(await page.locator('#pay-package.btn--ghost').count(), 1);
  assert.equal(await page.locator('#doc-letter').count(), 0);

  // Власник пакета бачить за цією адресою весь оплачений пакет, а не лише лист.
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package' })));
  await page.reload();
  await page.waitForSelector('#doc-checklist');
  assert.equal(await page.locator('#payers').count(), 1);
  assert.equal(await page.locator('#whole-package').count(), 0);
  assert.equal(await page.locator('#prelaunch-note').count(), 0);
  assert.equal(await textOf(page, '#paid-title'), 'Пакет оплачено. Документи нижче можна завантажувати скільки завгодно разів із цього браузера.');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a payment through the bank opens the package after the return', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackage(page, bankSite.base);

  assert.equal(await page.locator('#key-box').count(), 0);
  assert.equal(await textOf(page, '#pay-package'), 'Оплатити 349 грн');
  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 34900);

  // Рахунок несе номер замовлення цього сайту й один рядок кошика.
  assert.match(bank.invoices.get('inv1').reference, /^vb-package-[a-z0-9]{12}$/);
  assert.deepEqual(bank.invoices.get('inv1').basket, [{ name: 'Сервіс «Відповідь банку»: пакет відповіді', qty: 1, sum: 34900, total: 34900, unit: 'послуга', code: 'package' }]);

  await page.click('#back');
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.equal(await page.locator('#gate').count(), 0);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});

test('after a payment through the bank the person gets a payment code and can copy it', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: bankSite.base });
  await bankPage(page, bank, 'success');
  await openPackage(page, bankSite.base);
  // До оплати: контакт для того, хто заплатив і нічого не отримав, і рядок «Маю код оплати» замість ключа.
  assert.equal(await textOf(page, '#gate #pay-help'), 'Оплатили, а документи не відкрилися? Напишіть нам: hello@example.com. Назвіть час і суму оплати; номер картки надсилати не потрібно.');
  assert.equal(await textOf(page, '#gate #code-box summary'), 'Маю код оплати');
  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForSelector('#paid-note');

  assert.equal(await textOf(page, '#paid-title'), 'Пакет оплачено. Документи нижче можна завантажувати скільки завгодно разів із цього браузера.');
  assert.equal(await textOf(page, '#pay-code'), 'inv1');
  assert.equal(await textOf(page, '#paid-code-hint'), 'Збережіть код: протягом 30 днів від оплати за ним можна відкрити куплене в іншому браузері або після очищення даних. Для цього на сторінці пакета є рядок «Маю код оплати».');
  assert.equal(await page.locator('#paid-elsewhere').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), '{"tier":"package","code":"inv1"}');
  await page.evaluate(() => navigator.clipboard.writeText('порожньо'));
  await page.click('#copy-code');
  await page.waitForSelector('#toast');
  assert.equal(await textOf(page, '#toast'), 'Код скопійовано.');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'inv1');
  // Код лишається на місці й після перезавантаження.
  await page.reload();
  await page.waitForSelector('#paid-note');
  assert.equal(await textOf(page, '#pay-code'), 'inv1');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a payment code opens the purchase in a fresh browser', async () => {
  const bank = fakeBank();
  connectBank(bank);
  bank.paid('p2_Abc-123', 'package', 34900);
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, bankSite.base);
  assert.equal(await page.locator('#key-box').count(), 0);
  await page.click('#code-box summary');

  await page.fill('#code-input', 'nema-takoho');
  await page.click('#code-apply');
  await page.waitForFunction(() => document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.startsWith('Оплати з таким кодом'));
  assert.equal(await textOf(page, '#pay-status'), 'Оплати з таким кодом не знайдено. Перевірте, чи код скопійовано повністю.');
  // Відповідь стоїть там, де людина вводила код, а не десь на сторінці.
  assert.equal(await page.locator('#code-box #pay-status').count(), 1);
  assert.equal(await page.locator('#gate').count(), 1);
  // Набране лишається в полі, і блок не згортається: код можна виправити.
  assert.equal(await page.inputValue('#code-input'), 'nema-takoho');
  assert.equal(await page.evaluate(() => document.querySelector('#code-box').open), true);

  await page.fill('#code-input', '  p2_Abc-123 ');
  await page.click('#code-apply');
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.equal(await textOf(page, '#pay-code'), 'p2_Abc-123');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('#pay-status').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), '{"tier":"package","code":"p2_Abc-123"}');
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a payment code that is too old, returned, not paid yet or foreign opens nothing and says why', async () => {
  const bank = fakeBank();
  connectBank(bank);
  bank.paid('old1', 'package', 34900, { modifiedDate: '2026-01-10T10:00:00Z' });
  bank.paid('ret1', 'package', 34900, { finalAmount: 0 });
  bank.paid('other1', 'package', 34900, { reference: 'inshyi-mahazyn-77' });
  bank.invoices.set('wait1', { status: 'processing', amount: 34900, reference: 'vb-package-k3j9x0q2ab1c' });
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, bankSite.base);
  await page.click('#code-box summary');
  const tryCode = async (code, start) => {
    await page.fill('#code-input', code);
    await page.click('#code-apply');
    await page.waitForFunction((head) => document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.startsWith(head), start);
    return textOf(page, '#pay-status');
  };
  assert.equal(await tryCode('old1', 'Цей код'), 'Цей код уже не діє: код оплати відкриває куплене протягом 30 днів від оплати. Якщо документи ще потрібні, напишіть нам.');
  assert.equal(await tryCode('ret1', 'Кошти'), 'Кошти за цією оплатою повернуто, тому код більше нічого не відкриває.');
  assert.equal(await tryCode('wait1', 'Банк'), 'Банк ще обробляє цю оплату. Спробуйте ще раз за хвилину.');
  assert.equal(await tryCode('other1', 'Оплати'), 'Оплати з таким кодом не знайдено. Перевірте, чи код скопійовано повністю.');
  assert.equal(await tryCode('два слова', 'Оплати'), 'Оплати з таким кодом не знайдено. Перевірте, чи код скопійовано повністю.');
  assert.deepEqual(bank.asked, ['old1', 'ret1', 'wait1', 'other1']); // те, що не схоже на код, до банку не доходить
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), null);
  assert.deepEqual(problems, []);

  // Сервер оплати не відповідає: сервіс не каже «коду немає», а просить спробувати пізніше.
  bankSite.setApi(() => new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }));
  assert.equal(await tryCode('old1', 'Не вдалося'), 'Не вдалося перевірити код. Перевірте інтернет і спробуйте ще раз за кілька хвилин.');
  assert.deepEqual(problems.filter((line) => !line.includes('503')), []);
  await context.close();
});

test('the difference is not taken while the first payment cannot be proved, and the payment code fixes that', async () => {
  const bank = fakeBank();
  connectBank(bank);
  bank.paid('base7', 'package', 34900);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  // Пакет відкрито, але коду оплати в браузері немає (наприклад, запис лишився від попередньої версії сайту).
  await seedCase(page, bankSite.base, readyCase());
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package' })));
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#upgrade');
  assert.equal(await page.locator('#pay-code').count(), 0);
  assert.equal(await textOf(page, '#upgrade #pay-help'), 'Оплатили, а документи не відкрилися? Напишіть нам: hello@example.com. Назвіть час і суму оплати; номер картки надсилати не потрібно.');

  await page.click('#pay-extended');
  await page.waitForFunction(() => document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.startsWith('Не вдалося підтвердити'));
  assert.equal(await textOf(page, '#pay-status'), 'Не вдалося підтвердити вашу першу оплату, тому доплату не прийнято. Відкрийте рядок «Маю код оплати» нижче, введіть код першої оплати й натисніть «Доплатити» ще раз. Якщо коду немає, напишіть нам.');
  assert.equal(await page.locator('#upgrade #pay-status').count(), 1);
  assert.equal(page.url(), `${bankSite.base}/paket/`);
  assert.equal(bank.invoices.size, 1); // рахунок на доплату не створено
  assert.equal(await page.isDisabled('#pay-extended'), false);

  // Поле для коду вже розкрито: шукати його не треба.
  assert.equal(await page.evaluate(() => document.querySelector('#upgrade #code-box').open), true);
  await page.fill('#code-input', 'base7');
  await page.click('#code-apply');
  await page.waitForFunction(() => document.querySelector('#pay-code') && document.querySelector('#pay-code').textContent === 'base7');
  assert.equal(await page.locator('#pay-status').count(), 0);
  // Той самий код удруге нічого не міняє, і сервіс це пояснює.
  await page.click('#upgrade #code-box summary');
  await page.fill('#code-input', 'base7');
  await page.click('#code-apply');
  // Проміжне «Перевіряємо код…» стоїть там само, тому чекаємо на саму відповідь.
  await page.waitForFunction(() => document.querySelector('#code-box #pay-status') && document.querySelector('#pay-status').textContent.startsWith('Цей код нічого'));
  assert.equal(await textOf(page, '#pay-status'), 'Цей код нічого нового не відкриває: пакет відповіді у вас уже відкрито.');

  await page.click('#pay-extended');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 34100);
  await page.click('#back');
  await page.waitForFunction(() => document.querySelector('#paid-note') && document.querySelector('#paid-note').textContent.startsWith('Розширений пакет оплачено.'));
  assert.equal(await textOf(page, '#pay-code'), 'inv1');
  // Єдина помилка в консолі — відмова 409, якою сервер відповів на доплату без коду.
  assert.deepEqual(problems.filter((line) => !line.includes('409')), []);
  await context.close();
});

test('the extended package is paid at its own price', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackage(page, bankSite.base);

  await page.click('#pay-extended');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 69000);
  await page.click('#back');
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Розширений пакет оплачено\./);
  assert.deepEqual(problems, []);
  await context.close();
});

// Власник дешевшого варіанта: у банку є його оплачений рахунок, а в браузері лежить код цієї оплати.
const KOPECKS = { letter: 10000, package: 34900, extended: 69000 };

async function openPackageOfOwner(page, bank, tier = 'package') {
  bank.paid('base1', tier, KOPECKS[tier]);
  await seedCase(page, bankSite.base, readyCase());
  await page.evaluate((owned) => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: owned, code: 'base1' })), tier);
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#upgrade');
}

test('through the bank the owner of the package pays only the difference and gets the extended package', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackageOfOwner(page, bank);

  assert.equal(await textOf(page, '#upgrade #pay-extended'), 'Доплатити 341 грн');
  assert.equal(await page.locator('#upgrade #key-box').count(), 0);
  await page.click('#pay-extended');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 34100);
  // Перш ніж виставити рахунок на різницю, сервер перевірив у банку першу оплату.
  assert.deepEqual(bank.asked, ['base1']);
  assert.match(bank.invoices.get('inv1').reference, /^vb-package-extended-[a-z0-9]{12}$/);

  await page.click('#back');
  await page.waitForFunction(() => document.querySelector('#paid-note') && document.querySelector('#paid-note').textContent.startsWith('Розширений пакет оплачено.'));
  // Кодом оплати стає номер доплати: саме він відкриває розширений пакет.
  assert.equal(await textOf(page, '#pay-code'), 'inv1');
  assert.equal(await page.locator('#upgrade').count(), 0);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  await page.goto(`${bankSite.base}/lysty/#extension`);
  await page.waitForSelector('#dl-extra');
  assert.equal(await page.locator('#extra-gate').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a failed payment of the difference leaves the package as it was', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'failure');
  await openPackageOfOwner(page, bank);

  await page.click('#pay-extended');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForSelector('#pay-status');
  await page.waitForFunction(() => document.querySelector('#pay-status').textContent.includes('не пройшла'));
  assert.equal(await textOf(page, '#pay-status'), 'Банк повідомив, що оплата не пройшла. Спробуйте ще раз.');
  // Про невдалу доплату сказано на початку сторінки: блок доплати стоїть під документами, і там цього не побачили б.
  assert.equal(await above(page, '#pay-status', '#paid-note'), true);
  assert.equal(await inSight(page, '#pay-status'), true);
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.equal(await page.isDisabled('#pay-extended'), false);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a payment that the bank is still processing can be checked again', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'processing');
  await openPackage(page, bankSite.base);

  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForSelector('#pay-check');
  assert.match(await textOf(page, '#pay-status'), /^Банк ще обробляє оплату\./);
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.locator('#letter-preview').count(), 0);
  // Повідомлення стоїть над варіантами оплати. Доки банк обробляє цю оплату, нового рахунку не створити:
  // інакше людина могла б заплатити двічі.
  assert.equal(await above(page, '#pay-status', '#gate'), true);
  for (const id of ['#pay-letter', '#pay-package', '#pay-extended']) assert.equal(await page.isDisabled(id), true, id);
  assert.equal(await page.locator('#pay-continue').count(), 0);

  bank.invoices.get('inv1').status = 'success';
  await page.click('#pay-check');
  await page.waitForSelector('#paid-note');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Людина пішла до банку, не заплатила й повернулася. Рахунок лишається дійсним: сайт каже про це на першому екрані,
// веде назад до того самого рахунку й не створює другого. Інакше оплата першого рахунку загубилася б.
test('a person who left the bank without paying is told so at once and is led back to the same invoice', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser, { viewport: { width: 375, height: 740 } });
  await bankPage(page, bank, 'created');
  await openPackage(page, bankSite.base);

  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForSelector('#pay-continue');
  assert.equal(await textOf(page, '#pay-status p'), 'Оплату не завершено: банк ще не отримав грошей за цим рахунком. Якщо ви щойно заплатили, зачекайте хвилину й натисніть «Перевірити оплату».');
  assert.equal(await page.getAttribute('#pay-continue', 'href'), 'https://pay.example.test/inv1');
  assert.equal(await textOf(page, '#pay-continue'), 'Повернутися до оплати');
  assert.equal(await page.locator('#pay-check').count(), 1);
  // Повідомлення видно без прокручування: воно стоїть над варіантами оплати.
  assert.equal(await above(page, '#pay-status', '#gate'), true);
  assert.equal(await inSight(page, '#pay-status'), true);
  for (const id of ['#pay-letter', '#pay-package', '#pay-extended']) assert.equal(await page.isDisabled(id), false, id);

  // Та сама кнопка веде до того самого рахунку: другого сайт не створює.
  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.size, 1);
  await page.click('#back');
  await page.waitForSelector('#pay-continue');

  // Рахунок тим часом оплачено (наприклад, в іншій вкладці): кнопка оплати до банку вже не веде, а відкриває куплене.
  bank.invoices.get('inv1').status = 'success';
  await page.click('#pay-package');
  await page.waitForSelector('#paid-note');
  assert.equal(page.url(), `${bankSite.base}/paket/`);
  assert.equal(await textOf(page, '#pay-code'), 'inv1');
  assert.equal(bank.invoices.size, 1);
  assert.equal(await page.locator('#pay-status').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});

// Чекає, доки сторінка спитає банк про запам'ятані рахунки й покаже відповідь: повідомлення «перевіряємо» зникає.
async function checked(page, bank, askedBefore) {
  const until = Date.now() + 10000;
  while (bank.asked.length <= askedBefore && Date.now() < until) await new Promise((done) => { setTimeout(done, 20); });
  assert.ok(bank.asked.length > askedBefore, 'the page asked the bank about the remembered invoices');
  await page.waitForSelector('#pay-status', { state: 'detached' });
}

// Людина почала платити за пакет, передумала й купила лист. Рахунок на повну ціну пакета їй більше не пропонують:
// доплата до пакета коштує менше, а за тим рахунком вона заплатила б за лист двічі.
// Коли він згорить, про невдалу оплату сайт не каже: куплене відкрито, а той рахунок уже нікому не потрібен.
test('an invoice for the whole package that was left unpaid is not offered again once the letter is bought', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'created');
  await openPackage(page, bankSite.base);

  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 34900);
  await page.click('#back');
  await page.waitForSelector('#pay-continue');

  await page.unroute('https://pay.example.test/**');
  await bankPage(page, bank, 'success');
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/inv2');
  assert.equal(bank.invoices.get('inv2').amount, 10000);
  await page.click('#back');
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Лист-пояснення оплачено\./);

  // Наступний візит: до старого рахунку сайт не кличе, а пропонує лише доплату.
  let asked = bank.asked.length;
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#paid-note');
  await checked(page, bank, asked);
  assert.equal(await page.locator('#pay-continue').count(), 0);
  assert.equal(await textOf(page, '#upgrade #pay-package'), 'Доплатити 249 грн');
  // Сам рахунок браузер ще пам'ятає: його могли оплатити з відкритої вкладки банку, і тоді пакет має відкритися.
  assert.match(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), /"inv1"/);

  // Старий рахунок згорів: над оплаченим листом немає слів про невдалу оплату, і браузер про рахунок забув.
  bank.invoices.get('inv1').status = 'expired';
  asked = bank.asked.length;
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#paid-note');
  await checked(page, bank, asked);
  assert.match(await textOf(page, '#paid-note'), /^Лист-пояснення оплачено\./);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: на відмову через частоту запитів (правило Cloudflare віддає сторінку HTML з кодом 429)
// сайт після повернення з банку казав «Банк ще обробляє оплату…», а на код оплати «Перевірте інтернет…».
// Людині ж треба лише зачекати хвилину.
test('a refusal for too many requests is named as such after the way back from the bank and for a payment code', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackage(page, bankSite.base);

  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  // Доки людина була в банку, правило частоти почало відмовляти.
  bankSite.setApi(() => new Response('<!doctype html><title>Too many requests</title>', { status: 429, headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '60' } }));
  await page.click('#back');
  await page.waitForSelector('#pay-check');
  assert.match(await textOf(page, '#pay-status'), /^Забагато запитів за хвилину\. Зачекайте хвилину й натисніть «Перевірити оплату»\./);
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.locator('#pay-continue').count(), 0);
  // Про рахунок ще нічого не відомо, тож сайт його пам'ятає.
  assert.match(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), /"invoiceId":"inv1"/);

  // Код оплати: те саме пояснення, а не порада перевірити інтернет.
  await page.click('#code-box summary');
  await page.fill('#code-input', 'inv1');
  await page.click('#code-apply');
  await page.waitForFunction(() => document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.includes('спробуйте ще раз'));
  assert.equal(await textOf(page, '#pay-status'), 'Забагато запитів за хвилину. Зачекайте хвилину й спробуйте ще раз. Так буває, коли сервер оплати перевантажений: з вашою оплатою все гаразд, гроші й код оплати нікуди не зникли.');
  assert.equal(await page.locator('#code-box #pay-status').count(), 1);
  assert.equal(await page.inputValue('#code-input'), 'inv1');

  // За хвилину відмови немає: оплачене відкривається.
  connectBank(bank);
  await page.click('#code-apply');
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Пакет оплачено\./);
  assert.deepEqual(problems.filter((line) => !line.includes('429')), []);
  await context.close();
});

// Знахідка другої повторної перевірки: оплата відповідає лише на власному домені, бо правило Cloudflare про частоту
// запитів діє тільки там. Хто відкрив сайт за іншою адресою, має прочитати саме це, а не «сервер не відповів».
test('at an address that is not the own domain the site says where payments work', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, foreignSite.base);

  await page.click('#pay-package');
  await page.waitForFunction(() => document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.startsWith('Оплата працює'));
  assert.equal(await textOf(page, '#pay-status'), 'Оплата працює лише за основною адресою сайту: vidpovid.example. Відкрийте сайт за цією адресою й заплатіть там. Відповідь, заповнену тут, браузер зберігає окремо для цієї адреси, тож там її доведеться заповнити ще раз.');
  assert.equal(await page.locator('#plan-package #pay-status').count(), 1);
  // Перевіряти тут нічого: кнопки «Перевірити оплату» немає, а рахунку сайт не запам'ятав.
  assert.equal(await page.locator('#pay-check').count(), 0);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);

  // Код оплати: теж не «код не підійшов» і не «перевірте інтернет».
  await page.click('#code-box summary');
  await page.fill('#code-input', 'inv1');
  await page.click('#code-apply');
  await page.waitForFunction(() => document.querySelector('#code-box #pay-status') && document.querySelector('#code-box #pay-status').textContent.startsWith('Код оплати'));
  assert.equal(await textOf(page, '#pay-status'), 'Код оплати перевіряється лише за основною адресою сайту: vidpovid.example. Відкрийте сайт за цією адресою й введіть код там.');
  assert.deepEqual(problems.filter((line) => !line.includes('403')), []);
  await context.close();
});

// Відмова стоїть під натиснутою кнопкою, а не під усіма варіантами: на телефоні до того місця було б кілька екранів.
test('on a phone a refusal of the payment server stands right under the pressed button', async () => {
  bankSite.setApi(() => new Response(JSON.stringify({ error: 'too_many' }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '60' } }));
  const { context, page, problems } = await newPage(browser, { viewport: { width: 375, height: 740 } });
  await openPackage(page, bankSite.base);

  await page.click('#pay-letter');
  await page.waitForFunction(() => document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.startsWith('Забагато'));
  assert.equal(await textOf(page, '#pay-status'), 'Забагато спроб оплати за хвилину. Зачекайте хвилину й спробуйте ще раз.');
  assert.equal(await page.locator('#plan-letter #pay-status').count(), 1);
  await page.waitForFunction(() => {
    const box = document.querySelector('#pay-status').getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pay-status');
  assert.equal(page.url(), `${bankSite.base}/paket/`);
  assert.equal(await page.isDisabled('#pay-letter'), false);
  // Єдина помилка в консолі — відмова 429, яку ми самі й підставили.
  assert.deepEqual(problems.filter((line) => !line.includes('429')), []);
  await context.close();
});

test('a failed payment says so and lets the person pay again', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'failure');
  await openPackage(page, bankSite.base);

  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForSelector('#pay-status');
  await page.waitForFunction(() => document.querySelector('#pay-status').textContent.includes('не пройшла'));
  assert.equal(await textOf(page, '#pay-status'), 'Банк повідомив, що оплата не пройшла. Спробуйте ще раз.');
  assert.equal(await page.locator('#gate').count(), 1);
  assert.equal(await page.isDisabled('#pay-package'), false);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});

test('when the payment server is down the person is asked to try later', async () => {
  bankSite.setApi(() => new Response(JSON.stringify({ error: 'bank_error' }), { status: 502, headers: { 'content-type': 'application/json' } }));
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, bankSite.base);

  await page.click('#pay-package');
  await page.waitForSelector('#pay-status');
  await page.waitForFunction(() => document.querySelector('#pay-status').textContent.includes('Сервер оплати'));
  assert.equal(await textOf(page, '#pay-status'), 'Сервер оплати не відповів як слід. Спробуйте ще раз за кілька хвилин.');
  assert.equal(page.url(), `${bankSite.base}/paket/`);
  assert.equal(await page.isDisabled('#pay-package'), false);
  // Єдина помилка в консолі — відповідь 502 від сервера оплати, яку ми самі й підставили.
  assert.deepEqual(problems.filter((line) => !line.includes('502')), []);
  await context.close();
});

// ---------- Варіант «лише лист» ----------

test('a return link with the key of the letter opens the letter alone and offers both packages for the difference', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, `?k=${KEY_LETTER}`);

  await page.waitForSelector('#paid-note');
  assert.equal(await textOf(page, '#paid-title'), 'Лист-пояснення оплачено. Його можна завантажувати скільки завгодно разів із цього браузера.');
  assert.equal(page.url(), `${linkSite.base}/paket/`);
  assert.equal(await page.locator('#gate').count(), 0);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  // Решта пакета лишається закритою: ні переліку документів, ні запитів до платників.
  assert.equal(await page.locator('#doc-checklist').count(), 0);
  assert.equal(await page.locator('#payers').count(), 0);
  assert.equal(await page.locator('#how-to-send').count(), 1);

  assert.equal(await textOf(page, '#upgrade h2'), 'Пакет із доплатою: від 249 грн');
  assert.match(await textOf(page, '#upgrade'), /Лист-пояснення ви вже оплатили, тому за будь-який пакет платите лише різницю в ціні\./);
  assert.deepEqual(await page.locator('#upgrade .plan h3').allTextContents(), ['Пакет відповіді', 'Розширений пакет']);
  assert.deepEqual(await page.locator('#upgrade .plan__price').allTextContents(), ['249\u00a0грн', '590\u00a0грн']);
  assert.deepEqual(await page.locator('#offer-package li').allTextContents(), ['Перелік документів під ваші операції', 'Запити й бланки підтверджень для платників']);
  assert.equal(await textOf(page, '#pay-package'), 'Доплатити 249 грн');
  assert.equal(await page.getAttribute('#pay-package', 'href'), 'https://pay.example.test/lyst-paket');
  assert.equal(await textOf(page, '#pay-extended'), 'Доплатити 590 грн');
  assert.equal(await page.getAttribute('#pay-extended', 'href'), 'https://pay.example.test/lyst-rozshyrenyi');
  assert.equal(await page.locator('#pay-letter').count(), 0);
  // Пропозиція стоїть під оплаченим листом, а не над ним.
  assert.equal(await page.evaluate(() => document.querySelector('#paid-note').nextElementSibling.id), 'package-deadline');
  assert.equal(await page.evaluate(() => document.querySelector('#upgrade').nextElementSibling.id), 'wipe-box');

  await page.reload();
  await page.waitForSelector('#paid-note');
  assert.equal(await page.locator('#gate').count(), 0);
  assert.equal(await page.locator('#doc-checklist').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the owner of the letter gets the letter as a file, and forged buttons give nothing from the package', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: linkSite.base });
  await openPackage(page, linkSite.base, `?k=${KEY_LETTER}`);
  await page.waitForSelector('#paid-note');
  await page.check('#truth');
  assert.equal(await page.isDisabled('#dl-letter'), false);
  await page.evaluate(() => navigator.clipboard.writeText('порожньо'));

  const saved = [];
  page.on('download', (download) => saved.push(download.suggestedFilename()));
  // Кнопок решти пакета на сторінці немає. Підроблені кнопки з тими самими діями нічого не віддають.
  await page.evaluate(() => {
    const forge = (id, data) => {
      const button = document.createElement('button');
      button.id = id;
      Object.assign(button.dataset, data);
      document.querySelector('#doc-letter').append(button);
    };
    forge('forged-checklist', { action: 'download', doc: 'checklist' });
    forge('forged-checklist-copy', { action: 'copy', doc: 'checklist' });
    forge('forged-payers', { action: 'download', doc: 'payers' });
    forge('forged-payer-message', { action: 'copy-payer', index: '0' });
  });
  for (const id of ['forged-checklist', 'forged-checklist-copy', 'forged-payers', 'forged-payer-message']) await page.click(`#${id}`);
  await Promise.all([page.waitForEvent('download'), page.click('#dl-letter')]);
  await page.waitForTimeout(400);
  assert.deepEqual(saved, ['Лист-пояснення Коваленко Олена Петрівна 2026-11-28.docx']);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'порожньо');
  assert.equal(await page.locator('#toast').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('for the owner of the letter the additional letters name the difference up to the extended package', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, linkSite.base, readyCase());
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'letter' })));
  await page.goto(`${linkSite.base}/lysty/#extension`);
  await page.waitForSelector('#extra-gate');
  assert.match(await textOf(page, '#extra-gate'), /^Цей лист входить до розширеного пакета\s*Лист-пояснення ви вже оплатили, тож доплата становить 590 грн\. Після оплати лист відкриється повністю, і його можна буде завантажити\. Перейти до доплати$/);
  assert.equal(await page.getAttribute('#to-gate', 'href'), '../paket/#upgrade');
  assert.equal(await page.locator('#dl-extra').count(), 0);
  // Безкоштовний лист відкритий, як і всім.
  await page.check('#extra-pick-reason');
  assert.equal(await page.locator('#extra-gate').count(), 0);
  assert.equal(await page.locator('#dl-extra').count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the owner of the letter who returns with the key of the package gets the whole package', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, `?k=${KEY_LETTER}`);
  await page.waitForSelector('#upgrade');

  // Власний ключ листа, введений удруге, нічого не змінює, і сервіс це пояснює.
  await page.click('#upgrade #key-box summary');
  await page.fill('#key-input', KEY_LETTER);
  await page.click('#key-apply');
  await page.waitForSelector('#pay-status');
  assert.equal(await textOf(page, '#pay-status'), 'Цей ключ нічого нового не відкриває: лист-пояснення у вас уже відкрито. Для дорожчого варіанта потрібен ключ, який ви отримали після доплати.');

  await page.goto(`${linkSite.base}/paket/?k=${KEY_PACKAGE}`);
  await page.waitForFunction(() => document.querySelector('#paid-note') && document.querySelector('#paid-note').textContent.startsWith('Пакет оплачено.'));
  assert.equal(await page.locator('#doc-checklist').count(), 1);
  assert.equal(await page.locator('#payers').count(), 1);
  assert.equal(await textOf(page, '#upgrade h2'), 'Розширений пакет: доплата 341 грн');
  assert.equal(await page.locator('#upgrade .plan').count(), 0);
  assert.equal(await page.locator('#pay-package').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('through the bank the letter alone is paid at its own price', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackage(page, bankSite.base);

  assert.equal(await textOf(page, '#pay-letter'), 'Оплатити 100 грн');
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 10000);

  await page.click('#back');
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Лист-пояснення оплачено\./);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.equal(await page.locator('#doc-checklist').count(), 0);
  assert.equal(await textOf(page, '#upgrade #pay-package'), 'Доплатити 249 грн');
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), '{"tier":"letter","code":"inv1"}');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a payment started on the page of the letter alone comes back to that page, paid or not', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  // Людина дійшла до банку й повернулася, не заплативши.
  await bankPage(page, bank, 'created');
  await seedCase(page, bankSite.base, readyCase());
  await page.goto(`${bankSite.base}/paket/lyst/`);
  await page.waitForSelector('#gate');
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForURL(`${bankSite.base}/paket/lyst/`);
  await page.waitForSelector('#gate');
  // Вона знову там, де обирала: виділено лист, а не пакет.
  assert.deepEqual(await page.locator('#gate .plan--main').evaluateAll((cards) => cards.map((card) => card.id)), ['plan-letter']);

  // Тепер вона платить за тим самим рахунком і повертається туди ж.
  await page.unroute('https://pay.example.test/**');
  await bankPage(page, bank, 'success');
  await page.goto('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForURL(`${bankSite.base}/paket/lyst/`);
  await page.waitForSelector('#paid-note');
  assert.match(await textOf(page, '#paid-note'), /^Лист-пояснення оплачено\./);
  assert.match(await textOf(page, '#letter-preview'), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('through the bank the owner of the letter pays the difference and gets the package', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackageOfOwner(page, bank, 'letter');

  await page.click('#upgrade #pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 24900);

  await page.click('#back');
  await page.waitForFunction(() => document.querySelector('#paid-note') && document.querySelector('#paid-note').textContent.startsWith('Пакет оплачено.'));
  assert.equal(await page.locator('#doc-checklist').count(), 1);
  assert.equal(await textOf(page, '#upgrade #pay-extended'), 'Доплатити 341 грн');
  assert.deepEqual(problems, []);
  await context.close();
});

test('through the bank the owner of the letter can pay the difference straight to the extended package', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'success');
  await openPackageOfOwner(page, bank, 'letter');

  await page.click('#upgrade #pay-extended');
  await page.waitForURL('https://pay.example.test/inv1');
  assert.equal(bank.invoices.get('inv1').amount, 59000);

  await page.click('#back');
  await page.waitForFunction(() => document.querySelector('#paid-note') && document.querySelector('#paid-note').textContent.startsWith('Розширений пакет оплачено.'));
  assert.equal(await page.locator('#upgrade').count(), 0);
  assert.equal(await page.locator('#doc-checklist').count(), 1);
  await page.goto(`${bankSite.base}/lysty/#extension`);
  await page.waitForSelector('#dl-extra');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a failed payment of the difference from the letter leaves the letter open and nothing more', async () => {
  const bank = fakeBank();
  connectBank(bank);
  const { context, page, problems } = await newPage(browser);
  await bankPage(page, bank, 'failure');
  await openPackageOfOwner(page, bank, 'letter');

  await page.click('#upgrade #pay-package');
  await page.waitForURL('https://pay.example.test/inv1');
  await page.click('#back');
  await page.waitForSelector('#pay-status');
  await page.waitForFunction(() => document.querySelector('#pay-status').textContent.includes('не пройшла'));
  assert.equal(await above(page, '#pay-status', '#paid-note'), true);
  assert.match(await textOf(page, '#paid-note'), /^Лист-пояснення оплачено\./);
  assert.equal(await page.locator('#doc-checklist').count(), 0);
  assert.equal(await page.isDisabled('#pay-package'), false);
  assert.equal(await page.isDisabled('#pay-extended'), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the plans promise requests to payers only where the case has somebody to ask', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, linkSite.base, caseWithoutRequests());
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#gate');

  const note = 'Запитів до платників у цій справі немає: сервіс складає їх для названої людини, яка переказала вам гроші (рідні, друзі, позикодавець), і для документів, які підприємець ще має отримати від клієнта.';
  assert.deepEqual(await page.locator('#plan-package li').allTextContents(), ['Лист-пояснення у Word', 'Реєстр операцій: аркуш-додаток у файлі листа', 'Перелік документів під ваші операції']);
  assert.equal(await textOf(page, '#plan-package .plan__note'), note);
  assert.equal(await page.locator('#plan-letter .plan__note').count(), 0);

  // Хто оплатив лист, бачить, що саме додасть доплата: у цій справі лише перелік документів.
  await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'letter' })));
  await page.reload();
  await page.waitForSelector('#upgrade');
  assert.deepEqual(await page.locator('#offer-package li').allTextContents(), ['Перелік документів під ваші операції']);
  assert.equal(await textOf(page, '#offer-package .plan__note'), note);

  await page.goto(`${linkSite.base}/servis/#lyst`);
  await page.waitForSelector('#package-pitch');
  assert.equal(await textOf(page, '#package-pitch'), 'Лист-пояснення ви вже оплатили. У пакеті відповіді до нього додасться перелік документів під ваші операції; запитів до платників у цій справі немає. До пакета можна доплатити різницю в ціні.');
  assert.deepEqual(problems, []);
  await context.close();
});

test('an entrepreneur who still waits for a document from a client is promised messages to clients, not forms', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, linkSite.base, caseWithClientRequest());
  await page.goto(`${linkSite.base}/paket/`);
  await page.waitForSelector('#gate');

  assert.deepEqual(await page.locator('#plan-package li').allTextContents(), ['Лист-пояснення у Word', 'Реєстр операцій: аркуш-додаток у файлі листа', 'Перелік документів під ваші операції', 'Запити клієнтам про документи']);
  assert.equal(await page.locator('#plan-package .plan__note').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: після «Стерти» оплачений доступ лишався наступній людині за тим самим комп'ютером.
test('erasing the data leaves the paid access on an own computer and removes it on a shared one', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, bankSite.base, setField(readyCase(), 'truthConfirmed', true));
  await page.evaluate(() => {
    window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package', code: 'inv1' }));
    window.localStorage.setItem('vb.pay.v1', JSON.stringify({ invoiceId: 'inv2', tier: 'extended' }));
  });
  await page.goto(`${bankSite.base}/servis/`);
  await page.waitForSelector('#wipe');

  await page.click('#wipe');
  // За замовчуванням оплачене лишається: на власному комп'ютері воно ще знадобиться для наступної справи.
  assert.equal(await page.isChecked('#wipe-access'), false);
  assert.equal(await textOf(page, 'label:has(#wipe-access)'), 'Стерти також оплачений доступ із цього браузера');
  assert.match(await textOf(page, '#wipe-access-hint'), /Позначте, якщо комп’ютер не ваш/);
  assert.match(await textOf(page, '#wipe-access-hint'), /протягом 30 днів від оплати.*за кодом оплати/);
  await page.click('#wipe-yes');
  await page.waitForSelector('#wiped-note');
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.case.v1')), null);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), '{"tier":"package","code":"inv1"}');
  assert.equal(await textOf(page, '#wiped-note'), 'Ваші дані стерто з цього браузера. Оплачений доступ лишився. Почати нову справу');

  // Чужий комп'ютер: разом із даними зникає і доступ, і розпочата оплата.
  await seedCase(page, bankSite.base, setField(readyCase(), 'truthConfirmed', true));
  await page.goto(`${bankSite.base}/lysty/`);
  await page.waitForSelector('#wipe');
  await page.click('#wipe');
  await page.check('#wipe-access');
  // Позначка не збиває питання: кнопки лишаються на місці.
  assert.equal(await page.locator('#wipe-yes').count(), 1);
  await page.click('#wipe-yes');
  await page.waitForSelector('#wiped-note');
  // Історії браузера сайт стерти не може, а в ній лишається адреса сторінки банку з номером рахунку, тобто з кодом оплати.
  assert.equal(await textOf(page, '#wiped-note'), 'Ваші дані й оплачений доступ стерто з цього браузера. Якщо комп’ютер не ваш, очистіть також історію браузера: у ній могла лишитися адреса сторінки оплати, що містить код оплати. Почати нову справу');
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.case.v1')), null);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), null);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.pay.v1')), null);
  // Сторінка пакета більше не знає ні про оплату, ні про розпочатий платіж: до банку вона не звертається.
  await page.goto(`${bankSite.base}/paket/`);
  await page.waitForSelector('#wipe-box');
  assert.equal(await page.locator('#paid-note').count(), 0);
  assert.equal(await page.locator('#wipe').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка повторної перевірки: після оплати за посиланням адреса повернення з ключем лишається в історії браузера,
// і на спільному комп'ютері нею можна знову відкрити куплене. Стерти історію сайт не може, тому каже про неї.
test('after erasing the access bought by a link the person is told that the browser history still holds the key', async () => {
  const { context, page, problems } = await newPage(browser);
  await openPackage(page, linkSite.base, `#k=${KEY_PACKAGE}`);
  await page.waitForSelector('#paid-note');
  assert.equal(page.url(), `${linkSite.base}/paket/`);

  await page.click('#wipe');
  assert.match(await textOf(page, '#wipe-access-hint'), /Повернути доступ можна буде ключем доступу, якщо він у вас є\.$/);
  await page.check('#wipe-access');
  await page.click('#wipe-yes');
  await page.waitForSelector('#wiped-note');
  assert.equal(await textOf(page, '#wiped-note'), 'Ваші дані й оплачений доступ стерто з цього браузера. Якщо комп’ютер не ваш, очистіть також історію браузера: у ній могла лишитися адреса з ключем доступу. Почати нову справу');
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')), null);
  assert.deepEqual(problems, []);
  await context.close();
});
