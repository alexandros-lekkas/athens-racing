// Shift paddle pull. Art/roadster.py builds Paddle_L and Paddle_R as children
// of Steering, each with its origin on the hinge line and its local X axis
// along the hinge, so a positive rotation about local X brings the upper tip
// toward the driver. pose.paddle is -1 while a down-shift pull is held, +1 for
// an up-shift, 0 otherwise (the handling lane holds it for about 150 ms).
import * as T from 'three';

const PULL = 7*Math.PI/180;   // full travel, 6 to 8 degrees on the real wheel
const IN = 45, OUT = 22;      // 1/s: pull home in about 60 ms, spring back in about 130 ms
const rigs = new WeakMap();
const axis = new T.Vector3(1, 0, 0), turn = new T.Quaternion();

function rig(car) {
 let r = rigs.get(car);
 if (r) return r;
 r = [['Paddle_L', -1], ['Paddle_R', 1]].map(([name, side]) => {
  const object = car.getObjectByName(name);
  return object && {object, side, rest: object.quaternion.clone(), travel: 0};
 }).filter(Boolean);
 rigs.set(car, r);
 return r;
}

export function animatePaddles(car, pose, dt) {
 const held = Math.sign(pose?.paddle || 0);
 for (const p of rig(car)) {
  const target = held === p.side ? 1 : 0;
  const rate = target > p.travel ? IN : OUT;
  p.travel += (target - p.travel)*(1 - Math.exp(-rate*Math.max(0, dt)));
  if (p.travel < 1e-4) p.travel = 0;
  p.object.quaternion.copy(p.rest).multiply(turn.setFromAxisAngle(axis, p.travel*PULL));
 }
}
