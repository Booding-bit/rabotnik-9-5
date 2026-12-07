import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCase, newOp, normalizeCase, CASE_VERSION, caseHasContent, MAX_OWN, MAX_NOTE, MAX_LINES_TEXT } from '../src/js/case.js';
import { loadCase, saveCase, clearCase, STORAGE_KEY } from '../src/js/store.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    data,
  };
}

const brokenStorage = {
  getItem() { throw new Error('denied'); },
  setItem() { throw new Error('denied'); },
  removeItem() { throw new Error('denied'); },
};

test('an empty case starts as a private person with nothing filled in', () => {
  const c = emptyCase();
  assert.equal(c.v, CASE_VERSION);
  assert.equal(c.who, 'person');
  assert.deepEqual(c.ops, []);
  assert.deepEqual(c.situations, []);
  assert.equal(c.request.deadlineMode, 'auto');
  assert.equal(c.request.text, '');
  assert.equal(c.profile.name, '');
  assert.equal(c.truthConfirmed, false);
  assert.equal(c.withTable, false);
});

test('garbage instead of a saved case gives an empty case', () => {
  assert.deepEqual(normalizeCase(null), emptyCase());
  assert.deepEqual(normalizeCase('text'), emptyCase());
  assert.deepEqual(normalizeCase([1, 2]), emptyCase());
  assert.deepEqual(normalizeCase({ v: 99, who: 'fop' }), emptyCase());
});

test('known fields survive normalisation', () => {
  const c = normalizeCase({
    v: 1,
    who: 'fop',
    request: { text: 'Просимо надати документи', received: '2026-11-27', deadlineMode: 'workdays', deadlineDays: 3, number: '123/45' },
    profile: { name: 'Коваленко Олена Петрівна', bank: 'АТ КБ «ПриватБанк»', fop: { group: '3', activity: 'розробка сайтів' } },
    truthConfirmed: true,
    withTable: true,
    extraNote: 'Додаткове пояснення.',
  });
  assert.equal(c.who, 'fop');
  assert.equal(c.request.text, 'Просимо надати документи');
  assert.equal(c.request.received, '2026-11-27');
  assert.equal(c.request.deadlineMode, 'workdays');
  assert.equal(c.request.deadlineDays, 3);
  assert.equal(c.request.number, '123/45');
  assert.equal(c.profile.name, 'Коваленко Олена Петрівна');
  assert.equal(c.profile.bank, 'АТ КБ «ПриватБанк»');
  assert.equal(c.profile.fop.group, '3');
  assert.equal(c.profile.fop.activity, 'розробка сайтів');
  assert.equal(c.profile.address, '');
  assert.equal(c.truthConfirmed, true);
  assert.equal(c.withTable, true);
  assert.equal(c.extraNote, 'Додаткове пояснення.');
});

test('an unknown audience or deadline mode falls back to the default', () => {
  const c = normalizeCase({ v: 1, who: 'company', request: { deadlineMode: 'soon', deadlineDays: 400 } });
  assert.equal(c.who, 'person');
  assert.equal(c.request.deadlineMode, 'auto');
  assert.equal(c.request.deadlineDays, null);
});

test('an operation with a situation of another audience becomes a free-form one', () => {
  const person = normalizeCase({ v: 1, who: 'person', ops: [{ situation: 'fop_clients' }, { situation: 'nope' }, { situation: 'family' }] });
  assert.deepEqual(person.ops.map((o) => o.situation), ['other', 'other', 'family']);
  const fop = normalizeCase({ v: 1, who: 'fop', ops: [{ situation: 'family' }, { situation: 'fop_clients' }] });
  assert.deepEqual(fop.ops.map((o) => o.situation), ['fop_other', 'fop_clients']);
});

test('document marks are kept only for documents of the situation and for known marks', () => {
  const c = normalizeCase({
    v: 1,
    ops: [{
      situation: 'family',
      docs: { kinship: 'have', sender_receipt: 'maybe', fop_act: 'have', donor_income: 'will', gift_contract: 'none' },
      docsText: { kinship: 'Копія мого свідоцтва про народження', fop_act: 'Акт', donor_income: 42 },
    }],
  });
  assert.deepEqual(c.ops[0].docs, { kinship: 'have', donor_income: 'will', gift_contract: 'none' });
  assert.deepEqual(c.ops[0].docsText, { kinship: 'Копія мого свідоцтва про народження' });
});

