// Race mode (#race, off by default): the AI field waits on the grid through
// the countdown, launches at green and races; the HUD shows a place; the
// results list every car; nothing reaches the leaderboard, best time, ghost
// or run history. Usage: node Tests/race.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page = process.argv[2] || 'dist/index.html';
const b = await chromium.launch({executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']});
const KEYS = ['vouliagmeni.lomvarda.v1.10307', 'vouliagmeni.lomvarda.ghost.v1', 'vouliagmeni.sectors.v1.10307', 'vouliagmeni.history.v1.10307'];
try {
  const p = await b.newPage({viewport: {width: 960, height: 540}}); p.setDefaultTimeout(180000);
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  await p.addInitScript(() => {
    let fn, n = 0; window.requestAnimationFrame = f => { fn = f; return 1; };
    window.ok = () => Boolean(fn && fn.name !== 'tick' && document.querySelector('#boot[aria-valuenow="100"]') && document.querySelector('#trial-clock'));
    for (const type of ['keydown', 'keyup']) addEventListener(type, e => { if (n) Object.defineProperty(e, 'timeStamp', {value: n}); }, true);
    window.advance = (seconds, hz = 30) => { for (let i = 0; i < seconds * hz; i++) { if (!n) n = performance.now(); fn(n += 1000 / hz); } return document.body.dataset.trial; };
  });
  await p.goto('file://' + process.cwd() + '/' + page + '#norender&debug&race=hard&field=5');
  await p.waitForFunction(() => window.ok(), null, {polling: 200});
  const field = () => p.evaluate(() => {
    const s = window.__debug.drive.s, d = window.__debug;
    const cars = [...document.querySelectorAll('#race-board div')].map(e => e.textContent);
    return {state: document.body.dataset.trial, player: s, place: document.querySelector('#race-place')?.textContent ?? null, board: cars};
  });
  await p.evaluate(() => advance(.5));
  const grid = await p.evaluate(() => window.__race.cars.map(d => +d.s.toFixed(1)));
  assert.equal(grid.length, 6, 'the player and five AI cars');
  assert.ok(grid.slice(1).every(s => s > grid[0]), 'the player starts at the back: ' + grid);
  await p.keyboard.press('Enter');
  await p.evaluate(() => advance(1.5));
  const counting = await p.evaluate(() => ({state: document.body.dataset.trial, s: window.__race.cars.map(d => d.s)}));
  assert.equal(counting.state, 'countdown');
  assert.ok(counting.s.slice(1).every((s, i) => Math.abs(s - grid[i + 1]) < .05), 'the AI wait on the grid through the count');
  await p.evaluate(() => { for (let i = 0; i < 300 && document.body.dataset.trial !== 'running'; i++) advance(.1); });
  // The player holds the brake at the back of the grid while the field races away.
  await p.keyboard.down('s');
  await p.evaluate(() => advance(12));
  const racing = await p.evaluate(() => ({state: document.body.dataset.trial, s: window.__race.cars.map(d => d.s), v: window.__race.cars.map(d => d.speed),
    place: document.querySelector('#race-place')?.textContent}));
  await p.keyboard.up('s');
  assert.equal(racing.state, 'running');
  assert.ok(racing.s.slice(1).every((s, i) => s > grid[i + 1] + 150), 'every AI car is racing: ' + racing.s.map(Math.round));
  assert.ok(racing.v.slice(1).every(v => v > 15), 'at speed: ' + racing.v.map(Math.round));
  assert.match(racing.place, /^\d\/6/, 'the HUD shows the place');
  // Put the player just short of the line to see the results.
  await p.evaluate(() => { const d = window.__debug.drive; d.s = window.course.finish - 30; d.offset = d.laneAt(d.s); d.relativeYaw = 0; d.speed = d.wheelSpeed = 20; });
  await p.keyboard.down('w');
  await p.evaluate(() => { for (let i = 0; i < 100 && document.body.dataset.trial !== 'finished'; i++) advance(.1); });
  await p.keyboard.up('w');
  await p.evaluate(() => advance(1));
  const end = await field();
  assert.equal(end.state, 'finished');
  assert.equal(end.board.length, 6, 'the results list every car: ' + JSON.stringify(end.board));
  assert.match(end.board[0], /You/, 'the player led over the line');
  const verdict = await p.evaluate(() => document.querySelector('#trial-verdict').textContent);
  assert.match(verdict, /P1 of 6/);
  const stored = await p.evaluate(keys => keys.map(k => localStorage.getItem(k)), KEYS);
  assert.deepEqual(stored, [null, null, null, null], 'a race writes no best time, ghost, sectors or history');
  const board = await p.evaluate(() => document.querySelector('#trial-post')?.hidden ?? true);
  assert.ok(board, 'no leaderboard post offered');
  // Retry puts the field back on the grid.
  await p.keyboard.press('r');
  await p.evaluate(() => advance(.5));
  const again = await p.evaluate(() => window.__race.cars.map(d => +d.s.toFixed(1)));
  assert.deepEqual(again, grid, 'retry restores the grid');
  const cost = await p.evaluate(() => { const r = window.__race, t0 = performance.now(); for (let i = 0; i < 120; i++) r.tick(1 / 60, 'menu', {throttle: 0, brake: 1, steer: 0, keySteer: 0, handbrake: false}); return (performance.now() - t0) / 120; });
  console.log('race frame cost (held field, 6 cars, SwiftShader page):', cost.toFixed(3), 'ms');
  assert.deepEqual(errors, []);
  console.log('race ok', JSON.stringify({grid, place: racing.place, board: end.board}));
} finally { await b.close(); }
