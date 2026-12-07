// Файл Word (.docx) без сторонніх бібліотек: архів ZIP без стиснення і розмітка WordprocessingML.
// Файл створюється в браузері користувача й нікуди не надсилається.
import { SIGN_LINE } from './blocks.js';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ---------- ZIP ----------

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDate(iso) {
  const [year, month, day] = String(iso || '2026-01-01').split('-').map(Number);
  return ((Math.max(year, 1980) - 1980) << 9) | (month << 5) | day;
}

// Архів без стиснення: файли зберігаються як є. Для кількох кілобайтів XML цього досить.
export function zipStore(files, { date } = {}) {
  const encoder = new TextEncoder();
  const stamp = dosDate(date);
  const UTF8_NAMES = 0x0800;
  const prepared = files.map((file) => ({ name: encoder.encode(file.name), data: file.data, crc: crc32(file.data) }));
  const localSize = prepared.reduce((total, f) => total + 30 + f.name.length + f.data.length, 0);
  const centralSize = prepared.reduce((total, f) => total + 46 + f.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);

  let at = 0;
  const offsets = [];
  for (const f of prepared) {
    offsets.push(at);
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, UTF8_NAMES, true);
    view.setUint16(at + 8, 0, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, stamp, true);
    view.setUint32(at + 14, f.crc, true);
    view.setUint32(at + 18, f.data.length, true);
    view.setUint32(at + 22, f.data.length, true);
    view.setUint16(at + 26, f.name.length, true);
    view.setUint16(at + 28, 0, true);
    out.set(f.name, at + 30);
    out.set(f.data, at + 30 + f.name.length);
    at += 30 + f.name.length + f.data.length;
  }

  const centralStart = at;
  prepared.forEach((f, index) => {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, UTF8_NAMES, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 0, true);
    view.setUint16(at + 14, stamp, true);
    view.setUint32(at + 16, f.crc, true);
    view.setUint32(at + 20, f.data.length, true);
    view.setUint32(at + 24, f.data.length, true);
    view.setUint16(at + 28, f.name.length, true);
    view.setUint32(at + 42, offsets[index], true);
    out.set(f.name, at + 46);
    at += 46 + f.name.length;
  });

  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, prepared.length, true);
  view.setUint16(at + 10, prepared.length, true);
  view.setUint32(at + 12, centralSize, true);
  view.setUint32(at + 16, centralStart, true);
  return out;
}

// ---------- WordprocessingML ----------

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const PAGE_WIDTH = 11906; // A4 у двадцятих частках пункту
const PAGE_HEIGHT = 16838;
const MARGIN = { top: 1134, right: 567, bottom: 1134, left: 1701 }; // 20, 10, 20 і 30 мм
const TEXT_WIDTH = PAGE_WIDTH - MARGIN.left - MARGIN.right;
const INDENT = 709; // абзацний відступ 1,25 см
const RIGHT_BLOCK = 4820; // шапка починається з середини рядка

