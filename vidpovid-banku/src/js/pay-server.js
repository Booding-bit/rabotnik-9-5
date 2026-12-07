// Серверна частина оплати через API еквайрингу monobank (plata by mono).
// Працює як функція Cloudflare Pages (файл _worker.js, який складає збирання). Сума береться лише
// з налаштувань сайту, а токен банку лежить у секреті MONO_TOKEN і в браузер не потрапляє.
//
// POST /api/pay  {tier, have?}   → створює рахунок, повертає {invoiceId, pageUrl}; tier: номер покупки з PLANS,
//                                   наприклад letter, package, extended або доплата letter-package.
//                                   Для доплати потрібен have: номер оплаченого рахунку за дешевший варіант.
// GET  /api/pay?invoiceId=...    → перевіряє рахунок, повертає {status: paid|unpaid|pending|refunded|failed|expired, tier?}
//                                   unpaid: рахунок створено, грошей банк ще не отримав; pending: банк обробляє оплату.
//
// Функція нічого не зберігає. Що саме оплачено, вона дізнається з номера замовлення (reference),
// який сама дала рахункові під час створення: банк повертає його разом зі статусом.
import { PLANS, planPrice, CODE_DAYS } from './plans.js';

export const MONO_API = 'https://api.monobank.ua';

const UAH = 980;
const DAY = 24 * 60 * 60 * 1000;
const TIER_NAMES = { letter: 'лист-пояснення', package: 'пакет відповіді', extended: 'розширений пакет' };
const WAITING = ['processing', 'hold'];
const INVOICE_ID = /^[A-Za-z0-9_-]{2,64}$/;
const REFERENCE_TAIL = /^[a-z0-9]{8,}$/;
const MAX_BODY = 1024;

// Призначення платежу: назва рівня або доплата за рівень, до якого людина доплачує.
function planName(plan) {
  return plan.from ? `доплата за ${TIER_NAMES[plan.tier]}` : TIER_NAMES[plan.tier];
}

// Файл _headers на відповіді функцій не діє, тому заголовки захисту функція ставить сама.
function reply(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...headers,
    },
  });
}

// Запобіжник від потоку запитів на рахунки: лічильник у пам'яті функції. Він не спільний для всіх серверів
// Cloudflare і зникає разом із функцією, тож зупиняє простий цикл з однієї адреси, але повної межі не дає:
// її ставить правило обмеження частоти в Cloudflare на власному домені (про це сказано в README).
// Загальна межа стримує потік рахунків у кабінеті банку з багатьох адрес одразу. Вона навмисно висока:
// за низької межі десятка адрес вистачало, щоб хвилину ніхто не міг заплатити.
const MINUTE = 60 * 1000;
const PER_ADDRESS = 6;
const PER_MINUTE = 300;
const MAX_ADDRESSES = 2000;

// Перевірок рахунку людина робить більше, ніж рахунків: після повернення з банку сторінка питає про кожен
// із запам'ятаних рахунків. Але кожна перевірка йде в банк із токеном торговця, тож і в них є межа.
export const LOOKUP_LIMITS = { perAddress: 60, total: 600 };

const HEX_GROUP = /^[0-9a-f]{1,4}$/;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

