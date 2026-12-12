// Merch studio: each product has its own way to be handled, like picking it up off a table.
//   Pin      drag to spin, tap to turn it over, press and hold to squeeze the button
//   Keychain grab Ora and let go: she swings on the ring and settles
//   Sticker  drag from an edge to peel it off the backing sheet (a page curl in the vertex shader)
// Loaded on demand so Three.js stays out of the first page load.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// a named node may hold its mesh one level down after optimisation
const meshOf = (o) => (!o || o.isMesh ? o : o.getObjectByProperty('isMesh', true));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const MODES = {
  Pin: [
    { id: 'spin', label: 'Putar', hint: 'Seret untuk memutar. Ketuk untuk membalik, tahan untuk menekan.' },
    { id: 'flip', label: 'Balik', hint: 'Lihat bagian belakang: peniti dan pengunci.', action: true },
  ],
  Keychain: [
    { id: 'swing', label: 'Ayunkan', hint: 'Pegang Ora, tarik ke samping, lalu lepaskan.' },
    { id: 'spin', label: 'Putar', hint: 'Seret untuk memutar gantungan kunci.' },
  ],
  Sticker: [
    { id: 'peel', label: 'Kupas', hint: 'Tarik dari pinggir stiker untuk mengupasnya dari kertas alas.' },
    { id: 'spin', label: 'Putar', hint: 'Seret untuk memutar stiker.' },
  ],
};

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
    grd.addColorStop(0, 'rgba(26,45,84,0.42)');
    grd.addColorStop(1, 'rgba(26,45,84,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  const turn = new THREE.Group(); // drag rotation for every product
  scene.add(turn);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const groups = {};
  let model = null;
  let mode = 'spin';
  let running = false;
  let radius = 1;

  // flip = side (front 0, back 1) plus whole coin turns when the design changes
  const rot = { y: -0.35, x: 0, vy: 0, flip: 0, side: 0, turns: 0, squash: 1, squashTo: 1, zoom: 1, idle: 0 };
  const flipTarget = () => rot.side * Math.PI + rot.turns * Math.PI * 2;
  const swing = { pivot: null, a: 0, v: 0, twist: 0, vt: 0, grab: false, target: 0 };
  const peel = { mesh: null, uniforms: null, ext: 1, dir: new THREE.Vector2(1, 0), fold: 9, foldTo: 9, grab: null, gone: 0, goneTo: 0, timer: 0 };
  let pointerDown = null;

  const ready = loader.loadAsync('/models/merch.glb').then((g) => {
    for (const name of ['Pin', 'Sticker', 'Keychain']) {
      const o = g.scene.getObjectByName(name);
      if (!o) continue;
      o.visible = false;
      groups[name] = o;
      turn.add(o);
    }
    setupKeychain();
    setupSticker();
  });

  function setupKeychain() {
    const k = groups.Keychain;
    if (!k) return;
    // hang everything from the top of the big loop so Ora swings around it
    const pivot = new THREE.Group();
    pivot.position.set(-0.191, 0.738, 0);
    const body = new THREE.Group();
    body.position.set(0.191, -0.738, 0);
    [...k.children].forEach((c) => body.add(c));
    pivot.add(body);
    k.add(pivot);
    swing.pivot = pivot;
  }

  function setupSticker() {
    const s = groups.Sticker;
    if (!s) return;
    const mesh = meshOf(s.getObjectByName('StickerSheet'));
    if (!mesh) return;
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    peel.ext = Math.max(bb.max.x, -bb.min.x, bb.max.y, -bb.min.y);
    peel.fold = peel.foldTo = peel.ext * 1.6;
    peel.mesh = mesh;
    peel.uniforms = { uDir: { value: peel.dir }, uFold: { value: peel.fold }, uRad: { value: peel.ext * 0.09 } };
    const curl = (shader) => {
      Object.assign(shader.uniforms, peel.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform vec2 uDir; uniform float uFold; uniform float uRad;
          // page curl: points past the fold roll onto a cylinder of radius uRad, then lie flat folded back
          vec3 curlPos(vec3 p, out float ang) {
            float s = dot(p.xy, uDir) - uFold;
            ang = 0.0;
            if (s <= 0.0) return p;
            ang = min(s / uRad, 3.14159265);
            float along = uRad * sin(ang) - max(0.0, s - 3.14159265 * uRad);
            vec2 base = p.xy - uDir * s;
            return vec3(base + uDir * along, p.z + uRad * (1.0 - cos(ang)));
          }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          { float a0; curlPos(position, a0);
            float nd = dot(objectNormal.xy, uDir);
            vec2 side = objectNormal.xy - uDir * nd;
            float nd2 = nd * cos(a0) - objectNormal.z * sin(a0);
            float nz2 = nd * sin(a0) + objectNormal.z * cos(a0);
            objectNormal = vec3(side + uDir * nd2, nz2); }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { float a1; transformed = curlPos(transformed, a1); }`);
    };
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => {
      m.side = THREE.DoubleSide;
      m.onBeforeCompile = curl;
      m.needsUpdate = true;
    });
    // backing sheet under the sticker: liner paper with a faint grid
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#f4efe2';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(26,45,84,0.12)';
    for (let i = 0; i <= 256; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    s.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const sz = box.getSize(new THREE.Vector3());
    const liner = new THREE.Mesh(new THREE.BoxGeometry(sz.x * 1.18, sz.y * 1.18, 0.006), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    liner.position.set(box.getCenter(new THREE.Vector3()).x, box.getCenter(new THREE.Vector3()).y, box.min.z - 0.004);
    s.add(liner);
  }

  function fit(obj) {
    obj.position.set(0, 0, 0);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    obj.position.sub(centre);
    radius = Math.max(size.x, size.y, size.z) * 0.62;
    shadow.position.y = -size.y / 2 - 0.02;
    shadow.scale.setScalar(Math.max(size.x, size.z, 0.6) * 1.5);
  }
  function placeCamera() {
    const d = (radius / Math.tan((camera.fov * Math.PI) / 360)) * 1.08 * rot.zoom;
    camera.position.set(0, radius * 0.22, d);
    camera.lookAt(0, 0, 0);
  }
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.fov = camera.aspect < 0.8 ? 38 : 30;
    camera.updateProjectionMatrix();
  };

  // ---------------------------------------------------------------- input
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const nrm = new THREE.Vector3();
  const org = new THREE.Vector3();
  const plane = new THREE.Plane();
  const hitLocal = (e, obj) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // intersect the sticker's own plane so the finger keeps control after it leaves the paper
    obj.updateMatrixWorld();
    nrm.set(0, 0, 1).transformDirection(obj.matrixWorld);
    org.setFromMatrixPosition(obj.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(nrm, org);
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
    return hit ? obj.worldToLocal(hit) : null;
  };
  const dirDot = (p) => p.x * peel.dir.x + p.y * peel.dir.y;
  const extentAlong = () => peel.ext * 1.15;
  const pointers = new Map();
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pointerDown = { t: performance.now(), moved: 0, lastX: e.clientX, lastY: e.clientY, pinch: 0 };
    if (model === 'Sticker' && mode === 'peel' && peel.mesh && peel.gone < 0.01) {
      const p = hitLocal(e, peel.mesh);
      const len = p ? Math.hypot(p.x, p.y) : 0;
      if (p && len > peel.ext * 0.2) {
        peel.dir.set(p.x / len, p.y / len);
        peel.grab = Math.max(dirDot(p), extentAlong() * 0.6);
      }
    }
    if (model === 'Keychain' && mode === 'swing') swing.grab = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pointerDown.pinch) rot.zoom = clamp(rot.zoom * (pointerDown.pinch / d), 0.65, 1.5);
      pointerDown.pinch = d;
      pointerDown.moved += 20;
      return;
    }
    const dx = e.clientX - pointerDown.lastX;
    const dy = e.clientY - pointerDown.lastY;
    pointerDown.lastX = e.clientX;
    pointerDown.lastY = e.clientY;
    pointerDown.moved += Math.abs(dx) + Math.abs(dy);
    if (peel.grab != null) {
      const p = hitLocal(e, peel.mesh);
      // flat-fold rule: the grabbed point follows the finger when the fold sits halfway between them
      if (p) peel.foldTo = clamp((peel.grab + dirDot(p)) / 2, -extentAlong(), extentAlong() * 1.6);
      return;
    }
    if (swing.grab && model === 'Keychain') {
      const r = canvas.getBoundingClientRect();
      swing.target = clamp(((e.clientX - r.left) / r.width - 0.5) * -2, -0.85, 0.85);
      swing.vt += dx * 0.002;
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
    if (peel.grab != null) {
      // past halfway the sticker comes off; otherwise it settles back down
      const peeled = peel.foldTo < extentAlong() * 0.05;
      peel.foldTo = peeled ? -extentAlong() * 1.05 : extentAlong() * 1.6;
      if (peeled) {
        peel.goneTo = 1;
        clearTimeout(peel.timer);
        peel.timer = setTimeout(() => {
          peel.goneTo = 0;
          peel.foldTo = extentAlong() * 1.6;
          onHint('Stiker ditempel lagi. Coba kupas dari sudut lain.');
        }, 2600);
        onHint('Terkupas! Sebentar lagi stikernya menempel lagi.');
      }
      peel.grab = null;
    }
    if (swing.grab) {
      swing.grab = false;
      swing.target = 0;
      if (tap) swing.v += 2.4;
    }
    if (tap && model === 'Pin') rot.side ^= 1;
    rot.squashTo = 1;
    pointerDown = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    rot.zoom = clamp(rot.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.65, 1.5);
  }, { passive: false });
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

    // press and hold on the pin squeezes it a little, like pressing a real button badge
    if (model === 'Pin' && pointerDown && pointerDown.moved < 8 && now - pointerDown.t > 220) rot.squashTo = 0.8;
    rot.squash = damp(rot.squash, rot.squashTo, 14, dt);
    rot.flip = damp(rot.flip, flipTarget(), 7, dt);

    const faceOn = (model === 'Sticker' && mode === 'peel') || (model === 'Keychain' && mode === 'swing');
    if (!pointerDown) {
      rot.vy *= Math.pow(0.05, dt);
      rot.y += rot.vy;
      rot.x = damp(rot.x, 0, 2, dt);
      // at rest the product sways gently around the nearest front-facing angle, so its face stays in view
      if (Math.abs(rot.vy) < 0.002 && !faceOn) {
        rot.idle += dt;
        const front = Math.round(rot.y / (Math.PI * 2)) * Math.PI * 2;
        rot.y = damp(rot.y, front + Math.sin(rot.idle * 0.7) * 0.5, 1.2, dt);
      }
    } else rot.idle = 0;
    // peeling and swinging work face-on, so ease the turntable back to the front
    if (faceOn) rot.y = damp(rot.y, Math.round(rot.y / (Math.PI * 2)) * Math.PI * 2, 4, dt);
    turn.rotation.set(rot.x, rot.y + rot.flip, 0);
    turn.scale.set(1, 1, rot.squash);

    // keychain pendulum: gravity, damping, and a spring toward the finger while held
    if (swing.pivot && model === 'Keychain') {
      const acc = -9.5 * Math.sin(swing.a) - 1.4 * swing.v + (swing.grab ? 26 * (swing.target - swing.a) : 0);
      swing.v += acc * dt;
      swing.a += swing.v * dt;
      swing.vt += (-6 * swing.twist - 0.9 * swing.vt) * dt;
      swing.twist += swing.vt * dt;
      swing.pivot.rotation.set(0, swing.twist, swing.a);
    }

    if (peel.uniforms && model === 'Sticker') {
      peel.fold = damp(peel.fold, peel.foldTo, peel.grab != null ? 18 : 5, dt);
      peel.uniforms.uFold.value = peel.fold;
      peel.gone = damp(peel.gone, peel.goneTo, 4, dt);
      // once peeled, the sticker lifts off the liner and drifts up a little
      peel.mesh.position.z = peel.gone * 0.25;
      peel.mesh.rotation.z = peel.gone * 0.18;
    }

    placeCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };

  return {
    modes: (m) => MODES[m] || [],
    async show(name, variant) {
      await ready;
      Object.values(groups).forEach((g) => (g.visible = false));
      const current = groups[name];
      if (!current) return;
      const changed = model !== name;
      model = name;
      current.visible = true;
      if (changed) {
        mode = (MODES[name] || [])[0]?.id || 'spin';
        rot.flip = rot.side = rot.turns = 0;
        rot.zoom = 1;
        swing.a = swing.v = swing.twist = swing.vt = 0;
        if (peel.uniforms) {
          peel.fold = peel.foldTo = peel.ext * 1.6;
          peel.gone = peel.goneTo = 0;
        }
        fit(current);
      }
      if (name === 'Pin' && variant?.texture) {
        const face = meshOf(current.getObjectByName('PinFace'));
        const rim = meshOf(current.getObjectByName('PinRim'));
        // turn the pin over like a coin while the new design swaps in
        if (!changed) rot.turns += 1;
        const tex = await texLoader.loadAsync(variant.texture);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false;
        tex.anisotropy = 4;
        if (face) {
          face.material.map = tex;
          face.material.needsUpdate = true;
        }
        if (rim && variant.edge) rim.material.color.set(variant.edge);
      }
    },
    setMode(id) {
      const m = (MODES[model] || []).find((x) => x.id === id);
      if (!m) return;
      onHint(m.hint);
      if (m.action) rot.side ^= 1;
      else mode = id;
    },
    get mode() {
      return mode;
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
