// Зміни справи. Кожна функція повертає нову справу вже у «збереженому» вигляді (після normalizeCase),
// тож інтерфейс не може покласти у справу щось неочікуване, а стару справу ніхто не псує.
import { newOp, normalizeCase, MAX_NOTE } from './case.js';
import { parseMoneyInput, parseHryvniaInput } from './money.js';
import { SITUATIONS, situationsFor } from './kb.js';
import { EXTRA_LETTERS } from './extra.js';

const MAX_OPS = 200;
const ROOT_FIELDS = ['who', 'extraNote', 'withTable', 'truthConfirmed'];
const REQUEST_FIELDS = ['text', 'received', 'date', 'number', 'deadlineMode', 'deadlineDays', 'deadlineDate'];
const PROFILE_FIELDS = ['name', 'taxId', 'address', 'phone', 'email', 'bank', 'account', 'occupation', 'occupationDetails'];
const FOP_FIELDS = ['since', 'group', 'activity', 'place', 'staff', 'clients'];
const OP_FIELDS = ['situation', 'dir', 'date', 'dateTo', 'count', 'amount', 'ccy', 'uah', 'party', 'relation', 'note', 'series', 'planned'];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function unknown(path) {
  throw new Error(`Unknown field: ${path}`);
}

// Позначені ситуації стоять у тому порядку, в якому їх показує список для цього типу рахунку.
// Ситуації іншого типу рахунку йдуть слідом: їх відкладе нормалізація справи.
function inListOrder(ids, who) {
  const order = [...situationsFor(who), ...SITUATIONS].map((situation) => situation.id);
  return [...new Set(order)].filter((id) => ids.includes(id));
}