// Вісім груп адреси IPv6 числами або null, якщо текст такою адресою не є.
function ipv6Groups(text) {
  let value = text;
  // Хвіст у вигляді адреси IPv4 (::ffff:203.0.113.9) дає дві останні групи.
  const cut = value.lastIndexOf(':') + 1;
  const quad = IPV4.exec(value.slice(cut));
  if (quad) {
    const bytes = quad.slice(1).map(Number);
    if (bytes.some((byte) => byte > 255)) return null;
    value = `${value.slice(0, cut)}${(bytes[0] * 256 + bytes[1]).toString(16)}:${(bytes[2] * 256 + bytes[3]).toString(16)}`;
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  // Без «::» груп має бути рівно вісім; «::» заступає щонайменше одну.
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  return groups.every((group) => HEX_GROUP.test(group)) ? groups.map((group) => parseInt(group, 16)) : null;
}

// За чим ведеться лік запитів відвідувача. Адреси IPv6 рахуємо за мережею /64 (перші чотири групи): її зазвичай
// має один абонент, а адрес у ній скільки завгодно, тож лік за адресою нічого б не стримував. Адресу IPv4, записану
// всередині IPv6, рахуємо як ту саму адресу IPv4. Те, що адресою не є, рахуємо за власним текстом.
export function addressKey(address) {
  const text = String(address || '').trim().toLowerCase();
  if (!text.includes(':')) return text;
  const groups = ipv6Groups(text);
  if (!groups) return text;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return `${Math.floor(groups[6] / 256)}.${groups[6] % 256}.${Math.floor(groups[7] / 256)}.${groups[7] % 256}`;
  }
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(':')}::/64`;
}

export function createLimiter({ perAddress = PER_ADDRESS, total = PER_MINUTE } = {}) {
  const byAddress = new Map();
  let all = [];
  return {
    // Чи можна пропустити ще один запит від цієї адреси. Дозволений запит одразу йде в лік.
    allow(from, now) {
      const fresh = (times) => times.filter((time) => now - time < MINUTE);
      all = fresh(all);
      // Cloudflare називає адресу відвідувача завжди. Без неї (локальний стенд) рахувати по адресах нема чого.
      const address = addressKey(from);
      const own = address ? fresh(byAddress.get(address) || []) : [];
      if (all.length >= total || own.length >= perAddress) return false;
      all.push(now);
      if (!address) return true;
      own.push(now);
      byAddress.set(address, own);
      if (byAddress.size > MAX_ADDRESSES) {
        for (const [key, times] of byAddress) {
          if (fresh(times).length === 0) byAddress.delete(key);
        }
      }
      return true;
    },
  };
}

const LIMITER = createLimiter();
const LOOKUPS = createLimiter(LOOKUP_LIMITS);

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 12);
}

function configured(env, config) {
  return config.mode === 'paid' && config.pay.provider === 'mono' && typeof env.MONO_TOKEN === 'string' && env.MONO_TOKEN !== '';
}

async function askBank(fetch, env, path, init = {}) {
  // Іншу адресу банку функція бере лише в репетиції, увімкненій окремим прапорцем: сама змінна MONO_API,
  // забута в налаштуваннях, нічого не міняє.
  const base = env.MONO_REHEARSAL === '1' && env.MONO_API ? env.MONO_API : MONO_API;
  try {
    const response = await fetch(`${base}${path}`, {
      method: init.method || 'GET',
      headers: { 'X-Token': env.MONO_TOKEN, 'content-type': 'application/json' },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

// Покупка, для якої цей сайт створив рахунок: її номер стоїть у номері замовлення «vb-<покупка>-<випадкова частина>».
// Рахунок, який торговець створив деінде (інший сайт, кабінет банку), такого номера не має й нічого не відкриває.
function planOfReference(reference) {
  if (typeof reference !== 'string') return null;
  return PLANS.find((plan) => {
    const head = `vb-${plan.id}-`;
    return reference.startsWith(head) && REFERENCE_TAIL.test(reference.slice(head.length));
  }) || null;
}

// Сума з відповіді банку: число або рядок із числом. Чого немає або що не читається, те не сума.
function amountOf(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

// Що каже банк про рахунок: { state: 'paid', plan, at } або { state } зі станом
// unpaid (рахунок створено, грошей ще немає), pending (банк обробляє оплату), refunded (гроші повернуто),
// failed (оплата не пройшла або рахунок не наш), unknown (банк тимчасово не відповів, про рахунок нічого не відомо).
async function lookInvoice(invoiceId, context) {
  const { env, fetch } = context;
  const bank = await askBank(fetch, env, `/api/merchant/invoice/status?invoiceId=${encodeURIComponent(invoiceId)}`);
  // Рахунку немає або запит хибний: чекати нічого. Інші збої тимчасові.
  if (!bank.ok) return { state: bank.status === 404 || bank.status === 400 ? 'failed' : 'unknown' };
  const data = bank.data || {};
  if (data.status === 'created') return { state: 'unpaid' };
  if (WAITING.includes(data.status)) return { state: 'pending' };
  if (data.status === 'reversed') return { state: 'refunded' };
  if (data.status !== 'success' || Number(data.ccy) !== UAH) return { state: 'failed' };
  // Гроші повернули повністю або частково: підсумкова сума менша за оплачену.
  const final = amountOf(data.finalAmount);
  const amount = amountOf(data.amount);
  if (final !== null && amount !== null && final < amount) return { state: 'refunded' };
  const plan = planOfReference(data.reference);
  if (!plan) return { state: 'failed' };
  const at = Date.parse(data.modifiedDate) || Date.parse(data.createdDate) || null;
  return { state: 'paid', plan, at };
}

// Доплату приймаємо лише від того, хто справді оплатив дешевший варіант: браузер називає номер
// того рахунку, а функція перевіряє його в банку. Повертає null, якщо все гаразд, або готову відмову.
async function refuseUpgrade(plan, have, context) {
  if (have === undefined || have === '') return reply({ error: 'need_base' }, 409);
  const base = await lookInvoice(have, context);
  if (base.state === 'unknown') return reply({ error: 'bank_error' }, 502);
  if (base.state !== 'paid' || base.plan.tier !== plan.from) return reply({ error: 'need_base' }, 409);
  return null;
}

// Тіло запиту в байтах не більше за MAX_BODY. Читаємо частинами: велике тіло функція в пам'ять не бере.
// Повертає текст або null, якщо тіло переросло межу.
async function readBody(request) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// Сторінки, на які банк може повернути людину після оплати: звичайна сторінка пакета й сторінка «лише лист».
const RETURN_DEFAULT = '/paket/';
const RETURN_PAGES = { lyst: '/paket/lyst/' };

async function createInvoice(request, url, context) {
  const { env, config, fetch } = context;
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return reply({ error: 'forbidden' }, 403);
  // Браузер сам позначає, звідки запит. Рахунок створює лише сторінка цього самого сайту.
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return reply({ error: 'forbidden' }, 403);

  // Запит на рахунок — це кілька десятків знаків. Назване великим тіло навіть не читаємо,
  // а решту читаємо частинами й кидаємо, щойно воно переросло межу.
  if (Number(request.headers.get('content-length')) > MAX_BODY) return reply({ error: 'too_large' }, 413);
  let body;
  try {
    const text = await readBody(request);
    if (text === null) return reply({ error: 'too_large' }, 413);
    body = JSON.parse(text);
  } catch {
    return reply({ error: 'bad_request' }, 400);
  }
  const id = body && body.tier;
  const plan = typeof id === 'string' ? PLANS.find((item) => item.id === id) : null;
  if (!plan) return reply({ error: 'bad_request' }, 400);
  const have = plan.from ? body.have : undefined;
  if (have !== undefined && have !== '' && (typeof have !== 'string' || !INVOICE_ID.test(have))) return reply({ error: 'bad_request' }, 400);
  if (!configured(env, config)) return reply({ error: 'not_configured' }, 503);

  // До банку йде лише те, що вклалося в межу частоти: для однієї адреси й для всіх разом.
  const now = typeof context.now === 'number' ? context.now : Date.now();
  const address = request.headers.get('cf-connecting-ip') || '';
  if (!(context.limiter || LIMITER).allow(address, now)) return reply({ error: 'too_many' }, 429, { 'retry-after': '60' });

  if (plan.from) {
    const refusal = await refuseUpgrade(plan, have, context);
    if (refusal) return refusal;
  }

  const amount = planPrice(config.prices, plan) * 100;
  const name = `Сервіс «${config.brand}»: ${planName(plan)}`;
  // Банк повертає людину на сторінку, з якої вона пішла платити. Браузер називає лише її коротку назву,
  // а саму адресу складає ця функція з відомих їй сторінок сайту: стороння адреса в запиті нічого не змінює.
  const back = typeof body.page === 'string' && Object.hasOwn(RETURN_PAGES, body.page) ? RETURN_PAGES[body.page] : RETURN_DEFAULT;
  const bank = await askBank(fetch, env, '/api/merchant/invoice/create', {
    method: 'POST',
    body: {
      amount,
      ccy: UAH,
      merchantPaymInfo: {
        reference: `vb-${plan.id}-${randomId()}`,
        destination: name,
        // Один рядок кошика: із нього банк складає фіскальний чек, коли до еквайрингу підключено ПРРО.
        basketOrder: [{ name, qty: 1, sum: amount, total: amount, unit: 'послуга', code: plan.id }],
      },
      redirectUrl: `${url.origin}${back}`,
      validity: 3600,
    },
  });
  const data = bank.data || {};
  // Номер рахунку стане кодом оплати, тож він має бути таким, який ця функція потім прийме на перевірку.
  const sound = typeof data.invoiceId === 'string' && INVOICE_ID.test(data.invoiceId)
    && typeof data.pageUrl === 'string' && /^https:\/\//.test(data.pageUrl);
  if (!bank.ok || !sound) {
    return reply({ error: 'bank_error' }, 502);
  }
  return reply({ invoiceId: data.invoiceId, pageUrl: data.pageUrl });
}

async function invoiceStatus(request, url, context) {
  const { env, config } = context;
  const invoiceId = url.searchParams.get('invoiceId') || '';
  if (!INVOICE_ID.test(invoiceId)) return reply({ error: 'bad_request' }, 400);
  if (!configured(env, config)) return reply({ error: 'not_configured' }, 503);

  // Кожна перевірка йде в банк із токеном торговця: потік перевірок з однієї адреси до банку не пускаємо.
  const now = typeof context.now === 'number' ? context.now : Date.now();
  const address = request.headers.get('cf-connecting-ip') || '';
  if (!(context.lookups || LOOKUPS).allow(address, now)) return reply({ error: 'too_many' }, 429, { 'retry-after': '60' });

  const invoice = await lookInvoice(invoiceId, context);
  if (invoice.state === 'unknown' || invoice.state === 'pending') return reply({ status: 'pending' });
  if (invoice.state === 'unpaid' || invoice.state === 'refunded') return reply({ status: invoice.state });
  if (invoice.state !== 'paid') return reply({ status: 'failed' });
  // Номер рахунку працює як код оплати обмежений час: давній код, що потрапив до чужих рук, уже нічого не відкриє.
  if (invoice.at !== null && now - invoice.at > CODE_DAYS * DAY) return reply({ status: 'expired' });
  return reply({ status: 'paid', tier: invoice.plan.tier });
}

// Чи це власна адреса сайту: домен із налаштувань, з www чи без. Адреса вигляду назва.pages.dev лишається
// доступною й після підключення домену, а правило Cloudflare про частоту запитів створюють для власної зони:
// якби оплата відповідала й там, це правило можна було б обійти. Поки домену в налаштуваннях немає, власною
// є будь-яка адреса, за якою сайт відкрито. Адреси свого комп'ютера лишаються для репетиції оплати.
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const bare = (host) => String(host || '').toLowerCase().replace(/^www\./, '');

export function ownHost(hostname, domain) {
  const own = bare(domain);
  if (own === '') return true;
  const host = String(hostname || '').toLowerCase();
  return bare(host) === own || LOCAL_HOSTS.includes(host);
}

export async function handlePay(request, context) {
  const url = new URL(request.url);
  if (!ownHost(url.hostname, context.config.domain)) return reply({ error: 'wrong_host' }, 403);
  if (request.method === 'POST') return createInvoice(request, url, context);
  if (request.method === 'GET') return invoiceStatus(request, url, context);
  return reply({ error: 'method' }, 405);
}
