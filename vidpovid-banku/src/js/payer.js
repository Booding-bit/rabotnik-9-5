// Запити платникам: коротке повідомлення з проханням надіслати квитанцію
// і текст підтвердження, який платник може підписати. Сервіс нічого не надсилає сам.
// Людині (рідні, друзі, позикодавець) іде повідомлення з бланком підтвердження: kind 'payer'.
// Клієнтові підприємця йде лише повідомлення з проханням надіслати підписаний документ,
// який підприємець позначив як «Надам пізніше»: kind 'client', бланка немає.
import { DOCS, situationById } from './kb.js';
import { formatDate, plural } from './format.js';
import { moneyLabel } from './money.js';
import { NAME_PLACEHOLDER } from './letter.js';

const TRANSFER_FORMS = ['переказ', 'перекази', 'переказів'];
const PAYMENT_FORMS = ['оплата', 'оплати', 'оплат'];
const BLANK = '____________________';

// Бланк підтвердження написано для людини: у ньому є «джерело коштів: зарплата, пенсія». Банк чи фірма
// такого не підпише, тож для них бланка немає. Розпізнаємо за назвою: правова форма, слово «банк» тощо.
const ORG_FORMS = ['АТ', 'ПАТ', 'ПрАТ', 'ТОВ', 'ТзОВ', 'ТДВ', 'ПП', 'КП', 'ДП', 'ГО', 'БФ', 'БО', 'ОСББ', 'СК', 'КС', 'ФГ', 'СФГ', 'КБ', 'АБ'];
const ORG_WORDS = [
  'банк', 'банку', 'банка', 'банком', 'компанія', 'компанії', 'компанію', 'компанією', 'фонд', 'фонду', 'фондом',
  'спілка', 'спілки', 'спілку', 'товариство', 'товариства', 'підприємство', 'підприємства', 'організація', 'організації',
  'установа', 'установи', 'корпорація', 'корпорації', 'ломбард', 'страхова',
  'llc', 'ltd', 'inc', 'gmbh', 'corp', 'plc', 'bank', 'company',
  'wise', 'payoneer', 'paypal', 'revolut', 'upwork', 'fiverr', 'moneygram',
];

