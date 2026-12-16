// Everything audible that is not the car: the sea, the place, objects passing
// close, and the interface. Synthesised with Web Audio; nothing is loaded.
// The author could not listen to any of it. Levels and timbres are design
// choices set by measurement against Tools/motor.js; see Tools/sound.md.
//
//   const amb = ambience(() => motor.ctx);
//   amb.update(pose, dt, {cockpit, shoreDistance, town, daylight, paused,
//                         throttle, pines, rock, seaSide, offset});
//   amb.ui('count');  amb.setVolume(0.8);  amb.mute(true);
//
// pose needs {s, speed} (course metres, m/s). Every env field is optional.

import {uiSound, names as tiles} from './ui-sound.js';

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const ease = (x, a, b) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const approach = (x, y, dt, tau) => x + (y - x) * -Math.expm1(-dt / tau);
const fromDb = db => 10 ** (db / 20);
// Wind and road noise mask the world as speed rises: half level near `half` m/s.
const masked = (speed, half) => 1 / (1 + (speed / half) ** 2);

// mulberry32: the same seed gives the same sea, birds and insects.
function random(seed) {
  const next = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  next.state = () => seed;
  return next;
}

// Interface notes, all from D major (MIDI numbers).
const hz = n => 440 * 2 ** ((n - 69) / 12);
const D5 = 74, E5 = 76, Fs5 = 78, A5 = 81, D6 = 86, Fs6 = 90, A6 = 93, D7 = 98;

// Bus levels in linear gain, before the ambience fader. Set against the
// motor's idle and cruise levels in Tests/ambience.mjs.
export const levels = {sea: .25, cicadas: .055, crickets: .030, gulls: .030, town: .07, passing: .40, ui: .16};

// Kinds of roadside object and how each sounds going past.
const kinds = {
  post: {gain: 1, hz: 2100, both: false},
  sign: {gain: 1.25, hz: 1500, both: false},
  gate: {gain: 1.5, hz: 1200, both: true},
  wall: {gain: .8, hz: 1700, both: false},
};

// Stand-in until real positions are fed: lamp posts every 37 m on the sea
// side, a sign every 290 m on the left and a 55 m wall every 820 m.
// {s: course metres, u: metres right of the centreline, kind, length?}
export function standInObjects(length = 10988) {
  const list = [];
  for (let s = 20; s < length; s += 37) list.push({s, u: 7.2, kind: 'post'});
  for (let s = 150; s < length; s += 290) list.push({s, u: -6.4, kind: 'sign'});
  for (let s = 400; s < length; s += 820) list.push({s, u: -7.5, kind: 'wall', length: 55});
  return list.sort((a, b) => a.s - b.s);
}

// Per-station surroundings from Content/Course.json and Content/Town.json.
// at(s, offset) -> {shoreDistance, town, pines}. offset is metres right of
// the centreline (Drive.offset). The mapped trees are sparse, so pines keep a
// floor of 0.35 outside the town; nothing records sand or rock per station.
export function surroundings(course, town = {buildings: [], trees: []}) {
  const n = course.points.length, step = course.step || 2;
  const built = new Float32Array(n), green = new Float32Array(n);
  const spread = (field, i, weight, reach) => {
    for (let k = Math.max(0, i - reach); k <= Math.min(n - 1, i + reach); k++)
      field[k] += weight / (1 + ((k - i) * step / (reach * step / 3)) ** 2);
  };
  for (const [i, d] of town.buildings || []) spread(built, i, 1 / (1 + d / 60), 60);
  for (const [i] of town.trees || []) spread(green, i, 1, 40);
  return {
    at(s, offset = 0) {
      const i = clamp(Math.round(s / step), 0, n - 1);
      const urban = 1 - Math.exp(-built[i] / 5);
      return {
        shoreDistance: Math.max(0, (course.shore?.[i] ?? Infinity) - offset),
        town: urban,
        pines: clamp(.35 + (1 - Math.exp(-green[i] / 3))) * (1 - .7 * urban),
      };
    },
  };
}