function xmlEsc(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    // Знаки, що перевертають напрямок тексту: з ними рядок у Word виглядав би не так, як його написано.
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    // Невидимі знаки з тексту, скопійованого з PDF: розділювачі рядка стають пробілом, решта зникає.
    .replace(/[\u2028\u2029]/g, ' ')
    .replace(/[\u007F-\u009F\u200E\u200F\u061C\uFEFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textRun(text, { bold = false, size = 0 } = {}) {
  const props = `${bold ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}`;
  const pieces = String(text ?? '').split('\n').map((line) => `<w:t xml:space="preserve">${xmlEsc(line)}</w:t>`).join('<w:br/>');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${pieces}</w:r>`;
}

function paragraph(props, runs) {
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
}

// Звичайний абзац: відступ першого рядка й вирівнювання по ширині. Рядок із прочерком для
// заповнення від руки по ширині не розтягуємо. keep тримає абзац на одній сторінці з наступним.
function bodyParagraph(text, keep) {
  const justify = text.includes('____') ? '' : '<w:jc w:val="both"/>';
  return paragraph(`${keep ? '<w:keepNext/>' : ''}<w:ind w:firstLine="${INDENT}"/>${justify}`, textRun(text));
}

function columnWidths(block) {
  const count = block.head.length;
  const shares = block.widths && block.widths.length === count ? block.widths : new Array(count).fill(100 / count);
  const widths = shares.map((share) => Math.round((TEXT_WIDTH * share) / 100));
  widths[count - 1] = TEXT_WIDTH - widths.slice(0, -1).reduce((a, b) => a + b, 0);
  return widths;
}

function table(block) {
  const widths = columnWidths(block);
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const cell = (text, width, header) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraph(header ? '<w:jc w:val="center"/>' : '', textRun(text, { bold: header, size: 20 }))}</w:tc>`;
  const row = (cells, header) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map((text, index) => cell(text, widths[index], header)).join('')}</w:tr>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/>`
    + `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>`
    + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr>'
    + `<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>`
    + row(block.head, true)
    + block.rows.map((cells) => row(cells, false)).join('')
    + '</w:tbl>';
}

function blockXml(block, keepWithNext) {
  switch (block.t) {
    case 'right':
      return block.lines.map((line) => paragraph(`<w:ind w:left="${RIGHT_BLOCK}"/>`, textRun(line))).join('');
    case 'title':
      return paragraph('<w:spacing w:before="480" w:after="0"/><w:jc w:val="center"/>', textRun(block.text, { bold: true }))
        + (block.sub ? paragraph('<w:spacing w:before="0" w:after="240"/><w:jc w:val="center"/>', textRun(block.sub)) : paragraph('', ''));
    case 'h':
      return paragraph(`<w:keepNext/><w:spacing w:before="200" w:after="60"/><w:ind w:firstLine="${INDENT}"/>`, textRun(block.text, { bold: true }));
    case 'p':
      return bodyParagraph(block.text, keepWithNext);
    case 'list':
      return block.items
        .map((item, index) => bodyParagraph(`${block.ordered ? `${index + 1}.` : '–'} ${item}`, keepWithNext && index === block.items.length - 1))
        .join('');
    case 'table':
      return table(block) + paragraph('', '');
    case 'sign':
      return paragraph(
        `<w:keepLines/><w:tabs><w:tab w:val="right" w:pos="${TEXT_WIDTH}"/></w:tabs><w:spacing w:before="480" w:after="0"/>`,
        `${textRun(block.date)}<w:r><w:tab/></w:r>${textRun(`${SIGN_LINE} ${block.name}`)}`,
      );
    case 'gap':
      return paragraph('', '');
    case 'pagebreak':
      return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    default:
      throw new Error(`Unknown document block: ${block && block.t}`);
  }
}

function documentXml(blocks) {
  const section = `<w:sectPr><w:pgSz w:w="${PAGE_WIDTH}" w:h="${PAGE_HEIGHT}"/>`
    + `<w:pgMar w:top="${MARGIN.top}" w:right="${MARGIN.right}" w:bottom="${MARGIN.bottom}" w:left="${MARGIN.left}" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>`;
  // Підпис не має лишатися сам на новій сторінці, тому абзац перед ним тримаємо разом із ним.
  const body = blocks.map((block, index) => blockXml(block, blocks[index + 1]?.t === 'sign')).join('');
  return `${XML_HEAD}<w:document xmlns:w="${W_NS}"><w:body>${body}${section}</w:body></w:document>`;
}

const STYLES_XML = `${XML_HEAD}<w:styles xmlns:w="${W_NS}"><w:docDefaults>`
  + '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'
  + '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="uk-UA" w:eastAsia="uk-UA" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>'
  + '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>';

const CONTENT_TYPES_XML = `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>';

const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const ROOT_RELS_XML = `${XML_HEAD}<Relationships xmlns="${RELS_NS}">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
const DOCUMENT_RELS_XML = `${XML_HEAD}<Relationships xmlns="${RELS_NS}">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';

function coreXml(title, date) {
  const stamp = `${date || '2026-01-01'}T00:00:00Z`;
  return `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" `
    + 'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${xmlEsc(title)}</dc:title>`
    + `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified></cp:coreProperties>`;
}

export function buildDocx(blocks, { title, date } = {}) {
  const encoder = new TextEncoder();
  const part = (name, xml) => ({ name, data: encoder.encode(xml) });
  return zipStore([
    part('[Content_Types].xml', CONTENT_TYPES_XML),
    part('_rels/.rels', ROOT_RELS_XML),
    part('docProps/core.xml', coreXml(title, date)),
    part('word/document.xml', documentXml(blocks)),
    part('word/styles.xml', STYLES_XML),
    part('word/_rels/document.xml.rels', DOCUMENT_RELS_XML),
  ], { date });
}
