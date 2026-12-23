// Reads the anonymous performance telemetry (Tools/leaderboard/perf.js) from D1
// and prints the latest sessions in plain words, worst first (perf-words.mjs).
// With --tables, tables instead: sessions, median fps and worst frame by device class, GPU,
// quality tier and build, the share of sessions under 30 fps, the slowest
// loads and the top errors.
//
//   node Tools/leaderboard/perf-report.mjs [--last 20] [--days 7] [--device phone] [--gpu name] [--tables] [--local <persist dir>]
//
// Remote by default (`wrangler d1 execute vouliagmeni-leaderboard --remote`,
// signed in with `npx wrangler login`). One run reads each session row of the
// period once (a few thousand D1 rows read a day of data; the free plan allows
// 5 million a day).
import {diagnose,validTiming} from './diagnose.mjs';
import {report} from './perf-words.mjs';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i<0?null:args[i+1];};
const days=Math.max(1,Math.min(30,Number(opt('--days')??7)||7)),local=opt('--local');
const database='vouliagmeni-leaderboard';
const env={...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'};
const id=process.env.ATHENS_D1_ID||(local?'00000000-0000-0000-0000-000000000000':
  JSON.parse(execFileSync('npx',['wrangler','d1','list','--json'],{encoding:'utf8',env})).find(d=>d.name===database)?.uuid);
if(!id)throw Error('Set ATHENS_D1_ID for the leaderboard database');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'perf-report-'));
const config=path.join(dir,'wrangler.json');
fs.writeFileSync(config,JSON.stringify({name:'perf-report',compatibility_date:'2026-12-01',
  d1_databases:[{binding:'DB',database_name:database,database_id:id}]}));
