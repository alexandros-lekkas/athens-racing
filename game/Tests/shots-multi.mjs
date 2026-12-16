// Multiplayer climb captures: the room form, browse, the lobby, the room during a race,
// spectating, reactions, the podium and the race gap, over the drawn game.
//   node Tests/shots-multi.mjs <round> [page]   (default page: dist/index.html; npm run build first)
// Writes .scratch/interface-shots/multi-<round>/<size>-<light>-<state>.jpg and
// <tag>-<state>-glide-0..7 (a focus change at a tenth of the animation speed), plus rects.json.
// Rooms are stubbed through __debug.game.rooms.debug.stub (Tools/rooms.js): no Worker, no peers;
// the other drivers' cars are placed on the road ahead of and behind yours.
// Medium preset, the scene drawn at 8 fps; --use-angle=gl on Windows (Georgie's PC).
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {measure as metricsOf} from './ui-metrics.mjs';

const round=process.argv[2]||'r0',file=process.argv[3]||'dist/index.html';
const out=path.join('.scratch/interface-shots','multi-'+round);
mkdirSync(out,{recursive:true});
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const KEY='vouliagmeni.settings.v1';
const errors=[],files=[],rects={},metrics={};

async function open({w,h,light='day',touch=false}){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(([KEY,s])=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)||'{}'),...s}));}catch{}},[KEY,{light,quality:touch?'low':'medium',padReady:true}]);
 await context.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);});
 const page=await context.newPage();
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
 await page.goto(pathToFileURL(path.resolve(file)).href+'#debug&quality='+(touch?'low':'medium'),{timeout:240000});
 await page.waitForFunction(()=>document.body.dataset.ready==='1'&&document.body.dataset.view==='menu',null,{timeout:400000});
 await page.waitForTimeout(2500);
 return {context,page};
}
// Cleanliness counts per state (Tests/ui-metrics.mjs): the room panel when it shows, else the whole game UI.
const shot=async(page,name)=>{await page.waitForTimeout(700);const f=path.join(out,name+'.jpg');await page.screenshot({path:f,quality:84,timeout:180000});files.push(f);console.log('shot',name);
 const root=await page.evaluate(()=>document.body.dataset.view==='rooms'||document.querySelector('#trial-rooms.watching')?'#trial-rooms':'#trial');
 metrics[name]=await metricsOf(page,root).catch(e=>({error:e.message}));};
const centre=(page,sel)=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},sel);
const click=async(page,sel)=>{const ok=await page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||e.hidden||!e.getClientRects().length)return false;e.click();return true;},sel);await page.waitForTimeout(600);return ok;};
const hover=async(page,sel)=>{const p=await centre(page,sel);if(p){await page.mouse.move(p.x,p.y,{steps:8});await page.waitForTimeout(500);}return !!p;};
const press=async(page,key,n=1)=>{for(let i=0;i<n;i++){await page.keyboard.press(key);await page.waitForTimeout(260);}};
const pad=page=>page.evaluate(()=>{const t=document.getElementById('trial');if(t)t.dataset.input='pad';window.dispatchEvent(new Event('gamepadconnected'));});
const keys=page=>page.evaluate(()=>{const t=document.getElementById('trial');if(t)t.dataset.input='keys';});
const stub=(page,state,opts)=>page.evaluate(([s,o])=>{window.__debug.game.rooms.debug.stub(s,o);},[state,opts||{}]).then(()=>page.waitForTimeout(700));
// Where the room's parts sit, for measuring fixes.
const measure=(page,tag)=>page.evaluate(()=>{const o={};for(const sel of ['#trial-rooms .room-body','#peer-home .list','#peer-home>.tower','#peer-lobby>.tower','#peer-drivers','#peer-list','#peer-key','#peer-status','#peer-podium','#peer-tower','#peer-strap','#peer-keys','#peer-gap',':focus']){
 const e=document.querySelector(sel);if(!e||!e.getClientRects().length)continue;const r=e.getBoundingClientRect(),s=getComputedStyle(e);
 o[sel]={x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),bg:s.backgroundColor,color:s.color,font:s.fontFamily.split(',')[0]+' '+s.fontWeight+' '+s.fontSize,id:e.id};}return o;}).then(o=>{rects[tag]=o;});

