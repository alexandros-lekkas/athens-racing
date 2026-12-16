// Ghosts for athensracing.com/play: the tapes behind "race this ghost" links
// and the leaderboard's ghosts, served by the same Worker as the scores
// (Tools/leaderboard/worker.js routes /play/api/ghosts here).
//
//   POST /play/api/ghosts?id=<22-char id>   the raw tape (Tools/replay-tape.js)
//   GET  /play/api/ghosts/<id>              the tape back, immutable
//
// The device makes the id (Tools/ghost-link.js) so its score can name the
// ghost before the upload lands: a score never waits for its ghost, and the
// top list shows a ghost once a matching one exists (worker.js TOP).
//
// Every upload is decoded and checked (plausible, below). The check flags,
// it never refuses: a 'suspect' ghost is still served to anyone holding its
// link (its driver shared it), but the leaderboard never offers it.
//
// Stored per ghost: the id, the tape, its size, the official time, the
// course id, the verdict and its reason codes, and the dates. No address,
// no user agent, no name. Limits, on top of the Workers Free plan's caps and
// beside the scores' (20,000) and telemetry's (40,000) budgets:
//  - tapes over 96 KB are refused (a real six-minute run is about 20 KB);
//  - per client (a daily-salted address hash, `ghost_limits` only): 6
//    uploads a minute, 30 a day;
//  - a daily budget of 9,000 estimated rows written (6 per upload: 1,500
//    uploads); past it uploads are refused until 00:00 UTC;
//  - ghosts expire 30 days after upload, and at most 3,000 are kept (the
//    oldest go first). Pruned at the day's first upload and every 50th;
//    3,000 tapes of 96 KB are 288 MB, inside D1 Free's 500 MB database.
//  - A ghost the top list shows (a top-20 score names it, with the same time,
//    and it passed the check) never expires and is never pruned while it is
//    shown; once off the board it goes at its own date (at once if that has
//    passed). So the board's links never break, and nothing is kept past 30
//    days unless it is on the board.
import {decodeTape,CH,CUT} from '../replay-tape.js';
import {GHOST_ID} from '../ghost-link.js';
export {GHOST_ID};

const DAY_MS=24*3600e3;
export const GHOST={
  maxBytes:96*1024,perMinute:6,perDay:30,
  dailyWrites:9000,writeCost:6,
  keepDays:30,maxRows:3000,pruneEvery:50,pruneBatch:500,top:20,
  cacheSeconds:86400,
};
// The course the game ships (Content/Course.json start and finish, metres):
// 10,307 m. Tests/ghost-store.mjs checks these against the file.
export const COURSE={start:241,finish:10548};

// ---- The plausibility check --------------------------------------------------
// Thresholds, each chosen so the game's own runs never trip it:
export const CHECK={
  // The car is held on the line until GO and the tape starts at the first
  // timed frame, so the first sample sits within a car length of the start.
  startM:5,
  // The tape's own start and finish (theatre.js writes course.start and
  // course.finish) must be the course's.
  courseM:1,
  // The last 20 Hz sample can fall up to 50 ms, plus the crossing frame, short
  // of the line (and the finish clears outstanding charges, which can leave
  // the crossing frame without a sample): 2 m plus 0.15 s of travel.
  finishM:2,finishLagS:.15,
  // The Z4 is limited to 250 km/h (69.4 m/s, z4.js topSpeed; rear-drive.js
  // clamps it there).
  topSpeed:80,
  // browser-drive.js advances the station by the car's velocity along the
  // road divided by (1 - curvature x offset), floored at 0.5: at most twice the
  // car's speed. One sample may gain no more than that, plus 1 m. A recover
  // or tow (CUT) only ever moves the car back; 5 m more covers the car's own
  // motion in the frame of the jump.
  // A hitch the recorder marks CUT (one drawn frame moving the car more than
  // max(8, 0.5|v|+4) m, replay-tape.js) puts the whole frame's travel on one
  // sample and repeats it on the samples the frame spanned: the step may cover
  // that many samples' worth of travel.
  stepFactor:2,stepSlack:1,cutSlack:5,
  // Where the car can be: off the road's centreline (verges, the coast, the
  // water) and above or below the road's height (a fall into the sea).
  offsetM:80,heightM:80,
  // Over the whole run the forward station gain (outside jumps) stays within
  // 1.2 x the distance the car's velocity covers, plus 100 m: cutting the
  // inside of bends gains a few per cent, never a fifth.
  rateFactor:1.2,rateSlack:100,
  // Reversing (backward station change within the per-sample bound; larger
  // backward steps are recovers, which the recorder can leave unmarked when
  // the jump falls between samples) in total. Driving backwards never helps a
  // time, so this is only a sanity bound for a lost driver.
  reverseM:2000,
  // Gain in |velocity| (speed and slide, so a spin that turns slide into
  // speed is no gain) averaged over 0.5 s: the Z4 reaches 29.6 m/s in 5 s
  // from rest (about 6 m/s², a little more in first gear and down the
  // steepest grade). Braking and impacts can be harsher, so only gains count.
  accel:14,accelS:.5,
  // The clock channel is the drive clock in ms: it never goes back (1 ms for
  // rounding) and runs at least as fast as physical time (penalties only add).
  clockSlackMs:2,
  // The official time adds the trial's hit and recovery fees (0.5 s a hit,
  // 10 s a recovery) and any unserved crash charge to the clock at the line,
  // so it can only be later than the clock: 100 ms for interpolation.
  timeSlackMs:100,
};

