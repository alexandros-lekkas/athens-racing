import {BufferAttribute,BufferGeometry,Matrix3,Matrix4,Mesh,Vector3} from 'three';

// Keep the car's vertices, paint and dent attributes. Wheels have authored LODs.
// Only the triangle lists change: each is made once, in a worker, and then
// swapped with setIndex, so shadows (Tools/quality.js) can keep theirs per list.
//
//   Potato  a fifteenth of the triangles in the large parts.
//   Low     by the camera's distance. Beyond NEAR every part is reduced by 1 mm (paint) to 4 mm,
//           under a pixel of a 720p picture there (some 30k triangles for 280k,
//           and trim smaller than that comes out empty). Nearer, and for a dented
//           body, the body by 1 mm and the cabin by 0.4 mm.
//           Beyond NEAR the plain trim of the body, the cabin and the steering wheel is
//           one draw each, in the far wheels' material (Tools/wheel-batch.js).
//   Medium, High   the car as modelled.
// Another driver's car in a room (Tools/rooms.js) is a copy of the same shell and follows the same
// lists by its own distance.
const POTATO=[.006,.008,1/15];
const FINE={Body:[.001,.1,0,true],Windshield:[.001,.1,0,true]},FINE_CABIN=[.0004,.1,0,true];
// Raised letters, stitches and lights a driver reads from the seat stay as modelled there.
const READ=/^Z4_(Key|WheelKey|KeySatin|Enamel|Blue|Ruby|Rotor|Turned|Stitch|Ambient|LED|PullLight|Lens)$/;
const FAR={paint:[.001,.2,0,true],Body:[.003,.1,0,true],Windshield:[.002,.05,0,true]},FAR_CABIN=[.004,.05,0,true];
const NEAR=3.6;
// One draw beyond NEAR. The rest keeps its own: paint, lamps, plates, badges, calipers, mirrors, glass.
const PLAIN={Body:/^Z4_(Recess|GlossBlack|Graphite|ShadowMesh|RearValance|Rotor|Turned|Brushed|BootChrome)$/,Interior:/./,Steering:/./};
// Two places where the sun shines through the car onto the road, closed for its shadow alone. The cabin's
// floor (its slit beside the seats drew a light line under the car on Low, where the cabin casts nothing) and
// on under the boot (a light spot with the sun ahead), and the mirrors' arms: thinner than a texel of the shadow map, they left the mirror's shadow lying on the
// road by itself. Forward, up and side in metres, each corner the paint's nearest own vertex, so they dent along.
const ARM=[[.16,.945,.91],[.27,.945,.91],[.42,.862,.77],[.1,.86,.8]];
const SEAL=[[[-.84,.335,.895],[.82,.303,.894],[.82,.303,-.894],[-.84,.335,-.895]],
 [[-1.981,.32,.737],[-.84,.335,.895],[-.84,.335,-.895],[-1.981,.32,-.737]],ARM,ARM.map(([x,y,z])=>[x,y,-z])];
export function sealed(position,index){
 const more=[];
 for(const quad of SEAL){
  const at=quad.map(([x,y,z])=>{
   let best=.08**2,k=-1;
   for(let i=0;i<position.count;i++){const d=(position.getX(i)-x)**2+(position.getY(i)-y)**2+(position.getZ(i)-z)**2;if(d<best){best=d;k=i;}}
   return k;
  });
  if(at.includes(-1))continue; // another body: leave it as it is
  const [a,b,c,d]=at;more.push(a,b,c,a,c,d,c,b,a,d,c,a); // both ways round
 }
 if(!more.length)return index;
 const list=new index.array.constructor(index.count+more.length);
 list.set(index.array);list.set(more,index.count);
 return new BufferAttribute(list,1);
}
const NONE=new BufferAttribute(new Uint16Array(0),1);

// The parts' reduced triangles as one mesh beside them, each vertex with its part's finish.
function together(name,parts,material){
 const root=parts.find(({o})=>!/^Paddle/.test(o.parent.name)).o.parent,position=[],normal=[],color=[],finish=[],index=[];
 const local=new Matrix4(),turn=new Matrix3(),v=new Vector3();
 root.updateWorldMatrix(true,true);
 for(const part of parts){
  const {o,g}=part;
  const m=o.material,{position:p,normal:n}=part.clean??g.attributes,at=new Map();
  local.copy(root.matrixWorld).invert().multiply(o.matrixWorld);turn.getNormalMatrix(local);
  for(const i of part.light.array){
   let k=at.get(i);
   if(k===undefined){
    at.set(i,k=position.length/3);
    position.push(...v.fromBufferAttribute(p,i).applyMatrix4(local));
    normal.push(...v.fromBufferAttribute(n,i).applyMatrix3(turn).normalize());
    color.push(m.color.r,m.color.g,m.color.b);
    finish.push(m.roughness,m.metalness,m.clearcoat??0,m.envMap?m.envMapIntensity:-1);
   }
   index.push(k);
  }
 }
 const g=new BufferGeometry();
 for(const [k,a,size] of [['position',position,3],['normal',normal,3],['color',color,3],['finish',finish,4]])g.setAttribute(k,new BufferAttribute(new Float32Array(a),size));
 g.setIndex(new BufferAttribute(new (position.length>3*65535?Uint32Array:Uint16Array)(index),1));
 const mesh=new Mesh(g,material);
 mesh.name=name+' far';mesh.receiveShadow=true;mesh.visible=false;
 mesh.castShadow=false; // the parts cast their own lists (shadowIndex)
 mesh.userData.drawRank=name==='Body'?1:2;
 root.add(mesh);
 return mesh;
}

