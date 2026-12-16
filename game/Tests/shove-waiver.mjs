// A shove from another car into the barrier is not a wall hit (rivals lane):
// with carShoveFresh set (race.js marks it within car-contact's WAIVE steps of
// a shove) neither the player's ContactWorld edge nor an AI car's built-in
// barrier counts a contact or charges a fee; without it both do.
import assert from 'node:assert/strict';
import {Drive} from '../Tools/browser-drive.js';
import {ContactWorld} from '../Tools/contact.js';
const points = Array.from({length: 201}, (_, i) => [2 * i, 0, 0, 2]);
const charge = d => ({contacts: d.contacts || 0, due: (d.penaltyDue || 0) + (d.wallPenalty || 0)});
function player(fresh){
  const w = new ContactWorld(points, {urban: () => false, limit: 8}), d = new Drive(points);
  d.attachWorld(w); d.timing = true;
  d.s = 60; d.offset = 6.4; d.relativeYaw = .35; d.speed = d.wheelSpeed = 20;
  for (let i = 0; i < 120; i++) { d.carShoveFresh = fresh; d.tick(1 / 120, {throttle: .3}); }
  return charge(d);
}
function ai(fresh){
  const d = new Drive(points); d.courseWidth = () => 6.5; d.timing = true;
  d.s = 60; d.offset = 5.2; d.relativeYaw = .35; d.speed = d.wheelSpeed = 20;
  for (let i = 0; i < 120; i++) { d.carShoveFresh = fresh; d.tick(1 / 120, {throttle: .3}); }
  return charge(d);
}
const p0 = player(false), p1 = player(true), a0 = ai(false), a1 = ai(true);
console.log('player edge', p0, 'waived', p1, '· AI barrier', a0, 'waived', a1);
assert.ok(p0.contacts > 0 && a0.contacts > 0, 'the barrier counts a hit when nobody shoved');
assert.equal(p1.contacts, 0, "a shove's barrier episode is no hit for the player");
assert.ok(p1.due <= 1e-9, 'and no fee');
assert.equal(a1.contacts, 0, "nor for an AI car");
assert.ok(a1.due <= 1e-9, 'and no fee');
console.log('PASS shove waiver: player edge and AI barrier');
