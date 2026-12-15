// Car against car: Z4 bodies meeting on the road. Pure maths, no allocation
// per step. Bodies: world poses and velocities at a Drive's (s, offset).
// Local cars (player and AI) are solved as one field per fixed step after
// every car has ticked. Tests/car-contact.mjs runs this stepField from here:
//   const pairs = [];   // kept for the race; resetPair() each on a retry
//   acc = Math.min(acc+frameSeconds, .1);   // no spiral after a stall
//   while (acc >= STEP) {
//     acc -= STEP;
//     stepField(cars, pairs, i => i === player ? driver.sample(t-acc*1000, raw, cars[i].speed, STEP) : ai[i].controls());
//     for (const r of remotes) remoteContact(cars[player], r.body, r.pair);
//   }
// <stepField>
// function stepField(cars, pairs, controls) {
//   contactStep();
//   for (let i = 0; i < cars.length; i++) cars[i].tick(STEP, controls(i));
//   return solveField(cars, pairs);
// }
// </stepField>
// solveField: one impulse per overlapping pair (energy only lost), then
// PASSES position passes to each pair's depth for the step (its growth out,
// then max(SEPARATE, depth/SETTLE) of the rest), at most MOVE m a car (CRAWL
// m/s while it stands), AI cars inside their barrier (courseWidth(s)-EDGE).
// The player's car (with a drive.world) feels its knocks (reportHit).
// Finished cars are left out. Reads drive.contactMass (kg). Writes
// drive.carContactRub, the sliding speed (m/s) for world-sound's scrape
// loop, and drive.carShoveStep, the currentStep() of the last step a car
// moved it. Barrier waiver: an edge episode (contacts++, wallPenalty,
// penaltyDue, wallTime) whose first contact comes within WAIVE steps of
// carShoveStep is the shove's, not a wall hit. The results carContact,
// remoteContact and collide return are shared: the next call overwrites them.
//
// Rooms: each step, contactStep() first in a rooms-only race (no stepField);
// per remote, e = room.poses.get(id), now = the frame's performance.now():
//   remoteBody(e.pose, e.previous, ((e.pose[0]-e.previous[0])&65535)*50, r.body, now-e.at);
//   drawnPose(e, now, r.body);   // where rooms.js draws it
//   remoteContact(cars[player], r.body, r.pair);
// The remote pushes with its mass, is never moved, may stop the local car's
// approach and past that change it by CAP m/s, CAPW rad/s an episode; its
// drawn pose (rooms.js's blend of the two packets given) pushes out no faster
// than the stream closes plus SIDE. Stale, a glitch, FAST or a first touch
// deeper than the approach explains: a ghost (see remoteContact). Not here
// (the multiplayer lane's): packets timed as seq × 50 ms, no prediction of
// the drawn pose, each browser moving only its own car, contact ownership,
// rooms.js hiding a remote within 4.7 m.
//
// Never a wall hit; damage on the player is cosmetic. For games: STEP,
// inReach, contactStep, currentStep, contactPair, resetPair, solveField,
// carContact, remoteBody, drawnPose, remoteContact, reportHit, WAIVE. For
// tools and tests: CAR_BOX, REACH, NUDGE, bodyFromDrive, driveFromBody,
// kinematicBody, collide, overlap.
import {Z4} from './z4.js';
import {tune} from './rear-drive.js';
import {KINDS} from './contact.js';

export const STEP = 1/120;
export const CAR_BOX = {front:2.08, rear:-2.245, half:.932};
const HL = (CAR_BOX.front-CAR_BOX.rear)/2, CX = (CAR_BOX.front+CAR_BOX.rear)/2, HW = CAR_BOX.half;
// No two boxes touch further apart than twice the corner radius plus a margin.
export const REACH = 5.2;
// A dent from NUDGE m/s of the car's own Δv (ContactWorld.damage's floor), a sound from TAP.
export const NUDGE = 1.5; const TAP = .35;
// Restitution and friction: ContactWorld's car material. (V8 boxes doubles
// passed to or returned from calls it does not inline, or merged with a
// constant: hence constants, scratch objects and field stores.)
const E = KINDS.car.e, MU = KINDS.car.mu;
const REST = 1, SLOP = .005;  // m/s from which restitution ramps in; m of overlap kept (one rub, one contact)
const BUMP = .03;             // m: a bumper's give, over which a face shares the load
const CENTRES = .01, ALIGN = .3; // m of overlap, and cos to the normal, past which closing centres are stopped
const SEPARATE = 3, SETTLE = .3, MOVE = .1, PASSES = 3; // slowest push-out m/s; s an overlap takes; most moved a step, m
const STUCK = 5, JAM = .05, SHRINK = .002; // steps an overlap over JAM m shrinks under SHRINK m before parting along the road
const EDGE = .94, ON_EDGE = .01; // m: Drive's barrier inset from courseWidth; within ON_EDGE of it, a car is on it
const SPIN = 8, GAP = 30;     // rad/s written back at most; steps apart that end an episode
const CAP = 3, CAPW = 1, DEEP = .3; // a remote's budget an episode, m/s and rad/s; m its first touch may go unexplained
const TURN = 3, SIDE = 4, JUMP = 15; // stream clamps, rad/s and m/s across; m/s across off the stream for a glitch (push-out alone reaches MOVE/STEP)
const STALE = 150, PARKED = 1100, STILL = .5, BLEND = 60; // ms; parked (re-sent each second) under STILL m/s, rad/s; rooms.js's ms
const SANE = 3, FAST = 100;   // sane steps before a ghost is solid again; m/s no car reaches
const SWEEP = .3, CREEP = 3;  // m a remote may sweep in at over CREEP m/s, budget spent, before it is a ghost
const HOLD = 8, CRAWL = 3, SLOW = 1; // steps a parted pair stays in contact; m/s a pair both under SLOW m/s is parted at

const tau = 2*Math.PI, wrap = x => x-tau*Math.round(x/tau);
const massOf = m => m > 0 && m < Infinity ? m : Z4.mass;
const NONE = Object.freeze({});
export const inReach = (sA, sB) => sA-sB <= 2*REACH && sB-sA <= 2*REACH;

