// Records a run at 10 Hz and replays the stored best as a ghost.
// A sample is [time, x, y, z, yaw, station]: Route axes, metres, radians, seconds.
const width = 6, rate = 10;

export function encode(samples) {
  const bytes = new Uint8Array(new Float32Array(samples).buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function decode(text) {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const samples = new Float32Array(bytes.buffer);
  if (samples.length < 2 * width || samples.length % width || !samples.every(Number.isFinite))
    throw Error('Invalid ghost');
  return samples;
}

const wrap = x => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));

// The v1 stream ends with the settled score. A late charge can advance
// that stamp without moving the car. Only playback uses the live gate clock.
function motionEnd({samples, motionEnd}) {
  const end = samples.at(-width);
  return Number.isFinite(motionEnd) && Math.fround(motionEnd) >= samples.at(-2 * width) && motionEnd <= end
    ? Math.max(samples.at(-2 * width), motionEnd) : end;
}

export class Ghost {
  constructor(key, storage = globalThis.localStorage) {
    this.key = key;
    this.storage = storage;
    this.best = null;
    try {
      const saved = JSON.parse(storage?.getItem(key));
      if (saved && Number.isFinite(saved.time)) this.best = {time: saved.time, samples: decode(saved.samples), motionEnd: saved.motionEnd};
    } catch {}
    this.begin();
  }

  begin() {
    this.run = [];
    this.nextSample = 0;
    this.cursor = 0;
  }

  // Call every frame while the clock runs. Stores one sample per 100 ms.
  record(time, pose) {
    if (time + 1e-8 < this.nextSample) return;
    this.nextSample = (Math.floor(time * rate + 1e-7) + 1) / rate;
    this.run.push(time, pose.x, pose.y, pose.z, pose.yaw, pose.s);
  }

  // Keep the run when it beats the stored one. Returns true for a new best.
  finish(time, pose, record = !this.best || time < this.best.time, motionEnd) {
    this.run.push(time, pose.x, pose.y, pose.z, pose.yaw, pose.s);
    if (!record) return false;
    this.best = {time, samples: Float32Array.from(this.run), motionEnd};
    try {
      this.storage?.setItem(this.key, JSON.stringify({time, samples: encode(this.run), motionEnd}));
    } catch {}
    return true;
  }

  get reference() { return this.best; }

  // Where the best run was at this time, or null once it has finished.
  at(time) {
    const ref = this.reference, a = ref?.samples;
    if (!a || time > motionEnd(ref)) return null;
    let i = this.cursor;
    if (a[i * width] > time) i = 0;
    while ((i + 2) * width < a.length && a[(i + 1) * width] <= time) i++;
    this.cursor = i;
    const p = i * width, q = p + width;
    const end = q === a.length - width ? motionEnd(ref) : a[q];
    const t = end > a[p] ? Math.max(0, Math.min(1, (time - a[p]) / (end - a[p]))) : 1;
    const mix = k => a[p + k] + (a[q + k] - a[p + k]) * t;
    return {x: mix(1), y: mix(2), z: mix(3), yaw: a[p + 4] + wrap(a[q + 4] - a[p + 4]) * t, s: mix(5)};
  }

  // Seconds ahead (negative) or behind (positive) the best run at this station.
  delta(time, station) {
    const ref = this.reference, a = ref?.samples;
    if (!a) return null;
    let lo = 0, hi = a.length / width - 1;
    if (station <= a[5]) return time - a[0];
    if (station >= a[hi * width + 5]) return time - motionEnd(ref);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid * width + 5] <= station) lo = mid;
      else hi = mid;
    }
    const p = lo * width, q = hi * width, span = a[q + 5] - a[p + 5];
    const t = span > 1e-6 ? (station - a[p + 5]) / span : 0;
    const end = q === a.length - width ? motionEnd(ref) : a[q];
    return time - (a[p] + (end - a[p]) * t);
  }
}

// Medal recordings use the same pose stream in road-relative coordinates.
// Five samples/s with a final sample at the line. Each six-byte frame holds
// station and offset in cm and relative yaw in 1/250 rad. Rebuild the world
// coordinates against the same Drive knots used to record the bot.
export function medalGhost({time,samples},drive) {
  const raw=atob(samples), data=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer);
  const a=new Float32Array(raw.length);
  for(let i=0;i<a.length;i+=6){
    const s=(data.getUint16(i,true)+65536*data.getUint8(i+2))/100;
    const offset=data.getInt16(i+3,true)/100, p=drive.at(s);
    a[i]=i+6===a.length?time:i/30;
    a[i+1]=p.x-Math.sin(p.yaw)*offset;
    a[i+2]=p.y+Math.cos(p.yaw)*offset;
    a[i+3]=drive.axleChord(s).z;
    a[i+4]=p.yaw+data.getInt8(i+5)/250;
    a[i+5]=s;
  }
  return {time,samples:a};
}
