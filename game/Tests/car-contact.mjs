// Car against car (Tools/car-contact.js) with real Drives on the course.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld, KINDS} from '../Tools/contact.js';
import {Z4} from '../Tools/z4.js';
import {tune} from '../Tools/rear-drive.js';
import {autopilot} from '../Tools/lap.js';
import * as CC from '../Tools/car-contact.js';
const {STEP, CAR_BOX, REACH, NUDGE, inReach, contactStep, contactPair, resetPair, solveField, carContact, bodyFromDrive, driveFromBody,
  kinematicBody, remoteBody, remoteContact, drawnPose, overlap, collide, reportHit} = CC;

const course = JSON.parse(readFileSync(new URL('../Content/Course.json', import.meta.url)));
const P = course.points;
// As Tools/play.js: the road's half-width at a station.
const width = s => { const p = P[Math.max(0, Math.min(P.length-1, Math.round(s/2)))]; return Math.max(3.5, p[3]*3.25+p[4]); };
// A straight with a wide right-hand carriageway (half-width 11.7 m).
const S0 = 5600;
const car = (s, offset, speed=0, relativeYaw=0) => {
  const d = new Drive(P);
  d.courseWidth = width; d.startS = s; d.startOffset = offset; d.reset();
  d.speed = d.wheelSpeed = speed; d.relativeYaw = relativeYaw;
  return d;
};
const LENGTH = CAR_BOX.front-CAR_BOX.rear, WIDTH = 2*CAR_BOX.half, m = Z4.mass, I = m*tune.inertia;
const A = {}, B = {}, O = {};
const wrap = x => x-2*Math.PI*Math.round(x/(2*Math.PI));
const momentum = (a, b) => { bodyFromDrive(a, A); bodyFromDrive(b, B); return [m*(A.vx+B.vx), m*(A.vy+B.vy)]; };
// Kinetic energy with the car's own yaw rate (the barrier's turn is not in it).
const energy = cars => cars.reduce((e, d) => e+.5*m*(d.speed**2+(d.lateral ?? 0)**2)+.5*I*d.yawRate**2, 0);
const depth = (a, b) => overlap(bodyFromDrive(a, A), bodyFromDrive(b, B), O)?.depth ?? 0;
const deepest = cars => { let d = 0; for (let i = 0; i < cars.length; i++) for (let j = i+1; j < cars.length; j++) d = Math.max(d, depth(cars[i], cars[j])); return d; };
const roadSide = d => { const yaw = d.at(d.s).yaw; bodyFromDrive(d, A); return -A.vx*Math.sin(yaw)+A.vy*Math.cos(yaw); };
const edge = s => width(s)-.94;
const WORST_PACK = +(process.env.WORST_PACK ?? .15);
// The most a car moves in a step: MOVE 0.1 m in the world, plus up to 1% on
// a bend from mapping it onto Drive's station and offset (straight segments
// between 2 m knots, the heading interpolated).
const MOVED = .101;

// The header's loop, run from its own text: what the header says is what is tested.
const source = readFileSync(new URL('../Tools/car-contact.js', import.meta.url), 'utf8');
const recipe = source.slice(source.indexOf('// <stepField>\n')+15, source.indexOf('// </stepField>')).replace(/^\/\/ ?/gm, '');
const stepField = new Function('contactStep', 'STEP', 'solveField', `${recipe}\nreturn stepField;`)(contactStep, STEP, solveField);
assert.ok(recipe.includes('function stepField') && recipe.includes('solveField(cars, pairs)'), 'recipe found in the header');
// One run of a field: every step, the largest single move of any car and the
// kinetic energy change of the contact pass (energy rises nowhere).
const field = (cars, seconds, controls, watch) => {
  const pairs = [];
  let move = 0, rise = 0;
  for (let i = 0; i < seconds/STEP; i++) {
    const held = cars.map(c => [c.s, c.offset]);
    // stepField's own tick and contact, with the energy read between them.
    contactStep();
    cars.forEach((c, k) => c.tick(STEP, controls(k, c, i)));
    const e0 = energy(cars), at = cars.map(c => { bodyFromDrive(c, A); return [A.x, A.y]; });
    solveField(cars, pairs);
    rise = Math.max(rise, energy(cars)-e0);
    // How far the contact moved each car in the world (station is not metres off the centre line).
    cars.forEach((c, k) => { bodyFromDrive(c, A); move = Math.max(move, Math.hypot(A.x-at[k][0], A.y-at[k][1])); });
    watch?.(i, held);
  }
  return {move, rise};
};

// Cost first, before other sections show the module other object shapes.
{
  const time = (n, f) => { const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) f(i); return Number(process.hrtime.bigint()-t)/n/1000; };
  const far = [car(S0, 3, 20), car(S0+30, 3, 20)], near = [car(S0, -4, 20), car(S0+3, 4, 20)], touch = [car(S0, 2, 20), car(S0, 2+WIDTH-.004, 20)];
  const reset = () => { touch[0].offset = 2; touch[1].offset = 2+WIDTH-.004; touch[0].lateral = .3; touch[1].lateral = -.3; touch[0].yawRate = touch[1].yawRate = 0; };
  const pf = contactPair(), pn = contactPair(), pt = contactPair();
  for (let k = 0; k < 2; k++) { time(2e5, () => carContact(far[0], far[1], pf)); time(2e5, () => carContact(near[0], near[1], pn)); time(2e5, () => { reset(); contactStep(); carContact(touch[0], touch[1], pt); }); }
  const tFar = time(1e6, () => carContact(far[0], far[1], pf)), tNear = time(1e6, () => carContact(near[0], near[1], pn));
  const tReset = time(1e6, () => { reset(); contactStep(); });
  const tTouch = time(1e6, () => { reset(); contactStep(); carContact(touch[0], touch[1], pt); })-tReset;
  console.log(`cost per carContact: apart along the road ${tFar.toFixed(3)} µs, within ${2*REACH} m of station but apart ${tNear.toFixed(3)} µs, touching ${tTouch.toFixed(3)} µs`);
}

