// Текстуры KTX2 (KHR_texture_basisu): нужен KTX2Loader с транскодером basis и detectSupport(renderer)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const box = document.getElementById('box');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(box.clientWidth, box.clientHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
box.append(renderer.domElement);
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
camera.position.set(0, 1.1, 4.1);
camera.lookAt(0, 0, 0);

const ktx2 = new KTX2Loader().detectSupport(renderer); // транскодер three r187 берёт из libs/basis/ рядом с лоадером
const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader()).setKTX2Loader(ktx2);
const t0 = performance.now();
loader.loadAsync(new URLSearchParams(location.search).get('model') || 'models/draco-etc1s.glb').then((gltf) => {
  gltf.scene.rotation.y = 0.6;
  scene.add(gltf.scene);
  renderer.render(scene, camera);
  document.title = 'ready ' + Math.round(performance.now() - t0);
}).catch((e) => { document.title = 'error ' + e.message; });
