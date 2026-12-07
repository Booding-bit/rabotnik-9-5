import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cryptoMentions, cryptoClaims, deniesCrypto, answersCrypto, opCryptoClaims, opCryptoFinding, caseCryptoClaims, extraCryptoClaims, letterCryptoFinding, headerCryptoClaims, htmlTag } from '../src/js/guard.js';
import { emptyCase } from '../src/js/case.js';
import { extraLetterById } from '../src/js/extra.js';
import { newOp } from '../src/js/case.js';

test('wording about cryptocurrency and its exchanges is noticed in any case and language', () => {
  const cases = {
    'продаж USDT через P2P на Binance': ['usdt', 'binance'],
    'Вивів крипту з біржі': ['крипту'],
    'обмін криптовалюти на гривню': ['криптовалюти'],
    'продал биткоин знакомому': ['биткоин'],
    'переказ із Bybit': ['bybit'],
    'виведення з WhiteBIT та OKX': ['whitebit', 'okx'],
    'продаж віртуальних активів': ['віртуальних активів'],
    'P2P-обмін із покупцем': ['p2p-обмін'],
    'заробіток на p2p арбітражі': ['p2p арбітражі'],
    'П2П торгівля': ['п2п торгівля'],
    'дохід від майнінгу': ['майнінгу'],
    'оплата за NFT': ['nft'],
    'продаж 0.5 BTC': ['btc'],
    'обміняв ETH': ['eth'],
    'стейблкоїни від знайомого': ['стейблкоїни'],
    'crypto withdrawal': ['crypto'],
    'гаманець MetaMask': ['metamask'],
    'виведення з криптобіржі': ['криптобіржі'],
    'поповнив криптогаманець': ['криптогаманець'],
    'займаюся крипто-трейдингом': ['крипто-трейдингом'],
    'розрахувався криптою': ['криптою'],
    'інвестую в крипто': ['крипто'],
    'cryptocurrency exchange payout': ['cryptocurrency'],
    'р2р-обмін (кирилицею)': ['р2р-обмін'],
  };
  for (const [text, words] of Object.entries(cases)) assert.deepEqual(cryptoMentions(text), words, text);
});

test('ordinary words and plain card-to-card transfers are not taken for cryptocurrency', () => {
  const clean = [
    '',
    'допомога на ремонт квартири',
    'P2P-переказ від матері',
    'переказ з картки на картку (p2p)',
    'оплата за написання скрипта для сайту',
    'опис маршруту Ethiopia tour',
    'зарплата в ТОВ «Бетон-Сервіс»',
    'курси бухгалтерів',
    'оплата за токарні роботи',
    'the method is described',
    'арбітражний керуючий Петренко',
    // Слова, що лише починаються так само: криптографія, назви компаній.
    'послуги з криптографічного захисту інформації',
    'оплата від ТОВ «Криптон»',
    'ліцензія на cryptographic library',
  ];
  for (const text of clean) assert.deepEqual(cryptoMentions(text), [], text);
  assert.deepEqual(cryptoMentions(null), []);
  assert.deepEqual(cryptoMentions(undefined), []);
});

test('a word is reported once, in the order of its first appearance', () => {
  assert.deepEqual(cryptoMentions('USDT, потім ще USDT і Binance, знову usdt'), ['usdt', 'binance']);
});

test('an answer that denies any link to cryptocurrency is not a claim about it', () => {
  assert.deepEqual(cryptoClaims('Ні, операції не пов’язані з криптовалютою.'), []);
  assert.deepEqual(cryptoClaims('Криптовалютою не займаюся.'), []);
  assert.deepEqual(cryptoClaims('Жодних операцій з віртуальними активами я не проводив.'), []);
  assert.deepEqual(cryptoClaims('Кошти не є доходом від продажу USDT'), []);
  assert.deepEqual(cryptoClaims('Це продаж USDT через Binance.'), ['usdt', 'binance']);
  assert.deepEqual(cryptoClaims('Продав USDT, документів не маю.'), ['usdt']);
  assert.deepEqual(cryptoClaims('Не маю договору. Продав USDT знайомому.'), ['usdt']);
  assert.deepEqual(cryptoClaims('Не заперечую: це був обмін криптовалюти.'), ['криптовалюти']);
  assert.deepEqual(cryptoClaims('З криптовалютою операції не пов’язані.'), []);
  assert.deepEqual(cryptoClaims('Ніколи не купував USDT і не продавав біткоїн.'), []);
  assert.deepEqual(cryptoClaims('Не можу вивести USDT.'), ['usdt']);
  assert.deepEqual(cryptoClaims('Це не євро, а USDT.'), ['usdt']);
  assert.deepEqual(cryptoClaims('Не маю документів на USDT.'), ['usdt']);
  assert.deepEqual(cryptoClaims('USDT не маю де взяти, бо продав.'), ['usdt']);
});

test('every free text of an operation is looked through, the statement line as well', () => {
  const base = { ...newOp('other'), date: '2026-10-11', amount: 20000, party: 'Іваненко Петро', note: 'повернення боргу' };
  assert.deepEqual(opCryptoClaims(base), []);
  assert.deepEqual(opCryptoClaims({ ...base, note: 'продаж USDT' }), ['usdt']);
  assert.deepEqual(opCryptoClaims({ ...base, party: 'покупець із Binance' }), ['binance']);
  assert.deepEqual(opCryptoClaims({ ...base, relation: 'криптотрейдер' }), ['криптотрейдер']);
  assert.deepEqual(opCryptoClaims({ ...base, imported: 'BINANCE*P2P 4444' }), ['binance']);
  assert.deepEqual(opCryptoClaims({ ...base, docsText: { basis_doc: 'Скриншот угоди на Bybit' } }), ['bybit']);
  assert.deepEqual(opCryptoClaims({ ...base, note: 'Операція не пов’язана з криптовалютою' }), []);
  assert.deepEqual(opCryptoClaims({ ...base, imported: 'Not BINANCE 4444' }), ['binance']);
});

