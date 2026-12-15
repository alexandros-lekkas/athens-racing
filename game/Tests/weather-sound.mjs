// Weather lane: rain on the car, wet tyre hiss, thunder after each strike and
// the weather's sea and wind, against a stubbed audio context.
// Usage: node Tests/weather-sound.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {WorldSound} from '../Tools/world-sound.js';
import {WeatherSound, SOUND_SPEED} from '../Tools/weather-sound.js';
import {weather, PRESETS} from '../Tools/weather.js';

// Every value sent to an AudioParam must be finite.
const finite = (v, what) => assert.ok(Number.isFinite(v), what + ' got ' + v);
const param = () => ({
  value: 0,
  setTargetAtTime(v, t, tau) { finite(v, 'target'); finite(t, 'time'); finite(tau, 'tau'); },
  setValueAtTime(v, t) { finite(v, 'value'); finite(t, 'time'); },
  linearRampToValueAtTime(v, t) { finite(v, 'ramp'); finite(t, 'time'); },
  setValueCurveAtTime(curve, t, d) { for (const v of curve) finite(v, 'curve'); finite(t, 'time'); assert.ok(d > 0); },
  cancelScheduledValues() {},
});
let sources = 0;
const node = () => ({connect() {}, disconnect() {}, start() {}, stop() {},
  gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param()});
const ctx = {
  sampleRate: 48000, currentTime: 0,
  createGain: node, createBiquadFilter: node, createStereoPanner: node,
  createBufferSource: () => { sources++; return node(); },
  createBuffer(channels, n, rate) {
    const data = Array.from({length: channels}, () => new Float32Array(n));
    return {numberOfChannels: channels, length: n, sampleRate: rate, getChannelData: i => data[i]};
  },
};
const buses = Object.fromEntries(['tyres', 'wind', 'turbo', 'crackle'].map(k => [k, node()]));
const motor = {ctx, buses, mix: node(), params: [], target: new Float64Array(192), now: 0, dt: 1/60,
  v: 0, load: .3, gas: .3, boost: 0, volume: 1,
  slot(p) { this.params.push(p); return this.params.length - 1; }};
const world = new WorldSound(motor);
const sound = new WeatherSound(motor, world.output, world);
const T = motor.target, base = sources;

// One frame as Motor.sound() runs it: the world first, then the weather.
function frame({state, v = 0, inside = false, paused = false, surface, puddle, aquaplane, shore = 30}) {
  motor.v = v; motor.now += motor.dt;
  const pose = {s: 100, speed: v, surface, puddle, aquaplane,
    environment: {shoreDistance: shore, town: 0, pines: 0, daylight: true, paused, seaSide: 1, weather: state}};
  world.update(inside, pose, 0);
  sound.update(inside, pose);
  for (const i of Object.values(sound.slots ?? {})) finite(T[i], 'slot ' + i);
  return pose;
}
const sky = weather({random: () => .5});
const at = (name, opts = {}) => { sky.set(name); return frame({state: sky.state, ...opts}); };
const S = () => sound.slots;
const rainLevel = () => T[S().wash] + T[S().body] + T[S().glass];

// Clear builds nothing and plays nothing.
for (let i = 0; i < 30; i++) at('clear', {v: 30});
assert.equal(sound.built, false);
assert.equal(sources, base);
const before = sources;
const clearSea = T[world.voices.sea.level], clearWind = T[world.voices.wind.level];
assert.ok(clearSea > 0 && clearWind > 0);
console.log('PASS Clear builds and plays nothing');

// Rain level: Clear < Overcast (none) < Rain < Storm, inside and out.
at('overcast', {v: 30});
assert.ok(sound.built);
const built = sources - before;
assert.ok(built > 0 && built <= 6, 'loop sources ' + built);
for (const inside of [false, true]) {
  const level = name => { at(name, {v: 30, inside}); return rainLevel(); };
  const [clear, overcast, rain, storm] = ['clear', 'overcast', 'rain', 'storm'].map(level);
  assert.equal(clear, 0);
  assert.equal(overcast, 0);
  assert.ok(rain > overcast && storm > rain, `rain ordered ${inside ? 'inside' : 'outside'}: ${[clear, overcast, rain, storm]}`);
}
console.log('PASS rain ordered Clear, Overcast, Rain, Storm');

// Roof down: the wash in both views. Inside, close drops on the dash and the
// door tops and ticks on the windscreen; outside, the wash leads.
at('rain', {v: 30, inside: true});
const cabin = {wash: T[S().wash], body: T[S().body], glass: T[S().glass], wind: T[S().wind]};
at('rain', {v: 30, inside: false});
const open = {wash: T[S().wash], body: T[S().body], glass: T[S().glass], wind: T[S().wind]};
assert.ok(cabin.wash > 0 && open.wash >= cabin.wash);
assert.ok(cabin.body > 3*open.body && open.body > 0);
assert.ok(cabin.glass > 0 && open.glass === 0);
assert.ok(cabin.wind > open.wind, 'more wind in the open cockpit');
// More drops meet the windscreen at speed.
at('rain', {v: 5, inside: true});
const slowGlass = T[S().glass];
assert.ok(cabin.glass > slowGlass);
console.log('PASS open cockpit drops and glass against the chase wash');

