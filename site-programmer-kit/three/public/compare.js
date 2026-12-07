// Один неподвижный кадр модели: ?model=models/x.glb&tm=none|aces|agx|neutral&angle=0.6 — для сравнения вариантов сжатия и постера
import * as THREE from 'three';
import { mountModel } from './model3d.js';

const q = new URLSearchParams(location.search);
const TM = { none: THREE.NoToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping };
const t0 = performance.now();
mountModel(document.getElementById('box'), { url: q.get('model'), still: true }).then((r) => {
  if (q.has('tm')) r.renderer.toneMapping = TM[q.get('tm')];
  if (q.has('angle')) r.pivot.rotation.y = +q.get('angle');
  r.renderer.render(r.scene, r.camera);
  document.title = 'ready ' + Math.round(performance.now() - t0);
}).catch((e) => { document.title = 'error ' + e.message; });
