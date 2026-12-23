// Weather look (lane 5): the cloud deck, grey air, lightning, the wet road
// and its reflections. Everything here reads the two weather vectors of the
// shared `night` block (Tools/night-light.js, written by Tools/weather.js):
//
//  night[WEATHER]     cover, wet, rain, sea
//  night[WEATHER + 1] reflections (0 on Potato), puddles, flash, cloud
//
// Each piece is a GLSL string hooked into an existing shader by a small,
// marked edit: the air and the sky in Tools/night.js, lightning on every lit
// material in Tools/daylight.js, the road, paint, kerbs and worn asphalt in
// Tools/course-surface.js and Tools/surfaces.js, the sea in Tools/aegean.js.
// Every branch tests a uniform that is exactly 0 in Clear, so Clear draws
// what it drew before, and no tier or weather change recompiles a program.
import * as T from 'three';
import {night, WEATHER, POINTS, COLOURS, SKY} from './night-light.js';

// night-light.js reaches this module through course-street.js and
// course-surface.js, so the block's slots are read when a shader is built,
// never while the modules load: every piece below is a function.
let W = 0, W1 = 0;
const slots = () => { W = WEATHER; W1 = WEATHER + 1; };
const lum = 'vec3( .2126, .7152, .0722 )';

// ---------------------------------------------------------------- the air
// Inside Tools/night.js `model`, after the twilight wrap: under cover the
// sky's horizon and gradient turn to the grey of the cloud deck's base and
// the sun's glow is put out. The land's aerial perspective, the sea's
// reflection of the sky and the sky dome all call these, so they grey
// together. `wxDeck(h)` is the deck's base colour at sine elevation h:
// the hour's sky about mid height, drained of most of its hue, times the
// preset's `cloud` (its brightness relative to the sky it hides). Under a
// deck at night the towns light its base a dull orange.
export const air = () => { slots(); return `
vec3 wxDeck( float h ) {
  float dark = night[ ${SKY} ].x;
  // The clear sky halfway up, from the leaf functions only: GLSL has no
  // recursion, and the lit gradient calls the wrapped horizon.
  vec3 mid = mix( vec3( .215, .293, .505 ), vec3( .19, .44, .85 ), daylight );
  vec3 ref = mix( .5*( horizonLit( .45 ) + mid ), twilight( .3, .45 ), dark );
  float l = dot( ref, ${lum} );
  vec3 grey = mix( vec3( l ), ref, .16 )*vec3( .97, 1., 1.035 );
  vec3 deck = grey*night[ ${W1} ].w*( .8 + .3*smoothstep( 0., .55, h ) );
  // Skyglow of the coast's towns on the cloud base, strongest low down.
  deck += night[ ${SKY} ].y*night[ ${W1} ].w*vec3( .021, .0135, .0084 )*( .45 + .55*( 1. - smoothstep( 0., .5, h ) ) );
  return deck;
}
vec3 wxSky( vec3 clear, float h ) {
  if ( night[ ${W} ].x <= 0. ) return clear;
  return mix( clear, wxDeck( h ), night[ ${W} ].x );
}
vec3 wxGlow( vec3 clear ) {
  if ( night[ ${W} ].x <= 0. ) return clear;
  return clear*( 1. - .96*night[ ${W} ].x );
}
`; };

