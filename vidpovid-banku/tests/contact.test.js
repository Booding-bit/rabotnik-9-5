import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telegramUrl, isEmail, contactItems, contactHtml } from '../src/js/contact.js';
import { validateConfig } from '../src/js/access.js';
import { CONFIG } from '../src/js/config.js';

test('a Telegram name from the settings becomes a link', () => {
  assert.equal(telegramUrl('vidpovid_banku'), 'https://t.me/vidpovid_banku');
  assert.equal(telegramUrl('@vidpovid_banku'), 'https://t.me/vidpovid_banku');
  assert.equal(telegramUrl(' https://t.me/vidpovid_banku '), 'https://t.me/vidpovid_banku');
});

test('anything that is not a Telegram name gives no link', () => {
  assert.equal(telegramUrl(''), '');
  assert.equal(telegramUrl(undefined), '');
  assert.equal(telegramUrl('ab'), '');
  assert.equal(telegramUrl('два слова'), '');
  assert.equal(telegramUrl('javascript:alert(1)'), '');
  assert.equal(telegramUrl('https://example.com/vidpovid_banku'), '');
});

test('an address of electronic mail is recognised by its shape', () => {
  assert.equal(isEmail('hello@example.com'), true);
  assert.equal(isEmail('hello@example'), false);
  assert.equal(isEmail('hello example@x.com'), false);
  assert.equal(isEmail(''), false);
});

test('the build refuses contacts that cannot become links', () => {
  assert.deepEqual(validateConfig({ ...CONFIG, contact: { email: 'hello@example.com', telegram: '@vidpovid_banku' } }), []);
  assert.deepEqual(validateConfig({ ...CONFIG, contact: { email: 'hello', telegram: '' } }), ['contact.email: это не похоже на адрес почты']);
  assert.deepEqual(validateConfig({ ...CONFIG, contact: { email: '', telegram: 'моя группа' } }), ['contact.telegram: укажите имя в Telegram без пробелов, например vidpovid_banku']);
});

test('contacts from the settings become items a page can show, with a text a person can copy', () => {
  assert.deepEqual(contactItems({ email: 'hello@example.com', telegram: '@vidpovid_banku' }), [
    { kind: 'email', href: 'mailto:hello@example.com', text: 'hello@example.com' },
    { kind: 'telegram', href: 'https://t.me/vidpovid_banku', text: 'Telegram: @vidpovid_banku' },
  ]);
  assert.deepEqual(contactItems({ email: ' hello@example.com ', telegram: 'https://t.me/vidpovid_banku' }).map((item) => item.text), ['hello@example.com', 'Telegram: @vidpovid_banku']);
  assert.deepEqual(contactItems({ email: '', telegram: '' }), []);
  assert.deepEqual(contactItems(undefined), []);
  // Те, що не може стати посиланням, на сторінку не потрапляє.
  assert.deepEqual(contactItems({ email: 'oops', telegram: 'моя група' }), []);
});

test('contacts are written as links for a sentence, and what the owner typed is escaped', () => {
  assert.equal(
    contactHtml({ email: 'hello@example.com', telegram: 'vidpovid_banku' }),
    '<a href="mailto:hello@example.com">hello@example.com</a> або <a href="https://t.me/vidpovid_banku" rel="noopener noreferrer" target="_blank">Telegram: @vidpovid_banku</a>',
  );
  assert.equal(contactHtml({ email: 'hello@example.com', telegram: '' }), '<a href="mailto:hello@example.com">hello@example.com</a>');
  assert.equal(contactHtml({ email: '', telegram: '' }), '');
  assert.equal(contactHtml({ email: 'a"<b>@example.com', telegram: '' }), '<a href="mailto:a&quot;&lt;b&gt;@example.com">a&quot;&lt;b&gt;@example.com</a>');
});
