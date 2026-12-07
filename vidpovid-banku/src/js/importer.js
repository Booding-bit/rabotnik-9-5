// Розбір рядків, скопійованих із виписки: дата, сума, напрямок і текст опису.
// Це лише помічник для введення: що за операція і хто платник, користувач пише сам.
import { parseAmount, parseDate } from './format.js';
import { CURRENCY_WORDS } from './money.js';

export const MAX_IMPORT_ROWS = 200;

const DATE = /(?<!\d)(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./](?:\d{4}|\d{2}))(?!\d)/g;
const TIME = /(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)/g;
// Число не має бути шматком номера картки, договору чи слова. Валюта може стояти перед ним знаком або після нього словом.
// Групи тисяч: «10 000,00», «1,250.00» і «1.250,00». Слово валюти може бути приклеєне до числа: «1500грн».
const WORDS = Object.values(CURRENCY_WORDS).join('|');
// Знак «₮» після літер валюти робить із них позначку криптовалюти («USD₮»): це не долар, і з опису він зникати не має.
const SUFFIX = `(?:${WORDS})(?![\\p{L}\\p{N}₮])`;
const NUMBER = new RegExp(
  '(?<![\\p{L}\\p{N}*№#.,])(?<!\\d[-/])'
  + '([+\\-−–]?)([$€£₴]\\s?)?'
  + "(\\d{1,3}(?:[ \u00a0\u202f']\\d{3})+|\\d{1,3}(?:,\\d{3})+(?=\\.\\d{1,2}(?!\\d)|(?![\\d.,]))|\\d{1,3}(?:\\.\\d{3})+(?=,\\d{1,2}(?!\\d)|(?![\\d.,]))|\\d+)"
  + '([.,]\\d{1,2})?'
  + `(?!(?!${SUFFIX})\\p{L}|[\\p{N}*]|[.,]\\d|-\\d)`
  + `(\\s*${SUFFIX})?`,
  'giu',
);
const CODES = Object.entries(CURRENCY_WORDS).map(([code, words]) => [code, new RegExp(`^(?:${words})$`, 'iu')]);

function currencyOf(mark) {
  const text = String(mark || '').trim();
  if (!text) return '';
  const found = CODES.find(([, pattern]) => pattern.test(text));
  return found ? found[0] : '';
}
const EDGES = /^[\s,;:|\-–—]+|[\s,;:|\-–—]+$/g;

function pickAmount(candidates) {
  return candidates.find((c) => c.currency)
    || candidates.find((c) => c.signed && c.decimal)
    || candidates.find((c) => c.decimal)
    || candidates.find((c) => c.signed)
    || candidates[candidates.length - 1]
    || null;
}

function parseLine(line) {
  const dates = line.match(DATE);
  if (!dates) return null;
  const date = parseDate(dates[0].replace(/\//g, '.'));
  if (!date) return null;

  const rest = line.replace(DATE, ' ').replace(TIME, ' ');
  const candidates = [...rest.matchAll(NUMBER)].map((match) => {
    const ccy = currencyOf(match[2]) || currencyOf(match[5]);
    return {
      start: match.index,
      end: match.index + match[0].length,
      value: parseAmount(`${match[1]}${match[3]}${match[4] || ''}`),
      signed: match[1] !== '',
      decimal: Boolean(match[4]),
      currency: Boolean(ccy),
      ccy,
    };
  }).filter((c) => c.value !== null);
  const chosen = pickAmount(candidates);
  if (!chosen || chosen.value === 0) return null;

  // З опису прибираємо саму суму та інші грошові числа (наприклад, залишок після операції).
  let text = '';
  let at = 0;
  for (const c of candidates) {
    if (c !== chosen && !c.decimal && !c.currency) continue;
    text += rest.slice(at, c.start);
    at = c.end;
  }
  text += rest.slice(at);
  text = text.replace(/[\t;|]+/g, ' ').replace(/\s+/g, ' ').replace(EDGES, '');

  // Сума без позначки валюти вважається гривневою: валюту кожної операції людина може змінити після перенесення.
  return { date, amount: Math.abs(chosen.value), dir: chosen.value < 0 ? 'out' : 'in', ccy: chosen.ccy || 'UAH', text };
}

export function parseStatement(raw) {
  const rows = [];
  let skipped = 0;
  let truncated = false;
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (rows.length >= MAX_IMPORT_ROWS) {
      truncated = true;
      break;
    }
    const row = parseLine(line);
    if (row) rows.push(row);
    else skipped += 1;
  }
  return { rows, skipped, truncated };
}

// Суми, названі разом із валютою, у вільному тексті (наприклад, у запиті банку), у порядку появи.
// Число без позначки валюти сумою не вважається: це може бути номер запиту, рік чи кількість днів.
export function amountsIn(raw) {
  const text = String(raw ?? '').replace(DATE, ' ').replace(TIME, ' ');
  const found = [];
  for (const match of text.matchAll(NUMBER)) {
    const ccy = currencyOf(match[2]) || currencyOf(match[5]);
    const value = ccy ? parseAmount(`${match[3]}${match[4] || ''}`) : null;
    if (value !== null && value > 0) found.push({ amount: value, ccy });
  }
  return found;
}
