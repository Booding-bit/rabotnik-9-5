import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLetter, letterAttachments, opStatement, buildChecklistDoc, headerLines } from '../src/js/letter.js';
import { demoCase } from '../src/js/demo.js';
import { newOp } from '../src/js/case.js';

const TODAY = '2026-11-28';
const N = ' ';

function person() {
  return demoCase('person', TODAY);
}

function fop() {
  return demoCase('fop', TODAY);
}

function letter(c) {
  return buildLetter(c, { today: TODAY });
}

function headings(blocks) {
  return blocks.filter((b) => b.t === 'h').map((b) => b.text);
}

function after(blocks, heading) {
  const index = blocks.findIndex((b) => b.t === 'h' && b.text === heading);
  assert.notEqual(index, -1, `no heading ${heading}`);
  const next = blocks.findIndex((b, i) => i > index && (b.t === 'h' || b.t === 'sign'));
  return blocks.slice(index + 1, next === -1 ? undefined : next);
}

// Знахідки другої повторної перевірки: «ФОП» у полі імені давав у листі «Клієнт: ФОП ФОП …»,
// а податковий номер із пробілом ішов у лист як «12345 67890».
test('the header of the letter does not repeat «ФОП» and writes the tax number without spaces', () => {
  const c = demoCase('fop', '2026-11-28');
  c.profile.name = 'ФОП Коваль-Шевчук Анна-Марія Олександрівна';
  c.profile.taxId = '12345 67890';
  const lines = headerLines(c);
  assert.ok(lines.includes('Клієнт: ФОП Коваль-Шевчук Анна-Марія Олександрівна'), lines.join(' | '));
  assert.ok(lines.includes('РНОКПП: 1234567890'), lines.join(' | '));
  c.profile.name = 'фоп  Коваль Анна';
  assert.ok(headerLines(c).includes('Клієнт: ФОП Коваль Анна'));
  const person = demoCase('person', '2026-11-28');
  person.profile.name = 'Фопенко Олена';
  assert.ok(headerLines(person).includes('Клієнт: Фопенко Олена'));
  // Номер, у якому є щось, крім цифр і пробілів, сервіс не чіпає: про нього каже перевірка.
  person.profile.taxId = '12345-67890';
  assert.ok(headerLines(person).includes('РНОКПП: 12345-67890'));
});

test('the letter opens with the bank, the client and the title', () => {
  const blocks = letter(person());
  assert.deepEqual(blocks[0], {
    t: 'right',
    lines: [
      'АТ КБ «ПриватБанк»',
      'Клієнт: Коваленко Олена Петрівна',
      'РНОКПП: 1234567890',
      'Адреса: м. Київ, вул. Садова, 10, кв. 5',
      'Телефон: +380 50 000 00 00',
    ],
  });
  assert.deepEqual(blocks[1], { t: 'title', text: 'ЛИСТ-ПОЯСНЕННЯ', sub: 'щодо джерел походження коштів і суті фінансових операцій' });
  assert.deepEqual(blocks[2], { t: 'p', text: 'На запит банку від 27.11.2026 надаю пояснення щодо операцій за моїм рахунком і документи, що їх підтверджують.' });
});

test('empty lines of the address block are left out and optional ones are added', () => {
  const c = person();
  c.profile.taxId = '';
  c.profile.phone = '';
  c.profile.email = 'olena@example.com';
  c.profile.account = 'UA000000000000000000000000000';
  assert.deepEqual(letter(c)[0].lines, [
    'АТ КБ «ПриватБанк»',
    'Клієнт: Коваленко Олена Петрівна',
    'Адреса: м. Київ, вул. Садова, 10, кв. 5',
    'Електронна пошта: olena@example.com',
    'Рахунок: UA000000000000000000000000000',
  ]);
});

test('the request number is quoted when the bank gave one, and the date may be absent', () => {
  const c = person();
  c.request.number = '123/45';
  assert.match(letter(c)[2].text, /^На запит банку від 27\.11\.2026 № 123\/45 надаю/);
  c.request.date = '';
  c.request.received = '';
  c.request.number = '';
  assert.match(letter(c)[2].text, /^На запит банку надаю пояснення/);
});

test('the date of the request falls back to the day it was received', () => {
  const c = person();
  c.request.date = '';
  assert.match(letter(c)[2].text, /^На запит банку від 27\.11\.2026 надаю/);
});

test('sections are numbered in order', () => {
  assert.deepEqual(headings(letter(person())), [
    '1. Відомості про мене',
    '2. Джерела коштів і характер операцій',
    '3. Пояснення щодо операцій',
    '4. Запевнення',
    '5. Додатки',
  ]);
});

test('a private person is introduced by occupation and address', () => {
  assert.deepEqual(after(letter(person()), '1. Відомості про мене'), [
    { t: 'p', text: 'Я, Коваленко Олена Петрівна, працюю за наймом: викладаю математику в ліцеї № 5. Проживаю за адресою: м. Київ, вул. Садова, 10, кв. 5.' },
  ]);
});

test('an occupation without details is a plain sentence', () => {
  const c = person();
  c.profile.occupation = 'pensioner';
  c.profile.occupationDetails = '';
  c.profile.address = '';
  assert.deepEqual(after(letter(c), '1. Відомості про мене'), [{ t: 'p', text: 'Я, Коваленко Олена Петрівна, перебуваю на пенсії.' }]);
});

test('without occupation and address the section about the person is skipped', () => {
  const c = person();
  c.profile.occupation = '';
  c.profile.occupationDetails = '';
  c.profile.address = '';
  const blocks = letter(c);
  assert.equal(headings(blocks)[0], '1. Джерела коштів і характер операцій');
  assert.equal(headings(blocks).length, 4);
});

test('an entrepreneur is introduced by registration, tax group and activity', () => {
  const blocks = letter(fop());
  assert.equal(blocks[0].lines[1], 'Клієнт: ФОП Коваленко Олена Петрівна');
  assert.deepEqual(after(blocks, '1. Відомості про мене'), [
    {
      t: 'p',
      text: 'Я, Коваленко Олена Петрівна, здійснюю підприємницьку діяльність як фізична особа – підприємець з 12.03.2024. '
        + 'Перебуваю на спрощеній системі оподаткування, група 3. Вид діяльності: розробка сайтів для малого бізнесу. '
        + 'Місце провадження діяльності: працюю дистанційно, вдома. Найманих працівників не маю. Мої клієнти: українські компанії та підприємці.',
    },
  ]);
});

test('an entrepreneur on the general system or with staff is described accordingly', () => {
  const c = fop();
  c.profile.fop = { since: '', group: 'general', activity: '', place: '', staff: 'has', clients: '' };
  assert.deepEqual(after(letter(c), '1. Відомості про мене'), [
    { t: 'p', text: 'Я, Коваленко Олена Петрівна, здійснюю підприємницьку діяльність як фізична особа – підприємець. Перебуваю на загальній системі оподаткування. Маю найманих працівників.' },
  ]);
});

