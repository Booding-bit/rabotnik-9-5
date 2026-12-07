// Ворожий текст. Частину тексту у справі пишуть сторонні люди: призначення платежу у виписці пише відправник,
// запит пише банк, адресу сторінки може скласти будь-хто. Жоден екран не має перетворити такий текст на розмітку
// чи код: він лишається текстом, який людина бачить таким, як є.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite, openBrowser, newPage, seedCase, fileHasText, keyHash, TODAY } from './helpers.mjs';
import { CONFIG } from '../src/js/config.js';
import { demoCase } from '../src/js/demo.js';
import { addExtraRow, setField, addOp, importRows } from '../src/js/edit.js';

// Слід, за яким видно виконаний код, і позначка, за якою видно створений елемент чи атрибут.
const FIRE = 'window.__xss=1';
const TAG = `<img src=x onerror=${FIRE} data-xss>`;

// Рядок пробує вирватися з кожного місця розмітки по черзі: з атрибута в подвійних і в одинарних лапках,
// з коментаря, текстового поля, заголовка, стилю і сценарію, а тоді створює елементи, що виконують код.
const BREAKOUT = [
  `" onfocus="${FIRE}" autofocus data-xss="1`,
  `' onfocus='${FIRE}' autofocus data-xss='1`,
  '--></textarea></title></style></script>',
  TAG,
  `<script data-xss>${FIRE}</script>`,
  `<svg onload=${FIRE} data-xss>`,
].join('');

// Той самий елемент, записаний так, щоб пройти крізь зайве розкодування, і адреси, що виконують код.
const ENCODED = [
  `&lt;img src=x onerror=${FIRE} data-xss&gt;`,
  `&#60;img src=x onerror=${FIRE} data-xss&#62;`,
  `\\u003cimg src=x onerror=${FIRE} data-xss\\u003e`,
  `%3Cimg%20src=x%20onerror=${FIRE}%20data-xss%3E`,
  ` javascript:${FIRE} `,
  `{{link:javascript:${FIRE}}}`,
].join('');

// Найкоротший рядок: для полів, що вміщують лише кілька десятків знаків.
const SHORT = `${TAG}"'>`;

// Третім стоїть шматок рядка, за яким видно, що екран показав його як текст. Зауваження про теги HTML
// наводять перший знайдений тег, тому для рядка, що починається з лапок, ознак дві. Рядок із кодами знаків
// має лишитися з кодами: якби екран їх розкодував, людина побачила б і зберегла не те, що ввела.
const PAYLOADS = [['breakout', BREAKOUT, [FIRE, '</textarea>']], ['encoded', ENCODED, ['&lt;img src=x onerror=']], ['short', SHORT, [FIRE]]];

// Екран відмови даних справи не показує: чужий текст на ньому стоїть лише в зауваженні про теги HTML,
// яке наводить перший знайдений тег (у номері запиту це найкоротший рядок).
const REFUSED_SIGNS = [FIRE, '</textarea>'];

// Значення, які сервіс перевіряє за переліком або форматом: їх лишаємо справжніми, щоб справа показала все, що може.
// Їх псує окрема перевірка нижче.
const STRUCTURE = new Set(['who', 'deadlineMode', 'situation', 'situations', 'dir', 'ccy', 'id', 'occupation', 'group', 'staff',
  'date', 'dateTo', 'received', 'deadlineDate', 'since', 'until', 'blockedSince', 'sentOn', 'decisionDate']);

function poison(value, payload, key = '', parent = '') {
  if (typeof value === 'string') return STRUCTURE.has(key) || parent === 'docs' ? value : payload;
  if (Array.isArray(value)) return value.map((item) => poison(item, payload, key, parent));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, poison(item, payload, name, key)]));
  return value;
}

