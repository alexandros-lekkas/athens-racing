// The Z4 M40i's sound from recordings: engine loops cut from a real
// turbocharged straight six, crossfaded and pitch-followed on the audio
// thread. WorldSound shares the same volume, mute and limiter.
// See docs/audio-sources.md for every licence.
//
// The loops are embedded by Tools/pack.mjs as window.engineLoops (built by
// Tools/sound-pack.mjs from Content/engine/). Without them, or with
// Motor.synth = true or "synth" in the page's hash, the round-3 synthesiser
// (Tools/motor-synth.js) plays instead, for comparison.
import {SynthMotor, gears, rpmPerMps, clamp, approach, smooth, SCHEDULE} from './motor-synth.js';
import {tune} from './rear-drive.js';
import {WorldSound} from './world-sound.js';
import {WeatherSound} from './weather-sound.js'; // Weather lane

const IDLE = 720;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// Base64 (or a data URI) to bytes, once per loop at start-up.
function bytes(text) {
  const s = text.slice(text.indexOf(',') + 1);
  // All recordings pass through here in the first input handler. Use the
  // native decoder when available, retaining the fallback for older browsers.
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const table = new Uint8Array(128);
  for (let i = 0; i < 64; i++) table[B64.charCodeAt(i)] = i;
  let n = s.length; while (n && s[n - 1] === '=') n--;
  const out = new Uint8Array(n * 3 >> 2);
  for (let i = 0, j = 0, acc = 0, bits = 0; i < n; i++) {
    acc = acc << 6 | table[s.charCodeAt(i)]; bits += 6;
    if (bits >= 8) { bits -= 8; out[j++] = acc >> bits & 255; }
  }
  return out.buffer;
}
// Irregular gate for the overrun burble: bursts of 12-70 ms with gaps of
// 20-260 ms (exponential), each burst a different height. Looped, 6.1 s.
function gate(c) {
  const n = Math.round(6.1 * c.sampleRate), buffer = c.createBuffer(1, n, c.sampleRate), d = buffer.getChannelData(0);
  for (let t = 0; t < n;) {
    const on = Math.round((.012 + .058 * Math.random()) * c.sampleRate), h = .25 + .75 * Math.random() ** 1.5;
    const edge = Math.round(.003 * c.sampleRate);
    for (let i = 0; i < on && t + i < n; i++) d[t + i] = h * Math.min(1, i / edge, (on - i) / edge);
    t += on + Math.round((.02 - .07 * Math.log(1 - .97 * Math.random())) * c.sampleRate);
  }
  return buffer;
}

// Keep event timing, gates and pause routing in WorldSound.
class MotorSound extends WorldSound {
  shot(name, bus, level, rate, pan, delay) {
    // More bass into an already limiting mix mostly pushes the crunch
    // down. Let the first 50 ms through, retaining the final soft ceiling.
    const m = this.motor;
    if (name === 'crunch' && this.wall.last === m.now && this.wall.peak > 3 && m.load > .5) {
      const threshold = m.limiterNode.threshold;
      const attack = smooth((m.load-.5)/.4)*smooth((this.wall.peak-3)/1.2);
      threshold.cancelScheduledValues(m.now);
      threshold.setTargetAtTime(-9 + 3*attack, m.now, .003);
      threshold.setTargetAtTime(-9, m.now+.05, .025);
    }
    // The vent already scales linearly with charge. Taper partial dumps
    // further while keeping the full-boost attack.
    if (name === 'vent') level *= this.charge;
    // The upshift competes with the loaded engine, unlike a lift burst.
    if (name === 'pop' && this.motor.bark) level *= 1.45;
    super.shot(name, bus, level, rate, pan, delay);
  }
}