test('amounts and counts are coerced to safe numbers', () => {
  const c = normalizeCase({
    v: 1,
    ops: [
      { situation: 'family', amount: '1500.456', count: 0 },
      { situation: 'family', amount: -5, count: 2.7 },
      { situation: 'family', amount: 'abc', count: '3' },
      { situation: 'family', amount: 10000 },
    ],
  });
  assert.deepEqual(c.ops.map((o) => o.amount), [1500.46, 0, 0, 10000]);
  assert.deepEqual(c.ops.map((o) => o.count), [1, 2, 3, 1]);
});

test('dates are stored in ISO form and impossible dates are dropped', () => {
  const c = normalizeCase({
    v: 1,
    request: { received: '27.11.2026', deadlineDate: '31.02.2026' },
    ops: [{ situation: 'family', date: '05.11.2026', dateTo: '2026-11-30' }, { situation: 'family', date: 'учора' }],
  });
  assert.equal(c.request.received, '2026-11-27');
  assert.equal(c.request.deadlineDate, '');
  assert.equal(c.ops[0].date, '2026-11-05');
  assert.equal(c.ops[0].dateTo, '2026-11-30');
  assert.equal(c.ops[1].date, '');
});

test('operation ids are unique and survive when they already are', () => {
  const c = normalizeCase({ v: 1, ops: [{ id: 'a', situation: 'family' }, { id: 'a', situation: 'family' }, { situation: 'family' }] });
  const ids = c.ops.map((o) => o.id);
  assert.equal(ids[0], 'a');
  assert.equal(new Set(ids).size, 3);
  assert.ok(ids.every((id) => typeof id === 'string' && id.length > 0));
});

// Номер операції стає частиною назв полів і шляхів («ops.<номер>.party»). Крапка в ньому розірвала б шлях,
// і виправлення такої операції мовчки зникали б, тому номер із чужими знаками замінюється свіжим.
test('an operation id with anything but letters, digits, a dash and an underscore is replaced by a fresh one', () => {
  const odd = ['a.b', 'x:y', 'з пробілом', '"><img src=x>', "' onfocus='x'", '</script>', '#', ' ', 'a'.repeat(41)];
  const c = normalizeCase({ v: 1, ops: [...odd, 'demo1', 'op_1-A', '__proto__', 'constructor'].map((id) => ({ id, situation: 'family' })) });
  const ids = c.ops.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.filter((id) => !/^[A-Za-z0-9_-]{1,40}$/.test(id)), []);
  for (const id of odd) assert.ok(!ids.includes(id), id);
  // Звичні номери лишаються собою, тож збережена справа не змінюється від завантаження.
  assert.deepEqual(ids.slice(odd.length), ['demo1', 'op_1-A', '__proto__', 'constructor']);
});

test('the direction of an operation is incoming unless it is marked outgoing', () => {
  const c = normalizeCase({ v: 1, ops: [{ situation: 'family', dir: 'out' }, { situation: 'family', dir: 'sideways' }] });
  assert.deepEqual(c.ops.map((o) => o.dir), ['out', 'in']);
});

test('situations picked for the analysis are limited to the audience and not repeated', () => {
  const c = normalizeCase({ v: 1, who: 'fop', situations: ['family', 'fop_clients', 'fop_clients', 'crypto', 'nope'] });
  assert.deepEqual(c.situations, ['fop_clients', 'crypto']);
});

test('assurances keep only known ids that are switched on', () => {
  const c = normalizeCase({ v: 1, assurances: { lawful: true, cooperate: false, invented: true, fop_taxes: true } });
  assert.deepEqual(c.assurances, { lawful: true });
});

test('very long texts are cut', () => {
  const c = normalizeCase({ v: 1, request: { text: 'а'.repeat(30000) }, profile: { name: 'б'.repeat(1000) } });
  assert.equal(c.request.text.length, 20000);
  assert.equal(c.profile.name.length, 300);
});

