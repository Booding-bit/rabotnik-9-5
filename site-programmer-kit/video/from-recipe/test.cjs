// Re-runnable check of section 5 «Петля без шва» (text in ../recipe-ru.txt) and of index.html written from that text.
// Run:  export PATH=/opt/node22/bin:$PATH; cd <this folder>; node test.cjs        (--quick: skip RAM and 4K checks)
// Needs ffmpeg 6.1 (libx264, libsvtav1, libwebp), python3 (+PIL), Playwright Chromium.
// Server: 127.0.0.1:8622 (PORT=... to change), started and closed by this script. Prints PASS/FAIL/INFO lines, exit 1 on FAIL.
const fs = require('fs'), path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { start } = require('./server.cjs');

const DIR = __dirname, PORT = +(process.env.PORT || 8622), BASE = `http://127.0.0.1:${PORT}/`;
const QUICK = process.argv.includes('--quick');
const RECIPE = path.resolve(DIR, process.env.RECIPE || '../recipe-ru.txt');
const f = p => path.join(DIR, p);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let fails = 0;
function check(name, ok, info = '') {
  console.log(ok ? `PASS ${name}${info ? ` [${info}]` : ''}` : `FAIL ${name}: ${info}`);
  if (!ok) fails++;
}
const info = s => console.log('INFO ' + s);
const guard = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, String(e.message || e).split('\n')[0]); } };