async function glide(page,name,key){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await page.keyboard.press(key);
 for(let i=0;i<8;i++){const f=path.join(out,`${name}-glide-${i}.jpg`);await page.screenshot({path:f,quality:80});files.push(f);}
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await page.waitForTimeout(600);await c.detach();
 console.log('frames',name);
}
async function pressed(page,sel,name){
 const p=await centre(page,sel);if(!p)return;
 await page.mouse.move(p.x,p.y,{steps:6});await page.waitForTimeout(400);await page.mouse.down();await page.waitForTimeout(250);
 await shot(page,name);await page.mouse.move(2,2,{steps:4});await page.mouse.up();await page.waitForTimeout(300);
}

// Sample rooms. Paints index PAINTS in Tools/peer-room.js; ahead: metres from your car, lane: metres across.
const LOBBY={players:[
 {id:'me',name:'Alex',paint:0},
 {id:'b',name:'Eleni',paint:1,ready:true},
 {id:'c',name:'M. Papadakis',paint:2,ready:true},
 {id:'d',name:'Kostas',paint:3,away:true}]};
const GUEST={...LOBBY,id:'b',leader:false};
const CONNECTING={live:false,players:[]};
const RACE={round:1,startAt:1,canStart:false,players:[
 {id:'me',name:'Alex',paint:0,ahead:0},
 {id:'b',name:'Eleni',paint:1,ahead:22,lane:-1.6},
 {id:'c',name:'M. Papadakis',paint:2,ahead:-35,lane:1.4},
 {id:'d',name:'Kostas',paint:3,retired:true}]};
const WATCH={...RACE,players:[
 {id:'me',name:'Alex',paint:0,time:331.402},
 {id:'b',name:'Eleni',paint:1,ahead:30,lane:-1.4},
 {id:'c',name:'M. Papadakis',paint:2,ahead:8,lane:1.2},
 {id:'d',name:'Kostas',paint:3,retired:true}]};
const PODIUM={round:1,done:true,players:[
 {id:'me',name:'Alex',paint:0,time:331.402},
 {id:'b',name:'Eleni',paint:1,time:329.118},
 {id:'c',name:'M. Papadakis',paint:2,time:338.760,flag:'fast'},
 {id:'e',name:'Danae',paint:4,time:344.015},
 {id:'d',name:'Kostas',paint:3,retired:true}]};
const ROOMS=[{name:'Eleni',size:3,code:'AB12CD'},{name:'Night run',size:5,code:'QW34ER'},{name:'Vouliagmeni',size:8,code:'ZX56CV'}];