test('free texts of the case outside the operations are looked through as well', () => {
  const c = emptyCase();
  assert.deepEqual(caseCryptoClaims(c), []);
  c.extraNote = 'Гроші від продажу USDT.';
  c.profile.occupationDetails = 'трейдер на Binance';
  c.profile.fop.activity = 'обмін криптовалюти';
  assert.deepEqual(caseCryptoClaims(c).map((item) => [item.step, item.label, item.words]), [
    ['final', 'Що ще варто знати банку', ['usdt']],
    ['profile', 'Уточнення', ['binance']],
  ]);
  c.who = 'fop';
  c.profile.fop.clients = 'покупці крипти';
  assert.deepEqual(caseCryptoClaims(c).map((item) => [item.label, item.words]), [
    ['Що ще варто знати банку', ['usdt']],
    ['Вид діяльності', ['криптовалюти']],
    ['Хто ваші клієнти', ['крипти']],
  ]);
  c.extraNote = 'З криптовалютою операції не пов’язані.';
  assert.equal(caseCryptoClaims(c).length, 2);
});

test('answers and attachments of an additional letter are looked through, the questions of the bank are not', () => {
  const followup = extraLetterById('followup');
  assert.deepEqual(extraCryptoClaims(followup, {}), []);
  assert.deepEqual(extraCryptoClaims(followup, undefined), []);
  assert.deepEqual(extraCryptoClaims(followup, { items: [{ question: 'Чи пов’язані операції з криптовалютою?', answer: 'Ні, не пов’язані.' }] }), []);
  assert.deepEqual(extraCryptoClaims(followup, { items: [{ question: 'Звідки кошти?', answer: 'Продав USDT на Binance.' }], attachments: ['Знімок угоди з Bybit'] }), ['usdt', 'binance', 'bybit']);
  assert.deepEqual(extraCryptoClaims(extraLetterById('extension'), { reason: 'чекаю виписку з криптобіржі', until: '2026-12-10', partial: true }), ['криптобіржі']);
  assert.deepEqual(extraCryptoClaims(extraLetterById('complaint'), { problem: 'не можу вивести USDT', sentHow: 'у чаті' }), ['usdt']);
});

test('a document named in own words is checked like any other text of the operation', () => {
  assert.deepEqual(opCryptoClaims({ ...newOp('own'), own: ['Виписка з Binance'] }), ['binance']);
  assert.deepEqual(opCryptoClaims({ ...newOp('own'), own: ['Звіт про оцінку майна'] }), []);
});

// Знахідка перевірки: теги HTML із вставленого тексту потрапляли у Word як звичайний текст.
// Сервіс тексту людини не переписує, тож тег не вирізає, а показує.
test('an HTML tag in a text is found wherever the text sits, and signs of comparison are not tags', () => {
  assert.equal(htmlTag('Переказ від <b>матері</b> на ремонт'), '<b>');
  assert.equal(htmlTag('рядок<br/>рядок'), '<br/>');
  assert.equal(htmlTag('<p class="a">Шановний клієнте</p>'), '<p class="a">');
  assert.equal(htmlTag(['без тегів', { answer: 'є </div> тут' }]), '</div>');
  assert.equal(htmlTag({ a: ['чисто'], b: 'теж чисто' }), '');
  // Знаки «менше» й «більше» в звичайному тексті тегами не є.
  assert.equal(htmlTag('сума < 5000 грн і > 1000 грн, тобто 1000<x<5000'), '');
  assert.equal(htmlTag('оплата <5 рахунків> за місяць'), '');
  assert.equal(htmlTag('пошта <olena@example.com>'), '');
  assert.equal(htmlTag(''), '');
  assert.equal(htmlTag(null), '');
  assert.equal(htmlTag(12), '');
});

// ---------- Повторна перевірка: відмову вимикали слова «без», «жодних» і «- не пов'язані» ----------

test('a sentence that affirms cryptocurrency stays a claim even with words of denial beside it', () => {
  const claims = {
    // Три фрази з повторної перевірки.
    'Продав без посередників свої USDT покупцям на Binance P2P': ['usdt', 'binance'],
    'Жодних інших надходжень крім оплати за USDT на Binance не було': ['usdt', 'binance'],
    'Надходження за продаж USDT - не пов’язані з підприємницькою діяльністю': ['usdt'],
    // Споріднені з ними.
    'Жодних інших надходжень крім оплати на Binance не було': ['binance'],
    'Надходження за USDT не пов’язані з підприємницькою діяльністю': ['usdt'],
    'Без документів продав USDT': ['usdt'],
    'Ніяких договорів на продаж USDT не укладав': ['usdt'],
    'Доходів, не пов’язаних із продажем USDT, немає': ['usdt'],
    'Крім продажу USDT, іншого доходу не було': ['usdt'],
    // Заперечення, після якого речення триває: далі може стояти саме те, що людина заперечила.
    'USDT не продавав, а купував': ['usdt'],
    'Криптовалютою не займаюся, бо все продав': ['криптовалютою'],
    'Криптовалюту не купував, отримав її в подарунок': ['криптовалюту'],
    // Заперечення лише однієї дії («не купував») сервіс приймає тільки цілим реченням: тут воно стоїть після продажу.
    'Продав USDT, і біткоїн не купував': ['usdt', 'біткоїн'],
    // «Більше не», «вже не» означає «раніше так».
    'Більше не займаюся криптовалютою': ['криптовалютою'],
    'Криптовалютою вже не займаюся': ['криптовалютою'],
    'Зараз не торгую на Binance': ['binance'],
    // «Тільки», «лише», «крім» перевертають заперечення.
    'Не продавав нічого, тільки USDT': ['usdt'],
    'Лише USDT не продавав': ['usdt'],
  };
  for (const [text, words] of Object.entries(claims)) assert.deepEqual(cryptoClaims(text), words, text);
});

test('a plain denial in a sentence of its own is still not a claim', () => {
  const denials = [
    'Операції не пов’язані з криптовалютою.',
    'Ні, операції не пов’язані з криптовалютою.',
    'Операції не пов’язані з криптовалютою чи іншими віртуальними активами.',
    'Криптовалютою не займаюся.',
    'Я криптовалютою не займаюся.',
    'Криптовалютою не займаюся і не займався.',
    'Ні, з криптовалютою не працюю.',
    'З криптовалютою мої доходи ніяк не пов’язані.',
    'Жодних операцій з криптовалютою.',
    'Жодних операцій з USDT я не проводив.',
    'Жодної криптовалюти.',
    'Розрахунки проводилися без використання криптовалюти.',
    'Не торгую на Binance.',
    'Я не купував і не продавав криптовалюту.',
    'Гроші отримав від брата. З криптовалютою операції не пов’язані.',
    'Гроші отримав від брата, з криптовалютою операції не пов’язані.',
    'Працюю програмістом і криптовалютою не займаюся.',
    'Операции не связаны с криптовалютой.',
    'Криптовалютой не занимаюсь.',
  ];
  for (const text of denials) assert.deepEqual(cryptoClaims(text), [], text);
});