// Any meeting of two free bodies keeps momentum, and angular momentum about
// the contact point, and never gains energy.
{
  let seed = 7;
  const rnd = () => (seed = (seed*1103515245+12345) % 2147483648)/2147483648;
  const a = {}, b = {}, a0 = {}, b0 = {}, ke = x => .5*x.m*(x.vx**2+x.vy**2)+.5*x.I*x.w**2;
  const L = (x, ox, oy) => x.m*((x.x-ox)*x.vy-(x.y-oy)*x.vx)+x.I*x.w;
  let hits = 0;
  for (let i = 0; i < 20000; i++) {
    kinematicBody(0, 0, rnd()*7, 40*(rnd()-.5), 40*(rnd()-.5), 4*(rnd()-.5), a);
    kinematicBody(9*(rnd()-.5), 5*(rnd()-.5), rnd()*7, 40*(rnd()-.5), 40*(rnd()-.5), 4*(rnd()-.5), b);
    a.kinematic = b.kinematic = false; b.m = 1200+900*rnd(); b.I = b.m*1.38;
    Object.assign(a0, a); Object.assign(b0, b);
    const C = collide(a, b, {sweep:rnd() < .5 ? STEP : 0});
    if (!C) continue;
    hits++;
    assert.ok(ke(a)+ke(b) <= (ke(a0)+ke(b0))*(1+1e-12)+1e-9, 'energy never rises');
    assert.ok(Math.abs(a.m*a.vx+b.m*b.vx-a0.m*a0.vx-b0.m*b0.vx) < 1e-6 && Math.abs(a.m*a.vy+b.m*b.vy-a0.m*a0.vy-b0.m*b0.vy) < 1e-6, 'momentum kept');
    assert.ok(Math.abs(L(a, C.px, C.py)+L(b, C.px, C.py)-L(a0, C.px, C.py)-L(b0, C.px, C.py)) < 1e-5, 'angular momentum kept');
    assert.ok(a.x === a0.x && b.y === b0.y, 'collide does not move bodies');
  }
  assert.ok(hits > 5000);
  console.log(`random meetings: ${hits} of 20000 touched; momentum, angular momentum and energy checked on each`);
}

// Pose and round trip; the spin is the yaw rate (the barrier's own turn is not).
{
  const d = car(S0, 3.1, 17, .2), p = d.pose(), b = bodyFromDrive(d, {});
  assert.ok(Math.abs(b.x-p.x) < 1e-9 && Math.abs(b.y-p.y) < 1e-9 && Math.abs(b.yaw-p.yaw) < 1e-9, 'same pose as Drive.pose');
  const before = {speed:d.speed, lateral:d.lateral, s:d.s, offset:d.offset};
  driveFromBody(d, b);
  assert.ok(Math.abs(d.speed-before.speed) < 1e-9 && d.s === before.s && d.offset === before.offset, 'round trip');
  d.alignTime = .3; d.alignTarget = .7; d.yawRate = .2;
  const t = bodyFromDrive(d, {});
  assert.ok(t.w === .2, 'w is the yaw rate');
}

// Apart: nothing beyond the radius, nothing between boxes that only nearly touch.
{
  assert.equal(carContact(car(S0, 3, 20), car(S0+11, 3, 20)), null);
  assert.equal(carContact(car(S0, -3, 20), car(S0, 3, 20)), null);
  assert.equal(carContact(car(S0, 2, 20), car(S0, 2+WIDTH+.01, 20)), null);
  assert.equal(carContact(car(S0, 2, 20), car(S0+LENGTH+.01, 2, 20)), null);
}

// A square rear-end at +5 m/s between equal cars; restitution ramps in from
// 1 m/s (a 1.5 m/s tap parts at half the full 12%).
{
  const a = car(S0, 3, 15), b = car(S0+LENGTH-.01, 3, 10);
  const p0 = momentum(a, b), e0 = energy([a, b]);
  const C = carContact(a, b, contactPair());
  assert.ok(C && Math.abs(C.dv-5) < 1e-6, 'closing at 5 m/s');
  const p1 = momentum(a, b);
  assert.ok(Math.hypot(p1[0]-p0[0], p1[1]-p0[1]) <= .02*Math.hypot(...p0) && energy([a, b]) <= e0);
  // Restitution is ContactWorld's car material (KINDS.car.e = 0.1): 12.5 ∓ 0.25.
  assert.ok(Math.abs(a.speed-12.25) < .05 && Math.abs(b.speed-12.75) < .05 && Math.abs(a.yawRate) < .01, `nearly swapped ${a.speed} ${b.speed}`);
  const c = car(S0, 3, 11.5), d = car(S0+LENGTH-.01, 3, 10);
  carContact(c, d);
  assert.ok(Math.abs(d.speed-c.speed-.5*.1*1.5) < .005, 'ramped restitution');
  console.log(`rear-end 15→10 m/s: ${a.speed.toFixed(2)} / ${b.speed.toFixed(2)} m/s, no spin`);
}

// A flat door-to-door swipe: pushed apart, bounded yaw, panels rub.
{
  const a = car(S0, 2, 20), b = car(S0+.5, 2+WIDTH-.01, 18);
  a.lateral = 1; b.lateral = -1;
  const C = carContact(a, b, contactPair());
  assert.ok(C && C.slide > 0 && roadSide(a) < 0 && roadSide(b) > 0 && a.speed < 20 && b.speed > 18);
  assert.ok(Math.abs(a.yawRate) < .5 && Math.abs(b.yawRate) < .5);
  assert.ok(a.carContactRub > 0 && a.carContactRub === b.carContactRub, 'rub speed for the sound hook');
}

// Overlapping spawns ease apart within a second, without launching.
for (const gap of [1, .3, 0]) {
  const cars = [car(S0, 3, 0), car(S0+gap*.2, 3+gap, 0)];
  let fastest = 0, t = 0;
  const pairs = [];
  for (; t < 2 && depth(cars[0], cars[1]) > .006; t += STEP) {
    stepField(cars, pairs, () => ({brake:1}));
    fastest = Math.max(fastest, ...cars.map(c => Math.hypot(c.speed, c.lateral)));
  }
  assert.ok(t < 1 && fastest < 1, `overlap ${WIDTH-gap} m: apart in ${t.toFixed(2)} s at ${fastest} m/s`);
}

// Ten seconds side by side at 25 m/s, steering into each other.
{
  const cars = [car(S0, 2, 25), car(S0, 2+WIDTH+.02, 25)], solo = car(S0, 2, 25), pairs = [];
  let deep = 0, over = 0, touches = 0, spin = 0;
  for (let i = 0; i < 1200; i++) {
    touches += stepField(cars, pairs, k => ({throttle:.4, steer:k ? -.05 : .05}));
    solo.tick(STEP, {throttle:.4});
    over = Math.max(over, cars[0].speed-solo.speed, cars[1].speed-solo.speed);
    if (i >= 120) deep = Math.max(deep, depth(cars[0], cars[1]));
    spin = Math.max(spin, Math.abs(cars[0].yawRate), Math.abs(cars[1].yawRate));
  }
  assert.ok(touches > 900 && over < .1 && deep <= .05 && spin < .2, `rub: ${touches} ${over} ${deep} ${spin}`);
  console.log(`rub 10 s: ${touches} touching steps, deepest ${deep.toFixed(4)} m, yaw ≤ ${spin.toFixed(3)} rad/s`);
}

// R4: idle cars are free bodies; finished cars are out of contact.
{
  const a = car(S0, 3, 10), b = car(S0+LENGTH-.01, 3, 0);
  b.contactIdle = true;
  assert.ok(carContact(a, b) && b.speed > 4, 'idle: shoved like any car');
  const c = car(S0, 3, 10), d = car(S0+LENGTH-.01, 3, 0);
  d.finished = true;
  assert.equal(carContact(c, d), null, 'finished: no contact');
  assert.equal(c.speed, 10);
  assert.equal(solveField([c, d], []), 0);
}

