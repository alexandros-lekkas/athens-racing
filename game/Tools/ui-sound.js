// Menu sounds: move, select, back, toggle and tab. One family, the switchgear
// of the car: a dry click over a short knock, no notes and no tail. The higher
// and shorter the sound, the smaller the thing that moved. Synthesised with Web
// Audio; nothing is loaded. Each sound is a list of short voices (a tone or a
// band of noise with a pitch glide and a percussive envelope). The same specs
// drive the browser player and render(), a pure-JS copy for offline checks.
//
//   const ui = uiSound(ctx, out);  // out: the ambience UI bus (volume and mute)
//   ui.play('move');               // false when the name is not one of ours
//
// Held directions stay quiet: at most one sound per `gap` seconds, and a sound
// repeated within `streak` seconds of the last one plays softer. Every sound
// is detuned by a few random cents so a run of ticks does not drill. A phone
// has no focus to move, so `move` is silent there.

// A voice: kind 'sine' | 'triangle' | 'noise'; f0 -> f1 over `glide` seconds
// (noise: the band centre, q its width); level after a linear `attack`, then
// an exponential decay with time constant `tau`; `at` delays it.
const v = (kind, f0, level, tau, more = {}) => ({kind, f0, f1: f0, glide: .01, level, tau, attack: .0015, at: 0, q: 1, ...more});
const click = (f0, level, at = 0) => v('noise', f0, level, .0035, {q: 1.3, at});
const knock = (f0, level, tau, at = 0) => v('triangle', f0, level, tau, {f1: f0 * .72, glide: .025, at});

export const specs = {
  // A detent passing under the finger.
  move: [click(2600, .16), knock(520, .065, .007)],
  // A button pressed home, and its small release.
  select: [click(2100, .246), knock(230, .246, .02), click(3000, .116, .06), knock(420, .072, .008, .06)],
  // The same button let go: duller, one part.
  back: [click(1500, .217), knock(170, .232, .022)],
  // A switch thrown: two detents close together.
  toggle: [click(2900, .174), click(2200, .203, .026), knock(330, .145, .011, .026)],
  // A selector turned one stop: a short slide into its detent.
  tab: [v('noise', 1300, .12, .012, {f1: 2300, glide: .03, q: 1.6, attack: .008}), click(2400, .16, .03), knock(400, .102, .009, .03)],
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
      if (name === 'move' && globalThis.document?.documentElement.hasAttribute('data-touch')) return true;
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