// Справа, у якій заповнено все, що сервіс уміє показати: серія, рядок із виписки, свої документи,
// позначки з поясненнями, додаткові відомості й поля всіх додаткових листів.
function fullCase(who) {
  let c = { ...demoCase(who, TODAY), demo: false };
  c = importRows(c, [{ date: '2026-11-05', amount: 10000, dir: 'in', text: '05.11.2026 Переказ від Марія К. 10 000,00' }], who === 'fop' ? 'fop_clients' : 'family').next;
  for (const op of c.ops) {
    c = setField(c, `ops.${op.id}.party`, 'Сторона');
    c = setField(c, `ops.${op.id}.relation`, 'мати');
    c = setField(c, `ops.${op.id}.note`, 'пояснення');
    c = setField(c, `ops.${op.id}.own`, ['Свій документ', 'Ще один']);
  }
  c = setField(c, 'request.number', '123/45');
  c = setField(c, 'profile.email', 'olena@example.com');
  c = setField(c, 'profile.account', 'UA213223130000026007233566001');
  c = setField(c, 'profile.occupation', 'advocate');
  c = setField(c, 'profile.occupationDetails', 'адвокат');
  c = setField(c, 'extraNote', 'Додаткові відомості');
  c = setField(c, 'withTable', true);
  c = setField(c, 'truthConfirmed', true);
  c = addExtraRow(c, 'followup', 'items');
  c = setField(c, 'extra.followup.items.0.question', 'Звідки кошти?');
  c = setField(c, 'extra.followup.items.0.answer', 'Від матері.');
  c = setField(c, 'extra.followup.attachments', ['Довідка', 'Виписка']);
  c = setField(c, 'extra.followup.date', '2026-11-20');
  c = setField(c, 'extra.reason.blockedSince', '2026-11-10');
  c = setField(c, 'extra.extension.until', '2026-12-10');
  c = setField(c, 'extra.extension.reason', 'Чекаю довідку');
  c = setField(c, 'extra.complaint.blockedSince', '2026-11-10');
  c = setField(c, 'extra.complaint.sentOn', '2026-11-12');
  c = setField(c, 'extra.balance.decisionDate', '2026-11-15');
  c = setField(c, 'extra.complaint.sentHow', 'у чаті підтримки');
  c = setField(c, 'extra.complaint.problem', 'не можу сплатити оренду');
  c = setField(c, 'extra.balance.toBank', 'АТ «Інший банк»');
  c = setField(c, 'extra.balance.toAccount', 'UA213223130000026007233566001');
  c = setField(c, 'extra.secrecy.license', '№ 1234 від 12.03.2015');
  c = setField(c, 'extra.secrecy.asked', ['договори з клієнтами']);
  c = setField(c, 'extra.secrecy.own', ['декларація за 2025 рік']);
  return c;
}

// Та сама справа, де кожен текст замінено ворожим рядком. Номер запиту короткий, тож у ньому стоїть найкоротший рядок.
// refused додає операцію, яку сервіс не розбирає: тоді сторінка пакета показує відмову й перелік зауважень.
function hostileCase(who, payload, { refused = false } = {}) {
  const c = poison(refused ? addOp(fullCase(who), 'crypto').next : fullCase(who), payload);
  for (const op of c.ops) {
    for (const doc of Object.keys(op.docs)) op.docsText[doc] = payload;
  }
  c.request.number = SHORT;
  return c;
}

const SERVICE = ['/rozbir/', '/servis/', '/servis/#operatsii', '/servis/#dokumenty', '/servis/#lyst', '/paket/', '/paket/lyst/',
  '/lysty/#reason', '/lysty/#extension', '/lysty/#followup', '/lysty/#complaint', '/lysty/#balance', '/lysty/#secrecy'];