// Broken cars touch nothing and move nobody.
{
  // R6.2: huge finite motion too (ac16ba61: yawRate 1e300 gave the neighbour -2.2e296 m/s).
  for (const [k, v] of [['offset', NaN], ['relativeYaw', NaN], ['lateral', Infinity], ['speed', NaN], ['yawRate', NaN], ['yawRate', 1e300], ['speed', 1e300], ['yawRate', 9], ['lateral', 101]]) {
    const a = car(S0, 3, 20), b = car(S0, 3+WIDTH-.05, 20), keep = [a.s, a.offset, a.speed, a.lateral, a.yawRate];
    b[k] = v;
    assert.equal(carContact(a, b), null, `${k} ${v}`);
    assert.deepEqual([a.s, a.offset, a.speed, a.lateral, a.yawRate], keep);
  }
  assert.equal(overlap({x:0, y:0, yaw:NaN}, {x:1, y:0, yaw:0}), null);
  for (const mass of [0, -5, Infinity, NaN]) {
    const c = car(S0, 3, 20), d = car(S0, 4.8, 20);
    d.contactMass = mass; d.lateral = -2;
    assert.ok(carContact(c, d) && [c.lateral, d.lateral].every(Number.isFinite), `contactMass ${mass}`);
  }
  const body = bodyFromDrive(car(S0, 3, 20), {});
  for (const bad of [{m:0}, {I:0}, {m:Infinity}]) assert.equal(collide(body, Object.assign(bodyFromDrive(car(S0, 4.8, 20), {}), bad)), null);
  assert.equal(collide(body, kinematicBody(NaN, body.y, 0)), null);
}

// R4: no teleport. Every kind of partner, overlap and angle: one step moves
// no car more than 0.35 m (49a40624: 9.43 m along the road in one step).
{
  let worst = 0;
  for (const kind of ['idle', 'remote-static', 'remote-25', 'free']) for (const yaw of [.001, .01, .05]) for (const lap of [.03, .15, .5]) {
    const a = car(S0, edge(S0), kind === 'remote-25' ? 25 : 10, -.02), b = car(S0, edge(S0)-WIDTH+lap-.1*yaw, kind === 'remote-25' ? 25 : 0, yaw);
    a.onEdge = true; a.leanTime = .01;
    contactStep();
    const s0 = a.s, o0 = a.offset, bs = b.s, bo = b.offset;
    if (kind.startsWith('remote')) { const g = bodyFromDrive(b, {}), r = kinematicBody(g.x, g.y, g.yaw, g.vx, g.vy, 0, {}); r.s = b.s; remoteContact(a, r, contactPair()); }
    else { if (kind === 'idle') b.contactIdle = true; carContact(a, b, contactPair()); }
    worst = Math.max(worst, Math.hypot(a.s-s0, a.offset-o0), Math.hypot(b.s-bs, b.offset-bo));
  }
  assert.ok(worst <= MOVED, `largest single-step move ${worst} m`);
}

// R4: piles clear. Eight cars stacked (on the barrier, on the open road, within
// a metre, the s 1560 barrier with no room across): under 5 cm of overlap within
// 5 s, nobody past their barrier (49a40624: the barrier pile stuck at ~1 m;
// 3e0279e6: the 1560 stack 1.67 m after 3 s). R6.4: gently, at CRAWL 3 m/s a
// car while they stand (ac16ba61: 0.18-0.30 m steps, 12 m/s for 0.75 s).
const CRAWLED = 3*STEP*1.02;  // plus the bend mapping, as MOVED
for (const [name, layout] of [['on the barrier', i => [S0+i*.5, edge(S0)]], ['identical', () => [S0, 3]], ['within 1 m', i => [S0+(i%3)*.4, 3+(i%2)*.5]],
  ['bend 1570 outside', i => [1570+i*.6, -(edge(1570))+(i%2)*.4]], ['stack at s 1560', i => [1560+i*.3, -edge(1560)]]]) {
  const cars = Array.from({length:8}, (_, i) => { const [s, o] = layout(i); return car(s, o, 0); });
  let clear = 0, past = 0;
  const {move, rise} = field(cars, 5, () => ({brake:1}), i => {
    if (!clear && deepest(cars) < .05) clear = (i+1)*STEP;
    for (const c of cars) past = Math.max(past, Math.abs(c.offset)-edge(c.s));
  });
  assert.ok(clear > 0 && move <= CRAWLED && past < .01 && rise <= 1e-6, `pile ${name}: clear at ${clear} s, move ${move}, past barrier ${past}, energy ${rise}`);
  console.log(`pile of 8 ${name}: under 5 cm at ${clear.toFixed(2)} s, largest step ${move.toFixed(3)} m`);
}

// R4: packs into tight bends and onto the barrier, held or not: the contact
// pass never adds energy, nothing teleports, overlaps stay small.
{
  const toward = (c, target, v) => ({steer:Math.max(-1, Math.min(1, .3*(target-c.offset)-1.5*c.relativeYaw-.1*c.lateral)), throttle:Math.max(0, Math.min(1, .3+.4*(v-c.speed))), brake:c.speed > v+2 ? .3 : 0});
  let rise = 0, move = 0, deep = 0;
  for (const [s0, side, n, v] of [[1570, -1, 5, 22], [1570, -1, 3, 12], [9064, -1, 8, 22], [1570, 1, 5, 12], [9064, 1, 8, 12]]) {
    const cars = Array.from({length:n}, (_, i) => car(s0-i*LENGTH*.7, side*(edge(s0-i*3)-(i%2)*(WIDTH+.02)), v+(n-i)*.3));
    const r = field(cars, 4, (i, c) => toward(c, side*(width(c.s)+2), v+i*1.2), i => { if (i >= 120) deep = Math.max(deep, deepest(cars)); });
    rise = Math.max(rise, r.rise); move = Math.max(move, r.move);
  }
  assert.ok(rise <= 1e-6, `energy rose ${rise} J`);
  assert.ok(move <= MOVED && deep < .1, `barrier packs: step ${move} m, overlap ${deep} m`);
  console.log(`barrier packs: energy never rose (worst ${rise.toExponential(1)} J), largest step ${move.toFixed(3)} m, deepest ${deep.toFixed(3)} m`);
}

