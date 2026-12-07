// Розбір запиту для екрана результату: строк відповіді, суть повідомлення банку
// й документи під кожну позначену ситуацію. Лише готує дані, нічого не малює.
import { analyzeRequest } from './request.js';
import { computeDeadline, ASSUMED_MIN_WORKDAYS, ASSUMED_MAX_WORKDAYS } from './deadline.js';
import { formatDate, plural } from './format.js';
import { DOCS, KIND_TEXT, TOPIC_TEXT, CHANNEL_TEXT, situationById, docSections } from './kb.js';
import { SOURCES, sourceLabel } from './sources.js';

const DAYS = ['день', 'дні', 'днів'];
const WORKDAYS = ['робочий день', 'робочі дні', 'робочих днів'];
const CALENDAR_DAYS = ['календарний день', 'календарні дні', 'календарних днів'];
const LEFT = ['лишився', 'лишилося', 'лишилося'];

const ADVICE_HURRY = 'Якщо не встигаєте зібрати всі документи, надішліть те, що вже є, і письмово попросіть банк продовжити строк.';
const ADVICE_OVERDUE = 'Надішліть відповідь якнайшвидше й письмово попросіть банк її прийняти.';
const ADVICE_CONFIRM = 'Відповідайте якнайшвидше й уточніть у банку, який строк він дав. Якщо строк уже минув, письмово попросіть банк прийняти відповідь.';
const NO_TEXT_TITLE = 'Розбір за ситуаціями, які ви позначили';
const NO_TEXT_NOTE = 'Тексту запиту немає, тож строк відповіді знайдіть у повідомленні банку й введіть вручну.';

export function sourceRef(id) {
  const source = SOURCES[id];
  if (!source) return null;
  return { id, label: sourceLabel(id), title: source.title, url: source.url };
}

function sourceRefs(ids) {
  return (ids || []).map(sourceRef).filter(Boolean);
}

// Строк береться з поля, яке заповнив користувач, а в режимі «auto» з тексту банку.
// Якщо банк строку не назвав, рахуємо типовий і позначаємо його як припущення.
function deadlineTerms(c) {
  const request = c.request;
  let mode = request.deadlineMode;
  let days = request.deadlineDays;
  let date = request.deadlineDate;
  let source = 'manual';

  if (mode === 'auto') {
    const found = analyzeRequest(request.text).deadline;
    if (found) {
      mode = found.mode;
      days = found.days ?? null;
      date = found.date ?? '';
      source = 'text';
    } else {
      mode = 'unknown';
    }
  }
  return { mode, days, date, source };
}

// День отримання запиту, який ще не настав, є опискою (найчастіше в році). Рахувати від нього строк не можна:
// сервіс показав би «відповісти треба не пізніше» на рік пізніше за справжній строк.
function receivedAhead(c, today) {
  return Boolean(c.request.received && today && c.request.received > today);
}

export function resolveDeadline(c, today) {
  const request = c.request;
  const { mode, days, date, source } = deadlineTerms(c);
  if (mode !== 'date' && receivedAhead(c, today)) return null;

  const result = computeDeadline({ received: request.received, mode, days, date, today });
  if (!result) return null;
  const counted = result.basis === 'workdays' || result.basis === 'calendar';
  return { ...result, source: result.assumed ? 'assumed' : source, days: counted ? days : null };
}

// Чого бракує, щоб порахувати строк. Порожній рядок означає, що всього достатньо.
function deadlineQuestion(c, today) {
  const { mode, days, date } = deadlineTerms(c);
  if (mode === 'date') return date ? '' : 'Вкажіть дату, яку назвав банк.';
  if ((mode === 'workdays' || mode === 'calendar') && !(Number.isInteger(days) && days >= 1)) return 'Вкажіть, скільки днів дав банк.';
  if (!c.request.received) return 'Вкажіть дату, коли ви отримали запит: сервіс порахує строк відповіді.';
  return receivedAhead(c, today) ? 'День, коли ви отримали запит, ще не настав: виправте дату, і сервіс порахує строк відповіді.' : '';
}