let stepCount = 0;
export function contactStep() { return ++stepCount; }
export const currentStep = () => stepCount;
export const WAIVE = 96;  // steps (0.8 s) after a shove in which a barrier episode is waived

// ------------------------------------------------------------ road frame
// Drive.at(s) without allocation: FRAME.s in; FRAME.x, .y, .yaw out.
const FRAME = {s:0, x:0, y:0, yaw:0};
function frameAt(drive) {
  const k = drive.knots, s = FRAME.s < 0 ? 0 : FRAME.s > drive.length ? drive.length : FRAME.s;
  let lo = 0, hi = k.length-1;
  while (hi-lo > 1) { const mid = (hi+lo) >> 1; if (k[mid].s < s) lo = mid; else hi = mid; }
  const a = k[lo], b = k[hi], t = (s-a.s)/(b.s-a.s);
  FRAME.x = a.x+(b.x-a.x)*t; FRAME.y = a.y+(b.y-a.y)*t; FRAME.yaw = a.yaw+wrap(b.yaw-a.yaw)*t;
}

// ------------------------------------------------------------ bodies
function blank(out) {
  out.x = out.y = out.yaw = out.vx = out.vy = out.w = out.dx = out.dy = 0;
  out.s = out.offset = out.lx = out.road = out.went = 0; out.shoved = false; out.stale = STALE; out.ly = 1; out.lim = Infinity; out.drive = null;
  out.svx = out.svy = out.sw = out.age = 0; out.seq = NaN; out.packets = 0; out.glitch = out.back = false; out.still = true;
  out.good = {seq:0, x:0, y:0, yaw:0, s:0};  // the last packet learned
  out.m = Z4.mass; out.I = Z4.mass*tune.inertia; out.kinematic = false;
  return out;
}

// A Drive's world pose, velocity and spin: its yaw rate (the barrier's turn,
// rear-drive.js align, is never in a contact). NaN motion: refused later.
export function bodyFromDrive(drive, out={}) {
  if (out.packets === undefined) blank(out);
  FRAME.s = drive.s; frameAt(drive);
  const road = FRAME.yaw, yaw = road+drive.relativeYaw, c = Math.cos(yaw), sn = Math.sin(yaw);
  const speed = drive.speed ?? 0, lateral = drive.lateral ?? 0;
  out.lx = -Math.sin(road); out.ly = Math.cos(road);
  out.x = FRAME.x+out.lx*drive.offset; out.y = FRAME.y+out.ly*drive.offset; out.yaw = yaw;
  out.s = drive.s; out.offset = drive.offset; out.road = road;
  out.vx = speed*c-lateral*sn; out.vy = speed*sn+lateral*c; out.w = drive.yawRate ?? 0;
  out.m = massOf(drive.contactMass); out.I = out.m*tune.inertia;
  out.dx = out.dy = 0; out.lim = NaN; out.drive = drive; out.kinematic = out.shoved = false;
  return out;
}

// A car seen, not simulated: pushes with its mass, never moved. A
// non-finite velocity is rest; a non-finite pose touches nothing.
export function kinematicBody(x, y, yaw, vx=0, vy=0, w=0, out={}) {
  if (out.packets === undefined) blank(out);
  out.x = x; out.y = y; out.yaw = yaw;
  out.vx = Number.isFinite(vx) ? vx : 0; out.vy = Number.isFinite(vy) ? vy : 0; out.w = Number.isFinite(w) ? w : 0;
  out.dx = out.dy = 0; out.kinematic = true;
  return out;
}

// A remote from the stream [seq, x, y, z, yaw, pitch, groundRoll, s]: its
// pose, a velocity from two packets dtMs apart (sideways at most SIDE, in
// all 1.3 × the station rate + 3 m/s, yaw rate TURN; each later packet moves
// it halfway), at rest once stale. One per remote. A packet moving across
// the car JUMP m/s off the stream, or turning TURN rad/s off it, is a glitch
// (out.glitch, not learned; the next is measured from the last good one).
// Only across: seq × 50 ms is not the time, so a hitch runs long.
export function remoteBody(pose, prevPose, dtMs, out={}, ageMs=0) {
  if (out.packets === undefined) blank(out);
  const seq = pose[0];
  if (seq !== out.seq) out.still = true;
  if (seq !== out.seq && prevPose && prevPose[0] !== seq && dtMs > 0 && dtMs < 2000) {
    const after = out.glitch && out.packets > 0, gap = (seq-prevPose[0])&65535;
    const k = after ? ((seq-out.good.seq)&65535)/gap : 1, dt = dtMs/1000*k;  // k intervals back
    out.back = after;  // drawn from the glitch for BLEND ms: not solid
    const x0 = after ? out.good.x : prevPose[1], y0 = after ? out.good.y : prevPose[2];
    const yaw0 = after ? out.good.yaw : prevPose[4], s0 = after ? out.good.s : prevPose[7];
    let vx = (pose[1]-x0)/dt, vy = (pose[2]-y0)/dt;
    const c = Math.cos(pose[4]), s = Math.sin(pose[4]), turn = wrap(pose[4]-yaw0)/dt;
    out.still = vx*vx+vy*vy < STILL*STILL && Math.abs(turn) < STILL;
    out.glitch = out.packets > 0 && !(Math.abs(-(vx-out.svx)*s+(vy-out.svy)*c)*k <= JUMP && Math.abs(turn-out.sw)*k <= TURN);
    const w = Math.max(-TURN, Math.min(TURN, turn));
    let along = vx*c+vy*s, across = -vx*s+vy*c;
    across = across > SIDE ? SIDE : across < -SIDE ? -SIDE : across;
    let most = 1.3*Math.abs((pose[7]-s0)/dt)+3;
    if (!(most < Infinity)) most = 3;
    const v = Math.sqrt(along*along+across*across);
    if (!(v <= most)) { along *= most/v; across *= most/v; }
    vx = along*c-across*s; vy = along*s+across*c;
    if (!out.glitch && Number.isFinite(vx+vy+w)) {
      const k = out.packets === 0 ? 1 : .5;
      out.svx += (vx-out.svx)*k; out.svy += (vy-out.svy)*k; out.sw += (w-out.sw)*k;
      out.packets++;
      const G = out.good; G.seq = seq; G.x = pose[1]; G.y = pose[2]; G.yaw = pose[4]; G.s = pose[7];
    }
  }
  // Stale: three packet intervals without one; PARKED after a packet that
  // barely moved (peer-room sends an unchanged pose once a second, so a car
  // that has just stopped sends its last pose and then nothing for a second).
  // Its velocity holds until then (a fade read as braking hard).
  out.seq = seq; out.age = ageMs; out.stale = out.still ? PARKED : Math.max(STALE, 3*dtMs);
  const fade = ageMs < out.stale ? 1 : 0;
  out.vx = out.svx*fade; out.vy = out.svy*fade; out.w = out.sw*fade;
  out.x = pose[1]; out.y = pose[2]; out.yaw = pose[4]; out.s = pose[7];
  out.dx = out.dy = 0; out.kinematic = true;
  return out;
}

