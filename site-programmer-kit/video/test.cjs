// Проверка рецепта «Петля без шва»: файлы (ffmpeg/ffprobe) и поведение в headless Chromium.
// Запуск: export PATH=/opt/node22/bin:$PATH; node test.cjs        (--quick — без замера памяти, ~1 мин быстрее)
// Сервер поднимается сам на 127.0.0.1:8621 (PORT=… — другой порт) и гасится в конце. Медиа собирает ./build.sh (запускается, если чего-то нет).
const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright');
const L = require('./lib.cjs');
const { start } = require('./serve.cjs');

const DIR = __dirname, PORT = +(process.env.PORT || 8621), BASE = `http://127.0.0.1:${PORT}`;
const QUICK = process.argv.includes('--quick');
const N = 96, FPS = 24;                       // исходник (a): 4 с × 24 к/с
const AS_IS = '[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0';
const FIXED = "[0:v]scale='trunc(min(iw,1920)/2)*2':-2,split[a][b];[b]trim=start_frame=1,reverse,trim=start_frame=1,setpts=PTS-STARTPTS[r];[a][r]concat";
const ENC = ['-an', '-fps_mode', 'vfr', '-enc_time_base', 'demux', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
const f = p => path.join(DIR, p);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const EXPECT = [...Array(N).keys(), ...Array.from({ length: N - 2 }, (_, i) => N - 2 - i)]; // 0..95, 94..1

let fails = 0;
function check(name, ok, info) {
  console.log(ok ? `PASS ${name}${info ? ` [${info}]` : ''}` : `FAIL ${name}: ${info}`);
  if (!ok) fails++;
}
const tryCheck = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message.split('\n')[0]); } };

