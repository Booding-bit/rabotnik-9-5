// Собрано только по тексту рецепта (раздел 4 web-motion-effects).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const params = new URLSearchParams(location.search);
const MODEL = params.get('model') || 'model.glb';
const DECODER = params.get('decoder') || '/draco/';

function shadowPlane(size) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

export async function start(box, canvas, context) {
  const posterMode = location.hash === '#poster';
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  box.append(canvas);

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  camera.position.set(0, 0.35, 4.4);
  camera.lookAt(0, -0.1, 0);

  const loader = new GLTFLoader()
    .setDRACOLoader(new DRACOLoader().setDecoderPath(DECODER))
    .setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(MODEL);

  const model = gltf.scene;
  const bbox = new THREE.Box3().setFromObject(model);
  const size = bbox.getSize(new THREE.Vector3());
  model.position.sub(bbox.getCenter(new THREE.Vector3()));
  const pivot = new THREE.Group();
  pivot.add(model);
  pivot.scale.setScalar(2 / Math.max(size.x, size.y, size.z));
  scene.add(pivot);
  const shadow = shadowPlane(2.2);
  shadow.position.y = -1.08;
  scene.add(shadow);

  const resize = () => {
    const w = box.clientWidth, h = box.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

  let px = 0, py = 0;
  addEventListener('pointermove', (e) => {
    px = (e.clientX / innerWidth) * 2 - 1;
    py = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  let last = null, spin = 0, tiltX = 0, tiltY = 0;
  const frame = (t) => {
    const dt = last === null ? 0 : Math.min(t - last, 100) / 1000; // не больше 0,1 с: без рывка после паузы
    last = t;
    spin += dt * 0.25;
    const k = 1 - Math.exp(-dt * 4);
    tiltX += (py * 0.25 - tiltX) * k;
    tiltY += (px * 0.45 - tiltY) * k;
    const r = box.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
    pivot.rotation.set(tiltX, spin + tiltY + (p - 0.5) * Math.PI, 0);
    renderer.render(scene, camera);
  };
  box.m3d = { renderer, pivot, camera, get spin() { return spin; } };

  frame(performance.now());
  if (posterMode) {
    document.documentElement.classList.add('poster-mode');
    box.classList.add('is-3d');
    return;
  }
  requestAnimationFrame(() => box.classList.add('is-3d'));
  new ResizeObserver(resize).observe(box);
  new IntersectionObserver(([e]) => renderer.setAnimationLoop(e.isIntersecting ? frame : null)).observe(box);
}
