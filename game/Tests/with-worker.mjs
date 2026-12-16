// Start the packaged Worker (rooms and leaderboard) on a port, run one
// command against it, stop the Worker. For tests on a shared machine.
// Usage (repo root, after npm run build): node game/Tests/with-worker.mjs <port> <command...>
//   The command sees WORKER=http://127.0.0.1:<port>; "{url}" in it is replaced too.
import {spawn,execFileSync} from 'node:child_process';
const [port,...rest]=process.argv.slice(2);
if(!/^\d+$/.test(port??'')||!rest.length){console.error('usage: with-worker.mjs <port> <command...>');process.exit(2);}
if(port==='9647'){console.error('9647 is the owner\'s preview port');process.exit(2);}
const url='http://127.0.0.1:'+port,config='game/.scratch/play-release/wrangler.json';
const npx=process.platform==='win32'?'npx.cmd':'npx',shell=process.platform==='win32';
execFileSync(npx,['wrangler','d1','execute','DB','--local','--config',config,'--file','game/Tools/leaderboard/schema.sql'],{stdio:'inherit',shell});
const server=spawn(npx,['wrangler','dev','--local','--config',config,'--port',port,'--ip','127.0.0.1'],{stdio:['ignore','pipe','pipe'],shell,detached:process.platform!=='win32'});
server.stdout.on('data',()=>{});server.stderr.on('data',()=>{});
const stop=()=>{try{if(process.platform==='win32')execFileSync('taskkill',['/pid',String(server.pid),'/T','/F'],{stdio:'ignore'});else process.kill(-server.pid);}catch{}};
let code=1;
try{
 for(let i=0;;i++){try{const r=await fetch(url+'/play');if(r.ok)break;}catch{}if(i>300)throw new Error('worker did not start');await new Promise(r=>setTimeout(r,1000));}
 const command=rest.join(' ').replaceAll('{url}',url);
 code=await new Promise(resolve=>spawn(command,{stdio:'inherit',shell:true,env:{...process.env,WORKER:url}}).on('exit',c=>resolve(c??1)));
}catch(e){console.error(e.message);}
finally{stop();}
process.exit(code);
