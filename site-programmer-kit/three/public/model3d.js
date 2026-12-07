// 3D-модель: загрузка, свет от окружения, тень, вращение. Грузится из main.js только когда 3D нужен.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export async function mountModel(box, { url = box.dataset.model, still = false } = {}) {
  // нет WebGL2 — остаётся постер (и без ошибок в консоли)
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl) return null;

  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.toneMapping = THREE.NeutralToneMapping; // цвета текстуры без пересвета; вывод в sRGB — по умолчанию

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);

  // Draco и Meshopt — любой вариант сжатия из gltf-transform. Путь к декодеру задать явно:
  // в /draco/ лежат файлы из node_modules/three/examples/jsm/libs/draco/gltf/ (после сборщика путь «по умолчанию» даёт 404)
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  draco.dispose();

  // центр модели — в начало координат, размер — в сферу радиуса 1 (у ИИ-моделей масштаб любой)
  const model = gltf.scene;
  const bbox = new THREE.Box3().setFromObject(model);
  const sphere = bbox.getBoundingSphere(new THREE.Sphere());
  model.position.sub(sphere.center);
  const pivot = new THREE.Group();
  pivot.add(model);
  pivot.scale.setScalar(1 / sphere.radius);
  scene.add(pivot);
  scene.add(blobShadow(-(bbox.max.y - bbox.min.y) / 2 / sphere.radius - 0.02));

  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // отодвинуть камеру так, чтобы сфера влезла и по ширине, и по высоте
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
    camera.position.set(0, 0.27, 1).setLength(1.08 / Math.sin(half));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }

  let px = 0, py = 0, ax = 0, ay = 0, spin = 0, last = 0;
  function frame(t) {
    const dt = last ? Math.min((t - last) / 1000, 0.1) : 0;
    last = t;
    spin += dt * 0.35; // медленное вращение, рад/с
    const k = 1 - Math.exp(-dt * 4); // lerp, одинаковый на 60 и 120 Гц
    ax += (py * 0.3 - ax) * k;
    ay += (px * 0.5 - ay) * k;
    const p = Math.min(Math.max(-box.getBoundingClientRect().top / innerHeight, 0), 1); // прогресс скролла 0..1
    pivot.rotation.set(ax, spin + ay + p * Math.PI, 0);
    renderer.render(scene, camera);
  }

  resize();
  frame(0);
  canvas.setAttribute('aria-hidden', 'true');
  box.append(canvas);
  box.classList.add('is-3d'); // плавно сменить постер на canvas
  if (still) return { renderer, scene, camera, pivot };

  addEventListener('pointermove', (e) => {
    px = (e.clientX / innerWidth) * 2 - 1;
    py = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });
  new ResizeObserver(() => { resize(); frame(last); }).observe(box);
  // вне экрана цикл полностью остановлен, при возврате — снова запущен
  new IntersectionObserver(([e]) => {
    last = 0;
    renderer.setAnimationLoop(e.isIntersecting ? frame : null);
  }).observe(box);
  return { renderer, scene, camera, pivot };
}

// запечённая тень: мягкое пятно под моделью, без карт теней
function blobShadow(y) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.42)');
  grd.addColorStop(0.45, 'rgba(0,0,0,0.16)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.9),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}