// ---------------------------------------------------------------- the sky
// The final sky shade (Tools/night.js `stars`) passes through `wxCloud`:
// under cover a textured deck about a kilometre up replaces the clear sky,
// its sun disc, glow, moon and stars. Thick parts of the deck have darker
// bases, thin parts let a little more light through, and a storm deck is
// darker and drifts faster. Lightning lights the deck from inside, around
// the strike's direction (`strike`, set by weatherLook() below), most where
// the cloud is thickest.
export const deck = () => { slots(); return `
uniform vec3 strike;
float wxNoise( vec2 uv ) {
  // The broad lumps are read smoothly, so they show no grid of creases.
  vec2 cell = uv*256., at = fract( cell );
  return .56*texture2D( wind, ( floor( cell ) + at*at*( 3. - 2.*at ) + .5 )/256. ).x
       + .28*texture2D( wind, mat2( .8, .6, -.6, .8 )*uv*2.03 + .37 ).y
       + .16*texture2D( wind, mat2( .6, -.8, .8, .6 )*uv*4.1 + .71 ).x;
}
vec3 wxCloud( vec3 color ) {
  float cover = night[ ${W} ].x;
  if ( cover <= 0. ) return color;
  vec3 d = finiteUnit( ray );
  float h = max( d.y, 0. );
  float storm = clamp( ( .82 - night[ ${W1} ].w )/.4, 0., 1. );
  // A curved layer above the car: lumps flatten toward the horizon but are
  // never drawn out into streaks.
  vec2 uv = d.xz/( h + .24 )*.0185 + seconds*vec2( .0016, .0006 )*( 1. + 2.5*storm );
  float n = wxNoise( uv );
  float n2 = wxNoise( uv*.37 + .51 );
  float body = smoothstep( .3, .74, .6*n + .4*n2 );
  vec3 base = gradient( h, .5 );
  vec3 cloud = base*mix( 1.18, mix( .66, .5, storm ), body );
  // Light through thin cloud where the sun is behind it, by day.
  float r = length( d - solar );
  cloud += base*daylight*( .5 - .4*storm )*( 1. - body )*exp( -4.*r );
  // Lightning inside the deck.
  float flash = night[ ${W1} ].z;
  if ( flash > 0. ) {
    float lobe = exp( -9.*( 1. - dot( d, strike ) ) );
    cloud += flash*( 1. - .7*daylight )*vec3( .78, .84, 1. )*( .025 + .55*lobe )*( .25 + body );
  }
  // Down to the horizon the deck meets the grey air over land and sea.
  cloud = mix( horizon( exp( -1.6*r*r ) ) + glow( r ), cloud, smoothstep( .0, .14, h ) );
  return mix( color, cloud, cover );
}
`; };

// ------------------------------------------------------------- lightning
// Prepended to lights_fragment_end (Tools/daylight.js) on every lit
// material: a strike lights the land from the sky above for the length of
// the flicker, faces that look up most. A few lux of blue-white: it reveals
// the coast at night and barely shows by day.
export const flash = () => { slots(); return `
#if defined( RE_Direct )
if ( night[ ${W1} ].z > 0. ) {
  vec3 flashNormal = ( vec4( geometryNormal, 0. )*viewMatrix ).xyz;
  float flashSky = .45 + .55*max( flashNormal.y, 0. );
  reflectedLight.indirectDiffuse += night[ ${W1} ].z*.2*flashSky*vec3( .8, .86, 1. )*BRDF_Lambert( material.diffuseColor );
}
#endif
`; };

// ------------------------------------------------------------ wet ground
// Prepended to lights_fragment_begin (Tools/daylight.js) on every lit
// material: in the rain, faces that look up (ground, sand, leaves, roofs,
// the open cabin) darken as water soaks in, lose a little hue under the grey
// sky and take a soft sheen from it. The road, paint, kerbs and worn
// asphalt define WET_OWN and darken in their own shaders.
export const wetGround = () => { slots(); return `
#if defined( RE_Direct ) && !defined( WET_OWN )
if ( night[ ${W} ].y > 0. ) {
  // Runs before lights_fragment_begin declares its normal: use the view normal.
  float wetUp = ( vec4( normal, 0. )*viewMatrix ).y;
  float soaked = night[ ${W} ].y*smoothstep( .2, .85, wetUp );
  material.diffuseColor = mix( material.diffuseColor, .5*mix( material.diffuseColor, vec3( dot( material.diffuseColor, ${lum} ) ), .2 ), soaked );
  #ifdef STANDARD
    material.roughness = mix( material.roughness, min( material.roughness, .5 ), soaked );
  #endif
}
#endif
`; };

// ------------------------------------------------------------- wet road
// Standing water is drawn exactly where the tyres find it: the puddle zones
// of Tools/wet-grip.js (station, offset, length, half width, depth), in the
// sags of near-straight road, across a wheel track or along the gutter.
// Up to ZONES of them reach the road shader as two uniform arrays, with the
// same feathered rectangle the grip uses and a ragged edge on top.
export const ZONES = 12;
export const wetUniforms = {
  wetZones: {value: Array.from({length: ZONES}, () => new T.Vector4())},
  wetDepth: {value: new Float32Array(ZONES)},
  wetTime: {value: 0},
};
export function setPuddles(zones = []) {
  const at = wetUniforms.wetZones.value, depth = wetUniforms.wetDepth.value;
  for (let i = 0; i < ZONES; i++) {
    const z = zones[i];
    if (z) at[i].set(z.s, z.u, z.len/2, z.half); else at[i].set(-1e5, 0, 1, 1);
    depth[i] = z ? z.depth : 0;
  }
  return Math.min(ZONES, zones.length);
}
setPuddles();

