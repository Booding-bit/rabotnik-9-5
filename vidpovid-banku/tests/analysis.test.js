import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDeadline, describeDeadline, buildAnalysis, sourceRef, reasonLetterFits } from '../src/js/analysis.js';
import { demoCase } from '../src/js/demo.js';
import { emptyCase, normalizeCase } from '../src/js/case.js';

const TODAY = '2026-11-28'; // субота

function person() {
  return demoCase('person', TODAY);
}

test('the deadline is taken from the text of the bank when the bank named it', () => {
  const d = resolveDeadline(person(), TODAY);
  assert.equal(d.deadline, '2026-12-02');
  assert.equal(d.source, 'text');
  assert.equal(d.basis, 'workdays');
  assert.equal(d.days, 3);
  assert.equal(d.daysLeft, 4);
  assert.equal(d.status, 'ok');
});

test('a deadline entered by hand wins over the text', () => {
  const c = person();
  c.request.deadlineMode = 'date';
  c.request.deadlineDate = '2026-12-10';
  const byDate = resolveDeadline(c, TODAY);
  assert.equal(byDate.deadline, '2026-12-10');
  assert.equal(byDate.source, 'manual');
  c.request.deadlineMode = 'calendar';
  c.request.deadlineDays = 5;
  const byDays = resolveDeadline(c, TODAY);
  assert.equal(byDays.deadline, '2026-12-02');
  assert.equal(byDays.basis, 'calendar');
  assert.equal(byDays.days, 5);
  assert.equal(byDays.source, 'manual');
});

test('when the bank named no deadline the shortest usual one is assumed and marked as such', () => {
  const c = person();
  c.request.text = 'Просимо надати документи про походження коштів.';
  const d = resolveDeadline(c, TODAY);
  assert.equal(d.deadline, '2026-12-01');
  assert.equal(d.latest, '2026-12-04');
  assert.equal(d.assumed, true);
  assert.equal(d.source, 'assumed');
  c.request.text = person().request.text;
  c.request.deadlineMode = 'unknown';
  assert.equal(resolveDeadline(c, TODAY).source, 'assumed');
});

test('without the date of receipt a deadline in days cannot be computed', () => {
  const c = person();
  c.request.received = '';
  assert.equal(resolveDeadline(c, TODAY), null);
  c.request.deadlineMode = 'date';
  c.request.deadlineDate = '2026-12-10';
  assert.equal(resolveDeadline(c, TODAY).deadline, '2026-12-10');
  assert.equal(resolveDeadline(emptyCase(), TODAY), null);
});

test('a comfortable deadline is described calmly with the basis of the calculation', () => {
  assert.deepEqual(describeDeadline(resolveDeadline(person(), TODAY), TODAY), {
    tone: 'ok',
    headline: 'Відповісти треба не пізніше 02.12.2026: лишилося 4 дні',
    details: ['Банк дав 3 робочі дні від дати отримання запиту.', 'Святкові дні в розрахунку не враховано.'],
    advice: '',
    src: [],
  });
});

test('a close deadline is a warning and the number of days is declined', () => {
  const c = person();
  c.request.deadlineMode = 'date';
  c.request.deadlineDate = '2026-11-30';
  const twoDays = describeDeadline(resolveDeadline(c, TODAY), TODAY);
  assert.equal(twoDays.tone, 'warn');
  assert.equal(twoDays.headline, 'Відповісти треба не пізніше 30.11.2026: лишилося 2 дні');
  assert.deepEqual(twoDays.details, ['Цю дату ви вказали самі.']);
  assert.equal(twoDays.advice, 'Якщо не встигаєте зібрати всі документи, надішліть те, що вже є, і письмово попросіть банк продовжити строк.');
  c.request.deadlineDate = '2026-11-29';
  assert.equal(describeDeadline(resolveDeadline(c, TODAY), TODAY).headline, 'Відповісти треба не пізніше 29.11.2026: лишився 1 день');
  c.request.deadlineDate = '2026-12-19';
  assert.equal(describeDeadline(resolveDeadline(c, TODAY), TODAY).headline, 'Відповісти треба не пізніше 19.12.2026: лишився 21 день');
  c.request.deadlineDate = '2026-12-03';
  assert.equal(describeDeadline(resolveDeadline(c, TODAY), TODAY).headline, 'Відповісти треба не пізніше 03.12.2026: лишилося 5 днів');
});

