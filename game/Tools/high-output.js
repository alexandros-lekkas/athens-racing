import {ShaderChunk} from 'three';
import {night, SKY, glsl} from './night-light.js';

// Use the last spare vector of the shared sky block. Zero also bypasses
// the effect on shaders without the block. Three skips tone mapping for
// the instruments, linear reflection targets and shadow maps.
const slot = SKY + 7;
// Custom materials that previously had no night block need only the ACES
// output scale. Keep the rod-response slot zero even at dusk and night.
// Three uploads a packed vec4 array directly, without flattening per draw.
export const outputOnly = new Float32Array(night.length * 4);

const anchor = 'color = ACESOutputMat * color;';
const finish = `
  vec2 scale = night[ ${slot} ].xy;
  if ( scale.x > 0. ) {
    // Linear display RGB. Give midtones a small lift and a little
    // more chroma, tapering both to zero at the first channel limit.
    float y = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
    float peak = max( color.r, max( color.g, color.b ) );
    color += saturate( 2.0 - 2.0 * peak ) * ( 0.055 * ( color - y ) + 0.03 * color );


    // Bend each channel above 0.68, retaining colour in bright rock and sky.
    vec3 over = max( color - 0.68, 0.0 );
    color -= 0.48 * over * over;

    // Bias falloff toward the bright periphery, sparing shaded asphalt.
    vec2 p = gl_FragCoord.xy * scale - 1.0;
    float radius2 = dot( p, p );
    color *= 1.0 - 0.025 * radius2 * radius2 * smoothstep( 0.18, 0.62, y );
  }
`;

export function highOutput(renderer, quality) {
  const source = ShaderChunk.tonemapping_pars_fragment;
  if (!source.includes(anchor)) throw Error('Three ACES output changed');
  if (!source.includes(finish))
    ShaderChunk.tonemapping_pars_fragment = glsl + source.replace(anchor, anchor + finish);

  function update() {
    const {width, height} = renderer.domElement;
    if (quality.tier === 'high' && width && height) night[slot].set(2 / width, 2 / height, 0, 0);
    else night[slot].set(0, 0, 0, 0);
    night[slot].toArray(outputOnly, slot * 4);
  }
  quality.onChange(update); // High and Ultra can have identical buffer sizes.
  return update;
}