// R4: a car its barrier is turning (align) is not a bat: its contact spin is
// its yaw rate alone (49a40624: +6 kJ to a neighbour, yawRate -0.85 to -2.33).
{
  const a = car(S0, edge(S0), 20), b = car(S0+.5, edge(S0)-WIDTH+.02, 20);
  a.onEdge = true; a.leanTime = .01; a.alignTime = .3; a.alignTarget = .5; b.lateral = 2;
  const e0 = energy([a, b]), ya = a.yawRate;
  carContact(a, b);
  assert.ok(energy([a, b]) < e0 && Math.abs(a.yawRate-ya) < .1, 'turned car: no energy, no kick');
  // Two cars rubbing on the outside barrier of the bend for 6 s: a yaw kick
  // only from a real knock, never from a slow rub (the turn's swats were).
  const cars = [car(1570, -5.56, 18), car(1570.3, -5.56+WIDTH+.005, 18)], pair = contactPair();
  let kick = 0, knocks = 0;
  for (let i = 0; i < 720; i++) {
    contactStep();
    cars.forEach(c => c.tick(STEP, {steer:Math.max(-1, Math.min(1, .4*(-30-c.offset)-1.5*c.relativeYaw)), throttle:.3}));
    const w0 = cars[0].yawRate, w1 = cars[1].yawRate, C = carContact(cars[0], cars[1], pair);
    if (!C) continue;
    const k = Math.max(Math.abs(cars[0].yawRate-w0), Math.abs(cars[1].yawRate-w1));
    if (C.dv < 1) kick = Math.max(kick, k); else knocks++;
  }
  assert.ok(kick < .3, `rub on the barrier: yaw kick ${kick} rad/s without a knock`);
  console.log(`turned car: no energy, no kick; barrier rub: largest yaw kick without a knock ${kick.toFixed(3)} rad/s (${knocks} knocks)`);
}

// Corner clips are solved through the face they came in by, at any closing
// speed; a 40+40 m/s head-on with 16 cm of overlap is a hit.
{
  let miss = 0;
  for (const closing of [5, 10, 20, 30, 40]) for (const lap of [.03, .1, .25]) for (let k = 0; k < 10; k++) {
    const a = car(S0, 3+WIDTH-lap, 20+closing), b = car(S0+LENGTH+.02+k/10*closing*STEP, 3, 20), pair = contactPair();
    let J = 0, any = false;
    for (let i = 0; i < 40; i++) { contactStep(); a.tick(STEP); b.tick(STEP); const C = carContact(a, b, pair); if (C) { any = true; J += C.jn; } }
    if (any && J < 1) miss++;
  }
  assert.equal(miss, 0, 'corner clips with no impulse');
  const a = car(S0, 3, 40), b = car(S0+4.6, 4.7, 40, Math.PI), pair = contactPair();
  let J = 0;
  for (let i = 0; i < 30; i++) { contactStep(); a.tick(STEP); b.tick(STEP); const C = carContact(a, b, pair); if (C) J += C.jn; }
  assert.ok(J > 1e4, `head-on ${J}`);
}

// The header's field: a race grid of eight (player behind with a world), AI
// on lanes with swerves, 20 s; overlaps small, packs of 3 and 8 cost.
for (const n of [3, 8]) {
  const cars = Array.from({length:n}, (_, i) => { const lane = i%2 ? 4.6 : 2.2, d = car(1420-4*i, lane, 14); d.laneAt = () => lane; return d; });
  const cruise = cars.map((_, i) => 14+1.2*i), pairs = [];
  let deep = 0, fastest = 0, time = 0n, touches = 0;
  for (let i = 0; i < 8/STEP; i++) {
    const t0 = process.hrtime.bigint();
    touches += stepField(cars, pairs, k => autopilot(cars[k], cruise[k]));
    time += process.hrtime.bigint()-t0;
    if (i >= 120) deep = Math.max(deep, deepest(cars));
    for (const c of cars) fastest = Math.max(fastest, c.speed);
  }
  assert.ok(deep < .05 && fastest < Math.max(...cruise)+1, `pack of ${n}: ${deep} ${fastest}`);
  console.log(`pack of ${n}: ${touches} touching pair-steps in 8 s, deepest ${deep.toFixed(3)} m, ${(Number(time)/(8/STEP)/1000).toFixed(1)} µs per step (ticks and contact)`);
}

// The player hears from 0.35 m/s of its own change of speed, is dented from
// 1.5, once per knock, cosmetically: no crumple, wobble, rub or loose parts.
{
  const world = new ContactWorld(P, {urban:()=>false, limit:8});
  const ram = (speed, options) => {
    const p = car(S0, 3, speed), ai = car(S0+LENGTH-.01, 3, 0);
    p.attachWorld(world); p.s = S0; p.offset = 3; p.speed = p.wheelSpeed = speed;
    const D = p.damage, i0 = p.impact.id, d0 = D.serial, counts = [p.contacts, p.hits, p.penaltyDue, p.wallPenalty, p.wallTime];
    const pairs = [];
    for (let i = 0; i < 60; i++) { contactStep(); p.tick(STEP); ai.tick(STEP); solveField([p, ai], pairs); }
    assert.deepEqual([p.contacts, p.hits, p.penaltyDue, p.wallPenalty, p.wallTime], counts, 'never a wall hit');
    assert.ok(D.zone.every(z => z === 0) && D.wobble.every(z => z === 0) && D.rub === 0 && D.loose === 0, 'cosmetic only');
    return [p.impact.id-i0, D.events.filter(e => e.id > d0 && e.kind === 'car').length, p.impact.kind];
  };
  assert.deepEqual(ram(16), [1, 1, 'car'], 'a ram: one sound, one dent');
  assert.deepEqual(ram(1.5).slice(0, 2), [1, 0], 'a tap: a sound, no dent');
  assert.deepEqual(ram(.4).slice(0, 2), [0, 0], 'a touch: silent');
  // A remote rammed square at rest: one knock through remoteContact.
  const p = car(S0, 3, 16), r = car(S0+LENGTH-.01, 3, 0), body = {}, pair = contactPair();
  p.attachWorld(world); p.s = S0; p.offset = 3; p.speed = p.wheelSpeed = 16;
  const i0 = p.impact.id;
  for (let i = 0; i < 60; i++) { contactStep(); p.tick(STEP); const g = bodyFromDrive(r, {}); kinematicBody(g.x, g.y, g.yaw, 0, 0, 0, body).s = r.s; remoteContact(p, body, pair); }
  assert.equal(p.impact.id-i0, 1);
  const ai = car(S0, 3, 10), snapshot = JSON.stringify(ai);
  reportHit(ai, {jn:9000, jt:0, fresh:true, a:{lx:0, ly:0}, b:{lx:0, ly:0}, nx:1, ny:0, px:0, py:0, slide:3, dt:STEP}, 'a');
  assert.equal(JSON.stringify(ai), snapshot, 'no-op without a world');
}

