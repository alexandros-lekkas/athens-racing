// Parts of the world that arrive while the title view waits for its shaders must not stop the page loading.
import assert from 'node:assert/strict';
import * as T from 'three';
import {warmer} from '../Tools/quality.js';

const scene=new T.Scene(),road=new T.Group();scene.add(road);
const box=(name,x)=>{const m=new T.Mesh(new T.BoxGeometry(2,2,2),new T.MeshStandardMaterial({name}));m.name=name;m.position.set(x,0,0);m.updateMatrixWorld();return m;};
road.add(box('Course asphalt 0',5),box('Street furniture 0',12));
let target=null,compiled=0;const links=[];
const renderer={
 extensions:{has:()=>true},info:{programs:[],memory:{geometries:0,textures:0},render:{}},shadowMap:{},properties:{get:()=>({})},
 getRenderTarget:()=>target,setRenderTarget(t){target=t;},render(){},
 getScissorTest:()=>false,getScissor:v=>v,setScissorTest(){},setScissor(){},initTexture(){},
 // Links finish only when the test says so.
 compileAsync(){compiled++;return new Promise(r=>links.push(r));},
};
const points=Array.from({length:200},(_,i)=>[i*2,0,0]);
const settings={small:1e3,view:1e4,dressing:1e3,town:1e3,mirror:{},probeCull:{},dynamicShadows:false};
const warm=warmer({renderer,scene,camera:new T.PerspectiveCamera(),road,course:{points},control:{settings,tier:'low'},environment:()=>null,target:{texture:{type:T.UnsignedByteType,colorSpace:''},samples:0},stats:null});

let ended=false,late=0;
const title=warm.title(0,{capture(){}}).then(()=>{ended=true;});
const turn=()=>new Promise(r=>setTimeout(r,5));
for(let i=0;i<400&&!ended;i++){
 await turn();
 // The screen programs are waiting: rivals, relief or people arrive now.
 if(compiled&&late<1&&links.length){road.add(box('Late part '+late,20+late));assert.equal(warm.rescan(),1);late++;await turn();}
 while(links.length)links.shift()();
}
await title;
assert.ok(ended,'the title view becomes ready');
assert.equal(late,1,'a part arrived during the wait');
assert.ok(warm.report.titleNames.every(n=>!n.includes('NaN')));
// The late parts still get their own turn afterwards.
assert.equal(warm.done,false);
assert.ok(warm.jobs.some(j=>j.unit.object.name==='Late part 0'));
// A part that arrives after the title stays out of every picture until its programs have linked and its buffers are in.
const last=box('Cut bank',30);road.add(last);assert.equal(warm.rescan(),1);
assert.equal(last.layers.mask,0,'held');
for(let i=0;i<400&&warm.held;i++){
 warm.frame(0,'gate');await turn();
 if(i<20)assert.equal(last.layers.mask,0,'still held while its programs link');
 else while(links.length)links.shift()();
}
assert.equal(warm.held,0);assert.equal(last.layers.mask,1,'shown once ready');
console.log('PASS title view with late parts');
