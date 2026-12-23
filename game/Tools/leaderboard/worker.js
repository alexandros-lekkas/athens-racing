export {RoomDirectory} from './rooms.js';
import {relayServers} from './relay.js';
// The leaderboard API of athensracing.com/play, run in front of the static
// game by the `vouliagmeni-play` Worker (Tools/leaderboard/package.py writes
// its wrangler.json: `run_worker_first` covers /play/api/* only, so every other
// static asset is served without this script). An address that is no file, / among
// them, comes here and is sent to the game at /play.
//
//   GET  /play/api/scores[?ms=N]  the top 20, and the rank a time of N ms would take
//   POST /play/api/scores         {name, ms, sectors, device, build, ghost, assists}
//   GET  /play/api/scores?category=C[&value=N]  another way to drive's board (Categories below)
//   POST /play/api/scores         {category, name, value, detail, device, build}
//   POST /play/api/perf           anonymous performance summaries (perf.js)
//   POST /play/api/ghosts?id=ID   a run's tape; GET /play/api/ghosts/ID (ghost-store.js)
//
// Storage is Cloudflare D1 (schema.sql) on the Workers Free plan, whose daily
// request and D1 quotas are hard caps: past them calls fail until 00:00 UTC
// and nothing is billed. The limits below keep normal play well inside them:
//  - per client (address hashed with a salt that changes each UTC day; the
//    address itself is never stored): 3 posts a minute and 20 a day;
//  - a daily budget of 20,000 estimated rows written; past it posts are refused
//    and the board is served read-only;
//  - the table keeps the best 5,000 rows (pruned every 50 posts and daily);
//  - the top list is cached at the edge for 45 s and in the browser for 30 s;
//  - a rank is counted over at most 1,000 faster rows (beyond that, no rank).
// Only the chosen name and the run are stored.
import {perfPost} from './perf.js';
import {ghostApi,GHOST_ID} from './ghost-store.js';
import {boardRules,FULL_FLOOR_MS} from '../modes.js';

export const LIMITS={
  // Nothing faster than 4:44.75, nothing slower than 20 minutes.
  floorMs:FULL_FLOOR_MS,ceilingMs:20*60*1000,
  // A third of the course (3.4 km) under 50 s would average over 245 km/h.
  sectorMinMs:50000,
  perMinute:3,perDay:20,
  dailyWrites:20000,writeCost:6,
  maxRows:5000,pruneEvery:50,
  top:20,rankScan:1000,
  bodyBytes:1024,cacheSeconds:45,browserSeconds:30,
};
export const DEVICES=['keyboard','pad','touch'];
// Feel lane: assist tags a posted run may carry (sorted, comma separated); others are
// refused. The tag is client-asserted, like the time: the server cannot see the player's
// settings, so a post without it is stored untagged. The client (Tools/trial.js) is the
// one place that keeps an auto-braked run off the board.
export const ASSISTS=['line','manual','steer'];
const cleanAssists=v=>{
  if(v==null||v==='')return '';
  if(typeof v!=='string'||v.length>40)return null;
  const list=[...new Set(v.split(','))].sort();
  return list.every(a=>ASSISTS.includes(a))?list.join(','):null;
};

// ---- Names ------------------------------------------------------------------------
// A small filter, not a moderation system: common English and Greek (Latin and
// Greek script) obscenities and slurs, after undoing accents, l33t and spacing.
// Substrings for words that rarely sit inside innocent ones; whole tokens for
// short ones that do (class, peacock, grape, spice).
const PART=['fuck','fuk','phuck','phuk','shit','cunt','nigg','fagg','faggot','retard','whore','slut','bitch','nazi','hitler','kike',
  'wank','twat','pussy','porn','penis','vagina','dildo','malak','poutan','gamis','gamot','gamw','poust','kariol','arxid','skata',
  'μαλακ','πουταν','γαμησ','γαμω','πουστ','σκατ','αρχιδ','καριολ','μουνι'];