export const wetHeader = `
#define WET_OWN
#define WET_STREAKS
uniform vec4 wetZones[ ${ZONES} ];
uniform float wetDepth[ ${ZONES} ];
uniform float wetTime;
// Standing water at station s, offset u (as Tools/wet-grip.js
// puddleDepth), its outline broken up by ragged (-1 to 1).
float wetPuddle( float s, float u, float ragged ) {
  float d = 0.;
  for ( int i = 0; i < ${ZONES}; i ++ ) {
    if ( wetDepth[ i ] <= 0. ) continue;
    vec4 z = wetZones[ i ];
    float t = abs( s - z.x )/z.z, q = abs( u - z.y )/z.w;
    if ( t >= 1.3 || q >= 1.6 ) continue;
    t += .22*ragged;
    q += .3*ragged;
    float e = smoothstep( 0., .3, 1. - t )*smoothstep( 0., .3, 1. - q );
    d = max( d, wetDepth[ i ]*e );
  }
  return d;
}
// Rain rings on standing water: one drop per 40 cm cell at a time, each
// ring widening for its own share of a second. Height in metres.
float wetRings( vec2 p, float t ) {
  vec2 cell = floor( p*2.5 );
  float h = 0.;
  for ( int k = 0; k < 2; k ++ ) {
    vec2 c = cell + vec2( float( k )*.5 );
    vec2 q = p*2.5 - c - vec2( float( k )*.5 );
    float seed = sHash( c + 7.1*float( k ) );
    float age = fract( t*( .9 + .5*seed ) + seed*13.7 );
    vec2 at = vec2( sHash( c + 1.3 ), sHash( c + 2.9 ) )*.6 + .2;
    float r = length( q - at )*.4;
    float ring = r - .16*age;
    h += ( 1. - age )*( 1. - age )*exp( -ring*ring/.0004 )*.0012;
  }
  return h;
}
`;

// After the road's own shading (course-surface.js roadFragment, which ends
// with diffuseColor.rgb=rc): water darkens the binder and the chippings
// less, lies thicker in the worn wheel tracks and the gutter, and stands in
// the tyres' puddles: flat, dark and mirror-like, with rain rings.
export const wetRoad = () => { slots(); return `
  float wetRoad = night[ ${W} ].y, wetPool = 0., wetRough = 1.;
  if ( wetRoad > 0. ) {
    // The tyres' puddles, with a ragged edge.
    vec4 pn = texture2D( surfaceNoise, mat2( .8, .6, -.6, .8 )*rq*.09 + .17 );
    float ragged = ( .55*pn.x + .3*pn.y + .15*agg.a )*2. - 1.;
    wetPool = smoothstep( .05, .3, wetPuddle( rS, rU, ragged ) );
    // Elsewhere the worn wheel tracks and the gutter hold a thicker film.
    float rut = wheel*( .3 + .7*worn ), kerbside = 1. - smoothstep( .1, .75 + .3*midR.y, edgeIn );
    float film = max( max( rut, kerbside ), smoothstep( .3, .7, midR.x ) );
    wetPool *= 1. - inG;
    rc *= mix( 1., .42 + .14*chipStone - .06*film, wetRoad );
    rc = mix( rc, rc*.72, wetPool );
    // Derivatives stay outside any per-pixel branch.
    vec2 rings = sGrad( wetRings( rq, wetTime ) );
    roadH = mix( roadH, rings*night[ ${W} ].z*fSmall, wetPool );
    diffuseColor.rgb = rc;
    // A water film fills the texture: gloss with the chippings still
    // breaking it; standing water is a mirror.
    wetRough = mix( mix( .2, .1, film ) + .12*chipStone*( 1. - .6*film ) + .1*sh, .045, wetPool );
  }
`; };
// Replaces the road's roughness clamp (`roughnessFactor=clamp(...,.3,1.)`).
export const wetRoughness = `
  if ( wetRoad > 0. ) roughnessFactor = mix( roughnessFactor, min( roughnessFactor, wetRough ), wetRoad );
`;

