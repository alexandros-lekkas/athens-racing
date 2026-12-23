import {AFTER,CAUSES,WORK,validTiming} from './diagnose.mjs';
// Anonymous performance telemetry for athensracing.com/play, served by the
// same Worker as the leaderboard (Tools/leaderboard/worker.js):
//
//   POST /play/api/perf   one session summary from Tools/player.html
//
// The page makes a random id per load (no cookie, no lasting identifier) and
// posts the running totals while driving, at most 40 times. If the page is
// killed on screen, the next visit sends its last kept summary, once, under the
// old id: nothing connects the two visits. Each post upserts that session's single row in `perf_sessions`; distinct errors are
// counted in `perf_errors` (one row per category, numeric location, build and
// device class, incremented, never one row per occurrence). Nothing raw is
// kept: no user-agent string, no address (not even hashed in these tables),
// no city; the country is Cloudflare's two-letter `request.cf.country`.
//
// Limits, on top of the Workers Free plan's hard daily caps (100,000 requests,
// 100,000 D1 rows written) and inside what the leaderboard leaves (its own
// budget is 20,000 rows written a day):
//  - 40 posts per session (the page stops itself; the row refuses more);
//  - 240 posts per client per UTC day (a separate daily-salted hash of the
//    address, an IPv6 one by its /64, in `perf_limits` only, pruned on later days);
//  - a daily budget of 40,000 estimated rows written. A session's first post
//    writes up to 12 with its later deletion and is charged 40, so that at most
//    1,000 sessions a day are kept (30 days of 3.5 KB: 105 MB); a later post
//    writes 3 and is charged 4, an error 5 and 6. Past it posts are refused
//    and the page stops for the day;
//  - bodies over 4 KB are refused; every field is validated and clamped;
//  - at most 3 errors per post and 2,000 distinct error rows;
//  - rows older than 30 days are deleted (in bounded batches).
// Refusals answer {stop:'session'|'day'} and the page sends nothing more.
export const PERF={
  bodyBytes:4096,postsPerSession:40,perDay:240,
  dailyWrites:40000,firstCost:40,writeCost:4,errorCost:6,
  pauses:8,lines:40,
  errorsPerPost:3,maxErrors:2000,keepDays:30,
};
const DAY_MS=24*3600e3;
export const PERF_ENUMS={
  route:['/play','/play/embed'],
  device:['phone','tablet','desktop'],
  os:['windows','macos','ios','android','linux','chromeos','other'],
  browser:['chrome','edge','firefox','safari','samsung','opera','other'],
  input:['keyboard','gamepad','touch'],
  resolution:['auto','360','480','540','720','900','1080','1440','native'],
};
const MEMORY=[.25,.5,1,2,4,8,16,32];

// ---- Validation: every field checked and clamped ----------------------------------
const num=v=>typeof v==='number'&&Number.isFinite(v);
const int=(v,max)=>num(v)?Math.min(max,Math.max(0,Math.round(v))):0;
const optInt=(v,max)=>num(v)?int(v,max):null;
const real=(v,max,digits=1)=>num(v)?+Math.min(max,Math.max(0,v)).toFixed(digits):null;
const pick=(v,list,other='')=>list.includes(v)?v:other;
const flag=v=>v===1||v===true?1:v===0||v===false?0:null;

const some=(v,max,digits=1)=>num(v)?real(v,max,digits):undefined;
// usual frame, slowest 5%, longest (ms), uneven %, level, graphics card ms (0: not measured)
const LINE=[[1000,1],[1000,1],[60000,0],[100,0],[3,0],[1000,1]];
// Only the length is certain: pages cached before 24 December send ms, at, camera and cause.
const checkPause=p=>({ms:int(p.ms,60000),at:real(p.at,3600),camera:pick(p.camera,['chase','cockpit']),cause:pick(p.cause,CAUSES,'unknown'),
  run:some(p.run,999,0),m:num(p.m)&&p.m>=0?Math.round(int(p.m,20000)/100)*100:undefined,kmh:num(p.kmh)&&p.kmh>=0?int(p.kmh,500):undefined,
  cpu:some(p.cpu,60000,0),busy:some(p.busy,60000,0),made:Array.isArray(p.made)?[0,1,2].map(i=>int(p.made[i],9999)):undefined,
  work:num(p.work)?int(p.work,2**WORK.length-1):undefined,after:AFTER.includes(p.after)?p.after:undefined});

