// Справа користувача: що написав банк, хто користувач і які операції треба пояснити.
// Справа живе лише в браузері. normalizeCase приводить збережені дані до безпечного вигляду,
// тож решта коду може не перевіряти типи.
import { parseDate } from './format.js';
import { isCurrency } from './money.js';
import { ASSURANCES, FALLBACK_SITUATION, situationById, allDocIds } from './kb.js';
import { EXTRA_LETTERS } from './extra.js';

export const CASE_VERSION = 1;

const AUDIENCES = ['person', 'fop'];
const DEADLINE_MODES = ['auto', 'date', 'workdays', 'calendar', 'unknown'];
const MARKS = ['have', 'will', 'none'];
const PROFILE_FIELDS = ['name', 'taxId', 'address', 'phone', 'email', 'bank', 'account', 'occupation', 'occupationDetails'];
const FOP_FIELDS = ['since', 'group', 'activity', 'place', 'staff', 'clients'];
const MAX_OPS = 200;
const MAX_REQUEST_TEXT = 20000;
const MAX_FIELD = 300;
export const MAX_NOTE = 1000;
const MAX_QA = 20;
// Межі для переліків «кожен документ з нового рядка»: загальна довжина тексту разом із переходами між рядками.
// Такі самі межі стоять на полях форми, тож усе, що поле прийняло, справа зберігає.
export const MAX_OWN = 600;
export const MAX_LINES_TEXT = 4000;

// Номер операції стає частиною назв полів і шляхів («ops.<номер>.party»), тому в ньому лише латинські літери,
// цифри, дефіс і підкреслення. Номер із іншими знаками (скажімо, з крапкою, яка розірвала б шлях) замінюється свіжим.
const OP_ID = /^[A-Za-z0-9_-]{1,40}$/;

let opCounter = 0;

function freshId() {
  opCounter += 1;
  return `op${Date.now().toString(36)}${opCounter.toString(36)}`;
}

export function emptyCase() {
  return {
    v: CASE_VERSION,
    who: 'person',
    request: { text: '', received: '', date: '', number: '', deadlineMode: 'auto', deadlineDays: null, deadlineDate: '' },
    situations: [],
    profile: {
      name: '', taxId: '', address: '', phone: '', email: '', bank: '', account: '', occupation: '', occupationDetails: '',
      fop: { since: '', group: '', activity: '', place: '', staff: '', clients: '' },
    },
    ops: [],
    assurances: {},
    extraNote: '',
    withTable: false,
    truthConfirmed: false,
    extra: {}, // поля додаткових листів: { reason: { blockedSince }, ... }
    demo: false, // справа є прикладом із вигаданими даними
    // Те, що людина позначила для іншого типу рахунку. На екрані цього не видно,
    // але воно повертається, щойно перемикач «Особистий / ФОП» стає назад.
    kept: { situations: [], assurances: {} },
  };
}

export function newOp(situation) {
  return {
    id: freshId(), situation, dir: 'in', date: '', dateTo: '', count: 1, amount: 0, ccy: 'UAH', uah: 0,
    party: '', relation: '', note: '', imported: '', docs: {}, docsText: {}, own: [], alt: null, kept: null, planned: false,
  };
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value, max = MAX_FIELD) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function isoDate(value) {
  return typeof value === 'string' ? parseDate(value) || '' : '';
}

function situationFor(who, id) {
  const situation = situationById(id);
  return situation && situation.who.includes(who) ? situation : null;
}

function otherAudience(who) {
  return who === 'fop' ? 'person' : 'fop';
}

// Рядки, які разом із переходами між ними вміщуються в max знаків: рівно стільки приймає поле на екрані.
// Рядок, що не вмістився цілим, обрізається, наступні відкидаються.
function fitLines(lines, max) {
  const kept = [];
  let used = 0;
  for (const line of lines) {
    const gap = kept.length ? 1 : 0;
    const room = max - used - gap;
    if (room < 0) break;
    if (line.length > room) {
      if (room > 0) kept.push(line.slice(0, room));
      break;
    }
    kept.push(line);
    used += gap + line.length;
  }
  return kept;
}

// Документи, яких немає в переліку сервісу: людина називає їх сама, по одному в рядку.
function ownLines(raw) {
  const lines = (Array.isArray(raw) ? raw : [])
    .filter((line) => typeof line === 'string')
    .map((line) => line.trim())
    .filter(Boolean);
  return fitLines(lines, MAX_OWN);
}