// ---------- файлы ----------
function fileChecks() {
  const need = ['src/clip-a.mp4', 'src/clip-b.mp4', 'asis/loop.mp4', 'asis/prores/loop.mp4', 'media/loop.mp4', 'media/loop.webm', 'media/poster.webp'];
  if (need.some(p => !fs.existsSync(f(p)))) spawnSync('bash', [f('build.sh')], { stdio: 'inherit' });

  // A. Команда из навыка дословно
  fs.mkdirSync(f('tmp/asis-run'), { recursive: true });
  fs.copyFileSync(f('src/clip-a.mp4'), f('tmp/asis-run/in.mp4'));
  const r = spawnSync('ffmpeg', ['-y', '-i', 'in.mp4', '-filter_complex', AS_IS, '-an', 'loop.mp4'], { cwd: f('tmp/asis-run') });
  const err = r.stderr.toString();
  check('asis: runs as written in ffmpeg 6.1, [0:v] used twice is accepted',
    r.status === 0 && /0:0 \(h264\) -> reverse/.test(err) && /0:0 \(h264\) -> concat/.test(err), `exit ${r.status}`);
  const pa = L.probe(f('tmp/asis-run/loop.mp4'));
  check('asis: output has 2N frames', pa.frames === 2 * N, `${pa.frames} frames, ${pa.duration} s`);

  const inH = L.md5s(f('src/clip-a.mp4'));
  check('source: every input frame is unique (md5)', new Set(inH).size === N, `${new Set(inH).size}/${N}`);
  const asisIdx = L.md5s(f('src/clip-a.mp4'), AS_IS).map(h => inH.indexOf(h));
  const asisRep = L.repeats(asisIdx);
  check('asis: defect reproduced — same frame twice at turn AND at loop seam (md5 of filter output)',
    eq(asisRep, [`${N - 1}->${N} (${N - 1})`, 'end->start (0)']), asisRep.join('; '));
  const at = L.atoms(f('tmp/asis-run/loop.mp4'));
  check('asis: defect reproduced — moov after mdat (no faststart)', at.indexOf('moov') > at.indexOf('mdat'), at.join(','));
  const pp = L.probe(f('asis/prores/loop.mp4'));
  check('asis: defect reproduced — ProRes 4:2:2 10-bit input gives H.264 "High 4:2:2" 10-bit (no -pix_fmt yuv420p)',
    pp.pix !== 'yuv420p', `${pp.profile}, ${pp.pix}`);

  // B. Исправленная петля
  const fixIdx = L.md5s(f('src/clip-a.mp4'), FIXED).map(h => inH.indexOf(h));
  check('fixed: filter output = 0..N-1, N-2..1 (md5), no repeat at turn or seam',
    eq(fixIdx, EXPECT) && L.repeats(fixIdx).length === 0, `len ${fixIdx.length}, repeats ${L.repeats(fixIdx).join(';')}`);
  const cnt = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames',
    '-of', 'csv=p=0', 'loop.mp4'], { cwd: f('media') }).stdout.toString().trim();
  check('fixed: ffprobe -count_frames reports 2N-2', +cnt === 2 * N - 2, `nb_read_frames=${cnt}, 2N-2=${2 * N - 2}`);
  for (const file of ['media/loop.mp4', 'media/loop.webm']) {
    const ids = L.frameIds(f(file)), rep = L.repeats(ids);
    check(`fixed: ${file} decoded frames = 0..N-1, N-2..1, no repeat incl. loop wrap (burned-in ids)`,
      eq(ids, EXPECT) && rep.length === 0, `len ${ids.length}, repeats ${rep.join(';')}`);
  }
  const pm = L.probe(f('media/loop.mp4')), am = L.atoms(f('media/loop.mp4'));
  check('fixed: mp4 is web-ready (H.264 High, yuv420p, even size, no audio, moov before mdat)',
    pm.codec === 'h264' && pm.profile === 'High' && pm.pix === 'yuv420p' && pm.w % 2 === 0 && pm.h % 2 === 0 && !pm.audio &&
    am.indexOf('moov') < am.indexOf('mdat'), `${pm.codec} ${pm.profile} ${pm.pix} ${pm.w}x${pm.h} audio=${pm.audio} ${am.join(',')}`);
  const lv = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,pix_fmt,level', '-of', 'csv=p=0', f('media/loop.webm')]).stdout.toString().trim();
  const [vc, vpix, vlev] = lv.split(',');
  check('fixed: webm is AV1 yuv420p, level <= 4.0 (fits codecs="av01.0.08M.08")', vc === 'av1' && vpix === 'yuv420p' && +vlev <= 8, lv);
  const pts = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', f('media/loop.mp4')])
    .stdout.toString().trim().split('\n').map(Number).sort((a, b) => a - b);
  const bad = pts.slice(1).filter((t, i) => Math.abs(t - pts[i] - 1 / FPS) > 0.0005).length;
  check('fixed: timestamps step exactly 1/24 s (no gaps that ffmpeg would fill with duplicates)', bad === 0, `${pts.length} packets, ${bad} irregular`);
  const po = L.frameIds(f('media/poster.webp')), pd = L.probe(f('media/poster.webp'));
  check('poster: poster.webp is the first frame of the loop, same size', eq(po, [0]) && pd.w === pm.w && pd.h === pm.h, `id ${po}, ${pd.w}x${pd.h}`);

  // D. Команды и разметка из текста рецепта (recipe-ru.txt) — дословно, как их вставит программист
  const recipe = fs.readFileSync(f('recipe-ru.txt'), 'utf8');
  const cmds = [...recipe.matchAll(/`(ffmpeg -i [^`]+)`/g)].map(m => m[1]);
  const rr = f('tmp/recipe-run');
  fs.rmSync(rr, { recursive: true, force: true }); fs.mkdirSync(rr, { recursive: true });
  fs.copyFileSync(f('src/clip-a.mp4'), path.join(rr, 'in.mp4'));
  const exits = cmds.map(c => spawnSync('bash', ['-c', c], { cwd: rr }).status);
  check('recipe: every ffmpeg command of the recipe runs as pasted (bash)', cmds.length === 3 && exits.every(x => x === 0), `${cmds.length} commands, exits ${exits}`);
  check('recipe: ping-pong command uses exactly the tested filter graph', cmds[0].includes(FIXED), cmds[0].slice(0, 80));
  const rl = L.frameIds(path.join(rr, 'loop.mp4')), rw = L.frameIds(path.join(rr, 'loop.webm')), rp = L.frameIds(path.join(rr, 'poster.webp'));
  check('recipe: loop.mp4 and loop.webm = 0..N-1, N-2..1 (2N-2, no repeats), poster.webp = frame 0',
    eq(rl, EXPECT) && eq(rw, EXPECT) && eq(rp, [0]), `${rl.length}/${rw.length} frames, poster ${rp}`);
  // петля без разворота, где последний кадр = первому: на стыке кадр 0 дважды; trim=end_frame=N-1 убирает
  const fl = path.join(rr, 'firstlast.mp4');
  spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', f('src/clip-a.mp4'), '-filter_complex',
    '[0:v]split[a][b];[b]trim=end_frame=1[f];[a][f]concat=n=2:v=1:a=0', '-an', '-pix_fmt', 'yuv420p', fl]);
  const flIds = L.frameIds(fl), n2 = flIds.length;
  const frag = /`(-vf "?[^`]*?trim=end_frame=N-1"?)`/.exec(recipe)[1].replace('N-1', String(n2 - 1));
  spawnSync('bash', ['-c', `ffmpeg -y -v error -i firstlast.mp4 ${frag} -an -c:v libx264 -pix_fmt yuv420p -movflags +faststart cut.mp4`], { cwd: rr });
  const cutIds = L.frameIds(path.join(rr, 'cut.mp4'));
  check('recipe: last frame = first — loop shows frame 0 twice; the recipe trim line removes it',
    eq(L.repeats(flIds), ['end->start (0)']) && cutIds.length === n2 - 1 && L.repeats(cutIds).length === 0,
    `before: ${n2} frames, repeats ${L.repeats(flIds)}; after: ${cutIds.length} frames, repeats ${L.repeats(cutIds).join(';') || 'none'}`);
  const vtag = /`(<video [^`]+>)`/.exec(recipe)[1], typ = /type='([^']+)'/.exec(recipe)[1];
  const html = fs.readFileSync(f('index.html'), 'utf8'), heroTag = /<video class="loop"[^>]*>/.exec(html)[0];
  const attrs = vtag.slice(7, -1).match(/[\w-]+(="[^"]*")?/g).map(a => a.replace('poster.webp', 'media/poster.webp'));
  check('recipe: <video> attributes and AV1 type string are the ones the demo uses',
    attrs.every(a => heroTag.includes(a)) && html.includes(`type='${typ}'`) && !/autoplay/.test(heroTag), `${attrs.join(' ')} | ${typ}`);

  // C. Память reverse (ролик b: 1080p, 10 с, 240 кадров)
  if (QUICK) return console.log('SKIP memory checks (--quick)');
  fs.mkdirSync(f('tmp/mem'), { recursive: true });
  const b = f('src/clip-b.mp4');
  const m0 = L.peakRss(['ffmpeg', '-y', '-i', b, '-an', f('tmp/mem/base.mp4')]);
  const m1 = L.peakRss(['ffmpeg', '-y', '-i', b, '-filter_complex', AS_IS, '-an', f('tmp/mem/asis.mp4')]);
  const m2 = L.peakRss(['ffmpeg', '-y', '-i', b, '-filter_complex', FIXED, ...ENC, f('tmp/mem/fix1080.mp4')]);
  const m3 = L.peakRss(['ffmpeg', '-y', '-i', b, '-filter_complex', FIXED.replace(/scale='[^']*':-2/, 'scale=-2:720'), ...ENC, f('tmp/mem/fix720.mp4')]);
  const fr = L.probe(f('tmp/mem/fix1080.mp4')).frames;
  console.log(`INFO peak RAM, 1080p 10 s: plain re-encode ${m0.mb} MB, as-written ${m1.mb} MB, fixed ${m2.mb} MB, fixed scaled to 720p first ${m3.mb} MB; frames ${fr}`);
  check('memory: reverse keeps the whole clip in RAM — 10 s 1080p peaks above plain re-encode by >= 0.5 GB',
    m1.code === 0 && m2.code === 0 && m1.mb - m0.mb >= 500, `as-written +${m1.mb - m0.mb} MB over plain`);
  check('memory: fixed 1080p 10 s needs about 1.4 GB (1.0-2.0) and gives 2N-2 frames', m2.mb > 1000 && m2.mb < 2048 && fr === 2 * 240 - 2, `${m2.mb} MB, ${fr} frames`);
  check('memory: scaling down before reverse cuts RAM', m3.mb < m2.mb * 0.7, `${m3.mb} vs ${m2.mb} MB`);
}

// ---------- браузер ----------
// Выполняется в странице: играет src с петлёй, в requestVideoFrameCallback читает номер показанного кадра из бит-кода
async function seamLog([src, windows]) {
  const v = document.createElement('video');
  Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'auto', src });
  v.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px';
  document.body.append(v);
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('load failed ' + src)); });
  const c = document.createElement('canvas'); c.width = 64; c.height = 8;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const idOf = fr => {
    ctx.drawImage(fr, 0, 0, fr.displayWidth / 4, fr.displayHeight / 18, 0, 0, 64, 8);
    const d = ctx.getImageData(0, 4, 64, 1).data; let id = 0;
    for (let k = 0; k < 8; k++) if (d[(k * 8 + 4) * 4] > 128) id |= 1 << k;
    return id;
  };
  const res = [];
  for (const [from, ms] of windows) {
    v.pause(); v.currentTime = from;
    await new Promise(ok => v.addEventListener('seeked', ok, { once: true }));
    const log = []; let on = true;
    const cb = (now, md) => {
      // VideoFrame несёт свою метку времени: номер читаем именно из того кадра, метка которого известна (drawImage(video) может отстать/убежать)
      const fr = new VideoFrame(v);
      log.push({ mt: md.mediaTime, ts: fr.timestamp / 1e6, id: idOf(fr), now }); fr.close();
      if (on) v.requestVideoFrameCallback(cb);
    };
    v.requestVideoFrameCallback(cb);
    await v.play(); await new Promise(ok => setTimeout(ok, ms));
    on = false; v.pause(); res.push(log);
  }
  const dur = v.duration; v.remove();
  return { dur, res };
}

