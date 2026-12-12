// Section behaviour that lives in the DOM (the WebGL side is in gl/stage.js).
import { breath } from '../core/breath.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const between = (p, a, b) => p >= a && p < b;

// element positions are measured once and again on resize, never inside the frame loop
const geo = new Map();
function measureAll() {
  geo.forEach((g, el) => {
    const r = el.getBoundingClientRect();
    g.top = r.top + window.scrollY;
    g.left = r.left;
    g.height = el.offsetHeight;
    g.width = r.width;
  });
}
function track(el) {
  geo.set(el, { top: 0, left: 0, height: 0, width: 0 });
  return geo.get(el);
}
function progressOf(el, scrollY, vh) {
  const g = geo.get(el);
  return clamp01((scrollY - g.top) / Math.max(1, g.height - vh));
}

// ---------------------------------------------------------------- "Tentang": words light up as you read
function setupStatement() {
  const el = $('[data-words]');
  if (!el) return () => {};
  const hot = ['asap', 'rokok,', 'polusi,', 'debu,', 'kabut', 'asap'];
  const words = el.textContent.trim().split(/\s+/);
  el.textContent = '';
  words.forEach((w, i) => {
    const s = document.createElement('span');
    s.className = 'w' + (hot.includes(w.toLowerCase()) && i > 8 ? ' w--hot' : '');
    s.textContent = w;
    el.append(s, i < words.length - 1 ? ' ' : '');
  });
  const spans = $$('.w', el);
  const g = track(el);
  let lastN = -1;
  return (scrollY, vh) => {
    const top = g.top - scrollY;
    if (top > vh * 1.2 || top + g.height < -vh * 0.5) return;
    const p = clamp01((vh * 0.82 - top) / (g.height + vh * 0.35));
    const n = Math.round(p * spans.length);
    if (n === lastN) return;
    lastN = n;
    spans.forEach((s, i) => s.classList.toggle('is-on', i < n));
  };
}