test('incoming money is summed up by kind of source', () => {
  assert.deepEqual(after(letter(person()), '2. Джерела коштів і характер операцій'), [
    { t: 'p', text: `За період з 01.10.2026 по 28.10.2026 на рахунок надійшло 31${N}700,00 грн (11 операцій), з них:` },
    {
      t: 'list',
      items: [
        `перекази від близьких родичів: 10${N}000,00 грн (1 операція);`,
        `оплата за надані послуги чи продані товари: 13${N}500,00 грн (9 операцій);`,
        `продаж власних речей: 8${N}200,00 грн (1 операція).`,
      ],
    },
  ]);
});

test('money that left the account is summed up separately', () => {
  assert.deepEqual(after(letter(fop()), '2. Джерела коштів і характер операцій'), [
    { t: 'p', text: `За період з 12.10.2026 по 20.10.2026 на рахунок надійшло 48${N}000,00 грн (1 операція), з них:` },
    { t: 'list', items: [`оплата від клієнтів за товари чи послуги: 48${N}000,00 грн (1 операція).`] },
    { t: 'p', text: `За цей період з рахунку списано 30${N}000,00 грн (1 операція), з них:` },
    { t: 'list', items: [`власні кошти підприємця: 30${N}000,00 грн (1 операція).`] },
  ]);
});

test('operations of one day and operations that only leave the account are worded without a period', () => {
  const c = fop();
  c.ops = [c.ops[1]];
  assert.deepEqual(after(letter(c), '2. Джерела коштів і характер операцій')[0], {
    t: 'p',
    text: `20.10.2026 з рахунку списано 30${N}000,00 грн (1 операція), з них:`,
  });
});

test('two operations of the same kind are added together', () => {
  const c = person();
  c.ops.push({ ...newOp('family'), date: '2026-10-30', amount: 2500.5, party: 'Коваленко Марія Іванівна', note: 'допомога' });
  const blocks = after(letter(c), '2. Джерела коштів і характер операцій');
  assert.equal(blocks[0].text, `За період з 01.10.2026 по 30.10.2026 на рахунок надійшло 34${N}200,50 грн (12 операцій), з них:`);
  assert.equal(blocks[1].items[0], `перекази від близьких родичів: 12${N}500,50 грн (2 операції);`);
});

test('every operation is explained: who paid, for what and what confirms it', () => {
  assert.deepEqual(after(letter(person()), '3. Пояснення щодо операцій'), [
    {
      t: 'list',
      ordered: true,
      items: [
        `05.10.2026, надходження 10${N}000,00 грн. Платник: Коваленко Марія Іванівна (мати). Суть операції: допомога на ремонт квартири. `
          + 'Підтвердження: копія мого свідоцтва про народження. Документи, які надам додатково: квитанція банку відправника про переказ; документ про доходи відправника коштів.',
        `З 01.10.2026 по 28.10.2026, 9 надходжень на загальну суму 13${N}500,00 грн. Від кого: учні та їхні батьки. Суть операцій: оплата за індивідуальні заняття з математики. `
          + 'Підтвердження: розклад занять і листування з клієнтами.',
        `17.10.2026, надходження 8${N}200,00 грн. Платник: Петренко Андрій. Суть операції: продаж власного ноутбука через оголошення. `
          + 'Підтвердження: копія оголошення про продаж та листування з покупцем; квитанція служби доставки про відправлення.',
      ],
    },
  ]);
});

test('an outgoing operation names the recipient', () => {
  const items = after(letter(fop()), '3. Пояснення щодо операцій')[0].items;
  assert.equal(
    items[1],
    `20.10.2026, списання 30${N}000,00 грн. Отримувач: моя особиста картка. Суть операції: переказ власного доходу після сплати податків. `
      + 'Підтвердження: виписка з рахунку ФОП за період; квитанції про сплату єдиного податку та ЄСВ; декларація платника єдиного податку з квитанцією № 2.',
  );
});

test('a statement can be built for one operation alone', () => {
  const op = { ...newOp('own'), date: '2026-10-03', amount: 50000, party: 'мій рахунок в іншому банку', note: 'переказ власних заощаджень.', docs: { other_bank: 'have' } };
  assert.equal(
    opStatement(op),
    `03.10.2026, надходження 50${N}000,00 грн. Джерело коштів: мій рахунок в іншому банку. Суть операції: переказ власних заощаджень. Підтвердження: виписка з рахунку в іншому банку за період.`,
  );
});

test('a statement without documents ends after the description', () => {
  const op = { ...newOp('other'), date: '2026-10-03', amount: 700, party: 'Сидоренко Ігор', note: 'повернення за квитки' };
  assert.equal(opStatement(op), '03.10.2026, надходження 700,00 грн. Платник: Сидоренко Ігор. Суть операції: повернення за квитки.');
});

test('a wording that starts with an abbreviation keeps its capitals', () => {
  const op = { ...newOp('salary'), date: '2026-10-03', amount: 30000, party: 'ТОВ «Приклад»', note: 'зарплата за вересень', docs: { ok: 'have' }, docsText: { ok: 'ОК-7 з Пенсійного фонду' } };
  assert.match(opStatement(op), /Підтвердження: ОК-7 з Пенсійного фонду\.$/);
});

test('only the assurances the person ticked get into the letter', () => {
  assert.deepEqual(after(letter(person()), '4. Запевнення'), [
    { t: 'p', text: 'Підтверджую, що кошти на моїх рахунках мають законне походження.' },
    { t: 'p', text: 'Рахунком і карткою користуюся особисто й доступу до них третім особам не надаю.' },
    { t: 'p', text: 'На запит банку надам додаткові документи й пояснення.' },
  ]);
  const c = person();
  c.assurances = {};
  assert.ok(!headings(letter(c)).some((h) => h.includes('Запевнення')));
});

test('attachments are the documents the person has, with the operations they belong to', () => {
  assert.deepEqual(after(letter(person()), '5. Додатки'), [
    {
      t: 'list',
      ordered: true,
      items: [
        'Копія мого свідоцтва про народження (до операції 1).',
        'Розклад занять і листування з клієнтами (до операції 2).',
        'Копія оголошення про продаж та листування з покупцем (до операції 3).',
        'Квитанція служби доставки про відправлення (до операції 3).',
      ],
    },
  ]);
});

test('the same attachment for several operations is listed once', () => {
  const c = person();
  c.ops.push({ ...newOp('family'), date: '2026-10-30', amount: 2500, party: 'Коваленко Марія Іванівна', relation: 'мати', note: 'допомога', docs: { kinship: 'have' } });
  assert.deepEqual(letterAttachments(c)[0], { text: 'Копія мого свідоцтва про народження', ops: [1, 4] });
  assert.equal(after(letter(c), '5. Додатки')[0].items[0], 'Копія мого свідоцтва про народження (до операцій 1, 4).');
});

test('a different wording makes a separate attachment', () => {
  const c = person();
  c.ops.push({
    ...newOp('family'), date: '2026-10-30', amount: 2500, party: 'Коваленко Іван Петрович', note: 'допомога',
    docs: { kinship: 'have' }, docsText: { kinship: 'Копія свідоцтва про шлюб' },
  });
  assert.deepEqual(letterAttachments(c).map((a) => a.text).slice(0, 2), ['Копія мого свідоцтва про народження', 'Розклад занять і листування з клієнтами']);
  assert.deepEqual(letterAttachments(c).at(-1), { text: 'Копія свідоцтва про шлюб', ops: [4] });
});

