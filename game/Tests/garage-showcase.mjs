// Showcase stills and short videos of the garage lane's features, driven
// with real input: the garage turntable, paint and finish, liveries, parts
// and plate, goals and the unlock notice, the customised car on the road.
// Usage (after npm run build): node Tests/garage-showcase.mjs <out dir>
//   Windows uses ANGLE GL (fast warm-up); elsewhere SwiftShader. 1280x720.
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
const out=process.argv[2]||'.scratch/showcase';mkdirSync(out,{recursive:true});
const b=await chromium.launch({args:process.platform==='win32'?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
// A driver who has earned everything, so every part can be shown.
const profile=JSON.stringify({v:1,seeded:true,totals:{distance:254300,runs:31,clean:12},best:312.8,
 medals:{bronze:1,silver:1,gold:1,author:1},seen:['first','bronze','clean3','km50','silver','clean10','km200','gold','author'],
 look:{paint:'san-francisco-red',wheels:'jet-black',calipers:'blue',tint:'light',plate:'IKA 2026',livery:'none',stripe:'alpine-white',pin:'black-sapphire'}});
const results=[];
async function scene(name,hash,fn){
 const ctx=await b.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
 const p=await ctx.newPage();p.setDefaultTimeout(300000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(([v])=>{localStorage.setItem('athens.profile.v1',v);localStorage.setItem('vouliagmeni.name.v1','Alexandros');
  localStorage.setItem('vouliagmeni.settings.v1',JSON.stringify({quality:'high',light:'golden',padReady:true}));},[profile]);
 await p.goto('file://'+process.cwd()+'/dist/index.html#debug&titlewait=60000'+hash);
 await p.waitForFunction(()=>document.body.dataset.ready==='1',null,{polling:250});
 await p.waitForTimeout(5000);
 const shot=async n=>p.screenshot({path:`${out}/${name}-${n}.jpg`,type:'jpeg',quality:86});
 const video=async(seconds,act)=>{
  await p.screencast.start({path:`${out}/${name}.webm`,size:{width:1280,height:720}});
  const t0=Date.now();
  await act();
  const left=seconds*1000-(Date.now()-t0);if(left>0)await p.waitForTimeout(left);
  await p.screencast.stop();
 };
 try{await fn(p,shot,video);}catch(e){errors.push('script: '+e.message);}
 results.push({name,errors});console.log(JSON.stringify({name,errors}));
 await ctx.close();
}
const open=p=>p.evaluate(()=>window.__debug.game.garage.open());
const key=async(p,k,n=1,gap=700)=>{for(let i=0;i<n;i++){await p.keyboard.press(k);await p.waitForTimeout(gap);}};
// Drag the car round on the turntable (the garage background takes the drag).
async function drag(p,dx,steps=40){
 await p.mouse.move(420,260);await p.mouse.down();
 for(let i=1;i<=steps;i++){await p.mouse.move(420+dx*i/steps,260+8*Math.sin(i/6));await p.waitForTimeout(40);}
 await p.mouse.up();
}

await scene('garage','',async(p,shot,video)=>{
 await open(p);await p.waitForTimeout(2500);await shot(1);
 await video(15,async()=>{
  await p.waitForTimeout(1200);await drag(p,-260);await p.waitForTimeout(1500);await drag(p,-220);await p.waitForTimeout(1500);await drag(p,420);
 });
 await p.waitForTimeout(800);await shot(2);
});
await scene('paint','',async(p,shot,video)=>{
 await open(p);await p.waitForTimeout(2500);
 await video(16,async()=>{
  await p.waitForTimeout(800);
  await key(p,'ArrowRight',4,900);           // through the paints from Crimson
  await key(p,'ArrowDown');await key(p,'ArrowRight');await key(p,'ArrowUp');   // Finish
  await key(p,'ArrowRight',1,1300);await key(p,'ArrowLeft',2,1300);
 });
 await shot(1);
 await key(p,'ArrowDown');await key(p,'ArrowLeft');await key(p,'ArrowUp');await key(p,'ArrowLeft',3,500);
 await p.waitForTimeout(1500);await shot(2);
});
await scene('livery','',async(p,shot,video)=>{
 await open(p);await p.waitForTimeout(2500);
 await video(15,async()=>{
  await p.waitForTimeout(600);
  await key(p,'ArrowDown');await key(p,'ArrowRight',2);await key(p,'ArrowUp');  // Livery
  await key(p,'ArrowRight',3,1500);                                            // side, twin, centre
  await p.evaluate(()=>window.__debug.game.garage.spin(1.4,.6));await p.waitForTimeout(1800);
  await p.evaluate(()=>window.__debug.game.garage.spin(2.9,.9));
 });
 await p.waitForTimeout(1500);await shot(1);
 await p.evaluate(()=>window.__debug.game.garage.spin(.4,.9));await p.waitForTimeout(2000);await shot(2);
});
await scene('parts','',async(p,shot,video)=>{
 await open(p);await p.waitForTimeout(2500);
 await p.evaluate(()=>window.__debug.game.garage.spin(1.15,-.35));
 await video(16,async()=>{
  await p.waitForTimeout(600);
  await key(p,'ArrowDown');await key(p,'ArrowRight',5,500);await key(p,'ArrowUp');  // Wheels
  await key(p,'ArrowRight',3,1100);
  await key(p,'ArrowDown');await key(p,'ArrowRight');await key(p,'ArrowUp');       // Calipers
  await key(p,'ArrowRight',3,1100);
 });
 await shot(1);
 // The plate, typed.
 await key(p,'ArrowDown');await key(p,'ArrowRight',2);await key(p,'ArrowUp');await p.keyboard.press('Enter');
 await p.keyboard.press('Control+A');await p.keyboard.type('ΑΘΕ 7',{delay:150});await p.waitForTimeout(600);
 await p.keyboard.press('Control+A');await p.keyboard.type('AKE 1960',{delay:150});await p.keyboard.press('Enter');
 await p.evaluate(()=>window.__debug.game.garage.spin(.2,-.2));await p.waitForTimeout(2200);await shot(2);
});
await scene('goals','',async(p,shot,video)=>{
 await open(p);await p.waitForTimeout(2500);
 await video(14,async()=>{
  await p.waitForTimeout(1000);await p.keyboard.down('g');await p.keyboard.up('g');await p.waitForTimeout(3500);
  await key(p,'ArrowDown',4,500);await p.keyboard.press('Escape');await p.waitForTimeout(800);await p.keyboard.press('Escape');
  await p.waitForTimeout(1200);await p.evaluate(()=>window.__debug.game.garage.toast(['author']));
 });
 await p.waitForTimeout(300);await shot(2);
 await open(p);await p.waitForTimeout(1500);await p.keyboard.down('g');await p.keyboard.up('g');await p.waitForTimeout(2500);await shot(1);
});
await scene('on-road','&chase',async(p,shot,video)=>{
 await p.keyboard.press('Enter');
 await p.waitForFunction(()=>document.body.dataset.trial==='countdown'||document.body.dataset.trial==='running',null,{polling:200});
 await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{polling:200});
 await video(15,async()=>{await p.keyboard.down('w');await p.waitForTimeout(9000);await p.keyboard.down('d');await p.waitForTimeout(400);await p.keyboard.up('d');await p.waitForTimeout(3500);});
 await shot(1);await p.keyboard.up('w');
});
await b.close();
const bad=results.filter(r=>r.errors.length);
console.log(bad.length?'SHOWCASE ERRORS '+bad.map(r=>r.name).join(' '):'SHOWCASE OK');
