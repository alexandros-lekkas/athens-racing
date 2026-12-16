// Weather lane: presets, the leaderboard condition, the light filter and the setting.
// Usage: node Tests/weather.mjs
import assert from 'node:assert/strict';
import {WEATHERS, PRESETS, conditionOf, weatherLight, weather} from '../Tools/weather.js';
import {SETTINGS, DEFAULTS, loadSettings, applySettings, stepSetting} from '../Tools/settings.js';
import {night, WEATHER} from '../Tools/night-light.js';
import {presets} from '../Tools/daylight.js';

// One condition field: dry for Clear and Overcast, wet for Rain and Storm.
assert.deepEqual(WEATHERS.map(conditionOf), ['dry','dry','wet','wet']);
assert.equal(conditionOf('nonsense'), 'dry');

// Clear leaves every time of day untouched.
for (const light of Object.values(presets)) assert.equal(weatherLight(light, PRESETS.clear), light);
// Cloud dims the sun, thickens the air and turns the sky fill grey.
for (const name of ['overcast','rain','storm'])
  for (const light of Object.values(presets)) {
    const w = weatherLight(light, PRESETS[name]);
    assert.ok(w.power < light.power, name + ' dims the ' + light.name + ' sun');
    assert.ok(w.density > light.density, name + ' thickens the ' + light.name + ' air');
    const [r,g,b] = w.sky;
    assert.ok(Math.abs(r - g) < .05*g + 1e-4 && Math.abs(b - g) < .06*g + 1e-4, name + ' greys the ' + light.name + ' sky');
    assert.ok(Object.values(w).every(v => typeof v !== 'number' || Number.isFinite(v)));
  }
// Rain switches the dipped beams on by day.
assert.ok(weatherLight(presets.day, PRESETS.rain).beams > 0);
assert.equal(weatherLight(presets.day, PRESETS.overcast).beams, 0);

// Sunrise: a fifth time of day, first in the cycle, low in the east-north-east.
assert.deepEqual(SETTINGS.find(r => r.id === 'light').values, ['sunrise','day','golden','dusk','night']);
assert.ok(presets.sunrise.direction[2] < -.5 && presets.sunrise.direction[1] > .1, 'the sun rises over the land');
assert.ok(presets.sunrise.daylight > 0 && !presets.sunrise.twilight);

// The block has room for the two weather vectors.
assert.equal(night.length, WEATHER + 2);

// The setting: listed beside Time of day, Clear by default, stored, applied.
const rows = SETTINGS.map(r => r.id);
assert.equal(rows.indexOf('weather'), rows.indexOf('light') + 1);
assert.equal(DEFAULTS.weather, 'clear');
const store = new Map();
const storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
storage.setItem('vouliagmeni.settings.v1', JSON.stringify({weather: 'storm'}));
assert.equal(loadSettings(storage).weather, 'storm');
storage.setItem('vouliagmeni.settings.v1', '{not json');
assert.equal(loadSettings(storage).weather, 'clear', 'corrupt stored settings fall back');
storage.setItem('vouliagmeni.settings.v1', JSON.stringify({weather: 'snow'}));
assert.equal(loadSettings(storage).weather, 'clear');
const s = {...DEFAULTS};
stepSetting(s, 'weather', -1);
assert.equal(s.weather, 'storm');
let applied = null;
applySettings(s, {weather: name => applied = name}, 'weather');
assert.equal(applied, 'storm');

// The live state writes the block and re-applies the light.
let relit = null;
const sky = weather({switchLight: {weather: w => relit = w.name}, quality: {tier: 'high'}});
sky.set('rain');
assert.equal(relit, 'rain');
assert.equal(sky.condition, 'wet');
sky.update(.016);
assert.deepEqual(night[WEATHER].toArray(), [1, 1, .6, .65]);
assert.equal(night[WEATHER + 1].x, 1);
const potato = weather({quality: {tier: 'potato'}});
potato.set('storm');
potato.update(0);
assert.equal(night[WEATHER + 1].x, 0, 'no wet reflections on Potato');
sky.set('clear');
sky.update(0);
assert.deepEqual(night[WEATHER].toArray(), [0, 0, 0, 0]);
console.log('PASS weather presets, condition, light and setting');

// Storm lightning: strikes on the driving clock, none while paused or in Clear.
{
  let n = 0;
  const random = () => (n = (n*9301 + 49297) % 233280)/233280;
  const storm = weather({random});
  storm.set('storm');
  let strikes = 0, last = null, peak = 0;
  for (let t = 0; t < 120; t += 1/60) {
    storm.update(1/60);
    if (storm.state.strike !== last) { strikes++; last = storm.state.strike; }
    peak = Math.max(peak, storm.state.flash);
  }
  assert.ok(strikes >= 4 && strikes <= 17, 'storm strikes in two minutes: ' + strikes);
  assert.ok(peak > .2 && peak <= 1);
  const before = storm.state.strike;
  for (let i = 0; i < 6000; i++) storm.update(0);
  assert.equal(storm.state.strike, before, 'no strikes while paused');
  storm.set('rain');
  for (let i = 0; i < 3600; i++) storm.update(1/60);
  assert.equal(storm.state.flash, 0);
  console.log('PASS storm lightning');
}