const KEY = 'paket-kluch-7Q2fA9';
const LINKS = Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.test/${id}`]));
const PAID = {
  ...CONFIG,
  mode: 'paid',
  seller: { name: 'ФОП Продавець Тестовий', taxId: '1234567890', address: 'м. Київ, вул. Прикладна, 1' },
  contact: { email: 'hello@example.com', telegram: 'vidpovid_banku' },
  pay: { provider: 'link', links: LINKS },
  keyHashes: { letter: [keyHash('lyst-kluch-3Hd8Wq')], package: [keyHash(KEY)], extended: [keyHash('rozshyrenyi-kluch-X41mB8')] },
};

// Сайт, що приймає оплату через банк: за сервер оплати тут відповідає перевірка, і відповідає вона вороже.
const BY_BANK = { ...PAID, pay: { provider: 'mono' }, keyHashes: CONFIG.keyHashes };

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

// Що лишив по собі ворожий текст: виконаний код, елемент чи атрибут із позначкою, обробник події, адреса з кодом.
// Обробників подій у розмітці сайту немає зовсім, тож будь-який атрибут on... означає, що текст став розміткою.
function traces(page) {
  return page.evaluate(() => {
    const found = [];
    if (window.__xss !== undefined) found.push('code ran');
    for (const element of document.querySelectorAll('*')) {
      for (const attribute of element.attributes) {
        const name = attribute.name;
        if (name === 'data-xss') found.push(`<${element.localName} data-xss>`);
        else if (name.startsWith('on')) found.push(`<${element.localName} ${name}>`);
        else if (/^(href|src|action|formaction|srcdoc|xlink:href)$/.test(name) && /^\s*javascript:/i.test(attribute.value)) found.push(`<${element.localName} ${name}="javascript:">`);
      }
    }
    return found;
  });
}

// Усе, що людина бачить на екрані: текст сторінки разом зі значеннями полів.
function shown(page) {
  return page.evaluate(() => [document.body.innerText, ...Array.from(document.querySelectorAll('input, textarea'), (control) => control.value)].join('\n'));
}

async function openFresh(page, base, address) {
  await page.goto('about:blank');
  await page.goto(`${base}${address}`);
  await page.waitForSelector('[data-mount] > *');
}

// Розгортає всі згорнуті блоки екрана, щоб перевірити і те, що в них сховано.
function unfold(page) {
  return page.evaluate(() => {
    for (const block of document.querySelectorAll('[data-mount] details')) block.open = true;
  });
}

// Обходить екрани й повертає сліди ворожого тексту та екрани, на яких його не видно як текст.
async function walk(page, base, addresses, signs, label = '') {
  const found = [];
  const silent = [];
  for (const address of addresses) {
    await openFresh(page, base, address);
    await unfold(page);
    found.push(...(await traces(page)).map((trace) => `${label}${address}: ${trace}`));
    const text = await shown(page);
    if (!signs.some((sign) => text.includes(sign))) silent.push(`${label}${address}`);
  }
  return { found, silent };
}

for (const who of ['person', 'fop']) {
  for (const [name, payload, signs] of PAYLOADS) {
    test(`a ${who} case filled with the ${name} text stays text on every screen of the service`, async () => {
      const { context, page, problems } = await newPage(browser);

      // Справа без відмов: сторінка пакета показує самі документи.
      await seedCase(page, site.base, hostileCase(who, payload));
      const ready = await walk(page, site.base, SERVICE, signs);
      await openFresh(page, site.base, '/paket/');
      assert.equal(await page.locator('#dl-letter').count(), 1, 'the package shows the documents');

      // Справа з операцією, яку сервіс не розбирає: замість документів стоять відмова й зауваження.
      await seedCase(page, site.base, hostileCase(who, payload, { refused: true }));
      const refused = [
        await walk(page, site.base, ['/servis/#lyst'], signs, 'refused '),
        await walk(page, site.base, ['/paket/', '/paket/lyst/'], REFUSED_SIGNS, 'refused '),
      ];
      assert.equal(await page.locator('#package-refused').count(), 1, 'the package shows the refusal');

      assert.deepEqual([...ready.found, ...refused.flatMap((part) => part.found)], []);
      // Кожен екран показує дані справи, тож ворожий рядок має бути видно як звичайний текст.
      assert.deepEqual([...ready.silent, ...refused.flatMap((part) => part.silent)], []);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
}

// Поля, у які людина друкує текст. Дати, числа й перемикачі тексту не приймають.
function textFields(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-mount] textarea, [data-mount] input'))
    .filter((control) => control.id && !['date', 'number', 'checkbox', 'radio', 'hidden', 'file'].includes(control.type))
    .map((control) => control.id));
}

// Поки людина друкує, екран оновлює лише окремі ділянки: назву операції, зауваження, текст листа.
// Ті самі ділянки після переходу між полями не мають перетворити надруковане на розмітку.
for (const who of ['person', 'fop']) {
  test(`hostile text typed into every field of a ${who} case stays text while the screen updates itself`, async () => {
    const { context, page, problems } = await newPage(browser);
    await seedCase(page, site.base, fullCase(who));
    const found = [];
    let typed = 0;
    for (const address of SERVICE) {
      await openFresh(page, site.base, address);
      await unfold(page);
      for (const id of await textFields(page)) {
        const control = page.locator(`[id="${id}"]`);
        if (await control.count() !== 1 || !(await control.isVisible())) continue;
        await control.fill(BREAKOUT);
        await control.blur();
        typed += 1;
      }
      found.push(...(await traces(page)).map((trace) => `${address}: ${trace}`));
    }
    assert.deepEqual(found, []);
    assert.ok(typed >= 30, `only ${typed} fields were filled`);
    assert.deepEqual(problems, []);
    await context.close();
  });
}

// Призначення платежу у виписці пише відправник грошей, тож це чужий текст у прямому сенсі.
test('lines of a statement written by someone else stay text in the preview, in the operation and in the documents', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, site.base, setField(fullCase('person'), 'truthConfirmed', true));
  await openFresh(page, site.base, '/servis/#operatsii');
  await page.click('#import-box summary');
  await page.fill('#import-text', [`05.11.2026 ${BREAKOUT} +10 000,00 грн`, `06.11.2026 ${ENCODED} 2 500,00`, `07.11.2026 ${SHORT} 300,00 USD`].join('\n'));
  await page.click('#import-parse');
  await page.waitForSelector('#import-preview');
  assert.equal(await page.locator('#import-preview tbody tr').count(), 3);
  assert.deepEqual(await traces(page), []);
  assert.ok((await page.locator('#import-preview').innerText()).includes(TAG), 'the preview shows the line as it was written');

  await page.click('#import-add');
  await page.waitForSelector('.op__imported');
  assert.deepEqual(await traces(page), []);
  assert.ok((await shown(page)).includes(TAG), 'the operation shows the line as it was written');

  const later = await walk(page, site.base, ['/servis/#operatsii', '/servis/#dokumenty', '/servis/#lyst', '/paket/', '/paket/lyst/'], [FIRE]);
  assert.deepEqual(later.found, []);
  assert.deepEqual(problems, []);
  await context.close();
});

// Номери операцій, назви ситуацій, дати й позначки сервіс звіряє з переліком чи форматом. У сховищі браузера
// на їхньому місці може стояти що завгодно: зіпсований запис, стара версія, рука цікавої людини.
const BAD_IDS = ['"><img src=x onerror=__xss=1 data-xss>', "' onfocus='__xss=1' data-xss='", '" onfocus="__xss=1" data-xss="',
  '__proto__', 'constructor', 'a.b', 'x:y', 'з пробілом', '</script>', '#', ''];

function brokenCase(who) {
  const base = fullCase(who);
  const ops = BAD_IDS.map((id, index) => ({ ...base.ops[index % base.ops.length], id }));
  ops.push({ ...base.ops[0], id: BAD_IDS[0] }); // той самий номер удруге
  ops.push({
    ...base.ops[0], id: 'broken', situation: BREAKOUT, dir: BREAKOUT, ccy: BREAKOUT, date: BREAKOUT, dateTo: BREAKOUT, amount: BREAKOUT, count: BREAKOUT, uah: BREAKOUT,
    docs: { [BREAKOUT]: 'have', kinship: BREAKOUT }, docsText: { [BREAKOUT]: BREAKOUT }, own: BREAKOUT,
    alt: { who: BREAKOUT, situation: BREAKOUT, docs: { [BREAKOUT]: BREAKOUT }, docsText: { [BREAKOUT]: BREAKOUT } },
  });
  ops.push(BREAKOUT, null, [BREAKOUT]);
  const broken = {
    ...base,
    request: { ...base.request, received: BREAKOUT, date: BREAKOUT, deadlineMode: BREAKOUT, deadlineDays: BREAKOUT, deadlineDate: BREAKOUT },
    situations: [BREAKOUT, ...base.situations, 'toString'],
    profile: { ...base.profile, occupation: BREAKOUT, fop: { ...base.profile.fop, since: BREAKOUT, group: BREAKOUT, staff: BREAKOUT } },
    ops,
    assurances: { ...base.assurances, [BREAKOUT]: true },
    extra: { ...base.extra, [BREAKOUT]: { [BREAKOUT]: BREAKOUT }, followup: { date: BREAKOUT, items: BREAKOUT, attachments: BREAKOUT }, extension: { until: BREAKOUT, reason: [BREAKOUT], partial: BREAKOUT } },
    kept: { situations: [BREAKOUT], assurances: { [BREAKOUT]: true } },
    withTable: BREAKOUT,
    truthConfirmed: BREAKOUT,
    demo: BREAKOUT,
  };
  // Назви, якими в JavaScript можна дістатися до спільного для всіх об'єктів предка, пишемо просто в запис:
  // у звичайному об'єкті такої власної назви не створити.
  return JSON.stringify(broken)
    .replace('"assurances":{', '"assurances":{"__proto__":true,"constructor":true,')
    .replace('"extra":{', '"extra":{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},');
}

for (const who of ['person', 'fop']) {
  test(`a saved ${who} case with damaged numbers, lists and dates opens without a trace and can be edited`, async () => {
    const { context, page, problems } = await newPage(browser);
    await page.goto(`${site.base}/robots.txt`);
    await page.evaluate((json) => window.localStorage.setItem('vb.case.v1', json), brokenCase(who));
    const first = await walk(page, site.base, SERVICE, [FIRE, 'Сторона', 'Коваленко']);
    assert.deepEqual(first.found, []);

    // Кожну операцію можна виправити: надруковане потрапляє саме в неї, хоч який номер стояв у сховищі.
    await openFresh(page, site.base, '/servis/#operatsii');
    const parties = await page.locator('[data-mount] input[data-bind$=".party"]').all();
    assert.equal(parties.length, BAD_IDS.length + 5, 'every saved entry became an operation');
    for (const [index, party] of parties.entries()) {
      await party.fill(`Сторона ${index + 1}`);
      await party.blur();
    }
    await page.waitForFunction((count) => {
      const saved = JSON.parse(window.localStorage.getItem('vb.case.v1'));
      return saved.ops.length === count && saved.ops.every((op, index) => op.party === `Сторона ${index + 1}`);
    }, parties.length);
    const ids = await page.evaluate(() => JSON.parse(window.localStorage.getItem('vb.case.v1')).ops.map((op) => op.id));
    assert.equal(new Set(ids).size, ids.length, 'the numbers of the operations differ');
    assert.deepEqual(ids.filter((id) => !/^[A-Za-z0-9_-]{1,40}$/.test(id)), [], 'the numbers of the operations hold only letters, digits, a dash and an underscore');

    // Спільний предок усіх об'єктів лишився чистим.
    assert.deepEqual(await page.evaluate(() => [Object.keys(Object.prototype), {}.polluted, [].polluted]), [[], null, null].map((item) => item ?? undefined));
    assert.deepEqual(await traces(page), []);
    // Виправлене видно далі: у документах і в листі. Сторінка пакета й додаткові листи відкриваються без слідів.
    const second = await walk(page, site.base, ['/servis/#dokumenty', '/servis/#lyst'], ['Сторона 1']);
    const rest = await walk(page, site.base, ['/paket/', '/paket/lyst/', '/lysty/#followup'], ['']);
    assert.deepEqual([...second.found, ...second.silent, ...rest.found], []);
    assert.deepEqual(problems, []);
    await context.close();
  });
}

// Адресу сторінки може скласти будь-хто й надіслати людині посиланням.
test('an address with hostile text in its anchor, query or key opens the usual screen and leaves nothing behind', async () => {
  const enc = encodeURIComponent;
  const addresses = [
    `/#${BREAKOUT}`, `/#${enc(BREAKOUT)}`, `/servis/#${BREAKOUT}`, `/servis/#${enc(SHORT)}`, `/lysty/#${SHORT}`, `/lysty/#${enc(BREAKOUT)}`,
    `/rozbir/?text=${enc(BREAKOUT)}&q=${enc(SHORT)}#${enc(ENCODED)}`,
    `/paket/?k=${enc(BREAKOUT)}`, `/paket/#k=${enc(BREAKOUT)}`, `/paket/#k=${BREAKOUT}`, `/paket/?k=${enc(SHORT)}&k=${enc(ENCODED)}#k=${enc(BREAKOUT)}`,
    `/paket/?invoiceId=${enc(BREAKOUT)}&status=${enc(SHORT)}`, `/paket/lyst/?k=${enc(SHORT)}#k=${enc(SHORT)}`,
    `/?utm_source=${enc(BREAKOUT)}&utm_medium=${enc(SHORT)}&utm_campaign=${enc(ENCODED)}`,
    `/dlia-koho/?${enc(BREAKOUT)}#${enc(BREAKOUT)}`,
  ];
  for (const [label, base] of [['test launch', site.base], ['paid', paidSite.base]]) {
    const { context, page, problems } = await newPage(browser);
    await seedCase(page, base, fullCase('person'));
    const found = [];
    for (const address of addresses) {
      await page.goto('about:blank');
      const response = await page.goto(`${base}${address}`);
      assert.equal(response.status(), 200, `${label} ${address}`);
      await page.waitForLoadState('load');
      if (await page.locator('[data-mount]').count()) await page.waitForSelector('[data-mount] > *');
      await unfold(page);
      found.push(...(await traces(page)).map((trace) => `${label} ${address}: ${trace}`));
    }
    // Сторінки, якої немає: шлях із ворожим текстом відповідає звичайною сторінкою «не знайдено».
    const missing = await page.goto(`${base}/${enc(SHORT)}/${enc(BREAKOUT)}`);
    assert.equal(missing.status(), 404);
    found.push(...(await traces(page)).map((trace) => `${label} missing page: ${trace}`));
    assert.deepEqual(found, []);
    assert.deepEqual(problems.filter((line) => !line.includes('404')), []);
    await context.close();
  }
});

