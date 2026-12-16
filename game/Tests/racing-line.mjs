// The racing line (Settings › Driving › Racing line).
//   node Tests/racing-line.mjs --unit     geometry, ring buffer and colouring, no browser (npm test)
//   node Tests/racing-line.mjs            in the game on a GPU (Chromium with --use-angle=gl;
//                                         SOFT=1 for SwiftShader): switches the line on in the
//                                         menu, drives, and reads the drawn frame on the road
//                                         ahead in the chase and cockpit views, then with it off.
import assert from 'node:assert/strict';
import * as T from 'three';
import {racingLineView,lineEnvelope,stationAt} from '../Tools/racing-line-a.js';
import {SETTINGS,DEFAULTS} from '../Tools/settings.js';

if(process.argv.includes('--unit')){
  // The option is listed on the Driving page and off by default.
  const row=SETTINGS.find(r=>r.id==='line');
  assert.ok(row&&!row.hidden&&row.page==='driving','Racing line listed in Settings › Driving');
  assert.equal(DEFAULTS.line,'off','off by default');

  // A straight road climbing at 5 %, the line 1.5 m right of the centre, racing
  // pace 30 m/s with a 12 m/s bend at 600 m.
  const drive={length:1200,at:s=>({x:s,y:0,z:.05*s,yaw:0,grade:.05})};
  const n=601,speed=new Float32Array(n).fill(30),offset=new Float32Array(n).fill(1.5);
  for(let j=290;j<=310;j++)speed[j]=12;
  const line={from:0,to:1200,step:2,n,speed,offset,at(s,out={}){out.offset=1.5;out.heading=0;out.speed=30;return out;}};
  const env=lineEnvelope(line);
  assert.ok(env.need[200]===30&&env.need[300]===12&&env.need[280]<30&&env.need[280]>12,'envelope brakes into the bend');
  assert.ok(env.brake[285]>4&&Math.abs(env.brake[200])<1e-6&&env.brake[305]<=0,'braking only on the way in');
  const st=stationAt(100,{line,drive,envelope:env},new Float32Array(10));
  assert.ok(Math.abs(st[8])<1e-6&&Math.abs(st[9]-1)<1e-6,'across the line: unit, towards the left edge');
  assert.ok(Math.abs(st[1]-(5+.035))<1e-4&&st[1]===st[4],'on the route height plus the lift, level across');
  assert.ok(Math.abs((st[2]+st[5])/2-1.5)<1e-4&&Math.abs(Math.abs(st[2]-st[5])-.8)<1e-4,'0.8 m wide around the line');

  const scene=new T.Scene(),settings={line:'on'};
  const view=racingLineView(scene,{drive,settings,aids:{line}});
  const g=view.mesh.geometry,P=g.attributes.position,S=g.attributes.station;
  assert.equal(view.mesh.material.side,T.FrontSide,'front faces only: one draw call');
  view.update({s:100,speed:20},1/60,'menu');
  assert.equal(view.mesh.material.visible,false,'not drawn outside a run');
  view.update({s:100,speed:20},1/60,'running');
  assert.equal(view.mesh.material.visible,true,'drawn in a run with the setting on');
  // Every quad faces up, and the stations ahead are where the route is.
  const idx=g.index.array,a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  let up=0,quads=0;
  for(let i=0;i<idx.length;i+=3){
    a.fromBufferAttribute(P,idx[i]);b.fromBufferAttribute(P,idx[i+1]);c.fromBufferAttribute(P,idx[i+2]);
    const nrm=b.clone().sub(a).cross(c.clone().sub(a));
    if(nrm.length()<1e-6)continue;
    quads++;if(nrm.y>0)up++;
  }
  // The seam closing the ring runs backwards (newest to oldest): two triangles.
  assert.ok(quads>300&&up>=quads-2,'faces up: '+up+'/'+quads);
  let ahead=0;
  for(let v=0;v<P.count;v++){
    const s=S.getX(v);
    if(s<100||s>350)continue;
    ahead++;
    assert.ok(Math.abs(P.getY(v)-(.05*s+.035))<1e-3&&Math.abs(P.getX(v)-s)<1e-3,'station '+s+' on the route');
  }
  assert.ok(ahead>=2*120,'stations cover the drawn length: '+ahead/2);
  // Driving on writes only the new stations.
  P.clearUpdateRanges();S.clearUpdateRanges();
  view.update({s:101.2,speed:20},1/60,'running');
  view.update({s:102.4,speed:20},1/60,'running');
  const uploaded=P.updateRanges.reduce((t,r)=>t+r.count,0);
  assert.ok(uploaded<=2*6,'a frame or two at speed uploads one station: '+uploaded+' floats');
  // Braking zone: at 30 m/s it begins before the bend and ends at it.
  const u=view.mesh.material.uniforms;
  view.update({s:450,speed:30},1/60,'running');
  assert.equal(u.lineS.value,450);assert.equal(u.lineSpeed.value,30);assert.equal(u.lineFar.value,200);
  const samples=view.debug.sample([20,100,140,170]);
  assert.ok(samples[0].heat<.1,'green well before the bend');
  assert.ok(samples.slice(1).some(x=>x.heat>.5),'red into the bend: '+samples.map(x=>x.heat.toFixed(2)));
  assert.ok(view.debug.brakeFrom>40&&view.debug.brakeFrom<150,'braking from '+view.debug.brakeFrom+' m');
  // Slow, there is nothing to brake for until much later.
  view.update({s:450,speed:12},1/60,'running');
  assert.equal(view.debug.brakeFrom,-1,'no braking at the bend speed');
  // A restart far behind rewrites the ring once.
  P.clearUpdateRanges();
  view.update({s:0,speed:0},1/60,'countdown');
  assert.equal(P.updateRanges.reduce((t,r)=>t+r.count,0),192*6,'restart rewrites the ring');
  // Off: invisible, nothing updated.
  settings.line='off';
  P.clearUpdateRanges();
  view.update({s:460,speed:30},1/60,'running');
  assert.equal(view.mesh.material.visible,false,'off draws nothing');
  assert.equal(P.updateRanges.length,0,'off updates nothing');
  // Main view only: hidden in offscreen passes (mirrors, probe).
  settings.line='on';view.update({s:460,speed:30},1/60,'running');
  scene.onBeforeRender(null,scene,null,{});assert.equal(view.mesh.visible,false,'not in a mirror pass');
  scene.onBeforeRender(null,scene,null,null);assert.equal(view.mesh.visible,true,'in the main pass');
  console.log('racing line unit ok');
  process.exit(0);
}