// A body's velocity, spin and push-out back into its Drive (the wheels take
// the change of speed; the move through s and offset, heading kept).
export function driveFromBody(drive, body) {
  const c = Math.cos(body.yaw), sn = Math.sin(body.yaw), before = drive.speed;
  drive.speed = body.vx*c+body.vy*sn;
  drive.lateral = -body.vx*sn+body.vy*c;
  drive.yawRate = Math.max(-SPIN, Math.min(SPIN, body.w));
  drive.wheelSpeed = (drive.wheelSpeed||0)+drive.speed-before;
  if (body.shoved) { drive.carShoveStep = stepCount; body.shoved = false; }
  const dx = body.dx, dy = body.dy;
  if (dx === 0 && dy === 0) return drive;
  const s0 = drive.s;
  FRAME.s = s0+.5; frameAt(drive); const ahead = FRAME.yaw;
  FRAME.s = s0-.5; frameAt(drive); const curvature = wrap(ahead-FRAME.yaw);
  FRAME.s = s0; frameAt(drive); const yaw0 = FRAME.yaw, tx = Math.cos(yaw0), ty = Math.sin(yaw0);
  const scale = Math.max(.5, 1-curvature*drive.offset);
  drive.s = Math.max(0, Math.min(drive.length, s0+(dx*tx+dy*ty)/scale));
  drive.offset += -dx*ty+dy*tx;
  FRAME.s = drive.s; frameAt(drive);
  drive.relativeYaw = wrap(drive.relativeYaw+yaw0-FRAME.yaw);
  body.dx = body.dy = 0;
  return drive;
}

// ------------------------------------------------------------ overlap
// Separating axes: null, or `depth` along the contact axis, the normal
// (nx, ny) from a to b and the point (px, py) (incident face clipped to the
// reference face, weighted by depth). With `sweep` (s) the axis is the one
// still apart that long ago (a fast corner clip is a hit, not a sideways
// nudge); `prior`: the penetration the closing speed does not explain.
export function overlap(a, b, out={}, sweep=0) {
  const ca = Math.cos(a.yaw), sa = Math.sin(a.yaw), cb = Math.cos(b.yaw), sb = Math.sin(b.yaw);
  const ax = a.x+CX*ca, ay = a.y+CX*sa, bx = b.x+CX*cb, by = b.y+CX*sb, dx = bx-ax, dy = by-ay;
  const rvx = sweep > 0 ? b.vx-a.vx : 0, rvy = sweep > 0 ? b.vy-a.vy : 0;
  const ff = Math.abs(ca*cb+sa*sb), fl = Math.abs(ca*sb-sa*cb);
  let best = Infinity, depth = 0, axis = -1, sign = 1;
  for (let i = 0; i < 4; i++) {
    let ux, uy, ra, rb;
    if (i === 0) { ux = ca; uy = sa; ra = HL; rb = HL*ff+HW*fl; }
    else if (i === 1) { ux = -sa; uy = ca; ra = HW; rb = HL*fl+HW*ff; }
    else if (i === 2) { ux = cb; uy = sb; ra = HL*ff+HW*fl; rb = HL; }
    else { ux = -sb; uy = cb; ra = HL*fl+HW*ff; rb = HW; }
    const dist = dx*ux+dy*uy, pen = ra+rb-Math.abs(dist);
    if (!(pen > 0)) return null;  // also for a NaN pose
    const closing = -(rvx*ux+rvy*uy)*(dist >= 0 ? 1 : -1), score = pen-(closing > 0 ? closing*sweep : 0);
    // a's axes first; b's must be clearly better (no flicker on parallel faces)
    if (i < 2 ? score < best : score < best*.95-.001) { best = score; depth = pen; axis = i; sign = dist >= 0 ? 1 : -1; }
  }
  const refA = axis < 2, along = axis === 0 || axis === 2;
  const ux = axis === 0 ? ca : axis === 1 ? -sa : axis === 2 ? cb : -sb;
  const uy = axis === 0 ? sa : axis === 1 ? ca : axis === 2 ? sb : cb;
  const nx = ux*sign, ny = uy*sign, nrx = refA ? nx : -nx, nry = refA ? ny : -ny;
  const rc = refA ? ca : cb, rs = refA ? sa : sb, rx = refA ? ax : bx, ry = refA ? ay : by;
  const en = along ? HL : HW, et = along ? HW : HL, trx = along ? -rs : rc, try_ = along ? rc : rs;
  const face = rx*nrx+ry*nry+en, mid = rx*trx+ry*try_;
  // Incident box: its face most against the reference normal.
  const ic = refA ? cb : ca, is = refA ? sb : sa, ix = refA ? bx : ax, iy = refA ? by : ay;
  const df = ic*nrx+is*nry, dl = -is*nrx+ic*nry;
  let fx, fy, ex, ey, h;
  if (Math.abs(df) >= Math.abs(dl)) { const k = df > 0 ? -1 : 1; fx = ix+k*ic*HL; fy = iy+k*is*HL; ex = -is; ey = ic; h = HW; }
  else { const k = dl > 0 ? -1 : 1; fx = ix-k*is*HW; fy = iy+k*ic*HW; ex = ic; ey = is; h = HL; }
  let x1 = fx-ex*h, y1 = fy-ey*h, x2 = fx+ex*h, y2 = fy+ey*h;
  const t1 = x1*trx+y1*try_-mid, t2 = x2*trx+y2*try_-mid;
  if (t1 !== t2) {
    const u1 = (Math.min(et, Math.max(-et, t1))-t1)/(t2-t1), u2 = (Math.min(et, Math.max(-et, t2))-t1)/(t2-t1);
    const vx = x2-x1, vy = y2-y1;
    x2 = x1+vx*u2; y2 = y1+vy*u2; x1 += vx*u1; y1 += vy*u1;
  }
  // A compliant bumper: the load grows linearly with how far each point of
  // the face is within BUMP of the other car; the point is its centroid (a
  // near-square hit stays near the middle, a corner clip at the corner).
  const s1 = x1*nrx+y1*nry-face, s2 = x2*nrx+y2*nry-face, d1 = BUMP-s1, d2 = BUMP-s2;
  let u;
  if (d1 > 0 && d2 > 0) u = (d1+2*d2)/(3*(d1+d2));
  else u = d1 > d2 ? (d1 > 0 ? d1/(d1-d2)/3 : 0) : 1-(d2 > 0 ? d2/(d2-d1)/3 : 0);
  const su = s1+(s2-s1)*u, half = su < 0 ? su/2 : 0;
  const px = x1+(x2-x1)*u-nrx*half, py = y1+(y2-y1)*u-nry*half;
  out.depth = depth; out.prior = best; out.nx = nx; out.ny = ny; out.px = px; out.py = py;
  return out;
}