// Ключ із посилання, який не підійшов, не лишається ні в адресі, ні на екрані у вигляді розмітки.
test('a hostile key from a link is refused in words and removed from the address', async () => {
  const { context, page, problems } = await newPage(browser);
  await seedCase(page, paidSite.base, fullCase('person'));
  await page.goto(`${paidSite.base}/paket/#k=${encodeURIComponent(BREAKOUT)}`);
  await page.waitForSelector('#pay-status');
  assert.deepEqual(await traces(page), []);
  assert.equal(await page.evaluate(() => window.location.hash + window.location.search), '');
  assert.equal(await page.locator('#gate').count(), 1, 'the documents stay closed');

  // Те саме, якщо ключ надруковано руками.
  await page.evaluate(() => { document.querySelector('#key-box').open = true; });
  await page.fill('#key-input', BREAKOUT);
  await page.click('#key-apply');
  await page.waitForSelector('#pay-status');
  assert.deepEqual(await traces(page), []);
  assert.equal(await page.locator('#gate').count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

// Сховище браузера з записами про доступ і про рахунок, що чекає на оплату: зіпсовані записи нічого не відкривають.
test('damaged records about access and about a pending invoice open nothing and leave no trace', async () => {
  const records = [
    ['vb.unlock.v1', JSON.stringify({ tier: BREAKOUT, code: BREAKOUT })],
    ['vb.unlock.v1', JSON.stringify({ tier: ['extended'], code: { toString: BREAKOUT } })],
    ['vb.unlock.v1', `{"tier":"__proto__","__proto__":{"tier":"extended"}}`],
    ['vb.unlock.v1', BREAKOUT],
    ['vb.unlock.v1', JSON.stringify([BREAKOUT])],
    ['vb.unlock.v1', 'null'],
    ['vb.seen', BREAKOUT],
    ['vb.seen', JSON.stringify({ [BREAKOUT]: BREAKOUT })],
  ];
  const { context, page, problems } = await newPage(browser);
  const found = [];
  for (const [key, value] of records) {
    await seedCase(page, paidSite.base, fullCase('person'));
    await page.evaluate(([name, text]) => {
      window.localStorage.removeItem('vb.unlock.v1');
      window.localStorage.removeItem('vb.seen');
      window.localStorage.setItem(name, text);
    }, [key, value]);
    for (const address of ['/', '/paket/', '/paket/lyst/', '/lysty/#complaint', '/servis/#lyst']) {
      await openFresh(page, paidSite.base, address);
      found.push(...(await traces(page)).map((trace) => `${key} ${address}: ${trace}`));
    }
    await openFresh(page, paidSite.base, '/paket/');
    if (await page.locator('#gate').count() !== 1) found.push(`${key}=${value.slice(0, 40)} opened the documents`);
  }
  assert.deepEqual(found, []);
  assert.deepEqual(problems, []);
  await context.close();
});

// Чекає, доки сторінка скаже про оплату щось остаточне: проміжні повідомлення («Створюємо рахунок…») змінюються самі.
function settled(page) {
  return page.waitForFunction(() => {
    const status = document.querySelector('#pay-status');
    return status !== null && !/Створюємо рахунок|Перевіряємо оплату…|Перевіряємо код/.test(status.textContent);
  });
}

// Відповідь сервера оплати браузер теж не приймає на віру: стан і рівень звіряє з переліком,
// а на сторінку банку переходить лише за адресою, що починається з https://.
test('hostile answers of the payment server open nothing, run nothing and lead nowhere', async () => {
  const answers = [
    { status: BREAKOUT, tier: BREAKOUT, code: BREAKOUT, error: BREAKOUT, invoiceId: BREAKOUT, pageUrl: `javascript:${FIRE}` },
    { status: 'paid', tier: BREAKOUT },
    { status: 'paid', tier: ['extended'] },
    { status: 'paid', tier: '__proto__' },
    { invoiceId: 'inv1', pageUrl: `javascript:${FIRE}//https://` },
    { invoiceId: 'inv1', pageUrl: ' https://pay.example.test/x' },
    { invoiceId: 'inv1', pageUrl: `data:text/html,<script>${FIRE}</script>` },
    { invoiceId: 'inv1', pageUrl: '//pay.example.test/x' },
    { invoiceId: 'inv1', pageUrl: 'http://pay.example.test/x' },
    { invoiceId: BREAKOUT, pageUrl: ['https://pay.example.test/x'] },
    // Адреса, надіслана списком: рядком вона стала б схожою на справжню, тож перевіряється і сам вид значення.
    { invoiceId: 'inv1', pageUrl: ['https://pay.example.test/x'] },
    BREAKOUT,
    [BREAKOUT],
    null,
  ];
  const { context, page, problems } = await newPage(browser);
  const found = [];
  for (const [index, answer] of answers.entries()) {
    const label = `answer ${index + 1}`;
    // Кожну відповідь сервер дає з кодом 200; першу й ту, що не є записом JSON, ще й із кодами помилок.
    for (const status of index === 0 || typeof answer === 'string' ? [200, 400, 500] : [200]) {
      bankSite.setApi(() => new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } }));
      await seedCase(page, bankSite.base, fullCase('person'));
      // Рахунок, що чекає на оплату: сторінка одразу питає сервер про його стан.
      await page.evaluate((invoiceId) => {
        window.localStorage.removeItem('vb.unlock.v1');
        window.localStorage.setItem('vb.pay.v1', JSON.stringify({ invoiceId, tier: 'package' }));
      }, index % 2 ? 'inv1' : BREAKOUT);
      await openFresh(page, bankSite.base, '/paket/');
      await settled(page);
      found.push(...(await traces(page)).map((trace) => `${label} (${status}) on return: ${trace}`));

      // Нова спроба оплати: відповідь без справжньої адреси банку нікуди не веде.
      await page.evaluate(() => window.localStorage.removeItem('vb.pay.v1'));
      await openFresh(page, bankSite.base, '/paket/');
      await page.click('#pay-package');
      await settled(page);
      found.push(...(await traces(page)).map((trace) => `${label} (${status}) on pay: ${trace}`));
      if (!page.url().startsWith(`${bankSite.base}/paket/`)) found.push(`${label} (${status}) led to ${page.url()}`);

      // Код оплати: і ворожий рядок, і схожий на справжній.
      await page.click('#code-box summary');
      for (const code of [BREAKOUT, 'p2_Hx7Qk3']) {
        await page.fill('#code-input', code);
        await page.click('#code-apply');
        await settled(page);
        found.push(...(await traces(page)).map((trace) => `${label} (${status}) on code: ${trace}`));
      }
      if (await page.locator('#gate').count() !== 1) found.push(`${label} (${status}) opened the documents`);
      if (await page.evaluate(() => window.localStorage.getItem('vb.unlock.v1')) !== null) found.push(`${label} (${status}) saved an access`);
    }
  }
  assert.deepEqual(found, []);
  // Відповіді з кодами 400 і 500 браузер сам записує в консоль як невдалі запити: це очікувано.
  assert.deepEqual(problems.filter((line) => !/Failed to load resource/.test(line)), []);
  await context.close();
});

