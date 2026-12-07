import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { crc32, zipStore, buildDocx, DOCX_MIME } from '../src/js/docx.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Незалежне читання ZIP: за специфікацією формату, без коду, який перевіряємо.
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  assert.ok(end >= 0, 'no end of central directory record');
  const total = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = [];
  for (let i = 0; i < total; i += 1) {
    assert.equal(view.getUint32(at, true), 0x02014b50, 'bad central directory header');
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const fullSize = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    assert.equal(view.getUint32(local, true), 0x04034b50, 'bad local file header');
    const localNameLength = view.getUint16(local + 26, true);
    const localExtraLength = view.getUint16(local + 28, true);
    const start = local + 30 + localNameLength + localExtraLength;
    assert.equal(decoder.decode(bytes.subarray(local + 30, local + 30 + localNameLength)), name);
    assert.equal(view.getUint32(local + 14, true), crc, 'local and central checksums differ');
    entries.push({ name, method, crc, size, fullSize, data: bytes.slice(start, start + size) });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

// Проста перевірка правильності XML: теги закриваються у зворотному порядку, атрибути в лапках.
function assertWellFormed(xml, label) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), `${label}: no XML declaration`);
  const body = xml.replace(/^<\?xml[^?]*\?>/, '');
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(body), `${label}: control characters`);
  const stack = [];
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|apos);)/g;
  let match;
  while ((match = tag.exec(body)) !== null) {
    assert.ok(match[2], `${label}: stray "<" or "&" near ${body.slice(Math.max(0, match.index - 30), match.index + 30)}`);
    if (match[4]) continue;
    if (match[1]) assert.equal(stack.pop(), match[2], `${label}: unexpected closing tag ${match[2]}`);
    else stack.push(match[2]);
  }
  assert.deepEqual(stack, [], `${label}: unclosed tags`);
}

function parts(blocks, meta = { title: 'Лист-пояснення', date: '2026-11-28' }) {
  const result = {};
  for (const entry of readZip(buildDocx(blocks, meta))) result[entry.name] = decoder.decode(entry.data);
  return result;
}

function documentXml(blocks) {
  return parts(blocks)['word/document.xml'];
}

test('the checksum matches known values and the platform implementation', () => {
  assert.equal(crc32(encoder.encode('')), 0);
  assert.equal(crc32(encoder.encode('hello')), 0x3610a686);
  const sample = encoder.encode('Лист-пояснення щодо джерел походження коштів '.repeat(50));
  assert.equal(crc32(sample), zlib.crc32(sample));
});

test('an archive keeps names, order and contents of the files', () => {
  const files = [
    { name: 'a.txt', data: encoder.encode('привіт') },
    { name: 'dir/b.xml', data: encoder.encode('<x/>') },
    { name: 'empty.txt', data: new Uint8Array(0) },
  ];
  const entries = readZip(zipStore(files, { date: '2026-11-28' }));
  assert.deepEqual(entries.map((e) => e.name), ['a.txt', 'dir/b.xml', 'empty.txt']);
  entries.forEach((entry, index) => {
    assert.equal(entry.method, 0);
    assert.equal(entry.size, files[index].data.length);
    assert.equal(entry.fullSize, files[index].data.length);
    assert.equal(entry.crc, zlib.crc32(files[index].data));
    assert.deepEqual([...entry.data], [...files[index].data]);
  });
});