// Whom a limit counts as one: an address, or for IPv6 the /64 of one home, where addresses are endless.
export function sender(ip){
  if(!ip?.includes(':'))return ip||'unknown';
  const [a,b]=ip.split('::'),left=a?a.split(':'):[],right=b?b.split(':'):[];
  const all=b===undefined?left:[...left,...Array(Math.max(0,8-left.length-right.length)).fill('0'),...right];
  return all.slice(0,4).map(g=>parseInt(g,16).toString(16)).join(':');
}

// Returns {value} (the row and its errors) or {error}.
export function checkPerf(body,country){
  if(!body||typeof body!=='object'||Array.isArray(body))return {error:'body'};
  if(typeof body.id!=='string'||!/^[0-9a-f]{32}$/.test(body.id))return {error:'id'};
  const memory=num(body.memory)?MEMORY.filter(m=>m<=body.memory).pop()??null:null;
  const t=body.timing??{};
  // 'ultra' only from pages cached before it was removed (16 December).
  const tiers=['potato','low','medium','high','ultra'];
  const change=body.tuning;
  const tuning=change&&tiers.includes(change.from)&&tiers.includes(change.to)&&
    ['offered','applied','timer','kept'].includes(change.choice)&&num(change.before)?
    {from:change.from,to:change.to,choice:change.choice,height:int(change.height,16384),
     target:int(change.target,16384),actual:optInt(change.actual,16384),
     before:int(change.before,1000),after:optInt(change.after,1000)}:undefined;
  const timing=JSON.stringify(validTiming({tuning,method:pick(t.method,['frame']),frames:int(t.frames,1200),
    rejected:['invalid','disjoint'].includes(t.rejected)?t.rejected:'',wall:real(t.wall,1000),callback:real(t.callback,1000),gpu:real(t.gpu,1000),
    camera:pick(t.camera,['chase','cockpit']),tier:pick(t.tier,tiers),height:int(t.height,16384),
    pass:pick(t.pass,['main opaque','main transparent','post','warm','offscreen','shadow far','shadow near','probe','pmrem','mirror rear','mirror doors','upload canvas','upload other']),passMs:real(t.passMs,1000),
    // The screen's own rate, the share of frames over 1.5 times the usual one in percent, Auto's size and rhythm (Tools/pace.js),
    // and the drive's longest pauses.
    hz:num(t.hz)?int(t.hz,480):undefined,uneven:some(t.uneven,100),scale:some(t.scale,1,2),every:some(t.every,8,0),
    pauses:Array.isArray(t.pauses)?t.pauses.slice(0,PERF.pauses).filter(p=>p&&num(p.ms)).map(checkPause):undefined,
    // One line for each 30 s driven, the last 40; `first` is the number of lines before them.
    lines:Array.isArray(t.lines)?t.lines.slice(-PERF.lines).filter(Array.isArray).map(l=>LINE.map(([max,digits],i)=>real(l[i],max,digits)??0)):undefined,
    first:some(t.first,1e5,0),
    // A summary the next visit sent: the page was killed on screen, or had no network. `late` is hours.
    end:['killed','unsent'].includes(t.end)?t.end:undefined,late:some(t.late,168,0),
    // The first start's wait in seconds, and why it ended.
    gate:some(t.gate,600),left:some(t.left,100,0),gateBy:t.gateBy==null?undefined:pick(t.gateBy,['ready','limit'],'')}));
  const row={timing,
    build:typeof body.build==='string'&&/^[\w.-]{1,64}$/.test(body.build)?body.build.slice(0,16):'',   // the build id's first 16 characters
    route:pick(body.route,PERF_ENUMS.route,'other'),
    country:typeof country==='string'&&/^[A-Z0-9]{2}$/.test(country)?country:'',
    device:pick(body.device,PERF_ENUMS.device,'desktop'),
    os:pick(body.os,PERF_ENUMS.os,'other'),
    browser:pick(body.browser,PERF_ENUMS.browser,'other'),
    browser_major:int(body.major,999),
    gpu:typeof body.gpu==='string'&&/^(Apple M[1-9]|Apple|Intel|Mali|GeForce|Radeon|PowerVR|Adreno|NVIDIA|software|RTX [2-5]0|GTX 1[06]|Adreno [5-9]00|RX [5-9]000)$/.test(body.gpu)?body.gpu:'unknown',
    cores:int(body.cores,256),
    memory,
    viewport_w:int(body.vw,16384),viewport_h:int(body.vh,16384),
    dpr:real(body.dpr,8,2),
    tier:pick(body.tier,tiers),
    tier_auto:flag(body.auto),
    resolution:pick(body.resolution,PERF_ENUMS.resolution),
    render_w:int(body.rw,16384),render_h:int(body.rh,16384),
    input:pick(body.input,PERF_ENUMS.input),
    title_ms:optInt(body.titleMs,600000),first_frame_ms:optInt(body.frameMs,600000),long_task_ms:optInt(body.longMs,600000),
    fps_median:real(body.fpsMedian,1000),fps_p5:real(body.fpsP5,1000),
    worst_ms:int(body.worstMs,600000),over_50ms:int(body.over50,1e7),over_250ms:int(body.over250,1e7),frames:int(body.frames,1e8),
    driven_s:real(body.drivenS,86400)??0,distance_m:int(body.distance,20000),finished:flag(body.finished)??0,
    res_changes:int(body.resChanges,1e5),tier_changes:int(body.tierChanges,1e5),context_lost:int(body.lost,1e5),errors:int(body.errors,1e7),
  };
  const errors=[];
  for(const e of Array.isArray(body.errs)?body.errs.slice(0,PERF.errorsPerPost):[]){
    if(!e||typeof e!=='object')continue;
    const message=pick(e.message,['error','console.error','rejection']);
    if(!message)continue;
    errors.push({message,at:typeof e.at==='string'&&/^\d{1,7}:\d{1,7}$/.test(e.at)?e.at:'',count:Math.max(1,int(e.count,1000))});
  }
  return {value:{id:body.id,row,errors}};
}
export const PERF_COLUMNS=Object.keys(checkPerf({id:'0'.repeat(32)}).value.row);