// Файли Word сервіс складає без стискання, тож кожну частину можна дістати з архіву за її заголовком.
function zipEntries(bytes) {
  const entries = {};
  let at = 0;
  while (at + 30 <= bytes.length && bytes.readUInt32LE(at) === 0x04034b50) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const extraLength = bytes.readUInt16LE(at + 28);
    const start = at + 30 + nameLength + extraLength;
    entries[bytes.toString('utf8', at + 30, at + 30 + nameLength)] = bytes.toString('utf8', start, start + size);
    at = start + size;
  }
  return entries;
}

// Чи розбирається кожна частина файлу як правильний XML і чи є в ній елементи, яких Word у тексті не має.
function xmlProblems(page, entries) {
  return page.evaluate((parts) => {
    const found = [];
    for (const [name, text] of Object.entries(parts)) {
      const tree = new DOMParser().parseFromString(text, 'application/xml');
      if (tree.querySelector('parsererror')) found.push(`${name} is not well-formed`);
      for (const element of tree.querySelectorAll('*')) {
        if (/^(img|script|svg|iframe|a)$/i.test(element.localName)) found.push(`${name} has <${element.localName}>`);
        // Поля Word уміють підтягувати сторонні файли й адреси: у документах сервісу полів немає взагалі.
        if (/^(fldSimple|instrText|fldChar|hyperlink|object|control|altChunk)$/.test(element.localName)) found.push(`${name} has a field <${element.localName}>`);
        for (const attribute of element.attributes) if (attribute.name === 'data-xss' || attribute.name.startsWith('on')) found.push(`${name} has ${attribute.name}`);
      }
    }
    return found;
  }, entries);
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return fs.readFileSync(await file.path());
}

