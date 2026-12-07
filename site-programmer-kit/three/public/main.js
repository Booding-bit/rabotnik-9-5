// Решает: 3D или постер. Three.js и модель грузятся, только если 3D нужен.
const box = document.querySelector('.model3d');
// постер остаётся: reduced motion (нет постоянной анимации) и узкий экран (нет курсора, экономия трафика и батареи)
const posterOnly = matchMedia('(prefers-reduced-motion: reduce), (max-width: 767px)').matches;

// после первой отрисовки (FCP): на быстром канале load наступает раньше первого кадра,
// а requestAnimationFrame срабатывает до отрисовки
function afterFirstPaint(fn) {
  if (!window.PerformanceObserver?.supportedEntryTypes?.includes('paint')) return requestAnimationFrame(() => setTimeout(fn));
  new PerformanceObserver((list, obs) => {
    if (list.getEntriesByName('first-contentful-paint').length) { obs.disconnect(); fn(); }
  }).observe({ type: 'paint', buffered: true });
}

if (box && !posterOnly) {
  const start = () => import('./model3d.js')
    .then((m) => m.mountModel(box))
    .catch((e) => console.warn('3D не загрузилась, остаётся постер:', e));
  // после load (постер и шрифты первого экрана не делят канал с моделью) и после первой отрисовки
  const go = () => afterFirstPaint(start);
  if (document.readyState === 'complete') go();
  else addEventListener('load', go, { once: true });
}
