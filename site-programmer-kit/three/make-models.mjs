// Тестовая модель «как из Image-to-3D»: ~307k треугольников, UV-атлас из 64 островов,
// запечённая текстура цвета 2048x2048 PNG. Пишет src/ai-export.glb и src/obj/ai-export.{obj,mtl} + texture.png
// Запуск: node make-models.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';

const OUT = path.join(path.dirname(new URL(import.meta.url).pathname), 'src');
fs.mkdirSync(path.join(OUT, 'obj'), { recursive: true });

// --- шум ---
function hash3(i, j, k) {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v),
    w);
}
function fbm(x, y, z, oct = 4) {
  let a = 0.5, f = 1, s = 0;
  for (let o = 0; o < oct; o++) { s += a * vnoise(x * f + o * 17.1, y * f, z * f); f *= 2.03; a *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}

// --- поверхность: торический узел (2,3) с «корочкой» ---
const P = 2, Q = 3, RAD = 1, TUBE = 0.36;
function curve(t, o) {
  const cu = Math.cos(t), su = Math.sin(t), qp = (Q / P) * t, cs = Math.cos(qp);
  o[0] = RAD * (2 + cs) * 0.5 * cu; o[1] = RAD * (2 + cs) * su * 0.5; o[2] = RAD * Math.sin(qp) * 0.5;
}
const p1 = [0, 0, 0], p2 = [0, 0, 0];
function surface(u, v, out) {
  const t = u * P * Math.PI * 2;
  curve(t, p1); curve(t + 0.01, p2);
  const T = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
  let N = [p2[0] + p1[0], p2[1] + p1[1], p2[2] + p1[2]];
  const B = cross(T, N); N = cross(B, T); norm(B); norm(N);
  const a = v * Math.PI * 2, cx = -TUBE * Math.cos(a), cy = TUBE * Math.sin(a);
  const bx = p1[0] + cx * N[0] + cy * B[0], by = p1[1] + cx * N[1] + cy * B[1], bz = p1[2] + cx * N[2] + cy * B[2];
  const d = [bx - p1[0], by - p1[1], bz - p1[2]]; norm(d);
  const disp = 0.05 * (fbm(bx * 2.5, by * 2.5, bz * 2.5) - 0.5) + 0.012 * (vnoise(bx * 18, by * 18, bz * 18) - 0.5);
  out[0] = bx + d[0] * disp; out[1] = by + d[1] * disp; out[2] = bz + d[2] * disp;
  return d;
}
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a; }

// цвет (альбедо) точки поверхности
function albedo(x, y, z, u, v) {
  const g = [0.86, 0.62, 0.30], r = [0.62, 0.30, 0.15];
  const k = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 3);
  let c = [g[0] + (r[0] - g[0]) * k, g[1] + (r[1] - g[1]) * k, g[2] + (r[2] - g[2]) * k];
  const band = Math.abs(((u * 48) % 1) - 0.5) < 0.06 ? 0.72 : 1; // слои, как у круассана
  const crust = 0.72 + 0.56 * fbm(x * 6, y * 6, z * 6, 3);
  const speck = (vnoise(x * 60, y * 60, z * 60) - 0.5) * 0.14;
  c = c.map((ch) => ch * band * crust + speck);
  for (let m = 0; m < 6; m++) { // синие метки — видно, если UV перевёрнуты
    if (Math.abs(u - (m + 0.5) / 6) < 0.008 && Math.abs(v - 0.25) < 0.05) c = [0.1, 0.25, 0.85];
  }
  return c.map((ch) => Math.max(0, Math.min(255, Math.round(ch * 255))));
}

