// Сравнение картинок (RGBA PNG) через sharp: силуэт, средняя разница цвета, PSNR.
const sharp = require('sharp');

async function raw(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

// a, b — PNG-буферы одинакового размера, фон прозрачный
async function diff(aPng, bPng) {
  const a = await raw(aPng), b = await raw(bPng);
  let union = 0, xor = 0, n = 0, sum = 0, sq = 0, big = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const ia = a.data[i + 3] > 127, ib = b.data[i + 3] > 127;
    if (ia || ib) union++;
    if (ia !== ib) xor++;
    if (a.data[i + 3] > 240 && b.data[i + 3] > 240) {
      let mx = 0;
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(a.data[i + c] - b.data[i + c]);
        sum += d; sq += d * d; mx = Math.max(mx, d);
      }
      n++;
      if (mx > 32) big++;
    }
  }
  const mse = sq / (n * 3);
  return {
    silhouetteDiffPct: +(100 * xor / union).toFixed(2),
    meanAbsDiff: +(sum / (n * 3)).toFixed(2),
    psnr: +(mse ? 10 * Math.log10(255 * 255 / mse) : 99).toFixed(1),
    over32Pct: +(100 * big / n).toFixed(2),
  };
}

// доля непрозрачных пикселей, отличающихся от цвета фона bg=[r,g,b] больше чем на tol
async function coverage(png, bg, tol = 24) {
  const a = await raw(png);
  let cnt = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - bg[0]), Math.abs(a.data[i + 1] - bg[1]), Math.abs(a.data[i + 2] - bg[2]));
    if (d > tol) cnt++;
  }
  return cnt / (a.w * a.h);
}

// доля пикселей модели с «выбитым» каналом (>= 250)
async function clipped(png) {
  const a = await raw(png);
  let n = 0, c = 0, sat = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i + 3] < 250) continue;
    n++;
    const r = a.data[i], g = a.data[i + 1], b = a.data[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx >= 250) c++;
    sat += mx ? (mx - mn) / mx : 0;
  }
  return { clippedPct: +(100 * c / n).toFixed(2), meanSaturation: +(sat / n).toFixed(3), modelPixels: n };
}

module.exports = { diff, coverage, clipped, raw };
