import {shareVec4} from './shared-vec4.js';
import * as T from 'three';
import {bareSky} from './bare-sky.js';
import {contactShade} from './contact-shade.js';
import {night, nightLights, SKY, WEATHER, glsl as nightGlsl, shading as nightShading, reflectorKey} from './night-light.js';
import {weatherLight} from './weather.js';
import {flash as weatherFlash, wetGround} from './weather-look.js';
import {presets as nightPresets, setTwilight, twilightAtmosphere, installGrade, patchSea, nightDecor, missed as nightMissed} from './night.js';

// Times of day, cycled by L in this order (sunrise, day, golden, dusk, night); play.js
// names the opening state.
// Sun vectors use the browser's Y-up coordinates. Dusk looks down the
// coast, golden hour comes lower along it from the sea side, and the
// higher afternoon sun crosses the road from the sea.
//
// `direct` is matched to the sky shader's sun disc and sea glitter at the
// same `daylight` blend (Tools/aegean.js), so lit faces, the disc and the
// reflected path agree. `sky` is the linear irradiance a level surface in
// cast shadow receives from the open sky, after the probe's share. Faces
// looking down receive the terrain's own albedo times the ground's
// irradiance; `bounce` is the share of that ground in sun. `matte` scales
// the sky reflected by rough surfaces (asphalt, stone, plaster), so a dusk
// road in shade is not lit blue by the zenith. `envDiffuse` scales only the
// diffuse light of the sky probe; `environment` scales its reflections.
// `fog` keeps a distinct colour per state for review tools; the aerial
// perspective itself follows the sky (see `air` below). `haze` is the
// sea-level extinction per metre shared by sea, islands and land.
// `islands` is the rock before any air. `tint` and `chroma` white-balance the
// probe's diffuse sky light. `beams` and `lamps` scale the car's lamps and the
// street lamps and shop spill (Tools/night-light.js).
// `open` is the share of sky light left where something stands between the
// ground and the sun: what hides the sun (a crown, a wall, a car) hides sky
// as well. `lift` raises the darkest tones before the tone curve, whose toe
// would crush them: [gain, luminance where it has halved].
// `lowSky` tints the clear sky near the horizon (sunrise: rose).
export const presets = {
  day: {
    name: 'day', direction: [-.34,.69,.64], direct: 0xfff1da, power: 5.3, daylight: 1,
    sky: [.4,.49,.65], bounce: .85, envDiffuse: .34, environment: .78, matte: .55,
    tint: [1,1,1], chroma: .6, beams: 0, lamps: 0,
    fog: 0xc3daeb, density: .00265, islands: 0x4f6072, haze: .00007, exposure: .9,
    open: .62, lift: [.45,.025], colour: .15
  },
  golden: {
    name: 'golden', direction: [.6,.262,.755], direct: 0xffc387, power: 5.9, daylight: .12,
    sky: [.4,.405,.455], bounce: .95, envDiffuse: .85, environment: .85, matte: .6,
    tint: [1.04,1,.95], chroma: .3, beams: .55, lamps: 0,
    fog: 0xe3cdb2, density: .0033, islands: 0x585660, haze: .0001, exposure: 1.02,
    open: .9, lift: [.9,.035], colour: .08
  },
  // Weather lane: a summer sunrise. The sun clears the hills inland to the
  // east-north-east, so the coast is lit across the land and the sea lies in
  // the cooler half of the sky; morning haze is thicker over the water.
  sunrise: {
    name: 'sunrise', direction: [-.58,.225,-.785], direct: 0xffc08e, power: 5.6, daylight: .1,
    sky: [.33,.35,.41], bounce: .8, envDiffuse: .8, environment: .82, matte: .6,
    tint: [1,.99,1], chroma: .4, beams: .4, lamps: 0,
    fog: 0xdcd3d6, density: .0036, islands: 0x5c5d6c, haze: .00013, exposure: 1.16,
    open: .88, lift: [.9,.035], colour: .1, lowSky: [.13,-.01,.005]
  }
};

// ---- Atmosphere lane: blue hour and night (Tools/night.js) ----------------
// Dusk is the blue hour after sunset and night is moonlit; both live in
// night.js with the twilight sky, the sea's night look and the grade.
Object.assign(presets, nightPresets);
const order = ['sunrise','day','golden','dusk','night'];
// ---- end of the atmosphere block ------------------------------------------