test('spellings that slipped through the first check are noticed', () => {
  const cases = {
    'продав 7000USDT знайомому': ['usdt'],
    'обміняв 0.5BTC': ['btc'],
    'продаж юсдт': ['юсдт'],
    'продаж ЮСДТ': ['юсдт'],
    'вивів тезер на картку': ['тезер'],
    'продаж кріптовалюти': ['кріптовалюти'],
    'продаж криптавалюти': ['криптавалюти'],
    'вивів кріпту': ['кріпту'],
    'продав біткоін': ['біткоін'],
    'продаж цифрових активів': ['цифрових активів'],
    'токени BNB': ['bnb'],
    'TON через Telegram Wallet': ['ton', 'telegram wallet'],
    'P2P-угоди з покупцями': ['p2p-угоди'],
    'покупці на P2P': ['p2p'],
    'продав через Байнанс': ['байнанс'],
    // Kuna буває й прізвищем: біржею її робить слово поруч.
    'Kuna Exchange': ['kuna exchange'],
    'переказ від Kuna': ['kuna'],
    // Латинська літера в кириличному слові й навпаки.
    'переказ із Бiнанс': ['бiнанс'],
    'продаж USDТ': ['usdт'],
    // Латинкою, як у рядках виписки.
    'prodazh kriptovaliuty': ['kriptovaliuty'],
    'OPLATA ZA KRYPTOVALIUTU': ['kryptovaliutu'],
    'оплата в DOGE та XRP': ['doge', 'xrp'],
    'USDT TRC20': ['usdt', 'trc20'],
  };
  for (const [text, words] of Object.entries(cases)) assert.deepEqual(cryptoMentions(text), words, text);
});

test('words that only look alike are left alone', () => {
  const clean = [
    'донати під час прямих ефірів',
    'оплата з біржі фрілансу Upwork',
    'розробка токенів авторизації',
    'оплата через Apple Wallet',
    'P2P-переказ на картку',
    'отримав переказ через P2P',
    'поповнення в P2P-переказі',
    'гарний тон розмови',
    'button and Washington',
    'оплата за послуги ТОВ «Кріптон»',
    'цифровий підпис і цифрові послуги',
    'the method of the 5th grade',
    'оплата за 3 тони щебеню',
  ];
  for (const text of clean) assert.deepEqual(cryptoMentions(text), [], text);
});

test('every text of the profile that reaches the letter is looked through', () => {
  const c = emptyCase();
  c.profile.name = 'Коваленко Олена (трейдер Binance)';
  c.profile.bank = 'Біржа WhiteBIT';
  c.profile.address = 'м. Київ, офіс криптообмінника';
  // Поле рахунку йде в шапку листа так, як його вписано, тож і його читає сторож.
  c.profile.account = 'гаманець на Bybit';
  assert.deepEqual(caseCryptoClaims(c).map((item) => [item.step, item.label, item.words]), [
    ['profile', 'Прізвище, ім’я, по батькові', ['binance']],
    ['profile', 'Банк, якому відповідаєте', ['whitebit']],
    ['profile', 'Адреса проживання', ['криптообмінника']],
    ['profile', 'Рахунок (IBAN) або картка', ['bybit']],
  ]);
  // Звичайні номери рахунку й картки відмови не дають.
  for (const account of ['UA21 3223 1300 0002 6007 2335 6600 1', '4149 **** **** 1234', 'картка monobank, останні цифри 1234', '5168']) {
    const plain = emptyCase();
    plain.profile.account = account;
    assert.deepEqual(caseCryptoClaims(plain), [], account);
  }
  // Телефон, пошту й податковий номер сторож не читає навмисно: слово в адресі пошти нічого не каже про операції,
  // а відмова через «bitcoin» у назві скриньки була б помилкою.
  const contacts = emptyCase();
  contacts.profile.email = 'ivan.bitcoin@example.com';
  contacts.profile.phone = '+380 50 000 00 00';
  contacts.profile.taxId = '3012345678';
  contacts.request.number = '12/34-56';
  assert.deepEqual(caseCryptoClaims(contacts), []);
  // Але фразу, вписану в поле телефону, податкового номера, пошти чи номера запиту, сторож читає: вона піде в лист.
  contacts.profile.phone = 'продав USDT';
  contacts.profile.taxId = 'Binance';
  contacts.profile.email = 'продав usdt на bybit';
  contacts.request.number = 'продаж біткоїна';
  assert.deepEqual(caseCryptoClaims(contacts).map((item) => [item.label, item.words]), [
    ['РНОКПП', ['binance']],
    ['Телефон', ['usdt']],
    ['Електронна пошта', ['usdt', 'bybit']],
    ['Номер запиту', ['біткоїна']],
  ]);
  assert.deepEqual(headerCryptoClaims(contacts), ['binance', 'usdt', 'bybit', 'біткоїна']);
  const fop = emptyCase();
  fop.who = 'fop';
  fop.profile.fop.since = 'з 2021 року, торгую USDT';
  fop.profile.fop.place = 'онлайн, Binance P2P';
  assert.deepEqual(caseCryptoClaims(fop).map((item) => [item.label, item.words]), [
    ['Коли зареєстровано ФОП', ['usdt']],
    ['Де ведете діяльність', ['binance']],
  ]);
  // Поля іншого типу рахунку в лист не потрапляють, тож і відмови не дають.
  fop.who = 'person';
  assert.deepEqual(caseCryptoClaims(fop), []);
});

