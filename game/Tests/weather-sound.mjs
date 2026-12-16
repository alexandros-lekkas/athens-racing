// Weather lane: rain on the car, wet tyre hiss, thunder after each strike and
// the weather's sea, wind and cicadas, against a stubbed audio context that
// records the graph, then the thunder and the loops rendered in Node
// (Tests/weather-dsp.mjs), then the hook in the real Motor.
// Usage: node Tests/weather-sound.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {WorldSound} from '../Tools/world-sound.js';
import {WeatherSound, SOUND_SPEED, thunderPlan} from '../Tools/weather-sound.js';
import {weather, PRESETS} from '../Tools/weather.js';
import {loops, renderThunder, loudestSecond, shareAbove, rms} from './weather-dsp.mjs';

// Every value sent to an AudioParam must be finite; each call is recorded.
const finite = (v, what) => assert.ok(Number.isFinite(v), what + ' got ' + v);
const param = () => ({
  value: 0, events: [],
  setTargetAtTime(v, t, tau) { finite(v, 'target'); finite(t, 'time'); finite(tau, 'tau'); this.events.push(['target', v, t, tau]); },
  setValueAtTime(v, t) { finite(v, 'value'); finite(t, 'time'); this.events.push(['value', v, t]); },
  linearRampToValueAtTime(v, t) { finite(v, 'ramp'); finite(t, 'time'); this.events.push(['ramp', v, t]); },
  setValueCurveAtTime(curve, t, d) { for (const v of curve) finite(v, 'curve'); finite(t, 'time'); assert.ok(d > 0); this.events.push(['curve', curve, t, d]); },
  cancelScheduledValues() {},
});
const created = [];
function node(kind) {
  const n = {kind, out: [], disconnected: false, started: null, stopped: [],
    connect(to) { this.out.push(to); return to; },
    disconnect() { this.out = []; this.disconnected = true; },
    start(t, offset) { finite(t, 'start'); this.started = [t, offset]; },
    stop(t = 0) { this.stopped.push(t); },
    gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param()};
  created.push(n);
  return n;
}
const reaches = (from, to) => {
  const seen = new Set(), queue = [from];
  while (queue.length) {
    const n = queue.shift();
    if (n === to) return true;
    if (seen.has(n) || !n.out) continue;
    seen.add(n);
    queue.push(...n.out);
  }
  return false;
};
const ctx = {
  sampleRate: 48000, currentTime: 0, state: 'running',
  createGain: () => node('gain'), createBiquadFilter: () => node('filter'), createStereoPanner: () => node('panner'),
  createBufferSource: () => node('source'),
  createBuffer(channels, n, rate) {
    const data = Array.from({length: channels}, () => new Float32Array(n));
    return {numberOfChannels: channels, length: n, sampleRate: rate, duration: n/rate, getChannelData: i => data[i]};
  },
};
const sources = () => created.filter(n => n.kind === 'source').length;
const buses = Object.fromEntries(['tyres', 'wind', 'turbo', 'crackle'].map(k => [k, node('gain')]));
const motor = {ctx, buses, mix: node('mix'), params: [], target: new Float64Array(192), now: 0, dt: 1/60,
  v: 0, load: .3, gas: .3, boost: 0, volume: 1,
  slot(p) { this.params.push(p); return this.params.length - 1; }};
const world = new WorldSound(motor);
const sound = new WeatherSound(motor, world.output, world);
const T = motor.target, base = sources();
const shots = [];
world.shot = (name, bus, level, rate, pan) => shots.push({name, bus, level});

// One frame as Motor.sound() runs it: the world first, then the weather.
function frame({state, v = 0, inside = false, paused = false, surface, puddle, aquaplane, slip, shore = 30, dt = 1/60}) {
  motor.v = v; motor.dt = dt; motor.now += dt; ctx.currentTime = motor.now;
  const pose = {s: 100, speed: v, surface, puddle, aquaplane, slip,
    environment: {shoreDistance: shore, town: 0, pines: 1, daylight: true, paused, seaSide: 1, weather: state}};
  world.update(inside, pose, 0);
  sound.update(inside, pose);
  for (const i of Object.values(sound.slots ?? {})) finite(T[i], 'slot ' + i);
  return pose;
}
const sky = weather({random: () => .5});
const at = (name, opts = {}) => { sky.set(name); return frame({state: sky.state, ...opts}); };
const S = () => sound.slots;
const rainLevel = () => T[S().wash] + T[S().splat] + T[S().splatStorm] + T[S().body] + T[S().dash] + T[S().glass];