test('today and a missed deadline are urgent', () => {
  const c = person();
  c.request.deadlineMode = 'date';
  c.request.deadlineDate = TODAY;
  const today = describeDeadline(resolveDeadline(c, TODAY), TODAY);
  assert.equal(today.tone, 'danger');
  assert.equal(today.headline, 'Відповісти треба сьогодні');
  assert.equal(today.advice, 'Якщо не встигаєте зібрати всі документи, надішліть те, що вже є, і письмово попросіть банк продовжити строк.');
  c.request.deadlineDate = '2026-11-25';
  const overdue = describeDeadline(resolveDeadline(c, TODAY), TODAY);
  assert.equal(overdue.tone, 'danger');
  assert.equal(overdue.headline, 'Строк відповіді минув 25.11.2026');
  assert.equal(overdue.advice, 'Надішліть відповідь якнайшвидше й письмово попросіть банк її прийняти.');
  assert.deepEqual(overdue.details, ['Цю дату ви вказали самі.']);
});

test('a date named in the text of the bank is attributed to the bank', () => {
  const c = person();
  c.request.text = 'Просимо надати документи не пізніше 04.12.2026.';
  assert.deepEqual(describeDeadline(resolveDeadline(c, TODAY), TODAY).details, ['Цю дату назвав банк у своєму повідомленні.']);
});

test('a deadline that falls on a weekend comes with the last working day before it', () => {
  const c = person();
  c.request.deadlineMode = 'date';
  c.request.deadlineDate = '2026-12-06'; // неділя
  const d = describeDeadline(resolveDeadline(c, TODAY), TODAY);
  assert.ok(d.details.includes('06.12.2026 припадає на вихідний, тож надішліть відповідь не пізніше 04.12.2026.'));
  c.request.deadlineDate = '2026-11-29'; // неділя, а остання робоча дата вже минула
  assert.ok(!describeDeadline(resolveDeadline(c, TODAY), TODAY).details.some((line) => line.includes('припадає на вихідний')));
});

test('an assumed deadline is explained as an estimate', () => {
  const c = person();
  c.request.deadlineMode = 'unknown';
  const d = describeDeadline(resolveDeadline(c, TODAY), TODAY);
  assert.equal(d.tone, 'ok');
  assert.equal(d.headline, 'Орієнтовно відповісти треба не пізніше 01.12.2026: лишилося 3 дні');
  assert.deepEqual(d.details, [
    'Банк не назвав строку, а закон його не встановлює: строк визначають правила самого банку. Уточніть його в банку.',
    'На практиці це найчастіше від 2 до 5 робочих днів (в одній із публікацій названо чотири). Сервіс рахує за найкоротшим строком, щоб ви не спізнилися; за найдовшим відповісти треба було б до 04.12.2026.',
    'Святкові дні в розрахунку не враховано.',
  ]);
  // Перше джерело каже, що закон строку не встановлює і що звичні строки від 2 до 5 робочих днів; друге називає чотири.
  assert.deepEqual(d.src, ['dtkt_guide', 'unba']);
});

// Орієнтовний строк не є строком банку: коли він минає, сервіс не каже «строк минув», а пояснює, що саме минуло.
test('an assumed deadline that is closing or has passed is never called the deadline of the bank', () => {
  const c = person();
  c.request.deadlineMode = 'unknown';

  const lastDay = describeDeadline(resolveDeadline(c, '2026-12-01'), '2026-12-01');
  assert.equal(lastDay.tone, 'warn');
  assert.equal(lastDay.headline, 'Найкоротший звичний строк відповіді спливає сьогодні');
  assert.equal(lastDay.advice, 'Якщо не встигаєте зібрати всі документи, надішліть те, що вже є, і письмово попросіть банк продовжити строк.');

  const between = describeDeadline(resolveDeadline(c, '2026-12-03'), '2026-12-03');
  assert.equal(between.tone, 'warn');
  assert.equal(between.headline, 'Найкоротший звичний строк відповіді минув 01.12.2026');
  assert.equal(between.advice, 'Відповідайте якнайшвидше й уточніть у банку, який строк він дав. Якщо строк уже минув, письмово попросіть банк прийняти відповідь.');
  assert.equal(between.details[0], 'Банк не назвав строку, а закон його не встановлює: строк визначають правила самого банку. Уточніть його в банку.');

  // Останній день найдовшого звичного строку ще не «минув».
  assert.equal(describeDeadline(resolveDeadline(c, '2026-12-04'), '2026-12-04').headline, 'Найкоротший звичний строк відповіді минув 01.12.2026');

  const after = describeDeadline(resolveDeadline(c, '2026-12-05'), '2026-12-05');
  assert.equal(after.tone, 'danger');
  assert.equal(after.headline, 'Навіть найдовший звичний строк відповіді минув 04.12.2026');
  assert.equal(after.advice, 'Надішліть відповідь якнайшвидше й письмово попросіть банк її прийняти.');
  assert.deepEqual(after.src, ['dtkt_guide', 'unba']);
});