// ------------------------------------------------------------ the impulse
const result = () => ({depth:0, prior:0, nx:0, ny:0, px:0, py:0, dv:0, slide:0, jn:0, jt:0, dt:STEP,
  fresh:true, first:true, phantom:false, paired:false, remote:false, episode:true, i:0, j:0, pair:null, target:0, grow:0, own:0, a:{lx:0, ly:0}, b:{lx:0, ly:0}});
const COLLIDED = result();

// One contact's impulse: normal (restitution ramped in, none against a
// kinematic body, which counts with its mass but is not changed) and Coulomb
// friction. Momentum kept, energy only lost, no push-out. Null when apart or
// broken (non-finite, a bad mass, faster than FAST or spinning past SPIN);
// else options.out or a shared result, overwritten by the next call:
// overlap's fields, dv (closing), slide (after), jn, jt (on b), and the point
// in each car's frame (a.lx, a.ly, b.lx, b.ly).
export function collide(a, b, options=NONE) { return impulse(a, b, options.out ?? COLLIDED, options.sweep ?? 0); }
// A body in a finite pose, slower than FAST, spinning at most SPIN.
const sane = b => b.x+b.y+b.yaw-(b.x+b.y+b.yaw) === 0 && b.vx*b.vx+b.vy*b.vy < FAST*FAST && Math.abs(b.w) <= SPIN;
function impulse(a, b, C, sweep) {
  const ima = 1/a.m, imb = 1/b.m, iia = 1/a.I, iib = 1/b.I;
  if (!sane(a) || !sane(b) || !(ima > 0 && ima < Infinity && imb > 0 && imb < Infinity && iia > 0 && iia < Infinity && iib > 0 && iib < Infinity) ||
      a.kinematic && b.kinematic || !overlap(a, b, C, sweep)) return null;
  const nx = C.nx, ny = C.ny, tx = -ny, ty = nx;
  const rax = C.px-a.x, ray = C.py-a.y, rbx = C.px-b.x, rby = C.py-b.y;
  const rna = rax*ny-ray*nx, rta = rax*ty-ray*tx, rnb = rbx*ny-rby*nx, rtb = rbx*ty-rby*tx;
  const kN = ima+imb+rna*rna*iia+rnb*rnb*iib, kT = ima+imb+rta*rta*iia+rtb*rtb*iib, cross = rna*rta*iia+rnb*rtb*iib;
  const rvx = b.vx-b.w*rby-a.vx+a.w*ray, rvy = b.vy+b.w*rbx-a.vy-a.w*rax, vn = rvx*nx+rvy*ny, vt = rvx*tx+rvy*ty;
  let jn = 0, jt = 0;
  if (vn < 0) {
    const ramp = (-vn-REST)/REST, bounce = a.kinematic || b.kinematic ? 0 : E*(ramp < 0 ? 0 : ramp > 1 ? 1 : ramp);
    jn = -(1+bounce)*vn/kN;
    jt = Math.max(-MU*jn, Math.min(MU*jn, -(vt+cross*jn)/kT));
    const Jx = jn*nx+jt*tx, Jy = jn*ny+jt*ty;
    if (!a.kinematic) { a.vx -= Jx*ima; a.vy -= Jy*ima; a.w -= (rax*Jy-ray*Jx)*iia; }
    if (!b.kinematic) { b.vx += Jx*imb; b.vy += Jy*imb; b.w += (rbx*Jy-rby*Jx)*iib; }
    a.shoved = b.shoved = true;
  }
  if (!a.kinematic && !b.kinematic && C.depth > CENTRES && (!a.drive || a.drive.alignTime > 0 || b.drive?.alignTime > 0)) {
    // While a barrier turns a car (align leaves yawRate high while the pose
    // barely turns) a closing pair can read as parting at the point: stop the
    // centres' approach along their line too, within friction (|jc c·t| ≤
    // MU (jn + jc c·n)), energy only lost.
    const gx = b.x-a.x, gy = b.y-a.y, cl = Math.sqrt(gx*gx+gy*gy), cx = gx/cl, cy = gy/cl, cn = cx*nx+cy*ny, ct = Math.abs(cx*tx+cy*ty);
    let jc = -((b.vx-a.vx)*cx+(b.vy-a.vy)*cy)/(ima+imb);
    if (ct > MU*cn) jc = Math.min(jc, MU*jn/(ct-MU*cn));
    if (jc > 0 && cn > ALIGN) { a.vx -= jc*cx*ima; a.vy -= jc*cy*ima; b.vx += jc*cx*imb; b.vy += jc*cy*imb; a.shoved = b.shoved = true; }
  }
  const ca = Math.cos(a.yaw), sa = Math.sin(a.yaw), cb = Math.cos(b.yaw), sb = Math.sin(b.yaw);
  C.slide = Math.abs(vt+jt*kT+jn*cross); C.dv = vn < 0 ? -vn : 0; C.jn = jn; C.jt = jt; C.dt = STEP;
  C.a.lx = rax*ca+ray*sa; C.a.ly = -rax*sa+ray*ca; C.b.lx = rbx*cb+rby*sb; C.b.ly = -rbx*sb+rby*cb;
  return C;
}