// R4 remote: safe primitive. It stops the local car through the centre of
// mass; beyond that at most 3 m/s and 1 rad/s an episode; the budget refills
// once the episode is over; stale and glitching poses are not solid.
{
  const road = car(S0, 2, 20).at(S0).yaw, lx = -Math.sin(road), ly = Math.cos(road), tx = Math.cos(road), ty = Math.sin(road);
  // Rammed square at 16 m/s into a remote at rest: stopped, no spin.
  {
    const a = car(S0, 3, 16), g = bodyFromDrive(car(S0+LENGTH-.01, 3, 0), {}), r = kinematicBody(g.x, g.y, g.yaw, 0, 0, 0, {}), pair = contactPair();
    r.s = S0+LENGTH;
    let spin = 0;
    for (let i = 0; i < 60; i++) { contactStep(); a.tick(STEP); remoteContact(a, r, pair); spin = Math.max(spin, Math.abs(a.yawRate)); }
    assert.ok(a.speed < .5 && spin < .01 && depth(a, car(S0+LENGTH-.01, 3, 0)) < .02, `stopped by a remote: ${a.speed} m/s, spin ${spin}`);
  }
  // A remote pushing sideways at 60 m/s at an offset corner: capped.
  for (const along of [0, 2.5, -3.5]) {
    const a = car(S0, 2, 20), pair = contactPair(), r = {}, v0 = bodyFromDrive(a, {});
    let dv = 0, w = 0;
    for (let i = 0; i < 30; i++) {
      contactStep();
      const me = bodyFromDrive(a, {});
      kinematicBody(me.x+lx*(WIDTH-.05)+tx*along, me.y+ly*(WIDTH-.05)+ty*along, me.yaw, me.vx-60*lx, me.vy-60*ly, 0, r).s = a.s;
      remoteContact(a, r, pair);
      const now = bodyFromDrive(a, {});
      dv = Math.max(dv, Math.hypot(now.vx-v0.vx, now.vy-v0.vy)); w = Math.max(w, Math.abs(a.yawRate));
    }
    assert.ok(dv <= 3+1e-9 && w <= 1+1e-9, `shoved at ${along}: ${dv} m/s, ${w} rad/s`);
  }
  // Stale (older than 150 ms) and glitching (drawn pose outrunning its speed) are not solid.
  {
    const a = car(S0, 2, 20), g = bodyFromDrive(car(S0, 2+WIDTH-.1, 20), {}), pair = contactPair();
    const r = kinematicBody(g.x, g.y, g.yaw, g.vx, g.vy, 0, {}); r.s = S0; r.age = 200;
    contactStep();
    assert.equal(remoteContact(a, r, pair), null, 'stale');
    assert.ok(pair.phantom && a.lateral === 0, 'stale: not solid');
    const b = car(S0, 2, 20), pair2 = contactPair(), q = kinematicBody(g.x-lx*2, g.y-ly*2, g.yaw, g.vx, g.vy, 0, {});
    q.s = S0;
    contactStep(); remoteContact(b, q, pair2);
    q.x += lx*1.9; q.y += ly*1.9;
    contactStep();
    assert.equal(remoteContact(b, q, pair2), null, 'a drawn pose jumping 1.9 m in a step');
    assert.ok(pair2.phantom && b.lateral === 0);
    // R5: a velocity no car has (1e9 m/s) is a ghost, not a bulldozer.
    const c = car(S0, 2, 20), pair3 = contactPair(), z = kinematicBody(g.x, g.y, g.yaw, 1e9, -1e9, 0, {});
    z.s = S0; contactStep();
    assert.ok(remoteContact(c, z, pair3) === null && pair3.phantom, 'garbage velocity');
  }
  // The budget refills once the episode is over.
  {
    const a = car(S0, 2, 20), pair = contactPair(), r = {};
    for (let i = 0; i < 60; i++) {
      contactStep();
      const me = bodyFromDrive(a, {});
      kinematicBody(me.x+lx*(WIDTH-.05), me.y+ly*(WIDTH-.05), me.yaw, me.vx-30*lx, me.vy-30*ly, 0, r).s = a.s;
      remoteContact(a, r, pair);
    }
    assert.ok(pair.used >= 3-1e-9, `spent while touching: ${pair.used}`);
    // R5: not within the episode (3e0279e6: 0.5 m/s back after 20 steps apart).
    for (let i = 0; i < 20; i++) { contactStep(); r.x += 50; remoteContact(a, r, pair); }
    assert.ok(pair.used >= 3-1e-9, `refilled within the episode: ${pair.used}`);
    for (let i = 0; i < 130; i++) { contactStep(); r.x += 50; remoteContact(a, r, pair); }
    assert.ok(pair.used < 1, `refilled apart: ${pair.used}`);
    resetPair(pair);
    assert.ok(pair.used === 0 && !pair.touching, 'resetPair');
  }
}

// R6.3: a remote driving on into a parked car at 10 m/s is dropped, not a
// bulldozer (ac16ba61: pushed 9.7 m); one whose packet is late but not stale
// keeps its velocity (ac16ba61: faded, it read as braking: a follower lost 8 m/s).
{
  const a = car(S0, 3, 0), pair = contactPair(), r = {}, g = bodyFromDrive(car(S0-LENGTH-.3, 3, 10), {}), s0 = a.s;
  for (let i = 0; i < 120; i++) {
    contactStep(); a.tick(STEP, {brake:1});
    kinematicBody(g.x+g.vx*STEP*i, g.y+g.vy*STEP*i, g.yaw, g.vx, g.vy, 0, r).s = a.s;
    remoteContact(a, r, pair);
  }
  assert.ok(Math.abs(a.s-s0) < 1, `bulldozed ${a.s-s0} m`);
  const f = car(S0, 3, 20), q = {}, p = bodyFromDrive(car(S0+LENGTH-.02, 3, 20), {}), tx = Math.cos(p.yaw), ty = Math.sin(p.yaw);
  remoteBody([1, p.x-tx, p.y-ty, 0, p.yaw, 0, 0, S0+LENGTH-1], [0, p.x-2*tx, p.y-2*ty, 0, p.yaw, 0, 0, S0+LENGTH-2], 50, q);
  remoteBody([2, p.x, p.y, 0, p.yaw, 0, 0, S0+LENGTH], [1, p.x-tx, p.y-ty, 0, p.yaw, 0, 0, S0+LENGTH-1], 50, q, 120);
  contactStep(); remoteContact(f, q, contactPair());
  assert.ok(q.vx*tx+q.vy*ty > 19 && f.speed > 19, `late packet: remote ${q.vx*tx+q.vy*ty} m/s, follower ${f.speed}`);
}

