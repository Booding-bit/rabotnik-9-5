// Follows the final recipe text (section 2). Instrumentation for tests: canvas.dataset.frame / want / draws / set.
const N = 144;
const params = new URLSearchParams(location.search); // test-only: ?set=frames-m forces a set, ?order=seq loads in order
const section = document.getElementById('scrub');
const stage = section.querySelector('.stage');
const canvas = document.getElementById('seq');
const ctx = canvas.getContext('2d');
const texts = [...section.querySelectorAll('.texts span')];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const tall = matchMedia('(max-aspect-ratio: 3/4)'); // phones held upright; square/landscape windows keep the full frame

// queue of 6: every 4th first, then the rest, each URL once; each set has its own Image array and queue
const order = [];
for (let i = 0; i < N; i += 4) order.push(i);
for (let i = 0; i < N; i++) if (i % 4) order.push(i);
if (params.get('order') === 'seq') order.sort((a, b) => a - b);
const sets = {};
let set = null, shown = -1, last = null, raf = 0;
function pump() {
  const s = set;
  while (s.busy < 6 && s.next < order.length) {
    const i = order[s.next++], img = new Image();
    s.busy++;
    img.onload = () => { s.busy--; s.imgs[i] = img; if (s === set) { request(); pump(); } };
    img.onerror = () => { s.busy--; if (s === set) pump(); };
    img.src = `${s.dir}/${String(i).padStart(4, '0')}.webp`;
  }
}
function useSet() {
  const dir = params.get('set') || (tall.matches ? 'frames-m' : 'frames');
  if (set && set.dir === dir) return;
  set = sets[dir] || (sets[dir] = { dir, imgs: new Array(N), next: 0, busy: 0 });
  canvas.dataset.set = dir;
  shown = -1;          // the last drawn picture stays on the canvas until this set has a frame
  pump();
  request();
}
tall.addEventListener('change', useSet);

function progress() {
  const r = section.getBoundingClientRect();
  return Math.min(1, Math.max(0, -r.top / (section.offsetHeight - stage.offsetHeight)));
}
function nearest(i) {
  const a = set.imgs;
  for (let d = 0; d < N; d++) {
    if (a[i - d]) return i - d;
    if (a[i + d]) return i + d;
  }
  return -1;
}
function paint(img) { // cover, centred
  const cw = canvas.width, ch = canvas.height;
  const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
  const w = img.naturalWidth * s, h = img.naturalHeight * s;
  ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h);
}
function draw(i) {
  last = set.imgs[i];
  paint(last);
  shown = i;
  canvas.dataset.frame = i;
  canvas.dataset.draws = (+canvas.dataset.draws || 0) + 1;
  if (!performance.getEntriesByName('first-frame').length) performance.mark('first-frame');
}
const ramp = (p, a, b, f = 0.05) => (p <= a || p >= b) ? 0 : Math.min(1, (p - a) / f, (b - p) / f);
function render() {
  raf = 0;
  const p = progress();
  const want = Math.round(p * (N - 1));
  canvas.dataset.want = want;
  const i = nearest(want);
  if (i >= 0 && i !== shown) draw(i);
  for (const t of texts) {
    const [a, b] = t.dataset.r.split(' ').map(Number);
    t.style.opacity = ramp(p, a, b);
  }
}
function request() { if (!raf) raf = requestAnimationFrame(render); }
addEventListener('scroll', request, { passive: true });

new ResizeObserver(() => {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  if (last) paint(last); // redraw right away (setting width clears the canvas)
  request();
}).observe(canvas);
useSet();

// first-screen loop: src and play() from JS; plays until the first scroll, then pause + 0.25 s fade onto frame 0
const video = document.getElementById('loop');
if (reduce) {
  video.remove();
} else {
  const off = () => {
    if (!video.isConnected) return;
    video.pause();
    video.style.opacity = '0';
    setTimeout(() => video.remove(), 300);
  };
  video.src = 'loop.mp4';
  video.play().catch(() => video.remove());
  addEventListener('scroll', off, { once: true, passive: true });
}