test('an attachment that covers every operation needs no reference', () => {
  const c = person();
  c.ops = [c.ops[0]];
  assert.deepEqual(after(letter(c), '5. Додатки')[0].items, ['Копія мого свідоцтва про народження.']);
});

test('without any document in hand the letter promises no attachments', () => {
  const c = person();
  for (const op of c.ops) op.docs = {};
  const blocks = letter(c);
  assert.equal(blocks[2].text, 'На запит банку від 27.11.2026 надаю пояснення щодо операцій за моїм рахунком.');
  assert.ok(!headings(blocks).some((h) => h.includes('Додатки')));
});

test('the letter ends with the date and the name for the signature', () => {
  assert.deepEqual(letter(person()).at(-1), { t: 'sign', date: '28 листопада 2026 року', name: 'Коваленко Олена Петрівна' });
});

test('an additional note of the person becomes its own section', () => {
  const c = person();
  c.extraNote = 'З листопада приймаю оплату за заняття на рахунок ФОП.\nДокументи про реєстрацію надам на запит.';
  const blocks = letter(c);
  assert.deepEqual(headings(blocks).slice(3), ['4. Додаткова інформація', '5. Запевнення', '6. Додатки']);
  assert.deepEqual(after(blocks, '4. Додаткова інформація'), [
    { t: 'p', text: 'З листопада приймаю оплату за заняття на рахунок ФОП.' },
    { t: 'p', text: 'Документи про реєстрацію надам на запит.' },
  ]);
});

test('operations the service refuses to explain never get into the letter', () => {
  const c = person();
  c.ops.push({ ...newOp('crypto'), date: '2026-10-11', amount: 20000, party: 'обмін', note: 'продаж' });
  const text = JSON.stringify(letter(c));
  assert.ok(!text.includes('обмін'));
  assert.ok(text.includes(`31${N}700,00`));
});

test('a letter without operations still has a heading, an introduction and a signature', () => {
  const c = person();
  c.ops = [];
  const blocks = letter(c);
  assert.deepEqual(headings(blocks), ['1. Відомості про мене', '2. Запевнення']);
  assert.equal(blocks.at(-1).t, 'sign');
});

test('the register of operations is added on a separate page when asked', () => {
  const c = person();
  c.withTable = true;
  const blocks = letter(c);
  const breakAt = blocks.findIndex((b) => b.t === 'pagebreak');
  assert.notEqual(breakAt, -1);
  assert.equal(blocks[breakAt - 1].t, 'sign');
  assert.deepEqual(blocks[breakAt + 1], { t: 'right', lines: ['Додаток до листа-пояснення', 'від 28.11.2026'] });
  assert.deepEqual(blocks[breakAt + 2], { t: 'title', text: 'РЕЄСТР ОПЕРАЦІЙ' });
  const table = blocks[breakAt + 3];
  assert.equal(table.t, 'table');
  assert.deepEqual(table.head, ['№', 'Дата', 'Сума, грн', 'Платник або отримувач', 'Суть операції', 'Підтвердження']);
  assert.deepEqual(table.rows[0], ['1', '05.10.2026', `+10${N}000,00`, 'Коваленко Марія Іванівна (мати)', 'допомога на ремонт квартири', 'копія мого свідоцтва про народження']);
  assert.deepEqual(table.rows[1].slice(0, 5), ['2', '01.10.2026–28.10.2026', `+13${N}500,00`, 'учні та їхні батьки', 'оплата за індивідуальні заняття з математики (9 операцій)']);
  assert.equal(table.widths.reduce((a, b) => a + b, 0), 100);
  assert.equal(after(blocks, '5. Додатки')[0].items[0], 'Реєстр операцій.');
});

test('outgoing sums carry a minus in the register', () => {
  const c = fop();
  c.withTable = true;
  const table = letter(c).find((b) => b.t === 'table');
  assert.equal(table.rows[1][2], `−30${N}000,00`);
});

test('without the register there is no page break', () => {
  assert.ok(!letter(person()).some((b) => b.t === 'pagebreak' || b.t === 'table'));
});

test('the personal checklist says what is in hand, what to get and where', () => {
  const blocks = buildChecklistDoc(person(), { today: TODAY, deadline: { deadline: '2026-12-02', assumed: false } });
  assert.deepEqual(blocks[0], { t: 'title', text: 'ПЕРЕЛІК ДОКУМЕНТІВ', sub: 'до відповіді банку на запит фінансового моніторингу' });
  assert.deepEqual(blocks[1], { t: 'p', text: 'Строк відповіді банку: 02.12.2026.' });
  assert.deepEqual(blocks[2], { t: 'gap' });
  const table = blocks.find((b) => b.t === 'table');
  assert.deepEqual(table.head, ['Документ', 'Де взяти', 'Операції', 'Стан']);
  assert.deepEqual(table.rows.map((r) => [r[0], r[2], r[3]]), [
    ['Квитанція про переказ із банку відправника', '1', 'треба отримати'],
    ['Документи про доходи людини, яка переказала гроші', '1', 'треба отримати'],
    ['Декларація про майновий стан і доходи з відміткою податкової', '2', 'немає'],
    ['Документи про родинний зв’язок із платником', '1', 'є'],
    ['Докази, що послуги чи товари справжні', '2', 'є'],
    ['Оголошення про продаж і листування з покупцем', '3', 'є'],
    ['Квитанція служби доставки', '3', 'є'],
  ]);
  assert.ok(table.rows[0][1].startsWith('Відправник формує квитанцію'));
});

test('the personal checklist reminds what not to do', () => {
  const blocks = buildChecklistDoc(person(), { today: TODAY, deadline: null });
  assert.ok(!blocks.some((b) => b.t === 'p' && b.text.startsWith('Строк відповіді')));
  const dontsAt = blocks.findIndex((b) => b.t === 'h' && b.text === 'Чого не варто робити у відповіді банку');
  assert.notEqual(dontsAt, -1);
  assert.equal(blocks[dontsAt + 1].t, 'list');
  assert.ok(blocks[dontsAt + 1].items.length >= 6);
  assert.match(blocks[dontsAt + 1].items[0], /^Не мовчіть/);
});