// remoteBody: sideways clamp, glitch packets, NaN station, repeated packets,
// a stalled stream, a car that has just stopped.
{
  const r = {};
  remoteBody([1, 0, 0, 0, 0, 0, 0, 100], [0, 0, 0, 0, 0, 0, 0, 99], 50, r);
  remoteBody([2, 1, .35, 0, 0, 0, 0, 101], [1, 0, 0, 0, 0, 0, 0, 100], 50, r);
  assert.ok(!r.glitch && Math.abs(r.vy) <= 4+1e-9 && r.vx > 0, '7 m/s across: clamped to SIDE');
  const v = r.vx;
  remoteBody([2, 1, .35, 0, 0, 0, 0, 101], [2, 1, .35, 0, 0, 0, 0, 101], 50, r);
  assert.equal(r.vx, v);
  // R5: a packet 1 m sideways (20 m/s across) or turned 0.5 rad is a glitch, not learned.
  remoteBody([3, 2, 1.35, 0, 0, 0, 0, 102], [2, 1, .35, 0, 0, 0, 0, 101], 50, r);
  assert.ok(r.glitch && r.vx === v, 'a sideways jump is a glitch');
  remoteBody([4, 3, 1.35, 0, .5, 0, 0, 103], [3, 2, 1.35, 0, 0, 0, 0, 102], 50, r);
  assert.ok(r.glitch, 'a turn jump is a glitch');
  // R6.3: back on its line, measured from the last good packet: sane (ac16ba61: a glitch).
  remoteBody([5, 4, .35, 0, 0, 0, 0, 104], [4, 3, 1.35, 0, .5, 0, 0, 103], 50, r);
  assert.ok(!r.glitch && r.vx > v, 'clean after glitches');
  remoteBody([6, 5, .35, 0, 0, 0, 0, NaN], [5, 4, .35, 0, 0, 0, 0, 104], 50, r);
  assert.ok(!r.glitch && Number.isFinite(r.vx));
  remoteBody([7, 6, .35, 0, 0, 0, 0, 105], [6, 5, .35, 0, 0, 0, 0, 104], 50, r, 160);
  assert.ok(r.vx === 0 && r.age === 160 && r.stale === 150, 'stalled: at rest, and stale for remoteContact');
  // R5: stopping. Its last pose moved, and peer-room sends nothing more for a
  // second: parked from the first packet slow enough (3e0279e6: stale at 150 ms).
  const q = {};
  remoteBody([1, 0, 0, 0, 0, 0, 0, 100], [0, -.05, 0, 0, 0, 0, 0, 100], 50, q);
  remoteBody([2, .01, 0, 0, 0, 0, 0, 100], [1, 0, 0, 0, 0, 0, 0, 100], 50, q, 900);
  assert.ok(q.stale === 1100 && q.age < q.stale, 'just stopped: parked');
}

