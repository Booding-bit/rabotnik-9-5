import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRequest, findRequestRef } from '../src/js/request.js';

const DOCS_REQUEST = 'Шановний клієнте! Відповідно до вимог законодавства у сфері фінансового моніторингу просимо протягом 3 (трьох) робочих днів надати документи, що підтверджують джерела походження коштів, зарахованих на ваш рахунок у період з 01.10.2026 по 31.10.2026, а також пояснення щодо економічної суті цих операцій. Документи можна надіслати в чаті підтримки або подати у відділенні. У разі ненадання документів банк буде змушений відмовити в обслуговуванні.';

test('a request for documents is recognised with its topics', () => {
  const r = analyzeRequest(DOCS_REQUEST);
  assert.equal(r.empty, false);
  assert.equal(r.kind, 'documents');
  for (const topic of ['origin', 'operations', 'documents', 'warning']) {
    assert.ok(r.topics.includes(topic), `topic ${topic} expected in ${r.topics}`);
  }
});

test('a deadline in working days is read, and the period of operations is not mistaken for it', () => {
  const r = analyzeRequest(DOCS_REQUEST);
  assert.deepEqual(r.deadline, { mode: 'workdays', days: 3 });
});

test('the channels named by the bank are found', () => {
  const r = analyzeRequest(DOCS_REQUEST);
  assert.deepEqual(r.channels, ['chat', 'branch']);
});

test('a warning about refusal is not treated as a decision to end the relationship', () => {
  assert.equal(analyzeRequest(DOCS_REQUEST).kind, 'documents');
});

test('a stated date becomes the deadline', () => {
  const r = analyzeRequest('Просимо до 05.12.2026 надати довідку про доходи та пояснити мету переказів від фізичних осіб.');
  assert.deepEqual(r.deadline, { mode: 'date', date: '2026-12-05' });
  assert.equal(r.kind, 'documents');
  assert.ok(r.topics.includes('income'));
  assert.ok(r.topics.includes('operations'));
});

test('a date written with a month name is read', () => {
  const r = analyzeRequest('Документи необхідно надати не пізніше 3 грудня 2026 року.');
  assert.deepEqual(r.deadline, { mode: 'date', date: '2026-12-03' });
});

test('a notice about transfer limits is its own kind', () => {
  const r = analyzeRequest('Банк інформує вас про зміну лімітів на перекази по Україні: сума ліміту становить 100 тис. грн на місяць. Щоб збільшити ліміт, надайте документи, що підтверджують доходи.');
  assert.equal(r.kind, 'limit');
  assert.ok(r.topics.includes('limit'));
  assert.equal(r.deadline, null);
});

test('a decision to end the relationship is recognised with its calendar deadline', () => {
  const r = analyzeRequest('Увага! Банком прийнято рішення про відмову від підтримання ділових відносин. Протягом 30 календарних днів зверніться до відділення із заявою про перерахування залишку коштів.');
  assert.equal(r.kind, 'termination');
  assert.deepEqual(r.deadline, { mode: 'calendar', days: 30 });
  assert.deepEqual(r.channels, ['branch']);
});

test('a request to update the questionnaire is a profile request, not a documents request', () => {
  const r = analyzeRequest('Просимо оновити анкетні дані: актуалізуйте інформацію про місце роботи та джерела доходів у застосунку.');
  assert.equal(r.kind, 'profile');
  assert.ok(r.topics.includes('profile'));
  assert.deepEqual(r.channels, ['app']);
});

test('a refused cash order is recognised', () => {
  const r = analyzeRequest('По заявці на суму 200 000 UAH просимо надати документи про походження коштів і повторити замовлення.');
  assert.equal(r.kind, 'cash');
  assert.ok(r.topics.includes('origin'));
});

test('a block without any request is recognised', () => {
  const r = analyzeRequest('Операції за вашою карткою тимчасово призупинено. Зверніться до банку.');
  assert.equal(r.kind, 'block');
});

test('number words and other deadline forms are read', () => {
  assert.deepEqual(analyzeRequest('Надайте пояснення у п’ятиденний строк.').deadline, { mode: 'calendar', days: 5 });
  assert.deepEqual(analyzeRequest('Відповідь очікуємо впродовж семи календарних днів.').deadline, { mode: 'calendar', days: 7 });
  assert.deepEqual(analyzeRequest('Надайте документи протягом 2-х банківських днів.').deadline, { mode: 'workdays', days: 2 });
  assert.deepEqual(analyzeRequest('Просимо надати відповідь протягом 10 днів.').deadline, { mode: 'calendar', days: 10 });
});