test('when the bank asks about cryptocurrency only a plain no is an answer the service writes down', () => {
  const followup = extraLetterById('followup');
  const asked = 'Чи пов’язані надходження з продажем USDT на Binance?';
  const claims = (answer) => extraCryptoClaims(followup, { items: [{ question: asked, answer }] });
  assert.deepEqual(claims('Ні, не пов’язані.'), []);
  assert.deepEqual(claims('Ні.'), []);
  assert.deepEqual(claims('Не пов’язані.'), []);
  assert.deepEqual(claims('Ні, це повернення боргу від брата.'), []);
  assert.deepEqual(claims(''), []);
  // Ствердна відповідь чи відповідь не про те: слова бере із запитання, бо у відповіді їх немає.
  assert.deepEqual(claims('Так, це мої кошти від цього продажу.'), ['usdt', 'binance']);
  assert.deepEqual(claims('Це мої кошти від цього продажу.'), ['usdt', 'binance']);
  assert.deepEqual(claims('Ні, тільки продавав.'), ['usdt', 'binance']);
  assert.deepEqual(claims('Ні, але раніше продавав.'), ['usdt', 'binance']);
  // Запитання без криптовалюти відповіді не обмежує.
  assert.deepEqual(extraCryptoClaims(followup, { items: [{ question: 'Звідки кошти?', answer: 'Це зарплата.' }] }), []);
});

test('a double negation or a question is not a denial', () => {
  assert.deepEqual(cryptoClaims('Не без участі Binance'), ['binance']);
  assert.deepEqual(cryptoClaims('Не можу сказати, що не пов’язані з USDT'), ['usdt']);
  assert.deepEqual(cryptoClaims('Чи не пов’язані операції з USDT?'), ['usdt']);
  assert.deepEqual(cryptoClaims('Хіба не продавав USDT?'), ['usdt']);
});

test('the usual ways to say that there is nothing of the kind are understood', () => {
  const denials = [
    'Немає операцій з криптовалютою.',
    'Операцій з криптовалютою немає.',
    'Операцій з криптовалютою не було.',
    'Не маю справ із криптовалютою.',
    'Не маю жодного стосунку до криптовалюти.',
    'Жодного стосунку до криптовалюти не маю.',
  ];
  for (const text of denials) assert.deepEqual(cryptoClaims(text), [], text);
  // «Не маю» про щось інше запереченням не стає.
  assert.deepEqual(cryptoClaims('Не маю документів на USDT.'), ['usdt']);
  assert.deepEqual(cryptoClaims('USDT не маю, бо продав.'), ['usdt']);
  assert.deepEqual(cryptoClaims('Немає документів на USDT.'), ['usdt']);
  assert.deepEqual(cryptoClaims('USDT немає, продав.'), ['usdt']);
});

test('a very long text is looked through in a time that does not hang the page', () => {
  const shapes = ['usdt. '.repeat(40000), 'usdt '.repeat(40000), `${' '.repeat(200000)}usdt`, 'бiнанс '.repeat(30000), `${'не '.repeat(60000)}usdt`,
    'USDT не купував. '.repeat(20000), 'Операції не пов’язані з USDT. Продав їх. '.repeat(10000), 'u s d t '.repeat(25000), 'я не купував і не продавав, '.repeat(70) + 'usdt', `${'жодних операцій з '.repeat(100)}usdt`];
  for (const text of shapes) {
    const started = performance.now();
    cryptoClaims(text);
    cryptoMentions(text);
    assert.ok(performance.now() - started < 2000, `${text.slice(0, 12)}… took ${Math.round(performance.now() - started)} ms`);
  }
});

test('the header shared by all letters is looked through for the additional letters too', () => {
  const c = emptyCase();
  assert.deepEqual(headerCryptoClaims(c), []);
  c.profile.name = 'Коваленко Олена';
  c.profile.bank = 'Біржа WhiteBIT';
  c.profile.address = 'м. Київ, вул. Binance, 1';
  // Поля поза шапкою сюди не належать: у додаткові листи вони не потрапляють.
  c.extraNote = 'продаж USDT';
  assert.deepEqual(headerCryptoClaims(c), ['whitebit', 'binance']);
  c.profile.account = 'гаманець USDT';
  assert.deepEqual(headerCryptoClaims(c), ['whitebit', 'binance', 'usdt']);
});

// ---------- Друга повторна перевірка ----------

// Критична знахідка: «Продав, а не купив USDT на Binance» читалося як заперечення, і лист про USDT продавався.
test('a denial that only sets one deal against another stays a claim', () => {
  const claims = {
    'Продав, а не купив USDT на Binance': ['usdt', 'binance'],
    'Продавав, а не купував криптовалюту': ['криптовалюту'],
    'Гривні отримав від покупців, а USDT не отримував': ['usdt'],
    'Кошти отримав як продавець і не купував USDT на Binance': ['usdt', 'binance'],
    'Не пов\'язані з криптовалютою операції з USDT': ['криптовалютою', 'usdt'],
    // Те саме двома реченнями: заперечення однієї дії, а далі сама дія без назви.
    'USDT не купував. Продавав.': ['usdt'],
    'Не купував USDT. Продав знайомому за гривні.': ['usdt'],
    'Віртуальних активів не маю. Продав усі.': ['віртуальних активів'],
    'USDT не купував. Отримав у подарунок.': ['usdt'],
    // Заперечення лише про частину грошей чи з непевністю.
    'Частина коштів не пов’язана з USDT': ['usdt'],
    'Інші надходження не пов’язані з криптовалютою': ['криптовалютою'],
    'Майже не займаюся криптовалютою': ['криптовалютою'],
    'Можливо, операції не пов’язані з USDT': ['usdt'],
    'Продав без Binance': ['binance'],
    // «Це не …, а …»: після «а» не може стояти та сама річ під іншою назвою.
    'Це не купівля USDT, а продаж': ['usdt'],
    'Це не Binance, а інша біржа': ['binance'],
    'Це не USDT, а його еквівалент у гривні': ['usdt'],
    'Це не криптовалюта, а виручка від її продажу': ['криптовалюта'],
    'Кошти не пов’язані з криптовалютою, це виручка від її продажу': ['криптовалютою'],
    'Кошти не пов’язані з криптовалютою, це гроші від продажу': ['криптовалютою'],
    'Кошти не пов’язані з криптовалютою, я її продав': ['криптовалютою'],
    // Заперечення, одразу після якого сказано про угоду з тим самим.
    'Не пов’язані з USDT; продав їх давно': ['usdt'],
    'Операції не пов’язані з криптовалютою. Вивів її на картку.': ['криптовалютою'],
  };
  for (const [text, words] of Object.entries(claims)) assert.deepEqual(cryptoClaims(text), words, text);
});