const WORD=['ass','arse','fag','cum','sex','tit','tits','kkk','dick','cock','rape','spic','chink','hoe','mouni','gamo'];
const LEET={0:'o',1:'i','!':'i',3:'e',4:'a','@':'a',5:'s',$:'s',7:'t',8:'b',9:'g'};
const squeeze=s=>s.replace(/(.)\1+/gu,'$1');
export function rude(name){
  const plain=name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/[0-9!@$]/g,c=>LEET[c]??c);
  const tokens=plain.split(/[^\p{L}]+/u).filter(Boolean),joined=tokens.join(''),squeezed=squeeze(joined);
  return PART.some(w=>joined.includes(w)||squeezed.includes(squeeze(w)))||tokens.some(t=>WORD.includes(t)||WORD.includes(squeeze(t)));
}
// Trimmed, one line, 2 to 16 characters of letters, digits, spaces and . _ ' -,
// starting with a letter or digit. Returns the name to store, or null.
export function cleanName(raw){
  if(typeof raw!=='string'||raw.length>64)return null;
  if(/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(raw))return null;
  const name=raw.normalize('NFKC').trim().replace(/\s+/gu,' ');
  const n=[...name].length;
  if(n<2||n>16)return null;
  if(!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]*$/u.test(name))return null;
  return rude(name)?null:name;
}
export const nameKey=name=>name.normalize('NFKC').toLocaleLowerCase('en');

// ---- Runs --------------------------------------------------------------------------
// The total includes hit and recovery penalties; the sectors are the three
// thirds of the course and must add up to it to the millisecond.
export function checkRun(body){
  if(!body||typeof body!=='object'||Array.isArray(body))return {error:'body'};
  const name=cleanName(body.name);
  if(!name)return {error:'name'};
  const {ms,sectors,device}=body;
  if(!Number.isSafeInteger(ms)||ms<LIMITS.floorMs||ms>LIMITS.ceilingMs)return {error:'time'};
  if(!Array.isArray(sectors)||sectors.length!==3||!sectors.every(t=>Number.isSafeInteger(t)&&t>=LIMITS.sectorMinMs))return {error:'time'};
  if(sectors[0]+sectors[1]+sectors[2]!==ms)return {error:'time'};
  if(!DEVICES.includes(device))return {error:'device'};
  const build=typeof body.build==='string'&&/^[\w.-]{0,40}$/.test(body.build)?body.build:'';
  // Optional: the id of this run's ghost (ghost-store.js), uploaded alongside.
  const ghost=typeof body.ghost==='string'&&GHOST_ID.test(body.ghost)?body.ghost:null;
  const assists=cleanAssists(body.assists);
  if(assists==null)return {error:'assists'};
  return {value:{name,key:nameKey(name),ms,sectors,device,build,ghost,assists}};
}

// ---- HTTP --------------------------------------------------------------------------
const json=(data,status=200,cache='no-store')=>new Response(JSON.stringify(data),{status,headers:{
  'content-type':'application/json; charset=utf-8','cache-control':cache,'x-content-type-options':'nosniff'}});
const busy=status=>json({busy:true},status);
const dayOf=now=>new Date(now).toISOString().slice(0,10);
const hex=buf=>[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
async function hash(text){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).slice(0,32);}

// Two migrations add to `scores`, in either order: ghosts.sql (the ghosts table
// and scores.ghost, lane replay) and assists.sql (scores.assists, lane feel). A
// database without one of them gets the board without that part: the first
// failure over a missing table or column reads the schema once and this Worker
// leaves out what is not there, so the scores API never goes down over the
// order the migrations run in. A run's tag or ghost is then simply not stored.
const schema={ghosts:true,assists:true};
const missing=e=>/no such (table|column)|has no column/i.test(e?.message??'');
const has=(db,sql)=>db.prepare(sql).all().then(()=>true,e=>{if(missing(e))return false;throw e;});
async function probe(db){
  const [ghost,ghosts,assists]=await Promise.all(['SELECT ghost FROM scores LIMIT 0','SELECT id FROM ghosts LIMIT 0','SELECT assists FROM scores LIMIT 0'].map(q=>has(db,q)));
  const next={ghosts:ghost&&ghosts,assists};
  const changed=next.ghosts!==schema.ghosts||next.assists!==schema.assists;
  if(changed)console.error(`scores: serving the board${next.ghosts?'':' without ghosts'}${next.assists?'':' without assist tags'}`);
  Object.assign(schema,next);
  return changed;
}
async function batch(db,make){
  try{return await db.batch(make());}
  catch(e){if(!missing(e)||!await probe(db))throw e;return db.batch(make());}
}
// A row's ghost is listed only once a ghost with that id has landed, with the
// same time, and passed the check (ghost-store.js keeps top-20 ghosts alive).
const topSql=()=>`SELECT s.name,s.device,s.ms${schema.assists?',s.assists':''}${schema.ghosts?',g.id AS ghost':''} FROM scores s${
  schema.ghosts?" LEFT JOIN ghosts g ON g.id=s.ghost AND g.ms=s.ms AND g.verdict='ok'":''} ORDER BY s.ms,s.id LIMIT ?`;
