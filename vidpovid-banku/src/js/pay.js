// Оплата з боку браузера.
// provider 'mono': сайт просить свою серверну функцію створити рахунок, запам'ятовує його номер,
// відправляє людину на сторінку банку, а після повернення перевіряє рахунок.
// provider 'link': кнопка відкриває постійне платіжне посилання, а доступ відкриває ключ у адресі повернення.
import { saveUnlock, loadUnlockInfo, matchKey } from './access.js';
import { TIERS, PLANS } from './plans.js';

export const PENDING_KEY = 'vb.pay.v1';

// Сторінки, крім сторінки пакета, з яких можна піти платити й на які банк повертає після оплати.
const PAGES = ['lyst'];

// Код оплати: номер рахунку банку.
const CODE = /^[A-Za-z0-9_-]{2,64}$/;

class PaymentError extends Error {
  constructor(code) {
    super(`payment: ${code}`);
    this.code = code;
  }
}

function isTier(value) {
  return TIERS.includes(value);
}

// Оплатити можна рівень з нуля або доплату з дешевшого рівня до дорожчого: перелік дає PLANS.
function isPlan(value) {
  return PLANS.some((plan) => plan.id === value);
}

// Скільки незакритих рахунків браузер пам'ятає водночас.
const MAX_PENDING = 5;
const RANK = Object.fromEntries(TIERS.map((tier, index) => [tier, index + 1]));

// Рівень, який відкриває покупка plan (номер із PLANS).
function tierOfPlan(plan) {
  const found = PLANS.find((item) => item.id === plan);
  return found ? found.tier : null;
}

// Рахунки, які чекають на перевірку, від найновішого: { invoiceId, tier, pageUrl }.
// tier — номер покупки з PLANS, pageUrl — сторінка банку, на яку можна повернутися й доплатити.
// Запис старого вигляду (один рахунок, без переліку й без адреси) читається так само.
export function pendingPayments(storage) {
  try {
    const saved = JSON.parse(storage.getItem(PENDING_KEY));
    const seen = new Set();
    const list = [];
    for (const item of Array.isArray(saved) ? saved : [saved]) {
      if (!item || typeof item.invoiceId !== 'string' || !isPlan(item.tier) || seen.has(item.invoiceId)) continue;
      seen.add(item.invoiceId);
      const pageUrl = typeof item.pageUrl === 'string' && /^https:\/\//.test(item.pageUrl) ? item.pageUrl : '';
      list.push({ invoiceId: item.invoiceId, tier: item.tier, pageUrl });
    }
    return list.slice(0, MAX_PENDING);
  } catch {
    return [];
  }
}

// Найновіший із таких рахунків або null.
export function pendingPayment(storage) {
  const [latest] = pendingPayments(storage);
  return latest ? { invoiceId: latest.invoiceId, tier: latest.tier } : null;
}

function remember(storage, list) {
  if (list.length === 0) storage.removeItem(PENDING_KEY);
  else storage.setItem(PENDING_KEY, JSON.stringify(list.slice(0, MAX_PENDING)));
}

function forget(storage, list = []) {
  try {
    remember(storage, list);
  } catch {
    // Сховище недоступне: забувати нічого.
  }
}

// Серверна функція відмовляє в оплаті, коли сайт відкрито не за власною адресою (ownHost у pay-server.js).
// Інша відмова з кодом 403 (чужий сайт, сторінка захисту хостингу) такою не є.
function wrongHost(response, data) {
  return response.status === 403 && Boolean(data) && data.error === 'wrong_host';
}

// Що серверна функція каже про рахунок. Без відповіді: null. Відмова через частоту запитів (код 429) дає
// { status: 'limit' }, хоч би якою була сама відповідь: правило Cloudflare віддає замість JSON сторінку HTML.
// Відмова через чужу адресу сайту дає { status: 'host' }.
async function askInvoice(invoiceId, { fetch, endpoint }) {
  try {
    const response = await fetch(`${endpoint}?invoiceId=${encodeURIComponent(invoiceId)}`);
    if (response.status === 429) return { status: 'limit' };
    const data = await response.json();
    return wrongHost(response, data) ? { status: 'host' } : data;
  } catch {
    return null;
  }
}

// Рахунок закрито без оплати: чекати від нього нічого.
function closed(status) {
  return status === 'failed' || status === 'expired' || status === 'refunded';
}