// Адвокатка отримала перелік із загальними порадами, хоча на сторінці її ситуації стоять власні: про договори з клієнтами.
test('the personal checklist first says what not to do in the situations of this very case', () => {
  const c = person();
  c.ops = [
    { ...newOp('advocate'), date: '2026-11-10', amount: 120000, note: 'гонорар за правничу допомогу' },
    { ...newOp('family'), date: '2026-11-12', amount: 20000, party: 'Коваль Марія Іванівна', relation: 'мати', note: 'допомога' },
    { ...newOp('abroad_family'), date: '2026-11-14', amount: 30000, party: 'Коваль Петро Іванович', relation: 'брат', note: 'допомога' },
    { ...newOp('advocate'), date: '2026-11-20', amount: 80000, note: 'гонорар за правничу допомогу' },
  ];
  const blocks = buildChecklistDoc(c, { today: TODAY, deadline: null });
  // Порада, яку дають дві ситуації однаковими словами, стоїть один раз; ситуація, названа двічі, не повторює свого.
  assert.deepEqual(after(blocks, 'Чого не варто робити у вашій ситуації'), [{
    t: 'list',
    items: [
      'Не надсилайте банку договори про правничу допомогу, акти й листування з клієнтами без письмової заяви клієнта.',
      'Не відмовляйте банку в документах про власні доходи: їх він перевіряти має право.',
      'Не називайте подарунком оплату за товар чи послугу.',
    ],
  }]);
  assert.deepEqual(headings(blocks), ['Чого не варто робити у вашій ситуації', 'Чого не варто робити у відповіді банку', 'Що варто зробити']);
});

test('a case whose situations give no advice of their own, or which the service does not take, has only the general list', () => {
  const c = person();
  c.ops = [
    { ...newOp('inherited'), date: '2026-11-10', amount: 500000, note: 'спадщина від батька' },
    { ...newOp('crypto'), date: '2026-11-12', amount: 20000, note: 'обмін' },
  ];
  assert.deepEqual(headings(buildChecklistDoc(c, { today: TODAY, deadline: null })), ['Чого не варто робити у відповіді банку', 'Що варто зробити']);
  c.ops = [];
  assert.deepEqual(headings(buildChecklistDoc(c, { today: TODAY, deadline: null })), ['Чого не варто робити у відповіді банку', 'Що варто зробити']);
});

test('an assumed deadline is marked as an estimate in the checklist, with the shortest and the longest usual term', () => {
  const blocks = buildChecklistDoc(person(), { today: TODAY, deadline: { deadline: '2026-12-01', latest: '2026-12-04', assumed: true } });
  assert.deepEqual(blocks[1], { t: 'p', text: 'Банк не назвав строку відповіді. Орієнтир за найкоротшим звичним строком: 01.12.2026, за найдовшим: 04.12.2026. Точний строк уточніть у банку.' });
});

test('a letter that is not filled in yet shows what is missing in brackets', () => {
  const c = person();
  c.profile.name = '';
  c.profile.bank = ' ';
  const blocks = letter(c);
  assert.equal(blocks[0].lines[0], '[назва банку]');
  assert.equal(blocks[0].lines[1], 'Клієнт: [прізвище, ім’я, по батькові]');
  assert.equal(blocks.at(-1).name, '[прізвище, ім’я, по батькові]');
});

test('a series without an end date and an operation without a date are still worded', () => {
  const series = { ...newOp('services'), date: '2026-10-03', count: 4, amount: 6000, party: 'учні', note: 'оплата за заняття' };
  assert.equal(opStatement(series), `03.10.2026, 4 надходження на загальну суму 6${N}000,00 грн. Від кого: учні. Суть операцій: оплата за заняття.`);
  const undated = { ...newOp('other'), amount: 700, party: 'Сидоренко Ігор', note: 'повернення за квитки' };
  assert.equal(opStatement(undated), 'Надходження 700,00 грн. Платник: Сидоренко Ігор. Суть операції: повернення за квитки.');
});

test('a withdrawal of cash by an entrepreneur names its purpose', () => {
  const op = { ...newOp('fop_cash'), dir: 'out', date: '2026-10-21', amount: 15000, party: 'особисті потреби', note: 'зняття власного доходу готівкою' };
  assert.equal(opStatement(op), `21.10.2026, списання 15${N}000,00 грн. Призначення: особисті потреби. Суть операції: зняття власного доходу готівкою.`);
});

test('a payment for a flat names the seller and the documents about the origin of the money', () => {
  const op = {
    ...newOp('purchase'), dir: 'out', date: '2026-10-14', amount: 2400000, party: 'Гончаренко Ірина Василівна',
    note: 'оплата за квартиру за договором купівлі-продажу від 14.10.2026, кошти від продажу попередньої квартири та власні заощадження',
    docs: { purchase_contract: 'have', prior_sale: 'have', savings_origin: 'will' },
  };
  assert.equal(
    opStatement(op),
    `14.10.2026, списання 2${N}400${N}000,00 грн. Продавець: Гончаренко Ірина Василівна. `
      + 'Суть операції: оплата за квартиру за договором купівлі-продажу від 14.10.2026, кошти від продажу попередньої квартири та власні заощадження. '
      + 'Підтвердження: копія договору купівлі-продажу придбаного майна; копія договору купівлі-продажу проданого майна. '
      + 'Документи, які надам додатково: документи про доходи за попередні роки.',
  );
});

// Знахідка другої повторної перевірки: про платіж, якого ще не було, лист казав «списання» і «з рахунку списано».
test('a payment that is not made yet is worded as planned in the statement, in the summary and in the register', () => {
  const buy = {
    ...newOp('purchase'), dir: 'out', planned: true, date: '2026-12-05', amount: 700000, party: 'ТОВ «Забудовник»',
    note: 'оплата за квартиру за попереднім договором від 20.11.2026', docs: { purchase_contract: 'have' },
  };
  assert.equal(
    opStatement(buy),
    `Заплановане списання 700${N}000,00 грн, орієнтовно 05.12.2026: платіж ще не проведено. Продавець: ТОВ «Забудовник». `
      + 'Суть операції: оплата за квартиру за попереднім договором від 20.11.2026. Підтвердження: копія договору купівлі-продажу придбаного майна.',
  );
  assert.equal(opStatement({ ...buy, date: '' }).split('. ')[0], `Заплановане списання 700${N}000,00 грн: платіж ще не проведено`);

  const c = person();
  c.withTable = true;
  c.ops = [c.ops[0], buy];
  const blocks = letter(c);
  const summary = after(blocks, '2. Джерела коштів і характер операцій');
  // Період і слова «з рахунку списано» стосуються лише того, що вже відбулося.
  assert.deepEqual(summary.map((b) => (b.t === 'p' ? b.text : b.items)), [
    `05.10.2026 на рахунок надійшло 10${N}000,00 грн (1 операція), з них:`,
    [`перекази від близьких родичів: 10${N}000,00 грн (1 операція).`],
    `Заплановані платежі, яких ще не проведено: 700${N}000,00 грн (1 операція), з них:`,
    [`оплата за придбане майно: 700${N}000,00 грн (1 операція).`],
  ]);
  const table = blocks.find((b) => b.t === 'table');
  assert.equal(table.rows[1][1], '05.12.2026 (заплановано)');
  assert.equal(table.rows[1][2], `−700${N}000,00`);
  // Без дати в реєстрі стоїть саме слово.
  c.ops = [c.ops[0], { ...buy, date: '' }];
  assert.equal(letter(c).find((b) => b.t === 'table').rows[1][1], 'заплановано');

  // Проведене списання поруч із запланованим: кожне у своєму рядку підсумку.
  const paid = { ...newOp('purchase'), dir: 'out', date: '2026-10-14', amount: 100000, party: 'ТОВ «Забудовник»', note: 'завдаток за квартиру' };
  c.ops = [paid, buy];
  assert.deepEqual(after(letter(c), '2. Джерела коштів і характер операцій').filter((b) => b.t === 'p').map((b) => b.text), [
    `14.10.2026 з рахунку списано 100${N}000,00 грн (1 операція), з них:`,
    `Заплановані платежі, яких ще не проведено: 700${N}000,00 грн (1 операція), з них:`,
  ]);
});