// One shared uniform block for every built-in lit material. The arrays are
// copied by reference when three clones a material's uniforms, so these
// three vectors drive every program without per-material hooks.
//  air[0] = sun direction, daylight   air[1] = haze (extinction, sea-level
//  excess, scale height), probe diffuse share   air[2] = fog density the
//  preset was tuned for (review tools thin the air by lowering it), and
//  the share of sky reflected by rough surfaces
//  air[3] = white balance of the sky probe's diffuse light, and how much of
//  its colour is kept (0 grey, 1 as captured)
const air = [new T.Vector4(), new T.Vector4(), new T.Vector4(1,0,0,0), new T.Vector4(1,1,1,1)];
shareVec4(air);
shareVec4(night);

// Rename the sky's atmosphere functions and uniforms into this block, so the
// land fades through exactly the air the sky and sea are drawn with.
function sharedAir(glsl) {
  const names = ['horizon','gradient','glow','clearAir','airlight'];
  let code = glsl.replace(/^\s*uniform .*$/gm, '');
  for (const n of names) code = code.replace(new RegExp(`\\b${n}\\b`,'g'), 'air_'+n);
  return code
    .replace(/\bsolar\b/g, 'air[0].xyz')
    .replace(/\bdaylight\b/g, 'air[0].w')
    .replace(/\bhaze\b/g, 'air[1].xyz');
}

