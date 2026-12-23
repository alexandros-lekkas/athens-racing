// Rivals lane: AI drivers for Race mode. Pure: no DOM, no three.js; reads
// the car's own steering lock from rear-drive.js.
import {lockAt} from './rear-drive.js';
import {wetMu} from './wet-grip.js';
//
// An AI car is an ordinary `Drive` (browser-drive.js) given the inputs a
// player gives it (throttle and brake 0..1, steer -1..1 of the speed-
// sensitive lock) once per fixed 1/120 s step. Nothing else touches the car.
//
//   const drive = courseDrive(Drive, course);
//   const line = racingLine(course, drive);              // once per course
//   const ai = new AIDriver(drive, line, {level:'hard', seed:3, skill:.98});
//   drive.tick(dt, (rem, step) => ai.control(step, field));
//
// `field` is the other cars (the player included), one entry per car:
// {id, s, offset, speed, length, half, player}. The contract:
//  - `id` names the car for the whole race (any number or string). What the
//    driver has learned about a car (its sideways speed, braking, recent
//    pace, the band it wanders in) is kept under that id, so the race may hand over
//    fresh objects every frame, sort the array, add or drop cars. Without an
//    id the entry object itself is the key, and failing that the car seen
//    nearest where the entry now is.
//  - A car whose `s` jumps (a respawn, a reset) is read afresh.
//  - The entries may be refreshed every fixed step or once a frame; either
//    is fine. Entries that are not finite numbers are ignored.
//  - `player: true` earns a wider berth. A finished car leaves the array
//    (or sits far down the road).
// `ai.pace` is the race's rubber band (0.9..1.06), and only where
// LEVELS[level].rubber offers it (elsewhere it stays 1). `ai.debug` is
// {targetOffset, targetSpeed, mistake, passing, blocked}: `blocked` is
// true once the car has sat for 5 s behind a car stopped in the road with
// no way round it (a car across the road, say): the race may then ghost
// or respawn either car. Deterministic for a seed.
//
// Difficulty is how hard the car is driven: how much of the racing line
// is used (Easy stays nearer its lane), the share of the tyres' grip used in
// bends, the share of the brakes used, how fully the throttle comes back on
// the way out, and the open-road speed that driver is happy with.
// Calibrated so the fastest car of each level, alone from a standing start,
// runs its reference run's time (Content/ghosts, Tests/ai-driver.mjs).

const G = 9.81, STEP = 1 / 120, DS = 2;
const LENGTH = 4.33, HALF = .93, WHEELBASE = 2.47;
// (The driver's per-step methods write Math.min(Math.max(x, lo), hi)
// instead: V8 does not inline a call on a branch it seldom takes, and a
// double crossing a call that is not inlined is boxed, ~16 B a time.)
const clamp = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;
const TAU = 2 * Math.PI, wrap = a => a - TAU * Math.round(a / TAU);
// Linear read of an array at a fractional index. Kept tiny so V8 always
// inlines it: a double returned from a call that is not inlined is boxed,
// and control() must not allocate.
const at = (a, f) => { const i = f | 0; return a[i] + (a[i + 1] - a[i]) * (f - i); };
// Fractional index of station s on the 2 m grid, inside 0..top.
const stationOf = (s, top) => { const f = s / DS; return f < 0 ? 0 : f > top ? top : f; };

// Per level:
//  use      share of the racing line taken (0 = the lane centre, 1 = edge to edge)
//  lat      share of the ~1.0 g skidpad used at the apex of a fast bend;
//           boost: how much more of it in a slow one (at 12 m/s)
//  brake    share of the car's full braking used to slow for a bend
//  wet      margin kept in the rain: the share of `lat` and `brake` still used,
//           on top of the wet road's lower grip. Set so each level is as far
//           from the player over the course as in the dry
//  accel    throttle share on the way out of a bend
//  vmax     open-road speed, m/s
//  attack   how far over vmax it drives when held up by a slower car
//  noise    line wander, m; jitter: per-bend speed spread; late: braking
//           point drift, s of travel
//  every    metres between mistakes, on average
//  react    seconds to read another car; gap: following distance, seconds
//  room     margin kept beside another car, m; swerve: sideways speed for a
//           pass, m/s
//  yieldAt  how far behind a quicker car level with it this driver lets it
//           by, in car lengths (negative: even a little ahead)
//  rubber   whether the race may offer its rubber band (`pace`) at this level
export const LEVELS = Object.freeze({
  easy:   Object.freeze({use: .55, lat: .63, boost: .18, brake: .50, wet: .86, accel: .70, vmax: 25.74, attack: .06, noise: .30, jitter: .02, late: .10, every: 1400, react: .45, gap: 1.0, room: .6, swerve: 1.5, yieldAt: -.3, rubber: true}),
  medium: Object.freeze({use: .80, lat: .64, boost: .14, brake: .62, wet: .875, accel: .85, vmax: 30.6, attack: .06, noise: .20, jitter: .015, late: .07, every: 2500, react: .32, gap: .8, room: .6, swerve: 1.8, yieldAt: -.3, rubber: true}),
  hard:   Object.freeze({use: 1, lat: .70, boost: 0, brake: .75, wet: .92, accel: 1, vmax: 34.45, attack: .06, noise: .12, jitter: .01, late: .05, every: 4500, react: .22, gap: .65, room: .6, swerve: 2, yieldAt: .5, rubber: false}),
});

// The course `Drive`, set up exactly as play.js sets the player's.
export function courseDrive(Drive, course) {
  const points = course.points, last = points.length - 1;
  const row = s => points[Math.max(0, Math.min(last, Math.round(s / 2)))];
  const drive = new Drive(points);
  drive.courseWidth = s => { const [, , , lanes, div] = row(s); return Math.max(3.5, lanes * 3.25 + div); };
  drive.laneAt = s => drive.courseWidth(s) - (row(s)[5] || 0) - 1.75;
  drive.startS = course.start - 4;
  drive.startOffset = drive.laneAt(drive.startS);
  drive.reset();
  return drive;
}

// The Z4's envelope on a flat straight, measured from `Drive` itself with
// `measureEnvelope` (Tests/ai-driver.mjs fails if the car drifts from it):
// full-throttle acceleration in each 1 m/s band from 0 to 56 m/s (the dips
// are gear changes) and the mean deceleration of a full stop from 36 m/s.
// Kept as numbers so a page pays nothing for them.
export const ENVELOPE = {
  full: [4.14, 8.00, 8.00, 8.57, 8.57, 8.57, 8.57, 8.57, 8.57, 8.57, 8.57, 8.57, 8.57, 7.06, 4.62, 6.67, 6.67, 6.32, 6.00,
    5.45, 5.45, 5.00, 3.33, 4.80, 4.62, 4.44, 4.44, 4.14, 4.00, 3.87, 3.75, 3.53, 3.33, 3.16, 2.50, 3.16, 3.00, 2.86, 2.79,
    2.67, 2.55, 2.45, 2.31, 1.85, 2.22, 2.18, 2.07, 2.00, 1.94, 1.82, 1.76, 1.69, 1.62, 1.52, 1.43, 1.32],
  brake: 11.95,
  grip: G, // skidpad about 1.0 g (rear-drive.js, round 7)
};
export function measureEnvelope(Drive) {
  const points = [];
  for (let i = 0; i <= 300; i++) points.push([i * 10, 0, 0]);
  const car = new Drive(points);
  car.courseWidth = () => 20; car.startS = 5; car.startOffset = 0; car.reset();
  const hold = {brake: 1}, go = {throttle: 1}, full = [];
  for (let i = 0; i < 60; i++) car.fixedStep(hold);
  let t = 0, t0 = 0;
  while (car.speed < ENVELOPE.full.length && t < 40) {
    car.fixedStep(go); t += STEP;
    while (car.speed >= full.length + 1 && full.length < ENVELOPE.full.length) { full.push(1 / (t - t0)); t0 = t; }
  }
  car.reset();
  for (let i = 0; i < 60; i++) car.fixedStep(hold);
  while (car.speed < 36) car.fixedStep(go);
  const s0 = car.s, u0 = car.speed;
  while (car.speed > 2) car.fixedStep(hold);
  return {full, brake: (u0 * u0 - car.speed * car.speed) / 2 / (car.s - s0)};
}
// The same as a table to 70 m/s, falling off towards the top speed past
// the measured range.
const FULL = Float32Array.from({length: 71}, (_, i) => i < ENVELOPE.full.length ? ENVELOPE.full[i]
  : Math.max(.05, ENVELOPE.full.at(-1) * (1 - (i - ENVELOPE.full.length + 1) / 15)));
// A wet road: the drive two rear tyres put down there, m/s² (times mu).
const WET_DRIVE = 6.6;
const wetLevel = P => ({...P, lat: P.lat * P.wet, boost: P.boost * P.wet, brake: P.brake * P.wet});
const fullAt = v => at(FULL, clamp(v, 0, 69.99));
// Rolling, air and engine drag with the foot off (measured on the flat:
// 0.54 m/s² at 25 m/s, 0.71 at 40, 1.07 at 55).
const coastAt = v => .40 + .00022 * v * v;