test('a Word file contains the parts Word expects, content types first', () => {
  const names = readZip(buildDocx([{ t: 'p', text: 'Текст' }], { title: 'Лист', date: '2026-11-28' })).map((e) => e.name);
  assert.deepEqual(names, ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']);
});

test('every part is well-formed XML', () => {
  const all = parts([
    { t: 'right', lines: ['АТ КБ «ПриватБанк»', 'Клієнт: Коваленко & Ко <тест>'] },
    { t: 'title', text: 'ЛИСТ-ПОЯСНЕННЯ', sub: 'щодо "операцій"' },
    { t: 'h', text: '1. Розділ' },
    { t: 'p', text: 'Рядок 1\nрядок 2 з \u0007 керівним символом' },
    { t: 'list', ordered: true, items: ['перше', 'друге'] },
    { t: 'list', items: ['третє'] },
    { t: 'table', head: ['№', 'Дата'], rows: [['1', '05.10.2026'], ['2', 'a < b']], widths: [20, 80] },
    { t: 'gap' },
    { t: 'sign', date: '28 листопада 2026 року', name: 'Коваленко Олена' },
    { t: 'pagebreak' },
    { t: 'p', text: 'Друга сторінка' },
  ]);
  for (const [name, xml] of Object.entries(all)) assertWellFormed(xml, name);
});

test('text is escaped, control characters are dropped and spaces are preserved', () => {
  const xml = documentXml([{ t: 'p', text: 'Коваленко & Ко <тест> "лапки" \u0007 кінець ' }]);
  assert.ok(xml.includes('<w:t xml:space="preserve">Коваленко &amp; Ко &lt;тест&gt; &quot;лапки&quot;  кінець </w:t>'));
});

// Знахідка другої повторної перевірки: знаки, що перевертають напрямок тексту, потрапляли у файл Word,
// і вставлений рядок міг виглядати в листі не так, як його написано.
test('marks that change the direction of text do not get into the Word file', () => {
  const xml = documentXml([{ t: 'p', text: 'Оплата \u202Eгрн 000 05\u202C за \u2066послуги\u2069 \u202A\u202B\u202D\u2067\u2068кінець' }]);
  assert.ok(xml.includes('<w:t xml:space="preserve">Оплата грн 000 05 за послуги кінець</w:t>'), xml.match(/<w:t[^>]*>[^<]*<\/w:t>/)?.[0]);
});

test('a line break inside a paragraph becomes a Word line break', () => {
  const xml = documentXml([{ t: 'p', text: 'рядок 1\nрядок 2' }]);
  assert.ok(xml.includes('<w:t xml:space="preserve">рядок 1</w:t><w:br/><w:t xml:space="preserve">рядок 2</w:t>'));
});

test('the page is A4 with margins of 30, 10, 20 and 20 millimetres', () => {
  const xml = documentXml([{ t: 'p', text: 'Текст' }]);
  assert.ok(xml.includes('<w:pgSz w:w="11906" w:h="16838"/>'));
  assert.ok(xml.includes('<w:pgMar w:top="1134" w:right="567" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/>'));
});

test('the default font is Times New Roman 12 pt and the language is Ukrainian', () => {
  const styles = parts([{ t: 'p', text: 'Текст' }])['word/styles.xml'];
  assert.ok(styles.includes('w:ascii="Times New Roman"'));
  assert.ok(styles.includes('<w:sz w:val="24"/>'));
  assert.ok(styles.includes('<w:lang w:val="uk-UA"'));
});

test('the title is centred and bold, the address block is moved to the right half', () => {
  const xml = documentXml([{ t: 'right', lines: ['Банк'] }, { t: 'title', text: 'ЗАЯВА', sub: 'про залишок' }]);
  assert.match(xml, /<w:p><w:pPr><w:ind w:left="4820"\/><\/w:pPr><w:r><w:t xml:space="preserve">Банк<\/w:t><\/w:r><\/w:p>/);
  assert.match(xml, /<w:jc w:val="center"\/><\/w:pPr><w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">ЗАЯВА<\/w:t>/);
  assert.match(xml, /<w:jc w:val="center"\/><\/w:pPr><w:r><w:t xml:space="preserve">про залишок<\/w:t>/);
});

test('list items are numbered or dashed in the text itself', () => {
  const xml = documentXml([{ t: 'list', ordered: true, items: ['перше', 'друге'] }, { t: 'list', items: ['третє'] }]);
  assert.ok(xml.includes('<w:t xml:space="preserve">1. перше</w:t>'));
  assert.ok(xml.includes('<w:t xml:space="preserve">2. друге</w:t>'));
  assert.ok(xml.includes('<w:t xml:space="preserve">– третє</w:t>'));
});

test('a table has a repeating header row and columns that fill the page width', () => {
  const xml = documentXml([{ t: 'table', head: ['№', 'Дата', 'Суть'], rows: [['1', '05.10.2026', 'допомога'], ['2', '17.10.2026', 'продаж']], widths: [10, 30, 60] }]);
  assert.equal((xml.match(/<w:tr>/g) || []).length, 3);
  assert.equal((xml.match(/<w:tblHeader\/>/g) || []).length, 1);
  const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1]));
  assert.deepEqual(grid, [964, 2891, 5783]);
  assert.equal(grid.reduce((a, b) => a + b, 0), 9638);
  assert.equal((xml.match(/<w:tc>/g) || []).length, 9);
});

