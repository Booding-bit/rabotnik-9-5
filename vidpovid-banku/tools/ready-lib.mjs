// Готовность к запуску: что осталось сделать владельцу сайта перед публикацией и перед приёмом оплаты.
// Сборка проверяет только то, без чего сайт сломается. Этот список шире: он напоминает и о том,
// что сайт формально соберётся, но публиковать его ещё рано (например, без контактов).

import crypto from 'node:crypto';
import { contactItems, isEmail } from '../src/js/contact.js';
import { TIERS } from '../src/js/plans.js';
import { normalizeKey } from '../src/js/access.js';

// Ключи из примеров и тестов: в настройках живого сайта их отпечатков быть не должно.
const TEST_KEYS = ['lyst-kluch-3Hd8Wq', 'paket-kluch-7Q2fA9', 'rozshyrenyi-kluch-X41mB8', 'abc', 'мой-ключ', 'КЛЮЧ', 'key', 'test', 'demo', '12345678', ''];
// Отпечаток считается от ключа в нормальном виде (заглавные буквы, без пробелов и дефисов);
// отпечатки, посчитанные по-старому, от ключа как есть, ловим тоже.
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const TEST_HASHES = new Set(TEST_KEYS.flatMap((key) => [sha256(key), sha256(normalizeKey(key))]));

function filled(value) {
  return typeof value === 'string' && value.trim() !== '';
}

// Каждый пункт: stage — когда он нужен (publish: перед публикацией, paid: перед приёмом оплаты),
// level — need (без этого нельзя) или advice (совет), ok — выполнен ли, text — что сказать владельцу.
export function readiness(config) {
  const items = [];
  const add = (stage, level, id, ok, done, todo) => items.push({ stage, level, id, ok, text: ok ? done : todo });

  const contact = config.contact || {};
  const ways = contactItems(contact);
  add('publish', 'need', 'contact', ways.length > 0,
    `Контакты на сайте: ${ways.map((way) => way.text).join(', ')}.`,
    'Контактов нет: впишите contact.email и (или) contact.telegram в src/js/config.js и пересоберите сайт. Без них посетитель не сможет написать, а план рекламы считает обращения.');
  add('publish', 'advice', 'domain', filled(config.domain),
    `Домен: ${config.domain}.`,
    'Домен не указан: сайт будет работать на бесплатном адресе вида название.pages.dev, без sitemap.xml и канонических ссылок. Домен можно добавить позже.');
  add('publish', 'advice', 'analytics', config.analytics === 'cloudflare',
    'Счётчик: сайт разрешает Cloudflare Web Analytics. Включите его в панели Cloudflare (проект, раздел Metrics).',
    'Счётчик выключен (analytics: none): посещения не считаются, а пороги из плана рекламы проверять будет нечем.');

  const seller = config.seller || {};
  const missing = [['name', 'имя'], ['taxId', 'РНОКПП'], ['address', 'адрес регистрации']].filter(([key]) => !filled(seller[key])).map(([, label]) => label);
  add('paid', 'need', 'seller', missing.length === 0,
    `Продавец: ${seller.name}, РНОКПП ${seller.taxId}.`,
    `Продавец (ваш ФОП) не указан полностью, не хватает: ${missing.join(', ')}. Оферта и политика конфиденциальности пока показаны как черновик.`);
  add('paid', 'need', 'email', isEmail(typeof contact.email === 'string' ? contact.email.trim() : ''),
    'Почта для обращений покупателей указана.',
    'Нет почты для обращений (contact.email): покупателю некуда писать, если оплата прошла, а доступ не открылся.');

  const provider = config.pay && config.pay.provider;
  add('paid', 'advice', 'provider', provider === 'mono',
    'Оплата идёт через эквайринг monobank: счёт создаёт функция сервера, доступ открывается после проверки оплаты.',
    'Оплата по постоянным ссылкам (pay.provider: link): ключ доступа один на всех покупателей и многоразовый, его можно переслать другому. Надёжнее pay.provider: mono.');
  if (provider === 'mono') {
    // Функция оплаты отвечает только на своём домене, если он указан: адрес pages.dev остаётся доступным
    // и после подключения домена, а правило ограничения частоты Cloudflare создаётся для своего домена.
    add('paid', 'advice', 'pay_domain', filled(config.domain),
      `Оплата отвечает только на адресе ${config.domain} (с www и без). На адресе вида название.pages.dev функция в оплате откажет, поэтому подключите домен к проекту Cloudflare до включения оплаты и добавьте правило ограничения частоты для /api/pay.`,
      'Своего домена нет: оплата работает на адресе вида название.pages.dev, и счета там сдерживает только сама функция. Правило ограничения частоты Cloudflare создаётся для своего домена, поэтому перед приёмом оплаты лучше купить домен и вписать его в domain.');
    add('paid', 'advice', 'token', false, '',
      'Токен эквайринга хранится не в коде, а в настройках проекта Cloudflare (секрет MONO_TOKEN). Перед запуском проверьте его тестовым платежом.');
  }
  if (provider === 'link') {
    const hashes = config.keyHashes || {};
    const bad = TIERS.filter((tier) => !Array.isArray(hashes[tier]) || hashes[tier].length === 0 || hashes[tier].some((hash) => TEST_HASHES.has(String(hash).toLowerCase())));
    add('paid', 'need', 'keys', bad.length === 0,
      'Ключи доступа: у каждого варианта свой отпечаток, тестовых ключей нет.',
      `Ключи доступа: нет отпечатка или стоит отпечаток тестового ключа у вариантов: ${bad.join(', ')}. Создайте свои ключи командой node tools/make-key.mjs.`);
  }
  add('paid', 'need', 'mode', config.mode === 'paid',
    'Режим paid: документы открываются после оплаты.',
    `Режим ${config.mode}: оплата не принимается. Когда всё выше готово, поставьте mode: 'paid' и пересоберите сайт.`);
  return items;
}

// Мешает ли что-то публикации в выбранном режиме. Пока оплата выключена, пункты про оплату не мешают.
export function blocksLaunch(config) {
  return readiness(config).some((item) => item.level === 'need' && !item.ok && (item.stage === 'publish' || config.mode === 'paid'));
}

function line(item) {
  const mark = item.ok ? '✓' : item.level === 'need' ? '✗' : '•';
  return `  ${mark} ${item.text}`;
}

export function readinessReport(config) {
  const items = readiness(config);
  const part = (stage) => items.filter((item) => item.stage === stage).map(line).join('\n');
  const verdict = blocksLaunch(config)
    ? 'Публиковать рано: исправьте пункты со знаком ✗.'
    : config.mode === 'paid'
      ? 'Публиковать можно: сайт готов принимать оплату.'
      : 'Публиковать можно. Оплата выключена: пункты «перед приёмом оплаты» понадобятся позже.';
  return `Готовность сайта «${config.brand}», режим ${config.mode}\n\nПеред публикацией:\n${part('publish')}\n\nПеред приёмом оплаты:\n${part('paid')}\n\n${verdict}\n(✓ готово, ✗ нужно сделать, • совет)`;
}
