import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomNote, textareaField, inputField } from '../src/js/ui/html.js';

const FULL = 'Поле заповнене: більше тексту воно не вмістить. Якщо ви вставляли довший текст, перевірте, чи він не обірвався.';

// Знахідка перевірки: довгий текст обрізався мовчки. Поле попереджає заздалегідь і каже, коли місце скінчилося.
test('a long field says how much room is left only when the room is running out', () => {
  assert.deepEqual(roomNote('', 1000), { left: '', full: '' });
  assert.deepEqual(roomNote('я'.repeat(899), 1000), { left: '', full: '' });
  assert.deepEqual(roomNote('я'.repeat(900), 1000), { left: 'Залишилося 100 знаків із 1000.', full: '' });
  assert.equal(roomNote('я'.repeat(998), 1000).left, 'Залишилося 2 знаки із 1000.');
  assert.equal(roomNote('я'.repeat(999), 1000).left, 'Залишився 1 знак із 1000.');
  assert.equal(roomNote('я'.repeat(979), 1000).left, 'Залишився 21 знак із 1000.');
  assert.deepEqual(roomNote('я'.repeat(1000), 1000), { left: '', full: FULL });
  assert.deepEqual(roomNote('я'.repeat(1200), 1000), { left: '', full: FULL });
  // У короткому полі попередження з'являється не раніше, ніж за двадцять знаків до межі.
  assert.equal(roomNote('я'.repeat(39), 60).left, '');
  assert.equal(roomNote('я'.repeat(40), 60).left, 'Залишилося 20 знаків із 60.');
  // Поле без межі нічого не каже.
  assert.deepEqual(roomNote('я'.repeat(5000), 0), { left: '', full: '' });
  assert.deepEqual(roomNote('я'.repeat(5000), -1), { left: '', full: '' });
});

// Частина браузерів рахує перехід на новий рядок за два знаки. Рахуємо так само суворо:
// краще попередити на кілька знаків раніше, ніж показувати залишок, якого вже не набрати.
test('a line break counts as two characters, as the strictest browsers count it', () => {
  assert.equal(roomNote(`${'я'.repeat(948)}\n\n`, 1000).left, 'Залишилося 48 знаків із 1000.');
  assert.equal(roomNote(`${'я'.repeat(996)}\n\n`, 1000).full, FULL);
});

test('a textarea carries a place for the remaining room and a place for the notice that it is full', () => {
  const near = textareaField({ id: 'note', label: 'Текст', bind: 'extraNote', value: 'я'.repeat(950) });
  assert.match(near, /<p class="field__hint" id="note-count">Залишилося 50 знаків із 1000\.<\/p>/);
  // Місце для повідомлення є завжди й ніколи не ховається: інакше програма читання з екрана не почує, що воно з'явилося.
  assert.match(near, /<p class="field__full" id="note-full" role="status"><\/p>/);
  assert.match(near, /aria-describedby="note-count"/);
  assert.match(near, /maxlength="1000"/);

  const empty = textareaField({ id: 'note', label: 'Текст', bind: 'extraNote', value: '', hint: 'Підказка', maxlength: 600 });
  assert.match(empty, /<p class="field__hint" id="note-count" hidden><\/p>/);
  assert.match(empty, /aria-describedby="note-hint note-count"/);
  assert.match(empty, /maxlength="600"/);

  const full = textareaField({ id: 'note', label: 'Текст', value: 'я'.repeat(1000) });
  assert.match(full, /<p class="field__hint" id="note-count" hidden><\/p>/);
  assert.match(full, /<p class="field__full" id="note-full" role="status">Поле заповнене: більше тексту воно не вмістить\./);
});

test('a field with a format check carries the name of the check and a place for the remark', () => {
  const bad = inputField({ id: 'tax', label: 'РНОКПП', bind: 'profile.taxId', value: '123', check: 'taxid', error: 'У РНОКПП має бути 10 цифр.' });
  assert.match(bad, /data-check="taxid"/);
  assert.match(bad, /aria-invalid="true"/);
  assert.match(bad, /<p class="field__error" id="tax-error" role="alert">У РНОКПП має бути 10 цифр\.<\/p>/);
  const fine = inputField({ id: 'tax', label: 'РНОКПП', bind: 'profile.taxId', value: '3012345678', check: 'taxid', error: '' });
  assert.match(fine, /data-check="taxid"/);
  assert.equal(fine.includes('aria-invalid'), false);
  assert.match(fine, /<p class="field__error" id="tax-error" role="alert" hidden><\/p>/);
  // Поле без перевірки позначки не має.
  assert.equal(inputField({ id: 'name', label: 'Ім’я', value: '' }).includes('data-check'), false);
});
