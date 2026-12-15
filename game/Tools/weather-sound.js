// Weather audio (lane 5): rain on the car, wet tyre hiss, Storm thunder and a
// sea and wind that follow the weather (Tools/weather.js).
//
// Everything is synthesised from seeded noise when the weather first leaves
// Clear: no recordings, no licences, and in Clear nothing is built or played.
// Continuous voices use Motor's AudioParam slots, like WorldSound. The bus
// feeds WorldSound's pause route, so volume, mute and pause all apply.
// Thunder follows each lightning strike by distance/343 s on the weather's
// driving clock, which stops while paused.
//
// The Z4 always runs with its roof down, so the rain is open-air in both
// views: the wide wash all round plus drops on the car. In the cockpit they
// are close (ticks on the windscreen, taps on the dash and the door tops) and
// the wind is louder; from the chase camera the wash leads, with drops on
// the bodywork further off and no glass.
// The wet hiss follows speed and the wheels on the road, louder through
// puddles when the pose reports one (pose.puddle, 0 to 1).

const unit = x => Math.max(0, Math.min(1, x));
const ramp = (x, a, b) => { const t = unit((x - a)/(b - a)); return t*t*(3 - 2*t); };
const empty = {};
const CLEAR = {rain: 0, wet: 0, sea: 0, cover: 0, thunder: 0};
// Every loop is normalised to the engine recordings' -18 dBFS RMS, so the
// level constants below read as gains against them.
const RMS = .125;
// Light reaches the driver at once; thunder at the speed of sound.
export const SOUND_SPEED = 343;

// Seeded so every load (and every test) hears the same loops.
export function seeded(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0)/4294967296;
  };
}

// Generate n + fade samples, then fold the tail over the head so the loop
// point is continuous: out[n-1] runs on into stream[n], which out[0] is.
function seamless(n, fade, fill) {
  const stream = new Float32Array(n + fade);
  fill(stream);
  for (let i = 0; i < fade; i++) {
    const a = i/fade;
    stream[i] = stream[i]*Math.sqrt(a) + stream[n + i]*Math.sqrt(1 - a);
  }
  return normalise(stream.subarray(0, n));
}

function normalise(x) {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i]*x[i];
  const k = sum ? RMS/Math.sqrt(sum/x.length) : 0;
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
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

// The loops, per channel. All return a normalised Float32Array of n samples.
export const beds = {
  white(n, rnd) {
    return seamless(n, 2048, x => { for (let i = 0; i < x.length; i++) x[i] = 2*rnd() - 1; });
  },
  // Brownian noise with a slow leak: wind, surf and the thunder's roll.
  brown(n, rnd) {
    return seamless(n, 4096, x => {
      let b = 0;
      for (let i = 0; i < x.length; i++) x[i] = b = .997*b + .06*(2*rnd() - 1);
    });
  },
  // Rain falling all round: a bright hiss of countless fine drops on the
  // road over a softer pink wash.
  wash(n, rnd, sampleRate) {
    return seamless(n, 2048, x => {
      const fine = new Float32Array(x.length);
      drops(fine, 2600, rnd, 3, sampleRate);
      let b0 = 0, b1 = 0, b2 = 0, low = 0;
      for (let i = 0; i < x.length; i++) {
        const w = 2*rnd() - 1;
        b0 = .99765*b0 + .099046*w; b1 = .963*b1 + .2965164*w; b2 = .57*b2 + 1.0526913*w;
        const pink = (b0 + b1 + b2 + .1848*w)*.18;
        // A first-order high-pass at about 350 Hz on both layers.
        const sum = pink + 1.4*fine[i];
        low += .045*(sum - low);
        x[i] = sum - low;
      }
    });
  },
  // Separate drops on the car: painted panels, the dash and the door tops.
  // Short, mid-pitched taps, a few modes each.
  body(n, rnd, sampleRate) {
    return seamless(n, 4096, x => {
      const hits = new Float32Array(x.length);
      drops(hits, 170, rnd, 2.4, sampleRate);
      for (const [hz, decay, gain] of [[520, .012, 1], [880, .009, .8], [1450, .006, .6], [2400, .004, .4]])
        resonate(hits, x, hz*(.94 + .12*rnd()), decay, gain, sampleRate);
      for (let i = 0; i < x.length; i++) x[i] += .03*hits[i];
    });
  },
  // Ticks on the windscreen: short, bright and many.
  glass(n, rnd, sampleRate) {
    return seamless(n, 2048, x => {
      const hits = new Float32Array(x.length);
      drops(hits, 240, rnd, 3, sampleRate);
      for (const [hz, decay, gain] of [[2300, .004, 1], [3500, .003, .8], [5200, .002, .6]])
        resonate(hits, x, hz*(.95 + .1*rnd()), decay, gain, sampleRate);
      for (let i = 0; i < x.length; i++) x[i] += .015*hits[i];
    });
  },
};

