// Додаткові листи: запит про причину обмеження, клопотання про строк,
// відповідь на повторний запит, скарга керівництву банку, заява про залишок коштів,
// повідомлення про адвокатську таємницю.
// Тексти короткі й нейтральні: факти, прохання, підпис. Погроз і посилань на норми, яких ми не перевіряли, немає.
// Повідомлення про адвокатську таємницю єдине посилається на закон: воно повторює рекомендацію
// Ради адвокатів України (рішення від 18.08.2026 № 64), а статті 21–23 звірено за копією закону із sources.js.
// usesRequest — лист відповідає на конкретний запит банку, тож форма питає його дату й номер;
// note — застереження, яке людина бачить над формою листа.
import { formatDate, formatDateLong, capitalFirst } from './format.js';
import { headerLines, taxIdText, NAME_PLACEHOLDER } from './letter.js';

const BLANK = '____________________';

export const EXTRA_LETTERS = [
  {
    id: 'reason',
    tier: 'free',
    title: 'Запит про причину обмеження',
    when: 'Банк обмежив операції, але не написав, які документи потрібні.',
    file: 'Запит про причину обмеження',
    fields: [
      { key: 'blockedSince', type: 'date', label: 'Коли банк обмежив операції' },
    ],
  },
  {
    id: 'extension',
    tier: 'extended',
    title: 'Клопотання про продовження строку',
    when: 'Ви не встигаєте зібрати документи до строку, який назвав банк.',
    file: 'Клопотання про продовження строку',
    usesRequest: true,
    fields: [
      { key: 'until', type: 'date', label: 'До якої дати просите продовжити строк' },
      { key: 'reason', type: 'textarea', label: 'Чому не встигаєте', hint: 'Наприклад: довідку з Пенсійного фонду ще не сформовано' },
      { key: 'partial', type: 'checkbox', label: 'Частину документів надаю вже зараз' },
    ],
  },
  {
    id: 'followup',
    tier: 'extended',
    title: 'Відповідь на повторний запит',
    when: 'Банк отримав вашу відповідь і поставив додаткові запитання.',
    file: 'Додаткові пояснення',
    fields: [
      { key: 'date', type: 'date', label: 'Дата повторного запиту' },
      { key: 'items', type: 'qa', label: 'Запитання банку і ваші відповіді' },
      { key: 'attachments', type: 'lines', label: 'Документи, які додаєте', hint: 'Кожен документ з нового рядка' },
    ],
  },
  {
    id: 'complaint',
    tier: 'extended',
    title: 'Скарга керівництву банку',
    when: 'Ви надіслали документи, а банк не відповідає або не знімає обмеження.',
    file: 'Скарга керівництву банку',
    fields: [
      { key: 'blockedSince', type: 'date', label: 'Коли банк обмежив операції' },
      { key: 'sentOn', type: 'date', label: 'Коли ви надіслали документи' },
      { key: 'sentHow', type: 'text', label: 'Як надіслали', hint: 'Наприклад: у чаті підтримки' },
      { key: 'problem', type: 'textarea', label: 'Що для вас означає обмеження', hint: 'Наприклад: через обмеження не можу сплатити оренду житла' },
    ],
  },
  {
    id: 'balance',
    tier: 'extended',
    title: 'Заява про перерахування залишку коштів',
    when: 'Банк повідомив, що припиняє з вами відносини.',
    file: 'Заява про перерахування залишку',
    fields: [
      { key: 'decisionDate', type: 'date', label: 'Дата повідомлення банку' },
      { key: 'toBank', type: 'text', label: 'Банк, у якому відкрито ваш інший рахунок' },
      { key: 'toAccount', type: 'text', label: 'Номер цього рахунку (IBAN)' },
    ],
  },
  {
    id: 'secrecy',
    tier: 'extended',
    title: 'Повідомлення про адвокатську таємницю',
    when: 'Ви адвокат, і банк просить договори з клієнтами, акти чи відомості про клієнтів.',
    file: 'Повідомлення про адвокатську таємницю',
    usesRequest: true,
    note: 'Лист повторює рекомендацію Ради адвокатів України (рішення від 18.08.2026 № 64). Це позиція адвокатського самоврядування: банк може з нею не погодитися, а у справі, яку розглядала рада, банк закрив рахунки адвоката. Статті закону звірено за неофіційною копією, тож перед надсиланням звірте їх із чинною редакцією на сайті Верховної Ради (zakon.rada.gov.ua), закон № 5076-VI.',
    fields: [
      { key: 'license', type: 'text', label: 'Свідоцтво про право на заняття адвокатською діяльністю', hint: 'Наприклад: № 1234 від 12.03.2015' },
      { key: 'asked', type: 'lines', label: 'Що із запитаного стосується клієнтів', hint: 'Кожен документ з нового рядка, наприклад: договори про надання правничої допомоги' },
      { key: 'own', type: 'lines', label: 'Документи про власні доходи, які додаєте', hint: 'Кожен документ з нового рядка, наприклад: декларація про майновий стан і доходи за 2025 рік' },
    ],
  },
];