export async function carDetail(car,quality,{phantom,plain}={}){
 const parts=[],merged=[],byName=new Map();
 car.traverse(o=>{
  const g=o.geometry,p=g?.attributes.position,n=g?.attributes.normal;
  if(!o.isMesh||o.isSkinnedMesh||!g.index||!(p.array instanceof Float32Array)||!(n?.array instanceof Float32Array)||
     p.isInterleavedBufferAttribute||n.isInterleavedBufferAttribute||g.groups.length||
     o.material.map||o.material.emissiveMap)return; // a picture would slide with its corners
  let name;
  for(let a=o;a&&!name;a=a.parent)name=/^(Body|Interior|Steering|Windshield)(_|$)/.exec(a.name)?.[1];
  if(!name)return;
  const part={o,name,g,full:g.index,body:name==='Body',paint:name==='Body'&&o.material.name==='Z4_CarbonBlack',far:FAR[o.material.name==='Z4_CarbonBlack'&&name==='Body'?'paint':name]??FAR_CABIN,near:FINE[name]??(READ.test(o.material.name)?null:FINE_CABIN),large:g.index.count>=3000&&/^(Body|Interior)_/.test(o.name)};
  parts.push(part);
  if(part.body)byName.set(o.name,part);
 });
 // The ghost shows the same shell: its own lists over the shared vertices.
 const ghosts=[];
 phantom?.getObjectByName('Body')?.traverse(o=>{
  const part=o.isMesh&&byName.get(o.name),g=o.geometry;
  if(!part||g.attributes.position.count!==part.g.attributes.position.count)return;
  const light=new BufferGeometry();
  for(const [k,a] of Object.entries(g.attributes))light.setAttribute(k,a);
  light.boundingSphere=g.boundingSphere;light.boundingBox=g.boundingBox;
  ghosts.push({o,g,light,part});
  part.clean=g.attributes; // never dented (Tools/damage.js)
 });
 let worker=null,job=Promise.resolve();
 const made={potato:null,low:null},ready={potato:false,low:false};
 function run(message){
  return new Promise((resolve,reject)=>{
   worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.made);
   worker.onerror=e=>reject(new Error(e.message));
   worker.postMessage(message);
  });
 }
 async function simplify(kind){
  const url=URL.createObjectURL(new Blob([document.getElementById('car-detail-worker').textContent],{type:'text/javascript'}));
  try{
   worker=new Worker(url);
   const done=[];
   for(const part of parts){
    if(kind==='potato'&&!part.large)continue;
    // Copy one part per task, as modelled. The originals are still bound by the renderer.
    const {position,normal}=part.clean??part.g.attributes;
    const lists=await run({index:part.full.array,position:position.array,normal:normal.array,lists:kind==='potato'?[POTATO]:[part.far,part.near].filter(Boolean)});
    if(!lists)return;
    done.push([part,lists.map(a=>new BufferAttribute(a,1))]);
   }
   // All parts at once: neighbours reduced alike.
   for(const [part,lists] of done){if(kind==='potato')part.potato=lists[0];else{[part.light,part.fine=part.full]=lists;part.shade=part.paint?sealed((part.clean??part.g.attributes).position,part.light):part.light;}}
   if(kind==='low'&&plain)for(const name in PLAIN){
    const some=done.map(([part])=>part).filter(({o,light,name:n})=>n===name&&light.count&&o.material.isMeshStandardMaterial&&
     !o.material.transparent&&!o.material.vertexColors&&PLAIN[name].test(o.material.name));
    if(some.length<2)continue;
    merged.push({mesh:together(name,some,plain),body:name==='Body',from:some[0].o});
    for(const part of some)part.light=NONE;
   }
  }finally{worker?.terminate();worker=null;URL.revokeObjectURL(url);}
 }
 const prepare=kind=>made[kind]??=job=job.then(()=>simplify(kind)).catch(e=>{
  // An unavailable simplifier leaves the original car drivable.
  console.warn('Car detail:',e);
 }).then(()=>{ready[kind]=true;state='';});
 // Other drivers' cars, by `dress`. Copies share geometry, so each list has its own beside it,
 // over the same vertices.
 const peers=new Set();
 function thin(geometry,list){
  const g=new BufferGeometry();
  for(const [k,a] of Object.entries(geometry.attributes))g.setAttribute(k,a);
  g.boundingSphere=geometry.boundingSphere;g.boundingBox=geometry.boundingBox;
  return g.setIndex(list);
 }
 // Its vertices belong to the copy's own geometry: let go of them before disposing.
 function release(g){for(const k in g.attributes)g.deleteAttribute(k);g.setIndex(null);g.dispose();}
 function peerShow(peer,camera){
  const tier=quality.tier,d=camera.position.distanceToSquared(peer.copy.position);
  peer.near=d<(peer.near?NEAR*1.1:NEAR)**2;
  const now=tier==='potato'?ready.potato&&'potato':tier==='low'?ready.low&&(peer.near?'fine':'light'):'full';
  if(now&&now!==peer.state){
   peer.state=now;
   for(const {o,g,part,lists} of peer.parts){
    const list=now==='full'?null:part[now];
    o.visible=list!==NONE&&list?.count!==0;
    if(o.visible)o.geometry=!list||list===part.full?g:lists[now]??=thin(g,list);
   }
   const one=merged.find(m=>m.body);
   if(now==='light'&&one&&!peer.one){
    const from=peer.parts.find(({part})=>part.o===one.from);
    if(from){
     peer.one=new Mesh(one.mesh.geometry,plain);
     peer.one.name='Body far';peer.from=from.o;from.o.parent.add(peer.one);
    }
   }
   if(peer.one)peer.one.visible=now==='light';
  }
  // A car you cannot hit is drawn pale, all of it (Tools/rooms.js fade).
  if(peer.one)peer.one.material=peer.from.material.isMeshBasicMaterial?peer.from.material:plain;
 }
 function dress(copy){
  const peer={copy,near:true,state:'full',parts:[],one:null};
  copy.getObjectByName('Body')?.traverse(o=>{
   const part=o.isMesh&&byName.get(o.name);
   if(part&&o.geometry.attributes.position.count===part.g.attributes.position.count)peer.parts.push({o,g:o.geometry,part,lists:{}});
  });
  peers.add(peer);
  return {dispose(){peers.delete(peer);for(const {lists} of peer.parts)for(const g of Object.values(lists))release(g);}};
 }
 let state='',near=true,hurt=false,reset=-1,clean=0;
 function show(){
  const tier=quality.tier,view=near?'fine':'light',now=tier==='potato'?'potato':tier==='low'?view+(hurt?' hurt':''):'full';
  if(now===state)return;
  state=now;
  for(const part of parts){
   const list=(tier==='potato'?part.potato:tier==='low'?(hurt&&part.body?part.fine:part[view]):null)??part.full;
   // A part that lost a piece keeps its own list (Tools/loose-parts.js).
   const whole=[part.full,part.potato,part.light,part.fine].includes(part.g.index);
   if(whole)part.g.setIndex(list);
   // One list for its shadow in every view of Low (Tools/quality.js carShadowBatches): a new
   // view or a dent makes no new one. Medium and High cast the car as modelled, the arms closed.
   if(part.paint&&tier!=='low'&&tier!=='potato')part.cast??=sealed((part.clean??part.g.attributes).position,part.full);
   part.g.userData.shadowIndex=!whole?undefined:tier==='low'?part.shade:tier==='potato'||part.cast===part.full?undefined:part.cast;
  }
  for(const {mesh,body} of merged){
   mesh.visible=tier==='low'&&view==='light'&&!(hurt&&body);
  }
  for(const {o,g,light,part} of ghosts){
   const list=tier==='low'?part.light:tier==='potato'?part.potato:null;
   if(list)light.setIndex(list);
   o.geometry=list?light:g;
  }
 }
 async function apply(){
  // Potato waits for its lists; Low shows the full car for the moment they take.
  if(quality.tier==='potato'){if(!ready.potato)await prepare('potato');}
  else if(quality.tier==='low')prepare('low');
  show();
 }
 // Each frame, from the final camera.
 function frame(camera,damage){
  for(const peer of peers)peerShow(peer,camera);
  if(quality.tier!=='low')return;
  const d=camera.position.distanceToSquared(car.position);
  near=d<(near?NEAR*1.1:NEAR)**2;
  if(damage){
   if(damage.reset!==reset){reset=damage.reset;clean=damage.serial;}
   hurt=damage.serial>clean;
  }
  show();
 }
 quality.onChange(apply);
 await apply();
 return {frame,dress,parts,get state(){return state;}};
}
