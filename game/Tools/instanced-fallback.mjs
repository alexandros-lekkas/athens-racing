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
 steadyUnits(once);
 lightsOnce(once);
 // A part whose lighter triangle list came out empty (Tools/car-detail.js) costs nothing.
 once('			if ( scene === null ) scene = _emptyScene; // renderBufferDirect','			if ( geometry.index !== null && geometry.index.count === 0 ) return;\n\n			if ( scene === null ) scene = _emptyScene; // renderBufferDirect');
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
 for(const [uniform,state] of LIGHTS)once(`uniforms.${uniform}.value = lights.state.${state};`,`uniforms.${uniform}.value = lights.state.${state};`);
 once('		function getUniformList( materialProperties ) {',`		const KNOWN = ${JSON.stringify(KNOWN)}, LIGHTS = ${JSON.stringify(LIGHTS)};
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
  // A mirror drawn inside the main view has a light state of its own, with
  // directions in its own space. The uniforms are one set for all programs.
  if(k.needsLights&&p.uniforms.directionalLights.value!==lights.state.directional)
   for(const [uniform,state] of LIGHTS)p.uniforms[uniform].value=lights.state[state];
  return k.currentProgram;
 }
 const program=getProgram(material,scene,object);
 const now={version:material.version,lights:lights.state.version,shadowType:shadow.type,uniforms:p.uniforms};
 getUniformList(p);
 for(const name of KNOWN)now[name]=p[name];
 known.set(kind,now);
 return program;
}
// What getProgram() points at the light state, in its order.
const LIGHTS=[['ambientLightColor','ambient'],['lightProbe','probe'],['directionalLights','directional'],['directionalLightShadows','directionalShadow'],
 ['spotLights','spot'],['spotLightShadows','spotShadow'],['rectAreaLights','rectArea'],['ltc_1','rectAreaLTC1'],['ltc_2','rectAreaLTC2'],['pointLights','point'],
 ['pointLightShadows','pointShadow'],['hemisphereLights','hemi'],['directionalShadowMap','directionalShadowMap'],['directionalShadowMatrix','directionalShadowMatrix'],
 ['spotShadowMap','spotShadowMap'],['spotLightMatrix','spotLightMatrix'],['spotLightMap','spotLightMap'],['pointShadowMap','pointShadowMap'],['pointShadowMatrix','pointShadowMatrix']];
const KNOWN=['currentProgram','uniformsList','environment','fog','envMap','envMapRotation','needsLights','lightsStateVersion','outputColorSpace','batching','batchingColor','instancing','instancingColor','instancingMorph','skinning','morphTargets','morphNormals','morphColors','morphTargetsCount','numClippingPlanes','numIntersection','vertexAlphas','vertexTangents','toneMapping'];

export const instancedFallback={name:'instanced-fallback',setup(build){
 build.onLoad({filter:/[\\/]three[\\/]build[\\/]three\.module\.js$/},({path})=>({
  contents:adaptRenderer(readFileSync(path,'utf8')),loader:'js'
 }));
}};

// Three hands texture units out from 0 upwards for every draw, so the shadow
// maps, the sky and the weather textures land on another unit in each shader
// and are bound again and again: some 340 binds a frame. Let a texture stay on
// the unit that already holds it, and put a new one on the unit unused for
// longest. An object's own textures (batches, bones), which Three sets before
// the material's and also when the material stays the same, keep the first
// units in order, as in Three.
function steadyUnits(once){
 once('	static upload( gl, seq, values, textures ) {\n\n		for ( let i = 0, n = seq.length; i !== n; ++ i ) {\n\n			const u = seq[ i ],\n				v = values[ u.id ];',
  '	static upload( gl, seq, values, textures ) {\n\n		textures.steadyUnits( true );\n		for ( let i = 0, n = seq.length; i !== n; ++ i ) {\n\n			const u = seq[ i ],\n				v = values[ u.id ];');
 once('				u.setValue( gl, v.value, textures );\n\n			}\n\n		}\n','				u.setValue( gl, v.value, textures );\n\n			}\n\n		}\n		textures.steadyUnits( false );\n');
 for(const [name,empty] of [['T1','emptyTexture'],['T3D1','empty3dTexture'],['T6','emptyCubeTexture'],['T2DArray1','emptyArrayTexture']])
  once(`function setValue${name}( gl, v, textures ) {

	const cache = this.cache;
	const unit = textures.allocateTextureUnit();`,`function setValue${name}( gl, v, textures ) {

	const cache = this.cache;
	const unit = textures.allocateTextureUnit( v || ${empty}, cache[ 0 ] );`);
 once('function allocTexUnits( textures, n ) {','function allocTexUnits( textures, n, v ) {');
 once('r[ i ] = textures.allocateTextureUnit();','r[ i ] = textures.allocateTextureUnit( v[ i ] || emptyTexture );');
 for(const name of ['T1','T3D','T6','T2DArray']){
  const head=`function setValue${name}Array( gl, v, textures ) {

	const cache = this.cache;

	const n = v.length;

	const units = allocTexUnits( textures, n`;
  once(head+' );',head+', v );');
 }
 once('	function resetTextureUnits() {\n\n		textureUnits = 0;\n','	function resetTextureUnits() {\n\n		textureUnits = 0;\n		unitsTaken = 0;\n');
 once(`	function allocateTextureUnit() {
`,`	const UNITS = Math.min( capabilities.maxTextures, 32 ), unitHolds = new Array( UNITS ).fill( null ), unitUsed = new Array( UNITS ).fill( 0 );
	let unitsTaken = 0, unitTick = 0, unitsSteady = false;
	this.steadyUnits = function ( on ) {

		unitsSteady = on;

	};

	function allocateTextureUnit( texture, last ) {

		if ( unitsSteady && texture ) {

			let unit = - 1;
			if ( last < UNITS && unitHolds[ last ] === texture && ( unitsTaken >>> last & 1 ) === 0 ) unit = last;
			else {

				let oldest = - 1;
				for ( let i = 0; i < UNITS; i ++ ) {

					if ( unitsTaken >>> i & 1 ) continue;
					if ( unitHolds[ i ] === texture ) { unit = i; break; }
					if ( oldest < 0 || unitUsed[ i ] < unitUsed[ oldest ] ) oldest = i;

				}
				if ( unit < 0 ) unit = oldest;

			}
			if ( unit >= 0 ) {

				textureUnits ++;
				unitsTaken |= 1 << unit;
				unitHolds[ unit ] = texture;
				unitUsed[ unit ] = ++ unitTick;
				return unit;

			}

		} else if ( textureUnits < UNITS ) {

			unitsTaken |= 1 << textureUnits;
			unitHolds[ textureUnits ] = null;
			unitUsed[ textureUnits ] = ++ unitTick;

		}
`);
}

// The lights are the same for every material within one render, but Three
// compares all their numbers again on every change of shader. Once per
// shader and render is enough (the values live in the program).
function lightsOnce(once){
 once('markUniformsLightsNeedsUpdate( m_uniforms, refreshLights );',`let lightsWanted = refreshLights;
					if ( refreshLights ) {

						const from = m_uniforms.directionalLights.value;
						if ( program.lightsPass === sharedPass && program.lightsFrom === from ) lightsWanted = false;
						else {

							program.lightsPass = sharedPass;
							program.lightsFrom = from;

						}

					}
					markUniformsLightsNeedsUpdate( m_uniforms, lightsWanted );`);
}