// Push a pair apart by inverse mass down to its depth for the step (settle:
// the growth since the last step out, as a barrier's turn sweeping a car in
// or what a first touch's closing speed explains, then max(SEPARATE,
// depth/SETTLE) of the rest); every pass pushes back to it, so what a
// neighbour pushed in comes out again. A car placed earlier in the pass
// stays; what its barrier stops, the other car takes; what both barriers
// stop, or a stuck pair, parts along the road.
const SEPARATION = {depth:0, prior:0, nx:0, ny:0, px:0, py:0};
function settle(C) { C.target = Math.max(SLOP, C.depth-(Math.max(SEPARATE, C.depth/SETTLE)+C.grow)*STEP); }
function separate(a, b, C, fixA=false, fixB=false) {
  if (!overlap(a, b, SEPARATION)) return;
  const nx = SEPARATION.nx, ny = SEPARATION.ny, holdA = a.kinematic || fixA && !fixB, holdB = b.kinematic || fixB && !fixA;
  const push = SEPARATION.depth-C.target;
  if (!(push > 0)) return;
  // Stuck (not shrinking for STUCK steps): part along the road; so too
  // what the barriers stop.
  SHOVE.push = push; SHOVE.wa = holdA ? 0 : 1/a.m; SHOVE.wb = holdB ? 0 : 1/b.m;
  SHIFT.most = C.grow < SLOW && still(a) && still(b) ? CRAWL*STEP : MOVE;
  if (C.pair !== null && C.pair.stuck > STUCK) { SHOVE.wa = 1/a.m; SHOVE.wb = 1/b.m; alongRoad(a, b); return; }
  SHOVE.nx = nx; SHOVE.ny = ny; shove(a, b);
  if (SHOVE.left > push/2) { SHOVE.push = SHOVE.left; alongRoad(a, b); }
}
// Move a by -n and b by +n to part them by push, weighted wa, wb, the
// barrier's losses passed across; SHOVE.left: what could not be parted.
const SHOVE = {nx:0, ny:0, push:0, wa:0, wb:0, left:0};
function shove(a, b) {
  const nx = SHOVE.nx, ny = SHOVE.ny, push = SHOVE.push, wa = SHOVE.wa, wb = SHOVE.wb;
  SHOVE.left = 0;
  if (!(wa+wb > 0)) return;
  const k = push/(wa+wb), a0x = a.dx, a0y = a.dy, b0x = b.dx, b0y = b.dy;
  SHIFT.x = -nx*k*wa; SHIFT.y = -ny*k*wa; move(a);
  SHIFT.x = nx*k*wb; SHIFT.y = ny*k*wb; move(b);
  const lostA = k*wa-a.went, lostB = k*wb-b.went;
  if (lostA > 0) { SHIFT.x = nx*lostA; SHIFT.y = ny*lostA; move(b); }
  if (lostB > 0) { SHIFT.x = -nx*lostB; SHIFT.y = -ny*lostB; move(a); }
  SHOVE.left = push-((b.dx-b0x-a.dx+a0x)*nx+(b.dy-b0y-a.dy+a0y)*ny);
}
// Both held by their barriers: part along the road at the pair's middle,
// the car ahead forward.
function alongRoad(a, b) {
  const r = a.road+wrap(b.road-a.road)/2, tx = Math.cos(r), ty = Math.sin(r);
  const ahead = (b.x-a.x)*tx+(b.y-a.y)*ty >= 0 ? 1 : -1;
  SHOVE.nx = ahead*tx; SHOVE.ny = ahead*ty; shove(a, b);
}
// Standing: under SLOW m/s and no barrier turning it.
const still = b => b.vx*b.vx+b.vy*b.vy < SLOW*SLOW && !(b.drive?.alignTime > 0);
// Move a body by SHIFT (at most MOVE m in the step; by a standing pair whose
// overlap is not growing, as a spawn pile, CRAWL m/s more), then back inside its
// barrier; body.went: how far it went along the push.
const SHIFT = {x:0, y:0, most:MOVE};
function move(body) {
  const mx = SHIFT.x, my = SHIFT.y, ask = Math.sqrt(mx*mx+my*my);
  body.went = 0;
  if (body.kinematic || ask === 0) return;
  let dx = body.dx+mx, dy = body.dy+my;
  const d = Math.sqrt(dx*dx+dy*dy), most = Math.max(SHIFT.most, Math.min(MOVE, Math.sqrt(body.dx*body.dx+body.dy*body.dy)));
  if (d > most) { dx *= most/d; dy *= most/d; }
  if (body.lim !== body.lim) edgeOf(body);
  const lim = Math.max(body.lim, Math.abs(body.offset)), o = body.offset+dx*body.lx+dy*body.ly;
  const over = o > lim ? o-lim : o < -lim ? o+lim : 0;
  dx -= over*body.lx; dy -= over*body.ly;
  body.went = ((dx-body.dx)*mx+(dy-body.dy)*my)/ask;
  if (dx !== body.dx || dy !== body.dy) body.shoved = true;
  body.x += dx-body.dx; body.y += dy-body.dy; body.dx = dx; body.dy = dy;
}
// How far a body stands from its barrier, m (under ON_EDGE: on it).
function edgeGap(body) {
  if (body.lim !== body.lim) edgeOf(body);
  return body.lim-Math.abs(body.offset+body.dx*body.lx+body.dy*body.ly);
}
// body.lim: where Drive's barrier holds an AI car (the player's world has its own).
function edgeOf(body) {
  const drive = body.drive, s = body.s;
  if (!drive || drive.world) body.lim = Infinity;
  else body.lim = (drive.courseWidth ? drive.courseWidth(s) : 6.74+Math.max(0, Math.min(1, 1-s/54)))-EDGE;
}

