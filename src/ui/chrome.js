// Page chrome: loader, nav, menu, section ruler, breathing monitor, cursor, glass glint, sound, toast.
import logoLines from '../data/logo-lines.json';
import { breath } from '../core/breath.js';

const NS = 'http://www.w3.org/2000/svg';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ---------------------------------------------------------------- loader: the logo outline draws itself
export function createLoader() {
  const svg = $('.loader__lines');
  const count = $('[data-loader-count]');
  const phase = $('[data-loader-phase]');
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('transform', 'scale(1,-1)');
  svg.appendChild(g);
  const paths = Object.entries(logoLines).map(([name, pts]) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M' + pts.map(([x, y]) => `${x} ${y}`).join(' L'));
    if (name === 'pulse' || name.startsWith('lobe')) p.classList.toggle('is-red', name === 'pulse');
    g.appendChild(p);
    const len = p.getTotalLength();
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = `${len}`;
    return { p, len };
  });
  let shown = 0;
  let target = 0;
  let raf = 0;
  const tick = () => {
    shown += (target - shown) * 0.12;
    count.textContent = String(Math.round(shown * 100));
    paths.forEach(({ p, len }) => (p.style.strokeDashoffset = String(len * (1 - shown))));
    if (Math.abs(target - shown) > 0.002) raf = requestAnimationFrame(tick);
  };
  return {
    progress(v) {
      target = Math.max(target, Math.min(1, v));
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    },
    async done() {
      this.progress(1);
      await new Promise((r) => setTimeout(r, 450));
      phase.textContent = 'Hembuskan';
      await new Promise((r) => setTimeout(r, 650));
      document.body.classList.remove('is-loading');
    },
  };
}

// ---------------------------------------------------------------- nav, menu, ruler
export function createNav({ scrollTo }) {
  const nav = $('[data-nav]');
  const menuBtn = $('[data-menu]');
  const menu = $('[data-menu-panel]');
  const links = $$('.nav__links a');
  const rulerItems = $$('.ruler li');
  const rulerFill = $('[data-ruler-fill]');
  const ruler = $('.ruler');
  let lastY = 0;
  let lastP = '';

  const setMenu = (open) => {
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.textContent = open ? 'Tutup' : 'Menu';
    document.documentElement.classList.toggle('menu-open', open);
  };
  menuBtn.addEventListener('click', () => setMenu(menu.hidden));
  menu.addEventListener('click', (e) => {
    if (e.target.closest('a')) setMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) setMenu(false);
  });

  // in-page links glide with Lenis
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    const el = id === '#top' ? document.body : $(id);
    if (!el) return;
    e.preventDefault();
    scrollTo(id === '#top' ? 0 : el);
    history.replaceState(null, '', id);
  });

  return {
    update(scrollY, sceneName, light, docProgress) {
      const down = scrollY > lastY + 2;
      const up = scrollY < lastY - 2;
      if (scrollY > window.innerHeight * 0.9 && down && menu.hidden) nav.classList.add('is-hidden');
      else if (up || scrollY < 40) nav.classList.remove('is-hidden');
      lastY = scrollY;
      document.body.classList.toggle('on-light', light > 0.5);
      const map = { hero: 'top', about: 'tentang', philo: 'logo', haze: 'ruri-ora', xray: 'ispa', event: 'acara', merch: 'merch', feed: 'feed', journey: 'feed', team: 'panitia', partner: 'panitia', footer: 'panitia' };
      const id = map[sceneName] || 'top';
      links.forEach((l) => l.classList.toggle('is-active', l.getAttribute('href') === `#${id}`));
      rulerItems.forEach((li) => li.classList.toggle('is-active', li.dataset.for === id));
      const p = docProgress.toFixed(3);
      if (p !== lastP) rulerFill.style.setProperty('--p', (lastP = p));
      ruler.classList.toggle('is-quiet', sceneName === 'hero'); // the hero text starts where the index sits
    },
  };
}

