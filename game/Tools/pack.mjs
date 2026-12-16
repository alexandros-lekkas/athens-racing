import {buriedTerrain} from './buried-terrain.mjs';
// Bundle the game and both models into one HTML file.
// Usage: node Tools/pack.mjs road.glb car.glb [out.html]
// CHROMIUM overrides browser discovery. PACK_BAKE=node forces a local
// preview with a runtime atlas. Builder and dist pages require both bakes.
//
// The models are compressed for the browser on the way in: unused data
// pruned, accessors de-duplicated (names kept: Tools/slice-fit.js,
// aegean.js, road-joins.js and course-surface.js look meshes and materials up
// by name), vertices welded and reordered, positions quantised to 16 bits,
// normals to 8 (road) or 12 (car) bits, then EXT_meshopt_compression. The
// road export (Art/coast.py) is already merged by material and carries no
// plants, so nothing is folded, cut or simplified here any more.
// Each model is then gzipped and base64-encoded once into its own inert
// <script type="application/octet-stream"> block, which the page streams
// through fetch() and DecompressionStream (Tools/play.js `load`).
import {instancedFallback} from './instanced-fallback.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {soundScript} from './sound-pack.mjs';
const require=createRequire(import.meta.url);
// A file URL, so the dynamic imports below also work on Windows.
const depsDir=process.env.NODE_PATH || process.cwd()+'/node_modules';
const deps=pathToFileURL(depsDir).href;
const {NodeIO}=await import(deps+'/@gltf-transform/core/dist/index.js');
const {ALL_EXTENSIONS,EXTMeshoptCompression}=await import(deps+'/@gltf-transform/extensions/dist/index.js');
const {weld,reorder,quantize,prune,dedup}=await import(deps+'/@gltf-transform/functions/dist/index.js');
const {MeshoptEncoder}=await import(deps+'/meshoptimizer/index.js');
await MeshoptEncoder.ready;

// Quantisation moves each mesh into a normalised box and puts the inverse
// on its node. Remember that correction so the loader can bake it back and
// animated car parts keep their own pivots.
function remember(doc){
 const before=new Map();
 doc.getRoot().listNodes().forEach(n=>before.set(n,n.getMatrix().slice()));
 return ()=>{
  for(const n of doc.getRoot().listNodes()){
   const was=before.get(n);
   const now=n.getMatrix();
   if(was&&now.every((v,i)=>Math.abs(v-was[i])<1e-12))continue;
   // Correction Q = inverse(was) * now, stored column-major.
   const inv=invert(was??[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
   n.setExtras({...n.getExtras(),unquantize:multiply(inv,now)});
  }
 };
}
function multiply(a,b){
 const o=new Array(16).fill(0);
 for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];
 return o;
}
function invert(m){
 // Affine inverse (rotation-scale 3×3 plus translation), column-major.
 const [a,b,c,,d,e,f,,g,h,i,,x,y,z]=m;
 const A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;
 const r=[A/det,(c*h-b*i)/det,(b*f-c*e)/det,0,B/det,(a*i-c*g)/det,(c*d-a*f)/det,0,C/det,(b*g-a*h)/det,(a*e-b*d)/det,0];
 return [...r,-(r[0]*x+r[4]*y+r[8]*z),-(r[1]*x+r[5]*y+r[9]*z),-(r[2]*x+r[6]*y+r[10]*z),1];
}

async function compress(file,kind){
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder});
 const doc=await io.read(file);
 if(kind==='road'&&lateJson.has('Terrain')){
  const terrain=lateJson.get('Terrain');
  terrain.buried=buriedTerrain(doc,terrain);
  console.log('Buried ground triangles skipped:',terrain.buried.flat().length);
 }
 // All four stock hubs now use the wheel library's 19-inch casing.
 // Keep the original source GLB usable for standalone Blender previews.
 if(kind==='car')for(const mesh of doc.getRoot().listMeshes()){
  if(!mesh.getName().startsWith('Wheel_'))continue;
  for(const part of mesh.listPrimitives())
   if(part.getMaterial()?.getName()==='Z4_Tire')mesh.removePrimitive(part);
 }
 const names=doc.getRoot().listNodes().map(n=>n.getName()).filter(Boolean).sort().join('\n');
 await doc.transform(prune({keepAttributes:true}),dedup({keepUniqueNames:true}),weld(),reorder({encoder:MeshoptEncoder,target:'size'}));
 const triangles=doc.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+(p.getIndices()?.getCount()??0)/3,0);
 const mark=remember(doc);
 // Course shaders read the asphalt UVs as stations, so leave them unquantised.
 await doc.transform(quantize({pattern:/^(POSITION|NORMAL|COLOR)(_\d+)?$/,quantizePosition:16,
  quantizeNormal:kind==='car'?12:8,quantizeColor:16,quantizationVolume:'mesh',cleanup:false}));
 mark();
 doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
  method:kind==='car'?EXTMeshoptCompression.EncoderMethod.QUANTIZE:EXTMeshoptCompression.EncoderMethod.FILTER});
 await doc.transform(dedup({keepUniqueNames:true}),prune({keepAttributes:true}));
 // Every node another module may look up by name must survive.
 const after=doc.getRoot().listNodes().map(n=>n.getName()).filter(Boolean).sort().join('\n');
 if(after!==names)throw new Error(file+': node names changed while compressing');
 const bytes=await io.writeBinary(doc);
 return {bytes,note:{triangles}};
}