// Clear generates, builds and plays nothing.
for (let i = 0; i < 30; i++) at('clear', {v: 30});
assert.equal(sound.jobs, null);
assert.equal(sound.built, false);
assert.equal(sources(), base);
const clearCicadas = T[world.voices.cicadas.level];
assert.ok(clearCicadas > 0);
console.log('PASS Clear builds and plays nothing');

// Leaving Clear generates one loop channel a frame, then starts the sources.
let frames = 0;
while (!sound.live) { at('overcast', {v: 30}); frames++; assert.ok(frames < 20); }
assert.ok(frames >= 8, 'spread over frames: ' + frames);
assert.equal(sound.sources.length, 12);
for (const s of sound.sources) {
  assert.ok(s.started && s.buffer, 'started with a buffer');
  assert.ok(reaches(s, world.output), 'every weather source reaches the pause route');
}
assert.ok(reaches(world.output, motor.mix), 'and the route reaches the mix');
console.log(`PASS built over ${frames} frames, ${sound.sources.length} sources through the pause route into the mix`);

// Rain level: Clear < Overcast (none) < Rain < Storm, inside and out.
for (const inside of [false, true]) {
  const level = name => { at(name, {v: 30, inside}); return rainLevel(); };
  const [clear, overcast, rain, storm] = ['clear', 'overcast', 'rain', 'storm'].map(level);
  assert.equal(clear, 0);
  assert.equal(overcast, 0);
  assert.ok(rain > overcast && storm > rain, `rain ordered ${inside ? 'inside' : 'outside'}: ${[clear, overcast, rain, storm]}`);
}
// Rain finer (a higher high-pass), Storm heavier with the second splat layer.
at('rain', {v: 30});
const rainHz = T[S().washHz], rainSplat2 = T[S().splatStorm];
at('storm', {v: 30});
assert.ok(T[S().washHz] < rainHz && T[S().splatStorm] > rainSplat2);
// Storm rain follows the gusts; Rain stays steady.
const spread = name => { const xs = []; for (let i = 0; i < 600; i++) { at(name, {v: 30}); xs.push(T[S().wash]); } return Math.max(...xs)/Math.min(...xs); };
assert.ok(spread('storm') > 1.15, 'storm gusts');
assert.ok(spread('rain') < 1.0001, 'steady rain');
console.log('PASS rain ordered Clear, Overcast, Rain, Storm; Rain finer, Storm heavier and gusting');

// Roof down: the wash in both views. Inside, the dash and the windscreen;
// outside, drops on the bodywork.
at('rain', {v: 5, inside: true});
const slow = {dash: T[S().dash], glass: T[S().glass]};
at('rain', {v: 35, inside: true});
const cabin = {wash: T[S().wash], body: T[S().body], dash: T[S().dash], glass: T[S().glass], wind: T[S().wind]};
at('rain', {v: 35, inside: false});
const open = {wash: T[S().wash], body: T[S().body], dash: T[S().dash], glass: T[S().glass], wind: T[S().wind]};
assert.ok(cabin.wash > 0 && open.wash > cabin.wash, 'the windscreen shields a little of the wash');
assert.ok(open.body > 0 && cabin.body === 0);
assert.ok(cabin.dash > 0 && open.dash === 0 && cabin.glass > 0 && open.glass === 0);
assert.ok(cabin.dash < .5*slow.dash, 'the airflow carries drops over the open cockpit at speed');
assert.ok(cabin.glass > slow.glass, 'more drops meet the windscreen at speed');
assert.ok(cabin.wind > open.wind, 'more wind in the open cockpit');
console.log('PASS open cockpit taps and glass against the chase wash and bodywork');