let installed = false;
function install(atmosphere) {
  if (installed) return;
  installed = true;
  const C = T.ShaderChunk;
  // Zero-scale instances, cancelling vertex normals and opposite light/view
  // directions must not feed NaN coordinates to PCF or cube-UV sampling.
  C.common += `
vec3 finiteUnit(vec3 v) {
  float n = dot(v,v);
  return n > 1e-24 && n < 1e36 ? v*inversesqrt(n) : vec3(0.,1.,0.);
}
`;
  C.defaultnormal_vertex = C.defaultnormal_vertex.replace(/transformedNormal \/= (vec3[^;]+);/g,
    'transformedNormal /= max($1,vec3(1e-20));') + '\nif (!(dot(transformedNormal,transformedNormal)>1e-24)) transformedNormal=vec3(0.,1.,0.);\n';
  C.normal_fragment_begin = C.normal_fragment_begin.replaceAll('normalize(', 'finiteUnit(');
  C.lights_physical_pars_fragment = C.lights_physical_pars_fragment.replaceAll('normalize( lightDir + viewDir )','finiteUnit( lightDir + viewDir )');
  C.envmap_physical_pars_fragment = C.envmap_physical_pars_fragment.replace('normalize( mix(', 'finiteUnit( mix(');
  C.cube_uv_reflection_fragment = C.cube_uv_reflection_fragment.replace('log2( 1.16 * roughness )','log2( max( 1.16 * roughness, 1e-6 ) )');
  // All scene radiance writers (including the custom sky and sea) use
  // this chunk. Sanitize linear targets before mip generation and PMREM.
  C.tonemapping_fragment += `
#ifndef TONE_MAPPING
  if (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor=vec4(0.,0.,0.,1.);
  gl_FragColor=clamp(gl_FragColor,vec4(0.),vec4(1024.,1024.,1024.,1.));
#endif
`;
  installGrade();
  for (const shader of Object.values(T.ShaderLib))
    if (shader.uniforms?.fogColor) {
      shader.uniforms.air = {value: air};
      shader.uniforms.night = {value: night};
    }
  const declare = '\n#ifndef AIR_BLOCK\n#define AIR_BLOCK\nuniform vec4 air[4];\n#endif\n';

  // Aerial perspective in linear light before tone mapping, the same space
  // the sky is drawn in. A path converges on the sky where it meets the
  // horizon in the view direction. Haze thins with altitude, so the foot of
  // a distant hill dissolves before its crest. AIR_RANGE lets stand-ins for
  // farther land (the Hazy islands) count their path longer.
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth;\nvarying vec3 vAirSight;\n#endif\n';
  C.fog_vertex = '#ifdef USE_FOG\nvFogDepth = - mvPosition.z;\nvAirSight = ( vec4( mvPosition.xyz, 0. ) * viewMatrix ).xyz;\n#endif\n';
  C.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vAirSight;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${declare}
  ${nightGlsl}
  ${sharedAir(twilightAtmosphere(atmosphere))}
  #ifndef AIR_RANGE
  #define AIR_RANGE 1.
  #endif
  vec3 aerialPerspective( vec3 color ) {
    #ifdef FOG_EXP2
      float thickness = fogDensity / max(air[2].x,1e-6);
    #else
      float thickness = 1.;
    #endif
    float range = AIR_RANGE*length( vAirSight ), height = cameraPosition.y + vAirSight.y;
    // Distant land darkens a little toward its foot, where slopes face away
    // from the open sky and scrub thickens, before the haze lifts it again.
    color *= 1. - .16*smoothstep( 350., 1500., range )*( 1. - smoothstep( 3., 60., height ) );
    float clear = air_clearAir( thickness*range, cameraPosition.y, height );
    return mix( air_airlight( vAirSight ), color, clear );
  }
#endif
`;
  C.opaque_fragment += '\n#ifdef USE_FOG\ngl_FragColor.rgb = aerialPerspective( gl_FragColor.rgb );\n#endif\n';
  // Every tier (performance round 4; was Ultra only): a non-finite or
  // negative pixel poisons the sky probe and, through its blurred copy,
  // every material in the next frame; a half-float target overflows above
  // 65504. Metal carries NaN through where D3D clamps it, so the owner's
  // Mac went black where a PC looked right. max() and min() return the
  // other operand for NaN on Metal and D3D, so they clear NaN as well as
  // clamp; the isnan test is a backstop where the compiler keeps it.
  C.opaque_fragment += '\nif ( any( isnan( gl_FragColor ) ) || any( isinf( gl_FragColor ) ) ) gl_FragColor = vec4( 0., 0., 0., 1. );\ngl_FragColor.rgb = min( max( gl_FragColor.rgb, vec3( 0. ) ), vec3( 6e4 ) );\n';
  C.fog_fragment = '';

  // The sky probe's diffuse light has its own share, white balanced and
  // partly desaturated: the eye adapts to a blue zenith in shade and to a
  // pink one at dusk. Reflections keep the scene's environment intensity.
  C.lights_pars_begin = declare + 'float sunOpen = 1.;\n' + nightGlsl + reflectorKey + C.lights_pars_begin;
  C.lights_fragment_maps = C.lights_fragment_maps.replace(
    'iblIrradiance += getIBLIrradiance( geometryNormal );',
    `vec3 skyIrradiance = getIBLIrradiance( geometryNormal );
    skyIrradiance = mix( vec3( dot( skyIrradiance, vec3( .2126, .7152, .0722 ) ) ), skyIrradiance, air[3].w );
    iblIrradiance += air[1].w * air[3].rgb * skyIrradiance;`).replace(
    'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
    'radiance += mix( 1., air[2].y, smoothstep( .5, .85, material.roughness ) ) * getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );');

  // Headlamps, tail lamps, street lamps and shop spill (Tools/night-light.js).
  C.lights_fragment_end = `
#if defined( CAR_LIGHT ) && defined( RE_IndirectDiffuse )
  // Low sun on sand and verges sends orange up into the car's shaded side,
  // and black paint, tyres and grey rims went brown. The eye balances that
  // away: keep part of it, the sun side keeps its own warm light. Clouds lit
  // orange by the towns do the same to every face that looks up on a wet
  // night (black boot lids went beige), so that share returns under a deck.
  float shadeDay = ( 1. - night[ ${SKY} ].x )*( 1. - air[ 0 ].w ), shadeDeck = night[ ${SKY} ].x*night[ ${WEATHER} ].x;
  #define SHADE_GREY( c, share, deck ) c = mix( c, dot( c, vec3( .2126, .7152, .0722 ) )*vec3( .97, 1., 1.08 ), max( share*shadeDay, deck*shadeDeck ) )
  SHADE_GREY( irradiance, .85, .9 );
  #if defined( RE_IndirectSpecular )
    SHADE_GREY( iblIrradiance, .85, .9 );
    // What mirrors the lit ground loses most of it, the golden sky keeps more.
    float groundward = smoothstep( .12, -.06, inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix ).y );
    float groundShare = mix( .5, .88, groundward ), deckShare = mix( .92, .4, groundward );
    SHADE_GREY( radiance, groundShare, deckShare );
    #ifdef USE_CLEARCOAT
      SHADE_GREY( clearcoatRadiance, groundShare, deckShare );
    #endif
  #endif