// plan — номер покупки з PLANS. Разом із доплатою браузер називає код оплати дешевшого варіанта:
// серверна функція перевіряє його в банку й лише тоді виставляє рахунок на різницю.
// Повертає { pageUrl } (сторінка банку) або { paid: true, tier }, якщо раніше створений рахунок уже оплачено.
// page — коротка назва сторінки, на яку банк має повернути людину (PAGES); без неї це сторінка пакета.
export async function startPayment(plan, { fetch, storage, endpoint, page = '' }) {
  const found = PLANS.find((item) => item.id === plan);
  let others = pendingPayments(storage);
  // За цю покупку вже є незакритий рахунок: другого не створюємо, доки не знаємо, що з першим.
  // Інакше людина могла б заплатити двічі або оплатити рахунок, про який сайт уже забув.
  const earlier = others.find((item) => item.tier === plan);
  if (earlier) {
    const answer = await askInvoice(earlier.invoiceId, { fetch, endpoint });
    if (!answer) throw new PaymentError('network');
    // Про попередній рахунок спитати не вдалося: другого не створюємо, доки не знаємо, що з першим.
    if (answer.status === 'limit') throw new PaymentError('limit');
    if (answer.status === 'host') throw new PaymentError('host');
    if (answer.status === 'paid' && isTier(answer.tier)) {
      const tier = saveUnlock(storage, answer.tier, { code: earlier.invoiceId });
      forget(storage, others.filter((item) => item !== earlier));
      return { paid: true, tier };
    }
    if (answer.status === 'unpaid' && earlier.pageUrl) return { pageUrl: earlier.pageUrl };
    if (answer.status === 'paid' || closed(answer.status)) others = others.filter((item) => item !== earlier);
    else if (answer.status !== 'unpaid') throw new PaymentError('busy'); // банк обробляє оплату або не відповів
  }
  const have = found && found.from ? loadUnlockInfo(storage).code : '';
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tier: plan, ...(have ? { have } : {}), ...(PAGES.includes(page) ? { page } : {}) }),
    });
  } catch {
    throw new PaymentError('network');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  // Сервер не зміг підтвердити першу оплату: доплату не приймає.
  if (response.status === 409) throw new PaymentError('base');
  // Забагато рахунків за хвилину: сервер просить зачекати.
  if (response.status === 429) throw new PaymentError('limit');
  // Сайт відкрито не за власною адресою: оплата працює лише там.
  if (wrongHost(response, data)) throw new PaymentError('host');
  if (!response.ok) throw new PaymentError('server');
  // Відповіді сервера не віримо на слово: номер рахунку має бути таким, за яким потім можна спитати про оплату,
  // а адреса сторінки банку — звичайним рядком, що починається з https://.
  const sound = data && typeof data.invoiceId === 'string' && CODE.test(data.invoiceId)
    && typeof data.pageUrl === 'string' && /^https:\/\//.test(data.pageUrl);
  if (!sound) throw new PaymentError('answer');
  try {
    remember(storage, [{ invoiceId: data.invoiceId, tier: plan, pageUrl: data.pageUrl }, ...others.filter((item) => item.invoiceId !== data.invoiceId)]);
  } catch {
    throw new PaymentError('storage'); // без пам'яті про рахунок оплату не вдасться підтвердити після повернення
  }
  return { pageUrl: data.pageUrl };
}