// Pure PCM only. Keep the loop offsets, playback rates and waits in
// their original random draw order, including the first sea loop.
function makeBeds(rate, rand) {
  // Mono or stereo buffer from a sample function, normalised to an RMS of 0.3.
  function buffer(seconds, channels, fill) {
    const n = Math.round(seconds * rate), b = [];
    let power = 0;
    for (let ch = 0; ch < channels; ch++) {
      const x = new Float32Array(n);
      b.push(x);
      fill(x, rate, ch);
      for (let i = 0; i < n; i++) power += x[i] * x[i];
    }
    const k = .3 / Math.sqrt(power / (n * channels) || 1);
    for (const x of b) for (let i = 0; i < n; i++) x[i] *= k;
    return b;
  }
  // Shared noise. Stereo channels are independent for width.
  const white = buffer(4, 2, x => { for (let i = 0; i < x.length; i++) x[i] = rand() * 2 - 1; });
  const pink = buffer(6, 2, x => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < x.length; i++) {
      const w = rand() * 2 - 1;
      b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852;
      b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898;
      x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362; b6 = w * .115926;
    }
  });
  // Foam: sparse millisecond grains, the crackle of a drain on sand.
  const foam = buffer(3, 2, (x, rate) => {
    let t = 0;
    while (t < x.length) {
      const a = rand() ** 2 * (rand() < .5 ? -1 : 1), tau = (1 + 2 * rand()) * rate / 1000;
      for (let i = 0; i < 6 * tau && t + i < x.length; i++) x[t + i] += a * Math.exp(-i / tau) * (rand() * 2 - 1);
      t += Math.round(-Math.log(1 - rand()) * rate / 900) + 1;
    }
  });

  const seaOffset = rand();
  const cicadas = [
    {pulse: 230, echeme: 4.5, duty: .55, hz: 5200, q: 1.3, pan: -.7, steady: false},
    {pulse: 210, echeme: 5.5, duty: .5, hz: 6300, q: 1.5, pan: .55, steady: false},
    {pulse: 250, echeme: 0, duty: 1, hz: 4700, q: 1.2, pan: -.2, steady: true},
    {pulse: 190, echeme: 3.5, duty: .6, hz: 5800, q: 1.4, pan: .85, steady: false},
    {pulse: 270, echeme: 0, duty: 1, hz: 6900, q: 1.6, pan: .15, steady: true},
  ].map(v => {
    // Two seconds hold whole numbers of pulses and echemes, so the loop is seamless.
    const b = buffer(2, 1, (x, rate) => {
      for (let i = 0; i < x.length; i++) {
        const t = i / rate, p = (t * v.pulse) % 1, e = v.echeme ? (t * v.echeme) % 1 : 0;
        const gate = v.echeme ? (e < v.duty ? Math.sin(Math.PI * e / v.duty) ** .6 : 0) : .85 + .15 * Math.sin(2 * Math.PI * 1.5 * t);
        x[i] = (rand() * 2 - 1) * Math.exp(-p * 6) * gate;
      }
    });
    return {v, samples: b, rate: .985 + (1.015 - .985) * rand(), offset: rand(), wait: 2.5 * rand()};
  });
  const crickets = [
    {carrier: 4700, period: .42, pulses: 4, pulseMs: 16, gapMs: 14, pan: -.6},
    {carrier: 4450, period: .55, pulses: 3, pulseMs: 18, gapMs: 12, pan: .5},
    {carrier: 5000, period: .36, pulses: 3, pulseMs: 14, gapMs: 15, pan: .85},
    {carrier: 2800, period: 1, pulses: 35, pulseMs: 18, gapMs: 1000 / 35 - 18, pan: -.15, trill: true},
  ].map(v => {
    const b = buffer(v.period, 1, (x, rate) => {
      const every = (v.pulseMs + v.gapMs) / 1000, width = v.pulseMs / 1000;
      for (let k = 0; k < v.pulses; k++) {
        const from = Math.round(k * every * rate), n = Math.round(width * rate);
        for (let i = 0; i < n && from + i < x.length; i++) {
          const t = (from + i) / rate, u = i / n;
          x[from + i] = Math.sin(Math.PI * u) ** 2 * (Math.sin(2 * Math.PI * v.carrier * t) + .12 * Math.sin(4 * Math.PI * v.carrier * t));
        }
      }
    });
    return {v, samples: b, rate: .97 + (1.03 - .97) * rand(), offset: rand(), wait: 2 * rand()};
  });
  return {white, pink, foam, seaOffset, cicadas, crickets, seed: rand.state()};
}

