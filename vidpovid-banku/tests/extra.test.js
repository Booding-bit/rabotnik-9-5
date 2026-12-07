import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXTRA_LETTERS, buildExtra, extraLetterById } from '../src/js/extra.js';
import { demoCase } from '../src/js/demo.js';

const TODAY = '2026-11-28';
const HEADER = [
  'АТ КБ «ПриватБанк»',
  'Клієнт: Коваленко Олена Петрівна',
  'РНОКПП: 1234567890',
  'Адреса: м. Київ, вул. Садова, 10, кв. 5',
  'Телефон: +380 50 000 00 00',
];
const SIGN = { t: 'sign', date: '28 листопада 2026 року', name: 'Коваленко Олена Петрівна' };

function person() {
  return demoCase('person', TODAY);
}

function build(id, params, c = person()) {
  return buildExtra(id, c, params, { today: TODAY });
}

test('six additional letters are offered and only the question about a block is free', () => {
  assert.deepEqual(EXTRA_LETTERS.map((l) => l.id), ['reason', 'extension', 'followup', 'complaint', 'balance', 'secrecy']);
  assert.deepEqual(EXTRA_LETTERS.map((l) => l.tier), ['free', 'extended', 'extended', 'extended', 'extended', 'extended']);
  for (const l of EXTRA_LETTERS) {
    assert.ok(l.title.length > 5 && l.when.length > 10 && l.file.length > 3, `letter ${l.id} lacks texts`);
    for (const field of l.fields) {
      assert.ok(field.key && field.label, `a field of ${l.id} lacks key or label`);
      assert.ok(['date', 'text', 'textarea', 'checkbox', 'qa', 'lines'].includes(field.type), `field ${field.key} has unknown type ${field.type}`);
    }
  }
  assert.equal(extraLetterById('balance').title, 'Заява про перерахування залишку коштів');
  assert.equal(extraLetterById('nope'), null);
});

test('an unknown letter is a programming error', () => {
  assert.throws(() => build('nope', {}), /nope/);
});

test('the question about the reason of a block asks what exactly the bank needs', () => {
  assert.deepEqual(build('reason', { blockedSince: '2026-11-25' }), [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'ЗВЕРНЕННЯ', sub: 'щодо причин обмеження операцій за рахунком' },
    { t: 'p', text: 'З 25.11.2026 банк обмежив операції за моїм рахунком. Переліку пояснень і документів, які потрібно надати, банк не надіслав.' },
    { t: 'p', text: 'Прошу письмово повідомити:' },
    {
      t: 'list',
      ordered: true,
      items: [
        'причину обмеження;',
        'які саме операції викликали запитання;',
        'перелік пояснень і документів, які потрібно надати, та строк їх надання.',
      ],
    },
    { t: 'p', text: 'Пояснення й документи надам одразу після отримання цього переліку.' },
    SIGN,
  ]);
  assert.equal(build('reason', {})[2].text, 'Банк обмежив операції за моїм рахунком. Переліку пояснень і документів, які потрібно надати, банк не надіслав.');
});

test('the request for more time names the reason and the new date', () => {
  assert.deepEqual(build('extension', { until: '2026-12-09', reason: 'довідку з Пенсійного фонду ще не сформовано.', partial: true }), [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'КЛОПОТАННЯ', sub: 'про продовження строку надання документів' },
    { t: 'p', text: 'Банк надіслав мені запит від 27.11.2026 про надання пояснень і документів щодо операцій за моїм рахунком.' },
    { t: 'p', text: 'Частину документів не встигаю отримати у встановлений строк: довідку з Пенсійного фонду ще не сформовано.' },
    { t: 'p', text: 'Прошу продовжити строк надання документів до 09.12.2026.' },
    { t: 'p', text: 'Пояснення й документи, які вже маю, надаю разом із цим листом. Решту надам одразу після отримання.' },
    SIGN,
  ]);
});

