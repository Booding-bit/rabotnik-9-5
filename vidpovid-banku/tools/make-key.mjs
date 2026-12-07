// Ключ доступа к платной части для provider 'link' (и для ручных продаж или подарков).
//   node tools/make-key.mjs                  создаёт новый случайный ключ
//   node tools/make-key.mjs мой-длинный-ключ  считает отпечаток для своего ключа (не короче 12 знаков,
//                                            не меньше 8 разных, не из одних цифр)
// В настройки (src/js/config.js, keyHashes) пишется только отпечаток. Сам ключ храните у себя:
// он ставится в адрес возврата после оплаты, например https://ваш-домен/paket/#k=КЛЮЧ
//
// Ключ сравнивается без учёта регистра, пробелов и дефисов: покупатель может набрать его как угодно.

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeKey } from '../src/js/access.js';

// 32 знака без похожих друг на друга: нет 0 и O, 1 и I.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MIN_OWN_LENGTH = 12;
const MIN_OWN_SIGNS = 8;
const RANDOM_ADVICE = 'Запустите команду без ключа, и она создаст случайный.';

// Четыре группы по пять знаков: 100 случайных бит, ключ легко продиктовать и набрать с телефона.
function randomKey() {
  const signs = Array.from(crypto.randomBytes(20), (byte) => ALPHABET[byte % ALPHABET.length]);
  return [0, 5, 10, 15].map((start) => signs.slice(start, start + 5).join('')).join('-');
}

export function makeKey(secret) {
  const own = typeof secret === 'string' ? secret.trim() : '';
  const signs = normalizeKey(own);
  if (own && signs.length < MIN_OWN_LENGTH) {
    throw new Error(`Свой ключ должен быть не короче ${MIN_OWN_LENGTH} знаков, не считая пробелов и дефисов: короткий ключ легко подобрать. ${RANDOM_ADVICE}`);
  }
  // Отпечатки ключей лежат в файлах сайта, поэтому слабый ключ подбирается перебором без единого запроса к сайту.
  if (own && new Set(signs).size < MIN_OWN_SIGNS) {
    throw new Error(`В своём ключе должно быть не меньше ${MIN_OWN_SIGNS} разных знаков: ключ из повторов легко подобрать. ${RANDOM_ADVICE}`);
  }
  if (own && /^\d+$/.test(signs)) {
    throw new Error(`Ключ из одних цифр легко подобрать: добавьте буквы. ${RANDOM_ADVICE}`);
  }
  const key = own || randomKey();
  return { key, hash: crypto.createHash('sha256').update(normalizeKey(key)).digest('hex') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { key, hash } = makeKey(process.argv[2]);
    console.log(`Ключ (храните у себя, в код не пишите): ${key}`);
    console.log(`Отпечаток для keyHashes в src/js/config.js: ${hash}`);
    console.log(`Адрес возврата после оплаты: https://ваш-домен/paket/#k=${key}`);
    console.log('Если платёжный сервис не сохраняет часть адреса после знака #, поставьте ключ так: https://ваш-домен/paket/?k=' + key);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
