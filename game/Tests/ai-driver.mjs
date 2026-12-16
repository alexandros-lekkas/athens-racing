// Rivals lane: the AI driver (Tools/ai-driver.js) on the real course.
// node game/Tests/ai-driver.mjs   (about 60 s on box; writes game/.scratch/ai/*.csv)
//
//  1. The module's copy of the car's envelope agrees with the car.
//  2. The racing line: built once, in time, inside the carriageway; passes
//     may borrow 1 m over the centre line only where there is no median.
//  3. Solo: each level, seeds 1..5, alone from the standing start (held on
//     the brake 1 s, then timed) to the finish, against the level's reference
//     run (Content/ghosts, scripted drivers kept only to calibrate the AI): total, kilometre splits, barrier contacts, stuck time,
//     steering smoothness, mistakes.
//  4. Fields: 7 AI (skills .965..1) and a scripted player (the benchmark
//     autopilot weaving ±1.5 m at 20 m/s) at the back of the grid; the
//     slowest car on pole and a random grid over 5 seeds each, with the
//     field refreshed every step and once a 60 Hz frame (every other step,
//     as the browser will); the quickest on pole once. Against settled
//     decision 17 (revised after AI round 3): random grid rank correlation
//     >= +0.7; slowest on pole >= 0, half the needed swaps, the fastest car
//     up 3 places and 4th or better, 80% of the pairs 2% or more apart put
//     in order; no car 1.5% or more quicker than the car ahead within 1.2 s
//     of it for over 60 s at a stretch, no stint in a train over 90 s;
//     time within 1.2 s behind a slower car a mean of 20% of the race at
//     most, 45% for any car (slowest on pole); passes (alongside: under a
//     car length apart along the road) a median of 8 s, 90% inside 15 s,
//     at most one abort per pass made. No car-to-car contact module here,
//     so oriented-box overlaps count as would-be contacts.
//     The field contract: the same field handed over as fresh objects
//     every frame and sorted by position every step races as the plain
//     one; a field run twice is the same race (determinism).
//  5. Racecraft: a slow weaving car to pass; a car stopped in the road
//     (where a median tapers, too, and one that cannot be passed: then
//     debug.blocked); a car ahead that brakes to a stop (brake check); a
//     car alongside drifting across (squeeze); recovery from a shove, a
//     hit, spins, facing backwards, nose in the barrier. Player-facing
//     (decision 17): a car 10% slower, holding its line or wandering
//     ±0.75 m, passed within 15 s of catching it; squeezed while ahead the
//     AI loses 2 m/s at most; a car cutting in ahead costs it 3 m/s at
//     most, braking at 6 m/s² at most.
//  6. Rubber band (Medium at 0.95, 1.04 and 1.06; none on Hard), bad
//     arguments, cost, allocation.
// Every check is collected and the test fails at the end listing all that
// fell short.
// Runs are spread over worker threads; each builds its own line.
import assert from 'node:assert/strict';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {availableParallelism} from 'node:os';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {setFlagsFromString} from 'node:v8';
import {runInNewContext} from 'node:vm';
import {Drive} from '../Tools/browser-drive.js';
import {autopilot} from '../Tools/lap.js';
import {courseDrive, racingLine, AIDriver, LEVELS, ENVELOPE, measureEnvelope} from '../Tools/ai-driver.js';

const root = new URL('..', import.meta.url);
const course = JSON.parse(readFileSync(new URL('Content/Course.json', root)));
const STEP = 1 / 120, LEN = 4.33, HALFW = .93;
const GHOST = {easy: 'bronze', medium: 'silver', hard: 'gold'};
const fmt = (x, d = 1) => Number.isFinite(x) ? x.toFixed(d) : '-';
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const line = racingLine(course, courseDrive(Drive, course));

// ---------------------------------------------------------------- the runs
// (Each a plain function of plain arguments, so a worker can run it.)

// Reference runs: 6-byte frames at 5 Hz, station cm (uint24) and offset cm
// (int16) and relative yaw; the last frame is at the line.
function ghost(name) {
  const {time, samples} = JSON.parse(readFileSync(new URL(`Content/ghosts/${name}.json`, root)));
  const raw = Buffer.from(samples, 'base64'), n = raw.length / 6, s = [], o = [], t = [];
  for (let i = 0; i < n; i++) {
    s.push((raw.readUInt16LE(i * 6) + 65536 * raw[i * 6 + 2]) / 100);
    o.push(raw.readInt16LE(i * 6 + 3) / 100);
    t.push(i + 1 === n ? time : i / 5);
  }
  const index = x => { let i = 1; while (i < n - 1 && s[i] < x) i++; return i; };
  const lerp = (a, x) => { const i = index(x); return a[i - 1] + (a[i] - a[i - 1]) * clamp((x - s[i - 1]) / (s[i] - s[i - 1]), 0, 1); };
  return {time, start: s[0], timeAt: x => lerp(t, x), offsetAt: x => lerp(o, x),
    speedAt: x => 20 / Math.max(1e-3, lerp(t, x + 10) - lerp(t, x - 10))};
}

// Alone from the grid: total and kilometre splits against the ghost (from
// its own first station, every 1000 m), contacts, smoothness, mistakes.
function solo({level, seed, pace, record}) {
  const g = ghost(GHOST[level]), drive = courseDrive(Drive, course), ai = new AIDriver(drive, line, {level, seed});
  if (pace) ai.pace = pace;
  for (let i = 0; i < 120; i++) drive.tick(STEP, {brake: 1});
  drive.timing = true;
  const control = (rem, step) => ai.control(step);
  let last = 0, steer2 = 0, steps = 0, slow = 0, stuck = 0, edge = 9, track = 0, next = g.start + 1000, ps = drive.s, pc = 0, time = 0, row = course.start;
  const splits = [], rows = [];
  while (drive.s < course.finish && drive.clock < 900) {
    drive.tick(STEP, control);
    steps++;
    const rate = (ai.out.steer - last) / STEP; last = ai.out.steer; steer2 += rate * rate;
    slow = drive.speed < 2 && drive.clock > 2 ? slow + STEP : 0; stuck = Math.max(stuck, slow);
    edge = Math.min(edge, drive.courseWidth(drive.s) - .94 - Math.abs(drive.offset));
    if (drive.clock > 4 && !ai.debug.mistake) track = Math.max(track, Math.abs(drive.offset - ai.debug.targetOffset));
    const at = x => pc + (drive.clock - pc) * (x - ps) / Math.max(1e-9, drive.s - ps);
    while (drive.s >= next && next < course.finish) { splits.push(at(next)); next += 1000; }
    if (drive.s >= course.finish) time = at(course.finish);
    if (record) while (drive.s >= row && row <= course.finish) { rows.push([row, drive.speed, drive.offset]); row += 10; }
    ps = drive.s; pc = drive.clock;
  }
  const mine = [...splits, time], ghosts = [];
  for (let k = 1; k <= splits.length; k++) ghosts.push(g.timeAt(g.start + 1000 * k));
  ghosts.push(g.time);
  const seg = (a, i) => a[i] - (i ? a[i - 1] : 0), km = mine.map((_, i) => 100 * (seg(mine, i) - seg(ghosts, i)) / seg(ghosts, i));
  return {level, seed, time, err: 100 * (time - g.time) / g.time, km, kmRms: Math.sqrt(km.reduce((a, b) => a + b * b, 0) / km.length),
    kmMax: Math.max(...km.map(Math.abs)), contacts: drive.contacts, stuck, edge, track, finished: drive.s >= course.finish,
    steerRms: Math.sqrt(steer2 / steps), mistakes: ai.mistakes, counts: ai.counts.slice(1), saves: ai.saves,
    rows: record ? rows.map(([x, v, o]) => [x, +v.toFixed(2), +g.speedAt(x).toFixed(2), +o.toFixed(2), +g.offsetAt(x).toFixed(2)]) : null};
}