test('several instalments to one developer still name one seller', () => {
  const op = { ...newOp('purchase'), dir: 'out', date: '2026-10-01', dateTo: '2026-10-20', count: 3, amount: 900000, party: 'ТОВ «Забудовник»', note: 'внески за квартиру за договором від 01.09.2026' };
  assert.equal(
    opStatement(op),
    `З 01.10.2026 по 20.10.2026, 3 списання на загальну суму 900${N}000,00 грн. Продавець: ТОВ «Забудовник». Суть операцій: внески за квартиру за договором від 01.09.2026.`,
  );
});

test('a fee of an advocate is explained without naming the client', () => {
  const op = {
    ...newOp('advocate'), date: '2026-10-05', amount: 20000, party: '',
    note: 'гонорар за правничу допомогу; відомості про клієнта становлять адвокатську таємницю',
    docs: { declaration: 'have', advocate_license: 'have' },
  };
  assert.equal(
    opStatement(op),
    `05.10.2026, надходження 20${N}000,00 грн. Суть операції: гонорар за правничу допомогу; відомості про клієнта становлять адвокатську таємницю. `
      + 'Підтвердження: декларація про майновий стан і доходи; копія свідоцтва про право на заняття адвокатською діяльністю.',
  );
  // Якщо платника все ж названо, він потрапляє в лист, як у будь-якій іншій операції.
  assert.match(opStatement({ ...op, party: 'ТОВ «Приклад»' }), /грн\. Платник: ТОВ «Приклад»\. Суть операції/);
});

test('a letter with a purchase and a fee sums each of them under its own heading', () => {
  const c = person();
  c.ops = [
    { ...newOp('advocate'), date: '2026-10-05', amount: 20000, party: '', note: 'гонорар за правничу допомогу', docs: { declaration: 'have' } },
    { ...newOp('purchase'), dir: 'out', date: '2026-10-14', amount: 2400000, party: 'Гончаренко Ірина Василівна', note: 'оплата за квартиру', docs: { purchase_contract: 'have' } },
  ];
  assert.deepEqual(after(letter(c), '2. Джерела коштів і характер операцій'), [
    { t: 'p', text: `За період з 05.10.2026 по 14.10.2026 на рахунок надійшло 20${N}000,00 грн (1 операція), з них:` },
    { t: 'list', items: [`доходи від адвокатської діяльності: 20${N}000,00 грн (1 операція).`] },
    { t: 'p', text: `За цей період з рахунку списано 2${N}400${N}000,00 грн (1 операція), з них:` },
    { t: 'list', items: [`оплата за придбане майно: 2${N}400${N}000,00 грн (1 операція).`] },
  ]);
});

test('a public servant and a person of an independent profession are introduced in their own words', () => {
  const c = person();
  c.profile.address = '';
  c.profile.occupation = 'public';
  c.profile.occupationDetails = 'головний спеціаліст відділу освіти міської ради';
  assert.deepEqual(after(letter(c), '1. Відомості про мене'), [
    { t: 'p', text: 'Я, Коваленко Олена Петрівна, перебуваю на публічній службі: головний спеціаліст відділу освіти міської ради.' },
  ]);
  c.profile.occupation = 'independent';
  c.profile.occupationDetails = 'адвокат, свідоцтво № 1234 від 12.03.2015.';
  assert.deepEqual(after(letter(c), '1. Відомості про мене'), [
    { t: 'p', text: 'Я, Коваленко Олена Петрівна, проваджу незалежну професійну діяльність: адвокат, свідоцтво № 1234 від 12.03.2015.' },
  ]);
});

test('a sum in a foreign currency is named in that currency, with the hryvnia equivalent when the person gave one', () => {
  const op = { ...newOp('abroad'), date: '2026-10-05', amount: 12000, ccy: 'USD', uah: 498000, party: 'ACME Inc.', note: 'оплата за контрактом' };
  assert.equal(opStatement(op), `05.10.2026, надходження 12${N}000,00 USD (у гривневому еквіваленті 498${N}000,00 грн). Платник: ACME Inc. Суть операції: оплата за контрактом.`);
  assert.equal(opStatement({ ...op, uah: 0 }), `05.10.2026, надходження 12${N}000,00 USD. Платник: ACME Inc. Суть операції: оплата за контрактом.`);
  assert.match(opStatement({ ...op, count: 3, dateTo: '2026-10-20' }), new RegExp(`^З 05\\.10\\.2026 по 20\\.10\\.2026, 3 надходження на загальну суму 12${N}000,00 USD \\(у гривневому еквіваленті 498${N}000,00 грн\\)\\.`));
});

test('totals are given separately for every currency', () => {
  const c = person();
  c.ops = [
    c.ops[0],
    { ...newOp('abroad'), date: '2026-10-07', amount: 1200, ccy: 'USD', party: 'ACME Inc.', note: 'оплата за контрактом' },
    { ...newOp('abroad'), date: '2026-10-09', amount: 300, ccy: 'EUR', party: 'ACME GmbH', note: 'оплата за контрактом' },
  ];
  const blocks = after(letter(c), '2. Джерела коштів і характер операцій');
  assert.deepEqual(blocks, [
    { t: 'p', text: `За період з 05.10.2026 по 09.10.2026 на рахунок надійшло 10${N}000,00 грн, 1${N}200,00 USD і 300,00 EUR (3 операції), з них:` },
    { t: 'list', items: [`перекази від близьких родичів: 10${N}000,00 грн (1 операція);`, `дохід з-за кордону: 1${N}200,00 USD і 300,00 EUR (2 операції).`] },
  ]);
});

test('the register names the currency of every sum once a foreign one is there', () => {
  const c = person();
  c.withTable = true;
  c.ops = [c.ops[0], { ...newOp('abroad'), dir: 'out', date: '2026-10-07', amount: 1200, ccy: 'USD', party: 'ACME Inc.', note: 'повернення' }];
  const table = letter(c).find((b) => b.t === 'table');
  assert.equal(table.head[2], 'Сума');
  assert.deepEqual(table.rows.map((row) => row[2]), [`+10${N}000,00 грн`, `−1${N}200,00 USD`]);
});

// Знахідка перевірки: гривневий еквівалент, який людина вписала сама, був у листі, а в реєстрі його не було.
test('the register repeats the hryvnia equivalent the person gave for a sum in foreign currency', () => {
  const c = person();
  c.withTable = true;
  c.ops = [
    c.ops[0],
    { ...newOp('abroad'), date: '2026-10-07', amount: 1250, ccy: 'USD', uah: 52300.5, party: 'ACME Inc.', note: 'оплата за контрактом' },
    { ...newOp('abroad'), dir: 'out', date: '2026-10-09', amount: 300, ccy: 'EUR', party: 'ACME GmbH', note: 'повернення' },
  ];
  const table = letter(c).find((b) => b.t === 'table');
  assert.deepEqual(table.rows.map((row) => row[2]), [`+10${N}000,00 грн`, `+1${N}250,00 USD (52${N}300,50 грн)`, `−300,00 EUR`]);
});