// tape: decodeTape's result. floorMs: the fastest time the board accepts;
// the run's physical time to the line (penalties excluded) must not beat it.
// Returns {verdict:'ok'|'suspect', reasons:[codes]}.
export function plausible(tape,{floorMs=0,course=COURSE,check=CHECK}={}){
  const R=check,reasons=new Set(),m=tape.meta??{},n=tape.n,dt=1/tape.rate;
  const S=tape.ch[CH.s],V=tape.ch[CH.speed],L=tape.ch[CH.lateral],C=tape.ch[CH.clock],F=tape.ch[CH.flags];
  const s=i=>S[i]/100,mag=i=>Math.hypot(V[i],L[i])/100;
  if(m.practice)reasons.add('practice');
  const start=course?.start??m.start,finish=course?.finish??m.finishAt;
  if(!(Math.abs(m.start-start)<=R.courseM&&Math.abs(m.finishAt-finish)<=R.courseM))reasons.add('course');
  if(!(Math.abs(s(0)-start)<=R.startM))reasons.add('start');
  const lastV=Math.abs(V[n-1])/100;
  if(!(s(n-1)>=finish-R.finishM-lastV*R.finishLagS))reasons.add('distance');

  // On or near the road: lateral offset and height relative to it.
  const O=tape.ch[CH.offset],Z=tape.ch[CH.z];
  for(let i=0;i<n;i++)if(Math.abs(O[i])/100>R.offsetM||Math.abs(Z[i])/1000>R.heightM){reasons.add('off-road');break;}
  // Per sample: speed, station steps, the clock.
  const jump=new Uint8Array(n);
  let forward=0,travelled=0,reverse=0,gate=-1;
  if(Math.abs(V[0])/100>R.topSpeed)reasons.add('speed');
  if(C[0]<-R.clockSlackMs)reasons.add('time');
  for(let i=1;i<n;i++){
    if(Math.abs(V[i])/100>R.topSpeed)reasons.add('speed');
    const cut=F[i]&CUT,step=s(i)-s(i-1);
    // On a forward jump, the samples after it that repeat its station are the
    // time the hitch took.
    let span=1;
    if(cut&&step>0)while(i+span<n&&Math.abs(S[i+span]-S[i+span-1])<=1&&span<200)span++;
    const bound=R.stepFactor*Math.max(mag(i),mag(i-1),cut?mag(Math.min(n-1,i+span)):0)*dt*span+R.stepSlack;
    if(step>bound+(cut?R.cutSlack:0))reasons.add('teleport');
    if(cut||step<-bound)jump[i]=1;
    else{
      if(step>0)forward+=step;else reverse-=step;
      travelled+=(mag(i)+mag(i-1))/2*dt;
    }
    // The tape's last sample is the line itself, taken up to one interval
    // before its place on the 20 Hz grid (replay-tape.js end()).
    if(C[i]<C[i-1]-R.clockSlackMs||C[i]<(i===n-1?i-1:i)*dt*1000-R.clockSlackMs)reasons.add('time');
    if(gate<0&&s(i-1)<finish&&s(i)>=finish)gate=i;
  }
  if(forward>R.rateFactor*travelled+R.rateSlack)reasons.add('speed');
  if(reverse>R.reverseM)reasons.add('reverse');

  // Acceleration over windows without a jump.
  const w=Math.max(1,Math.round(R.accelS/dt));
  for(let i=0,jumps=0;i+w<n;i++){
    if(i===0)for(let j=1;j<=w;j++)jumps+=jump[j];
    else jumps+=jump[i+w]-jump[i];
    if(!jumps&&(mag(i+w)-mag(i))/(w*dt)>R.accel){reasons.add('accel');break;}
  }

  // The clock and physical time at the line (the last sample if it stops short).
  let clockAt=C[n-1],physical=(n-1)*dt;
  if(gate>0){
    const u=(finish-s(gate-1))/Math.max(1e-6,s(gate)-s(gate-1));
    clockAt=C[gate-1]+(C[gate]-C[gate-1])*u;physical=(gate-1+u)*dt;
  }
  if(!Number.isSafeInteger(m.ms)||m.ms<clockAt-R.timeSlackMs)reasons.add('time');
  if(floorMs&&physical*1000<floorMs)reasons.add('pace');
  const list=[...reasons];
  return {verdict:list.length?'suspect':'ok',reasons:list};
}

