// The packaged pages (npm run build) behind the local Worker on 127.0.0.1:<port>, with a fresh
// local D1, for browser tests on Linux and on Windows. Returns {base, stop}; stop() is also run
// when the process exits.
import {spawn,execFileSync} from 'node:child_process';
import {existsSync,rmSync} from 'node:fs';
export async function startWorker(port=9658,{dir='.scratch/play-release',state=`.scratch/worker-${port}`}={}){
 const win=process.platform==='win32',base=`http://127.0.0.1:${port}`;
 if(!existsSync(dir+'/wrangler.json'))throw new Error('run npm run build first');
 rmSync(state,{recursive:true,force:true});
 const env={...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'};
 execFileSync('npx',['wrangler','d1','execute','DB','--local','--persist-to',state,'-c',dir+'/wrangler.json','--file','Tools/leaderboard/schema.sql'],{stdio:'ignore',env,shell:win});
 let server=spawn('npx',['wrangler','-c',dir+'/wrangler.json','dev','--port',String(port),'--ip','127.0.0.1','--persist-to',state,'--show-interactive-dev-session=false'],{env,stdio:'ignore',shell:win,detached:!win});
 const stop=()=>{if(!server)return;try{win?execFileSync('taskkill',['/pid',String(server.pid),'/T','/F'],{stdio:'ignore'}):process.kill(-server.pid);}catch{}server=null;};
 process.on('exit',stop);
 for(let i=0;;i++){try{if((await fetch(base+'/play')).ok)break;}catch{}if(i>120){stop();throw new Error('wrangler dev did not start');}await new Promise(r=>setTimeout(r,500));}
 return {base,stop};
}