// Wet tyre hiss: zero stopped or dry, rising (and brightening) with speed,
// with slip, quieter off the road and a little quieter inside.
const hiss = (name, v, opts = {}) => { at(name, {v, ...opts}); return [T[S().hiss], T[S().hissHz]]; };
assert.equal(hiss('rain', 0)[0], 0);
assert.equal(hiss('overcast', 30)[0], 0);
assert.equal(hiss('clear', 30)[0], 0);
let last = [0, 0];
for (const v of [3, 8, 15, 25, 40, 60]) {
  const h = hiss('rain', v);
  assert.ok(h[0] > last[0] && h[1] > last[1], `hiss and its pitch rise with speed at ${v}`);
  last = h;
}
const [grip, gripHz] = hiss('rain', 30), [slide, slideHz] = hiss('rain', 30, {slip: 1});
assert.ok(slide > 1.5*grip && slideHz >= gripHz + 799, 'a slip cue');
assert.equal(hiss('rain', 30, {surface: [3, 3, 3, 3]})[0], 0, 'gravel all round');
assert.ok(hiss('rain', 30, {surface: [0, 0, 4, 4]})[0] < grip);
assert.ok(Math.abs(hiss('storm', 30, {inside: true})[0]/hiss('storm', 30)[0] - .85) < 1e-9);
// Puddles and aquaplaning swish; a wheel dropping into water splashes once.
at('rain', {v: 30});
assert.equal(T[S().spray], 0);
at('rain', {v: 30, puddle: 1});
assert.ok(T[S().spray] > 0);
at('rain', {v: 0, puddle: 1});
assert.equal(T[S().spray], 0);
at('rain', {v: 30, aquaplane: .5});
assert.ok(T[S().spray] > 0, 'a tyre riding on water swishes');
shots.length = 0;
for (const puddle of [0, .2, .4, .6, .4, .2, .4, .1, .5]) at('rain', {v: 30, puddle});
assert.deepEqual(shots.map(s => s.name), ['splash', 'splash'], 'one splash per puddle entry');
assert.ok(shots.every(s => s.level > 0 && s.bus === 'place'));
shots.length = 0;
for (const puddle of [0, .5]) at('rain', {v: 2, puddle});
assert.equal(shots.length, 0, 'no splash at walking pace');
console.log('PASS wet hiss follows speed, slip, the road, puddles and splashes');

// Sea, wind and cicadas follow the weather; the surf fades away from the shore.
const place = name => { at(name, {v: 30}); return [T[world.voices.sea.level], T[world.voices.wind.level], T[S().wind], T[S().surf], T[world.voices.cicadas.level]]; };
const [seaC, windC, bedC, surfC, cicadaC] = place('clear');
assert.equal(bedC, 0); assert.equal(surfC, 0);
const [seaO, , bedO, , cicadaO] = place('overcast');
const [seaS, windS, bedS, surfS, cicadaS] = place('storm');
assert.ok(seaO > seaC && seaS > 1.5*seaC, `sea ${seaC} ${seaO} ${seaS}`);
assert.ok(windS > windC && bedS > bedO && bedO > 0 && surfS > 0);
assert.ok(T[world.voices.sea.rate] < 1, 'a heavier surf in a storm');
assert.ok(Math.abs(cicadaO - cicadaC/2) < 1e-12 && cicadaS === 0 && place('rain')[4] === 0, 'cicadas halve under cloud, stop in rain');
const surfAt = shore => { at('storm', {v: 0, shore}); return T[S().surf]; };
assert.ok(surfAt(20) > surfAt(80) && surfAt(80) > surfAt(200) && surfAt(400) === 0, 'surf falls with distance from the shore');
console.log('PASS sea, wind, surf and cicadas follow the weather');

// Thunder: once per strike, distance/343 s after it on the driving clock.
const real = sound.thunder.bind(sound);
{
  let n = 0;
  const random = () => (n = (n*9301 + 49297) % 233280)/233280;
  const storm = weather({random});
  storm.set('storm');
  const fired = [], strikes = [];
  sound.thunder = (distance, seed) => { fired.push({time: storm.state.time, distance}); real(distance, seed); };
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
  console.log(`PASS ${due.length} thunder rolls, each once, distance/343 s after its strike, none paused`);

  // A paused frame with a running clock holds it back; a suspended context
  // or more than half a second late drops it.
  const state = {name: 'storm', preset: PRESETS.storm, time: 0, strike: {time: 0, distance: 900, seed: .3}};
  let count = fired.length;
  for (state.time = 0; state.time < 2.8; state.time += .1) frame({state, paused: true});
  const clock = sound.clock;
  frame({state, paused: true});
  assert.equal(fired.length, count, 'due, but held while paused');
  assert.equal(sound.clock, clock, 'gusts and swell hold while paused');
  frame({state});
  assert.equal(fired.length, count + 1);
  count = fired.length;
  ctx.state = 'suspended';
  state.strike = {time: state.time, distance: 900, seed: .4};
  for (let k = 0; k < 40; k++) { state.time += .1; frame({state}); }
  ctx.state = 'running';
  frame({state});
  assert.equal(fired.length, count, 'not into a suspended context, nor late');
  assert.equal(sound.pending.length, 0);
  state.strike = {time: state.time, distance: 900, seed: .5};
  frame({state});
  state.time += 900/SOUND_SPEED + .6;
  frame({state});
  assert.equal(fired.length, count, 'more than half a second overdue');
  // Leaving Storm drops queued thunder.
  state.strike = {time: state.time, distance: 3000, seed: .7};
  frame({state});
  sky.set('rain');
  frame({state: sky.state});
  assert.equal(sound.pending.length, 0);
  sound.thunder = real;
}