#endif
#if defined( CAR_LIGHT ) && defined( RE_IndirectDiffuse )
  // Under a cloud deck the whole sky is the lamp: dark paint and trim show
  // its soft grey from above instead of going to a silhouette.
  float deckLight = 1. + .7*( 1. - night[ ${SKY} ].x )*night[ ${WEATHER} ].x*smoothstep( -.4, .6, ( vec4( geometryNormal, 0. )*viewMatrix ).y );
  irradiance *= deckLight;
  #if defined( RE_IndirectSpecular )
    radiance *= deckLight;
    #ifdef USE_CLEARCOAT
      clearcoatRadiance *= deckLight;
    #endif
  #endif
#endif
#if defined( CAR_LIGHT ) && !defined( USE_CLEARCOAT ) && defined( RE_IndirectDiffuse )
  // An open cabin takes light from the whole sky; the film curve would
  // otherwise crush its dark leather to black in every patch of shade.
  irradiance *= mix( 1.5, 1., night[ ${SKY} ].x );
#elif defined( RE_IndirectDiffuse ) && defined( RE_Direct )
  {
    float skyShare = 1. - air[2].z*( 1. - sunOpen );
    irradiance *= skyShare;
    #if defined( RE_IndirectSpecular )
      iblIrradiance *= skyShare;
    #endif
  }
#endif
` + nightShading + C.lights_fragment_end;
  // Weather lane: a lightning strike lights the land (Tools/weather-look.js).
  C.lights_fragment_end = weatherFlash() + C.lights_fragment_end;
  // Weather lane: rain darkens the ground (Tools/weather-look.js).
  C.lights_fragment_begin = wetGround() + C.lights_fragment_begin;

  // Two sun cascades. Directional shadow 0 is the sun itself, fitted
  // tightly around the car; shadow 1 is a dark light that only carries the
  // coarse far map. The near map fades into the far one over its outer
  // edge, and the far one fades out toward its own.
  C.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  float cascadeEdge( vec4 coord, float margin ) {
    if (!(coord.w > 1e-6) || any(isnan(coord)) || any(isinf(coord))) return 0.;
    vec3 c = coord.xyz / coord.w;
    vec2 edge = min( c.xy, 1. - c.xy );
    return c.z <= 1. ? smoothstep( 0., margin, min( edge.x, edge.y ) ) : 0.;
  }
  #ifdef CAR_LIGHT
  // The player's car and cabin. Its own parts shade it sharply; a crown or a
  // wall further than 2.5 m sunward does so over a wide edge, so the dash
  // dims over a few frames at speed and does not blink. shadowRadius carries
  // the near map's half width in metres (the soft filter leaves it unused).
  float carShadow() {
    DirectionalLightShadow s = directionalLightShadows[ 0 ];
    vec3 c = vDirectionalShadowCoord[ 0 ].xyz/vDirectionalShadowCoord[ 0 ].w;
    float z = c.z + s.shadowBias, high = z - .0021;
    // Its own parts, through the same 4 by 4 filter as the world's shadows.
    vec2 texel = 1./s.shadowMapSize, f = fract( c.xy*s.shadowMapSize + .5 ), uv = c.xy - f*texel;
    vec4 wx = vec4( 1. - f.x, 1., 1., f.x ), wy = vec4( 1. - f.y, 1., 1., f.y );
    float open = 0.;
    for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) {
      float d = unpackRGBAToDepth( texture2D( directionalShadowMap[ 0 ], uv + vec2( float( x - 1 ), float( y - 1 ) )*texel ) );
      open += wx[ x ]*wy[ y ]*( 1. - step( d, z )*step( high, d ) );
    }
    // The crowns and walls: seven looks across two metres.
    vec2 metre = vec2( .5/max( s.shadowRadius, 1. ) );
    float clear = texture2DCompare( directionalShadowMap[ 0 ], c.xy, high );
    for ( int k = 0; k < 6; k ++ ) {
      float turn = float( k )*1.0471976 + .3;
      clear += texture2DCompare( directionalShadowMap[ 0 ], c.xy + metre*vec2( cos( turn ), sin( turn ) ), high );
    }
    return open/9.*( .1 + .9*clear/7. );
  }
  #endif
  float sunShadow() {
    #ifdef CAR_LIGHT
      return carShadow();
    #else
    float nearWeight = cascadeEdge( vDirectionalShadowCoord[ 0 ], .14 );
    float shadow = 1.;
    if ( nearWeight > 0. ) shadow = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize,
      directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias,
      directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
    if ( nearWeight < 1. ) {
      float farWeight = cascadeEdge( vDirectionalShadowCoord[ 1 ], .1 );
      float far = 1.;
      if ( farWeight > 0. ) far = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize,
        directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias,
        directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
      shadow = mix( mix( 1., far, farWeight ), shadow, nearWeight );
    }
    return shadow;
    #endif
  }
#endif
`;
  const original = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
  if (!C.lights_fragment_begin.includes(original)) throw Error('three.js light chunk changed: update Tools/daylight.js');
  C.lights_fragment_begin = C.lights_fragment_begin.replace(original, `
    #if NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 0
      if ( directLight.visible && receiveShadow ) {
        // Faces turned from the sun take no direct light: spend no shadow
        // samples on them. Skinned figures wrap light a little further.
        #ifdef USE_SKINNING
          const float turned = -.5;
        #else
          const float turned = -.02;
        #endif
        float sunward = dot( geometryNormal, directLight.direction );
        float lit = sunward > turned ? sunShadow() : 0.;
        directLight.color *= lit;
        #ifndef CAR_LIGHT
          sunOpen = mix( 1., lit, smoothstep( .0, .25, sunward ) );
        #endif
      }
    #elif NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 1
      directLight.color = vec3( 0. );
    #else
      ${original}
    #endif`);
}

