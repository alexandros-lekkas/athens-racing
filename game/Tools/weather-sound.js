// Weather audio (lane 5): rain on the car, wet tyre hiss, Storm thunder and a
// sea, wind and cicadas that follow the weather (Tools/weather.js).
//
// Everything is synthesised from seeded noise: no recordings, no licences.
// The loops are generated a channel per frame once the weather first leaves
// Clear, so no frame stalls. After two seconds of silence (back in Clear)
// every source stops and the bus leaves the graph, so Clear plays nothing;
// the next wet or cloudy frame starts them again from the kept loops.
// Continuous voices use Motor's AudioParam slots, like WorldSound, and the
// bus feeds WorldSound's pause route, so volume, mute and pause all apply.
//
// The Z4 always runs with its roof down, so rain and thunder are open-air in
// both views. Rain is a wash all round with heavier splats; in the cockpit,
// ticks on the windscreen and taps on the dash and door tops (fewer at
// speed, as the airflow carries drops over), from the chase camera drops on
// the bodywork further off. Thunder follows each lightning strike by
// distance/343 s on the weather's driving clock, which stops while paused.

const unit = x => Math.max(0, Math.min(1, x));
const ramp = (x, a, b) => { const t = unit((x - a)/(b - a)); return t*t*(3 - 2*t); };
const empty = {};
const CLEAR = {rain: 0, wet: 0, sea: 0, cover: 0, thunder: 0};
// Every loop is normalised to the engine recordings' -18 dBFS RMS, so the
// level constants below read as gains against them.
const RMS = .125;
// Light reaches the driver at once; thunder at the speed of sound.
export const SOUND_SPEED = 343;
// Silent this long (context seconds), the sources stop.
const IDLE = 2;
// Second copies of the drop loops play at this rate, so the pair never
// lines up again within a drive.
const DETUNE = .937;

// Seeded so every load (and every test) hears the same loops.
export function seeded(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0)/4294967296;
  };
}

// An RBJ biquad over a whole array, in place. q is the plain quality factor.
export function biquad(x, type, hz, q, sampleRate) {
  const w = 2*Math.PI*hz/sampleRate, c = Math.cos(w), a = Math.sin(w)/(2*q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = b2 = (1 - c)/2; b1 = 1 - c; }
  else if (type === 'highpass') { b0 = b2 = (1 + c)/2; b1 = -(1 + c); }
  else { b0 = a; b1 = 0; b2 = -a; }
  const a0 = 1 + a, a1 = -2*c/a0, a2 = (1 - a)/a0;
  b0 /= a0; b1 /= a0; b2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0*v + b1*x1 + b2*x2 - a1*y1 - a2*y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

function normalise(x) {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i]*x[i];
  const k = sum ? RMS/Math.sqrt(sum/x.length) : 0;
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
}

// Generate n + fade samples, filters included, then fold the tail over the
// head so the loop point is continuous: out[n-1] runs on into stream[n],
// which out[0] is. Normalised after filtering.
function seamless(n, fade, fill) {
  const stream = new Float32Array(n + fade);
  fill(stream);
  for (let i = 0; i < fade; i++) {
    const a = i/fade;
    stream[i] = stream[i]*Math.sqrt(a) + stream[n + i]*Math.sqrt(1 - a);
  }
  return normalise(stream.subarray(0, n));
}

// Sparse impacts: a Poisson train of `rate` per second, amplitudes skewed
// towards small drops by `skew`.
function drops(x, rate, rnd, skew, sampleRate) {
  const mean = sampleRate/rate;
  for (let i = Math.floor(-Math.log(1 - rnd())*mean); i < x.length; i += 1 + Math.floor(-Math.log(1 - rnd())*mean))
    x[i] += (rnd() < .5 ? -1 : 1)*rnd()**skew;
}

// One panel or glass mode: a two-pole resonator rung by the drop train.
function resonate(input, out, hz, decay, gain, sampleRate) {
  const r = Math.exp(-1/(decay*sampleRate)), a1 = 2*r*Math.cos(2*Math.PI*hz/sampleRate), a2 = r*r;
  const g = gain*(1 - r);
  let y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const y = input[i] + a1*y1 - a2*y2;
    y2 = y1; y1 = y;
    out[i] += g*y;
  }
}

