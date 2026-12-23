// The front door (/ opens the game), manifest, icons and head tags (Tools/leaderboard/site.py, worker.js).
//   cd game && node Tests/site.mjs     (no browser)
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import assert from 'node:assert/strict';

const game = resolve(import.meta.dirname, '..');
const out = join(game, '.scratch', 'site-test');
rmSync(out, {recursive: true, force: true});
mkdirSync(out, {recursive: true});
writeFileSync(join(out, 'index.html'), 'the front page of an earlier build');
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
assert(!existsSync(join(out, 'index.html')), 'an old front page would hide the game at /');
const before = statSync(join(out, 'manifest.webmanifest')).mtimeMs;
python([out]);
assert.equal(statSync(join(out, 'manifest.webmanifest')).mtimeMs, before, 'write_site rewrote an unchanged manifest');
assert.equal(readFileSync(join(out, 'play.html'), 'utf8'), '<!doctype html><title>play</title>', 'write_site touched play.html');
assert(!existsSync(join(out, '_headers')), 'write_site wrote _headers');
for (const name of ['manifest.webmanifest', 'favicon.svg', 'robots.txt', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'])
  assert(listed.some(line => line.endsWith(name.split('/').join(sep))) && existsSync(join(out, name)), `missing ${name}`);
console.log('pass write_site: files listed and written, idempotent, play.html and _headers untouched');

// / is the game: the Worker sends every address that is no file to /play and keeps the query.
const {default: worker} = await import('../Tools/leaderboard/worker.js');
const visit = async url => { const res = await worker.fetch(new Request(url), {ASSETS: {fetch: async () => new Response('asset')}}, {}); return [res.status, res.headers.get('location')]; };
for (const [from, to] of [
  ['https://athensracing.com/', 'https://athensracing.com/play'],
  ['http://athensracing.com/', 'https://athensracing.com/play'],
  ['https://athensracing.com/?room=ABCD', 'https://athensracing.com/play?room=ABCD'],
  ['https://www.athensracing.com/', 'https://athensracing.com/play'],
  ['https://athensracing.com/anything', 'https://athensracing.com/play'],
  ['http://127.0.0.1:9647/', 'http://127.0.0.1:9647/play'],
]) assert.deepEqual(await visit(from), [302, to], from);
assert.deepEqual(await visit('https://athensracing.com/play'), [200, null]);
console.log('pass front door: / opens /play, query kept');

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
console.log('site: all checks passed');