// Wet tyre hiss: zero stopped or dry, rising with speed, quieter off the road.
const hiss = (name, v, opts = {}) => { at(name, {v, ...opts}); return T[S().hiss]; };
assert.equal(hiss('rain', 0), 0);
assert.equal(hiss('overcast', 30), 0);
assert.equal(hiss('clear', 30), 0);
let last = 0;
for (const v of [3, 8, 15, 25, 40, 60]) {
  const h = hiss('rain', v);
  assert.ok(h > last, `hiss rises with speed at ${v}: ${h} > ${last}`);
  last = h;
}
assert.ok(hiss('rain', 30, {surface: [3, 3, 3, 3]}) === 0, 'gravel all round');
assert.ok(hiss('rain', 30, {surface: [0, 0, 4, 4]}) < hiss('rain', 30));
assert.ok(hiss('storm', 30, {inside: true}) < hiss('storm', 30));
// A puddle in the pose adds the swish; none without one.
at('rain', {v: 30});
assert.equal(T[S().spray], 0);
at('rain', {v: 30, puddle: 1});
assert.ok(T[S().spray] > 0);
at('rain', {v: 0, puddle: 1});
assert.equal(T[S().spray], 0);
at('rain', {v: 30, aquaplane: .5});
assert.ok(T[S().spray] > 0, 'a tyre riding on water swishes');
console.log('PASS wet hiss follows speed, the road and puddles');

// Sea and wind: louder in rough weather, untouched in Clear.
const place = name => { at(name, {v: 30}); return [T[world.voices.sea.level], T[world.voices.wind.level], T[S().wind], T[S().surf]]; };
const [seaC, windC, bedC, surfC] = place('clear');
assert.ok(Math.abs(seaC - clearSea) < 1e-12 && Math.abs(windC - clearWind) < 1e-12);
assert.equal(bedC, 0); assert.equal(surfC, 0);
const [seaO, , bedO] = place('overcast');
const [seaS, windS, bedS, surfS] = place('storm');
assert.ok(seaO > seaC && seaS > 1.5*seaC, `sea ${seaC} ${seaO} ${seaS}`);
assert.ok(windS > windC && bedS > bedO && bedO > 0 && surfS > 0);
assert.ok(T[world.voices.sea.rate] < 1, 'a heavier surf in a storm');
console.log('PASS sea and wind follow the weather');

// Thunder: once per strike, distance/343 s after it on the driving clock.
{
  let n = 0;
  const random = () => (n = (n*9301 + 49297) % 233280)/233280;
  const storm = weather({random});
  storm.set('storm');
  const fired = [], strikes = [];
  const real = sound.thunder.bind(sound);
  sound.thunder = (distance, seed, inside) => { fired.push({time: storm.state.time, distance}); real(distance, seed, inside); };
  let seen = null;
  for (let i = 0; i < 180*60; i++) {
    // Pause for a stretch: the clock stops and nothing fires.
    const paused = i > 60*60 && i < 75*60;
    storm.update(paused ? 0 : 1/60);
    if (storm.state.strike !== seen) { seen = storm.state.strike; strikes.push(seen); }
    const count = fired.length;
    frame({state: storm.state, v: 25, paused});
    if (paused) assert.equal(fired.length, count, 'no thunder while paused');
  }
  const end = storm.state.time;
  const due = strikes.filter(s => s.time + s.distance/SOUND_SPEED < end - 1/60);
  assert.ok(due.length >= 5, 'strikes ' + due.length);
  assert.equal(fired.length, due.length, 'one roll per strike');
  for (const [i, s] of due.entries()) {
    const delay = fired[i].time - s.time;
    assert.equal(fired[i].distance, s.distance);
    assert.ok(delay >= s.distance/SOUND_SPEED - 1e-9 && delay < s.distance/SOUND_SPEED + 1/60 + 1e-9,
      `thunder ${delay.toFixed(3)} s after a strike ${s.distance.toFixed(0)} m away`);
  }
  // A paused frame with a running clock still holds it back.
  const state = {name: 'storm', preset: PRESETS.storm, time: 0, strike: {time: 0, distance: 900, seed: .3}};
  const count = fired.length;
  for (state.time = 0; state.time < 6; state.time += .1) frame({state, paused: true});
  assert.equal(fired.length, count);
  frame({state});
  assert.equal(fired.length, count + 1);
  // Leaving Storm drops queued thunder; a reset stops rolls in flight.
  state.strike = {time: state.time, distance: 3000, seed: .7};
  frame({state});
  sky.set('rain');
  frame({state: sky.state});
  assert.equal(sound.pending.length, 0);
  sound.reset();
  assert.equal(sound.active.size, 0);
  sound.thunder = real;
  console.log(`PASS ${due.length} thunder rolls, each once, distance/343 s after its strike, none paused`);
}

// Back to Clear: every weather voice falls silent; nothing new is built.
const count = sources;
at('clear', {v: 30, puddle: 1});
for (const name of ['wash', 'body', 'glass', 'hiss', 'spray', 'wind', 'surf']) assert.equal(T[S()[name]], 0, name);
assert.equal(sources, count);
// The real Motor adds two slots per engine loop and fifteen of its own.
const loops = JSON.parse(fs.readFileSync(new URL('../Content/engine/manifest.json', import.meta.url))).loops.length;
assert.ok(motor.params.length + 15 + 2*loops <= T.length, 'room in the slot arrays: ' + (motor.params.length + 15 + 2*loops));
console.log('PASS silent in Clear again, finite throughout, slots ' + (motor.params.length + 15 + 2*loops) + '/' + T.length);