test('a period of operations alone gives no deadline', () => {
  const r = analyzeRequest('Просимо пояснити операції за період з 01.09.2026 до 30.09.2026.');
  assert.equal(r.deadline, null);
});

test('empty or unrelated text gives an empty result', () => {
  const empty = analyzeRequest('   ');
  assert.equal(empty.empty, true);
  assert.equal(empty.kind, 'unknown');
  assert.deepEqual(empty.topics, []);
  assert.equal(empty.deadline, null);
  const other = analyzeRequest('Вітаємо з днем народження! Даруємо кешбек.');
  assert.equal(other.empty, false);
  assert.equal(other.kind, 'unknown');
});

test('upper case and typographic apostrophes do not hide the meaning', () => {
  const r = analyzeRequest('ПРОСИМО НАДАТИ ДОКУМЕНТИ, ЩО ПІДТВЕРДЖУЮТЬ ДЖЕРЕЛА ПОХОДЖЕННЯ КОШТІВ, ПРОТЯГОМ ПʼЯТИ РОБОЧИХ ДНІВ.');
  assert.equal(r.kind, 'documents');
  assert.deepEqual(r.deadline, { mode: 'workdays', days: 5 });
});

test('a decision is recognised in the active voice and other common wordings', () => {
  for (const text of [
    'Банк прийняв рішення про відмову від підтримання ділових відносин.',
    'Банк ухвалив рішення відмовитися від підтримання ділових відносин.',
    'Повідомляємо, що банк відмовляється від підтримання ділових відносин з вами.',
    'Повідомляємо, що на підставі ст. 15 Закону банк відмовляється від підтримання ділових відносин.',
    'Повідомляємо, що договір буде розірвано, а рахунки закрито через 30 днів.',
  ]) {
    assert.equal(analyzeRequest(text).kind, 'termination', text);
  }
});

test('a warning about a possible refusal is not a decision', () => {
  for (const text of [
    'Просимо надати документи, що підтверджують джерела походження коштів. Повідомляємо, що у разі ненадання документів банк буде змушений відмовитися від підтримання ділових відносин.',
    'Просимо надати документи про походження коштів. Повідомляємо, що банк має право відмовитися від підтримання ділових відносин.',
    'Просимо надати документи про походження коштів, інакше банк може прийняти рішення про відмову від підтримання ділових відносин.',
  ]) {
    assert.equal(analyzeRequest(text).kind, 'documents', text);
  }
});

test('a question about a politically exposed person is recognised as its own topic', () => {
  for (const text of [
    'Просимо надати документи, що підтверджують джерела статків, оскільки ви є політично значущою особою.',
    'Банк встановив, що ви належите до національних публічних діячів, членів їх сімей або пов’язаних осіб.',
    'У зв’язку зі статусом PEP просимо оновити анкету.',
    'Ви є РЕР, тому просимо надати декларацію.',
    'Клієнт виконує визначні публічні функції.',
  ]) {
    assert.ok(analyzeRequest(text).topics.includes('pep'), text);
  }
  // Запит про джерела статків лишається й запитом про походження коштів.
  assert.ok(analyzeRequest('Ви є політично значущою особою: надайте документи про джерела статків.').topics.includes('origin'));
});

test('ordinary requests and words that only contain the same letters carry no such topic', () => {
  for (const text of [
    DOCS_REQUEST,
    'Просимо пояснити платіж за peppermint-чай та суть цієї операції.',
    'Це прерогатива банку: просимо надати документи.',
    'Публічна оферта розміщена на сайті.',
  ]) {
    assert.equal(analyzeRequest(text).topics.includes('pep'), false, text);
  }
});

test('cryptocurrency in the message of the bank is its own topic', () => {
  for (const text of [
    'Просимо пояснити надходження, пов’язані з продажем USDT.',
    'Операції мають ознаки P2P-торгівлі віртуальними активами.',
    'Чи здійснюєте ви операції з криптовалютою?',
    'Надходження від користувачів Binance просимо пояснити.',
  ]) {
    assert.ok(analyzeRequest(text).topics.includes('crypto'), text);
  }
  assert.equal(analyzeRequest(DOCS_REQUEST).topics.includes('crypto'), false);
  assert.equal(analyzeRequest('Просимо пояснити надходження від ТОВ «Крипторі» та ethernet-послуги.').topics.includes('crypto'), false);
});