const tapped = (modes, rate, skew, direct) => (n, rnd, sampleRate) => seamless(n, 2048, x => {
  const hits = new Float32Array(x.length);
  drops(hits, rate, rnd, skew, sampleRate);
  for (const [hz, decay, gain] of modes) resonate(hits, x, hz*(.94 + .12*rnd()), decay, gain, sampleRate);
  for (let i = 0; i < x.length; i++) x[i] += direct*hits[i];
});

// The loops, one channel per call. Each returns a normalised Float32Array.
export const beds = {
  white: (n, rnd) => seamless(n, 2048, x => { for (let i = 0; i < x.length; i++) x[i] = 2*rnd() - 1; }),
  // Brownian noise with a slow leak, for the standing wind.
  brown: (n, rnd) => seamless(n, 2048, x => {
    let b = 0;
    for (let i = 0; i < x.length; i++) x[i] = b = .997*b + .06*(2*rnd() - 1);
  }),
  // Thunder's bed: 55-400 Hz, where speakers still play it.
  rumble: (n, rnd, sampleRate) => seamless(n, 2048, x => {
    for (let i = 0; i < x.length; i++) x[i] = 2*rnd() - 1;
    biquad(x, 'lowpass', 400, Math.SQRT1_2, sampleRate);
    biquad(x, 'highpass', 55, Math.SQRT1_2, sampleRate);
  }),
  // Rain falling all round: countless fine drops on the road over a softer
  // pink wash, 400 Hz (live, see washHz) to 7 kHz.
  wash: (n, rnd, sampleRate) => seamless(n, 2048, x => {
    const fine = new Float32Array(x.length);
    drops(fine, 2600, rnd, 3, sampleRate);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < x.length; i++) {
      const w = 2*rnd() - 1;
      b0 = .99765*b0 + .099046*w; b1 = .963*b1 + .2965164*w; b2 = .57*b2 + 1.0526913*w;
      x[i] = (b0 + b1 + b2 + .1848*w)*.18 + 1.4*fine[i];
    }
    biquad(x, 'lowpass', 7000, Math.SQRT1_2, sampleRate);
  }),
  // Heavier drops landing near by: 3-8 ms bursts, 1.5-3 kHz, 200 a second.
  splat: (n, rnd, sampleRate) => seamless(n, 1024, x => {
    const mean = sampleRate/200;
    for (let i = Math.floor(rnd()*mean); i < x.length; i += 1 + Math.floor(-Math.log(1 - rnd())*mean)) {
      const length = Math.round((.003 + .005*rnd())*sampleRate), a = rnd()**1.5;
      for (let j = 0; j < length && i + j < x.length; j++) x[i + j] += a*(2*rnd() - 1)*Math.exp(-4*j/length);
    }
    biquad(x, 'highpass', 1500, Math.SQRT1_2, sampleRate);
    biquad(x, 'lowpass', 3000, Math.SQRT1_2, sampleRate);
  }),
  // Drops on the painted panels around a listener outside.
  body: tapped([[1100, .006, 1], [1900, .005, .8], [3100, .004, .6], [4700, .003, .45]], 170, 2.4, .02),
  // Taps on the dash and the door tops beside the driver.
  dash: tapped([[520, .012, 1], [880, .009, .8]], 150, 2.4, .03),
  // Ticks on the windscreen: short, bright and many.
  glass: tapped([[2300, .004, 1], [3500, .003, .8], [5200, .002, .6]], 240, 3, .015),
};

// The loops: name, channels, seconds and the divisor of the context rate
// they are generated at (the source resamples; dark loops cost less).
// Lengths are mutually prime-ish so the layers never repeat together.
const LOOPS = [
  ['white', 1, 2.03, 1], ['brown', 1, 4.31, 4], ['rumble', 1, 6.07, 4], ['wash', 2, 3.37, 1],
  ['splat', 2, 5.29, 4], ['body', 1, 4.73, 2], ['dash', 1, 4.91, 4], ['glass', 1, 4.33, 2],
];