// Oriented boxes (4.33 x 1.86 m) by separating axes.
function pose(drive, p) {
  const f = drive.at(drive.s);
  p.x = f.x - Math.sin(f.yaw) * drive.offset; p.y = f.y + Math.cos(f.yaw) * drive.offset; p.yaw = f.yaw + drive.relativeYaw;
  return p;
}
function overlap(a, b) {
  const ax = [Math.cos(a.yaw), Math.sin(a.yaw)], ay = [-ax[1], ax[0]], bx = [Math.cos(b.yaw), Math.sin(b.yaw)], by = [-bx[1], bx[0]];
  const d = [b.x - a.x, b.y - a.y], L = LEN / 2, W = HALFW;
  for (const n of [ax, ay, bx, by]) {
    const ra = L * Math.abs(n[0] * ax[0] + n[1] * ax[1]) + W * Math.abs(n[0] * ay[0] + n[1] * ay[1]);
    const rb = L * Math.abs(n[0] * bx[0] + n[1] * bx[1]) + W * Math.abs(n[0] * by[0] + n[1] * by[1]);
    if (Math.abs(n[0] * d[0] + n[1] * d[1]) > ra + rb) return false;
  }
  return true;
}
// The scripted player: the benchmark autopilot, weaving ±1.5 m on an 8 s
// period around its lane (or along `lane`, at `cruise`), kept off the barrier.
function weaver(drive, cruise = 20, weave = 1.5) {
  const lane = drive.laneAt;
  let clock = 0;
  const view = Object.create(drive);
  view.laneAt = s => clamp(lane(s) + weave * Math.sin(2 * Math.PI * clock / 8), 1.1, drive.courseWidth(s) - 1.3);
  view.pose = () => drive.pose(); view.at = s => drive.at(s);
  return (rem, step) => { clock += step; return autopilot(view, cruise, 11); };
}

// A race: cars [{s, offset, skill, seed, player, cruise}] in grid order.
// The field as the race keeps it: refreshed every `frame` steps, as fresh
// objects each refresh (`fresh`), sorted by position every step (`sorted`).
function race({level, cars, limit = 900, untilAhead, frame = 1, fresh = false, sorted = false}) {
  const field = cars.map((c, i) => ({id: i, s: c.s, offset: c.offset, speed: 0, length: LEN, half: HALFW, player: !!c.player}));
  const run = cars.map((c, k) => {
    const drive = courseDrive(Drive, course);
    drive.startS = c.s; drive.startOffset = c.offset; drive.reset();
    const ai = c.player ? null : new AIDriver(drive, line, {level, seed: c.seed, skill: c.skill});
    const others = field.filter((_, i) => i !== k);
    return {...c, k, drive, ai, others, control: ai ? (rem, step) => ai.control(step, others) : weaver(drive, c.cruise),
      events: 0, slow: 0, stuck: 0, time: null, pose: {}, steer2: 0, steps: 0, last: 0,
      train: 0, stint: 0, stintMax: 0, behindSlow: 0, quick: 0, quickMax: 0, over: 0, overPass: 0};
  });
  for (let i = 0; i < 120; i++) for (const r of run) r.drive.tick(STEP, {brake: 1});
  for (const r of run) r.drive.timing = true;
  const touching = new Map(), order = new Map(), hits = [], along = new Map(), alongside = [], aborted = [];
  let clock = 0, active = run.length, passes = 0, steps = 0;
  while (active && clock < limit && !(untilAhead && run[0].drive.s > run[1].drive.s + untilAhead)) {
    clock += STEP;
    for (const r of run) {
      if (r.time !== null) continue;
      r.drive.tick(STEP, r.control);
      if (r.ai) {
        const rate = (r.ai.out.steer - r.last) / STEP; r.last = r.ai.out.steer; r.steer2 += rate * rate; r.steps++;
        // How far the body is over the centre line, passing and not.
        const over = HALFW - r.drive.offset;
        if (r.ai.debug.passing) r.overPass = Math.max(r.overPass, over); else r.over = Math.max(r.over, over);
      }
      r.slow = r.drive.speed < 2 && clock > 2 ? r.slow + STEP : 0; r.stuck = Math.max(r.stuck, r.slow);
      if (r.drive.s >= course.finish) { r.time = r.drive.clock; active--; field[r.k].s = -1e6; }
    }
    // (The others' states as the race would keep them.)
    if (++steps % frame === 0) for (const r of run) if (r.time === null) {
      let st = field[r.k];
      if (fresh) { const copy = {...st}; for (const o of run) { const i = o.others.indexOf(st); if (i >= 0) o.others[i] = copy; } field[r.k] = st = copy; }
      st.s = r.drive.s; st.offset = r.drive.offset; st.speed = r.drive.speed;
    }
    if (sorted) for (const r of run) r.others.sort((a, b) => b.s - a.s);
    // Trains: an AI within 1.2 s of the car ahead in its lane; a stint is
    // one unbroken spell of it. Behind a slower car (lower skill, or the
    // player), and behind one 1.5% or more slower.
    for (const r of run) {
      if (!r.ai || r.time !== null) continue;
      let best = Infinity, lead = null;
      for (const o of run) if (o !== r && o.time === null && o.drive.s > r.drive.s && Math.abs(o.drive.offset - r.drive.offset) < 1.9 && o.drive.s - r.drive.s < best) { best = o.drive.s - r.drive.s; lead = o; }
      if (r.drive.speed > 8 && (best - LEN) / r.drive.speed < 1.2) {
        r.train += STEP; r.stint += STEP; r.stintMax = Math.max(r.stintMax, r.stint);
        if (lead.player || lead.skill < r.skill) r.behindSlow += STEP;
        if (lead.player || r.skill >= 1.015 * lead.skill) { r.quick += STEP; r.quickMax = Math.max(r.quickMax, r.quick); } else r.quick = 0;
      } else r.stint = r.quick = 0;
    }
    for (let a = 0; a < run.length; a++) for (let b = a + 1; b < run.length; b++) {
      const A = run[a], B = run[b], key = a * 16 + b;
      if (A.time !== null || B.time !== null) continue;
      // Overtakes between AI cars: a pair's order flips for a car length.
      if (!A.player && !B.player) {
        const was = order.get(key), now = A.drive.s - B.drive.s;
        if (was === undefined) order.set(key, Math.sign(now));
        else if (Math.abs(now) > LEN && Math.sign(now) !== was) { order.set(key, Math.sign(now)); passes++; }
        // Alongside (under a car length apart along the road): how long,
        // and whether the pair came out of it the other way round.
        const x = along.get(key);
        if (Math.abs(now) < LEN) { if (!x && clock > 3) along.set(key, {t0: clock, sign: Math.sign(now)}); }
        else if (x) { (Math.sign(now) !== x.sign ? alongside : aborted).push(clock - x.t0); along.delete(key); }
      }
      if (Math.abs(A.drive.s - B.drive.s) > 6) { touching.set(key, false); continue; }
      const hit = overlap(pose(A.drive, A.pose), pose(B.drive, B.pose));
      if (hit && !touching.get(key)) {
        // Who ran into whom: the car behind, if it was closing.
        const [back, front] = A.drive.s < B.drive.s ? [A, B] : [B, A], closing = back.drive.speed - front.drive.speed;
        A.events++; B.events++;
        hits.push({pair: `${A.name}-${B.name}`, s: Math.round(A.drive.s), clock: +clock.toFixed(1), ai: !A.player && !B.player,
          back: back.name, closing: +closing.toFixed(1), byPlayer: !!back.player && closing > 0, byAI: !back.player && closing > .5});
      }
      touching.set(key, hit);
    }
  }
  const ais = run.filter(r => r.ai), done = ais.filter(r => r.time !== null).sort((x, y) => x.time - y.time);
  // Spearman between skill and finishing order (1 = the quickest won).
  const bySkill = ais.slice().sort((x, y) => y.skill - x.skill);
  let d2 = 0; done.forEach((r, i) => { d2 += (i - bySkill.indexOf(r)) ** 2; });
  const n = ais.length;
  // Swaps: pairs out of skill order on the grid put right at the finish.
  const inversions = list => { let k = 0; list.forEach((x, i) => list.slice(i + 1).forEach(y => { if (x.skill < y.skill) k++; })); return k; };
  // Pairs 2% or more apart in pace: finished in pace order?
  let wide = 0, wideOk = 0;
  for (const x of ais) for (const y of ais) if (x.skill >= 1.02 * y.skill) { wide++; if (done.indexOf(x) >= 0 && done.indexOf(x) < done.indexOf(y)) wideOk++; }
  const fastest = bySkill[0];
  return {level, clock, passes, hits, rho: done.length === n ? 1 - 6 * d2 / (n * (n * n - 1)) : null, alongside, aborted,
    inversions: [inversions(ais), inversions(done)], wide: [wideOk, wide], fastest: {grid: ais.indexOf(fastest) + 1, finish: done.indexOf(fastest) + 1},
    cars: run.map(r => ({name: r.name, skill: r.skill, player: !!r.player, time: r.time, s: r.drive.s, events: r.events, stuck: r.stuck,
      contacts: r.drive.contacts, steerRms: r.steps ? Math.sqrt(r.steer2 / r.steps) : 0, train: r.time ? r.train / r.time : 0,
      stint: r.stintMax, quick: r.quickMax, behindSlow: r.time ? r.behindSlow / r.time : 0, over: r.over, overPass: r.overPass}))};
}
const NAMES = ['red', 'blue', 'yellow', 'teal', 'purple', 'orange', 'white'];
function grid({level, seed, order, frame = 1, fresh, sorted, limit}) {
  // Two staggered columns 8 m apart on the right carriageway, the player
  // last. The slowest on pole: the field has to pass. Random: shuffled by
  // the seed.
  const cars = [], lane = courseDrive(Drive, course).laneAt, ranks = [0, 1, 2, 3, 4, 5, 6];
  let r = seed * 9301 + 49297;
  if (order === 'random') for (let i = 6; i > 0; i--) { r = (r * 9301 + 49297) % 233280; const j = Math.floor(r / 233280 * (i + 1)); [ranks[i], ranks[j]] = [ranks[j], ranks[i]]; }
  for (let k = 0; k < 8; k++) {
    const s = course.start - 4 - 8 * k, offset = k % 2 ? Math.max(1.4, lane(s) - 3.25) : lane(s), rank = order === 'slow' ? k : order === 'random' ? ranks[k] : 6 - k;
    cars.push(k === 7 ? {s, offset, player: true, cruise: 20, name: 'player'} : {s, offset, seed: seed * 10 + rank, skill: .965 + .035 * rank / 6, name: NAMES[rank]});
  }
  return {...race({level, cars, frame, fresh, sorted, limit}), seed, order, frame, fresh: !!fresh, sorted: !!sorted};
}
// A weaving 20 m/s car 120 m up the road, to pass without touching.
function slowCar({level}) {
  const s0 = course.start - 4, lane = courseDrive(Drive, course).laneAt(s0);
  const r = race({level, cars: [{s: s0, offset: lane, seed: 3, skill: 1, name: 'ai'}, {s: s0 + 120, offset: 3, player: true, cruise: 20, name: 'slow'}], limit: 120, untilAhead: 60});
  return {level, passed: r.cars[0].s > r.cars[1].s + 60, clock: r.clock, events: r.cars[0].events, at: r.cars[1].s};
}