function query(sql){
  const where=local?['--local','--persist-to',local]:['--remote'];
  const out=execFileSync('npx',['wrangler','d1','execute',database,...where,'-c',config,'--json','--command',sql],
    {encoding:'utf8',maxBuffer:256<<20,stdio:['ignore','pipe','inherit'],env});
  return JSON.parse(out).map(r=>r.results);
}
const since=Date.now()-days*24*3600e3;
let sessions,errors;
try{
  [sessions,errors]=query(`SELECT id,created,updated,timing,device,os,browser,browser_major,gpu,tier,tier_auto,build,route,country,render_w,render_h,
      title_ms,first_frame_ms,long_task_ms,fps_median,fps_p5,worst_ms,over_50ms,over_250ms,frames,driven_s,distance_m,finished,
      res_changes,tier_changes,context_lost,errors FROM perf_sessions WHERE created>=${since};
    SELECT message,at,build,device,count,last_seen FROM perf_errors ORDER BY count DESC LIMIT 15`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

const median=list=>{const v=list.filter(x=>x!=null).sort((a,b)=>a-b);return v.length?v[(v.length-1)>>1]:null;};
const f1=x=>x==null?'-':(+x).toFixed(1),pc=(a,b)=>b?Math.round(100*a/b)+'%':'-',sec=ms=>ms==null?'-':(ms/1000).toFixed(1);
function table(title,head,rows){
  console.log('\n'+title);
  if(!rows.length){console.log('  (none)');return;}
  const all=[head,...rows.map(r=>r.map(c=>String(c??'-')))];
  const width=head.map((_,i)=>Math.min(60,Math.max(...all.map(r=>r[i].length))));
  for(const [n,r] of all.entries()){
    console.log('  '+r.map((c,i)=>(c.length>60?c.slice(0,59)+'…':c)[i?'padStart':'padEnd'](width[i])).join('  '));
    if(!n)console.log('  '+width.map(w=>'-'.repeat(w)).join('  '));
  }
}
const driving=s=>s.frames>0;
function groups(title,key,limit=12){
  const by=new Map();
  for(const s of sessions){const k=key(s)||'(unknown)';if(!by.has(k))by.set(k,[]);by.get(k).push(s);}
  const rows=[...by].sort((a,b)=>b[1].length-a[1].length).slice(0,limit).map(([k,list])=>{
    const d=list.filter(driving);
    return [k,list.length,d.length,f1(median(d.map(s=>s.fps_median))),f1(median(d.map(s=>s.fps_p5))),median(d.map(s=>s.worst_ms))??'-',
      pc(d.filter(s=>s.fps_median<30).length,d.length),sec(median(list.map(s=>s.title_ms))),pc(list.filter(s=>s.errors>0).length,list.length)];
  });
  table(title,['','sessions','drove','fps med','fps p5','worst ms','<30 fps','title s','errors'],rows);
}

for(const s of sessions){
  s.sample=validTiming(JSON.parse(s.timing||'null'));
  s.limit=diagnose(s.sample);
}
for(const s of sessions)s.timing=s.sample;
const gpu=opt('--gpu')?.toLowerCase(),limit=opt('--limit')?.toLowerCase();
const device=opt('--device')?.toLowerCase();
sessions=sessions.filter(s=>(!device||s.device===device)&&(!gpu||s.gpu.toLowerCase().includes(gpu))&&(!limit||s.limit.toLowerCase().includes(limit)));
const d=sessions.filter(driving);
if(!args.includes('--tables')){
  console.log((local?'Local':'Live')+` log, last ${days} day${days>1?'s':''}, ${sessions.length} sessions.\n\n`+(report(sessions,Math.max(1,Number(opt('--last'))||20))||'Nobody drove.'));
  process.exit(0);
}
console.log(`Performance telemetry, last ${days} day${days>1?'s':''} (${local?'local':'remote'} D1)`);
table('Overview',['sessions','drove','fps median','<30 fps','worst ms','finished','context lost','with errors','title s'],[[
  sessions.length,d.length,f1(median(d.map(s=>s.fps_median))),pc(d.filter(s=>s.fps_median<30).length,d.length),median(d.map(s=>s.worst_ms))??'-',
  pc(sessions.filter(s=>s.finished).length,sessions.length),sessions.filter(s=>s.context_lost>0).length,
  pc(sessions.filter(s=>s.errors>0).length,sessions.length),sec(median(sessions.map(s=>s.title_ms)))]]);
groups('By device class',s=>s.device);
groups('By GPU family',s=>s.gpu,30);
const bins=new Map();
for(const s of d){
  const t=s.sample;
  const key=[s.gpu,t?.camera||'?',t?.tier||s.tier,t?.height||'?',s.limit,t?.method||'legacy',t?.pass||'-',s.build].join(' / ');
  if(!bins.has(key))bins.set(key,[]);
  bins.get(key).push(t);
}
table('Matched driving samples, medians in milliseconds (timings overlap)',
 ['GPU','camera','tier','height','likely limit','timer','largest GPU pass','build','n','wall','callback','GPU','pass'],
 [...bins].sort((a,b)=>b[1].length-a[1].length).slice(0,50).map(([key,rows])=>[
  ...key.split(' / '),rows.length,...['wall','callback','gpu','passMs'].map(k=>f1(median(rows.map(t=>t?.[k]))))]));
groups('By quality tier',s=>s.tier+(s.tier_auto===0?' (chosen)':''));
groups('By build',s=>s.build,8);
groups('By OS and browser',s=>`${s.os} ${s.browser} ${s.browser_major||''}`.trim());
table('Slowest loads',['title s','frame s','long tasks s','device','os','browser','gpu','build'],
  sessions.filter(s=>s.title_ms!=null||s.first_frame_ms!=null).sort((a,b)=>(b.title_ms??b.first_frame_ms)-(a.title_ms??a.first_frame_ms)).slice(0,10)
    .map(s=>[sec(s.title_ms),sec(s.first_frame_ms),sec(s.long_task_ms),s.device,s.os,s.browser+' '+s.browser_major,s.gpu,s.build]));
table('Never reached the title',['sessions','share'],[[sessions.filter(s=>s.title_ms==null).length,pc(sessions.filter(s=>s.title_ms==null).length,sessions.length)]]);
if(!gpu&&!limit)table('Top errors (all devices, kept 30 days)',['count','message','at','build','device'],errors.map(e=>[e.count,e.message,e.at,e.build,e.device]));

const changes=new Map();
for(const session of sessions){
  const t=session.sample?.tuning;
  if(!t)continue;
  const key=[session.gpu,t.from,t.height,t.to,t.target,t.choice,session.build].join(' / ');
  if(!changes.has(key))changes.set(key,[]);
  changes.get(key).push(t);
}
table('Low FPS offers and paired driving windows',
 ['GPU','from','height','to','target','decision','build','offers','pairs','before','after','FPS change'],
 [...changes].sort((a,b)=>b[1].length-a[1].length).slice(0,50).map(([key,rows])=>{
   const paired=rows.filter(t=>t.after!=null);
   return [...key.split(' / '),rows.length,paired.length,median(paired.map(t=>t.before)),
     median(paired.map(t=>t.after)),median(paired.map(t=>t.after-t.before))];
 }));