// Reflections of lights on the wet road, added before the lights end. The
// pools of Tools/night-light.js only light points within their reach (and
// leave their highlight on the road to this function); the
// mirror image of a distant lamp lies near the viewer, far outside it. Here
// every lamp, shop front and signal in the block and the car's headlamps are a point source seen through the road's GGX lobe with no
// reach limit: on a wet road at a low view that lobe is a streak under each
// source. Potato (reflections 0) skips it all.
export const wetStreaks = () => { slots(); return `
#if defined( RE_Direct )
if ( wetRoad > 0. && night[ ${W1} ].x > 0. && night[ 0 ].w + night[ 1 ].w + night[ 2 ].w > 0. ) {
  vec3 sP = vRoadP;
  vec3 sum = vec3( 0. );
  if ( night[ 2 ].w > 0. ) {
    vec3 toEye = normalize( cameraPosition - sP ), facing = ( vec4( geometryNormal, 0. )*viewMatrix ).xyz;
    // The film's ripples lean mostly along the line of sight as the eye sees
    // them, so a lamp's image is drawn out long and narrow toward the lamp,
    // and the chippings break it up. Standing water keeps it tighter.
    vec2 sight = normalize( toEye.xz + 1e-4 );
    float along = mix( .2, .1, wetPool ), across = mix( .026, .02, wetPool );
    float broken = mix( .3*smoothstep( .25, .7, .6*agg.b + .4*midR.x ) + .08, .3, wetPool )/( 12.57*along*across*max( toEye.y, .15 ) );
    float count = floor( night[ ${W1} ].x*${POINTS}. + .5 );
    for ( int i = 0; i < ${POINTS}; i ++ ) {
      if ( float( i ) >= count ) break;
      vec4 pool = night[ 4 + i ];
      vec4 tint = night[ ${COLOURS} + i ];
      if ( pool.w <= 0. || abs( tint.w ) < 2. ) continue;
      vec3 toLamp = pool.xyz - sP;
      if ( toLamp.y < .2 ) continue;
      float d2 = dot( toLamp, toLamp );
      vec3 l = toLamp*inversesqrt( d2 );
      // Most lamps' mirror images are nowhere near this pixel: leave early.
      vec3 between = normalize( l + toEye );
      if ( dot( between, facing ) < .86 ) continue;
      // Hanging lamps throw most light down, but the head shows from afar.
      float emit = tint.w > 0. ? .3 + .7*smoothstep( .25, .8, l.y ) : .6;
      // A reflection needs its source in view: lamps well above the top
      // of the frame (near the eye, overhead) leave no bright patch on the
      // road with nothing to explain it.
      vec3 lampView = ( viewMatrix*vec4( pool.xyz, 1. ) ).xyz;
      emit *= 1. - smoothstep( .5, 1., lampView.y/max( -lampView.z, .1 ) );
      vec2 tilt = between.xz/between.y - facing.xz/max( facing.y, .5 );
      vec2 lobe = vec2( dot( tilt, sight )/along, ( tilt.x*sight.y - tilt.y*sight.x )/across );
      float mirror = 1. - dot( between, toEye ), mirror2 = mirror*mirror;
      sum += tint.rgb*pool.w*emit/( d2 + 1.5 )*broken*( .02 + .98*mirror2*mirror2*mirror )*exp( -dot( lobe, lobe ) );
    }
  }
  vec3 forward = night[ 1 ].xyz, side = normalize( cross( forward, night[ 2 ].xyz ) );
  // The car's own mirror image, only on the few metres of road behind and
  // beside it. The eye's ray, reflected by the road, is followed in car space
  // (x ahead of the tail lamps, y above the road): where it meets the body
  // the sky's reflection dims, softly, and where it passes a tail lamp it
  // shows a red smear drawn out toward the viewer. The chippings break the
  // smear up; only standing water carries it whole. A plain GGX lobe left
  // two blobs well behind the bumper (look round 2).
  vec3 behind = sP - night[ 3 ].xyz;
  vec2 carAt = vec2( dot( behind, forward ), dot( behind, side ) );
  if ( night[ 0 ].w > 0. && abs( carAt.x + .5 ) < 5. && abs( carAt.y ) < 2.2 ) {
    vec3 above = night[ 2 ].xyz, eyeRay = normalize( sP - cameraPosition );
    // The stones tilt the film: the lean differs from chipping to chipping.
    float gritty = 1. - .85*wetPool;
    vec2 lean = ( vec2( agg.a, midR.x ) - .5 )*gritty;
    vec3 r = vec3( dot( eyeRay, forward ), -dot( eyeRay, above ), dot( eyeRay, side ) + .1*lean.x ) + 1e-4;
    vec3 o = vec3( carAt.x, dot( behind, above ) + .78, carAt.y );
    vec2 a = ( vec2( -.1, -.9 ) - o.xz )/r.xz, b = ( vec2( 4.1, .9 ) - o.xz )/r.xz;
    vec2 enter = min( a, b ), leave = max( a, b );
    float t = max( max( enter.x, enter.y ), 0. );
    float body = smoothstep( 0., 1.6, min( leave.x, leave.y ) - t )*( 1. - smoothstep( .35, 1.25, o.y + r.y*t + .5*lean.y ) );
    #if defined( RE_IndirectSpecular )
      radiance *= 1. - .55*body*wetRoad;
    #endif
    if ( o.x < 0. && r.x > .05 ) {
      float run = -o.x/r.x;
      vec2 miss = vec2( o.y + r.y*run - .78, abs( abs( o.z + r.z*run ) - .68 ) );
      miss /= vec2( ( miss.x < 0. ? .7 : .2 ) + .35*run, .09 + .05*run );
      // Wet stones catch the lamp one by one; the film between them does not.
      float glints = mix( smoothstep( .35, .8, .6*agg.a + .4*midR.y )*( .35 + 1.3*agg.b ), .75, wetPool );
      glints *= smoothstep( -.1, .5, run )*exp( -.55*run );
      float glance = 1. - r.y;
      sum += vec3( 1., .04, .02 )*mix( 2.8, 6., night[ ${SKY} ].x )*night[ 1 ].w/( night[ 1 ].w + .35 )
        *glints*( .02 + .98*glance*glance*glance*glance*glance )*exp( -dot( miss, miss ) );
    }
  }
  if ( night[ 0 ].w > 0. && dot( cameraPosition - night[ 0 ].xyz, forward ) > 0. ) {
    // The headlamps, seen only from in front of the car (other views).
    // They are close to the road: seen through a broader lobe, their
    // reflection is a smear under the lamp, not a sharp dot.
    PhysicalMaterial smear = material;
    smear.roughness = max( material.roughness, .42 );
    for ( int k = 0; k < 2; k ++ ) {
      vec3 toLamp = night[ 0 ].xyz + side*( float( k )*1.3 - .65 ) - sP;
      float d2 = max( dot( toLamp, toLamp ), .04 );
      vec3 l = toLamp*inversesqrt( d2 );
      float emit = pow( max( -dot( l, forward ), 0. ), 6. );
      vec3 lv = ( viewMatrix*vec4( l, 0. ) ).xyz;
      sum += vec3( 1., .93, .82 )*night[ 0 ].w*.01*emit/( d2 + .3 )*saturate( dot( geometryNormal, lv ) )*BRDF_GGX( lv, geometryViewDir, geometryNormal, smear );
    }
  }
  reflectedLight.directSpecular += sum*wetRoad;
}
#endif
`; };

