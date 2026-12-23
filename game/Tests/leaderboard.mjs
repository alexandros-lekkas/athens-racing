// The leaderboard: Tools/leaderboard/worker.js and the game's name field and lists.
// 1. The Worker in Node over an in-memory SQLite that behaves like D1: name,
//    time and sector checks, same origin, body size, one row per name and
//    device class, every limit (3 posts a minute and 20 a day per client, the
//    daily write budget and read-only board, the 5,000-row table, the cached
//    top list, the bounded rank), and that no address is stored. Then the
//    categories (Tools/modes.js boardRules): additive to the full board, their
//    checks, order, ranks, shared limits, pruning, the migration, and the
//    client (Tools/scoreboard.js) against the Worker with a stub page.
// 2. The page in headless Chrome against `wrangler dev` with a local D1 (the
//    package Tools/leaderboard/package.py writes): the countdown card, the
//    recover hint, a counted run posted from the results by keyboard, the
//    Leaderboard screen from the title, a busy board, no field without the API,
//    and the name field on a phone in portrait and landscape with the on-screen
//    keyboard taking half the height.
// Usage: node Tests/leaderboard.mjs [page] [--unit]   (page default dist/index.html)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import worker,{LIMITS,BOARD,cleanName,checkRun,checkEntry,rude} from '../Tools/leaderboard/worker.js';
import {STAGES,boardRules,daily,dayOf} from '../Tools/modes.js';
import {scoreboard,formatPoints,placed} from '../Tools/scoreboard.js';

