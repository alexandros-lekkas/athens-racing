// Tile menu sounds: move, select, back, toggle and tab. Synthesised with Web
// Audio; nothing is loaded. Each sound is a list of short voices (a tone or a
// band of noise with a pitch glide and a percussive envelope). The same specs
// drive the browser player and render(), a pure-JS copy for offline checks.
//
//   const ui = uiSound(ctx, out);  // out: the ambience UI bus (volume and mute)
//   ui.play('move');               // false when the name is not one of ours
//
// Held directions stay quiet: at most one sound per `gap` seconds, and a sound
// repeated within `streak` seconds of the last one plays softer. Every sound
// is detuned by a few random cents so a run of ticks does not drill.

// Notes from D major, as in ambience.js.
const hz = n => 440 * 2 ** ((n - 69) / 12);
const D5 = 74, A5 = 81, D6 = 86, Fs6 = 90, A6 = 93, D7 = 98;

// A voice: kind 'sine' | 'triangle' | 'noise'; f0 -> f1 over `glide` seconds
// (noise: the band centre, q its width); level after a linear `attack`, then
// an exponential decay with time constant `tau`; `at` delays it.
const v = (kind, f0, level, tau, more = {}) => ({kind, f0, f1: f0, glide: .01, level, tau, attack: .0015, at: 0, q: 1, ...more});

export const specs = {
  // Soft woody tick: a short high sine falling a touch, a breath of click.
  move: [
    v('sine', hz(D7), .14, .009, {f1: hz(D7) * .93, glide: .012}),
    v('noise', 3600, .07, .0035, {q: 1.4}),
  ],
  // Firmer confirm: a body under a quick rising fifth.
  select: [
    v('triangle', hz(D5), .22, .035, {f1: hz(D5) * .97, glide: .04, attack: .002}),
    v('sine', hz(D6), .22, .030, {attack: .002}),
    v('sine', hz(A6), .24, .055, {at: .045, attack: .002}),
    v('noise', 3000, .10, .004, {q: 1.2}),
  ],
  // Back: the confirm turned down and darker, a falling fourth.
  back: [
    v('sine', hz(A5) * 2, .18, .028, {attack: .002}),
    v('sine', hz(D6), .20, .050, {at: .042, f1: hz(D6) * .985, glide: .05, attack: .002}),
    v('triangle', hz(A5) / 2, .11, .040, {at: .042, attack: .003}),
  ],
  // Toggle, a switch or a stepper changing value: a two-part mechanical snap.
  toggle: [
    v('noise', 2600, .23, .0045, {q: 1.6}),
    v('sine', hz(Fs6), .16, .014),
    v('noise', 4200, .12, .0035, {at: .022, q: 1.8}),
    v('sine', hz(A6), .11, .012, {at: .022}),
  ],
  // Tab: a short airy sweep upward ending on a light tick.
  tab: [
    v('noise', 1700, .18, .022, {f1: 4600, glide: .045, q: 2.2, attack: .012}),
    v('sine', hz(Fs6), .21, .020, {at: .030, attack: .002}),
  ],
};

export const names = new Set(Object.keys(specs));
// Seconds between sounds, and the window in which a repeat plays softer.
export const gap = .045, streak = .22;
// Within `gap`, a sound only plays over a lower one: a confirm or back right
// after a focus tick still sounds; a tick right after a confirm does not.
const rank = {move: 0, tab: 1, toggle: 1, back: 2, select: 2};
// Level of a repeat: first repeat .62, falling to .45 for a long hold.
export const repeatLevel = count => count ? Math.max(.45, .62 * .93 ** (count - 1)) : 1;
const cents = 6;
const length = spec => Math.max(...spec.map(x => x.at + x.attack + 7 * x.tau));