test('a new operation belongs to the given situation and has its own id', () => {
  const a = newOp('family');
  const b = newOp('family');
  assert.equal(a.situation, 'family');
  assert.equal(a.dir, 'in');
  assert.equal(a.count, 1);
  assert.equal(a.amount, 0);
  assert.deepEqual(a.docs, {});
  assert.equal(a.imported, '');
  assert.notEqual(a.id, b.id);
});

test('the line of the statement an operation came from is kept but cut to a sane length', () => {
  const c = normalizeCase({ v: 1, ops: [{ situation: 'family', imported: 'я'.repeat(500) }, { situation: 'family' }] });
  assert.equal(c.ops[0].imported.length, 300);
  assert.equal(c.ops[1].imported, '');
});

test('a case is saved and read back', () => {
  const storage = memoryStorage();
  const c = emptyCase();
  c.profile.name = 'Коваленко Олена Петрівна';
  c.ops.push({ ...newOp('family'), date: '2026-11-05', amount: 10000 });
  assert.equal(saveCase(storage, c), true);
  assert.ok(storage.data.has(STORAGE_KEY));
  const back = loadCase(storage);
  assert.equal(back.profile.name, 'Коваленко Олена Петрівна');
  assert.equal(back.ops.length, 1);
  assert.equal(back.ops[0].amount, 10000);
});

test('broken saved data gives an empty case', () => {
  assert.deepEqual(loadCase(memoryStorage({ [STORAGE_KEY]: '{not json' })), emptyCase());
  assert.deepEqual(loadCase(memoryStorage()), emptyCase());
});

test('a storage that refuses access does not break the service', () => {
  assert.deepEqual(loadCase(brokenStorage), emptyCase());
  assert.equal(saveCase(brokenStorage, emptyCase()), false);
  assert.doesNotThrow(() => clearCase(brokenStorage));
  assert.deepEqual(loadCase(null), emptyCase());
  assert.equal(saveCase(null, emptyCase()), false);
});

test('clearing removes the saved case', () => {
  const storage = memoryStorage();
  saveCase(storage, emptyCase());
  clearCase(storage);
  assert.equal(storage.data.has(STORAGE_KEY), false);
});

test('the example mark and the fields of additional letters survive saving in a safe shape', () => {
  const c = normalizeCase({
    v: 1,
    demo: true,
    extra: {
      reason: { blockedSince: '25.11.2026', junk: 1 },
      extension: { until: '2026-12-09', reason: 'довідку ще не сформовано', partial: 'yes' },
      followup: {
        date: '2026-12-01',
        items: [{ question: 'Чому?', answer: 'Тому.' }, 'junk', { question: 5 }],
        attachments: ['Довідка', 7, ''],
      },
      complaint: 'junk',
      nope: { a: 1 },
    },
  });
  assert.equal(c.demo, true);
  assert.deepEqual(c.extra, {
    reason: { blockedSince: '2026-11-25' },
    extension: { until: '2026-12-09', reason: 'довідку ще не сформовано', partial: false },
    followup: {
      date: '2026-12-01',
      items: [{ question: 'Чому?', answer: 'Тому.' }, { question: '', answer: '' }],
      attachments: ['Довідка', ''],
    },
  });
  assert.equal(emptyCase().demo, false);
  assert.deepEqual(emptyCase().extra, {});
  assert.equal(normalizeCase({ v: 1, demo: 'yes' }).demo, false);
});

