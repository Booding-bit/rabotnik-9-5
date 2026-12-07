// Лист-пояснення, реєстр операцій і особистий перелік документів.
// Лист збирається тільки з того, що користувач увів і позначив; сервіс нічого не додає від себе.
import { assurancesFor, DONTS, DOS, OCCUPATIONS, situationById, letterLabel } from './kb.js';
import { formatDate, formatDateLong, formatMoney, parseDate, plural, capitalFirst } from './format.js';
import { docsForOp, ownDocs, gatherList, opPeriod, isPlanned } from './checklist.js';
import { moneyLabel, sumsLabel } from './money.js';

const OPERATION_FORMS = ['операція', 'операції', 'операцій'];
const INCOMING_FORMS = ['надходження', 'надходження', 'надходжень'];
const OUTGOING_FORMS = ['списання', 'списання', 'списань'];
// Серія операцій буває від однієї людини (щомісячні перекази від матері) і від багатьох (покупці).
// Скільки їх, сервіс не знає, тож у серії називає іншу сторону словами, які пасують і одному, і кільком.
const SERIES_LABELS = { Платник: 'Від кого', Отримувач: 'Кому' };
const MINUS = '−';

export const NAME_PLACEHOLDER = '[прізвище, ім’я, по батькові]';
export const BANK_PLACEHOLDER = '[назва банку]';

function clean(value) {
  return String(value ?? '').trim().replace(/[.\s]+$/, '');
}