// --- The racing line: least curvature inside the carriageway.
const lines = new WeakMap();
export function racingLine(course, drive) {
  const cached = lines.get(course);
  if (cached) return cached;
  const started = globalThis.performance?.now() ?? 0;
  const n = Math.floor(drive.length / DS) + 1;
  const cx = new Float64Array(n), cy = new Float64Array(n), nx = new Float64Array(n), ny = new Float64Array(n);
  const yaw = new Float64Array(n), grade = new Float32Array(n), lo = new Float32Array(n), hi = new Float32Array(n);
  const lane = new Float32Array(n), u = new Float64Array(n), widths = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = drive.at(i * DS);
    cx[i] = p.x; cy[i] = p.y; yaw[i] = p.yaw; grade[i] = p.grade;
    nx[i] = -Math.sin(p.yaw); ny[i] = Math.cos(p.yaw);
    const width = widths[i] = drive.courseWidth ? drive.courseWidth(i * DS) : 6.5;
    // Car centre from just right of the centre line to 0.46 m clear of the
    // barrier (which stops the centre at width - 0.94), more in tight bends
    // (a car at speed runs about 0.15 m wide of its line at the exit).
    const bend = Math.abs(wrap(drive.at(i * DS + 3).yaw - drive.at(i * DS - 3).yaw)) / 6; // 1/radius
    lo[i] = .95; hi[i] = Math.max(1.2, width - 1.4 - clamp(10 * bend, 0, .3));
    lane[i] = u[i] = clamp(drive.laneAt ? drive.laneAt(i * DS) : (lo[i] + hi[i]) / 2, lo[i], hi[i]);
  }
  // Least squared curvature: Gauss-Seidel on sum |P(i-1) - 2P(i) + P(i+1)|²
  // with P = C + n u, kept inside [lo, hi], solved coarse to fine (32 m to
  // 2 m), with a faint pull to the lane so straights stay in lane.
  for (const stride of [16, 8, 4, 2, 1]) {
    const iterations = stride === 1 ? 30 : stride === 2 ? 60 : 120;
    const pull = 2e-5 * stride ** 4;
    for (let it = 0; it < iterations; it++) {
      for (let i = 2 * stride; i < n - 2 * stride; i += stride) {
        const a = i - 2 * stride, b = i - stride, c = i + stride, d = i + 2 * stride;
        const pbx = cx[b] + nx[b] * u[b], pby = cy[b] + ny[b] * u[b];
        const pcx = cx[c] + nx[c] * u[c], pcy = cy[c] + ny[c] * u[c];
        const a1 = (cx[a] + nx[a] * u[a] - 2 * pbx + cx[i]) * nx[i] + (cy[a] + ny[a] * u[a] - 2 * pby + cy[i]) * ny[i];
        const a2 = (pbx - 2 * cx[i] + pcx) * nx[i] + (pby - 2 * cy[i] + pcy) * ny[i];
        const a3 = (cx[i] - 2 * pcx + cx[d] + nx[d] * u[d]) * nx[i] + (cy[i] - 2 * pcy + cy[d] + ny[d] * u[d]) * ny[i];
        const best = (2 * a2 - a1 - a3 + pull * lane[i]) / (6 + pull);
        u[i] = clamp(u[i] + 1.6 * (best - u[i]), lo[i], hi[i]);
      }
    }
    if (stride > 1) for (let i = 0; i + stride < n; i += stride)
      for (let k = 1; k < stride; k++) u[i + k] = clamp(u[i] + (u[i + stride] - u[i]) * k / stride, lo[i + k], hi[i + k]);
  }
  // Road heading without the ±π jumps, so it reads linearly between stations.
  const heading = Float64Array.from(yaw);
  for (let i = 1; i < n; i++) heading[i] = heading[i - 1] + wrap(yaw[i] - yaw[i - 1]);
  // The narrowest the safe band gets over the next 40 m (this station and
  // the 20 after it), so a car off its line is back inside before the road
  // tapers. (Round 2 kept the minimum all the way to the finish: 2.16 m.)
  const narrow = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = hi[i];
    for (let k = 1; k <= 20 && i + k < n; k++) m = Math.min(m, hi[i + k]);
    narrow[i] = m;
  }
  // Where a pass may go: 1 m over the centre line, unless there is a median.
  // (Medians taper in and out over a few stations 1 to 30 cm wide: kerbing
  // a car drives over, not a median.)
  const passLo = Float32Array.from(lo), last = course.points.length - 1;
  for (let i = 0; i < n; i++) if (!(course.points[Math.min(last, Math.round(i * DS / 2))][4] > MEDIAN)) passLo[i] = HALF - 1;
  const line = {n, ds: DS, length: drive.length, cx, cy, nx, ny, heading, grade, lo, hi, narrow, passLo, lane, width: widths, u: Float32Array.from(u),
    kappaLine: curvatureOf(cx, cy, nx, ny, u), kappaLane: curvatureOf(cx, cy, nx, ny, lane),
    vertical: new Float32Array(n), profiles: new Map(), ms: 0};
  for (let i = 0; i < n; i++) line.vertical[i] = (grade[Math.min(n - 1, i + 2)] - grade[Math.max(0, i - 2)]) / 8;
  // The fastest any level may ever be asked to go, rubber band included.
  line.limit = speedProfile(line, LIMIT);
  line.wet = new Map(); // the same for a wet road, by its friction (wetLine)
  // Every level's path and speeds now, so no car pays for them mid-race.
  for (const name of Object.keys(LEVELS)) line.profiles.set(name, levelProfile(line, LEVELS[name]));
  line.ms = (globalThis.performance?.now() ?? 0) - started;
  lines.set(course, line);
  return line;
}

const LIMIT = {use: 1, lat: .95, brake: .9, accel: 1, vmax: 60};
// The limit and one level's speeds on a road with `mu` of the dry friction,
// made the first time it rains.
function wetLine(line, name, mu) {
  let wet = line.wet.get(mu);
  if (!wet) line.wet.set(mu, wet = {limit: speedProfile(line, LIMIT, mu), profiles: new Map()});
  let profile = wet.profiles.get(name);
  if (!profile) wet.profiles.set(name, profile = levelProfile(line, wetLevel(LEVELS[name]), mu));
  return {...profile, limit: wet.limit};
}

// One level's path (its lane blended towards the racing line by `use`),
// that path's curvature, its speed limits and the open road ahead of each
// station (metres to the next station it slows for). Shared by every car of
// the level.
function levelProfile(line, P, mu = 1) {
  const n = line.n, path = new Float32Array(n), bend = new Float32Array(n), clear = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    path[i] = line.lane[i] + (line.u[i] - line.lane[i]) * P.use;
    bend[i] = line.kappaLane[i] + (line.kappaLine[i] - line.kappaLane[i]) * P.use;
  }
  const speed = speedProfile(line, P, mu);
  for (let i = n - 2; i >= 0; i--) clear[i] = speed[i + 1] < P.vmax * .96 ? 0 : clear[i + 1] + DS;
  return {path, bend, speed, clear};
}

// Signed curvature (positive turns towards +offset) of C + n u, over ±4 m,
// then averaged over ±6 m.
function curvatureOf(cx, cy, nx, ny, u) {
  const n = cx.length, raw = new Float32Array(n), out = new Float32Array(n);
  const x = i => cx[i] + nx[i] * u[i], y = i => cy[i] + ny[i] * u[i];
  for (let i = 2; i < n - 2; i++) {
    const h1 = Math.atan2(y(i) - y(i - 2), x(i) - x(i - 2)), h2 = Math.atan2(y(i + 2) - y(i), x(i + 2) - x(i));
    raw[i] = wrap(h2 - h1) / Math.max(.5, Math.hypot(x(i + 2) - x(i - 2), y(i + 2) - y(i - 2)) / 2);
  }
  for (let i = 0; i < n; i++) {
    let sum = 0, count = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) { sum += raw[j]; count++; }
    out[i] = sum / count;
  }
  return out;
}

// Speed limit at every station for one way of driving: the bend speed from
// the curvature of the path that level takes (crests take grip away, dips
// add some), then a forward pass with the car's acceleration and a backward
// pass with its braking, both on the grade and inside the friction circle.
// `mu`: the road's friction over the dry road's.
export function speedProfile(line, {use, lat, boost = 0, brake, accel, vmax}, mu = 1) {
  const {n, kappaLine, kappaLane, vertical, grade} = line;
  const v = new Float32Array(n), k = new Float32Array(n), g = new Float32Array(n), decel = brake * ENVELOPE.brake * mu;
  for (let i = 0; i < n; i++) {
    k[i] = Math.abs(kappaLane[i] + (kappaLine[i] - kappaLane[i]) * use);
    // A driver uses more of the grip in a slow, tight bend than in a fast
    // one: `boost` more at 12 m/s, fading out towards open-road speed.
    let u = vmax;
    for (let it = 0; it < 4; it++) {
      g[i] = (lat + boost * clamp((vmax - u) / (vmax - 12), 0, 1)) * ENVELOPE.grip * mu;
      const load = g[i] * vertical[i] / G, denominator = k[i] - Math.min(0, load) - .5 * Math.max(0, load);
      u = denominator > 1e-5 ? Math.min(vmax, Math.sqrt(g[i] / denominator)) : vmax;
    }
    v[i] = u;
  }
  const circle = i => { const a = v[i] * v[i] * k[i] / g[i]; return Math.sqrt(Math.max(.05, 1 - a * a)); };
  for (let i = 1; i < n; i++) {
    const a = accel * Math.min(fullAt(v[i - 1]), mu < 1 ? WET_DRIVE * mu : Infinity) * circle(i - 1) - G * grade[i - 1];
    v[i] = Math.min(v[i], Math.sqrt(v[i - 1] * v[i - 1] + 2 * DS * Math.max(.3, a)));
  }
  for (let i = n - 2; i >= 0; i--) {
    const a = decel * circle(i + 1) + coastAt(v[i + 1]) + G * grade[i + 1];
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * DS * Math.max(1, a)));
  }
  return v;
}