test('lists inside additional letters are limited', () => {
  const c = normalizeCase({
    v: 1,
    extra: { followup: { items: Array.from({ length: 50 }, () => ({ question: 'я'.repeat(2000), answer: '' })), attachments: Array.from({ length: 80 }, () => 'д') } },
  });
  assert.equal(c.extra.followup.items.length, 20);
  assert.equal(c.extra.followup.items[0].question.length, 1000);
  // Перелік рядків обмежено так само, як поле на екрані: загальною довжиною, а не кількістю рядків.
  // Вісімдесят коротких рядків поле приймає, тож і справа їх не відкидає.
  assert.equal(c.extra.followup.attachments.length, 80);
  assert.equal(MAX_LINES_TEXT, 4000);
  const long = normalizeCase({ v: 1, extra: { followup: { attachments: ['я'.repeat(3000), '', 'ю'.repeat(3000), 'третій'] } } }).extra.followup.attachments;
  // Порожній рядок посередині лишається: поле показує текст таким, яким його набрали.
  assert.deepEqual(long.map((line) => line.length), [3000, 0, 998]);
  assert.equal(long.join('\n').length, MAX_LINES_TEXT);
});

test('an operation of a kind that is always a payment is stored as outgoing', () => {
  const fop = { ...emptyCase(), who: 'fop' };
  fop.ops = [
    { ...newOp('fop_cash'), dir: 'in' },
    { ...newOp('fop_costs') },
    { ...newOp('fop_clients'), dir: 'in' },
    { ...newOp('fop_own'), dir: 'out' },
  ];
  assert.deepEqual(normalizeCase(fop).ops.map((op) => op.dir), ['out', 'out', 'in', 'out']);
});

test('a case counts as started once the visitor has entered something of their own', () => {
  assert.equal(caseHasContent(emptyCase()), false);
  assert.equal(caseHasContent({ ...emptyCase(), who: 'fop' }), false);
  assert.equal(caseHasContent({ ...emptyCase(), request: { ...emptyCase().request, text: '  ' } }), false);

  assert.equal(caseHasContent({ ...emptyCase(), request: { ...emptyCase().request, text: 'Шановний клієнте' } }), true);
  assert.equal(caseHasContent({ ...emptyCase(), situations: ['salary'] }), true);
  assert.equal(caseHasContent({ ...emptyCase(), ops: [newOp('salary')] }), true);
  assert.equal(caseHasContent({ ...emptyCase(), profile: { ...emptyCase().profile, name: 'Коваленко Олена' } }), true);
  assert.equal(caseHasContent({ ...emptyCase(), profile: { ...emptyCase().profile, bank: 'АТ «Ощадбанк»' } }), true);
  assert.equal(caseHasContent({ ...emptyCase(), extra: { reason: { blockedSince: '2026-11-20' } } }), true);
});

test('a payment for a purchase is stored as outgoing whatever direction arrives', () => {
  const c = { ...emptyCase() };
  c.ops = [{ ...newOp('purchase'), dir: 'in', docs: { purchase_contract: 'have', loan_paper: 'will', kinship: 'have' } }, { ...newOp('advocate'), dir: 'in' }];
  const ops = normalizeCase(c).ops;
  assert.deepEqual(ops.map((op) => [op.situation, op.dir]), [['purchase', 'out'], ['advocate', 'in']]);
  // Позначки лишаються тільки для документів цієї ситуації.
  assert.deepEqual(ops[0].docs, { purchase_contract: 'have', loan_paper: 'will' });
});

test('the fields of the notice about advocate secrecy survive saving in a safe shape', () => {
  const c = normalizeCase({
    v: 1,
    extra: { secrecy: { license: '№ 1234 від 12.03.2015', asked: ['договори про надання правничої допомоги', 5], own: 'junk', other: 1 } },
  });
  assert.deepEqual(c.extra, { secrecy: { license: '№ 1234 від 12.03.2015', asked: ['договори про надання правничої допомоги'], own: [] } });
});

test('a remembered state of the other account type is dropped when it is not a real one', () => {
  const op = { situation: 'family', docs: { kinship: 'have' } };
  const make = (alt) => normalizeCase({ v: 1, who: 'person', ops: [{ ...op, alt }] }).ops[0].alt;
  assert.equal(make(undefined), null);
  assert.equal(make('fop'), null);
  assert.equal(make({ who: 'robot', situation: 'fop_clients' }), null);
  assert.equal(make({ who: 'person', situation: 'salary' }), null);
  assert.equal(make({ who: 'fop', situation: 'family' }), null);
  assert.equal(make({ who: 'fop', situation: 'nope' }), null);
  assert.deepEqual(make({ who: 'fop', situation: 'fop_clients', docs: { fop_contract: 'have', kinship: 'have', x: 'have' }, docsText: { fop_contract: 5 } }), {
    who: 'fop', situation: 'fop_clients', docs: { fop_contract: 'have' }, docsText: {},
  });
});