// ------------------------------------------------------------ episodes
// One pair's state, made once and kept: an episode (touches under GAP steps
// apart); a remote's spent budget and ghost state.
export function contactPair() { return resetPair({pair:true}); }
export function resetPair(P) {
  P.touching = P.contact = P.phantom = P.mend = false; P.last = -1e9; P.calls = P.sane = P.stuck = 0;
  P.peak = P.used = P.usedW = P.depth = P.swept = P.slide = 0;
  return P;
}
// The pair's step: the module's (contactStep), or its own call count.
const now = P => (P.calls++, stepCount > 0 ? stepCount : P.calls);
const sweepOf = (P, t) => P.contact && t-P.last <= 1 ? 0 : STEP;
function apart(P, t) { P.contact = P.phantom = P.mend = false; P.touching = t-P.last <= GAP; P.swept = 0; }
function touched(P, t, C) {
  C.first = !(P.contact && t-P.last <= 1);
  C.episode = !(P.touching && t-P.last <= GAP);
  if (C.episode) P.peak = 0;
  P.last = t; P.contact = P.touching = true; C.pair = P; C.paired = true; C.phantom = false;
}
// A new knock: an episode's first, or one harder by NUDGE (C.own: own Δv).
function knock(C) {
  const P = C.pair, own = C.own;
  C.fresh = C.episode || own > P.peak+NUDGE;
  if (own > P.peak) P.peak = own;
}

// ------------------------------------------------------------ the field
// Scratch for the pile order.
let PUSH_ORDER = new Int32Array(64), PUSH_KEY = new Float64Array(64), PLACED = new Uint8Array(64);
const BODIES = [], CONTACTS = [], ORDER = [], NO_PAIR = contactPair(), TWO_CARS = [null, null], TWO_PAIRS = [null, null, null, null];
// One step of contact for a field of Drives: how many pairs touch (a pair
// parted under HOLD steps ago counts, phantom: not solid); their results
// (a: drives[i], i < j) last to the next call. pairs: kept for the
// race, pairs[i*n+j] by array index, so the array keeps its cars and order
// (a finished car stays in it; another order gives other results); a field
// of another size throws. options.report === false: the caller reports.
export function solveField(drives, pairs, options=NONE) {
  const n = drives.length;
  if (pairs.carContactCars !== undefined && pairs.carContactCars !== n) throw Error('car-contact: the field changed size (keep finished cars in it)');
  pairs.carContactCars = n;
  const count = impulses(drives, pairs, stationOrder(drives));
  pileOrder(count);
  pushApart(count, n);
  for (let r = 0; r < count; r++) {
    const C = CONTACTS[r], A = BODIES[C.i], B = BODIES[C.j];
    const was = C.pair.depth;
    C.pair.depth = overlap(A, B, SEPARATION) ? SEPARATION.depth : 0;
    C.pair.stuck = C.pair.depth > JAM && C.pair.depth > was-SHRINK ? C.pair.stuck+1 : 0;
    if (A.drive) { driveFromBody(drives[C.i], A); A.drive = null; }
    if (B.drive) { driveFromBody(drives[C.j], B); B.drive = null; }
    if (options.report !== false) { reportHit(drives[C.i], C, 'a'); reportHit(drives[C.j], C, 'b'); }
  }
  return count;
}
// Both outputs on every car, in one order (so V8 keeps one shape for them).
function outputs(d) { if (d.carShoveStep === undefined) { d.carContactRub = d.carContactRub || 0; d.carShoveStep = -1; } }
// Bodies of the cars in play (not finished, a finite station), in station
// order in ORDER; how many.
function stationOrder(drives) {
  let m = 0;
  for (let i = 0; i < drives.length; i++) {
    const d = drives[i], s = d.s;
    d.carContactRub = 0; outputs(d);
    if (d.finished || !(s > -Infinity && s < Infinity)) continue;
    bodyFromDrive(d, BODIES[i] ??= blank({}));
    let j = m-1;
    while (j >= 0 && drives[ORDER[j]].s > s) { ORDER[j+1] = ORDER[j]; j--; }
    ORDER[j+1] = i; m++;
  }
  return m;
}
// One impulse for every overlapping pair within reach; their results in CONTACTS.
function impulses(drives, pairs, m) {
  const n = drives.length;
  let count = 0;
  for (let p = 0; p < m; p++) for (let q = p+1; q < m; q++) {
    const u = ORDER[p], v = ORDER[q];
    if (!inReach(drives[u].s, drives[v].s)) break;
    const i = u < v ? u : v, j = u < v ? v : u, P = pairs[i*n+j] ??= contactPair(), t = now(P);
    const A = BODIES[i], B = BODIES[j], gx = A.x-B.x, gy = A.y-B.y, C = CONTACTS[count] ??= result();
    if (!(gx*gx+gy*gy <= REACH*REACH) || !impulse(A, B, C, sweepOf(P, t))) {
      // Parted under HOLD steps ago: still in contact, not solid (no flicker in count or rub).
      if (t-P.last <= HOLD && sane(A) && sane(B)) { held(C, P, A, B, i, j); count++; rubs(drives[i], drives[j], P.slide); }
      apart(P, t); continue;
    }
    touched(P, t, C); P.slide = C.slide;
    C.i = i; C.j = j; count++;
    C.own = Math.sqrt(C.jn*C.jn+C.jt*C.jt)*Math.max(1/A.m, 1/B.m); knock(C);
    rubs(drives[i], drives[j], C.slide);
  }
  return count;
}
function held(C, P, A, B, i, j) {
  C.pair = P; C.i = i; C.j = j; C.phantom = true; C.first = C.episode = C.fresh = false; C.depth = C.dv = C.jn = C.jt = 0;
  C.slide = P.slide; C.px = (A.x+B.x)/2; C.py = (A.y+B.y)/2;
}
function rubs(a, b, slide) { a.carContactRub = Math.max(a.carContactRub, slide); b.carContactRub = Math.max(b.carContactRub, slide); }
// The order the pile is pushed apart in (PUSH_ORDER): from its anchor out, its
// barrier when a car stands on one, else its middle.
function pileOrder(count) {
  if (PUSH_ORDER.length < count) { PUSH_ORDER = new Int32Array(2*count); PUSH_KEY = new Float64Array(2*count); }
  let cx = 0, cy = 0, edge = false;
  for (let r = 0; r < count; r++) {
    const C = CONTACTS[r];
    C.grow = C.first ? Math.min(C.depth/STEP, C.dv) : Math.max(0, C.depth-C.pair.depth)/STEP; settle(C); cx += C.px; cy += C.py;
    if (edgeGap(BODIES[C.i]) < ON_EDGE || edgeGap(BODIES[C.j]) < ON_EDGE) edge = true;
  }
  cx /= count; cy /= count;
  for (let r = 0; r < count; r++) {
    const C = CONTACTS[r];
    let key = (C.px-cx)*(C.px-cx)+(C.py-cy)*(C.py-cy);
    if (edge) { const ga = edgeGap(BODIES[C.i]), gb = edgeGap(BODIES[C.j]); key = ga < gb ? ga : gb; }
    let q = r-1;
    while (q >= 0 && PUSH_KEY[q] > key) { PUSH_KEY[q+1] = PUSH_KEY[q]; PUSH_ORDER[q+1] = PUSH_ORDER[q]; q--; }
    PUSH_KEY[q+1] = key; PUSH_ORDER[q+1] = r;
  }
}
// Position passes, sweeps alternating: a car placed in a pass stays for the
// next pairs (shock propagation, so a stack spreads at once); a car on its
// barrier is placed from the start.
function pushApart(count, n) {
  if (PLACED.length < n) PLACED = new Uint8Array(2*n);
  for (let pass = 0; pass < PASSES; pass++) {
    for (let r = 0; r < count; r++) { const C = CONTACTS[r]; PLACED[C.i] = edgeGap(BODIES[C.i]) < ON_EDGE ? 1 : 0; PLACED[C.j] = edgeGap(BODIES[C.j]) < ON_EDGE ? 1 : 0; }
    for (let q = 0; q < count; q++) {
      const C = CONTACTS[PUSH_ORDER[pass%2 ? count-1-q : q]];
      separate(BODIES[C.i], BODIES[C.j], C, PLACED[C.i] === 1, PLACED[C.j] === 1);
      PLACED[C.i] = PLACED[C.j] = 1;
    }
  }
}

