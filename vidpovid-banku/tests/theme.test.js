// Кольори тем. Темна тема записана у стилях двічі: для темної теми системи
// і для теми, яку людина обрала у вікні перегляду. Обидва записи мають збігатися.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/css/app.css', import.meta.url), 'utf8');

function block(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `the stylesheet has no block ${selector}`);
  const open = start + selector.length + 1;
  return css.slice(open + 1, css.indexOf('}', open));
}

function declarations(text) {
  const result = {};
  for (const match of text.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) result[match[1]] = match[2].trim();
  return result;
}

const light = declarations(block('\n:root'));
const systemDark = declarations(block(':root:not([data-theme="light"])'));
const chosenDark = declarations(block(':root[data-theme="dark"]'));
const isColour = (value) => /^#[0-9a-f]{6}$/.test(value);

test('the light theme defines its colours as six-digit values', () => {
  const colours = Object.keys(light).filter((name) => isColour(light[name]));
  assert.deepEqual(colours, [
    '--bg', '--surface', '--surface-2', '--ink', '--muted', '--line', '--line-strong',
    '--accent', '--accent-hover', '--accent-ink', '--accent-soft',
    '--ok', '--ok-soft', '--warn', '--warn-soft', '--danger', '--danger-soft',
    '--paper', '--paper-ink', '--paper-line',
    // Глибока смуга (перший екран головної, заклик унизу сторінки) і латунь для тонких позначок.
    '--deep', '--deep-2', '--deep-ink', '--deep-muted', '--deep-line',
    '--brass', '--brass-ink', '--brass-deep',
  ]);
});

test('the styles name the two faces of the site and keep system fonts behind them', () => {
  assert.match(light['--font-head'], /^"Spectral", Georgia, /);
  assert.match(light['--font-body'], /^"Inter", system-ui, /);
  // Документи на екрані виглядають так само, як у файлі Word: там Times New Roman.
  assert.match(light['--font-paper'], /^"Times New Roman"/);
  // Самі правила @font-face додає збирання: у файлі стилів їх немає, і чужих адрес теж.
  assert.equal(css.includes('@font-face'), false);
  assert.equal(/url\(\s*["']?(https?:)?\/\//.test(css), false);
});

test('a header that stays at the top leaves room for the system bar of a phone', () => {
  assert.match(css, /\.site-header \{[^}]*position: sticky; top: env\(safe-area-inset-top, 0px\);/);
  assert.match(css, /body::before \{[^}]*position: fixed;[^}]*height: env\(safe-area-inset-top, 0px\);/);
});

// Сітка без названих стовпців робить єдиний стовпець завширшки з найдовше слово: на вузькому екрані
// з великим шрифтом сторінка тоді виїжджає вбік. Тому кожна сітка називає свої стовпці сама.
test('every grid names its columns, so a long word cannot push the page wider than the screen', () => {
  const grids = [...css.matchAll(/([^{}]+)\{([^{}]*display:\s*grid[^{}]*)\}/g)].map((match) => [match[1].trim(), match[2]]);
  assert.equal(grids.length >= 12, true, `found only ${grids.length} grids`);
  assert.deepEqual(grids.filter(([, body]) => !body.includes('grid-template-columns:')).map(([selector]) => selector), []);
});

test('the dark theme chosen in the viewer repeats the dark theme of the system exactly', () => {
  assert.deepEqual(chosenDark, systemDark);
});

test('every colour of the light theme has its own value in the dark theme', () => {
  for (const name of Object.keys(light).filter((item) => isColour(light[item]))) {
    assert.ok(isColour(systemDark[name] || ''), `the dark theme has no colour ${name}`);
  }
  assert.equal(systemDark['color-scheme'], 'dark');
});

test('the dark theme of the system sits inside the media query and gives way to a chosen light theme', () => {
  const query = css.indexOf('@media (prefers-color-scheme: dark) {');
  const selector = css.indexOf(':root:not([data-theme="light"]) {');
  assert.notEqual(query, -1);
  assert.equal(css.slice(query, selector).replace(/\s+/g, ' '), '@media (prefers-color-scheme: dark) { ');
});