// ---------- helpers ----------
const probe = file => JSON.parse(execFileSync('python3', ['-I', f('ids.py'), file], { maxBuffer: 1 << 28 }).toString());
const pingpong = N => [...Array(N).keys(), ...Array.from({ length: N - 2 }, (_, i) => N - 2 - i)]; // 0..N-1, N-2..1
const repeats = ids => ids.flatMap((id, i) => (id === ids[(i + 1) % ids.length] ? [`${i}->${(i + 1) % ids.length} id ${id}`] : []));
function atoms(file) {
  const b = fs.readFileSync(file), out = [];
  for (let o = 0; o + 8 <= b.length;) {
    let s = b.readUInt32BE(o); const t = b.toString('latin1', o + 4, o + 8);
    if (s === 1) s = Number(b.readBigUInt64BE(o + 8));
    if (s < 8) break; out.push(t); o += s;
  }
  return out;
}
function recipeParts(file) {
  const t = fs.readFileSync(file, 'utf8');
  const cmds = [...t.matchAll(/`(ffmpeg -i [^`]+)`/g)].map(m => m[1]);
  return {
    text: t, cmds,
    main: cmds.find(c => c.includes('-filter_complex')),
    av1: cmds.find(c => c.includes('libsvtav1')),
    poster: cmds.find(c => /poster\.webp$/.test(c)),
    trim: (/`(-vf "?[^`]*?trim=end_frame=N-1"?)`/.exec(t) || [])[1],
    tcut: (/`(-t \d+)` перед `-i`/.exec(t) || [])[1],
    vtag: (/`(<video [^`]+>)`/.exec(t) || [])[1],
    stype: (/type='([^']+)'/.exec(t) || [])[1],
  };
}
// Runs commands exactly as pasted (bash -c), in work/t/<name>, with src/<src> copied to in.mp4
function runCase(name, src, cmds) {
  const d = f(`work/t/${name}`);
  fs.mkdirSync(d, { recursive: true });
  for (const x of ['in.mp4', 'loop.mp4', 'loop.webm', 'poster.webp', 'nocap.mp4', 'plain.mp4']) fs.rmSync(path.join(d, x), { force: true });
  fs.copyFileSync(f(`src/${src}`), path.join(d, 'in.mp4'));
  const res = cmds.map(c => {
    const r = spawnSync('bash', ['-c', c], { cwd: d, stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: r.status, err: r.stderr.toString() };
  });
  return { d, res, codes: res.map(r => r.code), file: x => path.join(d, x) };
}
// Peak RSS (MB) of a command run through bash in dir d
function peakMb(cmd, d) {
  const out = execFileSync('python3', ['-I', f('mem.py'), 'bash', '-c', cmd], { cwd: d }).toString();
  const m = /peak_rss_mb=(\d+) exit=(\d+)/.exec(out);
  return { mb: +m[1], code: +m[2] };
}
const countFrames = file => +execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries',
  'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString().trim();

// ---------- 1. commands ----------
function fileChecks(R) {
  spawnSync('bash', [f('make-clips.sh')], { env: { ...process.env, FULL: QUICK ? '0' : '1' }, stdio: 'ignore' });
  check('recipe: 3 ffmpeg commands (loop, AV1, poster) + trim and -t fragments found in the text',
    R.cmds.length === 3 && R.main && R.av1 && R.poster && R.trim && R.tcut && R.vtag && R.stype,
    `${R.cmds.length} commands; trim=${R.trim}; tcut=${R.tcut}`);

  // a: 1280x720, 24 fps, 96 frames — loop, AV1, poster as pasted
  const a = runCase('a', 'a.mp4', [R.main, R.av1, R.poster]);
  check('a: all three commands exit 0 as pasted', a.codes.every(c => c === 0), `exits ${a.codes}`);
  const am = probe(a.file('loop.mp4')), aw = probe(a.file('loop.webm')), ap = probe(a.file('poster.webp'));
  check('a: loop.mp4 = 0..95,94..1 (2N-2 = 190), no repeat at turn or wrap', eq(am.ids, pingpong(96)) && !repeats(am.ids).length,
    `${am.ids.length} frames, repeats ${repeats(am.ids).join(';') || 'none'}`);
  const at = atoms(a.file('loop.mp4'));
  check('a: loop.mp4 is H.264 High yuv420p, no audio, moov before mdat',
    am.codec === 'h264' && am.profile === 'High' && am.pix_fmt === 'yuv420p' && !am.audio && at.indexOf('moov') < at.indexOf('mdat'),
    `${am.codec} ${am.profile} ${am.pix_fmt} audio=${am.audio} ${at.join(',')}`);
  const steps = am.pts.slice(1).map((t, i) => t - am.pts[i]);
  check('a: loop.mp4 frame step is 1/24 s throughout', steps.every(s => Math.abs(s - 1 / 24) < 0.0006), `${steps.length} steps`);
  check('a: loop.webm (AV1) = same 190 frames, no repeats', aw.codec === 'av1' && eq(aw.ids, pingpong(96)), `${aw.codec} ${aw.ids.length} frames`);
  check('a: poster.webp is frame 0, same size', eq(ap.ids, [0]) && ap.w === am.w && ap.h === am.h, `id ${ap.ids} ${ap.w}x${ap.h}`);

  // f25: 25 fps, 50 frames (also the page's lower video)
  const g = runCase('f25', 'f25.mp4', [R.main, R.av1, R.poster]);
  const gm = probe(g.file('loop.mp4')), gw = probe(g.file('loop.webm'));
  check('f25: 25 fps clip -> 98 frames (2N-2), mp4 and AV1, no repeats', g.codes.every(c => c === 0) && eq(gm.ids, pingpong(50)) && eq(gw.ids, pingpong(50)),
    `exits ${g.codes}; ${gm.ids.length}/${gw.ids.length} frames, r=${gm.r_frame_rate}`);

  // odd: 1279x719 source
  const o = runCase('odd', 'odd.mp4', [R.main]);
  const om = o.codes[0] === 0 ? probe(o.file('loop.mp4')) : null;
  check('odd: 1279x719 source works (scale makes it even), 94 frames, no repeats', om && om.w % 2 === 0 && om.h % 2 === 0 && eq(om.ids, pingpong(48)),
    om ? `${om.w}x${om.h} ${om.ids.length} frames` : `exit ${o.codes[0]}: ${(o.res[0].err.match(/.*divisible.*/) || [''])[0]}`);

  // audio: source with an AAC track
  const s = runCase('audio', 'audio.mp4', [R.main]);
  const sm = probe(s.file('loop.mp4'));
  check('audio: -an drops the audio track, video still 94 frames', s.codes[0] === 0 && !sm.audio && eq(sm.ids, pingpong(48)), `audio=${sm.audio} ${sm.ids.length} frames`);

  // vfr: phone-like file (timescale 600, r_frame_rate 600/1, jitter, a 20 fps stretch), 120 frames
  const src = probe(f('src/vfr.mp4'));
  const v = runCase('vfr', 'vfr.mp4', [R.main, R.av1]);
  const vm = probe(v.file('loop.mp4')), vw = probe(v.file('loop.webm'));
  check('vfr: phone-like VFR source -> exactly 238 frames (2N-2), no drops or repeats, mp4 and AV1',
    v.codes.every(c => c === 0) && eq(vm.ids, pingpong(120)) && eq(vw.ids, pingpong(120)), `src r=${src.r_frame_rate}; ${vm.ids.length}/${vw.ids.length} frames`);
  const sd = src.pts.slice(1).map((t, i) => t - src.pts[i]), fd = vm.pts.slice(1, 120).map((t, i) => t - vm.pts[i]);
  check('vfr: forward half keeps the source frame timing (within 1 ms)', sd.length === fd.length && sd.every((x, i) => Math.abs(x - fd[i]) < 0.001),
    `${fd.length} intervals compared`);

  // last frame = first (no ping-pong): main command with the graph replaced by the trim fragment
  const lf = probe(f('src/lastfirst.mp4')), M = lf.ids.length;
  const trimCmd = R.main.replace(/-filter_complex "[^"]*"/, R.trim.replace('N-1', String(M - 1)));
  const l = runCase('lastfirst', 'lastfirst.mp4', [trimCmd]);
  const lm = probe(l.file('loop.mp4'));
  check('lastfirst: source repeats frame 0 at the wrap; `-vf trim=end_frame=N-1` removes it',
    eq(repeats(lf.ids), [`${M - 1}->0 id 0`]) && l.codes[0] === 0 && lm.ids.length === M - 1 && !repeats(lm.ids).length,
    `before ${M} frames, repeats ${repeats(lf.ids)}; after ${lm.ids.length} frames, repeats ${repeats(lm.ids).join(';') || 'none'}`);

  // the same trim line on an odd-size source (1279x719, 48 frames) and, in full mode, on a 4K source: even size, width <= 1920
  const ot = runCase('odd-trim', 'odd.mp4', [R.main.replace(/-filter_complex "[^"]*"/, R.trim.replace('N-1', '47'))]);
  const otm = ot.codes[0] === 0 ? probe(ot.file('loop.mp4')) : null;
  check('trim line on a 1279x719 source: exit 0, even size, 47 frames', otm && otm.w % 2 === 0 && otm.h % 2 === 0 && otm.ids.length === 47,
    otm ? `${otm.w}x${otm.h} ${otm.ids.length} frames` : `exit ${ot.codes[0]}: ${(ot.res[0].err.match(/.*divisible.*/) || [''])[0]}`);
  if (!QUICK && fs.existsSync(f('src/uhd.mp4'))) {
    const ut = runCase('uhd-trim', 'uhd.mp4', [R.main.replace(/-filter_complex "[^"]*"/, R.trim.replace('N-1', '119'))]);
    const utm = ut.codes[0] === 0 ? probe(ut.file('loop.mp4')) : null;
    check('trim line on a 3840x2160 source: exit 0, scaled to 1920x1080', utm && utm.w === 1920 && utm.h === 1080, utm ? `${utm.w}x${utm.h}` : `exit ${ut.codes[0]}`);
    fs.rmSync(ut.d, { recursive: true, force: true });
  }

  // control: the original skill command (before the fix), for the browser seam check and as evidence
  const ctl = runCase('asis', 'a.mp4', ['ffmpeg -i in.mp4 -filter_complex "[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0" -an loop.mp4']);
  const cm = probe(ctl.file('loop.mp4'));
  check('control: original skill command shows frame 95 twice at the turn and frame 0 twice at the wrap',
    cm.ids.length === 192 && eq(repeats(cm.ids), ['95->96 id 95', '191->0 id 0']), `${cm.ids.length} frames, repeats ${repeats(cm.ids).join('; ')}`);

  // builder's corrected text (before this review): reproduce its two failures
  const B = recipeParts(f('builder-recipe-ru.txt'));
  const bo = runCase('builder-odd', 'odd.mp4', [B.main]);
  check('builder text: odd-size source fails (x264 "not divisible by 2") — defect reproduced',
    bo.codes[0] !== 0 && /not divisible by 2/.test(bo.res[0].err), `exit ${bo.codes[0]}`);
  const bv = runCase('builder-vfr', 'vfr.mp4', [B.main]);
  const bvm = probe(bv.file('loop.mp4'));
  check('builder text: VFR source gets frames dropped/repeated (mp4 defaults to CFR) — defect reproduced',
    !eq(bvm.ids, pingpong(120)), `${bvm.ids.length} frames vs 238, repeats ${repeats(bvm.ids).length}, missing ${120 - new Set(bvm.ids).size}`);
  const bw = runCase('builder-vfr-av1', 'vfr.mp4', []);
  fs.copyFileSync(v.file('loop.mp4'), bw.file('loop.mp4'));
  const bwr = spawnSync('bash', ['-c', B.cmds.find(c => c.includes('libsvtav1'))], { cwd: bw.d, stdio: ['ignore', 'pipe', 'pipe'] });
  const bww = bwr.status === 0 ? probe(bw.file('loop.webm')) : { ids: [] };
  check('AV1 without -enc_time_base demux drops frames once loop.mp4 keeps phone VFR timing (why the recipe adds it)', !eq(bww.ids, pingpong(120)), `${bww.ids.length} frames vs 238`);

  // page media come from the recipe commands
  fs.mkdirSync(f('media'), { recursive: true });
  for (const [from, to] of [['a/loop.mp4', 'loop.mp4'], ['a/loop.webm', 'loop.webm'], ['a/poster.webp', 'poster.webp'],
    ['f25/loop.mp4', 'loop2.mp4'], ['f25/loop.webm', 'loop2.webm'], ['f25/poster.webp', 'poster2.webp']]) fs.copyFileSync(f(`work/t/${from}`), f(`media/${to}`));
  if (!fs.existsSync(f('media/still.webp'))) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f('src/a.mp4'), '-vf', 'select=eq(n\\,48)', '-frames:v', '1', f('media/still.webp')]);

  if (QUICK) return info('--quick: RAM and 4K checks skipped');
  // RAM: 1080p 10 s, 24 fps (240 frames)
  const big = runCase('big', 'big.mp4', []);
  const plain = peakMb('ffmpeg -i in.mp4 -an -c:v libx264 -pix_fmt yuv420p plain.mp4 -y', big.d);
  const pm = peakMb(R.main, big.d);
  const bf = countFrames(big.file('loop.mp4'));
  info(`peak RSS 1080p 10 s: plain re-encode ${plain.mb} MB, recipe loop ${pm.mb} MB`);
  check('ram: 10 s 1080p loop peaks at about 1.4 GB (1.1-1.7) and gives 478 frames', plain.code === 0 && pm.code === 0 && pm.mb > 1100 && pm.mb < 1700 && bf === 478, `${pm.mb} MB, ${bf} frames`);
  const tc = runCase('big-t8', 'big.mp4', []);
  const tm = peakMb(R.main.replace('ffmpeg -i', `ffmpeg ${R.tcut} -i`), tc.d);
  const tf = probe(tc.file('loop.mp4'));
  check(`ram: \`${R.tcut}\` before -i cuts the 10 s clip to 8 s -> 382 frames, no repeats`, tm.code === 0 && eq(tf.ids, pingpong(192)), `${tf.ids.length} frames, ${tm.mb} MB`);
  // 4K 5 s: the width cap in scale keeps reverse at 1080p
  const u = runCase('uhd', 'uhd.mp4', []);
  const um = peakMb(R.main, u.d);
  const ud = probe(u.file('loop.mp4'));
  const un = peakMb(R.main.replace(/scale='[^']*':-2,/, '').replace('loop.mp4', 'nocap.mp4'), u.d);
  info(`peak RSS 4K 5 s: recipe loop ${um.mb} MB (output ${ud.w}x${ud.h}), same graph without scale ${un.mb} MB`);
  check('ram: 4K source is reduced to 1920 wide before reverse and needs under half the RAM', um.code === 0 && un.code === 0 && ud.w === 1920 && ud.h === 1080 && um.mb < un.mb / 2, `${um.mb} vs ${un.mb} MB`);
}

// ---------- 2. browser ----------
async function seamLog([src, windows]) {
  const v = document.createElement('video');
  Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'auto', src });
  document.body.append(v);
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('load failed ' + src)); });
  const c = document.createElement('canvas'); c.width = 576; c.height = 64;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const idOf = fr => {
    ctx.drawImage(fr, 0, 0, 576, 64, 0, 0, 576, 64);
    const d = ctx.getImageData(0, 0, 576, 64).data; let id = 0;
    for (let k = 0; k < 10; k++) if (d[(32 * 576 + 8 + 56 * k + 24) * 4] > 128) id |= 1 << k;
    return id;
  };
  const logs = [];
  for (const [from, ms] of windows) {
    v.pause(); v.currentTime = from;
    await new Promise(ok => v.addEventListener('seeked', ok, { once: true }));
    const log = []; let on = true;
    const cb = (now, md) => {
      const fr = new VideoFrame(v); // the frame itself carries its timestamp, so id and time always match
      log.push({ ts: fr.timestamp / 1e6, mt: md.mediaTime, id: idOf(fr) }); fr.close();
      if (on) v.requestVideoFrameCallback(cb);
    };
    v.requestVideoFrameCallback(cb);
    await v.play(); await new Promise(ok => setTimeout(ok, ms));
    on = false; v.pause(); logs.push(log);
  }
  const dur = v.duration; v.remove();
  return { dur, logs };
}
// Adjacent presented frames (by their own timestamps): pairs at the turn (N-1 -> N) and at the wrap (last -> 0)
function seamPairs({ dur, logs }, N, fps) {
  const key = t => Math.round(t * fps), last = Math.round(dur * fps) - 1;
  const out = { turn: null, wrap: null, dups: [] };
  for (const log of logs) for (let i = 1; i < log.length; i++) {
    const a = key(log[i - 1].ts), b = key(log[i].ts);
    if (!(b === a + 1 || (a === last && b === 0))) continue; // skipped presentation: pair not adjacent, not judged
    if (a === N - 1) out.turn = [log[i - 1].id, log[i].id];
    if (a === last && b === 0) out.wrap = [log[i - 1].id, log[i].id];
    if (log[i - 1].id === log[i].id) out.dups.push(`${a}->${b} id ${log[i].id}`);
  }
  return out;
}

