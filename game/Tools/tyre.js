import * as T from 'three';

// RG = slopes along and across the tyre, B = linear albedo, A = roughness.
// Average each scanline once for the motion-blurred rubber. Interpolating
// those means between rings retains the channel shadows at any speed.
export function tyreAtlas(data){
 const width=1024,height=512;
 if(data.length!==width*height*4)throw new Error('Wrong tyre atlas size');
 const texture=new T.DataTexture(data,width,height);
 texture.name='Summer tyre';
 texture.wrapS=T.RepeatWrapping;
 texture.magFilter=T.LinearFilter;
 texture.minFilter=T.LinearMipmapLinearFilter;
 texture.generateMipmaps=texture.needsUpdate=true;
 const mean=new Float32Array(height*2);
 for(let y=0;y<height;y++){
  let b=0,a=0;
  for(let i=y*width*4,end=i+width*4;i<end;i+=4){b+=data[i+2];a+=data[i+3];}
  mean[y*2]=b/(255*width);mean[y*2+1]=a/(255*width);
 }
 return {texture,paint(color,i,v){
  const row=2*Math.min(height-1,Math.floor(v*height));
  color.setXYZ(i,mean[row],mean[row+1],0);
 }};
}

// Use the rigid wheel's local tangent, including on the flipped right pair.
// Negative coat tags the front and rear rubber in the existing finish data.
export function tyreShader(shader,texture,blur){
 shader.uniforms.tyreMap={value:texture};
 shader.uniforms.tyreBlur={value:blur};
 shader.vertexShader='out vec2 treadUV; out vec3 rollTangent;\n'+shader.vertexShader
  .replace('#include <begin_vertex>',`#include <begin_vertex>
   treadUV=uv;
   rollTangent=normalMatrix*vec3(-position.y,position.x,0.);`);
 shader.fragmentShader=`
  uniform sampler2D tyreMap;
  uniform vec2 tyreBlur;
  in vec2 treadUV;
  in vec3 rollTangent;
 `+shader.fragmentShader
 .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
  // Road and sky bounce on dusty rubber, especially in the shaded arch.
  if(wheelFinish.z<0.)reflectedLight.indirectDiffuse*=1.65;`)
 .replace('roughnessFactor=wheelFinish.x;',`
  roughnessFactor=wheelFinish.x;
  if(wheelFinish.z<0.){
   float blur=wheelFinish.z < -1.5 ? tyreBlur.y : tyreBlur.x;
   // Short-pitch cuts alias much earlier than the large sidewall letters.
   blur=mix(smoothstep(0.,.33,blur),blur,smoothstep(.30,.36,abs(treadUV.y-.5)));
   vec4 tread=texture2D(tyreMap,treadUV);
   vec2 rubber=mix(tread.ba,diffuseColor.rg,blur);
   diffuseColor.rgb=rubber.x*vec3(.064,.062,.060);
   roughnessFactor=rubber.y;
   vec3 along=normalize(rollTangent);
   vec2 slope=(tread.rg*255.-128.)/120.;
   normal=normalize(normal+(1.-blur)*(slope.x*along+slope.y*cross(along,normal)));
  }`);
}