// --- сетка: 16 x 4 острова, в каждом 100 x 24 квадов ---
const TU = 16, TV = 4, QU = 100, QV = 24;
const TEX = 2048, CELL = 256, PAD = 6, COLS = TEX / CELL;
const vertsPerTile = (QU + 1) * (QV + 1);
const nVerts = TU * TV * vertsPerTile;
const pos = new Float32Array(nVerts * 3), nor = new Float32Array(nVerts * 3), uv = new Float32Array(nVerts * 2);
const idx = new Uint32Array(TU * TV * QU * QV * 6);
const tmp = [0, 0, 0], a1 = [0, 0, 0], a2 = [0, 0, 0], b1 = [0, 0, 0], b2 = [0, 0, 0];
const E = 1e-4;
let vi = 0, ii = 0;
function cellRect(c) {
  const col = c % COLS, row = Math.floor(c / COLS);
  return [col * CELL + PAD, row * CELL + PAD, (col + 1) * CELL - PAD, (row + 1) * CELL - PAD];
}
for (let tv = 0; tv < TV; tv++) for (let tu = 0; tu < TU; tu++) {
  const [x0, y0, x1, y1] = cellRect(tv * TU + tu);
  const base = vi;
  for (let j = 0; j <= QV; j++) for (let i = 0; i <= QU; i++) {
    const lu = i / QU, lv = j / QV;
    const u = (tu + lu) / TU, v = (tv + lv) / TV;
    const d = surface(u, v, tmp);
    pos.set(tmp, vi * 3);
    surface(u + E, v, a1); surface(u - E, v, a2); surface(u, v + E, b1); surface(u, v - E, b2);
    const n = norm(cross([a1[0] - a2[0], a1[1] - a2[1], a1[2] - a2[2]], [b1[0] - b2[0], b1[1] - b2[1], b1[2] - b2[2]]));
    if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2]; }
    nor.set(n, vi * 3);
    uv[vi * 2] = (x0 + lu * (x1 - x0)) / TEX; uv[vi * 2 + 1] = (y0 + lv * (y1 - y0)) / TEX;
    vi++;
  }
  for (let j = 0; j < QV; j++) for (let i = 0; i < QU; i++) {
    const a = base + j * (QU + 1) + i, b = a + 1, c = a + QU + 1, d = c + 1;
    // ориентация: нормаль наружу
    idx[ii++] = a; idx[ii++] = c; idx[ii++] = b;
    idx[ii++] = b; idx[ii++] = c; idx[ii++] = d;
  }
}
// проверка ориентации первого треугольника
{
  const [a, b, c] = [idx[0], idx[1], idx[2]];
  const e1 = [pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]];
  const e2 = [pos[c * 3] - pos[a * 3], pos[c * 3 + 1] - pos[a * 3 + 1], pos[c * 3 + 2] - pos[a * 3 + 2]];
  const fn = cross(e1, e2);
  const dot = fn[0] * nor[a * 3] + fn[1] * nor[a * 3 + 1] + fn[2] * nor[a * 3 + 2];
  if (dot < 0) for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  console.log('winding', dot < 0 ? 'flipped' : 'ok');
}
// масштаб в [-1, 1]
let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
for (let k = 0; k < nVerts; k++) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], pos[k * 3 + c]); mx[c] = Math.max(mx[c], pos[k * 3 + c]); }
const half = Math.max(...[0, 1, 2].map((c) => (mx[c] - mn[c]) / 2));
for (let k = 0; k < nVerts; k++) for (let c = 0; c < 3; c++) pos[k * 3 + c] = (pos[k * 3 + c] - (mn[c] + mx[c]) / 2) / half;

// --- запекание текстуры атласа ---
const img = Buffer.alloc(TEX * TEX * 3);
for (let py = 0; py < TEX; py++) {
  for (let px = 0; px < TEX; px++) {
    const c = Math.floor(py / CELL) * COLS + Math.floor(px / CELL);
    const tu = c % TU, tv = Math.floor(c / TU);
    const [x0, y0, x1, y1] = cellRect(c);
    const lu = (px + 0.5 - x0) / (x1 - x0), lv = (py + 0.5 - y0) / (y1 - y0); // в полях — продолжение поверхности
    const u = ((tu + lu) / TU + 1) % 1, v = ((tv + lv) / TV + 1) % 1;
    surface(u, v, tmp);
    const col = albedo(tmp[0], tmp[1], tmp[2], u, v);
    const o = (py * TEX + px) * 3;
    img[o] = col[0]; img[o + 1] = col[1]; img[o + 2] = col[2];
  }
}
const png = await sharp(img, { raw: { width: TEX, height: TEX, channels: 3 } }).png().toBuffer();
fs.writeFileSync(path.join(OUT, 'obj', 'texture.png'), png);

// --- GLB ---
const doc = new Document();
const buf = doc.createBuffer();
const tex = doc.createTexture('baseColor').setImage(png).setMimeType('image/png');
const mat = doc.createMaterial('material_0').setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(0.8);
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buf))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf))
  .setMaterial(mat);
doc.createScene('scene').addChild(doc.createNode('model').setMesh(doc.createMesh('mesh').addPrimitive(prim)));
await new NodeIO().write(path.join(OUT, 'ai-export.glb'), doc);

// --- OBJ + MTL (как у экспорта trimesh) ---
const lines = ['# ai-export (synthetic)', 'mtllib ai-export.mtl', 'o mesh'];
for (let k = 0; k < nVerts; k++) lines.push(`v ${pos[k * 3].toFixed(6)} ${pos[k * 3 + 1].toFixed(6)} ${pos[k * 3 + 2].toFixed(6)}`);
for (let k = 0; k < nVerts; k++) lines.push(`vt ${uv[k * 2].toFixed(6)} ${(1 - uv[k * 2 + 1]).toFixed(6)}`); // в OBJ V снизу вверх
for (let k = 0; k < nVerts; k++) lines.push(`vn ${nor[k * 3].toFixed(6)} ${nor[k * 3 + 1].toFixed(6)} ${nor[k * 3 + 2].toFixed(6)}`);
lines.push('usemtl material_0');
for (let t = 0; t < idx.length; t += 3) {
  const f = (q) => `${q + 1}/${q + 1}/${q + 1}`;
  lines.push(`f ${f(idx[t])} ${f(idx[t + 1])} ${f(idx[t + 2])}`);
}
fs.writeFileSync(path.join(OUT, 'obj', 'ai-export.obj'), lines.join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'obj', 'ai-export.mtl'), [
  'newmtl material_0', 'Ka 1.00000000 1.00000000 1.00000000', 'Kd 1.00000000 1.00000000 1.00000000',
  'Ks 0.40000000 0.40000000 0.40000000', 'Ns 1.00000000', 'map_Kd texture.png', ''].join('\n'));

const sz = (f) => (fs.statSync(path.join(OUT, f)).size / 1048576).toFixed(2) + ' MB';
console.log(JSON.stringify({ triangles: idx.length / 3, vertices: nVerts, glb: sz('ai-export.glb'), obj: sz('obj/ai-export.obj'), png: sz('obj/texture.png') }));