const {launch,openGame,ready,drive}=await import('./racing-line-page.mjs');
const browser=await launch();
const errors=[];
// Paint classes: the line's green, amber or red over grey asphalt.
const green=([r,g,b])=>g-r>14&&g-b>4;
const warm=([r,g,b])=>r-b>40&&r-g>12;
const paint=c=>green(c)||warm(c);

// Day, no line saved: the test switches it on in the menu.
const {page}=await openGame(browser,{store:{'vouliagmeni.settings.v1':{light:'day'}},hash:'&chase',errors});

// Settings › Driving › Racing line: Off, then On, and it is saved.
const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vouliagmeni.settings.v1')||'{}').line??'off');
assert.equal(await saved(),'off','starts off');
await page.click('#trial-open');
await page.click('[data-page=driving]');
const row=page.locator('#trial-settings .row[data-id=line]');
assert.ok(await row.isVisible(),'Racing line row shown in Settings › Driving');
await row.click();
assert.equal(await saved(),'on','switched on and saved');
// It survives a reload.
await page.reload();
await ready(page);
assert.equal(await page.evaluate(()=>window.__debug.settings.line),'on','still on after a reload');

await drive(page,20);
// Out along the first straight.
await page.waitForFunction(()=>__debug.drive.s-(__debug.drive.startS??0)>=260,null,{timeout:120000});

const ds=[14,17,20,23,26,29,32,36,40,44];
async function measure(view){
  const all=[];
  for(let k=0;k<4;k++){all.push(...await page.evaluate(ds=>window.readLine(ds,3),ds));await page.waitForTimeout(250);}
  const hit=all.filter(x=>paint(x.rgb)).length;
  console.log(view,'samples',all.length,'paint',hit,'e.g.',JSON.stringify(all.slice(0,4)));
  return {n:all.length,hit};
}
// How far ahead it still reads (logged, not asserted: trees and traffic hide the far road).
async function profile(view){
  const far=[60,80,100,130],all=[];
  for(let k=0;k<3;k++){all.push(...await page.evaluate(ds=>window.readLine(ds,2),far));await page.waitForTimeout(200);}
  console.log(view,'far',far.map(d=>{const at=all.filter(x=>x.d===d);return d+' m '+at.filter(x=>paint(x.rgb)).length+'/'+at.length;}).join(', '));
}
const results={};
for(const view of ['chase','cockpit']){
  if(view==='cockpit'){await page.keyboard.press('KeyC');await page.waitForTimeout(800);}
  // The eye's distance from the car: metres behind in chase, inside it in the cockpit.
  const eye=await page.evaluate(()=>{const c=__debug.camera.position,p=__debug.drive.pose();return Math.hypot(c.x-p.x,c.z-p.y);});
  assert.ok(view==='chase'?eye>3:eye<1.5,view+' view (eye '+eye.toFixed(1)+' m from the car)');
  await page.screenshot({path:`.scratch/racing-line-test-${view}-on.jpg`,quality:80});
  const on=await measure(view+' on');
  await profile(view+' on');
  await page.evaluate(()=>{window.__debug.settings.line='off';});
  await page.waitForTimeout(300);
  await page.screenshot({path:`.scratch/racing-line-test-${view}-off.jpg`,quality:80});
  const off=await measure(view+' off');
  await page.evaluate(()=>{window.__debug.settings.line='on';});
  await page.waitForTimeout(300);
  results[view]={on,off};
}
await page.evaluate(()=>window.bot.stop());
await browser.close();
for(const [view,{on,off}] of Object.entries(results)){
  assert.ok(on.n>=20,view+': enough samples on the road ahead ('+on.n+')');
  assert.ok(on.hit/on.n>=.6,view+': line paint on the road ahead with the line on ('+on.hit+'/'+on.n+')');
  assert.ok(off.hit/Math.max(1,off.n)<=.1,view+': no line paint with it off ('+off.hit+'/'+off.n+')');
}
assert.deepEqual(errors,[],'no page errors');
console.log('racing line browser ok',JSON.stringify(Object.fromEntries(Object.entries(results).map(([k,v])=>[k,{on:v.on.hit+'/'+v.on.n,off:v.off.hit+'/'+v.off.n}]))));