for (const who of ['person', 'fop']) {
  test(`the Word files and the print view of a hostile ${who} case carry the text as text`, async () => {
    const { context, page, problems } = await newPage(browser);
    // Друк у перевірці не відкривається: замість нього записуємо, що стояло б на аркуші.
    await context.addInitScript(() => {
      window.print = () => {
        const root = document.getElementById('print-root');
        const found = [];
        for (const element of root.querySelectorAll('*')) {
          for (const attribute of element.attributes) if (attribute.name === 'data-xss' || attribute.name.startsWith('on')) found.push(`<${element.localName} ${attribute.name}>`);
        }
        window.__printed = { found, text: root.textContent };
      };
    });
    const found = [];
    let files = 0;
    let sheets = 0;
    for (const payload of [BREAKOUT, ENCODED]) {
      await seedCase(page, site.base, hostileCase(who, payload));
      for (const address of ['/paket/', '/lysty/#reason', '/lysty/#extension', '/lysty/#followup', '/lysty/#complaint', '/lysty/#balance', '/lysty/#secrecy']) {
        await openFresh(page, site.base, address);
        await unfold(page);
        // Додатковий лист сервіс видає після підтвердження, що відомості в ньому правдиві.
        if (await page.locator('#extra-truth').count()) await page.check('#extra-truth');
        for (const id of await page.evaluate(() => Array.from(document.querySelectorAll('[data-action="download"]:not([disabled])'), (button) => button.id))) {
          const bytes = await download(page, `[id="${id}"]`);
          const entries = zipEntries(bytes);
          assert.ok(entries['word/document.xml'], `${address} ${id} is a Word file`);
          found.push(...(await xmlProblems(page, entries)).map((problem) => `${address} ${id}: ${problem}`));
          // Сам рядок у файлі є: знаки розмітки записано так, що Word покаже їх літерами.
          if (!fileHasText(bytes, payload === BREAKOUT ? '&lt;img src=x onerror=window.__xss=1 data-xss&gt;' : '&amp;lt;img src=x onerror=window.__xss=1 data-xss&amp;gt;')) found.push(`${address} ${id}: the text is not in the file`);
          files += 1;
        }
        for (const id of await page.evaluate(() => Array.from(document.querySelectorAll('[data-action="print"]:not([disabled])'), (button) => button.id))) {
          await page.evaluate(() => { window.__printed = null; });
          await page.click(`[id="${id}"]`);
          const printed = await page.evaluate(() => window.__printed);
          assert.ok(printed, `${address} ${id} printed`);
          found.push(...printed.found.map((trace) => `${address} ${id} on paper: ${trace}`));
          if (!printed.text.includes(FIRE)) found.push(`${address} ${id}: the text is not on paper`);
          await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
          sheets += 1;
        }
        found.push(...(await traces(page)).map((trace) => `${address}: ${trace}`));
      }
    }
    assert.deepEqual(found, []);
    assert.ok(files >= 16 && sheets >= 16, `${files} files and ${sheets} sheets were checked`);
    assert.deepEqual(problems, []);
    await context.close();
  });
}