// Everything one roll of thunder needs, from the strike alone. Shared by the
// scheduler below and by Tests/weather-sound.mjs, which renders it.
export function thunderPlan(distance, seed) {
  const rnd = seeded(Math.floor(seed*1e9) + 1);
  const near = 1 - ramp(distance, 900, 3000);
  // About -27 dBFS over the loudest second at 900 m, -33 at 2.5 km, -38 at
  // 5 km, measured as the mono mix (Tests/weather-sound-levels.mjs).
  const level = .66*Math.min(1, (900/distance)**.75);
  const length = 4 + 5*ramp(distance, 800, 6000) + 2*rnd();
  const curve = new Float32Array(96), rolls = [];
  for (let k = 0, n = 3 + Math.floor(4*rnd()); k < n; k++)
    rolls.push([k ? .55*length*rnd() : .1*rnd(), .25 + .8*rnd(), k ? .35 + .65*rnd() : .7]);
  const attack = .01 + .5*(1 - near), tail = length/(3 + 2*near);
  let peak = 0;
  for (let i = 0; i < curve.length; i++) {
    const t = i/(curve.length - 1)*length;
    let y = .5*Math.exp(-t/tail);
    for (const [t0, width, a] of rolls) y += a*Math.exp(-(((t - t0)/width)**2))*Math.exp(-t/(1.6*tail));
    curve[i] = y*ramp(t, 0, attack)*(1 - ramp(t, .72*length, length));
    peak = Math.max(peak, curve[i]);
  }
  for (let i = 0; i < curve.length; i++) curve[i] *= level/peak;
  // The crackle: a tearing run of 20-40 sparks, slowing down, then an echo
  // off the hills. Close strikes tear loudly; up to 4 km a faint one.
  const crack = level*.7*(.15 + .85*near)*(1 - ramp(distance, 2500, 4200));
  const sparks = [];
  if (crack > 0) {
    const n = 20 + Math.floor(20*rnd()), span = .15 + .25*rnd(), echo = .07 + .08*rnd();
    for (let k = 0; k < n; k++) {
      const t = span*(k/n)**1.8, a = (.3 + .7*rnd())*Math.exp(-2*t/span);
      sparks.push([t, a, .001 + .003*rnd()], [t + echo, .4*a, .002 + .004*rnd()]);
    }
  }
  return {distance, level, length, curve, near, rate: .8 + .3*rnd(), offset: 6*rnd(), bandOffset: 6*rnd(),
    open: 500 + 2000*near, settle: 220 + 180*near, band: .6, pan: .8*(rnd() - .5), crack, sparks, seed: rnd()};
}

// The crackle's samples for one plan, band-passed 400 Hz-4 kHz, at unit RMS
// of the engine loops while it sounds.
export function crackle(plan, sampleRate) {
  const x = new Float32Array(Math.round(.75*sampleRate)), rnd = seeded(Math.floor(plan.seed*1e9) + 7);
  for (const [t, a, d] of plan.sparks) {
    const i0 = Math.round(t*sampleRate), n = Math.round(d*sampleRate);
    for (let j = 0; j < 4*n && i0 + j < x.length; j++) x[i0 + j] += a*(2*rnd() - 1)*Math.exp(-j/n);
  }
  biquad(x, 'highpass', 400, Math.SQRT1_2, sampleRate);
  biquad(x, 'lowpass', 4000, Math.SQRT1_2, sampleRate);
  let sum = 0, end = 0;
  for (let i = 0; i < x.length; i++) { sum += x[i]*x[i]; if (x[i]) end = i; }
  const k = sum ? RMS/Math.sqrt(sum/Math.max(1, end)) : 0;
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
}

export class WeatherSound {
  // `output` is WorldSound's pause route (Tools/world-sound.js).
  constructor(motor, output, world) {
    this.motor = motor;
    this.output = output;
    this.world = world;
    this.data = null;      // generated loop channels, kept once made
    this.jobs = null;      // channels still to generate
    this.built = false;    // nodes and slots exist
    this.live = false;     // sources are running and the bus is connected
    this.sources = [];
    this.pending = [];
    this.active = new Map();  // thunder source -> its fade gain
    this.seen = null;
    this.clock = 0;
    this.quiet = null;
    this.splashed = false;
  }

