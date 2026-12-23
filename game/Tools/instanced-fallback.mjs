// Three r170's ordinary batch fallback updates _gl_DrawID, but its instanced
// fallback neither updates that uniform nor respects the live draw count.
// Reuse the ordinary loop for both when WEBGL_multi_draw is unavailable.
// Adapt the bundled copy only. Fail the pack if Three changes this code.
import {readFileSync} from 'node:fs';

export function adaptRenderer(source){
 if(source.includes("this.groupedBatchFallback"))throw Error("Review Three batch fallback: already patched");
 function once(from,to){
  if(source.split(from).length!==2)throw Error('Review Three batch fallback before packing: '+from);
  source=source.replace(from,to);
 }
 once('this.isWebGLRenderer = true;', 'this.isWebGLRenderer = true; this.groupedBatchFallback = true;');
 once('if ( object._multiDrawInstances !== null ) {',
      "if ( object._multiDrawInstances !== null && extensions.has( 'WEBGL_multi_draw' ) ) {");
 const draw='renderer.render( starts[ i ] / bytesPerElement, counts[ i ] );';
 once(draw,`if ( object._multiDrawInstances !== null ) {
         renderer.renderInstances( starts[ i ] / bytesPerElement, counts[ i ], object._multiDrawInstances[ i ] );
       } else { ${draw} }`);
 // Three r170 flattens every vec4 array on every material change. A
 // PureArrayUniform belongs to one linked program, so its last upload
 // survives program switches. Unmarked arrays retain Three's behaviour
 // and invalidate the previous value (e.g. the mirror's outputOnly).
 const setter='function setValueV4fArray( gl, v ) {';
 once('this.info.render.frame ++;', 'this.info.render.frame ++; sharedPass ++;');
 once(setter,`let sharedPass = 0;
${setter}
 const block = v[0]?.sharedVec4;
 if ( block ) {
  block.refresh( sharedPass );
  if ( this.block === block && this.version === block.version ) return;
  gl.uniform4fv( this.addr, block.values, 0, this.size * 4 );
  this.block = block;
  this.version = block.version;
  return;
 }
 this.block = null;`);
 // WebGLLights populates one directional shadow matrix array per light
 // state. Its matrices stay fixed between the shadow pass and the end of
 // that render. Keep custom matrix arrays on the normal upload path.
 const matrices='function setValueM4Array( gl, v ) {';
 once('directionalShadowMatrix: [],','directionalShadowMatrix: Object.assign([], { sharedShadowMatrices: true }),');
 once(matrices,matrices+`
 if ( v.sharedShadowMatrices ) {
  if ( this.shadowPass === sharedPass && this.shadowSource === v ) return;
  this.shadowPass = sharedPass;
  this.shadowSource = v;
 } else {
  this.shadowSource = null;
 }`);
 rememberPrograms(once);
 return source;
}

// Three r170 works a material's whole shader key out again whenever the same
// material goes from a plain mesh to an instanced or batched one, from the
// screen to a mirror, or from the back to the front of a double-sided
// transparent part: some 25 long strings a frame here, about 1 ms. Keep the
// last answer for each of those cases. Anything else that can change a
// program (the material's version, lights, environment, fog, clipping, morph
// targets) still goes the long way.
function rememberPrograms(once){
 // Both sides of a transparent part, without marking the material changed.
 once(`				material.side = BackSide;
				material.needsUpdate = true;
				_this.renderBufferDirect( camera, scene, geometry, material, object, group );

				material.side = FrontSide;
				material.needsUpdate = true;
				_this.renderBufferDirect( camera, scene, geometry, material, object, group );
`,`				const flipped = properties.get( material );
				material.side = BackSide;
				flipped.flip = true;
				_this.renderBufferDirect( camera, scene, geometry, material, object, group );

				material.side = FrontSide;
				flipped.flip = true;
				_this.renderBufferDirect( camera, scene, geometry, material, object, group );
				flipped.flip = true;
`);
 once(`			let program = materialProperties.currentProgram;

			if ( needsProgramChange === true ) {

				program = getProgram( material, scene, object );

			}
`,`			if ( materialProperties.flip === true ) {

				materialProperties.flip = false;
				needsProgramChange = true;

			}

			let program = materialProperties.currentProgram;

			if ( needsProgramChange === true ) {

				program = rememberedProgram( materialProperties, material, scene, object, lights, envMap, colorSpace, toneMapping, vertexAlphas, vertexTangents, morphTargetsCount );

			}
`);
 once('		function getUniformList( materialProperties ) {',`		const KNOWN = ${JSON.stringify(KNOWN)};
		${rememberedProgram}

		function getUniformList( materialProperties ) {`);
}

function rememberedProgram(p,material,scene,object,lights,envMap,colorSpace,toneMapping,vertexAlphas,vertexTangents,morphs){
 if(morphs||clipping.numPlanes||object.isSkinnedMesh)return getProgram(material,scene,object);
 const target=_currentRenderTarget,shadow=_this.shadowMap;
 const kind=(object.isInstancedMesh?1+(object.instanceColor!==null?1:0)+(object.morphTexture?2:0):0)
  +5*(object.isBatchedMesh?1+(object._colorsTexture!==null?1:0):0)
  +15*(vertexAlphas?1:0)+30*(vertexTangents?1:0)+60*material.side+180*toneMapping
  +1800*(target===null?0:1+target.samples)+180000*(colorSpace===LinearSRGBColorSpace?1:0)+360000*(shadow.enabled?1:0)
  +720000*(object.isPoints?1:0);
 const known=p.known??=new Map(),k=known.get(kind);
 if(k!==undefined&&k.version===material.version&&k.lights===lights.state.version&&k.envMap===envMap&&k.fog===scene.fog&&k.uniforms===p.uniforms&&k.shadowType===shadow.type){
  for(const name of KNOWN)p[name]=k[name];
  return k.currentProgram;
 }
 const program=getProgram(material,scene,object);
 const now={version:material.version,lights:lights.state.version,shadowType:shadow.type,uniforms:p.uniforms};
 getUniformList(p);
 for(const name of KNOWN)now[name]=p[name];
 known.set(kind,now);
 return program;
}
const KNOWN=['currentProgram','uniformsList','environment','fog','envMap','envMapRotation','needsLights','lightsStateVersion','outputColorSpace','batching','batchingColor','instancing','instancingColor','instancingMorph','skinning','morphTargets','morphNormals','morphColors','morphTargetsCount','numClippingPlanes','numIntersection','vertexAlphas','vertexTangents','toneMapping'];

export const instancedFallback={name:'instanced-fallback',setup(build){
 build.onLoad({filter:/[\\/]three[\\/]build[\\/]three\.module\.js$/},({path})=>({
  contents:adaptRenderer(readFileSync(path,'utf8')),loader:'js'
 }));
}};
