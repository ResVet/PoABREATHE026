// Floating merch: each product hangs in the air above its name, turning slowly, with no card or box around it.
// One canvas covers the whole showcase and draws every product into its own slot (viewport + scissor),
// so the page holds a single extra WebGL context however many products there are.
//   Pin       turns like a coin and shows the next design every time its face comes back around
//   Stickers  the set of three fans open and closed with the page's breathing, and opens wider on hover
// Drag sideways to spin a product (vertical drags still scroll the page). A tap opens its details.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPin, createStickerSet } from './models.js';
import { breath } from '../core/breath.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const TAU = Math.PI * 2;
const DPR = { high: 2, mid: 1.6, low: 1.25 };

export function createShowcase({ root, pieces, reduced, onOpen }) {
  const tier = document.documentElement.dataset.tier || 'mid';
  const canvas = document.createElement('canvas');
  canvas.className = 'showcase__gl';
  canvas.setAttribute('aria-hidden', 'true');
  root.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier !== 'low', alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR[tier] || 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setScissorTest(true);
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const slots = pieces.map(({ el, item }, i) => {
    const scene = new THREE.Scene();
    scene.environment = env;
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(-2, 3, 4);
    scene.add(key, new THREE.HemisphereLight(0xfff6dc, 0x1a2d54, 0.7));
    const spin = new THREE.Group(); // drag and idle turn
    const tilt = new THREE.Group(); // leans toward the pointer
    tilt.add(spin);
    scene.add(tilt);
    return {
      i,
      el,
      item,
      space: el.querySelector('.piece__space'),
      scene,
      spin,
      tilt,
      camera: new THREE.PerspectiveCamera(30, 1, 0.05, 20),
      radius: item.model === 'Pin' ? 0.32 : 0.5,
      rect: null,
      model: null,
      rot: item.model === 'Pin' ? -0.6 : 0,
      vel: 0,
      hover: 0,
      hoverTo: 0,
      px: 0,
      py: 0,
      press: 0,
      enter: 0,
      variant: 0,
      lastSide: 1,
      drag: null,
    };
  });

  // ---------------------------------------------------------------- models
  const ready = Promise.all(
    slots.map(async (s) => {
      if (s.item.model === 'Pin') {
        const pin = await createPin();
        await pin.wear(s.item.variants[0]);
        s.model = pin;
        s.spin.add(pin.group);
      } else {
        const set = await createStickerSet({ segments: 2 });
        set.layout(0.8);
        s.model = set;
        s.spin.add(set.group);
      }
    }),
  ).then(() => {
    slots.forEach((s) => renderer.compile(s.scene, s.camera));
    root.classList.add('is-3d');
  });

  // ---------------------------------------------------------------- layout
  let W = 0;
  let H = 0;
  const measure = () => {
    const r = root.getBoundingClientRect();
    W = r.width;
    H = r.height;
    renderer.setSize(W, H, false);
    for (const s of slots) {
      const b = s.space.getBoundingClientRect();
      // draw a little past the slot so a turning product is never clipped at its edge
      const pad = b.width * 0.18;
      s.inner = { w: b.width, h: b.height };
      s.rect = { x: b.left - r.left - pad, y: b.top - r.top - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
      const cam = s.camera;
      cam.aspect = s.rect.w / s.rect.h;
      cam.updateProjectionMatrix();
      const tv = Math.tan((cam.fov * Math.PI) / 360);
      const th = tv * cam.aspect;
      const d = Math.max((s.radius * (s.rect.h / s.inner.h)) / tv, (s.radius * (s.rect.w / s.inner.w)) / th);
      cam.position.set(0, s.radius * 0.12, d);
      cam.lookAt(0, 0, 0);
    }
  };
  new ResizeObserver(measure).observe(root);
  measure();

  // ---------------------------------------------------------------- input
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  for (const s of slots) {
    const el = s.el;
    el.addEventListener('pointerenter', () => (s.hoverTo = 1));
    el.addEventListener('pointerleave', () => {
      s.hoverTo = 0;
      s.px = s.py = 0;
    });
    el.addEventListener('pointermove', (e) => {
      const b = s.space.getBoundingClientRect();
      s.px = ((e.clientX - b.left) / b.width - 0.5) * 2;
      s.py = ((e.clientY - b.top) / b.height - 0.5) * 2;
      const d = s.drag;
      if (!d) return;
      const dx = e.clientX - d.x;
      d.x = e.clientX;
      d.moved += Math.abs(dx) + Math.abs(e.clientY - d.y0) * 0.2;
      s.rot += dx * 0.012;
      s.vel = (dx * 0.012) / Math.max(0.008, (e.timeStamp - d.t) / 1000);
      d.t = e.timeStamp;
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      s.drag = { x: e.clientX, y0: e.clientY, t: e.timeStamp, moved: 0 };
      s.vel = 0;
      s.press = 1;
      if (!fine) s.hoverTo = 1;
    });
    const release = () => {
      if (!s.drag) return;
      s.dragged = s.drag.moved > 8;
      s.drag = null;
      s.press = 0;
      s.vel = Math.max(-14, Math.min(14, s.vel));
      if (!fine) s.hoverTo = 0;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', () => {
      // the browser took the gesture for scrolling
      release();
      s.dragged = true;
    });
    el.addEventListener('click', (e) => {
      if (s.dragged) {
        s.dragged = false;
        e.preventDefault();
        return;
      }
      onOpen(s.item);
    });
  }

  // ---------------------------------------------------------------- frame
  let visible = false;
  let seen = false;
  let running = false;
  let last = 0;
  let t0 = 0;
  const loop = (now) => {
    if (!visible || document.hidden) {
      running = false;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - t0) / 1000;
    renderer.setScissor(0, 0, W, H);
    renderer.setViewport(0, 0, W, H);
    renderer.clear();
    for (const s of slots) {
      if (!s.model || !s.rect) continue;
      s.hover = damp(s.hover, s.hoverTo, 6, dt);
      // entrance: each product spins up into place, one after another
      s.enter = reduced ? 1 : easeOut((t - 0.15 - s.i * 0.18) / 1.3);
      const idle = reduced ? 0 : 1;
      if (!s.drag) {
        s.vel *= Math.pow(0.12, dt);
        if (s.item.model === 'Pin') {
          // a slow coin turn that speeds up a touch on hover; the design changes while the face is turned away
          s.rot += (s.vel + (0.55 + s.hover * 0.5) * idle) * dt;
          const side = Math.cos(s.rot) > 0 ? 1 : -1;
          if (side === -1 && s.lastSide === 1 && s.enter >= 1) {
            s.variant = (s.variant + 1) % s.item.variants.length;
            s.model.wear(s.item.variants[s.variant]);
          }
          s.lastSide = side;
        } else {
          // the set sways around facing front, and drifts back there after a spin
          s.rot += s.vel * dt;
          const front = Math.round(s.rot / TAU) * TAU + Math.sin(t * 0.45) * 0.45 * idle;
          if (Math.abs(s.vel) < 1.5) s.rot = damp(s.rot, front, 1.4, dt);
        }
      }
      const enterSpin = (1 - s.enter) * -2.6;
      s.spin.rotation.y = s.rot + enterSpin;
      s.tilt.rotation.x = damp(s.tilt.rotation.x, s.py * 0.22 * s.hover + 0.08, 5, dt);
      s.tilt.rotation.z = damp(s.tilt.rotation.z, -s.px * 0.08 * s.hover, 5, dt);
      const bob = idle * Math.sin(t * 1.3 + s.i * 1.7) * 0.022;
      s.tilt.position.y = bob + s.hover * 0.03;
      const scale = (0.72 + 0.28 * s.enter) * (1 + s.hover * 0.05 - s.press * 0.04);
      s.tilt.scale.setScalar(scale);
      if (s.item.model !== 'Pin') s.model.layout(0.6 + breath.v * 0.25 * idle + s.hover * 0.35, 0);

      const r = s.rect;
      const y = H - r.y - r.h; // GL counts from the bottom
      renderer.setViewport(r.x, y, r.w, r.h);
      renderer.setScissor(r.x, y, r.w, r.h);
      renderer.render(s.scene, s.camera);
      // the shadow and the label share the same breath and hover, set from here so they stay in step
      s.el.style.setProperty('--lift', (s.hover * 0.6 + bob * 12 + 0.4).toFixed(3));
    }
    requestAnimationFrame(loop);
  };
  const start = () => {
    if (running || !visible) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  };
  new IntersectionObserver(
    ([e]) => {
      visible = e.isIntersecting;
      if (visible && !seen) {
        seen = true;
        root.classList.add('is-in');
        ready.then(() => {
          t0 = performance.now();
          measure();
          start();
        });
        return;
      }
      if (visible && seen) ready.then(start);
    },
    { rootMargin: '120px 0px' },
  ).observe(root);
  document.addEventListener('visibilitychange', () => !document.hidden && start());
  return { ready, measure };
}