  // One loop channel per frame, then the nodes once all are made.
  generate() {
    const rate = this.motor.ctx.sampleRate;
    if (!this.jobs) {
      const rnd = seeded(5);
      this.data = {};
      this.jobs = LOOPS.flatMap(([name, channels, seconds, step]) => Array.from({length: channels}, (_, ch) => () => {
        const r = rate/step;
        (this.data[name] ??= {rate: r, channels: []}).channels[ch] = beds[name](Math.round(seconds*r), rnd, r);
      }));
    }
    this.jobs.shift()?.();
    if (!this.jobs.length) this.build();
  }

  // The fixed graph: gains, filters and panners with their slots. Sources
  // come and go (start, stop); these stay.
  build() {
    const m = this.motor, c = m.ctx;
    this.built = true;
    this.buffers = {};
    for (const [name, {rate, channels}] of Object.entries(this.data)) {
      const b = this.buffers[name] = c.createBuffer(channels.length, channels[0].length, rate);
      channels.forEach((x, ch) => b.getChannelData(ch).set(x));
    }
    const bus = this.bus = c.createGain();
    const S = this.slots = {};
    const gain = (name, tau, to = bus) => {
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(to);
      S[name] = m.slot(g.gain, tau);
      return g;
    };
    const filter = (type, hz, q, to, name, tau = .08) => {
      const f = c.createBiquadFilter();
      f.type = type; f.frequency.value = hz; f.Q.value = q;
      f.connect(to);
      if (name) S[name] = m.slot(f.frequency, tau);
      return f;
    };
    const spread = to => [-.45, .45].map(x => { const p = c.createStereoPanner(); p.pan.value = x; p.connect(to); return p; });
    // [buffer, destination, playback rate, start offset in seconds]
    const wash = filter('highpass', 400, -3, gain('wash', .25), 'washHz', .5);
    const splat = gain('splat', .25), storm = gain('splatStorm', .25);
    const [bodyL, bodyR] = spread(gain('body', .25)), [dashL, dashR] = spread(gain('dash', .25));
    const [glassL, glassR] = spread(gain('glass', .25));
    const hiss = filter('bandpass', 2000, .7, gain('hiss', .06), 'hissHz');
    const spray = filter('bandpass', 600, 1.1, gain('spray', .05), 'sprayHz');
    const wind = filter('bandpass', 420, .55, gain('wind', .3), 'windHz', .3);
    const pan = c.createStereoPanner();
    pan.connect(bus);
    S.surfPan = m.slot(pan.pan, .1);
    const surf = filter('lowpass', 700, .5, gain('surf', .35, pan));
    this.plan = [
      ['wash', wash], ['splat', splat], ['splat', storm, DETUNE, 2.6],
      ['body', bodyL], ['body', bodyR, DETUNE, 2.3], ['dash', dashL], ['dash', dashR, DETUNE, 2.4],
      ['glass', glassL], ['glass', glassR, DETUNE, 2.1],
      ['white', [hiss, spray]], ['brown', wind], ['white', surf, 1, .9],
    ];
  }

  start() {
    const m = this.motor, c = m.ctx, at = m.now ?? c.currentTime;
    this.live = true;
    this.quiet = null;
    this.bus.connect(this.output);
    this.sources = this.plan.map(([name, to, rate = 1, offset = 0]) => {
      const s = c.createBufferSource();
      s.buffer = this.buffers[name]; s.loop = true; s.playbackRate.value = rate;
      for (const node of [].concat(to)) s.connect(node);
      s.start(at, offset);
      return s;
    });
  }

  stop() {
    for (const s of this.sources) { try { s.stop(); } catch {} s.disconnect(); }
    this.sources = [];
    this.bus.disconnect();
    this.live = false;
  }

  // A restart: fade any roll in flight over 10 ms, then stop it.
  reset() {
    const at = this.motor.now ?? this.motor.ctx?.currentTime ?? 0;
    for (const [s, fade] of this.active) {
      fade.gain.setTargetAtTime(0, at, .01);
      try { s.stop(at + .05); } catch {}
    }
    this.active.clear();
    this.pending.length = 0;
  }