// ---- Bounded cleanup on telemetry requests only ------------------------
export function perfDaily(db,day,now){
  const before=now-PERF.keepDays*DAY_MS;
  return [
    db.prepare('DELETE FROM perf_limits WHERE rowid IN (SELECT rowid FROM perf_limits WHERE day<? LIMIT 32)').bind(day),
    db.prepare('DELETE FROM perf_budget WHERE day<?').bind(day),
    db.prepare('DELETE FROM perf_sessions WHERE rowid IN (SELECT rowid FROM perf_sessions WHERE created<? LIMIT 16)').bind(before),
    db.prepare('DELETE FROM perf_errors WHERE id IN (SELECT id FROM perf_errors WHERE last_seen<? LIMIT 16)').bind(before),
    db.prepare('DELETE FROM perf_errors WHERE id IN (SELECT id FROM perf_errors ORDER BY last_seen DESC,id DESC LIMIT 64 OFFSET ?)').bind(PERF.maxErrors),
    db.prepare('INSERT INTO perf_meta(id,errors) VALUES(1,(SELECT COUNT(*) FROM perf_errors)) ON CONFLICT(id) DO UPDATE SET errors=excluded.errors'),
  ];
}

// ---- The handler ---------------------------------------------------------------
// `salt(known)` returns the day's salt, making it (and running the daily
// cleanup) if `known` is empty. `respond(data,status)` makes the JSON response.
export async function perfPost({request,url,db,now,day,salt,hash,respond}){
  const origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if(origin!==url.origin||(site&&site!=='same-origin'))return respond({error:'origin'},403);
  const length=Number(request.headers.get('content-length')??0);
  if(length>PERF.bodyBytes)return respond({error:'size'},413);
  const reader=request.body?.getReader(),buf=new Uint8Array(PERF.bodyBytes);
  let size=0;
  while(reader){
    const {done,value}=await reader.read();
    if(done)break;
    if(size+value.length>buf.length){reader.cancel().catch(()=>{});return respond({error:'size'},413);}
    buf.set(value,size);size+=value.length;
  }
  const raw=new TextDecoder().decode(buf.subarray(0,size));
  let body;try{body=JSON.parse(raw);}catch{return respond({error:'body'},400);}
  const checked=checkPerf(body,request.cf?.country);
  if(checked.error)return respond({error:checked.error},400);
  const {id,row,errors}=checked.value;

  const [budget,salted,session]=await db.batch([
    db.prepare('SELECT writes FROM perf_budget WHERE day=?').bind(day),
    db.prepare('SELECT salt FROM salts WHERE day=?').bind(day),
    db.prepare('SELECT posts FROM perf_sessions WHERE id=?').bind(id)]);
  const writes=budget.results[0]?.writes??0,known=session.results[0]?.posts??0,cost=(known?PERF.writeCost:PERF.firstCost)+PERF.errorCost*errors.length;
  // 429, not 503: the page takes a 5xx for a bad moment and tries again.
  if(writes+cost>PERF.dailyWrites)return respond({stop:'day'},429);
  if(known>=PERF.postsPerSession)return respond({stop:'session'},429);
  const client=await hash((await salt(salted.results[0]?.salt))+'|perf|'+sender(request.headers.get('cf-connecting-ip')));
  const seen=await db.prepare('SELECT count FROM perf_limits WHERE client=? AND day=?').bind(client,day).first();
  if(seen&&seen.count>=PERF.perDay)return respond({stop:'day'},429);

  const cols=PERF_COLUMNS;
  // Serialize admission and all writes in one D1 batch. A fresh receipt
  // identifies this admission even if simultaneous posts share a session id.
  const receipt=crypto.randomUUID(),accepted='EXISTS(SELECT 1 FROM perf_sessions WHERE id=? AND receipt=?)';
  const steps=[
    db.prepare(`INSERT INTO perf_sessions(id,day,created,updated,posts,receipt,${cols.join(',')})
      SELECT ?,?,?,?,1,?,${cols.map(()=>'?').join(',')}
      WHERE COALESCE((SELECT writes FROM perf_budget WHERE day=?),0)+?<=?
      AND COALESCE((SELECT count FROM perf_limits WHERE client=? AND day=?),0)<?
      ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,receipt=excluded.receipt,posts=posts+1,${cols.map(c=>c+'=excluded.'+c).join(',')}
      WHERE perf_sessions.posts<${PERF.postsPerSession}`).bind(id,day,now,now,receipt,...cols.map(c=>row[c]),day,cost,PERF.dailyWrites,client,day,PERF.perDay),
    db.prepare(`INSERT INTO perf_limits(client,day,count) SELECT ?,?,1 WHERE ${accepted} ON CONFLICT(client,day) DO UPDATE SET count=count+1`).bind(client,day,id,receipt),
    db.prepare(`INSERT INTO perf_budget(day,writes) SELECT ?,? WHERE ${accepted} ON CONFLICT(day) DO UPDATE SET writes=writes+excluded.writes`).bind(day,cost,id,receipt),
  ];
  const key='message=? AND at=? AND build=? AND device=?';
  for(const e of errors){
    const k=[e.message,e.at,row.build,row.device];
    steps.push(
      db.prepare(`UPDATE perf_errors SET count=count+?,last_seen=? WHERE ${key} AND ${accepted}`).bind(e.count,now,...k,id,receipt),
      db.prepare(`INSERT INTO perf_errors(message,at,build,device,count,first_seen,last_seen)
        SELECT ?,?,?,?,?,?,? WHERE ${accepted} AND COALESCE((SELECT errors FROM perf_meta WHERE id=1),0)<? AND NOT EXISTS(SELECT 1 FROM perf_errors WHERE ${key})`)
        .bind(...k,e.count,now,now,id,receipt,PERF.maxErrors,...k),
      // changes() is the row count of the INSERT just above: 1 for a new error, else 0.
      db.prepare('UPDATE perf_meta SET errors=errors+1 WHERE id=1 AND changes()=1'));
  }
  const [admission]=await db.batch(steps);
  if(!admission.meta.changes)return respond({stop:'session'},429);
  if(!budget.results.length||writes%256+cost>=256)await db.batch(perfDaily(db,day,now)).catch(()=>{});
  return respond({ok:true},200);
}