export class WeatherSound {
  // `output` is WorldSound's pause route (Tools/world-sound.js).
  constructor(motor, output, world) {
    this.motor = motor;
    this.output = output;
    this.world = world;
    this.built = false;
    this.pending = [];
    this.active = new Set();
    this.seen = null;
    this.clock = 0;
    this.fired = 0;
  }

  // Generate the loops and the graph, once, when the weather first needs them.
  build() {
    const m = this.motor, c = m.ctx, rate = c.sampleRate, rnd = seeded(5);
    this.built = true;
    // Dark loops are generated at a half or a quarter of the rate: the
    // source resamples them, and the build takes half as long.
    const buffer = (channels, seconds, make, step = 1) => {
      const r = rate/step, n = Math.round(seconds*r), b = c.createBuffer(channels, n, r);
      for (let ch = 0; ch < channels; ch++) b.getChannelData(ch).set(make(n, rnd, r));
      return b;
    };
    // Loop lengths are mutually prime-ish so the layers never repeat together.
    const b = this.buffers = {
      white: buffer(1, 2.03, beds.white), brown: buffer(1, 4.31, beds.brown, 4),
      wash: buffer(2, 3.37, beds.wash), body: buffer(2, 2.89, beds.body, 2), glass: buffer(2, 2.27, beds.glass, 2),
    };
    const bus = this.bus = c.createGain();
    bus.connect(this.output);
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
    const loop = (buffer, to, offset = 0) => {
      const s = c.createBufferSource();
      s.buffer = buffer; s.loop = true;
      for (const node of [].concat(to)) s.connect(node);
      s.start(m.now ?? c.currentTime, offset);
      return s;
    };
    // Rain: the wash all round, drops on the car, ticks on the windscreen.
    loop(b.wash, gain('wash', .25));
    loop(b.body, gain('body', .25));
    loop(b.glass, gain('glass', .25));
    // Tyre hiss and puddle swish share one white noise source.
    loop(b.white, [filter('bandpass', 2000, .7, gain('hiss', .06), 'hissHz'),
      filter('bandpass', 600, 1.1, gain('spray', .05), 'sprayHz')]);
    // A standing wind from brown noise, and a dull surf roar from white
    // noise (brown would put its energy below what speakers play).
    loop(b.brown, filter('bandpass', 420, .55, gain('wind', .3), 'windHz', .3));
    const surf = c.createStereoPanner();
    surf.connect(bus);
    S.surfPan = m.slot(surf.pan, .1);
    loop(b.white, filter('lowpass', 700, .5, gain('surf', .35, surf)), .9);
  }

  reset() {
    for (const source of this.active) try { source.stop(); } catch {}
    this.active.clear();
    this.pending.length = 0;
  }