test('the request for more time works without a reason, a date or documents in hand', () => {
  const c = person();
  c.request.number = '77';
  const blocks = build('extension', {}, c);
  assert.equal(blocks[2].text, 'Банк надіслав мені запит від 27.11.2026 № 77 про надання пояснень і документів щодо операцій за моїм рахунком.');
  assert.equal(blocks[3].text, 'Частину документів не встигаю отримати у встановлений строк.');
  assert.equal(blocks[4].text, 'Прошу продовжити строк надання документів.');
  assert.equal(blocks[5].text, 'Пояснення й документи надам одразу після їх отримання.');
});

test('the reply to a repeated request answers each question of the bank', () => {
  const blocks = build('followup', {
    date: '2026-12-01',
    items: [
      { question: 'Чому перекази від Коваленко М. І. надходять щомісяця?', answer: 'Мати щомісяця допомагає мені з оплатою оренди житла.' },
      { question: '  ', answer: '' },
      { question: 'Чи маєте інші джерела доходу?', answer: 'Так, заробітну плату за основним місцем роботи' },
    ],
    attachments: ['Довідка з місця роботи про доходи', 'Квитанція банку відправника.', ' '],
  });
  assert.deepEqual(blocks, [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'ДОДАТКОВІ ПОЯСНЕННЯ', sub: 'на повторний запит банку' },
    { t: 'p', text: 'На додатковий запит банку від 01.12.2026 надаю пояснення.' },
    { t: 'h', text: 'Запитання 1' },
    { t: 'p', text: 'Чому перекази від Коваленко М. І. надходять щомісяця?' },
    { t: 'p', text: 'Відповідь: Мати щомісяця допомагає мені з оплатою оренди житла.' },
    { t: 'h', text: 'Запитання 2' },
    { t: 'p', text: 'Чи маєте інші джерела доходу?' },
    { t: 'p', text: 'Відповідь: Так, заробітну плату за основним місцем роботи.' },
    { t: 'h', text: 'Додатки' },
    { t: 'list', ordered: true, items: ['Довідка з місця роботи про доходи.', 'Квитанція банку відправника.'] },
    SIGN,
  ]);
});

test('the reply to a repeated request without questions and attachments is still a valid letter', () => {
  assert.deepEqual(build('followup', {}), [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'ДОДАТКОВІ ПОЯСНЕННЯ', sub: 'на повторний запит банку' },
    { t: 'p', text: 'На додатковий запит банку надаю пояснення.' },
    SIGN,
  ]);
});

test('the complaint is addressed to the management and asks for a written answer, without threats', () => {
  const blocks = build('complaint', { blockedSince: '2026-11-10', sentOn: '2026-11-14', sentHow: 'у чаті підтримки', problem: 'Через обмеження не можу сплатити оренду житла.' });
  assert.deepEqual(blocks, [
    { t: 'right', lines: [HEADER[0], 'Керівництву банку', ...HEADER.slice(1)] },
    { t: 'title', text: 'СКАРГА', sub: 'щодо обмеження операцій за рахунком' },
    { t: 'p', text: 'З 10.11.2026 банк обмежив операції за моїм рахунком у межах фінансового моніторингу.' },
    { t: 'p', text: 'Пояснення й документи на запит банку надіслано 14.11.2026 (у чаті підтримки).' },
    { t: 'p', text: 'Станом на 28.11.2026 обмеження не знято, відповіді по суті наданих документів я не маю.' },
    { t: 'p', text: 'Через обмеження не можу сплатити оренду житла.' },
    { t: 'p', text: 'Прошу:' },
    {
      t: 'list',
      ordered: true,
      items: [
        'розглянути надані пояснення й документи;',
        'письмово повідомити, які саме операції викликали запитання і яких документів бракує;',
        'повідомити строк розгляду й відновити обслуговування рахунку.',
      ],
    },
    { t: 'p', text: 'Відповідь прошу надати письмово за контактами, зазначеними в цьому зверненні.' },
    SIGN,
  ]);
  const text = JSON.stringify(blocks);
  assert.ok(!/суд|прокурат|поліці/i.test(text));
});

test('the complaint works with the minimum of facts', () => {
  const blocks = build('complaint', {});
  assert.equal(blocks[2].text, 'Банк обмежив операції за моїм рахунком у межах фінансового моніторингу.');
  assert.equal(blocks[3].text, 'Станом на 28.11.2026 обмеження не знято, відповіді по суті наданих документів я не маю.');
  assert.equal(blocks[4].text, 'Прошу:');
});