// One pair of local Drives as a field of two (no pair: each call a new
// knock). Null when apart, else the result (a: driveA; phantom while held
// after parting); the caller reports.
const QUIET = Object.freeze({report:false});
export function carContact(driveA, driveB, pair) {
  const P = pair?.pair === true ? pair : resetPair(NO_PAIR);
  if (!inReach(driveA.s, driveB.s)) { apart(P, now(P)); return null; }
  TWO_CARS[0] = driveA; TWO_CARS[1] = driveB; TWO_PAIRS[1] = P;
  const count = solveField(TWO_CARS, TWO_PAIRS, QUIET);
  TWO_CARS[0] = TWO_CARS[1] = null;
  if (count === 0) return null;
  CONTACTS[0].paired = P !== NO_PAIR;
  return CONTACTS[0];
}

// ------------------------------------------------------------ remotes
const LOCAL_CAR = blank({}), REMOTE_HIT = result();
// Apart from a remote: once the episode is over (GAP steps), the budget
// refills at CAP and CAPW a second.
function away(P, t) {
  if (t-P.last > GAP) { P.used = Math.max(0, P.used-CAP*STEP); P.usedW = Math.max(0, P.usedW-CAPW*STEP); }
  apart(P, t);
  return null;
}
// The local car against a remote body at its drawn pose, with its pair:
// applied and reported. Null when apart or not solid (pair.phantom).
export function remoteContact(drive, remote, pair) {
  // Its own clock: called once a local step, whatever else counts steps.
  const P = pair?.pair === true ? pair : resetPair(NO_PAIR), t = ++P.calls, C = REMOTE_HIT;
  outputs(drive);
  // Near where it is drawn (its packet's station can run ahead of that).
  if (drive.finished) return away(P, t);
  bodyFromDrive(drive, LOCAL_CAR);
  const gx = LOCAL_CAR.x-remote.x, gy = LOCAL_CAR.y-remote.y;
  if (!(gx*gx+gy*gy <= REACH*REACH) || !overlap(LOCAL_CAR, remote, C, sweepOf(P, t))) return away(P, t);
  // A ghost: stale (three packets late; PARKED ms after one that barely
  // moved), a glitch packet or the blend back from one, FAST, a first touch deeper than the approach
  // explains, or a bulldozer (with its budget spent still sweeping in at
  // over CREEP m/s, SWEEP m: until apart). Solid after SANE sane steps, then
  // only pushing out. A drawn pose runs ahead of its stream when packets
  // bunch (each is drawn in BLEND ms): it pushes out at most at the stream's
  // closing speed plus SIDE.
  if (remote.age > remote.stale || remote.glitch || remote.back && remote.age < BLEND || !(remote.vx*remote.vx+remote.vy*remote.vy < FAST*FAST) || P.swept > SWEEP || !P.contact && C.prior > DEEP) {
    P.phantom = true; P.sane = 0;
  } else if (P.phantom && ++P.sane >= SANE) { P.phantom = false; P.mend = true; }
  if (P.phantom) {
    P.contact = true; P.last = t; P.depth = C.depth; C.phantom = true;
    return null;
  }
  const vx = LOCAL_CAR.vx, vy = LOCAL_CAR.vy, w = LOCAL_CAR.w;
  if (!P.mend && !impulse(LOCAL_CAR, remote, C, sweepOf(P, t))) { apart(P, t); return null; }
  touched(P, t, C);
  const closing = -((remote.vx-vx)*C.nx+(remote.vy-vy)*C.ny);
  C.grow = C.first ? 0 : Math.min(Math.max(0, C.depth-P.depth)/STEP, (closing > 0 ? closing : 0)+SIDE);
  if (P.used >= CAP) P.swept = Math.max(0, P.swept+(C.grow-CREEP)*STEP);  // budget spent, still coming: a bulldozer
  if (P.mend) {
    // Mending from a ghost: no impulse, but the local car's own approach stops.
    const ap = vx*C.nx+vy*C.ny;
    if (ap > 0) { LOCAL_CAR.vx -= ap*C.nx; LOCAL_CAR.vy -= ap*C.ny; LOCAL_CAR.shoved = true; }
    C.jn = C.jt = C.slide = 0; C.fresh = false;
  } else { BEFORE.vx = vx; BEFORE.vy = vy; BEFORE.w = w; budget(P, C); }
  C.remote = true;
  settle(C);
  for (let pass = 0; pass < PASSES; pass++) separate(LOCAL_CAR, remote, C);
  P.depth = overlap(LOCAL_CAR, remote, SEPARATION) ? SEPARATION.depth : 0;
  driveFromBody(drive, LOCAL_CAR);
  drive.carContactRub = Math.max(drive.carContactRub, C.slide);
  reportHit(drive, C, 'a');
  return C;
}
// The remote may stop the local car's own approach (through its centre of
// mass); the rest of the impulse's change is held to the pair's budget.
// BEFORE: the local car's velocity and spin before the impulse.
const BEFORE = {vx:0, vy:0, w:0};
function budget(P, C) {
  const vx = BEFORE.vx, vy = BEFORE.vy, w = BEFORE.w, nx = C.nx, ny = C.ny, dvx = LOCAL_CAR.vx-vx, dvy = LOCAL_CAR.vy-vy, dw = LOCAL_CAR.w-w;
  const stop = Math.max(0, Math.min(vx*nx+vy*ny, C.dv, -(dvx*nx+dvy*ny)));
  const rx = dvx+stop*nx, ry = dvy+stop*ny, rest = Math.sqrt(rx*rx+ry*ry), spin = Math.abs(dw);
  let k = 1;
  if (rest > 0) k = Math.min(k, Math.max(0, CAP-P.used)/rest);
  if (spin > 0) k = Math.min(k, Math.max(0, CAPW-P.usedW)/spin);
  P.used += rest*k; P.usedW += spin*k;
  LOCAL_CAR.vx = vx-stop*nx+k*rx; LOCAL_CAR.vy = vy-stop*ny+k*ry; LOCAL_CAR.w = w+k*dw;
  // jn, jt: what the local car took.
  const ox = LOCAL_CAR.vx-vx, oy = LOCAL_CAR.vy-vy, own = Math.sqrt(ox*ox+oy*oy), full = Math.sqrt(dvx*dvx+dvy*dvy);
  if (full > 0) { C.jn *= own/full; C.jt *= own/full; }
  C.own = own; knock(C);
}

