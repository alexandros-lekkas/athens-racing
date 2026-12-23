// Anonymous performance telemetry: Tools/leaderboard/perf.js (POST /play/api/perf
// on the leaderboard's Worker) and the public page's reporter in Tools/player.html.
// 1. The Worker in Node over an in-memory SQLite that behaves like D1: field
//    validation and clamping, same origin, the 4 KB body cap, 4 posts a session,
//    30 posts a client a day, the 40,000-row daily budget (apart from the
//    leaderboard's), distinct errors counted and capped at 2,000 rows, 30-day
//    pruning, the shared daily salt, and that no user-agent string, address or
//    city is stored.
// 2. The packaged page in headless Chrome against `wrangler dev` with a local
//    D1: a desktop session (load, 30 s of driving, pause, resumed, closed: 4
//    posts) and a phone session (load, finish; closing adds nothing new: 2
//    posts) each make exactly one row with the expected fields; errors land in perf_errors; Global Privacy
//    Control, Do Not Track and a file URL send nothing.
// Usage: node Tests/perf-telemetry.mjs [page] [--unit]   (page default dist/index.html)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import worker from '../Tools/leaderboard/worker.js';
import {PERF,PERF_COLUMNS,checkPerf} from '../Tools/leaderboard/perf.js';

// ---- A D1 stand-in (as Tests/leaderboard.mjs): batch runs in one transaction ----
function fakeD1(){
  const db=new DatabaseSync(':memory:');
  db.exec(fs.readFileSync('Tools/leaderboard/schema.sql','utf8'));
  const exec=(sql,args)=>{
    const p=db.prepare(sql);
    if(/^\s*SELECT/i.test(sql))return {results:p.all(...args).map(r=>({...r})),meta:{changes:0}};
    return {results:[],meta:{changes:Number(p.run(...args).changes)}};
  };
  const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),
    async first(){return exec(sql,args).results[0]??null;},async all(){return exec(sql,args);},async run(){return exec(sql,args);}});
  return {sql:db,prepare:sql=>statement(sql),
    async batch(list){db.exec('BEGIN');try{const out=list.map(s=>exec(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
const UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const hexId=i=>i.toString(16).padStart(32,'0');
function summary(id,extra={}){
  return {id,n:1,build:'b123',route:'/play',device:'desktop',os:'linux',browser:'chrome',major:133,gpu:'RTX 30',
    cores:12,memory:8,vw:1280,vh:720,dpr:1,tier:'high',auto:1,resolution:'auto',rw:1280,rh:720,input:'keyboard',
    titleMs:2400,frameMs:2100,longMs:900,fpsMedian:60.2,fpsP5:48.5,worstMs:120,over50:3,over250:0,frames:1900,drivenS:31.5,
    distance:820,finished:0,resChanges:0,tierChanges:0,lost:0,errors:0,errs:[],...extra};
}

async function unit(){
  // ---- Validation and clamping ----
  let v=checkPerf(summary(hexId(1)),'GR').value;
  assert.equal(v.row.country,'GR');assert.equal(v.row.fps_median,60.2);assert.equal(v.row.memory,8);assert.equal(v.row.tier_auto,1);
  for(const bad of [null,[],'x',{},{id:'abc'},{id:hexId(0xabc).toUpperCase()},{id:hexId(1)+'0'}])assert.ok(checkPerf(bad).error,JSON.stringify(bad));
  v=checkPerf(summary(hexId(2),{route:'/elsewhere',device:'fridge',os:'beos',browser:'mosaic',major:-5,vw:1e9,vh:'720',dpr:-1,memory:6,cores:9999,
    tier:'High!',auto:'yes',resolution:'8k',input:'wheel',titleMs:-1,frameMs:'fast',fpsMedian:Infinity,fpsP5:5000,worstMs:1e12,
    drivenS:1e9,distance:99999,finished:7,build:'x'.repeat(65),gpu:'GPU\u0000\u202e evil\n'+'z'.repeat(300),
    ua:UA,ip:'203.0.113.9',errs:[{message:'a',at:'b',count:1e6},{message:'',at:'x'},'junk',{message:'c\u0007d',count:-3},{message:'fourth'}]}),'Athens').value;
  const r=v.row;
  assert.deepEqual([r.route,r.device,r.os,r.browser,r.browser_major,r.viewport_w,r.viewport_h,r.dpr,r.memory,r.cores],['other','desktop','other','other',0,16384,0,0,4,256]);
  assert.deepEqual([r.tier,r.tier_auto,r.resolution,r.input,r.title_ms,r.first_frame_ms,r.fps_median,r.fps_p5,r.worst_ms],['',null,'','',0,null,null,1000,600000]);
  assert.deepEqual([r.driven_s,r.distance_m,r.finished,r.build,r.country],[86400,20000,0,'','']);
  assert.equal(r.gpu,'unknown');
  assert.deepEqual(v.errors,[],'3 errors at most, empty messages and junk dropped');
  assert.ok(!PERF_COLUMNS.some(c=>/ua|agent|ip|addr|city|client/.test(c)),'no column for a user agent, address or city');
  assert.ok(!('ua' in v.row)&&!('ip' in v.row),'unknown fields are dropped');

  // The two longest pauses and the screen's rate: known words only, at most two.
  const paused=JSON.parse(checkPerf(summary(hexId(4),{timing:{gate:9.44,gateBy:'limit',hz:120.4,pauses:[{ms:746.2,at:9.44,camera:'chase',cause:'shader',url:'x'},{ms:260,at:-3,camera:'moon',cause:'<b>'},{ms:51}]}})).value.row.timing);
  assert.equal(paused.hz,120);
  assert.deepEqual([paused.gate,paused.gateBy],[9.4,'limit']);
  assert.deepEqual(paused.pauses,[{ms:746,at:9.4,camera:'chase',cause:'shader'},{ms:260,at:0,camera:'',cause:'unknown'}]);

  // ---- The handler ----
  let now=Date.UTC(2026,11,14,10,0,0);
  const DB=fakeD1(),pending=[];
  const env={DB,CACHE:null,NOW:()=>now,ASSETS:{fetch:()=>new Response('asset')}};
  const ctx={waitUntil:p=>pending.push(p)};
  const origin='https://athensracing.com',url=origin+'/play/api/perf';
  const call=async req=>{const res=await worker.fetch(req,env,ctx);await Promise.all(pending.splice(0));return {status:res.status,data:await res.json().catch(()=>null)};};
  const request=(body,{ip='203.0.113.7',headers={},cf={country:'GR',city:'Athens',latitude:'37.98'}}={})=>{
    const req=new Request(url,{method:'POST',headers:{origin,'content-type':'text/plain;charset=UTF-8','cf-connecting-ip':ip,'user-agent':UA,'sec-fetch-site':'same-origin',...headers},
      body:typeof body==='string'?body:JSON.stringify(body)});
    Object.defineProperty(req,'cf',{value:cf});
    return req;
  };
  const post=(body,opts)=>call(request(body,opts));
  const count=(t,where='1')=>DB.sql.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${where}`).get().n;

  assert.equal((await call(new Request(url))).status,405);
  assert.equal((await post(summary(hexId(3)),{headers:{origin:'https://evil.example'}})).status,403);
  assert.equal((await post(summary(hexId(3)),{headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await call(new Request(url,{method:'POST',body:'{}'}))).status,403,'no Origin');
  const big=summary(hexId(3),{pad:'x'.repeat(PERF.bodyBytes)});
  assert.equal((await post(big)).status,413,'over 4 KB');
  assert.equal((await post('{nope')).status,400);
  assert.deepEqual((await post({id:'x'})).data,{error:'id'});
  assert.equal(count('perf_limits')+count('perf_sessions')+count('perf_budget'),0,'refused posts write nothing');

  // A session: four cumulative posts make one row; a fifth is refused.
  const id=hexId(10);
  for(let n=1;n<=4;n++){
    now+=1000;
    const res=await post(summary(id,{n,tuning:{from:'low',to:'potato',height:720,target:480,before:17,after:38,actual:480,choice:'timer',raw:'discard'},frames:n*100,drivenS:n*10,errors:n>2?1:0,errs:n===3?[{message:'error',at:'tick (play:12:5)',count:1}]:[]}));
    assert.deepEqual(res,{status:200,data:{ok:true}},'post '+n);
  }
  let res=await post(summary(id,{n:5}));
  assert.deepEqual(res,{status:429,data:{stop:'session'}});
  let row=DB.sql.prepare('SELECT * FROM perf_sessions').get();
  assert.deepEqual(JSON.parse(row.timing).tuning,{from:'low',to:'potato',height:720,target:480,before:17,after:38,actual:480,choice:'timer'});
  assert.equal(count('perf_sessions'),1);
  assert.deepEqual([row.posts,row.frames,row.driven_s,row.errors,row.country,row.gpu,row.created<row.updated],[4,400,40,1,'GR','RTX 30',true]);
  assert.equal(count('perf_errors'),1);
  assert.equal(DB.sql.prepare('SELECT errors FROM perf_meta').get().errors,1,'the distinct-error count follows the inserts');

  // Distinct errors: the same message, line, build and device adds to its count.
  const boom={message:'rejection',at:'frame (play:1:2)',count:2};
  await post(summary(hexId(11),{errs:[boom]}));
  await post(summary(hexId(12),{errs:[{...boom,count:3}]}));
  await post(summary(hexId(13),{errs:[boom],build:'b124'}));
  await post(summary(hexId(14),{errs:[boom],device:'phone'}));
  assert.deepEqual(DB.sql.prepare("SELECT build,device,count FROM perf_errors WHERE message='rejection' ORDER BY id").all().map(r=>({...r})),
    [{build:'b123',device:'desktop',count:5},{build:'b124',device:'desktop',count:2},{build:'b123',device:'phone',count:2}]);
  assert.equal(DB.sql.prepare('SELECT errors FROM perf_meta').get().errors,count('perf_errors'));
  // The 2,000-row cap: a full table takes no new message but still counts known ones.
  DB.sql.prepare('UPDATE perf_meta SET errors=?').run(PERF.maxErrors);
  await post(summary(hexId(15),{errs:[{message:'console.error'},boom]}));
  assert.equal(count('perf_errors',"message='console.error'"),0,'no new row past 2,000');
  assert.equal(DB.sql.prepare("SELECT count FROM perf_errors WHERE message='rejection' AND build='b123' AND device='desktop'").get().count,7);
  DB.sql.prepare('UPDATE perf_meta SET errors=?').run(count('perf_errors'));

  // Per client: 30 posts a day, then refused with stop 'day'; another client is not.
  const used=count('perf_limits')?DB.sql.prepare('SELECT count FROM perf_limits').get().count:0;
  for(let i=used;i<PERF.perDay;i++)assert.equal((await post(summary(hexId(100+i)))).status,200,'post '+(i+1));
  res=await post(summary(hexId(200)));
  assert.deepEqual(res,{status:429,data:{stop:'day'}});
  assert.equal((await post(summary(hexId(201)),{ip:'198.51.100.4'})).status,200,'another client');

  // No raw user agent, address, city or coordinates anywhere; the client hash only in perf_limits.
  const tables=DB.sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t=>t.name);
  const dump=JSON.stringify(tables.map(t=>DB.sql.prepare('SELECT * FROM '+t).all()));
  for(const s of ['Mozilla','AppleWebKit','203.0.113.7','198.51.100.4','Athens','37.98'])assert.ok(!dump.includes(s),s);
  const hashes=DB.sql.prepare('SELECT client FROM perf_limits').all().map(r=>r.client);
  assert.ok(hashes.every(h=>/^[0-9a-f]{32}$/.test(h)));
  const outside=JSON.stringify(tables.filter(t=>t!=='perf_limits'&&t!=='limits').map(t=>DB.sql.prepare('SELECT * FROM '+t).all()));
  assert.ok(hashes.every(h=>!outside.includes(h)),'the client hash is only in the rate-limit tables');

  // The daily budget: 40,000 estimated rows; the leaderboard keeps its own.
  const day=new Date(now).toISOString().slice(0,10);
  DB.sql.prepare('UPDATE perf_budget SET writes=? WHERE day=?').run(PERF.dailyWrites-PERF.writeCost,day);
  assert.equal((await post(summary(hexId(300)),{ip:'192.0.2.1'})).status,200,'the last post inside the budget');
  res=await post(summary(hexId(301)),{ip:'192.0.2.2'});
  assert.deepEqual(res,{status:503,data:{stop:'day'}});
  assert.equal(DB.sql.prepare('SELECT writes FROM perf_budget').get().writes,PERF.dailyWrites);
  const run={name:'Budget',ms:331400,sectors:[110467,110467,110466],device:'keyboard',build:'b'};
  const score=await call(new Request(origin+'/play/api/scores',{method:'POST',headers:{origin,'cf-connecting-ip':'192.0.2.3','sec-fetch-site':'same-origin'},body:JSON.stringify(run)}));
  assert.equal(score.status,200,'the leaderboard is not held by the perf budget');

  // A new day: the first post (perf or score) makes the salt and runs both cleanups:
  // yesterday's limits and budgets go, sessions and errors past 30 days go, errors pruned to 2,000.
  const old=now-31*24*3600e3;
  DB.sql.prepare("UPDATE perf_sessions SET created=? WHERE id=?").run(old,hexId(10));
  const insert=DB.sql.prepare("INSERT INTO perf_errors(message,at,build,device,count,first_seen,last_seen) VALUES(?,'','b','desktop',1,?,?)");
  DB.sql.exec('BEGIN');for(let i=0;i<PERF.maxErrors+50;i++)insert.run('bulk '+i,now,now+i);DB.sql.exec('COMMIT');
  DB.sql.prepare("UPDATE perf_errors SET last_seen=? WHERE message='rejection' AND build='b124'").run(old);
  const salt=DB.sql.prepare('SELECT salt FROM salts').get().salt;
  const sessions=count('perf_sessions');
  now+=24*3600e3;
  assert.equal((await post(summary(hexId(400)),{ip:'192.0.2.2'})).status,200);
  assert.notEqual(DB.sql.prepare('SELECT salt FROM salts').get().salt,salt,'a new salt');
  assert.equal(count('salts'),1);assert.equal(count('perf_limits'),1);assert.equal(count('perf_budget'),1);
  assert.equal(count('limits'),0,"the leaderboard's limits go too");assert.equal(count('budget'),0);
  assert.equal(count('perf_sessions',`id='${hexId(10)}'`),0,'a session past 30 days is deleted');
  assert.equal(count('perf_sessions'),sessions,'the others stay (one gone, one new)');
  assert.equal(count('perf_errors',"build='b124'"),0,'an error not seen for 30 days is deleted');
  assert.equal(count('perf_errors'),PERF.maxErrors,'pruned to 2,000 distinct errors');
  assert.equal(DB.sql.prepare('SELECT errors FROM perf_meta').get().errors,PERF.maxErrors);
  // Every caller can see the same old count before its batch starts.
  const racing=await Promise.all(Array.from({length:10},()=>post(summary(hexId(999),{errs:[{message:'error',at:'1:6'}]}))));
  assert.equal(racing.filter(r=>r.status===200).length,4);
  assert.equal(racing.filter(r=>r.status===429).length,6);
  assert.equal(DB.sql.prepare('SELECT posts FROM perf_sessions WHERE id=?').get(hexId(999)).posts,4);
  assert.equal(DB.sql.prepare('SELECT SUM(count) AS n FROM perf_limits').get().n,5);
  assert.equal(DB.sql.prepare('SELECT writes FROM perf_budget').get().writes,5*PERF.writeCost+4*PERF.errorCost);
  console.log('unit: PASS');
}

// ---- The page against wrangler dev ----
async function page(file){
  const {chromium}=await import('playwright');
  const dir='.scratch/perf-telemetry/test',port=8792,base=`http://127.0.0.1:${port}`;
  fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
  execFileSync('python3',['Tools/leaderboard/package.py',file,dir+'/release'],{stdio:'inherit'});
  const cfg=dir+'/release/wrangler.json';
  const quiet={...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'};
  const d1=args=>execFileSync('npx',['wrangler','d1','execute','vouliagmeni-leaderboard','--local','--persist-to',dir+'/state','-c',cfg,...args],{env:quiet,encoding:'utf8',stdio:['ignore','pipe','ignore']});
  const query=sql=>JSON.parse(d1(['--json','--command',sql]))[0].results;
  d1(['--file','Tools/leaderboard/schema.sql']);
  // Before the server: a missing browser must not leave a server running.
  const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const dev=spawn('npx',['wrangler','-c',cfg,'dev','--port',String(port),'--ip','127.0.0.1','--persist-to',dir+'/state','--show-interactive-dev-session=false'],{env:quiet,stdio:['ignore','pipe','pipe'],detached:true});
  const stop=()=>{if(dev.pid&&dev.exitCode===null)try{process.kill(-dev.pid,'SIGTERM');}catch{}};
  for(const [sig,code] of [['SIGTERM',143],['SIGINT',130]])process.once(sig,()=>{stop();process.exit(code);});
  let log='';dev.stdout.on('data',d=>log+=d);dev.stderr.on('data',d=>log+=d);
  const bodies=[];
  const watch=p=>p.on('request',r=>{if(r.url().includes('/play/api/perf'))bodies.push(r.postData()??'');});
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const settle=async(n,ms=15000)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(250))if(query('SELECT COALESCE(SUM(posts),0) n FROM perf_sessions')[0].n>=n)return;};
  try{
    for(let i=0;;i++){try{if((await fetch(base+'/play/api/scores')).ok)break;}catch{}if(i>120)throw Error('wrangler dev did not start\n'+log);await wait(500);}
    const build=fs.readFileSync(file,'utf8').match(/const buildId='(\w+)'/)[1];
    const length=await (async()=>{
      // Desktop on /play: load, 30 s of driving with two errors, pause, then the page is closed.
      const context=await b.newContext({viewport:{width:1280,height:720}});
      const p=await context.newPage(),errors=[];watch(p);
      p.on('pageerror',e=>{if(!/perf test/.test(e.message))errors.push(e.message);});
      await p.goto(base+'/play#debug&norender');
      await p.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:90000});
      await settle(1);
      assert.equal(query('SELECT posts FROM perf_sessions')[0]?.posts,1,'the load post');
      await p.evaluate(()=>{setTimeout(()=>{throw new Error('perf test boom https://athensracing.com/play?secret=1');});console.error('perf test console');});
      await p.keyboard.down('KeyW');
      await p.waitForTimeout(31500);
      await p.keyboard.up('KeyW');
      await settle(2);
      assert.equal(query('SELECT posts FROM perf_sessions')[0].posts,2,'the post after 30 s of driving');
      await p.keyboard.press('Escape');
      await p.waitForFunction(()=>document.body.dataset.trial==='paused');
      await settle(3);
      const length=await p.evaluate(()=>course.finish-course.start);
      // Nothing new since the pause post: hiding the page sends nothing.
      await p.evaluate(()=>dispatchEvent(new Event('pagehide')));
      await p.waitForTimeout(800);
      assert.equal(bodies.length,3,'no post without news');
      // Resumed and driven a little more: closing the page sends the last summary.
      await p.keyboard.press('Escape');
      await p.waitForFunction(()=>document.body.dataset.trial==='running');
      await p.waitForTimeout(1500);
      await p.close({runBeforeUnload:true});
      await settle(4);
      assert.deepEqual(errors,[]);
      await context.close();
      return length;
    })();
    let rows=query('SELECT * FROM perf_sessions');
    assert.equal(rows.length,1,'one row for the session');
    let s=rows[0];
    console.log('desktop session',JSON.stringify(s));
    assert.equal(s.build,build.slice(0,16));
    assert.deepEqual([s.posts,s.route,s.device,s.os,s.browser,s.input,s.viewport_w,s.viewport_h,s.finished],[4,'/play','desktop','linux','chrome','keyboard',0,0,0]);
    assert.ok(s.browser_major===0&&s.cores===0&&s.gpu.length>0&&s.tier&&s.resolution&&s.render_w>0&&s.render_h>0,'device fields');
    assert.ok(s.title_ms>0&&s.first_frame_ms>0,'load times');
    assert.ok(s.frames>100&&s.fps_median>0&&s.fps_p5>0&&s.fps_p5<=s.fps_median&&s.worst_ms>0&&s.driven_s>=31,'frame statistics');
    assert.ok(s.distance_m>0&&s.distance_m<length,'distance');
    assert.equal(s.errors,2);assert.equal(s.context_lost,0);
    const errs=query('SELECT message,at,device,count FROM perf_errors ORDER BY message');
    console.log('errors',JSON.stringify(errs));
    assert.equal(errs.length,2);
    assert.ok(errs.some(e=>e.message==='console.error'),'a console error');
    assert.ok(errs.some(e=>e.message==='error'&&/^\d+:\d+$/.test(e.at)),'only error category and coordinates');
    assert.ok(errs.every(e=>e.device==='desktop'&&e.count===1));
    assert.equal(query('SELECT errors FROM perf_meta')[0].errors,2,'changes() counted the new rows in D1');
    assert.equal(query('SELECT count FROM perf_limits')[0].count,4);
    assert.ok(bodies.length>=3,'the posts seen (a beacon from a closing page is not)');
    assert.ok(bodies.every(t=>t.length<=PERF.bodyBytes&&!/Mozilla|AppleWebKit|HeadlessChrome/.test(t)),'no user-agent string is sent');

    // A phone on /play/embed: load, a finished run, closed.
    const phone=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,
      userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36'});
    const q=await phone.newPage();watch(q);
    await q.goto(base+'/play/embed#debug&norender');
    // Upright, the first count waits behind the turn prompt until the player turns the phone or plays on.
    await q.waitForFunction(()=>document.body.dataset.trial==='paused',null,{timeout:90000});await q.locator('#touch-rotate .stay').tap();
    await q.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:90000});
    await settle(5);
    for(const [f,c] of [[1/3+.0005,112.2],[2/3+.0005,224.4],[1.0003,336.6]]){
      await q.evaluate(([f,clock])=>{const d=__debug.drive;d.s=course.start+(course.finish-course.start)*f;d.clock=clock;d.relativeYaw=0;},[f,c]);
      await q.waitForTimeout(1300);
    }
    await q.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
    await settle(6);
    await q.close({runBeforeUnload:true});  // nothing new since the finish: no third post
    await wait(1500);
    await phone.close();
    s=query("SELECT * FROM perf_sessions WHERE route='/play/embed'")[0];
    console.log('phone session',JSON.stringify(s));
    assert.deepEqual([s.posts,s.device,s.os,s.browser,s.browser_major,s.input,s.finished],[2,'phone','android','chrome',0,'touch',1]);
    assert.ok(s.distance_m>length*.6,'the run got past two thirds');

    // Global Privacy Control, Do Not Track and a file URL: nothing.
    const sent=bodies.length;
    for(const init of [()=>Object.defineProperty(Navigator.prototype,'globalPrivacyControl',{get:()=>true}),()=>Object.defineProperty(Navigator.prototype,'doNotTrack',{get:()=>'1'})]){
      const c=await b.newContext({viewport:{width:960,height:540}}),x=await c.newPage();watch(x);
      await x.addInitScript(init);
      await x.goto(base+'/play#debug&norender');
      await x.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:90000});
      await x.waitForTimeout(1500);
      await x.close({runBeforeUnload:true});await c.close();
    }
    const f=await b.newPage();watch(f);
    await f.goto('file://'+process.cwd()+'/'+file+'#debug&norender');
    await f.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:90000});
    await f.waitForTimeout(1500);await f.close({runBeforeUnload:true});
    await wait(1500);
    assert.equal(bodies.length,sent,'no posts with GPC, DNT or from file:');
    rows=query('SELECT COUNT(*) n FROM perf_sessions');
    assert.equal(rows[0].n,2,'exactly two sessions');
    const tables=query("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'perf_%' AND name<>'perf_limits'").map(t=>t.name);
    const dump=JSON.stringify(tables.map(t=>query('SELECT * FROM '+t)));
    for(const s of ['Mozilla','127.0.0.1','Pixel 8','secret'])assert.ok(!dump.includes(s),s);
    console.log('page: PASS');
  }finally{
    stop();await b.close();
  }
}

const args=process.argv.slice(2);
await unit();
if(!args.includes('--unit'))await page(args.find(a=>!a.startsWith('--'))??'dist/index.html');