// ---- A D1 stand-in: prepare/bind/first/all/run and batch in one transaction ----
export function fakeD1(sql=fs.readFileSync('Tools/leaderboard/schema.sql','utf8')){
  const db=new DatabaseSync(':memory:');
  db.exec(sql);
  let calls=0;
  const exec=(sql,args)=>{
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
  return {store,async match(req){return store.get(req.url)?.clone();},async put(req,res){store.set(req.url,res.clone());}};
}

async function unit(){
  // Names
  for(const ok of ['Al','Alex','  Alexandros  ','Γιώργος','Max_Verstappen.1',"O'Neil",'Ζ4 driver','李小龍'])assert.ok(cleanName(ok),ok);
  for(const bad of ['A',' a ','x'.repeat(17),'two\nlines','tab\tname','ab​cd','‮evil','<b>hi</b>','a@b','-dash','',null,42,'fuck','F.U.C.K','phuck you','sh1t','sh!thead','malakas','ΜΑΛΆΚΑΣ','big ass','Nigg4'])
    assert.equal(cleanName(bad),null,String(bad));
  for(const fine of ['Classic','Peacock','Grape','Spice','Scot','Bass Player','Cockpit Pro'])assert.equal(rude(fine),false,fine);
  assert.equal(cleanName('  Alex   Lekkas '),'Alex Lekkas');
  // Runs
  const gold=335000,floor=LIMITS.floorMs;
  assert.equal(floor,Math.round(gold*.85));
  const run=(ms,sectors,extra={})=>({name:'Alex',ms,sectors,device:'keyboard',build:'r1',...extra});
  const split=ms=>{const a=Math.round(ms/3),b=Math.round(ms/3);return [a,b,ms-a-b];};
  assert.ok(checkRun(run(331400,split(331400))).value);
  assert.equal(checkRun(run(floor-1,split(floor-1))).error,'time');
  assert.ok(checkRun(run(floor,split(floor))).value);
  assert.equal(checkRun(run(20*60000+1,split(20*60000+1))).error,'time');
  assert.equal(checkRun(run(331400,[110000,110000,111401])).error,'time','sectors must add up');
  assert.equal(checkRun(run(331400,[40000,145000,146400])).error,'time','a sector under 50 s');
  assert.equal(checkRun(run(331400.5,split(331400))).error,'time');
  assert.equal(checkRun(run(331400,split(331400),{device:'wheel'})).error,'device');
  assert.equal(checkRun(run(331400,split(331400),{build:'x'.repeat(80)})).value.build,'');
  assert.equal(checkRun([]).error,'body');
  // Feel lane: assist tags are client-asserted like the time (the server cannot see
  // settings): known tags are normalised, unknown ones refused, and a post without the
  // field is stored untagged. Keeping auto-braked runs off the board is the client's job.
  assert.equal(checkRun(run(331400,split(331400))).value.assists,'');
  assert.equal(checkRun(run(331400,split(331400),{assists:'steer,line,line'})).value.assists,'line,steer');
  assert.equal(checkRun(run(331400,split(331400),{assists:'autobrake'})).error,'assists');
  assert.equal(checkRun(run(331400,split(331400),{assists:['line']})).error,'assists');

  // The handler
  let now=Date.UTC(2026,11,14,10,0,0);
  const DB=fakeD1(),cache=fakeCache(),pending=[];
  const env={DB,CACHE:cache,NOW:()=>now,ASSETS:{fetch:()=>new Response('asset')}};
  const ctx={waitUntil:p=>pending.push(p)};
  const origin='https://athensracing.com',url=origin+'/play/api/scores';
  const call=async(req)=>{const res=await worker.fetch(req,env,ctx);await Promise.all(pending.splice(0));return {status:res.status,headers:res.headers,data:await res.json().catch(()=>null)};};
  const get=(q='')=>call(new Request(url+q));
  const post=(body,{ip='203.0.113.7',headers={}}={})=>call(new Request(url,{method:'POST',
    headers:{origin,'content-type':'application/json','cf-connecting-ip':ip,'sec-fetch-site':'same-origin',...headers},body:typeof body==='string'?body:JSON.stringify(body)}));
  const good=(name,ms,device='keyboard')=>({name,ms,sectors:split(ms),device,build:'r1'});

  assert.equal(await (await worker.fetch(new Request(origin+'/play'),env,ctx)).text(),'asset','other paths are static');
  let r=await get();
  assert.equal(r.status,200);assert.deepEqual(r.data,{top:[],open:true});
  assert.match(r.headers.get('cache-control'),/max-age=30/);
  // Same origin, size, shape
  assert.equal((await post(good('Alex',331400),{headers:{origin:'https://evil.example'}})).status,403);
  assert.equal((await post(good('Alex',331400),{headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await call(new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}'}))).status,403,'no Origin');
  assert.equal((await post({...good('Alex',331400),pad:'x'.repeat(1100)})).status,413);
  assert.equal((await post('{nope')).status,400);
  assert.deepEqual((await post(good('fuck',331400))).data,{error:'name'});
  assert.deepEqual((await post(good('Alex',100000))).data,{error:'time'});
  assert.equal((await call(new Request(url,{method:'PUT',headers:{origin}}))).status,405);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM limits').get().n,0,'rejected posts write nothing');
  // A post, a better and a worse time for the same name and device; another device keeps its own row.
  r=await post(good('Alex',331400));
  assert.equal(r.status,200);assert.equal(r.data.rank,1);assert.equal(r.data.improved,true);
  assert.deepEqual(r.data.top,[{name:'Alex',device:'keyboard',ms:331400,assists:''}]);
  r=await post(good('alex',329000));
  assert.equal(r.data.ms,329000);assert.equal(r.data.top.length,1,'one row per name and device class');
  now+=60000;
  r=await post(good('ALEX',340000));
  assert.equal(r.data.ms,329000);assert.equal(r.data.improved,false,'a slower time keeps the best');
  r=await post(good('Alex',335000,'touch'),{ip:'198.51.100.2'});
  assert.equal(r.data.top.length,2);assert.equal(r.data.rank,2);
  r=await get('?ms=330000');assert.equal(r.data.rank,2,'the rank a time would take');
  // Per client: 3 a minute
  now+=60000;
  for(let i=0;i<3;i++)assert.equal((await post(good('Minute'+i,340000+i),{ip:'192.0.2.9'})).status,200);
  r=await post(good('Minute3',340003),{ip:'192.0.2.9'});
  assert.equal(r.status,429);assert.deepEqual(r.data,{busy:true});
  assert.equal((await post(good('Other',345000),{ip:'192.0.2.10'})).status,200,'another client is not limited');
  now+=60000;
  assert.equal((await post(good('Minute3',340003),{ip:'192.0.2.9'})).status,200,'the next minute is open again');
  // Per client: 20 a day
  for(let i=0;i<16;i++){now+=60000;assert.equal((await post(good('Day'+i,350000+i),{ip:'192.0.2.9'})).status,200,'post '+(i+5));}
  now+=60000;
  assert.equal((await post(good('Day16',360000),{ip:'192.0.2.9'})).status,429,'the 21st post of the day');
  // No address is stored anywhere.
  const dump=JSON.stringify(['scores','limits','salts','budget'].map(t=>DB.sql.prepare('SELECT * FROM '+t).all()));
  for(const ip of ['203.0.113.7','198.51.100.2','192.0.2.9'])assert.ok(!dump.includes(ip),ip);
  assert.ok(DB.sql.prepare('SELECT client FROM limits').all().every(r=>/^[0-9a-f]{32}$/.test(r.client)));
  // The cached top list: a second GET does not reach D1; a post refreshes it.
  cache.store.clear();
  await get();const before=DB.calls;await get();
  assert.equal(DB.calls,before,'a cached top list costs no D1 call');
  await post(good('Fresh',300000),{ip:'192.0.2.50'});
  r=await get();assert.equal(r.data.top[0].name,'Fresh','a post refreshes the cached list');
  // The daily write budget: then refused, the board still served read-only.
  const day=new Date(now).toISOString().slice(0,10);
  DB.sql.prepare('UPDATE budget SET writes=? WHERE day=?').run(LIMITS.dailyWrites-LIMITS.writeCost,day);
  assert.equal((await post(good('Last',341000),{ip:'192.0.2.60'})).status,200,'the last post inside the budget');
  r=await post(good('Over',342000),{ip:'192.0.2.61'});
  assert.equal(r.status,503);assert.deepEqual(r.data,{busy:true});
  cache.store.clear();
  r=await get();assert.equal(r.status,200);assert.equal(r.data.open,false,'read-only past the budget');
  // A new day: the budget, limits and salt start again, yesterday's rows go.
  const yesterday=DB.sql.prepare('SELECT salt FROM salts').get().salt;
  now+=24*3600e3;
  assert.equal((await post(good('Over',342000),{ip:'192.0.2.61'})).status,200);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM budget').get().n,1);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM limits').get().n,1);
  assert.notEqual(DB.sql.prepare('SELECT salt FROM salts').get().salt,yesterday,'a new salt each day');
  // The table keeps the best 5,000 rows: pruned at the day's first post and every 50 posts.
  const insert=DB.sql.prepare("INSERT INTO scores(name,name_key,device,ms,sectors,created) VALUES(?,?,'keyboard',?,'[]',0)");
  DB.sql.exec('BEGIN');for(let i=0;i<5200;i++)insert.run('Bulk'+i,'bulk'+i,400000+i);DB.sql.exec('COMMIT');
  now+=24*3600e3;
  assert.equal((await post(good('Prune',301000),{ip:'192.0.2.70'})).status,200);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM scores').get().n,LIMITS.maxRows+1,'pruned to 5,000 at the first post of the day, then the post');
  assert.equal(DB.sql.prepare('SELECT MAX(ms) m FROM scores').get().m<405200,true,'the slowest rows went');
  DB.sql.exec('BEGIN');for(let i=0;i<60;i++)insert.run('More'+i,'more'+i,390000+i);DB.sql.exec('COMMIT');
  DB.sql.prepare('UPDATE budget SET writes=? WHERE day=?').run((LIMITS.pruneEvery-1)*LIMITS.writeCost,new Date(now).toISOString().slice(0,10));
  await post(good('Fiftieth',302000),{ip:'192.0.2.71'});
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM scores').get().n,LIMITS.maxRows,'pruned again on the 50th post of the day');
  // A rank is counted over at most 1,000 faster rows.
  r=await get('?ms=999999');assert.equal(r.data.rank,null);
  r=await get('?ms=300500');assert.equal(r.data.rank,2);
  // A database not yet migrated with assists.sql still serves and accepts runs
  // (untagged); after the migration the tag is stored. Runs last: the Worker
  // remembers a missing column for the life of its isolate.
  {
    const old=fakeD1(fs.readFileSync('Tools/leaderboard/schema.sql','utf8').replace(/\n\s*assists TEXT[^\n]*/,''));
    assert.throws(()=>old.sql.prepare('SELECT assists FROM scores').all());
    const oldEnv={...env,DB:old,CACHE:fakeCache()};
    const oldCall=async req=>{const res=await worker.fetch(req,oldEnv,ctx);await Promise.all(pending.splice(0));return {status:res.status,data:await res.json().catch(()=>null)};};
    let o=await oldCall(new Request(url));
    assert.equal(o.status,200,'an unmigrated board still lists');
    now+=86400000;
    o=await oldCall(new Request(url,{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'192.0.2.99','sec-fetch-site':'same-origin'},body:JSON.stringify({...good('Late',333000),assists:'line'})}));
    assert.equal(o.status,200,'and still accepts a run');
    assert.deepEqual(o.data.top.find(r=>r.name==='Late'),{name:'Late',device:'keyboard',ms:333000});
    old.sql.exec(fs.readFileSync('Tools/leaderboard/assists.sql','utf8'));
    assert.throws(()=>old.sql.exec(fs.readFileSync('Tools/leaderboard/assists.sql','utf8')),/duplicate column/,'a second migration run changes nothing');
  }
  await categories();
  // The list after a post: the shown place always agrees with the shown times.
  {
   const top=Array.from({length:20},(_,i)=>({name:'D'+i,device:'pad',ms:321084+i*800}));
   const me=(ms,rank,device='keyboard')=>({name:'Alex',device,ms,rank});
   const at=rows=>{const i=rows.findIndex(r=>r.me);return [i,rows[i].rank];};
   const agree=rows=>{const r=rows.filter(x=>!x.gap);for(let i=1;i<r.length;i++)assert.ok(r[i-1].ms<=r[i].ms&&r[i-1].rank<=r[i].rank);};
   for(const [own,want] of [[me(320519,14),[0,1]],[me(322000,14),[2,3]],[me(330000,13),[9,13]],[me(400000,null),[9,null]]]){
    const rows=placed(top,own,8);assert.deepEqual(at(rows),want);if(own.rank)agree(rows);assert.equal(rows.filter(r=>r.me).length,1);
   }
   // Already in the list (as the server returns it), and a tie shares its place.
   const listed=[me(320000),...top];assert.deepEqual(at(placed(listed,me(320000,1),8)),[0,1]);
   assert.deepEqual(at(placed([top[0],me(321084),...top.slice(1)],me(321084,1),8)),[1,1]);
   // Points: more is better.
   assert.deepEqual(at(placed([{name:'a',device:'pad',value:900},{name:'b',device:'pad',value:500}],{name:'Alex',device:'pad',value:700,rank:9},8,'points')),[1,2]);
   assert.deepEqual(at(placed([],me(320519,1),8)),[1,1]);
  }
  console.log('unit: PASS');
}

// ---- Categories: other ways to drive, beside the full board and never in it ----
async function categories(){
  let now=Date.UTC(2026,11,14,10,0,0);
  const DB=fakeD1(),cache=fakeCache(),pending=[];
  const env={DB,CACHE:cache,NOW:()=>now},ctx={waitUntil:p=>pending.push(p)};
  const origin='https://athensracing.com',url=origin+'/play/api/scores';
  const call=async(req)=>{const res=await worker.fetch(req,env,ctx);await Promise.all(pending.splice(0));return {status:res.status,data:await res.json().catch(()=>null)};};
  const get=(q='')=>call(new Request(url+q));
  const post=(body,ip='203.0.113.7')=>call(new Request(url,{method:'POST',
    headers:{origin,'content-type':'application/json','cf-connecting-ip':ip,'sec-fetch-site':'same-origin'},body:JSON.stringify(body)}));
  const split=ms=>{const a=Math.round(ms/3),b=Math.round(ms/3);return [a,b,ms-a-b];};
  const full=(name,ms)=>({name,ms,sectors:split(ms),device:'keyboard',build:'r1'});
  const stage='stage-limanakia',drift='drift-lomvarda',min=boardRules(stage,now).min;
  const entry=(category,name,value,extra={})=>({category,name,value,device:'keyboard',build:'r1',...extra});
  let ip=0;const fresh=()=>'198.18.0.'+(++ip);   // a new client per post unless the limits are the point
  const count=(sql,...a)=>DB.sql.prepare(sql).get(...a).n;

  // Rules come from Tools/modes.js only.
  assert.equal(boardRules('full',now),null,'the full course keeps its own board');
  assert.equal(min,Math.round(STAGES[0].length/55*1000));
  assert.equal(boardRules(drift,now).kind,'points');

  // The existing board first, then category posts: it answers exactly as before.
  assert.equal((await post(full('Alex',331400))).status,200);
  assert.equal((await post(full('Bea',333000),fresh())).status,200);
  cache.store.clear();
  const before={get:(await get()).data,rank:(await get('?ms=332000')).data,rows:DB.sql.prepare('SELECT * FROM scores ORDER BY id').all()};
  // Checks: unknown category, out of range, bad detail, name and device.
  const refused=[
    [entry('stage-nowhere','Alex',60000),'category'],[entry('full','Alex',331400),'category'],
    [entry(null,'Alex',60000),'category'],[entry(42,'Alex',60000),'category'],[entry('x'.repeat(41),'Alex',60000),'category'],
    [entry(stage,'fuck',60000),'name'],
    [entry(stage,'Alex',min-1),'time'],[entry(stage,'Alex',20*60000+1),'time'],[entry(stage,'Alex',60000.5),'time'],[entry(stage,'Alex','60000'),'time'],
    [entry(drift,'Alex',0),'points'],[entry(drift,'Alex',5_000_001),'points'],[entry(drift,'Alex',-5),'points'],[{...entry(drift,'Alex'),ms:1000},'points'],
    [entry(stage,'Alex',60000,{detail:[1,2,3,4,5,6,7,8,9]}),'detail'],[entry(stage,'Alex',60000,{detail:[30000,60001]}),'detail'],
    [entry(stage,'Alex',60000,{detail:[-1]}),'detail'],[entry(stage,'Alex',60000,{detail:[1.5]}),'detail'],[entry(stage,'Alex',60000,{detail:[]}),'detail'],
    [entry(stage,'Alex',60000,{detail:{combo:3}}),'detail'],[entry(stage,'Alex',60000,{detail:'30000'}),'detail'],
    [entry(drift,'Alex',900,{detail:[3]}),'detail'],[entry(drift,'Alex',900,{detail:{}}),'detail'],[entry(drift,'Alex',900,{detail:{a:1,b:2,c:3,d:4,e:5}}),'detail'],
    [entry(drift,'Alex',900,{detail:{'bad key':1}}),'detail'],[entry(drift,'Alex',900,{detail:{combo:'3'}}),'detail'],[entry(drift,'Alex',900,{detail:{combo:{deep:1}}}),'detail'],
    [entry(drift,'Alex',900,{detail:{['k'.repeat(16)]:1,['l'.repeat(16)]:2,['m'.repeat(16)]:3,n:'x'.repeat(100)}}),'detail'],
    [entry(stage,'Alex',60000,{device:'wheel'}),'device'],
  ];
  for(const [body,error] of refused){
    assert.deepEqual(checkEntry(body,now),{error},JSON.stringify(body).slice(0,90));
    const r=await post(body,fresh());
    assert.equal(r.status,400);assert.deepEqual(r.data,{error},JSON.stringify(body).slice(0,90));
  }
  assert.equal(count('SELECT COUNT(*) n FROM board'),0,'refused posts write nothing');
  assert.deepEqual((await get('?category=stage-nowhere')).data,{error:'category'});
  assert.equal((await get('?category=stage-nowhere')).status,400);
  assert.equal(checkEntry(entry(stage,'Alex',60000,{detail:[20000,40000,60000]}),now).value.detail,'[20000,40000,60000]');
  assert.equal(checkEntry(entry(drift,'Alex',900,{detail:{combo:12,longest:4}}),now).value.detail,'{"combo":12,"longest":4}');
  assert.equal(checkEntry({...entry(stage,'Alex'),ms:60000},now).value.value,60000,'a time may come as ms');
  assert.equal(checkEntry(entry(stage,'Alex',60000,{build:'x'.repeat(80)}),now).value.build,'');

  // Time: lower first; one row per category, name and device, keeping the better.
  let r=await get('?category='+stage);
  assert.equal(r.status,200);assert.deepEqual(r.data,{top:[],open:true});
  r=await post(entry(stage,'Alex',70000,{detail:[30000,70000]}),fresh());
  assert.equal(r.status,200);
  assert.deepEqual(r.data,{top:[{name:'Alex',device:'keyboard',value:70000}],open:true,rank:1,value:70000,ms:70000,improved:true});
  await post(entry(stage,'Bea',65000),fresh());
  await post(entry(stage,'Cy',80000),fresh());
  r=await post(entry(stage,'ALEX',75000),fresh());
  assert.equal(r.data.value,70000);assert.equal(r.data.ms,70000);assert.equal(r.data.improved,false,'a slower time keeps the best');
  assert.equal(r.data.rank,2);
  assert.deepEqual(r.data.top.map(t=>t.name+' '+t.value),['Bea 65000','Alex 70000','Cy 80000']);
  r=await post(entry(stage,'alex',60000),fresh());
  assert.equal(r.data.improved,true);assert.equal(r.data.rank,1);assert.equal(r.data.top[0].name,'alex');
  assert.equal(count('SELECT COUNT(*) n FROM board WHERE category=?',stage),3);
  assert.equal(DB.sql.prepare('SELECT detail FROM board WHERE name_key=?').get('alex').detail,null,'the better run brings its own detail');
  r=await post(entry(stage,'Alex',90000,{device:'touch'}),fresh());
  assert.equal(r.data.top.length,4,'another device class keeps its own row');assert.equal(r.data.rank,4);
  r=await get('?category='+stage+'&value=66000');assert.equal(r.data.rank,3,'the rank a time would take');
  r=await get('?category='+stage+'&ms=59000');assert.equal(r.data.rank,1,'ms works for a time too');
  assert.equal((await get('?category='+stage+'&value=-1')).data.rank,undefined);
  // Points: higher first, the better kept, no ms.
  r=await post(entry(drift,'Alex',12000,{detail:{combo:9}}),fresh());
  assert.deepEqual(r.data,{top:[{name:'Alex',device:'keyboard',value:12000}],open:true,rank:1,value:12000,improved:true});
  await post(entry(drift,'Bea',15000),fresh());
  await post(entry(drift,'Cy',9000),fresh());
  r=await post(entry(drift,'Alex',11000),fresh());
  assert.equal(r.data.value,12000);assert.equal(r.data.improved,false,'fewer points keep the best');assert.equal(r.data.rank,2);
  assert.deepEqual(r.data.top.map(t=>t.name+' '+t.value),['Bea 15000','Alex 12000','Cy 9000']);
  r=await post(entry(drift,'Alex',20000),fresh());
  assert.equal(r.data.improved,true);assert.equal(r.data.rank,1);
  r=await get('?category='+drift+'&value=10000');assert.equal(r.data.rank,3);
  assert.equal(DB.sql.prepare('SELECT detail FROM board WHERE category=? AND name_key=?').get(drift,'bea').detail,null);
  // Every way to drive has its own board, the reverse course and drift included.
  for(const c of ['reverse','stage-ribas','drift-lomvarda',daily(dayOf(now)).category])assert.equal((await post(entry(c,'Dee',c.startsWith('drift')?500:600000),fresh())).status,200,c);
  assert.equal((await get('?category=drift-lomvarda')).data.top.length,4,'Alex, Bea, Cy and Dee');
  // Cached per category: a second GET costs no D1 call; categories never share a list.
  cache.store.clear();
  await get('?category='+stage);let calls=DB.calls;await get('?category='+stage);
  assert.equal(DB.calls,calls,'a cached category list costs no D1 call');
  assert.notDeepEqual((await get('?category='+drift)).data.top,(await get('?category='+stage)).data.top);

  // The full board is untouched by all of it.
  cache.store.clear();
  assert.deepEqual((await get()).data,before.get);
  assert.deepEqual((await get('?ms=332000')).data,before.rank);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM scores ORDER BY id').all(),before.rows);

  // Daily boards: yesterday and today (UTC) only.
  for(const d of [-1,0]){
    const c='daily-'+dayOf(now+d*864e5);
    assert.ok(boardRules(c,now),c);
    assert.equal((await get('?category='+c)).status,200,c);
  }
  for(const d of [-2,1,2,-30]){
    const c='daily-'+dayOf(now+d*864e5);
    assert.equal(boardRules(c,now),null,c);
    assert.deepEqual((await post(entry(c,'Alex',600000),fresh())).data,{error:'category'},c);
    assert.equal((await get('?category='+c)).status,400,c);
  }
  assert.equal((await post(entry('daily-2026-13-45','Alex',600000),fresh())).data.error,'category');

  // One gate for every board: 3 posts a minute and 20 a day per client, counted together.
  now+=60000;
  const one='192.0.2.9';
  assert.equal((await post(full('Mix0',340000),one)).status,200);
  assert.equal((await post(entry(stage,'Mix1',70000),one)).status,200);
  assert.equal((await post(entry(drift,'Mix2',700),one)).status,200);
  r=await post(entry('stage-ribas','Mix3',70000),one);
  assert.equal(r.status,429,'the 4th post of the minute, whichever board');assert.deepEqual(r.data,{busy:true});
  assert.equal((await post(full('Mix3',340003),one)).status,429);
  for(let i=3;i<20;i++){now+=60000;assert.equal((await post(i%2?full('Day'+i,350000+i):entry(stage,'Day'+i,70000+i),one)).status,200,'post '+i);}
  now+=60000;
  assert.equal((await post(entry(stage,'Day20',71000),one)).status,429,'the 21st post of the day, on a category');
  assert.equal((await post(full('Day20',351000),one)).status,429,'and on the full board');
  // The daily write budget is shared: past it, categories are read-only too.
  const today=dayOf(now);
  DB.sql.prepare('UPDATE budget SET writes=? WHERE day=?').run(LIMITS.dailyWrites,today);
  assert.equal((await post(entry(stage,'Over',70000),fresh())).status,503);
  cache.store.clear();
  assert.equal((await get('?category='+stage)).data.open,false);
  // No address is stored in the categories either.
  assert.ok(!JSON.stringify(DB.sql.prepare('SELECT * FROM board').all()).includes('192.0.2.9'));

  // A new day: daily boards older than 3 days go at the rollover; the rest stay.
  const insert=DB.sql.prepare("INSERT INTO board(category,name,name_key,device,value,created) VALUES(?,?,?,'keyboard',?,0)");
  const later=now+24*3600e3,keep=d=>'daily-'+dayOf(later-d*864e5);
  for(const d of [10,5,4,3,2,1,0])insert.run(keep(d),'Old'+d,'old'+d,500000);
  const stages=count('SELECT COUNT(*) n FROM board WHERE category NOT LIKE ?','daily-%');
  const scores=DB.sql.prepare('SELECT * FROM scores ORDER BY id').all();
  now=later;
  assert.equal((await post(entry(stage,'Morning',70000),fresh())).status,200);
  assert.deepEqual(DB.sql.prepare("SELECT DISTINCT category FROM board WHERE category LIKE 'daily-%' ORDER BY category").all().map(r=>r.category),[3,2,1,0].map(keep));
  assert.equal(count('SELECT COUNT(*) n FROM board WHERE category NOT LIKE ?','daily-%'),stages+1,'stage and drift rows stay');
  assert.deepEqual(DB.sql.prepare('SELECT * FROM scores ORDER BY id').all(),scores,'the full board is not touched');
  // Each category keeps its best 2,000 rows: a category post on the day's 50th cuts every category.
  DB.sql.exec('BEGIN');for(let i=0;i<2100;i++)insert.run('stage-ribas','Bulk'+i,'bulk'+i,100000+i);for(let i=0;i<2100;i++)insert.run(drift,'Bulk'+i,'bulk'+i,100+i);DB.sql.exec('COMMIT');
  DB.sql.prepare('UPDATE budget SET writes=? WHERE day=?').run((LIMITS.pruneEvery-1)*LIMITS.writeCost,dayOf(now));
  assert.equal((await post(entry('stage-ribas','Fiftieth',99000),fresh())).status,200);
  assert.equal(count('SELECT COUNT(*) n FROM board WHERE category=?','stage-ribas'),BOARD.maxRows);
  assert.equal(DB.sql.prepare('SELECT MAX(value) m FROM board WHERE category=?').get('stage-ribas').m<102100,true,'the slowest went');
  assert.equal(count('SELECT COUNT(*) n FROM board WHERE category=?',drift),BOARD.maxRows,'the other categories are cut on the same tick');
  assert.equal(DB.sql.prepare('SELECT MIN(value) m FROM board WHERE category=?').get(drift).m>=104,true,'for points, the lowest went');

  // Without the `board` table (production before the migration) the full board
  // and the day's rollover work, and category requests answer busy.
  const bare=fakeD1();bare.sql.exec('DROP TABLE board');
  const env2={DB:bare,NOW:()=>now};
  const call2=async req=>{const log=console.error;console.error=()=>{};   // the Worker logs the missing table
    try{const res=await worker.fetch(req,env2,{});return {status:res.status,data:await res.json()};}finally{console.error=log;}};
  const req2=body=>new Request(url,{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'192.0.2.1'},body:JSON.stringify(body)});
  assert.equal((await call2(req2(full('Alex',331400)))).status,200,'the first post of a day, with its rollover');
  assert.equal((await call2(req2(entry(stage,'Alex',70000)))).status,503);
  assert.equal((await call2(new Request(url+'?category='+stage))).status,503);
  assert.equal(bare.sql.prepare('SELECT day_count FROM limits').get().day_count,1,'a failed category post is not charged');
  // The migration: idempotent, and the same as schema.sql's statements.
  const migration=fs.readFileSync('Tools/leaderboard/migrations/0001-categories.sql','utf8');
  const shape=db=>db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>({...r}));
  const old=new DatabaseSync(':memory:');
  old.exec(fs.readFileSync('Tools/leaderboard/schema.sql','utf8').split('-- ---- Leaderboard categories')[0]);
  old.exec("INSERT INTO scores(name,name_key,device,ms,sectors,created) VALUES('Alex','alex','keyboard',331400,'[]',0)");
  const was=shape(old);
  old.exec(migration);old.exec(migration);
  const now2=shape(old);
  assert.deepEqual(now2.filter(r=>!r.name.startsWith('board')),was,'no existing table or index changes');
  assert.deepEqual(now2,shape(DB.sql),'the migration matches schema.sql');
  assert.equal(old.prepare('SELECT COUNT(*) n FROM scores').get().n,1);

  // The client: Tools/scoreboard.js against the Worker, on a stub page.
  assert.equal(formatPoints(1234567),'1\u2009234\u2009567');assert.equal(formatPoints(999.6),'1\u2009000');assert.equal(formatPoints(12),'12');
  const sent=[];
  const element=()=>{const e={hidden:false,innerHTML:'',textContent:'',value:'',attrs:{},classList:{toggle(){},add(){},remove(){}},
    setAttribute(k,v){e.attrs[k]=v;},getAttribute(k){return e.attrs[k]??null;},querySelector:()=>element(),querySelectorAll:()=>[],
    addEventListener(){},contains:()=>false,focus(){}};return e;};
  const els={};const root={querySelector:sel=>els[sel]??=element(),contains:()=>false};
  globalThis.location={protocol:'https:',origin};
  globalThis.document={activeElement:null};
  const realFetch=globalThis.fetch;
  globalThis.fetch=async(u,o={})=>{
    sent.push({url:u,body:o.body&&JSON.parse(o.body)});
    const res=await worker.fetch(new Request(u,{...o,signal:undefined,headers:{...o.headers,origin,'sec-fetch-site':'same-origin','cf-connecting-ip':fresh()}}),env,ctx);
    await Promise.all(pending.splice(0));return res;
  };
  try{
    const board=scoreboard({root,store:null,touch:false,icon:()=>'',formatTime:s=>s.toFixed(3)+'s',sound:null,refresh(){},menus(){}});
    const input=els['#trial-name'];
    // The full run: the same requests as ever.
    input.value='Client';
    await board.offer({ms:331400,sectors:split(331400),device:'pad'});
    await board.submit();
    assert.deepEqual(sent.map(s=>s.url),[url+'?ms=331400',url]);
    assert.deepEqual(sent[1].body,{name:'Client',ms:331400,sectors:split(331400),device:'pad',build:'r1'});
    assert.match(els['#trial-board'].innerHTML,/331\.400s/);
    // A stage and a drift stage: category, value and detail.
    sent.length=0;
    await board.offer({category:stage,ms:61000,detail:[30000,61000],device:'touch'});
    await board.submit();
    assert.deepEqual(sent.map(s=>s.url),[url+'?category='+stage+'&value=61000',url]);
    assert.deepEqual(sent[1].body,{category:stage,name:'Client',value:61000,detail:[30000,61000],device:'touch',build:'r1'});
    assert.match(els['#trial-board'].innerHTML,/<b>2<\/b><span><\/span><em>61\.000s/);
    sent.length=0;
    await board.offer({category:drift,value:1234567,device:'touch'});
    await board.submit();
    assert.deepEqual(sent[1].body,{category:drift,name:'Client',value:1234567,device:'touch',build:'r1'});
    assert.match(els['#trial-board'].innerHTML,/<b>1<\/b><span><\/span><em>1\u2009234\u2009567<\/em>/);
    // The Leaderboard screen: the full board, or a category's.
    sent.length=0;
    await board.openScreen(drift);
    assert.deepEqual(sent.map(s=>s.url),[url+'?category='+drift]);
    assert.match(els['#trial-board-list'].innerHTML,/1\u2009234\u2009567[\s\S]*20\u2009000/);
    await board.openScreen();
    assert.equal(sent.at(-1).url,url);
    assert.match(els['#trial-board-list'].innerHTML,/331\.400s/);
  }finally{globalThis.fetch=realFetch;delete globalThis.location;delete globalThis.document;}
  console.log('categories: PASS');
}