// Позначки документів, які пасують до ситуації: чужі й зіпсовані відкидаємо.
// Позначки тримаються документів обох напрямків: коли людина змінить напрям операції й повернеться, вони на місці.
// Показує й рахує їх лише перелік поточного напрямку (docsForOp).
function docMarks(situation, rawDocs, rawDocsText) {
  const sourceDocs = isObject(rawDocs) ? rawDocs : {};
  const sourceDocsText = isObject(rawDocsText) ? rawDocsText : {};
  const docs = {};
  const docsText = {};
  for (const docId of allDocIds(situation)) {
    if (MARKS.includes(sourceDocs[docId])) docs[docId] = sourceDocs[docId];
    if (typeof sourceDocsText[docId] === 'string' && sourceDocsText[docId].trim()) docsText[docId] = sourceDocsText[docId].slice(0, MAX_FIELD);
  }
  return { docs, docsText };
}

// Стан операції для іншого типу рахунку: ситуація й позначки документів.
// Потрібен лише тоді, коли ситуація справді належить іншому типу рахунку й не пасує до поточного.
function rememberedState(who, situationId, rawDocs, rawDocsText) {
  const situation = situationFor(who, situationId);
  if (!situation || situation.who.includes(otherAudience(who))) return null;
  return { who, situation: situation.id, ...docMarks(situation, rawDocs, rawDocsText) };
}

// Кількість операцій у серії: ціле число від 1 до 9999.
function seriesCount(value) {
  const count = Math.trunc(Number(value));
  return Number.isFinite(count) && count >= 1 ? Math.min(count, 9999) : 1;
}

// Числа серії, відкладені перемикачем «Одна / Кілька однотипних»: кількість і дата останньої операції.
// Потрібні лише одиночній операції; у серії вони й так на місці.
function keptSeries(source, count) {
  if (!isObject(source.kept) || count > 1 || isoDate(source.dateTo)) return null;
  const kept = { count: seriesCount(source.kept.count), dateTo: isoDate(source.kept.dateTo) };
  return kept.count > 1 || kept.dateTo ? kept : null;
}

function normalizeOp(raw, who, usedIds) {
  const source = isObject(raw) ? raw : {};
  const other = otherAudience(who);
  const sourceAlt = isObject(source.alt) ? source.alt : {};

  let situation = situationFor(who, source.situation);
  let marks;
  let alt;
  if (situation) {
    marks = docMarks(situation, source.docs, source.docsText);
    alt = sourceAlt.who === other ? rememberedState(other, sourceAlt.situation, sourceAlt.docs, sourceAlt.docsText) : null;
  } else {
    // Ситуація не пасує до типу рахунку: людина перемкнула «Особистий / ФОП». Те, що було, відкладаємо,
    // а якщо для цього типу рахунку вже щось відкладено, повертаємо його.
    alt = rememberedState(other, source.situation, source.docs, source.docsText);
    const back = sourceAlt.who === who ? situationFor(who, sourceAlt.situation) : null;
    situation = back || situationById(FALLBACK_SITUATION[who]);
    marks = back ? docMarks(back, sourceAlt.docs, sourceAlt.docsText) : docMarks(situation, source.docs, source.docsText);
  }

  let id = typeof source.id === 'string' && OP_ID.test(source.id) ? source.id : freshId();
  while (usedIds.has(id)) id = freshId();
  usedIds.add(id);

  const amount = Number(source.amount);
  const count = seriesCount(source.count);
  const ccy = isCurrency(source.ccy) ? source.ccy : 'UAH';
  const uah = Number(source.uah);
  const dir = situation.onlyOut || source.dir === 'out' ? 'out' : 'in'; // зняття готівки й оплата постачальнику завжди є списанням
  const dateTo = isoDate(source.dateTo);

  return {
    id,
    situation: situation.id,
    dir,
    date: isoDate(source.date),
    dateTo,
    count,
    amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0,
    ccy, // сума зберігається у валюті операції; у гривні сервіс її не перераховує
    uah: ccy !== 'UAH' && Number.isFinite(uah) && uah > 0 ? Math.round(uah * 100) / 100 : 0, // гривневий еквівалент, якщо людина його вказала
    party: text(source.party),
    relation: text(source.relation),
    note: text(source.note, MAX_NOTE),
    imported: text(source.imported), // рядок виписки, з якого створено операцію; у документи не потрапляє
    docs: marks.docs,
    docsText: marks.docsText,
    own: ownLines(source.own),
    alt,
    kept: keptSeries(source, count),
    // «Платіж ще не проведено»: банк питає про списання, якого ще не було. Лише для одного списання, не для серії.
    planned: source.planned === true && dir === 'out' && count === 1 && !dateTo,
  };
}

