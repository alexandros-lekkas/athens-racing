// Weather lane: a small offline renderer for Tools/weather-sound.js, so the
// thunder and the loops can be measured in Node (Tests/weather-sound.mjs).
// It follows Web Audio's conventions: low-pass and high-pass Q in dB,
// band-pass Q plain, setTargetAtTime per 128-sample block, linear
// interpolation for playbackRate and value curves.
import {beds, seeded, crackle} from '../Tools/weather-sound.js';

export const RATE = 48000;

// The loops exactly as WeatherSound generates them (same seed and order).
export function loops(sampleRate = RATE) {
  const rnd = seeded(5), out = {};
  for (const [name, channels, seconds, step] of [
    ['white', 1, 2.03, 1], ['brown', 1, 4.31, 4], ['rumble', 1, 6.07, 4], ['wash', 2, 3.37, 1],
    ['splat', 2, 5.29, 4], ['body', 1, 4.73, 2], ['dash', 1, 4.91, 4], ['glass', 1, 4.33, 2]]) {
    const r = sampleRate/step;
    out[name] = {rate: r, channels: Array.from({length: channels}, () => beds[name](Math.round(seconds*r), rnd, r))};
  }
  return out;
}

// A looping buffer source: n output samples from `offset` seconds at `rate`.
export function play({rate: bufferRate, channels: [x]}, n, rate = 1, offset = 0, sampleRate = RATE) {
  const out = new Float32Array(n), step = rate*bufferRate/sampleRate;
  let pos = (offset*bufferRate) % x.length;
  for (let i = 0; i < n; i++) {
    const i0 = Math.floor(pos), f = pos - i0;
    out[i] = x[i0]*(1 - f) + x[(i0 + 1) % x.length]*f;
    pos += step;
    if (pos >= x.length) pos -= x.length;
  }
  return out;
}

// A biquad whose frequency may change every block (frequency(t) in Hz).
export function filter(x, type, frequency, q, sampleRate = RATE) {
  const Q = type === 'bandpass' ? q : 10**(q/20), y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let start = 0; start < x.length; start += 128) {
    const hz = typeof frequency === 'function' ? frequency(start/sampleRate) : frequency;
    const w = 2*Math.PI*hz/sampleRate, c = Math.cos(w), a = Math.sin(w)/(2*Q);
    let b0, b1, b2;
    if (type === 'lowpass') { b0 = b2 = (1 - c)/2; b1 = 1 - c; }
    else if (type === 'highpass') { b0 = b2 = (1 + c)/2; b1 = -(1 + c); }
    else { b0 = a; b1 = 0; b2 = -a; }
    const a0 = 1 + a;
    for (let i = start; i < Math.min(x.length, start + 128); i++) {
      const v = x[i], o = (b0*v + b1*x1 + b2*x2 + 2*c*y1 - (1 - a)*y2)/a0;
      x2 = x1; x1 = v; y2 = y1; y1 = o;
      y[i] = o;
    }
  }
  return y;
}

const envelope = (curve, length) => t => {
  if (t >= length) return curve[curve.length - 1];
  const p = t/length*(curve.length - 1), i = Math.floor(p);
  return curve[i] + (curve[i + 1] - curve[i])*(p - i);
};

// One roll of thunder from WeatherSound's plan, mono, at the weather bus.
export function renderThunder(plan, beds, sampleRate = RATE) {
  const n = Math.round((plan.length + .1)*sampleRate), out = new Float32Array(n);
  const settle = t => t < .12 ? plan.open : plan.settle + (plan.open - plan.settle)*Math.exp(-(t - .12)/(plan.length/4));
  const roll = filter(play(beds.rumble, n, plan.rate, plan.offset, sampleRate), 'lowpass', settle, 0, sampleRate);
  const band = filter(play(beds.rumble, n, 1, plan.bandOffset, sampleRate), 'bandpass', 250, 1, sampleRate);
  const env = envelope(plan.curve, plan.length);
  for (let i = 0; i < n; i++) { const e = env(i/sampleRate); out[i] = e*(roll[i] + plan.band*band[i]); }
  if (plan.crack > 0) {
    const c = crackle(plan, sampleRate);
    for (let i = 0; i < c.length && i < n; i++) out[i] += plan.crack*(1 - Math.exp(-i/(.001*sampleRate)))*c[i];
  }
  // The StereoPanner's equal-power law, heard as the mono mix (L+R)/2 that
  // Tests/weather-sound-levels.mjs measures: -3 dB at the centre.
  const x = (plan.pan + 1)*Math.PI/4, k = (Math.cos(x) + Math.sin(x))/2;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

export const db = x => x > 0 ? 20*Math.log10(x) : -Infinity;
export function rms(x, a = 0, b = x.length) {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i]*x[i];
  return Math.sqrt(s/Math.max(1, b - a));
}
// The loudest second (RMS over 1 s windows, 0.1 s apart), dBFS.
export function loudestSecond(x, sampleRate = RATE) {
  let best = 0;
  for (let a = 0; a + sampleRate <= x.length; a += sampleRate/10) best = Math.max(best, rms(x, a, a + sampleRate));
  return db(best);
}

// Share of the power above `hz`, from a Hann-windowed spectrum.
export function shareAbove(x, hz, sampleRate = RATE) {
  const N = 8192;
  let above = 0, total = 0;
  for (let o = 0; o + N <= x.length; o += N/2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[o + i]*(.5 - .5*Math.cos(2*Math.PI*i/N));
    fft(re, im);
    for (let k = 1; k < N/2; k++) {
      const p = re[k]*re[k] + im[k]*im[k];
      total += p;
      if (k*sampleRate/N >= hz) above += p;
    }
  }
  return above/total;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2*Math.PI/len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len/2; k++) {
      const c = Math.cos(a*k), s = Math.sin(a*k), u = i + k, v = u + len/2;
      const xr = re[v]*c - im[v]*s, xi = re[v]*s + im[v]*c;
      re[v] = re[u] - xr; im[v] = im[u] - xi; re[u] += xr; im[u] += xi;
    }
  }
}