const rows=top=>top.results.map(({ghost,...r})=>ghost?{...r,ghost}:r);
// One row per name and device, kept only when faster. A faster time without a
// ghost keeps the row's ghost id (the top list shows it only while its time
// matches, so it simply stops showing).
function insertScore(db,r,now){
  const cols=['name','name_key','device','ms','sectors','build','created'],args=[r.name,r.key,r.device,r.ms,JSON.stringify(r.sectors),r.build,now];
  const set=['name=excluded.name','ms=excluded.ms','sectors=excluded.sectors','build=excluded.build','created=excluded.created'];
  if(schema.assists){cols.push('assists');args.push(r.assists);set.push('assists=excluded.assists');}
  if(schema.ghosts){cols.push('ghost');args.push(r.ghost);set.push('ghost=COALESCE(excluded.ghost,scores.ghost)');}
  return db.prepare(`INSERT INTO scores(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})
    ON CONFLICT(name_key,device) DO UPDATE SET ${set.join(',')}
    WHERE excluded.ms<scores.ms`).bind(...args);
}
const RANK='SELECT COUNT(*) AS n FROM (SELECT 1 FROM scores WHERE ms<? LIMIT ?)';
const rankFrom=row=>row&&row.n<LIMITS.rankScan?row.n+1:null;

export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    // The whole domain is the game: every other address goes to /play, with its query (?room=).
    // The browser carries a #fragment over by itself. A local Worker stays on its own address.
    const own=url.hostname.endsWith('athensracing.com');
    if(own&&url.hostname!=='athensracing.com'||!(url.pathname==='/play'||url.pathname.startsWith('/play/')))
      return new Response(null,{status:302,headers:{Location:(own?'https://athensracing.com':url.origin)+'/play'+url.search,'Cache-Control':'no-cache'}});
    if(!url.pathname.startsWith('/play/api/'))return env.ASSETS?env.ASSETS.fetch(request):new Response('Not found',{status:404});
    // Room connections ask for ICE servers only when hosting or joining (Tools/leaderboard/relay.js).
    if(url.pathname==='/play/api/rooms/ice'){
      // A POST from this site's own page: browsers always send Origin on POST.
      if(request.method!=='POST'||request.headers.get('Origin')!==url.origin)return json({error:'origin'},403);
      try{return json(await relayServers(env));}catch{return json({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}],relay:false});}
    }
    if(url.pathname==='/play/api/rooms'){
      if(request.headers.get('Origin')!==url.origin)return json({error:'origin'},403);
      if(!env.ROOMS)return busy(503);
      return env.ROOMS.get(env.ROOMS.idFromName('vouliagmeni-v1')).fetch(request);
    }
    try{return await api(request,env,ctx,url);}
    catch(e){console.error('api',e?.message);return busy(503);}
  },
};

// The day's salt for client hashes. The first post of a UTC day (to either
// API) makes it, which also clears yesterday's limits, salts and budgets,
// prunes the scores. Telemetry handles its own cleanup.
async function daySalt(db,day,now,known){
  if(known)return known;
  const fresh=hex(crypto.getRandomValues(new Uint8Array(16)));
  const made=await db.prepare('INSERT OR IGNORE INTO salts(day,salt) VALUES(?,?)').bind(day,fresh).run();
  if(!made.meta?.changes)return (await db.prepare('SELECT salt FROM salts WHERE day=?').bind(day).first())?.salt;
  await db.batch([
    db.prepare('DELETE FROM limits WHERE day<>?').bind(day),
    db.prepare('DELETE FROM salts WHERE day<>?').bind(day),
    db.prepare('DELETE FROM budget WHERE day<>?').bind(day),
    db.prepare(PRUNE).bind(LIMITS.maxRows)]);
  // Category boards: past daily boards go. Apart, so that a database without
  // the `board` table (migrations/0001-categories.sql) still rolls the day over.
  await db.prepare("DELETE FROM board WHERE category>'daily-' AND category<?").bind('daily-'+dayOf(now-BOARD.keepDays*864e5)).run().catch(()=>{});
  return fresh;
}