// Place a shadow camera so its texels stay fixed on the ground as the view
// moves. Only the centre moves, in whole texels of the light's own plane.
const up = new T.Vector3(0,1,0), across = new T.Vector3(), rise = new T.Vector3(), point = new T.Vector3();
function fit(light, sunward, center, half, back) {
  if (!Number.isFinite(sunward.lengthSq()) || sunward.x**2+sunward.z**2 < 1e-10 ||
      !Number.isFinite(center.lengthSq()) || !Number.isFinite(half+back) ||
      !(half > 0 && back > 0 && light.shadow.mapSize.x > 0)) return;
  across.crossVectors(up, sunward).normalize();
  rise.crossVectors(sunward, across);
  const texel = 2*half/light.shadow.mapSize.x;
  const u = center.dot(across), v = center.dot(rise);
  point.copy(center)
    .addScaledVector(across, Math.round(u/texel)*texel - u)
    .addScaledVector(rise, Math.round(v/texel)*texel - v);
  light.target.position.copy(point);
  light.position.copy(point).addScaledVector(sunward, back);
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
}

// `start` names the state the game opens in (see `order`).
export function daylight(renderer, scene, road, sun, updateSea, start = 'dusk') {
  const atmosphere = updateSea.atmosphere;
  install(atmosphere.glsl);
  const sunward = atmosphere.uniforms.solar.value;
  // Where the direct light comes from: the sky's sun or moon, or at blue
  // hour the bright band over the set sun (presets' `light`).
  const lightward = new T.Vector3().copy(sunward);
  patchSea(scene, atmosphere);
  const fill = new T.HemisphereLight();
  scene.add(fill);

  // Mean albedo of the terrain, for light bounced up off sunlit ground.
  const albedo = new T.Color(0,0,0);
  let samples = 0;
  road.traverse(o => {
    const color = o.isMesh && o.name === 'Mainland' && o.geometry.attributes.color;
    if (!color) return;
    for (let i = 0; i < color.count; i += 7, samples++)
      albedo.r += color.getX(i), albedo.g += color.getY(i), albedo.b += color.getZ(i);
  });
  if (samples) albedo.multiplyScalar(1/samples); else albedo.setRGB(.42,.37,.29);

  // The far cascade: a coarse map 30 to 200 m ahead. It adds no light.
  const far = new T.DirectionalLight(0xffffff, 0);
  far.castShadow = true;
  far.shadow.mapSize.copy(sun.shadow.mapSize);
  const reach = {half: 105, ahead: 92, back: 1400};
  Object.assign(far.shadow.camera, {left:-reach.half, right:reach.half, top:reach.half, bottom:-reach.half, near:1, far:2*reach.back});
  far.shadow.camera.updateProjectionMatrix();
  far.shadow.bias = -.00004;
  far.shadow.normalBias = .32;
  far.shadow.autoUpdate = false;
  scene.add(far, far.target);
  const cascade = {
    // Refresh the far map every `period` ms (half a frame early is in time), and at once
    // after a jump. Without a period (software drawing) every Nth main frame.
    period: 0, now: 0, at: -Infinity, every: 2, frame: 0, last: new T.Vector3(Infinity,0,0), dirty: true,
    // `hold` (play.js): not in this frame, another redraw has it (frame-turns.js).
    // `waited`: in periods, at the next update.
    hold: false,
    get waited() { return this.dirty ? Infinity : this.period ? (this.now - this.at + 4)/this.period : (this.frame + 1)/this.every; },
    near: {half: sun.shadow.camera.right, ahead: 10, back: (sun.shadow.camera.far + sun.shadow.camera.near)/2},
    far, reach,
    // Extra cost of the far map per refresh, for the performance lane.
    get cost() {
      const n = far.shadow.mapSize.x;
      return {passes: 1, texels: n*n, bytes: n*n*8, every: this.every};
    }
  };

  const islands = new Set();
  road.traverse(o => {
    if (o.isMesh && o.material.name.startsWith('Hazy')) {
      const m = o.material;
      m.fog = true;
      // These ridges stand in for islands several times farther away.
      m.onBeforeCompile = shader => { shader.fragmentShader = '#define AIR_RANGE 1.5\n' + shader.fragmentShader; };
      m.customProgramCacheKey = () => 'hazy-1.5';
      islands.add(m);
    }
  });

  const lamps = nightLights(road, scene);
  const decor = nightDecor(scene, road, lamps);

  const state = {name: '', day: false, daylight: 0, preset: null};
  const sunColor = new T.Color(), ground = new T.Color();
  // Weather lane: the cloud over this time of day (Tools/weather.js).
  let sky = null;
  function apply(clear) {
    const light = weatherLight(clear, sky);
    sun.color.setHex(light.direct);
    sun.intensity = light.power;
    updateSea.setLighting(light.direction, light.daylight >= .5, light.haze);
    atmosphere.uniforms.daylight.value = light.daylight;
    lightward.fromArray(light.light ?? light.direction).normalize();
    setTwilight(light);
    decor.set(light);
    // Sunlit ground irradiance, then what the terrain's albedo returns of it
    // and of the sky to faces that look down or across.
    const height = Math.max(0, lightward.y);
    sunColor.setHex(light.direct).multiplyScalar(light.power*height);
    const [r,g,b] = light.sky;
    ground.setRGB((sunColor.r*light.bounce + r)*albedo.r, (sunColor.g*light.bounce + g)*albedo.g,
      (sunColor.b*light.bounce + b)*albedo.b);
    fill.color.setRGB(r,g,b);
    fill.groundColor.copy(ground);
    fill.intensity = 1;
    scene.environmentIntensity = light.environment;
    scene.fog = new T.FogExp2(light.fog, light.density);
    for (const m of islands) m.color.setHex(light.islands);
    renderer.toneMappingExposure = light.exposure;
    air[0].set(sunward.x, sunward.y, sunward.z, light.daylight);
    air[1].copy(atmosphere.uniforms.haze.value).setW(light.envDiffuse);
    air[1].x = light.haze;
    air[2].set(light.density, light.matte, (1 - (light.open ?? 1))*(1 - .7*(sky?.cover ?? 0)), 0);
    air[3].set(...light.tint, light.chroma);
    lamps.set(light);
    Object.assign(state, {name: light.name, day: light.name === 'day', daylight: light.daylight, preset: light});
    scene.userData.daylight = light.name;
    cascade.dirty = true;
    // Request a single new cube capture before the next main view.
    scene.environment = null;
  }
  let index = Math.max(0, order.indexOf(start));
  apply(presets[order[index]]);

  // Advance to the next time of day and return the new state.
  const next = name => {
    index = name ? order.indexOf(name) : (index + 1) % order.length;
    apply(presets[order[index]]);
    return state;
  };
  // Weather lane: re-apply the current time of day under new weather.
  next.weather = w => { sky = w; apply(presets[order[index]]); return state; };
  next.state = state;
  next.order = order;
  next.cascade = cascade;
  next.lamps = lamps;
  next.decor = decor;
  next.presets = presets;
  next.contact = contactShade(road);
  // Mark the player's car, cabin and driver for the soft shade above. Called
  // once, before their programs are made.
  next.dress = car => car.traverse(o => {
    for (const m of o.isMesh ? [o.material].flat() : [])
      if (m.isMeshStandardMaterial) m.defines = {...m.defines, CAR_LIGHT: ''};
  });
  next.missed = nightMissed;
  // Review tools and tests reach the cycle through the scene.
  scene.userData.lightCycle = next;

  // The sky probe. A full capture when scene.environment is cleared (a new
  // state or a jump), otherwise one face per frame once the car has moved
  // `every` metres from the last capture, published when the sixth face is
  // drawn. 0 turns the rolling refresh off.
  // Faces are drawn into a cube of their own and dissolved into the one the
  // materials use over `fade` ms, so paint and ambient light never jump.
  const probe = {every: 120, face: -1, at: new T.Vector3(Infinity,0,0), captures: 0, fade: 550, step: 45,
    // As the far shadow's: a side of the probe, or a step of its fade.
    hold: false,
    waited(position) {
      if (!scene.environment) return Infinity;
      if (fadeFrom >= 0 || this.face >= 0) return (performance.now() - lastStep)/(2*this.step);
      return this.every && this.at.distanceTo(position) >= this.every ? 1 : 0;
    }};
  next.probe = probe;
  let fresh = null, mixer = null, fadeFrom = -1, mixed = 0, lastStep = 0;
  // Mix share `alpha` of the fresh cube into the shown one, every texel onto
  // itself. A capture under a crown or beside a wall keeps some of the open
  // sky the car is about to drive back into, or the paint would go dead.
  function mixing(target) {
    if (!mixer) {
      const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
        name: 'Sky probe mix', transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: {fresh: {value: null}, alpha: {value: 1}, side: {value: 0}, air: {value: air}, night: {value: night}},
        vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = vec4( position.xy, 0., 1. ); }',
        fragmentShader: `
          uniform samplerCube fresh; uniform float alpha; uniform int side; varying vec2 at;
          uniform vec4 air[4];
          ${nightGlsl}
          ${sharedAir(twilightAtmosphere(atmosphere.glsl))}
          void main() {
            // OpenGL's own face axes.
            vec3 d = side == 0 ? vec3( 1., -at.y, -at.x ) : side == 1 ? vec3( -1., -at.y, at.x )
              : side == 2 ? vec3( at.x, 1., at.y ) : side == 3 ? vec3( at.x, -1., -at.y )
              : side == 4 ? vec3( at.x, -at.y, 1. ) : vec3( -at.x, -at.y, -1. );
            vec3 color = textureLod( fresh, d, 0. ).rgb;
            vec3 w = normalize( d );
            if ( w.y > 0. ) {
              float r = length( w - air[0].xyz );
              vec3 open = air_gradient( w.y, exp( -1.6*r*r ) ) + min( air_glow( r ), vec3( .4 ) );
              vec3 weight = vec3( .2126, .7152, .0722 );
              float dim = 1. - smoothstep( .35, .8, dot( color, weight )/max( dot( open, weight ), 1e-5 ) );
              color = mix( color, open, .42*dim*smoothstep( .05, .5, w.y ) );
            }
            gl_FragColor = vec4( color, alpha );
          }`
      }));
      quad.frustumCulled = false;
      mixer = {quad, scene: new T.Scene().add(quad), camera: new T.Camera()};
      mixer.scene.matrixWorldAutoUpdate = false;
      // Built when the probe is first looked at, long before the first fade while driving needs it.
      const current = renderer.getRenderTarget();
      renderer.setRenderTarget(target, 0);
      renderer.compile(mixer.scene, mixer.camera);
      renderer.setRenderTarget(current);
    }
  }
  function dissolve(cube, target, alpha) {
    mixing(target);
    const u = mixer.quad.material.uniforms, current = renderer.getRenderTarget(), mips = target.texture.generateMipmaps;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    u.fresh.value = fresh.texture;
    u.alpha.value = alpha;
    for (let i = 0; i < 6; i++) {
      u.side.value = i;
      target.texture.generateMipmaps = mips && i === 5;
      renderer.setRenderTarget(target, i);
      renderer.render(mixer.scene, mixer.camera);
    }
    renderer.setRenderTarget(current);
    renderer.autoClear = clear;
    target.texture.generateMipmaps = mips;
    target.texture.needsPMREMUpdate = true;
  }
  function freshCube(target) {
    if (!fresh) fresh = new T.WebGLCubeRenderTarget(target.width, {type: target.texture.type, generateMipmaps: false, minFilter: T.LinearFilter});
    else if (fresh.width !== target.width) fresh.setSize(target.width, target.width);
    return fresh;
  }
  next.capture = (cube, position, car, face = null) => {
    if (!Number.isFinite(position.lengthSq())) return false;
    const target = cube.renderTarget;
    freshCube(target);
    mixing(target);
    if (fadeFrom >= 0 && (face !== null || !scene.environment)) fadeFrom = -1;
    // A paused preset change uses the rolling path with no environment
    // bound, so each face matches a full capture without a six-draw task.
    if (face === 0) {
      probe.at.copy(position);
      cube.position.copy(position).y += 3;
      cube.updateMatrixWorld();
      probe.face = 0;
    }
    if (!scene.environment && face === null) {
      car.visible = false;
      cube.position.copy(position).y += 3;
      cube.renderTarget = fresh;
      scene.environment = bareSky(renderer, target.width);
      cube.update(renderer, scene);
      cube.renderTarget = target;
      car.visible = true;
      dissolve(cube, target, 1);
      scene.environment = target.texture;
      probe.at.copy(position);
      probe.face = -1;
      probe.captures++;
      return true;
    }
    if (probe.hold && face === null) return false;
    if (fadeFrom >= 0) {
      const now = performance.now();
      if (now - lastStep < probe.step) return false;
      lastStep = now;
      const share = Math.min(1, (now - fadeFrom)/probe.fade), eased = share*share*(3 - 2*share);
      dissolve(cube, target, share < 1 ? (eased - mixed)/(1 - mixed) : 1);
      mixed = eased;
      if (share >= 1) { fadeFrom = -1; probe.captures++; }
      return false;
    }
    if (probe.face < 0) {
      if (!probe.every || probe.at.distanceTo(position) < probe.every) return false;
      probe.at.copy(position);
      cube.position.copy(position).y += 3;
      cube.updateMatrixWorld();
      probe.face = 0;
    }
    lastStep = performance.now();
    const current = renderer.getRenderTarget();
    car.visible = false;
    renderer.setRenderTarget(fresh, probe.face);
    const unlit = !scene.environment;
    if (unlit) scene.environment = bareSky(renderer, target.width);
    renderer.render(scene, cube.children[probe.face]);
    if (unlit) scene.environment = null;
    renderer.setRenderTarget(current);
    car.visible = true;
    if (probe.face++ === 5) {
      probe.face = -1;
      if (face !== null) {
        dissolve(cube, target, 1);
        scene.environment = target.texture;
        probe.captures++;
      } else { fadeFrom = lastStep = performance.now(); mixed = 0; }
    }
    return false;
  };

  // Fit both cascades to the camera before the main render, and place the
  // car's lamps and the nearest street lamps (car and braking are optional).
  const ahead = new T.Vector3(), center = new T.Vector3();
  next.update = (camera, car, braking) => {
    if (!Number.isFinite(camera.position.lengthSq()) || (car && !Number.isFinite(car.position.lengthSq()))) return;
    lamps.update(camera, car, braking);
    camera.getWorldDirection(ahead);
    ahead.y = 0;
    if (!(ahead.lengthSq() >= 1e-6)) ahead.set(1,0,0);
    ahead.normalize();
    // Keep the car well inside the near map and spend the rest ahead of it.
    center.copy(sun.target.position).addScaledVector(ahead, cascade.near.ahead);
    sun.shadow.radius = cascade.near.half;
    fit(sun, lightward, center, cascade.near.half, cascade.near.back);
    center.copy(camera.position).addScaledVector(ahead, reach.ahead);
    center.y = sun.target.position.y;
    const moved = center.distanceTo(cascade.last) > reach.half*.25;
    if (cascade.dirty || moved || cascade.waited >= 1 && !cascade.hold) {
      fit(far, lightward, center, reach.half, reach.back);
      far.shadow.needsUpdate = true;
      cascade.last.copy(center);
      cascade.frame = 0; cascade.at = cascade.now;
      cascade.dirty = false;
    } else cascade.frame++;
  };
  return next;
}
