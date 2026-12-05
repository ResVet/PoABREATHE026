import '@fontsource/lilita-one/400.css';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/base.css';
import './styles/sections.css';
import Lenis from 'lenis';
import { breath } from './core/breath.js';
import { createLoader, createNav, createHud, createCursor, createSound } from './ui/chrome.js';
import { setupSections } from './ui/sections.js';
import { setupShop } from './shop/shop.js';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;
const loader = createLoader();
loader.progress(0.06);

// smooth scroll (native scroll when the visitor prefers less motion)
const lenis = reduced ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.95, touchMultiplier: 1.3 });
lenis?.stop();
document.querySelectorAll('dialog, .timeline, .menu').forEach((el) => el.setAttribute('data-lenis-prevent', ''));
const scrollTo = (target) => {
  if (lenis) lenis.scrollTo(target, { offset: target === 0 ? 0 : -60, duration: 1.5 });
  else if (target === 0) window.scrollTo({ top: 0 });
  else target.scrollIntoView();
};
// pause page scrolling while a dialog is open
new MutationObserver(() => {
  const open = document.querySelector('dialog[open]');
  if (open) lenis?.stop();
  else if (!document.body.classList.contains('is-loading')) lenis?.start();
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

// sections where the page breathes are measured once and again on resize
let scenes = [];
const measure = () => {
  scenes = [...document.querySelectorAll('[data-scene]')].map((el) => ({
    name: el.dataset.scene,
    top: el.getBoundingClientRect().top + window.scrollY,
    height: el.offsetHeight,
  }));
};

// without WebGL the page still needs to know which scene it is in
function fallbackInfo(scrollY, vh) {
  const mid = scrollY + vh * 0.55;
  let cur = scenes[0];
  for (const s of scenes) if (s.top <= mid) cur = s;
  return { scene: cur?.name || 'hero', light: cur?.name === 'about' ? 1 : 0, ispu: 42, air: 'good' };
}

function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function setupHold() {
  const btn = document.querySelector('[data-hold]');
  const label = document.querySelector('[data-hold-label]');
  let resetTimer;
  const start = (e) => {
    e?.preventDefault();
    clearTimeout(resetTimer);
    breath.hold(true);
    btn.classList.add('is-holding');
    label.textContent = 'Tahan... lalu lepaskan';
  };
  const stop = () => {
    if (breath.mode !== 'hold') return;
    breath.hold(false);
    btn.classList.remove('is-holding');
    label.textContent = 'Hembuskan';
    resetTimer = setTimeout(() => (label.textContent = 'Tahan untuk tarik napas'), 1800);
  };
  btn.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && start(e));
  btn.addEventListener('keyup', (e) => (e.key === ' ' || e.key === 'Enter') && stop());
  // Space anywhere in the hero, unless the visitor is typing or on another control
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || e.target.closest('input, textarea, select, button, a, [contenteditable]')) return;
    if (window.scrollY < window.innerHeight * 0.6) start(e);
  });
  window.addEventListener('keyup', (e) => e.code === 'Space' && stop());
  return () => btn.style.setProperty('--hold', (0.18 + breath.v * 0.82).toFixed(3));
}

async function boot() {
  measure();
  new ResizeObserver(measure).observe(document.body);
  window.addEventListener('load', measure);

  let stage = null;
  let vel = 0;
  const nav = createNav({ scrollTo });
  const hud = createHud();
  const cursor = createCursor({ reduced });
  const sound = createSound();
  const holdUpdate = setupHold();
  const sections = setupSections({ stage: { setVariant: (v) => stage?.setVariant(v) }, reduced, getVelocity: () => vel });
  setupShop();

  if (webglOK()) {
    try {
      const { createStage } = await import('./gl/stage.js');
      stage = createStage({ canvas: document.querySelector('.gl'), reduced, onProgress: (p) => loader.progress(0.12 + p * 0.8) });
      await Promise.race([stage.ready, new Promise((r) => setTimeout(r, 12000))]);
    } catch (err) {
      console.warn('3D tidak tersedia, halaman tetap jalan tanpa 3D.', err);
      stage = null;
    }
  }
  if (document.fonts) await document.fonts.ready;
  await loader.done();
  lenis?.start();
  measure();

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    lenis?.raf(now);
    const scrollY = lenis ? lenis.scroll : window.scrollY;
    vel = lenis ? lenis.velocity : 0;
    const vh = window.innerHeight;
    breath.update(dt);
    root.style.setProperty('--breath', breath.v.toFixed(3));
    const info = stage ? stage.update(dt, { scrollY, vh, scenes, visible: !document.hidden }) : fallbackInfo(scrollY, vh);
    root.style.setProperty('--light', info.light.toFixed(3));
    nav.update(scrollY, info.scene, info.light, scrollY / Math.max(1, root.scrollHeight - vh));
    hud.update(dt, info, info.light > 0.5);
    cursor.update();
    sound.update(dt);
    holdUpdate();
    sections(dt, scrollY, vh);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot();
