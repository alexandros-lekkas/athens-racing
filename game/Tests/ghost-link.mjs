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
// Before the server: a missing browser must not leave a server running.
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const dev=spawn('npx',['wrangler','-c',cfg,'dev','--port',String(port),'--ip','127.0.0.1','--persist-to',dir+'/state','--show-interactive-dev-session=false'],
  {env:quiet,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32',shell:process.platform==='win32'});
let log='';dev.stdout.on('data',d=>log+=d);dev.stderr.on('data',d=>log+=d);
const stop=()=>{try{process.platform==='win32'?execFileSync('taskkill',['/pid',String(dev.pid),'/T','/F'],{stdio:'ignore'}):process.kill(-dev.pid);}catch{}};
for(const [sig,code] of [['SIGTERM',143],['SIGINT',130]])process.once(sig,()=>{stop();process.exit(code);});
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
  const q=await context.newPage();q.setDefaultTimeout(240000);
  q.on('pageerror',e=>errors.push(e.message));
  await q.goto(base+'/play#debug&norender&ghost='+id);
  await q.waitForFunction(id=>window.__debug?.game?.ghosts?.pinned?.shared===id,id);
  const pinned=await q.evaluate(()=>{const g=window.__debug.game.ghosts;return {time:g.pinned.time,samples:g.pinned.samples.length,kind:g.reference===g.pinned};});
  assert.ok(Math.abs(pinned.time-ms/1000)<1e-6&&pinned.samples>600&&pinned.kind,'the shared run is the ghost: '+JSON.stringify(pinned));
  // A page frozen for longer than a try's 10 s, just as the answer arrives, asks again.
  const count=page=>page.addInitScript(()=>{const real=window.fetch;window.ghostAsks=0;
    window.fetch=function(u){const x=real.apply(this,arguments);if(!String(u?.url??u).includes('/api/ghosts/'))return x;
      if(++window.ghostAsks===1&&window.freeze)x.then(()=>{const end=performance.now()+window.freeze;while(performance.now()<end);},()=>{});return x;};});
  const f=await context.newPage();f.setDefaultTimeout(240000);
  f.on('pageerror',e=>errors.push(e.message));
  await count(f);await f.addInitScript(()=>{window.freeze=11000;});
  await f.goto(base+'/play#debug&norender&ghost='+id);
  await f.waitForFunction(id=>window.__debug?.game?.ghosts?.pinned?.shared===id,id);
  assert.ok(await f.evaluate(()=>window.ghostAsks)>=2,'the frozen page asked again');
  await f.close();
  // A bad or missing id: nothing pinned, nothing broken.
  const r=await context.newPage();r.setDefaultTimeout(240000);
  r.on('pageerror',e=>errors.push(e.message));
  await count(r);
  await r.goto(base+'/play#debug&norender&ghost=AAAAAAAAAAAAAAAAAAAAAA');
  await r.waitForFunction(()=>document.body.dataset.trial==='countdown');
  await r.waitForTimeout(4000);
  assert.equal(await r.evaluate(()=>window.__debug.game.ghosts.pinned??null),null);
  assert.equal(await r.evaluate(()=>window.ghostAsks),1,'a missing ghost is asked for once');
  assert.deepEqual(errors,[],'no page errors');
  console.log('ghost-link ok');
  // SHOWCASE=<dir>: stills and a clip for the owner, drawn on the GPU (Windows) at 1280x720.
  if(process.env.SHOWCASE)await showcase(process.env.SHOWCASE,id);
}finally{stop();await b.close();}

async function showcase(out,id){
  const {mkdirSync,readdirSync}=await import('node:fs'),{join}=await import('node:path');
  mkdirSync(out,{recursive:true});
  const root=join(process.env.LOCALAPPDATA??process.env.HOME??'.','ms-playwright');
  const ffmpeg=(()=>{try{for(const d of readdirSync(root).filter(n=>n.startsWith('ffmpeg')))for(const f of readdirSync(join(root,d)))if(/^ffmpeg/.test(f))return join(root,d,f);}catch{}return null;})();
  const g=await chromium.launch({headless:true,args:process.platform==='win32'?['--use-angle=gl','--enable-gpu','--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
  try{
    const ctx=await g.newContext({viewport:{width:1280,height:720}}),p=await ctx.newPage();p.setDefaultTimeout(240000);
    p.on('pageerror',e=>console.log('showcase pageerror',e.message));
    const cdp=await ctx.newCDPSession(p);
    const still=async n=>{await p.waitForTimeout(400);await p.screenshot({path:`${out}/${n}.jpg`,quality:88,type:'jpeg'});console.log('still',n);};
    await p.addInitScript(()=>{
      try{const k='vouliagmeni.settings.v1',s=JSON.parse(localStorage.getItem(k)||'{}');s.padReady=true;localStorage.setItem(k,JSON.stringify(s));}catch{}
      const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
      window.pad={connected:true,mapping:'standard',index:0,axes:[0,0,0,0],buttons};window.padOn=false;
      navigator.getGamepads=()=>window.padOn?[window.pad]:[];
      const raf=window.requestAnimationFrame.bind(window);
      const pilot=()=>{
        if(window.padOn&&window.__debug&&document.body.dataset.trial==='running'){
          const d=__debug.drive,q=d.pose(),look=11,target=d.at(q.s+look),lane=d.laneAt(q.s+look),cruise=24;
          const e0=Math.atan2(target.y+Math.cos(target.yaw)*lane-q.y,target.x-Math.sin(target.yaw)*lane-q.x)-q.yaw,e=Math.atan2(Math.sin(e0),Math.cos(e0));
          const lock=Math.min(.55,Math.atan(12.5*2.47/(1+q.speed*q.speed)));
          const throttle=Math.max(0,Math.min(1,(cruise*(.013+.00031*cruise)+.16+9.81*d.at(q.s).grade+3*(cruise-q.speed))/6.85));
          const steer=Math.max(-1,Math.min(1,Math.atan(2*2.47*Math.sin(e)/look)/lock));
          const r=u=>Math.abs(u)<1e-4?0:Math.sign(u)*(.12+.88*Math.abs(u));
          window.pad.axes[0]=r(steer);buttons[7].value=r(throttle);buttons[7].pressed=throttle>.05;
        }
        raf(pilot);
      };
      raf(pilot);
    });
    const state=s=>p.waitForFunction(s=>document.body.dataset.trial===s,s,{timeout:240000,polling:250});
    // The title from a #ghost= link, then the board with its Race buttons.
    await p.goto(base+'/play#debug&quality=high&ghost='+id);
    await state('countdown');
    await p.keyboard.press('Escape');await state('paused');
    await p.click('#trial-quit');
    if(await p.evaluate(()=>document.body.dataset.view==='confirm'))await p.click('#trial-erase');
    await state('menu');
    await p.waitForFunction(id=>window.__debug.game.ghosts.pinned?.shared===id,id);
    await p.waitForTimeout(2500);
    await still('ghost-title');
    await p.click('#trial-board-open');
    await p.locator('#trial-board-list .race').first().waitFor();
    await p.locator('#trial-board-list .race').first().focus();
    await still('ghost-board');
    // Race it: the clip from the click, through the count, chasing the shared run.
    const frames=[];
    const onFrame=f=>{frames.push({t:f.metadata.timestamp,data:Buffer.from(f.data,'base64')});cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{});};
    await p.locator('#trial-board-list .race').first().click();
    await state('countdown');
    await p.evaluate(()=>{window.padOn=true;});
    await state('running');
    await p.waitForTimeout(2000);
    cdp.on('Page.screencastFrame',onFrame);
    await cdp.send('Page.startScreencast',{format:'jpeg',quality:80,maxWidth:1280,maxHeight:720,everyNthFrame:1});
    await p.waitForTimeout(6000);
    await still('ghost-race');
    await p.waitForTimeout(9000);
    await cdp.send('Page.stopScreencast');cdp.off('Page.screencastFrame',onFrame);
    console.log('ghost clip',frames.length,'frames');
    if(ffmpeg&&frames.length>1){
      const {spawn}=await import('node:child_process');
      const fps=25,t1=frames[0].t,n=Math.min(Math.round((frames.at(-1).t-t1)*fps),15*fps);
      const ff=spawn(ffmpeg,['-loglevel','error','-f','image2pipe','-c:v','mjpeg','-r',String(fps),'-i','pipe:0','-y','-an','-c:v','libvpx-vp9','-b:v','2M','-deadline','realtime','-cpu-used','8','-row-mt','1',`${out}/ghost.webm`]);
      ff.stderr.on('data',d=>process.stderr.write(d));ff.stdin.on('error',e=>console.log('ffmpeg pipe',e.message));
      let k=0;
      for(let i=0;i<n;i++){const t=t1+i/fps;while(k+1<frames.length&&frames[k+1].t<=t)k++;if(!ff.stdin.write(frames[k].data))await new Promise(r=>ff.stdin.once('drain',r));}
      ff.stdin.end();await new Promise(r=>ff.on('close',r));
      console.log('encoded ghost.webm');
    }
  }finally{await g.close();}
}