// ---------------------------------------------------------------- round 5
// R6.1: the centres' stop (for a barrier's align, see the packs below) acts
// only while a barrier turns a car, and within friction: an overtaking swerve
// into a flank at 2 m/s across loses under 0.5 m/s of road speed in a step,
// with or without a barrier turning it (ac16ba61: 5.5-6.2 m/s; with align 6).
for (const align of [0, .3]) for (const stag of [3, 3.8]) {
  const a = car(S0-stag-15*.025, 3, 35), b = car(S0, 3+WIDTH+.05, 20), pairs = [];
  a.lateral = 2;
  let worst = 0;
  for (let i = 0; i < 30; i++) {
    contactStep(); a.tick(STEP, {}); b.tick(STEP, {}); a.alignTime = align;
    const va = a.speed, vb = b.speed;
    if (solveField([a, b], pairs)) worst = Math.max(worst, Math.abs(a.speed-va), Math.abs(b.speed-vb));
  }
  assert.ok(worst < .5, `swerve at stagger ${stag}, align ${align}: road speed lost in a step ${worst}`);
}
// The judge's packs into the barrier at speed (the worst of 252 runs): under
// 0.15 m (3e0279e6: 1.37 m; 58bcd399: 0.60 m, the push budget spent in pass 1).
{
  const toward = (c, target, v) => ({steer:Math.max(-1, Math.min(1, .3*(target-c.offset)-1.5*c.relativeYaw-.1*c.lateral)), throttle:Math.max(0, Math.min(1, .3+.4*(v-c.speed))), brake:c.speed > v+2 ? .3 : 0});
  let worst = 0, over = 0, steps = 0, move = 0;
  for (const [s0, side, n, v, mode] of [[9040, -1, 8, 22, 'random'], [9020, -1, 8, 22, 'line'], [1560, 1, 8, 30, 'random'], [9040, 1, 8, 38, 'random'], [1560, 1, 8, 38, 'squeeze'], [9020, -1, 8, 12, 'line']]) {
    const cars = Array.from({length:n}, (_, i) => car(s0-i*(LENGTH+.3), side*(edge(s0-i*3)-(i%3)*(WIDTH+.01)), v+(n-i)*.4));
    const r = field(cars, 4, (k, c, i) => mode === 'random' ? {steer:Math.sin(i*.02+k)*.4, throttle:.6} : mode === 'squeeze' ? toward(c, side*(width(c.s)+2), v+k*1.5) : toward(c, side*(edge(c.s)-.5), v+k*2),
      () => { const d = deepest(cars); worst = Math.max(worst, d); if (d > .1) over++; steps++; });
    move = Math.max(move, r.move);
  }
  assert.ok(worst < WORST_PACK && move <= MOVED, `packs: worst ${worst} m, step ${move} m`);
  console.log(`barrier packs at speed: worst overlap ${worst.toFixed(3)} m, ${(100*over/steps).toFixed(2)}% of steps over 0.1 m, largest step ${move.toFixed(3)} m`);
}
// The hardest known starts near those six (of 270). A pair's own push took a
// car past SPIN mid-step, so its other contacts were skipped: 0.77 m.
{
  const known = [[9040, 34, .5], [9040, 34, 0], [1557, 26, 2.2], [9040, 41, 0], [9034, 41, 3.5], [9045, 41, 1]].map(([s0, v, phase]) => {
    const cars = Array.from({length:8}, (_, i) => car(s0-i*(LENGTH+.3), edge(s0-i*3)-(i%3)*(WIDTH+.01), v+(8-i)*.4));
    let worst = 0;
    const r = field(cars, 4, (k, c, i) => ({steer:Math.sin(i*.02+k+phase)*.4, throttle:.6}), () => { worst = Math.max(worst, deepest(cars)); });
    assert.ok(worst < .3 && r.move <= MOVED && r.rise < 1e-6, `known start ${s0} at ${v} m/s: ${worst} m deep, step ${r.move} m, energy +${r.rise} J`);
    return worst.toFixed(3);
  });
  console.log(`barrier packs, hardest known starts: ${known.join(', ')} m deep`);
}
// A car spinning at the limit beside another in the open: no energy, no car
// thrown further than a step's push, no more spin than SPIN.
for (const w of [-7.9, 7.9]) for (const yaw of [-.4, .4]) for (const v of [0, 20]) {
  const a = car(S0, 3, 20, yaw), b = car(S0+1, 3+WIDTH+.3, v);
  a.yawRate = w;
  const before = energy([a, b]), r = field([a, b], 1, () => ({}));
  assert.ok(r.rise < 1e-6 && r.move <= MOVED && energy([a, b]) < before && Math.max(Math.abs(a.yawRate), Math.abs(b.yawRate)) <= 8, `spin ${w} rad/s in the open: energy +${r.rise} J, step ${r.move} m`);
}
// R6.4: a rub pressed in the 9040 bend stays one contact: a pair parted under
// HOLD steps ago is still counted (not solid), so the count and the rub speed
// do not flicker (ac16ba61: 44 on/off toggles in 3 s).
{
  const toward = (c, target, v) => ({steer:Math.max(-1, Math.min(1, .3*(target-c.offset)-1.5*c.relativeYaw-.1*c.lateral)), throttle:Math.max(0, Math.min(1, .3+.4*(v-c.speed))), brake:c.speed > v+2 ? .3 : 0});
  const a = car(9040, edge(9040)-.05, 20), b = car(9040.3, edge(9040)-WIDTH-.06, 20), pairs = [];
  let toggles = 0, was = false, rubGaps = 0;
  for (let i = 0; i < 360; i++) {
    contactStep();
    a.tick(STEP, toward(a, edge(a.s)-.05, 20)); b.tick(STEP, toward(b, edge(b.s)-WIDTH+.3, 20));
    const now = solveField([a, b], pairs) > 0;
    if (i > 60 && now !== was) toggles++;
    if (i > 60 && now && !(b.carContactRub > 0)) rubGaps++;
    was = now;
  }
  assert.ok(toggles <= 5 && rubGaps === 0, `rub in the bend: ${toggles} toggles, ${rubGaps} steps without a rub speed`);
}
// R5.3: a compliant bumper: a near-square tap stays square (3e0279e6: 0.3°
// at 8 m/s gave 0.80 rad/s), a real corner clip keeps its kick (2.24 rad/s
// at 0.15 rad then).
{
  const kick = (yaw, v) => {
    const a = car(S0, 3, 20+v, yaw), b = car(S0+LENGTH+.05, 3, 20), pairs = [];
    for (let i = 0; i < 180; i++) {
      contactStep(); a.tick(STEP, {throttle:.25}); b.tick(STEP, {throttle:.25});
      const w = [a.yawRate, b.yawRate];
      if (solveField([a, b], pairs)) return Math.max(Math.abs(a.yawRate-w[0]), Math.abs(b.yawRate-w[1]));
    }
    return 0;
  };
  const square = kick(.005, 8), clip = kick(.15, 8);
  assert.ok(square < .15 && clip > 1.1, `tap 0.3°: ${square} rad/s; clip 0.15 rad: ${clip}`);
  console.log(`tap 0.3° at 8 m/s: ${square.toFixed(3)} rad/s; corner clip 0.15 rad: ${clip.toFixed(2)} rad/s`);
}
// R5.4: a new remote's first touch reads no growth left from another one
// (3e0279e6: moved 0.245 m in one step).
{
  const road = car(S0, 2, 20).at(S0).yaw, lx = -Math.sin(road), ly = Math.cos(road), x = car(S0, 2, 20), px = contactPair(), rx = {};
  for (let i = 0; i < 3; i++) { contactStep(); x.tick(STEP); const b = bodyFromDrive(x, {}); kinematicBody(b.x+lx*(WIDTH-.004), b.y+ly*(WIDTH-.004), b.yaw, b.vx, b.vy, 0, rx); assert.ok(remoteContact(x, rx, px), 'a solid touch before'); }
  const a = car(S0+200, 2, 20), r = {}, l2 = a.at(S0+200).yaw;
  contactStep();
  const b = bodyFromDrive(a, {});
  kinematicBody(b.x-Math.sin(l2)*(WIDTH-.25), b.y+Math.cos(l2)*(WIDTH-.25), b.yaw, b.vx+Math.sin(l2), b.vy-Math.cos(l2), 0, r);
  const o0 = a.offset, C = remoteContact(a, r, contactPair());
  assert.ok(C && C.grow === 0 && Math.abs(a.offset-o0) <= Math.max(3, .25/.3)*STEP+1e-9, `first touch moved ${o0-a.offset}`);
}
// R5.5: a NaN station drops that car only (3e0279e6: [A, NaN, B] solved no
// pair); the pairs belong to one field; NUDGE is damage's floor; restitution
// and friction are ContactWorld's car material; a shove is stamped.
{
  const a = car(S0, 3, 20), nan = car(S0+30, 3, 10), b = car(S0+LENGTH-.05, 3, 10);
  nan.s = NaN;
  contactStep();
  assert.equal(solveField([a, nan, b], []), 1);
  assert.ok(Math.abs(a.speed-b.speed) < 1.5 && b.carShoveStep === a.carShoveStep && a.carShoveStep > 0, 'shoved and stamped');
  const pairs = [];
  solveField([car(S0, 3), car(S0+20, 3)], pairs);
  assert.throws(() => solveField([car(S0, 3)], pairs), /changed size/);
  assert.equal(NUDGE, 1.5);
  // R6.5: the step is readable and the stamp is in it; the recipe clamps the
  // accumulator; rooms-only races step the clock; WAIVE is 0.8 s.
  assert.ok(contactStep() === CC.currentStep?.() && CC.WAIVE === 96 && source.includes('acc = Math.min(acc+frameSeconds, .1)') && source.includes('contactStep() first in a rooms-only race'), 'contract');
  const c = car(S0, 3, 15), d = car(S0+LENGTH-.01, 3, 10);
  carContact(c, d, contactPair());
  assert.ok(Math.abs(d.speed-c.speed-KINDS.car.e*5) < .01, 'restitution is KINDS.car.e');
}

