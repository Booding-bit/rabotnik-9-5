// Помощники для проверки роликов: номер исходного кадра (бит-код в углу), хеши кадров, ffprobe, порядок атомов MP4
const { execFileSync } = require('child_process');
const fs = require('fs');

const run = (args, opts = {}) => execFileSync(args[0], args.slice(1), { maxBuffer: 1 << 30, ...opts });

// ffprobe: число кадров (по факту декодирования), длительность, кодек, профиль, pix_fmt, аудио
function probe(file) {
  const j = JSON.parse(run(['ffprobe', '-v', 'error', '-count_frames', '-show_entries',
    'stream=codec_type,codec_name,profile,width,height,pix_fmt,nb_read_frames,r_frame_rate:format=duration,format_name',
    '-of', 'json', file]).toString());
  const v = j.streams.find(s => s.codec_type === 'video');
  return {
    codec: v.codec_name, profile: v.profile, w: v.width, h: v.height, pix: v.pix_fmt,
    frames: +v.nb_read_frames, fps: v.r_frame_rate, duration: +j.format.duration,
    audio: j.streams.some(s => s.codec_type === 'audio'),
  };
}

// Номер исходного кадра из 8 клеток в левом верхнем углу (белая = 1): работает и после сжатия
function frameIds(file, extraArgs = []) {
  const W = 64, H = 8; // кроп угла ужимаем до 64x8: по 8 пикселей на бит
  const raw = run(['ffmpeg', '-v', 'error', ...extraArgs, '-i', file,
    '-vf', `crop=iw/4:ih/18:0:0,scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-']);
  const n = raw.length / (W * H), ids = [];
  for (let f = 0; f < n; f++) {
    let id = 0;
    for (let k = 0; k < 8; k++) if (raw[f * W * H + (H >> 1) * W + k * 8 + 4] > 128) id |= 1 << k;
    ids.push(id);
  }
  return ids;
}

// MD5 каждого кадра (framemd5); filter — граф filter_complex, тогда хешируется выход фильтра до кодека
function md5s(file, filter) {
  const args = ['ffmpeg', '-v', 'error', '-i', file];
  if (filter) args.push('-filter_complex', filter);
  args.push('-an', '-f', 'framemd5', '-');
  return run(args).toString().split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split(',').pop().trim());
}

// Верхние атомы MP4 по порядку (для faststart: moov должен стоять раньше mdat)
function atoms(file) {
  const b = fs.readFileSync(file), out = [];
  for (let p = 0; p + 8 <= b.length;) {
    let size = b.readUInt32BE(p); const type = b.toString('latin1', p + 4, p + 8);
    if (size === 1) size = Number(b.readBigUInt64BE(p + 8)); else if (size === 0) size = b.length - p;
    out.push(type); p += size;
  }
  return out;
}

// Повторы подряд: пары соседних кадров с одинаковым содержимым; wrap — учитывать стык конец→начало (loop)
function repeats(seq, wrap = true) {
  const r = [];
  for (let i = 1; i < seq.length; i++) if (seq[i] === seq[i - 1]) r.push(`${i - 1}->${i} (${seq[i]})`);
  if (wrap && seq.length > 1 && seq[0] === seq[seq.length - 1]) r.push(`end->start (${seq[0]})`);
  return r;
}

// Пиковая память дочернего процесса (МБ) через python resource.getrusage
function peakRss(cmd) {
  const py = 'import resource,subprocess,sys,time;t=time.time();r=subprocess.run(sys.argv[1:],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);' +
    'print(r.returncode, round(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss/1024), round(time.time()-t,1))';
  const [code, mb, sec] = run(['python3', '-I', '-c', py, ...cmd]).toString().trim().split(' ').map(Number);
  return { code, mb, sec };
}

module.exports = { run, probe, frameIds, md5s, atoms, repeats, peakRss };