test('transfers between cards are named by banks as P2P, and that alone is not cryptocurrency', () => {
  const r = analyzeRequest('Просимо пояснити P2P-перекази від фізичних осіб за жовтень.');
  assert.ok(r.topics.includes('p2p'));
  assert.equal(r.topics.includes('crypto'), false);
  assert.ok(analyzeRequest('Перевищено ліміт на р2р перекази.').topics.includes('p2p'), 'cyrillic letters in the abbreviation');
  assert.ok(analyzeRequest('Зафіксовано п2п-перекази.').topics.includes('p2p'));
  assert.equal(analyzeRequest(DOCS_REQUEST).topics.includes('p2p'), false);
  assert.equal(analyzeRequest('Договір № AP2P-17 просимо надати.').topics.includes('p2p'), false);
});

// Знахідка перевірки: «операції обмежено» сервіс не розпізнавав, бо чекав іншого порядку слів.
test('a restriction is recognised however the bank orders the words', () => {
  const blocked = [
    'Шановний клієнте! Операції за вашим рахунком обмежено.',
    'Операції обмежено до надання документів.',
    'Доступ до рахунку тимчасово обмежено.',
    'Видаткові операції за карткою тимчасово обмежені.',
    'Банк обмежив проведення операцій за вашими рахунками.',
    'На ваш рахунок встановлено обмеження.',
    'Обмежено проведення видаткових операцій.',
  ];
  for (const text of blocked) {
    const r = analyzeRequest(text);
    assert.ok(r.topics.includes('block'), text);
  }
  assert.equal(analyzeRequest('Операції за вашим рахунком обмежено.').kind, 'block');
  // Попередження про можливе обмеження обмеженням не є.
  for (const text of [
    'У разі ненадання документів банк може обмежити операції за рахунком.',
    'Якщо документи не надійдуть, банк буде змушений обмежити обслуговування.',
    'Просимо надати документи. Обмежень за рахунком немає.',
  ]) {
    assert.equal(analyzeRequest(text).kind === 'block', false, text);
  }
});

test('the number and the date of the request are found when the bank names them', () => {
  assert.deepEqual(findRequestRef('Запит № 45/12 від 30.11.2026. Просимо надати документи.'), { number: '45/12', date: '2026-11-30' });
  assert.deepEqual(findRequestRef('Шановний клієнте! Надсилаємо запит банку №БТ-2026/11-0457 від 05.11.26 р.'), { number: 'БТ-2026/11-0457', date: '2026-11-05' });
  assert.deepEqual(findRequestRef('Лист від 30.11.2026 № 45/12 щодо надання документів'), { number: '45/12', date: '2026-11-30' });
  assert.deepEqual(findRequestRef('Вих. № 101-7 від 03/11/2026'), { number: '101-7', date: '2026-11-03' });
  assert.deepEqual(findRequestRef('Запрос № 45/12 от 30.11.2026'), { number: '45/12', date: '2026-11-30' });
});

test('a number without a date and a date without a number are found on their own', () => {
  assert.deepEqual(findRequestRef('Запит № 45/12. Просимо надати пояснення.'), { number: '45/12', date: '' });
  assert.deepEqual(findRequestRef('На виконання запиту від 30.11.2026 просимо надати документи'), { number: '', date: '2026-11-30' });
  // Крапка в кінці речення не є частиною номера.
  assert.equal(findRequestRef('Повідомлення № 77-к.').number, '77-к');
});

test('a law, a contract and a period are not taken for the number and the date of the request', () => {
  const law = 'Відповідно до Закону України від 06.12.2019 № 361-IX просимо надати документи на запит банку.';
  assert.equal(findRequestRef(law), null);
  assert.equal(findRequestRef('за договором № 123 від 01.02.2020 надійшли кошти'), null);
  assert.equal(findRequestRef('операції за період з 01.10.2026 по 31.10.2026'), null);
  assert.equal(findRequestRef('Запит від 31.02.2026'), null);
  assert.equal(findRequestRef(''), null);
  assert.equal(findRequestRef(null), null);
});

test('a number of the request longer than the letter can hold is not offered', () => {
  assert.equal(findRequestRef(`Запит № ${'1'.repeat(61)} від 30.11.2026`), null);
});