// Чесні відповіді, які сервіс приймав за згадку.
test('honest ways to say no are understood, whichever apostrophe is typed', () => {
  const denials = [
    'Операції не пов\u02BCязані з криптовалютою.',
    'Операції не пов`язані з криптовалютою.',
    'Операції не пов\u02BBязані з криптовалютою.',
    'Операції не пов\u00B4язані з криптовалютою.',
    'Операції не пов\u2018язані з криптовалютою.',
    'Віртуальних активів не маю.',
    'Не маю криптогаманців.',
    'Ні, віртуальних активів не маю.',
    'Криптовалютою не займаюся і ніколи не займалася.',
    'Це не P2P-обмін, а перекази від сина.',
    'Це не криптовалюта, а подарунок від мами.',
    'Це не криптовалюта.',
    'Кошти не пов’язані з криптовалютою, це допомога від сина.',
    'Ця операція не пов’язана з криптовалютою.',
    'Усі мої операції не пов’язані з криптовалютою.',
    'Жодна з операцій не пов’язана з криптовалютою.',
    // Заперечення однієї дії поруч зі звичайним поясненням, звідки гроші.
    'Переказ від сина на лікування. Віртуальних активів не маю.',
    'USDT не купував. Це переказ від сина.',
    'Продаж автомобіля. Криптовалюту не купував і не продавав.',
    'Це не криптовалюта, а кошти від продажу автомобіля.',
    'Надходження не пов’язані ні з криптовалютою, ні з P2P-обміном.',
    'До криптовалюти стосунку не маю.',
    'Операція не має стосунку до криптовалюти.',
    // Займенник у наступному реченні стосується названої в ньому речі, а не криптовалюти.
    'Операція не пов’язана з криптовалютою. Квартиру продав торік, гроші від її продажу поклав на депозит.',
  ];
  for (const text of denials) assert.deepEqual(cryptoClaims(text), [], text);
});

// Слова, які бувають і назвою криптовалюти, і чимось звичайним: вид тренувань, підрозділ, прізвище, університет.
test('a word that also has an ordinary meaning is lifted by a plain denial about cryptocurrency in the same text', () => {
  const lookalikes = [
    'Оплата за групові TRX-тренування.',
    'Збір на пікап для Kraken ГУР.',
    'Послуги Kraken Barbershop.',
    'Продаж речей з колекцій «Kraken» і «Solana».',
    'Стипендія ETH Zürich.',
    'Розробка P2P-платформи відеодзвінків.',
    'Переказ від KUNA OLENA.',
    'Оплата від DAI Global.',
    'Закупівля для ВТС бригади.',
  ];
  for (const text of lookalikes) {
    assert.notDeepEqual(cryptoClaims(text), [], text);
    assert.deepEqual(cryptoClaims(`${text} Операція не пов’язана з криптовалютою.`), [], text);
    assert.deepEqual(cryptoClaims(`${text} Це не криптовалюта.`), [], text);
    assert.deepEqual(cryptoClaims(text, { lifted: true }), [], text);
  }
  // Слово, яке означає лише криптовалюту, заперечення поруч не знімає: людина сама ж і написала, про що операція.
  assert.deepEqual(cryptoClaims('Продав USDT. Операція не пов’язана з криптовалютою.'), ['usdt']);
  assert.deepEqual(cryptoClaims('Вивів з Binance. Операція не пов’язана з криптовалютою.'), ['binance']);
  assert.deepEqual(cryptoClaims('Продав біткоїн.', { lifted: true }), ['біткоїн']);
  // Те саме зі словом із двома значеннями, коли поруч сказано про продаж, купівлю чи обмін: тут воно означає монету.
  assert.deepEqual(cryptoClaims('Продав TRX. Операція не пов’язана з криптовалютою.'), ['trx']);
  assert.deepEqual(cryptoClaims('Продав TRX на Binance. Операція не пов’язана з криптовалютою.'), ['trx', 'binance']);
  assert.deepEqual(cryptoClaims('Обміняв ETH на гривню. Це не криптовалюта.'), ['eth']);
  assert.deepEqual(cryptoClaims('Покупці на P2P. Операції не пов’язані з криптовалютою.'), ['p2p']);
  assert.deepEqual(cryptoClaims('Продаж ВТС. Операція не пов’язана з криптовалютою.'), ['втс']);
  // Про угоду може бути сказано й сусіднім реченням.
  assert.deepEqual(cryptoClaims('Отримав TRX. Продав на біржі. Операція не пов’язана з криптовалютою.'), ['trx']);
  // Купівля звичайної речі слова не чіпає.
  assert.deepEqual(cryptoClaims('Купівля пікапа для підрозділу Kraken. Операція не пов’язана з криптовалютою.'), []);
  assert.deepEqual(cryptoClaims('Оплата за TRX-тренування. Купив абонемент на місяць. Операція не пов’язана з криптовалютою.'), []);
  // Заперечення про одну біржу чи одну дію не каже, що слово означає щось інше.
  assert.deepEqual(cryptoClaims('Оплата за TRX. Не торгую на Binance.'), ['trx']);
  assert.deepEqual(cryptoClaims('Оплата за TRX. Криптовалюту не купував.'), ['trx', 'криптовалюту']);
  assert.equal(deniesCrypto('Операція не пов’язана з криптовалютою.'), true);
  assert.equal(deniesCrypto('Гроші від брата. З віртуальними активами операції не пов’язані.'), true);
  assert.equal(deniesCrypto('Це не криптовалюта, а подарунок від мами.'), true);
  assert.equal(deniesCrypto('Не торгую на Binance.'), false);
  assert.equal(deniesCrypto('Криптовалюту не купував.'), false);
  assert.equal(deniesCrypto('Продав криптовалюту.'), false);
  assert.equal(deniesCrypto('Повернення боргу.'), false);
  assert.equal(deniesCrypto(''), false);
  assert.equal(deniesCrypto(null), false);
});