// ---- Storage helpers ----------------------------------------------------------
// The ghosts the top list shows (a top-20 score names them, with the same
// time, and they passed the check): kept whatever their date.
const NAMED=`SELECT g.id FROM (SELECT ghost,ms FROM scores ORDER BY ms,id LIMIT ${GHOST.top}) s
  JOIN ghosts g ON g.id=s.ghost AND g.ms=s.ms AND g.verdict='ok'`;
export function ghostPrune(db,now){
  return [
    db.prepare(`DELETE FROM ghosts WHERE id IN (SELECT id FROM ghosts WHERE expires<=? AND id NOT IN (${NAMED}) LIMIT ?)`).bind(now,GHOST.pruneBatch),
    db.prepare(`DELETE FROM ghosts WHERE id IN (SELECT id FROM ghosts WHERE id NOT IN (${NAMED}) ORDER BY expires DESC,id DESC LIMIT ? OFFSET ?)`).bind(GHOST.pruneBatch,GHOST.maxRows),
  ];
}
// D1 returns a BLOB as an ArrayBuffer (or, in older runtimes, an array of bytes).
const asBytes=v=>v instanceof Uint8Array?v:v instanceof ArrayBuffer?new Uint8Array(v):ArrayBuffer.isView(v)?new Uint8Array(v.buffer,v.byteOffset,v.byteLength):Array.isArray(v)?Uint8Array.from(v):null;
const binary=(bytes,cache)=>new Response(bytes,{status:200,headers:{
  'content-type':'application/octet-stream','cache-control':cache,'x-content-type-options':'nosniff'}});

