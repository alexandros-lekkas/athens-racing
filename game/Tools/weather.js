// Weather (lane 5): Clear, Overcast, Rain and Storm, beside the time of day.
//
// One state drives everything. Tools/daylight.js passes each time-of-day
// preset through `light()` below before applying it, so the sun, sky fill,
// fog and exposure follow the cloud. Shaders read two vectors of the shared
// `night` block (Tools/night-light.js), written every frame by `update()`:
//
//  night[WEATHER]     cover (0 clear sky, 1 full cloud deck), wet (road
//                     wetness), rain (falling rain), sea (sea state)
//  night[WEATHER + 1] reflections (0 off on Potato, 1 full), puddles,
//                     flash (lightning, 0 to 1), cloud (brightness of the
//                     cloud deck relative to the sky it hides)
//
// `condition` is the single field the leaderboard keys on: 'dry' for Clear
// and Overcast, 'wet' for Rain and Storm (grip is lower, Tools/wet-grip.js).
import {night, WEATHER} from './night-light.js';

export const WEATHERS = ['clear','overcast','rain','storm'];
export const NAMES = {clear:'Clear', overcast:'Overcast', rain:'Rain', storm:'Storm'};

// fog: multiplier on the preset's fog density. sun: share of direct sun
// that reaches the ground. wet and puddles also set the grip (wet-grip.js).
export const PRESETS = {
  clear:    {name:'clear', cover:0, cloud:1, wet:0, rain:0, sea:0, puddles:0, fog:1, sun:1, thunder:0},
  overcast: {name:'overcast', cover:1, cloud:.82, wet:0, rain:0, sea:.35, puddles:0, fog:1.7, sun:.1, thunder:0},
  rain:     {name:'rain', cover:1, cloud:.6, wet:1, rain:.6, sea:.65, puddles:.7, fog:2.6, sun:.05, thunder:0},
  storm:    {name:'storm', cover:1, cloud:.36, wet:1, rain:1, sea:1, puddles:1, fog:4.2, sun:.03, thunder:1},
};

export const conditionOf = name => (PRESETS[name]?.wet ?? 0) > 0 ? 'wet' : 'dry';

const lum = ([r,g,b]) => .2126*r + .7152*g + .0722*b;

// A time-of-day preset under this weather. Clear returns the preset itself.
// Under cloud the direct sun is mostly blocked; the light it carried comes
// down as a grey, even sky.
export function weatherLight(light, w) {
  if (!w || !w.cover) return light;
  const c = w.cover, height = Math.max(0, light.direction[1]);
  const sunIrradiance = light.power*height*(light.light ? .3 : 1);
  // Cloud passes a share of the sun as diffuse light, less for rain cloud.
  const diffuse = lum(light.sky) + .16*w.cloud*sunIrradiance;
  const grey = [diffuse*.97, diffuse, diffuse*1.04];
  const mix = (a, b) => a + (b - a)*c;
  return {
    ...light,
    power: light.power*mix(1, w.sun),
    sky: light.sky.map((v, i) => mix(v, grey[i])),
    bounce: light.bounce*mix(1, .5),
    chroma: mix(light.chroma, .15),
    tint: light.tint.map(v => mix(v, 1)),
    density: light.density*mix(1, w.fog),
    // Visibility: the extinction shared by sky, sea and land (Tools/aegean.js).
    haze: light.haze*mix(1, w.fog**1.5),
    // Lamps come on early under a dark sky; dipped beams in the rain.
    beams: Math.max(light.beams ?? 0, w.rain > 0 ? .5 : 0),
    exposure: light.exposure*mix(1, 1.15),
    weather: w.name,
  };
}

// Lightning in a Storm: a strike every 7 to 26 s of driving, 0.8 to 6 km away.
// `strike` is the latest one ({time, distance} on the `time` clock); thunder
// arrives distance/343 s later (Tools/weather-sound.js). A strike flickers
// two or three times over 0.4 s.
function flicker(age, seed) {
  if (age < 0 || age > .5) return 0;
  const pulse = (at, width, gain) => gain*Math.exp(-(((age - at)/width)**2));
  return Math.min(1, pulse(0, .035, 1) + pulse(.11 + .05*seed, .03, .7) + (seed > .4 ? pulse(.3, .05, .45) : 0));
}

export function weather({switchLight, quality, random = Math.random} = {}) {
  const state = {name: 'clear', preset: PRESETS.clear, flash: 0, time: 0, strike: null, next: 4 + 6*random()};
  // Potato draws no reflections; Low streaks only the first half of the
  // lights in the block (Tools/weather-look.js wetStreaks).
  // Reflection streaks cost a lamp loop per wet-road pixel: off on Potato and Low (phones start on Low).
  const reflections = () => quality?.tier === 'potato' || quality?.tier === 'low' ? 0 : 1;
  function write() {
    const w = state.preset;
    night[WEATHER].set(w.cover, w.wet, w.rain, w.sea);
    night[WEATHER + 1].set(w.wet ? reflections() : 0, w.puddles, state.flash, w.cloud);
  }
  function set(name) {
    if (!PRESETS[name] || name === state.name && state.applied) return state;
    state.name = name;
    state.preset = PRESETS[name];
    state.applied = true;
    switchLight?.weather?.(state.preset);
    write();
    return state;
  }
  // Per frame (dt 0 while paused).
  function update(dt) {
    state.time += dt;
    const w = state.preset;
    if (w.thunder && dt > 0 && state.time >= state.next) {
      const distance = 800 + 5200*random()**1.5;
      state.strike = {time: state.time, distance, seed: random(), brightness: Math.min(1, 1600/distance)};
      state.next = state.time + 7 + 19*random();
    }
    const s = state.strike;
    state.flash = w.thunder && s ? s.brightness*flicker(state.time - s.time, s.seed) : 0;
    // Review tools hold a flash (Tests/weather-shots.mjs --flash).
    if (w.thunder && state.hold != null) state.flash = state.hold;
    write();
  }
  return {
    set, update, state,
    get name() { return state.name; },
    get condition() { return conditionOf(state.name); },
    get preset() { return state.preset; },
  };
}
