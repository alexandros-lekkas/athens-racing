// What you hit is what you see: every solid of the contact world (Tools/colliders.js) against the
// triangles drawn round the road, cut to the height a car's body meets, both ways round:
//  - no solid stands where nothing is drawn, and none reaches further than its LIMIT past the drawing;
//  - nothing solid within reach of the car is drawn without a solid (at most KNOWN pieces are);
//  - rock faces stand where the ground is steep;
//  - a car leaning on the thinner walls with the throttle down never comes out behind them.
//   node Tests/hitboxes.mjs [list]    (list: the worst of each kind, with stations)
// Uses Generated/road.glb (the hand-modelled stretch) when it is there.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {Drive} from '../Tools/browser-drive.js';
import {courseRoadSteps} from '../Tools/course-road.js';
import {courseTerrain} from '../Tools/course-terrain.js';
import {courseScenerySteps} from '../Tools/course-scenery.js';
import {courseDressingSteps} from '../Tools/course-dressing.js';
import {courseStreet} from '../Tools/course-street.js';
import {sliceFitSteps} from '../Tools/slice-fit.js';
import {courseColliders} from '../Tools/colliders.js';
import {HALF} from '../Tools/cliffs.js';

const list=process.argv.includes('list'),root=new URL('../',import.meta.url),t0=performance.now();
const drain=v=>{if(v&&typeof v.next==='function'){let r;do r=v.next();while(!r.done);return r.value;}return v;};
const course=JSON.parse(readFileSync(new URL('Content/Course.json',root),'utf8')),dir=new URL('Content/street/',root);
course.street=readdirSync(dir).filter(f=>f.endsWith('.json')).sort().map(f=>JSON.parse(readFileSync(new URL(f,dir),'utf8')));
course.slice=[840,1340];
const glb=new URL('Generated/road.glb',root);
let road=new T.Group();
if(existsSync(glb)){
  globalThis.self??=globalThis;
  const b=readFileSync(glb),loader=new GLTFLoader();loader.setMeshoptDecoder(MeshoptDecoder);
  road=(await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')).scene;
}else console.log('  no Generated/road.glb: without the hand-modelled stretch');
const warn=console.warn;console.warn=()=>{};
drain(courseRoadSteps(road,course));drain(courseTerrain(road,course));drain(courseScenerySteps(road,course));
drain(courseDressingSteps(road,course));drain(courseStreet(road,course,course.street));drain(sliceFitSteps(road,course));
const world=courseColliders(road,course);
console.warn=warn;road.updateMatrixWorld(true);
console.log(`built the world in ${((performance.now()-t0)/1000).toFixed(1)} s: ${world.bodies.length} solids`);

// ---------------------------------------------------------------- what is drawn
const REACH=14,LO=.1,HI=1.4,pr={s:0,u:0};
const cell=(x,z,c)=>Math.floor(x/c)*131072+Math.floor(z/c);
const zone=new Map();   // 4 m cells within reach, with a station
for(let s=0;s<world.length;s+=2){const f=world.frame(s),w=f.w+REACH+3;for(let u=-w;u<=w;u+=2){const k=cell(f.x-f.ty*u,f.y+f.tx*u,4);if(!zone.has(k))zone.set(k,s);}}
// Distance beyond the asphalt; what projects onto the wrong leg of a bend is far away.
const edge=(x,z,near=world.nearest(x,z))=>{world.project(x,z,near,pr);const f=world.frame(pr.s);return Math.max(Math.abs(pr.u),Math.hypot(x-f.x,z-f.y)-1)-f.w;};
const heights=new Map();
const ground=(x,z)=>{
  const k=Math.round(x*20)*4194304+Math.round(z*20);let g=heights.get(k);
  if(g===undefined){
    const s=zone.get(cell(x,z,4)),h=world.terrain(x,z);
    if(s===undefined)g=h;
    else{world.project(x,z,s,pr);const f=world.frame(pr.s),out=Math.abs(pr.u)-f.w;g=h===-1?f.z:Math.max(0,f.z+(h-f.z)*Math.max(0,Math.min(1,(out-.5)/2)));}
    heights.set(k,g);
  }
  return g;
};
// Segments in plan of every triangle inside the band: x0, z0, x1, z1, lowest, highest, piece.
const S=[],pieces=[];
const piece=(name,o)=>{pieces.push({name,...o});return pieces.length-1;};
const clip=(poly,h,side)=>{const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],p=side*(a[2]-h),q=side*(b[2]-h);if(p>=0)out.push(a);if(p>=0!==q>=0){const t=p/(p-q);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,h]);}}return out;};
function triangle(a,b,c,id){
  if(!zone.has(cell(a[0],a[2],4))&&!zone.has(cell(b[0],b[2],4))&&!zone.has(cell(c[0],c[2],4)))return;
  const poly=clip(clip([a,b,c].map(p=>[p[0],p[2],p[1]-ground(p[0],p[2])]),LO,1),HI,-1);
  if(poly.length<2)return;
  let area=0,far=0,m=0,n=1;
  for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];area+=p[0]*q[1]-q[0]*p[1];for(let j=i+1;j<poly.length;j++){const d=Math.hypot(p[0]-poly[j][0],p[1]-poly[j][1]);if(d>far){far=d;m=i;n=j;}}}
  const lo=Math.min(...poly.map(p=>p[2])),hi=Math.max(...poly.map(p=>p[2]));
  if(Math.abs(area)<far*.01)S.push(poly[m][0],poly[m][1],poly[n][0],poly[n][1],lo,hi,id);
  else for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];S.push(p[0],p[1],q[0],q[1],Math.min(p[2],q[2]),Math.max(p[2],q[2]),id);}
}
const v=new T.Vector3(),M=new T.Matrix4();
function soup(geo,matrix,id,from=0,count=Infinity,keep=null){
  const p=geo.attributes.position,ix=geo.index,n=Math.min(count,(ix?.count??p.count)-from),at=i=>v.fromBufferAttribute(p,i).applyMatrix4(matrix).toArray();
  for(let k=from;k<from+n;k+=3){const [a,b,c]=[k,k+1,k+2].map(i=>ix?ix.getX(i):i);if(!keep||keep(a,b,c))triangle(at(a),at(b),at(c),typeof id==='function'?id(a):id);}
}
// Not things a body meets: ground, paint, water, wires, what is far off.
const FLAT=/^(Shore_Terrain|Poseidonos|Parking_aprons|Loose_gravel|Northbound|Thermoplastic|Rolled_margins|Splitter|Worn_asphalt|Approach_|Utility_lines|Coastal_spurs|Saronic|Distant|Course (asphalt|kerbs|markings|mouths)|Cape (opposing|arch)|Road end run-off|Mainland|Dressing (ground|wires)|.* paint|.*floodlit pools|.*rubber|Parked contact|Flora |Street (flora|cars)|Props|Riviera buildings massing|.*contact|Speed_|Warning_face|Signal_|Relief )/;
const street=new Map();for(const it of road.userData.street.solids){const k='Street furniture '+it.chunk;if(!street.has(k))street.set(k,[]);street.get(k).push(it);}
const shown=o=>{for(;o;o=o.parent)if(!o.visible)return false;return true;};
road.traverse(o=>{
  if(!o.isMesh||o.isBatchedMesh||FLAT.test(o.name)||!shown(o))return;
  if(street.has(o.name)){for(const it of street.get(o.name)){
    // Of an island only what stands on it: its kerb and deck are climbed.
    const p=o.geometry.attributes.position,low=/^median_(island|kerb|planting)$/.test(it.type),tall=(a,b,c)=>Math.max(p.getY(a),p.getY(b),p.getY(c))-Math.min(p.getY(a),p.getY(b),p.getY(c))>.3;
    soup(o.geometry,o.matrixWorld,piece('street '+(low?'on an island':it.type)),it.i0,it.i1-it.i0,low?tall:null);
  }return;}
  if(o.isInstancedMesh){for(let i=0;i<o.count;i++){o.getMatrixAt(i,M);if(Math.abs(M.elements[0])+Math.abs(M.elements[5])+Math.abs(M.elements[10])<1e-6)continue;soup(o.geometry,M.premultiply(o.matrixWorld),piece(o.name||'scenery'));}return;}
  // One piece for every 2 m cell: a mesh covers a kilometre of road.
  const ids=new Map(),p=o.geometry.attributes.position,name=o.name.replace(/ [\d.]+$/,'');
  soup(o.geometry,o.matrixWorld,i=>{const k=cell(p.getX(i),p.getZ(i),2);let id=ids.get(k);if(id===undefined)ids.set(k,id=piece(name));return id;});
});
const SOFT=new Set(['grass','oleander','lentisk','bougainvillea','cushion','garrigue']);   // bushes give way
const batched=(mesh,id,p,keep)=>{mesh.getMatrixAt(id,M);const r=mesh.getGeometryRangeAt(mesh.getGeometryIdAt(id));soup(mesh.geometry,M.premultiply(mesh.matrixWorld),p,r.start,r.count,keep);};
for(const lod of road.children){
  if(lod.items&&lod.near)lod.items.forEach((it,id)=>{if(zone.has(cell(it.x,it.z,4)))batched(lod.near,id,piece('parked '+it.model));});
  for(const p of lod.plants??[]){
    if(p.hidden||p.cls||SOFT.has(p.kind)||!zone.has(cell(p.x,p.z,4)))continue;
    const near=p.refs?.find(r=>/near/.test(r[0].name));if(!near)continue;
    const uv=near[0].geometry.attributes.uv,bark=i=>{const a=uv.getX(i)*8,b=uv.getY(i)*8;return a>2&&a<4&&b>5&&b<7;};
    batched(...near,piece('trunk',{trunk:true}),(a,b,c)=>bark(a)&&bark(b)&&bark(c));
  }
}
const drawn=new Map();
for(let i=0;i<S.length;i+=7){const n=Math.max(1,Math.ceil(Math.hypot(S[i+2]-S[i],S[i+3]-S[i+1])/.7));let last;for(let j=0;j<=n;j++){const k=cell(S[i]+(S[i+2]-S[i])*j/n,S[i+1]+(S[i+3]-S[i+1])*j/n,1);if(k!==last){let l=drawn.get(k);if(!l)drawn.set(k,l=[]);l.push(i);last=k;}}}
const toDrawn=(x,y,far=2)=>{
  let best=far;const X=Math.floor(x),Y=Math.floor(y);
  for(let r=0;r<=far+1&&r-1<best;r++)for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++)if(Math.max(Math.abs(a),Math.abs(b))===r)for(const i of drawn.get((X+a)*131072+Y+b)??[]){
    const dx=S[i+2]-S[i],dy=S[i+3]-S[i+1],q=dx*dx+dy*dy,t=q?Math.max(0,Math.min(1,((x-S[i])*dx+(y-S[i+1])*dy)/q)):0,d=Math.hypot(S[i]+dx*t-x,S[i+1]+dy*t-y);if(d<best)best=d;}
  return best;
};
// ---------------------------------------------------------------- what is solid
const signed=(b,x,y)=>{const dx=x-b.x,dy=y-b.y;if(!b.box)return Math.hypot(dx,dy)-b.r;const a=Math.abs(dx*b.c+dy*b.sn)-b.hl,c=Math.abs(-dx*b.sn+dy*b.c)-b.hw;return a>0&&c>0?Math.hypot(a,c):Math.max(a,c);};
const grid=new Map();
// (A plant that settling took away is taken out by Tools/debris.js, one far up the hill has no near model.)
const real=b=>{const p=b.src?.type==='flora'&&b.src.plant;return !p||!p.hidden&&p.refs?.some(r=>/near/.test(r[0].name));};
const solids=world.bodies.filter(b=>b.kind!=='shrub'&&b.s>1&&b.s<world.length-1&&real(b));
for(const b of solids){const r=b.reach+.05;for(let x=Math.floor((b.x-r)/2);x<=(b.x+r)/2;x++)for(let y=Math.floor((b.y-r)/2);y<=(b.y+r)/2;y++){const k=x*131072+y;let l=grid.get(k);if(!l)grid.set(k,l=[]);l.push(b);}}
const toSolid=(x,y,far,skip)=>{let best=far;const X=Math.floor(x/2),Y=Math.floor(y/2),n=Math.ceil(far/2);for(let a=-n;a<=n;a++)for(let b=-n;b<=n;b++)for(const q of grid.get((X+a)*131072+Y+b)??[])if(q!==skip){const d=signed(q,x,y);if(d<best)best=d;}return best;};
const place=()=>`${pr.s.toFixed(0)} ${pr.u<0?'left':'right'} ${(Math.abs(pr.u)-world.frame(pr.s).w).toFixed(1)} m out`;