test('a table without widths gets equal columns', () => {
  const xml = documentXml([{ t: 'table', head: ['А', 'Б'], rows: [['1', '2']] }]);
  assert.deepEqual([...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1])), [4819, 4819]);
});

test('a page break and the signature line are rendered', () => {
  const xml = documentXml([{ t: 'sign', date: '28 листопада 2026 року', name: 'Коваленко Олена' }, { t: 'pagebreak' }]);
  assert.ok(xml.includes('<w:br w:type="page"/>'));
  assert.match(xml, /<w:tab w:val="right" w:pos="9638"\/>/);
  assert.match(xml, /28 листопада 2026 року<\/w:t><\/w:r><w:r><w:tab\/><\/w:r><w:r><w:t xml:space="preserve">____________ Коваленко Олена<\/w:t>/);
});

test('the title of the document goes into its properties and the date into the timestamps', () => {
  const core = parts([{ t: 'p', text: 'Текст' }], { title: 'Лист <пояснення>', date: '2026-11-28' })['docProps/core.xml'];
  assert.ok(core.includes('<dc:title>Лист &lt;пояснення&gt;</dc:title>'));
  assert.ok(core.includes('2026-11-28T00:00:00Z'));
});

test('the same input gives the same file byte for byte', () => {
  const blocks = [{ t: 'p', text: 'Текст' }];
  const meta = { title: 'Лист', date: '2026-11-28' };
  assert.deepEqual([...buildDocx(blocks, meta)], [...buildDocx(blocks, meta)]);
});

test('an unknown block is a programming error and the MIME type is the Word one', () => {
  assert.throws(() => buildDocx([{ t: 'video' }], { title: 'x', date: '2026-11-28' }), /video/);
  assert.equal(DOCX_MIME, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
});

test('the signature never stands alone on a new page: the paragraph before it is kept with it', () => {
  const xml = documentXml([{ t: 'p', text: 'перший' }, { t: 'list', items: ['один', 'останній'] }, { t: 'sign', date: 'дата', name: 'Ім’я' }]);
  assert.match(xml, /<w:pPr><w:keepNext\/><w:ind w:firstLine="709"\/><w:jc w:val="both"\/><\/w:pPr><w:r><w:t xml:space="preserve">– останній<\/w:t>/);
  assert.equal((xml.match(/<w:keepNext\/>/g) || []).length, 1);
  const plain = documentXml([{ t: 'p', text: 'єдиний' }, { t: 'sign', date: 'дата', name: 'Ім’я' }]);
  assert.match(plain, /<w:pPr><w:keepNext\/><w:ind w:firstLine="709"\/><w:jc w:val="both"\/><\/w:pPr><w:r><w:t xml:space="preserve">єдиний<\/w:t>/);
});

test('a paragraph with a blank to fill in by hand is not stretched to the full width', () => {
  const xml = documentXml([{ t: 'p', text: 'Джерело коштів: ____________________ (наприклад, зарплата).' }, { t: 'p', text: 'Звичайний абзац.' }]);
  assert.match(xml, /<w:pPr><w:ind w:firstLine="709"\/><\/w:pPr><w:r><w:t xml:space="preserve">Джерело коштів/);
  assert.match(xml, /<w:pPr><w:ind w:firstLine="709"\/><w:jc w:val="both"\/><\/w:pPr><w:r><w:t xml:space="preserve">Звичайний абзац/);
});

// Третя повторна перевірка: з текстом, скопійованим із PDF, у файл Word потрапляли невидимі знаки.
test('invisible marks copied from a PDF do not get into the Word file', () => {
  const xml = documentXml([{ t: 'p', text: 'Опла‎та‏ за؜ по﻿слуги\u007F\u0085 один два три' }]);
  assert.ok(xml.includes('<w:t xml:space="preserve">Оплата за послуги один два три</w:t>'), xml.match(/<w:t[^>]*>[^<]*<\/w:t>/)?.[0]);
});
