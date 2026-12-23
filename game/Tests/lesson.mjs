// The first drive's pictures (Tools/lesson-a.js) in a real browser without
// drawing, on keys, a pad and a phone: they stand over the normal timed run,
// each goes when its control is used, Restart follows within half a minute,
// what was used never comes back, what was ignored comes back once, players
// from before see nothing, and Settings brings them back over the same run.
// Usage: node Tests/lesson.mjs [page] [pictures dir] [still image behind them]
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const [page='dist/index.html',out,back]=process.argv.slice(2);
if(out)mkdirSync(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const KEY='vouliagmeni.lesson.v1',errors=[];
async function open({mode='keys',size=[1440,900],hash='&lesson',store={}}={}){
 const touch=mode==='touch';
 const c=await b.newContext({viewport:{width:size[0],height:size[1]},hasTouch:touch,isMobile:touch,
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 const p=await c.newPage();p.setDefaultTimeout(90000);
 p.on('pageerror',e=>errors.push(mode+': '+e.message));
 await p.addInitScript(({store,mode,img})=>{
  if(!sessionStorage.seen){sessionStorage.seen=1;for(const [k,v] of Object.entries(store))localStorage.setItem(k,v);}
  let fn,n=0;window.requestAnimationFrame=f=>{fn=f;return 1;};
  window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
  window.advance=(seconds,hz=30)=>{for(let i=0;i<seconds*hz;i++){if(!n)n=performance.now();fn(n+=1000/hz);}};
  document.hasFocus=()=>true;
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  window.pad={connected:true,mapping:'standard',index:0,id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',axes:[0,0,0,0],buttons,timestamp:0};
  window.press=(i,v)=>{buttons[i].pressed=v>.5;buttons[i].value=v;};
  if(mode==='pad')navigator.getGamepads=()=>[window.pad];
  if(img)addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=`body{background:url(${img}) center/cover!important}body>canvas{opacity:0!important}`;document.head.append(s);});
 },{store,mode,img:back?'data:image/jpeg;base64,'+readFileSync(back).toString('base64'):''});
 await p.goto(pathToFileURL(resolve(page)).href+'#norender&debug'+hash);
 const step=s=>p.evaluate(s=>advance(s),s);
 const ready=async()=>{await p.waitForFunction(()=>window.ok(),null,{polling:100});await step(.2);};
 await ready();
 const g={p,step,ready,
  state:()=>p.evaluate(()=>document.body.dataset.trial),
  speed:()=>p.evaluate(()=>__debug.drive.speed),
  // The pictures standing, in order: 'gas*' is the one that moves.
  art:()=>p.evaluate(()=>{const f=document.querySelector('#first-drive');if(!f?.checkVisibility())return '';
   return [...new Set([...f.querySelectorAll('[data-c]:not(.used)')].map(e=>e.dataset.c+(e.classList.contains('next')?'*':'')))].join(' ');}),
  say:()=>p.evaluate(()=>document.querySelector('#first-drive .say')?.textContent),
  known:()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)??'null'),KEY),
  async start(){if(await g.state()==='menu')await p.evaluate(()=>document.querySelector('#trial-start').click());await step(.2);
   if(mode==='pad'){await p.evaluate(()=>press(12,1));await step(.1);await p.evaluate(()=>press(12,0));await step(.1);}},
  async go(){for(let i=0;i<40&&await g.state()!=='running';i++)await step(.25);assert.equal(await g.state(),'running');},
  async hold(what,on){
   if(mode==='keys')return p.keyboard[on?'down':'up']({gas:'KeyW',steer:'KeyA',brake:'KeyS',restart:'KeyR'}[what]);
   if(mode==='pad')return p.evaluate(([w,on])=>{if(w==='steer')pad.axes[0]=on?-.7:0;else press({gas:7,brake:6,restart:2}[w],on);},[what,+on]);
   return p.evaluate(([w,on])=>{
    const e=document.querySelector('#touch-drive [data-control='+({gas:'ArrowUp',brake:'ArrowDown',steer:'steer'})[w]+']'),r=e.getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2,f=(t,x)=>e.dispatchEvent(new PointerEvent(t,{pointerId:w==='steer'?11:12,pointerType:'touch',isPrimary:w==='steer',bubbles:true,cancelable:true,clientX:x,clientY:y,buttons:1}));
    if(on){f('pointerdown',x);if(w==='steer')f('pointermove',x-45);}else f('pointerup',x);},[what,on]);
  },
  async shot(name){if(!out)return;await p.waitForTimeout(700);await p.screenshot({path:`${out}/${mode}-${size.join('x')}-${name}.jpg`,quality:90});},
  close:()=>c.close()};
 return g;
}
// One new player, start to restart, on one device.
async function first(mode,size){
 const g=await open({mode,size}),{step}=g;
 await g.start();await step(.4);
 assert.equal(await g.state(),'countdown');
 const all=mode==='pad'?'steer brake gas*':mode==='touch'?'gas* steer':'gas* steer brake';
 assert.equal(await g.art(),all,mode+': the controls stand during the count');
 await g.shot('1-count');
 await g.go();
 await step(3);assert.equal(await g.art(),all,mode+': they wait for the player');
 await g.hold('gas',true);await step(1);
 assert.ok(await g.speed()>1,mode+': nothing holds the car');
 assert.equal(await g.art(),mode==='pad'?'steer* brake':mode==='touch'?'steer* brake':'steer* brake',mode+': the gas is gone once used');
 await g.shot('2-gas');
 await g.hold('steer',true);await step(.5);await g.hold('steer',false);
 assert.equal(await g.art(),'brake*');await g.shot('3-steer');
 await g.hold('gas',false);await g.hold('brake',true);await step(.4);await g.hold('brake',false);
 await step(1.5);
 assert.equal(await g.art(),'restart*',mode+': then Restart');
 await g.shot('4-restart');console.log(mode,await g.say(),JSON.stringify(await g.known()));
 await step(7);
 assert.equal(await g.art(),'',mode+': and nothing after it');
 assert.deepEqual((await g.known())[mode].toSorted(),['brake','gas','restart','steer']);
 await g.p.reload();await g.ready();await g.start();await step(.5);
 assert.equal(await g.art(),'',mode+': never again once known');
 return g;
}
try{
 let g=await first('keys',[1440,900]);
 // Settings brings them back over the same run: nothing is lost.
 await g.go();await g.hold('gas',true);await g.step(2);await g.hold('gas',false);
 const s=await g.p.evaluate(()=>__debug.drive.s);
 await g.p.keyboard.press('Escape');await g.step(.2);assert.equal(await g.state(),'paused');
 await g.p.evaluate(()=>document.querySelector('#trial-psettings').click());await g.step(.1);
 await g.p.evaluate(()=>document.querySelector('#trial-lesson').click());await g.step(.2);
 assert.equal(await g.state(),'running');assert.equal(await g.art(),'gas* steer brake');
 assert.ok(await g.p.evaluate(()=>__debug.drive.s)>=s-1,'the run goes on where it was');
 await g.close();
 await (await first('pad',[1440,900])).close();
 await (await first('touch',[844,390])).close();

 // Someone who only holds the gas still hears of Restart within 25 s; the rest comes back once.
 g=await open();await g.start();await g.go();await g.hold('gas',true);await g.step(17.5);
 assert.equal(await g.art(),'restart*','Restart comes without the brake');
 // R while the run is on is knowing it.
 await g.hold('gas',false);await g.hold('restart',true);await g.step(.1);await g.hold('restart',false);await g.step(.3);
 assert.equal(await g.state(),'countdown');
 assert.ok((await g.known()).keys.includes('restart'));
 assert.equal(await g.art(),'steer* brake','what was not used comes back');
 await g.go();await g.step(17);
 assert.equal(await g.art(),'');
 await g.p.keyboard.press('KeyR');await g.step(.4);
 assert.equal(await g.art(),'','ignored twice is left alone');
 await g.close();

 // Arrow drivers see arrows.
 g=await open();await g.start();await g.p.keyboard.down('ArrowLeft');await g.step(.1);await g.p.keyboard.up('ArrowLeft');
 assert.match(await g.say(),/Accelerate ↑\. Steer ← →\. Brake ↓/);await g.shot('5-arrows');await g.close();
 // The old lesson, or a finished run, means the player knows.
 for(const store of [{[KEY]:'1'},{'vouliagmeni.intro.v1':'1'}]){
  g=await open({store});await g.start();await g.step(.5);assert.equal(await g.art(),'');await g.close();
 }
 g=await open({hash:''});await g.start();await g.step(.5);assert.equal(await g.art(),'','automated browsers see none');await g.close();
 if(out){g=await open({mode:'touch',size:[390,844]});await g.start();await g.step(.4);await g.shot('0-turn');
  await g.p.evaluate(()=>document.querySelector('#touch-rotate .stay')?.click());await g.step(.4);
  if(await g.state()==='paused'){await g.p.evaluate(()=>document.querySelector('#trial-resume').click());await g.step(.4);}
  assert.equal(await g.art(),'gas* steer','upright too');await g.shot('1-count');await g.close();}
 assert.deepEqual(errors,[]);
 console.log('PASS first drive: keys, pad, touch; used goes, Restart follows, known stays away, ignored returns once, Settings brings it back over the run');
}finally{await b.close();}
