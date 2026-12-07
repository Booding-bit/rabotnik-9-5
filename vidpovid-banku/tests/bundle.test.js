import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bundle } from '../tools/bundle.mjs';

function reader(files) {
  return (path) => {
    if (!Object.hasOwn(files, path)) throw new Error(`no such file: ${path}`);
    return files[path];
  };
}

function run(files, entry = 'main.js') {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(bundle(entry, reader(files)), sandbox);
  return sandbox;
}

test('two modules become one script that runs', () => {
  const out = run({
    'main.js': "import { double } from './math.js';\nglobalThis.result = double(21);\n",
    'math.js': 'export function double(x) { return x * 2; }\n',
  });
  assert.equal(out.result, 42);
});

test('a shared module is evaluated once and keeps one state', () => {
  const out = run({
    'main.js': "import { a } from './a.js';\nimport { b } from './b.js';\nglobalThis.result = a() + b();\n",
    'a.js': "import { count } from './shared.js';\nexport function a() { return count(); }\n",
    'b.js': "import { count } from './shared.js';\nexport function b() { return count(); }\n",
    'shared.js': 'globalThis.loads = (globalThis.loads || 0) + 1;\nlet n = 0;\nexport function count() { n += 1; return n; }\n',
  });
  assert.equal(out.result, 3);
  assert.equal(out.loads, 1);
});

test('renamed and multi-line imports, constants, classes and async functions work', () => {
  const out = run({
    'main.js': "import {\n  VALUE as V,\n  Box,\n  later,\n} from './lib/things.js';\nglobalThis.result = [V, new Box(2).twice(), typeof later];\n",
    'lib/things.js': 'export const VALUE = 7;\nexport class Box { constructor(n) { this.n = n; } twice() { return this.n * 2; } }\nexport async function later() { return 1; }\n',
  });
  assert.deepEqual([...out.result], [7, 4, 'function']);
});

test('a module in a folder can import from the parent folder', () => {
  const out = run({
    'src/main.js': "import { view } from './ui/view.js';\nglobalThis.result = view();\n",
    'src/ui/view.js': "import { name } from '../data.js';\nexport function view() { return `hi ${name}`; }\n",
    'src/data.js': "export const name = 'there';\n",
  }, 'src/main.js');
  assert.equal(out.result, 'hi there');
});

test('private names of different modules do not collide', () => {
  const out = run({
    'main.js': "import { one } from './one.js';\nimport { two } from './two.js';\nconst helper = 100;\nglobalThis.result = one() + two() + helper;\n",
    'one.js': 'const helper = 1;\nexport function one() { return helper; }\n',
    'two.js': 'const helper = 2;\nexport function two() { return helper; }\n',
  });
  assert.equal(out.result, 103);
});

test('the bundle runs in strict mode and leaks nothing into the page', () => {
  const out = run({ 'main.js': "const secret = 1;\nlet failed = false;\ntry { undeclared = 1; } catch { failed = true; }\nglobalThis.result = failed;\n" });
  assert.equal(out.result, true);
  assert.equal('secret' in out, false);
});

test('a circular import is refused with the names of the files', () => {
  assert.throws(
    () => bundle('main.js', reader({
      'main.js': "import { a } from './a.js';\nglobalThis.x = a;\n",
      'a.js': "import { b } from './b.js';\nexport const a = b;\n",
      'b.js': "import { a } from './a.js';\nexport const b = a;\n",
    })),
    /a\.js.*b\.js|b\.js.*a\.js/,
  );
});

test('an import of a name that the module does not export is caught at build time', () => {
  assert.throws(
    () => bundle('main.js', reader({
      'main.js': "import { doubel } from './math.js';\nglobalThis.x = doubel;\n",
      'math.js': 'export function double(x) { return x * 2; }\n',
    })),
    /doubel.*math\.js/,
  );
});

test('a missing file is reported together with the module that asked for it', () => {
  assert.throws(
    () => bundle('main.js', reader({ 'main.js': "import { x } from './nope.js';\nglobalThis.x = x;\n" })),
    /nope\.js.*main\.js|main\.js.*nope\.js/,
  );
});

test('syntax the bundler does not understand is refused instead of being silently broken', () => {
  const cases = {
    'export default 1;\n': /default/,
    "import thing from './x.js';\n": /main\.js/,
    "import * as all from './x.js';\n": /main\.js/,
    "import './x.js';\n": /main\.js/,
    'const a = 1;\nexport { a };\n': /main\.js/,
    "export * from './x.js';\n": /main\.js/,
    'export let counter = 0;\n': /main\.js/,
    "const later = import('./x.js');\n": /main\.js/,
  };
  for (const [source, pattern] of Object.entries(cases)) {
    assert.throws(() => bundle('main.js', reader({ 'main.js': source, 'x.js': 'export const x = 1;\n' })), pattern, source);
  }
});

test('the word import inside a text or a comment is left alone', () => {
  const out = run({
    'main.js': "// import { nothing } from './nowhere.js';\nconst text = 'an import from abroad';\nglobalThis.result = text;\n",
  });
  assert.equal(out.result, 'an import from abroad');
});
