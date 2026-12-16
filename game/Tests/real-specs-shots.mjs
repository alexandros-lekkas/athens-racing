// Proof captures for the real-specs audit: every Z4 is a BMW paint in its own
// finish, the same through the garage, the AI grid and a room. Daylight, 1280x720.
//   node Tests/real-specs-shots.mjs <out dir> garage [high|potato]
//   node Tests/real-specs-shots.mjs <out dir> grid   [high|potato]
//   node Tests/real-specs-shots.mjs <out dir> room   [high|potato] http://127.0.0.1:<port>   (Tests/with-worker.mjs)
// Each car's paint is read back from its material (Tools/car-look.js setPaint
// sets userData.paint) and printed beside the capture names.
import {chromium} from 'playwright';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Z4_PAINTS} from '../Tools/z4-paints.js';
const [out='.scratch/real-specs',what='garage',tier='high',base='']=process.argv.slice(2);
mkdirSync(out,{recursive:true});
const angle=process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'];
const browser=await chromium.launch({args:[...angle,'--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
const size={width:1280,height:720};
const errors=[],t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1).padStart(6),...a);
// A driver who has earned everything, so every paint can be chosen.
const everything={v:2,seeded:true,totals:{distance:254300,runs:31,clean:12},best:312.8,medals:{bronze:1,silver:1,gold:1,author:1},
 seen:['first','bronze','clean3','km50','silver','clean10','km200','gold','author']};
async function load(url,look,name=''){
 const context=await browser.newContext({viewport:size,deviceScaleFactor:1});
 const page=await context.newPage();
 page.setDefaultTimeout(300000);
 page.on('pageerror',e=>{errors.push(name+' '+e.message);console.error(name,e.message);});
 await page.addInitScript(([profile,tier])=>{
  addEventListener('blur',e=>e.stopImmediatePropagation(),true);
  Object.defineProperty(Document.prototype,'hidden',{get:()=>false});
  Object.defineProperty(Document.prototype,'visibilityState',{get:()=>'visible'});
  localStorage.setItem('athens.profile.v1',profile);
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({quality:tier,light:'day',padReady:true}));
 },[JSON.stringify({...everything,look}),tier]);
 await page.goto(url);
 await page.waitForSelector('body[data-ready="1"]',{state:'attached'});
 return page;
}
// Every Z4 body this page draws: [paint id, material type, clearcoat] for the
// player's car and each room car, and the instanced grid's paints.
const bodies=p=>p.evaluate(()=>{
 const out=[];
 window.__debug.scene.traverse(o=>{
  if(!o.isMesh)return;
  for(const m of [o.material].flat())if((m.name==='Z4_CarbonBlack'||m.name==='Room paint')&&!out.some(x=>x.m===m))out.push({m,visible:o.visible});
 });
 const race=window.__race?.fleet?.cars?.filter(c=>c.visible).map(c=>c.paint)??[];
 return {cars:out.map(({m})=>[m.userData.paint??'NONE',m.type,+m.clearcoat.toFixed(3),+m.metalness.toFixed(2),+m.roughness.toFixed(2)]),race};
});
const shot=async(p,name)=>{await p.screenshot({path:join(out,name+'.jpg'),type:'jpeg',quality:88});log('shot',name);};
const page0=base?base+'/play':'file://'+process.cwd()+'/dist/index.html';
const pre=tier==='potato'?'potato-':'';
try{
 if(what==='garage'){
  const p=await load(page0+'#debug&titlewait=60000',{paint:Z4_PAINTS[0].id},'garage');
  await p.waitForTimeout(4000);
  await p.evaluate(()=>window.__debug.game.garage.open());
  await p.waitForTimeout(3000);
  await p.evaluate(()=>window.__debug.game.garage.spin(.75,.25));
  const files=[];
  for(let i=0;i<Z4_PAINTS.length;i++){
   if(i){await p.keyboard.press('ArrowRight');}
   await p.waitForTimeout(2200);
   const b=await bodies(p),id=b.cars[0]?.[0];
   const name=`${pre}garage-${String(i+1).padStart(2,'0')}-${id}`;
   await shot(p,name);files.push({name,id});
   console.log(JSON.stringify({paint:id,material:b.cars[0]}));
  }
  // One sheet of every paint, composed in the browser.
  const sheet=await browser.newPage({viewport:{width:1920,height:Math.ceil(files.length/4)*(270+34)}});
  const cells=files.map(f=>`<figure><img src="data:image/jpeg;base64,${readFileSync(join(out,f.name+'.jpg')).toString('base64')}"><figcaption>${Z4_PAINTS.find(x=>x.id===f.id)?.name??f.id} · ${Z4_PAINTS.find(x=>x.id===f.id)?.finish??''}</figcaption></figure>`).join('');
  await sheet.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(4,480px);font:600 18px system-ui;color:#eee}figure{margin:0}img{width:480px;height:270px;object-fit:cover;object-position:50% 55%;display:block}figcaption{height:34px;line-height:34px;padding-left:10px}</style>${cells}`);
  await sheet.waitForTimeout(500);
  await sheet.screenshot({path:join(out,pre+'garage-sheet.jpg'),type:'jpeg',quality:86,fullPage:true});log('shot',pre+'garage-sheet');
 }
 if(what==='grid'){
  // The race grid of seven (#race): from the player's car at the back as the lights go out.
  let p=await load(page0+'#debug&race=medium&field=7&chase',{paint:'black-sapphire'},'grid');
  await p.waitForTimeout(4000);
  await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.body.dataset.trial==='countdown',null,{polling:100});
  await p.waitForFunction(()=>document.querySelector('#trial-lights:not(.off)'),null,{timeout:120000,polling:100}).catch(()=>{});
  await p.waitForTimeout(1500);
  await shot(p,pre+'grid-1-race-start');
  console.log(JSON.stringify(await bodies(p)));
  await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{polling:50,timeout:120000});
  await p.waitForTimeout(1200);
  await shot(p,pre+'grid-2-race-away');
  await p.context().close();
  // The same instanced cars (#rivalcars: the race's renderer and GRID paints),
  // parked nose on to the player's car, then spread 20-250 m up the road.
  p=await load(page0+'#debug&chase&gate=1&rivalcars=7',{paint:'black-sapphire'},'fleet');
  await p.waitForFunction(()=>window.__fleet,null,{polling:200});
  await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{polling:100,timeout:120000});
  await p.waitForTimeout(2500);
  const park=gaps=>p.evaluate(gaps=>{
   const {drive}=window.__debug,fleet=window.__fleet,s0=drive.s;
   gaps.forEach(([ahead,lane,turn],i)=>{
    const s=s0+ahead,f=drive.at(s),c=drive.axleChord(s),u=drive.laneAt(s)+lane;
    Object.assign(fleet.cars[i],{visible:true,x:f.x-Math.sin(f.yaw)*u,y:f.y+Math.cos(f.yaw)*u,z:c.z,yaw:f.yaw+turn,pitch:turn?-c.pitch:c.pitch,roll:0,steer:0,spin:0,brake:false,lod:-1});
   });
   return fleet.cars.filter(c=>c.visible).map(c=>c.paint);
  },gaps);
  const R=Math.PI;
  console.log('fleet near',JSON.stringify(await park([[11,-2.2,R],[11,2.4,R],[17,-4.4,R],[17,0,R],[17,4.4,R],[24,-2.2,R],[24,2.4,R]])));
  await p.waitForTimeout(2500);
  await shot(p,pre+'grid-3-nose-on');
  console.log('fleet far',JSON.stringify(await park([[20,-1.5,0],[38,1.5,0],[60,-1.5,0],[90,1.5,0],[130,-1.5,0],[180,1.5,0],[250,-1.5,0]])));
  await p.waitForTimeout(2500);
  await shot(p,pre+'grid-4-distance');
  console.log(JSON.stringify(await p.evaluate(()=>window.__fleet.info)));
 }
 if(what==='room'){
  const q=`#debug&chase&quality=${tier}`;
  const host=await load(base+'/play'+q,{paint:'misano-blue'},'Alex');
  await host.waitForSelector('body[data-trial=running]',{state:'attached'});
  await host.keyboard.press('Escape');
  await host.click('#trial-online-pause');
  await host.fill('#peer-name','Alex');
  await host.click('#peer-host');
  await host.waitForSelector('#peer-copy:enabled');
  const code=await host.textContent('#peer-key');
  const guests=[];
  // Niki chose the host's paint: the roster gives Niki the room's fallback BMW paint.
  for(const [name,look] of [['Niki',{paint:'misano-blue',design:'799m',wheels:'jet-black'}],['Georgie',{paint:'san-francisco-red',design:'798m',wheels:'orbit-grey',calipers:'red'}]]){
   const g=await load(base+'/play?room='+code+q,look,name);
   await g.evaluate(()=>window.__debug.game.rooms.open());
   await g.fill('#peer-name',name);
   await g.click('#peer-join');
   await g.waitForSelector('#peer-action:visible');
   await g.click('#peer-action');
   guests.push(g);
  }
  await host.waitForSelector('#peer-action:enabled');
  await host.waitForTimeout(2500);
  for(const [p,n] of [[host,'alex'],[guests[0],'niki'],[guests[1],'georgie']]){
   const rows=await p.locator('#peer-drivers div').evaluateAll(r=>r.map(x=>x.textContent.replace(/(Host|Ready|Waiting|Racing).*$/,'').trim()+'='+x.style.getPropertyValue('--paint')));
   console.log(n,'lobby',JSON.stringify(rows),JSON.stringify(await bodies(p)));
   await shot(p,`${pre}room-lobby-${n}`);
  }
  await host.click('#peer-action');
  for(const p of [host,...guests])await p.waitForSelector('body[data-trial=countdown]',{state:'attached',timeout:120000}).catch(()=>{});
  await host.waitForTimeout(3000);
  for(const [p,n] of [[host,'alex'],[guests[0],'niki'],[guests[1],'georgie']]){await shot(p,`${pre}room-grid-${n}`);console.log(n,'grid',JSON.stringify(await bodies(p)));}
  for(const p of [host,...guests])await p.waitForSelector('body[data-trial=running]',{state:'attached'});
  // Room cars start on the same spot: Niki drives 30 m up the road and Georgie
  // 15 m, then both stop; the host, still on the line, sees both ahead.
  for(const [g,m] of [[guests[0],30],[guests[1],15]]){
   const start=await g.evaluate(()=>window.__debug.drive.s);
   await g.keyboard.down('w');
   await g.waitForFunction(([s,m])=>window.__debug.drive.s>s+m,[start,m],{timeout:45000}).catch(()=>{});
   await g.keyboard.up('w');await g.keyboard.down('s');
  }
  await host.waitForTimeout(4000);
  for(const g of guests)await g.keyboard.up('s');
  await host.waitForFunction(()=>window.__debug.scene.children.filter(o=>o.visible&&o.getObjectByName?.('Body')&&!o.getObjectByName('Steering')).length===2,null,{timeout:30000}).catch(()=>log('rivals not both visible'));
  await shot(host,pre+'room-race-alex');
  console.log('race',JSON.stringify(await bodies(host)));
  await host.evaluate(()=>window.__debug.game.rooms.open());
  await host.click('#peer-retire');
  await host.waitForSelector('#peer-watch:visible');
  await host.click('#peer-watch');
  await host.waitForTimeout(4000);
  await shot(host,pre+'room-spectate-1');
  await host.keyboard.press('ArrowRight');
  await host.waitForTimeout(3000);
  await shot(host,pre+'room-spectate-2');
  console.log('spectate',JSON.stringify(await bodies(host)));
  await host.keyboard.press('ArrowRight');
  await host.waitForTimeout(3000);
  await shot(host,pre+'room-spectate-3');
 }
}finally{await browser.close();}
if(errors.length){console.log('PAGE ERRORS\n'+errors.join('\n'));process.exitCode=1;}
console.log('real-specs shots done',what,tier);
