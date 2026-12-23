// Three browsers in one room against a local Worker: two choose the same
// paint, one another. Every client must show the same three distinct cars:
// one of the two blue cars takes the room paint. Their three sets of rims
// must still be independently identifiable on all clients.
// Usage: node Tests/garage-rooms.mjs http://127.0.0.1:<port>  (see Tests/with-worker.mjs)
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {Z4_PAINTS} from '../Tools/z4-paints.js';
const HEX=Object.fromEntries(Z4_PAINTS.map(p=>[p.id,p.hex]));
const idOf=hex=>Z4_PAINTS.find(p=>p.hex===hex)?.id;
const base=process.argv[2]||process.env.WORKER;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-background-timer-throttling']});
const errors=[];
const profile=look=>JSON.stringify({v:1,seeded:true,totals:{distance:60000,runs:5,clean:3},best:330,medals:{bronze:1,silver:1,gold:1},look});
async function load(url,look){
 const page=await browser.newPage({viewport:{width:960,height:540}});
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
 await page.addInitScript(v=>localStorage.setItem('athens.profile.v1',v),profile(look));
 await page.goto(url);
 await page.waitForSelector('body[data-ready="1"]',{state:'attached'});
 return page;
}
// Body paints this page draws (BMW paint ids, Tools/car-look.js setPaint): its own car, and each rival copy's.
const cars=p=>p.evaluate(()=>{
 const out={rivals:[],wheels:[]};
 for(const o of window.__debug.scene.children){
  const body=o.getObjectByName?.('Body');if(!body)continue;
  let paint=null;body.traverse(m=>{if(m.isMesh&&(m.material.name==='Z4_CarbonBlack'||m.material.name==='Room paint'))paint??=m.material;});
  if(!paint)continue;
  const hub=o.getObjectByName('Wheel_FL');
  out.wheels.push(hub.children[0].geometry.name.split('/').slice(0,2).join('/'));
  if(paint.type!=='MeshPhysicalMaterial'||!paint.userData.paint)out.flat=true;
  if(o.getObjectByName('Steering'))out.own=paint.userData.paint;else if(o.visible!==false)out.rivals.push(paint.userData.paint);
 }
 out.rivals.sort();return out;});
const swatches=p=>p.locator('#peer-drivers div:not(.state)').evaluateAll(rows=>rows.map(r=>r.textContent.replace(/(Host|Ready|Waiting|Racing).*$/,'').replace(/ \(you\)|You$/,'').trim()+'='+r.style.getPropertyValue('--paint')).sort());
try{
 const host=await load(base+'/play#norender&debug',{paint:'misano-blue'});
 await host.waitForSelector('body[data-trial=running]',{state:'attached'});
 await host.keyboard.press('Escape');
 await host.click('#trial-online-pause');
 await host.fill('#peer-name','Alex');
 await host.click('#peer-host');
 await host.waitForSelector('#peer-copy:enabled');
 const code=await host.textContent('#peer-key');
 const guests=[];
 for(const [name,look] of [['Niki',{paint:'misano-blue',design:'799m',wheels:'jet-black'}],['Georgie',{paint:'san-francisco-red',design:'798m',wheels:'orbit-grey',calipers:'red'}]]){
  const g=await load(base+'/play?room='+code+'#norender&debug',look);
  await g.fill('#peer-name',name);
  await g.click('#peer-join');
  await g.waitForSelector('#peer-action:visible');
  await g.click('#peer-action');
  guests.push(g);
 }
 await host.waitForSelector('#peer-action:enabled');
 const lists=await Promise.all([host,...guests].map(swatches));
 console.log(lists[0]);
 for(const l of lists)assert.deepEqual(l,lists[0],'every client lists the same colours');
 assert.equal(new Set(lists[0].map(x=>x.split('=')[1])).size,3,'three distinct colours');
 assert.ok(lists[0].some(x=>x.startsWith('Alex')&&x.endsWith(HEX['misano-blue'])),'host keeps Misano Blue');
 assert.ok(lists[0].some(x=>x.startsWith('Georgie')&&x.endsWith(HEX['san-francisco-red'])),'San Francisco Red kept');
 assert.ok(!lists[0].some(x=>x.startsWith('Niki')&&x.endsWith(HEX['misano-blue'])),'the second Misano Blue drives the room paint');
 await host.click('#peer-action');
 for(const p of [host,...guests])await p.waitForSelector('body[data-trial=running]',{state:'attached'});
 // The three Z4s start at the same point. Identical inputs keep them
 // within the 4.7 m overlap exclusion. Space them out by road distance
 // and wait for both remote poses to be visible on each client.
 for(const p of [host,guests[0]]){
  const start=await p.evaluate(()=>window.__debug.drive.s);
  await p.keyboard.down('w');
  await p.waitForFunction(s=>window.__debug.drive.s>s+12,start,{timeout:45000});
 }
 await Promise.all([host,...guests].map(p=>p.waitForFunction(()=>{
  const rivals=window.__debug.scene.children.filter(o=>o.visible&&!o.getObjectByName('Steering')&&
   o.getObjectByName('Wheel_FL')?.children[0]?.material?.name==='Wheel finishes');
  return rivals.length===2;
 },null,{timeout:30000})));
 const seen=await Promise.all([host,...guests].map(cars));
 console.log(JSON.stringify(seen));
 const niki=lists[0].find(x=>x.startsWith('Niki')).split('=')[1];
 assert.equal(seen[1].own,idOf(niki),'Niki\'s own car shows the room paint too');
 assert.ok(seen.every(s=>!s.flat),'every car in a physical paint');
 assert.deepEqual([seen[0].own,...seen[0].rivals].map(id=>Z4_PAINTS.find(p=>p.id===id)?.hex).sort(),lists[0].map(x=>x.split('=')[1]).sort(),'each car is the colour beside its name');
 for(let i=0;i<3;i++){
  const all=[seen[i].own,...seen[i].rivals].sort();
  assert.deepEqual(seen[i].wheels.sort(),['798m/orbit-grey','799m/jet-black','standard/cerium-grey']);
  assert.equal(all.length,3,'each client draws three cars');
  assert.deepEqual(all,[seen[0].own,...seen[0].rivals].sort(),'same cars on every client');
 }
 assert.deepEqual(errors,[]);
 console.log('PASS room looks: own paints kept, duplicate falls back, same on every client');
}finally{await browser.close();}
