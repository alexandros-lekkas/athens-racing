// Screenshots and car cost for the garage lane's hill climb (Tools/garage.js).
// Usage: node Tests/garage-shots.mjs <out dir> [states...]
//   Runs dist/index.html in headless Chrome. GPU=1 uses the installed Chrome on
//   its own GPU (Georgie's PC), else Playwright's Chromium on SwiftShader.
// Prints one JSON line per state: car draw calls and triangles by tier.
import {chromium} from 'playwright';
import {mkdirSync,existsSync} from 'node:fs';
const out=process.argv[2]||'.scratch/garage-shots';mkdirSync(out,{recursive:true});
const only=process.argv.slice(3);
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const gpu=process.env.GPU==='1'&&existsSync(chrome);
// On Windows draw through ANGLE's GL backend: its Direct3D 11 default has no
// parallel shader compile and stalls seconds a frame while warming up.
const b=await chromium.launch(gpu?{executablePath:chrome,args:['--headless=new','--ignore-gpu-blocklist','--enable-gpu','--use-angle=gl']}:
 process.platform==='win32'?{args:['--ignore-gpu-blocklist','--use-angle=gl']}:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const SIZES={desktop:[1920,1080],laptop:[1366,768],phone:[390,844]};
// Each state: size, tier, setup (run in the page after load), optional storage.
// A returning driver: a gold-medal best, recent runs, 60 km driven.
const veteran={'vouliagmeni.lomvarda.v1.10307':JSON.stringify([105,215,331.4]),
 'vouliagmeni.history.v1.10307':JSON.stringify([{time:420.5,date:1,impacts:3,hits:6},{time:331.4,date:2,impacts:0,hits:0},{time:352,date:3,impacts:0,hits:0}]),
 'athens.profile.v1':JSON.stringify({v:1,seeded:true,totals:{distance:61200,runs:6,clean:3},best:331.4,medals:{bronze:1,silver:1,gold:1},seen:['first','bronze','clean3','km50','silver','gold'],look:{paint:'aegean',finish:'metallic',wheels:'black',calipers:'yellow',tint:'light',plate:'IKA 2026'}}),
 'vouliagmeni.name.v1':'Alexandros'};
const open=()=>window.__debug.game.garage.open();
const pad=()=>{window.__debug.game.garage.open();document.querySelector('#trial').dataset.input='pad';};
const STATES=(globalThis.GARAGE_STATES??[
 {name:'title',size:'desktop'},
 {name:'title-laptop',size:'laptop'},
 {name:'title-phone',size:'phone',touch:true},
 {name:'title-potato',size:'laptop',quality:'potato'},
 {name:'garage',size:'desktop',setup:open},
 {name:'garage-laptop',size:'laptop',setup:open},
 {name:'garage-phone',size:'phone',touch:true,setup:open},
 {name:'garage-pad',size:'desktop',setup:pad},
 {name:'garage-veteran',size:'desktop',storage:veteran,setup:open},
 {name:'garage-veteran-phone',size:'phone',touch:true,storage:veteran,setup:open},
 {name:'garage-potato',size:'laptop',quality:'potato',storage:veteran,setup:open},
 {name:'garage-keys',size:'laptop',storage:veteran,setup:open,keys:['ArrowRight','ArrowRight','ArrowDown','ArrowRight']},
 {name:'garage-pad-veteran',size:'laptop',storage:veteran,setup:pad},
 // The notice lasts five seconds: capture it soon after, even on a slow software renderer.
 {name:'toast',size:'desktop',after:400,setup:()=>window.__debug.game.garage.toast(['gold'])},
 {name:'veteran-car',size:'desktop',storage:veteran},
 {name:'veteran-potato',size:'laptop',quality:'potato',storage:veteran},
 // Builder C: goals, livery, plate error, a locked preview and the turntable round the car.
 {name:'garage-goals',size:'desktop',storage:veteran,setup:()=>{window.__debug.game.garage.open();document.querySelector('#trial-garage-card').click();}},
 {name:'garage-goals-phone',size:'phone',touch:true,storage:veteran,setup:()=>{window.__debug.game.garage.open();document.querySelector('#trial-garage-card').click();}},
 {name:'garage-livery',size:'desktop',storage:veteran,setup:()=>{window.__debug.game.garage.open();[...document.querySelectorAll('#trial-garage .gx-tab')].find(t=>t.textContent==='Livery').click();document.querySelector('#trial-garage .gx-chip[data-i="2"]').click();document.querySelector('#trial-garage-strip').focus();}},
 {name:'garage-plate-bad',size:'laptop',storage:veteran,setup:()=>{window.__debug.game.garage.open();[...document.querySelectorAll('#trial-garage .gx-tab')].find(t=>t.textContent==='Plate').click();const i=document.querySelector('#trial-garage-plate');i.focus();i.value='ABC 12';i.dispatchEvent(new Event('input'));}},
 {name:'garage-locked',size:'desktop',setup:open,keys:['ArrowRight','ArrowRight','ArrowRight','ArrowRight','ArrowRight']},
 {name:'garage-spin-side',size:'desktop',storage:veteran,setup:()=>{window.__debug.game.garage.open();window.__debug.game.garage.spin(1.6);}},
 {name:'garage-spin-rear',size:'desktop',storage:veteran,setup:()=>{window.__debug.game.garage.open();window.__debug.game.garage.spin(3.0);}},
 {name:'garage-spin-right',size:'desktop',storage:veteran,setup:()=>{window.__debug.game.garage.open();window.__debug.game.garage.spin(4.6);}},
 {name:'garage-spin-right-front',size:'desktop',storage:veteran,setup:()=>{window.__debug.game.garage.open();window.__debug.game.garage.spin(5.6);}},
]).filter(s=>!only.length||only.includes(s.name));
const carCost=()=>{
 const scene=window.__debug.scene,car=scene.children.find(o=>o.getObjectByName?.('Steering'));
 let draws=0,tris=0;const shown=o=>{for(let x=o;x;x=x.parent)if(!x.visible)return false;return true;};
 car.traverse(o=>{if(!(o.isMesh||o.isPoints)||!shown(o))return;const m=[o.material].flat();
  const g=o.geometry,count=g.index?g.index.count:g.attributes.position.count;
  if(!g.drawRange.count)return;
  draws+=g.groups.length||1;if(o.isMesh)tris+=Math.min(count,g.drawRange.count)/3;});
 return {draws,tris:Math.round(tris),calls:window.__debug.renderer.info.render.calls,frameTris:window.__debug.renderer.info.render.triangles};
};
for(const s of STATES){
 const [w,h]=SIZES[s.size];
 const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:!!s.touch,isMobile:!!s.touch});
 const p=await ctx.newPage();p.setDefaultTimeout(240000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 if(s.storage)await p.addInitScript(d=>{for(const [k,v] of Object.entries(d))localStorage.setItem(k,v);},s.storage);
 await p.goto('file://'+process.cwd()+'/dist/index.html#debug&titlewait=60000'+(s.quality?'&quality='+s.quality:''));
 await p.waitForFunction(()=>document.body.dataset.ready==='1',null,{polling:250});
 await p.waitForTimeout(s.settle??6000);
 if(s.setup){await p.evaluate(s.setup);await p.waitForTimeout(s.after??2500);}
 if(s.keys)for(const k of s.keys){await p.keyboard.press(k);await p.waitForTimeout(400);}
 if(s.keys)await p.waitForTimeout(1500);
 const cost=await p.evaluate(carCost);
 await p.screenshot({path:`${out}/${s.name}.jpg`,type:'jpeg',quality:82});
 console.log(JSON.stringify({state:s.name,gpu,...cost,errors}));
 await ctx.close();
}
await b.close();
