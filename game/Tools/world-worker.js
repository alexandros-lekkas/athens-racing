// Loading-time work off the main thread (Tools/pack.mjs bundles this into
// the page as a plain-text block; Tools/play.js starts it before the models
// unpack). In order:
//  1. the terrain (Content/Terrain.json), shipped squeezed and gzipped in its
//     own block (Tools/pack.mjs, Tools/squeeze.js): restored here, whole-number arrays turned
//     into Int32Array (Tools/late-json.js packLate) and sent back
//     transferred, so the main thread never decodes it;
//  2. the cape rock's field (Tools/road-cape.js capeGrid), for the road;
//  3. the hills lane's relief field, a pure function of the course and
//     terrain (Tools/course-relief.js reliefField), handed back with its
//     arrays transferred and given to the build through Tools/bake.js
//     provide().
import {reliefField} from './course-relief.js';
// The page's ground and town plan (map check 5500-8250): the lifted cliff
// shore (Tools/course-terrain.js liftCliff, which courseTerrain applies on
// the main thread) and the traced landmarks (Tools/town-map.js).
import {liftCliff} from './course-terrain.js';
import "./map-9600.js";
import './town-map.js';
import {packLate,fillLate} from './late-json.js';
import {decode} from './bake.js';
import {unsqueeze} from './squeeze.js';
import {capeGrid} from './road-cape.js';
const evaluated=performance.timeOrigin+performance.now();
async function inflate(text){
 const source=typeof text!=='string'?(text.bytes?new Response(text.bytes):await fetch(text.url)).body:typeof Uint8Array.fromBase64==='function'?new Blob([Uint8Array.fromBase64(text)]).stream():(await fetch('data:application/octet-stream;base64,'+text)).body;
  return new Response(source.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
self.onmessage=async({data:{course,terrain}})=>{
  try{
    const t0=performance.now(),received=performance.timeOrigin+t0;
    const parsed=decode(unsqueeze(new Uint8Array(await inflate(terrain)))).values.Terrain;
    terrain=null;
    // This worker's own copy of the placeholder, for the relief field.
    fillLate('Terrain',parsed);
    const {data,transfer}=packLate(parsed);
    self.postMessage({terrain:data},transfer);
    const terrainMs=performance.now()-t0;
    // The cape rock's field (Tools/road-cape.js), needed by the first build step.
    const t1=performance.now(),cape=capeGrid();
    self.postMessage({cape,capeMs:performance.now()-t1},[cape.buffer]);
    const started=performance.now();
    liftCliff(course);
    const {steps,...field}=reliefField(course);
    const buffers=new Set(Object.values(field).filter(v=>ArrayBuffer.isView(v)).map(v=>v.buffer));
    self.postMessage({relief:field,ms:performance.now()-started,terrainMs,evaluated,received,sent:performance.timeOrigin+performance.now()},[...buffers]);
  }catch(e){self.postMessage({error:String(e?.stack??e)});}
};
