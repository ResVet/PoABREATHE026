// Product dialog studio: each product is handled the way you would hold the real thing.
//   Pin       drag to spin, tap to turn it over, press and hold to squeeze the button
//   Stickers  drag a sticker from its edge to peel it off its backing; lay the set out in a row or fan it
// Loaded on demand so Three.js stays out of the first page load.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPin, createStickerSet } from './models.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

export const MODES = {
  Pin: [
    { id: 'spin', label: 'Putar', hint: 'Seret untuk memutar. Ketuk untuk membalik, tahan untuk menekan.' },
    { id: 'flip', label: 'Balik', hint: 'Bagian belakang: peniti dan pengunci.', action: true },
  ],
  Stickers: [
    { id: 'peel', label: 'Kupas', hint: 'Tarik salah satu stiker dari pinggirnya untuk mengupas.' },
    { id: 'spin', label: 'Putar', hint: 'Seret untuk memutar set stiker.' },
    { id: 'row', label: 'Jajarkan', hint: 'Ketiga desain dalam satu set, masing-masing 5,5 x 5,5 cm.', action: true },
  ],
};

function linerTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#eef0f2';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(26,45,84,0.1)';
  g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 256);
    g.moveTo(0, i);
    g.lineTo(256, i);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createViewer(canvas, { onHint = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-2, 3, 4);
  scene.add(key, new THREE.HemisphereLight(0xfff6dc, 0x1a2d54, 0.6));

  // soft contact shadow under the product
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grd.addColorStop(0, 'rgba(26,45,84,0.4)');
    grd.addColorStop(1, 'rgba(26,45,84,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  const turn = new THREE.Group();
  scene.add(turn);
  let pin = null;
  let set = null;
  let model = null;
  let mode = 'spin';
  let running = false;

  const rot = { y: -0.35, x: 0, vy: 0, flip: 0, side: 0, turns: 0, squash: 1, squashTo: 1, zoom: 1, idle: 0, radius: 0.36, row: 0, rowTo: 0 };
  const flipTarget = () => rot.side * Math.PI + rot.turns * TAU;
  // one peel state per sticker: fold position, direction, and how far it has lifted off
  let peels = [];
  let grab = null; // { k, start } while a sticker is being peeled
  let pointerDown = null;

  const ready = Promise.all([createPin(), createStickerSet({ segments: 40 })]).then(([p, s]) => {
    pin = p;
    set = s;
    const liner = new THREE.MeshStandardMaterial({ map: linerTexture(), roughness: 0.92 });
    const linerGeo = new THREE.BoxGeometry(s.size * 1.1, s.size * 1.1, 0.004);
    peels = s.items.map((it) => {
      const back = new THREE.Mesh(linerGeo, liner);
      back.position.z = -0.004;
      it.holder.add(back);
      return { it, dir: new THREE.Vector2(1, 0), fold: 1, foldTo: 1, gone: 0, goneTo: 0, timer: 0 };
    });
    pin.group.visible = set.group.visible = false;
    turn.add(pin.group, set.group);
  });

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.fov = camera.aspect < 0.8 ? 38 : 30;
    camera.updateProjectionMatrix();
  };
  function placeCamera() {
    const tv = Math.tan((camera.fov * Math.PI) / 360);
    const d = Math.max(rot.radius / tv, rot.radius / (tv * camera.aspect)) * 1.12 * rot.zoom;
    camera.position.set(0, rot.radius * 0.25, d);
    camera.lookAt(0, 0, 0);
  }

  // ---------------------------------------------------------------- input
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const nrm = new THREE.Vector3();
  const org = new THREE.Vector3();
  const toNdc = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  // the finger's position in a sticker's own flat plane, so the peel follows even past the paper's edge
  const onPlane = (mesh) => {
    mesh.updateMatrixWorld();
    nrm.set(0, 0, 1).transformDirection(mesh.matrixWorld);
    org.setFromMatrixPosition(mesh.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(nrm, org);
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
    return hit ? mesh.worldToLocal(hit) : null;
  };
  const along = (p, u) => p.x * u.dir.x + p.y * u.dir.y;
  const reach = () => set.size * 0.72; // past every corner, so a resting sticker lies flat
  const pointers = new Map();

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pointerDown = { t: performance.now(), moved: 0, lastX: e.clientX, lastY: e.clientY, pinch: 0 };
    if (model === 'Stickers' && mode === 'peel') {
      toNdc(e);
      const hits = ray.intersectObjects(set.items.map((it) => it.mesh), false);
      const k = hits.length ? set.items.findIndex((it) => it.mesh === hits[0].object) : -1;
      if (k >= 0 && peels[k].gone < 0.05) {
        const p = hits[0].object.worldToLocal(hits[0].point.clone());
        const len = Math.hypot(p.x, p.y) || 1;
        const u = peels[k];
        u.dir.set(p.x / len, p.y / len);
        u.it.uniforms.uDir.value.copy(u.dir);
        grab = { k, start: Math.max(along(p, u), set.size * 0.2) };
        u.fold = u.foldTo = reach();
      }
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pointerDown.pinch) rot.zoom = clamp(rot.zoom * (pointerDown.pinch / d), 0.6, 1.5);
      pointerDown.pinch = d;
      pointerDown.moved += 20;
      return;
    }
    const dx = e.clientX - pointerDown.lastX;
    const dy = e.clientY - pointerDown.lastY;
    pointerDown.lastX = e.clientX;
    pointerDown.lastY = e.clientY;
    pointerDown.moved += Math.abs(dx) + Math.abs(dy);
    if (grab) {
      toNdc(e);
      const u = peels[grab.k];
      const p = onPlane(u.it.mesh);
      // a folded sheet: the grabbed point lands under the finger when the fold sits halfway between them
      if (p) u.foldTo = clamp((grab.start + along(p, u)) / 2, -reach(), reach());
      return;
    }
    rot.vy = dx * 0.01;
    rot.y += rot.vy;
    rot.x = clamp(rot.x + dy * 0.006, -0.6, 0.6);
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (!pointerDown || pointers.size) return;
    const tap = pointerDown.moved < 8 && performance.now() - pointerDown.t < 260;
    if (grab) {
      const u = peels[grab.k];
      // past the middle the sticker comes away; otherwise it lies back down
      if (u.foldTo < set.size * 0.05) {
        // it springs flat as it leaves the backing and floats toward you, leaving the empty liner behind
        u.foldTo = reach();
        u.goneTo = 1;
        clearTimeout(u.timer);
        u.timer = setTimeout(() => {
          u.goneTo = 0;
          u.foldTo = reach();
        }, 2600);
        onHint('Terkupas! Sebentar lagi stikernya menempel lagi.');
      } else u.foldTo = reach();
      grab = null;
    }
    if (tap && model === 'Pin') rot.side ^= 1;
    rot.squashTo = 1;
    pointerDown = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      rot.zoom = clamp(rot.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.6, 1.5);
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', () => {
    rot.zoom = 1;
    rot.x = 0;
  });

  // ---------------------------------------------------------------- frame
  let last = performance.now();
  const loop = (now) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (model === 'Pin' && pointerDown && pointerDown.moved < 8 && now - pointerDown.t > 220) rot.squashTo = 0.8;
    rot.squash = damp(rot.squash, rot.squashTo, 14, dt);
    rot.flip = damp(rot.flip, flipTarget(), 7, dt);
    const faceOn = model === 'Stickers' && mode === 'peel';
    if (!pointerDown) {
      rot.vy *= Math.pow(0.05, dt);
      rot.y += rot.vy;
      rot.x = damp(rot.x, 0, 2, dt);
      // at rest the product sways around facing front, so its print stays in view
      if (Math.abs(rot.vy) < 0.002 && !faceOn) {
        rot.idle += dt;
        const front = Math.round(rot.y / TAU) * TAU;
        rot.y = damp(rot.y, front + Math.sin(rot.idle * 0.7) * 0.45, 1.2, dt);
      }
    } else rot.idle = 0;
    if (faceOn) rot.y = damp(rot.y, Math.round(rot.y / TAU) * TAU, 5, dt);
    turn.rotation.set(rot.x, rot.y + rot.flip, 0);
    turn.scale.set(1, 1, rot.squash);

    if (model === 'Stickers' && set) {
      rot.row = damp(rot.row, rot.rowTo, 5, dt);
      set.layout(1, rot.row);
      rot.radius = 0.5 + rot.row * 0.5;
      for (const u of peels) {
        u.fold = damp(u.fold, u.foldTo, grab && peels[grab.k] === u ? 18 : 6, dt);
        u.it.uniforms.uFold.value = u.fold;
        u.gone = damp(u.gone, u.goneTo, 4, dt);
        // a peeled sticker lifts off its backing and drifts up a little
        u.it.mesh.position.z = u.gone * 0.3;
        u.it.mesh.position.y = u.gone * 0.1 + Math.sin(now / 600) * 0.012 * u.gone;
        u.it.mesh.rotation.set(-u.gone * 0.25, u.gone * 0.3, u.gone * 0.12);
      }
    }

    placeCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };

  const fit = () => {
    turn.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model === 'Pin' ? pin.group : set.group);
    shadow.position.y = box.min.y - 0.05;
    shadow.scale.setScalar(model === 'Pin' ? 0.9 : 1.5);
  };

  return {
    modes: (m) => MODES[m] || [],
    async show(name, variant) {
      await ready;
      const changed = model !== name;
      model = name;
      pin.group.visible = name === 'Pin';
      set.group.visible = name === 'Stickers';
      if (changed) {
        mode = MODES[name][0].id;
        rot.flip = rot.side = rot.turns = 0;
        rot.zoom = 1;
        rot.y = name === 'Pin' ? -0.35 : 0;
        rot.row = rot.rowTo = 0;
        rot.radius = name === 'Pin' ? 0.36 : 0.5;
        for (const u of peels) {
          clearTimeout(u.timer);
          u.fold = u.foldTo = 1;
          u.gone = u.goneTo = 0;
        }
        set.layout(1, 0);
        fit();
      }
      if (name === 'Pin' && variant) {
        // a different design: turn the pin over like a coin while the print changes
        if (!changed) rot.turns += 1;
        await pin.wear(variant);
      }
    },
    setMode(id) {
      const m = (MODES[model] || []).find((x) => x.id === id);
      if (!m) return;
      if (!m.action) {
        mode = id;
        onHint(m.hint);
        return;
      }
      if (id === 'flip') rot.side ^= 1;
      if (id === 'row') rot.rowTo = rot.rowTo ? 0 : 1;
      onHint(id === 'row' && !rot.rowTo ? 'Kembali bertumpuk seperti kipas.' : m.hint);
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
