// Доступ до платної частини: рівні, перевірка налаштувань, ключі та пам'ять про оплату.
// Усе рахується в браузері. Це «м'який» замок: документи збираються на пристрої користувача,
// тому сервер їх не бачить, але й надійно сховати платну частину без сервера неможливо.
import { EXTRA_LETTERS } from './extra.js';
import { telegramUrl, isEmail } from './contact.js';
import { TIERS, PLANS } from './plans.js';

export const UNLOCK_KEY = 'vb.unlock.v1';

const MODES = ['prelaunch', 'paid', 'open'];
const PROVIDERS = ['link', 'mono'];
const ANALYTICS = ['none', 'cloudflare'];
const RANK = { free: 0, letter: 1, package: 2, extended: 3 };
const FEATURES = { analysis: 'free', letter: 'letter', checklist: 'package', payer: 'package' };
// Код оплати: номер рахунку банку. Такий самий вигляд перевіряє й серверна функція.
const CODE = /^[A-Za-z0-9_-]{2,64}$/;

function isTier(value) {
  return TIERS.includes(value);
}

function isPrice(value) {
  return Number.isInteger(value) && value > 0;
}

function isHttps(value) {
  return typeof value === 'string' && /^https:\/\/[^\s]+$/.test(value);
}

function hasHash(list) {
  return Array.isArray(list) && list.length > 0 && list.every((item) => typeof item === 'string' && /^[0-9a-f]{64}$/i.test(item));
}

function filled(value) {
  return typeof value === 'string' && value.trim() !== '';
}

// Повертає перелік проблем російською: його читає власник сайту під час збирання.
export function validateConfig(config) {
  const problems = [];
  if (!filled(config.brand)) problems.push('brand: название не может быть пустым');
  if (!MODES.includes(config.mode)) problems.push('mode: допустимы prelaunch, paid или open');

  const prices = config.prices || {};
  for (const tier of TIERS) {
    if (!isPrice(prices[tier])) problems.push(`prices.${tier}: цена должна быть целым числом больше нуля`);
  }
  const pricesOk = TIERS.every((tier) => isPrice(prices[tier]));
  if (pricesOk && prices.package <= prices.letter) problems.push('prices.package: пакет должен стоить больше, чем одно письмо');
  if (isPrice(prices.package) && isPrice(prices.extended) && prices.extended <= prices.package) {
    problems.push('prices.extended: расширенный пакет должен стоить больше обычного');
  }

  if (filled(config.domain) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(config.domain)) {
    problems.push('domain: укажите только домен, без https:// и без косой черты');
  }

  const contact = config.contact || {};
  if (filled(contact.email) && !isEmail(contact.email)) problems.push('contact.email: это не похоже на адрес почты');
  if (filled(contact.telegram) && !telegramUrl(contact.telegram)) problems.push('contact.telegram: укажите имя в Telegram без пробелов, например vidpovid_banku');

  const pay = config.pay || {};
  if (!PROVIDERS.includes(pay.provider)) problems.push('pay.provider: допустимы link или mono');
  if (!ANALYTICS.includes(config.analytics)) problems.push('analytics: допустимы none или cloudflare');

  if (config.mode === 'paid') {
    const seller = config.seller || {};
    if (!filled(seller.name)) problems.push('seller.name: для платного режима нужно имя продавца (ФОП)');
    if (!filled(seller.taxId)) problems.push('seller.taxId: для платного режима нужен РНОКПП продавца');
    if (!filled(seller.address)) problems.push('seller.address: для платного режима нужен адрес регистрации продавца (его требует закон об электронной коммерции)');
    if (!filled((config.contact || {}).email)) problems.push('contact.email: для платного режима нужен адрес для обращений');
    if (pay.provider === 'link') {
      const links = pay.links || {};
      for (const plan of PLANS) {
        if (isHttps(links[plan.id])) continue;
        problems.push(plan.from
          ? `pay.links['${plan.id}']: нужна ссылка на доплату, которая начинается с https://`
          : `pay.links.${plan.id}: нужна ссылка на оплату, которая начинается с https://`);
      }
      const hashes = config.keyHashes || {};
      for (const tier of TIERS) {
        if (!hasHash(hashes[tier])) problems.push(`keyHashes.${tier}: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)`);
      }
    }
  }
  return problems;
}