  // One roll of thunder `distance` metres away: a low-passed rumble that
  // swells through a few random rolls and dies away over 4-11 s, opening
  // with a sharp crack only when the strike is close.
  thunder(distance, seed, inside) {
    const m = this.motor, c = m.ctx, at = m.now ?? c.currentTime, rnd = seeded(Math.floor(seed*1e9) + 1);
    const near = 1 - ramp(distance, 900, 3000);
    const level = 1.2*Math.min(1, (900/distance)**.7)*(inside ? .75 : 1);
    const length = 4 + 5*ramp(distance, 800, 6000) + 2*rnd();
    const curve = new Float32Array(96), rolls = [];
    for (let k = 0, n = 3 + Math.floor(4*rnd()); k < n; k++)
      rolls.push([k ? .55*length*rnd() : .1*rnd(), .25 + .8*rnd(), k ? .35 + .65*rnd() : 1]);
    const attack = .01 + .5*(1 - near), tail = length/(3 + 2*near);
    let peak = 0;
    for (let i = 0; i < curve.length; i++) {
      const t = i/(curve.length - 1)*length;
      let y = .35*Math.exp(-t/tail);
      for (const [t0, width, a] of rolls) y += a*Math.exp(-(((t - t0)/width)**2))*Math.exp(-t/(1.6*tail));
      curve[i] = y*ramp(t, 0, attack)*(1 - ramp(t, .72*length, length));
      peak = Math.max(peak, curve[i]);
    }
    for (let i = 0; i < curve.length; i++) curve[i] *= level/peak;
    const side = c.createStereoPanner();
    side.pan.value = .8*(rnd() - .5);
    side.connect(this.bus);
    let sounding = 0;
    const voice = (buffer, offset, rate, chain, stop, shape) => {
      const s = c.createBufferSource(), g = c.createGain();
      s.buffer = buffer; s.loop = true; s.playbackRate.value = rate;
      g.gain.value = 0;
      s.connect(chain[0]);
      for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
      chain[chain.length - 1].connect(g); g.connect(side);
      shape(g.gain);
      this.active.add(s);
      sounding++;
      s.onended = () => {
        this.active.delete(s);
        s.disconnect(); g.disconnect();
        for (const node of chain) node.disconnect();
        if (!--sounding) side.disconnect();
      };
      s.start(at, offset);
      s.stop(at + stop);
    };
    const b = this.buffers;
    // Cut the brown noise's subsonic weight: it would only work the limiter.
    const firm = c.createBiquadFilter();
    firm.type = 'highpass'; firm.frequency.value = 42; firm.Q.value = .7;
    const dark = c.createBiquadFilter();
    dark.type = 'lowpass'; dark.Q.value = .5;
    const open = (130 + 1500*near)*(inside ? .6 : 1);
    dark.frequency.setValueAtTime(open, at);
    dark.frequency.setTargetAtTime(95 + 70*near, at + .12, length/4);
    voice(b.brown, rnd()*4, .5 + .35*rnd(), [firm, dark], length + .05, g => g.setValueCurveAtTime(curve, at, length));
    if (near > 0) {
      // The crack: a bright burst with an echo off the hills behind.
      const bright = c.createBiquadFilter();
      bright.type = 'highpass'; bright.frequency.value = inside ? 700 : 1100; bright.Q.value = .6;
      const crack = level*near*(inside ? 1.1 : 1.5), echo = .06 + .08*rnd();
      voice(b.white, rnd()*1.5, .8 + .3*rnd(), [bright], 1, g => {
        g.setValueAtTime(0, at);
        g.linearRampToValueAtTime(crack, at + .004);
        g.setTargetAtTime(0, at + .004, .045);
        g.setValueAtTime(0, at + echo);
        g.linearRampToValueAtTime(.55*crack, at + echo + .006);
        g.setTargetAtTime(0, at + echo + .006, .09);
      });
    }
    this.fired++;
  }

