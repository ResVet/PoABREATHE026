// Writes src/data/logo-lines.json: the logo as polylines in the same units as the 3D lungs.
// The site draws these for the line-art scene and uses the pulse polyline for the heartbeat glow.
// Usage: node scripts/build-line-art.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const geo = JSON.parse(readFileSync(join(root, 'blender/data/logo_geo.json'), 'utf8'));
const r = (v) => Math.round(v * 1000) / 1000;
const pts = (list) => list.map(([x, y]) => [r(x), r(y)]);
const circle = ([cx, cy], rad, n = 48) =>
  Array.from({ length: n + 1 }, (_, i) => [r(cx + rad * Math.cos((i / n) * Math.PI * 2)), r(cy + rad * Math.sin((i / n) * Math.PI * 2))]);
const flower = (f) => {
  const out = [];
  const R = f.radius * 1.06;
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const k = 0.5 + 0.5 * Math.cos(5 * (a - f.rotation));
    const rad = f.inner * 1.06 + (R - f.inner * 1.06) * Math.pow(k, 0.6);
    out.push([r(f.center[0] + rad * Math.cos(a)), r(f.center[1] + rad * Math.sin(a))]);
  }
  return out;
};

const closed = (list) => [...pts(list), pts(list)[0]];
const lines = {
  lobeL: closed(geo.lobes.left),
  lobeR: closed(geo.lobes.right),
  trachea: closed(geo.trachea),
  pulse: pts(geo.lines[0].points),
  chest: circle(geo.chest.center, (geo.chest.r_in + geo.chest.r_out) / 2),
  flowerA: flower(geo.flowers[0]),
  flowerB: flower(geo.flowers[1]),
  dotA: circle(geo.flowers[0].center, geo.flowers[0].dot_radius, 24),
  dotB: circle(geo.flowers[1].center, geo.flowers[1].dot_radius, 24),
};
writeFileSync(join(root, 'src/data/logo-lines.json'), JSON.stringify(lines));
console.log('logo-lines', Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v.length])));
