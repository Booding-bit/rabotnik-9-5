// Дати, суми й числівники в українському форматі.
// Дати всередині сервісу зберігаються рядком РРРР-ММ-ДД, щоб не залежати від часового поясу.

const MONTHS_GENITIVE = [
  'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toIso(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function toUtc(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function parseDate(text) {
  const s = String(text ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return toIso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
  if (!m) return null;
  let year = Number(m[3]);
  if (m[3].length === 2) year += 2000;
  return toIso(year, Number(m[2]), Number(m[1]));
}

export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

export function formatDateLong(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_GENITIVE[m - 1]} ${y} року`;
}

export function addDays(iso, days) {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

// Понеділок = 1, неділя = 7.
export function weekday(iso) {
  const day = toUtc(iso).getUTCDay();
  return day === 0 ? 7 : day;
}

export function daysBetween(fromIso, toIsoDate) {
  return Math.round((toUtc(toIsoDate) - toUtc(fromIso)) / 86400000);
}

export function todayIso(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function parseAmount(text) {
  let s = String(text ?? '').replace(/[−–—]/g, '-');
  const m = s.match(/[-+]?\s*\d[\d\s  .,']*/);
  if (!m) return null;
  s = m[0].replace(/[\s  ']/g, '');
  const negative = s.startsWith('-');
  s = s.replace(/^[-+]/, '').replace(/[.,]+$/, '');
  // Гроші мають щонайбільше дві цифри після роздільника. Довший хвіст означає тисячі, але лише тоді,
  // коли вся сума записана групами по три цифри з одним роздільником («1,234,567»). Решту («450 000,000»,
  // «1234.567») можна прочитати двояко, тож така сума лишається непрочитаною: вгадувати її не можна.
  const decimalAt = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let whole = s;
  let fraction = '';
  if (decimalAt !== -1 && s.length - decimalAt - 1 <= 2) {
    whole = s.slice(0, decimalAt);
    fraction = s.slice(decimalAt + 1);
  } else if (decimalAt !== -1 && !/^\d{1,3}(?:,\d{3})+$|^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    return null;
  }
  whole = whole.replace(/[.,]/g, '');
  if (!/^\d+$/.test(whole) || (fraction && !/^\d+$/.test(fraction))) return null;
  const value = Number(fraction ? `${whole}.${fraction}` : whole);
  return negative ? -value : value;
}

export function formatMoney(value) {
  const kopecks = Math.round((Math.abs(Number(value) || 0) + 1e-9) * 100);
  const whole = String(Math.floor(kopecks / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const sign = Number(value) < 0 && kopecks > 0 ? '-' : '';
  return `${sign}${whole},${pad2(kopecks % 100)}`;
}

// forms: [один, два-чотири, п'ять і більше], наприклад ['день', 'дні', 'днів'].
export function plural(n, forms) {
  const abs = Math.abs(Math.trunc(n));
  const lastTwo = abs % 100;
  const last = abs % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

// Перелік на вибір одним реченням: «а, б або в».
export function orList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} або ${items[items.length - 1]}`;
}

// Перелік того, що названо все разом: «а, б і в».
export function andList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} і ${items[items.length - 1]}`;
}

// Окремий пункт переліку починається з великої літери, хоч як його вписала людина.
// Латинську назву на кшталт «eBay» і скорочення не чіпаємо: там мала літера стоїть не випадково.
export function capitalFirst(text) {
  const value = String(text ?? '');
  return /^[а-щьюяіїєґ]/.test(value) ? value[0].toUpperCase() + value.slice(1) : value;
}

// Назва файлу, який людина зберігає: документ, її ім'я і дата, щоб файли різних справ не плуталися.
// З імені беремо лише літери, цифри, дефіс і апостроф: решту знаків (серед них ті, яких не дозволяють назви файлів)
// відкидаємо. Довге ім'я обрізаємо на межі слова. Розширення додає той, хто зберігає файл.
const NAME_IN_FILE = 40;

export function fileStem(title, name, date) {
  const words = String(name ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\s'’ʼ-]/gu, '')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  let who = '';
  for (const word of words) {
    const next = who ? `${who} ${word}` : word;
    if (next.length > NAME_IN_FILE) break;
    who = next;
  }
  if (!who && words.length) who = words[0].slice(0, NAME_IN_FILE);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date ?? '')) ? date : '';
  return [title, who, day].filter(Boolean).join(' ');
}
