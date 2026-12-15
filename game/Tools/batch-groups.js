import * as T from 'three';

// One instanced draw per geometry instead of one draw per instance.
//
// A BatchedMesh draws its visible list with WEBGL_multi_draw. Chrome's ANGLE
// has no native multi-draw on D3D11 or Metal: it loops over the list and
// issues one real draw (with a gl_DrawID uniform update) per entry. A
// vegetation batch that shows 2000 plants of 12 kinds therefore costs 2000
// draws in the GPU process and on the GPU's front end, whatever the
// resolution (measured on the RTX 3060 Ti: the vegetation was about 40% of
// the main pass at any buffer size; docs/reviews/perf-gpu-1.md).
//
// groupBatch(mesh) rewrites the list the batch has just built, in place:
// entries that draw the same geometry range become one instanced sub-draw
// of multiDrawElementsInstancedWEBGL (ANGLE: one real instanced draw each).
// The indirect texture then holds, for G groups, G base offsets followed by
// the instance ids of each group; the vertex shader (groupedShader) reads
// id = ids[ids[gl_DrawID] + gl_InstanceID]. The instances drawn and their
// order within a geometry are unchanged; only the order between geometries
// changes, which an opaque, depth-tested batch does not see.
//
// The packed renderer supplies _gl_DrawID for instanced draws even without
// multi-draw. Unmodified Three still needs the extension. Check each renderer
// separately so a second context cannot inherit the first one's capability.
export function grouping(renderer){
  return !!(renderer?.groupedBatchFallback||renderer?.extensions?.has?.('WEBGL_multi_draw'));
}

const PARS=`
#ifdef USE_BATCHING
float groupedBatchIndex(){
  int size=textureSize(batchingIdTexture,0).x;
  int base=int(texelFetch(batchingIdTexture,ivec2(gl_DrawID%size,gl_DrawID/size),0).r);
  return getIndirectIndex(base+gl_InstanceID);
}
#endif
`;
// For onBeforeCompile, after the material's own edits: every lookup of the
// instance by gl_DrawID (Three's chunks and any custom code) goes through
// the groups. Returns whether the program reads grouped lists.
export function groupedShader(shader,renderer){
  if(!grouping(renderer))return false;
  shader.vertexShader=shader.vertexShader
    .replace('#include <batching_vertex>','#ifdef USE_BATCHING\nmat4 batchingMatrix=getBatchingMatrix(groupedBatchIndex());\n#endif')
    .replace('#include <color_vertex>',T.ShaderChunk.color_vertex)
    .replace(/getIndirectIndex\(\s*gl_DrawID\s*\)/g,'groupedBatchIndex()')
    .replace('#include <batching_pars_vertex>','#include <batching_pars_vertex>\n'+PARS);
  return true;
}
// A shadow depth material for a grouped batch (Three's shared one is not).
let depth=null;
export function groupedDepth(){
  if(depth)return depth;
  depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
  depth.name='Grouped batch depth';
  depth.onBeforeCompile=(s,renderer)=>groupedShader(s,renderer);
  depth.customProgramCacheKey=()=>'grouped-depth';
  return depth;
}

// Scratch, shared by every batch (rendering is single-threaded).
let order=new Int32Array(0),ids=new Uint32Array(0);
const slot=new Map();
const gStart=[],gCount=[],gSize=[];

