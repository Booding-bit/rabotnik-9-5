import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { bundle } from '../tools/bundle.mjs';
import { demoCase } from '../src/js/demo.js';
import { buildLetter } from '../src/js/letter.js';
import { buildDocx } from '../src/js/docx.js';
import { buildAnalysis } from '../src/js/analysis.js';

const PROBE = 'src/js/__probe.js';
const PROBE_SOURCE = `
import { demoCase } from './demo.js';
import { buildLetter } from './letter.js';
import { buildDocx } from './docx.js';
import { buildAnalysis } from './analysis.js';
const c = demoCase('person', '2026-11-28');
const blocks = buildLetter(c, { today: '2026-11-28' });
globalThis.probe = {
  letter: JSON.stringify(blocks),
  docx: Array.from(buildDocx(blocks, { title: 'Лист', date: '2026-11-28' })),
  headline: buildAnalysis(c, '2026-11-28').deadline.headline,
};
`;

test('the real modules of the service give the same result after bundling', () => {
  const code = bundle(PROBE, (file) => (file === PROBE ? PROBE_SOURCE : readFileSync(file, 'utf8')));
  const sandbox = { TextEncoder };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);

  const c = demoCase('person', '2026-11-28');
  const blocks = buildLetter(c, { today: '2026-11-28' });
  assert.equal(sandbox.probe.letter, JSON.stringify(blocks));
  assert.deepEqual([...sandbox.probe.docx], Array.from(buildDocx(blocks, { title: 'Лист', date: '2026-11-28' })));
  assert.equal(sandbox.probe.headline, buildAnalysis(c, '2026-11-28').deadline.headline);
  assert.ok(sandbox.probe.docx.length > 2000);
});
