// Runs the plausibility check flagged (Tools/leaderboard/ghost-store.js): the
// top list with each row's ghost verdict, and every suspect ghost of the
// period with its reasons. Nothing is changed or removed; a flagged run stays
// on the board until someone decides otherwise.
//
//   node Tools/leaderboard/ghost-report.mjs [--days 30] [--local <persist dir>]
//
// Remote by default (signed in with `npx wrangler login`, or ATHENS_D1_ID and
// Cloudflare credentials), like perf-report.mjs.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i<0?null:args[i+1];};
const days=Math.max(1,Math.min(30,Number(opt('--days')??30)||30)),local=opt('--local');
const database='vouliagmeni-leaderboard';
const env={...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'};
const id=process.env.ATHENS_D1_ID||(local?'00000000-0000-0000-0000-000000000000':
  JSON.parse(execFileSync('npx',['wrangler','d1','list','--json'],{encoding:'utf8',env})).find(d=>d.name===database)?.uuid);
if(!id)throw Error('Set ATHENS_D1_ID for the leaderboard database');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ghost-report-'));
const config=path.join(dir,'wrangler.json');
fs.writeFileSync(config,JSON.stringify({name:'ghost-report',compatibility_date:'2026-12-01',
  d1_databases:[{binding:'DB',database_name:database,database_id:id}]}));
function query(sql){
  const where=local?['--local','--persist-to',local]:['--remote'];
  const out=execFileSync('npx',['wrangler','d1','execute',database,...where,'-c',config,'--json','--command',sql],
    {encoding:'utf8',maxBuffer:64<<20,stdio:['ignore','pipe','inherit'],env});
  return JSON.parse(out).map(r=>r.results);
}
const since=Date.now()-days*24*3600e3;
let top,suspect,counts;
try{
  [top,suspect,counts]=query(`SELECT s.name,s.device,s.ms,s.ghost,g.verdict,g.reasons FROM scores s LEFT JOIN ghosts g ON g.id=s.ghost ORDER BY s.ms,s.id LIMIT 20;
    SELECT g.id,g.ms,g.reasons,g.created,(SELECT name FROM scores WHERE ghost=g.id) AS name FROM ghosts g WHERE g.verdict='suspect' AND g.created>=${since} ORDER BY g.created DESC LIMIT 100;
    SELECT verdict,COUNT(*) AS n FROM ghosts WHERE created>=${since} GROUP BY verdict`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

const time=ms=>Math.floor(ms/60000)+':'+(ms%60000/1000).toFixed(3).padStart(6,'0');
function table(title,head,rows){
  console.log('\n'+title);
  if(!rows.length){console.log('  (none)');return;}
  const all=[head,...rows.map(r=>r.map(c=>String(c??'-')))];
  const width=head.map((_,i)=>Math.max(...all.map(r=>r[i].length)));
  for(const [n,r] of all.entries()){
    console.log('  '+r.map((c,i)=>c.padEnd(width[i])).join('  '));
    if(!n)console.log('  '+width.map(w=>'-'.repeat(w)).join('  '));
  }
}
console.log(`Ghosts in the last ${days} days: `+(counts.map(c=>`${c.n} ${c.verdict}`).join(', ')||'none'));
table('Top 20',['#','Name','Device','Time','Ghost','Reasons'],
  top.map((r,i)=>[i+1,r.name,r.device,time(r.ms),r.ghost?r.verdict??'not uploaded':'none',r.reasons||'']));
table('Suspect ghosts',['Uploaded (UTC)','Time','Name on the board','Reasons','Link'],
  suspect.map(g=>[new Date(g.created).toISOString().slice(0,16).replace('T',' '),time(g.ms),g.name,g.reasons,'https://athensracing.com/play#ghost='+g.id]));