export function extraLetterById(id) {
  return EXTRA_LETTERS.find((letter) => letter.id === id) || null;
}

function clean(value) {
  return String(value ?? '').trim().replace(/[.\s]+$/, '');
}

function sentence(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

function dated(prefix, iso) {
  return iso ? `${prefix} ${formatDate(iso)}` : '';
}

const BUILDERS = {
  reason(c, params) {
    return [
      { t: 'title', text: 'ЗВЕРНЕННЯ', sub: 'щодо причин обмеження операцій за рахунком' },
      { t: 'p', text: `${params.blockedSince ? `З ${formatDate(params.blockedSince)} банк` : 'Банк'} обмежив операції за моїм рахунком. Переліку пояснень і документів, які потрібно надати, банк не надіслав.` },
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
    ];
  },

  extension(c, params) {
    const requestDate = c.request.date || c.request.received;
    const number = clean(c.request.number);
    const reason = clean(params.reason);
    return [
      { t: 'title', text: 'КЛОПОТАННЯ', sub: 'про продовження строку надання документів' },
      { t: 'p', text: `Банк надіслав мені запит${requestDate ? ` від ${formatDate(requestDate)}` : ''}${number ? ` № ${number}` : ''} про надання пояснень і документів щодо операцій за моїм рахунком.` },
      { t: 'p', text: `Частину документів не встигаю отримати у встановлений строк${reason ? `: ${reason}` : ''}.` },
      { t: 'p', text: `Прошу продовжити строк надання документів${params.until ? ` до ${formatDate(params.until)}` : ''}.` },
      {
        t: 'p',
        text: params.partial
          ? 'Пояснення й документи, які вже маю, надаю разом із цим листом. Решту надам одразу після отримання.'
          : 'Пояснення й документи надам одразу після їх отримання.',
      },
    ];
  },

  followup(c, params) {
    const blocks = [
      { t: 'title', text: 'ДОДАТКОВІ ПОЯСНЕННЯ', sub: 'на повторний запит банку' },
      { t: 'p', text: `На додатковий запит банку${params.date ? ` від ${formatDate(params.date)}` : ''} надаю пояснення.` },
    ];
    const items = (params.items || []).filter((item) => String(item.question ?? '').trim() || String(item.answer ?? '').trim());
    items.forEach((item, index) => {
      blocks.push({ t: 'h', text: `Запитання ${index + 1}` });
      const question = String(item.question ?? '').trim();
      if (question) blocks.push({ t: 'p', text: question });
      const answer = sentence(item.answer);
      if (answer) blocks.push({ t: 'p', text: `Відповідь: ${answer}` });
    });
    const attachments = (params.attachments || []).map(clean).filter(Boolean);
    if (attachments.length) {
      blocks.push({ t: 'h', text: 'Додатки' }, { t: 'list', ordered: true, items: attachments.map((text) => `${text}.`) });
    }
    return blocks;
  },

  complaint(c, params, { today }) {
    const blocks = [
      { t: 'title', text: 'СКАРГА', sub: 'щодо обмеження операцій за рахунком' },
      { t: 'p', text: `${params.blockedSince ? `З ${formatDate(params.blockedSince)} банк` : 'Банк'} обмежив операції за моїм рахунком у межах фінансового моніторингу.` },
    ];
    if (params.sentOn) {
      const how = clean(params.sentHow);
      blocks.push({ t: 'p', text: `Пояснення й документи на запит банку надіслано ${formatDate(params.sentOn)}${how ? ` (${how})` : ''}.` });
    }
    blocks.push({ t: 'p', text: `Станом на ${formatDate(today)} обмеження не знято, відповіді по суті наданих документів я не маю.` });
    const problem = sentence(params.problem);
    if (problem) blocks.push({ t: 'p', text: problem });
    blocks.push(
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
    );
    return blocks;
  },

  balance(c, params) {
    const name = clean(c.profile.name) || NAME_PLACEHOLDER;
    return [
      { t: 'title', text: 'ЗАЯВА', sub: 'про перерахування залишку коштів' },
      { t: 'p', text: `У зв’язку з рішенням банку${dated(' від', params.decisionDate)} про відмову від підтримання ділових відносин прошу перерахувати залишок коштів з моїх рахунків на мій рахунок в іншому банку.` },
      { t: 'p', text: 'Реквізити для перерахування:' },
      {
        t: 'list',
        items: [
          `отримувач: ${name};`,
          `РНОКПП: ${taxIdText(c.profile.taxId) || BLANK};`,
          `рахунок (IBAN): ${clean(params.toAccount) || BLANK};`,
          `банк отримувача: ${clean(params.toBank) || BLANK}.`,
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
    ];
  },

  secrecy(c, params) {
    const requestDate = c.request.date || c.request.received;
    const number = clean(c.request.number);
    const license = clean(params.license);
    const asked = (params.asked || []).map(clean).filter(Boolean);
    const own = (params.own || []).map(clean).filter(Boolean);
    const blocks = [
      { t: 'title', text: 'ПОВІДОМЛЕННЯ', sub: 'про адвокатську таємницю' },
      { t: 'p', text: `Банк надіслав мені запит${requestDate ? ` від ${formatDate(requestDate)}` : ''}${number ? ` № ${number}` : ''} про надання документів і відомостей щодо операцій за моїм рахунком.` },
      { t: 'p', text: `Я здійснюю адвокатську діяльність${license ? ` на підставі свідоцтва про право на заняття адвокатською діяльністю ${license}` : ''}.` },
      { t: 'p', text: `Серед запитаного банком є документи й відомості, що стосуються моїх клієнтів${asked.length ? ':' : '.'}` },
    ];
    if (asked.length) blocks.push({ t: 'list', items: asked.map((text, index) => `${text}${index === asked.length - 1 ? '.' : ';'}`) });
    blocks.push(
      { t: 'p', text: 'Такі документи й відомості становлять адвокатську таємницю відповідно до статей 21–23 Закону України «Про адвокатуру та адвокатську діяльність». Цю позицію викладено в рішенні Ради адвокатів України від 18.08.2026 № 64. Без письмової заяви клієнта надати їх не можу.' },
      {
        t: 'p',
        text: own.length
          ? 'Як клієнт банку надаю документи про власний фінансовий стан, доходи й джерела коштів.'
          : 'Документи про власний фінансовий стан, доходи й джерела коштів надам на запит банку.',
      },
      { t: 'p', text: 'Відповідь на це повідомлення й подальші запити прошу надсилати письмово.' },
    );
    if (own.length) blocks.push({ t: 'h', text: 'Додатки' }, { t: 'list', ordered: true, items: own.map((text) => `${capitalFirst(text)}.`) });
    return blocks;
  },
};

export function buildExtra(id, c, params, { today }) {
  const builder = BUILDERS[id];
  if (!builder) throw new Error(`Unknown letter: ${id}`);
  const header = headerLines(c);
  if (id === 'complaint') header.splice(1, 0, 'Керівництву банку');
  const name = clean(c.profile.name) || NAME_PLACEHOLDER;
  return [
    { t: 'right', lines: header },
    ...builder(c, params || {}, { today }),
    { t: 'sign', date: formatDateLong(today), name },
  ];
}
