import {readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
let count=0;
for(const dir of ['tools','game/Tools','game/Tests']){
  for(const path of readdirSync(resolve(root,dir),{recursive:true})){
    if(!/\.m?js$/.test(path))continue;
    execFileSync(process.execPath,['--check',resolve(root,dir,path)],{stdio:'inherit'});
    count++;
  }
}
console.log('Syntax checked',count);
