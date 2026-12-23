import * as T from 'three';
import {night, SKY, glsl as nightGlsl} from './night-light.js';
import {SIGNAL, STREET} from './course-street.js';
// Weather lane: the cloud deck and grey air (Tools/weather-look.js).
import {air as weatherAir, deck as weatherDeck} from './weather-look.js';

// Blue hour and night (atmosphere lane). Tools/daylight.js merges these
// presets into its cycle and calls the functions below; the sky and sea
// shaders of Tools/aegean.js are not edited: their atmosphere functions are
// wrapped at compile time, so sky, sea and the land's aerial perspective all
// read one twilight model from the `night` uniform block
// (Tools/night-light.js) and still match one another.
//
// Fields as in daylight.js, plus:
//  light     direction of the direct light when it is not the sky's sun
//            (blue hour: the glow over the set sun, low in the west)
//  cabin     gain of the cabin's own glow (screens, ambient strips)
//  twilight  the sky and sea model, all linear radiance before exposure:
//    dark     blend from the lit sky (0) to this model (1)
//    zenith, horizon   sky colour overhead and at the horizon away from the sun
//    band, width, bandColour   the warm band over the set sun: strength,
//             height (sine of elevation) and colour
//    stars, moon, halo  star field, moon disc and its halo (the moon is the
//             sky's `solar` direction at night)
//    sea      share of the sea's own scattered light that is left
//    seaSky, seaSun   light on foam and the sea bed (the sky, the moon)
//    glint    colour of the sun or moon glitter on the water
//    clouds   brightness of the high streaks, relative to the horizon
//    grade    [rod shift, rod knee (linear luminance)]
export const presets = {
  dusk: {
    name: 'dusk', direction: [.77,-.045,.63], light: [.77,.18,.63], direct: 0xffb182, power: .32, daylight: 0,
    sky: [.08,.12,.215], bounce: .38, envDiffuse: .78, environment: .85, matte: .57,
    tint: [.98,1,1.02], chroma: .45, beams: .85, lamps: 1, cabin: .12,
    fog: 0x66627e, density: .00295, islands: 0x514b65, haze: .00007, exposure: 1.95, open: .7, lift: [1.6,.012],
    twilight: {dark: 1, zenith: [.01,.036,.125], horizon: [.062,.086,.158], band: .62, width: .085,
      bandColour: [1,.36,.1], stars: .065, moon: 0, halo: 0, sea: .4, seaSky: [.12,.14,.22], seaSun: 0,
      glint: [0,0,0], clouds: .72, grade: [.14,.025]}
  },
  night: {
    name: 'night', direction: [.75,.25,.61], direct: 0xa8bbe6, power: .25, daylight: 0,
    sky: [.018,.023,.037], bounce: .3, envDiffuse: 1, environment: .7, matte: .5,
    tint: [.92,.98,1.1], chroma: .7, beams: 1, lamps: 1, cabin: .065,
    fog: 0x0b0e16, density: .00355, islands: 0x17191f, haze: .00007, exposure: 2.7, open: .6, lift: [4.2,.005],
    twilight: {dark: 1, zenith: [.0008,.0014,.0042], horizon: [.0046,.005,.0074], band: .025, width: .035,
      bandColour: [1,.62,.32], stars: 1, moon: 3.2, halo: .05, sea: .06, seaSky: [.005,.006,.01], seaSun: .17,
      glint: [.3,.33,.4], clouds: .7, grade: [.36,.012]}
  }
};

// Slots of the shared block (night[SKY + k]).
const S = SKY;
const off = {dark: 0, stars: 0};
export function setTwilight(light) {
  const t = light.twilight ?? off, z = t.zenith ?? [0,0,0], h = t.horizon ?? light.lowSky ?? [0,0,0], b = t.bandColour ?? [0,0,0];
  const sea = t.seaSky ?? [0,0,0], glint = t.glint ?? [0,0,0], grade = t.grade ?? [0,0,0];
  night[S].set(t.dark ?? 0, t.stars ?? 0, t.sea ?? 1, t.halo ?? 0);
  night[S+1].set(z[0], z[1], z[2], t.band ?? 0);
  night[S+2].set(h[0], h[1], h[2], t.width ?? .05);
  night[S+3].set(b[0], b[1], b[2], t.moon ?? 0);
  night[S+4].set(sea[0], sea[1], sea[2], t.seaSun ?? 0);
  const lift = light.lift ?? [0,1];
  night[S+5].set(grade[0] || -(light.colour ?? 0), grade[1], lift[0], lift[1]);
  night[S+6].set(glint[0], glint[1], glint[2], t.clouds ?? 1);
}