function basisLine(d) {
  if (d.basis === 'workdays') return `Банк дав ${d.days} ${plural(d.days, WORKDAYS)} від дати отримання запиту.`;
  if (d.basis === 'calendar') return `Банк дав ${d.days} ${plural(d.days, CALENDAR_DAYS)} від дати отримання запиту.`;
  return d.source === 'text' ? 'Цю дату назвав банк у своєму повідомленні.' : 'Цю дату ви вказали самі.';
}

// Банк строку не назвав: сервіс рахує за найкоротшим звичним строком і показує найдовший.
// Такий строк не є строком банку, тому сервіс ніде не каже про нього «строк минув».
function describeAssumed(d, today) {
  const date = formatDate(d.deadline);
  let tone = 'warn';
  let headline;
  let advice = ADVICE_HURRY;

  if (today > d.latest) {
    tone = 'danger';
    headline = `Навіть найдовший звичний строк відповіді минув ${formatDate(d.latest)}`;
    advice = ADVICE_OVERDUE;
  } else if (d.status === 'overdue') {
    headline = `Найкоротший звичний строк відповіді минув ${date}`;
    advice = ADVICE_CONFIRM;
  } else if (d.status === 'today') {
    headline = 'Найкоротший звичний строк відповіді спливає сьогодні';
  } else {
    if (d.status !== 'urgent') {
      tone = 'ok';
      advice = '';
    }
    headline = `Орієнтовно відповісти треба не пізніше ${date}: ${plural(d.daysLeft, LEFT)} ${d.daysLeft} ${plural(d.daysLeft, DAYS)}`;
  }

  const details = [
    'Банк не назвав строку, а закон його не встановлює: строк визначають правила самого банку. Уточніть його в банку.',
    `На практиці це найчастіше від ${ASSUMED_MIN_WORKDAYS} до ${ASSUMED_MAX_WORKDAYS} робочих днів (в одній із публікацій названо чотири). Сервіс рахує за найкоротшим строком, щоб ви не спізнилися; за найдовшим відповісти треба було б до ${formatDate(d.latest)}.`,
    'Святкові дні в розрахунку не враховано.',
  ];
  return { tone, headline, details, advice, src: ['dtkt_guide', 'unba'] };
}

export function describeDeadline(d, today) {
  if (!d) return null;
  if (d.assumed) return describeAssumed(d, today);
  const date = formatDate(d.deadline);
  let tone = 'ok';
  let headline;
  let advice = '';

  if (d.status === 'overdue') {
    tone = 'danger';
    headline = `Строк відповіді минув ${date}`;
    advice = ADVICE_OVERDUE;
  } else if (d.status === 'today') {
    tone = 'danger';
    headline = 'Відповісти треба сьогодні';
    advice = ADVICE_HURRY;
  } else {
    if (d.status === 'urgent') {
      tone = 'warn';
      advice = ADVICE_HURRY;
    }
    headline = `Відповісти треба не пізніше ${date}: ${plural(d.daysLeft, LEFT)} ${d.daysLeft} ${plural(d.daysLeft, DAYS)}`;
  }

  const details = [basisLine(d)];
  if (d.basis === 'workdays') details.push('Святкові дні в розрахунку не враховано.');
  if (d.safeBy !== d.deadline && d.safeBy >= today) {
    details.push(`${date} припадає на вихідний, тож надішліть відповідь не пізніше ${formatDate(d.safeBy)}.`);
  }

  return { tone, headline, details, advice, src: [] };
}

function docView(id) {
  const doc = DOCS[id];
  return { id, title: doc.title, where: doc.where, note: doc.note || '', weak: doc.weak === true };
}