test('calendar days are named as calendar days', () => {
  const c = person();
  c.request.deadlineMode = 'calendar';
  c.request.deadlineDays = 1;
  assert.equal(describeDeadline(resolveDeadline(c, TODAY), TODAY).details[0], 'Банк дав 1 календарний день від дати отримання запиту.');
  c.request.deadlineDays = 7;
  assert.equal(describeDeadline(resolveDeadline(c, TODAY), TODAY).details[0], 'Банк дав 7 календарних днів від дати отримання запиту.');
});

test('the analysis of the example explains the kind of the message, topics and channels', () => {
  const a = buildAnalysis(person(), TODAY);
  assert.equal(a.empty, false);
  assert.equal(a.kind, 'documents');
  assert.equal(a.kindTitle, 'Банк просить документи й пояснення');
  assert.ok(a.steps.length >= 3);
  assert.deepEqual(a.topics.map((t) => t.id), ['origin', 'operations', 'documents', 'warning']);
  assert.equal(a.topics[0].title, 'Джерела походження коштів');
  assert.deepEqual(a.channels, ['у чаті підтримки', 'у відділенні']);
  assert.equal(a.deadline.deadline, '2026-12-02');
  assert.equal(a.textGiven, true);
  assert.deepEqual(a.kindSources.map((s) => s.id), ['dtkt_guide', 'pb_request']);
  assert.equal(a.kindSources[1].url, 'https://privatbank.ua/4123');
  assert.equal(a.kindSources[1].label, 'ПриватБанк');
});

test('each chosen situation comes with its main documents and where to get them', () => {
  const a = buildAnalysis(person(), TODAY);
  assert.deepEqual(a.situations.map((s) => s.id), ['family', 'services', 'sale_items']);
  const family = a.situations[0];
  assert.equal(family.supported, true);
  // Перелік один: для цієї ситуації він не залежить від напрямку операції.
  assert.equal(family.sections.length, 1);
  assert.equal(family.sections[0].label, '');
  assert.deepEqual(family.sections[0].docs.map((d) => d.id), ['kinship', 'sender_receipt', 'donor_income']);
  assert.ok(family.sections[0].docs[0].where.length > 10);
  assert.deepEqual(family.sections[0].extraDocs.map((d) => d.id), ['gift_contract']);
  assert.deepEqual(family.sections[0].sourceDocs, []);
  assert.equal(family.honest, '');
  assert.ok(a.situations[1].honest.includes('задекларувати дохід'));
  assert.equal(a.situations[1].sections[0].extraDocs.length, 3);
  assert.ok(a.situations[2].tip.includes('регулярно продаєте'));
  assert.ok(family.facts[0].text.includes('нульовою ставкою'));
  assert.equal(family.facts[0].source.url.startsWith('https://'), true);
  assert.equal(family.title, 'Переказ від близьких');
  assert.ok(family.summary.startsWith('Банк хоче зрозуміти'));
  assert.deepEqual(family.avoid, ['Не називайте подарунком оплату за товар чи послугу.']);
  assert.deepEqual(family.sources.map((s) => s.id), ['dtkt_guide', 'finance_income', 'pb_list']);
  assert.equal(a.hasUnsupported, false);
  assert.equal(a.canBuild, true);
});

test('a refused situation is shown with the refusal and without documents', () => {
  const c = person();
  c.situations = ['crypto'];
  const a = buildAnalysis(c, TODAY);
  assert.equal(a.situations[0].supported, false);
  assert.ok(a.situations[0].refusal.includes('юрист'));
  assert.deepEqual(a.situations[0].sections, []);
  assert.equal(a.hasUnsupported, true);
  assert.equal(a.canBuild, false);
});