// Лист називає лише те, що людина підтвердила.
test('a document the person has not named yet is left out of the letter instead of being guessed', () => {
  const op = {
    ...newOp('fop_new'), date: '2026-11-05', amount: 12000, party: 'ТОВ «Приклад»', note: 'перша оплата від клієнта',
    docs: { fop_extract: 'have', fop_premises: 'have', fop_contract: 'will' },
    docsText: { fop_extract: 'Витяг з Єдиного державного реєстру про реєстрацію ФОП' },
  };
  assert.equal(
    opStatement(op),
    `05.11.2026, надходження 12${N}000,00 грн. Платник: ТОВ «Приклад». Суть операції: перша оплата від клієнта. Підтвердження: витяг з Єдиного державного реєстру про реєстрацію ФОП.`,
  );
});

test('a payment document is named without a contract the person never mentioned', () => {
  const op = { ...newOp('fop_other'), date: '2026-11-05', amount: 700, party: 'Сидоренко Ігор', note: 'повернення завдатку', docs: { basis_doc: 'none', payment_proof: 'have' } };
  assert.match(opStatement(op), /Підтвердження: платіжний документ про отримання оплати\.$/);
});

test('money from a wife is confirmed by the marriage certificate, not by a birth certificate', () => {
  const op = { ...newOp('family'), date: '2026-11-05', amount: 9000, party: 'Коваленко Ірина', relation: 'дружина', note: 'переказ на спільні витрати', docs: { kinship: 'have' } };
  assert.match(opStatement(op), /Підтвердження: копія свідоцтва про шлюб\.$/);
});

test('an assurance that does not fit the case stays out of the letter even when it was ticked earlier', () => {
  const c = person();
  c.profile.occupation = 'independent';
  c.ops = [{ ...newOp('advocate'), date: '2026-10-03', amount: 30000, note: 'гонорар за правничу допомогу' }];
  c.assurances = { lawful: true, no_business: true, fop_account: true, advocate_secret: true };
  const texts = letter(c).filter((b) => b.t === 'p').map((b) => b.text);
  assert.ok(texts.includes('Підтверджую, що кошти на моїх рахунках мають законне походження.'));
  assert.ok(texts.some((text) => text.startsWith('Договори про надання правничої допомоги, акти наданих послуг, рахунки та інші документи, пов’язані з наданням правничої допомоги клієнтам')));
  assert.ok(!texts.some((text) => text.includes('рахунок ФОП')), texts.join(' | '));
  assert.ok(!texts.some((text) => text.includes('для підприємницької діяльності не використовую')), texts.join(' | '));
});

test('a document named in own words stands in the explanation of the operation and among the attachments', () => {
  const c = person();
  const op = { ...newOp('own'), date: '2026-10-07', amount: 90000, party: 'мій рахунок в іншому банку', note: 'переказ власних коштів', docs: { other_bank: 'have' }, own: ['Звіт про оцінку майна', 'Декларація НАЗК'] };
  c.ops = [op];
  assert.match(opStatement(op), /Підтвердження: виписка з рахунку в іншому банку за період; звіт про оцінку майна; декларація НАЗК\.$/);
  assert.deepEqual(letterAttachments(c).map((entry) => entry.text), ['Виписка з рахунку в іншому банку за період', 'Звіт про оцінку майна', 'Декларація НАЗК']);
  const blocks = letter(c);
  const heading = headings(blocks).find((text) => text.endsWith('Додатки'));
  assert.deepEqual(after(blocks, heading)[0].items, ['Виписка з рахунку в іншому банку за період.', 'Звіт про оцінку майна.', 'Декларація НАЗК.']);
});

// Знахідка перевірки: документ, вписаний з малої літери, так і стояв окремим пунктом додатків: «4. книга обліку…».
test('every attachment starts with a capital letter, however the person typed it', () => {
  const c = person();
  const op = { ...newOp('advocate'), date: '2026-10-07', amount: 90000, note: 'гонорар за правничу допомогу', docs: { declaration: 'have' }, own: ['книга обліку доходів і витрат за 2026 рік', 'eBay: звіт про продажі'] };
  c.ops = [op];
  // У реченні про операцію назви стоять після двокрапки, тож там мала літера на місці.
  assert.match(opStatement(op), /Підтвердження: декларація про майновий стан і доходи; книга обліку доходів і витрат за 2026 рік; eBay: звіт про продажі\.$/);
  assert.deepEqual(letterAttachments(c).map((entry) => entry.text), ['Декларація про майновий стан і доходи', 'Книга обліку доходів і витрат за 2026 рік', 'eBay: звіт про продажі']);
  const blocks = letter(c);
  const heading = headings(blocks).find((text) => text.endsWith('Додатки'));
  assert.deepEqual(after(blocks, heading)[0].items, ['Декларація про майновий стан і доходи.', 'Книга обліку доходів і витрат за 2026 рік.', 'eBay: звіт про продажі.']);
  // У переліку для людини власний документ теж стоїть із великої літери.
  const table = buildChecklistDoc(c, { today: TODAY, deadline: null }).find((b) => b.t === 'table');
  assert.ok(table.rows.some((row) => row[0] === 'Книга обліку доходів і витрат за 2026 рік'), JSON.stringify(table.rows.map((row) => row[0])));
});

// Знахідка перевірки: відмова передати документи про клієнтів стояла серед запевнень,
// а повідомлення, яке лист обіцяє банку, не було названо в додатках.
test('the words about advocate secrecy stand in a section of their own, and the promised notice is named among the attachments', () => {
  const c = person();
  c.profile.occupation = 'independent';
  c.ops = [{ ...newOp('advocate'), date: '2026-10-03', amount: 30000, note: 'гонорар за правничу допомогу', docs: { declaration: 'have' } }];
  c.assurances = { lawful: true, advocate_secret: true, advocate_notice: true };
  const blocks = letter(c);
  assert.deepEqual(headings(blocks), ['1. Відомості про мене', '2. Джерела коштів і характер операцій', '3. Пояснення щодо операцій', '4. Адвокатська таємниця', '5. Запевнення', '6. Додатки']);
  const secrecy = after(blocks, '4. Адвокатська таємниця');
  assert.equal(secrecy.length, 2);
  assert.match(secrecy[0].text, /становлять адвокатську таємницю відповідно до статей 21–23 .* тому до відповіді їх не додаю\.$/);
  assert.equal(secrecy[1].text, 'Щодо таких документів надаю окреме повідомлення про адвокатську таємницю.');
  assert.deepEqual(after(blocks, '5. Запевнення'), [{ t: 'p', text: 'Підтверджую, що кошти на моїх рахунках мають законне походження.' }]);
  assert.deepEqual(after(blocks, '6. Додатки')[0].items, ['Декларація про майновий стан і доходи.', 'Повідомлення про адвокатську таємницю.']);
});

