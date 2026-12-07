import test from 'node:test';
import assert from 'node:assert/strict';
import { makeKey } from '../tools/make-key.mjs';
import { matchKey, keyDigest } from '../src/js/access.js';

test('an own access key is turned into the digest that goes into the settings', async () => {
  const made = makeKey('  moy-dlinnyi-kluch-2026 ');
  assert.equal(made.key, 'moy-dlinnyi-kluch-2026');
  assert.equal(made.hash, await keyDigest('moy-dlinnyi-kluch-2026'));
  assert.match(made.hash, /^[0-9a-f]{64}$/);
  // Відбиток той самий, як би ключ не набрали: малими чи великими літерами, з дефісами чи без.
  assert.equal(makeKey('MOY DLINNYI KLUCH 2026').hash, made.hash);
  assert.equal(await matchKey('Moy-Dlinnyi-Kluch-2026', { letter: [], package: [made.hash], extended: [] }), 'package');
});

test('a short own key is refused: it would be guessed', () => {
  assert.throws(() => makeKey('abc'), /не короче 12/);
  assert.throws(() => makeKey('a-b-c-d-e-f-g-h'), /не короче 12/);
  assert.throws(() => makeKey('12345678901'), /не короче 12/);
  assert.doesNotThrow(() => makeKey('klu4-2026-abcd'));
});

// Відбитки ключів лежать у файлах сайту, тож слабкий ключ можна підібрати перебором, не питаючи сайт.
test('an own key made of repeats or of digits alone is refused: it would be guessed', () => {
  for (const weak of ['aaaaaaaaaaaa', '111111111111', 'abababababab', 'aaaa-bbbb-cccc-dddd', 'AaAaAaAaAaAaAa']) {
    assert.throws(() => makeKey(weak), /не меньше 8 разных знаков/, weak);
  }
  for (const weak of ['123456789012', '380501234567', '1234 5678 9012 3456']) {
    assert.throws(() => makeKey(weak), /из одних цифр/, weak);
  }
  assert.doesNotThrow(() => makeKey('moy-dlinnyi-kluch-2026'));
  assert.doesNotThrow(() => makeKey('paket-kluch-7Q2fA9'));
});

test('a generated key is long, easy to retype and opens the tier it is registered for', async () => {
  const first = makeKey();
  const second = makeKey();
  // Чотири групи по п'ять знаків без схожих між собою літер і цифр (немає 0, O, 1, I).
  assert.match(first.key, /^[2-9A-HJ-NP-Z]{5}(-[2-9A-HJ-NP-Z]{5}){3}$/);
  assert.notEqual(first.key, second.key);
  assert.match(first.hash, /^[0-9a-f]{64}$/);
  assert.equal(await matchKey(first.key, { letter: [], package: [first.hash], extended: [] }), 'package');
  assert.equal(await matchKey(first.key.toLowerCase().replaceAll('-', ''), { letter: [first.hash], package: [], extended: [] }), 'letter');
  assert.equal(await matchKey(second.key, { letter: [], package: [first.hash], extended: [] }), null);
  // Знаки розподілено рівномірно: у тисячі ключів трапляється кожен знак алфавіту.
  const seen = new Set();
  for (let index = 0; index < 1000; index += 1) for (const sign of makeKey().key) seen.add(sign);
  assert.equal(seen.size, 33);
});