// The twilight sky as a function of the sine of elevation and of `facing`
// (1 toward the sun or moon), the same arguments the sky shader's own
// gradient takes, so the sea's reflections and the land's air follow it.
const model = () => `
vec3 twilight( float h, float facing ) {
  float e = max( h, 0. );
  vec3 color = mix( night[ ${S+2} ].rgb, night[ ${S+1} ].rgb, pow( smoothstep( 0., .75, e ), .6 ) );
  float toward = pow( facing, 1.6 );
  // The warm band over the set sun, rose and violet above it.
  color += night[ ${S+1} ].w*night[ ${S+3} ].rgb*exp( -e/night[ ${S+2} ].w )*( .06 + .94*toward );
  color += night[ ${S+1} ].w*vec3( .09, .05, .1 )*exp( -e/( 5.*night[ ${S+2} ].w ) )*toward;
  return color;
}
vec3 twilightGlow( float r ) {
  return night[ ${S+1} ].w*.2*night[ ${S+3} ].rgb*exp( -5.*r )
    + night[ ${S} ].w*vec3( .62, .7, .86 )*( exp( -60.*r ) + .25*exp( -7.*r ) );
}
${weatherAir()}
vec3 horizon( float facing ) {
  // One model or the other: the lit sky by day, the twilight one after sunset.
  return wxSky( night[ ${S} ].x > .5 ? twilight( 0., facing ) : horizonLit( facing ) + night[ ${S+2} ].rgb, 0. );
}
vec3 gradient( float h, float facing ) {
  return wxSky( night[ ${S} ].x > .5 ? twilight( h, facing ) : gradientLit( h, facing ) + night[ ${S+2} ].rgb*exp( -5.*max( h, 0. ) ), h );
}
vec3 glow( float r ) {
  return wxGlow( night[ ${S} ].x > .5 ? twilightGlow( r ) : glowLit( r ) );
}
`;
const WRAPPED = ['horizon','gradient','glow'];

// The sky shader's atmosphere functions, renamed and wrapped. Used for the
// sky and sea, and (through daylight.js) for every lit material's air.
export function twilightAtmosphere(glsl) {
  let code = glsl;
  for (const name of WRAPPED) {
    const before = code;
    code = code.replace(new RegExp(`vec3\\s+${name}\\s*\\(`), `vec3 ${name}Lit(`);
    if (code === before) missed.push('atmosphere ' + name);
  }
  // Low sun: the horizon away from it is rose and gold, not grey, and the
  // light through the long path toward it runs to amber.
  const warm = code.replace('vec3(.47,.47,.56), vec3(1.2,.56,.16)', 'vec3(.6,.475,.44), vec3(1.25,.6,.2)')
    .replace('vec3(1.,.47,.15),vec3(1.,.92,.75)', 'vec3(1.15,.56,.2),vec3(1.,.92,.75)');
  if (warm === code) missed.push('low-sun horizon');
  code = warm;
  const prototypes = 'vec3 horizon( float facing );\nvec3 gradient( float h, float facing );\nvec3 glow( float r );\n';
  return prototypes + code + model();
}

