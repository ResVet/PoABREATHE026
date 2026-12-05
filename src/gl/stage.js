// WebGL stage: the Blender-made lungs, the floating decor kit, haze, x-ray and line art.
// The page scroll picks a scene; every frame the stage eases toward that scene's state.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import logoLines from '../data/logo-lines.json';
import { breath } from '../core/breath.js';

const C = {
  lung: '#DA3248',
  butter: '#FFEEB5',
  cream: '#FFF7DC',
  navy: '#1A2D54',
  navyLogo: '#26385B',
  creamLogo: '#FEFFF4',
};

const BASE = { x: 0, y: 0.74, z: 0, s: 0.8, rx: 0, ry: 0, explode: 0, bloom: 1, xray: 0, line: 0, haze: 0, decor: 1 };
const SCENES = {
  hero: { ...BASE },
  about: { ...BASE, x: 2.75, y: -0.3, s: 0.74, ry: -0.18, line: 1, decor: 0.3 },
  philo: { ...BASE, y: -0.12, s: 0.8 },
  haze: { ...BASE, y: 0.3, s: 0.78 },
  xray: { ...BASE, x: 2.5, y: -0.35, s: 0.9, ry: -0.5, xray: 1, decor: 0.45 },
  event: { ...BASE, x: 2.75, y: 0.9, s: 0.52, ry: 0.35, decor: 0.75 },
  merch: { ...BASE, y: 4.6, s: 0.6, decor: 0.55 },
  feed: { ...BASE, y: 4.6, s: 0.6, decor: 0.25 },
  journey: { ...BASE, x: -2.7, y: 0.45, s: 0.5, ry: 0.5, decor: 0.4 },
  team: { ...BASE, y: 4.6, s: 0.5, decor: 0.4 },
  partner: { ...BASE, y: 4.6, s: 0.5, decor: 0.6 },
  footer: { ...BASE, y: 4.6, s: 0.6, decor: 0.9 },
};
// phones: one column of text, so the lungs move to free space or step out of the way
const MOBILE = {
  hero: { x: 0, y: 1.25, s: 0.62 },
  about: { y: 4.6, line: 0 },
  philo: { x: 0, y: -0.25, s: 0.55 },
  haze: { x: 0, y: 0.9, s: 0.55 },
  xray: { x: 0.85, y: 1.85, s: 0.38, ry: -0.4 },
  event: { y: 4.6 },
  journey: { y: 4.6 },
};
const KEYS = Object.keys(BASE);

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export function createStage({ canvas, reduced = false, onProgress = () => {} }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 9);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;

  const hemi = new THREE.HemisphereLight(0xfff3d6, 0x1a2d54, 0.9);
  const key = new THREE.DirectionalLight(0xfff1d8, 2.1);
  key.position.set(-3, 4, 5);
  const rim = new THREE.DirectionalLight(0xffe2a0, 2.4);
  rim.position.set(2.5, 2, -4);
  const fill = new THREE.DirectionalLight(0xbfd0ff, 0.9);
  fill.position.set(4, -1, 3);
  scene.add(hemi, key, rim, fill);

  const holder = new THREE.Group(); // scene transforms
  const spinner = new THREE.Group(); // pointer tilt and drag spin
  holder.add(spinner);
  scene.add(holder);

  const state = { ...SCENES.hero, solid: 1 };
  const local = { philo: 0, haze: 0 };
  const info = { ispu: 42, light: 0, scene: 'hero', air: 'good' };
  const pointer = { x: 0, y: 0, nx: 0, ny: 0, inside: false };
  const drag = { on: false, x0: 0, last: 0, vel: 0, spin: 0, moved: 0 };
  let variant = 'secondary';
  let introT = 0;
  let introStart = 0;
  let replayBloom = 0;
  let beat = 0;
  let time = 0;
  let mobile = false;
  let ready = false;

  // ---------------------------------------------------------------- materials
  const mats = {
    lung: new THREE.MeshPhysicalMaterial({ color: C.lung, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.16, sheen: 0.25, sheenColor: new THREE.Color('#ff9db0'), sheenRoughness: 0.5, transparent: true }),
    butter: new THREE.MeshPhysicalMaterial({ color: C.butter, roughness: 0.34, clearcoat: 0.35, transparent: true }),
    pulse: new THREE.MeshPhysicalMaterial({ color: C.butter, roughness: 0.34, clearcoat: 0.35, transparent: true }),
    cream: new THREE.MeshPhysicalMaterial({ color: C.cream, roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color('#ffffff'), transparent: true }),
    navy: new THREE.MeshPhysicalMaterial({ color: C.navy, roughness: 0.3, clearcoat: 0.4, transparent: true }),
    core: new THREE.MeshPhysicalMaterial({ color: C.navy, roughness: 0.3, clearcoat: 0.4, transparent: true }),
    glow: new THREE.MeshBasicMaterial({ color: '#ffe38a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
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
  const morphMeshes = [];
  const pickables = { flower: [], chest: [] };
  const recolor = { accent: [], core: [] };
  const fadeMats = new Set();
  let airways;

  const lineGroup = new THREE.Group();
  const lineMats = [];
  const decor = [];
  const decorGroup = new THREE.Group();
  scene.add(decorGroup);

  function setupLungs(gltf) {
    lungs = gltf.scene.getObjectByName('Lungs') || gltf.scene;
    // centre the model on its bounding box
    const box = new THREE.Box3().setFromObject(lungs);
    const centre = box.getCenter(new THREE.Vector3());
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
      o.userData.role = n;
      if (n.startsWith('Lobe')) o.material = mats.lung;
      else if (n === 'Pulse') {
        o.material = mats.pulse;
        pulse = o;
      } else if (n === 'Trachea' || n === 'ChestRing') o.material = mats.butter;
      else if (n.startsWith('Petal')) o.material = mats.cream;
      else if (n.startsWith('Dot')) o.material = mats.navy;
      else if (n === 'ChestCore') o.material = mats.core;
      else if (n === 'Airways') o.material = mats.glow;
      if (o.morphTargetInfluences) morphMeshes.push(o);
      if (n.startsWith('Petal') || n.startsWith('Dot')) pickables.flower.push(o);
      if (n.startsWith('Chest')) pickables.chest.push(o);
      if (n === 'Airways') {
        airways = o;
        o.renderOrder = 2;
      }
    });
    Object.values(mats).forEach((m) => m !== mats.glow && fadeMats.add(m));
    recolor.accent.push(mats.butter, mats.pulse);
    recolor.core.push(mats.core);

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
          const b = pts[k];
          const abx = b.x - a.x;
          const aby = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((v.x - a.x) * abx + (v.y - a.y) * aby) / (abx * abx + aby * aby || 1)));
          const dx = a.x + abx * t - v.x;
          const dy = a.y + aby * t - v.y;
          const d = dx * dx + dy * dy;
          if (d < best) {
            best = d;
            bt = (cum[k - 1] + Math.sqrt(abx * abx + aby * aby) * t) / total;
          }
        }
        aT[i] = bt;
      }
      pulse.geometry.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    }

    mixer = new THREE.AnimationMixer(lungs);
    const clip = (name) => gltf.animations.find((a) => a.name === name);
    if (clip('Assemble')) {
      actAssemble = mixer.clipAction(clip('Assemble'));
      actAssemble.setLoop(THREE.LoopOnce, 1);
      actAssemble.clampWhenFinished = true;
      actAssemble.play();
      actAssemble.paused = true;
    }
    if (clip('Bloom')) {
      actBloom = mixer.clipAction(clip('Bloom'));
      actBloom.setLoop(THREE.LoopOnce, 1);
      actBloom.clampWhenFinished = true;
      actBloom.play();
      actBloom.paused = true;
    }
  }

  function setupLines() {
    // the logo as a line drawing, floating just in front of the lungs' middle plane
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
  }

  function setupDecor(gltf) {
    const kinds = ['Star', 'Flower', 'Plus', 'Cloud', 'Asterisk', 'Sparkle', 'Pill'];
    const bases = kinds.map((k) => gltf.scene.getObjectByName(k)).filter(Boolean);
    const rnd = mulberry(20261205);
    const count = window.innerWidth < 900 ? 12 : 22;
    for (let i = 0; i < count; i++) {
      const src = bases[i % bases.length];
      const m = src.clone();
      const angle = (i / count) * Math.PI * 2 + rnd() * 0.4;
      const radius = 3.1 + rnd() * 2.6;
      const base = new THREE.Vector3(Math.cos(angle) * radius * 1.35, Math.sin(angle) * radius * 0.72, -1.2 - rnd() * 3.2);
      const scale = (src.name === 'Cloud' ? 0.95 : 0.6) * (0.75 + rnd() * 0.55);
      m.traverse((o) => {
        if (o.isMesh) o.material = o.material.clone();
      });
      decorGroup.add(m);
      decor.push({ m, base, scale, phase: rnd() * 6.28, spin: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.6), push: new THREE.Vector3() });
    }
  }

  // ---------------------------------------------------------------- haze and particles
  const hazeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uHaze: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uTime; uniform float uHaze; uniform float uAspect;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for(int i=0;i<5;i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        vec2 p = vec2(vUv.x * uAspect, vUv.y) * 2.2;
        float t = uTime * 0.05;
        float n = fbm(p + vec2(t * 1.6, -t) + fbm(p * 0.8 - t) * 1.4);
        float low = smoothstep(1.05, 0.0, vUv.y);
        float a = uHaze * clamp(0.38 + n * 0.75 * (0.55 + low * 0.6), 0.0, 1.0) * 0.9;
        vec3 smoke = mix(vec3(0.42, 0.38, 0.35), vec3(0.74, 0.68, 0.6), n);
        gl_FragColor = vec4(smoke, a);
      }`,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hazeMat);
  haze.frustumCulled = false;
  haze.renderOrder = 10;
  scene.add(haze);

  const AIR = 220;
  const airPos = new Float32Array(AIR * 3);
  const airVel = new Float32Array(AIR * 3);
  const airLife = new Float32Array(AIR);
  const airGeo = new THREE.BufferGeometry();
  airGeo.setAttribute('position', new THREE.BufferAttribute(airPos, 3));
  const airMat = new THREE.PointsMaterial({ color: '#fff3c4', size: 0.05, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const air = new THREE.Points(airGeo, airMat);
  air.frustumCulled = false;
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

  // ---------------------------------------------------------------- load everything
  const readyPromise = Promise.all([
    loader.loadAsync('/models/lungs.glb').then(setupLungs),
    loader.loadAsync('/models/decor.glb').then(setupDecor),
  ]).then(() => {
    setupLines();
    resize();
    ready = true;
    introT = reduced ? 1 : 0;
    introStart = performance.now();
    canvas.classList.add('is-ready');
  });

  // ---------------------------------------------------------------- scene blending
  function targetFor(scenes, scrollY, vh) {
    const mid = scrollY + vh * 0.55;
    let i = 0;
    for (let k = 0; k < scenes.length; k++) if (scenes[k].top <= mid) i = k;
    const a = scenes[i];
    const b = scenes[i + 1];
    let t = 0;
    if (b) t = smooth(b.top - vh * 0.55, b.top + vh * 0.05, mid);
    const sa = sceneState(a, scrollY, vh);
    const sb = b ? sceneState(b, scrollY, vh) : sa;
    const out = {};
    for (const k of KEYS) out[k] = lerp(sa[k], sb[k], t);
    out.light = lerp(a.name === 'about' ? 1 : 0, b && b.name === 'about' ? 1 : 0, t);
    info.scene = t > 0.5 && b ? b.name : a.name;
    return out;
  }

  function sceneState(s, scrollY, vh) {
    const base = { ...(SCENES[s.name] || BASE) };
    const p = Math.min(1, Math.max(0, (scrollY - s.top) / Math.max(1, s.height - vh)));
    if (s.name === 'philo') {
      local.philo = p;
      const ex = smooth(0.04, 0.22, p) * (1 - smooth(0.88, 1, p));
      base.explode = ex * 0.9;
      // turn towards the part each note talks about
      base.ry = lerp(0, 0.55, smooth(0.36, 0.5, p)) - lerp(0, 1.15, smooth(0.6, 0.74, p));
      base.s = 0.8 + 0.06 * smooth(0.6, 0.74, p);
      base.x = lerp(0, -0.55, smooth(0.36, 0.5, p)) + lerp(0, 0.2, smooth(0.6, 0.74, p));
    }
    if (s.name === 'haze') {
      local.haze = p;
      const h = smooth(0.02, 0.3, p) * (1 - smooth(0.62, 0.86, p));
      base.haze = h;
      base.bloom = 1 - h * 0.92;
    }
    if (mobile) Object.assign(base, MOBILE[s.name] || {});
    return base;
  }

  // ---------------------------------------------------------------- interaction
  const raycaster = new THREE.Raycaster();
  function onPointerMove(e) {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.nx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ny = -(e.clientY / window.innerHeight) * 2 + 1;
    if (drag.on) {
      const dx = e.clientX - drag.last;
      drag.last = e.clientX;
      drag.moved += Math.abs(dx);
      drag.vel = dx * 0.006;
      drag.spin += drag.vel;
    }
  }
  const interactive = 'a, button, input, select, textarea, label, dialog, [data-ring], .glass, summary';
  function onPointerDown(e) {
    if (e.button !== 0 || e.target.closest(interactive)) return;
    if (!['hero', 'philo', 'footer', 'xray', 'about'].includes(info.scene)) return;
    drag.on = true;
    drag.last = e.clientX;
    drag.moved = 0;
  }
  function onPointerUp(e) {
    if (!drag.on) return;
    drag.on = false;
    if (drag.moved < 6) pick(e.clientX, e.clientY);
  }
  function pick(cx, cy) {
    if (!lungs) return;
    raycaster.setFromCamera(new THREE.Vector2((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1), camera);
    if (raycaster.intersectObjects(pickables.flower, false).length) replayBloom = 1;
    else if (raycaster.intersectObjects(pickables.chest, false).length) heartbeat();
  }
  function heartbeat() {
    beat = 1;
    window.dispatchEvent(new CustomEvent('breathe:beat'));
  }
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);

  // ---------------------------------------------------------------- resize and quality
  let w = 0;
  let h = 0;
  function resize() {
    w = window.innerWidth;
    h = window.innerHeight;
    mobile = w < 900;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = mobile ? 38 : 30;
    camera.updateProjectionMatrix();
    hazeMat.uniforms.uAspect.value = w / h;
    lineMats.forEach((m) => m.resolution.set(w * dpr, h * dpr));
  }
  window.addEventListener('resize', resize);
  let slowFor = 0;
  function adapt(dt) {
    if (dt > 0.028) slowFor += dt;
    else slowFor = Math.max(0, slowFor - dt * 0.5);
    if (slowFor > 2.5 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      renderer.setPixelRatio(dpr);
      resize();
      slowFor = 0;
    }
  }

  // ---------------------------------------------------------------- frame
  const tmp = new THREE.Vector3();
  const accentPrimary = new THREE.Color(C.navyLogo);
  const accentSecondary = new THREE.Color(C.butter);
  const corePrimary = new THREE.Color(C.creamLogo);
  const coreSecondary = new THREE.Color(C.navy);

  function update(dt, { scrollY, vh, scenes, visible = true }) {
    if (!ready || !visible) return info;
    time += dt;
    adapt(dt);
    const target = targetFor(scenes, scrollY, vh);
    const k = reduced ? 30 : 3.2;
    for (const key of KEYS) state[key] = damp(state[key], target[key], key === 'line' || key === 'haze' ? 2.4 : k, dt);
    info.light = damp(info.light, target.light, 4, dt);

    // breathing rhythm follows the air: faster and uneven in the haze
    breath.targetRR = 12 + state.haze * 9;
    breath.jitter = state.haze;
    info.ispu = Math.round(42 + state.haze * 245);
    info.air = info.ispu > 200 ? 'bad' : info.ispu > 100 ? 'mid' : 'good';
    info.hudAway = ['event', 'merch', 'feed', 'journey', 'team', 'partner', 'footer'].includes(info.scene) || (info.scene === 'haze' && local.haze > 0.8);

    // intro: parts fly in (Blender "Assemble" action)
    // wall-clock timing so slow devices still finish the intro in 2.6 s
    if (introT < 1) introT = Math.min(1, (performance.now() - introStart) / 2600);
    const explode = Math.max(state.explode, 1 - introT);
    if (actAssemble) actAssemble.time = (1 - explode) * actAssemble.getClip().duration;
    if (replayBloom > 0) replayBloom = Math.max(0, replayBloom - dt / 1.8);
    const bloom = Math.min(state.bloom, introT < 1 ? Math.max(0, introT * 1.4 - 0.4) : 1, 1 - replayBloom);
    if (actBloom) actBloom.time = bloom * actBloom.getClip().duration;
    if (mixer) mixer.update(0);

    // inhale morph (Blender shape key) on every part that rides on the lobes
    const b = breath.v;
    for (const m of morphMeshes) m.morphTargetInfluences[0] = b;

    // holder: scene placement, a little float, and the breath swelling the whole piece
    holder.position.set(state.x, state.y + Math.sin(time * 0.7) * 0.04, state.z);
    const sc = state.s * (1 + b * 0.025);
    holder.scale.set(sc, sc, sc * lerp(1, 0.04, smooth(0, 0.7, state.line)));
    holder.rotation.set(state.rx, state.ry, 0);

    // pointer tilt and drag spin with a spring back
    if (!drag.on) {
      drag.spin += drag.vel;
      drag.vel *= Math.pow(0.04, dt);
      drag.spin = damp(drag.spin, 0, Math.abs(drag.vel) < 0.002 ? 1.6 : 0, dt);
    }
    const tiltX = reduced ? 0 : -pointer.ny * 0.16;
    const tiltY = reduced ? 0 : pointer.nx * 0.3;
    spinner.rotation.x = damp(spinner.rotation.x, tiltX, 3, dt);
    spinner.rotation.y = damp(spinner.rotation.y, tiltY + drag.spin, 5, dt);

    // solid fade for the line-art scene, x-ray for the ISPA scene
    const solid = 1 - smooth(0.45, 0.85, state.line);
    for (const m of fadeMats) {
      m.opacity = solid;
      m.depthWrite = solid > 0.98 && state.xray < 0.02;
    }
    mats.lung.depthWrite = solid > 0.98 && state.xray < 0.02;
    xrayUniforms.uXray.value = state.xray;
    mats.glow.opacity = state.xray * 0.95 * solid;
    if (airways) airways.visible = state.xray > 0.01;
    lineMats.forEach((m) => {
      m.dashSize = m.userData.len * smooth(0.2, 1, state.line) + 1e-4;
      m.opacity = smooth(0.1, 0.4, state.line);
    });
    lineGroup.visible = state.line > 0.01;

    // logo version: butter (secondary) or navy (primary) accents
    const pv = variant === 'primary' ? 1 : 0;
    recolor.accent.forEach((m) => m.color.lerp(pv ? accentPrimary : accentSecondary, 1 - Math.exp(-6 * dt)));
    recolor.core.forEach((m) => m.color.lerp(pv ? corePrimary : coreSecondary, 1 - Math.exp(-6 * dt)));

    // heartbeat glow travelling down the pulse line
    beat = Math.max(0, beat - dt * 0.9);
    pulseUniforms.uHead.value = (time * (0.42 + beat * 0.8)) % 1.25 - 0.1;
    pulseUniforms.uGlow.value = 0.55 + beat * 1.2;

    // haze overlay
    hazeMat.uniforms.uTime.value = time;
    hazeMat.uniforms.uHaze.value = state.haze;
    haze.visible = state.haze > 0.005;

    // air particles: drawn into the trachea while holding, puffed out on release
    const holding = breath.mode === 'hold';
    if (holding && airMode !== 'in') {
      airMode = 'in';
      for (let i = 0; i < AIR; i++) spawnAir(i, 'in');
    } else if (!holding && airMode === 'in') {
      airMode = 'out';
      for (let i = 0; i < AIR; i++) spawnAir(i, 'out');
    }
    if (airMode !== 'idle') {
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
    } else {
      airMat.opacity = 0;
    }

    // decor kit floats, breathes, spins, and steps aside from the pointer
    const field = state.decor;
    decorGroup.rotation.y = damp(decorGroup.rotation.y, scrollY * 0.00018 + pointer.nx * 0.08, 2, dt);
    decorGroup.rotation.x = damp(decorGroup.rotation.x, -pointer.ny * 0.05, 2, dt);
    for (const d of decor) {
      tmp.copy(d.base);
      tmp.y += Math.sin(time * 0.6 + d.phase) * 0.18;
      tmp.x += Math.cos(time * 0.4 + d.phase) * 0.1;
      d.m.position.copy(tmp).add(d.push);
      d.m.rotation.x += d.spin.x * dt;
      d.m.rotation.y += d.spin.y * dt;
      d.m.rotation.z += d.spin.z * dt * 0.5;
      // screen-space push away from the pointer
      tmp.copy(d.m.position).applyMatrix4(decorGroup.matrixWorld).project(camera);
      const dx = tmp.x - pointer.nx;
      const dy = tmp.y - pointer.ny;
      const dist = Math.hypot(dx * camera.aspect, dy);
      const force = dist < 0.35 ? (0.35 - dist) * 3.2 : 0;
      d.push.x = damp(d.push.x, (dx / (dist || 1)) * force, 4, dt);
      d.push.y = damp(d.push.y, (dy / (dist || 1)) * force, 4, dt);
      const s = d.scale * field * (1 + b * 0.05);
      d.m.scale.setScalar(Math.max(0.0001, s));
      d.m.visible = s > 0.002;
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
    replayBloom() {
      replayBloom = 1;
    },
    heartbeat,
    resize,
    get scene() {
      return info.scene;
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
