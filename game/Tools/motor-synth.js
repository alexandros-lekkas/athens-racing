// The round-3 synthesiser of the Z4 M40i: B58 straight-six, ZF 8HP gearbox,
// sports exhaust, turbo, tyres, road and wind, all synthesised. Kept for
// comparison and as the fallback when no recorded loops are embedded; the
// game's sound is Tools/motor.js. The owner called this engine "a vacuum
// cleaner" (13 December). Its gearbox, turbo state and parameter plumbing are
// shared with the loop player, which extends this class.
// ZF 8HP51 ratios, 3.154 final drive and the rear tyre's 2.055 m rolling
// circumference (docs/z4-data.md, BMW technical data).
export const gears = [5.25, 3.36, 2.172, 1.72, 1.316, 1, .822, .64];
export const rpmPerMps = 60 * 3.154 / 2.055;
export const IDLE = 700, LIMIT = 7000;
export const clamp = (x, hi = 1) => Math.max(0, Math.min(hi, x));
// Full-load torque shape of the EU 250 kW car, relative to its 529 Nm peak:
// BMW's 500 Nm from 1,600 rpm in the steady state, then the BR-Performance
// dyno's flat 525–529 Nm from 2,500 to 4,000 falling to 392 Nm at 6,250
// (docs/z4-data.md). Every 500 rpm from 0; above 6,250 extrapolated.
const TORQUE = Float64Array.of(.4, .45, .6, .82, .945, .99, 1, 1, 1, .957, .894, .839, .767, .72, .66);
export function torqueShape(rpm) {
  const x = Math.max(0, Math.min(13.999, rpm / 500)), i = Math.floor(x);
  return TORQUE[i] + (TORQUE[i + 1] - TORQUE[i]) * (x - i);
}
export const approach = (x, y, dt, tau) => x + (y - x) * -Math.expm1(-dt / tau);
export const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };

// Harmonic tables on a 720-degree cycle: index k is crank order k / 2, so the
// straight-six firing order 3 is index 6 and the half orders are odd indices.
function table(orders) {
  const top = Math.max(...orders.map(([o]) => Math.round(2 * o)));
  const re = new Float32Array(top + 1), im = new Float32Array(top + 1);
  for (const [o, a] of orders) {
    const k = Math.round(2 * o);
    re[k] = a * Math.cos(k * k * .071);
    im[k] = a * Math.sin(k * k * .071);
  }
  return [re, im];
}
const series = (from, to, step, level) => {
  const out = [];
  for (let o = from; o <= to; o += step) out.push([o, level(o)]);
  return out;
};
// Loaded exhaust: order 3 leads, 6 and 9 strong, a long even-order tail
// (multiples of 3), the half orders and orders 1 and 2 faint.
const LOADED = [[1, .02], [1.5, .045], [2, .025], [3, 1], [4.5, .06], [6, .5], [7.5, .035], [9, .33], [10.5, .025],
  ...series(12, 60, 3, o => .16 * Math.pow(12 / o, 1.5))];
// Light load and overrun: hollow and bassy, order 3 with a little 1.5 and 4.5.
const LIGHT = [[1, .02], [1.5, .13], [2, .02], [3, 1], [4.5, .2], [6, .42], [7.5, .05], [9, .2], [10.5, .03], [12, .12],
  [15, .1], [18, .07], [21, .05], ...series(24, 60, 3, o => .04 * Math.pow(24 / o, 1.2))];
// Induction behind an airbox and the compressor: low firing orders, with a
// faint 4.5 from the two three-cylinder scrolls.
const INTAKE = [[3, .7], [4.5, .1], [6, .36], [9, .24], [12, .2], [15, .13], [18, .1], [21, .06], [24, .05],
  [27, .04], [30, .03]];
// Firing pulse trains used as amplitude envelopes for noise.
const PULSE = [[3, 1], [6, .85], [9, .65], [12, .45], [15, .28], [18, .15]];
const TICK = series(3, 45, 3, o => 1 - o / 50);

// Sparse stereo exhaust pops. Each is a short noise crack plus a low thump,
// placed between the two tailpipes, mostly quiet with a few loud ones.
export function pops(c, seconds, meanGap, minGap) {
  const rate = c.sampleRate, n = Math.round(seconds * rate);
  const buffer = c.createBuffer(2, n, rate);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const tail = Math.round(.025 * rate);
  let top = 0;
  for (let t = Math.round(.01 * rate); t < n - tail - 1;
    t += Math.round((minGap - (meanGap - minGap) * Math.log(1 - Math.random() * .98)) * rate)) {
    const level = .15 + .85 * Math.random() ** 2, side = Math.random() * Math.PI / 2;
    const crack = (.7 + 3.5 * Math.random()) * 1e-3 * rate, thump = (4 + 6 * Math.random()) * 1e-3 * rate;
    const hz = 2 * Math.PI * (55 + 130 * Math.random()) / rate, body = .35 + .5 * Math.random();
    const echo = Math.random() < .35 ? Math.round((2.5 + 6 * Math.random()) * 1e-3 * rate) : 0;
    for (let i = 0; i < tail; i++) {
      const fade = Math.min(1, (tail - i) / (.004 * rate));
      let x = (Math.random() * 2 - 1) * Math.exp(-i / crack) + body * Math.sin(hz * i) * Math.exp(-i / thump);
      if (echo && i >= echo) x += .45 * (Math.random() * 2 - 1) * Math.exp(-(i - echo) / crack);
      x *= level * fade * Math.min(1, i / 8);
      left[t + i] += x * Math.cos(side);
      right[t + i] += x * Math.sin(side);
      top = Math.max(top, Math.abs(left[t + i]), Math.abs(right[t + i]));
    }
  }
  // One-pole low-pass near 5 kHz and high-pass near 90 Hz, then normalise.
  const a = Math.exp(-2 * Math.PI * 5000 / rate), b = Math.exp(-2 * Math.PI * 90 / rate);
  top = 0;
  for (const data of [left, right]) {
    let low = 0, slow = 0;
    for (let i = 0; i < n; i++) {
      low = data[i] + a * (low - data[i]);
      slow = low + b * (slow - low);
      data[i] = low - slow;
      top = Math.max(top, Math.abs(data[i]));
    }
  }
  for (const data of [left, right]) for (let i = 0; i < n; i++) data[i] /= top || 1;
  return buffer;
}

