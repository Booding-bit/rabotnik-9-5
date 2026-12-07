// Зразки документів для перевірки поза браузером: node tools/make-sample.mjs <тека>
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { demoCase } from '../src/js/demo.js';
import { buildLetter, buildChecklistDoc } from '../src/js/letter.js';
import { buildPayerRequests } from '../src/js/payer.js';
import { buildExtra, EXTRA_LETTERS } from '../src/js/extra.js';
import { buildDocx } from '../src/js/docx.js';

const out = process.argv[2];
if (!out) throw new Error('Вкажіть теку для зразків');
mkdirSync(out, { recursive: true });
const today = process.argv[3] || '2026-11-28';
const save = (name, blocks) => writeFileSync(join(out, `${name}.docx`), buildDocx(blocks, { title: name, date: today }));

const person = demoCase('person', today);
person.withTable = true;
save('letter-person', buildLetter(person, { today }));
save('letter-fop', buildLetter(demoCase('fop', today), { today }));
save('checklist', buildChecklistDoc(person, { today, deadline: { deadline: '2026-12-02', assumed: false } }));
const payers = buildPayerRequests(person);
save('payer', payers.flatMap((request, index) => (index ? [{ t: 'pagebreak' }, ...request.blocks] : request.blocks)));
for (const letter of EXTRA_LETTERS) {
  save(`extra-${letter.id}`, buildExtra(letter.id, person, {
    blockedSince: '2026-11-10', until: '2026-12-09', reason: 'довідку з Пенсійного фонду ще не сформовано', partial: true,
    date: '2026-12-01', items: [{ question: 'Чому перекази надходять щомісяця?', answer: 'Мати допомагає мені з оплатою оренди житла' }],
    attachments: ['Довідка з місця роботи про доходи'], sentOn: '2026-11-14', sentHow: 'у чаті підтримки',
    problem: 'Через обмеження не можу сплатити оренду житла', decisionDate: '2026-11-20', toBank: 'АТ «Ощадбанк»', toAccount: 'UA111111111111111111111111111',
  }, { today }));
}
console.log('saved to', out);
