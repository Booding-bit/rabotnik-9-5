// Рецепт п. 4 буквально: GLTFLoader + DRACOLoader, RoomEnvironment, запечённая тень, вращение + наклон к курсору (lerp)
// + поворот от скролла, setPixelRatio(min(dpr, 2)), пауза вне экрана через IntersectionObserver, модель после первого кадра.
// Модель — как в ai-visual-assets: gltf-transform, текстуры в WebP (?model= — другой файл).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const MODEL = new URLSearchParams(location.search).get('model') || 'models/asis-webp.glb';
const box = document.querySelector('.model3d');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(box.clientWidth, box.clientHeight);
box.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(30, box.clientWidth / box.clientHeight, 0.1, 50);
camera.position.set(0, 1.1, 4.1);
camera.lookAt(0, 0, 0);

// запечённая тень — пятно-градиент
const c = document.createElement('canvas'); c.width = c.height = 128;
const g = c.getContext('2d');
const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
grd.addColorStop(0, 'rgba(0,0,0,0.42)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.0;
scene.add(shadow);

const pivot = new THREE.Group();
scene.add(pivot);
// модель грузить после первого кадра страницы
requestAnimationFrame(() => {
  const loader = new GLTFLoader();
  loader.setDRACOLoader(new DRACOLoader());
  loader.load(MODEL, (gltf) => { pivot.add(gltf.scene); box.classList.add('is-3d'); }, undefined, (e) => console.error('model', e.message));
});

let mx = 0, my = 0, tx = 0, ty = 0, spin = 0;
addEventListener('mousemove', (e) => { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; });
let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(box);
function loop() {
  requestAnimationFrame(loop);
  if (!visible) return; // рендер на паузе вне экрана
  spin += 0.006;
  tx += (mx * 0.5 - tx) * 0.08; ty += (my * 0.3 - ty) * 0.08;
  const p = Math.min(Math.max(-box.getBoundingClientRect().top / innerHeight, 0), 1);
  pivot.rotation.set(ty, spin + tx + p * Math.PI, 0);
  renderer.render(scene, camera);
}
loop();
