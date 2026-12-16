// Weather lane: a wet run keeps its own best, never the dry best, sectors or
// ghost; a dry run afterwards still sets them. The Weather row is in Settings.
// Usage: node Tests/weather-run.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const page = process.argv[2] || 'dist/index.html';
const b = await chromium.launch({executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']});
const BEST = 'vouliagmeni.lomvarda.v1.10307', GHOST = 'vouliagmeni.lomvarda.ghost.v1', SECTORS = 'vouliagmeni.sectors.v1.10307', HISTORY = 'vouliagmeni.history.v1.10307';
try {
  const p = await b.newPage({viewport: {width: 1280, height: 720}});
  p.setDefaultTimeout(120000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + process.cwd() + '/' + page + '#debug&norender&weather=rain');
  await p.waitForFunction(() => document.body.dataset.ready === '1', null, {timeout: 120000});
  assert.equal(await p.evaluate(() => __debug.game.condition()), 'wet');
  assert.equal(await p.evaluate(() => __debug.drive.weather?.name), 'rain', 'the car knows the weather');
  const store = k => p.evaluate(k => localStorage.getItem(k), k);
  const run = async clocks => {
    await p.waitForFunction(() => document.body.dataset.trial === 'running', null, {timeout: 60000});
    // The trial takes its start station on its first running tick; jumping before it leaves the sectors untimed.
    await p.waitForTimeout(600);
    for (const [f, c] of [[1/3 + .0005, clocks[0]], [2/3 + .0005, clocks[1]], [1.0003, clocks[2]]]) {
      await p.evaluate(([f, clock]) => { const d = __debug.drive; d.s = course.start + (course.finish - course.start)*f; d.clock = clock; d.relativeYaw = 0; }, [f, c]);
      await p.waitForTimeout(500);
    }
    await p.waitForFunction(() => document.body.dataset.trial === 'finished', null, {timeout: 60000});
    await p.waitForTimeout(800);
  };
  await p.locator('#trial-start').click();
  await run([110.2, 220.4, 331.4]);
  assert.equal(await store(BEST), null, 'a wet run leaves the dry best alone');
  assert.equal(await store(SECTORS), null, 'and the dry sectors');
  assert.equal(await store(GHOST), null, 'and the dry ghost');
  const wet = JSON.parse(await store(BEST + '.wet'));
  assert.ok(Array.isArray(wet) && Math.abs(wet[2] - 331.4) < .2, 'the wet best is kept on its own: ' + wet);
  let history = JSON.parse(await store(HISTORY));
  assert.equal(history.at(-1).condition, 'wet');
  assert.equal(history.at(-1).weather, 'rain');

  // Clear: the next run is dry and sets the dry records as before.
  await p.evaluate(() => __debug.game.weather('clear'));
  assert.equal(await p.evaluate(() => __debug.game.condition()), 'dry');
  assert.equal(await p.evaluate(() => __debug.drive.weather?.name), 'clear');
  await p.keyboard.press('KeyR');
  await run([111.2, 222.4, 333.6]);
  const dry = JSON.parse(await store(BEST));
  assert.ok(Array.isArray(dry) && Math.abs(dry[2] - 333.6) < .2, 'a dry run sets the dry best: ' + dry);
  assert.ok(await store(GHOST), 'and the ghost');
  assert.equal(JSON.parse(await store(BEST + '.wet'))[2], wet[2], 'the wet best stays');
  history = JSON.parse(await store(HISTORY));
  assert.equal(history.at(-1).condition, 'dry');

  // A lap that turns wet part way and ends in Clear stays wet: a faster time
  // does not replace the dry best (the grip that made it was wet).
  await p.keyboard.press('KeyR');
  await p.waitForFunction(() => document.body.dataset.trial === 'running', null, {timeout: 60000});
  await p.evaluate(() => __debug.game.weather('rain'));
  await p.waitForTimeout(600);
  await p.evaluate(() => __debug.game.weather('clear'));
  await run([100.2, 200.4, 300.6]);
  assert.ok(Math.abs(JSON.parse(await store(BEST))[2] - 333.6) < .2, 'a lap that went wet keeps the dry best');
  assert.equal(JSON.parse(await store(HISTORY)).at(-1).condition, 'wet');

  // The Weather row sits after Time of day (its icons are drawn when Settings opens).
  const rows = await p.evaluate(() => [...document.querySelectorAll('#trial-settings [data-id]')].map(e => e.dataset.id));
  assert.equal(rows[rows.indexOf('light') + 1], 'weather', rows.join());
  // The Weather and Time of day settings live in the browser's settings store and survive a reload.
  await p.evaluate(() => { const k = 'vouliagmeni.settings.v1', s = JSON.parse(localStorage.getItem(k) ?? '{}'); localStorage.setItem(k, JSON.stringify({...s, weather: 'overcast', light: 'sunrise'})); });
  await p.goto('file://' + process.cwd() + '/' + page + '#debug&norender');
  await p.reload(); // a fragment-only change does not reload the page
  await p.waitForFunction(() => document.body.dataset.ready === '1', null, {timeout: 120000});
  await p.waitForFunction(() => __debug.game.weatherName() === 'overcast' && __debug.game.lightName() === 'sunrise', null, {timeout: 20000});
  assert.deepEqual(errors, []);
  console.log('PASS wet runs keep their own best; dry records, the Weather row, settings kept over a reload');
} finally {
  await b.close();
}