// 1. Each solid's outline against the drawing.
const LIMIT={rock:.4,car:.5,tree:.35,rail:.3,wall:.7,building:.4,kiosk:.4,table:.3,shelter:.2,barrier:.2,bollard:.15,waterBarrier:.15,fence:.15,pole:.15};
const cliff=b=>b.kind==='rock'&&b.run&&Math.abs(b.hw-HALF)<1e-6;
const cape=b=>b.s>9400&&b.s<9560&&b.kind==='rock';   // the arch, from its own field (colliders.js capeSolids)
const kinds={},over=[],unseen=[];
for(const b of solids){
  if(cliff(b)||cape(b)||edge(b.x,b.y,b.s)>REACH)continue;
  const F=[0,0,0],one=b.run&&(b.kind==='wall'||b.kind==='building'),n=b.box?Math.max(1,Math.ceil(b.hl/.08)):12;
  let min=9,seen=0;
  const test=(x,y,f)=>{if(toSolid(x,y,.05,b)<-.005)return;const d=toDrawn(x,y);seen++;min=Math.min(min,d);F[f]=Math.max(F[f],d);};
  if(!b.box)for(let i=0;i<n;i++)test(b.x+b.r*Math.cos(i*Math.PI/6),b.y+b.r*Math.sin(i*Math.PI/6),0);
  // Of a wall only the face it is drawn with; its back is inside the house or the hill.
  else for(let i=0;i<=n;i++)for(const k of [-1,1]){const a=-b.hl+2*b.hl*i/n,c=k*b.hw;test(b.x+a*b.c-c*b.sn,b.y+a*b.sn+c*b.c,one?k<0?1:2:0);}
  if(!seen)continue;
  const max=Math.max(F[0],Math.min(F[1],F[2])),K=kinds[b.kind]??={n:0,over5:0,over15:0,max:0};
  K.n++;if(max>.05)K.over5++;if(max>.15)K.over15++;K.max=Math.max(K.max,max);
  edge(b.x,b.y,b.s);const text=`${b.kind} at ${place()}: ${(max*100).toFixed(0)} cm`;
  if(min>.3)unseen.push(text);
  if(max>(LIMIT[b.kind]??.1))over.push(text);
}
console.log('solids past the drawing: number, over 5 cm, over 15 cm, most');
for(const k in kinds)console.log(`  ${k.padEnd(13)}${String(kinds[k].n).padStart(6)}${String(kinds[k].over5).padStart(6)}${String(kinds[k].over15).padStart(6)}  ${(kinds[k].max*100).toFixed(0)} cm`);

