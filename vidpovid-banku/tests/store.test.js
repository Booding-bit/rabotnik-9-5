import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickStorage, loadCase, saveCase, saveAside, loadAside, clearAside, ASIDE_KEY, STORAGE_KEY } from '../src/js/store.js';
import { emptyCase } from '../src/js/case.js';

function working() {
  const data = new Map();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

const refusing = {
  getItem() { throw new Error('denied'); },
  setItem() { throw new Error('denied'); },
  removeItem() { throw new Error('denied'); },
};

test('the lasting storage of the browser is preferred and the probe leaves no trace', () => {
  const local = working();
  const picked = pickStorage({ localStorage: local, sessionStorage: working() });
  assert.equal(picked.kind, 'local');
  assert.equal(picked.storage, local);
  assert.equal(local.data.size, 0);
});

test('when the lasting storage refuses, the storage of the tab is used', () => {
  const session = working();
  const picked = pickStorage({ localStorage: refusing, sessionStorage: session });
  assert.equal(picked.kind, 'session');
  assert.equal(picked.storage, session);
});

test('a browser that throws on the very access to its storages still gets a working memory', () => {
  const win = {
    get localStorage() { throw new Error('SecurityError'); },
    get sessionStorage() { throw new Error('SecurityError'); },
  };
  const picked = pickStorage(win);
  assert.equal(picked.kind, 'memory');
  const c = emptyCase();
  c.profile.name = 'Коваленко Олена Петрівна';
  assert.equal(saveCase(picked.storage, c), true);
  assert.equal(loadCase(picked.storage).profile.name, 'Коваленко Олена Петрівна');
  picked.storage.removeItem('vb.case.v1');
  assert.deepEqual(loadCase(picked.storage), emptyCase());
});

test('a missing window or missing storages also end in memory', () => {
  assert.equal(pickStorage(undefined).kind, 'memory');
  assert.equal(pickStorage({}).kind, 'memory');
  assert.equal(pickStorage({ localStorage: null, sessionStorage: refusing }).kind, 'memory');
});

// Знахідка повторної перевірки: «Подивитися на прикладі» затирала заповнену справу.
// Тепер справу людини сервіс відкладає в окрему комірку сховища й повертає, коли приклад закрито.
test('a case set aside for the example is kept apart from the current one and comes back whole', () => {
  const storage = working();
  const own = emptyCase();
  own.profile.name = 'Шевчук Ірина Олегівна';
  own.request.text = 'Просимо надати документи.';
  assert.equal(loadAside(storage), null);
  assert.equal(saveAside(storage, own), true);
  assert.deepEqual([...storage.data.keys()], [ASIDE_KEY]);
  assert.notEqual(ASIDE_KEY, STORAGE_KEY);
  assert.deepEqual(loadAside(storage), own);
  clearAside(storage);
  assert.equal(loadAside(storage), null);
  assert.equal(storage.data.size, 0);
});

test('a storage that refuses or returns rubbish never pretends that the case was set aside', () => {
  assert.equal(saveAside(refusing, emptyCase()), false);
  assert.equal(loadAside(refusing), null);
  clearAside(refusing);
  // Браузер «прийняв» запис, але нічого не зберіг: копії немає, тож і казати, що вона є, не можна.
  const silent = { getItem: () => null, setItem() {}, removeItem() {} };
  assert.equal(saveAside(silent, emptyCase()), false);
  const broken = working();
  broken.setItem(ASIDE_KEY, '{not json');
  assert.equal(loadAside(broken), null);
  broken.setItem(ASIDE_KEY, JSON.stringify({ v: 999 }));
  assert.equal(loadAside(broken), null);
});
