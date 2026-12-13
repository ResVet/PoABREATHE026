// The merch as 3D objects, shared by the floating showcase and the product dialog.
//   Pin       58 mm button badge modelled in Blender (public/models/merch.glb), print swapped per design
//   Stickers  the set of three 5,5 cm stickers, built here so each one can curl and peel
// Units: 1 = 10 cm, so the pin is 0.58 across and a sticker 0.55.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const meshOf = (o) => (!o || o.isMesh ? o : o.getObjectByProperty('isMesh', true));
export const STICKER_DESIGNS = ['logo', 'ruri', 'ora'];
const SIZE = 0.55;

// where each sticker sits: fanned like a hand of cards, or laid out in a row (order: logo, ruri, ora)
const FAN = [
  { x: 0, y: 0.035, z: 0.02, r: -0.03 },
  { x: -0.25, y: -0.03, z: 0, r: 0.24 },
  { x: 0.25, y: -0.04, z: 0.01, r: -0.22 },
];
const ROW = [
  { x: 0, y: 0, z: 0.01, r: 0 },
  { x: -0.63, y: 0, z: 0.01, r: 0 },
  { x: 0.63, y: 0, z: 0.01, r: 0 },
];

let pinSource = null;
const loadPinSource = () => {
  if (!pinSource) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    pinSource = loader.loadAsync('/models/merch.glb').then((g) => g.scene.getObjectByName('Pin'));
  }
  return pinSource;
};

const texCache = new Map();
export function texture(url, { flipY = true } = {}) {
  const key = url + flipY;
  if (!texCache.has(key)) {
    texCache.set(
      key,
      new THREE.TextureLoader().loadAsync(url).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = flipY;
        t.anisotropy = 4;
        return t;
      }),
    );
  }
  return texCache.get(key);
}

export async function createPin() {
  const src = await loadPinSource();
  const pin = src.clone(true);
  // own materials, so two pins on screen can wear different designs
  pin.traverse((o) => {
    if (o.isMesh) o.material = o.material.clone();
  });
  const face = meshOf(pin.getObjectByName('PinFace'));
  const rim = meshOf(pin.getObjectByName('PinRim'));
  return {
    group: pin,
    async wear(variant) {
      if (!variant?.texture) return;
      const t = await texture(variant.texture, { flipY: false });
      if (face) {
        face.material.map = t;
        face.material.needsUpdate = true;
      }
      if (rim && variant.edge) rim.material.color.set(variant.edge);
    },
  };
}

// page curl for one sticker: past the fold line the sheet rolls onto a small cylinder, then lies folded back.
// Faces seen from behind show the white backing paper.
function stickerMaterial(map, uniforms) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec2 uDir; uniform float uFold; uniform float uRad;
        vec3 curlPos(vec3 p, out float ang) {
          float s = dot(p.xy, uDir) - uFold;
          ang = 0.0;
          if (s <= 0.0) return p;
          ang = min(s / uRad, 3.14159265);
          float along = uRad * sin(ang) - max(0.0, s - 3.14159265 * uRad);
          return vec3(p.xy - uDir * s + uDir * along, p.z + uRad * (1.0 - cos(ang)));
        }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        { float a0; curlPos(position, a0);
          float nd = dot(objectNormal.xy, uDir);
          vec2 side = objectNormal.xy - uDir * nd;
          objectNormal = vec3(side + uDir * (nd * cos(a0) - objectNormal.z * sin(a0)), nd * sin(a0) + objectNormal.z * cos(a0)); }`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float a1; transformed = curlPos(transformed, a1); }');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.94, 0.93, 0.9);',
    );
  };
  return m;
}

export async function createStickerSet({ segments = 36 } = {}) {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, segments, segments);
  const maps = await Promise.all(STICKER_DESIGNS.map((d) => texture(`/textures/sticker-${d}.webp`)));
  const items = maps.map((map, i) => {
    const uniforms = { uDir: { value: new THREE.Vector2(1, 0) }, uFold: { value: 1 }, uRad: { value: 0.045 } };
    const mesh = new THREE.Mesh(geo, stickerMaterial(map, uniforms));
    mesh.name = `Sticker-${STICKER_DESIGNS[i]}`;
    const holder = new THREE.Group(); // layout moves the holder; peeling lifts the mesh inside it
    holder.add(mesh);
    group.add(holder);
    return { mesh, holder, uniforms, design: STICKER_DESIGNS[i] };
  });
  return {
    group,
    items,
    size: SIZE,
    // spread: 0 = neat stack, 1 = full fan; row: 0..1 blend toward a flat row
    layout(spread, row = 0) {
      items.forEach((it, i) => {
        const f = FAN[i];
        const w = ROW[i];
        const fx = f.x * spread;
        const fy = f.y * spread;
        const fr = f.r * spread;
        it.holder.position.set(fx + (w.x - fx) * row, fy + (w.y - fy) * row, f.z + (w.z - f.z) * row);
        it.holder.rotation.z = fr + (w.r - fr) * row;
      });
    },
  };
}