// ---------------------------------------------------------------- logo philosophy notes + version toggle
function setupPhilo(stage) {
  const section = $('#logo');
  const notes = $$('.note', section);
  const ranges = [[0.12, 0.38], [0.38, 0.62], [0.62, 0.96]];
  track(section);
  $$('[data-logo-variant]').forEach((b) =>
    b.addEventListener('click', () => {
      $$('[data-logo-variant]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      stage?.setVariant(b.dataset.logoVariant);
    }),
  );
  return (scrollY, vh) => {
    if (window.innerWidth < 900) return;
    const p = progressOf(section, scrollY, vh);
    notes.forEach((n, i) => n.classList.toggle('is-on', between(p, ...ranges[i])));
  };
}

// ---------------------------------------------------------------- haze story lines
function setupHaze() {
  const story = $('.haze-story');
  const lines = $$('[data-haze-line]');
  const ranges = [[0.06, 0.3], [0.3, 0.54], [0.54, 0.8]];
  track(story);
  return (scrollY, vh) => {
    const p = progressOf(story, scrollY, vh);
    lines.forEach((l, i) => l.classList.toggle('is-on', between(p, ...ranges[i])));
  };
}

// ---------------------------------------------------------------- character sheets: front, side, back
function setupChars() {
  $$('.char').forEach((card) => {
    const pics = $$('.char__views picture', card);
    const tabs = $$('.char__tabs button', card);
    let cur = 0;
    const show = (i) => {
      cur = (i + pics.length) % pics.length;
      pics.forEach((p, k) => p.classList.toggle('is-on', k === cur));
      tabs.forEach((t, k) => t.setAttribute('aria-pressed', String(k === cur)));
    };
    tabs.forEach((t, i) => t.addEventListener('click', () => show(i)));
    // swipe across the picture to turn the character around
    const views = $('.char__views', card);
    let x0 = null;
    views.addEventListener('pointerdown', (e) => (x0 = e.clientX));
    views.addEventListener('pointerup', (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      if (Math.abs(dx) > 30) show(cur + (dx < 0 ? 1 : -1));
      x0 = null;
    });
  });
}

// ---------------------------------------------------------------- Ruri and Ora swing on their ribbons
function setupSwings(getVelocity) {
  const items = $$('[data-swing]').map((el, i) => ({ el, g: track(el), a: 0, v: 0, phase: i * 1.7 }));
  let mx = -1e4;
  let my = -1e4;
  window.addEventListener('pointermove', (e) => ((mx = e.clientX), (my = e.clientY)), { passive: true });
  return (dt, t) => {
    const vel = getVelocity();
    for (const s of items) {
      const top = s.g.top - window.scrollY;
      if (!s.g.width || top + s.g.height < -50 || top > window.innerHeight + 50) continue;
      const cx = s.g.left + s.g.width / 2;
      const cy = top + s.g.height / 2;
      const near = Math.hypot(mx - cx, my - cy) < s.g.width * 0.7 ? (mx < cx ? 1 : -1) * 22 : 0;
      const torque = -s.a * 16 - s.v * 2.4 + vel * 0.9 + near + Math.sin(t * 1.3 + s.phase) * 3;
      s.v += torque * dt;
      s.a += s.v * dt;
      s.a = Math.max(-28, Math.min(28, s.a));
      s.el.style.transform = `rotate(${s.a.toFixed(2)}deg)`;
    }
  };
}

// ---------------------------------------------------------------- 4-4-4 breathing along with the lungs
function setupBreatheAlong() {
  const box = $('[data-breathe-along]');
  const btn = $('[data-breathe-start]');
  const stateEl = $('[data-breathe-state]');
  const orb = $('.breathe-along__orb span', box);
  let on = false;
  let lastText = '';
  btn.addEventListener('click', () => {
    on = !on;
    breath.guide(on);
    btn.textContent = on ? 'Berhenti' : 'Mulai';
    if (!on) stateEl.textContent = '';
  });
  const words = { in: 'Tarik napas', hold: 'Tahan', out: 'Buang napas' };
  return () => {
    orb.style.setProperty('--guide', breath.v.toFixed(3));
    if (!on) return;
    const txt = `${words[breath.phase]} ${breath.guideLeft}`;
    if (txt !== lastText) stateEl.textContent = lastText = txt;
  };
}

// ---------------------------------------------------------------- countdown and timeline
function setupCountdown() {
  const box = $('[data-countdown]');
  const target = new Date(box.dataset.countdown).getTime();
  const cells = Object.fromEntries($$('[data-cd]', box).map((b) => [b.dataset.cd, b]));
  const pad = (n) => String(n).padStart(2, '0');
  const tick = () => {
    let s = Math.max(0, Math.floor((target - Date.now()) / 1000));
    if (s === 0) {
      box.querySelector('.mono').textContent = 'BREATHE sedang berlangsung atau sudah selesai. Terima kasih!';
    }
    const d = Math.floor(s / 86400);
    s -= d * 86400;
    const h = Math.floor(s / 3600);
    s -= h * 3600;
    const m = Math.floor(s / 60);
    s -= m * 60;
    cells.d.textContent = pad(d);
    cells.h.textContent = pad(h);
    cells.m.textContent = pad(m);
    cells.s.textContent = pad(s);
  };
  tick();
  setInterval(tick, 1000);
}

function setupTimeline() {
  const list = $('[data-timeline]');
  const items = $$('li', list);
  // compare calendar days in Palembang time (WIB, UTC+7)
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  let next = -1;
  items.forEach((li, i) => {
    const done = li.dataset.date < today;
    li.classList.toggle('is-done', done);
    if (!done && next < 0) next = i;
  });
  if (next >= 0) items[next].classList.add('is-next');
  const doneCount = next < 0 ? items.length : next;
  list.style.setProperty('--n', String(items.length));
  list.style.setProperty('--done', `${((doneCount - 0.5) / items.length) * 100}%`);
}

// ---------------------------------------------------------------- committee from data/panitia.json
async function setupTeam() {
  const grid = $('[data-team]');
  try {
    const data = await (await fetch('/data/panitia.json')).json();
    const bph = document.createElement('article');
    bph.className = 'unit unit--bph glass';
    bph.innerHTML = '<p class="unit__code">BPH</p><h3>Badan Pengurus Harian</h3><ul></ul>';
    const ul = $('ul', bph);
    for (const m of data.bph) {
      const li = document.createElement('li');
      li.innerHTML = `<small></small><span></span>`;
      li.querySelector('small').textContent = m.role || 'BPH';
      li.querySelector('span').textContent = m.name;
      ul.append(li);
    }
    grid.append(bph);
    for (const d of data.divisions) {
      const el = document.createElement('article');
      el.className = 'unit glass';
      el.innerHTML = '<p class="unit__code"></p><h3></h3><dl><div><dt>Koordinator</dt><dd></dd></div><div><dt>Wakil koordinator</dt><dd></dd></div></dl>';
      el.querySelector('.unit__code').textContent = d.code;
      el.querySelector('h3').textContent = d.name;
      const dd = $$('dd', el);
      dd[0].textContent = d.koor || 'Menyusul';
      dd[1].textContent = d.wakoor || 'Menyusul';
      grid.append(el);
    }
  } catch {
    grid.innerHTML = '<p>Susunan panitia bisa dilihat di Ruang panitia.</p>';
  }
}

// ---------------------------------------------------------------- feed ring: a turning carousel of the Instagram slides
const FEED = [
  ['ruri-cover', 'DgKRVyTlnpv', 'Halo, Ruri'],
  ['ruri-story', 'DgKRVyTlnpv', 'Meet Ruri'],
  ['logo-cover', 'DgKRO79FoNS', 'Our Logo'],
  ['logo-parts', 'DgKRO79FoNS', 'Bagian logo'],
  ['logo-philosophy', 'DgKRO79FoNS', 'Filosofi logo'],
  ['ora-cover', 'DgKRHUQlmBT', 'Hai, Ora!'],
  ['ora-story', 'DgKRHUQlmBT', 'Meet Ora'],
  ['soon-1', 'DgCHRRdhRR3', 'Coming soon, bagian 1'],
  ['soon-2', 'DgCHMPThJY4', 'Coming soon, bagian 2'],
  ['soon-3', 'DgCHIrkhJLc', 'Coming soon, bagian 3'],
];
function setupRing(reduced) {
  const ring = $('[data-ring]');
  const track = document.createElement('div');
  track.className = 'ring__track';
  ring.append(track);
  const n = FEED.length;
  FEED.forEach(([img, code, label], i) => {
    const a = document.createElement('a');
    a.className = 'ring__item';
    a.href = `https://www.instagram.com/p/${code}/`;
    a.target = '_blank';
    a.rel = 'noopener';
    a.style.setProperty('--i', String(i));
    a.setAttribute('aria-label', `${label} (buka di Instagram)`);
    a.innerHTML = `<picture><source type="image/avif" srcset="/img/feed/${img}-640.avif"><img src="/img/feed/${img}-640.webp" alt="" width="640" height="850" loading="lazy" decoding="async" draggable="false"></picture>`;
    track.append(a);
  });
  let rot = 0;
  let vel = reduced ? 0 : 0.06;
  let dragging = false;
  let lastX = 0;
  let moved = 0;
  const layout = () => {
    const w = Math.min(300, Math.max(190, window.innerWidth * 0.22));
    const radius = (w / 2 / Math.tan(Math.PI / n)) * 1.12;
    ring.style.setProperty('--w', `${w}px`);
    ring.style.setProperty('--radius', `${radius}px`);
    ring.style.setProperty('--step', `${360 / n}deg`);
  };
  layout();
  window.addEventListener('resize', layout);
  ring.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    moved = 0;
    ring.setPointerCapture(e.pointerId);
  });
  ring.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    moved += Math.abs(dx);
    vel = dx * 0.25;
    rot += vel;
  });
  const end = () => (dragging = false);
  ring.addEventListener('pointerup', end);
  ring.addEventListener('pointercancel', end);
  // a drag should not open the post
  ring.addEventListener('click', (e) => {
    if (moved > 8) e.preventDefault();
  }, true);
  ring.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') rot -= 360 / n;
    if (e.key === 'ArrowLeft') rot += 360 / n;
  });
  let onScreen = false;
  new IntersectionObserver(([e]) => (onScreen = e.isIntersecting)).observe(ring);
  return (dt, scrollVel) => {
    if (!onScreen) return;
    if (!dragging) {
      vel += ((reduced ? 0 : 0.06) - vel) * Math.min(1, dt * 1.5);
      rot += vel + scrollVel * 0.02;
    }
    track.style.setProperty('--rot', `${rot.toFixed(2)}deg`);
  };
}

