// Visual review of the packed car on the grid. From game after packing:
// node Tests/tyres.mjs .scratch/tyres [--road] [--video]
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {autopilot} from '../Tools/lap.js';
import {WHEEL_OPTIONS} from '../Tools/car-look.js';
const out=process.argv[2]??'.scratch/tyres',road=process.argv.includes('--road');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({args:['--ignore-gpu-blocklist','--use-angle=gl']});
const p=await browser.newPage({viewport:{width:1280,height:720}});
p.setDefaultTimeout(150000);
const errors=[];
p.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
p.on('console',m=>{if(m.type()==='error'){console.error(m.text().slice(0,1600));errors.push(m.text());}});
const file=(name,url)=>writeFileSync(out+'/'+name+'.jpg',Buffer.from(url.split(',')[1],'base64'));
async function garage(i){
 const w=WHEEL_OPTIONS[i];
 await p.evaluate(()=>window.__debug.game.garage.open());
 await p.locator('.gx-tab',{hasText:'Wheels'}).click();
 await p.locator('#trial-garage .gx-chip[data-i="'+i+'"]').evaluate(o=>o.click());
 await p.evaluate(()=>window.__debug.game.garage.spin(.06));
 await p.waitForTimeout(1500);
 await p.screenshot({path:out+'/'+w.design+'-garage.jpg',quality:95});
 const mounted=await p.evaluate(()=>{
  const {scene,renderer,camera}=window.__debug;
  const car=scene.children.find(o=>o.getObjectByName('Steering'));
  const hub=car.getObjectByName('Wheel_FR');
  const render=renderer.render;
  window.restore=()=>{renderer.render=render;};
  // Right side catches the daylight. Show the front on steering lock.
  // Use the same camera, environment, car and lighting as the Garage.
  window.view='front';
  window.tyreFrames={};
  renderer.render=function(s,c){
   if(c!==camera||s!==scene||this.getRenderTarget()||this.getScissorTest())return render.apply(this,arguments);
   const local=(x,y,z)=>car.position.clone().set(x,y,z).applyQuaternion(car.quaternion).add(car.position);
   const rear=view==='rear',run=view==='road',wide=view==='wide';
   const yaw=hub.rotation.y;
   if(view==='front')hub.rotation.y=-.44;
   const [eye,aim,fov]=rear?[[-1.92,.155,1.35],[-1.30,.31,.90],51]:
    view==='inner'?[[-2.13,.135,-1.5],[-1.3,.3,-.9],42]:
    wide?[[3.2,.93,-3.95],[.68,.6,-.78],31]:
    run?[[2.22,.39,2.12],[1.24,.36,.82],35]:
    [[1.95,.395,1.99],[1.28,.341,.866],36];
   c.position.copy(local(...eye));c.lookAt(local(...aim));c.fov=fov;c.updateProjectionMatrix();
   const result=render.apply(this,arguments);
   if(window.snap){
    tyreFrames[snap]=this.domElement.toDataURL('image/jpeg',.96);
    window.snap=null;
   }
   if(window.record)record(this.domElement);
   hub.rotation.y=yaw;
   return result;
  };
  return hub.children[0].geometry.name;
 });
 console.log('Garage',mounted);
 assert.equal(mounted,[w.design,w.id,'F',false].join('/'));
 const still=async view=>{
  await p.evaluate(v=>{window.view=v;window.snap=v;},view);
  await p.waitForFunction(()=>!window.snap);
  return p.evaluate(v=>tyreFrames[v],view);
 };
 for(const view of ['front','rear','side','inner'])file(w.design+'-'+view,await still(view));
 if(i===3){
  await p.evaluate(()=>quality.set('potato'));await p.waitForTimeout(1200);
  file('potato',await still('front'));
  await p.evaluate(()=>quality.set('high'));await p.waitForTimeout(1200);
 }
 if(road)await drive(w.design);
 await p.evaluate(()=>window.restore());
 await p.keyboard.press('Escape');
 if(road){await p.locator('#trial-quit').click();await p.locator('#trial-erase').click();}
}
async function drive(name){
 await p.keyboard.press('Escape');
 await p.locator('#trial-start').click();
 await p.waitForFunction(()=>document.body.dataset.trial==='running');
 // Advance the real game callback at fixed timestamps for repeatable
 // stills. Slow the opening seconds of the clip to inspect the rotation.
 const video=name==='799m'&&process.argv.includes('--video');
 await p.evaluate(()=>{
  window.view='road';
  const raf=window.requestAnimationFrame;
  const {renderer}=window.__debug,render=renderer.render;
  renderer.render=function(){
   const result=render.apply(this,arguments);
   if(arguments[1]===window.__debug.camera&&!this.getScissorTest()&&!this.getRenderTarget()){
    renderer.render=render;
    window.requestAnimationFrame=fn=>{window.advance=fn;return 1;};
    window.resume=()=>{window.requestAnimationFrame=raf;raf(advance);delete window.advance;};
   }
   return result;
  };
 });
 await p.waitForFunction(()=>window.advance!==undefined,null,{polling:50});
 await p.addScriptTag({content:'window.pilot='+autopilot.toString()});
 await p.keyboard.down('w');
 const result=await p.evaluate(async video=>{
  const {drive,scene}=window.__debug;
  const hub=scene.children.find(o=>o.getObjectByName('Steering')).getObjectByName('Wheel_FR');
  const shots=[],chunks=[];
  let encoder,clock=performance.now(),frame=0,problem;
  if(video){
   encoder=new VideoEncoder({output:chunk=>{
    const a=new Uint8Array(chunk.byteLength);chunk.copyTo(a);
    let s='';for(let j=0;j<a.length;j+=32768)s+=String.fromCharCode(...a.subarray(j,j+32768));
    chunks.push(btoa(s));
   },error:e=>{problem=e.message;}});
   encoder.configure({codec:'vp09.00.31.08',width:1280,height:720,bitrate:4500000,framerate:25});
   window.record=canvas=>{
    const f=new VideoFrame(canvas,{timestamp:frame*40000});
    encoder.encode(f,{keyFrame:frame%75===0});f.close();
   };
  }
  // Steer down the boulevard with the existing lap controller, keeping
  // the real throttle, suspension and spin. W alone runs into the median.
  const pad={connected:true,mapping:'standard',index:0,axes:[0,0,0,0],
   buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
  const getPads=navigator.getGamepads;
  navigator.getGamepads=()=>[pad];
  const speeds=[70,118];
  for(;frame<(video?375:280);frame++){
   const {steer}=pilot(drive);
   pad.axes[0]=Math.sign(steer)*(.12+.88*Math.min(1,Math.abs(steer)));
   const speed=drive.speed*3.6;
   if(speed>=speeds[0]){
    const target=speeds.shift();
    window.view=target===70?'wide':'road';window.snap=String(target);
    shots.push([target,speed,hub.rotation.z]);
   }else if(video)window.view=frame<158?'rear':frame<190||frame>316?'road':'wide';
   advance(clock+=video&&frame<188?5:40);
   if(frame%12===0)await new Promise(r=>setTimeout(r,1));
   if(problem)throw Error(problem);
   if(!video&&!speeds.length)break;
  }
  navigator.getGamepads=getPads;
  window.record=null;
  if(video){await encoder.flush();encoder.close();}
  return {shots,chunks,near:tyreFrames['70'],fast:tyreFrames['118'],tier:quality.tier};
 },video);
 await p.keyboard.up('w');
 console.log(name,result.tier,result.shots,result.chunks.length);
 assert.equal(result.shots.length,2);
 file(name+'-70',result.near);file(name+'-speed',result.fast);
 if(video){
  // Raw VP9 in IVF. Remux with ffmpeg -i pull-away.ivf -c copy pull-away.webm
  assert.equal(result.chunks.length,375);
  const header=Buffer.alloc(32);header.write('DKIF');header.writeUInt16LE(32,6);header.write('VP90',8);
  header.writeUInt16LE(1280,12);header.writeUInt16LE(720,14);
  header.writeUInt32LE(25,16);header.writeUInt32LE(1,20);header.writeUInt32LE(375,24);
  const parts=[header];
  for(const [i,s] of result.chunks.entries()){
   const bytes=Buffer.from(s,'base64'),h=Buffer.alloc(12);
   h.writeUInt32LE(bytes.length);h.writeUInt32LE(i,4);parts.push(h,bytes);
  }
  writeFileSync(out+'/pull-away.ivf',Buffer.concat(parts));
 }
 await p.evaluate(()=>window.resume());
}
try{
 await p.addInitScript(()=>{
  localStorage.setItem('athens.profile.v1',JSON.stringify({
   v:1,seeded:true,totals:{distance:258000,runs:28,clean:14},best:312.5,
   medals:{bronze:1,silver:1,gold:1,author:1},seen:['first','bronze','clean3','km50','silver','clean10','km200','gold','author'],
   look:{paint:'san-francisco-red',calipers:'blue',design:'standard',wheels:'ferric-grey'}}));
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({quality:'high',resolution:'native',light:'day',padReady:true}));
 });
 await p.goto(pathToFileURL('dist/index.html').href+'#debug&titlewait=60000&chase');
 await p.waitForSelector('body[data-ready="1"]',{state:'attached'});
 console.log(await p.evaluate(()=>quality.gpu));
 for(const i of [3,5])await garage(i);
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
