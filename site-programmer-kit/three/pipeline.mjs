// Сжатие тестовой модели всеми вариантами + сводка в results/pipeline.json.
// Сначала: node make-models.mjs   Потом: node pipeline.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { stats } from './stats.mjs';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const GT = path.join(DIR, '..', 'node_modules', '.bin', 'gltf-transform');
const OBJ2GLTF = path.join(DIR, 'node_modules', '.bin', 'obj2gltf');
const M = (f) => path.join(DIR, 'public', 'models', f);
fs.mkdirSync(path.join(DIR, 'public', 'models'), { recursive: true });
fs.mkdirSync(path.join(DIR, 'results'), { recursive: true });
fs.mkdirSync(path.join(DIR, 'build'), { recursive: true });
fs.copyFileSync(path.join(DIR, 'src', 'ai-export.glb'), M('src.glb'));

const steps = [];
function run(name, cmd, args, out) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: DIR, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' } });
  const log = ((r.stdout || '') + (r.stderr || '')).trim().split('\n').filter((l) => /error|Error|✖/.test(l) && !/complete log/.test(l)).slice(-2).join(' | ');
  const step = { name, cmd: [path.basename(cmd), ...args.map((a) => a.replace(DIR + '/', ''))].join(' '), exit: r.status, seconds: (Date.now() - t0) / 1000, error: r.status ? log : undefined, out };
  steps.push(step);
  console.log(step.exit === 0 ? 'ok  ' : 'err ', name, step.seconds + 's', step.error || '');
}
const opt = (out, ...flags) => ['optimize', M('src.glb'), M(out), ...flags];

// OBJ: gltf-transform его не читает -> obj2gltf
run('gltf-transform-reads-obj', GT, ['inspect', 'src/obj/ai-export.obj']);
run('obj2gltf', OBJ2GLTF, ['-i', 'src/obj/ai-export.obj', '-o', M('from-obj.glb')], 'from-obj.glb');
// как в навыке: gltf-transform, текстуры в WebP (остальное по умолчанию)
run('asis-webp', GT, opt('asis-webp.glb', '--texture-compress', 'webp'), 'asis-webp.glb');
run('draco-webp', GT, opt('draco-webp.glb', '--compress', 'draco', '--texture-compress', 'webp'), 'draco-webp.glb');
run('meshopt-webp', GT, opt('meshopt-webp.glb', '--compress', 'meshopt', '--texture-compress', 'webp'), 'meshopt-webp.glb');
run('draco-webp-nosimplify', GT, opt('draco-webp-nosimp.glb', '--compress', 'draco', '--texture-compress', 'webp', '--simplify', 'false'), 'draco-webp-nosimp.glb');
run('draco-webp-1024', GT, opt('draco-webp-1024.glb', '--compress', 'draco', '--texture-compress', 'webp', '--texture-size', '1024'), 'draco-webp-1024.glb');
run('draco-webp-ratio25', GT, opt('draco-webp-r25.glb', '--compress', 'draco', '--texture-compress', 'webp', '--simplify-ratio', '0.25', '--simplify-error', '0.01'), 'draco-webp-r25.glb');
run('draco-avif', GT, opt('draco-avif.glb', '--compress', 'draco', '--texture-compress', 'avif'), 'draco-avif.glb');
run('from-obj-draco-webp', GT, ['optimize', M('from-obj.glb'), M('from-obj-draco-webp.glb'), '--compress', 'draco', '--texture-compress', 'webp'], 'from-obj-draco-webp.glb');
// KTX2 через CLI: нужна программа ktx (KTX-Software 4.4+)
run('etc1s-cli', GT, ['etc1s', M('src.glb'), path.join(DIR, 'build', 'etc1s-cli.glb')]);
run('uastc-cli', GT, ['uastc', M('src.glb'), path.join(DIR, 'build', 'uastc-cli.glb')]);
run('optimize-ktx2-cli', GT, opt('ktx2-cli.glb', '--compress', 'draco', '--texture-compress', 'ktx2'));
// KTX2 для проверки страницы: кодировщик basis в WASM (npm ktx2-encoder), затем Draco
run('etc1s-wasm', process.execPath, ['ktx2-variant.mjs', M('src.glb'), path.join(DIR, 'build', 'etc1s-raw.glb'), 'etc1s']);
run('draco-etc1s', GT, ['optimize', path.join(DIR, 'build', 'etc1s-raw.glb'), M('draco-etc1s.glb'), '--compress', 'draco', '--texture-compress', 'false'], 'draco-etc1s.glb');
run('uastc-wasm', process.execPath, ['ktx2-variant.mjs', M('src.glb'), path.join(DIR, 'build', 'uastc-raw.glb'), 'uastc']);
run('draco-uastc', GT, ['optimize', path.join(DIR, 'build', 'uastc-raw.glb'), M('draco-uastc.glb'), '--compress', 'draco', '--texture-compress', 'false'], 'draco-uastc.glb');
// имя пакета: «gltf-transform» без scope в npm нет (нужна сеть до registry.npmjs.org)
run('npx-unscoped-name', 'npm', ['exec', '--yes', '--package=gltf-transform', '--', 'gltf-transform', '--version']);
run('npx-scoped-name', 'npm', ['exec', '--yes', '--package=@gltf-transform/cli', '--', 'gltf-transform', '--version']);

fs.copyFileSync(M('draco-webp.glb'), M('model.glb')); // модель для страницы

const files = ['src.glb', ...steps.filter((s) => s.out && s.exit === 0).map((s) => s.out)];
const table = [];
for (const f of files) table.push(await stats(M(f)));
const objMb = +(fs.statSync(path.join(DIR, 'src', 'obj', 'ai-export.obj')).size / 1048576).toFixed(2);
fs.writeFileSync(path.join(DIR, 'results', 'pipeline.json'), JSON.stringify({ steps, objMb, models: table }, null, 1));
for (const t of table) console.log(t.file.padEnd(26), String(t.mb).padStart(6), 'MB  gzip', String(t.gzipMb).padStart(6), ' tris', String(t.triangles).padStart(7), ' tex', t.textures.map((x) => `${x.mime.split('/')[1]} ${x.size} ${x.kb}KB`).join(','), ' ', t.extensions.join(','));