test('names that only look like a coin are not mentions at all', () => {
  const clean = [
    'Оренда житла через Air BnB',
    'донати в P2P на мою картку',
    'переказ у P2P на картку monobank',
    'продаж майна та майнових прав',
    'передав майну частку',
    'dai un consiglio',
    'переказ від Тетері Івана',
    'я і ти в парку',
    'пункти а, б, в договору',
    'Петренко В. Т., директор',
    'ТОВ «ТОН-сервіс»',
    // Назва з «Крипто-» і крипти храму: це не розмовне «крипта».
    'Оплата від ТОВ «Крипто-Буд»',
    'Екскурсія в крипти храму',
    'реставрація крипти Успенського собору',
  ];
  for (const text of clean) assert.deepEqual(cryptoMentions(text), [], text);
  // Саме слово «крипта» лишається згадкою, і заперечення поруч його не знімає.
  assert.deepEqual(cryptoMentions('вивів крипту на картку'), ['крипту']);
  assert.deepEqual(cryptoClaims('Мої клієнти: покупці крипти. Операції не пов’язані з криптовалютою.'), ['крипти']);
});

// Написання, які проходили непоміченими.
test('unusual spellings of coins and exchanges are noticed', () => {
  const cases = {
    'продаж усдт': ['усдт'],
    'продаж тетера': ['тетера'],
    'вивів тетер': ['тетер'],
    'продав бітки': ['бітки'],
    'Продаж ВТС': ['втс'],
    'обміняв ЕТН': ['етн'],
    'вивів з ОКХ': ['окх'],
    'продаж U S D T': ['u s d t'],
    'продаж U-S-D-T': ['u-s-d-t'],
    'продаж U.S.D.T': ['u.s.d.t'],
    'продаж Б І Т К О Ї Н': ['б і т к о ї н'],
    'продаж USD\u20AE': ['usdt'],
    'покупці моїх USD\u20AE': ['usdt'],
    'продаж US\u00ADDT': ['usdt'],
    'продаж US\u200BDT': ['usdt'],
    'продаж \uFF35\uFF33\uFF24\uFF34': ['usdt'],
    'продаж DAI': ['dai'],
    'намайнене за рік': ['намайнене'],
    'намайнив за рік': ['намайнив'],
    'гаманець Метамаск': ['метамаск'],
    'торгівля на White Bit': ['white bit'],
    'Історія ордерів з White Bit': ['white bit'],
    'Wallet у Телеграмі': ['wallet у телеграмі'],
    'гаманець у Telegram': ['гаманець у telegram'],
    'Обмін P2P': ['обмін p2p'],
    'торгівля через P2P': ['торгівля через p2p'],
    'оплата 0.01 \u20BF': ['\u20BF'],
    'стейкінг монет': ['стейкінг'],
  };
  for (const [text, words] of Object.entries(cases)) assert.deepEqual(cryptoMentions(text), words, text);
});

test('a denial in the description of an operation lifts look-alike words in all its texts, the statement line as well', () => {
  const base = { ...newOp('other'), date: '2026-10-11', amount: 20000, party: 'Kraken Barbershop', note: 'Оплата за стрижку.' };
  assert.deepEqual(opCryptoClaims(base), ['kraken']);
  assert.deepEqual(opCryptoFinding(base), { words: ['kraken'], soft: true, statement: false, field: 'party' });
  assert.deepEqual(opCryptoClaims({ ...base, note: 'Оплата за стрижку. Операція не пов’язана з криптовалютою.' }), []);
  assert.deepEqual(opCryptoClaims(base, { lifted: true }), []);
  const imported = { ...newOp('other'), party: 'Олена', note: 'Переказ від сестри.', imported: 'Переказ від KUNA OLENA' };
  assert.deepEqual(opCryptoFinding(imported), { words: ['kuna'], soft: true, statement: true, field: 'many' });
  assert.deepEqual(opCryptoClaims({ ...imported, note: 'Переказ від сестри. Операція не пов’язана з криптовалютою.' }), []);
  // Назву біржі в рядку виписки заперечення не знімає.
  const exchange = { ...imported, imported: 'BINANCE*P2P 4444', note: 'Переказ. Операція не пов’язана з криптовалютою.' };
  assert.deepEqual(opCryptoFinding(exchange), { words: ['binance'], soft: false, statement: true, field: 'many' });
  assert.deepEqual(opCryptoFinding({ ...base, party: 'Іваненко', note: 'продаж USDT і TRX' }), { words: ['usdt', 'trx'], soft: false, statement: false, field: 'note' });
  assert.equal(opCryptoFinding({ ...base, party: 'Іваненко' }), null);
});

test('a denial in the closing note of the case lifts look-alike words in the fields of the profile', () => {
  const c = emptyCase();
  c.who = 'fop';
  c.profile.fop.activity = 'Групові TRX-тренування';
  c.profile.fop.place = 'зал Kraken Gym';
  assert.deepEqual(caseCryptoClaims(c).map((item) => [item.label, item.words, item.soft]), [
    ['Вид діяльності', ['trx'], true],
    ['Де ведете діяльність', ['kraken'], true],
  ]);
  c.extraNote = 'Операції не пов’язані з криптовалютою.';
  assert.deepEqual(caseCryptoClaims(c), []);
  c.profile.fop.clients = 'покупці USDT';
  assert.deepEqual(caseCryptoClaims(c).map((item) => [item.label, item.words, item.soft]), [['Хто ваші клієнти', ['usdt'], false]]);
  // Заперечення в самому полі знімає слово лише в ньому.
  const own = emptyCase();
  own.who = 'fop';
  own.profile.fop.activity = 'Групові TRX-тренування. З криптовалютою діяльність не пов’язана.';
  own.profile.fop.place = 'зал Kraken Gym';
  assert.deepEqual(caseCryptoClaims(own).map((item) => item.label), ['Де ведете діяльність']);
});

