// Every car in a race drives on the same road: the player's weather reaches
// the rivals, on the grid, when it changes mid-race and after a restart.
// Runs the real Tools/race.js, without its drawn cars.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {Drive} from '../Tools/browser-drive.js';
import {courseDrive, LEVELS} from '../Tools/ai-driver.js';
import {PRESETS} from '../Tools/weather.js';
import {wetMu, puddleZones} from '../Tools/wet-grip.js';

registerHooks({load(url, context, next) {
  return url.endsWith('/rival-cars.js') ? {format: 'module', shortCircuit: true, source: 'export const rivalCars=()=>({cars:[],hide(){}})'} : next(url, context);
}});
const element = () => ({style: {}, append() {}, remove() {}, after() {}, querySelectorAll: () => [element(), element()], firstChild: {firstChild: {}}, textContent: ''});
globalThis.document = {createElement: element, head: element()};
globalThis.location = {hash: ''};
const {installRace} = await import('../Tools/race.js');

const course = JSON.parse(readFileSync(new URL('../Content/Course.json', import.meta.url))), STEP = 1 / 120;
const road = d => [d.wet?.mu ?? 1, d.weather?.wet ? (d.puddles ?? d.puddleCache.zones) : []];
for (const level of Object.keys(LEVELS)) {
  location.hash = '#race=' + level;
  const drive = courseDrive(Drive, course);
  drive.finishS = course.finish;
  const race = installRace({course, drive, quality: {tier: 'high'}, hud: element()});
  const same = when => {
    const [mu, puddles] = road(drive);
    assert.equal(mu, wetMu(drive.weather), when + ': the player has the weather\'s grip');
    for (const [i, d] of race.cars.entries()) {
      const theirs = road(d);
      assert.equal(theirs[0], mu, `${level}, ${when}: car ${i} drives on grip ${theirs[0]}, the player on ${mu}`);
      assert.deepEqual(theirs[1], puddles, `${level}, ${when}: car ${i} has other puddles than the player`);
    }
    for (const ai of race.ai) assert.equal(ai.mu, mu, `${level}, ${when}: a rival plans for grip ${ai.mu}, the road has ${mu}`);
  };
  const run = (seconds, state) => { for (let t = 0; t < seconds; t += STEP) race.tick(STEP, state, {throttle: state === 'running' ? .4 : 0, brake: state === 'running' ? 0 : 1}); };
  drive.weather = PRESETS.rain;
  run(.5, 'countdown'); assert.ok(race.cars.every(d => d.wet?.mu < 1), 'wet on the grid');
  run(6, 'running'); same('rain');
  assert.ok(race.cars.slice(1).every(d => d.speed > 10), 'the rivals drive');
  for (const name of ['clear', 'storm', 'overcast', 'rain']) { drive.weather = PRESETS[name]; run(1.5, 'running'); same('changed to ' + name); }
  drive.weather = PRESETS.storm; drive.reset(); race.reset();
  run(.5, 'countdown'); run(3, 'running'); same('restarted in a storm');
  drive.weather = PRESETS.clear; drive.reset(); race.reset();
  run(.5, 'countdown'); run(3, 'running'); same('restarted in the dry');
  assert.ok(race.cars.every(d => !d.wet), 'dry again');
}
assert.ok(puddleZones(Object.assign(courseDrive(Drive, course), {finishS: course.finish}), PRESETS.rain).length > 3, 'the course has puddles to share');
console.log('PASS rivals and player always race on the same road');