  // One roll of thunder from its plan: the rumble bed through a low-pass
  // that opens with the strike and settles, a 250 Hz band layer under the
  // same envelope, and the crackle for strikes within 4 km. Open-air, so
  // the same in the cockpit as outside.
  thunder(distance, seed) {
    const m = this.motor, c = m.ctx, at = m.now ?? c.currentTime, plan = thunderPlan(distance, seed);
    const side = c.createStereoPanner(), fade = c.createGain();
    side.pan.value = plan.pan;
    fade.connect(side); side.connect(this.bus);
    let sounding = 0;
    // offset null: a one-shot buffer played from its start.
    const voice = (buffer, offset, rate, chain, stop, shape) => {
      const s = c.createBufferSource(), g = c.createGain();
      s.buffer = buffer; s.loop = offset != null; s.playbackRate.value = rate;
      g.gain.value = 0;
      s.connect(chain[0]);
      for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
      chain[chain.length - 1].connect(g); g.connect(fade);
      shape(g.gain);
      this.active.set(s, fade);
      sounding++;
      s.onended = () => {
        this.active.delete(s);
        s.disconnect(); g.disconnect();
        for (const node of chain) node.disconnect();
        if (!--sounding) { fade.disconnect(); side.disconnect(); }
      };
      s.start(at, offset ?? 0);
      s.stop(at + stop);
    };
    const f = (type, hz, q) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = hz; n.Q.value = q; return n; };
    const roll = f('lowpass', plan.open, 0);
    roll.frequency.setValueAtTime(plan.open, at);
    roll.frequency.setTargetAtTime(plan.settle, at + .12, plan.length/4);
    const envelope = k => g => g.setValueCurveAtTime(k === 1 ? plan.curve : plan.curve.map(y => k*y), at, plan.length);
    voice(this.buffers.rumble, plan.offset, plan.rate, [roll], plan.length + .05, envelope(1));
    voice(this.buffers.rumble, plan.bandOffset, 1, [f('bandpass', 250, 1)], plan.length + .05, envelope(plan.band));
    if (plan.crack > 0) {
      const x = crackle(plan, c.sampleRate), b = c.createBuffer(1, x.length, c.sampleRate);
      b.getChannelData(0).set(x);
      voice(b, null, 1, [c.createGain()], x.length/c.sampleRate, g => g.setTargetAtTime(plan.crack, at, .001));
    }
  }

  update(inside, pose) {
    const p = pose || empty, env = p.environment || empty, state = env.weather, m = this.motor, T = m.target;
    const w = state?.preset || CLEAR, paused = !!env.paused;
    const sea = w.sea || 0, rain = w.rain || 0, v = m.v || 0, speed = unit(v/60);
    // Queue thunder for each new strike, on the driving clock.
    const strike = state?.strike, now = state?.time ?? 0;
    if (strike && strike !== this.seen) {
      this.seen = strike;
      if (w.thunder) this.pending.push({at: strike.time + strike.distance/SOUND_SPEED, distance: strike.distance, seed: strike.seed});
    }
    if (!w.thunder) this.pending.length = 0;
    if (!paused) this.clock += m.dt || 0;
    // Gusts on the driving clock: deeper and faster the rougher it is.
    const t = this.clock;
    const gust = unit(.5 + .26*Math.sin(.29*t + 1.3) + .17*Math.sin(.77*t + 4.1) + .12*Math.sin(1.93*t*(.6 + .6*sea)));
    const swell = .5 + .5*Math.sin(2*Math.PI*t/7.3);
    // The recorded sea and speed wind louder in rough weather; no cicadas
    // in the rain, fewer under cloud.
    const a = this.world?.voices;
    if (a?.sea) {
      T[a.sea.level] *= 1 + .7*sea*sea*(.8 + .4*swell);
      T[a.sea.rate] = 1 - .08*sea;
    }
    if (a?.wind) T[a.wind.level] *= 1 + .6*sea*gust;
    if (a?.cicadas) T[a.cicadas.level] *= rain ? 0 : w.cover ? .5 : 1;
    // A wheel dropping into standing water.
    const puddle = unit(p.puddle ?? 0), wet = unit(p.wet ?? w.wet ?? 0);
    const moving = p.submerged ? 0 : ramp(v, 0, 4);
    if (puddle > .3 && !this.splashed && moving > .5 && wet && !paused)
      this.world?.shot?.('splash', 'place', wet*(.1 + .45*speed), .85 + .3*speed, 0);
    this.splashed = puddle > .3 || (this.splashed && puddle > .15);

    const weather = !!(sea || rain || w.wet || w.cover || w.thunder);
    if (!this.built) {
      if (weather && m.ctx) this.generate();
      if (!this.built) return;
    }
    if (!this.live) {
      if (!weather) return;
      this.start();
    }
    const S = this.slots;
    // Thunder, once the context runs; nothing more than half a second late.
    if (!paused) for (let i = this.pending.length - 1; i >= 0; i--) {
      // A clock that ran backwards (a new weather state) drops the strike.
      const due = this.pending[i], late = now - due.at;
      if (late < 0 && late > -20) continue;
      this.pending.splice(i, 1);
      if (late >= 0 && late <= .5 && m.ctx.state === 'running') this.thunder(due.distance, due.seed);
    }
    // Rain on the open car. Rain fine, Storm heavier and gusting.
    const storm = ramp(rain, .6, 1);
    // Levels from Tests/weather-sound-levels.mjs: Storm rain outside stays
    // 3 dB under the idling engine; the windscreen shields a little.
    T[S.wash] = rain*(inside ? .08 : .1)*(1 + .5*storm*(gust - .5));
    T[S.washHz] = 900 - 500*rain;
    T[S.splat] = rain*(inside ? .04 : .05);
    T[S.splatStorm] = storm*(inside ? .04 : .05);
    T[S.body] = inside ? 0 : .032*rain;
    T[S.dash] = inside ? .12*rain*(1 - .6*ramp(v, 8, 30)) : 0;
    T[S.glass] = inside ? .13*rain*(.45 + .9*speed) : 0;
    // Wet tyres: speed, slip, the wheels on the road and how wet it is.
    let road = 0;
    for (let i = 0; i < 4; i++) if ((p.surface?.[i] ?? 0) <= 2) road++;
    const tread = moving*Math.sqrt(road/4)*(inside ? .85 : 1), slip = unit(p.slip ?? 0);
    // A few dB over the dry tread roar, always well under the engine.
    T[S.hiss] = wet*tread*(.033 + .5*speed**.9)*(1 + .8*slip);
    T[S.hissHz] = 1100 + 3200*speed + 800*slip;
    // pose().puddle is standing water under a wheel, pose().aquaplane the
    // grip it took (Tools/wet-grip.js): a tyre riding on water swishes too.
    T[S.spray] = unit(Math.max(puddle, p.aquaplane ?? 0))*wet*tread*(.15 + speed);
    T[S.sprayHz] = 420 + 900*speed;
    const air = (paused ? 0 : 1)/(1 + (v/13)**2)*(1 - .54*(m.load || 0));
    // Louder in the open cockpit, nearer the windscreen's turbulence.
    T[S.wind] = .5*sea**1.5*(.35 + .9*gust)*(inside ? 1.25 : 1);
    T[S.windHz] = 300 + 420*gust;
    const distance = Math.max(12, env.shoreDistance ?? Infinity);
    T[S.surf] = .7*sea*sea*air*Math.sqrt(12/distance)*(1 - ramp(distance, 140, 340))*(.6 + .4*swell);
    T[S.surfPan] = .6*(env.seaSide ?? 1);
    // Back in Clear: stop everything once it has faded and no roll sounds.
    let sum = 0;
    for (const k of ['wash', 'splat', 'splatStorm', 'body', 'dash', 'glass', 'hiss', 'spray', 'wind', 'surf']) sum += T[S[k]];
    if (sum > 0 || this.active.size) this.quiet = null;
    else if (this.quiet == null) this.quiet = m.now ?? 0;
    else if (this.live && (m.now ?? 0) - this.quiet > IDLE) this.stop();
  }
}