// 2. Everything drawn against the solids, but for what stands behind one, seen from the road.
const behind=(x,y)=>{
  edge(x,y);const f=world.frame(pr.s),k=Math.sign(pr.u),nx=f.ty*k,ny=-f.tx*k,L=Math.abs(pr.u)-f.w;
  return [0,.6,-.6].every(t=>{const dx=nx*Math.cos(t)-ny*Math.sin(t),dy=ny*Math.cos(t)+nx*Math.sin(t);for(let d=.1;d<L/Math.cos(t);d+=.12)if((grid.get(cell(x+dx*d,y+dy*d,2))??[]).some(b=>signed(b,x+dx*d,y+dy*d)<0))return true;return false;});
};
const bare=new Map();
for(let i=0;i<S.length;i+=7){
  const p=pieces[S[i+6]];
  if(S[i+5]<.4||S[i+4]>1.2||p.trunk&&(S[i+4]>.7||S[i+5]<.3))continue;
  const x=(S[i]+S[i+2])/2,y=(S[i+1]+S[i+3])/2,d=toSolid(x,y,2);
  if(d<=(p.trunk||/^parked/.test(p.name)?.25:.15)||d<=(bare.get(p)?.d??0)||edge(x,y)>12||pr.s<1||pr.s>world.length-1||behind(x,y))continue;
  edge(x,y);bare.set(p,{d,at:place()});
}
const missing={};for(const [p,{d,at}] of bare)(missing[p.name]??=[]).push(`${p.name} at ${at}: ${(d*100).toFixed(0)} cm`);
console.log('drawn but not solid within 15 cm:',Object.entries(missing).map(([k,l])=>`${k} ${l.length}`).join(', ')||'nothing');