export class Motor extends SynthMotor {
  constructor() {
    const data = globalThis.engineLoops;
    if (Motor.synth || !data || /(^|[#&,])synth\b/.test(globalThis.location?.hash || '')) {
      if (!data && !Motor.synth) console.warn('motor: no engine loops embedded (window.engineLoops); playing the old synthesiser');
      return new SynthMotor();
    }
    super();
    this.data = data;
    this.rpm = IDLE;
    this.ready = null;
    // Set from the drive pose when the physics runs its own gearbox.
    this.external = false;
    this.lastGear = 0; this.burp = 0; this.gust = 0;
  }

  // Decode every loop, then start all the engine loops in the same instant,
  // each at its loop start and at the rate for the current engine speed.
  // The loops are cut on a common engine phase (Tools/engine-loops.py) and
  // their rates stay proportional, so they stay in phase with each other
  // and the crossfades between them never beat. World loops start together.
  decode() {
    const c = this.ctx, rate = this.data.sampleRate;
    const get = item => c.decodeAudioData(bytes(this.data.files[item.file]));
    const looped = (source, item, buffer) => {
      source.buffer = buffer; source.loop = true;
      source.loopStart = item.pad; source.loopEnd = item.pad + item.samples / rate;
    };
    // Keep the attack of the recorded diverter. The three staggered
    // playbacks otherwise stack their long reverberant tails for a second.
    const world = this.world.decode(async item => {
      const buffer = await get(item);
      if (item.name === 'vent') {
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          const samples = buffer.getChannelData(ch);
          for (let i = 0; i < samples.length; i++)
            samples[i] *= 1 - smooth((i / buffer.sampleRate - .10) / .12);
        }
      }
      return buffer;
    });
    // Both load sets reference the same idle recording. Share only the
    // immutable PCM, keeping separate sources, gains and rate automation.
    const decoded = new Map();
    const engine = Promise.all(this.voices.map(({item}) => {
      if (!decoded.has(item.file)) decoded.set(item.file, get(item));
      return decoded.get(item.file);
    })).then(buffers => {
      const at = c.currentTime + .01;
      this.voices.forEach((v, i) => {
        const source = c.createBufferSource();
        looped(source, v.item, buffers[i]);
        source.playbackRate.value = this.rpm / v.item.rpm;
        source.connect(v.out);
        v.set.rate[v.index] = this.slot(source.playbackRate, .012);
        source.start(at, v.item.pad);
      });
      this.playing = true;
    });
    return Promise.all([world, engine]);
  }

  build() {
    const c = this.ctx, slot = (p, tau) => this.slot(p, tau), data = this.data;
    this.coldStart = true;
    this.ignition = this.time;
    function gain(level, out) { const g = c.createGain(); g.gain.value = level; if (out) g.connect(out); return g; }
    function filter(type, hz, q, out, db = 0) {
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = db;
      if (out) f.connect(out); return f;
    }
    // Master: a limiter, a gentle presence dip (nothing harsh at 2-5 kHz),
    // then the old soft ceiling as a last resort.
    const ceiling = c.createWaveShaper();
    ceiling.curve = Float32Array.from({length:4097}, (_, i) => {
      const x = i / 2048 - 1;
      return Math.abs(x) < .7 ? x : Math.sign(x) * (.7 + .18 * Math.tanh((Math.abs(x) - .7) / .18));
    });
    ceiling.connect(c.destination);
    const limiter = this.limiterNode = c.createDynamicsCompressor();
    limiter.threshold.value = -9; limiter.knee.value = 3; limiter.ratio.value = 20;
    limiter.attack.value = .002; limiter.release.value = .12;
    limiter.connect(ceiling);
    const presence = filter('peaking', 3200, .8, limiter, -3);
    const master = this.master = gain(0, presence);
    // Detached camera: delay (Doppler), level, air absorption, side.
    const side = this.away = c.createStereoPanner();
    this.side = slot(side.pan, .05);
    const air = filter('lowpass', 20000, .5, side);
    this.air = slot(air.frequency, .05);
    const far = gain(1, air);
    this.far = slot(far.gain, .05);
    const delay = this.delayNode = c.createDelay(1);
    delay.connect(far);
    this.delay = slot(delay.delayTime, .05);
    const mix = this.mix = filter('highpass', 28, .72, master);
    this.detached = false;
    const exhaust = gain(1, mix), intake = gain(1, mix), tyres = gain(1, mix), crackleBus = gain(1.25, mix), turbo = gain(1, mix), wind = gain(1, mix);
    this.buses = {exhaust, intake, turbo, crackle:crackleBus, tyres, wind};

    // Engine: two sets of loops (on load, off load), each loop a looping
    // buffer source with its own gain and playback rate.
    // Off load the exhaust goes hollow: the overrun set runs through a gentle
    // low-pass (it also takes the dyno rollers' hiss out of the recording).
    const onBus = gain(0), offBus = gain(0), engine = gain(1);
    onBus.connect(engine); offBus.connect(filter('lowpass', 1100, .6, engine));
    this.onLevel = slot(onBus.gain, .02); this.offLevel = slot(offBus.gain, .02);
    this.voices = [];
    const set = (kind, out) => {
      const items = data.loops.filter(l => l.load === kind || l.load === 'idle').sort((a, b) => a.rpm - b.rpm);
      const level = new Int32Array(items.length), rate = new Int32Array(items.length), rpm = new Float64Array(items.length);
      const result = {level, rate, rpm, n: items.length};
      items.forEach((item, i) => {
        const g = gain(0, out);
        level[i] = slot(g.gain, .03);
        rate[i] = -1;
        rpm[i] = item.rpm;
        this.voices.push({item, out: g, set: result, index: i});
      });
      return result;
    };
    this.onSet = set('on', onBus);
    this.offSet = set('off', offBus);
    // The rev limiter: a fast soft fuel-cut wobble on the loaded layer.
    const limiter15 = c.createOscillator();
    limiter15.frequency.value = 17;
    const limitDepth = gain(0, onBus.gain);
    limiter15.connect(limitDepth);
    this.limitLevel = slot(limitDepth.gain, .02);
    // Overrun burble: the off-load loops through an irregular gate.
    const gated = gain(0, engine), gateSource = c.createBufferSource();
    gateSource.buffer = gate(c); gateSource.loop = true;
    const burble = gain(0, gated.gain);
    gateSource.connect(burble);
    offBus.connect(gated);
    this.burble = slot(burble.gain, .02);

    // Perspective. Exterior chase: exhaust-led, open top. Cockpit with the
    // roof down: fuller below 200 Hz, the top rolled off (the engine is
    // ahead and the exhaust behind the open cabin), panned a little right
    // of the left-hand driver. Comfort keeps the flap shut: darker, quieter.
    const pan = c.createStereoPanner();
    pan.connect(exhaust);
    this.exhaustPan = slot(pan.pan);
    // Two tailpipes: the right channel hears the farther one 0.18 ms later.
    const pipes = c.createChannelMerger(2), tip = c.createDelay(.01);
    tip.delayTime.value = .00018;
    pipes.connect(pan);
    const flapShut = filter('lowpass', 1700, .6), flapOpen = gain(1);
    const flapShutLevel = gain(0), flapOpenLevel = gain(1);
    for (const g of [flapShutLevel, flapOpenLevel]) { g.connect(pipes, 0, 0); g.connect(tip); }
    tip.connect(pipes, 0, 1);
    flapShut.connect(flapShutLevel); flapOpen.connect(flapOpenLevel);
    this.flapOpen = slot(flapOpenLevel.gain, .2); this.flapShut = slot(flapShutLevel.gain, .2);
    const outside = gain(1), inside = gain(0);
    for (const g of [outside, inside]) { g.connect(flapShut); g.connect(flapOpen); }
    this.outside = slot(outside.gain, .05); this.inside = slot(inside.gain, .05);
    // The source is a raw dyno recording; the stock Z4 is darker (1-4 kHz
    // about 20-25 dB under 100-500 Hz outside, Tools/sound.md): two shelves.
    engine.connect(filter('highshelf', 2000, 0, filter('highshelf', 900, 0, outside, -6), -4));
    // Cabin chain: engine -> low shelf -> two low-pass stages -> inside.
    const cabinTop = filter('lowpass', 850, .5, filter('lowpass', 1900, .6, inside));
    const cabinBass = filter('lowshelf', 200, 0, cabinTop, 6);
    engine.connect(cabinBass);
    // Induction in the cockpit: the loaded layer through a broad 550 Hz band.
    const inPan = c.createStereoPanner();
    inPan.connect(intake);
    this.intakePan = slot(inPan.pan);
    const induction = gain(0, inPan);
    this.induction = slot(induction.gain, .05);
    onBus.connect(filter('lowpass', 1400, .5, filter('bandpass', 550, .8, induction)));

    this.world = new MotorSound(this);
    // Weather lane: rain, wet hiss, thunder (Tools/weather-sound.js).
    this.weather = new WeatherSound(this, this.world.output, this.world);
    const now = c.currentTime;
    limiter15.start(now); gateSource.start(now);
    master.gain.setTargetAtTime(this.masterLevel(), now, .04);
    this.ready = this.decode();
  }

  masterLevel() { return this.muted || this.paused ? 0 : this.volume; }

  // Engine speed, gear and boost from the drive pose when the physics runs
  // the gearbox (pose.rpm, gear 1-8 as displayed, boost 0-1, shifting,
  // fuelCut, limiter, exhaust flap); otherwise the round-3 gearbox here.
  engineState(v, gas, dt, slip, pose) {
    const rpm = pose?.rpm;
    if (!(rpm > 0)) { this.external = false; return super.engineState(v, gas, dt, slip, pose); }
    this.external = true;
    this.load = approach(this.load, gas, dt, .075);
    this.v = v; this.gas = gas; this.dt = dt; this.shaft = v * rpmPerMps; this.slip = slip;
    this.slow = approach(this.slow, gas, dt, .5);
    this.coldStart = false;
    const g = pose.gear;
    if (g >= 1) this.gear = Math.min(gears.length - 1, Math.round(g) - 1);
    // A gear change seen in the pose: shift state for the cut and the burp.
    if (this.gear !== this.lastGear) {
      const up = this.gear > this.lastGear, drive = smooth((this.load - .3) / .6);
      this.span = this.shift = SCHEDULE[this.mode][5] * (up ? .32 - .12 * drive : .27);
      this.blip = up ? 0 : clamp(.25 + .5 * (1 - this.load));
      this.cut = up ? .12 + .7 * drive : 0;
      if (up && drive > .6 && rpm > 4000) this.bark = drive * SCHEDULE[this.mode][6];
      this.lastGear = this.gear;
    }
    this.shift = Math.max(0, this.shift - dt);
    if (pose.shifting && !this.shift) this.shift = this.span = .05;
    this.rpm = Math.min(rpm, 7400);
    // Follow the actual 7000/6900 rpm cut and refire. An upshift just
    // below redline should never sound like bouncing off the limiter.
    const limiting = pose.limiter ?? (rpm >= 7000 && this.load > .3);
    this.limit = approach(this.limit, limiting ? 1 : 0, dt, limiting ? .02 : .04);
    this.age = this.time - this.ignition; this.flare = 0;
    this.turbo();
    const b = pose.boost;
    if (b >= 0) this.boost = clamp(b);
  }

  // Crossfade one set of loops at the current rpm: the two nearest loops,
  // each resampled to the engine speed. The loops are phase-aligned, so
  // neighbours are partly coherent: the law sits between equal-gain and
  // equal-power (within about 1.5 dB of flat either way). Every rate moves
  // every frame so all loops keep the same engine phase.
  play(set, rpm, T) {
    const r = set.rpm, n = set.n;
    let i = 0;
    while (i < n - 2 && rpm > r[i + 1]) i++;
    const x = clamp((rpm - r[i]) / (r[i + 1] - r[i]));
    const a = Math.pow(Math.cos(x * Math.PI / 2), 1.4), b = Math.pow(Math.sin(x * Math.PI / 2), 1.4);
    for (let j = 0; j < n; j++) {
      T[set.level[j]] = j === i ? a : j === i + 1 ? b : 0;
      if (set.rate[j] >= 0) T[set.rate[j]] = rpm / r[j];
    }
  }

  sound(cockpit, pose) {
    const T = this.target, dt = this.dt, gas = this.gas, rpm = this.rpm, s = SCHEDULE[this.mode];
    const rev = clamp((rpm - IDLE) / 6300);
    // Torque cut during an upshift (or a fuel cut from the physics), throttle
    // blip during a downshift.
    const u = this.shift ? 1 - this.shift / this.span : 1;
    const cutting = pose?.fuelCut ? 1 : this.shift ? smooth(u / .22) * (1 - smooth((u - .72) / .28)) : 0;
    const blip = this.shift && this.blip ? this.blip * Math.sin(Math.PI * u) : 0;
    const power = this.power = Math.max(this.load * (1 - (pose?.fuelCut ? .9 : this.cut) * cutting) * (1 - (this.external ? .88 : .5) * this.limit), blip);
    // Load: how much of the on-load recording to hear. Off boost the note
    // is softer; at idle and on a light cruise mostly the off-load set.
    const drive = clamp(power * (.65 + .35 * this.fill));
    const on = Math.pow(Math.sin(Math.PI / 2 * Math.pow(drive, .7)), 1.4), off = Math.pow(Math.cos(Math.PI / 2 * Math.pow(drive, .7)), 1.4);
    // Level: louder with revs and with load (the recordings are normalised).
    const cold = this.coldStart ? 1 + 1.2 * clamp(this.flare / 500) : 1;
    const level = (.42 + .5 * rev) * (.8 + .2 * drive) * cold;
    this.play(this.onSet, rpm, T);
    this.play(this.offSet, rpm, T);
    T[this.onLevel] = level * on * (1.05 + .25 * rev);
    T[this.offLevel] = level * off * (.5 + .08 * rev);
    // Only the standalone neutral preview lacks a physical cut signal.
    // In gear switch to the unloaded recordings during the cut instead
    // of imposing an unrelated 17 Hz tremolo on every high note.
    T[this.limitLevel] = this.external ? 0 : .42 * this.limit * level;

    // Flap: shut in Comfort and while cold (or as the physics reports).
    const ex = pose?.exhaust;
    const flap = typeof ex === 'number' ? clamp(ex) : typeof ex === 'boolean' ? +ex
      : typeof ex === 'string' ? (ex[0] === 'o' || ex[0] === 'O' ? 1 : 0) : this.mode === 0 || this.coldStart ? 0 : 1;
    this.flap = flap;
    T[this.flapOpen] = flap; T[this.flapShut] = .7 * (1 - flap);
    T[this.outside] = cockpit ? 0 : 1;
    T[this.inside] = cockpit ? .9 : 0;
    T[this.exhaustPan] = cockpit ? .12 : 0;
    T[this.intakePan] = cockpit ? .2 : 0;
    T[this.induction] = cockpit ? .22 * power * (.3 + rev) * (.5 + .5 * this.boost) : .05 * power;

    // Overrun: heat builds under load at high rpm; a lift above about 3,000
    // rpm releases the gated burble and a few pops for a second or so.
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
    const lifted = gas > .15;
    this.crackle = approach(this.crackle, 0, dt, lifted ? .03 : 1);
    this.over = approach(this.over, 0, dt, lifted ? .05 : 1.1);
    const fade = clamp((rpm - 1500) / 1200);
    T[this.burble] = level * (2.4 * s[7] * this.over * fade + .9 * this.bark * cutting) * (.4 + .6 * flap);
    this.world.update(cockpit, pose, s[8] * this.crackle * fade * (.3 + .7 * flap));
    this.weather.update(cockpit, pose); // Weather lane
    // Bridge the loaded turn-in between the first scrub and the sustained
    // howl. Leave straight wheelspin and the high-speed blend alone.
    const lateral = Math.abs(Math.tan(pose?.rearSlipAngle || 0)) / tune.rearPeakSlip;
    const turn = Math.abs(Math.tan(pose?.frontSlipAngle || 0)) / tune.peakSlip;
    const entry = smooth((this.load-.3)/.5)*smooth((turn-.55)/.3)*smooth((lateral-.22)/.42)
      * (1-smooth((lateral-2)/1.5))*(1-smooth((this.v-22)/10));
    T[this.onLevel] *= 1 - (cockpit ? .36 : .25)*entry;
    T[this.world.voices.rearsqueal.level] *= 1 + .36*entry;
    T[this.world.voices.rearscrub.level] *= 1 + .23*entry;
    // With the intake farther away, keep the compressor behind the exhaust.
    T[this.world.voices.spool.level] *= .5 * (cockpit ? 1 : .65);
    if (!this.shift) this.bark = 0;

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

  reset() {
    super.reset();
    this.world?.reset();
    this.weather?.reset(); // Weather lane
  }
}