function normalizeExtraField(field, value) {
  if (field.type === 'date') return isoDate(value);
  if (field.type === 'checkbox') return value === true;
  if (field.type === 'qa') {
    return (Array.isArray(value) ? value : [])
      .filter(isObject)
      .slice(0, MAX_QA)
      .map((item) => ({ question: text(item.question, MAX_NOTE), answer: text(item.answer, MAX_NOTE) }));
  }
  if (field.type === 'lines') {
    return fitLines((Array.isArray(value) ? value : []).filter((line) => typeof line === 'string'), MAX_LINES_TEXT);
  }
  return text(value, field.type === 'textarea' ? MAX_NOTE : MAX_FIELD);
}

function normalizeExtra(raw) {
  const extra = {};
  if (!isObject(raw)) return extra;
  for (const letter of EXTRA_LETTERS) {
    if (!isObject(raw[letter.id])) continue;
    extra[letter.id] = {};
    for (const field of letter.fields) extra[letter.id][field.key] = normalizeExtraField(field, raw[letter.id][field.key]);
  }
  return extra;
}

export function normalizeCase(raw) {
  const c = emptyCase();
  if (!isObject(raw) || raw.v !== CASE_VERSION) return c;

  if (AUDIENCES.includes(raw.who)) c.who = raw.who;

  const request = isObject(raw.request) ? raw.request : {};
  c.request.text = text(request.text, MAX_REQUEST_TEXT);
  c.request.received = isoDate(request.received);
  c.request.date = isoDate(request.date);
  c.request.number = text(request.number, 60);
  if (DEADLINE_MODES.includes(request.deadlineMode)) c.request.deadlineMode = request.deadlineMode;
  if (Number.isInteger(request.deadlineDays) && request.deadlineDays >= 1 && request.deadlineDays <= 90) c.request.deadlineDays = request.deadlineDays;
  c.request.deadlineDate = isoDate(request.deadlineDate);

  // Позначені ситуації: що пасує до типу рахунку, показуємо; решту тримаємо осторонь до зворотного перемикання.
  const kept = isObject(raw.kept) ? raw.kept : {};
  const chosen = [...(Array.isArray(raw.situations) ? raw.situations : []), ...(Array.isArray(kept.situations) ? kept.situations : [])];
  for (const id of chosen) {
    const situation = situationById(id);
    if (!situation) continue;
    const list = situation.who.includes(c.who) ? c.situations : c.kept.situations;
    if (!list.includes(id)) list.push(id);
  }

  const profile = isObject(raw.profile) ? raw.profile : {};
  for (const field of PROFILE_FIELDS) c.profile[field] = text(profile[field]);
  const fop = isObject(profile.fop) ? profile.fop : {};
  for (const field of FOP_FIELDS) c.profile.fop[field] = text(fop[field]);

  if (Array.isArray(raw.ops)) {
    const usedIds = new Set();
    c.ops = raw.ops.slice(0, MAX_OPS).map((op) => normalizeOp(op, c.who, usedIds));
  }

  const assurances = isObject(raw.assurances) ? raw.assurances : {};
  const keptAssurances = isObject(kept.assurances) ? kept.assurances : {};
  for (const item of ASSURANCES) {
    if (assurances[item.id] !== true && keptAssurances[item.id] !== true) continue;
    (item.who.includes(c.who) ? c.assurances : c.kept.assurances)[item.id] = true;
  }

  c.extraNote = text(raw.extraNote, MAX_NOTE);
  c.withTable = raw.withTable === true;
  c.truthConfirmed = raw.truthConfirmed === true;
  c.extra = normalizeExtra(raw.extra);
  c.demo = raw.demo === true;
  return c;
}

// Чи є у справі щось, що людина ввела сама. Порожню справу не пропонуємо «продовжити».
export function caseHasContent(c) {
  return c.request.text.trim() !== ''
    || c.situations.length > 0
    || c.ops.length > 0
    || c.profile.name.trim() !== ''
    || c.profile.bank.trim() !== ''
    || Object.keys(c.extra).length > 0;
}