// 3. Rock faces: ground that climbs from under the bumper to over it, at the face.
let faces=0;const floating=[];
for(const b of solids)if(cliff(b)){
  faces++;const f=world.frame(b.s);let nx=-b.sn,ny=b.c;if(nx*f.ty-ny*f.tx<0){nx=-nx;ny=-ny;}
  const h=d=>world.terrain(b.x+nx*(d-b.hw),b.y+ny*(d-b.hw));let lo=h(0);for(let d=.1;d<=1.5;d+=.1)lo=Math.min(lo,h(-d));
  let d=0;while(d<3&&h(d)-lo<.1)d+=.05;
  if(d>.6&&!toDrawnBeds(b)){edge(b.x,b.y,b.s);floating.push(`rock face at ${place()}: ${(d*100).toFixed(0)} cm before the rock`);}
}
function toDrawnBeds(b){return toDrawn(b.x,b.y,1.5)<1;}
console.log(`${faces} pieces of rock face, ${floating.length} before the rock`);

// 4. Lean on the thinner walls.
const thin=world.bodies.filter(b=>b.box&&b.breakJ===Infinity&&!b.dynamic&&b.kind!=='rail'&&b.hw<.06&&b.hl>.4&&b.s>30&&b.s<world.length-30&&b.top>1&&edge(b.x,b.y,b.s)<9);
const drive=new Drive(course.points);drive.attachWorld(world);
const through=[];let runs=0,met=0;const N=60;
const local=(b,p)=>[(p[0]-b.x)*b.c+(p[1]-b.y)*b.sn,-(p[0]-b.x)*b.sn+(p[1]-b.y)*b.c];
for(let i=0;i<N;i++)for(const [speed,angle] of [[16.7,.35],[25,1.2],[5,.8]]){
  const b=thin[Math.floor((i+.5)*thin.length/N)];world.reset();drive.reset();world.project(b.x,b.y,b.s,pr);
  const k=Math.sign(pr.u),w=world.frame(pr.s).w;
  drive.s=Math.max(5,pr.s-(Math.abs(pr.u)-w+1)/Math.tan(angle));drive.offset=k*(w-1);drive.relativeYaw=k*angle;drive.speed=drive.wheelSpeed=speed;drive.pt.parked=false;drive.timing=true;
  if(world.overlap(drive).depth>.02)continue;
  runs++;let last=null;
  for(let q=0;q<300&&!drive.recovered;q++){
    drive.tick(1/120,{throttle:.8,steer:k*.3});const at=drive.pose(),p=[at.x,at.y];
    const hit=last&&Math.hypot(p[0]-last[0],p[1]-last[1])<2&&(world.grid[Math.max(0,Math.floor(drive.s/4))]??[]).find(c=>{
      if(!c.box||c.down||c.dynamic||c.breakJ<Infinity||drive.coast?.airborne&&world.over(c,drive.coast.z))return false;
      const [a0,t0]=local(c,last),[a1,t1]=local(c,p);return t0*t1<0&&Math.abs(a0+(a1-a0)*t0/(t0-t1))<c.hl-.1;});
    if(hit){through.push(`${hit.kind} at ${hit.s.toFixed(0)} at ${speed} m/s`);break;}
    last=p;
  }
  if(drive.contacts||drive.hits)met++;
}
world.reset();
if(list){console.log(over.concat(unseen).join('\n'));for(const k in missing)console.log(missing[k].slice(0,20).join('\n'));console.log(floating.join('\n'));}

assert.deepEqual(unseen,[],'solids where nothing is drawn');
assert.deepEqual(over,[],'solids reaching past what is drawn');
// Pieces left out on purpose or not yet covered. Lower a number when it falls; a new name needs a solid (Tools/solid-plan.js).
const KNOWN={'Riviera buildings detail':140,trunk:46,'Slice limestone beds':16,'Course edges':2,'parked supermini':5,'parked suv':3,'parked bus':1,'parked pickup':2,'parked panel':2,'parked saloon':2};
for(const k in missing)assert.ok(missing[k].length<=(KNOWN[k]??0),`${missing[k].length} pieces of ${k} are drawn but not solid (at most ${KNOWN[k]??0} known):\n  ${missing[k].slice(0,8).join('\n  ')}`);
assert.ok(floating.length<=12,floating.join('\n'));
assert.deepEqual(through,[],'through a wall');
console.log(`PASS ${Object.values(kinds).reduce((a,k)=>a+k.n,0)} solids where they are drawn, ${runs} leans on thin walls (${met} met something), none went through; ${((performance.now()-t0)/1000).toFixed(0)} s`);
