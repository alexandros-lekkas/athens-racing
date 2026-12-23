// Weather lane: the weather look without a browser. The sky and sea edits
// find their anchors, Clear leaves the shaders' inputs untouched, the sea
// state scales the CPU surface, puddles follow the grip, and Potato draws no rain.
// Usage: node Tests/weather-look.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import {night, WEATHER} from '../Tools/night-light.js';
import {PRESETS, weatherLight, weather} from '../Tools/weather.js';
import {presets} from '../Tools/daylight.js';
import {patchSea, missed, twilightAtmosphere} from '../Tools/night.js';
import {shaderText, seaLevel, seaWeather, seaScale} from '../Tools/aegean.js';
import {air, deck, flash, wetGround, wetRoad, wetStreaks, wetSurface, wetUniforms, weatherLook, ZONES} from '../Tools/weather-look.js';
import {puddleZones} from '../Tools/wet-grip.js';
import {Drive} from '../Tools/browser-drive.js';
import fs from 'node:fs';
import {rain, rainOnDemand, COUNTS} from '../Tools/rain.js';

// The sky, sea and collar edits all find their text, with the weather hooks in.
{
  const uniforms = {solar: {value: new T.Vector3(0, 1, 0)}};
  const atmosphere = {glsl: shaderText.atmosphere, uniforms};
  const make = (side, name) => ({isShaderMaterial: true, uniforms, side, name, userData: {}});
  const sky = make(T.BackSide, ''), sea = make(T.DoubleSide, 'Aegean'), collars = make(T.DoubleSide, 'Aegean collars');
  const scene = {onBeforeRender() {}, onAfterRender() {}, traverse(f) { for (const m of [sky, sea, collars]) f({material: m}); }};
  assert.equal(patchSea(scene, atmosphere), 3);
  const main = '\nvoid main() { gl_FragColor = vec4( shade(), 1. ); }\n';
  const shaders = {};
  for (const [label, m, text] of [['sky', sky, shaderText.common + shaderText.sky], ['sea', sea, shaderText.common + shaderText.water],
    ['collars', collars, shaderText.common + shaderText.lighting + shaderText.collarFragment]]) {
    const shader = {fragmentShader: text + main};
    m.onBeforeCompile(shader);
    shaders[label] = shader.fragmentShader;
  }
  assert.deepEqual(missed, [], 'night.missed stays empty: ' + missed.join('; '));
  assert.ok(shaders.sky.includes('return wxCloud( color );'), 'the sky ends in the cloud deck');
  assert.ok(shaders.sky.includes('vec3 wxCloud('));
  for (const label of ['sky', 'sea', 'collars']) {
    assert.ok(shaders[label].includes('twilight( 0., facing ) : horizonLit( facing ) + night['), label + ': the air greys under cover');
    assert.ok(shaders[label].includes('return wxGlow('), label + ': cloud puts out the glow');
  }
  assert.ok(shaders.sea.includes('uniform vec4 seaWeather;') && shaders.sea.includes('(1.-seaWeather.x)'), 'the sea follows the weather');
  assert.ok(twilightAtmosphere(shaderText.atmosphere).includes('vec3 wxDeck('));
  console.log('PASS sky and sea edits find their anchors');
}

// Every weather hook is gated on a weather slot that is exactly 0 in Clear.
{
  const W = `night[ ${WEATHER} ]`, W1 = `night[ ${WEATHER + 1} ]`;
  assert.ok(air().includes(`if ( ${W}.x <= 0. ) return clear;`));
  assert.ok(deck().includes(`if ( cover <= 0. ) return color;`) && deck().includes(`float cover = ${W}.x;`));
  assert.ok(flash().includes(`if ( ${W1}.z > 0. )`));
  assert.ok(wetGround().includes(`if ( ${W}.y > 0. )`) && wetGround().includes('!defined( WET_OWN )'));
  // It runs before lights_fragment_begin declares geometryNormal.
  assert.ok(!wetGround().includes('geometryNormal'), 'wetGround uses the view normal');
  assert.ok(wetRoad().includes(`float wetRoad = ${W}.y`) && wetRoad().includes('if ( wetRoad > 0. )'));
  assert.ok(wetStreaks().includes(`if ( wetRoad > 0. && ${W1}.x > 0.`), 'Potato (reflections 0) skips the streaks');
  const s = wetSurface(.8, .3);
  assert.ok(s.colour.startsWith(`if ( ${W}.y > 0. )`) && s.rough.startsWith(`if ( ${W}.y > 0. )`));
  // Clear writes zeros to both vectors, so every gate above is closed.
  const sky = weather({quality: {tier: 'high'}});
  sky.set('clear');
  sky.update(.016);
  assert.deepEqual([...night[WEATHER].toArray(), ...night[WEATHER + 1].toArray()].slice(0, 7), [0, 0, 0, 0, 0, 0, 0]);
  console.log('PASS Clear closes every weather branch');
}

// Visibility falls with the weather; Clear keeps the preset's own air.
{
  for (const light of Object.values(presets)) {
    assert.equal(weatherLight(light, PRESETS.clear).haze, light.haze);
    let previous = light.haze;
    for (const name of ['overcast', 'rain', 'storm']) {
      const haze = weatherLight(light, PRESETS[name]).haze;
      assert.ok(haze > previous, name + ' thickens the haze at ' + light.name);
      previous = haze;
    }
  }
  console.log('PASS visibility');
}

