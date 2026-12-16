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
// On Windows (Georgie's PC) draw on the GPU through ANGLE's OpenGL backend: its default Direct3D 11
// backend compiles shaders serially and stalls the countdown. Elsewhere SwiftShader.
const gpu=process.platform==='win32'||process.env.GPU==='1';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:gpu?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const errors=[];
async function open(size,hash){
 const context=await b.newContext({viewport:{width:size.width,height:size.height},deviceScaleFactor:1,hasTouch:!!size.touch,isMobile:!!size.touch,
  userAgent:size.touch?'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36':undefined});
 const p=await context.newPage();p.setDefaultTimeout(240000);
 p.on('pageerror',e=>errors.push(size.name+': '+e.message));
 await p.addInitScript(()=>{
  const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',axes:[0,0,0,0],buttons,timestamp:0};window.padOn=false;
  navigator.getGamepads=()=>window.padOn?[window.pad]:[];
 });
 await p.goto(page0+'#'+hash);
 await p.waitForFunction(()=>document.body.dataset.ready==='1',null,{polling:500});
 await p.waitForTimeout(2500);
 return {p,context};
}
const shot=async(p,size,state)=>{await p.screenshot({path:`${out}/${size.name}-${state}.jpg`,quality:82});console.log('shot',size.name,state);};
const press=async(p,key)=>{await p.keyboard.press(key);await p.waitForTimeout(500);};
const until=(p,state,seconds=90)=>p.waitForFunction(s=>document.body.dataset.trial===s,state,{timeout:seconds*1000,polling:100});
const hooks={
 menu:async(p)=>{},
 pad:async(p)=>{await p.evaluate(()=>{window.padOn=true;window.pad.buttons[13].pressed=true;});await p.waitForTimeout(300);await p.evaluate(()=>{window.pad.buttons[13].pressed=false;});await p.waitForTimeout(900);},
 countdown:async(p)=>{await press(p,'Enter');await until(p,'countdown');await p.waitForFunction(()=>document.querySelector('#trial-lights:not(.off)'),null,{timeout:90000,polling:100});await p.waitForTimeout(700);},
 running:async(p)=>{await press(p,'Enter');await until(p,'running');await p.keyboard.down('w');await p.waitForTimeout(3000);await p.keyboard.up('w');},
 'race-grid':async(p)=>{await press(p,'Enter');await until(p,'countdown');await p.waitForFunction(()=>document.querySelector('#trial-lights:not(.off)'),null,{timeout:90000,polling:100});await p.waitForTimeout(1500);},
 'race-hud':async(p)=>{await press(p,'Enter');await until(p,'running');await p.keyboard.down('w');await p.waitForTimeout(6000);await p.keyboard.up('w');},
 paused:async(p)=>{await press(p,'Enter');await until(p,'running');await p.waitForTimeout(1000);await press(p,'Escape');await p.waitForTimeout(800);},
};
const states=(only??['menu','pad','countdown','running','paused','results']);
try{
 for(const size of SIZES){
  for(const state of states){
   if(state==='results'){
    // A practice start just before the line: the results screen layout (tagged Practice).
    const {p,context}=await open(size,'debug&m=10500');
    await press(p,'Enter');await until(p,'running');
    await p.keyboard.down('w');await until(p,'finished');await p.keyboard.up('w');
    await p.waitForTimeout(2500);await shot(p,size,state);await context.close();continue;
   }
   if(!hooks[state])continue;
   // Race states open the hidden race (#race, Tools/race.js).
   const {p,context}=await open(size,state.startsWith('race')?'debug&race=medium&field=5':'debug');
   await hooks[state](p,size);
   await shot(p,size,state);
   await context.close();
  }
 }
}finally{await b.close();}
if(errors.length){console.log('PAGE ERRORS\n'+errors.join('\n'));process.exitCode=1;}