async function api(request,env,ctx,url){
  const now=env.NOW?.()??Date.now(),day=dayOf(now),db=env.DB;
  if(url.pathname==='/play/api/perf'){
    if(request.method!=='POST')return json({error:'method'},405);
    // A page that is closing hangs up at once: the write is finished all the same.
    const done=perfPost({request,url,db,now,day,hash,respond:json,salt:known=>daySalt(db,day,now,known)});
    ctx?.waitUntil?.(done.catch(()=>{}));
    return done;
  }
  // Ghosts: their own handler, limits and budget (ghost-store.js).
  if(url.pathname==='/play/api/ghosts'||url.pathname.startsWith('/play/api/ghosts/'))
    return ghostApi({request,url,env,ctx,db,now,day,hash,respond:json,limits:LIMITS,salt:known=>daySalt(db,day,now,known)});
  if(url.pathname!=='/play/api/scores')return json({error:'path'},404);
  const cache=env.CACHE??globalThis.caches?.default??null;
  const later=p=>ctx?.waitUntil?ctx.waitUntil(p):p;
  if(url.searchParams.has('category')&&(request.method==='GET'||request.method==='HEAD'))
    return boardGet({db,day,now,url,cache,later});
  const topKey=new Request(url.origin+'/play/api/scores?top');
  async function cachedTop(){
    const hit=await cache?.match(topKey);
    if(hit)return hit.json();
    const [top,budget]=await batch(db,()=>[
      db.prepare(topSql()).bind(LIMITS.top),
      db.prepare('SELECT writes FROM budget WHERE day=?').bind(day)]);
    const data={top:rows(top),open:(budget.results[0]?.writes??0)<LIMITS.dailyWrites};
    if(cache)later(cache.put(topKey,json(data,200,'public, max-age='+LIMITS.cacheSeconds)));
    return data;
  }

  if(request.method==='GET'||request.method==='HEAD'){
    const data=await cachedTop();
    const ms=Number(url.searchParams.get('ms'));
    if(url.searchParams.has('ms')&&Number.isSafeInteger(ms)&&ms>0&&ms<=LIMITS.ceilingMs)
      data.rank=rankFrom(await db.prepare(RANK).bind(ms,LIMITS.rankScan).first());
    return json(data,200,'public, max-age='+LIMITS.browserSeconds);
  }
  if(request.method!=='POST')return json({error:'method'},405);

  // Same origin only: the page and its X embed are both served from here.
  const origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if(origin!==url.origin||(site&&site!=='same-origin'))return json({error:'origin'},403);
  const length=Number(request.headers.get('content-length')??0);
  if(length>LIMITS.bodyBytes)return json({error:'size'},413);
  const text=await request.text();
  if(new TextEncoder().encode(text).length>LIMITS.bodyBytes)return json({error:'size'},413);
  let body;try{body=JSON.parse(text);}catch{return json({error:'body'},400);}
  if(body&&typeof body==='object'&&!Array.isArray(body)&&Object.hasOwn(body,'category'))
    return boardPost({db,day,now,url,request,body,cache,later});
  const run=checkRun(body);
  if(run.error)return json({error:run.error},400);
  const r=run.value;

  const gate=await admit(db,day,now,request);
  if(gate instanceof Response)return gate;
  const {writes}=gate;
  const posts=Math.floor(writes/LIMITS.writeCost)+1;
  const steps=()=>[...charge(db,gate,day),
    insertScore(db,r,now),
    ...(posts%LIMITS.pruneEvery===0?[db.prepare(PRUNE).bind(LIMITS.maxRows)]:[]),
  ];
  const results=await batch(db,()=>[...steps(),
    db.prepare('SELECT ms FROM scores WHERE name_key=? AND device=?').bind(r.key,r.device),
    db.prepare(RANK.replace('ms<?','ms<(SELECT ms FROM scores WHERE name_key=? AND device=?)')).bind(r.key,r.device,LIMITS.rankScan),
    db.prepare(topSql()).bind(LIMITS.top)]);
  const [best,rank,top]=results.slice(-3);
  const data={top:rows(top),open:writes+LIMITS.writeCost<LIMITS.dailyWrites};
  if(cache)later(cache.put(topKey,json(data,200,'public, max-age='+LIMITS.cacheSeconds)));
  const stored=best.results[0]?.ms??r.ms;
  return json({...data,rank:rankFrom(rank.results[0]),ms:stored,improved:stored===r.ms});
}
const PRUNE='DELETE FROM scores WHERE id IN (SELECT id FROM scores ORDER BY ms,id LIMIT -1 OFFSET ?)';