// Пары соседних показанных кадров (по mediaTime из rVFC): разворот (позиция N-1 → N) и стык петли (последний → первый).
// Содержимое позиции берём из VideoFrame с той же меткой времени.
function seams({ dur, res }) {
  const step = 1 / FPS, key = t => Math.round(t / step), last = key(dur) - 1;
  const content = new Map(), flat = res.flat();
  let mismatch = 0;
  for (const e of flat) { content.set(key(e.ts), e.id); if (key(e.ts) !== key(e.mt)) mismatch++; }
  const out = { turn: null, wrap: null, dupsAll: [], unknown: 0, mismatch: `${mismatch}/${flat.length}`, wrapGapMs: null, medianMs: null };
  for (const log of res) for (let i = 1; i < log.length; i++) {
    const a = key(log[i - 1].mt), b = key(log[i].mt);
    if (!(b === a + 1 || (a === last && b === 0))) continue;          // не соседние (пропуск кадра) — не оцениваем
    const ia = content.get(a), ib = content.get(b);
    if (ia === undefined || ib === undefined) { out.unknown++; continue; }
    if (a === N - 1 && b === N) out.turn = [ia, ib];
    if (a === last && b === 0) { out.wrap = [ia, ib]; out.wrapGapMs = +(log[i].now - log[i - 1].now).toFixed(1); }
    if (ia === ib) out.dupsAll.push(`pos ${a}->${b} id ${ia}`);
  }
  const gaps = flat.slice(1).map((e, i) => e.now - flat[i].now).filter(g => g > 0 && g < 200).sort((x, y) => x - y);
  out.medianMs = +(gaps[gaps.length >> 1] || 0).toFixed(1);
  return out;
}