// ---- The page against wrangler dev ----
// A port nobody has: another copy of this test may be running.
const freePort=()=>new Promise((done,fail)=>{const s=createServer().once('error',fail).listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>done(port));});});
async function page(file){
  const {chromium}=await import('playwright');
  const dir='.scratch/leaderboard/test',port=await freePort(),base=`http://127.0.0.1:${port}`;
  fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir+'/shots',{recursive:true});
  execFileSync('python3',['Tools/leaderboard/package.py',file,dir+'/release'],{stdio:'inherit'});
  const cfg=dir+'/release/wrangler.json',wrangler=['wrangler','-c',cfg];
  const quiet={...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'};
  execFileSync('npx',[...wrangler.slice(0,1),'d1','execute','vouliagmeni-leaderboard','--local','--persist-to',dir+'/state','--file','Tools/leaderboard/schema.sql',...wrangler.slice(1)],{stdio:'ignore',env:quiet});
  // Before the server: a missing browser must not leave a server running.
  const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const dev=spawn('npx',[...wrangler,'dev','--port',String(port),'--ip','127.0.0.1','--persist-to',dir+'/state','--show-interactive-dev-session=false'],{env:quiet,stdio:['ignore','pipe','pipe'],detached:true});
  // The server is this test's own process group (detached). It stops first, whatever failed, and on a time limit too.
  const stop=()=>{if(dev.pid&&dev.exitCode===null)try{process.kill(-dev.pid,'SIGTERM');}catch{}};
  for(const [sig,code] of [['SIGTERM',143],['SIGINT',130]])process.once(sig,()=>{stop();process.exit(code);});
  let log='';dev.stdout.on('data',d=>log+=d);dev.stderr.on('data',d=>log+=d);
  try{
    for(let i=0;;i++){try{if((await fetch(base+'/play/api/scores')).ok)break;}catch{}if(i>120)throw Error('wrangler dev did not start\n'+log);await new Promise(r=>setTimeout(r,500));}
    // Desktop, keyboard: the public entry, straight into the countdown.
    const context=await b.newContext({viewport:{width:1280,height:720}});
    const p=await context.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(60000);
    const trial=s=>p.waitForFunction(s=>document.body.dataset.trial===s,s,{timeout:60000});
    const shown=sel=>p.locator(sel).isVisible();
    await p.goto(base+'/play#debug&norender');
    await trial('countdown');
    assert.ok(await shown('#trial-help.intro'),'the controls card during the first countdown');
    assert.match(await p.locator('#trial-help').innerText(),/A D\s+STEER[\s\S]*BACKSPACE\s+RECOVER \+10 s[\s\S]*ESC\s+PAUSE/);
    await p.keyboard.down('KeyW');await p.waitForTimeout(400);
    assert.ok(await shown('#trial-help'),'the card stays while the throttle is held on the grid');
    await p.keyboard.up('KeyW');
    await trial('running');
    // The card now stays until the car has been moving for a moment.
    assert.ok(await shown('#trial-help'),'the card stays at GO while the car is stopped');
    await p.keyboard.down('KeyW');
    await p.waitForFunction(()=>document.querySelector('#trial-help').hidden,null,{timeout:20000});
    await p.keyboard.up('KeyW');
    // The recover hint: turned round on the road for two seconds, then straightened.
    assert.ok(!await shown('#trial-rescue'));
    await p.evaluate(()=>{const d=__debug.drive;d.relativeYaw=Math.PI;d.speed=d.wheelSpeed=0;});
    await p.waitForSelector('#trial-rescue:not([hidden])',{timeout:8000});
    assert.match(await p.locator('#trial-rescue').innerText(),/BACKSPACE\s*RECOVER\s*\+10 s/);
    const centre=sel=>p.evaluate(sel=>{const b=document.querySelector(sel).getBoundingClientRect(),rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
      return Math.abs(b.left+b.width/2-(innerWidth/2-(document.body.dataset.camera==='chase'?5*rem:0)));},sel);
    await p.waitForTimeout(400);
    assert.ok(await centre('#trial-rescue')<2,'the hint sits in the middle (beside the map in chase view)');
    await p.keyboard.press('Backspace');
    await p.waitForSelector('#trial-rescue',{state:'hidden',timeout:5000});
    // A counted run: jump the car past each split with a clock that makes 5:31.400 plus the 10 s recovery.
    const jump=async(f,clock)=>{await p.evaluate(([f,clock])=>{const d=__debug.drive,span=course.finish-course.start;d.s=course.start+span*f;d.clock=clock;d.relativeYaw=0;},[f,clock]);await p.waitForTimeout(500);};
    await jump(1/3+.0005,110.2);await jump(2/3+.0005,220.4);await jump(1.0003,321.4);
    await trial('finished');
    await p.waitForSelector('#trial-name-box:not([hidden])',{timeout:10000});
    const total=await p.evaluate(()=>document.querySelector('#trial-time').textContent);
    assert.ok(!await shown('#trial-board'),'no list before a name is posted');
    // Typing never drives the game: R, L, P, M and Space stay in the field.
    await p.waitForTimeout(900);
    await p.locator('#trial-name').click();
    await p.keyboard.type('Rally Lamp');
    assert.equal(await p.evaluate(()=>document.body.dataset.trial),'finished');
    assert.equal(await p.locator('#trial-name').inputValue(),'Rally Lamp');
    await p.keyboard.press('ArrowLeft');await p.keyboard.press('Backspace');
    assert.equal(await p.locator('#trial-name').inputValue(),'Rally Lap','arrows and Backspace edit the name');
    await p.screenshot({path:dir+'/shots/name.jpg',quality:80});
    await p.keyboard.press('Enter');
    await p.waitForSelector('#trial-board:not([hidden]) li.me',{timeout:10000});
    const me=await p.locator('#trial-board li.me').innerText();
    assert.match(me,/^1\s+Rally Lap\s+/);assert.ok(me.includes(total),me+' '+total);
    assert.ok(await p.evaluate(()=>document.activeElement.id==='trial-retry'),'focus returns to Restart');
    await p.screenshot({path:dir+'/shots/list.jpg',quality:80});
    // Esc leaves the results for the title. The Leaderboard screen from there, with the player's row marked.
    await p.keyboard.press('Escape');await trial('menu');
    await p.waitForSelector('#trial-board-open:not([hidden])',{timeout:10000});
    await p.locator('#trial-board-open').click();
    await p.waitForSelector('#trial-board-list li.me');
    assert.match(await p.locator('#trial-board-list').innerText(),/1\s+Rally Lap/);
    await p.keyboard.press('Escape');await p.waitForSelector('#trial-board-screen',{state:'hidden'});
    // The name is remembered; a busy board says so and keeps the result.
    await p.route('**/play/api/scores',r=>r.request().method()==='POST'?r.fulfill({status:429,contentType:'application/json',body:'{"busy":true}'}):r.continue());
    await p.reload();await trial('countdown');
    assert.ok(await shown('#trial-help'),'the card shows on every fresh load, finished run or not');
    await trial('running');await p.waitForTimeout(600);
    await jump(1/3+.0005,111.2);await jump(2/3+.0005,222.4);await jump(1.0003,333.6);
    await trial('finished');
    await p.waitForSelector('#trial-name-box:not([hidden])');
    assert.equal(await p.locator('#trial-name').inputValue(),'Rally Lap');
    await p.waitForTimeout(900);
    await p.locator('#trial-send').click();
    await p.waitForFunction(()=>document.querySelector('#trial-send').textContent.includes('Busy'));
    assert.ok(await shown('#trial-time'));
    await p.unroute('**/play/api/scores');
    assert.deepEqual(errors,[]);
    await context.close();

    // No API (a file URL): no field, no list, no entry, no errors.
    const offline=await b.newPage({viewport:{width:1280,height:720}}),offErrors=[];
    offline.on('pageerror',e=>offErrors.push(e.message));
    await offline.goto('file://'+process.cwd()+'/'+file+'#debug&norender');
    await offline.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:90000});
    assert.ok(await offline.locator('#trial-board-open').isHidden());
    await offline.locator('#trial-start').click();
    await offline.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:60000});
    for(const [f,c] of [[1/3+.0005,110.2],[2/3+.0005,220.4],[1.0003,331.4]]){await offline.evaluate(([f,clock])=>{const d=__debug.drive;d.s=course.start+(course.finish-course.start)*f;d.clock=clock;},[f,c]);await offline.waitForTimeout(500);}
    await offline.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
    await offline.waitForTimeout(1500);
    assert.ok(await offline.locator('#trial-post').isHidden());assert.ok(await offline.locator('#trial-board').isHidden());
    assert.deepEqual(offErrors,[]);
    await offline.close();

    // A phone: the name field in portrait and landscape, with the keyboard up.
    for(const [width,height] of [[390,844],[844,390]]){
      const phone=await b.newContext({viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true,
        userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36'});
      const q=await phone.newPage(),phoneErrors=[];q.on('pageerror',e=>phoneErrors.push(e.message));
      await q.goto(base+'/play/embed#debug&norender');
      // Upright, the count waits behind the turn prompt until the player turns the phone or plays on.
      if(height>width){await q.waitForFunction(()=>document.body.dataset.trial==='paused',null,{timeout:90000});await q.locator('#touch-rotate .stay').tap();}
      await q.waitForFunction(()=>document.body.dataset.trial==='countdown',null,{timeout:90000});
      assert.ok(await q.evaluate(()=>document.body.hasAttribute('data-intro')),'the on-screen controls are highlighted');
      assert.ok(await q.locator('#trial-help').isHidden());
      await q.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:60000});
      await q.waitForTimeout(600);
      assert.ok(await q.evaluate(()=>document.body.hasAttribute('data-intro')),'the labels stay at GO until the car moves');
      await q.evaluate(()=>{const d=__debug.drive;d.relativeYaw=Math.PI;d.speed=d.wheelSpeed=0;});
      await q.waitForSelector('#trial-rescue:not([hidden])',{timeout:8000});
      await q.waitForTimeout(400);
      assert.ok(await q.evaluate(()=>{const b=document.querySelector('#trial-rescue').getBoundingClientRect();return Math.abs(b.left+b.width/2-innerWidth/2)<2&&b.top>40;}),'the hint is centred below the top buttons');
      await q.locator('#trial-rescue').tap();
      await q.waitForSelector('#trial-rescue',{state:'hidden',timeout:5000});
      assert.ok(await q.evaluate(()=>__debug.drive.recovered>=1),'the hint recovers the car');
      for(const [f,c] of [[1/3+.0005,112.2],[2/3+.0005,224.4],[1.0003,336.6]]){await q.evaluate(([f,clock])=>{const d=__debug.drive;d.s=course.start+(course.finish-course.start)*f;d.clock=clock;d.relativeYaw=0;},[f,c]);await q.waitForTimeout(500);}
      await q.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
      await q.waitForSelector('#trial-name-box:not([hidden])');
      await q.waitForTimeout(900);
      const fits=()=>q.evaluate(()=>{
        const vv=visualViewport,r=s=>document.querySelector(s).getBoundingClientRect();
        const field=r('#trial-name-box'),send=r('#trial-send');
        const inside=b=>b.width>0&&b.top>=0&&b.left>=0&&b.bottom<=vv.height+1&&b.right<=vv.width+1;
        return {field:inside(field),send:inside(send),wide:document.querySelector('#trial-results').scrollWidth<=innerWidth+1,
          clear:!(field.bottom>r('#trial-retry').top&&field.top<r('#trial-retry').bottom&&field.right>r('#trial-retry').left)};
      });
      assert.deepEqual(await fits(),{field:true,send:true,wide:true,clear:true},'name field '+width);
      await q.screenshot({path:`${dir}/shots/phone-${width}.jpg`,quality:80});
      await q.locator('#trial-name').tap();
      // The on-screen keyboard: about half the height goes.
      await q.setViewportSize({width,height:Math.round(height*.52)});
      await q.waitForTimeout(400);
      await q.evaluate(()=>document.activeElement.scrollIntoView({block:'nearest'}));
      assert.deepEqual(await fits(),{field:true,send:true,wide:true,clear:true},'name field with the keyboard up '+width);
      await q.screenshot({path:`${dir}/shots/phone-${width}-keyboard.jpg`,quality:80});
      await q.keyboard.type('Thumbs '+width);
      await q.keyboard.press('Enter');
      await q.waitForSelector('#trial-board:not([hidden]) li.me',{timeout:10000});
      await q.setViewportSize({width,height});await q.waitForTimeout(400);
      const list=await q.evaluate(()=>{const b=document.querySelector('#trial-board').getBoundingClientRect();return b.width>0&&b.right<=innerWidth+1;});
      assert.ok(list,'the list fits '+width);
      assert.match(await q.locator('#trial-board li.me').innerText(),new RegExp('Thumbs '+width));
      await q.screenshot({path:`${dir}/shots/phone-${width}-list.jpg`,quality:80});
      // The title's Leaderboard entry and screen on the phone.
      await q.locator('#trial-menu-button').tap();
      await q.waitForSelector('#trial-board-open:not([hidden])',{timeout:10000});
      const inside=sel=>q.evaluate(sel=>{const b=document.querySelector(sel).getBoundingClientRect();return b.width>0&&b.left>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1;},sel);
      for(const sel of ['#trial-start','#trial-board-open','#trial-credits-open'])assert.ok(await inside(sel),sel+' '+width);
      await q.screenshot({path:`${dir}/shots/phone-${width}-title.jpg`,quality:80});
      await q.locator('#trial-board-open').tap();
      await q.waitForSelector('#trial-board-list li.me');
      assert.ok(await inside('#trial-board-back'));
      await q.screenshot({path:`${dir}/shots/phone-${width}-board.jpg`,quality:80});
      assert.deepEqual(phoneErrors,[]);
      await phone.close();
    }
    console.log('page: PASS');
  }finally{
    stop();
    await b.close();
  }
}

const args=process.argv.slice(2);
await unit();
if(!args.includes('--unit'))await page(args.find(a=>!a.startsWith('--'))??'dist/index.html');
