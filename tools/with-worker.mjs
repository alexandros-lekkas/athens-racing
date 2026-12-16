// Start the packaged local Worker on a port, run one command against it, then stop the Worker.
// Works under cmd.exe and bash, so a remote test job needs no shell job control.
//   node tools/with-worker.mjs 9652 node game/Tests/rooms-browser.mjs http://127.0.0.1:9652
// Run `npm run build` first. Exit code is the command's.
import {spawn,spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const [port,...command]=process.argv.slice(2);
if(!/^\d+$/.test(port||'')||!command.length){console.error('usage: node tools/with-worker.mjs <port> <command...>');process.exit(64);}
const root=resolve(import.meta.dirname,'..'),windows=process.platform==='win32';
const config='game/.scratch/play-release/wrangler.json';
const npx=(args,opts)=>spawn(windows?'npx.cmd':'npx',args,{cwd:root,shell:windows,...opts});
await new Promise(done=>npx(['wrangler','d1','execute','DB','--local','--config',config,'--file','game/Tools/leaderboard/schema.sql'],{stdio:'ignore'}).on('exit',done));
// Several lanes share the machine: the inspector gets a random port, and a start that
// fails (a port or database lock held for a moment) is retried twice.
let server=null,log='';
function stop(){
  if(!server||server.exitCode!==null)return;
  if(windows)spawnSync('taskkill',['/pid',String(server.pid),'/T','/F'],{stdio:'ignore'});
  else try{process.kill(-server.pid,'SIGTERM');}catch{}
}
process.on('exit',stop);
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stop();process.exit(130);});
async function start(){
  const inspector=String(20000+Math.floor(Math.random()*20000));
  server=npx(['wrangler','dev','--local','--config',config,'--port',port,'--inspector-port',inspector,'--show-interactive-dev-session=false'],{stdio:['ignore','pipe','pipe'],detached:!windows});
  log='';
  for(const s of [server.stdout,server.stderr])s.on('data',d=>{log=(log+d).slice(-4000);});
  const deadline=Date.now()+180000;
  for(;;){
    try{if((await fetch(`http://127.0.0.1:${port}/play`)).ok)return true;}catch{}
    if(Date.now()>deadline||server.exitCode!==null){stop();return false;}
    await new Promise(r=>setTimeout(r,500));
  }
}
let up=false;
for(let attempt=1;attempt<=3&&!up;attempt++){
  up=await start();
  if(!up){console.error(`[with-worker] attempt ${attempt} failed\n`+log);await new Promise(r=>setTimeout(r,3000));}
}
if(!up){console.error('Worker did not start');process.exit(1);}
console.log(`[with-worker] serving on ${port}`);
const child=spawn(command[0],command.slice(1),{cwd:process.cwd(),stdio:'inherit',shell:windows});
const code=await new Promise(done=>child.on('exit',c=>done(c??1)));
stop();
process.exit(code);
