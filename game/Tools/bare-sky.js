// A black environment for the full captures of the sky probe. A capture must not see the probe it is
// making, so it was drawn with no environment, and that is a second program for every material: some
// 50 of them, half built after GO. Black light from an environment of the probe's size gives the same
// picture with the programs the mirrors and the rolling refresh use anyway.
// three (r170) keys a program on the height of the prefiltered map only: one black pixel that says it is as high.
import * as T from 'three';
const kept=new WeakMap();
export function bareSky(renderer,size){
 let bySize=kept.get(renderer);if(!bySize)kept.set(renderer,bySize=new Map());
 let sky=bySize.get(size);
 if(!sky){
  // PMREMGenerator's own size for a cube with sides of `size`.
  const side=2**Math.floor(Math.log2(size));
  sky=new T.DataTexture(new Uint8Array([0,0,0,255]),1,1);
  sky.name='Bare sky';sky.mapping=T.CubeUVReflectionMapping;sky.bare=true;sky.needsUpdate=true;
  renderer.initTexture(sky);
  sky.image={width:3*Math.max(side,112),height:4*side};
  bySize.set(size,sky);
 }
 return sky;
}
// No light from the surroundings in this picture: nothing bound, or the black one.
export const bare=scene=>!scene.environment||scene.environment.bare===true;