// Edits to the sea, collar and sky shaders, each with the exact text it
// expects. A miss is reported (night.missed, Tests/light.mjs) and leaves
// that part as it was.
export const missed = [];
const dark = `night[ ${S} ].x`;
const seaEdits = [
  // Foam and the sea bed: lit by the moon and the twilight sky.
  ['vec3 sunColor = mix(vec3(1.,.52,.25)*4.1, vec3(1.,.83,.63)*4.85, daylight);',
    `vec3 sunColor = mix(mix(vec3(1.,.52,.25)*4.1, vec3(1.,.83,.63)*4.85, daylight), night[ ${S+4} ].w*vec3(.72,.8,1.), ${dark});`],
  ['vec3 skyColor = mix(vec3(.66,.75,1.)*.96, vec3(.54,.72,1.)*1.06, daylight)*1.35;',
    `vec3 skyColor = mix(mix(vec3(.66,.75,1.)*.96, vec3(.54,.72,1.)*1.06, daylight)*1.35, night[ ${S+4} ].rgb, ${dark});`]
];
const waterEdits = [
  // Light scattered up out of the water fades with the sky.
  ['vec3 deep = mix(vec3(.009,.083,.116),vec3(.005,.112,.187),daylight)',
    `vec3 deep = mix(vec3(.009,.083,.116),vec3(.005,.112,.187),daylight)*mix(1.,night[ ${S} ].z,${dark})`],
  // The Potato sea (SIMPLE_SEA) has one colour of its own for the same light.
  ['vec3 blue = mix(vec3(.04,.33,.32),vec3(.007,.069,.148),smoothstep(0.,32.,shore));',
    `vec3 blue = mix(vec3(.04,.33,.32),vec3(.007,.069,.148),smoothstep(0.,32.,shore))*mix(1.,night[ ${S} ].z,${dark});`],
  ['vec3 tint = mix(vec3(.205,.293,.385),vec3(.49,.30,.205),facing);',
    `vec3 tint = mix(mix(vec3(.205,.293,.385),vec3(.49,.30,.205),facing), twilight(.03,facing), ${dark});`],
  ['color += vec3(.025,.045,.057)*smoothstep(.04,.44,h)',
    `color += mix(1.,night[ ${S} ].z,${dark})*vec3(.025,.045,.057)*smoothstep(.04,.44,h)`],
  // Sun glitter becomes the moon's path (or nothing at blue hour).
  ['mix(vec3(1.,.51,.17),vec3(1.,.95,.82),daylight)', `mix(mix(vec3(1.,.51,.17),vec3(1.,.95,.82),daylight), night[ ${S+6} ].rgb, ${dark})`, 'all']
];
const skyEdits = [
  ['mix(vec3(.82,.53,.445),vec3(.92,.965,1.),daylight)',
    `mix(mix(vec3(.82,.53,.445),vec3(.92,.965,1.),daylight), night[ ${S+2} ].rgb*night[ ${S+6} ].w, ${dark})`],
  ['mix(vec3(3.6,2.05,.82),vec3(5.,4.6,4.),daylight)',
    `mix(mix(vec3(3.6,2.05,.82),vec3(5.,4.6,4.),daylight), night[ ${S+3} ].w*vec3(1.,.95,.86), ${dark})`],
  ['vec3 shade() {', 'vec3 shadeLit() {']
];
const stars = () => weatherDeck() + `
float starHash( vec3 c ) { return fract( sin( dot( c, vec3( 127.1, 311.7, 74.7 ) ) )*43758.5453 ); }
vec3 starField( vec3 d ) {
  if ( d.y < .02 ) return vec3( 0. );
  vec3 p = d*190.;
  vec3 cell = floor( p );
  float r = starHash( cell );
  if ( r < .986 ) return vec3( 0. );
  vec3 centre = normalize( cell + .2 + .6*vec3( starHash( cell + 1.7 ), starHash( cell + 3.1 ), starHash( cell + 5.3 ) ) )*190.;
  float px = max( length( fwidth( p ) ), 1e-3 );
  float dist = length( p - centre );
  float core = exp( -dist*dist/( .3*px*px ) );
  float magnitude = .06 + 2.6*pow( ( r - .986 )/.014, 7. );
  float twinkle = .8 + .2*sin( seconds*2.3 + r*400. );
  vec3 tint = mix( vec3( .72, .84, 1.1 ), vec3( 1.1, .9, .72 ), starHash( cell + 9.7 ) );
  return tint*magnitude*core*twinkle*smoothstep( .02, .22, d.y );
}
vec3 shade() {
  vec3 color = shadeLit();
  if ( night[ ${S} ].y > 0. || night[ ${S+3} ].w > 0. ) {
    vec3 d = normalize( ray );
    color += night[ ${S} ].y*starField( d );
    // The moon's seas: darker patches on the disc.
    float r = length( d - solar );
    if ( night[ ${S+3} ].w > 0. && r < .0125 ) {
      vec3 across = normalize( cross( solar, vec3( 0., 1., 0. ) ) ), rise = cross( across, solar );
      vec2 face = vec2( dot( d - solar, across ), dot( d - solar, rise ) )/.012;
      float maria = smoothstep( .45, .75, texture2D( wind, face*.22 + vec2( .31, .57 ) ).x );
      color -= night[ ${S+3} ].w*vec3( 1., .95, .86 )*.32*maria*( 1. - smoothstep( .0105, .0125, r ) );
    }
  }
  // Weather lane: under cover the cloud deck hides sun, moon and stars.
  return wxCloud( color );
}
`;