// Drive modes: 0 Comfort (flap closed, no overrun burble or pops, early
// upshifts), 1 Sport (the default: flap opens with load, burble and a few pops
// on a lift, a burp on full-throttle upshifts), 2 Sport+ (flap open, more of each).
const MODES = ['comfort', 'sport', 'sport+'];
export function modeIndex(x) {
  if (typeof x === 'number') return x >= 1.5 ? 2 : x >= .5 ? 1 : 0;
  if (typeof x !== 'string' || !x.length) return -1;
  if (x.indexOf('+') >= 0 || x.indexOf('lus') >= 0 || x.indexOf('LUS') >= 0) return 2;
  const c = x.charCodeAt(0);
  return c === 99 || c === 67 ? 0 : c === 115 || c === 83 ? 1 : -1;
}
// Per mode: upshift base and span, throttle exponent, downshift base and
// span, shift-time factor, burp (upshift bark), overrun burble, pops.
export const SCHEDULE = [
  [1900, 4500, 1.8, 1050, 1700, 1.2, 0, 0, 0],
  [2300, 4400, 1.4, 1150, 1890, 1, .75, 1, .7],
  [2700, 4100, 1.1, 1500, 2000, .8, 1, 1.8, 1.05],
];

export class SynthMotor {
  constructor() {
    this.gear = 0;
    this.rpm = IDLE;
    this.load = this.shift = this.coastHold = this.time = 0;
    this.muted = false;
    this.paused = false;
    this.volume = 1;
    this.coldStart = false;
    this.ignition = 0;
    // Set true to rev freely at a standstill (neutral or park).
    this.neutral = false;
    this.mode = 1;
    this.span = 1; this.from = 0; this.cut = 0; this.blip = 0; this.kick = false;
    this.slow = this.boost = this.spin = this.dump = this.heat = this.crackle = this.over = this.bark = this.limit = this.power = 0;
    this.flap = 0; this.lifted = true; this.dumped = true; this.fill = 1; this.torque = 0;
    this.distance = 0; this.pan = 0;
    this.v = this.gas = this.dt = this.shaft = this.slip = this.age = this.flare = .5;
    this.wait = 0; this.pending = 0;
    // AudioParam targets live in preallocated arrays, flushed once per update:
    // passing doubles to a call V8 does not inline would box each one.
    this.params = []; this.target = new Float64Array(192); this.last = new Float64Array(192); this.tau = new Float64Array(192);
  }