// The sea state scales the CPU surface the boats and spray read.
{
  const deep = () => [200, 0, 0, 0, 0];
  const calm = [], rough = [];
  seaWeather.value = new T.Vector4(0, 0, 0, 0);
  for (let t = 0; t < 20; t += .37) calm.push(seaLevel(deep, 31, 57, t));
  seaWeather.value = new T.Vector4(1, 1, 1, 1);
  assert.ok(Math.abs(seaScale() - 2.4) < 1e-9);
  for (let t = 0; t < 20; t += .37) rough.push(seaLevel(deep, 31, 57, t));
  const spread = a => Math.max(...a) - Math.min(...a);
  assert.ok(spread(rough) > 2*spread(calm), `storm waves ${spread(rough).toFixed(2)} m vs calm ${spread(calm).toFixed(2)} m`);
  // Shared by reference once the look is set up.
  const uniforms = {seaWeather};
  weatherLook({atmosphere: {uniforms}});
  assert.equal(seaWeather.value, night[WEATHER]);
  console.log('PASS sea state on the CPU surface');
}

// Standing water is drawn where the tyres find it (Tools/wet-grip.js).
{
  const course = JSON.parse(fs.readFileSync(new URL('../Content/Course.json', import.meta.url)));
  const drive = new Drive(course.points);
  const sky = weather({quality: {tier: 'high'}});
  const look = weatherLook({weather: sky, drive, puddleZones});
  sky.set('storm');
  look.update(0, null);
  const zones = puddleZones(drive, PRESETS.storm);
  assert.ok(zones.length > 3 && zones.length <= ZONES, 'storm puddles: ' + zones.length);
  const at = wetUniforms.wetZones.value, depth = wetUniforms.wetDepth.value;
  zones.forEach((z, i) => {
    assert.deepEqual(at[i].toArray(), [z.s, z.u, z.len/2, z.half]);
    assert.ok(Math.abs(depth[i] - z.depth) < 1e-6);
  });
  for (let i = zones.length; i < ZONES; i++) assert.equal(depth[i], 0);
  sky.set('overcast');
  look.update(0, null);
  assert.ok([...depth].every(d => d === 0), 'no standing water when dry');
  for (const name of ['clear', 'rain', 'storm', 'overcast']) {
    sky.set(name);
    look.update(.016, null);
    for (const uniform of Object.values(wetUniforms)) assert.equal(uniform.needsUpdate, !!PRESETS[name].wet);
  }
  console.log('PASS puddles follow the grip zones and only upload in wet weather');
}

// Rain: one draw, nothing on Potato, a reduced count on Low, none in Clear.
{
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera();
  const quality = {tier: 'high'};
  const r = rain(scene, quality);
  const sky = weather({quality});
  sky.set('rain');
  sky.update(.016);
  r.update(.016, camera);
  assert.ok(r.mesh.visible && r.count > 0, 'rain draws on High');
  const high = r.count;
  quality.tier = 'low';
  sky.update(.016);
  r.update(.016, camera);
  assert.ok(r.count > 0 && r.count <= high/3, 'Low draws a fraction of High');
  quality.tier = 'potato';
  sky.update(.016);
  r.update(.016, camera);
  assert.equal(r.count, 0);
  assert.equal(r.mesh.visible, false, 'Potato draws no rain');
  assert.equal(night[WEATHER + 1].x, 0, 'Potato: no reflection streaks');
  quality.tier = 'low';
  sky.update(.016);
  assert.equal(night[WEATHER + 1].x, 0, 'Low: no reflection streaks (phones start on Low)');
  quality.tier = 'potato';
  sky.update(.016);
  assert.equal(COUNTS.potato, 0);
  quality.tier = 'high';
  sky.set('clear');
  sky.update(.016);
  r.update(.016, camera);
  assert.equal(r.mesh.visible, false, 'no rain in Clear');
  sky.set('overcast');
  sky.update(.016);
  r.update(.016, camera);
  assert.equal(r.mesh.visible, false, 'no rain under a dry overcast');
  assert.equal(scene.children.filter(o => o.name === 'Rain').length, 1);
  assert.ok(r.mesh.material.uniforms.sprite === undefined, 'not capped as an effects sprite');
  console.log('PASS rain draws');
}

// GLSL has no recursion: the deck colour may only call the leaf functions.
{
  const body = air().split('vec3 wxSky(')[0];
  for (const f of ['gradientLit(', 'gradient(', 'horizon(', 'glow(', 'airlight(']) assert.ok(!body.includes(f), 'wxDeck must not call ' + f);
  console.log('PASS no recursion through the wrapped air');
}

// Dry starts and Potato never allocate or link a rain mesh. Switching back
// to Clear during linking must not leave the previous selection visible.
{
  const scene = new T.Scene(), camera = new T.PerspectiveCamera();
  const quality = {tier: 'low'}, sky = weather({quality});
  let resolve, links = 0;
  const drops = rainOnDemand(scene, quality, {compileAsync(mesh, view, target) {
    assert.equal(mesh.visible, false);
    assert.equal(view, camera);
    assert.equal(target, scene);
    links++;
    return new Promise(done => { resolve = done; });
  }});
  const choose = name => { sky.set(name); sky.update(.016); drops.update(.016, camera); };
  choose('clear'); choose('overcast');
  quality.tier = 'potato'; choose('rain');
  assert.equal(scene.children.length, 0);
  quality.tier = 'low'; choose('storm');
  assert.equal(scene.children.length, 1);
  choose('clear'); resolve(); await Promise.resolve(); choose('clear');
  assert.equal(scene.children[0].visible, false);
  choose('rain');
  assert.equal(scene.children[0].visible, true);
  assert.equal(links, 1);
  console.log('PASS rain links once on first wet view above Potato');
}