// ---- The handler -------------------------------------------------------------
// From worker.js: `salt(known)` returns the day's salt (making it if needed),
// `hash(text)` a truncated SHA-256, `respond(data,status)` a JSON response,
// `limits` the scores' LIMITS (floorMs, ceilingMs).
export async function ghostApi({request,url,env,ctx,db,now,day,salt,hash,respond,limits}){
  const cache=env.CACHE??globalThis.caches?.default??null;
  const later=p=>ctx?.waitUntil?ctx.waitUntil(p):p;
  const busy=status=>respond({busy:true},status);
  const tail=url.pathname.slice('/play/api/ghosts'.length);

  if(tail.startsWith('/')){
    if(request.method!=='GET'&&request.method!=='HEAD')return respond({error:'method'},405);
    const id=tail.slice(1);
    if(!GHOST_ID.test(id))return respond({error:'missing'},404);
    const key=new Request(url.origin+'/play/api/ghosts/'+id);
    const hit=await cache?.match(key);
    if(hit)return binary(hit.body,'public, max-age=31536000, immutable');
    const row=await db.prepare(`SELECT bytes FROM ghosts WHERE id=? AND (expires>? OR id IN (${NAMED}))`).bind(id,now).first();
    const bytes=row&&asBytes(row.bytes);
    if(!bytes)return respond({error:'missing'},404);
    if(cache)later(cache.put(key,binary(bytes,'public, max-age='+GHOST.cacheSeconds)));
    return binary(bytes,'public, max-age=31536000, immutable');
  }
  if(tail)return respond({error:'path'},404);
  if(request.method!=='POST')return respond({error:'method'},405);

  // Same origin only, like the scores.
  const origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if(origin!==url.origin||(site&&site!=='same-origin'))return respond({error:'origin'},403);
  const id=url.searchParams.get('id')??'';
  if(!GHOST_ID.test(id))return respond({error:'id'},400);
  if(Number(request.headers.get('content-length')??0)>GHOST.maxBytes)return respond({error:'size'},413);
  const reader=request.body?.getReader(),buf=new Uint8Array(GHOST.maxBytes);
  let size=0;
  while(reader){
    const {done,value}=await reader.read();
    if(done)break;
    if(size+value.length>buf.length){reader.cancel().catch(()=>{});return respond({error:'size'},413);}
    buf.set(value,size);size+=value.length;
  }
  const bytes=buf.slice(0,size);
  let tape;try{tape=await decodeTape(bytes);}catch{return respond({error:'tape'},400);}
  const ms=tape.meta.ms;
  if(!Number.isSafeInteger(ms)||ms<limits.floorMs||ms>limits.ceilingMs)return respond({error:'time'},400);
  const {verdict,reasons}=plausible(tape,{floorMs:limits.floorMs});
  const course=typeof tape.meta.course==='string'&&/^[\w.-]{0,32}$/.test(tape.meta.course)?tape.meta.course:'';

  const [budget,salted]=await db.batch([
    db.prepare('SELECT writes FROM ghost_budget WHERE day=?').bind(day),
    db.prepare('SELECT salt FROM salts WHERE day=?').bind(day)]);
  const writes=budget.results[0]?.writes??0;
  if(writes+GHOST.writeCost>GHOST.dailyWrites)return busy(503);
  const client=await hash((await salt(salted.results[0]?.salt))+'|ghost|'+(request.headers.get('cf-connecting-ip')??'unknown'));
  const minute=Math.floor(now/60000);
  const seen=await db.prepare('SELECT minute,minute_count,day_count FROM ghost_limits WHERE client=? AND day=?').bind(client,day).first();
  if(seen&&(seen.day_count>=GHOST.perDay||seen.minute===minute&&seen.minute_count>=GHOST.perMinute))return busy(429);

  const uploads=Math.floor(writes/GHOST.writeCost)+1;
  const steps=[
    // A duplicate id fails the batch (UNIQUE), so it counts against nothing.
    db.prepare('INSERT INTO ghosts(id,created,expires,ms,course,verdict,reasons,size,bytes) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(id,now,now+GHOST.keepDays*DAY_MS,ms,course,verdict,reasons.join(','),size,bytes.buffer),
    db.prepare(`INSERT INTO ghost_limits(client,day,minute,minute_count,day_count) VALUES(?,?,?,1,1)
      ON CONFLICT(client,day) DO UPDATE SET minute_count=CASE WHEN minute=excluded.minute THEN minute_count+1 ELSE 1 END,minute=excluded.minute,day_count=day_count+1`).bind(client,day,minute),
    db.prepare('INSERT INTO ghost_budget(day,writes) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET writes=writes+excluded.writes').bind(day,GHOST.writeCost),
  ];
  // The day's first upload clears other days' limits and budgets; it and
  // every 50th prune expired and surplus ghosts.
  if(!budget.results.length)steps.push(
    db.prepare('DELETE FROM ghost_limits WHERE day<>?').bind(day),
    db.prepare('DELETE FROM ghost_budget WHERE day<>?').bind(day));
  if(!budget.results.length||uploads%GHOST.pruneEvery===0)steps.push(...ghostPrune(db,now));
  steps.push(db.prepare(`SELECT 1 AS named FROM (${NAMED}) WHERE id=?`).bind(id));
  let results;
  try{results=await db.batch(steps);}
  catch(e){if(/UNIQUE|constraint/i.test(e?.message??''))return respond({error:'exists'},409);throw e;}
  // A top-20 score already names this ghost: refresh the cached top list.
  if(verdict==='ok'&&results.at(-1).results.length&&cache?.delete)later(cache.delete(new Request(url.origin+'/play/api/scores?top')));
  return respond({id,verdict},200);
}