// A roll's nodes: reset fades and stops each; ended nodes leave the graph.
{
  const before = created.length;
  sound.reset();
  real(900, .2);
  const roll = created.slice(before), rolls = roll.filter(n => n.kind === 'source');
  assert.equal(rolls.length, 3, 'rumble, band and crackle');
  for (const s of rolls) assert.ok(reaches(s, world.output));
  const fades = [...new Set(sound.active.values())];
  sound.reset();
  const now = motor.now;
  assert.equal(sound.active.size, 0);
  for (const f of fades) assert.ok(f.gain.events.some(([k, v, t, tau]) => k === 'target' && v === 0 && t === now && tau === .01), 'fade over 10 ms');
  for (const s of rolls) assert.ok(s.stopped.some(t => Math.abs(t - (now + .05)) < 1e-9), 'stop 50 ms later');
  for (const s of rolls) s.onended();
  assert.ok(roll.every(n => n.disconnected), 'every node of an ended roll disconnects');
  // Far strikes: no crackle; inside and outside identical (open-air).
  const count = n => { const b = created.length; real(n, .2); return created.slice(b).filter(x => x.kind === 'source').length; };
  assert.equal(count(5000), 2);
  sound.reset();
  const curve = inside => {
    sky.set('storm');
    const state = {...sky.state, time: 50, strike: {time: 50, distance: 1200, seed: .61}};
    frame({state, inside});
    const b = created.length;
    state.time += 1200/SOUND_SPEED;
    frame({state, inside});
    const g = created.slice(b).find(n => n.gain.events.some(e => e[0] === 'curve'));
    sound.reset();
    return g.gain.events.find(e => e[0] === 'curve')[1];
  };
  const outside = curve(false), inside = curve(true);
  assert.ok(Math.abs(20*Math.log10(Math.max(...inside)/Math.max(...outside))) <= 1, 'thunder within 1 dB inside and out');
  console.log('PASS reset fades and stops rolls, ended rolls disconnect, open-air thunder');
}

// Thunder rendered: falls with distance, crackles only when close, and
// keeps at least 40% of its energy above 150 Hz where speakers play it.
{
  const L = loops(), loud = {};
  for (const d of [900, 2500, 5000]) {
    const plan = thunderPlan(d, .37), x = renderThunder(plan, L);
    loud[d] = loudestSecond(x);
    const dry = renderThunder({...plan, crack: 0}, L), share = shareAbove(dry, 150);
    assert.ok(share >= .4, `${d} m: ${(100*share).toFixed(0)}% above 150 Hz`);
    assert.ok(loudestSecond(dry) > loudestSecond(renderThunder({...plan, crack: 0, band: 0}, L)) + .4, 'the 250 Hz band layer');
  }
  assert.ok(loud[900] > loud[2500] + 3 && loud[2500] > loud[5000] + 3, JSON.stringify(loud));
  assert.ok(loud[900] > -30 && loud[900] < -24, '900 m loudest second ' + loud[900].toFixed(1));
  assert.ok(thunderPlan(900, .3).crack > 5*thunderPlan(3500, .3).crack && thunderPlan(3500, .3).crack > 0);
  assert.equal(thunderPlan(5000, .3).crack, 0);
  console.log(`PASS thunder loudest second ${[900, 2500, 5000].map(d => loud[d].toFixed(1)).join(' / ')} dBFS at 0.9 / 2.5 / 5 km`);
  // The rumble bed keeps out of the subsonic range.
  assert.ok(shareAbove(L.rumble.channels[0], 50, L.rumble.rate) > .97, 'rumble high-passed');
  // Every loop joins without a step larger than its own.
  for (const [name, {channels}] of Object.entries(L)) for (const x of channels) {
    let step = 0;
    for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
    assert.ok(Math.abs(x[0] - x[x.length - 1]) <= step, name + ' loop seam');
    assert.ok(Math.abs(rms(x) - .125) < 1e-3, name + ' normalised');
  }
  console.log('PASS loops normalised and seamless');
}

