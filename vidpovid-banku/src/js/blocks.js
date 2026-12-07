// Документ у сервісі — це список простих блоків. З одного списку виходять
// попередній перегляд на сторінці, текст для копіювання і файл Word (див. docx.js).
//
// Блоки: right (рядки шапки праворуч), title (заголовок і підзаголовок), h (заголовок розділу),
// p (абзац), list (перелік), table (таблиця), sign (дата й підпис), gap (порожній рядок), pagebreak.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (char) => ENTITIES[char]);
}

export const SIGN_LINE = '____________';

function unknown(block) {
  throw new Error(`Unknown document block: ${block && block.t}`);
}

const TABLE_LABEL = 'Таблиця: якщо не вміщується, гортайте її вбік';

function htmlText(text) {
  return esc(text).replace(/\n/g, '<br>');
}

function blockToHtml(block) {
  switch (block.t) {
    case 'right':
      return `<div class="doc-right">${block.lines.map((line) => `<p>${esc(line)}</p>`).join('')}</div>`;
    case 'title':
      return `<h2 class="doc-title">${esc(block.text)}</h2>${block.sub ? `<p class="doc-sub">${esc(block.sub)}</p>` : ''}`;
    case 'h':
      return `<h3 class="doc-h">${esc(block.text)}</h3>`;
    case 'p':
      return `<p class="doc-p">${htmlText(block.text)}</p>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      return `<${tag} class="doc-list">${block.items.map((item) => `<li>${htmlText(item)}</li>`).join('')}</${tag}>`;
    }
    case 'table': {
      const head = block.head.map((cell) => `<th>${esc(cell)}</th>`).join('');
      const rows = block.rows.map((row) => `<tr>${row.map((cell) => `<td>${htmlText(cell)}</td>`).join('')}</tr>`).join('');
      // Власний блок із прокруткою: на вузькому екрані вбік гортається лише таблиця, а не весь аркуш.
      // tabindex і назва потрібні тим, хто гортає з клавіатури чи слухає сторінку.
      return `<div class="doc-scroll" tabindex="0" role="region" aria-label="${TABLE_LABEL}"><table class="doc-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    case 'sign':
      return `<div class="doc-sign"><span>${esc(block.date)}</span><span>${SIGN_LINE} ${esc(block.name)}</span></div>`;
    case 'gap':
      return '<div class="doc-gap"></div>';
    case 'pagebreak':
      return '<hr class="doc-break">';
    default:
      return unknown(block);
  }
}

export function blocksToHtml(blocks) {
  return blocks.map(blockToHtml).join('');
}

function blockToText(block) {
  switch (block.t) {
    case 'right':
      return block.lines.join('\n');
    case 'title':
      return block.sub ? `${block.text}\n${block.sub}` : block.text;
    case 'h':
    case 'p':
      return block.text;
    case 'list':
      return block.items.map((item, index) => (block.ordered ? `${index + 1}. ${item}` : `– ${item}`)).join('\n');
    case 'table':
      return [block.head, ...block.rows].map((row) => row.join(' | ')).join('\n');
    case 'sign':
      return `${block.date}\n${SIGN_LINE} ${block.name}`;
    case 'gap':
      return null;
    case 'pagebreak':
      return '----------';
    default:
      return unknown(block);
  }
}

export function blocksToText(blocks) {
  return blocks.map(blockToText).filter((part) => part !== null).join('\n\n');
}

const TEXT_BLOCKS = ['p', 'list', 'table'];

// Початок документа для перегляду до оплати: шапка, заголовок і кілька перших частин тексту (абзаців, переліків, таблиць).
// Решти у розмітці сторінки не буде зовсім: сховати її стилями означало б віддати текст кожному, хто відкриє код сторінки.
export function leadBlocks(blocks, textParts) {
  const lead = [];
  let parts = 0;
  for (const block of blocks) {
    if (block.t === 'sign' || block.t === 'pagebreak') break;
    if (TEXT_BLOCKS.includes(block.t)) {
      if (parts >= textParts) break;
      parts += 1;
    }
    lead.push(block);
  }
  // Заголовок розділу без тексту під ним наприкінці не лишаємо.
  while (lead.length && lead[lead.length - 1].t === 'h') lead.pop();
  return lead;
}