test('an empty case gives an empty analysis', () => {
  const a = buildAnalysis(emptyCase(), TODAY);
  assert.equal(a.empty, true);
  assert.equal(a.kind, 'unknown');
  assert.deepEqual(a.topics, []);
  assert.deepEqual(a.situations, []);
  assert.equal(a.deadline, null);
  assert.equal(a.canBuild, false);
});

test('situations alone are enough for an analysis when the text of the bank is not at hand', () => {
  const c = emptyCase();
  c.situations = ['salary'];
  const a = buildAnalysis(c, TODAY);
  assert.equal(a.empty, false);
  assert.equal(a.textGiven, false);
  assert.equal(a.kind, 'unknown');
  assert.equal(a.kindTitle, 'Розбір за ситуаціями, які ви позначили');
  assert.equal(a.kindText, 'Тексту запиту немає, тож строк відповіді знайдіть у повідомленні банку й введіть вручну.');
  assert.deepEqual(a.steps, []);
  assert.equal(a.canBuild, true);
});

test('a text that was not recognised keeps the honest notice about it', () => {
  const c = emptyCase();
  c.request.text = 'Добрий день! Зателефонуйте нам, будь ласка.';
  const a = buildAnalysis(c, TODAY);
  assert.equal(a.empty, false);
  assert.equal(a.textGiven, true);
  assert.equal(a.kind, 'unknown');
  assert.equal(a.kindTitle, 'Текст запиту не розпізнано');
});

test('a source is described by its publisher, date, title and address', () => {
  assert.deepEqual(sourceRef('unba'), {
    id: 'unba',
    label: 'НААУ (матеріал LIGA ZAKON), 26.11.2025',
    title: 'Фінмоніторинг банку заблокував рахунок: що робити',
    url: 'https://unba.org.ua/publications/10981-finmonitoring-banku-zablokuvav-rahunok-sho-robiti.html',
  });
  assert.equal(sourceRef('nope'), null);
});

test('the text of an imported statement line is kept with the operation', () => {
  const c = normalizeCase({ v: 1, ops: [{ situation: 'family', imported: 'Переказ від Коваленко М.І.' }, { situation: 'family', imported: 5 }] });
  assert.equal(c.ops[0].imported, 'Переказ від Коваленко М.І.');
  assert.equal(c.ops[1].imported, '');
});

// Прохання з перевірки: адвокатові, який позначив гонорари, розбір одразу називає повідомлення про адвокатську таємницю.
test('an advocate who ticked the fees is shown the notice about advocate secrecy among the letters that may be needed', () => {
  const c = person();
  c.situations = ['advocate'];
  assert.deepEqual(buildAnalysis(c, TODAY).suggest, ['secrecy']);
  // Разом з іншими листами воно стоїть останнім: спершу те, що залежить від строку й рішення банку.
  c.request.text = 'Банк обмежив операції за вашим рахунком.';
  assert.deepEqual(buildAnalysis(c, TODAY).suggest, ['reason', 'secrecy']);
  // Без гонорарів адвоката у справі повідомлення ніхто не пропонує.
  c.situations = ['salary'];
  assert.deepEqual(buildAnalysis(c, TODAY).suggest, ['reason']);
});

test('the analysis suggests the additional letters that fit the situation', () => {
  const c = emptyCase();
  c.request.text = 'Операції за вашим рахунком тимчасово призупинено.';
  assert.deepEqual(buildAnalysis(c, TODAY).suggest, ['reason']);
  c.request.text = 'Банк прийняв рішення про відмову від підтримання ділових відносин.';
  assert.deepEqual(buildAnalysis(c, TODAY).suggest, ['balance']);
  const urgent = person();
  urgent.request.deadlineMode = 'date';
  urgent.request.deadlineDate = '2026-11-30';
  assert.deepEqual(buildAnalysis(urgent, TODAY).suggest, ['extension']);
  urgent.request.deadlineDate = '2026-11-25';
  assert.deepEqual(buildAnalysis(urgent, TODAY).suggest, []);
  assert.deepEqual(buildAnalysis(person(), TODAY).suggest, []);
});

test('the description of the deadline travels with the analysis', () => {
  const a = buildAnalysis(person(), TODAY);
  assert.equal(a.deadline.headline, 'Відповісти треба не пізніше 02.12.2026: лишилося 4 дні');
  assert.equal(a.deadline.tone, 'ok');
  assert.equal(describeDeadline(null, TODAY), null);
});