const out=process.argv[4] || 'dist/index.html';
// Tools/boat/build.sh stages out.html in the checkout root before publishing.
// Keep the check here, before writing, even if a builder inherits PACK_BAKE.
const publishable=path.resolve(out)===path.resolve('out.html')||
 path.resolve(out).startsWith(path.resolve('dist')+path.sep);
// Compute the plans once, with a fingerprint the page checks at load.
async function bakeWorld(){
 // bake.js captures the recorder once at module evaluation, even in Node.
 globalThis.__bakeRecord=new Map();
 const {pack,fingerprint,decode}=await import('./bake.js');
 const course=JSON.parse(fs.readFileSync('Content/Course.json','utf8'));
 const terrain=JSON.parse(fs.readFileSync('Content/Terrain.json','utf8'));
 // Map checks (Tools/map-*.js, e.g. map-9600) append traced footprints to the
 // shared Town.json module object when they are imported, and the page's
 // fingerprint (Tools/play.js) sees them; so take the town the same way here.
 const town=(await import('../Content/Town.json',{with:{type:'json'}})).default;
 const {standPrint}=await import('./map-9600.js');
 await import('./town-map.js');
 const drift=JSON.parse(fs.readFileSync('Content/RoadDrift.json','utf8'));
 const print=fingerprint(...contentPrint(course,terrain,town,drift),standPrint());
 const started=performance.now();
 // The plans hash positions through Math.sin, so one ulp of difference
 // between JavaScript engines moves a few plants: bake in Chromium, the
 // engine the game runs in, and fall back to Node with a warning.
 let bytes,engine='Chromium',reason='PACK_BAKE=node';
 if(process.env.PACK_BAKE!=='node'){
  try{bytes=await bakeInBrowser(course,print);}
  catch(e){reason=e.message.split('\n')[0];}
 }
 if(!bytes){
  if(publishable)throw new Error(`Refusing to write ${out} without Chromium flora-plan and flora-atlas (${reason}). Set CHROMIUM to a working browser and unset PACK_BAKE.`);
  engine='Node';
  console.warn(`WARNING: Node preview only (${reason}). Missing flora-atlas will be painted at load. Math.sin may shift plants. Do not publish. Set CHROMIUM and unset PACK_BAKE for a full bake.`);
  const {floraPlan}=await import('./course-flora.js');
  // Map check 5500-8250: the page's town plan and lifted cliff shore (as Tools/world-worker.js).
  const {liftCliff}=await import('./course-terrain.js');
  // merge-perf: main's flora plan reads the relief field; provide it so it is not baked (20 MB; the page's worker computes it).
  const {reliefField}=await import('./course-relief.js'),{provide}=await import('./bake.js');
  const c={...course,slice:[840,1340]};
  liftCliff(c);
  {const {steps,...field}=reliefField(c);provide('relief-field',field);}
  floraPlan(c);
  bytes=pack(globalThis.__bakeRecord,print);
 }
 const {values,fingerprint:actual}=decode(bytes);
 const plan=values['flora-plan'],atlas=values['flora-atlas']?.base;
 if(actual!==print)throw new Error('Invalid bake: Content fingerprint mismatch');
 if(!Array.isArray(plan)||!plan.length)throw new Error('Invalid bake: missing or empty flora-plan');
 // course-flora.js builds a 1024-square RGBA DataTexture from this block.
 if(engine==='Chromium'&&(!(atlas instanceof Uint8Array)||atlas.length!==1024*1024*4))
  throw new Error('Invalid bake: missing or malformed flora-atlas');
 const sources=createHash('sha256');
 for(const f of ['Content/Course.json','Content/Terrain.json','Content/Town.json','Content/RoadDrift.json',...(fs.existsSync('Content/map')?fs.readdirSync('Content/map').filter(f=>f.endsWith('.json')).sort().map(f=>'Content/map/'+f):[]),...fs.readdirSync('Tools').filter(f=>f.endsWith('.js')).sort().map(f=>'Tools/'+f)])sources.update(fs.readFileSync(f));
 console.log(`bakes: ${Object.keys(values).join(', ')} in ${engine}, ${plan.length} plants, ${Math.round(performance.now()-started)} ms, ${(bytes.length/1e6).toFixed(2)} MB; Content fingerprint ${print}, sources ${sources.digest('hex').slice(0,12)}`);
 return bytes;
}
async function launchBrowser(chromium){
 const launch=executablePath=>chromium.launch({executablePath,args:['--no-sandbox']});
 if(process.env.CHROMIUM)return launch(process.env.CHROMIUM);
 // Prefer Playwright's headless shell, then full Chromium or system Chrome.
 try{return await launch();}
 catch(error){
  const paths=new Set([chromium.executablePath()]);
  for(const dir of (process.env.PATH||'').split(path.delimiter).filter(Boolean))
   for(const name of ['google-chrome','google-chrome-stable','chromium','chromium-browser'])
    paths.add(path.join(dir,name));
  for(const file of paths){
   if(!fs.existsSync(file))continue;
   try{return await launch(path.resolve(file));}
   catch(e){error=e;}
  }
  throw error;
 }
}
// The same calls as the page makes (Tools/play.js sets course.slice first).
async function bakeInBrowser(course,print){
 const esbuild=require(depsDir+'/esbuild');
 // merge-perf: main's flora plan reads the relief field (reliefAt): provide it first so it is not recorded as a bake.
 const entry=`import {floraPlan,floraAtlas} from './Tools/course-flora.js';import {reliefField} from './Tools/course-relief.js';import {pack,provide} from './Tools/bake.js';import './Tools/town-map.js';import {liftCliff} from './Tools/course-terrain.js';
window.runBake=(course,print)=>{course.slice=[840,1340];liftCliff(course);{const {steps,...field}=reliefField(course);provide('relief-field',field);}floraPlan(course);floraAtlas();const b=pack(window.__bakeRecord,print);let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s);};`;
 const code=(await esbuild.build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'js'},bundle:true,write:false,nodePaths:[depsDir],logLevel:'silent'})).outputFiles[0].text;
 const {chromium}=await import(deps+'/playwright/index.mjs');
 const browser=await launchBrowser(chromium);
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.__bakeRecord=new Map();});
  await page.goto('about:blank');
  await page.addScriptTag({content:code});
  const b64=await page.evaluate(([course,print])=>window.runBake(course,print),[course,print]);
  return new Uint8Array(Buffer.from(b64,'base64'));
 }finally{await browser.close();}
}
// Must match Tools/play.js (the page's check).
// merge-perf: plus Content/RoadDrift.json and the town plan, which main's flora plan reads (Tools/road-real.js floraAllowed, floraSite).
const contentPrint=(course,terrain,town,drift)=>[course.points,course.shore,terrain.vertices.filter((_,i)=>i%97===0),[terrain.vertices.length,town.buildings.length,town.stops.length],drift.drift,[drift.from,drift.step],town.buildings,town.stops];
const bakes=await bakeWorld();
const esbuild=require(depsDir+'/esbuild');
// Large JSON (the terrain) does not ride in the app script any more: the
// script would decode and parse it on the main thread while it evaluates.
// It ships gzipped in its own inert block, decoded and parsed in the
// unpacking worker (Tools/play.js unpack), and the import yields a
// placeholder of the same shape (empty arrays and objects) that play.js
// fills in place before the world is built (Tools/late-json.js); the world
// worker gets the same data from play.js. Modules that destructure it at
// the top (course-terrain.js) keep the same array objects.
const lateJson=new Map();
const packedJson=late=>({name:'packed-json',setup(build){
 build.onLoad({filter:/Content[\\/].*\.json$/},args=>{
  const text=fs.readFileSync(args.path,'utf8');
  if(text.length<200000)return;
  const data=JSON.parse(text),name=path.basename(args.path,'.json');
  if(late){
   lateJson.set(name,data);
   const shape=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,Array.isArray(v)?[]:v&&typeof v==='object'?{}:v]));
   return {loader:'js',contents:`const data=${JSON.stringify(shape)};(globalThis.lateJson??={})[${JSON.stringify(name)}]=data;export default data;`};
  }
  const zipped=gzipSync(JSON.stringify(data),{level:9}).toString('base64');
  return {loader:'js',resolveDir:process.cwd(),contents:`import {gunzipSync,strFromU8} from 'three/examples/jsm/libs/fflate.module.js';
const b=atob(${JSON.stringify(zipped)}),a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);
export default JSON.parse(strFromU8(gunzipSync(a)));`};
 });
}});
const app=(await esbuild.build({entryPoints:['Tools/play.js'],bundle:true,write:false,minify:process.env.PACK_MINIFY!=='0',nodePaths:[depsDir],plugins:[packedJson(true),instancedFallback]})).outputFiles[0].text;
// The loading worker (Tools/world-worker.js), started from a Blob URL.
const worker=(await esbuild.build({entryPoints:['Tools/world-worker.js'],bundle:true,write:false,minify:process.env.PACK_MINIFY!=='0',nodePaths:[depsDir],plugins:[packedJson(true)]})).outputFiles[0].text;
console.log(`world worker: ${(worker.length/1e6).toFixed(2)} MB`);
const inputs=process.argv.slice(2,4);
// The driver's forearms and hands (Art/hands.py), compressed like the car.
if(fs.existsSync('Generated/hands.glb'))inputs.push('Generated/hands.glb');
// Moored fleet and ferry (Art/boats.py, Tools/boats.js): play.js finds it by the sloopNear node.
inputs.push('Generated/boats.glb','Generated/wheels.glb');
const blocks=[],models=[];
// Linear RGBA8 tread data, already gzipped by Art/tyres.py.
const tyre=fs.readFileSync('Generated/tyre.rgba.gz');
blocks.push(`<script type="application/octet-stream" id="tyre">${tyre.toString('base64')}</script>`);
console.log('Tyre atlas:',tyre.length,'bytes gzipped');
for(const [i,file] of inputs.entries()){
 const raw=fs.statSync(file).size;
 const {bytes,note}=await compress(file,i===0?'road':'car');
 const zipped=gzipSync(bytes,{level:9});
 const id='model-'+i;
 blocks.push(`<script type="application/octet-stream" id="${id}">${zipped.toString('base64')}</script>`);
 models.push({id,bytes:bytes.length});
 console.log(`${path.basename(file)}: ${(raw/1e6).toFixed(1)} MB → meshopt ${(bytes.length/1e6).toFixed(1)} MB → gzip ${(zipped.length/1e6).toFixed(1)} MB`+`, ${(note.triangles/1e3).toFixed(0)}k triangles`);
}
// The audited street items ride along in the course as course.street (one entry per stretch file).
const streetDir='Content/street';
const street=fs.existsSync(streetDir)?fs.readdirSync(streetDir).filter(f=>f.endsWith('.json')).sort()
 .map(f=>JSON.parse(fs.readFileSync(path.join(streetDir,f),'utf8'))):[];