test('the notice is named among the attachments only when the letter promises it, and it does not count as a document about the operations', () => {
  const c = person();
  c.ops = [{ ...newOp('advocate'), date: '2026-10-03', amount: 30000, note: 'гонорар за правничу допомогу', docs: { declaration: 'have' } }];
  c.assurances = { advocate_secret: true };
  let blocks = letter(c);
  assert.deepEqual(after(blocks, headings(blocks).find((text) => text.endsWith('Додатки')))[0].items, ['Декларація про майновий стан і доходи.']);
  assert.equal(after(blocks, headings(blocks).find((text) => text.endsWith('Адвокатська таємниця'))).length, 1);
  assert.ok(!headings(blocks).some((text) => text.endsWith('Запевнення')));

  // Документів про операції немає: вступ про них мовчить, а повідомлення все одно названо в додатках.
  c.ops[0].docs = {};
  c.assurances = { advocate_notice: true };
  blocks = letter(c);
  assert.match(blocks[2].text, /надаю пояснення щодо операцій за моїм рахунком\.$/);
  assert.deepEqual(after(blocks, headings(blocks).find((text) => text.endsWith('Додатки')))[0].items, ['Повідомлення про адвокатську таємницю.']);

  // Позначка лишилася від іншої справи: гонорару немає, тож ні розділу, ні додатка.
  c.ops = [{ ...newOp('family'), date: '2026-10-03', amount: 3000, party: 'Коваль Марія Іванівна', relation: 'мати', note: 'допомога' }];
  c.assurances = { advocate_secret: true, advocate_notice: true };
  blocks = letter(c);
  assert.ok(!headings(blocks).some((text) => /таємниця|Додатки/.test(text)), headings(blocks).join(' | '));
});

// Знахідка перевірки: серію переказів від однієї людини лист підписував «Платники:».
// Скільки платників у серії, сервіс не знає, тож називає іншу сторону словами, які пасують і одному, і кільком.
test('a series of operations names the other side in words that fit one payer and many', () => {
  const series = { ...newOp('family'), date: '2026-10-03', dateTo: '2026-10-28', count: 4, amount: 6000, party: 'Коваленко Марія Іванівна', relation: 'мати', note: 'допомога на навчання' };
  assert.equal(opStatement(series), `З 03.10.2026 по 28.10.2026, 4 надходження на загальну суму 6${N}000,00 грн. Від кого: Коваленко Марія Іванівна (мати). Суть операцій: допомога на навчання.`);
  assert.equal(/Платники|Отримувачі/.test(opStatement(series)), false);
  const paid = { ...newOp('fop_other'), dir: 'out', date: '2026-10-03', count: 3, amount: 9000, party: 'ТОВ «Нова пошта»', note: 'оплата доставки' };
  assert.match(opStatement(paid), /3 списання на загальну суму 9\s000,00 грн\. Кому: ТОВ «Нова пошта»\. Суть операцій: оплата доставки\./);
  // Одна операція, як і раніше, називає платника чи отримувача прямо.
  assert.match(opStatement({ ...series, count: 1, dateTo: '' }), /Платник: Коваленко Марія Іванівна \(мати\)\./);
  assert.match(opStatement({ ...paid, count: 1 }), /Отримувач: ТОВ «Нова пошта»\./);
  // Назва, яку дає сам вид операції («Джерело коштів»), у серії лишається собою.
  const own = { ...newOp('own'), date: '2026-10-03', count: 2, amount: 9000, party: 'власний депозит у ПриватБанку', note: 'повернення депозиту' };
  assert.match(opStatement(own), /Джерело коштів: власний депозит у ПриватБанку\./);
});

// Знахідки перевірки: «Рахунок: 4321» замість картки; IBAN, набраний групами, у шапці Word лишав останню цифру на новому рядку.
test('the header calls a card a card and writes an account number in one piece', () => {
  const line = (account) => {
    const c = person();
    c.profile.account = account;
    return letter(c)[0].lines.at(-1);
  };
  // Картка: банк упізнає її за чотирма останніми цифрами, повний номер у листі не потрібен.
  assert.equal(line('4321'), 'Картка: ****4321');
  assert.equal(line('5168 7422 1234 4321'), 'Картка: ****4321');
  assert.equal(line('5168742212344321'), 'Картка: ****4321');
  // Номер, який людина вже закрила зірочками, і слово «картка», яке вона написала сама, лишаються її словами.
  assert.equal(line('5168 **** **** 4321'), 'Картка: 5168 **** **** 4321');
  assert.equal(line('**** 4321'), 'Картка: **** 4321');
  assert.equal(line('картка Visa *4321'), 'Картка Visa *4321');
  // IBAN стає одним словом великими літерами: Word або вміщує його в рядок, або переносить цілим.
  assert.equal(line('ua21 3223 1300 0002 6007 2335 6600 1'), 'Рахунок: UA213223130000026007233566001');
  assert.equal(line('UA213223130000026007233566001'), 'Рахунок: UA213223130000026007233566001');
  assert.equal(line('PL61 1090 1014 0000 0712 1981 2874'), 'Рахунок: PL61109010140000071219812874');
  // Усе інше лист повторює як є: номер рахунку старого зразка, назву рахунку.
  assert.equal(line('26007233566001'), 'Рахунок: 26007233566001');
  assert.equal(line('поточний рахунок у гривні'), 'Рахунок: поточний рахунок у гривні');
  const none = person();
  none.profile.account = '  ';
  assert.equal(letter(none)[0].lines.some((text) => /Рахунок|Картка/.test(text)), false);
});

// Знахідка перевірки: звіти двох різних платформ з однаковою назвою зливалися в «Додатках» в один пункт.
test('a paper about the other side is listed once for each payer: two platforms give two reports, one platform gives one', () => {
  const report = (party, fields = {}) => ({
    ...newOp('fop_abroad'), date: '2026-10-07', amount: 1200, ccy: 'USD', party, note: 'виплата за виконані замовлення',
    docs: { platform_report: 'have' }, docsText: { platform_report: 'Звіт платформи про виплати' }, ...fields,
  });
  const c = fop();
  c.ops = [report('Upwork'), report('Fiverr', { date: '2026-10-09' }), report('upwork ', { date: '2026-10-20' })];
  assert.deepEqual(letterAttachments(c), [
    { text: 'Звіт платформи про виплати', ops: [1, 3] },
    { text: 'Звіт платформи про виплати', ops: [2] },
  ]);
  assert.deepEqual(after(letter(c), '5. Додатки')[0].items, [
    'Звіт платформи про виплати (до операцій 1, 3).',
    'Звіт платформи про виплати (до операції 2).',
  ]);
  // Поки платформу не названо, сервіс не знає, чи це різні звіти, і пункту не подвоює.
  c.ops = [report(''), report(' ', { date: '2026-10-09' })];
  assert.deepEqual(letterAttachments(c), [{ text: 'Звіт платформи про виплати', ops: [1, 2] }]);

  // Те саме з доходами відправника: у матері й у брата це два різні документи, у матері за два перекази один.
  const p = person();
  const gift = (party, relation, date) => ({ ...newOp('family'), date, amount: 5000, party, relation, note: 'допомога', docs: { donor_income: 'have' } });
  p.ops = [gift('Коваленко Марія Іванівна', 'мати', '2026-11-03'), gift('Коваленко Андрій Петрович', 'брат', '2026-11-05'), gift('Коваленко Марія Іванівна', 'мати', '2026-11-10')];
  assert.deepEqual(letterAttachments(p), [
    { text: 'Документ про доходи відправника коштів', ops: [1, 3] },
    { text: 'Документ про доходи відправника коштів', ops: [2] },
  ]);
});

