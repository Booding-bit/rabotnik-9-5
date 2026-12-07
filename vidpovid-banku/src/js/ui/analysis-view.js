// Екран безкоштовного розбору: строк відповіді, суть запиту, документи під кожну ситуацію.
import { esc } from '../blocks.js';
import { buildAnalysis, sourceRef } from '../analysis.js';
import { situationsFor, situationById, DONTS } from '../kb.js';
import { EXTRA_LETTERS } from '../extra.js';
import { caseHasContent } from '../case.js';
import { todayIso, orList } from '../format.js';
import { createView } from './view.js';
import { getCase, applyField } from './state.js';
import { linkTo, takePick, toast } from './platform.js';
import { textareaField, inputField, selectField, segField, sourceLinks } from './html.js';
import { WHO_OPTIONS, openLetter, tierTag, pastDate, PAST_CHECK, refusalNextHtml, switchNote, goToTarget } from './parts.js';
import { dataBox, dataActions } from './data-box.js';

const DEADLINE_MODES = [
  { value: 'auto', label: 'Знайти строк у тексті банку' },
  { value: 'workdays', label: 'Банк дав кілька робочих днів' },
  { value: 'calendar', label: 'Банк дав кілька календарних днів' },
  { value: 'date', label: 'Банк назвав конкретну дату' },
  { value: 'unknown', label: 'Банк не назвав строк' },
];

function deadlineCard(a) {
  if (!a.deadline) return `<div class="deadline deadline--none"><p>${esc(a.deadlineHint)}</p></div>`;
  const d = a.deadline;
  const sources = sourceLinks(d.src.map(sourceRef).filter(Boolean));
  return `<div class="deadline${d.tone === 'ok' ? '' : ` deadline--${d.tone}`}">
<p class="deadline__headline">${esc(d.headline)}</p>
<ul>${d.details.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
${d.advice ? `<p><strong>${esc(d.advice)}</strong></p>` : ''}
${sources}
</div>`;
}

// Посилання на сторінку сайту, написану для тих, кого стосується тема (публічним службовцям — про їхній статус).
function topicPage(topic) {
  return topic.page ? ` Докладніше: <a href="${esc(linkTo(topic.page.path))}" id="topic-page-${esc(topic.id)}">${esc(topic.page.label)}</a>.` : '';
}