function toInt(value) {
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

// Сума з поля введення: число й, можливо, валюта поруч («12000$»). Чого не вдалося прочитати, те не стає сумою.
function readMoney(value, parse = parseMoneyInput) {
  if (typeof value === 'number') return { amount: value > 0 ? value : 0, ccy: null };
  const parsed = parse(value);
  return parsed.ok ? { amount: parsed.amount, ccy: parsed.ccy } : { amount: 0, ccy: null };
}

export function isSeries(op) {
  return Boolean(op.dateTo) || op.count > 1;
}

function setOpField(draft, op, rest, value, path) {
  if (rest.length === 2 && (rest[0] === 'docs' || rest[0] === 'docsText')) {
    if (value) op[rest[0]][rest[1]] = value;
    else delete op[rest[0]][rest[1]];
    return;
  }
  const field = rest[0];
  if (rest.length === 1 && field === 'own') {
    op.own = String(value ?? '').split(/\r?\n/);
    return;
  }
  if (rest.length !== 1 || !OP_FIELDS.includes(field)) unknown(path);
  if (field === 'amount') {
    const money = readMoney(value);
    op.amount = money.amount;
    if (money.ccy) op.ccy = money.ccy;
  } else if (field === 'uah') {
    op.uah = readMoney(value, parseHryvniaInput).amount;
  } else if (field === 'series') {
    // Перемикач нічого не стирає: числа серії відкладаються й повертаються, щойно людина перемкне назад.
    if (value === true) {
      if (!isSeries(op)) {
        op.count = op.kept ? Math.max(op.kept.count, 2) : 2;
        op.dateTo = op.kept ? op.kept.dateTo : '';
      }
      op.kept = null;
    } else {
      if (isSeries(op)) op.kept = { count: op.count, dateTo: op.dateTo };
      op.count = 1;
      op.dateTo = '';
    }
  } else if (field === 'planned') {
    op.planned = value === true;
  } else if (field === 'situation') {
    op.situation = value;
    draft.situations = inListOrder([...draft.situations, value], draft.who);
  } else {
    op[field] = value;
  }
}

// Повертає false, якщо змінювати нічого (наприклад, рядка з таким номером уже немає).
function setExtraField(draft, rest, value, path) {
  const letter = EXTRA_LETTERS.find((item) => item.id === rest[0]);
  const field = letter && letter.fields.find((item) => item.key === rest[1]);
  if (!field) unknown(path);
  const params = draft.extra[letter.id] || (draft.extra[letter.id] = {});
  if (field.type === 'qa') {
    const part = rest[3];
    if (rest.length !== 4 || (part !== 'question' && part !== 'answer')) unknown(path);
    const row = (params[field.key] || [])[Number(rest[2])];
    if (!row) return false;
    row[part] = value;
    return true;
  }
  if (rest.length !== 2) unknown(path);
  params[field.key] = field.type === 'lines' ? String(value ?? '').split(/\r?\n/) : value;
  return true;
}

export function setField(c, path, value) {
  const draft = clone(c);
  const parts = path.split('.');
  const head = parts[0];
  // Підтвердження правдивості стосується листа в тому вигляді, який людина бачила.
  // Після будь-якої зміни даних листа його треба дати знову. Поля додаткових листів на нього не впливають.
  if (path !== 'truthConfirmed' && head !== 'extra') draft.truthConfirmed = false;

  if (parts.length === 1) {
    if (!ROOT_FIELDS.includes(head)) unknown(path);
    draft[head] = value;
  } else if (head === 'request' && parts.length === 2) {
    if (!REQUEST_FIELDS.includes(parts[1])) unknown(path);
    draft.request[parts[1]] = parts[1] === 'deadlineDays' ? toInt(value) : value;
  } else if (head === 'profile' && parts.length === 2) {
    if (!PROFILE_FIELDS.includes(parts[1])) unknown(path);
    draft.profile[parts[1]] = value;
  } else if (head === 'profile' && parts[1] === 'fop' && parts.length === 3) {
    if (!FOP_FIELDS.includes(parts[2])) unknown(path);
    draft.profile.fop[parts[2]] = value;
  } else if (head === 'assurances' && parts.length === 2) {
    if (value === true) draft.assurances[parts[1]] = true;
    else delete draft.assurances[parts[1]];
  } else if (head === 'situations' && parts.length === 2) {
    const chosen = draft.situations.filter((id) => id !== parts[1]);
    if (value === true) chosen.push(parts[1]);
    draft.situations = inListOrder(chosen, draft.who);
  } else if (head === 'ops' && parts.length >= 3) {
    const op = draft.ops.find((item) => item.id === parts[1]);
    if (!op) return c;
    setOpField(draft, op, parts.slice(2), value, path);
  } else if (head === 'extra' && parts.length >= 3) {
    if (!setExtraField(draft, parts.slice(1), value, path)) return c;
  } else {
    unknown(path);
  }
  return normalizeCase(draft);
}

export function addOp(c, situation) {
  if (c.ops.length >= MAX_OPS) return { next: c, id: null };
  const draft = clone(c);
  draft.truthConfirmed = false;
  draft.ops.push(newOp(situation));
  draft.situations = inListOrder([...draft.situations, situation], draft.who);
  const next = normalizeCase(draft);
  return { next, id: next.ops[next.ops.length - 1].id };
}

export function removeOp(c, id) {
  const draft = clone(c);
  draft.truthConfirmed = false;
  draft.ops = draft.ops.filter((op) => op.id !== id);
  return normalizeCase(draft);
}

// Рядки виписки стають операціями. Платника й суть операції сервіс не вгадує:
// їх людина вписує сама, а рядок виписки лишається поруч як підказка.
export function importRows(c, rows, situation) {
  const draft = clone(c);
  draft.truthConfirmed = false;
  for (const row of rows) {
    draft.ops.push({ ...newOp(situation), date: row.date, amount: row.amount, dir: row.dir, ccy: row.ccy, imported: row.text });
  }
  draft.situations = inListOrder([...draft.situations, situation], draft.who);
  const next = normalizeCase(draft);
  return { next, added: next.ops.length - c.ops.length };
}

function listField(letterId, key) {
  const letter = EXTRA_LETTERS.find((item) => item.id === letterId);
  const field = letter && letter.fields.find((item) => item.key === key);
  if (!field || field.type !== 'qa') throw new Error(`Not a list of questions: ${letterId}.${key}`);
  return field;
}

export function addExtraRow(c, letterId, key) {
  listField(letterId, key);
  const draft = clone(c);
  const params = draft.extra[letterId] || (draft.extra[letterId] = {});
  params[key] = [...(params[key] || []), { question: '', answer: '' }];
  return normalizeCase(draft);
}

export function removeExtraRow(c, letterId, key, index) {
  listField(letterId, key);
  const draft = clone(c);
  const params = draft.extra[letterId];
  if (!params || !Array.isArray(params[key])) return c;
  params[key].splice(index, 1);
  return normalizeCase(draft);
}

// Готова фраза для поля «Що ще варто знати банку»: перше натискання додає її новим рядком, друге прибирає.
// Якщо фраза не вміщується, справа не змінюється: обрізаного речення в листі бути не повинно.
export function togglePhrase(c, phrase) {
  const lines = c.extraNote.split('\n');
  const at = lines.findIndex((line) => line.includes(phrase));
  if (at !== -1) {
    // Прибираємо лише саму фразу: решта рядка й інші рядки лишаються такими, якими їх написала людина.
    const cut = lines[at].indexOf(phrase);
    const rest = [lines[at].slice(0, cut).trimEnd(), lines[at].slice(cut + phrase.length).trimStart()].filter(Boolean).join(' ');
    if (rest) lines[at] = rest;
    else lines.splice(at, 1);
    return setField(c, 'extraNote', lines.join('\n').trimEnd());
  }
  const kept = c.extraNote.trimEnd();
  const next = kept ? `${kept}\n${phrase}` : phrase;
  if (next.length > MAX_NOTE) return c;
  return setField(c, 'extraNote', next);
}