// Back to Clear: silent at once, every source stopped after two seconds,
// restarted on the next wet frame with the same slots.
{
  const slots = motor.params.length, running = sound.sources.slice();
  at('clear', {v: 30, puddle: 1});
  for (const name of ['wash', 'splat', 'splatStorm', 'body', 'dash', 'glass', 'hiss', 'spray', 'wind', 'surf']) assert.equal(T[S()[name]], 0, name);
  assert.ok(sound.live);
  for (let i = 0; i < 150; i++) at('clear', {v: 30});
  assert.ok(!sound.live && sound.sources.length === 0);
  assert.ok(running.every(s => s.stopped.length && s.disconnected) && sound.bus.out.length === 0, 'Clear plays nothing');
  const count = sources();
  for (let i = 0; i < 60; i++) at('clear', {v: 30});
  assert.equal(sources(), count);
  at('rain', {v: 30});
  assert.ok(sound.live && sound.sources.length === 12 && sound.bus.out[0] === world.output);
  assert.equal(motor.params.length, slots, 'no new slots on a restart');
  // The real Motor adds two slots per engine loop and fifteen of its own.
  const engine = JSON.parse(fs.readFileSync(new URL('../Content/engine/manifest.json', import.meta.url))).loops.length;
  assert.ok(slots + 15 + 2*engine <= T.length, 'room in the slot arrays: ' + (slots + 15 + 2*engine));
  console.log('PASS stops after two quiet seconds, restarts on the same slots; slots ' + (slots + 15 + 2*engine) + '/' + T.length);
}

// The real Motor calls the weather after the world each frame, and resets it.
{
  const read = dir => JSON.parse(fs.readFileSync(new URL(dir, import.meta.url)));
  const engine = read('../Content/engine/manifest.json'), bank = read('../Content/world-sound/manifest.json');
  const files = Object.fromEntries([...engine.loops, ...bank.loops].map(l => [l.file, '']));
  globalThis.engineLoops = {sampleRate: engine.sampleRate, loops: engine.loops, files,
    world: Object.fromEntries(bank.loops.map(l => [l.name, l]))};
  const samples = new Float32Array(engine.sampleRate*9).map(() => .01*(Math.random() - .5));
  const full = {...ctx, destination: node('destination'),
    createWaveShaper: () => node('shaper'), createChannelMerger: () => node('merger'),
    createDelay: () => ({...node('delay'), delayTime: param()}), createOscillator: () => node('oscillator'),
    createDynamicsCompressor: () => ({...node('compressor'), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param()}),
    decodeAudioData: async () => ({numberOfChannels: 1, sampleRate: engine.sampleRate, length: samples.length, getChannelData: () => samples}),
  };
  const {Motor} = await import('../Tools/motor.js');
  const m = new Motor();
  assert.ok(m instanceof Motor, 'the recorded engine, not the synthesiser');
  m.ctx = full;
  m.build();
  await m.ready;
  assert.ok(m.weather instanceof WeatherSound && m.weather.output === m.world.output);
  const order = [], world = m.world.update.bind(m.world), wx = m.weather.update.bind(m.weather), reset = m.weather.reset.bind(m.weather);
  m.world.update = (...a) => { order.push('world'); world(...a); };
  m.weather.update = (...a) => { order.push('weather'); wx(...a); };
  m.weather.reset = () => { order.push('reset'); reset(); };
  const storm = weather({random: () => .5});
  storm.set('storm');
  for (let i = 0; i < 20; i++) {
    full.currentTime += 1/60;
    m.update(20, .4, 1/60, 0, false, {s: 10, speed: 20, environment: {paused: false, shoreDistance: 40, weather: storm.state}});
  }
  assert.deepEqual(order.slice(0, 4), ['world', 'weather', 'world', 'weather']);
  assert.ok(m.weather.live && m.target[m.weather.slots.wash] > 0, 'Motor drives the weather voices');
  m.reset();
  assert.equal(order.at(-1), 'reset');
  delete globalThis.engineLoops;
  console.log('PASS Motor runs the weather after the world each frame and resets it');
}