// Only the comparison synth needs these beds. Prepare common device rates
// while the title loads. No AudioContext or nodes until the real gesture.
// An early input, unusual rate or blocked worker uses the same code inline.
function prepareBeds(seed) {
  if (!/(^|[#&,])synth\b/.test(globalThis.location?.hash || '') || !globalThis.Worker) return null;
  const ready = new Map();
  let worker;
  const source = `onmessage = ({data: seed}) => {
    for (const rate of [44100, 48000]) {
      const beds = (${makeBeds})(rate, (${random})(seed));
      const channels = [beds.white, beds.pink, beds.foam,
        ...beds.cicadas.map(v => v.samples), ...beds.crickets.map(v => v.samples)];
      postMessage({rate, beds}, channels.flat().map(x => x.buffer));
    }
    close();
  }`;
  const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
  try {
    worker = new Worker(url);
    worker.onmessage = ({data}) => ready.set(data.rate, data.beds);
    worker.postMessage(seed);
  } catch { worker?.terminate(); }
  finally { URL.revokeObjectURL(url); }
  return {
    take(rate) {
      if (worker) { worker.onmessage = null; worker.terminate(); worker = null; }
      const beds = ready.get(rate);
      ready.clear();
      return beds;
    }
  };
}

export function ambience(getContext, {seed = 20261212, solo = null, output = null, objects = standInObjects()} = {}) {
  let rand = random(seed);
  const prepared = prepareBeds(seed);
  const pick = (a, b) => a + (b - a) * rand();
  const on = name => !solo || solo.includes(name);
  let c = null, g = null, volume = 1, muted = false, list = objects;
  const st = {day: 1, throttle: 0, speed: 0, s: null, last: null, scheduled: -Infinity, cursor: 0, first: true};

  function context() {
    if (c) return c;
    const candidate = getContext?.();
    if (!candidate) return null;
    c = candidate;
    buildOutput();
    return c;
  }

  // ---- graph helpers ----
  const gain = (level, out) => { const n = c.createGain(); n.gain.value = level; if (out) n.connect(out); return n; };
  const filter = (type, f, q, out) => {
    const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q;
    if (out) n.connect(out); return n;
  };
  const panner = (value, out) => { const n = c.createStereoPanner(); n.pan.value = value; n.connect(out); return n; };
  const last = new Map();
  // Glide a parameter towards a target, skipping redundant automation.
  function glide(param, value, tau) {
    const prev = last.get(param);
    if (prev !== undefined && Math.abs(prev - value) <= 1e-5 * Math.max(1, Math.abs(value))) return;
    last.set(param, value);
    param.setTargetAtTime(value, c.currentTime, tau);
  }
  function loop(buf, out, when = c.currentTime, rate = 1, offset = rand()) {
    const src = c.createBufferSource();
    src.buffer = buf; src.loop = true; src.playbackRate.value = rate;
    src.connect(out);
    src.start(when, offset * buf.duration);
    return src;
  }
  // Disconnect shared nodes once every source feeding them has ended.
  function after(count, nodes) {
    let left = count;
    return () => { if (--left === 0) for (const n of nodes) n.disconnect(); };
  }
  // A one-shot noise source that cleans up after itself.
  function burst(buf, out, from, to, nodes = []) {
    const src = loop(buf, out, from);
    src.stop(to);
    src.onended = () => { src.disconnect(); for (const n of nodes) n.disconnect(); };
    return src;
  }
  // Envelope curve sampled from a shape function over [from, to].
  function curve(param, from, to, shape, points = 64) {
    const values = Float32Array.from({length: points}, (_, i) => shape(i / (points - 1)));
    param.setValueCurveAtTime(values, from, Math.max(.01, to - from));
  }

  function buildOutput() {
    // Transparent below 0.35 (−9 dBFS); never above 0.5 (−6 dBFS).
    const ceiling = c.createWaveShaper();
    ceiling.curve = Float32Array.from({length: 4097}, (_, i) => {
      const x = i / 2048 - 1, a = Math.abs(x);
      return a < .35 ? x : Math.sign(x) * (.35 + .15 * Math.tanh((a - .35) / .15));
    });
    ceiling.connect(output || c.destination);
    const sum = gain(1, ceiling);
    g = {bus: gain(0, sum), ui: gain(muted ? 0 : volume * levels.ui, sum)};
  }

  // Recorded driving audio has its own WorldSound. Only the synth calls
  // update(), so a menu tone never needs to generate the outdoor loops.
  function buildWorld() {
    const {bus, ui} = g;
    // Behind the windscreen: a little quieter and duller. A design guess.
    const cabin = filter('highshelf', 3000, .7, bus);
    const sr = c.sampleRate;

    const beds = prepared?.take(sr) || makeBeds(sr, rand);
    rand = random(beds.seed);
    function audio(channels) {
      const b = c.createBuffer(channels.length, channels[0].length, sr);
      channels.forEach((x, i) => b.copyToChannel(x, i));
      return b;
    }
    const white = audio(beds.white), pink = audio(beds.pink), foam = audio(beds.foam);

    // ---- sea ----
    const seaPan = panner(.6, cabin);
    const sea = gain(0, seaPan);
    // Distance takes the top off first.
    const seaAir = filter('lowpass', 8000, .5, sea);
    const waves = gain(1, seaAir);
    const bed = gain(.32, seaAir);
    loop(pink, filter('lowpass', 380, .6, filter('highpass', 50, .7, bed)), c.currentTime, 1, beds.seaOffset);

    // ---- cicadas: tymbal pulses gated into echemes, banded 4–8 kHz ----
    const chorus = gain(1, null), cicadas = gain(0, chorus);
    chorus.connect(cabin);
    const lfo = c.createOscillator(); lfo.frequency.value = .07; lfo.connect(gain(.25, chorus.gain)); lfo.start();
    const cicadaVoices = beds.cicadas.map(({v, samples, rate, offset, wait}) => {
      const b = audio(samples);
      const level = gain(0, panner(v.pan, cicadas));
      loop(b, filter('bandpass', v.hz, v.q, filter('highpass', 3200, .7, level)), c.currentTime, rate, offset);
      return {...v, level, next: c.currentTime + wait, singing: false};
    });

    // ---- crickets at dusk: field crickets chirp, a tree cricket trills ----
    const crickets = gain(0, cabin);
    const cricketVoices = beds.crickets.map(({v, samples, rate, offset, wait}) => {
      const b = audio(samples);
      const level = gain(0, panner(v.pan, crickets));
      loop(b, filter('highpass', 1500, .7, level), c.currentTime, rate, offset);
      return {...v, level, next: c.currentTime + wait};
    });

    // ---- gulls and the town ----
    const gulls = gain(0, cabin);
    const gullAir = filter('lowpass', 3400, .6, gulls);
    const townBus = gain(0, cabin);
    const babble = gain(.7, townBus);
    loop(pink, filter('bandpass', 650, .55, babble));
    loop(pink, filter('lowpass', 150, .7, gain(.9, townBus)));
    const scooters = gain(1, townBus);

    // ---- passing objects ----
    const passing = gain(levels.passing, cabin);

    g = {bus, ui, cabin, sea, seaAir, seaPan, waves, bed, white, pink, foam, cicadas, chorus, cicadaVoices,
      crickets, cricketVoices, gulls, gullAir, townBus, babble, scooters, passing,
      nextWave: c.currentTime + .05, nextBabble: c.currentTime, sr};
  }

  // ---- sea events ----
  function wave(t, size, rock, near) {
    const period = pick(3, 5);
    const rise = period * pick(.28, .38), crest = t + rise, end = t + period + 2.6;
    const pan = panner(pick(-.35, .35), g.waves);
    // Broken water running up the beach, then draining. On rock it rises and
    // falls against the face instead and is darker.
    const washGain = gain(0, pan), washTone = filter('lowpass', 600, .5, washGain), washLow = filter('highpass', 160, .6, washTone);
    // Water sloshing in a hollow face: a broad low-mid lift on rock.
    const slosh = filter('peaking', 380, .8, washLow);
    slosh.gain.value = 10 * rock;
    const swell = x => { const u = x * (end - t); return u < rise ? (u / rise) ** 2 * (3 - 2 * u / rise) * .9 + .1 * u / rise : Math.exp(-(u - rise) / (rock > .5 ? .7 : 1.15)); };
    curve(washGain.gain, t, end, x => size * (1 - .5 * rock) * swell(x) * (x < .98 ? 1 : 0));
    curve(washTone.frequency, t, end, x => 450 + (3600 - 2200 * rock) * swell(x) ** .7);
    burst(g.pink, slosh, t, end + .05, [slosh, washLow, washTone, washGain, pan]);
    if (rock < .95) {
      // Drain: crackling foam hiss as the sheet runs back down the sand.
      const fizzGain = gain(0, pan), fizz = filter('bandpass', 5200, .55, fizzGain);
      const f = x => { const u = x * (end - t) - rise; return u < 0 ? 0 : (1 - Math.exp(-u / .35)) * Math.exp(-u / 1.5); };
      curve(fizzGain.gain, t, end, x => .55 * size * (1 - rock) * f(x) * (x < .98 ? 1 : 0));
      burst(g.foam, fizz, t, end + .05, [fizz, fizzGain]);
    }
    if (rock > .05) {
      // Slap: a hollow mid-low knock as the crest hits the face.
      const slapGain = gain(0, pan), slap = filter('bandpass', pick(240, 330), 1.1, slapGain);
      const knock = filter('bandpass', pick(800, 1000), 1.4, slapGain);
      const at = crest - .02;
      slapGain.gain.setValueAtTime(0, at - .01);
      slapGain.gain.linearRampToValueAtTime(2.6 * size * rock, at + .008);
      slapGain.gain.setTargetAtTime(0, at + .008, .11);
      const src = burst(g.white, slap, at - .01, at + 1.1, [slap, knock, slapGain]);
      src.connect(knock);
      // Gurgle: bubbles rising out of the cracks as the water drains.
      const bubbles = Math.round(pick(6, 13) * rock);
      for (let k = 0; k < bubbles; k++) {
        const b = crest + .12 + pick(0, period * .6), f0 = pick(280, 950);
        const o = c.createOscillator(), e = gain(0, pan);
        o.frequency.setValueAtTime(f0, b);
        o.frequency.exponentialRampToValueAtTime(f0 * pick(1.4, 1.8), b + .06);
        e.gain.setValueAtTime(0, b);
        e.gain.linearRampToValueAtTime(pick(.04, .12) * size * rock, b + .004);
        e.gain.setTargetAtTime(0, b + .004, pick(.015, .03));
        o.connect(e); o.start(b); o.stop(b + .25);
        o.onended = () => { o.disconnect(); e.disconnect(); };
      }
    }
    return period;
  }

  // Yellow-legged gull long call: a run of falling "kyow" notes, far off.
  function gull(t) {
    const f0 = pick(820, 1080), notes = 2 + Math.floor(rand() * 4), pan = panner(clamp(st.seaSide * .6 + pick(-.4, .4), -1, 1), g.gullAir);
    const done = after(2 * notes, [pan]);
    let at = t;
    for (let j = 0; j < notes; j++) {
      const d = j ? pick(.2, .3) : pick(.38, .5), level = (j ? pick(.55, .85) : 1) * pick(.6, 1);
      for (const detune of [0, pick(18, 35)]) {
        const o = c.createOscillator(), e = gain(0, null), band = filter('bandpass', 1900, .9, e);
        e.connect(pan);
        o.type = 'sawtooth';
        curve(o.frequency, at, at + d, x => (f0 + detune) * (x < .3 ? .78 + .9 * x : 1.05 - .35 * (x - .3)), 16);
        curve(e.gain, at, at + d, x => level * (detune ? .45 : 1) * Math.min(1, x / .12) * Math.min(1, (1 - x) / .35) ** 1.5, 24);
        o.connect(band); o.start(at); o.stop(at + d + .02);
        o.onended = () => { o.disconnect(); band.disconnect(); e.disconnect(); done(); };
      }
      at += d + pick(.12, .2);
    }
  }

  // A distant scooter crossing the town, left to right or back.
  function scooter(t) {
    const d = pick(3.5, 6), dir = rand() < .5 ? -1 : 1, f = pick(85, 120);
    const o = c.createOscillator(), e = gain(0, null), lp = filter('lowpass', 650, .7, e), pan = c.createStereoPanner();
    e.connect(pan); pan.connect(g.scooters);
    o.type = 'sawtooth';
    curve(o.frequency, t, t + d, x => f * (1 + .35 * Math.sin(Math.PI * Math.min(1, x * 1.6)) - .1 * x), 24);
    curve(e.gain, t, t + d, x => .22 * Math.sin(Math.PI * x) ** 2, 32);
    pan.pan.setValueAtTime(-.8 * dir, t);
    pan.pan.linearRampToValueAtTime(.8 * dir, t + d);
    o.connect(lp); o.start(t); o.stop(t + d + .05);
    o.onended = () => { o.disconnect(); lp.disconnect(); e.disconnect(); pan.disconnect(); };
  }

  // Air pushed back off an object as it goes by at `at`.
  function whoosh(at, speed, lateral, kind, length = 0) {
    const k = kinds[kind] || kinds.post, d = Math.max(1.5, Math.abs(lateral));
    const lead = clamp((2 + d) / speed, .06, .35), tail = lead * 1.5 + length / speed;
    const now = c.currentTime + .005, from = Math.max(now, at - lead), peak = Math.max(at, from + .02), end = peak + tail + .1;
    const level = k.gain * clamp((speed - 8) / 22, 0, 1.6) ** 1.3 * (2.5 / Math.max(2, d));
    if (level < 1e-3) return;
    const side = k.both ? 0 : Math.sign(lateral) * clamp(.3 + .5 * 2.5 / d, 0, .9);
    const pan = panner(side, g.passing), e = gain(0, pan), band = filter('bandpass', k.hz, .9, e);
    const fHi = k.hz * (.8 + speed / 70), span = end - from, p = (peak - from) / span;
    const hold = length / speed / span;
    curve(e.gain, from, end, x => level * (x < p ? (x / p) ** 2.2 : x < p + hold ? 1 : Math.exp(-(x - p - hold) * span / (tail * .3 + .02))) * (x < .99 ? 1 : 0), 48);
    curve(band.frequency, from, end, x => fHi * (1 - .45 * ease(x, p - .1, Math.min(1, p + .15 + hold))), 32);
    burst(g.white, band, from, end + .02, [band, e, pan]);
  }

  // ---- interface ----
  function tone(n, at, dur, level, out = g.ui) {
    const f = hz(n), e = gain(0, out), partials = [[1, 1], [2.002, .22], [3, .06]];
    const done = after(partials.length, [e]);
    for (const [mult, a] of partials) {
      const o = c.createOscillator();
      o.frequency.value = f * mult;
      const part = gain(a, e);
      o.connect(part); o.start(at); o.stop(at + dur * 2.5 + .05);
      o.onended = () => { o.disconnect(); part.disconnect(); done(); };
    }
    e.gain.setValueAtTime(0, at);
    e.gain.linearRampToValueAtTime(level, at + .005);
    e.gain.setTargetAtTime(0, at + .005, dur / 4.5);
  }
  const sounds = {
    count: t => tone(D5, t, .16, .55),
    go: t => tone(D6, t, .55, .6),
    'split-ahead': t => { tone(A5, t, .22, .4); tone(D6, t + .09, .38, .45); },
    'split-behind': t => { tone(A5, t, .22, .4); tone(E5, t + .11, .38, .4); },
    finish: t => { [D5, Fs5, A5].forEach((n, i) => tone(n, t + i * .07, .9, .32)); tone(D6, t + .21, 1.4, .4); },
    best: t => { [A5, D6, Fs6, A6].forEach((n, i) => tone(n, t + i * .055, 1 + .1 * i, .26)); tone(D7, t + .22, 1.3, .2); tone(D7 + .08, t + .26, 1.1, .1); },
    move: t => tone(D7, t, .035, .14),
    select: t => { tone(A6, t, .06, .2); tone(D7, t + .055, .09, .2); },
    pause: t => { tone(D6, t, .12, .22); tone(A5, t + .08, .2, .22); },
    resume: t => { tone(A5, t, .12, .22); tone(D6, t + .08, .2, .22); },
  };

  function update(pose = {}, dt = 1 / 60, env = {}) {
    const speed = Math.abs(pose.speed || 0), s = pose.s;
    if (!(dt > 0) || !Number.isFinite(dt)) dt = 0;
    // Throttle for ducking: supplied, or guessed from acceleration.
    const accel = dt && st.last !== null ? (speed - st.last) / dt : 0;
    st.last = speed;
    const wanted = Number.isFinite(env.throttle) ? clamp(env.throttle) : clamp(accel / 4);
    st.throttle = approach(st.throttle, wanted, dt, .25);
    const daylight = typeof env.daylight === 'boolean' ? +env.daylight : clamp(env.daylight ?? 1);
    st.day = st.first ? daylight : approach(st.day, daylight, dt, 1.2);
    st.speed = speed;
    st.seaSide = clamp(env.seaSide ?? 1, -1, 1);
    if (!context()) { st.s = s; return; }
    if (!g.cabin) buildWorld();
    const now = c.currentTime, paused = !!env.paused, day = st.day, dusk = 1 - day;
    const town = clamp(env.town ?? 0), shore = env.shoreDistance ?? Infinity;
    const pines = clamp(env.pines ?? .6 * (1 - town)), rock = clamp(env.rock ?? 0);

    // Bus: fader, mute, pause, and a 4 dB duck at full throttle.
    const target = paused || muted ? 0 : volume * fromDb(-4 * st.throttle);
    glide(g.bus.gain, target, st.first ? .25 : paused ? .12 : .08);
    glide(g.ui.gain, muted ? 0 : volume * levels.ui, .02);
    glide(g.cabin.gain, env.cockpit ? -5 : 0, .1);
    const cabinLevel = env.cockpit ? fromDb(-1.5) : 1;

    // Sea: 1/r from 12 m, gone by 150 m; brighter close in; on the sea side.
    const near = (12 / Math.max(12, shore)) * (1 - ease(shore, 80, 150));
    const sea = on('sea') ? levels.sea * near * masked(speed, 12) * (1 - .38 * dusk) * cabinLevel : 0;
    glide(g.sea.gain, sea, .3);
    glide(g.seaAir.frequency, 1000 + 9000 * (12 / Math.max(12, shore)) ** .9, .3);
    glide(g.seaPan.pan, st.seaSide * (.35 + .35 * near), .3);
    if (g.nextWave < now - 1) g.nextWave = now;
    while (g.nextWave < now + .15) {
      const at = Math.max(g.nextWave, now + .01);
      // Every seventh wave or so is a bigger one.
      const size = rand() < .15 ? pick(.9, 1) : pick(.5, .8);
      g.nextWave = at + (sea > 1e-4 && !paused ? wave(at, size, rock, near) : pick(3, 5));
    }

    // Place.
    const placeFade = masked(speed, 9) * cabinLevel;
    glide(g.cicadas.gain, on('cicadas') ? levels.cicadas * pines * day * (1 - .8 * town) * placeFade : 0, .8);
    glide(g.crickets.gain, on('crickets') ? levels.crickets * dusk * (1 - .5 * town) * placeFade : 0, .8);
    const beach = 1 - ease(shore, 60, 160);
    const gulls = on('gulls') ? levels.gulls * day * beach * placeFade : 0;
    glide(g.gulls.gain, gulls, .5);
    glide(g.townBus.gain, on('town') ? levels.town * town * (1 - .15 * dusk) * placeFade : 0, .8);
    if (!paused) {
      for (const v of g.cicadaVoices) {
        if (now < v.next) continue;
        v.singing = !v.singing || v.steady && rand() < .7;
        v.level.gain.setTargetAtTime(v.singing ? pick(.5, 1) : 0, now, v.singing ? pick(.8, 2.5) : pick(.6, 1.5));
        v.next = now + (v.singing ? (v.steady ? pick(15, 35) : pick(6, 18)) : pick(1, 6));
      }
      for (const v of g.cricketVoices) {
        if (now < v.next) continue;
        // Tree crickets trill in phrases; field crickets wander in level.
        const level = v.trill && rand() < .35 ? 0 : pick(.45, 1);
        v.level.gain.setTargetAtTime(level, now, v.trill ? .3 : 1.5);
        v.next = now + (v.trill ? pick(1.5, 4) : pick(3, 8));
      }
      if (now >= g.nextBabble) {
        g.babble.gain.setTargetAtTime(pick(.45, 1), now, .12);
        g.nextBabble = now + pick(.18, .45);
      }
      const chance = mean => dt > 0 && rand() < -Math.expm1(-dt / mean);
      if (gulls > 1e-4 && chance(8)) gull(now + .02);
      if (on('town') && town > .4 && day > .3 && chance(16)) scooter(now + .02);
    }

    // Passing objects, scheduled up to 0.4 s ahead of the car.
    if (s !== undefined && on('passing')) {
      const jumped = st.s === null || Math.abs(s - st.s) > Math.max(20, speed * dt * 3 + 5);
      if (jumped || speed < 6 || paused || pose.speed < 0) {
        st.scheduled = s;
      } else {
        const horizon = s + speed * .4;
        let lo = 0, hi = list.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].s <= st.scheduled) lo = mid + 1; else hi = mid; }
        for (let i = lo; i < list.length && list[i].s <= horizon; i++) {
          const o = list[i];
          if (o.s > s - 1) whoosh(now + Math.max(0, o.s - s) / speed, speed, (o.u ?? 5) - (env.offset ?? 0), o.kind, o.length || 0);
        }
        st.scheduled = Math.max(st.scheduled, horizon);
      }
    }
    st.s = s;
    st.first = false;
  }

  // ui-sound.js hook: its sounds replace the tones above for move and select.
  let menu = null;

  return {
    update,
    ui(name) {
      // ---- ui-sound.js hook: tile menu sounds (move, select, back, toggle,
      // tab) on the same UI bus, so Volume and Sound apply. ----
      if (tiles.has(name)) { if (on('ui') && context()) (menu ||= uiSound(c, g.ui)).play(name); return; }
      if (!sounds[name] || !on('ui') || !context()) return;
      sounds[name](c.currentTime + .01);
    },
    setVolume(value) {
      volume = clamp(Number(value) || 0);
      if (g) {
        glide(g.ui.gain, muted ? 0 : volume * levels.ui, .02);
        if (volume === 0 || muted) glide(g.bus.gain, 0, .05);
      }
    },
    mute(value) {
      muted = !!value;
      if (g) { glide(g.ui.gain, muted ? 0 : volume * levels.ui, .02); if (muted) glide(g.bus.gain, 0, .05); }
    },
    // Replace the stand-in with real roadside positions.
    objects(next) { list = [...next].sort((a, b) => a.s - b.s); },
    get context() { return c; },
  };
}
