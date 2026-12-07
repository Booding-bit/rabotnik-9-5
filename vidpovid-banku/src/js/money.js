// Валюти операцій. Сума операції зберігається у валюті самої операції: сервіс нічого не перераховує за курсом.
// Гривневий еквівалент людина за бажанням вписує сама.
import { formatMoney, parseAmount } from './format.js';

export const CURRENCIES = [
  { code: 'UAH', label: 'грн', title: 'гривня' },
  { code: 'USD', label: 'USD', title: 'долар США' },
  { code: 'EUR', label: 'EUR', title: 'євро' },
  { code: 'PLN', label: 'PLN', title: 'польський злотий' },
  { code: 'GBP', label: 'GBP', title: 'фунт стерлінгів' },
  { code: 'CHF', label: 'CHF', title: 'швейцарський франк' },
];

// Як люди пишуть валюту поруч із сумою. Слова перевіряються лише біля числа, тому короткі основи не шкодять.
export const CURRENCY_WORDS = {
  UAH: 'грн\\.?|гривень|гривні|гривня|гривен|uah|₴',
  USD: 'usd|\\$|доларів(?:\\s+сша)?|долари(?:\\s+сша)?|долара(?:\\s+сша)?|долар(?:\\s+сша)?|дол\\.?(?:\\s*сша)?',
  EUR: 'eur|€|євро|евро',
  PLN: 'pln|zł|zl|злотих|злоті|злотий|злот\\.?',
  GBP: 'gbp|£|фунтів(?:\\s+стерлінгів)?|фунти(?:\\s+стерлінгів)?|фунт(?:\\s+стерлінгів)?',
  CHF: 'chf|франків|франки|франк',
};

const MARKERS = Object.entries(CURRENCY_WORDS).map(([code, words]) => [code, new RegExp(words, 'giu')]);

// Іноземна валюта у вільному тексті: в описі операції, рядку виписки, запиті банку.
// Слова, які мають і побутове значення («фунт», «франк»), рахуються лише поруч зі своєю парою
// («фунтів стерлінгів») або одразу після числа: інакше валютою став би «Івано-Франківськ».
const LEFT = '(?<![\\p{L}])';
// «USD₮» є позначкою криптовалюти, а не долара.
const RIGHT = '(?![\\p{L}₮])';
const NUMBER = "\\d[\\d\\s.,']*\\s?";
const FOREIGN_WORDS = {
  USD: [`${LEFT}долар(?:а|у|ом|і|и|ів|ам|ами|ах)?${RIGHT}`, `${LEFT}доллар(?:а|у|ом|е|ы|ов|ам|ами|ах)?${RIGHT}`, `${LEFT}usd${RIGHT}`, '\\$'],
  EUR: [`${LEFT}(?:євро|евро)${RIGHT}`, `${LEFT}eur${RIGHT}`, '€'],
  PLN: [`${LEFT}злот(?:ий|их|і|им|ими|ого|ому|ых|ые|ый)${RIGHT}`, `${LEFT}pln${RIGHT}`, `${NUMBER}(?:zł|zl)${RIGHT}`],
  GBP: [`${LEFT}фунт\\p{L}*\\s+стерл[іи]нг\\p{L}*`, `${LEFT}gbp${RIGHT}`, '£'],
  CHF: [`${LEFT}швейцарськ\\p{L}*\\s+франк\\p{L}*`, `${LEFT}chf${RIGHT}`, `${NUMBER}франк(?:а|и|ів|ам|ами|ах|ов)?${RIGHT}`],
};
const FOREIGN = Object.entries(FOREIGN_WORDS).map(([code, words]) => [code, new RegExp(words.join('|'), 'iu')]);

// Коди іноземних валют, названих у тексті, у порядку переліку валют.
export function foreignCurrenciesIn(text) {
  const value = String(text ?? '');
  return FOREIGN.filter(([, pattern]) => pattern.test(value)).map(([code]) => code);
}

export function currencyTitle(code) {
  const found = CURRENCIES.find((item) => item.code === code);
  return found ? found.title : CURRENCIES[0].title;
}

export function isCurrency(code) {
  return CURRENCIES.some((item) => item.code === code);
}

export function currencyLabel(code) {
  const found = CURRENCIES.find((item) => item.code === code);
  return found ? found.label : CURRENCIES[0].label;
}

export function moneyLabel(amount, ccy = 'UAH') {
  return `${formatMoney(amount)} ${currencyLabel(ccy)}`;
}

// Розбір того, що людина ввела в поле суми: число й, можливо, валюта поруч.
// Усе, що не є додатною сумою, повертається з причиною: вгадувати суму сервіс не має права.
export function parseMoneyInput(text) {
  let rest = String(text ?? '').replace(/[  ]/g, ' ').trim();
  if (!rest) return { ok: false, reason: 'empty' };
  let ccy = null;
  for (const [code, pattern] of MARKERS) {
    const without = rest.replace(pattern, ' ');
    if (without === rest) continue;
    if (ccy) return { ok: false, reason: 'format' };
    ccy = code;
    rest = without;
  }
  rest = rest.trim();
  if (/^[-−–—]\s*\d[\d\s.,']*$/.test(rest)) return { ok: false, reason: 'negative' };
  if (!/^\+?\s*\d[\d\s.,']*$/.test(rest)) return { ok: false, reason: 'format' };
  const amount = parseAmount(rest);
  // Число тут є, але його роздільники читаються двояко («450 000,000»).
  if (amount === null) return { ok: false, reason: 'unclear' };
  if (amount === 0) return { ok: false, reason: 'zero' };
  return { ok: true, amount, ccy };
}

// Поле гривневого еквівалента: іноземна валюта в ньому є помилкою, а не сумою.
export function parseHryvniaInput(text) {
  const parsed = parseMoneyInput(text);
  if (parsed.ok && parsed.ccy && parsed.ccy !== 'UAH') return { ok: false, reason: 'currency' };
  return parsed;
}

// Що сказати людині, коли суму не вдалося прочитати.
export const MONEY_ERRORS = {
  format: 'Не вдалося прочитати суму. Введіть число, наприклад 12 500,50.',
  unclear: 'Не зрозуміло, де в цій сумі копійки: після коми чи крапки має бути щонайбільше дві цифри. Запишіть суму, наприклад, так: 450 000,00.',
  negative: 'Сума має бути більшою за нуль. Напрям операції обирається окремо: «Надходження» або «Списання».',
  zero: 'Сума має бути більшою за нуль.',
  currency: 'Тут потрібна сума в гривнях.',
};

// Підсумки окремо за кожною валютою: гривня першою, далі в порядку переліку валют.
export function sumsByCurrency(ops) {
  const kopecks = new Map();
  for (const op of ops) {
    const ccy = isCurrency(op.ccy) ? op.ccy : 'UAH';
    kopecks.set(ccy, (kopecks.get(ccy) || 0) + Math.round(op.amount * 100));
  }
  return CURRENCIES.filter((item) => kopecks.has(item.code)).map((item) => ({ ccy: item.code, amount: kopecks.get(item.code) / 100 }));
}

export function sumsLabel(ops) {
  const parts = sumsByCurrency(ops).map((sum) => moneyLabel(sum.amount, sum.ccy));
  if (parts.length === 0) return moneyLabel(0, 'UAH');
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} і ${parts[parts.length - 1]}`;
}