// Small seeded generator (mulberry32).
function random(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Full lock for a full input, from rear-drive.js itself, every 0.5 m/s to
// 80 (a table: a call into another module per step would box its result).
const lockTable = mu => Float32Array.from({length: 161}, (_, i) => lockAt(i / 2, mu));
const LOCK = lockTable(1);

// Mistakes, all recoverable, each waiting for its moment once drawn: a late
// brake at the next braking point (past the apex, wide, and a lift and a
// dab of brake to gather it up), a lockup as the brakes go on, a wide exit
// out of the next bend (off the throttle to hold it), a lift as the
// throttle goes down. Each costs a few tenths of a second to a second.
const NONE = 0, LATE = 1, LOCKUP = 2, WIDE = 3, LIFT = 4;
const MISTAKES = ['', 'late', 'lockup', 'wide', 'lift'];
const FIELD = 32; // most other cars read

// Racecraft geometry. Along the road in car lengths (the mean of the two
// cars'), across in metres beyond the two half-widths, times in seconds.
const LEVEL = .3,          // within a third of a car either way: level
  HALF_CAR = .5,            // half a car
  PASSED = 1.5,             // m behind our tail: a car behind
  BESIDE = 1.5,             // m past our nose and not in line: still beside
  PLAYER_ROOM = .25,        // m more room for the player than for an AI
  SHIELD_T = 1.2,           // s: boxes that would meet this soon are braked for
  SHIELD_NOW = .6,          // s: a meeting this soon is acted on without the driver's reaction time
  SHIELD_PAD = .3,          // m round both boxes
  BRAKE_AHEAD = 1,          // s more braking assumed of a car braking ahead
  TUCK_T = 1.5,             // s to a bend's turn-in: side by side, the car behind tucks in
  SLOW_PACE = .08,          // a car this much under our open-road speed is a slow car...
  SLOW_AFTER = 3,           // ...once we have been behind it this long
  SLOW_ROOM = .3,           // m from a slow car's line (and wander) when passing it
  TIGHT_ROOM = .15,         // m from a stopped car on the last tries round it
  BLOCKED_AFTER = 5,        // s at a standstill behind a stopped car: blocked
  TIGHT_BEND = 1 / 80,      // curvature of a tight bend (radius under 80 m)
  SLOT = 14,                // m between two cars ahead (centre to centre) with room to slot in between them
  EDGE = .5,                // m the aim keeps inside the most a pass may go over the centre line
  EDGE_T = .35,             // s ahead the car is judged against that limit
  PUSH = 1, PUSH_RATE = 1.5, PUSH_GAIN = 2.5, // m the aim moves away from a car whose room this one is in, at most; m/s it does so; per metre inside
  MEDIAN = .3,              // m: a narrower median is a taper (kerbing)
  OPEN_UP = 1.2,            // m/s under a car followed too close, to open the gap again...
  OPEN_RATE = .2,           // ...per metre short of the gap wanted
  ESCAPE = .1,              // over its own speed a car ahead may go to get clear of one squeezing it
  WANDER_FADE = .1;         // m/s: how fast the band a car has wandered in forgets an edge

export class AIDriver {
  constructor(drive, line, {level = 'medium', seed = 1, skill = 1} = {}) {
    if (!Object.hasOwn(LEVELS, level)) throw new RangeError(`AIDriver: no level '${level}' (${Object.keys(LEVELS).join(', ')})`);
    this.drive = drive; this.line = line;
    this.levelName = level;
    const P = this.level = LEVELS[level];
    // (A per-car pace factor of .9 to 1.05; anything else reads as 1.)
    this.skill = clamp(+skill || 1, .9, 1.05); this.seed = Number.isFinite(+seed) ? +seed : 1; this.paceFactor = 1;
    this.top = line.n - 1.001; // last fractional station index
    if (!line.profiles.has(level)) line.profiles.set(level, levelProfile(line, P));
    const rand = random(this.seed * 7919 + 13);
    this.setRoad(rand);
    // Personal waves (wavenumber, phase): three for line wander, one for
    // the braking point drifting earlier and later.
    this.waves = Float64Array.from({length: 8}, (_, i) => i % 2 ? TAU * rand() : TAU / (160 + 400 * rand()));
    this.out = {throttle: 0, brake: 0, steer: 0, keySteer: 0, handbrake: false};
    this.info = {targetOffset: 0, targetSpeed: 0, mistake: '', passing: 0, blocked: false};
    // What it knows of each other car, by slot (one per car, keyed as the
    // field contract says): where and when last read, offset, smoothed and
    // average offset and its wander, sideways speed, speed, deceleration
    // and how long braking, pace over a few seconds, how long it has held
    // this car up. Typed arrays: nothing is boxed.
    const f64 = () => new Float64Array(FIELD);
    this.slotKey = new Array(FIELD).fill(undefined); this.slotHint = new Int32Array(FIELD); this.slotStep = new Int32Array(FIELD); this.fieldSlot = new Int32Array(FIELD);
    this.slotSeen = f64(); this.seenS = f64(); this.seenAge = f64();
    this.seenOffset = f64(); this.seenSmooth = f64(); this.seenLow = f64(); this.seenHigh = f64(); this.seenLat = f64();
    this.seenSpeed = f64(); this.seenDecel = f64(); this.seenBraking = f64(); this.seenPace = f64(); this.seenHeld = f64();
    // The bands of offsets cars ahead block this step (see ahead()).
    this.blockLo = f64(); this.blockHi = f64(); this.blockReach = f64();
    this.besideCar = new Int32Array(FIELD); this.besides = 0;
    this.blockCar = new Int32Array(FIELD); this.blockSlot = new Int32Array(FIELD); this.blockSlow = new Uint8Array(FIELD);
    this.blockLists = [this.blockLo, this.blockHi, this.blockReach, this.blockCar, this.blockSlot, this.blockSlow];
    this.reset();
  }

  // The road as the weather leaves it: this level's path, curvature, speed
  // limits, bends and lock for the friction there is.
  setRoad(rand = random(this.seed * 7919 + 13)) {
    const P = this.level, line = this.line;
    this.sky = this.drive.weather;
    const mu = this.mu = wetMu(this.sky), dry = mu === 1;
    const cached = dry ? line.profiles.get(this.levelName) : wetLine(line, this.levelName, mu);
    this.path = cached.path; this.bendK = cached.bend; this.clear = cached.clear;
    this.limit = dry ? line.limit : cached.limit; this.lock = dry ? LOCK : lockTable(mu);
    const profile = this.profile = cached.speed, bendK = this.bendK;
    this.bend = 0;
    // Bends: local minima of this level's speed limit well under its
    // open-road speed, each with its own speed and braking point.
    const apexes = [];
    for (let i = 3; i < line.n - 3; i++) {
      const vi = profile[i];
      if (vi < P.vmax * .9 && vi <= profile[i - 1] && vi < profile[i + 1]) {
        if (apexes.length && i - apexes.at(-1) < 30) { if (vi < profile[apexes.at(-1)]) apexes[apexes.length - 1] = i; continue; }
        apexes.push(i);
      }
    }
    // Each bend: where braking starts (entry), where the wheel goes in
    // (turnIn: the path's curvature past half its apex value), the apex,
    // the exit, and its inside (+1: towards +offset).
    this.bends = apexes.map(apex => {
      let entry = apex, exit = apex, turnIn = apex;
      while (entry > 0 && profile[entry - 1] > profile[entry] + .02) entry--;
      while (exit < line.n - 1 && profile[exit + 1] > profile[exit] + .02 && profile[exit + 1] < P.vmax * .98) exit++;
      while (turnIn > entry && Math.abs(bendK[turnIn - 1]) > .5 * Math.abs(bendK[apex])) turnIn--;
      return {entry: entry * DS, turnIn: turnIn * DS, apex: apex * DS, exit: exit * DS, side: Math.sign(bendK[apex]),
        speed: 1 + P.jitter * (2 * rand() - 1), shift: (2 * rand() - 1) * 6};
    });
  }

  // Back to the grid state (a retry): same seed, same race.
  reset() {
    this.steer = this.throttle = this.brake = this.integral = this.push = 0;
    this.bias = this.biasRate = this.base = this.target = this.want = this.own = 0;
    this.cLo = this.gLo = -9; this.cHi = this.gHi = 9; this.followV = this.followCap = Infinity; this.decel = this.need = this.coast = 0;
    this.passSlot = -1; this.passSide = 0; this.passTime = 0; this.lunge = 0; this.slowPass = false;
    this.abortSlot = -1; this.abortSide = 0; this.abortWait = this.abortBan = 0; this.tucking = false;
    this.blockedT = this.braking = 0; this.info.blocked = false;
    this.held = 0; this.backFrom = NaN; this.backSide = 0; this.wideKeep = 0; this.obstacleNear = false;
    this.passing = 0; this.attacking = this.escaping = false; this.attack = this.escape = 0; this.besideLo = this.besideHi = this.squeezed = false;
    this.gridS = NaN; this.gridOffset = 0; this.gridStill = true; // where the start found this car
    this.ownTop = 0;
    this.go = 0; this.slow = 0; this.backT = 0; this.backPhase = 0; this.settling = false;
    this.mistake = this.pending = NONE; this.mistakeT = 0; this.mistakes = 0; this.saves = 0; this.size = 0;
    this.late = this.outward = this.slack = 0; this.lift = this.stab = false;
    this.mrand = random(this.seed * 104729 + 7);
    this.nextMistake = this.drive.s + this.mistakeGap(); this.pendingAt = 0;
    this.counts = [0, 0, 0, 0, 0];
    this.bend = 0; this.steps = 0;
    this.slotKey.fill(undefined); this.slotSeen.fill(-1e9); this.slotStep.fill(-1);
  }

  mistakeGap() { return this.level.every * (.4 + 1.2 * this.mrand()); }

  // The race's rubber band: a multiplier on target speed, 0.9 to 1.06,
  // still never past what the car can really do (speedAt).
  get pace() { return this.paceFactor; }
  set pace(value) { this.paceFactor = this.level.rubber ? clamp(+value || 1, .9, 1.06) : 1; }

  // This level's line at station s.
  lineAt(s) { return at(this.path, stationOf(s, this.top)); }
  // This car's target speed at station s: the level's limit times its
  // skill and pace, never past what the car can really do there.
  speedAt(s) {
    const f = stationOf(s, this.top);
    return Math.min(at(this.profile, f) * this.skill * this.paceFactor, at(this.limit, f));
  }

  get debug() { return this.info; }

  // The bend ahead (null past the last: an out-of-range read is slow).
  nextBend() { return this.bend < this.bends.length ? this.bends[this.bend] : null; }

  // One fixed step: plan the speed (and any mistake), place the car on the
  // road among the others, steer, work the pedals, get unstuck. The stages
  // hand over through fields, not return values or number arguments: a
  // double crossing a call V8 does not inline is boxed, and this runs 120
  // times a second per car.
  control(step = STEP, field) {
    const bends = this.bends, s = this.drive.s;
    if (this.drive.weather !== this.sky) this.setRoad();
    this.go += step; this.steps++;
    while (this.bend < bends.length && s > bends[this.bend].exit + 20) this.bend++;
    this.planMistake(step);
    this.planSpeed();
    this.lineWant();
    this.traffic(field, step);
    this.barrierSave();
    this.moveBias(step);
    this.steering(step);
    this.pedals(step);
    this.unstick(step);
    const out = this.out, info = this.info;
    out.throttle = this.throttle; out.brake = this.brake; out.steer = this.steer;
    out.keySteer = 0; out.handbrake = false;
    info.targetOffset = at(this.path, stationOf(s, this.top)) + this.bias; info.targetSpeed = this.target;
    info.mistake = MISTAKES[this.mistake]; info.passing = this.passing; info.blocked = this.blockedT > BLOCKED_AFTER;
    return out;
  }

  // Mistakes are drawn by distance (more often on Easy) and wait for their
  // moment; a late brake or wide exit starts here, a lockup or a lift in
  // pedals(). None reaches the barrier (barrierSave).
  planMistake(step) {
    const d = this.drive, s = d.s, v = Math.max(0, d.speed), P = this.level;
    if (this.mistake === NONE && this.pending === NONE && s > this.nextMistake && this.go > 8) {
      const r = this.mrand();
      this.pending = r < .35 ? LATE : r < .55 ? LOCKUP : r < .8 ? WIDE : LIFT;
      this.pendingAt = s; this.size = .4 + .6 * this.mrand();
    }
    if (this.pending === LATE && this.speedAt(s + 2.5 * v) < v - 1 && this.brake < .05) this.begin();
    else if (this.pending === WIDE && v * v * Math.abs(at(this.bendK, stationOf(s, this.top))) > .45 * P.lat * G && this.speedAt(s + v) > v) this.begin();
    // No such moment within 800 m: draw again.
    if (this.pending !== NONE && s - this.pendingAt > 800) { this.pending = NONE; this.nextMistake = s; }
    this.late = this.outward = this.slack = 0; this.lift = this.stab = false;
    // (A wide line cut short by a save eases off rather than snapping back.)
    if (this.wideKeep) { this.outward = this.wideKeep; this.wideKeep = Math.abs(this.wideKeep) < .02 ? 0 : this.wideKeep * (1 - step / .6); }
    if (this.mistake === NONE) return;
    const t = this.mistakeT += step, size = this.size;
    if (this.mistake === LATE) {
      // The braking point slips by about 4 * P.late s of travel (less with
      // the rubber band's extra speed), then the extra speed carries the
      // car past the apex and wide, and the driver lifts to gather it up.
      if (t < 3.5) this.late = (4 * P.late + .2) * (.6 + .6 * size) / this.paceFactor;
      if (t > 1.5 && t < 5.5) {
        const k = Math.sin(Math.PI * (t - 1.5) / 4);
        this.outward = (.5 + .6 * size) * k; this.slack = (.15 + .1 * size) * k;
      }
      if (t > 5.5) this.mistake = NONE;
    } else if (this.mistake === WIDE) {
      // Out of the bend a little wide, off the throttle to hold it.
      if (t < 3) { const k = Math.sin(Math.PI * t / 3); this.outward = (.6 + .8 * size) * k; this.slack = (.22 + .15 * size) * k; }
      else this.mistake = NONE;
    } else if (this.mistake === LOCKUP) {
      this.stab = t < .2 + .25 * size; if (t > .6) this.mistake = NONE;
    } else {
      this.lift = t < 1.5 + 1.5 * size; if (t > 3.2) this.mistake = NONE;
    }
  }

  begin() {
    this.mistake = this.pending; this.pending = NONE;
    this.mistakeT = 0; this.mistakes++; this.counts[this.mistake]++;
    this.nextMistake = this.drive.s + this.mistakeGap();
  }

  // Speed: this level's limit a lead ahead (the pedals' travel, drifting
  // with this driver's braking point, gone on a late brake), the bend's own
  // spread and braking point, and an attack on a slower car.
  planSpeed() {
    const d = this.drive, s = d.s, v = Math.max(0, d.speed), P = this.level, bend = this.nextBend(), w = this.waves;
    const approach = bend && s > bend.entry - 80;
    const shift = approach && s < bend.apex ? bend.shift : 0, scale = approach && s < bend.exit ? bend.speed : 1;
    const lead = .25 + P.late * Math.sin(w[6] * s + w[7]) - this.late;
    // A move up the inside of this bend: brake `lunge` metres later, the
    // gain gone by the turn-in.
    if (this.lunge && (!bend || s > bend.turnIn)) this.lunge = 0;
    const later = this.lunge && approach ? this.lunge * Math.min(Math.max((bend.turnIn - s) / (2 * this.lunge + 10), 0), 1) : 0;
    // (A mistake being gathered up: `slack` under it.)
    let target = this.speedAt(s + v * lead + shift - later) * scale * (1 - this.slack);
    // Held up behind a slower car: up to P.attack over this driver's own
    // cruise, on open road only, never past the car's real limit.
    this.attack = Math.min(Math.max(this.attack + (this.attacking ? 1 / 1.5 : -1 / 3) * STEP, 0), 1);
    const f = stationOf(s, this.top);
    if (this.attack > 0 && at(this.profile, f) > P.vmax * .97)
      target = Math.min(target * (1 + P.attack * this.attack), at(this.limit, f));
    // Ahead of a car squeezing across: press on, foot down (up to ESCAPE
    // over this driver's speed, never past the car's real limit), until
    // clear.
    this.escape = Math.min(Math.max(this.escape + (this.escaping ? 1 / .15 : -1) * STEP, 0), 1);
    if (this.escape > 0) target = Math.min(target * (1 + ESCAPE * this.escape), at(this.limit, f));
    // Facing well off the road's direction (spun, hit): roll round gently,
    // then settle onto the line at a moderate speed before going on.
    const yaw = Math.abs(d.relativeYaw);
    if (yaw > .8) { target = Math.min(target, 7); this.settling = true; }
    else if (this.settling) {
      if (yaw < .15 && Math.abs(d.offset - this.lineAt(s)) < .8) this.settling = false;
      else target = Math.min(target, 12);
    }
    this.target = target;
  }

  // Where this driver wants to be with the road to itself: off the grid,
  // its grid column for the first 100 m and onto the line over the next
  // 100; then its line with a little wander and a mistake's wide line.
  lineWant() {
    const d = this.drive, s = d.s, w = this.waves, P = this.level;
    const base = this.base = at(this.path, stationOf(s + 10, this.top));
    if (this.gridS !== this.gridS) { this.gridS = s; this.gridOffset = d.offset; this.gridStill = Math.abs(d.speed) < 3; }
    const merge = Math.min(Math.max((s - this.gridS - 100) / 100, 0), 1);
    const wander = (Math.sin(w[0] * s + w[1]) + Math.sin(w[2] * s + w[3]) + Math.sin(w[4] * s + w[5])) * P.noise / 3;
    let want = this.gridOffset + (base + wander - this.gridOffset) * merge;
    // (Wide is away from the bend's centre.)
    if (this.outward) want -= Math.sign(at(this.bendK, stationOf(s, this.top))) * this.outward;
    this.want = want;
  }

  // Racecraft against every other car (after build a's gap search): a car
  // beside is a wall kept a car's width and a margin away, and only ever
  // moved away from; a car just passed stays a wall on its side until it is
  // well behind; a car ahead worth passing (being caught, holding this one
  // up, or stopped in the road) blocks an interval of offsets, and the
  // driver takes the free gap that costs least, that it can reach in time
  // and that it can finish before the next bend (or up the inside into it);
  // any car it would still hit it follows at a braking-distance gap. A car
  // well slower for a few seconds (the player dawdling, a car recovering)
  // is passed as a slow car: by the band it wanders in, with less room and
  // no wait for a runway. Over it all a shield: two boxes that would overlap
  // within 1.2 s mean braking to stop short of where the car ahead would
  // stop. Side by side with a bend's turn-in near (or just off the grid),
  // the car behind tucks in. Each car is read by readCar (track, shield,
  // behind, beside, ahead); planPass picks the gap. Leaves the corridor in
  // cLo..cHi, a speed cap in followV.
  traffic(field, step) {
    const d = this.drive, L = this.line, P = this.level, s = d.s, v = Math.max(0, d.speed), j = Math.min(Math.max(Math.round(s / DS), 0), L.n - 1);
    // What every car is read against this step (fields: see control).
    // (The step goes to readCar and planPass as a field: a double that
    // this function has done arithmetic on is boxed afresh for every call.)
    this.tS = s; this.tV = v; this.tOff = d.offset; this.tJ = j; this.tStep = step;
    this.tHorizon = 12 + 3.2 * v; this.tLatMe = v * Math.sin(d.relativeYaw);
    this.tYawRoom = .5 * LENGTH * Math.min(.3, Math.abs(d.relativeYaw));
    this.tBehind = LENGTH + Math.max(4, .4 * v); // a passed car is a wall until this far back
    const bend = this.nextBend();
    this.tTurnIn = !bend ? Infinity : s < bend.turnIn ? (bend.turnIn - s) / Math.max(5, v) : s < bend.apex ? 0 : Infinity;
    this.bendV = bend ? this.profile[bend.apex / DS] * this.skill * this.paceFactor : Infinity; // its speed at that bend's apex
    this.tEarly = this.gridStill && s - this.gridS < 300; // just off the grid (from a standstill): no passing, columns merge
    this.abortWait -= step; this.abortBan -= step;
    const count = field ? Math.min(field.length, FIELD) : 0;
    if (count) {
      this.own = this.speedAt(s);
      // This car's steady open-road speed, held up (with its attack),
      // never past the car's real limit here.
      this.ownTop = Math.min(P.vmax * this.skill * this.paceFactor * (1 + P.attack), this.limit[j]);
    }
    // Bounds from the cars (beside, coming across, just passed) and from the
    // road (where this car is and where each car it may pass is), kept apart
    // so a pass can borrow the far side of the centre line without undoing
    // the rest.
    this.aLo = -9; this.aHi = 9; this.aFollow = Infinity; this.aDecel = 0; this.blocks = 0; this.aYield = 0;
    this.aPassLo = L.passLo[j]; this.aRoadHi = this.tHigh = Math.max(L.narrow[j], Math.min(L.hi[j], this.base));
    this.aBesideLo = this.aBesideHi = this.aSqueezed = this.aEscape = this.aPress = this.aPassedBy = this.aAttack = this.aObstacle = this.aTuck = false;
    this.besides = 0;
    for (let k = 0; k < count; k++) this.readCar(field[k], k);
    this.settle(field);
    this.obstacleRoom = this.aObstacle && this.aPassLo < L.lo[j] - .5; // (no median here)
    // Tucked in behind a car it was alongside: that attempt is over.
    if (this.aTuck && this.passSlot >= 0) this.abort();
    this.tucking = this.aTuck;
    // Where this car may be: between the cars beside it, on its own road.
    // (Squeezed by a car coming across, it may hold its distance over the
    // centre line.) Pinned from both sides, the road wins: the car settles
    // inside it (squeezed from one side, as far from it as it can get) and
    // beside() has it drop back, lift or press on by its position.
    const carLo = this.aLo, carHi = this.aHi, roadLo = this.aSqueezed && this.aBesideHi ? this.aPassLo : L.lo[j];
    let cLo = Math.max(carLo, roadLo), cHi = Math.min(carHi, this.tHigh);
    // (Math.min and max, not clamp: V8 does not inline a call on a branch
    // taken rarely, and a double crossing a call is boxed.)
    // (Squeezed from one side only: as far from it as the road allows.)
    if (cLo > cHi) cLo = cHi = this.aSqueezed && this.aBesideLo !== this.aBesideHi ? (this.aBesideLo ? this.tHigh : roadLo)
      : Math.min(Math.max(.5 * (cLo + cHi), roadLo), this.tHigh);
    this.cLo = cLo; this.cHi = cHi; this.passing = 0;
    // (Once alongside, the car passed is no longer a block: the pass runs
    // on as side by side, under the rules for that.)
    if (this.blocks) this.planPass(field);
    else this.passTime -= step;
    // Following: down at once, back up gently, so the pedals never chatter.
    const followV = this.aFollow;
    this.followCap = followV < this.followCap ? followV : Math.min(followV, Math.max(this.followCap + 6 * step, v + 2));
    if (this.followCap > v + 15) this.followCap = Infinity;
    this.followV = this.followCap;
    // A car coming by on our flank is not raced on the straight: it is let by.
    this.attacking = this.aPress || this.aAttack && !this.aPassedBy; this.escaping = this.aEscape;
    // (Steering keeps its aim clear of cars beside it, never past the road
    // for one; the rest is the bias's job.)
    this.gLo = Math.min(carLo, this.tHigh); this.gHi = Math.max(carHi, this.aPassLo);
    this.besideLo = this.aBesideLo; this.besideHi = this.aBesideHi; this.squeezed = this.aSqueezed; this.decel = this.aDecel; this.obstacle = this.obstacleRoom; this.obstacleNear = this.aObstacle;
    if (this.aYield && !this.blocks) this.want = Math.min(Math.max(this.want + Math.sign(this.aYield), this.cLo), this.cHi);
    // Never aimed past the room a pass may use over the centre line.
    this.want = Math.max(this.want, this.obstacleRoom ? this.aPassLo - 1.5 : this.aPassLo);
  }

  // The pass under way is given up. Once committed (out of line within two
  // lengths of the other car, or alongside), wait before the next try on
  // that car (5 s; 1.5 s round a slow car), and then try its other side
  // first.
  abort() {
    const slot = this.passSlot;
    if (slot >= 0 && this.seenS[slot] - this.tS < 2 * LENGTH && Math.abs(this.seenOffset[slot] - this.tOff) > 1.5) {
      const slow = this.seenHeld[slot] > SLOW_AFTER;
      this.abortSlot = slot; this.abortSide = this.passSide; this.abortWait = slow ? 1.5 : 5; this.abortBan = slow ? 3 : 8;
    }
    this.passSlot = -1; this.passSide = 0; this.passTime = 0; this.lunge = 0; this.slowPass = false;
  }

  // The slot that keeps what this driver knows of field entry o (index k):
  // by its id, else the entry itself, else the car last seen nearest where
  // the entry is now (see the field contract at the top). A car new to the
  // driver, or whose s has jumped, is read afresh.
  track(o, k) {
    const id = o.id, key = id !== undefined ? id : o, keys = this.slotKey, now = this.go;
    let slot = this.slotHint[k], fresh = false;
    if (keys[slot] !== key || this.slotStep[slot] === this.steps) {
      slot = -1;
      for (let i = 0; i < FIELD; i++) if (keys[i] === key && this.slotStep[i] !== this.steps) { slot = i; break; }
      if (slot < 0 && id === undefined) slot = this.nearestSlot(o);
      if (slot < 0) { slot = this.oldestSlot(); fresh = true; }
      keys[slot] = key; this.slotHint[k] = slot;
    }
    const since = now - this.slotSeen[slot];
    if (!fresh && Math.abs(o.s - this.seenS[slot] - this.seenSpeed[slot] * since) > 8 + 2 * since) fresh = true; // (a jump: respawned, reset)
    this.slotStep[slot] = this.steps; this.slotSeen[slot] = now; this.seenS[slot] = o.s;
    if (fresh) { this.readAfresh(o, slot); return slot; }
    this.estimate(o, slot);
    return slot;
  }

  // An entry with no id and a new object: the car not yet read this step
  // that was last seen nearest to it (within 3 m along, 1.5 m across, and
  // seen in the last 0.25 s).
  nearestSlot(o) {
    let best = -1, bestD = 3;
    for (let i = 0; i < FIELD; i++) {
      const since = this.go - this.slotSeen[i];
      if (this.slotKey[i] === undefined || this.slotStep[i] === this.steps || since > .25) continue;
      const d = Math.abs(o.s - this.seenS[i] - this.seenSpeed[i] * since);
      if (d < bestD && Math.abs(o.offset - this.seenOffset[i]) < 1.5) { bestD = d; best = i; }
    }
    return best;
  }

  // The slot read longest ago (not this step).
  oldestSlot() {
    let best = 0, oldest = Infinity;
    for (let i = 0; i < FIELD; i++) if (this.slotStep[i] !== this.steps && this.slotSeen[i] < oldest) { oldest = this.slotSeen[i]; best = i; }
    return best;
  }

  readAfresh(o, slot) {
    this.seenLat[slot] = this.seenDecel[slot] = this.seenAge[slot] = this.seenHeld[slot] = this.seenBraking[slot] = 0;
    this.seenSmooth[slot] = this.seenOffset[slot] = this.seenLow[slot] = this.seenHigh[slot] = o.offset; this.seenSpeed[slot] = this.seenPace[slot] = o.speed;
  }

  // Sideways speed and deceleration, smoothed, from each fresh reading (the
  // race may refresh the field once a frame rather than every step); its
  // pace over the last few seconds; the band of offsets it has wandered in
  // lately (each edge closing in at WANDER_FADE); how long it has been braking.
  estimate(o, slot) {
    const step = this.tStep, seenLat = this.seenLat, seenDecel = this.seenDecel;
    this.seenPace[slot] += (o.speed - this.seenPace[slot]) * step / 3;
    this.seenSmooth[slot] += (o.offset - this.seenSmooth[slot]) * step / .3;
    this.seenLow[slot] = Math.min(o.offset, this.seenLow[slot] + WANDER_FADE * step);
    this.seenHigh[slot] = Math.max(o.offset, this.seenHigh[slot] - WANDER_FADE * step);
    const age = this.seenAge[slot] += step;
    if (o.offset !== this.seenOffset[slot] || o.speed !== this.seenSpeed[slot] || age > .05) {
      const steps = age / step;
      seenLat[slot] += ((o.offset - this.seenOffset[slot]) / age - seenLat[slot]) * (1 - Math.pow(.9, steps));
      seenDecel[slot] += ((this.seenSpeed[slot] - o.speed) / age - seenDecel[slot]) * (1 - Math.pow(.85, steps));
      this.seenAge[slot] = 0; this.seenOffset[slot] = o.offset; this.seenSpeed[slot] = o.speed;
    }
    this.seenBraking[slot] = seenDecel[slot] > 2 ? this.seenBraking[slot] + step : 0;
  }

  // The deceleration this driver acts on for the car in `slot` (into
  // this.braking): none until it has been braking for this driver's
  // reaction time, unless it would close the gap `clear` within SHIELD_NOW
  // (then at once). (A field, not a return value: see control.)
  perceive(slot, clear) {
    const decel = Math.max(0, this.seenDecel[slot]), closing = this.tV - this.seenSpeed[slot];
    this.braking = this.seenBraking[slot] >= this.level.react || closing * SHIELD_NOW + .5 * decel * SHIELD_NOW * SHIELD_NOW > clear ? decel : 0;
  }

  // One other car, entry k: how it is moving (track), then the shield, and
  // whether it is behind, beside or ahead. Accumulates into a*.
  readCar(o, k) {
    // (An entry not yet placed, or garbled, is not a car: NaN or ±Infinity.)
    if (!(o.s - o.s === 0 && o.offset - o.offset === 0 && o.speed - o.speed === 0)) return;
    const slot = this.fieldSlot[k] = this.track(o, k);
    const gap = o.s - this.tS, len = .5 * ((o.length || LENGTH) + LENGTH);
    if (gap > this.tHorizon || gap < -len - 25) return;
    if (gap > -len) this.shield(o, slot);
    if (gap < -len - PASSED) this.behind(o, slot);
    // (A car more than half a length ahead and in line is a car ahead.)
    else if (gap < len + BESIDE && !(gap > HALF_CAR * len && Math.abs(o.offset - this.tOff) < (o.half || HALF) + HALF + .1)) { this.beside(o, slot); this.besideCar[this.besides++] = k; }
    else this.ahead(o, k, slot);
  }

  // Shield: both boxes in road axes, each moving steadily: do they overlap
  // along and across at once within SHIELD_T? (A car wholly behind is the
  // other driver's business.) Then stop moving across towards it, and for
  // one in line ahead, or ahead and closing (the player: ahead by more
  // than a third of a car), brake to stop short of where it would stop.
  shield(o, slot) {
    const v = this.tV, gap = o.s - this.tS, len = .5 * ((o.length || LENGTH) + LENGTH), width = (o.half || HALF) + HALF;
    if (gap > 0) this.perceive(slot, gap - len); else this.braking = 0;
    const across = o.offset - this.tOff, lat = this.seenLat[slot], decel = this.braking;
    let t0 = 0, t1 = SHIELD_T, meet = true;
    // (Along the road, the car ahead's braking counts at its 0.6 s mean.)
    // (Across, a slow car being passed is given SLOW_ROOM, not the pad.)
    const rx = o.speed - v - .6 * decel, X = len + SHIELD_PAD, ry = lat - this.tLatMe, Y = width + (this.seenHeld[slot] > SLOW_AFTER ? .1 : SHIELD_PAD);
    if (Math.abs(rx) < 1e-6) meet = Math.abs(gap) < X;
    else { const a = (-X - gap) / rx, b = (X - gap) / rx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    if (Math.abs(ry) < 1e-6) meet = meet && Math.abs(across) < Y;
    else { const a = (-Y - across) / ry, b = (Y - across) / ry; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    if (!(meet && t0 < t1)) return;
    // (The player level beside is a threat across, not along: beside()
    // deals with it. Another AI anywhere ahead is braked for, as before.)
    if (gap > 0 && (Math.abs(across) < Y || (o.player ? gap > LEVEL * len : true) && v - o.speed > 1.5)) {
      // Stop short of where it would stop at the rate it is slowing.
      const brakeMe = .7 * ENVELOPE.brake, clear = Math.max(0, gap - len - 2), ratio = Math.min(Math.max(brakeMe / Math.max(1, decel), .5), 1.5);
      this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1.5), Math.sqrt(2 * brakeMe * clear + o.speed * o.speed * ratio));
    }
    // Side by side: stop moving across; move away from a car coming across.
    if (across > 0) { this.aBesideHi = true; if (lat < -.3) this.aHi = Math.min(this.aHi, this.tOff - .2); }
    else { this.aBesideLo = true; if (lat > .3) this.aLo = Math.max(this.aLo, this.tOff + .2); }
  }

  // Behind. A car just passed stays a wall on its side until it is well
  // back (no cutting across its nose), and a quicker one coming up to one
  // side is given room.
  behind(o, slot) {
    const room = .25 + (o.player ? PLAYER_ROOM : 0);
    const gap = o.s - this.tS, across = o.offset - this.tOff, width = (o.half || HALF) + HALF;
    this.seenHeld[slot] = 0;
    if (gap > -this.tBehind && Math.abs(across) > width - .2) {
      if (across > 0) this.aHi = Math.min(this.aHi, this.seenSmooth[slot] - width - room);
      else this.aLo = Math.max(this.aLo, this.seenSmooth[slot] + width + room);
    }
    if (o.speed > this.tV + .5 && Math.abs(across) > 1) this.aYield += across > 0 ? -1 : 1; // (summed: the field's order must not matter)
  }

  // Beside (from a length and a half behind our tail to just past our
  // nose). At least half alongside: owed a car's width and a margin (a slow
  // car being passed: a smaller margin, judged by the band it wanders in);
  // wholly behind our tail, only kept clear of. Squeezed (it comes across
  // into the room we need: then owed the full margin): by another AI (a
  // road narrowing), drop back hard unless all but clear ahead; by the
  // player, by position: behind it by more than a third of a car, brake
  // gently to drop in behind; level, lift a little and move away; ahead,
  // foot down and move away. With no room left either way the car keeps as
  // far from it as the road allows (traffic). Then the bend ahead, the grid
  // and a side-by-side going nowhere: tuck in or let it by.
  beside(o, slot) {
    const P = this.level, L = this.line, offset = this.tOff, v = this.tV;
    const gap = o.s - this.tS, len = .5 * ((o.length || LENGTH) + LENGTH), width = (o.half || HALF) + HALF, across = o.offset - offset;
    // Directly behind (mostly behind, and in line): its business.
    if (gap < -.8 * len && Math.abs(across) < width - .2) return;
    const lat = this.seenLat[slot], toward = across > 0 ? -lat : lat, slow = this.seenHeld[slot] > SLOW_AFTER;
    const margin = (slow ? SLOW_ROOM : P.room) + (o.player ? PLAYER_ROOM : 0);
    const room = width + this.tYawRoom + (gap > -len ? margin : .25 + (o.player ? PLAYER_ROOM : 0));
    // Room from where it steadily is, or where it is heading if clearly
    // moving across (a slow car: no further than the band it wanders in).
    const steady = this.seenSmooth[slot];
    let next = steady + (Math.abs(lat) > .5 ? Math.min(Math.max(lat * .6, -.8), .8) : 0);
    if (slow) next = Math.min(Math.max(next, this.seenLow[slot] - .2), this.seenHigh[slot] + .2);
    if (across > 0) {
      this.aHi = Math.min(this.aHi, Math.min(steady, next) - room); this.aBesideHi = true;
    } else {
      this.aLo = Math.max(this.aLo, Math.max(steady, next) + room); this.aBesideLo = true;
    }
    if (gap < 0 && gap > -len - .5) this.aPassedBy = true; // coming by on our flank
    // Coming across into the room we need.
    if (toward > .3 && gap < len + .5 && Math.abs(next - offset) < width + margin) {
      // (Full room from where it is heading, however far back it is.)
      if (across > 0) this.aHi = Math.min(this.aHi, next - width - this.tYawRoom - margin);
      else this.aLo = Math.max(this.aLo, next + width + this.tYawRoom + margin);
      this.aSqueezed = true;
      if (!o.player) {
        // Another AI drifting over (a road narrowing, a line swinging
        // across): the one behind drops back hard, the one ahead presses on
        // (both dropping back would slow side by side to a crawl).
        if (gap > 0) { this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 4)); this.aDecel = Math.max(this.aDecel, 7); }
        else this.aPress = true;
      } else if (gap > LEVEL * len) this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 2, v - 2.5)); // (the speed loop: about 4 m/s² at most)
      else if (gap > -LEVEL * len) this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1.5));
      else this.aEscape = true;
    }
    // Behind it by more than a third of a car with a bend's turn-in under
    // 1.5 s away (a move up the inside: under 0.8 s and half a car), or just
    // off the grid: brake and tuck in behind it.
    // (A bend that slows this car to the other's speed, that is: one this
    // car takes quicker anyway is no reason to give way.)
    if ((this.lunge ? this.tTurnIn < .8 && gap > HALF_CAR * len : this.tTurnIn < TUCK_T && gap > LEVEL * len) && this.bendV < o.speed + 1) {
      this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 2)); this.aTuck = true;
    } else if (this.tEarly && gap > LEVEL * len && Math.abs(across) > 1.5) this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1));
    // On the straight, a side-by-side that is not going anywhere is
    // settled: behind by a third of a car and not passing it (or passing
    // it and losing ground), or about level (P.yieldAt) with a quicker car
    // it is not passing, it lifts and lets the other car by.
    else if (!this.tEarly && (this.passSlot !== slot ? gap > LEVEL * len && v < o.speed + .5 || gap > P.yieldAt * len && o.speed > v + .3 : gap > LEVEL * len && v < o.speed - .3)) this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1.5));
    // Its nose at the other's tail and not a full width clear of it: that is
    // following, not side by side. Two cars braking together close up as they
    // slow, so it keeps a gap.
    if (this.passSlot !== slot && gap > .8 * len && gap < len + 1.5 && Math.abs(across) < width + P.room)
      this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1 - 2 * Math.min(Math.max(len + 1 - gap, 0), 1.5)));
  }

  // What the cars beside it call for once all are known (its own function:
  // more in traffic() and V8 boxes the doubles there).
  settle(field) {
    // Out of the room the cars beside it leave: squeezed. What the room left
    // calls for waits until every car has been read, so the field's order
    // does not matter.
    if (this.aBesideHi && this.tOff > this.aHi || this.aBesideLo && this.tOff < this.aLo) this.aSqueezed = true;
    const L = this.line, v = this.tV, passLo = L.passLo[this.tJ];
    for (let b = 0; b < this.besides; b++) {
      const o = field[this.besideCar[b]], slot = this.fieldSlot[this.besideCar[b]], gap = o.s - this.tS, len = .5 * ((o.length || LENGTH) + LENGTH), across = o.offset - this.tOff;
      const toward = this.seenLat[slot] * (across > 0 ? -1 : 1); // (not a choice of two doubles: V8 boxes that here)
      // No room left beside it, the road ahead included (it narrows, say):
      // the car behind gives the place up (beside the player, level lifts too);
      // ahead holds on. Hardly alongside (its nose at the other's rear wheels),
      // it does so while there is still room to aim for: two cars squeezed
      // into a bend side by side brake alike and drift together.
      const spare = Math.min(this.aHi, L.narrow[this.tJ]) - Math.max(this.aLo, passLo);
      if (spare < .1 || gap > .7 * len && spare < EDGE + .3) {
        if (gap > 0) this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 3));
        else if (o.player && gap > -LEVEL * len) this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1.5));
      }
      // Pushed to the edge of what it may use, by a car still coming: brake
      // properly and let it have the place, not just lift.
      if (toward > .3 && gap > 0 && Math.max(this.aLo, passLo + EDGE) > this.aHi) {
        this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 4));
        if (v > o.speed - 3) this.aDecel = Math.max(this.aDecel, 6);
      }
    }
  }

  // Ahead (or nose to its tail). In our lane and braking: as hard as it
  // takes not to close on it, assuming it goes on braking for BRAKE_AHEAD
  // seconds more (a lift is not a stop; a car braking on is re-read every
  // step). Then: follow it, or a band of offsets it blocks for a pass.
  ahead(o, k, slot) {
    const P = this.level, L = this.line, v = this.tV, offset = this.tOff;
    const gap = o.s - this.tS, len = .5 * ((o.length || LENGTH) + LENGTH), width = (o.half || HALF) + HALF, across = o.offset - offset;
    const lat = this.seenLat[slot], extra = o.player ? PLAYER_ROOM : 0, pace = this.seenPace[slot];
    const clear = gap - len, closing = v - o.speed;
    this.perceive(slot, clear);
    const decel = this.braking;
    if (Math.abs(across) < width + .3 && decel > 2) {
      const end = Math.max(0, o.speed - decel * BRAKE_AHEAD), drop = o.speed - end;
      if (v > end) {
        const room = clear - Math.min(2, .5 * Math.max(0, clear)) + drop * drop / (2 * decel);
        this.aDecel = Math.max(this.aDecel, (v - end) * (v - end) / (2 * Math.max(.5, room)));
      }
    }
    // Under 1.5 m from its tail: back off firmly. (Following at its speed is
    // not enough while it slows for a bend: the gap closes with the speed.)
    if (clear < 1.5 && !this.passing && Math.abs(across) < width + .25 && this.go > 8)
      this.aFollow = Math.min(this.aFollow, Math.max(0, o.speed - 1 - 2 * Math.min(1.5 - clear, 1.5)));
    const keep = 1.5 + v * (P.react + (P.gap - P.react) * Math.min(Math.max(v / 30, 0), 1));
    // Stopped or crawling in the road: an obstacle to go round, whatever
    // the road ahead does.
    const obstacle = o.speed < 3 && pace < 6 && this.go > 8; // (not the grid)
    // Held up: behind a car that has been going slower than this one wants
    // (over a few seconds, not a moment). Then it follows close, ready to
    // pass, and within about a second it looks for a way by. Behind one
    // well slower (SLOW_PACE) for SLOW_AFTER seconds: a slow car, passed by
    // the band it wanders in, with less room and no wait for a runway.
    const quicker = this.own - o.speed > .1 && this.own - pace > .1;
    const heldUp = quicker && clear < v + 6;
    if (heldUp) this.aAttack = true;
    if (this.ownTop - pace > SLOW_PACE * this.ownTop && clear < 2 * v + 10) this.seenHeld[slot] += this.tStep;
    else this.seenHeld[slot] = Math.max(0, this.seenHeld[slot] - this.tStep);
    const slow = this.seenHeld[slot] > SLOW_AFTER;
    if (!(closing > .7 && clear < 3 * closing + keep) && !heldUp && !obstacle) {
      // Not worth a pass yet: follow it if it is in the way.
      if (Math.abs(across) < width + .25 + Math.abs(Math.min(Math.max(lat * .6, -.8), .8))) {
        const spare = clear - (quicker ? 1.5 + v * P.react : keep); // as follow(), written out: see control
        this.aFollow = Math.min(this.aFollow, spare > 0 ? Math.sqrt(o.speed * o.speed + 12 * spare) : Math.max(0, o.speed + Math.max(-OPEN_UP, OPEN_RATE * spare)));
      }
      return;
    }
    // Where it will be when this car gets there, and the band of offsets it
    // blocks; how far across this car can move before it arrives (an
    // obstacle: as far as it likes, slowing down for it as need be). A
    // slow car: the band it has wandered in lately, the margin small. Blocked behind a stopped car, the last tries leave less room.
    const b = this.blocks++, t = Math.min(.8, Math.max(0, clear) / Math.max(.5, closing));
    const theirs = o.offset + Math.min(Math.max(lat * t, -.8), .8);
    if (slow) {
      const sep = width + SLOW_ROOM + .4 * extra; // (from the edge of its wander: more would leave no way by at all)
      this.blockLo[b] = Math.min(this.seenLow[slot], o.offset) - sep;
      this.blockHi[b] = Math.max(this.seenHigh[slot], o.offset) + sep;
    } else {
      const sep = width + (obstacle && this.blockedT > BLOCKED_AFTER ? TIGHT_ROOM : P.room + extra);
      this.blockLo[b] = Math.min(o.offset, theirs) - sep;
      this.blockHi[b] = Math.max(o.offset, theirs) + sep;
    }
    this.blockReach[b] = obstacle ? 1e9 : closing > .5 ? .3 + P.swerve * Math.max(0, clear) / closing : 1e9;
    this.blockCar[b] = k; this.blockSlot[b] = slot; this.blockSlow[b] = obstacle ? 1 : slow ? 2 : 0;
    if (obstacle && clear < 40) this.aObstacle = true;
    // The road there (passes may borrow up to 1 m over the centre line where
    // there is no median; towards the barrier, no further than the
    // narrowest it gets in the 40 m past that car).
    const f = stationOf(o.s, this.top);
    this.aPassLo = Math.max(this.aPassLo, at(L.passLo, f)); this.aRoadHi = Math.min(this.aRoadHi, at(L.narrow, f));
  }

  // The pass: the free gap between the blocked bands that costs least, that
  // this car can reach in time and that it can finish where it is going,
  // or staying behind; then follow every blocked car still in the way.
  // Sets cLo..cHi, passing and the lunge (metres of later braking).
  planPass(field) {
    const L = this.line, P = this.level, top = this.top, s = this.tS, v = this.tV, offset = this.tOff, j = this.tJ, blocks = this.blocks, step = this.tStep;
    const blockLo = this.blockLo, blockHi = this.blockHi, blockReach = this.blockReach, blockCar = this.blockCar, blockSlow = this.blockSlow;
    // A pass may use the road the whole way past the cars it passes
    // (towards the barrier, no further than the narrowest it gets in 40 m;
    // round a stopped car, up to 2.5 m over the centre line, never across
    // a median).
    // (The centre-line side's limit is for the car, not its aim: the aim
    // keeps EDGE inside it.)
    const pLo = Math.max(this.aLo, this.aPassLo + (this.obstacleRoom ? -1.5 : blockSlow[0] && blocks === 1 ? EDGE * .6 : EDGE)), pHi = Math.min(this.aHi, this.aRoadHi, L.narrow[j]);
    // A pass is of the car right ahead (and any too close in front of it to
    // slot in behind): those go first, `wall` of them. The cars further up
    // the queue are followed, not passed in the same move.
    let first = Infinity, wall = 0;
    for (let b = 0; b < blocks; b++) first = Math.min(first, field[blockCar[b]].s);
    for (let b = 0; b < blocks; b++) if (field[blockCar[b]].s - first < SLOT) { if (b !== wall) this.swapBlocks(b, wall); wall++; }
    // Sort the intervals (a handful: insertion sort), then walk the gaps.
    for (let a = 1; a < wall; a++) for (let b = a; b > 0 && blockLo[b] < blockLo[b - 1]; b--) this.swapBlocks(b, b - 1);
    let reach = 1e9, near = 0;
    for (let b = 0; b < wall; b++) {
      reach = Math.min(reach, blockReach[b]);
      if (field[blockCar[near]].s > field[blockCar[b]].s) near = b;
    }
    // In a bend a pass goes up the inside; over the centre line costs.
    const bendK = at(this.bendK, stationOf(s + v, top)), line = this.want, here = this.bias + this.base, roadLo = L.lo[j];
    // The pass under way keeps its side (no dithering): the nearest car
    // blocked is the one being passed.
    // (Stopped: an obstacle; held: a slow car, passed without waiting for a
    // runway, by the band it wanders in.)
    const target = field[blockCar[near]], ts = this.blockSlot[near], stopped = blockSlow[near] === 1, held = blockSlow[near] === 2;
    const keep = this.passSlot === ts && this.passTime > 0 ? this.passSide : 0;
    // Pace in hand, steady: this car's open-road speed held up (with its
    // attack) against the other's pace over the last few seconds, not the
    // limit here (on a bend's exit that promises speed it never has).
    const edge = this.ownTop - (stopped ? target.speed : this.seenPace[ts]);
    // Started only if it can be finished (nose a car's length clear of the
    // other's) on the road ahead: station by station, this car's own speed
    // there (its attack on the open road) against the other's pace, never
    // more than 3% slower than this car in a bend, until the gain is made
    // or the other car would be as quick. Else close up, and make the move
    // as the next bend's braking zone comes, up its inside, braking later.
    // A stopped car is gone round on either side.
    const bend = this.nextBend(), gapAhead = target.s - s, alongside = Math.abs(gapAhead) < LENGTH + 1;
    let straight = held;
    if (!keep && !stopped && !held && edge > .5) {
      const theirs = this.ownTop - edge, k = this.skill * this.paceFactor, open = P.vmax * .97, profile = this.profile, last = L.n - 1;
      const need = gapAhead + 3 * LENGTH;
      let gain = 0;
      for (let i = j, n = 0; i < last && gain < need && n < 600; i++, n++) {
        const ours = profile[i] > open ? Math.min(this.ownTop, profile[i] * k * (1 + P.attack)) : profile[i] * k, them = Math.min(theirs, .97 * ours);
        if (ours < them + .3) break;
        gain += DS * (1 - them / ours);
      }
      straight = gain >= need;
    }
    const lungeSide = bend && !stopped && s > bend.entry - 3 * v && s < bend.turnIn - 10 && gapAhead - LENGTH < .4 * v + 1.5 ? bend.side : 0;
    const waiting = this.abortSlot === ts && this.abortWait > 0, banned = this.abortSlot === ts && this.abortBan > 0 ? this.abortSide : 0;
    let bestLo = 0, bestHi = 0, bestCost = keep ? Infinity : 1 + 4 * Math.max(0, edge), bestSide = 0, edgeLo = pLo;
    for (let b = 0; b <= wall; b++) {
      const lo = edgeLo, hi = b < wall ? Math.min(pHi, blockLo[b]) : pHi;
      if (b < wall) edgeLo = Math.max(edgeLo, blockHi[b]);
      // Too narrow, or too far across to get there in time (half the time
      // if the way there crosses another car's lane): not a gap.
      const move = Math.abs(Math.min(Math.max(offset, lo), hi) - offset);
      const crossing = b < wall ? offset > blockLo[b] : offset < (b ? blockHi[b - 1] : -1e9);
      if (hi - lo < (held ? .05 : .3) || move > (crossing ? .5 * reach : reach)) continue;
      const aim = Math.min(Math.max(line, lo), hi);
      const side = aim < target.offset - .5 ? -1 : aim > target.offset + .5 ? 1 : 0;
      if (side && side !== keep) {
        if (stopped ? false : this.tEarly || waiting || side === banned) continue;
        if (!(stopped || alongside || straight || side === lungeSide)) continue;
      }
      // (Round the outside of a slow car costs little.)
      const outside = Math.abs(bendK) > 1 / 250 ? Math.max(0, -Math.sign(bendK) * (aim - line)) : 0;
      const cost = move + .5 * Math.abs(aim - line) + .5 * Math.abs(Math.min(Math.max(here, lo), hi) - here) + 2 * Math.max(0, roadLo - aim) + (held ? .5 : 3) * outside
        - (keep && side === keep ? 2 : 0) - (side && side === -banned ? 1 : 0);
      if (cost < bestCost) { bestCost = cost; bestLo = lo; bestHi = hi; bestSide = side; }
    }
    if (bestHi > bestLo || bestSide) {
      this.cLo = bestLo; this.cHi = bestHi;
      const aim = Math.min(Math.max(line, bestLo), bestHi);
      this.passing = aim < line - .05 ? -1 : aim > line + .05 ? 1 : 0;
      if (bestSide) {
        // A move up the inside into the braking zone: brake 5-10 m later.
        if (bestSide === lungeSide && !straight && !alongside) this.lunge = 5 + 5 * (P.accel - .5) / .5;
        this.passSlot = ts; this.passSide = bestSide; this.passTime = 3; this.slowPass = held;
      }
    } else if (keep) this.abort(); // (no way by any more: give it up)
    if (this.passSlot !== ts) this.lunge = 0;
    this.passTime -= step;
    // Follow every blocking car this one would still hit going on as it is
    // (where it is heading if not passing); one in the way that it is
    // moving out round: no faster than lets it get out from behind it in
    // the room left (a stopped car: wait 7 m back if it cannot). A slow car
    // is in the way anywhere in the band it wanders in, and being passed,
    // clear once the bodies are 5 cm apart across.
    const lane = this.passing ? Math.min(Math.max(offset, Math.min(this.cLo, this.cHi)), this.cHi) : Math.min(Math.max(this.want, Math.min(this.cLo, this.cHi)), this.cHi);
    for (let b = 0; b < blocks; b++) {
      const o = field[blockCar[b]], slot = this.blockSlot[b], wanders = blockSlow[b] === 2 && !this.passing;
      const width = (o.half || HALF) + HALF + (blockSlow[b] === 2 && this.passing ? .05 : .25), drift = Math.min(Math.max(this.seenLat[slot] * .6, -.8), .8);
      const clear = o.s - s - .5 * ((o.length || LENGTH) + LENGTH);
      const lo = wanders ? this.seenLow[slot] : Math.min(o.offset, o.offset + drift), hi = wanders ? this.seenHigh[slot] : Math.max(o.offset, o.offset + drift);
      if (lane > lo - width && lane < hi + width) {
        this.aFollow = Math.min(this.aFollow, this.follow(o.speed, clear, blockSlow[b] === 1 ? Math.max(7, 1.5 + v * P.react) : 1.5 + v * P.react));
      } else if (Math.abs(offset - o.offset) < width) {
        const out = width - Math.abs(offset - o.offset), by = out / Math.max(.6, Math.min(1.5 * P.swerve, .45 * v));
        this.aFollow = Math.min(this.aFollow, o.speed + Math.max(0, clear - 1) / by);
      }
    }
  }

  swapBlocks(a, b) {
    for (let k = 0; k < this.blockLists.length; k++) { const list = this.blockLists[k], x = list[a]; list[a] = list[b]; list[b] = x; }
  }

  // The fastest this car may go `clear` metres behind a car at `speed`:
  // able to brake to its speed inside the gap; inside `keep` (a car cut in
  // close, say), a little under its speed until the gap opens again, not a
  // stop. (Closing fast, the shield and the braking-car rule act first.)
  follow(speed, clear, keep) {
    const spare = clear - keep;
    return spare > 0 ? Math.sqrt(speed * speed + 12 * spare) : Math.max(0, speed + Math.max(-OPEN_UP, OPEN_RATE * spare));
  }

  // Never past the barrier side of the safe band, even mid-mistake: a car
  // heading there (along its path, or straight at the barrier whatever the
  // path does) is saved: brakes, the mistake over (its wide line easing
  // off), pulled back inside the band ahead.
  barrierSave() {
    const d = this.drive, L = this.line, s = d.s, v = Math.max(0, d.speed), offset = d.offset, top = this.top;
    const j = Math.min(Math.max(Math.round(s / DS), 1), L.n - 2), path = this.path;
    const slope = (path[j + 1] - path[j - 1]) / (2 * DS);
    const reach = offset + Math.sin(d.relativeYaw - slope) * v * .6;
    // (The barrier where the car will be in half a second: the road may widen.)
    const wall = offset + Math.sin(d.relativeYaw) * v * .5 > L.width[Math.min(Math.round((s + .5 * v) / DS), L.n - 1)] - .94 - .15;
    const off = reach > L.hi[j] + .25 || reach < L.passLo[j] - .6;
    if ((off || wall) && v > 12) {
      if (this.mistake) { this.wideKeep = this.outward; this.mistake = NONE; this.outward = this.late = 0; this.saves++; }
      if (reach > L.hi[j] || wall) this.want = Math.min(this.want, L.narrow[j] - .3);
      this.target = Math.min(this.target, v - (off ? 3 : 1.5));
    }
  }

  // The bias off the line: towards the wanted offset inside the corridor,
  // critically damped (about a second; quicker passing or giving room),
  // no faster across than about 3.5° to the road, half that braking hard
  // (not when squeezed: then it moves away at full rate). Beside a car it
  // only ever moves away from it, and slowly: two cars reacting to each
  // other must not set each other swaying. Never past the safe band
  // towards the barrier. Not passing (or squeezed), it stays on its own
  // side of the centre line.
  moveBias(step) {
    const d = this.drive, v = Math.max(0, d.speed), base = this.base, L = this.line;
    let desired = Math.min(Math.max(this.want, this.cLo), this.cHi) - base;
    const j = Math.min(Math.max(Math.round(d.s / DS), 0), L.n - 1);
    // (The road's safe band towards the barrier, as traffic() bounds it.)
    const top = Math.max(L.narrow[j], Math.min(L.hi[j], base)) - base;
    if (this.besideHi) desired = Math.min(desired, this.bias);
    if (this.besideLo) desired = Math.max(desired, this.bias);
    const beside = this.besideHi || this.besideLo;
    const w = this.squeezed ? 2.2 : beside ? 1.2 : this.passing ? 1.6 : 1;
    const cap = Math.min(2.5, .06 * Math.max(v, 10)) * (this.squeezed ? 1.25 : 1) * (this.brake > .4 && !this.passing && !this.squeezed ? .5 : 1);
    this.biasRate = Math.min(Math.max(this.biasRate + (w * w * (desired - this.bias) - 2 * w * this.biasRate) * step, -cap), cap);
    this.bias += this.biasRate * step;
    if (!this.passing && !this.squeezed && !this.obstacle) {
      const lo = L.lo[j] - base;
      if (this.bias < lo) { this.bias = lo; if (this.biasRate < 0) this.biasRate = 0; }
    }
    // Never aimed past the safe band, however the bias got there (a pass
    // out wide where the road then narrows).
    if (this.bias > top) { this.bias = top; if (this.biasRate > 0) this.biasRate = 0; }
  }

  // Pure pursuit on the line shifted by the bias, through a model of how
  // much lock the Z4 needs for a curvature.
  steering(step) {
    const d = this.drive, L = this.line, top = this.top, s = d.s, v = Math.max(0, d.speed), offset = d.offset;
    // (Dodging a stopped car it aims nearer: the far aim turns in too late.)
    const look = Math.min(Math.max(v * (this.obstacle ? .5 : .75), 7), 32);
    const f = stationOf(s + look, top), g = stationOf(s, top);
    // (The stations read by hand: this runs every step and V8 inlines only
    // so many helpers into one function; past that a returned double is
    // boxed.)
    const i = f | 0, u = f - i, k = g | 0, w = g - k, cx = L.cx, cy = L.cy, nx = L.nx, ny = L.ny;
    // The goal stays on the right side of the centre line unless passing
    // (then at most a metre over, less in a tight bend, where the car cuts
    // in towards the goal), and in the corridor the other cars leave.
    // (Whole stations: the limits need no interpolating.)
    let lo = L.passLo[i];
    if (this.obstacle) lo -= 1.5;
    else if (!this.passing && !this.squeezed) lo = Math.max(lo, L.lo[i]);
    else lo += Math.abs(this.bendK[i]) > TIGHT_BEND ? EDGE + .3 : EDGE;
    // (Cutting in past that limit, as a car does in a hairpin, the goal
    // moves out by twice the excess.)
    const limit = this.obstacle ? lo : this.passing || this.squeezed ? L.passLo[k] + EDGE : L.lo[k] - .2;
    // (Or heading there: judged where it will be in EDGE_T s, so a quick move
    // away from another car is caught before the centre line, not past it.)
    const drift = this.obstacle ? 0 : v * Math.sin(d.relativeYaw) * EDGE_T, soon = drift < 0 ? offset + drift : offset;
    if (soon < limit) lo += 2 * (limit - soon);
    let goal = Math.min(Math.max(at(this.path, f) + this.bias, lo), at(L.hi, f));
    if (this.gLo < this.gHi) goal = Math.min(Math.max(goal, this.gLo), this.gHi);
    // (Cars on both sides and too little room between them: the middle, never
    // away from one into the other.)
    else goal = Math.min(Math.max(.5 * (this.gLo + this.gHi), lo), at(L.hi, f));
    // (Inside the room of a car beside, as when cutting in through a bend:
    // the goal moves away as well, building up over half a second or so: a
    // dodge at full lock overshoots.)
    // Judged, too, where the car will be in EDGE_T s.
    const high = drift > 0 ? offset + drift : offset, low = soon;
    const pinned = this.gLo > this.gHi;
    const inside = pinned ? 0 : this.besideHi && high > this.gHi ? this.gHi - high : this.besideLo && low < this.gLo ? (L.hi[k] - offset > 2 ? .6 : .3) * (this.gLo - low) : 0; // (gently towards the barrier when near it)
    this.push += Math.min(Math.max(PUSH * Math.min(Math.max(PUSH_GAIN * inside, -1), 1) - this.push, -PUSH_RATE * step), PUSH_RATE * step);
    if (this.push) goal = Math.min(Math.max(goal + this.push, lo), at(L.hi, f));
    // (Whatever presses from the other side, never aimed over the centre line
    // by more than a pass may use.)
    if (!this.obstacle && soon < L.passLo[k] + 2 * EDGE) goal = Math.max(goal, Math.min(at(L.hi, f), L.passLo[i] + EDGE * .6 + Math.max(0, L.passLo[k] + EDGE * .6 - soon)));
    // (Going round a car and already in the gap chosen (or near it, round
    // a slow car), or round a stopped one, the aim stays in it: the bias
    // alone is too slow to hold it there when the line itself swings across.)
    const near = this.slowPass ? 1 : .3;
    if (this.passing && (this.obstacleNear || offset > this.cLo - near && offset < this.cHi + near)) goal = Math.min(Math.max(goal, Math.min(this.cLo, this.cHi)), this.cHi);
    const gx = cx[i] + (cx[i + 1] - cx[i]) * u + (nx[i] + (nx[i + 1] - nx[i]) * u) * goal;
    const gy = cy[i] + (cy[i + 1] - cy[i]) * u + (ny[i] + (ny[i + 1] - ny[i]) * u) * goal;
    const road = at(L.heading, g);
    const dx = gx - (cx[k] + (cx[k + 1] - cx[k]) * w) + Math.sin(road) * offset, dy = gy - (cy[k] + (cy[k + 1] - cy[k]) * w) - Math.cos(road) * offset;
    const alpha = wrap(Math.atan2(dy, dx) - road - d.relativeYaw);
    // (Pointing well away from the goal, after a spin: full lock towards it.)
    const curvature = Math.abs(alpha) > 1.2 ? Math.sign(alpha) * .2 : 2 * Math.sin(alpha) / Math.max(3, Math.sqrt(dx * dx + dy * dy));
    // Road-wheel angle for that curvature. The Z4 understeers more with
    // speed and near the limit (measured steady state: about twice the
    // kinematic angle at 35 m/s), so the feedforward carries that and a slow
    // yaw-rate loop trims what is left.
    const ay = Math.min(1.1, Math.abs(curvature) * v * v / (G * this.mu)), over = Math.max(0, ay - .75), vs = Math.max(0, v - 14);
    const angle = Math.atan(WHEELBASE * curvature) * (1 + .016 * vs + .0015 * vs * vs) * (1 + .15 * ay * ay + 6 * over * over);
    const yawError = v * curvature - d.yawRate;
    this.integral = Math.min(Math.max(this.integral + yawError * step * .02, -.02), .02);
    const input = Math.min(Math.max((angle + this.integral + .006 * yawError) / at(this.lock, Math.min(Math.max(v * 2, 0), 159.99)), -1), 1);
    // Hands: smoothed over 50 ms, at most three full inputs a second.
    this.steer += Math.min(Math.max((input - this.steer) * Math.min(1, step / .05), -3 * step), 3 * step);
  }

  // The acceleration wanted (into this.need): feedforward from the speed
  // limit ahead plus a speed loop on the target, under the follow cap.
  demand() {
    const d = this.drive, L = this.line, s = d.s, v = Math.max(0, d.speed);
    const target = this.target = Math.min(this.target, this.followV);
    // (No feedforward while held below the limit by a car or a mistake.)
    const ahead = this.speedAt(s + v * .9);
    const feed = target < this.speedAt(s + v * .25) - .5 ? 0 : Math.min(Math.max((ahead * ahead - v * v) / 2 / Math.max(4, v * .9), -12), 6);
    this.coast = .40 + .00022 * v * v; // as coastAt
    this.need = .4 * feed + 1.6 * (target - v) + this.coast + G * L.grade[Math.min(Math.max(Math.round(s / DS), 0), L.n - 1)];
  }

  // Pedals: from the demand, with feet that move at a finite speed and
  // never press both pedals.
  pedals(step) {
    this.demand();
    const d = this.drive, P = this.level, s = d.s, v = Math.max(0, d.speed), bend = this.nextBend(), target = this.target, need = this.need, coast = this.coast;
    let throttle = 0, brake = 0;
    // Well below the speed wanted (the launch, a slow car gone): foot down,
    // as a person does, but not while the car is sliding.
    // Off the line it stays floored unless the car ahead needs braking for.
    const sliding = Math.abs(d.lateral || 0) > .5 || Math.abs(d.rearSlipAngle || 0) > .08;
    const full = at(FULL, Math.min(Math.max(v, 0), 69.99));
    if (!sliding && (target - v > 4 + .1 * v || (this.go < 6 && v < 18 && target > v + 1))) throttle = 1;
    else if (need > 0) throttle = Math.min(Math.max(need / Math.max(1, full + coast), 0), 1)
      * (bend && s > bend.apex && s < bend.exit ? P.accel : 1);
    else if (need < -1) brake = Math.min(Math.max(-need / ENVELOPE.brake, 0), 1);
    // (Gathering up a wide exit is a lift, not a brake, unless following.)
    if (this.slack > 0 && this.mistake === WIDE && this.followV > v) brake = 0;
    // The car ahead braking hard: as hard as it takes to stop short of it.
    if (this.decel > 3) { throttle = 0; brake = Math.max(brake, Math.min(Math.max(1.15 * this.decel / ENVELOPE.brake, 0), 1)); }
    // Told to stop (a car stopped ahead): stop, and stay stopped.
    if (target < .5 && v < 4) { throttle = 0; brake = Math.max(brake, .5); }
    // A lockup comes as the brakes go on, a lift as the throttle does.
    if ((this.pending === LOCKUP && brake > .25) || (this.pending === LIFT && throttle > .35 && v > 12)) this.begin();
    if (this.lift || this.mistake === LIFT && this.mistakeT < .1) throttle = 0;
    if (this.mistake === LOCKUP && this.mistakeT < .45) { brake = 1; throttle = 0; }
    // Inside the friction circle: no more drive than the rear can take with
    // the cornering it is doing (or any, sliding).
    const grip = .95 * G * this.mu, ay = Math.abs(v * d.yawRate) / grip;
    if (ay > .3 || sliding) throttle = Math.min(throttle, Math.max(sliding ? .1 : .2, grip * Math.sqrt(Math.max(0, 1 - ay * ay)) / full));
    // Out of its room in a bend and still running towards the car beside: off
    // the throttle, which tightens the line.
    if (ay > .3 && this.squeezed && (this.besideHi && d.offset > this.gHi + .3 && d.relativeYaw > 0 || this.besideLo && d.offset < this.gLo - .3 && d.relativeYaw < 0)) throttle = 0;
    // (Wet: the foot also stays inside what the bend leaves of the brakes.)
    if (this.mu < 1) brake = Math.min(brake, Math.max(.15, this.mu * Math.sqrt(Math.max(0, 1 - ay * ay))));
    // Pointing well off the road at a crawl: gentle throttle while it turns.
    if (Math.abs(d.relativeYaw) > 1.1 && v < 12) { throttle = Math.min(throttle, .35); if (v > 2) brake = 0; }
    this.throttle += Math.min(Math.max(throttle - this.throttle, -6 * step), 4 * step);
    this.brake += Math.min(Math.max(brake - this.brake, -8 * step), (this.mistake === LOCKUP ? 30 : 10) * step);
    if (this.brake > .05) this.throttle = Math.min(this.throttle, .1);
  }

  // Stuck: nose in the barrier, facing the wrong way, or pinned at a crawl.
  // Back out with the wheel turned to bring the nose round: stop, let the
  // brake go, then a fresh press at rest selects R and drives it (z4.js);
  // then drive on (several legs if need be). Merely held up, creep.
  // (After build c's unstick.)
  unstick(step) {
    const d = this.drive, yaw = Math.abs(d.relativeYaw), v = d.speed;
    this.slow = Math.abs(v) < 2 && this.go > 3 ? this.slow + step : 0;
    // Held at a standstill behind a car for 2 s (stopped in the road, or
    // too close to get round): back up 3 m, nose turning to the free side.
    // (Boxed in with no gap to take, it waits instead.)
    this.held = Math.abs(v) < 1 && this.followV < 1 && this.passing && this.go > 3 && !this.backT ? this.held + step : 0;
    // Sat behind a stopped car with no way round for BLOCKED_AFTER s:
    // blocked (debug.blocked), and ahead() leaves less room to try again.
    this.blockedT = this.obstacleNear && Math.abs(v) < 1 && this.followV < 1 ? this.blockedT + step : v > 3 ? 0 : this.blockedT;
    if (this.held > 2) {
      this.backT = step; this.backPhase = 0; this.backFrom = d.s; this.held = 0;
      this.backSide = this.passing || (this.want < d.offset ? -1 : 1);
    }
    if (!this.backT && ((this.slow > 1.2 && (yaw > .6 || d.onEdge)) || (this.slow > .5 && yaw > Math.PI / 2) || (yaw > 2.2 && Math.abs(v) < 3 && this.go > .5)))
      this.backT = step, this.backPhase = 0;
    if (!this.backT) {
      if (this.slow > 1.5 && this.followV > 3) { this.brake = 0; this.throttle = Math.max(this.throttle, .4); }
      return;
    }
    const t = this.backT += step, side = d.relativeYaw < 0 ? -1 : 1, held = this.backFrom === this.backFrom;
    // Legs as in a three-point turn: back with the wheel one way, forward
    // with it the other, until the nose points down the road.
    const ease = 1 - Math.exp(-step / .1);
    if (this.backPhase === 3) { // forward, turning the nose towards the road
      this.throttle = .35; this.brake = 0; this.steer += (-side - this.steer) * ease;
      if (yaw < 1) { this.backT = 0; this.slow = 0; this.backFrom = NaN; return; } // (normal driving takes it from here)
      if (t > 4 || (t > .6 && d.onEdge)) { this.backPhase = 0; this.backT = step; }
      return;
    }
    this.steer += ((held ? -.5 * this.backSide : side) - this.steer) * ease;
    if (this.backPhase === 0) { // to a stop (in R the accelerator stops it)
      this.throttle = v < -.05 ? .3 : 0; this.brake = v < -.05 ? 0 : .6;
      if (Math.abs(v) < .05 || t > 3) { this.backPhase = 1; this.backT = step; }
    } else if (this.backPhase === 1) { // off the pedals a moment
      this.throttle = this.brake = 0;
      if (t > .3) { this.backPhase = 2; this.backT = step; }
    } else { // reversing: the brake drives it
      this.throttle = 0; this.brake = .3;
      // (Ends before the tail reaches the barrier: where it is in 0.8 s.)
      const edge = (d.courseWidth ? d.courseWidth(d.s) : 6.5) - 1.3, tail = d.offset + v * Math.sin(d.relativeYaw) * .8;
      if (held ? d.s < this.backFrom - 3 || t > 4 : t > 1 && yaw < 1) { this.backT = 0; this.slow = 0; this.brake = 0; this.throttle = .3; this.backFrom = NaN; }
      else if (t > 3 || (t > .6 && (d.onEdge || Math.abs(tail) > edge))) { this.backPhase = 3; this.backT = step; this.brake = 0; }
    }
  }
}