test('situations and assurances of the other account type are kept aside and never shown', () => {
  const c = normalizeCase({
    v: 1,
    who: 'person',
    situations: ['family', 'fop_clients', 'nope'],
    kept: { situations: ['fop_new', 'salary', 7], assurances: { fop_taxes: true, declare: true, nope: true, fop_docs: false } },
    assurances: { lawful: true, fop_real: true },
  });
  assert.deepEqual(c.situations, ['family', 'salary']);
  assert.deepEqual(c.kept.situations, ['fop_clients', 'fop_new']);
  assert.deepEqual(c.assurances, { lawful: true, declare: true });
  assert.deepEqual(c.kept.assurances, { fop_real: true, fop_taxes: true });
  assert.deepEqual(emptyCase().kept, { situations: [], assurances: {} });
});

test('an operation keeps its currency and the hryvnia equivalent only for a foreign one', () => {
  const ops = normalizeCase({
    v: 1,
    who: 'person',
    ops: [
      { situation: 'abroad', amount: 1200, ccy: 'USD', uah: 49800.456 },
      { situation: 'abroad', amount: 1200, ccy: 'usd', uah: 100 },
      { situation: 'abroad', amount: 1200, ccy: 'EUR', uah: -5 },
      { situation: 'abroad', amount: 1200, ccy: 'EUR', uah: 'багато' },
      { situation: 'family', amount: 10 },
    ],
  }).ops;
  assert.deepEqual(ops.map((op) => [op.ccy, op.uah]), [['USD', 49800.46], ['UAH', 0], ['EUR', 0], ['EUR', 0], ['UAH', 0]]);
  assert.equal(newOp('family').ccy, 'UAH');
  assert.equal(newOp('family').uah, 0);
});

// Документ, якого немає в переліку сервісу: людина називає його сама, і лист назве його так само.
test('documents named in own words are kept as trimmed lines, as many as the form field holds', () => {
  assert.deepEqual(newOp('own').own, []);
  const raw = { ...emptyCase(), ops: [{ ...newOp('own'), own: ['  Звіт про оцінку майна ', '', 42, 'Декларація НАЗК', 'третій', 'четвертий', 'п’ятий', 'шостий'] }] };
  assert.deepEqual(normalizeCase(raw).ops[0].own, ['Звіт про оцінку майна', 'Декларація НАЗК', 'третій', 'четвертий', 'п’ятий', 'шостий']);
  assert.deepEqual(normalizeCase({ ...emptyCase(), ops: [{ ...newOp('own'), own: 'рядок' }] }).ops[0].own, []);
  // Поле на екрані вміщує MAX_OWN знаків разом із переходами між рядками. Справа зберігає стільки ж:
  // усе, що поле прийняло, лишається, тож нічого не зникає мовчки.
  assert.equal(MAX_OWN, 600);
  const long = normalizeCase({ ...emptyCase(), ops: [{ ...newOp('own'), own: ['я'.repeat(400), 'ю'.repeat(400), 'третій'] }] }).ops[0].own;
  assert.deepEqual(long.map((line) => line.length), [400, 199]);
  assert.equal(long.join('\n').length, MAX_OWN);
  const exact = normalizeCase({ ...emptyCase(), ops: [{ ...newOp('own'), own: ['я'.repeat(300), 'ю'.repeat(299), 'третій'] }] }).ops[0].own;
  assert.deepEqual(exact.map((line) => line.length), [300, 299]);
});

// Межі довжини знає і справа, і форма: поле на екрані приймає рівно стільки, скільки справа збереже.
test('the limits of long texts are shared with the form', () => {
  assert.equal(MAX_NOTE, 1000);
  assert.equal(normalizeCase({ ...emptyCase(), extraNote: 'я'.repeat(1500) }).extraNote.length, MAX_NOTE);
});
