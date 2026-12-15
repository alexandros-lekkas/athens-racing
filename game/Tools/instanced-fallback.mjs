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
 return source;
}

export const instancedFallback={name:'instanced-fallback',setup(build){
 build.onLoad({filter:/[\\/]three[\\/]build[\\/]three\.module\.js$/},({path})=>({
  contents:adaptRenderer(readFileSync(path,'utf8')),loader:'js'
 }));
}};