// Pure JS render of one sound at `rate`, before the UI bus gain. The biquad is
// the RBJ band-pass Web Audio uses, so levels match the browser closely.
export function render(name, rate = 48000, {level = 1, detune = 0, rand = Math.random} = {}) {
  const spec = specs[name], n = Math.ceil((length(spec) + .01) * rate), out = new Float32Array(n);
  const ratio = 2 ** (detune / 1200);
  for (const x of spec) {
    const from = Math.round(x.at * rate);
    let phase = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = from; i < n; i++) {
      const t = (i - from) / rate;
      const env = t < x.attack ? t / x.attack : Math.exp(-(t - x.attack) / x.tau);
      const f = x.f0 * ratio * (x.f1 / x.f0) ** Math.min(1, t / x.glide);
      let s;
      if (x.kind === 'noise') {
        const w = 2 * Math.PI * f / rate, alpha = Math.sin(w) / (2 * x.q), a0 = 1 + alpha;
        const input = rand() * 2 - 1;
        s = (alpha * input - alpha * x2 - -2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
        x2 = x1; x1 = input; y2 = y1; y1 = s;
      } else {
        phase += f / rate;
        const p = phase % 1;
        s = x.kind === 'sine' ? Math.sin(2 * Math.PI * p) : 1 - 4 * Math.abs(p - .5);
      }
      out[i] += s * env * x.level * level;
    }
  }
  return out;
}

export function uiSound(c, out) {
  const last = new Map();
  let noise = null;
  function noiseBuffer() {
    if (noise) return noise;
    noise = c.createBuffer(1, Math.round(c.sampleRate * .5), c.sampleRate);
    const x = noise.getChannelData(0);
    for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
    return noise;
  }
  // AudioContext policy: nothing before the first gesture. A suspended
  // context plays only inside a gesture, where play.js's motor.start() is
  // resuming it, so a held gamepad cannot queue ticks for later.
  function allowed() {
    if (c.state === 'running') return true;
    const ua = globalThis.navigator?.userActivation;
    return c.state === 'suspended' && !!ua?.isActive;
  }
  function voice(x, at, level, ratio) {
    const e = c.createGain(), end = at + x.attack + 7 * x.tau;
    e.gain.setValueAtTime(0, at);
    e.gain.linearRampToValueAtTime(x.level * level, at + x.attack);
    e.gain.setTargetAtTime(0, at + x.attack, x.tau);
    e.connect(out);
    let src, band = null;
    if (x.kind === 'noise') {
      src = c.createBufferSource();
      src.buffer = noiseBuffer();
      band = c.createBiquadFilter();
      band.type = 'bandpass'; band.Q.value = x.q;
      band.frequency.setValueAtTime(x.f0 * ratio, at);
      if (x.f1 !== x.f0) band.frequency.exponentialRampToValueAtTime(x.f1 * ratio, at + x.glide);
      src.connect(band); band.connect(e);
      src.start(at, Math.random() * .4);
    } else {
      src = c.createOscillator();
      src.type = x.kind;
      src.frequency.setValueAtTime(x.f0 * ratio, at);
      if (x.f1 !== x.f0) src.frequency.exponentialRampToValueAtTime(x.f1 * ratio, at + x.glide);
      src.connect(e);
      src.start(at);
    }
    src.stop(end + .01);
    src.onended = () => { src.disconnect(); band?.disconnect(); e.disconnect(); };
  }
  return {
    play(name) {
      const spec = specs[name];
      if (!spec) return false;
      if (!allowed()) return true;
      const now = c.currentTime, prev = last.get(name);
      for (const [other, p] of last) if (now - p.at < gap && rank[name] <= rank[other]) return true;
      const count = prev && now - prev.at < streak ? prev.count + 1 : 0;
      last.set(name, {at: now, count});
      const level = repeatLevel(count), ratio = 2 ** ((Math.random() * 2 - 1) * cents / 1200);
      const at = now + .005;
      for (const x of spec) voice(x, at + x.at, level, ratio);
      return true;
    },
  };
}
