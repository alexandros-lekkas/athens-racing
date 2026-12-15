import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'../game');
const {build}=createRequire(resolve(root,'package.json'))('esbuild');
const result=await build({
  absWorkingDir:root,entryPoints:['Tools/play.js','Tools/world-worker.js'],
  bundle:true,platform:'browser',format:'esm',write:false,metafile:true,outdir:'dist'
});
for(const path of Object.keys(result.metafile.inputs)){
  if(!/^(Tools|Content|node_modules)\//.test(path))throw new Error('Unexpected browser import '+path);
}
console.log('Browser modules checked',Object.keys(result.metafile.inputs).length);