// Every post, to any board, passes one gate: the day's budget, then the day's
// salt (daySalt), then the client's posts this minute and today. Returns the
// refusal, or {writes, client, minute} for charge().
async function admit(db,day,now,request){
  const [budget,salted]=await db.batch([
    db.prepare('SELECT writes FROM budget WHERE day=?').bind(day),
    db.prepare('SELECT salt FROM salts WHERE day=?').bind(day)]);
  const writes=budget.results[0]?.writes??0;
  if(writes>=LIMITS.dailyWrites)return busy(503);
  const salt=await daySalt(db,day,now,salted.results[0]?.salt);
  const client=await hash(salt+'|'+(request.headers.get('cf-connecting-ip')??'unknown'));
  const minute=Math.floor(now/60000);
  const seen=await db.prepare('SELECT minute,minute_count,day_count FROM limits WHERE client=? AND day=?').bind(client,day).first();
  if(seen&&(seen.day_count>=LIMITS.perDay||seen.minute===minute&&seen.minute_count>=LIMITS.perMinute))return busy(429);
  return {writes,client,minute};
}
// The client's counts and the day's budget, written in the post's batch.
const charge=(db,{client,minute},day)=>[
  db.prepare(`INSERT INTO limits(client,day,minute,minute_count,day_count) VALUES(?,?,?,1,1)
    ON CONFLICT(client,day) DO UPDATE SET minute_count=CASE WHEN minute=excluded.minute THEN minute_count+1 ELSE 1 END,minute=excluded.minute,day_count=day_count+1`).bind(client,day,minute),
  db.prepare('INSERT INTO budget(day,writes) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET writes=writes+excluded.writes').bind(day,LIMITS.writeCost),
];

// ---- Categories -------------------------------------------------------------------
// Boards for the other ways to drive: stages, the reverse course, the day's
// challenge and drift points. The names and rules come only from
// Tools/modes.js boardRules: kind 'time' (ms, lower is better) or 'points'
// (higher is better), with a range. Strictly additive: rows go in `board`
// (migrations/0001-categories.sql) and `scores` and the full course's
// requests above never see a category. Posts pass the same gate and pay into
// the same per-client counts and daily budget, so a category buys no extra writes.
//  - one row per category, name and device class, keeping the better value;
//  - each category keeps its best 2,000 rows (pruned on every 50th post of the
//    day that lands in it); daily boards go 3 days after their day;
//  - `detail` is optional JSON: up to 8 splits in ms, none over the value, for
//    a time; up to 4 named counts, e.g. {combo: 12}, for points; 200 bytes at most.
export const BOARD={maxRows:2000,keepDays:3,detailBytes:200,splits:8,counts:4};
const better=rules=>rules.kind==='points'?'>':'<';
const order=rules=>rules.kind==='points'?'value DESC,id':'value,id';
const boardTop=rules=>`SELECT name,device,value FROM board WHERE category=? ORDER BY ${order(rules)} LIMIT ?`;
const boardRank=(rules,than='?')=>`SELECT COUNT(*) AS n FROM (SELECT 1 FROM board WHERE category=? AND value${better(rules)}${than} LIMIT ?)`;
// Time boards keep their fastest rows, points boards (drift-*) their highest.
const BOARD_PRUNE=[["NOT LIKE 'drift-%'",'value,id'],["LIKE 'drift-%'",'value DESC,id']].map(([kind,by])=>
  `DELETE FROM board WHERE id IN (SELECT id FROM (SELECT id,ROW_NUMBER() OVER (PARTITION BY category ORDER BY ${by}) AS n FROM board WHERE category ${kind}) WHERE n>?)`);
const boardKey=(url,rules)=>new Request(url.origin+'/play/api/scores?top&category='+encodeURIComponent(rules.category));

