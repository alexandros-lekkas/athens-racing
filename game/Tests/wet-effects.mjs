// The tyres on a wet road (Tools/effects.js): spray that grows with speed and
// stays inside the smoke pool, and little smoke or rubber; dry stays dry.
// Usage: node Tests/wet-effects.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import {night, WEATHER} from '../Tools/night-light.js';
import {effects} from '../Tools/effects.js';

const scene = new T.Scene();
const sun = new T.DirectionalLight(0xffffff, 1);
sun.castShadow = true;
scene.add(sun, new T.HemisphereLight());
const fx = effects(scene, {});
const smoke = scene.getObjectByName('Tyre smoke and dust');
// Drive straight (or sliding) for two seconds at 60 fps; returns the most puffs alive.
function drive(speed, wet, slide = 0) {
  night[WEATHER].set(wet, wet, wet, 0);
  night[WEATHER + 1].set(1, 0, 0, 1);
  fx.reset();
  const wheels = [[1.2,-.8],[1.2,.8],[-1.2,-.8],[-1.2,.8]].map(([x, z]) => new T.Vector3(x, 0, z));
  let most = 0;
  for (let i = 0; i < 120; i++) {
    const x = speed*i/60;
    wheels.forEach((w, k) => { w.x = x + (k < 2 ? 1.2 : -1.2); });
    fx.update({x, y: 0, z: 0, yaw: 0, speed, rearSlipAngle: slide, frontSlipAngle: slide, surface: [0,0,0,0]}, wheels, 1/60, true);
    most = Math.max(most, smoke.visible ? smoke.geometry.instanceCount : 0);
  }
  return most;
}
assert.equal(drive(30, 0), 0, 'a dry road throws nothing');
assert.equal(drive(4, 1), 0, 'nor does a wet one at a crawl');
const slow = drive(12, 1), fast = drive(40, 1);
assert.ok(slow > 0 && fast > slow, `spray grows with speed (${slow}, ${fast})`);
assert.ok(fast < 90, `and leaves the pool room (${fast} of 400)`);
const drySlide = drive(20, 0, .5), quads = scene.getObjectByName('Tyre tracks').geometry.attributes.mark.array.reduce((a, v, i) => i % 3 ? a : Math.max(a, v), 0);
drive(20, 1, .5);
const wetQuads = scene.getObjectByName('Tyre tracks').geometry.attributes.mark.array.slice(0, 600).reduce((a, v, i) => i % 3 ? a : Math.max(a, v), 0);
assert.ok(drySlide > 20 && wetQuads < .4*quads, `a wet slide barely marks the road (${wetQuads.toFixed(2)} against ${quads.toFixed(2)})`);
console.log(`PASS wet tyres: ${slow} puffs at 43 km/h, ${fast} at 144 km/h, marks ${wetQuads.toFixed(2)} wet, ${quads.toFixed(2)} dry`);
process.exit(0);
