// Ghosts: Tools/leaderboard/ghost-store.js (the upload and download API and
// the plausibility check), its hook and the ghost column in worker.js, and
// Tools/ghost-link.js. Pure Node over an in-memory SQLite that behaves like D1
// (the fake from Tests/leaderboard.mjs, copied), no browser.
//   node Tests/ghost-store.mjs   (from game/)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker,{LIMITS,checkRun} from '../Tools/leaderboard/worker.js';
import {plausible,GHOST,COURSE,CHECK} from '../Tools/leaderboard/ghost-store.js';
import {GHOST_ID,newGhostId,ghostUrl,ghostIdFrom,uploadGhost,fetchGhost} from '../Tools/ghost-link.js';
import {Tape,encodeTape,decodeTape,CH,CUT} from '../Tools/replay-tape.js';
import {Drive} from '../Tools/browser-drive.js';
import {autopilot} from '../Tools/lap.js';

// ---- A D1 stand-in (Tests/leaderboard.mjs), binding ArrayBuffers as BLOBs ----
function fakeD1(){
  const db=new DatabaseSync(':memory:');
  db.exec(fs.readFileSync('Tools/leaderboard/schema.sql','utf8'));
  let calls=0;
  const exec=(sql,raw)=>{
    const args=raw.map(a=>a instanceof ArrayBuffer?new Uint8Array(a):a);
    const p=db.prepare(sql);
    if(/^\s*SELECT/i.test(sql))return {results:p.all(...args).map(r=>({...r})),meta:{changes:0}};
    return {results:[],meta:{changes:Number(p.run(...args).changes)}};
  };
  const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),
    async first(){calls++;return exec(sql,args).results[0]??null;},
    async all(){calls++;return exec(sql,args);},
    async run(){calls++;return exec(sql,args);}});
  return {sql:db,get calls(){return calls;},prepare:sql=>statement(sql),
    async batch(list){calls++;db.exec('BEGIN');try{const out=list.map(s=>exec(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
function fakeCache(){
  const store=new Map();
  return {store,async match(req){return store.get(req.url)?.clone();},async put(req,res){store.set(req.url,res.clone());},async delete(req){return store.delete(req.url);}};
}

// ---- Runs --------------------------------------------------------------------------
let seed=11;const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647);
const road={at:s=>({x:s,y:30*Math.sin(s/400),z:0,yaw:Math.atan(30/400*Math.cos(s/400)),grade:0}),axleChord:s=>({z:2*Math.sin(s/900),pitch:.002*Math.cos(s/900)})};
const pose=d=>({s:d.s,yaw:d.at(d.s).yaw,pitch:0,z:d.axleChord(d.s).z,steer:0,speed:d.speed,lateral:d.lateral,rpm:3000,gear:d.speed<0?-1:3,surface:new Uint8Array(4)});
// A whole run along a fake road the way the game records one: launch from
// rest (7.5 m/s² falling with speed), bends from 80 to 180 km/h, a 245 km/h
// straight, a slide, frame-time jitter and hitches, a crash charge served into
// the clock, a recover 35 m back (+10 s fee), a stop and a short reverse; the
// official time is the clock at the line plus the trial's fees, and the
// finish clears outstanding charges before the tape ends (Tools/trial.js).
function legitRun(fps=60){
  const d={...road,s:COURSE.start,offset:2,clock:0,speed:0,lateral:0,wallPenalty:0,recoverPenalty:0,penaltyDue:0};
  const tape=new Tape();
  tape.begin(d,{course:'',start:COURSE.start,finishAt:COURSE.finish});
  let t=0,fees=0,recovered=false,crashed=false,prevS=d.s,prevClock=0;
  for(;;){
    let dt=(.8+.4*rnd())/fps;if(rnd()<.002)dt*=6;
    t+=dt;
    const target=t>250&&t<255?0:t>=255&&t<257?-3:d.s>5000&&d.s<6400?68:36+14*Math.sin(d.s/600);
    const a=Math.max(-10,Math.min(7.5*(1-Math.max(0,d.speed)/90),(target-d.speed)/dt));
    d.speed+=a*dt;d.lateral=1.5*Math.sin(t/3);
    d.s+=d.speed*dt*(1+.05*Math.sin(d.s/300));
    if(!crashed&&t>200){crashed=true;d.penaltyDue+=2.5;d.wallPenalty+=2.5;fees+=3*.5;}
    const charge=Math.min(d.penaltyDue,3*dt);d.penaltyDue-=charge;d.clock+=dt+charge;
    if(!recovered&&t>120){recovered=true;d.s-=35;d.speed=1.4;fees+=10;}
    if(d.s>=COURSE.finish){
      const official=prevClock+(d.clock-prevClock)*(COURSE.finish-prevS)/(d.s-prevS)+fees+d.penaltyDue;
      d.penaltyDue=0;
      return tape.end(d,pose(d),{ms:Math.round(official*1000),practice:false});
    }
    tape.frame(d,pose(d),0,.8);
    prevS=d.s;prevClock=d.clock;
  }
}
// The game's own car (Tools/browser-drive.js) on the real course with the
// benchmark autopilot, full throttle from the line.
function realRun(){
  const course=JSON.parse(fs.readFileSync('Content/Course.json','utf8'));
  assert.deepEqual({start:course.start,finish:course.finish},COURSE,'COURSE is Content/Course.json');
  const d=new Drive(course.points),tape=new Tape();
  d.s=course.start;d.timing=true;
  tape.begin(d,{course:'',start:course.start,finishAt:course.finish});
  let t=0;
  while(d.s<course.finish){
    const dt=(.8+.4*rnd())/60;t+=dt;
    const c=autopilot(d,36+10*Math.sin(t/15));
    if(t<6)c.throttle=1;
    d.tick(dt,c);
    if(d.s<course.finish)tape.frame(d,d.pose(),0,c.throttle);
  }
  d.penaltyDue=0;
  return tape.end(d,d.pose(),{ms:Math.round(d.clock*1000)});
}
const copy=t=>({...t,meta:{...t.meta},ch:t.ch.map(a=>a.slice())});
const reasons=t=>plausible(t,{floorMs:LIMITS.floorMs}).reasons;

const legitBytes=await encodeTape(legitRun());
const legit=await decodeTape(legitBytes);
const physical=(legit.n-1)/20;
assert.ok(physical>290&&physical<330,'a realistic physical time: '+physical);
assert.ok([...legit.ch[CH.flags]].some(f=>f&CUT),'the recover is marked');
console.log(`legit run: ${physical.toFixed(1)} s physical, ${(legit.meta.ms/1000).toFixed(1)} s official, ${(legitBytes.length/1024).toFixed(1)} KB`);
assert.ok(legitBytes.length<GHOST.maxBytes/3,'a real run is far under the limit');

// ---- The plausibility check ------------------------------------------------------
{
  assert.deepEqual(plausible(legit,{floorMs:LIMITS.floorMs}),{verdict:'ok',reasons:[]});
  for(const fps of [20,30,144]){
    const run=await decodeTape(await encodeTape(legitRun(fps)));
    assert.deepEqual(reasons(run),[],'legit at '+fps+' fps');
  }
  const real=await decodeTape(await encodeTape(realRun()));
  assert.deepEqual(reasons(real),[],'the game\'s own car');
  // The recorder can miss the CUT when the jump frame falls between samples:
  // a recover is still a recover.
  {const t=copy(legit);t.ch[CH.flags].forEach((f,i,a)=>a[i]=f&~CUT);assert.deepEqual(reasons(t),[],'an unmarked recover');}
  const station=(t,f)=>{const S=t.ch[CH.s];for(let i=0;i<t.n;i++)S[i]=Math.round(f(S[i]/100,i)*100);};
  const at=Math.round(legit.n/2);
  const cheats={
    // A jump forward with no recover.
    teleport:t=>station(t,(s,i)=>i>=at?s+150:s),
    // A jump forward dressed as a recover.
    teleportCut:t=>{station(t,(s,i)=>i>=at?s+150:s);t.ch[CH.flags][at]|=CUT;},
    // 120 m/s for five seconds.
    speed:t=>{for(let i=at;i<at+100;i++)t.ch[CH.speed][i]=12000;},
    // The road covered 30 % faster than the car's speed says.
    rate:t=>station(t,s=>COURSE.start+(s-COURSE.start)*1.3),
    // 10 to 40 m/s in a second.
    accel:t=>{for(let i=0;i<=20;i++)t.ch[CH.speed][at+i]=1000+150*i;},
    // An official time faster than the clock at the line.
    time:t=>{t.meta.ms-=20000;},
    // A clock slower than physical time.
    clock:t=>{const C=t.ch[CH.clock];for(let i=0;i<t.n;i++)C[i]=Math.round(C[i]*.8);},
    // Stopped 2 km short.
    distance:t=>{t.n-=Math.round(2000/35*20);t.ch=t.ch.map(a=>a.slice(0,t.n));},
    practice:t=>{t.meta.practice=true;},
    start:t=>station(t,s=>s+500),
    course:t=>{t.meta.finishAt=5000;},
    // Every fourth sample dropped: the same driving in three quarters of the time.
    pace:t=>{const keep=[...Array(t.n).keys()].filter(i=>i%4!==3);t.n=keep.length;t.ch=t.ch.map(a=>Int32Array.from(keep,i=>a[i]));
      const C=t.ch[CH.clock];for(let i=0;i<t.n;i++)C[i]=Math.round(C[i]*.75);t.meta.ms=Math.round(t.meta.ms*.75);},
  };
  const expect={teleport:'teleport',teleportCut:'teleport',speed:'speed',rate:'speed',accel:'accel',time:'time',clock:'time',
    distance:'distance',practice:'practice',start:'start',course:'course',pace:'pace'};
  for(const [name,cheat] of Object.entries(cheats)){
    const t=copy(legit);cheat(t);
    const r=plausible(t,{floorMs:LIMITS.floorMs});
    assert.equal(r.verdict,'suspect',name);
    assert.ok(r.reasons.includes(expect[name]),name+': '+r.reasons);
  }
  assert.deepEqual(reasons((()=>{const t=copy(legit);cheats.practice(t);return t;})()),['practice'],'only the practice flag');
  assert.ok(CHECK.topSpeed>250/3.6);
}

// ---- The client helper -------------------------------------------------------------
{
  for(let i=0;i<50;i++)assert.match(newGhostId(),GHOST_ID);
  assert.notEqual(newGhostId(),newGhostId());
  const id=newGhostId();
  assert.equal(ghostUrl(id),'https://athensracing.com/play#ghost='+id,'no page: the public address');
  assert.equal(ghostIdFrom('#ghost='+id),id);
  assert.equal(ghostIdFrom('#debug&ghost='+id+'&x'),id);
  assert.equal(ghostIdFrom('#ghost=short'),null);
  assert.equal(await uploadGhost(legitBytes),null,'no API without a page');
  assert.equal(await fetchGhost(id),null);
  // On a page: asked again after no answer, at most three times; any answer is final.
  const real=globalThis.fetch;let asked=0;
  const page=answers=>{asked=0;globalThis.location={protocol:'https:',origin:'https://athensracing.com',hash:''};globalThis.fetch=async()=>answers[asked++]();};
  const lost=()=>{throw new DOMException('aborted','AbortError');},ghost=()=>new Response(legitBytes),answer=status=>()=>new Response('{}',{status});
  // The answer came, but the time ran out before its bytes were read.
  const cut=()=>({ok:true,status:200,arrayBuffer:async()=>lost()});
  try{
    page([ghost]);assert.deepEqual(await fetchGhost(id,0),new Uint8Array(legitBytes));assert.equal(asked,1);
    page([cut,lost,ghost]);assert.deepEqual(await fetchGhost(id,0),new Uint8Array(legitBytes),'the third try');assert.equal(asked,3);
    page([lost,lost,lost,ghost]);assert.equal(await fetchGhost(id,0),null);assert.equal(asked,3,'three tries at most');
    for(const status of [404,429,503]){page([answer(status),ghost]);assert.equal(await fetchGhost(id,0),null);assert.equal(asked,1,status+' is final');}
  }finally{globalThis.fetch=real;delete globalThis.location;}
  for(const bad of ['','a'.repeat(21),'a'.repeat(23),'a'.repeat(21)+'=','a'.repeat(21)+'/'])assert.ok(!GHOST_ID.test(bad),bad);
}

// ---- The API ------------------------------------------------------------------------
{
  let now=Date.UTC(2026,11,15,10,0,0);
  const DB=fakeD1(),cache=fakeCache(),pending=[];
  const env={DB,CACHE:cache,NOW:()=>now};
  const ctx={waitUntil:p=>pending.push(p)};
  const origin='https://athensracing.com',base=origin+'/play/api/ghosts';
  const call=async req=>{const res=await worker.fetch(req,env,ctx);await Promise.all(pending.splice(0));
    const bytes=new Uint8Array(await res.arrayBuffer());let data=null;try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{}
    return {status:res.status,headers:res.headers,bytes,data};};
  const upload=(id,body=legitBytes,{ip='203.0.113.7',headers={}}={})=>call(new Request(base+(id==null?'':'?id='+id),{method:'POST',
    headers:{origin,'content-type':'application/octet-stream','cf-connecting-ip':ip,'sec-fetch-site':'same-origin',...headers},body}));
  const download=id=>call(new Request(base+'/'+id));
  const split=ms=>{const a=Math.round(ms/3);return [a,a,ms-2*a];};
  let scorer=0;
  const score=(name,ms,ghost,ip='198.51.100.'+(++scorer))=>call(new Request(origin+'/play/api/scores',{method:'POST',
    headers:{origin,'content-type':'application/json','cf-connecting-ip':ip,'sec-fetch-site':'same-origin'},
    body:JSON.stringify({name,ms,sectors:split(ms),device:'keyboard',build:'r1',...(ghost?{ghost}:{})})}));
  const top=async()=>(await call(new Request(origin+'/play/api/scores'))).data.top;
  const count=(sql='SELECT COUNT(*) n FROM ghosts')=>DB.sql.prepare(sql).get().n;
  const ms=legit.meta.ms;

  // Round trip.
  const first=newGhostId();
  let r=await upload(first);
  assert.equal(r.status,200);assert.deepEqual(r.data,{id:first,verdict:'ok'});
  r=await download(first);
  assert.equal(r.status,200);assert.deepEqual(r.bytes,legitBytes);
  assert.equal(r.headers.get('content-type'),'application/octet-stream');
  assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.match(r.headers.get('cache-control'),/immutable/);
  const reads=DB.calls;r=await download(first);
  assert.deepEqual(r.bytes,legitBytes);assert.equal(DB.calls,reads,'a second download comes from the edge cache');
  const row=DB.sql.prepare('SELECT * FROM ghosts WHERE id=?').get(first);
  assert.equal(row.ms,ms);assert.equal(row.size,legitBytes.length);assert.equal(row.verdict,'ok');assert.equal(row.reasons,'');
  assert.equal(row.expires-row.created,30*24*3600e3);
  assert.equal((await download(newGhostId())).status,404);
  assert.equal((await download('nope')).status,404);
  assert.equal((await call(new Request(base+'/'+first,{method:'DELETE'}))).status,405);
  // Ids, origin, size, shape.
  for(const bad of [null,'','x'.repeat(21),'x'.repeat(23),'x'.repeat(21)+'!'])assert.deepEqual((await upload(bad)).data,{error:'id'},String(bad));
  assert.equal((await upload(newGhostId(),legitBytes,{headers:{origin:'https://evil.example'}})).status,403);
  assert.equal((await upload(newGhostId(),legitBytes,{headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await upload(newGhostId(),new Uint8Array(GHOST.maxBytes+1))).status,413);
  assert.equal((await upload(newGhostId(),new Uint8Array(GHOST.maxBytes+1),{headers:{'content-length':String(GHOST.maxBytes+1)}})).status,413);
  assert.deepEqual((await upload(newGhostId(),legitBytes.slice(0,legitBytes.length-9))).data,{error:'tape'});
  assert.deepEqual((await upload(newGhostId(),new TextEncoder().encode('{"not":"a tape"}'))).data,{error:'tape'});
  const slow=copy(legit);slow.meta.ms=LIMITS.ceilingMs+1;
  assert.deepEqual((await upload(newGhostId(),await encodeTape(slow))).data,{error:'time'});
  assert.equal((await call(new Request(base,{method:'GET'}))).status,405);
  // A duplicate id: refused, and it counts against nothing.
  const used=count('SELECT day_count n FROM ghost_limits');
  r=await upload(first);
  assert.equal(r.status,409);assert.equal(count('SELECT day_count n FROM ghost_limits'),used);
  // A suspect run is kept and served to its link, flagged.
  const practice=copy(legit);practice.meta.practice=true;
  const practiceBytes=await encodeTape(practice),flagged=newGhostId();
  assert.deepEqual((await upload(flagged,practiceBytes,{ip:'192.0.2.40'})).data,{id:flagged,verdict:'suspect'});
  assert.equal(DB.sql.prepare('SELECT reasons FROM ghosts WHERE id=?').get(flagged).reasons,'practice');
  assert.equal((await download(flagged)).status,200);

  // The top list: a ghost appears once a matching ok ghost exists.
  const early=newGhostId();
  r=await score('Early',ms,early);
  assert.equal(r.status,200);assert.deepEqual(r.data.top.find(x=>x.name==='Early'),{name:'Early',device:'keyboard',ms,assists:''},'no ghost yet');
  assert.deepEqual((await upload(early,legitBytes,{ip:'192.0.2.41'})).data,{id:early,verdict:'ok'});
  assert.equal((await top()).find(x=>x.name==='Early').ghost,early,'the ghost lands later and the cached list shows it');
  r=await score('Flagged',ms,flagged);
  assert.equal(r.data.top.find(x=>x.name==='Flagged').ghost,undefined,'never a suspect ghost');
  r=await score('Other',ms+1000,first);
  assert.equal(r.data.top.find(x=>x.name==='Other').ghost,undefined,'never a ghost with another time');
  r=await score('Bad',ms+2000,'not an id');
  assert.equal(r.status,200,'a malformed ghost id is dropped, the score stands');
  assert.equal(checkRun({name:'Al',ms,sectors:split(ms),device:'pad',ghost:'x'}).value.ghost,null);
  assert.equal(checkRun({name:'Al',ms,sectors:split(ms),device:'pad',ghost:first}).value.ghost,first);
  assert.equal(checkRun({name:'Al',ms,sectors:split(ms),device:'pad'}).value.ghost,null);
  // A slower run keeps the best's ghost; a faster one replaces it. A faster one
  // without a ghost keeps the stored id, which stops showing (its time no longer matches).
  await score('Early',ms+5000,newGhostId());
  assert.equal((await top()).find(x=>x.name==='Early').ghost,early);
  now+=60000;
  r=await score('Early',ms-1000);
  assert.equal(r.data.top.find(x=>x.name==='Early').ghost,undefined);
  assert.equal(DB.sql.prepare("SELECT ghost FROM scores WHERE name='Early'").get().ghost,early,'the stored id is kept');
  r=await score('Named',ms,first);
  assert.equal(r.data.top.find(x=>x.name==='Named').ghost,first);

  // Per client: 6 a minute, 30 a day.
  now+=60000;
  for(let i=0;i<6;i++)assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.9'})).status,200,'upload '+i);
  r=await upload(newGhostId(),legitBytes,{ip:'192.0.2.9'});
  assert.equal(r.status,429);assert.deepEqual(r.data,{busy:true});
  assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.10'})).status,200,'another client is not limited');
  for(let i=0;i<4;i++){now+=60000;for(let j=0;j<6;j++)assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.9'})).status,200);}
  now+=60000;
  assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.9'})).status,429,'the 31st of the day');
  // The score limits are separate.
  assert.equal((await score('Separate',ms+3000,null,'192.0.2.9')).status,200);
  // No address is stored anywhere.
  const dump=JSON.stringify(['ghosts','ghost_limits','ghost_budget','limits','salts'].map(t=>DB.sql.prepare('SELECT * FROM '+t).all()),(k,v)=>v instanceof Uint8Array?'':v);
  for(const ip of ['203.0.113.7','192.0.2.9','192.0.2.10','198.51.100.1'])assert.ok(!dump.includes(ip),ip);
  assert.deepEqual(Object.keys(DB.sql.prepare('SELECT * FROM ghosts LIMIT 1').get()).sort(),['bytes','course','created','expires','id','ms','reasons','size','verdict']);
  // The daily budget.
  const day=new Date(now).toISOString().slice(0,10);
  DB.sql.prepare('UPDATE ghost_budget SET writes=? WHERE day=?').run(GHOST.dailyWrites-GHOST.writeCost,day);
  assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.60'})).status,200,'the last inside the budget');
  r=await upload(newGhostId(),legitBytes,{ip:'192.0.2.61'});
  assert.equal(r.status,503);assert.deepEqual(r.data,{busy:true});
  assert.equal((await download(first)).status,200,'downloads go on');

  // Expiry: past 30 days a ghost is gone, unless a top-20 score names it.
  cache.store.clear();
  now+=31*24*3600e3;
  assert.equal((await download(flagged)).status,404,'expired');
  assert.equal((await download(first)).status,200,'named by a top-20 score');
  assert.equal((await top()).find(x=>x.name==='Named').ghost,first);
  const before=count();
  assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.70'})).status,200,'the first upload of a new day');
  assert.equal(count(),2,'expired ghosts pruned, the named one kept: '+before);
  assert.equal(count('SELECT COUNT(*) n FROM ghost_budget'),1);assert.equal(count('SELECT COUNT(*) n FROM ghost_limits'),1);
  // Once off the board the named ghost goes at its own date.
  DB.sql.prepare("UPDATE scores SET ghost=NULL WHERE name='Named'").run();
  assert.equal((await download(first)).status,200,'still in the edge cache');
  cache.store.clear();
  assert.equal((await download(first)).status,404);
  // At most 3,000 kept: the oldest go, the named stay.
  const insert=DB.sql.prepare("INSERT INTO ghosts(id,created,expires,ms,verdict,size,bytes) VALUES(?,?,?,?,'ok',1,x'00')");
  DB.sql.exec('BEGIN');
  for(let i=0;i<GHOST.maxRows+200;i++)insert.run('bulk'+String(i).padStart(18,'0'),now-i,now-i+30*24*3600e3,ms);
  DB.sql.exec('COMMIT');
  const oldest='bulk'+String(GHOST.maxRows+199).padStart(18,'0');
  DB.sql.prepare("UPDATE scores SET ghost=? WHERE name='Named'").run(oldest);
  now+=24*3600e3;
  assert.equal((await upload(newGhostId(),legitBytes,{ip:'192.0.2.71'})).status,200);
  assert.equal(count(),GHOST.maxRows+1,'3,000 and the named one');
  assert.equal(count(`SELECT COUNT(*) n FROM ghosts WHERE id='${oldest}'`),1,'the named one stays');
  assert.equal(count(`SELECT COUNT(*) n FROM ghosts WHERE id='bulk${String(GHOST.maxRows+198).padStart(18,'0')}'`),0,'the oldest went');
}
// A database that never ran ghosts.sql: the board works as before. Nor the
// categories migration (lane modes, migrations/0001-categories.sql): the live
// database before any of this batch's migrations. The first post of the day
// still rolls the day over, and only the category boards are busy.
{
  const DB=fakeD1();
  DB.sql.exec('DROP TABLE ghosts');DB.sql.exec('ALTER TABLE scores DROP COLUMN ghost');DB.sql.exec('DROP TABLE board');
  const origin='https://athensracing.com',env={DB,NOW:()=>Date.UTC(2026,11,16,10)};
  const post=await worker.fetch(new Request(origin+'/play/api/scores',{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'192.0.2.9','sec-fetch-site':'same-origin'},
    body:JSON.stringify({name:'Legacy',ms:330000,sectors:[110000,110000,110000],device:'keyboard',ghost:newGhostId()})}),env,{});
  assert.equal(post.status,200,'posting works without the migration');
  const got=await worker.fetch(new Request(origin+'/play/api/scores'),env,{});
  assert.equal(got.status,200);
  assert.deepEqual((await got.json()).top.map(r=>r.name),['Legacy'],'the board without ghosts');
  const ranked=await worker.fetch(new Request(origin+'/play/api/scores?ms=331000'),env,{});
  assert.equal((await ranked.json()).rank,2,'ranks without ghosts');
  const category=await worker.fetch(new Request(origin+'/play/api/scores?category=stage-ribas'),env,{});
  assert.equal(category.status,503,'a category board is busy until its table exists');
}
// A real hitch: one drawn frame of 0.9 s at 30 m/s, which the recorder marks
// CUT, is a legitimate run.
{
  const d={...road,s:COURSE.start,offset:2,clock:0,speed:0,lateral:0,wallPenalty:0,recoverPenalty:0,penaltyDue:0};
  const tape=new Tape();
  tape.begin(d,{course:'',start:COURSE.start,finishAt:COURSE.finish});
  let t=0,hitched=false,prevS=d.s,prevClock=0;
  for(;;){
    let dt=1/60;
    if(!hitched&&t>100){dt=.9;hitched=true;}
    t+=dt;d.speed=Math.min(30,d.speed+6*dt);d.s+=d.speed*dt;d.clock+=dt;
    if(d.s>=COURSE.finish){
      const official=prevClock+(d.clock-prevClock)*(COURSE.finish-prevS)/(d.s-prevS);
      const run=await decodeTape(await encodeTape(tape.end(d,pose(d),{ms:Math.round(official*1000),practice:false})));
      assert.ok([...run.ch[CH.flags]].some(f=>f&CUT),'the hitch is marked');
      assert.deepEqual(plausible(run,{floorMs:LIMITS.floorMs}),{verdict:'ok',reasons:[]},'a hitch is not a teleport');
      // Placed far off the road: off-road.
      const off={...run,ch:run.ch.map(a=>a.slice())};off.ch[CH.offset][100]=1e6;
      assert.ok(plausible(off,{floorMs:LIMITS.floorMs}).reasons.includes('off-road'));
      const high={...run,ch:run.ch.map(a=>a.slice())};high.ch[CH.z][100]=500000;
      assert.ok(plausible(high,{floorMs:LIMITS.floorMs}).reasons.includes('off-road'));
      break;
    }
    tape.frame(d,pose(d),0,.8);prevS=d.s;prevClock=d.clock;
  }
}
console.log('ghost-store: PASS');