async function browserChecks(R) {
  const srv = await start(PORT, DIR);
  const browser = await chromium.launch();
  info(`Chromium ${browser.version()}`);
  const media = () => srv.log.filter(e => /\.(mp4|webm)$/.test(e.path)).map(e => e.path);
  async function open(url, opts = {}, init) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...opts });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push('pageerror ' + e.message));
    await page.addInitScript(() => { window.__rej = []; addEventListener('unhandledrejection', e => window.__rej.push(String(e.reason && e.reason.name))); });
    if (init) await page.addInitScript(init);
    srv.clear();
    await page.goto(BASE + url);
    return { ctx, page, errors };
  }
  const st = (page, id) => page.evaluate(id => {
    const v = document.getElementById(id), b = v.parentElement.querySelector('.loop-btn');
    return { paused: v.paused, muted: v.muted, t: +v.currentTime.toFixed(3), rs: v.readyState, src: v.currentSrc.replace(location.origin, ''), btn: b.textContent };
  }, id);
  const away = page => page.evaluate(() => scrollTo(0, innerHeight * 1.5));
  const home = page => page.evaluate(() => scrollTo(0, 0));
  async function shotId(page) { // decodes the 10-bit cell code from the visible hero (poster or video frame)
    const p = f('work/t/shot.png');
    await page.screenshot({ path: p, clip: { x: 0, y: 0, width: 576, height: 64 } });
    return +execFileSync('python3', ['-I', '-c', `from PIL import Image\nim=Image.open(${JSON.stringify(p)}).convert('L')\nprint(sum(1<<k for k in range(10) if im.getpixel((8+56*k+24,32))>128))`]).toString();
  }

  // markup in the page = markup in the recipe
  const html = fs.readFileSync(f('index.html'), 'utf8'), heroTag = /<video id="hero"[^>]*>/.exec(html)[0];
  const attrs = R.vtag.slice(7, -1).match(/[\w-]+(="[^"]*")?/g).map(a => a.replace('poster.webp', 'media/poster.webp'));
  check('page: hero <video> has the recipe attributes, no autoplay, AV1 <source> with the recipe type first',
    attrs.every(a => heroTag.includes(a)) && !/autoplay/.test(heroTag) && html.indexOf(`type='${R.stype}'`) < html.indexOf('type="video/mp4"'), attrs.join(' '));

  // normal mode
  let { ctx, page, errors } = await open('index.html');
  await sleep(1500);
  const atLoad = { media: [...new Set(media())], still: srv.log.some(e => e.path.endsWith('still.webp')), poster2: srv.log.some(e => e.path.endsWith('poster2.webp')) };
  const imgGap = await page.evaluate(() => Math.round(document.getElementById('lazyimg').getBoundingClientRect().top - innerHeight));
  check('at load: only the hero video is fetched; lower video and lazy image (' + imgGap + ' px below the fold) are not',
    eq(atLoad.media, ['/media/loop.webm']) && !atLoad.still, `media=${atLoad.media.join(' ')} still=${atLoad.still}`);
  info(`poster of the lower video fetched at load anyway: ${atLoad.poster2} (posters are not lazy)`);
  const cp = await page.evaluate(t => document.createElement('video').canPlayType(t), R.stype);
  const s1 = await st(page, 'hero');
  check('hero starts by itself, muted, AV1 WebM chosen', !s1.paused && s1.muted && s1.src === '/media/loop.webm' && s1.btn === 'Пауза' && cp === 'probably',
    `paused=${s1.paused} muted=${s1.muted} src=${s1.src} btn=${s1.btn} canPlayType=${cp}`);
  await away(page); await sleep(600);
  const o1 = await st(page, 'hero'); await sleep(500); const o2 = await st(page, 'hero');
  check('hero pauses off screen', o1.paused && o1.t === o2.t, `paused=${o1.paused} t ${o1.t}->${o2.t}`);
  await home(page); await sleep(800);
  const b1 = await st(page, 'hero');
  check('hero resumes back on screen', !b1.paused && b1.t > o2.t, `paused=${b1.paused} t=${b1.t}`);
  await page.click('.hero .loop-btn'); await sleep(300);
  const p1 = await st(page, 'hero');
  await away(page); await sleep(500); await home(page); await sleep(900);
  const p2 = await st(page, 'hero');
  check('user «Пауза» survives scrolling away and back (IntersectionObserver does not restart it)', p1.paused && p2.paused && p2.btn === 'Смотреть' && p1.t === p2.t,
    `after click paused=${p1.paused}; after scroll paused=${p2.paused} btn=${p2.btn}`);
  await page.click('.hero .loop-btn'); await sleep(700);
  const p3 = await st(page, 'hero');
  await away(page); await sleep(400); await home(page); await sleep(800);
  const p4 = await st(page, 'hero');
  check('user «Смотреть» resumes; off-screen pause and resume still work after it', !p3.paused && p3.btn === 'Пауза' && !p4.paused && p4.t > p3.t, `t ${p3.t}->${p4.t}`);
  for (let i = 0; i < 40; i++) { await page.evaluate(y => scrollTo(0, y), i % 2 ? 0 : 1100); await sleep(15); }
  await home(page); await sleep(1000);
  const fz1 = await st(page, 'hero');
  for (let i = 0; i < 40; i++) { await page.evaluate(y => scrollTo(0, y), i % 2 ? 1100 : 0); await sleep(15); }
  await away(page); await sleep(800);
  const fz2 = await st(page, 'hero');
  const rej = await page.evaluate(() => window.__rej);
  check('fast scrolling (2x40 jumps): final state follows visibility, no unhandled rejections', !fz1.paused && fz2.paused && !rej.length,
    `end visible paused=${fz1.paused}; end hidden paused=${fz2.paused}; rejections=${rej.join(',') || 'none'}`);
  const mid = [...new Set(media())];
  check('below the fold: lower video still not fetched after the scrolling above', !mid.some(p => p.includes('loop2')), `media=${mid.join(' ')}`);
  await page.evaluate(() => document.getElementById('below').scrollIntoView({ block: 'center' })); await sleep(1500);
  const lo = await st(page, 'below'), hz = await st(page, 'hero');
  check('below the fold: scrolled into view -> lower video loads (AV1) and plays, hero paused; lazy image fetched',
    !lo.paused && lo.src === '/media/loop2.webm' && hz.paused && srv.log.some(e => e.path.endsWith('still.webp')), `below paused=${lo.paused} src=${lo.src}; hero paused=${hz.paused}`);
  check('no console errors (normal mode)', !errors.length, errors.join(' | '));
  await ctx.close();

  // reduced motion
  ({ ctx, page, errors } = await open('index.html', { reducedMotion: 'reduce' }));
  await sleep(1500);
  const r1 = await st(page, 'hero'), rid = await shotId(page), rm = media();
  check('reduced motion: poster (frame 0) stays, no video bytes, button «Смотреть»', r1.paused && r1.t === 0 && r1.rs === 0 && !rm.length && rid === 0 && r1.btn === 'Смотреть',
    `paused=${r1.paused} rs=${r1.rs} videoReqs=${rm.length} shotId=${rid} btn=${r1.btn}`);
  await page.click('.hero .loop-btn'); await sleep(1000);
  const r2 = await st(page, 'hero');
  await away(page); await sleep(400); await home(page); await sleep(900);
  const r3 = await st(page, 'hero');
  check('reduced motion: «Смотреть» plays on demand and the choice survives scrolling', !r2.paused && !r3.paused && r3.t > r2.t, `t ${r2.t}->${r3.t}`);
  check('no console errors (reduced motion)', !errors.length, errors.join(' | '));
  await ctx.close();

  // autoplay refused (as Low Power Mode does): play() rejects with NotAllowedError
  ({ ctx, page, errors } = await open('index.html', {}, () => {
    HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('autoplay blocked', 'NotAllowedError')); };
  }));
  await sleep(1500);
  const n1 = await st(page, 'hero'), nid = await shotId(page);
  check('autoplay refused: poster (frame 0) stays, button «Смотреть», no errors', n1.paused && nid === 0 && n1.btn === 'Смотреть' && !errors.length &&
    !(await page.evaluate(() => window.__rej)).length, `paused=${n1.paused} shotId=${nid} btn=${n1.btn} errors=${errors.length}`);
  await ctx.close();

  // AbortError race: scroll away while play() waits for slow media, then come back
  srv.delay(/\/media\/loop\.webm$/, 1500);
  ({ ctx, page, errors } = await open('index.html'));
  await sleep(200); await away(page); await sleep(300); await home(page); await sleep(3000);
  const ab = await st(page, 'hero'), abr = await page.evaluate(() => window.__rej);
  check('slow media + scroll away during play(): loop still starts, no unhandled rejection', !ab.paused && ab.t > 0 && ab.btn === 'Пауза' && !abr.length,
    `paused=${ab.paused} t=${ab.t} btn=${ab.btn} rejections=${abr.join(',') || 'none'}`);
  srv.undelay();
  await ctx.close();

  // variant with the autoplay attribute + reduced motion: shows why the recipe drops it
  ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  page = await ctx.newPage();
  await page.route(BASE + 'variant-autoplay.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html.replace('<video id="hero"', '<video id="hero" autoplay') }));
  srv.clear(); await page.goto(BASE + 'variant-autoplay.html'); await sleep(1500);
  const va = await st(page, 'hero');
  check('with `autoplay` attribute the video is fetched even under reduced motion (reason to drop it)', media().length > 0, `requests=${media().length} rs=${va.rs} paused=${va.paused}`);
  await ctx.close();

  // the page written from the builder's text: user pause is overridden on scroll back
  ({ ctx, page } = await open('builder-text.html'));
  await sleep(1200); await page.click('.hero .loop-btn'); await sleep(300);
  const bt1 = await st(page, 'hero');
  await away(page); await sleep(500); await home(page); await sleep(900);
  const bt2 = await st(page, 'hero');
  check('builder text: page built from it restarts the video the user paused after scrolling back — defect reproduced', bt1.paused && !bt2.paused,
    `after click paused=${bt1.paused}; after scroll paused=${bt2.paused}`);
  await ctx.close();

  // JavaScript off: nothing calls play()
  ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, javaScriptEnabled: false });
  page = await ctx.newPage(); srv.clear(); await page.goto(BASE + 'index.html'); await sleep(1200);
  const nj = { id: await shotId(page), reqs: media().length, btn: await page.evaluate(() => getComputedStyle(document.querySelector('.hero .loop-btn')).display) };
  check('JavaScript off: poster (frame 0) shown, no video bytes, no dead button', nj.id === 0 && nj.reqs === 0 && nj.btn === 'none', JSON.stringify(nj));
  await ctx.close();

  // phone width
  ({ ctx, page, errors } = await open('index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
  await sleep(1200);
  const ph = await page.evaluate(() => { const r = document.querySelector('.hero .loop-btn').getBoundingClientRect();
    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, btn: r.right <= innerWidth && r.bottom <= innerHeight && r.left >= 0 }; });
  const pst = await st(page, 'hero');
  check('phone 390x844: no horizontal scroll, button on screen, hero plays', ph.sw <= ph.cw && ph.btn && !pst.paused, `scrollWidth=${ph.sw} clientWidth=${ph.cw} btn=${ph.btn} paused=${pst.paused}`);
  await ctx.close();

  // seams of presented frames (requestVideoFrameCallback), plus playback of odd/VFR outputs and a level-4.1 AV1 stream
  ({ ctx, page } = await open('index.html'));
  await page.evaluate(() => { document.body.innerHTML = ''; });
  for (const [file, fps, N, expect] of [['/media/loop.webm', 24, 96, 'clean'], ['/media/loop.mp4', 24, 96, 'clean'], ['/work/t/asis/loop.mp4', 24, 96, 'dups']]) {
    await guard(`seam ${file}`, async () => {
      let res = null, tries = 0;
      for (; tries < 3; tries++) {
        const dur = expect === 'clean' ? (2 * N - 2) / fps : 2 * N / fps;
        res = seamPairs(await page.evaluate(seamLog, [file, [[(N - 6) / fps, 600], [dur - 6 / fps, 700]]]), N, fps);
        if (res.turn && res.wrap) break;
      }
      const ok = expect === 'clean' ? eq(res.turn, [N - 1, N - 2]) && eq(res.wrap, [1, 0]) && !res.dups.length
        : eq(res.turn, [N - 1, N - 1]) && eq(res.wrap, [0, 0]);
      check(expect === 'clean' ? `seam ${file}: presented frames turn ${N - 1}->${N - 2} and wrap 1->0, no repeated frame`
        : `seam control ${file}: rVFC sees the repeated frame at turn and wrap`, ok, `turn=${res.turn} wrap=${res.wrap} dups=${res.dups.join(';') || 'none'} tries=${tries + 1}`);
    });
  }
  const plays = await page.evaluate(async files => {
    const out = {};
    for (const src of files) {
      const v = document.createElement('video'); Object.assign(v, { muted: true, playsInline: true, src }); document.body.append(v);
      let frames = 0; const cb = () => { frames++; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb);
      try { await v.play(); await new Promise(r => setTimeout(r, 1200)); out[src] = { t: +v.currentTime.toFixed(2), frames, w: v.videoWidth, h: v.videoHeight }; }
      catch (e) { out[src] = { error: e.name }; }
      v.remove();
    }
    return out;
  }, ['/work/t/odd/loop.mp4', '/work/t/vfr/loop.mp4', '/work/t/vfr/loop.webm', '/work/t/audio/loop.mp4']);
  check('odd-size, VFR and audio-source outputs play in Chromium (mp4 and AV1)', Object.values(plays).every(p => p.t > 0.8 && p.frames > 15), JSON.stringify(plays));
  if (!QUICK && fs.existsSync(f('src/l60.webm'))) {
    const l60 = await page.evaluate(async t => {
      document.body.innerHTML = `<video muted playsinline><source src="/src/l60.webm" type='${t}'><source src="/media/loop.mp4" type="video/mp4"></video>`;
      const v = document.querySelector('video'); await v.play(); await new Promise(r => setTimeout(r, 600));
      return { src: v.currentSrc.replace(location.origin, ''), t: +v.currentTime.toFixed(2) };
    }, R.stype);
    check('AV1 1080p60 (level 4.1) still plays with the recipe type string (level 4.0) in Chromium', l60.src === '/src/l60.webm' && l60.t > 0.3, JSON.stringify(l60));
  }
  await ctx.close();
  await browser.close();
  await srv.close();
}

(async () => {
  const R = recipeParts(RECIPE);
  info(`recipe: ${RECIPE} (${[...R.text].length} chars)`);
  check('recipe text is at most 1550 characters', [...R.text].length <= 1550, `${[...R.text].length}`);
  fileChecks(R);
  await browserChecks(R);
  console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL harness:', e); process.exit(1); });