  update(inside, pose) {
    const p = pose || empty, env = p.environment || empty, state = env.weather;
    const w = state?.preset || CLEAR, paused = !!env.paused;
    const sea = w.sea || 0, rain = w.rain || 0;
    // Queue thunder for each new strike, on the driving clock.
    const strike = state?.strike, now = state?.time ?? 0;
    if (strike && strike !== this.seen) {
      this.seen = strike;
      if (w.thunder) this.pending.push({at: strike.time + strike.distance/SOUND_SPEED, distance: strike.distance, seed: strike.seed});
    }
    if (!w.thunder) this.pending.length = 0;
    if (!this.built) {
      if (!(sea || rain || w.wet || w.cover || w.thunder) || !this.motor.ctx) return;
      this.build();
    }
    const m = this.motor, T = m.target, S = this.slots, v = m.v || 0, speed = unit(v/60);
    if (!paused) {
      this.clock += m.dt || 0;
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const due = this.pending[i];
        // A clock that ran backwards (a new weather state) drops the strike.
        if (due.at - now > 20) this.pending.splice(i, 1);
        else if (now >= due.at) {
          this.pending.splice(i, 1);
          this.thunder(due.distance, due.seed, inside);
        }
      }
    }
    // Rain on the open car. Levels from Tests/weather-sound-levels.mjs: a
    // Storm stays under the idling engine outside and about 10 dB under it
    // at a cruise inside. The windscreen shields a little of the wash.
    T[S.wash] = rain*(inside ? .11 : .14);
    T[S.body] = rain*(inside ? .15 : .045);
    T[S.glass] = inside ? .15*rain*(.45 + .9*speed) : 0;
    // Wet tyres: speed, the wheels on the road and how wet it is.
    const moving = p.submerged ? 0 : ramp(v, 0, 4);
    let road = 0;
    for (let i = 0; i < 4; i++) if ((p.surface?.[i] ?? 0) <= 2) road++;
    // pose().puddle is standing water under a wheel, pose().aquaplane the
    // grip it took (Tools/wet-grip.js): a tyre riding on water swishes too.
    const wet = unit(p.wet ?? w.wet ?? 0), puddle = unit(Math.max(p.puddle ?? 0, p.aquaplane ?? 0))*wet;
    const tread = moving*Math.sqrt(road/4)*(inside ? .62 : 1);
    // A few dB over the dry tread roar, always well under the engine.
    T[S.hiss] = wet*tread*(.03 + .45*speed**.9);
    T[S.hissHz] = 1100 + 3200*speed;
    T[S.spray] = puddle*tread*(.15 + speed);
    T[S.sprayHz] = 420 + 900*speed;
    // Gusts on the driving clock: deeper and faster the rougher it is.
    const t = this.clock;
    const gust = unit(.5 + .26*Math.sin(.29*t + 1.3) + .17*Math.sin(.77*t + 4.1) + .12*Math.sin(1.93*t*(.6 + .6*sea)));
    const swell = .5 + .5*Math.sin(2*Math.PI*t/7.3);
    const air = (paused ? 0 : 1)/(1 + (v/13)**2)*(1 - .54*(m.load || 0));
    // Louder in the open cockpit, nearer the windscreen's turbulence.
    T[S.wind] = .5*sea**1.5*(.35 + .9*gust)*(inside ? 1.25 : 1);
    T[S.windHz] = 300 + 420*gust;
    const distance = Math.max(12, env.shoreDistance ?? Infinity);
    T[S.surf] = .7*sea*sea*air*Math.sqrt(12/distance)*(1 - ramp(distance, 140, 340))*(.6 + .4*swell);
    T[S.surfPan] = .6*(env.seaSide ?? 1);
    // The recorded sea and the speed wind, louder in rough weather.
    const a = this.world?.voices;
    if (a?.sea) {
      T[a.sea.level] *= 1 + .7*sea*sea*(.8 + .4*swell);
      T[a.sea.rate] = 1 - .08*sea;
    }
    if (a?.wind) T[a.wind.level] *= 1 + .6*sea*gust;
  }
}
