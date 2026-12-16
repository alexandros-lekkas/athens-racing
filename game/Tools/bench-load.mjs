// Outside the timed interval. In particular never sample nvidia-smi on a frame.
import {cpus} from 'node:os';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';

const times=()=>cpus().reduce(([idle,total],cpu)=>[idle+cpu.times.idle,total+Object.values(cpu.times).reduce((a,b)=>a+b)], [0,0]);
export async function hostLoad(){
 const [idle,total]=times();
 let gpu,chrome;
 if(process.platform==='win32'){
  const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',windowsHide:true}).trim();
  gpu=run('nvidia-smi',['--query-gpu=temperature.gpu,utilization.gpu,memory.used','--format=csv,noheader,nounits']).split(',').map(Number);
  const processes=run('tasklist',['/FI','IMAGENAME eq chrome-headless-shell.exe','/FO','CSV','/NH']);
  chrome=(processes.match(/chrome-headless-shell.exe/gi)??[]).length;
 }
 await wait(200);
 const [i,t]=times();
 return {cpu:Math.round(100*(1-(i-idle)/(t-total))),gpu,chrome};
}