function edit(code, edits, label) {
  for (const [from, to, all] of edits) {
    if (!code.includes(from)) { missed.push(label + ': ' + from.slice(0, 40)); continue; }
    code = all ? code.split(from).join(to) : code.replace(from, to);
  }
  return code;
}

// Wrap the sky, sea and hull collars of Tools/aegean.js. They share one
// uniforms object; the night block is added to it.
export function patchSea(scene, atmosphere) {
  const uniforms = atmosphere.uniforms, glsl = atmosphere.glsl;
  uniforms.night = {value: night};
  const twilit = twilightAtmosphere(glsl);
  let count = 0;
  scene.traverse(o => {
    const m = o.material;
    if (!m?.isShaderMaterial || m.userData.twilight) return;
    // The moored fleet (Tools/boats.js) keeps its own uniforms and lighting,
    // but fades through the same air as the sea it floats on.
    const fleet = m.name === 'Saronic fleet';
    if (m.uniforms !== uniforms && !fleet) return;
    if (fleet) m.uniforms.night = {value: night};
    const sky = m.side === T.BackSide, water = m.name === 'Aegean';
    m.userData.twilight = true;
    m.onBeforeCompile = shader => {
      let f = shader.fragmentShader;
      if (!f.includes(glsl)) { missed.push('atmosphere text'); return; }
      f = nightGlsl + f.replace(glsl, twilit);
      if (!sky && !fleet) f = edit(f, seaEdits, water ? 'sea' : 'collars');
      if (water) f = edit(f, waterEdits, 'sea');
      if (sky) {
        f = edit(f, skyEdits, 'sky');
        const at = f.lastIndexOf('void main()');
        f = f.slice(0, at) + stars() + f.slice(at);
      }
      shader.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'twilight-1' + (fleet ? 'f' : sky ? 's' : water ? 'w' : 'c');
    m.needsUpdate = true;
    count++;
  });
  return count;
}

// The eye's night response before tone mapping: below the rod knee colour
// drains toward a blue-grey, so moonlit land reads cool and dark while lamps
// keep their hue. Identity wherever the block is not bound (grade 0).
export function installGrade() {
  const C = T.ShaderChunk;
  if (C.tonemapping_pars_fragment.includes('nightGrade')) return;
  C.tonemapping_pars_fragment = nightGlsl + C.tonemapping_pars_fragment + `
vec3 nightGrade( vec3 c ) {
  vec4 g = night[ ${S+5} ];
  float l = dot( c, vec3( .2126, .7152, .0722 ) );
  if ( g.x > 0. ) c = mix( c, l*vec3( .6, .78, 1.3 ), g.x*( 1. - smoothstep( .15*g.y, g.y, l ) ) );
  // The film curve bleaches sunlit colour (leaves went chalky): put it back first.
  if ( g.x < 0. ) c = max( mix( vec3( l ), c, 1. - g.x ), 0. );
  // Open the shadows the film curve's toe would crush; lit tones keep theirs.
  return c*( 1. + g.z*g.w/( g.w + l ) );
}
`;
  const original = 'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );';
  if (!C.tonemapping_fragment.includes(original)) { missed.push('tonemapping chunk'); return; }
  C.tonemapping_fragment = C.tonemapping_fragment.replace(original, 'gl_FragColor.rgb = toneMapping( nightGrade( gl_FragColor.rgb ) );');
}

// ------------------------------------------------------------------ lights
// Points of light that only matter in the dark, in one additive draw: the
// far coast's towns, anchor and cabin lights on moored boats, traffic signal
// halos (on in step with Tools/course-street.js), the petrol canopy, park
// globes and kiosks. Each point: colour (linear, times intensity), size in
// metres, kind (0 steady, 1 twinkling, 2 to 6 signal kinds 1 to 5) and phase.
function random(seed) {
  let s = seed >>> 0;
  return () => ((s = (s*1664525 + 1013904223) >>> 0) / 4294967296);
}

// Settlements on the far coast and inland hills: low vertices of the hazy
// headlands and islands, and of the mainland well away from the route.
export function farLights(road) {
  const out = [], rnd = random(20261213), v = new T.Vector3();
  const pts = road.userData.courseRoad?.frames ?? [];
  const cell = 150, grid = new Set();
  for (const {x, y} of pts) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
    grid.add(Math.floor(x/cell + i) + ',' + Math.floor(y/cell + j));
  const nearRoute = (x, z) => grid.has(Math.floor(x/cell) + ',' + Math.floor(z/cell));
  // Towns cluster: a coarse noise of where people live.
  const town = (x, z) => .5 + .5*Math.sin(x*.0031 + 1.3)*Math.sin(z*.0027 + .4) + .35*Math.sin(x*.011 - z*.009);
  const taken = new Set();
  road.traverse(o => {
    const m = o.isMesh && o.material?.name;
    const hazy = /^Hazy/.test(m ?? ''), main = o.name === 'Mainland';
    if (!hazy && !main) return;
    o.updateWorldMatrix(true, false);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (v.y < 1.5 || v.y > (hazy ? 45 : 90)) continue;
      if (main && nearRoute(v.x, v.z)) continue;
      const key = Math.round(v.x/25) + ',' + Math.round(v.z/25);
      if (taken.has(key)) continue;
      const p = (hazy ? .55 : .1)*Math.max(0, town(v.x, v.z) - .25)*(v.y < 20 ? 1.6 : 1);
      if (rnd() > p) continue;
      taken.add(key);
      const sodium = rnd() < .6, gain = 1.4 + rnd()*2.2;
      // Lifted clear of the slope it stands on.
      out.push([v.x + (rnd() - .5)*12, v.y + 3, v.z + (rnd() - .5)*12,
        ...(sodium ? [1, .55, .2] : [1, .88, .7]).map(c => c*gain), 3, 1, rnd()]);
    }
  });
  return out;
}

