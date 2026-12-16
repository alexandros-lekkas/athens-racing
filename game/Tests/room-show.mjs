// Spectating without a browser: roomShow with a stand-in page. A spectator watching a driver
// who then retires or leaves moves on to the leader of those still racing; a finisher is kept
// for a moment (seen over the line) and then left too. The last racer is never left.
//   node Tests/room-show.mjs
import assert from 'node:assert/strict';
import {roomShow} from '../Tools/room-show.js';

// The few DOM pieces roomShow touches: elements that accept anything and hold their text.
function element(){
  const el={children:[],dataset:{},style:{setProperty(){}},classList:{add(){},remove(){},toggle(){}},hidden:false,textContent:'',innerHTML:'',
    querySelector:()=>element(),querySelectorAll:()=>[],insertAdjacentHTML(){},append(...k){el.children.push(...k);},
    addEventListener(){},setAttribute(){},matches:()=>false};
  return el;
}
globalThis.document={createElement:element,body:element(),documentElement:{hasAttribute:()=>false}};
globalThis.addEventListener=()=>{};
let clockMs=0;
globalThis.performance={now:()=>clockMs};
class V{constructor(){this.x=this.y=this.z=0;}set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}clone(){return new V().copy(this);}
  copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;}lerp(v,k){this.x+=(v.x-this.x)*k;this.y+=(v.y-this.y)*k;this.z+=(v.z-this.z)*k;return this;}project(){return this;}}
const cam={position:new V(),fov:56,updateProjectionMatrix(){},lookAt(){},updateMatrixWorld(){}};

// A room: me (retired, watching), Niki and Georgie. Every car keeps sending poses, a parked one included.
function setup(){
  const players=[{id:'me',name:'Alexandros',paint:0,retired:true},{id:'n',name:'Niki',paint:1},{id:'g',name:'Georgie',paint:2}];
  const s={n:300,g:280}; // Niki leads (pushed up the road on the grid, in the case that found this)
  const r={round:'r1',id:'me',players,done:false,live:true,spectator:false,now:()=>clockMs};
  const tracks={has:id=>id in s,at:id=>id in s?{x:s[id],y:0,z:0,yaw:0,s:s[id],stale:false,flags:0}:null};
  const show=roomShow({panel:element(),trial:{roomOpen(){},view:null,game:{},settings:{}},T:{Vector3:V},tracks,room:()=>r,cars:()=>new Map(),course:null});
  const tick=(seconds=0)=>{clockMs+=seconds*1000;show.camera(cam,1/60);};
  return {show,players,tick};
}
{
  const {show,players,tick}=setup();
  show.watch();tick();
  assert.equal(show.watching,'n','the leader is watched first');
  players[1].retired=true;tick();
  assert.equal(show.watching,'g','a driver who retires is left for the one still racing');
}
{
  const {show,players,tick}=setup();
  show.watch();tick();
  players[1].away=true;tick();
  assert.equal(show.watching,'g','a driver who leaves is left too');
}
{
  const {show,players,tick}=setup();
  show.watch();tick();
  players[1].time=402.4;tick(.5);
  assert.equal(show.watching,'n','a finisher is kept over the line');
  tick(5);
  assert.equal(show.watching,'g','then the camera moves to the driver still racing');
}
{
  const {show,players,tick}=setup();
  show.watch('g');tick();
  players[1].retired=true;tick(10);
  assert.equal(show.watching,'g','watching the only racer: nothing changes');
  players[2].time=500;tick(10);
  assert.equal(show.watching,'g','the last finisher is not left for nobody');
}
console.log('PASS spectating moves on from a driver who retires, leaves or has finished, and keeps the last one');