// A car stopped in the road at `at` (on the lane, the racing line or mid
// carriageway), the AI coming up from 300 m back: is it gone round,
// cleanly, in 40 s? (When it cannot be, debug.blocked says so.)
function stopped({level, at, where}) {
  const d = courseDrive(Drive, course);
  d.startS = at - 300; d.startOffset = d.laneAt(at - 300); d.reset();
  const ai = new AIDriver(d, line, {level, seed: 1});
  const offset = where === 'lane' ? d.laneAt(at) : where === 'mid' ? d.courseWidth(at) / 2 : line.u[Math.round(at / 2)];
  const car = {s: at, offset, speed: 0, length: LEN, half: HALFW, player: false}, me = {}, it = {};
  const pose0 = (() => { const t = courseDrive(Drive, course); t.startS = at; t.startOffset = offset; t.reset(); return pose(t, it); })();
  for (let i = 0; i < 120; i++) d.tick(STEP, {brake: 1});
  let t = 0, overlapS = 0, blocked = null;
  const c0 = d.contacts;
  while (t < 40 && d.s < at + 30) {
    d.tick(STEP, (rem, step) => ai.control(step, [car])); t += STEP;
    if (Math.abs(d.s - at) < 6 && overlap(pose(d, me), pose0)) overlapS += STEP;
    if (blocked === null && ai.debug.blocked) blocked = t;
  }
  return {level, at, where, passed: d.s >= at + 30, time: t, overlapS, contacts: d.contacts - c0, blocked};
}

// Two cars set down mid-course: `car`, an AI, and `other`, scripted.
function placed(d, s, offset, v) { d.startS = s; d.startOffset = offset; d.reset(); d.speed = d.wheelSpeed = v; d.timing = true; }
function duel({level, setup, script, seconds}) {
  const dA = courseDrive(Drive, course), dP = courseDrive(Drive, course);
  const {sA, offA, vA, sP, offP, vP} = setup(dA);
  placed(dA, sA, offA, vA); placed(dP, sP, offP, vP);
  const ai = new AIDriver(dA, line, {level, seed: 1});
  const me = {s: 0, offset: 0, speed: 0, length: LEN, half: HALFW, player: true}, field = [me], A = {}, B = {};
  let t = 0, ov = 0, events = 0, was = false;
  const c0 = dA.contacts;
  while (t < seconds) {
    me.s = dP.s; me.offset = dP.offset; me.speed = dP.speed;
    const c = ai.control(STEP, field), p = script(t, dP, dA);
    dA.fixedStep(c); dP.fixedStep(p); t += STEP;
    const hit = Math.abs(dA.s - dP.s) < 6 && overlap(pose(dA, A), pose(dP, B));
    if (hit) { ov += STEP; if (!was) events++; }
    was = hit;
  }
  return {level, overlapS: ov, events, contacts: dA.contacts - c0, ahead: dA.s > dP.s};
}
// The scripted car: pure pursuit to an offset at a speed, or full braking.
function drive({d, offset, speed, brake = false}) {
  const v = Math.max(0, d.speed), look = Math.max(8, .7 * v), p = d.pose(), t = d.at(d.s + look);
  const err = Math.atan2(t.y + Math.cos(t.yaw) * offset - p.y, t.x - Math.sin(t.yaw) * offset - p.x) - p.yaw;
  const lock = Math.min(.55, Math.atan(12.5 * 2.47 / (1 + v * v)));
  const steer = clamp(Math.atan(2 * 2.47 * Math.sin(err - 2 * Math.PI * Math.round(err / (2 * Math.PI))) / look) / lock, -1, 1);
  if (brake) return {steer, brake: 1, throttle: 0};
  const res = speed * (.013 + .00031 * speed) + .16 + 9.81 * d.at(d.s).grade;
  return {steer, throttle: v > speed + 1 ? 0 : clamp((res + 3 * (speed - v)) / 6.85, 0, 1), brake: v > speed + 1 ? clamp((v - speed - 1) * .25, 0, 1) : 0};
}
// Brake check: a car `gap` m ahead on the AI's own line at its speed,
// on a straight, brakes to a stop after 2.5 s.
function brakeCheck({level, gap}) {
  const S = 5500, v = {easy: 24, medium: 29, hard: 33}[level];
  return {...duel({level, seconds: 9, setup: d => {
    const off = new AIDriver(d, line, {level}).lineAt(S);
    return {sA: S, offA: off, vA: v, sP: S + gap + LEN, offP: off, vP: v};
  }, script: (t, dP, dA) => drive({d: dP, offset: dP.offset, speed: v, brake: t > 2.5})}), gap};
}
// Squeeze: a car alongside at the AI's speed drifts across into it at
// 1.2 m/s for 2.5 s, from the inside (dir +1, pinning it to the barrier)
// or the outside (dir -1, towards the centre line).
function squeeze({level, dir}) {
  const S = 6300, v = 24;
  let target = 0;
  return {...duel({level, seconds: 9, setup: d => {
    const w = d.courseWidth(S), offA = dir > 0 ? w - 3 : 2.6, offP = offA - dir * 2.9;
    target = offP;
    return {sA: S, offA, vA: v, sP: S, offP, vP: v};
  }, script: (t, dP, dA) => {
    if (t > 2 && t < 4.5) target += dir * 1.2 * STEP;
    return drive({d: dP, offset: target, speed: t < 2 ? dA.speed : v});
  }}), dir};
}
// Player-facing (decision 17; placed as in the race judge's harness). A
// car `frac` of the AI's own pace 30 m up the road, left of its lane,
// holding its line or wandering ±amp m on a 6 s period: seconds from
// catching it (first within 1.2 s) to the AI's tail clear of its nose.
function slowPass({level, s0, amp, frac = .9}) {
  const ref = new AIDriver(courseDrive(Drive, course), line, {level, seed: 1});
  const dA = courseDrive(Drive, course), dP = courseDrive(Drive, course);
  placed(dA, s0, dA.laneAt(s0), ref.speedAt(s0)); placed(dP, s0 + 30, dP.laneAt(s0 + 30) - 1.5, frac * ref.speedAt(s0 + 30));
  const ai = new AIDriver(dA, line, {level, seed: 1});
  const car = {id: 'slow', s: 0, offset: 0, speed: 0, length: LEN, half: HALFW, player: true}, field = [car], A = {}, B = {};
  let t = 0, caught = null, passed = null, events = 0, was = false;
  while (t < 90 && passed === null) {
    car.s = dP.s; car.offset = dP.offset; car.speed = dP.speed;
    const c = ai.control(STEP, field);
    const lane = clamp(dP.laneAt(dP.s) - 1.5 + amp * Math.sin(2 * Math.PI * t / 6), 1.2, dP.courseWidth(dP.s) - 1.3);
    dA.fixedStep(c); dP.fixedStep(drive({d: dP, offset: lane, speed: frac * ref.speedAt(dP.s + 10)})); t += STEP;
    const gap = dP.s - dA.s;
    if (caught === null && (gap - LEN) / Math.max(1, dA.speed) < 1.2) caught = t;
    if (-gap > LEN) passed = t;
    const hit = Math.abs(gap) < 6 && overlap(pose(dA, A), pose(dP, B)); if (hit && !was) events++; was = hit;
  }
  return {level, s0, amp, frac, held: passed === null ? null : passed - caught, events, contacts: dA.contacts};
}