// Критична знахідка: «Ні, продавав.» на запитання банку про USDT доходило до Word.
test('when the bank asks about cryptocurrency an answer that names another deal after the no is not written down', () => {
  const followup = extraLetterById('followup');
  const claims = (question, answer) => extraCryptoClaims(followup, { items: [{ question, answer }] });
  const bought = 'Чи купували ви USDT?';
  for (const answer of [
    'Ні, продавав.',
    'Не купував. Продавав.',
    'Ні, продаю.',
    'Ні, отримав у подарунок.',
    'Ні, це я продавав.',
    'Ні, це кошти від продажу.',
    'Ні, це кошти від їх продажу.',
    'Ні, не купував продавав',
    'Ні, вивів на картку.',
    'Ні, не купував, отримав від знайомого.',
    'Ні, не купував, а міняв.',
    // «Не знаю» чи «не зовсім» відповіддю «ні» не є.
    'Не знаю.',
    'Не зовсім.',
    'Ні, не пов’язані, я їх тримаю.',
  ]) assert.deepEqual(claims(bought, answer), ['usdt'], answer);
  assert.deepEqual(claims('Чи пов’язані надходження з P2P-обміном віртуальних активів?', 'Ні, продаю.'), ['p2p-обміном', 'віртуальних активів']);
  for (const answer of [
    'Ні.',
    'Ні, не купував.',
    'Ні, не купував і не продавав.',
    'Ні, ніколи.',
    'Ні, USDT не купував.',
    'Ні, віртуальних активів не маю.',
    'Ні, це повернення боргу від брата.',
    'Ні, це кошти від продажу автомобіля.',
    'Ні, не пов’язані. Це переказ від сина на лікування.',
    'Ні, з криптовалютою не пов’язані, це допомога від мами.',
    'Ні, кошти надійшли від брата.',
  ]) assert.deepEqual(claims(bought, answer), [], answer);
});

test('a denial in a letter lifts look-alike words in its other fields', () => {
  const complaint = extraLetterById('complaint');
  assert.deepEqual(extraCryptoClaims(complaint, { problem: 'Банк не проводить оплату за TRX-тренування.', sentHow: 'у чаті' }), ['trx']);
  assert.deepEqual(extraCryptoClaims(complaint, { problem: 'Банк не проводить оплату за TRX-тренування. Операція не пов’язана з криптовалютою.', sentHow: 'у чаті' }), []);
  const followup = extraLetterById('followup');
  assert.deepEqual(extraCryptoClaims(followup, { items: [{ question: 'Звідки кошти?', answer: 'Оплата за стрижку. Операція не пов’язана з криптовалютою.' }], attachments: ['Договір з Kraken Barbershop'] }), []);
  assert.deepEqual(extraCryptoClaims(followup, { items: [{ question: 'Звідки кошти?', answer: 'Оплата за стрижку.' }], attachments: ['Договір з Kraken Barbershop'] }), ['kraken']);
  const c = emptyCase();
  c.profile.address = 'м. Київ, вул. Solana, 1';
  assert.deepEqual(headerCryptoClaims(c), ['solana']);
  assert.deepEqual(headerCryptoClaims(c, { lifted: true }), []);
});

// ---------- Підключення нового правила до екранів ----------

// Знахідка другої повторної перевірки: рядок виписки «Переказ від KUNA OLENA» давав відмову. Людина з таким прізвищем
// отримала б її в кожному листі, а в листі без вільних полів не мала б і де її зняти.
test('a name that only looks like a coin or an exchange is not a claim in the field for the name', () => {
  const c = emptyCase();
  for (const name of ['Куна Олена Петрівна', 'Солана Марія Іванівна', 'Kraken Олег']) {
    c.profile.name = name;
    assert.deepEqual(headerCryptoClaims(c), [], name);
    assert.deepEqual(caseCryptoClaims(c), [], name);
  }
  // Слово, яке означає лише криптовалюту, лишається твердженням і в цьому полі.
  c.profile.name = 'Куна Олена, біткоїн';
  assert.deepEqual(headerCryptoClaims(c), ['біткоїн']);
  // Розповідь про угоду теж: тоді й слово з двома значеннями читається як назва біржі.
  c.profile.name = 'Куна Олена, продаю USDT';
  assert.deepEqual(headerCryptoClaims(c), ['куна', 'usdt']);
  // В інших полях шапки таке слово лишається зауваженням: банк чи адресу так називають рідко.
  c.profile.name = 'Коваленко Олена';
  c.profile.bank = 'Kraken';
  assert.deepEqual(headerCryptoClaims(c), ['kraken']);
});

test('a sentence that denies the link counts as an answer to the question of the bank about cryptocurrency', () => {
  for (const text of ['Операції не пов’язані з криптовалютою.', 'Операції не пов’язані з P2P-обміном.', 'USDT не купував і не продавав.', 'Це не криптовалюта, а подарунок від мами.', 'Переказ від сина. Віртуальних активів не маю.']) {
    assert.equal(answersCrypto(text), true, text);
  }
  for (const text of ['', null, 'Повернення боргу.', 'Продав USDT.', 'Продав, а не купив USDT.', 'USDT не купував. Продавав.']) {
    assert.equal(answersCrypto(text), false, String(text));
  }
});

test('the page of letters learns what was found in a letter and whether one sentence of denial would lift it', () => {
  const complaint = extraLetterById('complaint');
  const followup = extraLetterById('followup');
  const c = emptyCase();
  c.profile.name = 'Коваленко Олена';
  c.profile.bank = 'ПриватБанк';
  assert.equal(letterCryptoFinding(c, complaint, { problem: 'Не можу сплатити оренду.' }), null);
  assert.deepEqual(letterCryptoFinding(c, complaint, { problem: 'Банк не проводить оплату за TRX-тренування.' }), { words: ['trx'], soft: true, asked: false, fields: [] });
  assert.equal(letterCryptoFinding(c, complaint, { problem: 'Банк не проводить оплату за TRX-тренування. Операції не пов’язані з криптовалютою.' }), null);
  assert.deepEqual(letterCryptoFinding(c, complaint, { problem: 'Банк затримав кошти від продажу USDT.' }), { words: ['usdt'], soft: false, asked: false, fields: [] });
  // Запитання банку про криптовалюту з відповіддю, яка не є запереченням.
  assert.deepEqual(letterCryptoFinding(c, followup, { items: [{ question: 'Чи купували ви USDT?', answer: 'Так.' }] }), { words: ['usdt'], soft: false, asked: true, fields: [] });
  assert.equal(letterCryptoFinding(c, followup, { items: [{ question: 'Чи купували ви USDT?', answer: 'Ні, не купував і не продавав.' }] }), null);
  // Слово в шапці: поле названо, щоб сторінка сказала, де його виправити. Заперечення в листі таке слово знімає.
  c.profile.address = 'м. Київ, вул. Solana, 1';
  assert.deepEqual(letterCryptoFinding(c, complaint, { problem: 'Не можу сплатити оренду.' }), { words: ['solana'], soft: true, asked: false, fields: ['Адреса проживання'] });
  assert.equal(letterCryptoFinding(c, complaint, { problem: 'Не можу сплатити оренду. Операції не пов’язані з криптовалютою.' }), null);
  c.profile.bank = 'Біржа WhiteBIT';
  assert.deepEqual(letterCryptoFinding(c, complaint, {}), { words: ['whitebit', 'solana'], soft: false, asked: false, fields: ['Банк, якому відповідаєте', 'Адреса проживання'] });
});

