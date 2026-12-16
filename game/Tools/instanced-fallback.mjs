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
 return source;
}

export const instancedFallback={name:'instanced-fallback',setup(build){
 build.onLoad({filter:/[\\/]three[\\/]build[\\/]three\.module\.js$/},({path})=>({
  contents:adaptRenderer(readFileSync(path,'utf8')),loader:'js'
 }));
}};
