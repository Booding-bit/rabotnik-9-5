import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, blocksToHtml, blocksToText, leadBlocks } from '../src/js/blocks.js';

test('special characters are escaped for HTML', () => {
  assert.equal(esc('<b>"Тест" & \'ще\'</b>'), '&lt;b&gt;&quot;Тест&quot; &amp; &#39;ще&#39;&lt;/b&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(15), '15');
});

test('a paragraph and a heading become HTML elements with escaped text', () => {
  const html = blocksToHtml([{ t: 'h', text: '1. Відомості <про> мене' }, { t: 'p', text: 'Я & банк' }]);
  assert.equal(html, '<h3 class="doc-h">1. Відомості &lt;про&gt; мене</h3><p class="doc-p">Я &amp; банк</p>');
});

test('the address block keeps one line per row', () => {
  const html = blocksToHtml([{ t: 'right', lines: ['АТ КБ «ПриватБанк»', 'Клієнт: Коваленко Олена'] }]);
  assert.equal(html, '<div class="doc-right"><p>АТ КБ «ПриватБанк»</p><p>Клієнт: Коваленко Олена</p></div>');
});

test('a title may have a subtitle', () => {
  assert.equal(blocksToHtml([{ t: 'title', text: 'ЛИСТ-ПОЯСНЕННЯ', sub: 'щодо операцій' }]), '<h2 class="doc-title">ЛИСТ-ПОЯСНЕННЯ</h2><p class="doc-sub">щодо операцій</p>');
  assert.equal(blocksToHtml([{ t: 'title', text: 'ЗАЯВА' }]), '<h2 class="doc-title">ЗАЯВА</h2>');
});

test('lists are ordered or dashed', () => {
  assert.equal(blocksToHtml([{ t: 'list', ordered: true, items: ['перше', 'друге'] }]), '<ol class="doc-list"><li>перше</li><li>друге</li></ol>');
  assert.equal(blocksToHtml([{ t: 'list', items: ['a < b'] }]), '<ul class="doc-list"><li>a &lt; b</li></ul>');
});

test('a table has a header row and body rows', () => {
  const html = blocksToHtml([{ t: 'table', head: ['№', 'Дата'], rows: [['1', '05.10.2026'], ['2', '<17>']] }]);
  // Таблиця стоїть у власному блоці: на вузькому екрані вбік гортається лише вона, і до неї можна дійти з клавіатури.
  assert.equal(html, '<div class="doc-scroll" tabindex="0" role="region" aria-label="Таблиця: якщо не вміщується, гортайте її вбік"><table class="doc-table"><thead><tr><th>№</th><th>Дата</th></tr></thead><tbody><tr><td>1</td><td>05.10.2026</td></tr><tr><td>2</td><td>&lt;17&gt;</td></tr></tbody></table></div>');
});

test('the signature line shows the date and the name', () => {
  assert.equal(
    blocksToHtml([{ t: 'sign', date: '28 листопада 2026 року', name: 'Коваленко Олена Петрівна' }]),
    '<div class="doc-sign"><span>28 листопада 2026 року</span><span>____________ Коваленко Олена Петрівна</span></div>',
  );
});

test('a page break and a gap are rendered as separators', () => {
  assert.equal(blocksToHtml([{ t: 'pagebreak' }, { t: 'gap' }]), '<hr class="doc-break"><div class="doc-gap"></div>');
});

test('line breaks inside a paragraph are kept', () => {
  assert.equal(blocksToHtml([{ t: 'p', text: 'рядок 1\nрядок 2' }]), '<p class="doc-p">рядок 1<br>рядок 2</p>');
});

test('an unknown block is a programming error', () => {
  assert.throws(() => blocksToHtml([{ t: 'video' }]), /video/);
  assert.throws(() => blocksToText([{ t: 'video' }]), /video/);
});

test('plain text keeps the structure of the document', () => {
  const text = blocksToText([
    { t: 'right', lines: ['АТ КБ «ПриватБанк»', 'Клієнт: Коваленко Олена'] },
    { t: 'title', text: 'ЛИСТ-ПОЯСНЕННЯ', sub: 'щодо операцій' },
    { t: 'h', text: '1. Відомості про мене' },
    { t: 'p', text: 'Я працюю.' },
    { t: 'list', ordered: true, items: ['перше', 'друге'] },
    { t: 'list', items: ['третє'] },
    { t: 'table', head: ['№', 'Дата'], rows: [['1', '05.10.2026']] },
    { t: 'gap' },
    { t: 'sign', date: '28 листопада 2026 року', name: 'Коваленко Олена' },
  ]);
  assert.equal(text, [
    'АТ КБ «ПриватБанк»\nКлієнт: Коваленко Олена',
    'ЛИСТ-ПОЯСНЕННЯ\nщодо операцій',
    '1. Відомості про мене',
    'Я працюю.',
    '1. перше\n2. друге',
    '– третє',
    '№ | Дата\n1 | 05.10.2026',
    '28 листопада 2026 року\n____________ Коваленко Олена',
  ].join('\n\n'));
});

test('a page break in plain text is a line of dashes', () => {
  assert.equal(blocksToText([{ t: 'p', text: 'а' }, { t: 'pagebreak' }, { t: 'p', text: 'б' }]), 'а\n\n----------\n\nб');
});

test('the lead of a document is its header, title and the first parts of the text', () => {
  const blocks = [
    { t: 'right', lines: ['Банк'] },
    { t: 'title', text: 'ЛИСТ' },
    { t: 'p', text: 'перший' },
    { t: 'h', text: '1. Про мене' },
    { t: 'p', text: 'другий' },
    { t: 'h', text: '2. Операції' },
    { t: 'list', items: ['третій'] },
    { t: 'h', text: '3. Додатки' },
    { t: 'table', head: ['a'], rows: [['четвертий']] },
    { t: 'sign', date: 'дата', name: 'ім’я' },
    { t: 'pagebreak' },
    { t: 'title', text: 'РЕЄСТР' },
    { t: 'p', text: 'друга сторінка' },
  ];
  const names = (list) => list.map((block) => block.text || block.t);
  assert.deepEqual(names(leadBlocks(blocks, 1)), ['right', 'ЛИСТ', 'перший']);
  // Заголовок розділу без тексту під ним наприкінці не лишається.
  assert.deepEqual(names(leadBlocks(blocks, 2)), ['right', 'ЛИСТ', 'перший', '1. Про мене', 'другий']);
  assert.deepEqual(names(leadBlocks(blocks, 3)), ['right', 'ЛИСТ', 'перший', '1. Про мене', 'другий', '2. Операції', 'list']);
  // Підпис і наступні сторінки до початку не належать, хоч би скільки частин просили.
  assert.deepEqual(names(leadBlocks(blocks, 99)), ['right', 'ЛИСТ', 'перший', '1. Про мене', 'другий', '2. Операції', 'list', '3. Додатки', 'table']);
  assert.deepEqual(leadBlocks([], 2), []);
  // Початок складається з тих самих блоків, а не з їхніх копій із іншим текстом.
  assert.equal(leadBlocks(blocks, 1)[2], blocks[2]);
});