// The first two long straights (700 m of open road) past 600 m at a level.
function straights(level) {
  const clear = line.profiles.get(level).clear, out = [];
  for (let i = 300; i < line.n && out.length < 2; i++) if (clear[i] > 700) { out.push(i * 2 + 60); i += 600; }
  return out;
}

// Squeeze and cut-in on a long straight (decision 17; after the race
// judge's harness). Squeeze: a car alongside at the AI's pace drifts across
// onto the AI's line at 1 m/s from 1.5 s, from the inside or the outside,
// its nose `x` car lengths ahead of the AI's (negative: the AI ahead).
// Cut-in: a car alongside 1.5 m/s quicker moves onto the AI's line at
// 2 m/s once its tail is `x` m clear of the AI's nose, and settles 1.5 m/s
// under the AI's pace. Speed the AI lost, its peak braking, overlaps.
function craft({level, kind, side, x, at: S0}) {
  const ref = new AIDriver(courseDrive(Drive, course), line, {level, seed: 1}), pace = s => ref.speedAt(s);
  const vS = pace(S0), oS = ref.lineAt(S0), w = courseDrive(Drive, course).courseWidth(S0 + 100);
  const oA = side === 'inner' ? clamp(oS, 3.6, w - 1.6) : clamp(oS, 1.2, w - 4.2), oP = side === 'inner' ? oA - 2.7 : oA + 2.7, toward = Math.sign(oA - oP);
  const dA = courseDrive(Drive, course), dP = courseDrive(Drive, course);
  placed(dA, S0, oA, vS); placed(dP, kind === 'squeeze' ? S0 + x * LEN : S0 - LEN, oP, kind === 'squeeze' ? vS : vS + 1.5);
  const ai = new AIDriver(dA, line, {level, seed: 1});
  const car = {id: 'player', s: 0, offset: 0, speed: 0, length: LEN, half: HALFW, player: true}, field = [car], A = {}, B = {};
  let t = 0, target = oP, go = false, events = 0, was = false, vMin = vS, peak = 0, last = vS;
  while (t < (kind === 'squeeze' ? 9 : 12)) {
    car.s = dP.s; car.offset = dP.offset; car.speed = dP.speed;
    const c = ai.control(STEP, field);
    let speed = pace(dP.s + 10);
    if (kind === 'squeeze') { if (t > 1.5) target += toward * Math.min(STEP, Math.abs(oA - target)); }
    else {
      if (!go && dP.s - dA.s - LEN > x) go = true;
      if (go) target += toward * Math.min(2 * STEP, Math.abs(oA - target));
      speed += go ? -1.5 : 1.5;
    }
    // (The scripted car is kept off the barrier: it does not crash.)
    dA.fixedStep(c); dP.fixedStep(drive({d: dP, offset: clamp(target, -.5, dP.courseWidth(dP.s) - 1.3), speed})); t += STEP;
    vMin = Math.min(vMin, dA.speed); peak = Math.max(peak, (last - dA.speed) / STEP); last = dA.speed;
    const hit = Math.abs(dA.s - dP.s) < 6 && overlap(pose(dA, A), pose(dP, B)); if (hit && !was) events++; was = hit;
  }
  return {level, kind, side, x, at: S0, loss: vS - vMin, peak, events, contacts: dA.contacts};
}

// Determinism and the field contract: a Medium field (slowest on pole) for
// 120 s as plain shared objects, again, then as fresh objects every frame
// sorted by position every step: the cars end where they did.
function contract({level = 'medium'}) {
  const ends = r => r.cars.map(c => `${c.name}:${c.s.toFixed(3)}`).join(' ');
  const a = grid({level, seed: 2, order: 'slow', limit: 120}), b = grid({level, seed: 2, order: 'slow', limit: 120});
  const c = grid({level, seed: 2, order: 'slow', limit: 120, frame: 2, fresh: true, sorted: true}), d = grid({level, seed: 2, order: 'slow', limit: 120, frame: 2});
  return {same: ends(a) === ends(b), contract: ends(c) === ends(d), a: ends(a), c: ends(c), d: ends(d), hits: [...c.hits, ...d.hits].filter(h => h.ai || h.byAI).length};
}

// Recovery: drive solo to `at`, upset the car, time how long until it is
// pointing down the road on its line at speed (|yaw| < 0.12, within 0.6 m
// of its target, over 8 m/s, held for a second).
const UPSETS = {
  shove: d => { d.offset = d.courseWidth(d.s) - 1.15; d.relativeYaw += .25; },
  hit: d => { d.speed *= .5; d.relativeYaw = .6; d.yawRate = 1.2; },
  spin: d => { d.relativeYaw = 1.75; d.speed = d.lateral = d.yawRate = d.wheelSpeed = 0; },
  spinning: d => { d.relativeYaw += 2.6; d.speed = Math.min(d.speed, 8); d.wheelSpeed = d.speed; d.yawRate = d.lateral = 0; },
  backwards: d => { d.relativeYaw = 3; d.speed = d.lateral = d.yawRate = d.wheelSpeed = 0; },
  noseIn: d => { d.relativeYaw = 1.4; d.speed = d.wheelSpeed = 0; d.offset = d.courseWidth(d.s) - .95; },
};
function recover({level, kind, at}) {
  const d = courseDrive(Drive, course), ai = new AIDriver(d, line, {level, seed: 1});
  for (let i = 0; i < 120; i++) d.tick(STEP, {brake: 1});
  d.timing = true;
  const control = (rem, step) => ai.control(step);
  while (d.s < at) d.tick(STEP, control);
  UPSETS[kind](d);
  const c0 = d.contacts;
  let t = 0, settled = 0, back = null;
  while (t < 40 && back === null) {
    d.tick(STEP, control); t += STEP;
    const ok = Math.abs(d.relativeYaw) < .12 && Math.abs(d.offset - ai.debug.targetOffset) < .6 && d.speed > 8;
    settled = ok ? settled + STEP : 0;
    if (settled > 1) back = t - 1;
  }
  return {level, kind, at, back, contacts: d.contacts - c0};
}