// Те саме поле, що й у листі-поясненні: номер із пробілом іде в заяву без пробілів.
test('the application to transfer the balance writes the tax number without spaces', () => {
  const c = demoCase('person', '2026-11-28');
  c.profile.taxId = '12345 67890';
  const blocks = buildExtra('balance', c, { toBank: 'АТ «Ощадбанк»', toAccount: 'UA111111111111111111111111111' }, { today: '2026-11-28' });
  const items = blocks.find((block) => block.t === 'list').items;
  assert.ok(items.includes('РНОКПП: 1234567890;'), items.join(' | '));
});

test('the application to transfer the balance carries the details of the other account', () => {
  assert.deepEqual(build('balance', { decisionDate: '2026-11-20', toBank: 'АТ «Ощадбанк»', toAccount: 'UA111111111111111111111111111' }), [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'ЗАЯВА', sub: 'про перерахування залишку коштів' },
    { t: 'p', text: 'У зв’язку з рішенням банку від 20.11.2026 про відмову від підтримання ділових відносин прошу перерахувати залишок коштів з моїх рахунків на мій рахунок в іншому банку.' },
    { t: 'p', text: 'Реквізити для перерахування:' },
    {
      t: 'list',
      items: [
        'отримувач: Коваленко Олена Петрівна;',
        'РНОКПП: 1234567890;',
        'рахунок (IBAN): UA111111111111111111111111111;',
        'банк отримувача: АТ «Ощадбанк».',
      ],
    },
    { t: 'p', text: 'Прошу також письмово повідомити дату та підстави прийнятого рішення.' },
    { t: 'h', text: 'Додатки' },
    {
      t: 'list',
      ordered: true,
      items: [
        'Довідка про реквізити рахунку в іншому банку.',
        'Копія документа, що посвідчує особу.',
        'Копія документа про РНОКПП.',
      ],
    },
    SIGN,
  ]);
});

test('missing details of the other account are left as blanks to fill in by hand', () => {
  const c = person();
  c.profile.taxId = '';
  const items = build('balance', {}, c)[4].items;
  assert.deepEqual(items.slice(1), ['РНОКПП: ____________________;', 'рахунок (IBAN): ____________________;', 'банк отримувача: ____________________.']);
  assert.equal(build('balance', {}, c)[2].text.startsWith('У зв’язку з рішенням банку про відмову'), true);
});

test('an entrepreneur signs additional letters as an entrepreneur', () => {
  const blocks = build('reason', {}, demoCase('fop', TODAY));
  assert.equal(blocks[0].lines[1], 'Клієнт: ФОП Коваленко Олена Петрівна');
});

test('the letters that answer a particular request of the bank ask for its date and number', () => {
  assert.deepEqual(EXTRA_LETTERS.filter((l) => l.usesRequest).map((l) => l.id), ['extension', 'secrecy']);
});

test('the notice about advocate secrecy tells the reader whose position it repeats', () => {
  const letter = extraLetterById('secrecy');
  assert.equal(letter.title, 'Повідомлення про адвокатську таємницю');
  assert.deepEqual(letter.fields.map((field) => [field.key, field.type]), [['license', 'text'], ['asked', 'lines'], ['own', 'lines']]);
  assert.match(letter.note, /рішення від 18\.08\.2026 № 64/);
  assert.match(letter.note, /банк може з нею не погодитися/);
  assert.match(letter.note, /закрив рахунки адвоката/);
  assert.match(letter.note, /за неофіційною копією/);
  // Де звірити чинну редакцію, сказано прямо: офіційний сайт і номер закону.
  assert.match(letter.note, /звірте їх із чинною редакцією на сайті Верховної Ради \(zakon\.rada\.gov\.ua\), закон № 5076-VI/);
  // Решта листів таких застережень не потребує.
  assert.deepEqual(EXTRA_LETTERS.filter((l) => l.note).map((l) => l.id), ['secrecy']);
});

