// The landing page, manifest, icons and head tags from Tools/leaderboard/site.py.
//   cd game && node Tests/site.mjs
// Writes the site into .scratch/site-test, checks it statically, then loads / in Chromium at
// phone, landscape phone and desktop sizes: no scrolling, Play visible, large, keyboard-reachable.
// Screenshots: .scratch/site-test/shots/<w>x<h>.jpg and 1366x768-focus.jpg.
import {chromium} from 'playwright';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, normalize, resolve, sep} from 'node:path';
import assert from 'node:assert/strict';

const game = resolve(import.meta.dirname, '..');
const out = join(game, '.scratch', 'site-test');
const shots = join(out, 'shots');
rmSync(out, {recursive: true, force: true});
mkdirSync(join(out, 'play'), {recursive: true});
mkdirSync(shots, {recursive: true});
copyFileSync(join(game, 'cover.jpg'), join(out, 'play', 'cover.jpg'));
writeFileSync(join(out, 'play.html'), '<!doctype html><title>play</title>');

const site = join(game, 'Tools', 'leaderboard', 'site.py');
// python3 is the interpreter. On Windows it may be a python3.cmd shim, which only cmd.exe can
// start, so ask it once for the real executable and spawn that directly.
const env = {...process.env, PYTHONUTF8: '1'};
const probe = ['-c', "print(__import__('sys').executable)"];
let interpreter = 'python3';
if (spawnSync(interpreter, probe, {env}).error?.code === 'ENOENT' && process.platform === 'win32') {
  const shim = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'python3', ...probe], {encoding: 'utf8', env});
  interpreter = shim.status === 0 && shim.stdout.trim().split(/\r?\n/).pop();
  assert(interpreter, `python3 not found: ${shim.stderr}`);
}
const python = args => {
  const run = spawnSync(interpreter, [site, ...args], {encoding: 'utf8', env});
  assert.equal(run.status, 0, `python3 site.py ${args.join(' ')} failed: ${run.error || run.stderr}`);
  return run.stdout;
};
const listed = python([out]).trim().split(/\r?\n/);
const before = statSync(join(out, 'index.html')).mtimeMs;
python([out]);
assert.equal(statSync(join(out, 'index.html')).mtimeMs, before, 'write_site rewrote an unchanged index.html');
assert.equal(readFileSync(join(out, 'play.html'), 'utf8'), '<!doctype html><title>play</title>', 'write_site touched play.html');
assert(!existsSync(join(out, '_headers')), 'write_site wrote _headers');
for (const name of ['index.html', 'manifest.webmanifest', 'favicon.svg', 'robots.txt', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'])
  assert(listed.some(line => line.endsWith(name.split('/').join(sep))) && existsSync(join(out, name)), `missing ${name}`);
console.log('pass write_site: files listed and written, idempotent, play.html and _headers untouched');

// Static checks.
const html = readFileSync(join(out, 'index.html'), 'utf8');
const bytes = Buffer.byteLength(html);
assert(bytes < 150 * 1024, `index.html is ${bytes} bytes`);
const count = pattern => (html.match(pattern) || []).length;
const meta = (attr, key) => new RegExp(`<meta ${attr}="${key.replace(/[.:]/g, '\\$&')}" content="([^"]*)">`, 'g');
const required = {
  'meta description': meta('name', 'description'), 'theme-color': meta('name', 'theme-color'), 'color-scheme': meta('name', 'color-scheme'),
  'mobile-web-app-capable': meta('name', 'mobile-web-app-capable'), 'apple-mobile-web-app-capable': meta('name', 'apple-mobile-web-app-capable'),
  'apple-mobile-web-app-status-bar-style': meta('name', 'apple-mobile-web-app-status-bar-style'), 'apple-mobile-web-app-title': meta('name', 'apple-mobile-web-app-title'),
  canonical: /<link rel="canonical" href="https:\/\/athensracing\.com\/">/g, favicon: /<link rel="icon" href="\/favicon\.svg"/g,
  'apple-touch-icon': /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/g, manifest: /<link rel="manifest" href="\/manifest\.webmanifest">/g,
  prefetch: /<link rel="prefetch" href="\/play">/g, viewport: /<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*">/g, title: /<title>Athens Racing<\/title>/g,
};
for (const key of ['og:title', 'og:description', 'og:type', 'og:url', 'og:image', 'og:image:width', 'og:image:height', 'og:image:alt', 'og:site_name']) required[key] = meta('property', key);
for (const key of ['twitter:card', 'twitter:site', 'twitter:title', 'twitter:description', 'twitter:image']) required[key] = meta('name', key);
for (const [name, pattern] of Object.entries(required)) assert.equal(count(pattern), 1, `${name} appears ${count(pattern)} times`);
const value = (attr, key) => [...html.matchAll(meta(attr, key))][0][1];
const description = value('name', 'description');
assert(description.length <= 160, `description is ${description.length} characters`);
assert.equal(value('property', 'og:description'), description);
assert.equal(value('name', 'twitter:card'), 'summary_large_image');
assert.equal(value('property', 'og:title'), 'Athens Racing');
assert.equal(value('property', 'og:url'), 'https://athensracing.com/');
assert.equal(value('property', 'og:image'), 'https://athensracing.com/play/cover.jpg');
assert.equal(value('name', 'theme-color'), '#070b11');
assert.equal(value('name', 'apple-mobile-web-app-status-bar-style'), 'black-translucent');
assert.match(html, /<img [^>]*src="\/play\/cover\.jpg"[^>]*>/);
const hero = html.match(/<img [^>]*>/)[0];
for (const attr of ['width="1200"', 'height="676"', 'fetchpriority="high"', 'alt="']) assert(hero.includes(attr), `hero lacks ${attr}`);
assert.equal(count(/<a [^>]*href="\/play"/g), 1, 'one Play link');
assert.equal(count(/<script/g), 0, 'the landing page needs no script');
assert(!html.includes('../fonts/'), 'fonts not inlined');
assert.match(html, /@font-face\{[^}]*src:url\(data:font\/woff2;base64,/);
assert.match(html, /env\(safe-area-inset-bottom\)/);
assert.match(html, /prefers-reduced-motion/);
assert.match(html, /:focus-visible\{outline:/);
// Nothing the page loads may come from another origin (canonical and og URLs are not fetched).
for (const [, tag, attrs] of html.matchAll(/<(img|script|link|source|iframe|video|audio)\b([^>]*)>/g)) {
  if (/rel="canonical"/.test(attrs)) continue;
  for (const [, url] of attrs.matchAll(/\b(?:src|href|srcset)="([^"]*)"/g)) assert(!/^(https?:)?\/\//.test(url), `<${tag}> loads ${url}`);
}
for (const [, url] of html.matchAll(/url\(([^)]*)\)/g)) assert(/^data:/.test(url) || !/^["']?(https?:)?\/\//.test(url), `CSS loads ${url.slice(0, 60)}`);
console.log(`pass static: required tags once each, description ${description.length} chars, index.html ${(bytes / 1024).toFixed(1)} KB, no cross-origin loads`);

// Head tags for /play keep what package.py set.
const playTags = python(['--head', 'play']);
for (const tag of ['<meta name="twitter:card" content="player">', '<meta name="twitter:site" content="@aflekkas_">',
  '<meta name="twitter:player" content="https://athensracing.com/play/embed">', '<meta name="twitter:player:width" content="800">',
  '<meta name="twitter:player:height" content="450">', '<meta property="og:title" content="Athens Racing · Vouliagmeni">',
  '<meta property="og:url" content="https://athensracing.com/play">', '<meta property="og:image" content="https://athensracing.com/play/cover.jpg">'])
  assert(playTags.includes(tag), `play head lacks ${tag}`);
assert(!python(['--head', 'embed']).includes('twitter:player'), 'embed must not declare a player card');
console.log('pass head_tags: play keeps the player card, embed has none');

// Manifest and icons.
const manifest = JSON.parse(readFileSync(join(out, 'manifest.webmanifest'), 'utf8'));
const expect = {name: 'Athens Racing', short_name: 'Athens Racing', id: '/play', start_url: '/play', scope: '/', display: 'fullscreen',
  orientation: 'landscape', background_color: '#070b11', theme_color: '#070b11'};
for (const [key, want] of Object.entries(expect)) assert.equal(manifest[key], want, `manifest ${key}`);
assert.deepEqual(manifest.display_override, ['fullscreen', 'standalone']);
assert.deepEqual(manifest.categories, ['games']);
assert(manifest.description && manifest.description.length <= 160, 'manifest description');
const pngSize = file => {
  const data = readFileSync(file);
  assert.equal(data.subarray(1, 4).toString('latin1'), 'PNG', `${file} is not a PNG`);
  assert.equal(data.subarray(12, 16).toString('latin1'), 'IHDR');
  return [data.readUInt32BE(16), data.readUInt32BE(20), data[25]];
};
const wanted = [['/icons/icon-192.png', 192, 'any'], ['/icons/icon-512.png', 512, 'any'], ['/icons/icon-maskable-512.png', 512, 'maskable']];
for (const [src, size, purpose] of wanted) {
  const icon = manifest.icons.find(i => i.src === src);
  assert(icon, `manifest lacks ${src}`);
  assert.equal(icon.sizes, `${size}x${size}`);
  assert.equal(icon.purpose || 'any', purpose);
  assert.deepEqual(pngSize(join(out, src)).slice(0, 2), [size, size], `${src} size`);
}
const [aw, ah] = pngSize(join(out, 'icons', 'apple-touch-icon.png'));
assert.deepEqual([aw, ah], [180, 180], 'apple-touch-icon size');
assert.match(readFileSync(join(out, 'favicon.svg'), 'utf8'), /#ff3b2f/);
console.log('pass manifest and icons: fields, 192, 512, maskable 512, apple-touch 180');

// Browser checks over a local static server.
const types = {'.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain'};
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') path = '/index.html';
  else if (!extname(path)) path += '.html';
  const file = normalize(join(out, path));
  if (!file.startsWith(out + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, {'Content-Type': types[extname(file)] || 'application/octet-stream'});
  res.end(readFileSync(file));
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const sizes = [[390, 844, true], [844, 390, true], [667, 375, true], [1366, 768, false], [1920, 1080, false]];
const browser = await chromium.launch({executablePath: process.env.CHROMIUM || undefined});
let failed = false;
try {
  for (const [width, height, mobile] of sizes) {
    const context = await browser.newContext({viewport: {width, height}, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1});
    const page = await context.newPage();
    const foreign = [], errors = [];
    page.on('request', request => { const url = request.url(); if (!url.startsWith('data:') && new URL(url).origin !== origin) foreign.push(url); });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(origin + '/', {waitUntil: 'load'});
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all(document.getAnimations().map(a => a.finished)); });
    const state = await page.evaluate(() => {
      const box = el => { const r = el.getBoundingClientRect(); return {top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height}; };
      const play = document.querySelector('a.play'), h1 = document.querySelector('h1'), img = document.querySelector('img');
      return {
        scrollHeight: document.documentElement.scrollHeight, scrollWidth: document.documentElement.scrollWidth,
        innerHeight, innerWidth, play: box(play), h1: box(h1), fact: box(document.querySelector('p')), href: play.getAttribute('href'),
        imageLoaded: img.complete && img.naturalWidth === 1200, fonts: [...document.fonts].filter(f => f.status === 'loaded').length,
        visible: getComputedStyle(play).visibility === 'visible' && getComputedStyle(play).opacity === '1',
        factSize: parseFloat(getComputedStyle(document.querySelector('p')).fontSize), headingSize: parseFloat(getComputedStyle(h1).fontSize),
        // Landmarks in the 1200x676 frame, on screen: front tyre bottom (684, 510), grille centre (320, 318), bumper foot (400, 460).
        frame: (() => {
          const r = img.getBoundingClientRect(), s = Math.max(r.width / 1200, r.height / 676);
          const [px, py] = getComputedStyle(img).objectPosition.split(' ').map(v => parseFloat(v) / 100);
          const at = (x, y) => ({x: r.left + (r.width - 1200 * s) * px + x * s, y: r.top + (r.height - 676 * s) * py + y * s});
          return {wheel: at(684, 510), grille: at(320, 318), bumper: at(400, 460)};
        })(),
      };
    });
    const where = `${width}x${height}`;
    const check = (ok, message) => { if (!ok) { failed = true; console.log(`FAIL ${where}: ${message}`); } };
    check(state.scrollHeight <= state.innerHeight, `scrollHeight ${state.scrollHeight} > ${state.innerHeight}`);
    check(state.scrollWidth <= state.innerWidth, `scrollWidth ${state.scrollWidth} > ${state.innerWidth}`);
    check(state.imageLoaded, 'cover.jpg did not load');
    check(state.fonts >= 2, `only ${state.fonts} font faces loaded`);
    check(state.href === '/play', `Play href ${state.href}`);
    check(state.visible, 'Play is not visible');
    check(state.play.height >= 48, `Play is ${state.play.height}px tall`);
    for (const [name, r] of [['Play', state.play], ['heading', state.h1], ['fact line', state.fact]])
      check(r.top >= 0 && r.left >= 0 && r.bottom <= height && r.right <= width, `${name} leaves the viewport ${JSON.stringify(r)}`);
    check(state.h1.bottom <= state.play.top + 1 || state.h1.right <= state.play.left + 1, 'heading overlaps Play');
    // Placement: Play's outer corners line up with the heading's edge (bounding boxes include the slant).
    const left = state.h1.left, near = (a, b) => Math.abs(a - b) <= 1.5;
    if (width >= height) {
      if (width >= 1024 && height > 540) {
        check(near(state.play.left, left), `Play left ${state.play.left} is not on the heading's left ${left}`);
        check(state.play.top >= state.fact.bottom, 'Play is not under the fact line');
      } else {
        check(near(width - state.play.right, left), `Play right margin ${width - state.play.right} differs from the left margin ${left}`);
        check(near(state.play.bottom, state.fact.bottom), `Play bottom ${state.play.bottom} is not on the text bottom ${state.fact.bottom}`);
      }
    } else {
      check(near(state.play.left, left) && near(width - state.play.right, left), `Play spans ${state.play.left}..${state.play.right}, margins should be ${left}`);
    }
    check(!foreign.length, `cross-origin requests ${foreign.join(', ')}`);
    check(!errors.length, `errors ${errors.join(' | ')}`);
    await page.screenshot({path: join(shots, `${where}.jpg`), type: 'jpeg', quality: 82});
    // Keyboard: the first Tab lands on Play and draws a visible ring.
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement, style = getComputedStyle(el);
      return {isPlay: el.matches('a.play'), visible: el.matches(':focus-visible'), outline: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor};
    });
    check(focus.isPlay, 'Tab does not reach Play first');
    check(focus.visible && focus.outline !== 'none' && focus.width >= 2, `focus ring ${JSON.stringify(focus)}`);
    if (where === '1366x768') await page.screenshot({path: join(shots, '1366x768-focus.jpg'), type: 'jpeg', quality: 82});
    const rect = r => [r.left, r.top, r.right - r.left, r.height].map(v => Math.round(v * 10) / 10).join(',');
    console.log(`${failed ? 'checked' : 'pass'} ${where}: no scroll, Play x,y,w,h ${rect(state.play)}, heading ${state.headingSize.toFixed(1)}px at x ${state.h1.left.toFixed(1)} top ${state.h1.top.toFixed(1)}, fact ${state.factSize.toFixed(1)}px (${state.fact.top.toFixed(1)} to ${state.fact.bottom.toFixed(1)}), grille ${(100 * state.frame.grille.x / width).toFixed(0)}% across at y ${state.frame.grille.y.toFixed(0)}, bumper foot y ${state.frame.bumper.y.toFixed(0)}, front tyre bottom y ${state.frame.wheel.y.toFixed(0)}, focus ring ${focus.width}px ${focus.outline}`);
    await context.close();
  }
  // Without JavaScript the page is identical: nothing depends on it.
  const context = await browser.newContext({viewport: {width: 390, height: 844}, javaScriptEnabled: false});
  const page = await context.newPage();
  await page.goto(origin + '/');
  const visible = await page.locator('a.play').isVisible();
  if (!visible) { failed = true; console.log('FAIL no-JS: Play not visible'); } else console.log('pass no-JS: Play visible');
  await context.close();
} finally {
  await browser.close();
  server.close();
}
if (failed) process.exit(1);
console.log('site: all checks passed');
