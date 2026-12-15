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
const b=await chromium.launch(gpu?{executablePath:chrome,args:['--headless=new','--ignore-gpu-blocklist','--enable-gpu']}:
 {args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const SIZES={desktop:[1920,1080],laptop:[1366,768],phone:[390,844]};
// Each state: size, tier, setup (run in the page after load), optional storage.
const STATES=(globalThis.GARAGE_STATES??[
 {name:'title',size:'desktop'},
 {name:'title-laptop',size:'laptop'},
 {name:'title-phone',size:'phone',touch:true},
 {name:'title-potato',size:'laptop',quality:'potato'},
]).filter(s=>!only.length||only.includes(s.name));
const carCost=()=>{
 const scene=window.__debug.scene,car=scene.children.find(o=>o.getObjectByName?.('Steering'));
 let draws=0,tris=0;const shown=o=>{for(let x=o;x;x=x.parent)if(!x.visible)return false;return true;};
 car.traverse(o=>{if(!(o.isMesh||o.isPoints)||!shown(o))return;const m=[o.material].flat();
  const g=o.geometry,count=g.index?g.index.count:g.attributes.position.count;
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