function resultHtml(c) {
  const a = buildAnalysis(c, todayIso());
  if (a.empty) {
    return '<div class="notice notice--info"><p>Вставте текст повідомлення банку або позначте нижче, про які операції йдеться. Розбір з’явиться тут.</p></div>';
  }
  const parts = [deadlineCard(a)];
  // Тема-попередження (банк згадав криптовалюту) стоїть окремо й першою, одразу після строку: вона міняє те,
  // що людині робити далі, і під порадою «Напишіть лист-пояснення» її легко було пропустити.
  // Тут же сказано, де шукати юриста і що можна зробити, поки його шукають.
  for (const topic of a.topics.filter((item) => item.warn)) {
    parts.push(`<div class="notice notice--warn" id="analysis-${esc(topic.id)}"><p class="notice__title">${esc(topic.title)}</p><p>${esc(topic.text)}</p>${refusalNextHtml(c)}</div>`);
  }
  parts.push(`<section class="card stack" id="analysis-kind">
<h3>${esc(a.kindTitle)}</h3>
<p>${esc(a.kindText)}</p>
${a.steps.length ? `<ol>${a.steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>` : ''}
${sourceLinks(a.kindSources)}
</section>`);
  const topics = a.topics.filter((item) => !item.warn);
  if (topics.length || a.channels.length) {
    parts.push(`<section class="card stack" id="analysis-topics">
<h3>Про що питає банк</h3>
${topics.length ? `<dl class="kv">${topics.map((topic) => `<dt>${esc(topic.title)}</dt><dd>${esc(topic.text)}${topicPage(topic)}</dd>`).join('')}</dl>` : ''}
${a.channels.length ? `<p><strong>Куди надсилати відповідь:</strong> ${esc(orList(a.channels))}.</p>` : ''}
</section>`);
  }
  return parts.join('\n');
}

function docItem(doc) {
  return `<div class="doc-item">
<p class="doc-item__title">${esc(doc.title)}${doc.weak ? ' <span class="tag tag--warn">слабке підтвердження</span>' : ''}</p>
<p class="doc-item__where">Де взяти: ${esc(doc.where)}</p>
${doc.note ? `<p class="doc-item__note">${esc(doc.note)}</p>` : ''}
</div>`;
}

// Один перелік документів ситуації. Якщо їх два (надходження і списання), кожен має підзаголовок і власну розгортку.
function docsSection(s, section, index, view) {
  const key = `more-${s.id}${index ? `-${index}` : ''}`;
  const source = section.sourceDocs.length
    ? `<h4>${esc(s.sourceTitle)}</h4>
<p>${esc(s.sourceLead)}</p>
<div>${section.sourceDocs.map(docItem).join('')}</div>`
    : '';
  const main = section.docs.length > 1 ? 'головні документи' : 'головний документ';
  return `<h4>${section.label ? `${esc(section.label)}: ${main}` : main[0].toUpperCase() + main.slice(1)}</h4>
<div>${section.docs.map(docItem).join('')}</div>
${source}
${section.extraDocs.length ? `<details class="more" data-open="${esc(key)}"${view.local[key] ? ' open' : ''}><summary>Ще документи, які можуть знадобитися: ${section.extraDocs.length}</summary><div>${section.extraDocs.map(docItem).join('')}</div></details>` : ''}`;
}

// warned — попередження про криптовалюту вже стоїть угорі розбору: там сказано, де шукати юриста
// і що зробити вже зараз, тож картка відмови цього не повторює.
function situationCard(c, s, view, warned) {
  if (!s.supported) {
    return `<section class="card stack" id="sit-card-${esc(s.id)}">
<h3>${esc(s.title)}</h3>
<div class="notice notice--warn"><p class="notice__title">Сервіс не розбирає такі випадки</p><p>${esc(s.refusal)}</p>${warned ? '' : refusalNextHtml(c)}</div>
</section>`;
  }
  const facts = s.facts.map((fact) => `<li>${esc(fact.text)}${fact.source ? ` <span class="small muted">(<a href="${esc(fact.source.url)}" rel="noopener noreferrer" target="_blank">${esc(fact.source.label)}</a>)</span>` : ''}</li>`);
  if (s.tip) facts.push(`<li>${esc(s.tip)}</li>`);
  return `<section class="card stack" id="sit-card-${esc(s.id)}">
<h3>${esc(s.title)}</h3>
<p>${esc(s.summary)}</p>
${s.honest ? `<div class="notice notice--warn"><p class="notice__title">Чесно про цю ситуацію</p><p>${esc(s.honest)}</p></div>` : ''}
${s.sections.map((section, index) => docsSection(s, section, index, view)).join('\n')}
${s.avoid.length ? `<h4>Чого не варто робити</h4><ul>${s.avoid.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}
${facts.length ? `<h4>Варто знати</h4><ul>${facts.join('')}</ul>` : ''}
${sourceLinks(s.sources)}
</section>`;
}

function nextHtml(c) {
  const a = buildAnalysis(c, todayIso());
  const parts = [];
  if (a.suggest.length) {
    const items = a.suggest.map((id) => {
      const letter = EXTRA_LETTERS.find((item) => item.id === id);
      return `<li><a href="${esc(linkTo('lysty/', id))}" data-action="letter" data-letter="${esc(id)}">${esc(letter.title)}</a>. ${esc(letter.when)}${tierTag(letter)}</li>`;
    });
    parts.push(`<div class="notice notice--info" id="analysis-suggest"><p class="notice__title">Може знадобитися вже зараз</p><ul>${items.join('')}</ul></div>`);
  }
  if (a.canBuild) {
    parts.push(`<section class="card card--soft stack">
<h2>Далі: пакет відповіді</h2>
<p>Опишіть операції своїми словами. Сервіс складе лист-пояснення, перелік документів і, якщо є кого просити, запити до платників.</p>
<p><a class="btn" id="analysis-next" href="${esc(linkTo('servis/'))}">Скласти пакет відповіді</a></p>
</section>`);
  }
  return parts.join('\n');
}

function deadlineControls(c) {
  const r = c.request;
  const needsDays = r.deadlineMode === 'workdays' || r.deadlineMode === 'calendar';
  return `<div class="form-grid form-grid--2">
${selectField({ id: 'req-deadline-mode', label: 'Строк відповіді', bind: 'request.deadlineMode', value: r.deadlineMode, options: DEADLINE_MODES })}
${needsDays ? inputField({ id: 'req-deadline-days', label: 'Скільки днів дав банк', bind: 'request.deadlineDays', value: r.deadlineDays, type: 'number', inputmode: 'numeric', min: 1, max: 90 }) : ''}
${r.deadlineMode === 'date' ? inputField({ id: 'req-deadline-date', label: 'Дата, яку назвав банк', bind: 'request.deadlineDate', value: r.deadlineDate, type: 'date' }) : ''}
</div>`;
}

function render(c, view) {
  const a = buildAnalysis(c, todayIso());
  const choices = situationsFor(c.who).map((s) => `<label class="choice"><input type="checkbox" id="sit-${esc(s.id)}" data-bind="situations.${esc(s.id)}"${c.situations.includes(s.id) ? ' checked' : ''}><span class="choice__body"><strong>${esc(s.title)}</strong><span class="choice__hint">${esc(s.hint)}</span></span></label>`);

  return `<div class="stack stack--loose">
<section class="card stack">
<h2>Повідомлення банку</h2>
${textareaField({
    id: 'req-text',
    label: 'Що написав банк',
    bind: 'request.text',
    value: c.request.text,
    size: 'tall',
    maxlength: 20000,
    placeholder: 'Вставте сюди текст повідомлення із застосунку банку або листа',
    hint: 'Текст обробляється у вашому браузері й нікуди не надсилається. Якщо тексту немає, просто позначте ситуації нижче.',
  })}
<div class="form-grid form-grid--2">
${inputField({ id: 'req-received', label: 'Коли ви отримали запит', bind: 'request.received', value: c.request.received, ...pastDate(c.request.received) })}
${segField({ legend: 'Рахунок, про який питає банк', idPrefix: 'req-who', bind: 'who', value: c.who, options: WHO_OPTIONS })}
</div>
${switchNote(c, { outside: true })}
${deadlineControls(c)}
</section>

<div class="stack" id="analysis-result" data-live="result" aria-live="polite">${resultHtml(c)}</div>

<section class="card stack">
<h2>Про які операції питає банк</h2>
<p class="muted">Позначте все, що стосується вашого запиту. Для кожної ситуації сервіс покаже документи й підкаже, де їх узяти.</p>
<div class="choices">${choices.join('')}</div>
</section>

${a.situations.map((s) => situationCard(c, s, view, a.topics.some((topic) => topic.warn))).join('\n')}

<div class="stack" data-live="next">${nextHtml(c)}</div>

<details class="more" data-open="donts"${view.local.donts ? ' open' : ''}>
<summary>Чого не варто робити у відповіді банку</summary>
<ul>${DONTS.map((item) => `<li>${esc(item.text)}</li>`).join('')}</ul>
</details>
${dataBox(view)}
</div>`;
}

const actions = {
  ...dataActions(),
  // Запам'ятовуємо, який лист відкрити на сторінці листів, і йдемо за посиланням.
  letter: openLetter,
};

// Людина прийшла зі сторінки ситуації: ця ситуація вже позначена, шукати її в переліку вдруге не треба.
// Приклад із вигаданими даними не чіпаємо. Тип рахунку міняємо лише в порожній справі:
// розпочату відповідь для особистого рахунку сторінка підприємця на рахунок ФОП не переробляє.
function applyPick() {
  const s = situationById(takePick());
  if (!s || s.supported === false) return;
  const c = getCase();
  if (c.demo) return;
  if (!s.who.includes(c.who)) {
    if (caseHasContent(c)) return;
    applyField('who', s.who[0]);
  }
  if (getCase().situations.includes(s.id)) return;
  applyField(`situations.${s.id}`, true);
  toast(`Позначено ситуацію «${s.title}»: документи під неї вже в розборі.`);
}

export function analysisView(el) {
  return createView(el, {
    render,
    actions,
    live: { result: resultHtml, next: nextHtml },
    checks: PAST_CHECK,
    // Сюди ведуть і сторінки ситуацій (позначити ситуацію), і «Виправити» з перевірки (поставити курсор у поле).
    onOpen: () => {
      applyPick();
      goToTarget();
    },
  });
}
