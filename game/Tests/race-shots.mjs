// Screenshots of the solo screens at desktop, laptop and phone sizes, for the
// rivals lane's hill climbs (time trial today; Race and Free drive once they exist).
// Usage: node Tests/race-shots.mjs ROUND [state,state,...]   (writes .scratch/race-shots/ROUND/<size>-<state>.jpg)
// States: menu, pad (the title with gamepad prompts), countdown, running, paused, results.
// Each state is driven by `hooks` below; later rounds add their own.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
const round=process.argv[2]||'r0',only=process.argv[3]?.split(',');
const out='.scratch/race-shots/'+round;mkdirSync(out,{recursive:true});
const page0='file://'+process.cwd()+'/dist/index.html';
const SIZES=[{name:'desktop',width:1440,height:900},{name:'laptop',width:1280,height:720},{name:'phone',width:844,height:390,touch:true}];
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const errors=[];
async function open(size,hash){
 const context=await b.newContext({viewport:{width:size.width,height:size.height},deviceScaleFactor:1,hasTouch:!!size.touch,isMobile:!!size.touch,
  userAgent:size.touch?'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36':undefined});
 const p=await context.newPage();p.setDefaultTimeout(240000);
 p.on('pageerror',e=>errors.push(size.name+': '+e.message));
 await p.addInitScript(()=>{let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1};
  window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  for(const type of ['keydown','keyup'])addEventListener(type,e=>{if(n)Object.defineProperty(e,'timeStamp',{value:n});},true);
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}return document.body.dataset.trial;};
  window.until=(state,limit=60,hz=30)=>{for(let i=0;i<limit*hz&&document.body.dataset.trial!==state;i++){if(!n)n=performance.now();fn(n+=1000/hz);}return document.body.dataset.trial;};
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',axes:[0,0,0,0],buttons,timestamp:0};window.padOn=false;
  navigator.getGamepads=()=>window.padOn?[window.pad]:[];
 });
 await p.goto(page0+'#'+hash);
 await p.waitForFunction(()=>window.ok(),null,{polling:250});
 await p.evaluate(()=>advance(1.5));
 return {p,context};
}
const shot=async(p,size,state)=>{await p.screenshot({path:`${out}/${size.name}-${state}.jpg`,quality:82});console.log('shot',size.name,state);};
const press=async(p,key)=>{await p.keyboard.press(key);await p.evaluate(()=>advance(.4));};
const hooks={
 menu:async(p)=>{},
 pad:async(p)=>{await p.evaluate(()=>{window.padOn=true;window.pad.buttons[12].pressed=true;advance(.1);window.pad.buttons[12].pressed=false;advance(.6);});},
 countdown:async(p)=>{await press(p,'Enter');await p.evaluate(()=>{until('countdown',5);advance(1.2);});},
 running:async(p)=>{await press(p,'Enter');await p.evaluate(()=>until('running',40));await p.keyboard.down('w');await p.evaluate(()=>advance(3));await p.keyboard.up('w');await p.evaluate(()=>advance(.2));},
 paused:async(p)=>{await press(p,'Enter');await p.evaluate(()=>until('running',40));await press(p,'Escape');await p.evaluate(()=>advance(.8));},
};
const states=(only??['menu','pad','countdown','running','paused','results']);
try{
 for(const size of SIZES){
  for(const state of states){
   if(state==='results'){
    // A practice start just before the line: the results screen layout (tagged Practice).
    const {p,context}=await open(size,'debug&gate=1&m=10500');
    await press(p,'Enter');await p.evaluate(()=>until('running',40));
    await p.keyboard.down('w');await p.evaluate(()=>until('finished',30));await p.keyboard.up('w');
    await p.evaluate(()=>advance(2));await shot(p,size,state);await context.close();continue;
   }
   if(!hooks[state])continue;
   const {p,context}=await open(size,'debug&gate=1');
   await hooks[state](p,size);
   await shot(p,size,state);
   await context.close();
  }
 }
}finally{await b.close();}
if(errors.length){console.log('PAGE ERRORS\n'+errors.join('\n'));process.exitCode=1;}