test('when the deadline cannot be computed the analysis says what is missing', () => {
  // Банк назвав робочі дні, але невідомо, коли запит отримано.
  const noReceipt = person();
  noReceipt.request.received = '';
  assert.equal(buildAnalysis(noReceipt, TODAY).deadline, null);
  assert.equal(buildAnalysis(noReceipt, TODAY).deadlineHint, 'Вкажіть дату, коли ви отримали запит: сервіс порахує строк відповіді.');

  // Людина сказала, що банк назвав дату, але дату ще не ввела.
  const noDate = person();
  noDate.request.deadlineMode = 'date';
  noDate.request.deadlineDate = '';
  assert.equal(buildAnalysis(noDate, TODAY).deadlineHint, 'Вкажіть дату, яку назвав банк.');

  // Людина сказала, що банк дав дні, але кількість ще не ввела.
  const noDays = person();
  noDays.request.deadlineMode = 'calendar';
  noDays.request.deadlineDays = null;
  assert.equal(buildAnalysis(noDays, TODAY).deadlineHint, 'Вкажіть, скільки днів дав банк.');

  // Строк невідомий і дати отримання немає: типовий строк рахувати немає від чого.
  const nothing = emptyCase();
  nothing.situations = ['salary'];
  assert.equal(buildAnalysis(nothing, TODAY).deadlineHint, 'Вкажіть дату, коли ви отримали запит: сервіс порахує строк відповіді.');
});

// Знахідка другої повторної перевірки: описка в році («01.12.2027» замість «01.12.2026») пересувала строк на рік,
// і сторінка пакета казала «відповісти треба не пізніше 08.12.2027».
test('a deadline is not counted from a day of receiving that has not come yet', () => {
  const c = person();
  c.request.received = '2027-11-27';
  assert.equal(resolveDeadline(c, TODAY), null);
  const a = buildAnalysis(c, TODAY);
  assert.equal(a.deadline, null);
  assert.equal(a.deadlineHint, 'День, коли ви отримали запит, ще не настав: виправте дату, і сервіс порахує строк відповіді.');
  // Так само, коли банк строку не назвав і сервіс рахував би звичний.
  c.request.deadlineMode = 'unknown';
  assert.equal(resolveDeadline(c, TODAY), null);
  // Строк, який банк назвав датою, від дня отримання не залежить.
  c.request.deadlineMode = 'date';
  c.request.deadlineDate = '2026-12-10';
  assert.equal(resolveDeadline(c, TODAY).deadline, '2026-12-10');
  // Сьогоднішній день майбутнім не є.
  const today = person();
  today.request.received = TODAY;
  assert.equal(resolveDeadline(today, TODAY).deadline, '2026-12-02'); // три робочі дні від суботи
});

test('a computed deadline needs no hint', () => {
  assert.equal(buildAnalysis(person(), TODAY).deadlineHint, '');
});

test('a question about the status of a public figure is named among the topics of the analysis', () => {
  const c = person();
  c.request.text = 'Оскільки ви є політично значущою особою, просимо протягом 5 робочих днів надати документи, що підтверджують джерела статків.';
  const a = buildAnalysis(c, TODAY);
  assert.equal(a.kind, 'documents');
  const topic = a.topics.find((t) => t.id === 'pep');
  assert.equal(topic.title, 'Статус публічного діяча');
  assert.ok(topic.text.length > 40);
  // Тема веде на сторінку для таких клієнтів; решта тем посилань не має.
  assert.deepEqual(topic.page, { path: 'dlia-koho/derzhsluzhbovtsi/', label: 'Що банк має право питати в публічних службовців' });
  assert.equal(a.topics.filter((t) => t.id !== 'pep').every((t) => t.page === null), true);
});

test('when the bank mentions cryptocurrency the analysis says plainly what the service does about it', () => {
  const c = person();
  c.request.text = 'Просимо протягом 3 робочих днів пояснити надходження, пов’язані з продажем USDT через P2P.';
  const a = buildAnalysis(c, TODAY);
  const topic = a.topics.find((t) => t.id === 'crypto');
  assert.equal(topic.title, 'Криптовалюта або P2P-обмін');
  assert.equal(topic.warn, true);
  assert.match(topic.text, /Пояснень про такі операції сервіс не складає/);
  assert.match(topic.text, /Якщо ваші операції з криптовалютою не пов’язані, так і напишіть у відповіді/);
  assert.equal(a.topics.find((t) => t.id === 'origin'), undefined);
  assert.equal(buildAnalysis(person(), TODAY).topics.some((t) => t.warn), false);
});