// merge-perf: performance round 3's bakes block (Tools/bake.js) ships beside the models.
{
 const zipped=gzipSync(bakes,{level:9});
 blocks.push(`<script type="application/octet-stream" id="bakes">${zipped.toString('base64')}</script>`);
 console.log(`bakes: gzip ${(zipped.length/1e6).toFixed(2)} MB`);
}
// Late JSON (the terrain): gzipped in its own block like the models.
const late=[];
for(const [name,data] of lateJson){
 const json=Buffer.from(JSON.stringify(data)),zipped=gzipSync(json,{level:9}),id='late-'+name;
 blocks.push(`<script type="application/octet-stream" id="${id}">${zipped.toString('base64')}</script>`);
 late.push({id,name,bytes:json.length});
 console.log(`${name}.json: ${(json.length/1e6).toFixed(1)} MB → gzip ${(zipped.length/1e6).toFixed(2)} MB, decoded and parsed in the unpacking worker`);
}
// The world worker's source as plain text in an inert block (not a string
// literal inside the app script, which the main thread would parse).
if(/<\/script/i.test(worker))throw new Error('world worker source contains </script');
blocks.push(`<script type="text/plain" id="world-worker">${worker}</script>`);
const course=fs.readFileSync('Content/Course.json','utf8').trim().replace(/}$/,()=>',"street":'+JSON.stringify(street)+'}');
fs.mkdirSync(path.dirname(out),{recursive:true});
// Typefaces travel inside the page (SIL Open Font Licence, see Tools/fonts/*-OFL.txt), so the
// interface looks the same in every browser and needs no network.
const face=(family,file,weight,style='normal')=>`@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${fs.readFileSync('Tools/fonts/'+file).toString('base64')}) format("woff2")}`;
const fonts=[face('Inter','Inter.woff2','100 900'),face('Inter','Inter-Italic.woff2','100 900','italic'),
 face('Barlow Condensed','BarlowCondensed-Medium.woff2',500),face('Barlow Condensed','BarlowCondensed-SemiBold.woff2',600),
 face('Barlow Condensed','BarlowCondensed-SemiBoldItalic.woff2',600,'italic')].join('');
const page=fs.readFileSync('Tools/player.html','utf8').replace('<style>',()=>'<style>'+fonts).replace('</body>',()=>blocks.join('')+soundScript()+'<script>window.course='+course+';window.models='+JSON.stringify(models)+';window.bakes='+JSON.stringify({id:'bakes',bytes:bakes.length})+';window.late='+JSON.stringify(late)+';</script><script id="race-app">'+app+'<\/script></body>');
// Hash the complete UTF-8 artifact with the ID slot still set to its marker.
const marker='__PACK_BUILD_ID__';
const html=page+'<!-- '+fs.readFileSync(depsDir+'/three/LICENSE','utf8')+' -->';
if(!html.includes(marker)||html.indexOf(marker)!==html.lastIndexOf(marker))throw new Error('Expected one build ID slot');
const buildId=createHash('sha256').update(html).digest('hex');
fs.writeFileSync(out,html.replace(marker,buildId));
console.log(`${out}: ${(fs.statSync(out).size/1e6).toFixed(1)} MB, buildId ${buildId}`);