function situationView(id) {
  const s = situationById(id);
  if (!s) return null;
  return {
    id: s.id,
    title: s.title,
    summary: s.summary,
    supported: s.supported !== false,
    refusal: s.refusal || '',
    honest: s.honest || '',
    tip: s.tip || '',
    // Переліки документів: один або, якщо вони залежать від напрямку операції, по одному на напрям.
    // sourceDocs — документи про джерело коштів: у кожного свої, усі одразу не потрібні.
    sections: s.supported === false ? [] : docSections(s).map((section) => ({
      label: section.label,
      docs: section.main.map(docView),
      sourceDocs: section.source.map(docView),
      extraDocs: section.extra.map(docView),
    })),
    sourceTitle: s.source ? s.source.title : '',
    sourceLead: s.source ? s.source.lead : '',
    avoid: s.avoid || [],
    facts: (s.facts || []).map((fact) => ({ text: fact.text, source: sourceRef(fact.src) })),
    sources: sourceRefs(s.src),
  };
}

// situations — ситуації, які людина позначила в розборі.
function suggestedLetters(kind, deadline, situations) {
  const letters = [];
  if (kind === 'block') letters.push('reason');
  if (kind === 'termination') letters.push('balance');
  if (deadline && (deadline.status === 'urgent' || deadline.status === 'today')) letters.push('extension');
  // Адвокатові з гонорарами банк часто пише про договори з клієнтами: повідомлення про таємницю називаємо одразу.
  // Коли саме воно потрібне, каже рядок самого листа.
  if (situations.includes('advocate')) letters.push('secrecy');
  return letters;
}

// Теми, які показує розбір. У листі про обмін криптовалюти літери «P2P» окремою темою не стають:
// про перекази з картки на картку там не йдеться, і поруч із попередженням така тема лише плутала б.
function shownTopics(topics) {
  return topics.includes('crypto') ? topics.filter((id) => id !== 'p2p') : topics;
}

export function buildAnalysis(c, today) {
  const textGiven = c.request.text.trim() !== '';
  const parsed = analyzeRequest(c.request.text);
  const situations = c.situations.map(situationView).filter(Boolean);
  const resolved = resolveDeadline(c, today);
  const deadline = resolved ? { ...resolved, ...describeDeadline(resolved, today) } : null;
  const kind = KIND_TEXT[parsed.kind];

  return {
    empty: !textGiven && situations.length === 0,
    textGiven,
    kind: parsed.kind,
    kindTitle: textGiven ? kind.title : NO_TEXT_TITLE,
    kindText: textGiven ? kind.text : NO_TEXT_NOTE,
    steps: textGiven ? kind.steps : [],
    kindSources: textGiven ? sourceRefs(kind.src) : [],
    topics: shownTopics(parsed.topics).map((id) => ({ id, title: TOPIC_TEXT[id].title, text: TOPIC_TEXT[id].text, warn: TOPIC_TEXT[id].warn === true, page: TOPIC_TEXT[id].page || null })),
    channels: parsed.channels.map((id) => CHANNEL_TEXT[id]),
    deadline,
    deadlineHint: deadline ? '' : deadlineQuestion(c, today),
    situations,
    hasUnsupported: situations.some((s) => !s.supported),
    canBuild: situations.some((s) => s.supported),
    suggest: suggestedLetters(parsed.kind, deadline, c.situations),
  };
}

// Теми, якими банк каже, яких пояснень чи документів чекає.
const ASKED_FOR = ['origin', 'operations', 'documents', 'income'];

// Чи доречно радити лист «Запит про причину обмеження». У ньому сказано, що банк не назвав, яких пояснень
// і документів чекає: якщо в тексті банку такий перелік є, лист був би неправдою, і сервіс його не радить.
// Без тексту банку сервіс цього не знає, тож радить лист разом з умовою, за якої він доречний.
export function reasonLetterFits(c) {
  const asked = analyzeRequest(c.request.text);
  return asked.empty || !ASKED_FOR.some((topic) => asked.topics.includes(topic));
}
