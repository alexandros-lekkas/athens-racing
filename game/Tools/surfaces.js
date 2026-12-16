import {finishSurfaces} from './course-surface.js';
// Weather lane: worn asphalt and gravel under a water film (Tools/weather-look.js).
import {wetSurface} from './weather-look.js';
const wetWorn=()=>wetSurface(.6,.34),wetGravel=()=>wetSurface(.7,.6);
// The shared 256² red channel spans ~0.50–1.00. Sample in world metres
// so adjacent strips meet without UV seams and mipmaps tame distant grit.
const detail = `
  vec2 ground = surfacePosition;
  vec2 rotated = mat2(.8,.6,-.6,.8) * ground;
  float weather = groundNoise(rotated * .00125);
  float wear = groundNoise(ground * .0053);
  float fleck = groundNoise(rotated * .028);
  float stone = groundNoise(ground * .16);
  float grit = groundNoise(rotated * .48);
  float repair = smoothstep(.29,.52,weather + .42*wear + .16*fleck);
  float dust = smoothstep(.18,.74,-wear + .38*fleck);
  // Dark patches in old binder, paler calcareous fines on compacted gravel.
  float grainScale = mix(.12,.23,aggregate);
  float value = 1. + .09*weather + .09*wear + .10*fleck + grainScale*stone + .24*grit;
  value *= 1. - mix(.19,.09,aggregate)*repair;
  diffuseColor.rgb *= value * (1. + dust*mix(vec3(.13,.10,.06),vec3(.15,.17,.20),aggregate));
`;

// Loose slabs share the same mineral palette on both sides of the road.
// Keep the existing vertex contact shade and multiply it by the weathering.
const limestone = new Set(['Attica_BeddedLimestone','Attica_Marl','Attica_Calcite','Attica_Dolomite']);
const rockDetail = `
  // Rotate the horizontal axes. Two crossing sections keep the grain
  // continuous around corners without projecting a top view down the cut.
  vec2 strike = mat2(.8,.6,-.6,.8) * rockPosition.xz;
  vec2 face = vec2(strike.x,rockPosition.y);
  vec2 crossFace = vec2(strike.y,rockPosition.y);
  float stain = rockNoise(face*.0019) + .55*rockNoise(crossFace*.0043);
  float fracture = rockNoise(crossFace*.024) + .72*rockNoise(face*.037);
  float pores = rockNoise(face*.125) + rockNoise(crossFace*.19);
  // Shallow dip with irregular breaks. Vary bed thickness and exposure
  // independently so individual seams fade into the surrounding rock.
  float level = rockPosition.y + dot(strike,vec2(.036,-.058)) + .115*stain + .025*fracture;
  float bed = rockNoise(vec2(strike.x*.0017,level*.016));
  float seam = smoothstep(.34,.76,-bed + .19*fracture);
  float oxide = smoothstep(.06,.76,stain + .18*fracture);
  diffuseColor.rgb *= max(.33,1. + .16*bed + .18*fracture + .21*pores - .24*seam)
                    * mix(vec3(1.01,1.02,1.04),vec3(.88,.78,.69),oxide);
`;

function weatherStone(shader,grain) {
  shader.uniforms.grain={value:grain};
  shader.vertexShader='varying vec3 rockPosition;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nrockPosition=(modelMatrix*vec4(position,1.)).xyz;');
  shader.fragmentShader=`
    uniform sampler2D grain;
    varying vec3 rockPosition;
    float rockNoise(vec2 uv){return texture2D(grain,uv).r*4.-3.;}
  `+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+rockDetail);
}

export function surfaces(road,grain) {
  road.traverse(o=>{
    if(!o.isMesh)return;
    const m=o.material;
    if(limestone.has(m.name)){
      m.roughness=.92;
      m.onBeforeCompile=s=>weatherStone(s,grain);
      return;
    }
    const gravel=m.name==='Compacted aggregate';
    if(!gravel && m.name!=='Worn asphalt')return;
    // Restore Art/scene.py roughness lost in the GLB export (both arrived at .4).
    m.roughness=gravel ? .93 : .87;
    m.onBeforeCompile=s=>{
      s.uniforms.grain={value:grain};
      s.uniforms.aggregate={value:gravel?1:0};
      s.vertexShader='varying vec2 surfacePosition;\n'+s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nsurfacePosition=(modelMatrix*vec4(position,1.)).xz;');
      s.fragmentShader=(gravel?wetGravel:wetWorn)().own+`
        uniform sampler2D grain;
        uniform float aggregate;
        varying vec2 surfacePosition;
        float groundNoise(vec2 uv){return texture2D(grain,uv).r*4.-3.;}
      `+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+detail+(gravel?wetGravel:wetWorn)().colour)
        .replace('#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+.045*dust-.08*repair,0.,1.);\n'+(gravel?wetGravel:wetWorn)().rough);
    };
  });
  // Procedural course: terrain, asphalt, paint, kerbs and retaining walls.
  finishSurfaces(road);
}
