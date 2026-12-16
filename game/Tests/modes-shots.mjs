// Screenshots of the lane "modes" surfaces for review: the title, the mode
// screen (empty and with records, keyboard and pad prompts) and, with
// --drive, a full run's split banners and results with plausible times.
// Usage (from game/, after npm run build):
//   node Tests/modes-shots.mjs OUT [WxH] [--phone] [--drive] [--hash k=v&...]
// Real GPU when available (--use-angle=gl on Windows); --menus stops after the mode screen; 1600x900 by default.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
const args=process.argv.slice(2);
const out=args[0]||'.scratch/modes/shots';mkdirSync(out,{recursive:true});
const [W,H]=(args.find(a=>/^\d+x\d+$/.test(a))||'1600x900').split('x').map(Number);
const phone=args.includes('--phone'),drive=args.includes('--drive');
const extra=args.includes('--hash')?'&'+args[args.indexOf('--hash')+1]:'';
const tag=phone?'phone':String(W);
const t0=Date.now(),log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1)+'s',...a);
const b=await chromium.launch({headless:true,args:process.platform==='win32'?['--use-angle=gl','--enable-gpu','--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const ctx=await b.newContext({viewport:{width:W,height:H},...(phone?{hasTouch:true,isMobile:true,deviceScaleFactor:2}:{})});
const p=await ctx.newPage();p.setDefaultTimeout(180000);
const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message);});
const shot=async n=>{await p.waitForTimeout(450);await p.screenshot({path:`${out}/${n}-${tag}.jpg`,quality:82,type:'jpeg'});log('shot',n);};
const url='file://'+process.cwd().replace(/\\/g,'/')+'/dist/index.html#debug&quality=low&resolution=540&chase'+extra;
const open=async()=>{await p.goto(url);await p.waitForFunction(()=>document.body.dataset.ready==='1');await p.waitForTimeout(1200);};
const pad=on=>p.evaluate(on=>{const r=document.querySelector('#trial');if(on)r.dataset.input='pad';else delete r.dataset.input;},on);
const modes=async()=>{await p.evaluate(()=>document.querySelector('#trial-modes-open').click());await p.waitForTimeout(700);};
await open();
await shot('title');
await modes();await shot('modes-empty');
await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowDown');await shot('modes-empty-focus');
await pad(true);await shot('modes-empty-pad');await pad(false);
// Records: a full-course best with sectors, a silver and a gold stage.
await p.evaluate(()=>{
 const s=localStorage;
 s.setItem('vouliagmeni.lomvarda.v1.10307',JSON.stringify([112.4,226.9,341.2]));
 s.setItem('vouliagmeni.splits.v1.10307',JSON.stringify([84.9,171.6,240.8,341.2]));
 s.setItem('vouliagmeni.sectors.v2.10307',JSON.stringify([84.1,86.0,69.2,100.4]));
 s.setItem('vouliagmeni.best.stage-varkiza.v1',JSON.stringify([88.42]));
 s.setItem('vouliagmeni.best.stage-ribas.v1',JSON.stringify([61.07]));
});
await open();
await shot('title-records');
await modes();await shot('modes-records');
await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowDown');await shot('modes-records-focus');
await pad(true);await shot('modes-records-pad');await pad(false);
if(args.includes('--menus')){await b.close();log('done menus');process.exit(errors.length?1:0);}
// Choose Varkiza: the title for a stage, then its countdown and HUD.
// A run opens its race setup (Tools/race-setup.js); its Start starts it.
await p.evaluate(()=>document.querySelector('[data-run="stage-varkiza"]').click());
await p.waitForTimeout(500);await shot('setup-stage');
await p.evaluate(()=>document.querySelector('#trial-setup-start')?.click());
await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
await p.waitForTimeout(1500);await shot('stage-hud');
await p.evaluate(()=>{const d=__debug.drive;d.s=5375-30;d.offset=d.laneAt(d.s);d.relativeYaw=0;d.speed=d.wheelSpeed=30;});
await p.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
await p.waitForTimeout(2500);await shot('stage-results');
await p.evaluate(()=>document.querySelector('#trial-menu-button').click());await p.waitForTimeout(1200);
await shot('title-stage');
if(drive){
 await p.evaluate(()=>__debug.game.useRun('full'));
 await p.evaluate(()=>document.querySelector('#trial-start').click());
 await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:120000});
 await p.keyboard.down('KeyW');await p.waitForTimeout(1500);
 // Plausible clocks: 31 m/s since the start, minus or plus a few seconds.
 const jump=(s,lose)=>p.evaluate(([s,lose])=>{const d=__debug.drive;d.clock=(s-course.start)/31+lose;d.s=s;d.offset=d.laneAt(s);d.relativeYaw=0;d.speed=d.wheelSpeed=24;},[s,lose]);
 const gates=await p.evaluate(()=>__debug.game.gates);
 await p.evaluate(()=>__debug.game.ghosts.choose('Best'));
 const lose=[-1.4,0.9,2.2,1.6];
 for(let i=0;i<gates.length;i++){
  await jump(gates[i]-20,lose[i]);
  await p.waitForFunction(()=>!document.querySelector('#trial-banner').classList.contains('off'),null,{timeout:60000});
  await shot('split'+(i+1));
  log('banner',JSON.stringify(await p.evaluate(()=>{const r=document.querySelector('#trial-banner').getBoundingClientRect();return {x:Math.round(r.x),w:Math.round(r.width),text:document.querySelector('#trial-banner').textContent};})));
  await p.waitForFunction(()=>document.querySelector('#trial-banner').classList.contains('off'),null,{timeout:60000});
 }
 await jump(await p.evaluate(()=>course.finish-30),lose[3]);
 await p.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
 await p.keyboard.up('KeyW');await p.waitForTimeout(2500);await shot('results');
 await p.evaluate(()=>document.querySelector('#trial-details').click());await p.waitForTimeout(700);await shot('results-details');
}
await b.close();
log('done',out,errors.length?'ERRORS '+errors.join(' | '):'no page errors');
if(errors.length)process.exitCode=1;