export function isOrganisation(name) {
  const tokens = String(name ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return tokens.some((token) => {
    const word = token.toLowerCase();
    // «Ощадбанк», «ПриватБанк», monobank: назва закінчується словом «банк».
    return ORG_FORMS.includes(token) || ORG_WORDS.includes(word) || /.(банк|bank)$/.test(word);
  });
}

function clean(value) {
  return String(value ?? '').trim().replace(/[.\s]+$/, '');
}

function upperFirst(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function transferText(op, forms = TRANSFER_FORMS) {
  const money = moneyLabel(op.amount, op.ccy);
  if (op.count > 1) {
    const when = op.date && op.dateTo ? `з ${formatDate(op.date)} по ${formatDate(op.dateTo)}` : formatDate(op.date);
    return `${when ? `${when}, ` : ''}${op.count} ${plural(op.count, forms)} на загальну суму ${money}`;
  }
  return `${op.date ? `${formatDate(op.date)}, ` : ''}${money}`;
}

// Документи, які підписує клієнт і які підприємець ще має від нього отримати (позначка «Надам пізніше»),
// у порядку бази документів: так, як їх названо в проханні до клієнта.
function docsToAsk(ops) {
  return Object.keys(DOCS).filter((id) => DOCS[id].ask && ops.some((op) => op.docs[id] === 'will')).map((id) => DOCS[id].ask);
}

// Серія оплат під однією назвою буває від одного клієнта і від багатьох покупців («покупці — фізичні особи»),
// і сервіс цього не знає. Фірма є одним клієнтом, тож їй серію називаємо повністю. Решті лише період:
// кількість і сума оплат усіх покупців одному з них ні до чого.
function clientPaymentText(op, firm) {
  if (op.count <= 1 || firm) return transferText(op, PAYMENT_FORMS);
  if (op.date && op.dateTo) return `з ${formatDate(op.date)} по ${formatDate(op.dateTo)}`;
  return formatDate(op.date);
}

function clientRequest({ party, ops, list }) {
  const many = list.length > 1 || list.some((op) => op.count > 1);
  const docs = docsToAsk(list);
  const firm = isOrganisation(party);
  const payments = list.map((op) => clientPaymentText(op, firm)).filter(Boolean);
  const message = `Добрий день! Мій банк перевіряє операції за рахунком ФОП і просить документи за ${many ? 'вашими оплатами' : 'вашою оплатою'}${payments.length ? `: ${payments.join('; ')}` : ''}. `
    + `Будь ласка, надішліть мені ${docs.length > 1 ? 'підписані з вашого боку примірники документів' : 'підписаний з вашого боку примірник документа'}: ${docs.join('; ')}. `
    + 'Документи потрібні лише для відповіді банку. Дякую!';
  return { kind: 'client', party, ops, message, blocks: null };
}

export function buildPayerRequests(c) {
  const recipient = clean(c.profile.name) || NAME_PLACEHOLDER;
  const supported = c.ops.filter((op) => {
    const situation = situationById(op.situation);
    return situation && situation.supported !== false;
  });

  const byParty = new Map();
  supported.forEach((op, index) => {
    const situation = situationById(op.situation);
    const party = clean(op.party);
    if (!situation.payerRequest || op.dir === 'out' || !party) return;
    const kind = situation.payerRequest === 'docs' ? 'client' : 'payer';
    // Клієнта просимо лише про документ, якого ще бракує; бланк для людини не пропонуємо банкові чи фірмі.
    if (kind === 'client' ? docsToAsk([op]).length === 0 : isOrganisation(party)) return;
    const key = `${kind}:${party.toLowerCase()}`;
    if (!byParty.has(key)) byParty.set(key, { kind, party, ops: [], list: [] });
    const group = byParty.get(key);
    group.ops.push(index + 1);
    group.list.push(op);
  });

  return [...byParty.values()].map(({ kind, party, ops, list }) => {
    if (kind === 'client') return clientRequest({ party, ops, list });
    const many = list.length > 1 || list.some((op) => op.count > 1);
    const message = `Добрий день! Мій банк перевіряє операції за рахунком і просить підтвердити ${many ? 'перекази' : 'переказ'} від вас: ${list.map((op) => transferText(op)).join('; ')}. `
      + `Будь ласка, надішліть мені ${many ? 'квитанції про ці перекази' : 'квитанцію про цей переказ'} із вашого банківського застосунку (${many ? 'файли' : 'файл'} PDF) і, якщо можете, підпишіть коротке підтвердження: текст додаю. `
      + 'Якщо в тексті щось не так, виправте: у ньому має бути лише те, що було насправді. '
      + 'Документи потрібні лише для відповіді банку. Дякую!';

    const blocks = [
      { t: 'title', text: 'ПІДТВЕРДЖЕННЯ', sub: 'переказу коштів' },
      { t: 'p', text: `Я, ${party}, підтверджую, що з мого рахунку на рахунок отримувача було переказано кошти.` },
      { t: 'p', text: `Отримувач: ${recipient}.` },
      {
        t: 'list',
        ordered: true,
        // Призначення названо словами платника. Опис, який людина написала від себе («мама дала на ремонт»),
        // сюди не йде: підписує бланк платник. Де сервіс не знає, що це за переказ, платник впише сам:
        // допомога це чи подарунок, вирішує він, тож двох варіантів одразу в документі на підпис немає.
        items: list.map((op) => {
          const situation = situationById(op.situation);
          const purpose = situation.payerPurpose || `${BLANK}${situation.payerPurposeHint ? ` (наприклад, ${situation.payerPurposeHint})` : ''}`;
          return `${upperFirst(transferText(op))}. ${op.count > 1 ? 'Призначення переказів' : 'Призначення переказу'}: ${purpose}.`;
        }),
      },
    ];
    if (list.some((op) => situationById(op.situation).askRelation)) {
      const relation = list.map((op) => clean(op.relation)).find(Boolean);
      blocks.push({ t: 'p', text: `Ким я доводжуся отримувачу: ${relation || BLANK}.` });
    }
    blocks.push(
      { t: 'p', text: `Джерело цих коштів: ${BLANK} (наприклад, зарплата, пенсія, заощадження).` },
      { t: 'p', text: `Банк і рахунок, з якого зроблено переказ: ${BLANK}.` },
      { t: 'sign', date: 'Дата: ____________', name: party },
    );
    return { kind, party, ops, message, blocks };
  });
}
