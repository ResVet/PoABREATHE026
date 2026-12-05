// 3D viewer for the merch dialog. Loaded on demand so Three.js stays out of the first page load.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ---------------------------------------------------------------- 3D viewer
// a named node may hold its mesh one level down after optimisation
const meshOf = (o) => (!o || o.isMesh ? o : o.getObjectByProperty('isMesh', true));

export function createViewer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-2, 3, 4);
  scene.add(key, new THREE.HemisphereLight(0xfff6dc, 0x1a2d54, 0.6));
  const pivot = new THREE.Group();
  scene.add(pivot);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const groups = {};
  let running = false;
  let rotY = -0.35;
  let vel = 0;
  let dragging = false;
  let lastX = 0;
  let idle = 0;
  const ready = loader.loadAsync('/models/merch.glb').then((g) => {
    for (const name of ['Pin', 'Sticker', 'Keychain', 'Tote']) {
      const o = g.scene.getObjectByName(name);
      if (!o) continue;
      o.visible = false;
      groups[name] = o;
      pivot.add(o);
    }
  });

  function fit(obj) {
    obj.position.set(0, 0, 0);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    obj.position.sub(centre);
    const r = Math.max(size.x, size.y, size.z) * 0.62;
    camera.position.set(0, r * 0.25, (r / Math.tan((camera.fov * Math.PI) / 360)) * 1.05);
    camera.lookAt(0, 0, 0);
  }

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
  };

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    vel = (e.clientX - lastX) * 0.01;
    lastX = e.clientX;
    rotY += vel;
    idle = 0;
  });
  const end = () => (dragging = false);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  let last = performance.now();
  const loop = (now) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    idle += dt;
    if (!dragging) {
      vel *= Math.pow(0.05, dt);
      rotY += vel + (idle > 1.5 ? dt * 0.5 : 0);
    }
    pivot.rotation.y = rotY;
    pivot.rotation.x = Math.sin(now * 0.0006) * 0.08;
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };

  return {
    async show(model, variant) {
      await ready;
      Object.values(groups).forEach((g) => (g.visible = false));
      const current = groups[model];
      if (!current) return;
      current.visible = true;
      fit(current);
      if (model === 'Pin' && variant?.texture) {
        const face = meshOf(current.getObjectByName('PinFace'));
        const rim = meshOf(current.getObjectByName('PinRim'));
        const tex = await texLoader.loadAsync(variant.texture);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false;
        if (face) {
          face.material.map = tex;
          face.material.needsUpdate = true;
        }
        if (rim && variant.edge) rim.material.color.set(variant.edge);
      }
    },
    start() {
      resize();
      running = true;
      last = performance.now();
      requestAnimationFrame(loop);
    },
    stop() {
      running = false;
    },
    resize,
  };
}