// Критична знахідка третьої повторної перевірки: з телефона апостроф часто не ставлять, і речення, яке радить сам сайт,
// без апострофа давало відмову. Слова-обходи від цього відмовою бути не перестають.
test('the denial the site itself suggests works when typed without the apostrophe', () => {
  for (const text of ['Операції не повязані з криптовалютою.', 'Операція не повязана з криптовалютою.', 'Мої операції не мають звязку з криптовалютою.']) {
    assert.equal(answersCrypto(text), true, text);
  }
  assert.deepEqual(cryptoClaims('Операції не повязані з криптовалютою.'), []);
  const c = emptyCase();
  c.situations = ['fund'];
  c.ops = [{ ...newOp('fund'), id: 'a', note: 'Збір на реабілітацію, частину переказали через Kraken' }];
  c.extraNote = 'Операції не повязані з криптовалютою.';
  assert.deepEqual(caseCryptoClaims(c), []);
  assert.notDeepEqual(cryptoClaims('Продав USDT, операції повязані з криптовалютою.'), []);
});

// Важлива знахідка 2 третьої повторної перевірки: розмовних назв криптовалюти у словнику не було,
// а «інших операцій з криптовалютою не було» вважалося запереченням, хоч каже якраз протилежне.
test('slang names of cryptocurrency are cryptocurrency, and «no other operations» is not a denial', () => {
  for (const text of ['Продаж стейблів покупцям', 'Продав стейбли через бота в Телеграмі', 'Продаж криптухи покупцям', 'Продаж коїнів', 'Продаж крипт. активів', 'Продаж ЮЕСДІТІ', 'Продав юсд-т', 'Продав віртуалки']) {
    assert.notDeepEqual(cryptoClaims(text), [], text);
  }
  for (const text of ['Жодних інших операцій з криптовалютою не проводив', 'Інших операцій з криптовалютою не було', 'Других операций с криптовалютой не было']) {
    assert.equal(answersCrypto(text), false, text);
  }
  // Звичайні слова лишаються звичайними.
  for (const text of ['Стабільний дохід від оренди', 'Оплата за віртуальний сервер', 'Криптографічний захист сайту: оплата за роботу']) {
    assert.deepEqual(cryptoClaims(text), [], text);
  }
  assert.equal(answersCrypto('Операцій з криптовалютою не було.'), true);
});

// Знахідка третьої повторної перевірки: чесні заперечення своїми словами давали відмову.
test('honest denials in a person\'s own words are accepted', () => {
  const honest = [
    'Це перекази від сина, а не P2P-обмін.',
    'Гроші — допомога сина, не криптовалюта.',
    'Це зарплата, а не криптовалюта і не P2P-обмін.',
    'Операція не пов’язана з купівлею чи продажем криптовалюти.',
    'Переказ від сина на лікування (операція не пов’язана з криптовалютою).',
  ];
  for (const text of honest) {
    assert.deepEqual(cryptoClaims(text), [], text);
    assert.equal(answersCrypto(text), true, text);
  }
  const loud = [
    'Продав монети, а не USDT.',
    'Це кошти від їх продажу, а не криптовалюта.',
    'Продав, а не купив USDT.',
    'Це продаж, не криптовалюта.',
    'Операція не пов’язана з купівлею чи продажем криптовалюти. Отримав USDT у подарунок.',
    'Продав USDT (операція не пов’язана з криптовалютою).',
  ];
  for (const text of loud) assert.notDeepEqual(cryptoClaims(text), [], text);
});

// Знахідка третьої повторної перевірки: назва з двозначним словом поруч зі словом про угоду заводила чесну людину в глухий кут.
test('a dual-meaning word that is plainly a name stays liftable by a direct denial', () => {
  const denial = ' Операція не пов’язана з криптовалютою.';
  const names = [
    'Оплата від Solana Labs за розробку авторизації з JWT-токенами.',
    'Грант ETH Zurich на дослідження; частину коштів продав на міжбанку.',
    'Оплата через P2P-платформу Upwork (біржа фрілансерів).',
    'Оплата від Kraken Digital Ltd за розробку модуля обміну даними.',
    'Продаж свічок колекції «Solana» покупцям через Instagram.',
    'Купив TRX-петлі для тренувань бійців підрозділу.',
  ];
  for (const text of names) {
    assert.notDeepEqual(cryptoClaims(text), [], text);
    assert.deepEqual(cryptoClaims(text + denial), [], text);
  }
  const coins = [
    'Отримав TRX. Продав на біржі.',
    'Продаж TRX покупцям.',
    'Купив TRX на біржі.',
    'Продав «Solana» покупцям.',
    'Продав ETH Solana.',
    'Продав TRX-токени покупцям.',
  ];
  for (const text of coins) assert.notDeepEqual(cryptoClaims(text + denial), [], text);
});

test('a dual-meaning word after «принтом», «бренду», «компанії» is a name', () => {
  const denial = ' Операція не пов’язана з криптовалютою.';
  for (const text of ['Продала худі з принтом Kraken.', 'Продаж кросівок бренду Solana.', 'Оплата від компанії Kraken за продаж меблів.']) {
    assert.notDeepEqual(cryptoClaims(text), [], text);
    assert.deepEqual(cryptoClaims(text + denial), [], text);
  }
  assert.notDeepEqual(cryptoClaims('Продав брату Solana.' + denial), []);
});
