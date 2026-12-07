// Форма на головній сторінці: текст банку, дата отримання запиту і тип рахунку.
import { esc } from '../blocks.js';
import { caseHasContent } from '../case.js';
import { demoCase } from '../demo.js';
import { todayIso } from '../format.js';
import { createView } from './view.js';
import { getCase, openExample, flush } from './state.js';
import { go, linkTo } from './platform.js';
import { textareaField, inputField, segField } from './html.js';
import { WHO_OPTIONS, pastDate, PAST_CHECK, switchNote } from './parts.js';

function render(c, view) {
  const resume = caseHasContent(c) && !c.demo;
  const resumeLink = c.ops.length ? linkTo('servis/', 'operatsii') : linkTo('rozbir/');
  return `<div class="stack">
<h2>Почніть із повідомлення банку</h2>
${textareaField({
    id: 'start-text',
    label: 'Що написав банк',
    bind: 'request.text',
    value: c.request.text,
    size: 'tall',
    maxlength: 20000,
    placeholder: 'Вставте сюди текст повідомлення із застосунку банку або листа',
  })}
${view.local.empty ? '<p class="field__hint" id="start-error" role="alert"><strong>Вставте текст повідомлення банку. Якщо тексту немає, натисніть «Тексту під рукою немає».</strong></p>' : ''}
<div class="form-grid form-grid--2">
${inputField({ id: 'start-received', label: 'Коли ви отримали запит', bind: 'request.received', value: c.request.received, ...pastDate(c.request.received) })}
${segField({ legend: 'Рахунок, про який питає банк', idPrefix: 'start-who', bind: 'who', value: c.who, options: WHO_OPTIONS })}
</div>
${switchNote(c, { outside: true })}
<div class="btn-row">
<button class="btn" type="button" id="start-go" data-action="go">Розібрати запит</button>
<button class="btn btn--quiet" type="button" id="start-skip" data-action="skip">Тексту під рукою немає</button>
</div>
<p class="field__hint">Текст обробляється у вашому браузері й нікуди не надсилається.</p>
${resume ? `<p><a id="start-continue" href="${esc(resumeLink)}">Продовжити розпочату відповідь</a></p>` : ''}
${c.demo ? '' : demoOffer(resume, view.local.demoRefused === true)}
</div>`;
}

// Приклад займає місце справи. Розпочату відповідь сервіс на цей час відкладає, і людина має знати про це ще до натискання.
function demoOffer(resume, refused) {
  const hint = resume ? '<p class="field__hint" id="start-demo-hint">Вашу розпочату відповідь сервіс відкладе й поверне, щойно ви закриєте приклад.</p>' : '';
  const note = refused ? '<p class="field__hint" id="start-demo-refused" role="alert" tabindex="-1"><strong>Приклад не відкрито: браузер не зберігає дані сайту, тож приклад затер би введене вами. Відкрийте приклад в іншому браузері або спершу завершіть свою відповідь.</strong></p>' : '';
  return `<div class="stack stack--tight"><p><button class="btn btn--quiet" type="button" id="start-demo" data-action="demo"${resume ? ' aria-describedby="start-demo-hint"' : ''}>Подивитися на прикладі</button></p>${hint}${note}</div>`;
}

const actions = {
  go(target, view) {
    if (!getCase().request.text.trim()) {
      view.local.empty = true;
      view.render();
      const field = document.getElementById('start-text');
      if (field) field.focus();
      return;
    }
    flush();
    go('rozbir/');
  },
  skip() {
    flush();
    go('rozbir/');
  },
  demo(target, view) {
    if (!openExample(demoCase(getCase().who, todayIso()), view)) {
      view.local.demoRefused = true;
      view.render();
      const note = document.getElementById('start-demo-refused');
      if (note) note.focus();
      return;
    }
    flush();
    go('rozbir/');
  },
};

export function startView(el) {
  return createView(el, { render, actions, checks: PAST_CHECK });
}