const RUNS = {solo, grid, slowCar, stopped, brakeCheck, squeeze, recover, slowPass, craft, contract};
if (!isMainThread) {
  parentPort.on('message', ({id, fn, args}) => parentPort.postMessage({id, result: RUNS[fn](args)}));
} else if (process.env.AI_DRIVER_ALLOC) {
  // The allocation probe (see Cost): a real 7-car Hard field recorded for
  // 200 s, then car 3's control() replayed on those states (its Drive and
  // the six others written by hand: physics allocates on its own), with
  // the replay alone subtracted.
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc');
  const cars = [], lane = courseDrive(Drive, course).laneAt, W = 3, rec = [];
  for (let k = 0; k < 7; k++) {
    const d = courseDrive(Drive, course), s = course.start - 4 - 8 * k;
    d.startS = s; d.startOffset = k % 2 ? Math.max(1.4, lane(s) - 3.25) : lane(s); d.reset();
    cars.push({d, ai: new AIDriver(d, line, {level: 'hard', seed: 10 + k, skill: .965 + .035 * k / 6})});
  }
  const states = cars.map(c => ({s: c.d.s, offset: c.d.offset, speed: 0, length: LEN, half: HALFW, player: false}));
  const others = cars.map((_, i) => states.filter((_, j) => j !== i));
  for (const c of cars) for (let i = 0; i < 120; i++) c.d.tick(STEP, {brake: 1});
  for (let t = 0; t < 200; t += STEP) {
    states.forEach((st, i) => { st.s = cars[i].d.s; st.offset = cars[i].d.offset; st.speed = cars[i].d.speed; });
    const d = cars[W].d;
    rec.push(d.s, d.offset, d.speed, d.relativeYaw, d.yawRate, ...others[W].flatMap(o => [o.s, o.offset, o.speed]));
    cars.forEach((c, i) => c.d.tick(STEP, (rem, step) => c.ai.control(step, others[i])));
  }
  const R = Float64Array.from(rec), stride = 23, N = R.length / stride, d = cars[W].d, ai = new AIDriver(d, line, {level: 'hard', seed: 13, skill: .9825});
  const fs = others[W].map(o => ({...o}));
  const replay = call => {
    for (let k = 0; k < N; k++) {
      const b = k * stride;
      d.s = R[b]; d.offset = R[b + 1]; d.speed = R[b + 2]; d.relativeYaw = R[b + 3]; d.yawRate = R[b + 4];
      for (let j = 0; j < 6; j++) { const f = fs[j], q = b + 5 + 3 * j; f.s = R[q]; f.offset = R[q + 1]; f.speed = R[q + 2]; }
      if (call) ai.control(STEP, fs);
    }
  };
  const growth = call => { gc(); gc(); const before = process.memoryUsage().heapUsed; replay(call); return process.memoryUsage().heapUsed - before; };
  for (let r = 0; r < 4; r++) { replay(true); replay(false); }
  // (Best of three windows: an odd recompile can land in one.)
  const harness = Math.min(growth(false), growth(false), growth(false)), grown = Math.min(growth(true), growth(true), growth(true));
  console.log(JSON.stringify({perCall: Math.max(0, grown - harness) / N, calls: N}));
} else await main();