async function home(page,tag,full){
 await click(page,'#trial-online');
 await page.mouse.move(2,2);
 await shot(page,tag+'-home');await measure(page,tag+'-home');
 if(!full)return;
 await press(page,'ArrowDown');await shot(page,tag+'-home-keys');
 await pad(page);await shot(page,tag+'-home-pad');await keys(page);
 if(await hover(page,'#peer-find'))await shot(page,tag+'-home-hover');
 await page.mouse.move(2,2);
 await pressed(page,'#peer-host',tag+'-home-pressed');
 await page.evaluate(()=>document.getElementById('peer-join')?.focus());
 await glide(page,tag+'-home','ArrowRight');
 await page.evaluate(()=>document.getElementById('peer-find')?.focus());await click(page,'#peer-find');await shot(page,tag+'-browse-error');
 await page.evaluate(r=>window.__debug.game.rooms.debug.rooms(r),ROOMS);await page.waitForTimeout(300);
 await press(page,'ArrowDown');await shot(page,tag+'-browse');await measure(page,tag+'-browse');
 await page.evaluate(()=>window.__debug.game.rooms.debug.rooms([]));await shot(page,tag+'-browse-empty');
}
async function lobby(page,tag,full){
 if(full){await stub(page,CONNECTING);await shot(page,tag+'-connecting');}
 await stub(page,LOBBY);await shot(page,tag+'-lobby');await measure(page,tag+'-lobby');
 if(!full)return;
 await press(page,'ArrowDown');await shot(page,tag+'-lobby-keys');
 await pad(page);await shot(page,tag+'-lobby-pad');await keys(page);
 if(await hover(page,'#peer-copy'))await shot(page,tag+'-lobby-hover');
 await page.mouse.move(2,2);
 await page.evaluate(()=>document.getElementById('peer-action')?.focus());
 await glide(page,tag+'-lobby','ArrowDown');
 await page.evaluate(()=>document.getElementById('peer-copy')?.focus());await click(page,'#peer-copy');await shot(page,tag+'-lobby-invite');
 await stub(page,GUEST);await shot(page,tag+'-lobby-guest');
}
async function watching(page,tag,full){
 await stub(page,WATCH);await shot(page,tag+'-race-over');await measure(page,tag+'-race-over');
 await stub(page,WATCH,{watch:true});await page.waitForTimeout(1500);
 await page.evaluate(()=>window.__debug.game.rooms.debug.react('c',0));
 await shot(page,tag+'-spectate');await measure(page,tag+'-spectate');
 if(full){await pad(page);await shot(page,tag+'-spectate-pad');await keys(page);}
 await stub(page,PODIUM);
 await page.evaluate(()=>window.__debug.game.rooms.debug.react('b',3));
 await shot(page,tag+'-podium');await measure(page,tag+'-podium');
}
async function race(page,tag,full){
 await page.evaluate(()=>window.__debug.game.rooms.debug.stub(null));
 await press(page,'Escape');await page.waitForTimeout(500);
 await click(page,'#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:400000});
 await page.waitForTimeout(1500);
 await stub(page,RACE,{panel:false});await page.waitForTimeout(1200);
 await page.evaluate(()=>window.__debug.game.rooms.debug.react('b',2));
 if(!tag.includes('phone'))await page.keyboard.press('Digit1');
 await shot(page,tag+'-race');await measure(page,tag+'-race');
 if(!full)return;
 await press(page,'Escape');
 await page.waitForFunction(()=>document.body.dataset.trial==='paused',null,{timeout:30000}).catch(()=>{});
 if(await click(page,'#trial-online-pause')){await shot(page,tag+'-race-room');
  // End race asks once more before ending it for everyone.
  await page.evaluate(()=>document.getElementById('peer-action')?.focus());await click(page,'#peer-action');await shot(page,tag+'-race-room-confirm');}
}

try{
 for(const [w,h,light,full] of [[1366,768,'day',true],[1366,768,'night',false],[1920,1080,'day',false]]){
  const tag=`${w}x${h}-${light}`;
  const {context,page}=await open({w,h,light});
  await home(page,tag,full);await lobby(page,tag,full);await watching(page,tag,full);await race(page,tag,full);
  await context.close();
 }
 {
  const tag='844x390-phone';
  const {context,page}=await open({w:844,h:390,touch:true});
  await home(page,tag,false);
  {const p=await centre(page,'#peer-host');if(p){const c=await page.context().newCDPSession(page);
   await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.waitForTimeout(350);
   await shot(page,tag+'-home-touch');await c.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await page.waitForTimeout(300);}}
  await lobby(page,tag,false);
  await page.evaluate(()=>document.querySelector('#trial-rooms').scrollTop=1e4);await shot(page,tag+'-lobby-scrolled');
  await watching(page,tag,false);await race(page,tag,false);
  await context.close();
 }
}finally{
 await browser.close();
}
writeFileSync(path.join(out,'rects.json'),JSON.stringify(rects,null,1));
writeFileSync(path.join(out,'metrics.json'),JSON.stringify(metrics,null,1));
console.log('files',files.length);console.log(files.map(f=>path.basename(f)).join('\n'));
if(errors.length){console.log('page errors:',errors.length);process.exitCode=1;}
