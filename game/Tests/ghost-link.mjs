// Race-this-ghost end to end against `wrangler dev` with a local D1 on port
// 9656: a run of the game's own car is uploaded as a ghost and posted with its
// score; the Leaderboard screen offers Race on that row and it starts a run
// against it; a #ghost= link pins it as the ghost to beat; a bad link does
// nothing. Usage: node Tests/ghost-link.mjs [page]   (default dist/index.html)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {Tape,encodeTape} from '../Tools/replay-tape.js';
import {newGhostId} from '../Tools/ghost-link.js';
import {Drive} from '../Tools/browser-drive.js';
import {autopilot} from '../Tools/lap.js';

// The game's car on the real course with the benchmark autopilot.
function realRun(cruise=32){
  const course=JSON.parse(fs.readFileSync('Content/Course.json','utf8'));
  const d=new Drive(course.points),tape=new Tape();
  d.s=course.start;d.timing=true;
  tape.begin(d,{course:'',start:course.start,finishAt:course.finish});
  let t=0;
  while(d.s<course.finish){
    const dt=1/60;t+=dt;
    const c=autopilot(d,cruise);
    d.tick(dt,c);
    if(d.s<course.finish)tape.frame(d,d.pose(),0,c.throttle);
  }
  d.penaltyDue=0;
  return tape.end(d,d.pose(),{ms:Math.round(d.clock*1000)});
}

const file=process.argv[2]||'dist/index.html';
const dir='.scratch/ghost-link',port=9656,base=`http://127.0.0.1:${port}`;
fs.rmSync(dir,{recursive:true,force:true});
// Through the shell on Windows, where python3 is found the way `npm run build` finds it.
execFileSync('python3',['Tools/leaderboard/package.py',file,dir+'/release'],{stdio:'inherit',shell:process.platform==='win32'});
const cfg=dir+'/release/wrangler.json';
const quiet={...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'};
execFileSync('npx',['wrangler','d1','execute','vouliagmeni-leaderboard','--local','--persist-to',dir+'/state','--file','Tools/leaderboard/schema.sql','-c',cfg],{stdio:'inherit',env:quiet,shell:process.platform==='win32'});
const dev=spawn('npx',['wrangler','-c',cfg,'dev','--port',String(port),'--ip','127.0.0.1','--persist-to',dir+'/state','--show-interactive-dev-session=false'],
  {env:quiet,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32',shell:process.platform==='win32'});
let log='';dev.stdout.on('data',d=>log+=d);dev.stderr.on('data',d=>log+=d);
const stop=()=>{try{process.platform==='win32'?execFileSync('taskkill',['/pid',String(dev.pid),'/T','/F'],{stdio:'ignore'}):process.kill(-dev.pid);}catch{}};
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
  for(let i=0;;i++){try{if((await fetch(base+'/play/api/scores')).ok)break;}catch{}if(i>180)throw Error('wrangler dev did not start\n'+log);await new Promise(r=>setTimeout(r,500));}
  // A real run: uploaded, checked, and named by its score.
  const run=realRun(),bytes=await encodeTape(run),id=newGhostId(),ms=run.meta.ms;
  console.log(`run ${(ms/1000).toFixed(1)} s, ${run.n} samples, ${(bytes.length/1024).toFixed(1)} KB`);
  const headers={origin:base,'content-type':'application/octet-stream'};
  const up=await fetch(base+'/play/api/ghosts?id='+id,{method:'POST',headers,body:bytes});
  const verdict=await up.json();
  assert.equal(up.status,200,JSON.stringify(verdict));assert.equal(verdict.verdict,'ok','a real run passes: '+JSON.stringify(verdict));
  const third=Math.floor(ms/3);
  const post=await fetch(base+'/play/api/scores',{method:'POST',headers:{origin:base,'content-type':'application/json'},
    body:JSON.stringify({name:'Ghost Test',ms,sectors:[third,third,ms-2*third],device:'keyboard',ghost:id})});
  assert.equal(post.status,200,await post.text());
  const back=new Uint8Array(await (await fetch(base+'/play/api/ghosts/'+id)).arrayBuffer());
  assert.deepEqual(back,bytes,'the ghost downloads as uploaded');

  const context=await b.newContext({viewport:{width:1280,height:720}});
  const p=await context.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(90000);
  const trial=s=>p.waitForFunction(s=>document.body.dataset.trial===s,s,{timeout:240000}).catch(async e=>{
    console.log('waiting for',s,'errors',errors,await p.evaluate(()=>({...document.body.dataset,load:document.querySelector('#load-stage')?.textContent})).catch(()=>null));throw e;});
  // The leaderboard row offers its ghost.
  await p.goto(base+'/play#debug&norender');
  await trial('countdown');
  await p.keyboard.press('Escape');await trial('paused');
  // Menu from the pause asks before throwing the run away.
  await p.click('#trial-quit');
  if(await p.evaluate(()=>document.body.dataset.view==='confirm'))await p.click('#trial-erase');
  await trial('menu');
  await p.waitForSelector('#trial-board-open:not([hidden])');
  await p.click('#trial-board-open');
  const race=p.locator('#trial-board-list .race');
  await race.first().waitFor();
  assert.match(await race.first().getAttribute('aria-label'),/^Race Ghost Test /);
  // Reachable by keyboard: Down from Back's neighbour lands on it.
  const focusable=await p.evaluate(()=>[...document.querySelectorAll('#trial-board-screen .item:not([hidden])')].map(e=>e.className));
  assert.ok(focusable.some(c=>c.includes('race')),'the Race button is a focusable item');
  await race.first().click();
  await p.waitForFunction(id=>window.__debug.game.ghosts.pinned?.shared===id,id);
  await trial('countdown');
  await p.screenshot({path:dir+'/raced.jpg',quality:70});
  // A link pins it on load.
  const q=await context.newPage();
  q.on('pageerror',e=>errors.push(e.message));
  await q.goto(base+'/play#debug&norender&ghost='+id);
  await q.waitForFunction(id=>window.__debug?.game?.ghosts?.pinned?.shared===id,id);
  const pinned=await q.evaluate(()=>{const g=window.__debug.game.ghosts;return {time:g.pinned.time,samples:g.pinned.samples.length,kind:g.reference===g.pinned};});
  assert.ok(Math.abs(pinned.time-ms/1000)<1e-6&&pinned.samples>600&&pinned.kind,'the shared run is the ghost: '+JSON.stringify(pinned));
  // A bad or missing id: nothing pinned, nothing broken.
  const r=await context.newPage();
  r.on('pageerror',e=>errors.push(e.message));
  await r.goto(base+'/play#debug&norender&ghost=AAAAAAAAAAAAAAAAAAAAAA');
  await r.waitForFunction(()=>document.body.dataset.trial==='countdown');
  await r.waitForTimeout(1500);
  assert.equal(await r.evaluate(()=>window.__debug.game.ghosts.pinned??null),null);
  assert.deepEqual(errors,[],'no page errors');
  console.log('ghost-link ok');
}finally{await b.close();stop();}
