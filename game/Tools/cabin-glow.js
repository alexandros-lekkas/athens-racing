import * as T from 'three';
import {SKY} from './night-light.js';

// What the lit screens and the ambient line do to the trim around them at
// dusk and night (owner's photos 4508 and 4512): a faint warm return on the
// rim, spokes and dash from the driver's side, screen light on the surfaces
// they face, and a soft violet wash under the ambient line. Worked out per
// pixel in the car's frame from the shared night block (Tools/night-light.js),
// so it adds no light, pass or texture and is skipped by day.
//  x: warm return   y: screens   z: violet wash
export const GLOW = new T.Vector3(.06, .08, .36);
const TRIM = /^Z4_(Nappa|DashPad|Graphite|SwitchPanel|CabinAluminium|Brushed|WheelSatin|Turned|Stitch|Rotor|KeySatin|Blue|Enamel)$/;
const declare = `
uniform vec3 cabinGlow;
// Distance to a line of light and the direction to its nearest point.
vec4 glowLine( vec3 p, vec3 a, vec3 b ) {
  vec3 d = b - a, to = a + d*clamp( dot( p - a, d )/dot( d, d ), 0., 1. ) - p;
  float r = max( length( to ), 1e-4 );
  return vec4( to/r, r );
}
`;
const shade = `
if ( night[ 0 ].w > 0. && air[ 0 ].w < .5 ) {
  vec3 ahead = night[ 1 ].xyz, over = night[ 2 ].xyz, aside = cross( ahead, over );
  vec3 p = ( vec4( geometryPosition, 0. )*viewMatrix ).xyz + cameraPosition - night[ 3 ].xyz;
  // The car's frame: forward, up, right, in metres from its origin.
  p = vec3( dot( p, ahead ), dot( p, over ), dot( p, aside ) ) + vec3( -2.1, .78, 0. );
  float inside = ( 1. - smoothstep( .70, .76, abs( p.z ) ) )*smoothstep( -1.1, -.8, p.x )*( 1. - smoothstep( .5, .6, p.x ) )*( 1. - smoothstep( 1.02, 1.2, p.y ) );
  if ( inside > 0. ) {
    vec3 n = ( vec4( geometryNormal, 0. )*viewMatrix ).xyz;
    n = vec3( dot( n, ahead ), dot( n, over ), dot( n, aside ) );
    // The driver's shirt and face, lit by the screens, light what faces them.
    vec3 to = vec3( -.72, 1.0, -.36 ) - p;
    float r2 = dot( to, to );
    vec3 light = cabinGlow.x*vec3( 1., .72, .48 )*max( 0., .25 + .75*dot( n, to )*inversesqrt( r2 ) )*.16/( r2 + .16 );
    // The two screens light the trim in front of them.
    to = vec3( -.13, .87, -.36 ) - p; r2 = dot( to, to );
    light += cabinGlow.y*vec3( .80, .88, 1. )*max( 0., dot( n, to )*inversesqrt( r2 ) )*smoothstep( 0., .1, to.x )*.012/( r2 + .012 );
    to = vec3( -.13, .87, .02 ) - p; r2 = dot( to, to );
    light += cabinGlow.y*vec3( .62, .80, 1. )*max( 0., .1 + .9*dot( n, to )*inversesqrt( r2 ) )*.02/( r2 + .02 );
    // The line under the centre screen, turning up beside the cluster.
    vec4 l = glowLine( p, vec3( -.135, .80, -.16 ), vec3( -.135, .80, .20 ) );
    vec4 m = glowLine( p, vec3( -.145, .82, -.145 ), vec3( -.14, .90, -.12 ) );
    vec4 o = glowLine( p, vec3( -.145, .82, -.575 ), vec3( -.14, .90, -.60 ) );
    float wash = max( 0., .3 + .7*dot( n, l.xyz ) )*.0016/( l.w*l.w + .0016 )
      + max( 0., .1 + .9*dot( n, m.xyz ) )*.0012/( m.w*m.w + .0012 )
      + max( 0., .1 + .9*dot( n, o.xyz ) )*.0012/( o.w*o.w + .0012 );
    light += cabinGlow.z*vec3( .30, .11, 1. )*wash;
    light *= inside;
    // The body keeps most of the night sky out, more so lower down (4512).
    // More of it stays at dusk, or the rim would sink into the dash.
    float late = smoothstep( .1, .8, night[ ${SKY} ].y );
    float open = mix( 1., mix( mix( .42, .16, late ), mix( .75, .42, late ), smoothstep( .80, 1., p.y ) ), inside );
    // What does come in reads as neutral black, not as violet leather.
    #define CABIN_SKY( c ) c = open*mix( c, dot( c, vec3( .2126, .7152, .0722 ) )*vec3( 1.12, .98, .84 ), .9*inside )
    #ifdef RE_IndirectDiffuse
      CABIN_SKY( irradiance ); CABIN_SKY( iblIrradiance );
    #endif
    #ifdef RE_IndirectSpecular
      CABIN_SKY( radiance );
      #ifdef USE_CLEARCOAT
        CABIN_SKY( clearcoatRadiance );
      #endif
    #endif
    #ifdef STANDARD
      reflectedLight.indirectDiffuse += light*min( material.diffuseColor, vec3( .06 ) );
      reflectedLight.indirectSpecular += light*min( material.specularColor, vec3( .30 ) )*.22*smoothstep( .1, .4, material.roughness );
    #endif
  }
}
#ifdef RE_IndirectDiffuse
// By day black leather and trim read as neutral charcoal (4506, 4495), not as the sky's blue.
else if ( air[ 0 ].w >= .5 ) {
  #define CABIN_DAY( c ) c = mix( c, dot( c, vec3( .2126, .7152, .0722 ) )*vec3( 1.03, 1., .96 ), .75 )
  CABIN_DAY( irradiance ); CABIN_DAY( iblIrradiance );
  #ifdef RE_IndirectSpecular
    CABIN_DAY( radiance );
  #endif
}
#endif
`;
export function cabinGlow(shell) {
  const uniform = {value: GLOW}, done = new Set();
  for (const name of ['Interior', 'Steering', 'Paddle_L', 'Paddle_R'])
    shell.getObjectByName(name)?.traverse(o => {
      const m = o.material;
      if (!m || done.has(m) || !m.isMeshStandardMaterial || !TRIM.test(m.name)) return;
      done.add(m);
      const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.cabinGlow = uniform;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>' + declare)
          .replace('#include <lights_fragment_end>', shade + '#include <lights_fragment_end>');
      };
      m.customProgramCacheKey = () => key + '|cabin glow';
      m.needsUpdate = true;
    });
}