// ---------------------------------------------------------------- breathing monitor
export function createHud() {
  const hud = $('.hud');
  const phaseEl = $('[data-hud-phase]');
  const rrEl = $('[data-hud-rr]');
  const ispuEl = $('[data-hud-ispu]');
  const labelEl = $('[data-hud-ispu-label]');
  const cv = $('[data-hud-trace]');
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  const hist = new Float32Array(W);
  let acc = 0;
  let textAcc = 1;
  let blip = 0;
  window.addEventListener('breathe:beat', () => (blip = 1));
  const PHASE = { in: 'Tarik napas', hold: 'Tahan', out: 'Hembuskan' };
  const label = (v) => (v <= 50 ? 'Baik' : v <= 100 ? 'Sedang' : v <= 200 ? 'Tidak sehat' : v <= 300 ? 'Sangat tidak sehat' : 'Berbahaya');

  return {
    update(dt, info, onLight) {
      textAcc += dt;
      if (textAcc > 0.12) {
        textAcc = 0;
        phaseEl.textContent = PHASE[breath.phase];
        rrEl.textContent = String(Math.round(breath.mode === 'guide' ? 5 : breath.rr));
        ispuEl.textContent = String(info.ispu);
        labelEl.textContent = label(info.ispu);
        hud.dataset.air = info.air;
        hud.classList.toggle('is-away', !!info.hudAway);
      }
      acc += dt * 60;
      while (acc >= 1) {
        acc -= 1;
        hist.copyWithin(0, 1);
        blip = Math.max(0, blip - 0.08);
        hist[W - 1] = breath.v + (blip > 0.6 ? (blip - 0.6) * 2.2 : 0);
      }
      // nothing to draw when the monitor is hidden (small screens) or tucked away
      if (hud.classList.contains('is-away') || !hud.offsetWidth) return;
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = onLight ? '#dd083d' : '#ffeeb5';
      ctx.beginPath();
      for (let x = 0; x < W; x++) {
        const y = H - 6 - hist[x] * (H - 14);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    },
  };
}

// ---------------------------------------------------------------- cursor follower and glass glint
export function createCursor({ reduced }) {
  const el = $('.cursor');
  let x = -100;
  let y = -100;
  let tx = -100;
  let ty = -100;
  window.addEventListener('pointermove', (e) => {
    tx = e.clientX;
    ty = e.clientY;
    const glass = e.target.closest?.('.glass');
    if (glass) {
      const r = glass.getBoundingClientRect();
      glass.style.setProperty('--gx', `${e.clientX - r.left}px`);
      glass.style.setProperty('--gy', `${e.clientY - r.top}px`);
    }
    el.classList.toggle('is-hover', !!e.target.closest?.('a, button, [data-ring], label, summary'));
  }, { passive: true });
  return {
    update(b = 0) {
      x += (tx - x) * (reduced ? 1 : 0.2);
      y += (ty - y) * (reduced ? 1 : 0.2);
      el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${(0.8 + b * 0.35).toFixed(3)})`;
    },
  };
}

// ---------------------------------------------------------------- sound: synthesised airflow and a soft heartbeat (off until asked)
export function createSound() {
  const btn = $('[data-sound]');
  let ctx;
  let gain;
  let filter;
  let on = false;
  let lastV = 0;
  let beatT = 0;

  function start() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  }
  function thump(strength = 1) {
    if (!ctx) return;
    const t = ctx.currentTime;
    [0, 0.17].forEach((off, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(70 - i * 12, t + off);
      o.frequency.exponentialRampToValueAtTime(38, t + off + 0.16);
      g.gain.setValueAtTime(0.0001, t + off);
      g.gain.exponentialRampToValueAtTime(0.22 * strength * (i ? 0.6 : 1), t + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(t + off);
      o.stop(t + off + 0.25);
    });
  }
  window.addEventListener('breathe:beat', () => on && thump(1.4));
  btn.addEventListener('click', async () => {
    on = !on;
    btn.setAttribute('aria-pressed', String(on));
    if (on && !ctx) start();
    if (ctx) on ? await ctx.resume() : await ctx.suspend();
  });

  return {
    update(dt) {
      if (!on || !ctx) return;
      const flow = (breath.v - lastV) / Math.max(dt, 1e-3);
      lastV = breath.v;
      const level = Math.min(0.12, Math.abs(flow) * 0.05);
      gain.gain.setTargetAtTime(level, ctx.currentTime, 0.08);
      filter.frequency.setTargetAtTime(flow > 0 ? 1400 : 700, ctx.currentTime, 0.2);
      beatT += dt;
      if (beatT > 60 / 72) {
        beatT = 0;
        thump(0.5);
      }
    },
  };
}

// ---------------------------------------------------------------- toast
let toastTimer;
export function toast(msg, ms = 4200) {
  const el = $('[data-toast]');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}