// ----------------------------------------------------------------- the test
async function main() {
  const began = performance.now(), out = new URL('.scratch/ai/', root);
  mkdirSync(out, {recursive: true});

  // --- 1. The module's copy of the car's envelope, and the line.
  const e = measureEnvelope(Drive);
  e.full.forEach((a, i) => assert.ok(Math.abs(a - ENVELOPE.full[i]) <= .05 * ENVELOPE.full[i] + .05, `envelope ${i} m/s: ${a} vs ${ENVELOPE.full[i]}`));
  assert.ok(Math.abs(e.brake - ENVELOPE.brake) < .3, `braking ${e.brake}`);
  // (CPU time, not wall time: this server is shared.)
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
  const fresh = {...course}, t0 = cpu(), built = racingLine(fresh, courseDrive(Drive, course)), lineMs = cpu() - t0;
  assert.ok(lineMs < 200, `racing line took ${lineMs} ms`);
  assert.equal(racingLine(fresh, courseDrive(Drive, course)), built, 'line is cached per course');
  for (let i = 0; i < line.n; i++) {
    assert.ok(line.u[i] >= line.lo[i] - 1e-4 && line.u[i] <= line.hi[i] + 1e-4, `line inside at ${i * 2} m`);
    const median = course.points[Math.min(course.points.length - 1, i)][4] > .3; // (a taper of 30 cm or less is kerbing)
    assert.ok(line.passLo[i] >= HALFW - 1 - 1e-6 && (!median || line.passLo[i] === line.lo[i]), `pass room at ${i * 2} m`);
  }
  console.log(`Racing line ${fmt(lineMs, 0)} ms CPU, with every level's speeds`);

  // Everything else on worker threads.
  const size = Math.max(2, Math.min(12, availableParallelism() - 1)), pool = [], waiting = new Map();
  let id = 0;
  for (let k = 0; k < size; k++) {
    const w = new Worker(new URL(import.meta.url));
    w.on('message', ({id, result}) => { const r = waiting.get(id); waiting.delete(id); r(result); });
    w.on('error', err => { throw err; });
    pool.push({w, busy: 0});
  }
  const run = (fn, args) => new Promise(resolve => {
    const w = pool.reduce((a, b) => a.busy <= b.busy ? a : b); w.busy++;
    waiting.set(++id, result => { w.busy--; resolve(result); });
    w.w.postMessage({id, fn, args});
  });
  const L = Object.keys(LEVELS);
  const jobs = {
    solo: Promise.all(L.flatMap(level => [1, 2, 3, 4, 5].map(seed => run('solo', {level, seed, record: seed === 1})))),
    slow: Promise.all(L.flatMap(level => [1, 2].flatMap(frame => [1, 2, 3, 4, 5].map(seed => run('grid', {level, seed, order: 'slow', frame}))))),
    random: Promise.all(L.flatMap(level => [1, 2].flatMap(frame => [1, 2, 3, 4, 5].map(seed => run('grid', {level, seed, order: 'random', frame}))))),
    fast: Promise.all(L.map(level => run('grid', {level, seed: 1, order: 'fast'}))),
    contract: run('contract', {}),
    slowCar: Promise.all(L.map(level => run('slowCar', {level}))),
    slowPass: Promise.all(L.flatMap(level => [1000, 3000, 5000, 7000].flatMap(s0 => [0, .75].map(amp => run('slowPass', {level, s0, amp}))))),
    craft: Promise.all(L.flatMap(level => straights(level).flatMap(at => ['inner', 'outer'].flatMap(side => [
      ...[.6, 0, -.3, -.6].map(x => run('craft', {level, kind: 'squeeze', side, x, at})),
      ...[1, 4, 8].map(x => run('craft', {level, kind: 'cut', side, x, at}))])))),
    stopped: Promise.all(['easy', 'hard'].flatMap(level => [...[2500, 3000, 6000, 7000, 8000].flatMap(at => ['lane', 'line'].map(where => ({at, where}))),
      {at: 1000, where: 'mid'}, {at: 4500, where: 'mid'}, {at: 9500, where: 'mid'}].map(({at, where}) => run('stopped', {level, at, where})))),
    brake: Promise.all(L.flatMap(level => [8, 15, 25].map(gap => run('brakeCheck', {level, gap})))),
    squeeze: Promise.all(L.flatMap(level => [1, -1].map(dir => run('squeeze', {level, dir})))),
    recover: Promise.all(['easy', 'hard'].flatMap(level => Object.keys(UPSETS).flatMap(kind => [3000, 9000].map(at => run('recover', {level, kind, at}))))),
    pace: Promise.all([.95, 1.04, 1.06].map(pace => run('solo', {level: 'medium', seed: 1, pace}))),
  };
  const R = Object.fromEntries(await Promise.all(Object.entries(jobs).map(async ([k, p]) => [k, await p])));
  for (const {w} of pool) w.terminate();

  // --- 3. Solo.
  console.log('\nSolo, standing start to the finish');
  console.log('level  seed   time  ghost   err%   km%(rms  max)  contacts stuck steerRMS  edge  mistakes (late lockup wide lift)');
  for (const level of L) {
    const runs = R.solo.filter(r => r.level === level), g = ghost(GHOST[level]);
    for (const r of runs) console.log(`${level.padEnd(6)} ${String(r.seed).padStart(4)} ${fmt(r.time).padStart(6)} ${fmt(g.time).padStart(6)} ${fmt(r.err, 2).padStart(6)}   ${fmt(r.kmRms, 2).padStart(5)} ${fmt(r.kmMax).padStart(4)}       ${String(r.contacts).padStart(3)} ${fmt(r.stuck).padStart(5)}    ${fmt(r.steerRms, 3)} ${fmt(r.edge, 2).padStart(5)}  ${r.mistakes} (${r.counts.join(' ')})${r.saves ? `, ${r.saves} saved` : ''}`);
    console.log(`       seed 1 by km vs ${GHOST[level]}: ${runs[0].km.map(x => fmt(x)).join(' ')}`);
    writeFileSync(new URL(`${level}.csv`, out), 'station,ai_speed,ghost_speed,ai_offset,ghost_offset\n' + runs[0].rows.map(r => r.join(',')).join('\n') + '\n');
  }

  // --- 4. Fields.
  console.log('\nFields: 7 AI (skills .965..1), the weaving player at the back');
  const fields = [...R.slow, ...R.random, ...R.fast];
  for (const r of fields) {
    const ais = r.cars.filter(c => !c.player), order = r.cars.filter(c => c.time !== null).sort((a, b) => a.time - b.time);
    r.barrier = ais.reduce((a, c) => a + c.contacts, 0); r.steer = Math.max(...ais.map(c => c.steerRms)); r.stuck = Math.max(...r.cars.map(c => c.stuck));
    r.train = Math.max(...ais.map(c => c.train)); r.over = Math.max(...ais.map(c => c.over)); r.overPass = Math.max(...ais.map(c => c.overPass));
    const name = {slow: 'slowest on pole', random: 'random grid', fast: 'fastest on pole'}[r.order] + (r.frame > 1 ? ' (60 Hz field)' : '');
    console.log(`${r.level.padEnd(6)} ${name}, seed ${r.seed}: rho ${fmt(r.rho, 2).padStart(5)}, ${String(r.passes).padStart(2)} overtakes, fastest ${r.fastest.grid}->${r.fastest.finish}, train ${fmt(100 * r.train, 0)}%, barrier ${r.barrier}, steerRMS ${fmt(r.steer, 3)}, over the centre line ${fmt(r.over, 2)} m (${fmt(r.overPass, 2)} m passing), overlaps ${r.hits.length} (AI-AI ${r.hits.filter(h => h.ai).length}, AI's doing ${r.hits.filter(h => h.byAI).length})  ${order.map(c => c.player ? 'P' : c.name[0] + c.name[1]).join(' ')}`);
    for (const h of r.hits) console.log(`       overlap ${h.pair} at ${h.s} m, ${h.clock} s, ${h.back} behind closing ${h.closing} m/s`);
  }
  // Decision 17 (revised after AI round 3), per level and per way the
  // field is refreshed (every step; once a 60 Hz frame).
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length, sum = a => a.reduce((x, y) => x + y, 0);
  const quantile = (a, q) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(q * b.length))] : NaN; };
  const D17 = {};
  for (const frame of [1, 2]) for (const level of L) {
    const slow = R.slow.filter(r => r.level === level && r.frame === frame), random = R.random.filter(r => r.level === level && r.frame === frame), all = [...slow, ...random];
    const passes = all.flatMap(r => r.alongside), aborts = sum(all.map(r => r.aborted.length)), cars = slow.flatMap(r => r.cars.filter(c => !c.player));
    D17[`${level} ${frame}`] = {level, frame, rhoRandom: mean(random.map(r => r.rho)), rhoSlow: mean(slow.map(r => r.rho)),
      swaps: 1 - sum(slow.map(r => r.inversions[1])) / sum(slow.map(r => r.inversions[0])),
      gain: mean(slow.map(r => r.fastest.grid - r.fastest.finish)), place: mean(slow.map(r => r.fastest.finish)),
      wide: sum(slow.map(r => r.wide[0])) / sum(slow.map(r => r.wide[1])),
      quick: Math.max(...all.flatMap(r => r.cars.map(c => c.quick))), stint: Math.max(...all.flatMap(r => r.cars.map(c => c.stint))),
      behindMean: mean(cars.map(c => c.behindSlow)), behindMax: Math.max(...cars.map(c => c.behindSlow)),
      median: quantile(passes, .5), p90: quantile(passes, .9), passes: passes.length, aborts, barrier: mean(all.map(r => r.barrier))};
  }
  console.log('\nDecision 17 (5 seeds of each grid; field refreshed every step, then once a 60 Hz frame)');
  console.log('level   field  rho random | slowest on pole: rho  swaps  fastest  pairs 2%+ | stint behind 1.5%+ slower, any | behind slower mean, max | alongside median, p90 (n), aborts | barrier/race');
  for (const m of Object.values(D17)) console.log(`${m.level.padEnd(6)}  ${m.frame === 1 ? 'step ' : 'frame'}  ${fmt(m.rhoRandom, 2).padStart(5)}      |                  ${fmt(m.rhoSlow, 2).padStart(5)}  ${fmt(100 * m.swaps, 0).padStart(4)}%  +${fmt(m.gain, 1)} to ${fmt(m.place, 1)}  ${fmt(100 * m.wide, 0).padStart(4)}%     | ${fmt(m.quick, 0).padStart(4)} s, ${fmt(m.stint, 0).padStart(3)} s                  | ${fmt(100 * m.behindMean, 0).padStart(3)}%, ${fmt(100 * m.behindMax, 0).padStart(3)}%              | ${fmt(m.median, 1).padStart(5)} s, ${fmt(m.p90, 1).padStart(5)} s (${m.passes}), ${m.aborts}       | ${fmt(m.barrier, 1)}`);
  {
    const c = R.contract;
    console.log(`Field contract: run twice ${c.same ? 'the same' : 'DIFFERENT'}; fresh objects each frame, sorted each step ${c.contract ? 'the same race' : 'a DIFFERENT race'} as the plain field (AI contact ${c.hits})`);
    if (!c.contract) console.log(`  plain ${c.d}\n  fresh ${c.c}`);
  }

  // --- 5. Racecraft.
  console.log('\nRacecraft');
  for (const r of R.slowCar) console.log(`${r.level}: a weaving 20 m/s car ${r.passed ? `passed by ${fmt(r.at, 0)} m, ${fmt(r.clock)} s` : 'NOT passed'}, overlaps ${r.events}`);
  console.log('stopped car (passed in s / overlap s / contacts): ' + R.stopped.map(r => `${r.level} ${r.at} ${r.where}: ${r.passed ? fmt(r.time) : 'NOT'}/${fmt(r.overlapS, 2)}/${r.contacts}${r.blocked !== null ? ` blocked after ${fmt(r.blocked)} s` : ''}`).join(', '));
  console.log('a car 10% slower (s from catching it to past it; overlaps), holding its line | wandering ±0.75 m:');
  for (const level of L) { const rs = R.slowPass.filter(r => r.level === level), show = amp => rs.filter(r => r.amp === amp).map(r => `${r.held === null ? 'NOT' : fmt(r.held)}${r.events ? ` (${r.events})` : ''}`).join(' ');
    console.log(`  ${level.padEnd(6)} ${show(0)} | ${show(.75)}`); }
  for (const level of L) {
    const rs = R.craft.filter(r => r.level === level), sq = rs.filter(r => r.kind === 'squeeze'), cut = rs.filter(r => r.kind === 'cut');
    const by = f => { const x = sq.filter(f); return `lost ${fmt(Math.max(...x.map(r => r.loss)), 1)} m/s at most, ${x.filter(r => r.events).length}/${x.length} overlapped`; };
    console.log(`  ${level.padEnd(6)} squeezed: ahead ${by(r => r.x < 0)}; level ${by(r => r.x === 0)}; behind ${by(r => r.x > 0)} | cut in on: lost ${fmt(Math.max(...cut.map(r => r.loss)), 1)} m/s, braking ${fmt(Math.max(...cut.map(r => r.peak)), 1)} m/s² at most, ${cut.filter(r => r.events).length}/${cut.length} overlapped`);
  }
  console.log('brake check (gap m: overlap s / contacts): ' + R.brake.map(r => `${r.level} ${r.gap}: ${fmt(r.overlapS, 2)}/${r.contacts}`).join(', '));
  console.log('squeeze (from inside +1, outside -1: overlap s / barrier contacts / AI ahead): ' + R.squeeze.map(r => `${r.level} ${r.dir > 0 ? '+1' : '-1'}: ${fmt(r.overlapS, 2)}/${r.contacts}/${r.ahead ? 'ahead' : 'behind'}`).join(', '));
  console.log('recovery (s back on line at speed / barrier contacts): ' + R.recover.map(r => `${r.level} ${r.kind}@${r.at}: ${fmt(r.back)}/${r.contacts}`).join(', '));
  const [slower, faster, fastest] = R.pace, base = R.solo.find(r => r.level === 'medium' && r.seed === 1);
  console.log(`rubber band, medium: pace 0.95 ${fmt(slower.time)} s, 1.00 ${fmt(base.time)} s, 1.04 ${fmt(faster.time)} s (${faster.contacts} barrier), 1.06 ${fmt(fastest.time)} s (${fastest.contacts} barrier)`);

  // --- 6. Cost.
  console.log('\nCost');
  let costUs = Infinity, perCall = Infinity;
  {
    // Physics: a Hard run's inputs and states recorded, then the inputs
    // replayed (the same path, physics only). control(): the recorded states
    // fed back to a driver on its own, alone and with a field of seven
    // around it (the cost of moving the field subtracted). Best of three.
    const drive = courseDrive(Drive, course), ai = new AIDriver(drive, line, {level: 'hard', seed: 1});
    const N = 30000, inputs = new Float64Array(3 * N), states = new Float64Array(5 * N);
    for (let i = 0; i < 120; i++) drive.tick(STEP, {brake: 1});
    for (let i = 0; i < N; i++) {
      states[5 * i] = drive.s; states[5 * i + 1] = drive.speed; states[5 * i + 2] = drive.offset; states[5 * i + 3] = drive.relativeYaw; states[5 * i + 4] = drive.yawRate;
      drive.tick(STEP, (rem, step) => { const o = ai.control(step); inputs[3 * i] = o.throttle; inputs[3 * i + 1] = o.brake; inputs[3 * i + 2] = o.steer; return o; });
    }
    const best = go => { let t = Infinity; for (let rep = 0; rep < 3; rep++) { const a = performance.now(); go(); t = Math.min(t, performance.now() - a); } return 1000 * t / N; };
    const c = {throttle: 0, brake: 0, steer: 0};
    const perStep = best(() => {
      drive.reset();
      for (let i = 0; i < 120; i++) drive.tick(STEP, {brake: 1});
      for (let i = 0; i < N; i++) { c.throttle = inputs[3 * i]; c.brake = inputs[3 * i + 1]; c.steer = inputs[3 * i + 2]; drive.tick(STEP, c); }
    });
    const car = {s: 0, speed: 0, offset: 0, relativeYaw: 0, yawRate: 0, courseWidth: drive.courseWidth}, alone = new AIDriver(car, line, {level: 'hard', seed: 1});
    const others = Array.from({length: 7}, () => ({s: 0, offset: 0, speed: 0, length: LEN, half: HALFW, player: false}));
    const feed = (i, field) => {
      const k = 5 * i;
      car.s = states[k]; car.speed = states[k + 1]; car.offset = states[k + 2]; car.relativeYaw = states[k + 3]; car.yawRate = states[k + 4];
      if (field) for (let o = 0; o < 7; o++) { const x = field[o]; x.s = car.s + 9 * (o - 3) + 2; x.offset = 1.5 + 1.2 * (o % 4); x.speed = car.speed - 1 + .3 * o; }
    };
    const perControl = best(() => { alone.reset(); for (let i = 0; i < N; i++) { feed(i); alone.control(STEP); } });
    const harness = best(() => { for (let i = 0; i < N; i++) feed(i, others); });
    const fieldUs = best(() => { alone.reset(); for (let i = 0; i < N; i++) { feed(i, others); alone.control(STEP, others); } }) - harness;
    console.log(`Drive step ${fmt(perStep, 2)} µs; control() ${fmt(perControl, 2)} µs alone, ${fmt(fieldUs, 2)} µs with a field of 7`);
    console.log(`AI car per 120 Hz step ${fmt(perStep + fieldUs, 2)} µs (target 30); 7 cars per 60 Hz frame ${fmt(14 * (perStep + fieldUs) / 1000, 3)} ms (target 0.25)`);
    costUs = fieldUs;
    // Allocation, measured in a child with a young generation big enough
    // that no collection runs inside the window (heap growth is then every
    // byte allocated).
    const probe = JSON.parse(execFileSync(process.execPath, ['--min-semi-space-size=128', '--max-semi-space-size=128', fileURLToPath(import.meta.url)],
      {env: {...process.env, AI_DRIVER_ALLOC: '1'}, encoding: 'utf8'}));
    console.log(`Allocation: ${fmt(probe.perCall, 2)} B per control() call, replaying a real 7-car field (${probe.calls} calls, replay subtracted)`);
    perCall = probe.perCall;
  }

  // --- Checks, all collected: the test fails at the end listing every one
  // that fell short.
  const failed = [], check = (ok, message) => { if (!ok) failed.push(message); };
  check(costUs < 5, `control() costs ${fmt(costUs, 2)} µs with a field of 7 (5)`);
  check(perCall < 8, `control() allocates ${fmt(perCall, 2)} B a call (8)`);
  for (const level of L) {
    const runs = R.solo.filter(r => r.level === level);
    for (const r of runs) {
      check(r.finished && r.stuck < 2, `${level} seed ${r.seed} did not finish cleanly`);
      check(r.contacts === 0, `${level} seed ${r.seed}: ${r.contacts} barrier contacts alone`);
      check(Math.abs(r.err) <= .5, `${level} seed ${r.seed} is ${r.err.toFixed(2)}% off its ghost (0.5)`);
      check(r.steerRms < .2, `${level} seed ${r.seed} steering ${fmt(r.steerRms, 3)} alone (0.2)`);
    }
    const rms = Math.max(...runs.map(r => r.kmRms)), max = Math.max(...runs.map(r => r.kmMax));
    check(rms <= 1.2 && max < 3, `${level} km splits ${fmt(rms, 2)}% rms (1.2), worst ${fmt(max)}% (3)`);
    // Mistakes: most on Easy, fewest on Hard, never none on Hard.
    const count = runs.reduce((a, r) => a + r.mistakes, 0);
    check(count >= 3, `${level}: only ${count} mistakes in 5 runs`);
    for (const r of fields.filter(r => r.level === level)) {
      const which = `${level} ${r.order}${r.frame > 1 ? ' 60 Hz' : ''} seed ${r.seed}`;
      for (const c of r.cars) check(c.time !== null && c.stuck < 2, `${which}: ${c.name} did not finish cleanly`);
      // Would-be contacts: an AI never touches another AI and never runs into
      // anyone. (The scripted player drives blind and may hit an AI from behind.)
      check(r.hits.filter(h => h.ai || h.byAI).length === 0, `${which}: AI contact`);
      check(r.steer <= .3, `${which}: steering ${fmt(r.steer, 3)} in traffic (0.3)`);
      // Decision 16: a pass may use 1 m over the centre line. (`passing` is
      // 0 once alongside, and a car beside may be given room, so this is
      // checked at any time.)
      check(Math.max(r.overPass, r.over) <= 1, `${which}: ${fmt(Math.max(r.overPass, r.over), 2)} m over the centre line (1)`);
    }
    // Decision 17 (revised), field refreshed every step and once a frame;
    // and the barrier.
    for (const frame of [1, 2]) {
      const m = D17[`${level} ${frame}`], which = `${level}${frame > 1 ? ' (60 Hz field)' : ''}`;
      check(m.rhoRandom >= .7, `${which}: random grid rho ${fmt(m.rhoRandom, 2)} (+0.7)`);
      check(m.rhoSlow >= 0, `${which}: slowest on pole rho ${fmt(m.rhoSlow, 2)} (0)`);
      check(m.swaps >= .5, `${which}: ${fmt(100 * m.swaps, 0)}% of the needed swaps from slowest on pole (50%)`);
      check(m.gain >= 3 && m.place <= 4, `${which}: fastest car +${fmt(m.gain, 1)} places to ${fmt(m.place, 1)} from the back of the AI grid (+3, 4th)`);
      check(m.wide >= .8, `${which}: ${fmt(100 * m.wide, 0)}% of pairs 2%+ apart put in order from slowest on pole (80%)`);
      check(m.quick <= 60, `${which}: a car 1.5%+ quicker ${fmt(m.quick, 0)} s on end within 1.2 s of the car ahead (60 s)`);
      check(m.stint <= 90, `${which}: longest train stint ${fmt(m.stint, 0)} s (90 s)`);
      check(m.behindMean <= .2 && m.behindMax <= .45, `${which}: behind a slower car ${fmt(100 * m.behindMean, 0)}% of the race on average, ${fmt(100 * m.behindMax, 0)}% at most (20%, 45%)`);
      check(m.median <= 8 && m.p90 <= 15, `${which}: passes ${fmt(m.median, 1)} s alongside (median), ${fmt(m.p90, 1)} s (p90) (8 s, 15 s)`);
      check(m.aborts <= m.passes, `${which}: ${m.aborts} aborted for ${m.passes} passes made (1 each)`);
      check(m.barrier <= .5, `${which}: ${fmt(m.barrier, 1)} AI barrier contacts per race (0.5)`);
    }
    // Player-facing.
    for (const r of R.slowPass.filter(r => r.level === level)) check(r.held !== null && r.held <= 15 && r.events === 0, `${level}: a car 10% slower at ${r.s0} m${r.amp ? ' wandering' : ''} ${r.held === null ? 'NOT passed' : `passed ${fmt(r.held)} s after catching it`}, ${r.events} overlaps (15 s, none)`);
    for (const r of R.craft.filter(r => r.level === level)) {
      if (r.kind === 'squeeze' && r.x < 0) check(r.loss <= 2, `${level}: squeezed ${-r.x} car ahead (${r.side}, ${r.at} m) it lost ${fmt(r.loss, 1)} m/s (2)`);
      if (r.kind === 'cut') check(r.loss <= 3 && r.peak <= 6, `${level}: cut in on ${r.x} m ahead (${r.side}, ${r.at} m) it lost ${fmt(r.loss, 1)} m/s braking ${fmt(r.peak, 1)} m/s² (3, 6)`);
      check(r.contacts === 0, `${level}: ${r.kind} ${r.side} ${r.x} at ${r.at} m: ${r.contacts} barrier contacts`);
    }
    const slowCar = R.slowCar.find(r => r.level === level);
    check(slowCar.passed && slowCar.events === 0, `${level}: slow car not passed cleanly`);
    // (At 9500 m the road is 3.8 m wide with a median: no way round, so
    // the car must say it is blocked.)
    for (const r of R.stopped.filter(r => r.level === level)) check((r.at === 9500 ? r.blocked !== null && r.blocked < 30 : r.passed) && r.overlapS === 0 && r.contacts === 0, `${level}: stopped car at ${r.at} (${r.where}) ${r.passed ? 'passed' : 'NOT passed'}${r.blocked !== null ? ', blocked' : ''}, ${fmt(r.overlapS, 2)} s overlapped, ${r.contacts} contacts`);
    for (const r of R.brake.filter(r => r.level === level)) check(r.events === 0 && r.contacts === 0, `${level}: brake check at ${r.gap} m`);
    for (const r of R.squeeze.filter(r => r.level === level)) check(r.overlapS < 1 && r.contacts === 0, `${level}: squeeze ${r.dir}: ${fmt(r.overlapS, 2)} s overlapped, ${r.contacts} contacts`);
  }
  const counts = L.map(level => R.solo.filter(r => r.level === level).reduce((a, r) => a + r.mistakes, 0));
  check(counts[0] > counts[1] && counts[1] > counts[2], `mistakes ${counts} (most on Easy)`);
  for (const r of R.recover) check(r.back !== null && r.back < 10, `${r.level} ${r.kind} at ${r.at}: back in ${r.back} s (10)`);
  check(slower.time > base.time + 5 && faster.time < base.time - 5, 'pace moves the car');
  check(faster.contacts === 0 && fastest.contacts === 0, `rubber band: ${faster.contacts} / ${fastest.contacts} barrier contacts at 1.04 / 1.06`);
  // Bad arguments: pace and skill clamped, an unknown level refused,
  // garbled field entries ignored, the levels frozen.
  const probe = new AIDriver(courseDrive(Drive, course), line, {level: 'hard'});
  const banded = new AIDriver(courseDrive(Drive, course), line, {level: 'medium'});
  banded.pace = 2; check(banded.pace === 1.06, 'pace clamps to 1.06'); banded.pace = 0; check(banded.pace === 1, 'pace 0 reads as 1');
  check([[NaN, 1], [0, 1], [1.2, 1.05], [.5, .9], ['x', 1]].every(([skill, want]) => new AIDriver(courseDrive(Drive, course), line, {level: 'hard', skill}).skill === want), 'skill clamped to .9..1.05');
  check((() => { try { new AIDriver(courseDrive(Drive, course), line, {level: 'insane'}); return false; } catch { return true; } })(), 'unknown level throws');
  check(Object.isFrozen(LEVELS) && L.every(l => Object.isFrozen(LEVELS[l])), 'LEVELS frozen');
  {
    const d = courseDrive(Drive, course); d.startS = 3000; d.startOffset = d.laneAt(3000); d.reset();
    const ai = new AIDriver(d, line, {level: 'hard', seed: 1}), junk = [{s: NaN, offset: 2, speed: 20}, {s: 3050, offset: NaN, speed: 10}, {s: 3080, offset: 3, speed: NaN}, {s: Infinity, offset: 3, speed: 10}];
    for (let i = 0; i < 120; i++) d.tick(STEP, {brake: 1});
    let bad = 0;
    for (let i = 0; i < 1200; i++) d.tick(STEP, (rem, step) => { const o = ai.control(step, junk); if (!(o.throttle >= 0 && o.throttle <= 1 && o.brake >= 0 && o.brake <= 1 && Math.abs(o.steer) <= 1)) bad++; return o; });
    check(bad === 0 && d.s > 3200, `garbled field: ${bad} bad inputs, ${fmt(d.s - 3000, 0)} m in 10 s`);
  }
  check(!LEVELS.hard.rubber && L.every(l => LEVELS[l].attack <= .03), 'no rubber band on Hard; attack at most 3%');
  { const hard = new AIDriver(courseDrive(Drive, course), line, {level: 'hard'}); hard.pace = 1.05; check(hard.pace === 1, 'pace stays 1 where the level offers no rubber band'); }
  check(R.contract.same, 'a field run twice is the same race');
  check(R.contract.contract && R.contract.hits === 0, 'fresh objects every frame, sorted every step: the same race as the plain field, no AI contact');
  if (failed.length) {
    console.log(`\nShort (${failed.length}):\n  ` + failed.join('\n  '));
    assert.fail(`ai-driver: ${failed.length} checks short`);
  }
  console.log(`\nai-driver ok in ${fmt((performance.now() - began) / 1000)} s`);
}
