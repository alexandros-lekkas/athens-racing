// Render the site's PNG icons from the ASR mark in icons/favicon.svg (a copy of the repo root's).
//   cd game && node Tools/site/icons.mjs
// icon-192/512: the favicon as drawn (rounded square, transparent corners).
// icon-maskable-512: the mark inside the central 60% on a full-bleed #0c1015 square.
// apple-touch-icon: 180x180, full-bleed and opaque; iOS rounds the corners itself.
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const dir = join(import.meta.dirname, 'icons');
const svg = readFileSync(join(dir, 'favicon.svg'), 'utf8');
const paths = [...svg.matchAll(/<path [^>]*\/>/g)].map(m => m[0]).join('');
if (!paths.includes('#ff3b2f')) throw new Error('favicon.svg no longer has the red crossbar path');
// The mark's bounding box in the 64-unit viewBox: x 8..53, y 9..55.
const mark = share => {
  const s = share * 64 / 46;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0c1015"/>` +
    `<g transform="translate(32 32) scale(${s}) translate(-30.5 -32)">${paths}</g></svg>`;
};
const icons = [
  ['icon-192.png', 192, svg, true],
  ['icon-512.png', 512, svg, true],
  ['icon-maskable-512.png', 512, mark(0.6), false],
  ['apple-touch-icon.png', 180, mark(0.66), false],
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage({deviceScaleFactor: 1});
  for (const [name, size, source, transparent] of icons) {
    await page.setViewportSize({width: size, height: size});
    const body = source.replace(/<svg /, `<svg width="${size}" height="${size}" `);
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${body}`);
    await page.screenshot({path: join(dir, name), omitBackground: transparent, clip: {x: 0, y: 0, width: size, height: size}});
    console.log('icon', name, size);
  }
} finally {
  await browser.close();
}