export function featureTier(feature) {
  if (feature.startsWith('extra:')) {
    const letter = EXTRA_LETTERS.find((item) => item.id === feature.slice(6));
    if (!letter) throw new Error(`Unknown letter: ${feature}`);
    return letter.tier;
  }
  if (!FEATURES[feature]) throw new Error(`Unknown feature: ${feature}`);
  return FEATURES[feature];
}

export function canUse(feature, { mode, unlocked }) {
  if (mode !== 'paid') return true;
  return (RANK[unlocked] ?? 0) >= RANK[featureTier(feature)];
}

export async function sha256Hex(text, subtle = globalThis.crypto.subtle) {
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Ключ у тому вигляді, у якому його порівнюють: без пробілів і дефісів, великими літерами.
// Тож ключ, набраний малими літерами чи без дефісів, підходить так само, як скопійований.
export function normalizeKey(secret) {
  return typeof secret === 'string' ? secret.replace(/[\s\u2010-\u2015-]+/g, '').toUpperCase() : '';
}

// Відбиток ключа для налаштувань (keyHashes): SHA-256 від ключа в нормальному вигляді.
export async function keyDigest(secret, subtle) {
  return sha256Hex(normalizeKey(secret), subtle);
}

export async function matchKey(secret, keyHashes, subtle) {
  const key = normalizeKey(secret);
  if (!key) return null;
  const digest = await sha256Hex(key, subtle);
  const has = (list) => Array.isArray(list) && list.some((item) => String(item).toLowerCase() === digest);
  // Спершу дорожчий рівень: якщо ключ випадково вписано у два переліки, людина не втратить оплачене.
  return [...TIERS].reverse().find((tier) => has(keyHashes[tier])) || null;
}

// Що відкрито в цьому браузері: рівень і код оплати, який його відкрив.
// Код оплати є лише після оплати через банк (це номер оплаченого рахунку); після ключа його немає.
export function loadUnlockInfo(storage) {
  try {
    const saved = JSON.parse(storage.getItem(UNLOCK_KEY));
    if (!saved || !isTier(saved.tier)) return { tier: null, code: '' };
    return { tier: saved.tier, code: typeof saved.code === 'string' && CODE.test(saved.code) ? saved.code : '' };
  } catch {
    return { tier: null, code: '' };
  }
}

export function loadUnlock(storage) {
  return loadUnlockInfo(storage).tier;
}

// Зберігає відкритий рівень і повертає той, що діє тепер. Рівень ніколи не знижується.
// code — код оплати, який відкрив цей рівень: він замінює попередній лише разом із вищим рівнем.
export function saveUnlock(storage, tier, { code = '' } = {}) {
  if (!isTier(tier)) return null;
  const current = loadUnlockInfo(storage);
  const fresh = typeof code === 'string' && CODE.test(code) ? code : '';
  let next;
  if (RANK[current.tier] > RANK[tier]) next = current;
  else if (current.tier === tier) next = { tier, code: current.code || fresh };
  else next = { tier, code: fresh };
  try {
    storage.setItem(UNLOCK_KEY, JSON.stringify(next.code ? next : { tier: next.tier }));
  } catch {
    // Сховище недоступне: рівень діятиме до закриття сторінки.
  }
  return next.tier;
}

export function clearUnlock(storage) {
  try {
    storage.removeItem(UNLOCK_KEY);
  } catch {
    // Нема чого прибирати.
  }
}

export function priceLabel(amount) {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} грн`;
}