// Знахідка другої повторної перевірки: попередження «буде обмежено», «може призупинити», «можливе блокування»
// розбір читав як обмеження, яке вже діє, і радив просити банк його зняти.
test('a warning about a possible restriction is not read as a restriction that is already in force', () => {
  const warnings = [
    'У разі ненадання документів у зазначений строк операції за рахунком буде обмежено.',
    'У разі ненадання відповіді обслуговування буде призупинено.',
    'Звертаємо увагу, що банк може призупинити обслуговування.',
    'Банк залишає за собою право призупинити проведення операцій.',
    'Можливе блокування рахунку.',
    'Без документів рахунок може бути заблоковано.',
    'Якщо пояснень не буде, банк призупиняє обслуговування рахунку.',
    'Просимо надати документи до 10.12.2026, інакше рахунок буде заблоковано.',
  ];
  for (const text of warnings) {
    const r = analyzeRequest(text);
    assert.equal(r.topics.includes('block'), false, text);
    assert.equal(r.kind === 'block', false, text);
  }
  // Обмеження, яке вже діє, лишається обмеженням і поруч з умовою чи обіцянкою його зняти.
  const blocked = [
    'Операції за вашою карткою тимчасово призупинено. Зверніться до банку.',
    'Рахунок заблоковано до надання документів.',
    'Банк призупинив обслуговування вашого рахунку.',
    'Банк був змушений призупинити проведення операцій за рахунком.',
    'Операції за рахунком обмежено, у разі надання документів обмеження буде знято.',
    'Операції за рахунком обмежено. У разі ненадання документів банк може відмовити в обслуговуванні.',
    'Видаткові операції заблоковано, і вони будуть доступні після перевірки.',
  ];
  for (const text of blocked) assert.ok(analyzeRequest(text).topics.includes('block'), text);
});

// Знахідка другої повторної перевірки: «Банк встановив обмеження» розбір не впізнавав, бо чекав «встановлено обмеження».
test('a bank that says it has set a restriction is understood whichever verb it uses', () => {
  for (const text of [
    'Банк встановив обмеження на видаткові операції.',
    'Банк наклав обмеження на рахунок.',
    'Банк запровадив обмеження на проведення операцій.',
    'Банк застосував обмеження щодо вашої картки.',
    'Ми ввели обмеження на операції за карткою.',
  ]) {
    assert.ok(analyzeRequest(text).topics.includes('block'), text);
  }
  assert.equal(analyzeRequest('Банк може встановити обмеження на видаткові операції.').topics.includes('block'), false);
});

test('everyday wordings of a restriction in force are recognised', () => {
  const blocked = [
    'Банк встановив тимчасове обмеження на проведення видаткових операцій за вашим рахунком.',
    'Встановлено тимчасове обмеження на видаткові операції.',
    'Ми тимчасово обмежили можливість проведення видаткових операцій за карткою.',
    'Банк обмежив ваше право розпоряджатися коштами на рахунку.',
    'Банк був змушений тимчасово обмежити обслуговування вашого рахунку. Зверніться у відділення.',
    'Обслуговування рахунку тимчасово зупинено.',
    'Обмеження діятиме до надання документів.',
    'Банк обмежує видаткові операції за вашим рахунком до отримання пояснень.',
  ];
  for (const text of blocked) {
    const r = analyzeRequest(text);
    assert.ok(r.topics.includes('block'), text);
    assert.notEqual(r.kind, 'unknown', text);
  }
  const notYet = [
    'Банк буде змушений обмежити обслуговування рахунку.',
    'Банк має право встановити тимчасове обмеження на операції.',
    'Банк може тимчасово обмежити можливість проведення операцій.',
    'У разі ненадання документів банк обмежує видаткові операції.',
  ];
  for (const text of notYet) assert.equal(analyzeRequest(text).topics.includes('block'), false, text);
});

test('a bank that says there is no restriction is not read as a restriction', () => {
  const free = [
    'Привіт! Це не блокування рахунку: нам потрібні документи, що підтверджують джерела походження коштів.',
    'Операції за рахунком не обмежено. Просимо надати документи про джерела походження коштів.',
    'Рахунок не заблоковано, але просимо надати пояснення щодо операцій.',
    'Це не є блокуванням рахунку. Просимо надати документи.',
    'Обслуговування триває без обмеження операцій, просимо надати документи.',
  ];
  for (const text of free) {
    const r = analyzeRequest(text);
    assert.equal(r.topics.includes('block'), false, text);
    assert.notEqual(r.kind, 'block', text);
  }
  assert.ok(analyzeRequest('Документи не надано, тому операції за рахунком обмежено.').topics.includes('block'));
});

test('a denial in the first half of a sentence does not hide a restriction named after «але»', () => {
  for (const text of ['Рахунок не заблоковано, але видаткові операції обмежено.', 'Це не блокування рахунку, проте операції за карткою тимчасово обмежено.']) {
    assert.ok(analyzeRequest(text).topics.includes('block'), text);
  }
  assert.equal(analyzeRequest('Рахунок не заблоковано, але просимо надати документи.').topics.includes('block'), false);
});