// After the batch's list is built for this pass (Three's onBeforeRender or
// a custom culler). `source` holds the list's instance ids when a culler
// built them outside the texture (so unchanged lists are not re-sent);
// otherwise they are read from the texture. Returns true when the indirect
// texture changed.
export function groupBatch(mesh,source=null){
  const n=mesh._multiDrawCount;
  if(!n){mesh._multiDrawInstances=mesh._multiDrawInstances??new Int32Array(mesh._multiDrawCounts.length);return false;}
  const starts=mesh._multiDrawStarts,counts=mesh._multiDrawCounts;
  const texture=mesh._indirectTexture,data=texture.image.data;
  slot.clear();gStart.length=gCount.length=gSize.length=0;
  if(order.length<n)order=new Int32Array(n*2);
  if(ids.length<n)ids=new Uint32Array(n*2);
  for(let k=0;k<n;k++){
    const s=starts[k];
    let g=slot.get(s);
    if(g===undefined){g=gStart.length;slot.set(s,g);gStart.push(s);gCount.push(counts[k]);gSize.push(0);}
    order[k]=g;gSize[g]++;ids[k]=source?source[k]:data[k];
  }
  const G=gStart.length;
  // Room for G offsets and n ids. setInstanceCount can replace the texture.
  if(data.length<G+n)growIndirect(mesh,G+n);
  const out=mesh._indirectTexture.image.data;
  let base=G,changed=out!==data||!source;
  for(let g=0;g<G;g++){
    const b=base;base+=gSize[g];gSize[g]=b; // gSize now holds the write cursor
    if(out[g]!==b){out[g]=b;changed=true;}
    starts[g]=gStart[g];counts[g]=gCount[g];
  }
  const instances=mesh._multiDrawInstances?.length>=G?mesh._multiDrawInstances:(mesh._multiDrawInstances=new Int32Array(Math.max(G,mesh._multiDrawCounts.length)));
  for(let g=0;g<G;g++)instances[g]=0;
  for(let k=0;k<n;k++){
    const g=order[k],at=gSize[g]++;
    if(out[at]!==ids[k]){out[at]=ids[k];changed=true;}
    instances[g]++;
  }
  mesh._multiDrawCount=G;
  if(changed)mesh._indirectTexture.needsUpdate=true;
  return changed;
}

// Wrap a batch's onBeforeRender (Three's own or a custom culler installed
// before this call) so every pass draws grouped. The culler builds its usual
// list into a private stand-in for the indirect texture (so its own change
// tests keep working against the plain list), then the list is grouped into
// the real texture, which is re-sent only when the grouped contents change.
export function groupDraws(mesh){
  const draw=mesh.onBeforeRender;
  let list=null,groups=0;
  mesh.onBeforeRender=function(renderer,...rest){
    if(!grouping(renderer))return draw.call(this,renderer,...rest);
    const real=this._indirectTexture;
    if(!list||list.image.data.length<real.image.data.length)
      list={image:{data:new Uint32Array(real.image.data.length)},version:0,set needsUpdate(v){if(v)this.version++;}};
    this._indirectTexture=list;
    this._multiDrawCount=-1;
    try{draw.call(this,renderer,...rest);}
    finally{this._indirectTexture=real;}
    // Three's list for a static batch (no per-object culling, no sorting)
    // returns early when nothing changed: the grouped list still stands.
    if(this._multiDrawCount<0){this._multiDrawCount=groups;return;}
    groupBatch(this,list.image.data);
    groups=this._multiDrawCount;
  };
  // The instance ids drawn by the last pass, in draw order (tests).
  mesh.drawList=()=>batchList(mesh);
  return mesh;
}

function growIndirect(mesh,needed){
  const size=Math.ceil(Math.sqrt(needed+64));
  const old=mesh._indirectTexture;
  const data=new Uint32Array(size*size);
  data.set(old.image.data.subarray(0,Math.min(old.image.data.length,data.length)));
  const texture=new T.DataTexture(data,size,size,T.RedIntegerFormat,T.UnsignedIntType);
  mesh._indirectTexture=texture;
  old.dispose();
}

// The instance ids a grouped batch draws, in draw order (tests, review tools).
export function batchList(mesh){
  const n=mesh._multiDrawCount,data=mesh._indirectTexture.image.data;
  if(!mesh._multiDrawInstances)return Array.from(data.subarray(0,n));
  const list=[];
  for(let g=0;g<n;g++){const b=data[g];for(let i=0;i<mesh._multiDrawInstances[g];i++)list.push(data[b+i]);}
  return list;
}