async function browserChecks() {
  const srv = await start(PORT, DIR);
  const browser = await chromium.launch();
  const viewport = { width: 1280, height: 720 };
  const html = fs.readFileSync(f('index.html'), 'utf8');
  const heroTag = '<video class="loop" muted loop playsinline preload="none"';
  const state = sel => document.querySelector(sel) && (v => ({ paused: v.paused, muted: v.muted, t: v.currentTime, rs: v.readyState,
    src: v.currentSrc, btn: v.parentElement.querySelector('.toggle').textContent }))(document.querySelector(sel));
  const HERO = '.hero video', CLIP = '.clip video';
  const shotId = async page => { const p = f('tmp/shot.png'); await page.screenshot({ path: p }); return L.frameIds(p)[0]; };
  // открыть страницу в новом контексте; ведём журнал запросов и ошибок
  async function open(opts = {}, url = '/', init) {
    const ctx = await browser.newContext({ viewport, ...opts });
    const page = await ctx.newPage(), reqs = [], errors = [];
    page.on('request', r => reqs.push(r.url().replace(BASE, '')));
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await page.addInitScript(() => document.addEventListener('playing', e => { window.__firstPlaying ??= performance.now(); }, true));
    if (init) await init(page);
    await page.goto(BASE + url);
    return { ctx, page, reqs, errors };
  }
  const variant = (page, name, body) => page.route(`${BASE}/${name}`, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body }));
  try {
    // 1. Обычный режим: старт без звука, AV1 первым, второе видео не грузится, пауза вне экрана и возобновление
    await tryCheck('autoplay', async () => {
      const { ctx, page, reqs, errors } = await open();
      await page.waitForFunction(s => { const v = document.querySelector(s); return !v.paused && v.currentTime > 0.3; }, HERO, { timeout: 8000 });
      const s = await page.evaluate(state, HERO);
      check('browser: hero starts by itself, muted, AV1 WebM chosen first', !s.paused && s.muted && s.src.endsWith('/media/loop.webm') && s.btn === 'Пауза',
        `paused=${s.paused} muted=${s.muted} src=${s.src.replace(BASE, '')} btn=${s.btn}`);
      check('browser: video below the fold requests nothing until scrolled to', !reqs.some(u => u.includes('media/loop.mp4')),
        reqs.filter(u => u.includes('/media/')).join(' '));
      await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), CLIP);
      await page.waitForFunction(s => { const v = document.querySelector(s); return !v.paused && v.currentTime > 0.3; }, CLIP, { timeout: 8000 });
      const h1 = await page.evaluate(state, HERO); await sleep(400); const h2 = await page.evaluate(state, HERO);
      check('browser: below-fold video loads and plays when scrolled into view', reqs.some(u => u.includes('media/loop.mp4')),
        reqs.filter(u => u.includes('media/loop.mp4')).join(' ') || 'no request');
      check('browser: hero pauses when offscreen', h1.paused && h2.paused && h1.t === h2.t, `paused=${h2.paused} t ${h1.t}->${h2.t}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(300); const t1 = (await page.evaluate(state, HERO)).t; await sleep(600);
      const h3 = await page.evaluate(state, HERO), c3 = await page.evaluate(state, CLIP);
      check('browser: hero resumes when back on screen, the other one pauses', !h3.paused && h3.t > t1 && c3.paused, `hero paused=${h3.paused} t ${t1}->${h3.t}, clip paused=${c3.paused}`);
      const tp = await page.evaluate(() => window.__firstPlaying);
      console.log(`INFO first "playing" at ${tp.toFixed(0)} ms after navigation start (preload="none" + IntersectionObserver)`);
      check('browser: no console errors (normal mode)', errors.length === 0, errors.join(' | '));
      await ctx.close();
    });

    // 2. prefers-reduced-motion: стоит на постере, ни байта видео, кнопка запускает
    await tryCheck('reduced motion', async () => {
      const { ctx, page, reqs, errors } = await open({ reducedMotion: 'reduce' });
      await sleep(1500);
      const s = await page.evaluate(state, HERO), id = await shotId(page);
      check('browser: reduced motion — paused on poster, 0 video requests, button "Смотреть"',
        s.paused && s.t === 0 && s.rs === 0 && !reqs.some(u => /media\/loop\./.test(u)) && reqs.some(u => u.includes('poster.webp')) && s.btn === 'Смотреть' && id === 0,
        `paused=${s.paused} t=${s.t} readyState=${s.rs} videoReqs=${reqs.filter(u => /media\/loop\./.test(u)).length} shotId=${id} btn=${s.btn}`);
      await page.click('.hero .toggle'); await sleep(1000);
      const s2 = await page.evaluate(state, HERO);
      check('browser: reduced motion — button starts the video on demand', !s2.paused && s2.t > 0 && s2.btn === 'Пауза', `paused=${s2.paused} t=${s2.t}`);
      check('browser: no console errors (reduced motion)', errors.length === 0, errors.join(' | '));
      await ctx.close();
    });

    // 3. Автоплей запрещён (имитация энергосбережения iOS: play() отклоняется NotAllowedError)
    await tryCheck('autoplay blocked', async () => {
      const { ctx, page, errors } = await open({}, '/', p => p.addInitScript(() => {
        HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('blocked (simulated)', 'NotAllowedError')); };
      }));
      await sleep(1200);
      const s = await page.evaluate(state, HERO), id = await shotId(page);
      check('browser: autoplay blocked (simulated) — poster stays, button "Смотреть", no errors',
        s.paused && s.t === 0 && s.btn === 'Смотреть' && id === 0 && errors.length === 0, `paused=${s.paused} btn=${s.btn} shotId=${id} errors=${errors.join('|')}`);
      await ctx.close();
    });

    // 4. Гонка: увели экран, пока видео грузится (play() → AbortError) — петля не должна «выключиться»
    await tryCheck('abort race', async () => {
      const { ctx, page } = await open({}, '/blank.html', async p => {
        await p.addInitScript(() => {
          const play = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            const pr = play.call(this), who = this.closest('.hero') ? 'hero' : 'clip';
            pr.catch(e => (window.__rej ||= []).push(`${who}:${e.name}`)); return pr;
          };
        });
        await p.route('**/media/loop.webm', async r => { await sleep(1200); r.continue(); });
        await variant(p, 'blank.html', '<!doctype html><title>blank</title>');
      });
      // не ждём load: видео, которому вызвали play(), задерживает событие load до первых данных
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      // play() уже вызван (paused=false сразу), а данные ещё задержаны — уводим экран
      await page.waitForFunction(s => !document.querySelector(s).paused, HERO, { timeout: 5000 });
      await page.evaluate(() => window.scrollTo(0, innerHeight * 2));
      await sleep(1800); await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForFunction(s => !document.querySelector(s).paused, HERO, { timeout: 6000 }).catch(() => {});
      await sleep(800);
      const s = await page.evaluate(state, HERO), rej = await page.evaluate(() => window.__rej || []);
      check('browser: scroll away during loading (AbortError) does not switch the loop off', rej.includes('hero:AbortError') && !s.paused && s.btn === 'Пауза',
        `rejections=${rej.join(',') || 'none'} paused=${s.paused} btn=${s.btn}`);
      await ctx.close();
    });
    // контроль: если в catch не смотреть на e.name, та же гонка навсегда оставляет постер
    await tryCheck('abort race control', async () => {
      const naive = html.replace("if (e.name === 'NotAllowedError') { wanted = false; sync(); }", 'wanted = false; sync();');
      if (naive === html) throw new Error('catch line not found in index.html');
      const { ctx, page } = await open({}, '/blank.html', async p => {
        await p.route('**/media/loop.webm', async r => { await sleep(1200); r.continue(); });
        await variant(p, 'blank.html', '<!doctype html><title>blank</title>');
        await variant(p, 'v-naive.html', naive);
      });
      await page.goto(`${BASE}/v-naive.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(s => !document.querySelector(s).paused, HERO, { timeout: 5000 });
      await page.evaluate(() => window.scrollTo(0, innerHeight * 2));
      await sleep(1800); await page.evaluate(() => window.scrollTo(0, 0)); await sleep(1500);
      const s = await page.evaluate(state, HERO);
      check('browser: control — catch(() => stop) without checking NotAllowedError leaves the loop stopped after that race', s.paused && s.btn === 'Смотреть',
        `paused=${s.paused} btn=${s.btn}`);
      await ctx.close();
    });

    // 5. Порядок <source>: неподдерживаемый тип не скачивается; autoplay-атрибут при reduced motion
    await tryCheck('source order', async () => {
      const { ctx, page, reqs } = await open({}, '/blank.html', async p => {
        await variant(p, 'v-hevc.html', html.replace('<source src="media/loop.webm"',
          `<source src="media/loop-hevc.mp4" type='video/mp4; codecs="hvc1.1.6.L120.90"'>\n    <source src="media/loop.webm"`));
        await variant(p, 'blank.html', '<!doctype html><title>blank</title>');
      });
      await page.goto(`${BASE}/v-hevc.html`);
      await page.waitForFunction(s => document.querySelector(s).currentSrc, HERO, { timeout: 5000 });
      const s = await page.evaluate(state, HERO);
      check('browser: <source> with a type the browser cannot play is skipped without download', !reqs.some(u => u.includes('loop-hevc')) && s.src.endsWith('/media/loop.webm'),
        `currentSrc=${s.src.replace(BASE, '')} hevcReqs=${reqs.filter(u => u.includes('loop-hevc')).length}`);
      await ctx.close();
    });
    await tryCheck('autoplay attribute', async () => {
      const { ctx, page, reqs } = await open({ reducedMotion: 'reduce' }, '/blank.html', async p => {
        await variant(p, 'v-autoplay.html', html.replace(heroTag, '<video class="loop" autoplay muted loop playsinline'));
        await variant(p, 'blank.html', '<!doctype html><title>blank</title>');
      });
      await page.goto(`${BASE}/v-autoplay.html`); await sleep(1500);
      const s = await page.evaluate(state, HERO), vr = reqs.filter(u => /media\/loop\./.test(u));
      const played = await page.evaluate(() => window.__firstPlaying != null);
      console.log(`INFO variant with autoplay attribute + same script, reduced motion: video requests=${vr.length}, playing fired=${played}, t=${s.t}, readyState=${s.rs}`);
      check('browser: with `autoplay` attribute the video is downloaded even under reduced motion (reason to drop it)', vr.length > 0, `requests=${vr.length}`);
      await ctx.close();
      const n = await open({}, '/blank.html', async p => {
        await variant(p, 'v-autoplay.html', html.replace(heroTag, '<video class="loop" autoplay muted loop playsinline'));
        await variant(p, 'blank.html', '<!doctype html><title>blank</title>');
      });
      await n.page.goto(`${BASE}/v-autoplay.html`);
      await n.page.waitForFunction(() => window.__firstPlaying != null, null, { timeout: 8000 });
      console.log(`INFO variant with autoplay attribute, normal mode: first "playing" at ${(await n.page.evaluate(() => window.__firstPlaying)).toFixed(0)} ms`);
      await n.ctx.close();
    });

    // 7. faststart: время до первого кадра при 1 МБ/с, с Range и без (python -m http.server Range не умеет)
    await tryCheck('faststart', async () => {
      const { ctx, page } = await open({}, '/blank.html', p => variant(p, 'blank.html', '<!doctype html><title>blank</title>'));
      const t = {};
      for (const q of ['rate=1000000', 'rate=1000000&norange=1']) for (const file of ['/asis/loop.mp4', '/media/loop.mp4']) {
        const reqs = [];
        const onReq = r => r.url().includes(file) && reqs.push(r.headers().range || 'full'); page.on('request', onReq);
        const ms = await page.evaluate(src => new Promise(ok => {
          const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; const t0 = performance.now();
          v.onloadeddata = () => { ok(Math.round(performance.now() - t0)); v.remove(); }; v.onerror = () => ok(-1);
          v.src = src; document.body.append(v); setTimeout(() => ok(-2), 15000);
        }), `${file}?${q}&n=${Math.random()}`);
        page.off('request', onReq);
        t[`${file} ${q.includes('norange') ? 'no-range' : 'range'}`] = { ms, reqs: reqs.length };
      }
      console.log('INFO time to first frame at 1 MB/s: ' + Object.entries(t).map(([k, v]) => `${k}: ${v.ms} ms, ${v.reqs} req`).join('; '));
      const a = t['/asis/loop.mp4 no-range'], b = t['/media/loop.mp4 no-range'], c = t['/asis/loop.mp4 range'], d = t['/media/loop.mp4 range'];
      check('browser: without Range the moov-at-end file waits for the full download, faststart does not', a.ms > 5 * b.ms && b.ms > 0, `${a.ms} vs ${b.ms} ms`);
      check('browser: with Range the moov-at-end file needs extra requests', c.reqs > d.reqs, `${c.reqs} vs ${d.reqs} requests`);
      // назад браузер не играет — разворот только заранее в файле
      const neg = await page.evaluate(async () => {
        const v = document.createElement('video'); v.muted = true; v.src = '/media/loop.mp4'; document.body.append(v);
        await new Promise(r => v.onloadeddata = r);
        try { v.playbackRate = -1; return 'accepted'; } catch (e) { return e.name; }
      });
      check('browser: negative playbackRate is rejected (no reverse playback in Chromium)', neg === 'NotSupportedError', neg);
      await ctx.close();
    });

    // 8. Ленивые картинки ниже первого экрана: loading="lazy" не грузится до прокрутки (Chrome грузит заранее в пределах ~1250–2500 px, поэтому отступ 400vh)
    await tryCheck('lazy img', async () => {
      const { ctx, page, reqs } = await open({}, '/blank.html', async p => {
        await variant(p, 'blank.html', '<!doctype html><title>blank</title>');
        await variant(p, 'v-lazy.html', html.replace('</main>', '<div style="height:400vh"></div><img src="media/poster.webp?lazy" loading="lazy" width="640" height="360" alt=""></main>'));
      });
      await page.goto(`${BASE}/v-lazy.html`); await sleep(800);
      const before = reqs.filter(u => u.includes('?lazy')).length;
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(800);
      const after = reqs.filter(u => u.includes('?lazy')).length;
      check('browser: img loading="lazy" below the fold is fetched only after scrolling', before === 0 && after === 1, `before ${before}, after ${after}`);
      await ctx.close();
    });

    // 6. Стык петли в браузере: requestVideoFrameCallback + номер кадра из картинки
    await tryCheck('loop seam', async () => {
      const { ctx, page } = await open({}, '/blank.html', p => variant(p, 'blank.html', '<!doctype html><title>blank</title>'));
      const win = d => [[(N - 1) / FPS - 0.5, 1100], [d - 0.5, 1100]];
      for (const [src, dur, control] of [['/media/loop.webm', (2 * N - 2) / FPS], ['/media/loop.mp4', (2 * N - 2) / FPS], ['/asis/loop.mp4', 2 * N / FPS, true]]) {
        // headless иногда пропускает кадр ровно на стыке — тогда пара не видна; повторяем до 3 раз
        let r, k = 0;
        do r = seams(await page.evaluate(seamLog, [src, win(dur)])); while ((!r.turn || !r.wrap) && ++k < 3);
        console.log(`INFO ${src}: turn ids ${r.turn}, wrap ids ${r.wrap}, wrap gap ${r.wrapGapMs} ms vs median ${r.medianMs} ms; frame/metadata mismatches ${r.mismatch}, unknown pairs ${r.unknown}, attempts ${k + 1}`);
        if (control) check(`browser: control ${src} — rVFC sees the duplicated frame at turn and seam`,
          r.turn && r.wrap && r.turn[0] === r.turn[1] && r.wrap[0] === r.wrap[1], `turn=${r.turn} wrap=${r.wrap}`);
        else check(`browser: ${src} — presented frames have no repeat at turn or seam`,
          r.turn && r.wrap && r.turn[0] !== r.turn[1] && r.wrap[0] !== r.wrap[1] && r.dupsAll.length === 0,
          `turn=${r.turn} wrap=${r.wrap} dups=${r.dupsAll.join(';')}`);
      }
      await ctx.close();
    });
  } finally {
    await browser.close(); srv.close();
  }
}

(async () => {
  fileChecks();
  await browserChecks();
  console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
  process.exit(fails ? 1 : 0);
})();
