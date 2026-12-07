// Шматки розмітки, спільні для сторінок ситуацій і розділів «Для кого»:
// переліки документів, факти з посиланням на джерело, перелік джерел із датами читання, заклик до дії.

import { DOCS } from '../js/kb.js';
import { SOURCES, sourceLabel, checkedText } from '../js/sources.js';
import { esc } from '../js/blocks.js';

export function sourceItems(ids) {
  return ids
    .filter((id) => SOURCES[id])
    .map((id) => `<li><a href="${esc(SOURCES[id].url)}" rel="noopener noreferrer" target="_blank">${esc(SOURCES[id].title)}</a> (${esc(sourceLabel(id))})</li>`)
    .join('');
}

export function docItems(ids) {
  return ids
    .map((id) => {
      const doc = DOCS[id];
      const weak = doc.weak ? ' <span class="tag tag--warn">слабке підтвердження</span>' : '';
      return `<li><strong>${esc(doc.title)}</strong>${weak}<br><span class="muted">${esc(doc.where)}${doc.note ? ` ${esc(doc.note)}` : ''}</span></li>`;
    })
    .join('');
}

// Факт і сторінка, з якої його взято: назва видання з датою публікації веде на саму сторінку.
export function factItems(facts) {
  return facts
    .map((fact) => `<li>${esc(fact.text)}${SOURCES[fact.src] ? ` <span class="small muted">(<a href="${esc(SOURCES[fact.src].url)}" rel="noopener noreferrer" target="_blank">${esc(sourceLabel(fact.src))}</a>)</span>` : ''}</li>`)
    .join('');
}

// Перелік джерел сторінки з датами, коли їх востаннє перечитували.
export function sourcesBlock(ids) {
  if (!ids.length) return '';
  return `<h2>Джерела</h2><ul class="source-list">${sourceItems(ids)}</ul><p class="small muted">Сторінки перечитано ${esc(checkedText(ids))}. Вимоги банків змінюються, тож звіряйтеся з повідомленням свого банку.</p>`;
}

// pick — ситуація, про яку ця сторінка: кнопка несе її до розбору, і там вона вже позначена.
export function ctaCard(text = 'Вставте текст повідомлення банку: сервіс покаже строк, пояснить запит і допоможе скласти лист-пояснення з ваших слів.', pick = '') {
  return `<div class="cta">
<h2>Складіть свою відповідь банку</h2>
<p>${text}</p>
<p><a class="btn" href="{{link:rozbir/}}"${pick ? ` data-pick="${esc(pick)}"` : ''}>Розібрати мій запит безкоштовно</a></p>
</div>`;
}
