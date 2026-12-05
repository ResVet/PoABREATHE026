// Builds the web images from design/source and the cutouts: WebP and AVIF in two widths, plus icons.
// Usage: node scripts/build-images.mjs
import { mkdirSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const NAVY = '#1A2D54';

async function variants(src, outBase, widths, { alpha = false } = {}) {
  for (const w of widths) {
    const img = sharp(src).resize({ width: w, withoutEnlargement: true });
    await img.clone().webp({ quality: alpha ? 88 : 82, alphaQuality: 90, effort: 6 }).toFile(`${outBase}-${w}.webp`);
    await img.clone().avif({ quality: alpha ? 62 : 55, effort: 6 }).toFile(`${outBase}-${w}.avif`);
  }
}

// Instagram slides from the design team
const feedSrc = join(root, 'design/source/feed');
const feedOut = join(pub, 'img/feed');
mkdirSync(feedOut, { recursive: true });
for (const f of readdirSync(feedSrc).filter((f) => f.endsWith('.jpg'))) {
  await variants(join(feedSrc, f), join(feedOut, basename(f, extname(f))), [640, 1080]);
}

// mascot cutouts (transparent)
const mascotSrc = join(root, 'design/mascot');
const mascotDir = join(pub, 'img/mascot');
mkdirSync(mascotDir, { recursive: true });
for (const f of readdirSync(mascotSrc).filter((f) => f.endsWith('.png'))) {
  await variants(join(mascotSrc, f), join(mascotDir, basename(f, '.png')), [480, 900], { alpha: true });
}

// icons: the secondary logo on the navy sunburst from the Instagram profile picture
const logoSvg = readFileSync(join(pub, 'brand/logo-secondary.svg'));
async function badge(size, file, { round = false } = {}) {
  const rays = Array.from({ length: 16 }, (_, i) => {
    const a0 = (i / 16) * Math.PI * 2;
    const a1 = a0 + Math.PI / 16;
    const r = size;
    const c = size / 2;
    return `<path d="M${c} ${c} L${c + r * Math.cos(a0)} ${c + r * Math.sin(a0)} L${c + r * Math.cos(a1)} ${c + r * Math.sin(a1)} Z" fill="#3C4C6E" fill-opacity=".55"/>`;
  }).join('');
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    ${round ? `<clipPath id="c"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></clipPath>` : ''}
    <g ${round ? 'clip-path="url(#c)"' : ''}><rect width="${size}" height="${size}" fill="${NAVY}"/>${rays}</g></svg>`);
  const logo = await sharp(logoSvg).resize({ width: Math.round(size * 0.74) }).png().toBuffer();
  const meta = await sharp(logo).metadata();
  await sharp(bg)
    .composite([{ input: logo, left: Math.round((size - meta.width) / 2), top: Math.round((size - meta.height) / 2 + size * 0.02) }])
    .png()
    .toFile(join(pub, file));
}
await badge(180, 'apple-touch-icon.png');
await badge(192, 'icon-192.png');
await badge(512, 'icon-512.png');
await badge(512, 'icon-maskable.png');

// favicon: the secondary logo on a navy rounded square, as SVG so it stays sharp
const paths = JSON.parse(readFileSync(join(root, 'src/data/logo-paths.json'), 'utf8'));
const [vx, vy, vw, vh] = paths.viewBox.split(' ').map(Number);
const side = Math.max(vw, vh) * 1.18;
const ox = vx - (side - vw) / 2;
const oy = vy - (side - vh) / 2;
writeFileSync(join(pub, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ox} ${oy} ${side} ${side}">
<rect x="${ox}" y="${oy}" width="${side}" height="${side}" rx="${side * 0.22}" fill="${NAVY}"/>
<g transform="${paths.transform}">
<path fill="#DA3248" d="${paths.lungs}"/><path fill="#FFEEB5" d="${paths.petals}"/><path fill="#FFEEB5" d="${paths.accent}"/>
<path fill="${NAVY}" d="${paths['chest-core']}"/><path fill="${NAVY}" d="${paths.dots}"/>
</g></svg>
`);

// merch studio shots from blender/build_merch.py, and the pin prints the 3D viewer swaps between
const merchOut = join(pub, 'img/merch');
mkdirSync(merchOut, { recursive: true });
const shotDir = join(root, 'blender/out');
for (const f of readdirSync(shotDir).filter((f) => f.startsWith('merch-') && f.endsWith('.png'))) {
  await variants(join(shotDir, f), join(merchOut, basename(f, '.png').replace('merch-', '')), [480, 900], { alpha: true });
}
const texOut = join(pub, 'textures');
mkdirSync(texOut, { recursive: true });
for (const f of ['pin-logo', 'pin-ruri', 'pin-ora']) {
  await sharp(join(root, 'design/merch', `${f}.png`)).resize(1024).webp({ quality: 88 }).toFile(join(texOut, `${f}.webp`));
}

// share image (1200x630): Blender render if present, else the badge
const ogRender = join(root, 'blender/out/og.png');
if (existsSync(ogRender)) {
  await sharp(ogRender).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 86, mozjpeg: true }).toFile(join(pub, 'og.jpg'));
}
console.log('images built');
