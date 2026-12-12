// WebGL stage: the Blender-made lungs, the floating decor kit, haze, x-ray and line art.
// Each scene places the lungs in a rectangle of the screen (one set for landscape, one for portrait),
// so the framing holds on a phone, a tablet and a wide laptop alike. The stage eases toward the scene
// under the reading line every frame, and skips rendering when nothing 3D is on screen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import logoLines from '../data/logo-lines.json';
import { breath } from '../core/breath.js';

const C = { lung: '#DA3248', butter: '#FFEEB5', cream: '#FFF7DC', navy: '#1A2D54', navyLogo: '#26385B', creamLogo: '#FEFFF4' };

// cx, cy: centre of the lungs as a fraction of the viewport; h, w: the most of the viewport height or width
// they may take; vis 0 tucks them away (they shrink and rise, like a breath let go)
const BASE = { cx: 0.5, cy: 0.37, h: 0.56, w: 0.42, vis: 1, rx: 0, ry: 0, explode: 0, bloom: 1, xray: 0, dim: 0, line: 0, haze: 0, decor: 1 };
const LAND = {
  hero: {},
  about: { cx: 0.77, cy: 0.56, h: 0.62, w: 0.36, ry: -0.18, line: 1, decor: 0.3 },
  philo: { cy: 0.56, h: 0.58, w: 0.5 },
  haze: { cy: 0.47, h: 0.52, w: 0.45 },
  xray: { cx: 0.76, cy: 0.57, h: 0.74, w: 0.4, ry: -0.5, xray: 1, decor: 0.45 },
  event: { cx: 0.84, cy: 0.25, h: 0.3, w: 0.2, ry: 0.35, decor: 0.75 },
  merch: { vis: 0, decor: 0.5 },
  feed: { vis: 0, decor: 0.25 },
  journey: { cx: 0.13, cy: 0.55, h: 0.3, w: 0.18, ry: 0.5, decor: 0.4 },
  team: { vis: 0, decor: 0.4 },
  partner: { vis: 0, decor: 0.6 },
  footer: { vis: 0, decor: 0.85 },
};
const PORT = {
  hero: { cy: 0.27, h: 0.34, w: 0.86 },
  about: { vis: 0, decor: 0.25 },
  philo: { cy: 0.45, h: 0.34, w: 0.88 },
  haze: { cy: 0.42, h: 0.36, w: 0.9 },
  xray: { cy: 0.5, h: 0.5, w: 0.96, xray: 1, dim: 0.5, decor: 0.2 },
  event: { vis: 0, decor: 0.5 },
  merch: { vis: 0, decor: 0.3 },
  feed: { vis: 0, decor: 0.15 },
  journey: { vis: 0, decor: 0.3 },
  team: { vis: 0, decor: 0.25 },
  partner: { vis: 0, decor: 0.35 },
  footer: { vis: 0, decor: 0.5 },
};
const KEYS = Object.keys(BASE);
const TIER = {
  high: { dprMax: 1.75, dprMin: 1, decor: 22, octaves: 5, sheen: true, aa: true },
  mid: { dprMax: 1.5, dprMin: 0.85, decor: 12, octaves: 4, sheen: false, aa: true },
  low: { dprMax: 1.15, dprMin: 0.7, decor: 8, octaves: 3, sheen: false, aa: false },
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createStage({ canvas, reduced = false, tier = 'high', onProgress = () => {} }) {
  const Q = TIER[tier] || TIER.high;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  let dpr = Math.min(window.devicePixelRatio || 1, Q.dprMax);
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 9);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xfff1d8, 2.1);
  key.position.set(-3, 4, 5);
  const rim = new THREE.DirectionalLight(0xffe2a0, 2.4);
  rim.position.set(2.5, 2, -4);
  const fill = new THREE.DirectionalLight(0xbfd0ff, 0.9);
  fill.position.set(4, -1, 3);
  scene.add(new THREE.HemisphereLight(0xfff3d6, 0x1a2d54, 0.9), key, rim, fill);

  const holder = new THREE.Group(); // scene placement
  const spinner = new THREE.Group(); // pointer tilt and drag spin
  holder.add(spinner);
  scene.add(holder);

  const state = { ...BASE };
  const local = { philo: 0, haze: 0 };
  const info = { ispu: 42, light: 0, scene: 'hero', air: 'good', hudAway: false };
  const pointer = { nx: 0, ny: 0 };
  const drag = { on: false, last: 0, vel: 0, spin: 0, moved: 0 };
  const size = { w: 3.2, h: 3.1 }; // model size at scale 1, measured on load
  let variant = 'secondary';
  let introT = reduced ? 1 : 0;
  let introStart = 0;
  let replayBloom = 0;
  let beat = 0;
  let time = 0;
  let portrait = false;
  let ready = false;
  let clearedEmpty = false;

  // ---------------------------------------------------------------- materials
  const phys = (o) => new THREE.MeshPhysicalMaterial(o);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const rich = tier !== 'low';
  const mats = {
    lung: phys({ color: C.lung, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.16, ...(Q.sheen ? { sheen: 0.25, sheenColor: new THREE.Color('#ff9db0'), sheenRoughness: 0.5 } : {}) }),
    butter: rich ? phys({ color: C.butter, roughness: 0.34, clearcoat: 0.35 }) : std({ color: C.butter, roughness: 0.34 }),
    pulse: rich ? phys({ color: C.butter, roughness: 0.34, clearcoat: 0.35 }) : std({ color: C.butter, roughness: 0.34 }),
    cream: std({ color: C.cream, roughness: 0.5 }),
    navy: rich ? phys({ color: C.navy, roughness: 0.3, clearcoat: 0.4 }) : std({ color: C.navy, roughness: 0.3 }),
    core: rich ? phys({ color: C.navy, roughness: 0.3, clearcoat: 0.4 }) : std({ color: C.navy, roughness: 0.3 }),
    glow: new THREE.MeshBasicMaterial({ color: '#ffe38a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  const fadeMats = [mats.lung, mats.butter, mats.pulse, mats.cream, mats.navy, mats.core];
  const xrayUniforms = { uXray: { value: 0 }, uXrayColor: { value: new THREE.Color('#ffeeb5') } };
  mats.lung.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, xrayUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uXray;\nuniform vec3 uXrayColor;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uXrayColor * (0.25 + fres * 1.35), uXray);
        gl_FragColor.a *= mix(1.0, 0.06 + fres * 0.8, uXray);`);
  };
  const pulseUniforms = { uHead: { value: 0 }, uGlow: { value: 0.6 } };
  mats.pulse.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, pulseUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aT;\nvarying float vT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = aT;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHead;\nuniform float uGlow;\nvarying float vT;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float d = vT - uHead;
        float g = exp(-d * d / 0.0035) + 0.6 * exp(-pow(vT - uHead + 0.08, 2.0) / 0.0012);
        gl_FragColor.rgb += vec3(1.0, 0.25, 0.32) * g * uGlow;`);
  };

  // ---------------------------------------------------------------- loading
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, loaded, total) => onProgress(loaded / Math.max(1, total));
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);

  let lungs;
  let mixer;
  let actAssemble;
  let actBloom;
  let airways;
  const morphMeshes = [];
  const pickables = { flower: [], chest: [], all: [] };
  const lineGroup = new THREE.Group();
  const lineMats = [];
  const decor = [];
  const decorMeshes = [];

  function setupLungs(gltf) {
    lungs = gltf.scene.getObjectByName('Lungs') || gltf.scene;
    const box = new THREE.Box3().setFromObject(lungs);
    const centre = box.getCenter(new THREE.Vector3());
    const dims = box.getSize(new THREE.Vector3());
    size.w = dims.x;
    size.h = dims.y;
    lungs.position.sub(centre);
    spinner.add(lungs);
    lineGroup.position.copy(lungs.position);
    spinner.add(lineGroup);

    // gltf-transform moves animated meshes into unnamed child nodes, so read the part name from the nearest named ancestor
    const ROLE = /^(LobeL|LobeR|Pulse|Trachea|ChestRing|ChestCore|Petal[AB]\d|Dot[AB]|Airways)/;
    const roleOf = (o) => {
      for (let n = o; n && n !== lungs.parent; n = n.parent) {
        const m = n.name.match(ROLE);
        if (m) return m[1];
      }
      return '';
    };
    let pulse = null;
    lungs.traverse((o) => {
      if (!o.isMesh) return;
      const n = roleOf(o);
      if (n.startsWith('Lobe')) o.material = mats.lung;
      else if (n === 'Pulse') {
        o.material = mats.pulse;
        pulse = o;
      } else if (n === 'Trachea' || n === 'ChestRing') o.material = mats.butter;
      else if (n.startsWith('Petal')) o.material = mats.cream;
      else if (n.startsWith('Dot')) o.material = mats.navy;
      else if (n === 'ChestCore') o.material = mats.core;
      else if (n === 'Airways') {
        o.material = mats.glow;
        o.renderOrder = 2;
        o.visible = false;
        airways = o;
      }
      if (o.morphTargetInfluences) morphMeshes.push(o);
      if (n.startsWith('Petal') || n.startsWith('Dot')) pickables.flower.push(o);
      if (n.startsWith('Chest')) pickables.chest.push(o);
      if (n && n !== 'Airways') pickables.all.push(o);
    });

    // arc length along the pulse line for the heartbeat glow
    if (pulse) {
      lungs.updateMatrixWorld(true);
      const pts = logoLines.pulse.map(([x, y]) => new THREE.Vector2(x, y));
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
      const total = cum[cum.length - 1];
      const pos = pulse.geometry.attributes.position;
      const aT = new Float32Array(pos.count);
      const v = new THREE.Vector3();
      const toModel = new THREE.Matrix4().copy(lungs.matrixWorld).invert().multiply(pulse.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toModel).add(centre);
        let best = 1e9;
        let bt = 0;
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1];
          const abx = pts[k].x - a.x;
          const aby = pts[k].y - a.y;
          const t = clamp(((v.x - a.x) * abx + (v.y - a.y) * aby) / (abx * abx + aby * aby || 1), 0, 1);
          const dx = a.x + abx * t - v.x;
          const dy = a.y + aby * t - v.y;
          const d = dx * dx + dy * dy;
          if (d < best) {
            best = d;
            bt = (cum[k - 1] + Math.hypot(abx, aby) * t) / total;
          }
        }
        aT[i] = bt;
      }
      pulse.geometry.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    }

    mixer = new THREE.AnimationMixer(lungs);
    const clip = (name) => gltf.animations.find((a) => a.name === name);
    const scrub = (c) => {
      const a = mixer.clipAction(c);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.play();
      a.paused = true;
      return a;
    };
    if (clip('Assemble')) actAssemble = scrub(clip('Assemble'));
    if (clip('Bloom')) actBloom = scrub(clip('Bloom'));
  }

  function setupLines() {
    const make = (name, color) => {
      const pts = logoLines[name];
      const geo = new LineGeometry();
      geo.setPositions(pts.flatMap(([x, y]) => [x, y, 0.2]));
      const mat = new LineMaterial({ color, linewidth: 2.4, transparent: true, dashed: true, dashSize: 0, gapSize: 1e3, worldUnits: false });
      const line = new Line2(geo, mat);
      line.computeLineDistances();
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      mat.userData.len = len;
      lineMats.push(mat);
      lineGroup.add(line);
    };
    ['lobeL', 'lobeR', 'trachea', 'chest', 'flowerA', 'flowerB', 'dotA', 'dotB'].forEach((n) => make(n, C.navy));
    make('pulse', C.lung);
    lineGroup.visible = false;
  }

  // decor: one InstancedMesh per sticker part, so the floating stickers cost a handful of draw calls
  function setupDecor(gltf) {
    gltf.scene.updateMatrixWorld(true);
    const names = ['Star', 'Flower', 'Plus', 'Cloud', 'Asterisk', 'Sparkle', 'Pill'];
    const rnd = mulberry(20261205);
    const count = Q.decor;
    const perKind = names.map((_, k) => Math.floor(count / names.length) + (k < count % names.length ? 1 : 0));
    names.forEach((name, k) => {
      const node = gltf.scene.getObjectByName(name);
      if (!node || !perKind[k]) return;
      const parts = [];
      node.traverse((o) => o.isMesh && parts.push(o));
      const meshes = parts.map((p) => {
        const im = new THREE.InstancedMesh(p.geometry, p.material, perKind[k]);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false;
        im.userData.local = p.matrixWorld.clone();
        scene.add(im);
        decorMeshes.push(im);
        return im;
      });
      for (let i = 0; i < perKind[k]; i++) {
        const idx = decor.length;
        const angle = (idx / count) * Math.PI * 2 + rnd() * 0.4;
        const radius = 3.1 + rnd() * 2.6;
        decor.push({
          meshes,
          slot: i,
          base: new THREE.Vector3(Math.cos(angle) * radius * 1.35, Math.sin(angle) * radius * 0.72, -1.2 - rnd() * 3.2),
          scale: (name === 'Cloud' ? 0.95 : 0.6) * (0.75 + rnd() * 0.55),
          phase: rnd() * 6.28,
          rot: new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6),
          spin: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.6),
          push: new THREE.Vector3(),
        });
      }
    });
  }

  // ---------------------------------------------------------------- haze and air
  const hazeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    defines: { OCTAVES: Q.octaves },
    uniforms: { uTime: { value: 0 }, uHaze: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uTime; uniform float uHaze; uniform float uAspect;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for(int i=0;i<OCTAVES;i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        vec2 p = vec2(vUv.x * uAspect, vUv.y) * 2.2;
        float t = uTime * 0.05;
        float n = fbm(p + vec2(t * 1.6, -t) + fbm(p * 0.8 - t) * 1.4);
        float low = smoothstep(1.05, 0.0, vUv.y);
        float a = uHaze * clamp(0.38 + n * 0.75 * (0.55 + low * 0.6), 0.0, 1.0) * 0.9;
        gl_FragColor = vec4(mix(vec3(0.42, 0.38, 0.35), vec3(0.74, 0.68, 0.6), n), a);
      }`,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hazeMat);
  haze.frustumCulled = false;
  haze.renderOrder = 10;
  haze.visible = false;
  scene.add(haze);

  const AIR = tier === 'low' ? 120 : 220;
  const airPos = new Float32Array(AIR * 3);
  const airVel = new Float32Array(AIR * 3);
  const airLife = new Float32Array(AIR);
  const airGeo = new THREE.BufferGeometry();
  airGeo.setAttribute('position', new THREE.BufferAttribute(airPos, 3));
  const airMat = new THREE.PointsMaterial({ color: '#fff3c4', size: 0.05, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const air = new THREE.Points(airGeo, airMat);
  air.frustumCulled = false;
  air.visible = false;
  spinner.add(air);
  let airMode = 'idle';
  const airTop = new THREE.Vector3(0, 1.45, 0.05);
  function spawnAir(i, mode) {
    const a = Math.random() * Math.PI * 2;
    if (mode === 'in') {
      const r = 1.2 + Math.random() * 1.6;
      airPos.set([Math.cos(a) * r, 1.9 + Math.random() * 1.4, Math.sin(a) * 0.6 + 0.3], i * 3);
    } else {
      airPos.set([airTop.x + (Math.random() - 0.5) * 0.15, airTop.y, airTop.z], i * 3);
      airVel.set([Math.cos(a) * (0.6 + Math.random()), 1.2 + Math.random() * 1.4, Math.sin(a) * 0.5], i * 3);
    }
    airLife[i] = 1;
  }

  const readyPromise = Promise.all([
    loader.loadAsync('/models/lungs.glb').then(setupLungs),
    loader.loadAsync('/models/decor.glb').then(setupDecor),
  ]).then(() => {
    setupLines();
    resize();
    // compile the programs up front so the first scroll into x-ray or line art does not hitch
    renderer.compile(scene, camera);
    ready = true;
    introStart = performance.now();
    canvas.classList.add('is-ready');
  });

  // ---------------------------------------------------------------- scenes
  function sceneTarget(name, scrollY, s, vh) {
    const t = { ...BASE, ...((portrait ? PORT : LAND)[name] || {}) };
    const p = clamp((scrollY - s.top) / Math.max(1, s.height - vh), 0, 1);
    if (name === 'philo') {
      local.philo = p;
      t.explode = 0.9 * smooth(0.04, 0.22, p) * (1 - smooth(0.88, 1, p));
      // turn toward the part each note talks about
      t.ry = lerp(0, 0.55, smooth(0.36, 0.5, p)) - lerp(0, 1.15, smooth(0.6, 0.74, p));
      if (!portrait) t.cx += lerp(0, -0.07, smooth(0.36, 0.5, p)) + lerp(0, 0.03, smooth(0.6, 0.74, p));
    }
    if (name === 'haze') {
      local.haze = p;
      t.haze = smooth(0.02, 0.3, p) * (1 - smooth(0.62, 0.86, p));
      t.bloom = 1 - t.haze * 0.92;
    }
    return t;
  }

  function targetFor(scenes, scrollY, vh) {
    const mid = scrollY + vh * 0.55;
    let i = 0;
    for (let k = 0; k < scenes.length; k++) if (scenes[k].top <= mid) i = k;
    const a = scenes[i];
    const b = scenes[i + 1];
    const t = b ? smooth(b.top - vh * 0.55, b.top + vh * 0.05, mid) : 0;
    const sa = sceneTarget(a.name, scrollY, a, vh);
    const sb = b ? sceneTarget(b.name, scrollY, b, vh) : sa;
    const out = {};
    for (const k of KEYS) out[k] = lerp(sa[k], sb[k], t);
    out.light = lerp(a.name === 'about' ? 1 : 0, b && b.name === 'about' ? 1 : 0, t);
    info.scene = t > 0.5 && b ? b.name : a.name;
    return out;
  }

  // ---------------------------------------------------------------- interaction
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const interactive = 'a, button, input, select, textarea, label, dialog, [data-ring], .glass, summary';
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      pointer.nx = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.ny = -(e.clientY / window.innerHeight) * 2 + 1;
    }
    if (drag.on) {
      const dx = e.clientX - drag.last;
      drag.last = e.clientX;
      drag.moved += Math.abs(dx);
      drag.vel = dx * 0.006;
      drag.spin += drag.vel;
    }
  }, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest(interactive) || state.vis < 0.5) return;
    drag.on = true;
    drag.last = e.clientX;
    drag.moved = 0;
  });
  const endDrag = (e) => {
    if (!drag.on) return;
    drag.on = false;
    if (drag.moved < 6 && e.type === 'pointerup') pick(e.clientX, e.clientY);
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  function pick(cx, cy) {
    if (!lungs || !holder.visible) return;
    ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.intersectObjects(pickables.flower, false).length) replayBloom = 1;
    else if (raycaster.intersectObjects(pickables.chest, false).length) heartbeat();
    else if (raycaster.intersectObjects(pickables.all, false).length) heartbeat(0.6);
  }
  function heartbeat(strength = 1) {
    beat = Math.max(beat, strength);
    window.dispatchEvent(new CustomEvent('breathe:beat'));
  }
  // phones: tilt the lungs with the device (Android and most browsers fire this without a prompt)
  if (!reduced && window.matchMedia('(pointer: coarse)').matches) {
    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma == null) return;
      pointer.nx = clamp(e.gamma / 28, -1, 1);
      pointer.ny = clamp((45 - (e.beta ?? 45)) / 28, -1, 1);
    }, { passive: true });
  }

  // ---------------------------------------------------------------- resize and quality governor
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    portrait = w / h < 0.92;
    camera.aspect = w / h;
    camera.fov = portrait ? 38 : 30;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    hazeMat.uniforms.uAspect.value = w / h;
    lineMats.forEach((m) => m.resolution.set(w * dpr, h * dpr));
  }
  window.addEventListener('resize', resize);
  // keep frames under about 20 ms: step the resolution down when slow, back up when there is room
  let slow = 0;
  let fast = 0;
  function govern(dt) {
    if (dt > 0.021) {
      slow += dt;
      fast = 0;
    } else {
      fast += dt;
      slow = Math.max(0, slow - dt * 0.25);
    }
    const cap = Math.min(window.devicePixelRatio || 1, Q.dprMax);
    if (slow > 1.2 && dpr > Q.dprMin) {
      dpr = Math.max(Q.dprMin, dpr - 0.15);
      renderer.setPixelRatio(dpr);
      resize();
      slow = 0;
    } else if (fast > 6 && dpr < cap) {
      dpr = Math.min(cap, dpr + 0.1);
      renderer.setPixelRatio(dpr);
      resize();
      fast = 0;
    }
  }

  // ---------------------------------------------------------------- frame
  const tmp = new THREE.Vector3();
  const proj = new THREE.Vector3();
  const place = new THREE.Matrix4();
  const out4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const accentPrimary = new THREE.Color(C.navyLogo);
  const accentSecondary = new THREE.Color(C.butter);
  const corePrimary = new THREE.Color(C.creamLogo);
  const coreSecondary = new THREE.Color(C.navy);
  let transparentNow = false;

  function update(dt, { scrollY, vh, scenes, visible = true }) {
    if (!ready || !visible) return info;
    time += dt;
    govern(dt);
    const target = targetFor(scenes, scrollY, vh);
    const k = reduced ? 30 : 3.2;
    for (const key of KEYS) state[key] = damp(state[key], target[key], key === 'line' || key === 'haze' ? 2.4 : k, dt);
    info.light = damp(info.light, target.light, 4, dt);

    breath.targetRR = 12 + state.haze * 9;
    breath.jitter = state.haze;
    info.ispu = Math.round(42 + state.haze * 245);
    info.air = info.ispu > 200 ? 'bad' : info.ispu > 100 ? 'mid' : 'good';
    info.hudAway = ['event', 'merch', 'feed', 'journey', 'team', 'partner', 'footer'].includes(info.scene) || (info.scene === 'haze' && local.haze > 0.8);

    const lungsOn = state.vis > 0.01;
    const decorOn = state.decor > 0.02;
    const holding = breath.mode === 'hold';
    if (!(lungsOn || decorOn || state.haze > 0.005 || airMode !== 'idle' || holding)) {
      if (!clearedEmpty) {
        renderer.clear();
        clearedEmpty = true;
      }
      return info;
    }
    clearedEmpty = false;

    // Blender actions: "Assemble" plays once as the intro, then scroll scrubs it; "Bloom" opens the flowers
    if (introT < 1) introT = Math.min(1, (performance.now() - introStart) / 2600);
    const explode = Math.max(state.explode, 1 - introT);
    if (replayBloom > 0) replayBloom = Math.max(0, replayBloom - dt / 1.8);
    const bloom = Math.min(state.bloom, introT < 1 ? Math.max(0, introT * 1.4 - 0.4) : 1, 1 - replayBloom);
    if (lungsOn && mixer) {
      if (actAssemble) actAssemble.time = (1 - explode) * actAssemble.getClip().duration;
      if (actBloom) actBloom.time = bloom * actBloom.getClip().duration;
      mixer.update(0);
    }
    const b = breath.v;
    for (const m of morphMeshes) m.morphTargetInfluences[0] = b;

    // place the lungs in their screen rectangle
    const vH = 2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
    const vW = vH * camera.aspect;
    const fit = Math.min((state.h * vH) / size.h, (state.w * vW) / size.w);
    const vis = smooth(0, 1, state.vis);
    holder.visible = lungsOn;
    holder.position.set((state.cx - 0.5) * vW, (0.5 - state.cy) * vH + (1 - vis) * vH * 0.18 + Math.sin(time * 0.7) * 0.04 * fit, 0);
    const sc = fit * (0.35 + 0.65 * vis) * (1 + b * 0.025);
    holder.scale.set(sc, sc, sc * lerp(1, 0.04, smooth(0, 0.7, state.line)));
    holder.rotation.set(state.rx, state.ry, 0);

    if (!drag.on) {
      drag.spin += drag.vel;
      drag.vel *= Math.pow(0.04, dt);
      drag.spin = damp(drag.spin, 0, Math.abs(drag.vel) < 0.002 ? 1.6 : 0, dt);
    }
    spinner.rotation.x = damp(spinner.rotation.x, reduced ? 0 : -pointer.ny * 0.16, 3, dt);
    spinner.rotation.y = damp(spinner.rotation.y, (reduced ? 0 : pointer.nx * 0.3) + drag.spin, 5, dt);

    // fades: transparency only while something fades, so the usual frame stays opaque and cheap
    const solid = (1 - smooth(0.45, 0.85, state.line)) * vis;
    const dimmed = 1 - state.dim * 0.55;
    const needT = solid < 0.995 || state.xray > 0.002 || dimmed < 0.995;
    if (needT !== transparentNow) {
      transparentNow = needT;
      fadeMats.forEach((m) => (m.transparent = needT));
    }
    for (const m of fadeMats) {
      m.opacity = solid * dimmed;
      m.depthWrite = !needT;
    }
    xrayUniforms.uXray.value = state.xray;
    mats.glow.opacity = state.xray * 0.95 * solid;
    if (airways) airways.visible = state.xray > 0.01;
    lineGroup.visible = state.line > 0.01;
    if (lineGroup.visible) {
      lineMats.forEach((m) => {
        m.dashSize = m.userData.len * smooth(0.2, 1, state.line) + 1e-4;
        m.opacity = smooth(0.1, 0.4, state.line);
      });
    }

    const pv = variant === 'primary';
    const kc = 1 - Math.exp(-6 * dt);
    mats.butter.color.lerp(pv ? accentPrimary : accentSecondary, kc);
    mats.pulse.color.lerp(pv ? accentPrimary : accentSecondary, kc);
    mats.core.color.lerp(pv ? corePrimary : coreSecondary, kc);

    beat = Math.max(0, beat - dt * 0.9);
    pulseUniforms.uHead.value = ((time * (0.42 + beat * 0.8)) % 1.25) - 0.1;
    pulseUniforms.uGlow.value = 0.55 + beat * 1.2;

    hazeMat.uniforms.uTime.value = time;
    hazeMat.uniforms.uHaze.value = state.haze;
    haze.visible = state.haze > 0.005;

    // air: drawn into the trachea while holding, puffed out on release
    if (holding && airMode !== 'in') {
      airMode = 'in';
      for (let i = 0; i < AIR; i++) spawnAir(i, 'in');
    } else if (!holding && airMode === 'in') {
      airMode = 'out';
      for (let i = 0; i < AIR; i++) spawnAir(i, 'out');
    }
    air.visible = airMode !== 'idle';
    if (air.visible) {
      let alive = 0;
      for (let i = 0; i < AIR; i++) {
        if (airLife[i] <= 0) continue;
        alive++;
        const o = i * 3;
        if (airMode === 'in') {
          tmp.set(airTop.x - airPos[o], airTop.y - airPos[o + 1], airTop.z - airPos[o + 2]);
          const d = tmp.length();
          tmp.multiplyScalar(Math.min(1, dt * (1.2 + 2.2 / (d + 0.3))));
          airPos[o] += tmp.x;
          airPos[o + 1] += tmp.y;
          airPos[o + 2] += tmp.z;
          if (d < 0.08) spawnAir(i, 'in');
        } else {
          airPos[o] += airVel[o] * dt;
          airPos[o + 1] += airVel[o + 1] * dt;
          airPos[o + 2] += airVel[o + 2] * dt;
          airVel[o + 1] -= dt * 0.4;
          airLife[i] -= dt * 0.7;
        }
      }
      airGeo.attributes.position.needsUpdate = true;
      airMat.opacity = damp(airMat.opacity, airMode === 'in' ? 0.9 : alive ? 0.8 : 0, 6, dt);
      if (airMode === 'out' && !alive) airMode = 'idle';
    }

    // decor: floats, breathes, spins, and steps aside from the pointer
    const field = state.decor;
    decorMeshes.forEach((im) => (im.visible = decorOn));
    if (decorOn) {
      const spinY = scrollY * 0.00018 + pointer.nx * 0.08;
      const cosY = Math.cos(spinY);
      const sinY = Math.sin(spinY);
      for (const d of decor) {
        const bx = d.base.x + Math.cos(time * 0.4 + d.phase) * 0.1;
        const by = d.base.y + Math.sin(time * 0.6 + d.phase) * 0.18;
        const bz = d.base.z;
        tmp.set(bx * cosY + bz * sinY, by, -bx * sinY + bz * cosY).add(d.push);
        d.rot.x += d.spin.x * dt;
        d.rot.y += d.spin.y * dt;
        d.rot.z += d.spin.z * dt * 0.5;
        proj.copy(tmp).project(camera);
        const dx = proj.x - pointer.nx;
        const dy = proj.y - pointer.ny;
        const dist = Math.hypot(dx * camera.aspect, dy);
        const force = dist < 0.35 ? (0.35 - dist) * 3.2 : 0;
        d.push.x = damp(d.push.x, (dx / (dist || 1)) * force, 4, dt);
        d.push.y = damp(d.push.y, (dy / (dist || 1)) * force, 4, dt);
        quat.setFromEuler(d.rot);
        scl.setScalar(Math.max(1e-4, d.scale * field * (1 + b * 0.05)));
        place.compose(tmp, quat, scl);
        for (const im of d.meshes) im.setMatrixAt(d.slot, out4.multiplyMatrices(place, im.userData.local));
      }
      decorMeshes.forEach((im) => (im.instanceMatrix.needsUpdate = true));
    }

    renderer.render(scene, camera);
    return info;
  }

  return {
    ready: readyPromise,
    update,
    info,
    local,
    setVariant(v) {
      variant = v;
    },
    heartbeat,
    resize,
    get dpr() {
      return dpr;
    },
  };
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