// Знахідка перевірки: у шапці стояв один рахунок, хоча валюта надійшла на інший, валютний.
test('several accounts or cards typed through a comma stand in the header each on its own line', () => {
  const lines = (account) => {
    const c = person();
    c.profile.account = account;
    return letter(c)[0].lines.filter((text) => /^(Рахунок|Картк)/.test(text));
  };
  assert.deepEqual(
    lines('ua21 3223 1300 0002 6007 2335 6600 1, UA903052990000026001234567890'),
    ['Рахунок: UA213223130000026007233566001', 'Рахунок: UA903052990000026001234567890'],
  );
  assert.deepEqual(lines('UA213223130000026007233566001; 5168 7422 1234 4321;'), ['Рахунок: UA213223130000026007233566001', 'Картка: ****4321']);
  assert.deepEqual(lines('4321, 8765 ,26007233566001'), ['Картка: ****4321', 'Картка: ****8765', 'Рахунок: 26007233566001']);
  // Власні слова з комою лишаються одним рядком: ділити їх на «рахунки» сервіс не береться.
  assert.deepEqual(lines('поточний рахунок у гривні, відкритий у 2020 році'), ['Рахунок: поточний рахунок у гривні, відкритий у 2020 році']);
  assert.deepEqual(lines('UA213223130000026007233566001 (гривня), UA903052990000026001234567890 (долари)'), ['Рахунок: UA213223130000026007233566001 (гривня), UA903052990000026001234567890 (долари)']);
  assert.deepEqual(lines('картка Visa *4321, картка *8765'), ['Картка Visa *4321, картка *8765']);
});

// Знахідка перевірки: платіжні документи різних операцій зливалися в «Додатках» в один пункт.
test('a paper that every operation has its own is listed for each operation, a shared one is listed once', () => {
  const c = person();
  c.ops = [
    { ...newOp('family'), date: '2026-11-03', amount: 5000, party: 'Коваленко Марія Іванівна', relation: 'мати', note: 'допомога', docs: { sender_receipt: 'have', donor_income: 'have' } },
    { ...newOp('family'), date: '2026-11-10', amount: 7000, party: 'Коваленко Марія Іванівна', relation: 'мати', note: 'допомога', docs: { sender_receipt: 'have', donor_income: 'have' } },
  ];
  // Квитанція в кожного переказу своя; документ про доходи відправника один на обидві операції.
  assert.deepEqual(after(letter(c), '5. Додатки')[0].items, [
    'Квитанція банку відправника про переказ (до операції 1).',
    'Документ про доходи відправника коштів.',
    'Квитанція банку відправника про переказ (до операції 2).',
  ]);
  assert.deepEqual(letterAttachments(c), [
    { text: 'Квитанція банку відправника про переказ', ops: [1] },
    { text: 'Документ про доходи відправника коштів', ops: [1, 2] },
    { text: 'Квитанція банку відправника про переказ', ops: [2] },
  ]);

  // Одна операція: уточнювати, до якої вона, не треба.
  c.ops = [c.ops[0]];
  assert.deepEqual(after(letter(c), '5. Додатки')[0].items, ['Квитанція банку відправника про переказ.', 'Документ про доходи відправника коштів.']);
});

// Знахідка перевірки: волонтер оплатив із зібраних коштів те, на що збирав, а лист називав це списання «збір коштів».
test('spending of the collected money is named as spending in the summary of the letter', () => {
  const c = person();
  c.ops = [
    { ...newOp('fundraising'), dir: 'in', date: '2026-10-05', dateTo: '2026-10-25', count: 815, amount: 612000, party: 'учасники збору', note: 'внески на автомобіль для підрозділу за оголошенням від 01.10.2026', docs: { fund_post: 'have' } },
    { ...newOp('fundraising'), dir: 'out', date: '2026-10-27', amount: 540000, party: 'ТОВ «Приклад Авто»', note: 'оплата автомобіля, на який оголошено збір', docs: { fund_report: 'have' }, docsText: { fund_report: 'Рахунок і акт приймання-передачі автомобіля' } },
  ];
  assert.deepEqual(after(letter(c), '2. Джерела коштів і характер операцій'), [
    { t: 'p', text: `За період з 05.10.2026 по 27.10.2026 на рахунок надійшло 612${N}000,00 грн (815 операцій), з них:` },
    { t: 'list', items: [`збір коштів: 612${N}000,00 грн (815 операцій).`] },
    { t: 'p', text: `За цей період з рахунку списано 540${N}000,00 грн (1 операція), з них:` },
    { t: 'list', items: [`витрати зібраних коштів за метою збору: 540${N}000,00 грн (1 операція).`] },
  ]);
  assert.equal(
    opStatement(c.ops[1]),
    `27.10.2026, списання 540${N}000,00 грн. Отримувач: ТОВ «Приклад Авто». Суть операції: оплата автомобіля, на який оголошено збір. Підтвердження: рахунок і акт приймання-передачі автомобіля.`,
  );
});

// Позначка документа, якого в переліку цього напрямку немає, в лист не потрапляє.
test('a mark left from the other direction does not reach the letter', () => {
  const c = fop();
  c.ops = [{ ...c.ops[1], docs: { personal_statement: 'have', fop_statement: 'have' } }];
  assert.deepEqual(letterAttachments(c).map((entry) => entry.text), ['Виписка з рахунку ФОП за період']);
});

// Перелік для людини: у покупці бракує не «доходів минулих років», а будь-якого документа про джерело коштів.
test('the checklist document of a purchase names the source of the money once and only while nothing confirms it', () => {
  const purchase = (docs) => {
    const c = person();
    c.ops = [{ ...newOp('purchase'), dir: 'out', date: '2026-10-14', amount: 2400000, party: 'Гончаренко Ірина Василівна', note: 'оплата за квартиру', docs }];
    return JSON.stringify(buildChecklistDoc(c, { today: TODAY, deadline: null }));
  };
  const bare = purchase({ purchase_contract: 'have' });
  assert.match(bare, /Документ про джерело коштів на покупку/);
  assert.doesNotMatch(bare, /Документи про доходи минулих років/);
  const full = purchase({ purchase_contract: 'have', gift_contract: 'have', credit_contract: 'have' });
  assert.doesNotMatch(full, /Документ про джерело коштів на покупку/);
  assert.doesNotMatch(full, /Документи про доходи минулих років/);
});
