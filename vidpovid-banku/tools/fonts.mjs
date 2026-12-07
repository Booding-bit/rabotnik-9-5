// Шрифты сайта. Файлы лежат в src/fonts и едут вместе с сайтом: страница не обращается за ними к чужим серверам.
// Для сайта правила @font-face ссылаются на файлы в assets/fonts/, для предпросмотра одним файлом шрифты встраиваются целиком.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/fonts');

// Диапазоны символов те же, что у половин шрифта в пакетах @fontsource: по ним браузер решает, какой файл загружать.
const RANGES = {
  cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};

function faces(family, slug, weights) {
  return weights.flatMap((weight) => ['cyrillic', 'latin'].map((subset) => ({
    family, weight, subset, range: RANGES[subset], file: `${slug}-${subset}-${weight}-normal.woff2`,
  })));
}

// Spectral: заголовки, цены, название в шапке. Inter: основной текст, формы, кнопки.
export const FONT_FACES = [
  ...faces('Inter', 'inter', [400, 500, 600]),
  ...faces('Spectral', 'spectral', [500, 600]),
];

// Шрифты первого экрана: основной текст, полужирный и заголовок. Их страница просит заранее.
export const FONT_PRELOAD = ['inter-cyrillic-400-normal.woff2', 'inter-cyrillic-600-normal.woff2', 'spectral-cyrillic-500-normal.woff2'];

export function fontFile(file) {
  return fs.readFileSync(path.join(FONTS_DIR, file));
}

// urlOf(face) возвращает адрес файла: путь на сайте или содержимое файла в виде data-адреса.
export function fontFaceCss(urlOf) {
  return FONT_FACES
    .map((face) => `@font-face{font-family:"${face.family}";font-style:normal;font-weight:${face.weight};font-display:swap;src:url(${urlOf(face)}) format("woff2");unicode-range:${face.range}}`)
    .join('\n');
}