// Знахідка перевірки: поруч із попередженням про криптовалюту стояла звичайна тема «Перекази між картками (P2P)»,
// наче літери P2P у листі про обмін криптовалюти означали щось окреме.
test('when the bank writes about cryptocurrency, the letters P2P in the same message are not a separate ordinary topic', () => {
  const c = person();
  c.request.text = 'Банк виявив операції, що мають ознаки P2P-обміну криптовалюти. Обслуговування картки обмежено. Просимо надати пояснення щодо джерел походження коштів.';
  const a = buildAnalysis(c, TODAY);
  assert.deepEqual(a.topics.map((t) => t.id), ['origin', 'block', 'crypto']);
  assert.deepEqual(a.topics.filter((t) => t.warn).map((t) => t.id), ['crypto']);

  // Без криптовалюти ті самі літери означають перекази з картки на картку.
  c.request.text = 'Просимо пояснити P2P-перекази від фізичних осіб за жовтень.';
  assert.deepEqual(buildAnalysis(c, TODAY).topics.map((t) => t.id), ['operations', 'p2p']);
});

// Знахідка перевірки: у «Власних коштах підприємця» перелік був один на поповнення і на переказ собі.
test('a situation whose documents depend on the direction comes with a list for each direction', () => {
  const c = demoCase('fop', TODAY);
  c.situations = ['fop_own'];
  const [own] = buildAnalysis(c, TODAY).situations;
  assert.deepEqual(own.sections.map((section) => [section.label, section.docs.map((d) => d.id), section.extraDocs.map((d) => d.id)]), [
    ['Коли ви поповнюєте рахунок ФОП своїми грошима', ['personal_statement'], ['savings_origin', 'fop_statement']],
    ['Коли ви переказуєте гроші з рахунку ФОП собі', ['fop_statement'], ['fop_taxes', 'fop_declaration']],
  ]);
  assert.equal(own.sourceLead, '');
});

// Знахідка перевірки: у покупці «доходи минулих років» стояли головним документом для всіх.
test('a purchase comes with the contract as the main document and the documents about the source of the money as a group', () => {
  const c = person();
  c.situations = ['purchase'];
  const [purchase] = buildAnalysis(c, TODAY).situations;
  assert.equal(purchase.sections.length, 1);
  assert.deepEqual(purchase.sections[0].docs.map((d) => d.id), ['purchase_contract']);
  assert.deepEqual(purchase.sections[0].sourceDocs.map((d) => d.id), ['savings_origin', 'other_bank', 'deposit_docs', 'prior_sale', 'gift_contract', 'inheritance', 'donor_income', 'family_income', 'credit_contract', 'loan_paper', 'declaration']);
  assert.deepEqual(purchase.sections[0].extraDocs, []);
  assert.equal(purchase.sourceTitle, 'Документ про джерело коштів на покупку');
  assert.equal(purchase.sourceLead, 'Джерело коштів підтверджують документи про те, звідки гроші взялися спочатку. Візьміть ті, що відповідають вашому випадку:');
});

// Знахідка другої повторної перевірки: клієнтові, якому банк і причину назвав, і перелік документів дав, сайт радив
// «Запит про причину обмеження», а в цьому листі сказано: «Переліку пояснень і документів… банк не надіслав».
test('the letter that asks the bank for the reason is advised only when the bank has not said what it wants', () => {
  const c = emptyCase();
  // Тексту банку немає: сервіс не знає, що в ньому, тож радить лист з умовою.
  assert.equal(reasonLetterFits(c), true);
  c.request.text = 'Операції за вашим рахунком обмежено. Зверніться до банку.';
  assert.equal(reasonLetterFits(c), true);
  c.request.text = 'Операції за рахунком обмежено через ознаки P2P-обміну віртуальних активів. Просимо надати документи, що підтверджують джерела походження коштів, і пояснення щодо операцій.';
  assert.equal(reasonLetterFits(c), false);
  c.request.text = 'Просимо надати довідку про доходи за 2026 рік.';
  assert.equal(reasonLetterFits(c), false);
});