  start() {
    if (!this.ctx) {
      const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Context) return;
      this.ctx = new Context();
      this.build();
    }
    if (this.ctx.state !== 'running') return this.ctx.resume();
  }

  masterLevel() { return this.muted || this.paused ? 0 : .78 * this.volume; }

  // Back to a warm idle in first gear with no shift, boost or crackle pending.
  reset() {
    this.gear = this.from = this.shift = this.load = this.coastHold = this.wait = 0;
    this.slow = this.boost = this.spin = this.dump = this.heat = this.crackle = this.over = this.bark = this.limit = this.power = 0;
    this.lifted = this.dumped = true;
    this.rpm = IDLE;
    this.coldStart = false;
  }

  mute(value) {
    this.muted = !!value;
    if (this.ctx) this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, .015);
  }

  // Master level, 0 to 1, as the settings menu sets it. Mute is separate.
  setVolume(value) {
    this.volume = clamp(Number(value) || 0);
    if (this.ctx) this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, .02);
  }

  // Drive mode: 'comfort', 'sport' or 'sport+' (or 0, 1, 2). A pose passed to
  // update() with a driveMode field overrides it every frame.
  setMode(value) { const m = modeIndex(value); if (m >= 0) this.mode = m; }
  get driveMode() { return MODES[this.mode]; }

  // Where the listener is, for a camera that is not riding with the car:
  // metres from the car and stereo side (−1 left to 1 right). Distance 0 is
  // the attached chase or cockpit camera. A moving distance gives Doppler.
  listen(distance = 0, pan = 0) {
    this.distance = Math.max(0, Math.min(300, Number(distance) || 0));
    this.pan = Math.max(-1, Math.min(1, Number(pan) || 0));
  }

  // Register an AudioParam: returns its slot in the target arrays.
  slot(param, tau = .025) {
    const i = this.params.length;
    this.params.push(param);
    this.target[i] = this.last[i] = NaN;
    this.tau[i] = tau;
    return i;
  }

  // Send every changed target. Unchanged ones queue no automation.
  flush() {
    const T = this.target, L = this.last, P = this.params, tau = this.tau, now = this.now;
    for (let i = 0; i < P.length; i++) {
      const x = T[i];
      if (x !== L[i] && x === x) { L[i] = x; P[i].setTargetAtTime(x, now, tau[i]); }
    }
  }

  build() {
    const c = this.ctx, slot = (p, tau) => this.slot(p, tau);
    // Animation can run before the first gesture unlocks Web Audio.
    this.coldStart = true;
    this.ignition = this.time;
    function gain(level, out) {
      const g = c.createGain();
      g.gain.value = level;
      if (out) g.connect(out);
      return g;
    }
    function filter(type, hz, q, out) {
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      if (out) f.connect(out);
      return f;
    }
    // Reserve headroom even when a shift, lock and camera change coincide.
    const ceiling = c.createWaveShaper();
    ceiling.curve = Float32Array.from({length:4097}, (_, i) => {
      const x = i / 2048 - 1;
      return Math.abs(x) < .7 ? x : Math.sign(x) * (.7 + .18 * Math.tanh((Math.abs(x) - .7) / .18));
    });
    ceiling.connect(c.destination);
    const master = this.master = gain(0, ceiling);
    // Distance from a detached camera: delay (Doppler), level, air absorption,
    // side. Built now, wired in only once listen() first moves the camera away.
    const side = this.away = c.createStereoPanner();
    this.side = slot(side.pan, .05);
    const air = filter('lowpass', 20000, .5, side);
    this.air = slot(air.frequency, .05);
    const far = gain(1, air);
    this.far = slot(far.gain, .05);
    const delay = this.delayNode = c.createDelay(1);
    delay.delayTime.value = 0;
    delay.connect(far);
    this.delay = slot(delay.delayTime, .05);
    const mix = this.mix = filter('highpass', 32, .72, master);
    this.detached = false;
    const exhaust = gain(1, mix), intake = gain(1, mix), tyres = gain(1, mix), popBus = gain(1, mix), turbo = gain(.28, mix); // turbo bus cut 11 dB: the owner heard a vacuum cleaner (13 Dec)
    this.buses = {exhaust, intake, turbo, crackle:popBus, tyres, wind:gain(1, mix)};

    // Engine oscillators share one frequency (rpm / 120) and one pitch jitter.
    const engine = [];
    const pitch = gain(1);
    function voice(orders, out, normalise = true) {
      const [re, im] = table(orders);
      const osc = c.createOscillator();
      osc.setPeriodicWave(c.createPeriodicWave(re, im, {disableNormalization: !normalise}));
      osc.frequency.value = IDLE / 120;
      if (out) osc.connect(out);
      return osc;
    }
    function engineVoice(orders, out) {
      const osc = voice(orders, out);
      pitch.connect(osc.detune);
      engine.push(osc);
      return osc;
    }

    // Exhaust: loaded and light voices crossfade into a manifold low-pass
    // that opens with load and rpm, the flap, then the perspective chain.
    const pan = c.createStereoPanner();
    pan.connect(exhaust);
    this.exhaustPan = slot(pan.pan);
    // Two tailpipes: the right channel hears the farther one a little later.
    const merge = c.createChannelMerger(2), tip = c.createDelay(.01);
    tip.delayTime.value = .00018;
    merge.connect(pan);
    const top = filter('lowpass', 9000, .6);
    top.connect(merge, 0, 0); top.connect(tip); tip.connect(merge, 0, 1);
    this.exhaustTop = slot(top.frequency);
    // The flap: open, straight through; closed, through the rear silencer.
    const open = gain(0, top), shut = gain(1, filter('lowpass', 1600, .6, top));
    this.flapOpen = slot(open.gain, .2); this.flapShut = slot(shut.gain, .2);
    const bass = filter('lowshelf', 150, 0);
    bass.connect(open); bass.connect(shut);
    this.exhaustBass = slot(bass.gain);
    const manifold = filter('lowpass', 500, 1, bass);
    this.manifold = slot(manifold.frequency); this.manifoldQ = slot(manifold.Q);
    const body = gain(1, manifold);
    this.body = slot(body.gain);
    const loaded = gain(0, body), light = gain(0, body);
    this.loaded = slot(loaded.gain); this.light = slot(light.gain);
    engineVoice(LOADED, loaded);
    engineVoice(LIGHT, light);

    // Intake and engine bay: induction harmonics, roar, injectors, fan.
    const inPan = c.createStereoPanner();
    inPan.connect(intake);
    this.intakePan = slot(inPan.pan);
    const inTop = filter('lowpass', 6000, .6, inPan);
    this.intakeTop = slot(inTop.frequency);
    const bay = gain(1, inTop);
    this.bay = slot(bay.gain);
    const plenum = filter('lowpass', 1500, .7, bay);
    this.plenum = slot(plenum.frequency);
    const induction = gain(0, plenum);
    this.induction = slot(induction.gain);
    engineVoice(INTAKE, induction);

    // Stereo noise times random signs, as before (lengths 4n and 2n+1).
    const n = Math.round(c.sampleRate * .45);
    const noise = c.createBufferSource();
    const buf = c.createBuffer(2, 4*n, c.sampleRate);
    for (let channel = 0; channel < 2; ++channel) {
      const samples = buf.getChannelData(channel);
      for (let i = 0; i < samples.length; ++i) samples[i] = Math.random() * 2 - 1;
    }
    noise.buffer = buf;
    const signs = c.createBufferSource();
    const pattern = c.createBuffer(1, 2*n+1, c.sampleRate);
    const polarity = pattern.getChannelData(0);
    for (let i = 0; i < polarity.length; ++i) polarity[i] = Math.random() < .5 ? -1 : 1;
    signs.buffer = pattern;
    noise.loop = signs.loop = true;
    const source = c.createGain();
    source.gain.value = 0;
    noise.connect(source);
    signs.connect(source.gain);

    // Cycle-to-cycle combustion jitter (cents), strongest at idle.
    const jitter = gain(0, pitch);
    this.jitter = slot(jitter.gain);
    source.connect(filter('lowpass', 14, .68, jitter));
    // Firing-synchronous noise: exhaust rasp under load, the overrun burble
    // and the injector tick.
    const pulse = voice(PULSE);
    const tickPulse = voice(TICK);
    pitch.connect(pulse.detune); pitch.connect(tickPulse.detune);
    engine.push(pulse, tickPulse);
    // After the manifold, so the idle burble keeps its edge on a closed throttle.
    const rasp = gain(0, bass);
    const raspDepth = gain(0, rasp.gain);
    this.rasp = slot(raspDepth.gain);
    pulse.connect(raspDepth);
    // Fixed band centres: automating a biquad costs a coefficient update per sample.
    source.connect(filter('bandpass', 1500, .5, rasp));
    // Overrun burble and the upshift burp: low firing-synchronous gurgle with
    // a slow random swell, so it never repeats like a machine.
    const wobble = gain(1, filter('highpass', 70, .6, bass));
    source.connect(filter('lowpass', 7, .5, gain(28, wobble.gain)));
    const gurgle = gain(0, filter('lowpass', 380, .6, filter('lowpass', 520, .6, wobble)));
    const gurgleDepth = gain(0, gurgle.gain);
    this.burble = slot(gurgleDepth.gain, .015);
    pulse.connect(gurgleDepth);
    source.connect(filter('bandpass', 200, .9, gurgle));
    // Injector tick bypasses the intake low-pass: it is mechanical, not air.
    const tick = gain(0, inPan);
    const tickDepth = gain(0, tick.gain);
    this.tick = slot(tickDepth.gain);
    tickPulse.connect(tickDepth);
    source.connect(filter('highpass', 4200, .7, tick));
    const fan = gain(0, bay);
    this.fan = slot(fan.gain);
    source.connect(filter('bandpass', 420, .6, fan));
    // Induction roar: one airbox, so mono.
    const roar = gain(0, bay);
    roar.channelCount = 1; roar.channelCountMode = 'explicit';
    this.roar = slot(roar.gain);
    source.connect(filter('bandpass', 700, .7, roar));
    // Ignition flare air, as before.
    const startAir = gain(0, bay);
    this.startAir = slot(startAir.gain);
    source.connect(filter('bandpass', 235, .74, filter('bandpass', 460, 1.35, startAir)));

    // Turbo, on its own bus (not under the intake's low-pass). Narrow noise
    // bands that follow a moving centre are made by multiplying low-passed
    // noise with a sine at that centre: no biquad is automated.
    const tPan = c.createStereoPanner();
    tPan.connect(turbo);
    this.turboPan = slot(tPan.pan);
    const tTop = filter('lowpass', 12000, .5, tPan);
    this.turboTop = slot(tTop.frequency);
    function band(width, out) {
      const ring = gain(0, out);
      source.connect(filter('lowpass', width, .5, ring));
      const carrier = c.createOscillator();
      carrier.connect(ring.gain);
      return carrier;
    }
    // Compressor whistle: a tone with two weak overtones plus a narrow band
    // of air around it, wandering a few cents.
    const whistleLevel = gain(0, tTop), whistleTone = gain(.3, whistleLevel);
    this.whistleLevel = slot(whistleLevel.gain);
    const whistle = c.createOscillator();
    whistle.setPeriodicWave(c.createPeriodicWave(Float32Array.of(0, 0, 0, 0), Float32Array.of(0, 1, .2, .07)));
    whistle.connect(whistleTone);
    source.connect(filter('lowpass', 2.5, .5, gain(1400, whistle.detune)));
    const whistleAir = band(160, whistleLevel);
    this.whistle = slot(whistle.frequency, .02); this.whistleAir = slot(whistleAir.frequency, .02);
    // Spool whoosh: air through the compressor inlet, a broad band rising with
    // shaft speed. Recirculation: the diverter valve's soft falling sigh.
    const whooshLevel = gain(0, tTop), whoosh = band(700, whooshLevel);
    this.whooshLevel = slot(whooshLevel.gain); this.whoosh = slot(whoosh.frequency, .02);
    const sighLevel = gain(0, tTop), sigh = band(520, sighLevel);
    this.sighLevel = slot(sighLevel.gain, .008); this.sigh = slot(sigh.frequency, .01);

    // Overrun pops and the upshift bark: stereo buffers, already band-limited.
    const popBand = c.createStereoPanner();
    popBand.connect(this.buses.crackle);
    this.popPan = slot(popBand.pan);
    const crackle = c.createBufferSource(), bark = c.createBufferSource();
    crackle.buffer = pops(c, 5.3, .075, .016);
    bark.buffer = pops(c, 1.7, .021, .008);
    crackle.loop = bark.loop = true;
    const crackleLevel = gain(0, popBand), barkLevel = gain(0, popBand);
    crackle.connect(crackleLevel); bark.connect(barkLevel);
    this.crackleLevel = slot(crackleLevel.gain, .015); this.barkLevel = slot(barkLevel.gain, .008);

    // Soft rev limiter: a fast fuel-cut wobble in level and pitch.
    const limiter = c.createOscillator();
    limiter.frequency.value = 15;
    const limitLevel = gain(0), limitPitch = gain(0, pitch);
    limitLevel.connect(body.gain); limitLevel.connect(bay.gain);
    limiter.connect(limitLevel); limiter.connect(limitPitch);
    this.limitLevel = slot(limitLevel.gain, .02); this.limitPitch = slot(limitPitch.gain, .02);

    // ---- tyres, road and wind (unchanged behaviour) ----
    const buffet = gain(1, this.buses.wind);
    source.connect(filter('lowpass', 3, 0, gain(35, buffet.gain)));
    const wind = gain(0, buffet);
    this.wind = slot(wind.gain);
    source.connect(filter('highpass', 95, .65, filter('lowpass', 760, .6, wind)));

    const surface = gain(1, tyres);
    source.connect(filter('lowpass', 1.7, 0, gain(30, surface.gain)));
    const tread = gain(0, surface);
    this.road = slot(tread.gain);
    const roll = filter('bandpass', 750, .92, filter('lowpass', 1350, 2, filter('lowpass', 1250, 1, tread)));
    this.roll = slot(roll.frequency);
    source.connect(roll);
    // Broad tread rasp precedes the narrower sliding resonances.
    const scrub = gain(0, tyres);
    this.scrub = slot(scrub.gain);
    const shoulder = filter('bandpass', 430, 1.6, filter('lowpass', 1700, 0, scrub));
    this.shoulder = slot(shoulder.frequency);
    source.connect(shoulder);

    // Each contact patch mixes harmonic stick-slip with resonant noise.
    // Opposite pans identify the axle even during countersteer.
    function axle(pan, harmonics) {
      const panner = c.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(tyres);
      const envelope = gain(0, panner);
      const grain = gain(0, envelope);
      const band = filter('bandpass', 950, 9, grain);
      source.connect(band);
      const osc = voice(harmonics.map(([k, a]) => [k / 2, a]), envelope);
      osc.frequency.value = 760 / 120;
      source.connect(filter('lowpass', 37, 0, gain(1550, osc.detune)));
      osc.start();
      return {level:slot(envelope.gain), pitch:slot(osc.frequency), grain:slot(grain.gain), band:slot(band.frequency), envelope};
    }
    this.front = axle(-.29, [[1,1],[2,.23],[3,.09]]);
    this.rear = axle(.29, [[1,1],[2,.34],[3,.18],[4,.08]]);
    const tremolo = c.createOscillator();
    const depth = gain(0, this.rear.envelope.gain);
    tremolo.connect(depth);
    tremolo.start();
    this.flutter = slot(tremolo.frequency);
    this.depth = slot(depth.gain);

    this.engine = engine.map(osc => slot(osc.frequency, .012));
    const now = c.currentTime;
    for (const osc of engine) osc.start(now);
    for (const node of [noise, signs, whistle, whistleAir, whoosh, sigh, crackle, bark, limiter]) node.start(now);
    master.gain.setTargetAtTime(this.masterLevel(), now, .04);
  }

  contact(cockpit, tyres) {
    const T = this.target, v = this.v, slip = this.slip;
    const speed = clamp(v / 55);
    const rolling = clamp(v / 5);
    const legacy = .055 + clamp(slip) / 4.7;
    const front = Math.abs(tyres?.frontSlipAngle ?? (tyres ? 0 : legacy));
    const rear = Math.abs(tyres?.rearSlipAngle ?? 0);
    const spin = clamp(tyres?.rearSlip || 0);
    const hand = tyres?.handbrake;
    const lock = hand ? 1 : clamp(((tyres?.lockup || 0) - .14) / .75);
    const rub = Math.max(clamp((Math.max(front, rear) - .055) / .085), spin, lock);
    const slide = clamp(Math.abs(tyres?.lateral || 0) / 10);
    const t = this.time;
    T[this.roll] = (cockpit ? 660 : 550) + 640 * speed;
    T[this.road] = rolling * (.033 + .20 * speed) * (cockpit ? 1 : .87);
    // Open-roof cockpit: above 100 km/h the wind grows faster, so the cabin
    // level rises with speed at least as steeply as AMS measured with the roof
    // up (+11 dB(A) from 80 to 180 km/h, docs/z4-data.md). Unchanged below.
    T[this.wind] = (cockpit ? .19 * (1 + 2.2 * smooth((v - 27.8) / 25)) : .15) * Math.pow(clamp(v / 61), 1.65);
    T[this.scrub] = rolling * rub * (.15 + .13 * spin + .31 * lock + .04 * slide + .03 * clamp(tyres?.brake || 0));
    T[this.shoulder] = 320 + 200 * speed + 90 * rub + 140 * lock;
    // Only the driven axle responds to wheelspin and the parking brake.
    const f = Math.max(clamp((front - .11) / .075), hand ? 0 : lock);
    const r = Math.max(clamp((rear - .11) / .095), clamp((spin - .12) / .65), lock);
    const scale = rolling * (cockpit ? .072 : .086) / Math.max(1, Math.sqrt(f * f + r * r));
    const fa = this.front, ra = this.rear, fp = 930 + 330 * speed + 150 * f - 295 * lock + 42 * Math.sin(23 * t);
    const rp = 705 + 310 * speed + 105 * r - 175 * lock + 52 * Math.sin(29 * t);
    T[fa.level] = scale * f * (1 - .32 * lock);
    T[fa.pitch] = fp;
    T[fa.band] = fp;
    T[fa.grain] = 3.6 + f + 5 * lock;
    T[ra.level] = scale * r * (1 - .32 * lock);
    T[ra.pitch] = rp;
    T[ra.band] = rp;
    T[ra.grain] = 3.6 + 2 * r + spin + slide + 5 * lock;
    T[this.flutter] = this.rpm / 120;
    T[this.depth] = scale * r * (.25 * spin + .09 * slide) * (1 - lock);
  }

  // ZF 8HP: pick a gear and start a timed shift. Kickdown can drop three.
  gearbox() {
    const shaft = this.shaft, gas = this.gas, dt = this.dt, s = SCHEDULE[this.mode];
    const loaded = gas >= .5, hold = .85;
    this.coastHold = loaded ? hold : Math.max(0, this.coastHold - dt);
    if (this.wait) {
      // Kickdown reaction: the gearbox commits about 0.12 s after the press.
      this.wait = Math.max(0, this.wait - dt);
      if (!this.wait) this.begin(this.pending, true);
      return;
    }
    if (this.shift || this.neutral) return;
    // Sport: about 2,500 rpm on a light throttle, 6,700 at full.
    const up = s[0] + s[1] * Math.pow(gas, s[2]);
    const current = shaft * gears[this.gear];
    // A sharp press to the floor: the lowest gear that stays under 6,000 rpm.
    if (gas > .85 && gas - this.slow > .4 && this.gear > 0) {
      let g = this.gear;
      while (g > 0 && g > this.gear - 3 && shaft * gears[g - 1] < 6000) g--;
      if (g < this.gear) { this.pending = g; this.wait = .12; return; }
    }
    if (this.gear < gears.length - 1 && current > up &&
        (!this.coastHold || loaded || current > 6600) && shaft * gears[this.gear + 1] > 1050) {
      this.coastHold = hold;
      return this.begin(this.gear + 1, false);
    }
    if (this.gear > 0 && current < s[3] + s[4] * gas && shaft * gears[this.gear - 1] < up - 350)
      this.begin(this.gear - 1, false);
  }

  begin(gear, kick) {
    const upshift = gear > this.gear, s = SCHEDULE[this.mode];
    const drive = smooth((this.load - .3) / .6);
    this.from = this.gear;
    this.gear = gear;
    this.kick = kick;
    // Full-throttle upshifts take about 0.2 s with a deep torque cut and an
    // exhaust burp; light ones about 0.32 s and nearly seamless. Downshifts
    // blip the throttle to match revs. Comfort is slower, Sport+ quicker.
    this.span = this.shift = s[5] * (upshift ? .32 - .12 * drive : kick ? .34 : .27);
    this.cut = upshift ? .12 + .7 * drive : 0;
    this.blip = upshift ? 0 : kick ? 1 : clamp(.25 + .5 * (1 - this.load));
    if (upshift && drive > .6 && this.rpm > 4000) this.bark = drive * s[6];
  }

  update(speed, throttle, dt, slip=0, cockpit=false, tyres) {
    const v = clamp(Math.abs(speed) || 0, 120);
    const gas = clamp(throttle || 0);
    dt = clamp(dt || 0, .1);
    this.time += dt;
    const mode = tyres?.driveMode;
    if (mode != null) this.setMode(mode);
    this.engineState(v, gas, dt, slip, tyres);
    if (!this.ctx) return;
    this.now = this.ctx.currentTime;
    // The road bus alone misses the engine and turbo loops at frozen RPM.
    // Keep the user mute independent so focus and volume cannot undo pause.
    const paused = !!tyres?.environment?.paused;
    if (paused !== this.paused) {
      this.paused = paused;
      this.master.gain.setTargetAtTime(this.masterLevel(), this.now, .025);
    }
    this.sound(cockpit, tyres);
    this.flush();
  }

  // Gearbox, engine speed and turbo state from road speed and throttle.
  engineState(v, gas, dt, slip, tyres) {
    this.load = approach(this.load, gas, dt, .075);
    const shaft = v * rpmPerMps;
    // Inputs live in fields: passing doubles to calls would box them.
    this.v = v; this.gas = gas; this.dt = dt; this.shaft = shaft; this.slip = slip;
    this.gearbox();
    this.slow = approach(this.slow, gas, dt, .5);
    this.shift = Math.max(0, this.shift - dt);

    // Engine speed: cold-start flare, converter slip from rest, free revs in
    // neutral, timed shifts, then the soft limiter.
    const age = this.time - this.ignition;
    if (gas > 0 || v > .1 || age >= 6.5) this.coldStart = false;
    const flare = this.coldStart ? clamp(age / .5) * (480 * clamp((6.5 - age) / 1.7)
      + 380 * clamp(2 - age)) : 0;
    const idle = IDLE + flare + 9 * Math.sin(8 * this.time) + 5 * Math.sin(13.7 * this.time);
    let rpm = this.rpm;
    if (this.neutral && v < 1) {
      const target = idle + (LIMIT + 150 - idle) * Math.pow(this.load, 1.2);
      rpm = target > rpm ? Math.min(target, rpm + (2500 + 11000 * this.load) * dt) : Math.max(target, rpm - 5200 * dt);
    } else {
      // Torque-converter stall speed, easing off slowly so a launch does not sag.
      const floor = idle + 2000 * this.load * clamp(1 - v / 40);
      const target = Math.max(floor, shaft * gears[this.gear]);
      if (this.shift) {
        const u = 1 - this.shift / this.span;
        const old = Math.max(floor, shaft * gears[this.from]);
        // Upshift: torque phase, then the inertia phase pulls revs down.
        // Downshift: the blip lifts revs slightly past the new gear's speed.
        rpm = this.blip ? old + (target * (1 + .035 * Math.sin(Math.PI * clamp(u / .9))) - old) * smooth(u / .8)
          : old + (target - old) * smooth((u - .25) / .75);
      } else rpm = approach(rpm, target, dt, .07);
    }
    const limiting = rpm > LIMIT - 120 && this.load > .3;
    this.limit = approach(this.limit, limiting ? 1 : 0, dt, limiting ? .02 : .04);
    this.rpm = Math.min(rpm, LIMIT - 40 * this.limit);
    this.age = age; this.flare = flare;
    this.turbo();
  }

  // Boost lags the throttle as a first-order response, quicker at high rpm;
  // the compressor shaft follows boost and spins down slowly after a lift.
  // A quick lift from boost opens the recirculating diverter valve.
  turbo() {
    const dt = this.dt, gas = this.gas, rev = clamp((this.rpm - IDLE) / 6300);
    // Steady-state full boost from about 1,700 rpm (BMW: 500 Nm from 1,600);
    // on a full-load sweep the lag below keeps torque short of it until
    // about 2,000 to 2,500, as on the EU dyno (Tests/motor-turbo.mjs).
    const want = this.load * smooth((this.rpm - 1000) / 750) * (this.neutral ? .3 : 1);
    const tau = want > this.boost ? .18 + .75 * (1 - rev) * (1 - rev) : this.dumped ? .07 : .3;
    this.boost = approach(this.boost, want, dt, tau);
    // Shaft speed: windmilling with exhaust flow, up with boost and with the
    // airflow that grows with rpm, so the whistle climbs through each gear.
    const turn = .08 + .34 * rev * (.3 + .7 * this.load) + .58 * this.boost;
    this.spin = approach(this.spin, turn, dt, turn > this.spin ? .12 : .85);
    if (gas > .35) this.dumped = false;
    if (!this.dumped && gas < .2 && this.boost > .3) { this.dump = Math.max(this.dump, this.boost); this.dumped = true; }
    this.dump = approach(this.dump, 0, dt, .14);
    // Fraction of the full-load torque the engine makes now: the naturally
    // aspirated half plus the boosted half, on the torque curve's shape.
    this.fill = this.load > .02 ? clamp(this.boost / this.load) : 1;
    this.torque = torqueShape(this.rpm) * this.load * (.5 + .5 * this.fill);
  }

  sound(cockpit, tyres) {
    const T = this.target, v = this.v, gas = this.gas, dt = this.dt, age = this.age, flare = this.flare;
    const rpm = this.rpm, rev = clamp((rpm - IDLE) / (6300)), s = SCHEDULE[this.mode];
    // Torque cut during an upshift, throttle blip during a downshift.
    const u = this.shift ? 1 - this.shift / this.span : 1;
    const cut = this.shift ? smooth(u / .22) * (1 - smooth((u - .72) / .28)) : 0;
    const blip = this.shift && this.blip ? this.blip * Math.sin(Math.PI * u) : 0;
    const power = this.power = Math.max(this.load * (1 - this.cut * cut) * (1 - .55 * this.limit), blip);
    for (let i = 0; i < this.engine.length; i++) T[this.engine[i]] = rpm / 120;
    this.contact(cockpit, tyres);

    // Exhaust: level with rpm and load; the loaded voice and an opening
    // manifold bring up the orders above 1 kHz; closed throttle goes hollow.
    // The flap stays shut while cold, so the start-up flare (AMS: "a short
    // shout, then a bassy idle") carries more level to stay above the warm idle.
    const cold = this.coldStart ? 1 + 1.5 * clamp(flare / 500) : 1;
    // Under load the note follows cylinder pressure: softer while the turbo
    // spools, and easing a little with the torque curve above 4,500 rpm.
    const drive = Math.pow(power * (.55 + .45 * this.fill) * (.8 + .2 * torqueShape(rpm)), .75);
    const exhaust = (.175 + .03 * rev + .3 * power * (.35 + .65 * rev)) * cold;
    T[this.loaded] = exhaust * drive;
    T[this.light] = exhaust * (1 - drive) * .62;
    T[this.manifold] = 420 + 260 * rev + power * (300 + 1150 * rev);
    T[this.manifoldQ] = 1.3 - .6 * power;
    T[this.rasp] = (.022 * power * (.2 + rev) + .024 * (1 - rev) * (1 - rev)) * cold;
    // The exhaust flap: shut in Comfort and while cold, open in Sport and
    // Sport+ once warm (owners' reports in docs/z4-data.md; no threshold known).
    const flap = this.mode === 0 || this.coldStart ? 0 : 1;
    this.flap = flap;
    T[this.flapOpen] = flap;
    T[this.flapShut] = .62 * (1 - flap);
    // Open cockpit: exhaust behind, duller and fuller; intake ahead and to
    // the right of the left-hand driver. Outside: the tailpipes dominate.
    T[this.body] = cockpit ? .62 : 1;
    T[this.exhaustBass] = cockpit ? 5 : 0;
    T[this.exhaustTop] = cockpit ? 1150 : 8000;
    T[this.exhaustPan] = cockpit ? .12 : 0;
    T[this.bay] = cockpit ? .75 : .5;
    T[this.intakeTop] = cockpit ? 1450 : 2600;
    T[this.intakePan] = cockpit ? .24 : 0;
    T[this.popPan] = cockpit ? .12 : 0;
    T[this.turboPan] = cockpit ? .2 : 0;
    T[this.turboTop] = cockpit ? 12000 : 7000;
    T[this.fan] = .006;

    // Intake and the engine bay: the induction roar grows with load and boost.
    T[this.induction] = (.02 + .07 * power * (.3 + rev)) * cold;
    T[this.plenum] = 450 + 1100 * power * (.4 + .6 * rev);
    T[this.roar] = .3 * power * (.1 + rev) * (.4 + .6 * this.boost);
    // Turbo. The cockpit, roof down, hears it best; the chase camera behind
    // the car only at high load.
    const boost = this.boost, spin = this.spin;
    const hear = cockpit ? 1 : .18 + .5 * smooth((this.load - .6) / .35);
    const flow = .3 + .7 * clamp(this.load + this.dump);
    // A binaural cabin recording of the car at full load shows a faint whine
    // near 2.9–3.2 kHz that barely moves with rpm (Tools/sound.md).
    const hz = 1500 + 1700 * spin;
    T[this.whistle] = hz; T[this.whistleAir] = hz;
    T[this.whistleLevel] = .03 * hear * spin * spin * flow;
    T[this.whoosh] = 900 + 1500 * spin;
    T[this.whooshLevel] = .19 * hear * boost * boost * (.4 + .6 * this.load);
    const dump = this.dump;
    T[this.sigh] = 650 + 900 * dump;
    T[this.sighLevel] = .26 * (cockpit ? 1 : .45) * dump * dump;
    const warm = 1 - rev;
    T[this.tick] = (cockpit ? .006 : .004) * warm * warm;
    T[this.startAir] = this.coldStart ? (cockpit ? .12 : .2) * clamp((6.5 - age) / 1.7) : 0;
    // About 2 to 8 cents RMS: the low-passed noise is near 0.018 RMS.
    T[this.jitter] = 120 + 330 * warm * (1 - .6 * power);

    // Overrun: heat builds under load at high rpm; a lift above about 3,000
    // rpm releases a burble and irregular pops that die away over a second or so.
    if (power > .45 && rpm > 3000) this.heat = approach(this.heat, clamp((rpm - 3000) / 2800), dt, .35);
    if (gas > .2) this.lifted = false;
    if (!this.lifted && gas < .08 && this.load < .25) {
      this.lifted = true;
      const high = clamp((rpm - 2700) / 2500);
      if (high > 0) this.over = Math.max(this.over, Math.sqrt(high) * (.45 + .55 * this.heat));
      if (this.heat > .05) this.crackle = Math.max(this.crackle, this.heat);
      this.heat = 0;
    }
    if (!(power > .45 && rpm > 3000)) this.heat = approach(this.heat, 0, dt, 2);
    const off = gas > .15;
    this.crackle = approach(this.crackle, 0, dt, off ? .03 : 1);
    this.over = approach(this.over, 0, dt, off ? .05 : 1.1);
    const fade = clamp((rpm - 1500) / 1200);
    T[this.crackleLevel] = .5 * s[8] * this.crackle * fade * (cockpit ? .85 : 1);
    T[this.barkLevel] = .3 * this.bark * cut * (cockpit ? .85 : 1);
    // The cockpit's bass shelf already lifts the burble.
    T[this.burble] = (cockpit ? .75 : 1) * (3.6 * s[7] * this.over * fade * clamp((rpm - 1800) / 900) + .5 * this.bark * cut);
    if (!this.shift) this.bark = 0;
    // Limiter wobble.
    T[this.limitLevel] = .28 * this.limit;
    T[this.limitPitch] = 30 * this.limit;

    // Detached camera: Doppler delay, inverse-distance level, air absorption.
    const d = this.distance;
    if (d > 0 && !this.detached) {
      this.detached = true;
      this.mix.disconnect();
      this.mix.connect(this.delayNode);
      this.away.connect(this.master);
    }
    if (!this.detached) return;
    T[this.delay] = d / 343;
    T[this.far] = d > 6.5 ? 6.5 / d : 1;
    T[this.air] = d > 10 ? 20000 / (1 + d / 25) : 20000;
    T[this.side] = this.pan;
  }
}