// Paint, kerbs and worn asphalt: a lighter version of the same film. `dark`
// is how much water darkens the surface, `gloss` its wet roughness.
export function wetSurface(dark, gloss) {
  slots();
  return {
    own: '#define WET_OWN\n',
    colour: `if ( night[ ${W} ].y > 0. ) diffuseColor.rgb *= mix( 1., ${dark.toFixed(3)}, night[ ${W} ].y );\n`,
    rough: `if ( night[ ${W} ].y > 0. ) roughnessFactor = mix( roughnessFactor, min( roughnessFactor, ${gloss.toFixed(3)} ), night[ ${W} ].y );\n`,
  };
}

// ---------------------------------------------------------------- per frame
// Created by play.js next to the effects: places each lightning strike in
// the sky, hands the sea its state, runs the rain and the ripple clock.
export function weatherLook({weather, atmosphere, rain, drive, puddleZones}) {
  const uniforms = atmosphere?.uniforms;
  if (uniforms && !uniforms.strike) uniforms.strike = {value: new T.Vector3(0, .2, 1).normalize()};
  // The sea's vertex shader has no night block: share the weather vector
  // itself (Tools/aegean.js seaWeather, read by the boats' CPU surface too).
  if (uniforms?.seaWeather) uniforms.seaWeather.value = night[WEATHER];
  let strike = null, preset;
  function update(dt, camera) {
    // The tyres' puddles for this weather (Tools/wet-grip.js), once a change.
    if (weather?.preset !== preset) {
      preset = weather?.preset;
      // The road shader reads all three uniforms inside its wetRoad > 0
      // branch. Keep the clock advancing but skip dry WebGL uploads.
      for (const uniform of Object.values(wetUniforms)) uniform.needsUpdate = !!preset?.wet;
      setPuddles(drive && puddleZones && preset?.wet ? puddleZones(drive, preset) : []);
    }
    const s = weather?.state?.strike;
    if (s && s !== strike && uniforms?.strike) {
      strike = s;
      // A bearing and a height in the deck from the strike's own seed.
      const a = s.seed*6.2832*7.31, e = .1 + .22*((s.seed*13.7) % 1);
      uniforms.strike.value.set(Math.cos(a), e, Math.sin(a)).normalize();
    }
    wetUniforms.wetTime.value = (wetUniforms.wetTime.value + dt) % 600;
    rain?.update(dt, camera);
  }
  return {update, rain};
}