// The remote as rooms.js draws it: from `previous` to `pose` over BLEND ms after
// the packet came (`at`, performance.now() ms, as peer-room stamps it), into
// out.x, out.y, out.yaw. nowMs: performance.now() of the frame.
export function drawnPose({pose, previous, at}, nowMs, out) {
  const f = Math.min(1, Math.max(0, (nowMs-at)/BLEND));
  out.x = previous[1]+(pose[1]-previous[1])*f; out.y = previous[2]+(pose[2]-previous[2])*f;
  out.yaw = previous[4]+wrap(pose[4]-previous[4])*f;
  return out;
}

// ------------------------------------------------------------ the player
// The knock as a car with a world (the player's) feels it: crash sound and
// shake (world.impact, 'car') from TAP m/s of its own Δv, dents from NUDGE,
// once a knock (no dent from a remote: without prediction its ghost is often
// where the true car never was); scuffs while sliding. Cosmetic (settled): ContactWorld.damage
// and .scuff also write crumple (damage.zone, a drag in Full damage), wheel
// wobble and rub, loose parts and drivetrain loss; those are saved before
// and put back after, leaving the drawn dents, lamps, mirrors, bonnet,
// glass and steam.
const KEPT = new Float64Array(13);
function cosmetic(D, save) {
  for (let i = 0; i < 10; i++) { const a = i < 6 ? D.zone : D.wobble, k = i < 6 ? i : i-6; if (save) KEPT[i] = a[k]; else a[k] = KEPT[i]; }
  if (save) { KEPT[10] = D.rub; KEPT[11] = D.loose; KEPT[12] = D.drivetrain||0; } else { D.rub = KEPT[10]; D.loose = KEPT[11]; D.drivetrain = KEPT[12]; }
}
export function reportHit(drive, contact, side) {
  const W = drive.world, D = drive.damage;
  if (!W || !D || !contact || contact.phantom) return;
  const local = side === 'b' ? contact.b : contact.a, k = side === 'b' ? 1 : -1;
  const dv = Math.sqrt(contact.jn*contact.jn+contact.jt*contact.jt)/massOf(drive.contactMass);
  FRAME.s = drive.s; frameAt(drive);
  const yaw = FRAME.yaw+drive.relativeYaw, cy = Math.cos(yaw), sy = Math.sin(yaw), nx = k*contact.nx, ny = k*contact.ny;
  // Without a pair there is no episode: the car's own last knock stands in.
  const I = drive.impact, echo = !contact.paired && I && I.kind === 'car' && I.age < .25 && dv <= I.dv+NUDGE;
  if (contact.fresh && !echo && dv >= TAP) W.impact(drive, 'car', dv, contact.px, contact.py, W.frame(drive.s).z+.45, 'car');
  cosmetic(D, true);
  if (contact.fresh && !echo && dv >= NUDGE && !contact.remote) W.damage(drive, dv, local.lx, local.ly, nx*cy+ny*sy, -nx*sy+ny*cy, 'car', 0);
  if (contact.slide >= 1.5) W.scuff(drive, local.lx, local.ly, nx, ny, cy, sy, contact.slide, contact.dt);  // its own floor
  cosmetic(D, false);
}