function lowerFirst(text) {
  return /^[А-ЯІЇЄҐA-Z][а-яіїєґa-z’']/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function upperFirst(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function supportedOps(c) {
  return c.ops.filter((op) => {
    const situation = situationById(op.situation);
    return situation && situation.supported !== false;
  });
}

function countOf(ops) {
  return ops.reduce((total, op) => total + op.count, 0);
}

function amountWithCount(ops) {
  const count = countOf(ops);
  return `${sumsLabel(ops)} (${count} ${plural(count, OPERATION_FORMS)})`;
}

function partyWithRelation(op) {
  const party = clean(op.party);
  const relation = clean(op.relation);
  return party && relation ? `${party} (${relation})` : party;
}

function marked(op, mark) {
  return docsForOp(op).filter((doc) => doc.mark === mark).map((doc) => clean(doc.attach)).filter(Boolean);
}

// Що людина має на руках: позначене «Є» з переліку сервісу й документи, які вона назвала сама.
// each — папір, який у кожної операції свій (квитанція, рахунок);
// perParty — папір про іншу сторону, який у кожного платника свій (звіт платформи, доходи відправника).
function attachedDocs(op) {
  const listed = docsForOp(op).filter((doc) => doc.mark === 'have').map((doc) => ({ text: clean(doc.attach), each: doc.each, perParty: doc.perParty }));
  const own = ownDocs(op).map((text) => ({ text: clean(text), each: false, perParty: false }));
  return [...listed, ...own].filter((doc) => doc.text);
}

function attached(op) {
  return attachedDocs(op).map((doc) => doc.text);
}

// Одне речення-пояснення про операцію чи серію операцій.
export function opStatement(op) {
  const situation = situationById(op.situation);
  const incoming = op.dir !== 'out';
  const series = op.count > 1;
  // Сума стоїть у валюті операції. Гривневий еквівалент додаємо лише тоді, коли людина вписала його сама.
  const money = `${moneyLabel(op.amount, op.ccy)}${op.uah > 0 ? ` (у гривневому еквіваленті ${moneyLabel(op.uah, 'UAH')})` : ''}`;
  const sentences = [];

  let opening;
  if (isPlanned(op)) {
    // Платіж, якого ще не було: лист не каже «списання» як про те, що відбулося.
    opening = `заплановане списання ${money}${op.date ? `, орієнтовно ${formatDate(op.date)}` : ''}: платіж ще не проведено`;
  } else if (series) {
    const when = op.date && op.dateTo ? `З ${formatDate(op.date)} по ${formatDate(op.dateTo)}, ` : op.date ? `${formatDate(op.date)}, ` : '';
    opening = `${when}${op.count} ${plural(op.count, incoming ? INCOMING_FORMS : OUTGOING_FORMS)} на загальну суму ${money}`;
  } else {
    const when = opPeriod(op);
    opening = `${when ? `${when}, ` : ''}${incoming ? 'надходження' : 'списання'} ${money}`;
  }
  sentences.push(`${upperFirst(opening)}.`);

  const party = partyWithRelation(op);
  if (party) {
    const label = incoming ? situation.partyIn || 'Платник' : situation.partyOut || 'Отримувач';
    sentences.push(`${series ? SERIES_LABELS[label] || label : label}: ${party}.`);
  }

  const note = clean(op.note);
  if (note) sentences.push(`${series ? 'Суть операцій' : 'Суть операції'}: ${note}.`);

  const have = attached(op).map(lowerFirst);
  if (have.length) sentences.push(`Підтвердження: ${have.join('; ')}.`);
  const will = marked(op, 'will').map(lowerFirst);
  if (will.length) sentences.push(`Документи, які надам додатково: ${will.join('; ')}.`);

  return sentences.join(' ');
}

// Додатки до листа: документи з позначкою «є» з номерами операцій. Спільний документ (виписка, декларація)
// стоїть один раз. Папір, який у кожної операції свій, стоїть окремо для кожної: це різні аркуші.
// Папір про іншу сторону стоїть окремо для кожного платника: звіти двох платформ є двома документами.
export function letterAttachments(c) {
  const byKey = new Map();
  supportedOps(c).forEach((op, index) => {
    for (const doc of attachedDocs(op)) {
      const name = doc.text.toLowerCase();
      const key = doc.each ? `${name}\u0000${index}` : doc.perParty ? `${name}\u0001${clean(op.party).toLowerCase()}` : name;
      if (!byKey.has(key)) byKey.set(key, { text: capitalFirst(doc.text), ops: [] });
      const entry = byKey.get(key);
      if (!entry.ops.includes(index + 1)) entry.ops.push(index + 1);
    }
  });
  return [...byKey.values()];
}

// Рядок шапки про рахунок. У це поле люди вписують і картку: чотири останні цифри або весь номер.
// Повний номер картки в листі не потрібен: банк упізнає її за останніми цифрами.
// IBAN пишемо одним словом: набраний групами, він не вміщувався в рядок шапки, і Word переносив останню цифру.
function numberLine(text) {
  const compact = text.replace(/[\s-]/g, '');
  if (/^(?:\d{4}|\d{16})$/.test(compact)) return `Картка: ****${compact.slice(-4)}`;
  if (/^\d{0,6}[*•xх]{2,}\d{4}$/i.test(compact)) return `Картка: ${text}`;
  if (/^[a-z]{2}\d{2}[a-z0-9]{11,30}$/i.test(compact)) return `Рахунок: ${compact.toUpperCase()}`;
  // Номер рахунку старого зразка: самі цифри.
  return /^\d+$/.test(compact) ? `Рахунок: ${text}` : '';
}

// Кілька рахунків чи карток, вписаних через кому, стають окремими рядками, якщо кожна частина є номером.
// Власні слова з комою («поточний рахунок, відкритий у 2020 році») лист повторює одним рядком як є.
function accountLines(value) {
  const text = clean(value);
  if (!text) return [];
  if (/^картк/i.test(text)) return [upperFirst(text)];
  const parts = text.split(/[,;]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return [];
  const numbers = parts.map(numberLine);
  if (numbers.every(Boolean)) return numbers;
  return [`Рахунок: ${parts.length === 1 ? parts[0] : text}`];
}

// Податковий номер із самих цифр і пробілів лист пише без пробілів. Інший запис лишається як є: про нього каже перевірка.
export function taxIdText(value) {
  const text = clean(value);
  return /^[\d\s]+$/.test(text) ? text.replace(/\s+/g, '') : text;
}

export function headerLines(c) {
  const p = c.profile;
  // «ФОП» перед ім'ям лист підприємця ставить сам, тож написане людиною «ФОП» на початку імені не повторюється.
  const written = clean(p.name);
  const name = (c.who === 'fop' ? written.replace(/^фоп\s+/i, '') : written) || NAME_PLACEHOLDER;
  return [
    clean(p.bank) || BANK_PLACEHOLDER,
    `Клієнт: ${c.who === 'fop' ? 'ФОП ' : ''}${name}`,
    clean(p.taxId) && `РНОКПП: ${taxIdText(p.taxId)}`,
    clean(p.address) && `Адреса: ${clean(p.address)}`,
    clean(p.phone) && `Телефон: ${clean(p.phone)}`,
    clean(p.email) && `Електронна пошта: ${clean(p.email)}`,
    ...accountLines(p.account),
  ].filter(Boolean);
}

function aboutPerson(c) {
  const p = c.profile;
  const name = clean(p.name) || NAME_PLACEHOLDER;
  const occupation = OCCUPATIONS.find((item) => item.id === p.occupation);
  const details = clean(p.occupationDetails);
  const address = clean(p.address);
  const sentences = [];
  if (occupation) {
    sentences.push(`Я, ${name}, ${occupation.letter}${details ? `: ${details}` : ''}.`);
    if (address) sentences.push(`Проживаю за адресою: ${address}.`);
  } else if (address) {
    sentences.push(`Я, ${name}, проживаю за адресою: ${address}.`);
  }
  return sentences;
}

function aboutFop(c) {
  const name = clean(c.profile.name) || NAME_PLACEHOLDER;
  const fop = c.profile.fop;
  const since = clean(fop.since);
  const sinceDate = parseDate(since);
  const sentences = [
    `Я, ${name}, здійснюю підприємницьку діяльність як фізична особа – підприємець${since ? ` з ${sinceDate ? formatDate(sinceDate) : since}` : ''}.`,
  ];
  if (['1', '2', '3'].includes(fop.group)) sentences.push(`Перебуваю на спрощеній системі оподаткування, група ${fop.group}.`);
  else if (fop.group === 'general') sentences.push('Перебуваю на загальній системі оподаткування.');
  if (clean(fop.activity)) sentences.push(`Вид діяльності: ${clean(fop.activity)}.`);
  if (clean(fop.place)) sentences.push(`Місце провадження діяльності: ${clean(fop.place)}.`);
  if (fop.staff === 'none') sentences.push('Найманих працівників не маю.');
  else if (fop.staff === 'has') sentences.push('Маю найманих працівників.');
  if (clean(fop.clients)) sentences.push(`Мої клієнти: ${clean(fop.clients)}.`);
  return sentences;
}

// Підсумок за видами операцій. Списання ситуація може називати інакше, ніж надходження (витрати зібраних коштів).
function bySituation(ops, dir) {
  const groups = new Map();
  for (const op of ops) {
    if (!groups.has(op.situation)) groups.set(op.situation, []);
    groups.get(op.situation).push(op);
  }
  const entries = [...groups.entries()];
  return entries.map(([id, list], index) => `${letterLabel(situationById(id), dir)}: ${amountWithCount(list)}${index === entries.length - 1 ? '.' : ';'}`);
}

function sourcesSection(all) {
  const blocks = [];
  // Заплановані платежі стоять окремим рядком: до періоду й до слів «з рахунку списано» вони не входять.
  const planned = all.filter(isPlanned);
  const ops = all.filter((op) => !isPlanned(op));
  const incoming = ops.filter((op) => op.dir !== 'out');
  const outgoing = ops.filter((op) => op.dir === 'out');
  const starts = ops.map((op) => op.date).filter(Boolean).sort();
  const ends = ops.map((op) => op.dateTo || op.date).filter(Boolean).sort();
  const first = starts[0] || '';
  const last = ends[ends.length - 1] || '';
  let period = '';
  if (first && last) period = first === last ? formatDate(first) : `За період з ${formatDate(first)} по ${formatDate(last)}`;

  if (incoming.length) {
    blocks.push({ t: 'p', text: `${upperFirst(`${period ? `${period} ` : ''}на рахунок надійшло`)} ${amountWithCount(incoming)}, з них:` });
    blocks.push({ t: 'list', items: bySituation(incoming, 'in') });
  }
  if (outgoing.length) {
    const lead = incoming.length ? (period ? 'За цей період ' : '') : period ? `${period} ` : '';
    blocks.push({ t: 'p', text: `${upperFirst(`${lead}з рахунку списано`)} ${amountWithCount(outgoing)}, з них:` });
    blocks.push({ t: 'list', items: bySituation(outgoing, 'out') });
  }
  if (planned.length) {
    blocks.push({ t: 'p', text: `Заплановані платежі, яких ще не проведено: ${amountWithCount(planned)}, з них:` });
    blocks.push({ t: 'list', items: bySituation(planned, 'out') });
  }
  return blocks;
}

// Дата операції для реєстру. Запланований платіж так і названо: дата в нього ще попереду або невідома.
function registerDate(op) {
  if (!isPlanned(op)) return opPeriod(op);
  return op.date ? `${formatDate(op.date)} (заплановано)` : 'заплановано';
}

function opsTable(ops) {
  // Поки всі суми в гривнях, валюту названо в заголовку стовпця; щойно є іноземна, вона стоїть біля кожної суми.
  // Гривневий еквівалент стоїть у дужках там, де людина вписала його сама: так само, як у тексті листа.
  const foreign = ops.some((op) => op.ccy && op.ccy !== 'UAH');
  const sum = (op) => `${foreign ? moneyLabel(op.amount, op.ccy) : formatMoney(op.amount)}${op.uah > 0 ? ` (${moneyLabel(op.uah, 'UAH')})` : ''}`;
  return {
    t: 'table',
    head: ['№', 'Дата', foreign ? 'Сума' : 'Сума, грн', 'Платник або отримувач', 'Суть операції', 'Підтвердження'],
    widths: [5, 14, 13, 22, 26, 20],
    rows: ops.map((op, index) => [
      String(index + 1),
      registerDate(op),
      `${op.dir === 'out' ? MINUS : '+'}${sum(op)}`,
      partyWithRelation(op),
      `${clean(op.note)}${op.count > 1 ? ` (${op.count} ${plural(op.count, OPERATION_FORMS)})` : ''}`,
      attached(op).map(lowerFirst).join('; '),
    ]),
  };
}

export function buildLetter(c, { today }) {
  const ops = supportedOps(c);
  const attachments = letterAttachments(c);
  const hasAttachments = attachments.length > 0 || (c.withTable && ops.length > 0);
  const name = clean(c.profile.name) || NAME_PLACEHOLDER;
  const requestDate = c.request.date || c.request.received;
  const requestNumber = clean(c.request.number);
  const signature = { t: 'sign', date: formatDateLong(today), name };

  const blocks = [
    { t: 'right', lines: headerLines(c) },
    { t: 'title', text: 'ЛИСТ-ПОЯСНЕННЯ', sub: 'щодо джерел походження коштів і суті фінансових операцій' },
    {
      t: 'p',
      text: `На запит банку${requestDate ? ` від ${formatDate(requestDate)}` : ''}${requestNumber ? ` № ${requestNumber}` : ''} надаю пояснення щодо операцій за моїм рахунком${hasAttachments ? ' і документи, що їх підтверджують' : ''}.`,
    },
  ];

  let number = 0;
  const section = (title, content) => {
    if (content.length === 0) return;
    number += 1;
    blocks.push({ t: 'h', text: `${number}. ${title}` }, ...content);
  };

  const about = c.who === 'fop' ? aboutFop(c) : aboutPerson(c);
  section('Відомості про мене', about.length ? [{ t: 'p', text: about.join(' ') }] : []);
  section('Джерела коштів і характер операцій', sourcesSection(ops));
  section('Пояснення щодо операцій', ops.length ? [{ t: 'list', ordered: true, items: ops.map(opStatement) }] : []);
  // Слова про адвокатську таємницю пояснюють, чому частини документів у відповіді немає.
  // Це не запевнення, тож вони стоять окремим розділом одразу після пояснень щодо операцій.
  const ticked = assurancesFor(c).filter((item) => c.assurances[item.id]);
  const paragraphs = (items) => items.map((item) => ({ t: 'p', text: item.text }));
  section('Адвокатська таємниця', paragraphs(ticked.filter((item) => item.section === 'secrecy')));
  section('Додаткова інформація', c.extraNote.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => ({ t: 'p', text: line })));
  section('Запевнення', paragraphs(ticked.filter((item) => !item.section)));

  const attachmentItems = attachments.map((entry) => {
    const partial = ops.length > 1 && entry.ops.length < ops.length;
    const reference = partial ? ` (до ${entry.ops.length > 1 ? 'операцій' : 'операції'} ${entry.ops.join(', ')})` : '';
    return `${entry.text}${reference}.`;
  });
  if (c.withTable && ops.length > 0) attachmentItems.unshift('Реєстр операцій.');
  // Документ, який лист обіцяє банку власними словами людини (окреме повідомлення), теж названо серед додатків.
  for (const item of ticked) if (item.attach) attachmentItems.push(`${item.attach}.`);
  section('Додатки', attachmentItems.length ? [{ t: 'list', ordered: true, items: attachmentItems }] : []);

  blocks.push(signature);

  if (c.withTable && ops.length > 0) {
    blocks.push(
      { t: 'pagebreak' },
      { t: 'right', lines: ['Додаток до листа-пояснення', `від ${formatDate(today)}`] },
      { t: 'title', text: 'РЕЄСТР ОПЕРАЦІЙ' },
      opsTable(ops),
      signature,
    );
  }
  return blocks;
}

// Пам'ятка для самого користувача: банку її не надсилають.
export function buildChecklistDoc(c, { today, deadline }) {
  const blocks = [{ t: 'title', text: 'ПЕРЕЛІК ДОКУМЕНТІВ', sub: 'до відповіді банку на запит фінансового моніторингу' }];
  if (deadline) {
    blocks.push({
      t: 'p',
      text: deadline.assumed
        ? `Банк не назвав строку відповіді. Орієнтир за найкоротшим звичним строком: ${formatDate(deadline.deadline)}, за найдовшим: ${formatDate(deadline.latest)}. Точний строк уточніть у банку.`
        : `Строк відповіді банку: ${formatDate(deadline.deadline)}.`,
    });
    blocks.push({ t: 'gap' });
  }

  const list = gatherList(c);
  const row = (doc, state) => [capitalFirst(doc.title), doc.note ? `${doc.where} ${doc.note}` : doc.where, doc.ops.join(', '), state];
  const rows = [
    ...list.will.map((doc) => row(doc, 'треба отримати')),
    ...list.missing.map((doc) => row(doc, 'немає')),
    ...list.have.map((doc) => row(doc, 'є')),
  ];
  if (rows.length) blocks.push({ t: 'table', head: ['Документ', 'Де взяти', 'Операції', 'Стан'], widths: [30, 42, 12, 16], rows });
  else blocks.push({ t: 'p', text: 'Операцій ще не додано.' });

  // Спершу поради до ситуацій саме цієї справи: ті самі, що на сторінці ситуації. Далі загальні, для будь-якої відповіді.
  const own = [...new Set(supportedOps(c).flatMap((op) => situationById(op.situation).avoid || []))];
  if (own.length) blocks.push({ t: 'h', text: 'Чого не варто робити у вашій ситуації' }, { t: 'list', items: own });
  blocks.push({ t: 'h', text: 'Чого не варто робити у відповіді банку' }, { t: 'list', items: DONTS.map((item) => item.text) });
  blocks.push({ t: 'h', text: 'Що варто зробити' }, { t: 'list', items: DOS.map((item) => item.text) });
  blocks.push({ t: 'p', text: `Перелік складено ${formatDate(today)}. Це пам’ятка для вас, банку її надсилати не потрібно.` });
  return blocks;
}