test('the notice about advocate secrecy separates the documents of clients from the documents about own income', () => {
  const c = person();
  c.request.number = '77';
  const blocks = build('secrecy', {
    license: '№ 1234 від 12.03.2015.',
    asked: ['договори про надання правничої допомоги', ' акти наданих послуг. ', ' '],
    own: ['Декларація про майновий стан і доходи за 2025 рік', 'Довідка про доходи з податкової.'],
  }, c);
  assert.deepEqual(blocks, [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'ПОВІДОМЛЕННЯ', sub: 'про адвокатську таємницю' },
    { t: 'p', text: 'Банк надіслав мені запит від 27.11.2026 № 77 про надання документів і відомостей щодо операцій за моїм рахунком.' },
    { t: 'p', text: 'Я здійснюю адвокатську діяльність на підставі свідоцтва про право на заняття адвокатською діяльністю № 1234 від 12.03.2015.' },
    { t: 'p', text: 'Серед запитаного банком є документи й відомості, що стосуються моїх клієнтів:' },
    { t: 'list', items: ['договори про надання правничої допомоги;', 'акти наданих послуг.'] },
    { t: 'p', text: 'Такі документи й відомості становлять адвокатську таємницю відповідно до статей 21–23 Закону України «Про адвокатуру та адвокатську діяльність». Цю позицію викладено в рішенні Ради адвокатів України від 18.08.2026 № 64. Без письмової заяви клієнта надати їх не можу.' },
    { t: 'p', text: 'Як клієнт банку надаю документи про власний фінансовий стан, доходи й джерела коштів.' },
    { t: 'p', text: 'Відповідь на це повідомлення й подальші запити прошу надсилати письмово.' },
    { t: 'h', text: 'Додатки' },
    { t: 'list', ordered: true, items: ['Декларація про майновий стан і доходи за 2025 рік.', 'Довідка про доходи з податкової.'] },
    SIGN,
  ]);
  const text = JSON.stringify(blocks);
  assert.ok(!/суд|прокурат|поліці|відповідальн/i.test(text));
});

// Підказка до поля сама показує назву з малої літери, тож і люди так пишуть. У переліку додатків це окремі пункти.
test('the attachments of the notice start with a capital letter, however the person typed them', () => {
  const blocks = build('secrecy', { own: ['декларація про майновий стан і доходи за 2025 рік', 'ОК-7 з Пенсійного фонду'] });
  assert.deepEqual(blocks.find((b) => b.t === 'list' && b.ordered).items, ['Декларація про майновий стан і доходи за 2025 рік.', 'ОК-7 з Пенсійного фонду.']);
  // Перелік запитаного продовжує речення, тому там лишається мала літера.
  const asked = build('secrecy', { asked: ['договори про надання правничої допомоги'] }).find((b) => b.t === 'list');
  assert.deepEqual(asked.items, ['договори про надання правничої допомоги.']);
});

test('the notice about advocate secrecy works with the minimum of facts', () => {
  const c = person();
  c.request.date = '';
  c.request.received = '';
  assert.deepEqual(build('secrecy', {}, c), [
    { t: 'right', lines: HEADER },
    { t: 'title', text: 'ПОВІДОМЛЕННЯ', sub: 'про адвокатську таємницю' },
    { t: 'p', text: 'Банк надіслав мені запит про надання документів і відомостей щодо операцій за моїм рахунком.' },
    { t: 'p', text: 'Я здійснюю адвокатську діяльність.' },
    { t: 'p', text: 'Серед запитаного банком є документи й відомості, що стосуються моїх клієнтів.' },
    { t: 'p', text: 'Такі документи й відомості становлять адвокатську таємницю відповідно до статей 21–23 Закону України «Про адвокатуру та адвокатську діяльність». Цю позицію викладено в рішенні Ради адвокатів України від 18.08.2026 № 64. Без письмової заяви клієнта надати їх не можу.' },
    { t: 'p', text: 'Документи про власний фінансовий стан, доходи й джерела коштів надам на запит банку.' },
    { t: 'p', text: 'Відповідь на це повідомлення й подальші запити прошу надсилати письмово.' },
    SIGN,
  ]);
});
