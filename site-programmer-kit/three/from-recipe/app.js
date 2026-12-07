// Решает: только постер или 3D. three и модель грузятся import() после load и FCP.
const box = document.getElementById('model3d');
const posterOnly =
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  matchMedia('(max-width: 767px)').matches;

function afterLoadAndFcp() {
  const load = document.readyState === 'complete'
    ? Promise.resolve()
    : new Promise((r) => addEventListener('load', r, { once: true }));
  const fcp = new Promise((r) => {
    if (!PerformanceObserver.supportedEntryTypes?.includes('paint')) return setTimeout(r, 0);
    new PerformanceObserver((list, obs) => {
      if (list.getEntriesByName('first-contentful-paint').length) { obs.disconnect(); r(); }
    }).observe({ type: 'paint', buffered: true });
  });
  return Promise.all([load, fcp]);
}

if (box && !posterOnly) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2');
  if (context) {
    afterLoadAndFcp()
      .then(() => import('./3d.js'))
      .then((m) => m.start(box, canvas, context))
      .catch((e) => console.warn('3D выключено, остаётся постер:', e.message));
  }
}