export function nightDecor(scene, road, lights) {
  const list = farLights(road);
  const far = list.length;
  const d = road.userData.dressing;
  const rnd = random(7);
  for (const [x, y, z, yaw, len, kind] of d?.boats ?? []) {
    if (kind !== 'moored' && kind !== 'jetty') continue;
    // White anchor light at the masthead; a warm cabin window on the bigger boats.
    list.push([x, -.3 + .8 + len*.75, z, 1.6, 1.6, 1.5, .45, 1, rnd()]);
    if (len >= 5.5 && rnd() < .7) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      list.push([x - c*len*.12, 1.15, z + s*len*.12, 2.2, 1.3, .55, .7, 0, 0]);
    }
  }
  const signalColour = {1: [3, .1, .04], 2: [3, 1.3, .08], 3: [.15, 3, 1.4], 4: [2.4, .1, .05], 5: [2, 2.2, 2.4]};
  for (const s of lights.street.signals)
    list.push([s.position.x, s.position.y, s.position.z, ...signalColour[s.kind], .5, 1 + s.kind, s.phase]);
  for (const s of lights.street.others)
    list.push([s.position.x, s.position.y - .1, s.position.z, 1.8, 1.9, 2, 1.3, 0, 0]);
  for (const k of lights.kiosks)
    list.push([k.x, k.y, k.z, 2.2, 1.6, .9, 2.2, 0, 0]);
  const n = list.length;
  const position = new Float32Array(n*3), tone = new Float32Array(n*4), kind = new Float32Array(n*2);
  list.forEach((p, i) => {
    position.set(p.slice(0, 3), i*3);
    tone.set(p.slice(3, 7), i*4);
    kind.set(p.slice(7, 9), i*2);
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(position, 3));
  geometry.setAttribute('tone', new T.BufferAttribute(tone, 4));
  geometry.setAttribute('kind', new T.BufferAttribute(kind, 2));
  const f1 = x => x.toFixed(1);
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: {strength: {value: 0}, pixels: {value: 500}, seconds: {value: 0}, night: {value: night}},
    vertexShader: `
      attribute vec4 tone; attribute vec2 kind;
      uniform float strength, pixels, seconds;
      varying vec3 colour;
      // Signal lens states, as Tools/course-street.js streetLamp.
      float lensOn( float k, float phase ) {
        float t = mod( seconds + phase, ${f1(STREET.cycle)} );
        if ( k < 1.5 ) return step( ${f1(SIGNAL.amber)}, t );
        if ( k < 2.5 ) return step( ${f1(SIGNAL.green)}, t )*( 1. - step( ${f1(SIGNAL.amber)}, t ) );
        if ( k < 3.5 ) return 1. - step( ${f1(SIGNAL.green)}, t );
        if ( k < 4.5 ) return 1. - step( ${f1(SIGNAL.walk)}, t )*( 1. - step( ${f1(SIGNAL.walkEnd)}, t ) );
        return step( ${f1(SIGNAL.walk)}, t )*( 1. - step( ${f1(SIGNAL.walkEnd)}, t ) )*( t < ${f1(SIGNAL.walkFlash)} ? 1. : step( .5, fract( t ) ) );
      }
      void main() {
        vec4 mv = modelViewMatrix*vec4( position, 1. );
        float range = max( -mv.z, .1 );
        float size = tone.w*pixels/range, px = clamp( size, 2.6, 56. );
        gl_PointSize = px;
        // Small far lights keep a floor of brightness: point sources fill a pixel.
        colour = tone.rgb*strength*clamp( size/px, .4, 1. )*exp( -range*.00011 );
        if ( kind.x > .5 && kind.x < 1.5 ) colour *= .7 + .3*sin( seconds*( 1.1 + 2.*kind.y ) + 40.*kind.y );
        if ( kind.x > 1.5 ) colour *= lensOn( kind.x - 1., kind.y );
        gl_Position = projectionMatrix*mv;
        if ( dot( colour, colour ) < 1e-8 ) gl_Position = vec4( 2., 2., 2., 1. );
      }`,
    fragmentShader: `
      varying vec3 colour;
      void main() {
        vec2 r = gl_PointCoord*2. - 1.;
        float r2 = dot( r, r );
        if ( r2 > 1. ) discard;
        gl_FragColor = vec4( colour*( exp( -16.*r2 ) + .16*exp( -3.*r2 ) ), 1. );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const points = new T.Points(geometry, material);
  points.name = 'Night lights';
  points.frustumCulled = false;
  points.renderOrder = 2;
  points.userData.ownShading = true;
  points.visible = false;
  const size = new T.Vector2();
  points.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getDrawingBufferSize(size);
    const target = renderer.getRenderTarget();
    const height = target ? target.height : size.y;
    material.uniforms.pixels.value = camera.projectionMatrix.elements[5]*height/2;
    material.uniforms.seconds.value = performance.now()/1000;
  };
  scene.add(points);
  function set(light) {
    material.uniforms.strength.value = light.lamps ?? 0;
    points.visible = (light.lamps ?? 0) > 0;
  }
  return {points, set, cost: {drawCalls: 1, points: n, far, boats: list.length - far}};
}