function checkDetail(detail,rules,value){
  if(detail===undefined||detail===null)return {value:null};
  const text=JSON.stringify(detail),count=n=>Number.isSafeInteger(n)&&n>=0;
  if(text.length>BOARD.detailBytes)return {error:'detail'};
  if(rules.kind==='time'){
    if(!Array.isArray(detail)||!detail.length||detail.length>BOARD.splits||!detail.every(t=>count(t)&&t<=value))return {error:'detail'};
  }else{
    const keys=typeof detail==='object'&&!Array.isArray(detail)?Object.keys(detail):[];
    if(!keys.length||keys.length>BOARD.counts||!keys.every(k=>/^[a-z][A-Za-z]{0,15}$/.test(k)&&count(detail[k])&&detail[k]<=rules.max))return {error:'detail'};
  }
  return {value:text};
}
// Returns {rules, value} or {error}: category, name, time | points, detail, device.
export function checkEntry(body,now){
  if(!body||typeof body!=='object'||Array.isArray(body))return {error:'body'};
  const rules=boardRules(body.category,now);
  if(!rules)return {error:'category'};
  const name=cleanName(body.name);
  if(!name)return {error:'name'};
  const value=body.value??(rules.kind==='time'?body.ms:undefined);
  if(!Number.isSafeInteger(value)||value<rules.min||value>rules.max)return {error:rules.kind};
  const detail=checkDetail(body.detail,rules,value);
  if(detail.error)return detail;
  if(!DEVICES.includes(body.device))return {error:'device'};
  const build=typeof body.build==='string'&&/^[\w.-]{0,40}$/.test(body.build)?body.build:'';
  return {rules,value:{category:rules.category,name,key:nameKey(name),value,detail:detail.value,device:body.device,build}};
}

async function boardCached({db,day,url,cache,later},rules){
  const key=boardKey(url,rules),hit=await cache?.match(key);
  if(hit)return hit.json();
  const [top,budget]=await db.batch([
    db.prepare(boardTop(rules)).bind(rules.category,LIMITS.top),
    db.prepare('SELECT writes FROM budget WHERE day=?').bind(day)]);
  const data={top:top.results,open:(budget.results[0]?.writes??0)<LIMITS.dailyWrites};
  if(cache)later(cache.put(key,json(data,200,'public, max-age='+LIMITS.cacheSeconds)));
  return data;
}
async function boardGet(s){
  const rules=boardRules(s.url.searchParams.get('category'),s.now);
  if(!rules)return json({error:'category'},400);
  const data=await boardCached(s,rules);
  const raw=s.url.searchParams.get('value')??s.url.searchParams.get('ms'),value=Number(raw);
  if(raw!==null&&Number.isSafeInteger(value)&&value>0&&value<=rules.max)
    data.rank=rankFrom(await s.db.prepare(boardRank(rules)).bind(rules.category,value,LIMITS.rankScan).first());
  return json(data,200,'public, max-age='+LIMITS.browserSeconds);
}
async function boardPost(s){
  const {db,day,now,request,url,cache,later}=s;
  const entry=checkEntry(s.body,now);
  if(entry.error)return json({error:entry.error},400);
  const {rules,value:e}=entry;
  const gate=await admit(db,day,now,request);
  if(gate instanceof Response)return gate;
  const posts=Math.floor(gate.writes/LIMITS.writeCost)+1;
  const mine='(SELECT value FROM board WHERE category=? AND name_key=? AND device=?)';
  const steps=[...charge(db,gate,day),
    db.prepare(`INSERT INTO board(category,name,name_key,device,value,detail,build,created) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(category,name_key,device) DO UPDATE SET name=excluded.name,value=excluded.value,detail=excluded.detail,build=excluded.build,created=excluded.created
      WHERE excluded.value${better(rules)}board.value`).bind(e.category,e.name,e.key,e.device,e.value,e.detail,e.build,now)];
  // On the prune tick every category is cut to its cap, not only the one posted to,
  // so a board whose posts never land on a tick still stays bounded.
  if(posts%LIMITS.pruneEvery===0)steps.push(...BOARD_PRUNE.map(q=>db.prepare(q).bind(BOARD.maxRows)));
  const results=await db.batch([...steps,
    db.prepare(mine.slice(1,-1)).bind(e.category,e.key,e.device),
    db.prepare(boardRank(rules,mine)).bind(e.category,e.category,e.key,e.device,LIMITS.rankScan),
    db.prepare(boardTop(rules)).bind(e.category,LIMITS.top)]);
  const [best,rank,top]=results.slice(-3);
  const data={top:top.results,open:gate.writes+LIMITS.writeCost<LIMITS.dailyWrites};
  if(cache)later(cache.put(boardKey(url,rules),json(data,200,'public, max-age='+LIMITS.cacheSeconds)));
  const stored=best.results[0]?.value??e.value;
  return json({...data,rank:rankFrom(rank.results[0]),value:stored,...rules.kind==='time'&&{ms:stored},improved:stored===e.value});
}
