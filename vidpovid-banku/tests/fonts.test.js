// Шрифти сайту лежать у проєкті й їдуть разом із сайтом: сторінка не звертається по них до чужих серверів.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FONT_FACES, FONT_PRELOAD, fontFile, fontFaceCss } from '../tools/fonts.mjs';

const FONTS_DIR = new URL('../src/fonts/', import.meta.url);

test('the site uses one face for headings and one for text, in the weights the styles ask for', () => {
  const weights = (family) => [...new Set(FONT_FACES.filter((face) => face.family === family).map((face) => face.weight))];
  assert.deepEqual([...new Set(FONT_FACES.map((face) => face.family))].sort(), ['Inter', 'Spectral']);
  assert.deepEqual(weights('Inter'), [400, 500, 600]);
  assert.deepEqual(weights('Spectral'), [500, 600]);
});

test('every weight comes in a Cyrillic and a Latin half, and the ranges tell the browser which one to load', () => {
  const pairs = new Map();
  for (const face of FONT_FACES) {
    const key = `${face.family} ${face.weight}`;
    pairs.set(key, [...(pairs.get(key) || []), face.subset]);
    assert.match(face.range, /^U\+[0-9A-F]{4}/);
  }
  for (const [key, subsets] of pairs) assert.deepEqual(subsets, ['cyrillic', 'latin'], key);
  const cyrillic = FONT_FACES.find((face) => face.subset === 'cyrillic').range;
  // Українські літери є, і ї, ґ та знак номера лежать у кириличній половині.
  assert.ok(cyrillic.includes('U+0400-045F'));
  assert.ok(cyrillic.includes('U+0490-0491'));
  assert.ok(cyrillic.includes('U+2116'));
  // Апостроф і лапки-ялинки лежать у латинській.
  const latin = FONT_FACES.find((face) => face.subset === 'latin').range;
  assert.ok(latin.includes('U+0000-00FF'));
  assert.ok(latin.includes('U+2000-206F'));
});

test('every face has its file in the project, and the file is a real WOFF2 of a modest size', () => {
  assert.equal(new Set(FONT_FACES.map((face) => face.file)).size, FONT_FACES.length);
  for (const face of FONT_FACES) {
    assert.match(face.file, /^(inter|spectral)-(cyrillic|latin)-\d{3}-normal\.woff2$/);
    const bytes = fontFile(face.file);
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', face.file);
    assert.ok(bytes.length > 4000 && bytes.length < 40000, `${face.file}: ${bytes.length} bytes`);
  }
});

test('nothing lies in the fonts folder besides the faces in use and their licences', () => {
  const expected = [...FONT_FACES.map((face) => face.file), 'OFL-Inter.txt', 'OFL-Spectral.txt', 'README.md'].sort();
  assert.deepEqual(fs.readdirSync(FONTS_DIR).sort(), expected);
});

test('the licences travel with the fonts', () => {
  for (const [file, owner] of [['OFL-Inter.txt', 'The Inter Project Authors'], ['OFL-Spectral.txt', 'The Spectral Project Authors']]) {
    const text = fs.readFileSync(new URL(file, FONTS_DIR), 'utf8');
    assert.ok(text.includes('SIL OPEN FONT LICENSE Version 1.1'), file);
    assert.ok(text.includes(owner), file);
  }
});

test('a font rule names the family, the weight, the range and shows text at once while the file loads', () => {
  const css = fontFaceCss((face) => `fonts/${face.file}`);
  assert.equal((css.match(/@font-face/g) || []).length, FONT_FACES.length);
  assert.ok(css.includes('@font-face{font-family:"Spectral";font-style:normal;font-weight:500;font-display:swap;src:url(fonts/spectral-cyrillic-500-normal.woff2) format("woff2");unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}'));
  assert.ok(css.includes('font-family:"Inter";font-style:normal;font-weight:400;font-display:swap;src:url(fonts/inter-latin-400-normal.woff2) format("woff2")'));
});

test('the faces that draw the first screen are loaded ahead: the text face and the heading face in Cyrillic', () => {
  assert.deepEqual(FONT_PRELOAD, ['inter-cyrillic-400-normal.woff2', 'inter-cyrillic-600-normal.woff2', 'spectral-cyrillic-500-normal.woff2']);
  for (const file of FONT_PRELOAD) assert.ok(FONT_FACES.some((face) => face.file === file), file);
});