// Перевіряє рахунки, які браузер запам'ятав перед переходом до банку: усі, бо людина могла почати кілька оплат.
// Рахунок забуваємо лише після ясної відповіді: оплачено, відмовлено або він уже нічого не додасть.
// Повертає { status: 'paid', tier } | { status: 'pending' } (банк обробляє оплату або не відповів)
// | { status: 'limit' } (забагато запитів за хвилину: спитати не вдалося) | { status: 'host' } (сайт відкрито
// не за власною адресою: там оплата не відповідає) | { status: 'unpaid', pageUrl } (рахунок чекає на гроші)
// | { status: 'failed' } | { status: 'none' }.
export async function confirmPayment({ fetch, storage, endpoint }) {
  const list = pendingPayments(storage);
  if (list.length === 0) return { status: 'none' };
  const left = [];
  const shut = [];
  let paid = null;
  let broken = false;
  let limited = false;
  let foreign = false;
  for (const item of list) {
    const answer = await askInvoice(item.invoiceId, { fetch, endpoint });
    const status = answer ? answer.status : 'pending';
    if (status === 'paid') {
      // Номер оплаченого рахунку лишається в браузері як код оплати.
      if (isTier(answer.tier)) paid = saveUnlock(storage, answer.tier, { code: item.invoiceId });
      else broken = true;
    } else if (closed(status)) {
      shut.push(item);
    } else {
      if (status === 'limit') limited = true;
      if (status === 'host') foreign = true;
      left.push({ ...item, unpaid: status === 'unpaid' });
    }
  }
  const owned = paid || loadUnlockInfo(storage).tier;
  // Чи додасть рахунок щось до вже оплаченого.
  const adds = (item) => !owned || RANK[tierOfPlan(item.tier)] > RANK[owned];
  // Чи це та покупка, яку сайт запропонував би зараз. Після оплати дешевшого варіанта нею є лише доплата від нього:
  // рахунок на повну ціну дорожчого варіанта змусив би заплатити за дешевший двічі.
  const offered = (item) => {
    if (!owned) return true;
    const plan = PLANS.find((one) => one.id === item.tier);
    return Boolean(plan) && plan.from === owned;
  };
  // Неоплачений рахунок за те, що в людини вже відкрито, більше не потрібен: заплативши за ним, вона нічого б не отримала.
  // Рахунок, до якого сайт уже не кличе, але який ще щось додасть, лишається в пам'яті: його могли оплатити
  // з відкритої вкладки банку, і тоді оплачене має відкритися.
  const kept = left.filter((item) => !(item.unpaid && !adds(item)));
  forget(storage, kept.map(({ invoiceId, tier, pageUrl }) => ({ invoiceId, tier, pageUrl })));
  if (paid) return { status: 'paid', tier: paid };
  if (foreign) return { status: 'host' };
  if (limited) return { status: 'limit' };
  if (kept.some((item) => !item.unpaid)) return { status: 'pending' };
  const waiting = kept.find((item) => offered(item));
  if (waiting) return { status: 'unpaid', pageUrl: waiting.pageUrl };
  // Про невдалу оплату кажемо лише за рахунком, за яким людина ще мала б платити.
  const failed = broken || shut.some((item) => adds(item) && offered(item));
  return failed ? { status: 'failed' } : { status: 'none' };
}

// Відкриває вже оплачену покупку за кодом оплати: в іншому браузері або після очищення даних.
// Повертає { status: 'paid', tier } (tier — рівень, що діє тепер), 'expired' (код застарий),
// 'failed' (такої оплати немає), 'refunded' (гроші повернуто), 'pending' (банк ще не підтвердив),
// 'limit' (забагато запитів за хвилину), 'host' (сайт відкрито не за власною адресою) або 'error' (не вдалося спитати).
export async function restoreByCode(code, { fetch, storage, endpoint }) {
  const invoiceId = typeof code === 'string' ? code.trim() : '';
  if (!CODE.test(invoiceId)) return { status: 'failed' };
  let data;
  try {
    const response = await fetch(`${endpoint}?invoiceId=${encodeURIComponent(invoiceId)}`);
    if (response.status === 429) return { status: 'limit' };
    data = await response.json();
    if (wrongHost(response, data)) return { status: 'host' };
    if (!response.ok) return { status: 'error' };
  } catch {
    return { status: 'error' };
  }
  const status = data && data.status;
  if (status === 'paid') {
    if (!isTier(data.tier)) return { status: 'failed' };
    return { status: 'paid', tier: saveUnlock(storage, data.tier, { code: invoiceId }) };
  }
  // За рахунком, якого не оплатили, оплати немає: для людини це те саме, що невідомий код.
  if (status === 'unpaid') return { status: 'failed' };
  return ['expired', 'failed', 'pending', 'refunded'].includes(status) ? { status } : { status: 'error' };
}

export function cancelPayment(storage) {
  forget(storage);
}

// Постійне платіжне посилання для покупки plan (номер із PLANS).
export function payLink(plan, config) {
  const links = (config.pay && config.pay.links) || {};
  return isPlan(plan) && typeof links[plan] === 'string' ? links[plan] : '';
}

// Ключ доступу з адреси сторінки. Спершу дивимося після знака #: ця частина адреси не йде на сервер
// і не лишається в його журналах. Ключ після знака питання теж приймаємо: платіжна сторінка
// могла не зберегти частину після #.
export function keyInAddress({ search = '', hash = '' } = {}) {
  const fromHash = new URLSearchParams(String(hash).replace(/^#/, '')).get('k');
  return fromHash || new URLSearchParams(search).get('k') || '';
}

export async function unlockFromAddress(address, keyHashes, storage, subtle) {
  const tier = await matchKey(keyInAddress(address), keyHashes, subtle);
  return tier ? saveUnlock(storage, tier) : null;
}