// ---------------------------------------------------------------- reveal on enter
function setupReveals() {
  const targets = $$('.title, .lede, .kicker, .fact, .day, .char, .countdown, .timeline li, .about__text p, .acronym li, .partner__inner, .breathe-along, .shop__status');
  targets.forEach((el) => el.setAttribute('data-reveal', ''));
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('is-in');
          io.unobserve(en.target);
        }
      });
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  targets.forEach((el, i) => {
    el.style.transitionDelay = `${(i % 4) * 70}ms`;
    io.observe(el);
  });
  return io;
}

export function setupSections({ stage, reduced, getVelocity }) {
  new ResizeObserver(() => measureAll()).observe(document.body);
  window.addEventListener('load', measureAll);
  $$('.hero__word b').forEach((b, i) => b.style.setProperty('--i', String(i)));
  const statement = setupStatement();
  const philo = setupPhilo(stage);
  const haze = setupHaze();
  setupChars();
  const swings = setupSwings(getVelocity);
  const along = setupBreatheAlong();
  setupCountdown();
  setupTimeline();
  setupTeam();
  const ring = setupRing(reduced);
  const io = setupReveals();
  // cards added later (shop, team) join the reveal
  const watch = new MutationObserver((muts) => {
    muts.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && n.matches('.card, .unit')) {
        n.setAttribute('data-reveal', '');
        io.observe(n);
      }
    }));
  });
  $$('[data-products], [data-team]').forEach((el) => watch.observe(el, { childList: true }));

  measureAll();
  let t = 0;
  return (dt, scrollY, vh) => {
    t += dt;
    statement(scrollY, vh);
    philo(scrollY, vh);
    haze(scrollY, vh);
    swings(dt, t);
    along();
    ring(dt, getVelocity());
  };
}