// Two browsers, each driving its own car against the other's stream: 20 Hz
// packets (an unchanged pose re-sent once a second, as peer-room does),
// 50-150 ms latency with jitter, drawn with drawnPose (the rooms.js blend),
// remoteContact for the local car. Per side: ghost steps (the remote not
// solid while drawn overlapping), solid steps, the largest speed a contact
// episode gave, yaw kicks, dents, and the largest single-step move.
const browsers = ({L0, R0, Llane, Rlane, Lcruise, Rcruise, seconds=5, jump=null, parked=false, jitter=100}) => {
  let seed = 12345;
  const rnd = () => (seed = (seed*1103515245+12345) % 2147483648)/2147483648;
  const mk = ([s, o, v]) => { const d = car(s, o, v); d.attachWorld(new ContactWorld(P, {urban:()=>false, limit:8})); d.s = s; d.offset = o; d.speed = d.wheelSpeed = v; return d; };
  const L = mk(L0), R = mk(R0);
  const side = [L, R].map(me => ({me, inbox:[], have:null, body:{}, pair:contactPair(), sent:null, sentAt:-1e9,
    deep:0, ghost:0, solid:0, gain:0, ep:0, yaw:0, dents:me.damage.serial, move:0}));
  let seq = 0;
  for (let i = 0, t = 0; i < seconds/STEP; i++, t += STEP) {
    contactStep();
    L.laneAt = () => Llane(t); R.laneAt = () => Rlane(t);
    L.tick(STEP, parked === 'L' ? {brake:1} : autopilot(L, Lcruise(t, side[0])));
    R.tick(STEP, parked === 'R' ? {brake:1} : autopilot(R, Rcruise(t, side[1])));
    // Sent on 60 Hz frames, at least 50 ms apart (peer-room's rule).
    if (i%2 === 0) {
      side.forEach((S, k) => {
        if (t*1000-(S.lastSend ?? -1e9) < 50) return;
        S.lastSend = t*1000;
        const p = S.me.pose(), pose = [++seq, +p.x.toFixed(2), +p.y.toFixed(2), p.z, +p.yaw.toFixed(4), p.pitch, p.groundRoll, +p.s.toFixed(1)];
        const same = S.sent && pose[1] === S.sent[1] && pose[2] === S.sent[2] && pose[4] === S.sent[4];
        if (same && t*1000-S.sentAt < 1000) return;
        if (jump && k === 1 && jump.at <= t && t < jump.at+(jump.dur ?? .05)) { const yaw = S.me.at(S.me.s).yaw; pose[1] -= Math.sin(yaw)*jump.m; pose[2] += Math.cos(yaw)*jump.m; }
        S.sent = pose; S.sentAt = t*1000;
        side[1-k].inbox.push({at:t*1000+50+jitter*rnd(), pose});
      });
    }
    for (const S of side) {
      for (let j = S.inbox.length-1; j >= 0; j--) {
        const msg = S.inbox[j];
        if (msg.at > t*1000) continue;
        S.inbox.splice(j, 1);
        if (!S.have || msg.pose[0] > S.have.pose[0]) S.have = {pose:msg.pose, previous:S.have?.pose ?? msg.pose, at:t*1000, gap:msg.pose[0]-(S.have?.pose[0] ?? msg.pose[0])};
      }
      if (!S.have) continue;
      const e = S.have, now = t*1000;
      remoteBody(e.pose, e.previous, (e.gap&65535)*50, S.body, now-e.at);
      drawnPose(e, now, S.body);
      const before = bodyFromDrive(S.me, {}), w0 = S.me.yawRate, s0 = S.me.s, o0 = S.me.offset;
      const C = remoteContact(S.me, S.body, S.pair);
      if (S.pair.phantom) S.ghost++;
      if (C) {
        S.solid++;
        const after = bodyFromDrive(S.me, {});
        S.ep = (C.episode ? 0 : S.ep)+Math.max(0, Math.hypot(after.vx, after.vy)-Math.hypot(before.vx, before.vy));
        S.gain = Math.max(S.gain, S.ep); S.yaw = Math.max(S.yaw, Math.abs(S.me.yawRate-w0));
        const o = overlap(after, S.body, {});
        if (o && !S.pair.mend) S.deep = Math.max(S.deep, o.depth);
      }
      S.move = Math.max(S.move, Math.hypot(S.me.s-s0, S.me.offset-o0));
    }
  }
  return side.map(S => ({deep:S.deep, ghost:S.ghost/Math.max(1, S.ghost+S.solid), solid:S.solid, gain:S.gain, yaw:S.yaw, move:S.move,
    dents:S.me.damage.events.filter(e => e.id > S.dents && e.kind === 'car').length}));
};
{
  const lane = v => () => v, lift = (fast, slow) => (t, S) => (S.pair.last > 0 ? slow : fast);
  // R5 (49a…/3e0279e6: a jittery rub was a ghost 73% of its contact; a clean
  // rear-end 98%; a parked remote, re-sent once a second, always stale).
  const runs = {
    'rub, jitter': browsers({L0:[S0, 3, 25], R0:[S0, 5, 25], Llane:lane(4.8), Rlane:lane(3.2), Lcruise:() => 25, Rcruise:() => 25, seconds:8}),
    'rub, clean': browsers({L0:[S0, 3, 25], R0:[S0, 5, 25], Llane:lane(4.8), Rlane:lane(3.2), Lcruise:() => 25, Rcruise:() => 25, seconds:8, jitter:0}),
    'local rams remote, clean': browsers({L0:[S0-20, 4, 30], R0:[S0, 4, 20], Llane:lane(4), Rlane:lane(4), Lcruise:lift(30, 18), Rcruise:() => 20, jitter:0}),
    'local rams parked remote': browsers({L0:[S0-25, 4, 16], R0:[S0, 4, 0], Llane:lane(4), Rlane:lane(4), Lcruise:() => 16, Rcruise:() => 0, parked:'R', seconds:6}),
    'side swipe': browsers({L0:[S0, 2.2, 22], R0:[S0+.5, 4.5, 22], Llane:lane(2.2), Rlane:t => t < 2 ? 4.5 : t < 2.6 ? 1.5 : 4.5, Lcruise:() => 22, Rcruise:() => 22}),
  };
  console.log(`remote: ${Object.entries(runs).map(([n, [L, R]]) => `${n}: ghost ${(100*L.ghost).toFixed(0)}/${(100*R.ghost).toFixed(0)}%, gain ${Math.max(L.gain, R.gain).toFixed(2)} m/s, yaw ${Math.max(L.yaw, R.yaw).toFixed(2)}`).join('; ')}`);
  for (const [name, sides] of Object.entries(runs)) for (const s of sides)
    assert.ok(s.gain <= 3.05 && s.yaw <= 1+1e-9 && s.move <= MOVED && s.dents === 0, `${name}: ${JSON.stringify(s)}`);
  // R5: solid in real contact on both sides of every run (58bcd399: the side
  // swipe was a ghost 68/42% of its contact: rooms.js's blend catching up
  // read as a glitch).
  for (const [name, sides] of Object.entries(runs)) for (const s of sides) assert.ok(s.ghost < .15, `${name}: a ghost ${s.ghost}`);
  assert.ok(runs['local rams parked remote'][0].solid > 100, 'a parked remote is solid');
  assert.ok(runs['rub, clean'][0].deep < .15 && runs['rub, clean'][1].deep < .15, 'a clean rub stays flush');
  // Glitch packets with no real touch: no spin, no dent.
  for (const jump of [{at:2, m:-1.5}, {at:2, m:-2, dur:.3}, {at:2, m:-1, dur:4}]) {
    const [L] = browsers({L0:[S0, 2.2, 22], R0:[S0, 4.6, 22], Llane:lane(2.2), Rlane:lane(4.6), Lcruise:() => 22, Rcruise:() => 22, jump});
    assert.ok(L.yaw < 1 && L.dents === 0 && L.move <= MOVED && L.gain <= 3.05, `glitch ${JSON.stringify(jump)}: ${JSON.stringify(L)}`);
  }
}

console.log('PASS car contact: recipe, cost, meetings, pose, radius, rear-end, swipe, spawns, rub, idle/finished, broken cars, no teleport, piles, barrier energy, turned car, corner clips, packs, player cosmetic damage, safe remote, remote stream, latency');
