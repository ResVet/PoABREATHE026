// Builds the SVG logos from the colour layers that scripts/trace-logo.py writes to design/trace/.
// Needs the potrace CLI. Usage: node scripts/build-logo-svg.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const traceDir = join(root, 'design/trace');
const outDir = join(root, 'public/brand');
mkdirSync(outDir, { recursive: true });

// potrace keeps sharp corners with a low alphamax; the pulse line needs them
const layers = ['lungs', 'accent', 'petals', 'dots', 'chest-core'];
const paths = {};
let transform = '';
for (const name of layers) {
  const svg = execFileSync('potrace', ['-s', '-t', '40', '-a', '0.9', '-O', '0.25', '-o', '-', join(traceDir, `${name}.pbm`)]).toString();
  transform = svg.match(/<g transform="([^"]+)"/)[1];
  paths[name] = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, ' ').trim()).join(' ');
}

// crop box in source pixels, from the trace bounding box plus padding
const box = [480, 640, 2470, 2076];
const viewBox = box.join(' ');

const palettes = {
  primary: { lungs: '#DA3248', accent: '#26385B', petals: '#FEFFF4', dots: '#26385B', core: '#FEFFF4', rim: null },
  secondary: { lungs: '#DA3248', accent: '#FFEEB5', petals: '#FFEEB5', dots: '#1A2D54', core: '#1A2D54', rim: '#9E1A2E' },
};

function logo(p, title) {
  const rim = p.rim ? ` stroke="${p.rim}" stroke-width="90" paint-order="stroke"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-labelledby="t">
<title id="t">${title}</title>
<g transform="${transform}">
<path class="lg-lungs" fill="${p.lungs}"${rim} d="${paths.lungs}"/>
<path class="lg-petals" fill="${p.petals}" d="${paths.petals}"/>
<path class="lg-accent" fill="${p.accent}" d="${paths.accent}"/>
<path class="lg-core" fill="${p.core}" d="${paths['chest-core']}"/>
<path class="lg-dots" fill="${p.dots}" d="${paths.dots}"/>
</g>
</svg>
`;
}

writeFileSync(join(outDir, 'logo.svg'), logo(palettes.primary, 'Logo BREATHE'));
writeFileSync(join(outDir, 'logo-secondary.svg'), logo(palettes.secondary, 'Logo BREATHE'));

// one-colour mark: lungs, trachea and ring as a single silhouette (favicons, masks)
writeFileSync(join(outDir, 'logo-mark.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">
<g transform="${transform}" fill="currentColor"><path d="${paths.lungs}"/><path d="${paths.accent}"/></g>
</svg>
`);

// path data for inline use in the page (loader line drawing, nav mark, footer)
mkdirSync(join(root, 'src/data'), { recursive: true });
writeFileSync(join(root, 'src/data/logo-paths.json'), JSON.stringify({ viewBox, transform, ...paths }));
console.log('logo svg sizes', ['logo.svg', 'logo-secondary.svg', 'logo-mark.svg'].map((f) => `${f} ${readFileSync(join(outDir, f)).length}`).join(', '));
