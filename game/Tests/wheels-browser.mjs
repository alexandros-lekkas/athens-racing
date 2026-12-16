// Run in game after packing. Count actual colour-pass submissions on the
// player car, excluding probes, reflected views, the ghost and shadow maps.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const out=process.argv[2]??'.scratch/wheels';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({args:process.platform==='win32'?
 ['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const p=await browser.newPage({viewport:{width:1280,height:720}});
p.setDefaultTimeout(240000);
const errors=[];
p.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,600));});
const shot=name=>p.screenshot({path:out+'/'+name+'.jpg',quality:92});
async function open(){
 await p.waitForSelector('body[data-ready="1"]',{state:'attached'});
 console.log(await p.evaluate(()=>quality.gpu));
 await p.evaluate(()=>window.__debug.game.garage.open());
 await p.locator('.gx-tab',{hasText:'Wheels'}).click();
 await p.waitForTimeout(2400);
}
async function measure(){
 const result=await p.evaluate(async()=>{
  const {scene,renderer,camera}=window.__debug;
  const car=scene.children.find(o=>o.getObjectByName('Steering'));
  const byWheel={},parts=new Map();
  for(const name of ['FL','FR','RL','RR']){
   const w=car.getObjectByName('Wheel_'+name);
   const row=byWheel[name]={calls:0,tris:0};
   w.traverse(o=>parts.set(o,row));
  }
  const draw=renderer.renderBufferDirect;
  renderer.renderBufferDirect=function(c,s,g,m,o,group){
   const row=parts.get(o),before=this.info.render;
   const {calls,triangles}=before;
   draw.call(this,c,s,g,m,o,group);
   if(row&&c===camera){row.calls+=before.calls-calls;row.tris+=before.triangles-triangles;}
  };
  await new Promise(requestAnimationFrame);
  renderer.renderBufferDirect=draw;
  return {tier:quality.tier,byWheel};
 });
 console.log(JSON.stringify(result));
 return result;
}
try{
 await p.addInitScript(()=>{
  if(!localStorage.getItem('athens.profile.v1'))localStorage.setItem('athens.profile.v1',JSON.stringify({v:1,seeded:true,look:{paint:'crimson'}}));
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({quality:'high',light:'golden',padReady:true}));
 });
 await p.goto(pathToFileURL('dist/index.html').href+'#debug&titlewait=60000&chase');
 await open();
 for(const tier of ['high','low','potato']){
  await p.evaluate(t=>quality.set(t),tier);
  await p.waitForTimeout(2500);
  await measure();await shot(tier);
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
