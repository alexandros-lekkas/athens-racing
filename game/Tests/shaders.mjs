// Every light and weather, on High and Low, really drawn: fails when a shader does
// not compile or link, on any WebGL error, or when much of the world is not drawn.
// (The other page tests run with #norender and compile nothing; three only logs a
// broken shader and leaves its objects out of the picture.)
//   node Tests/shaders.mjs [page] [tiers]   (npm run build first; default dist/index.html high,low)
// With software drawing High takes about 2 minutes and Low 5 more; a broken shader shows on High alone.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const page=process.argv[2]??'dist/index.html',tiers=(process.argv[3]??'high,low').split(',');
const STATES=[['day','clear'],['golden','clear'],['dusk','clear'],['sunrise','clear'],['night','clear'],['day','rain'],['night','rain']];
const FRAMES=3,SHARE=.6;   // frames drawn per state; least share of the clear day's draws
const BAD=/shader error|webglprogram|webglshader|gl_invalid|invalid_operation|invalid operation|program not valid|failed to compile|not linked/i;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const began=Date.now(),since=()=>((Date.now()-began)/1000).toFixed(0)+' s',problems=[];
try{
 // One page: the later tiers are reached as from the menu's Graphics row, which rebuilds the materials.
 const tab=await browser.newPage({viewport:{width:320,height:180}});
 tab.setDefaultTimeout(600000);
 let tier=tiers[0],state='loading';
 const report=text=>problems.push(`${tier}, ${state}: ${text.slice(0,600)}`);
 tab.on('pageerror',e=>report(e.message));
 tab.on('console',m=>{const t=m.text();if(m.type()==='error'||BAD.test(t))report(t);});
 await tab.goto(pathToFileURL(path.resolve(page)).href+'#debug&quality='+tier);
 await tab.waitForFunction(()=>document.body.dataset.ready==='1'&&window.__debug?.game,null,{polling:250});
 for(tier of tiers){
  state='change of graphics';
  if(tier!==tiers[0]){
   await tab.evaluate(t=>quality.apply(t),tier);
   await tab.waitForFunction(()=>!quality.changing,null,{polling:250});
  }
  console.log(`${tier}: ready after ${since()}`);
  assert.equal(await tab.evaluate(()=>quality.tier),tier,'the page runs on another tier');
  if(tier===tiers[0])await tab.evaluate(()=>{
   // The largest single draw of a frame is the main view; the rest are shadows, mirrors and probes.
   const {renderer}=__debug,render=renderer.render,checked=new WeakSet();let most=0;
   renderer.render=function(...a){const r=render.apply(this,a);most=Math.max(most,renderer.info.render.calls);return r;};
   window.frames=n=>new Promise(done=>{most=0;const next=()=>n--?requestAnimationFrame(next):done(most);next();});
   window.broken=()=>{
    const gl=renderer.getContext(),out=[];
    for(const p of renderer.info.programs){
     if(checked.has(p))continue;checked.add(p);
     if(!gl.getProgramParameter(p.program,gl.LINK_STATUS))out.push(`${p.name||p.type} does not link: ${gl.getProgramInfoLog(p.program)} ${[p.vertexShader,p.fragmentShader].map(s=>gl.getShaderInfoLog(s)).join(' ')}`);
    }
    for(let e;(e=gl.getError());)out.push('WebGL error 0x'+e.toString(16));
    return out;
   };
  });
  let least=0;
  for(const [light,weather] of STATES){
   state=light+' '+weather;
   const r=await tab.evaluate(async([light,weather,n])=>{
    const {game,scene,renderer}=__debug;
    game.light(light);game.weather(weather);
    const draws=await frames(n);
    return {draws,light:scene.userData.daylight,programs:renderer.info.programs.length,broken:broken()};
   },[light,weather,FRAMES]);
   console.log(`${tier} ${state}: ${r.draws} draws, ${r.programs} programs, ${since()}`);
   if(r.light!==light)report('the light did not change: '+r.light);
   r.broken.forEach(report);
   if(!least)least=Math.round(r.draws*SHARE);
   else if(r.draws<least)report(`${r.draws} draws, at least ${least} expected`);
  }
 }
}finally{await browser.close();}
assert.deepEqual(problems,[]);
console.log(`PASS ${tiers.join(' and ')}: ${STATES.length} lights and weathers drawn without a shader or WebGL error, ${since()}`);
