// Captures for the results climb (.scratch/lanes/interface/climbs/results.md): the results screen
// (time, verdict, medal, actions, the name field and Post, the posted list, Details), Runs and its
// race-this-ghost rows, the Leaderboard screen and its categories, Credits and Controls.
//   node Tests/shots-results.mjs [round] [page]   (default page: dist/index.html; npm run build first)
//   --phone-runs rechecks just the touch history layout offline, without the HTTP fixture.
// Writes .scratch/interface-shots/results-<round>/ (JPEGs and metrics.json: Tests/ui-metrics.mjs per
// state) and prints a MEASURE and a METRICS line per state.
// The page is served over local HTTP so the real leaderboard client runs: /play/api/scores is
// answered here (sample rows, some with an uploaded ghost; an empty board; a slow one; a busy one).
// Medium preset, the scene drawn at 8 fps. The real GPU on Georgie's PC (--use-angle=gl).
import {chromium} from 'playwright';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {measure as metrics} from './ui-metrics.mjs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const round=process.argv[2]||'r0',file=process.argv.slice(3).find(arg=>arg!=='--phone-runs')||'dist/index.html';
const out=path.join('.scratch/interface-shots','results-'+round);
mkdirSync(out,{recursive:true});
const phoneRuns=process.argv.includes('--phone-runs');
const html=readFileSync(file);
const server=http.createServer((q,r)=>{
 if(q.url.startsWith('/play/api/')){r.writeHead(404,{'content-type':'application/json'});r.end('{}');return;}
 r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});r.end(html);});
if(!phoneRuns)await new Promise(r=>server.listen(0,'127.0.0.1',r));
const entry=phoneRuns?pathToFileURL(path.resolve(file)).href:'http://127.0.0.1:'+server.address().port+'/index.html';
const win=process.platform==='win32';
const browser=await chromium.launch({args:win?['--ignore-gpu-blocklist','--use-angle=gl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const KEY='vouliagmeni.settings.v1';
const errors=[],files=[],counts={};

// ---- The stub board ----
const NAMES=['Nikos','Eleni','M. Papadakis','Kostas','Danae','Yiannis','Sofia','Alex K.','Stavros','Ioanna','Petros','Maria','Christos','Katerina','Thanos','Vaso','Giorgos','Anna','Leonidas','Irini'];
const DEV=['keyboard','pad','keyboard','touch','pad','keyboard','pad','keyboard'];
const ghostId=i=>('G'+i).padEnd(22,'x');
function rows(n,{category=null}={}){
 const base=category?category==='drift-lomvarda'?null:79e3:321084;
 return NAMES.slice(0,n).map((name,i)=>{
  const v=base==null?Math.round(18400-i*640):base+i*800; // 5:31.400 ranks 14th
  return {name,device:DEV[i%DEV.length],...category?{value:v}:{ms:v},...!category&&i%3!==2?{ghost:ghostId(i)}:{}};
 });
}
async function api(context,cfg){
 await context.route('**/play/api/scores**',async route=>{
  const req=route.request(),url=new URL(req.url()),category=url.searchParams.get('category');
  if(cfg.delay)await new Promise(r=>setTimeout(r,cfg.delay));
  if(!context.pages().length)return;
  if(req.method()==='POST'){
   const body=JSON.parse(req.postData()||'{}');
   const top=rows(20,{category});
   top[13]={...top[13],name:body.name,device:body.device,ms:body.ms};
   cfg.posted=top;
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({top,open:true,rank:14,ms:body.ms,value:body.value,improved:true})});
  }
  const n=category?cfg.catRows??12:cfg.rows??20;
  route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({top:category||!cfg.posted?rows(n,{category}):cfg.posted,open:cfg.open!==false})});
 });
}

// Earlier runs on the full course (Runs has rows; the new time lands behind the best).
const HISTORY_ID='10307';
function seedHistory(){
 const now=Date.UTC(2026,11,16,15,0,0);
 const h=[[333.912,[81.9,84.1,72.4,95.5],2,'day'],[328.455,[81.2,83.5,71.9,91.9],0,'day'],[341.02,[83.1,86.0,73.2,98.7],5,'golden'],
  [326.118,[80.8,83.0,71.4,90.9],1,'golden'],[324.31,[80.4,82.9,71.2,89.8],0,'night'],[337.6,[82.0,85.2,73.0,97.4],9,'night']];
 return {history:JSON.stringify(h.map(([time,splits,impacts,light],i)=>({date:now-(6-i)*3600e3,time,sectors:[splits[0]+splits[1]*.3,splits[1]*.7+splits[2]*.9,0].map((x,j,a)=>j<2?x:time-a[0]-a[1]),splits,impacts,hits:impacts,contacts:0,light,weather:'clear',condition:'dry',valid:i!==5}))),
  best:JSON.stringify([105.0,209.4,324.31])};
}

async function open({w,h,light='day',touch=false,board={},seed=false}){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,serviceWorkers:'block',
  ...(touch?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(([KEY,s])=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)||'{}'),...s}));}catch{}},[KEY,{light,quality:'medium',weather:'clear',padReady:true}]);
 if(seed){const s=seedHistory();await context.addInitScript(([id,s])=>{if(!localStorage.getItem('seeded')){localStorage.setItem('vouliagmeni.history.v1.'+id,s.history);localStorage.setItem('vouliagmeni.lomvarda.v1.'+id,s.best);localStorage.setItem('seeded','1');}},[HISTORY_ID,s]);}
 if(!phoneRuns)await api(context,board);
 const page=await context.newPage();
 page.setDefaultTimeout(180000);
 page.on('pageerror',e=>{errors.push(e.message);console.log('page error:',e.message);});
 // /play is the public entry and auto-starts the race. Serve the menu at a neutral path.
 await page.goto(entry+'#debug&quality=medium',{timeout:90000});
 const trace=()=>page.evaluate(()=>({...document.body.dataset})).then(d=>console.log('boot',JSON.stringify(d))).catch(()=>{});
 const timer=setInterval(trace,30000);
 try{await page.waitForFunction(()=>document.body.dataset.ready==='1',null,{timeout:90000});}
 finally{clearInterval(timer);await trace();}
 await page.waitForFunction(()=>document.body.dataset.view==='menu',null,{timeout:5000});
 // Leave boot unthrottled. Draw the 3D scene at 8 fps while the CSS runs at full rate.
 await page.evaluate(()=>{const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>setTimeout(()=>raf(f),125);});
 await page.waitForTimeout(2000);
 await page.mouse.move(2,2);
 return {context,page};
}
const shot=async(page,name,wait=600)=>{await page.waitForTimeout(wait);const f=path.join(out,name+'.jpg');await page.screenshot({path:f,quality:84,timeout:180000});files.push(f);console.log('shot',name);await measure(page,name);};
const centre=(page,sel)=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},sel);
const click=async(page,sel)=>{const ok=await page.evaluate(sel=>{const e=document.querySelector(sel);if(!e||e.hidden||!e.getClientRects().length)return false;e.click();return true;},sel);await page.waitForTimeout(600);return ok;};
const hover=async(page,sel)=>{const p=await centre(page,sel);if(p){await page.mouse.move(p.x,p.y,{steps:8});await page.waitForTimeout(500);}return !!p;};
const press=async(page,key,n=1)=>{for(let i=0;i<n;i++){await page.keyboard.press(key);await page.waitForTimeout(260);}};
// One D-pad press (12 up, 13 down, 14 left, 15 right) through pollPad, as an Xbox controller.
async function pad(page,button=15){
 const from=await page.evaluate(b=>{
  const buttons=Array.from({length:17},(_,i)=>({pressed:i===b,value:Number(i===b)}));
  navigator.getGamepads=()=>[{id:'Xbox Wireless Controller',mapping:'standard',connected:true,index:0,axes:[0,0,0,0],buttons}];
  return document.activeElement?.id||document.activeElement?.dataset?.ghost||'';
 },button);
 await page.waitForFunction(id=>(document.activeElement?.id||document.activeElement?.dataset?.ghost||'')!==id,from,{polling:30,timeout:3000}).catch(()=>{});
 await page.evaluate(()=>delete navigator.getGamepads);
}
async function glide(page,name,key){
 const c=await page.context().newCDPSession(page);
 await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:.1});
 await page.keyboard.press(key);
 for(let i=0;i<8;i++){const f=path.join(out,`${name}-glide-${i}.jpg`);await page.screenshot({path:f,quality:80});files.push(f);await measure(page,path.basename(f,'.jpg'));}
 await c.send('Animation.setPlaybackRate',{playbackRate:1});await page.waitForTimeout(600);await c.detach();
 console.log('frames',name);
}
async function held(page,sel,name,touch){
 const p=await centre(page,sel);if(!p)return;
 if(touch){const c=await page.context().newCDPSession(page);
  await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.waitForTimeout(350);
  await shot(page,name,100);await c.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await page.waitForTimeout(300);return;}
 await page.mouse.move(p.x,p.y,{steps:6});await page.waitForTimeout(400);await page.mouse.down();await page.waitForTimeout(250);
 await shot(page,name,100);await page.mouse.move(2,2,{steps:4});await page.mouse.up();await page.waitForTimeout(300);
}
// What the judges see, in numbers: the focused element, every red fill, overflow, key rects and type.
async function measure(page,tag){
 const r=await page.evaluate(()=>{
  const screen=document.querySelector('#trial>.screen:not([hidden])');
  if(!screen)return null;
  const R=e=>{const {x,y,width,height}=e.getBoundingClientRect();return [x,y,width,height].map(Math.round);};
  const vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
  const a=document.activeElement;
  const lit=[...screen.querySelectorAll('*')].filter(e=>vis(e)&&/rgb\(2[0-3]\d, (2\d|3\d|4\d), (1\d|2\d|3\d)\)/.test(getComputedStyle(e).backgroundImage+getComputedStyle(e).backgroundColor)).map(e=>e.id||e.className||e.tagName);
  const over=[...screen.querySelectorAll('.item,.lab,span,em,b,dd,dt')].filter(e=>vis(e)&&(e.scrollWidth>e.clientWidth+1)&&getComputedStyle(e).overflow!=='visible').map(e=>e.id||e.className||e.tagName);
  const off=[...screen.querySelectorAll('.item,li,h2,#trial-time')].filter(e=>vis(e)).filter(e=>{const b=e.getBoundingClientRect();return b.right>innerWidth+1||b.bottom>innerHeight+1||b.left<-1;}).map(e=>e.id||e.className||e.tagName);
  const pick=sel=>{const e=screen.querySelector(sel);return e&&vis(e)?[R(e),getComputedStyle(e).fontSize]:null;};
  const boxes=[...screen.querySelectorAll('.bar,.end-acts,#trial-board,#trial-post,#trial-share,#trial-table,.end-facts')].filter(vis);
  const collisions=[];
  for(const [i,e] of boxes.entries())for(const f of boxes.slice(0,i)){
   const a=e.getBoundingClientRect(),b=f.getBoundingClientRect();
   if(a.width&&a.height&&b.width&&b.height&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)collisions.push([e.id||e.className,f.id||f.className]);
  }
  const ghost=pick('.board .race');
  return {screen:screen.id,collisions,ghost,heading:screen.querySelector('h2')?.textContent,status:screen.querySelector('.board .status')?.textContent,expanded:screen.classList.contains('expanded'),focus:a&&a!==document.body?(a.id||a.dataset.ghost||a.dataset.date||a.tagName):null,lit,over,off,
   h2:pick('h2'),time:pick('#trial-time'),verdict:pick('#trial-verdict'),actions:pick('.end-acts'),post:pick('#trial-post'),board:pick('.board:not([hidden])'),history:pick('#trial-history'),
   prompts:(e=>e&&vis(e)&&!e.hidden?[R(e),e.textContent.trim().replace(/\s+/g,' ')]:null)(document.getElementById('trial-prompts'))};
 });
 console.log('MEASURE',tag,JSON.stringify(r));
 if(!r||r.collisions.length)errors.push(tag+' overlapping or missing screen');
 if(tag.includes('phone')&&r?.ghost&&r.ghost[0].slice(2).some(n=>n<44))errors.push(tag+' small ghost target');
 // Cleanliness counts (Tests/ui-metrics.mjs) for the visible screen.
 if(r?.screen){const m=await metrics(page,'#'+r.screen);counts[tag]=m;console.log('METRICS',tag,JSON.stringify(m));}
}

// Start, then carry the car over the three splits to the line (as Tests/leaderboard.mjs does).
async function finish(page){
 await click(page,'#trial-start');
 await page.waitForFunction(()=>document.body.dataset.trial==='running',null,{timeout:400000});
 await page.waitForTimeout(1200);
 for(const [f,c] of [[1/3+.0005,110.2],[2/3+.0005,220.4],[1.0003,331.4]]){
  await page.evaluate(([f,c])=>{const d=__debug.drive,span=course.finish-course.start;d.s=course.start+span*f;d.clock=c;d.relativeYaw=0;},[f,c]);await page.waitForTimeout(900);}
 await page.waitForFunction(()=>document.body.dataset.trial==='finished',null,{timeout:60000});
 await page.waitForTimeout(2000);
}
const toTitle=async page=>{await click(page,'#trial-menu-button');await page.waitForFunction(()=>document.body.dataset.view==='menu',null,{timeout:60000}).catch(()=>{});await page.waitForTimeout(800);};
const unhideBoard=page=>page.evaluate(()=>{const b=document.getElementById('trial-board-open');if(b)b.hidden=false;});

async function results(page,tag,{full=false,touch=false,post=true}={}){
 await finish(page);
 await shot(page,tag+'-results');
 if(full){
  await hover(page,'#trial-photo');await shot(page,tag+'-results-hover');await page.mouse.move(2,2);
  await page.evaluate(()=>document.getElementById('trial-retry')?.focus());
  await pad(page,15);await shot(page,tag+'-results-pad');
  await held(page,'#trial-menu-button',tag+'-results-pressed');
  await page.evaluate(()=>document.getElementById('trial-retry')?.focus());
  await glide(page,tag+'-results','ArrowRight');
 }
 if(touch&&post)await held(page,'#trial-photo',tag+'-results-touch',true);
 if(post&&await page.evaluate(()=>!document.getElementById('trial-post').hidden)){
  await page.focus('#trial-name');await shot(page,tag+'-results-name');
  if(full){await page.fill('#trial-name','');await click(page,'#trial-send');await shot(page,tag+'-results-name-bad');}
  await page.fill('#trial-name','Alex');
  await click(page,'#trial-send');
  await page.waitForFunction(()=>!document.getElementById('trial-board').hidden,null,{timeout:10000}).catch(()=>{});
  await page.evaluate(()=>document.getElementById('trial-retry')?.focus());
  await shot(page,tag+'-results-board');
  if(full){await page.evaluate(()=>document.querySelector('#trial-board .race')?.focus());await shot(page,tag+'-results-board-race');}
 }else if(post)console.log(tag,'no post field');
 if(await click(page,'#trial-details')){
  await shot(page,tag+'-results-details');
  if(touch)await click(page,'#trial-details');else await press(page,'Escape');
  if(!await page.evaluate(()=>document.activeElement.id==='trial-details'&&!document.querySelector('#trial-results.expanded')))errors.push(tag+' Details did not return focus');
 }
}
async function leaderboard(page,tag,{full=false,touch=false,name='leaderboard'}={}){
 await unhideBoard(page);
 if(!await click(page,'#trial-board-open'))return;
 await page.waitForTimeout(900);
 await shot(page,tag+'-'+name);
 if(full){
  await press(page,'ArrowUp');await shot(page,tag+'-'+name+'-race');
  await hover(page,'#trial-board-list li:nth-child(4) .race');await shot(page,tag+'-'+name+'-hover');await page.mouse.move(2,2);
  await pad(page,13);await shot(page,tag+'-'+name+'-pad');
  await glide(page,tag+'-'+name,'ArrowDown');
 }
 if(touch)await held(page,'#trial-board-list li:nth-child(2) .race',tag+'-'+name+'-touch',true);
 if(touch)await click(page,'#trial-board-back');else await press(page,'Escape');
 await page.waitForTimeout(500);
}
async function runs(page,tag,{full=false,touch=false}={}){
 if(!await click(page,'#trial-runs-open')){errors.push(tag+' missing Runs entry');return;}
 if(touch&&!await page.evaluate(()=>{
  const list=document.querySelector('#trial-history'),head=list.querySelector('.head'),actions=document.querySelector('#trial-runs .acts');
  return head&&getComputedStyle(head).backgroundColor==='rgba(0, 0, 0, 0)'&&list.getBoundingClientRect().bottom<=actions.getBoundingClientRect().top;
 }))errors.push(tag+' Runs header or action overlap');
 await shot(page,tag+'-runs');
 if(full){
  const ghost=await page.evaluate(()=>{const b=document.querySelector('#trial-history .item');b?.focus();return !!b;});
  if(ghost)await shot(page,tag+'-runs-ghost');
  await glide(page,tag+'-runs','ArrowDown');
 }
 if(touch)await click(page,'#trial-runs-back');else await press(page,'Escape');
 await page.waitForTimeout(500);
}
async function lists(page,tag,{touch=false,controls=true}={}){
 if(await click(page,'#trial-credits-open')){await shot(page,tag+'-credits');if(touch)await click(page,'#trial-credits-back');else await press(page,'Escape');}
 // Exercise trial's built-in key reference when the separate remapping overlay is absent.
 if(controls&&!touch&&await click(page,'#trial-open')){
  await page.evaluate(()=>{__debug.game.openControls=undefined;});
  if(await click(page,'#trial-controls')){
   await shot(page,tag+'-controls');
   await page.focus('#trial-device');await press(page,'ArrowRight');await shot(page,tag+'-controls-pad');
   await press(page,'Escape');
  }
  await press(page,'Escape');
  await page.waitForTimeout(400);
 }
}
async function category(page,tag,id,name){
 const ok=await page.evaluate(id=>{return __debug.game.useRun(id);},id).catch(()=>false);
 if(!ok){console.log('no game.useRun for',id);return;}
 await page.waitForTimeout(800);
 await leaderboard(page,tag,{name});
}

async function session(o,fn){
 const {context,page}=await open(o);
 try{await fn(page);}catch(e){errors.push(e.message);console.log(o.tag,'failed:',e.message);}
 await context.close();
}

async function captureAll(){
 // 1366 day: everything, a new best (no earlier runs), with every input and the slow-motion focus.
 await session({w:1366,h:768,tag:'1366 day'},async page=>{
  const t='1366x768-day';
  // The menu hides Runs before the first lap. Exercise the empty view explicitly.
  await page.evaluate(()=>document.getElementById('trial-runs-open').hidden=false);
  await runs(page,t);
  await results(page,t,{full:true});
  await toTitle(page);
  await runs(page,t+'-after',{full:true});
  await leaderboard(page,t,{full:true});
  await category(page,t,'stage-varkiza','leaderboard-stage');
  await category(page,t,'daily','leaderboard-daily');
  await lists(page,t);
 });
 // 1366 night: a run behind the best, the board busy (Post reads Busy); an empty board; Runs with history.
 await session({w:1366,h:768,light:'night',seed:true,board:{open:false,rows:0},tag:'1366 night'},async page=>{
  const t='1366x768-night';
  await leaderboard(page,t,{name:'leaderboard-empty'});
  await results(page,t,{post:false});
  await toTitle(page);
  await runs(page,t);
 });
 // 1366 day, a slow board: what shows while it loads.
 await session({w:1366,h:768,board:{delay:6000},tag:'1366 slow'},async page=>{
  await unhideBoard(page);
  await click(page,'#trial-board-open');
  await shot(page,'1366x768-day-leaderboard-loading',300);
 });
 await session({w:1920,h:1080,seed:true,tag:'1920 day'},async page=>{
  const t='1920x1080-day';
  await results(page,t);
  await toTitle(page);
  await runs(page,t,{full:true});
  await leaderboard(page,t);
  await lists(page,t);
 });
 await session({w:1920,h:1080,light:'night',seed:true,tag:'1920 night'},async page=>{
  const t='1920x1080-night';
  await results(page,t);
  await toTitle(page);
  await leaderboard(page,t);
  await runs(page,t);
 });
 await session({w:844,h:390,touch:true,tag:'phone day'},async page=>{
  const t='844x390-phone';
  await results(page,t,{touch:true});
  await toTitle(page);
  await leaderboard(page,t,{touch:true});
  await runs(page,t,{touch:true});
  await lists(page,t,{touch:true});
 });
 await session({w:844,h:390,touch:true,light:'night',seed:true,tag:'phone night'},async page=>{
  const t='844x390-phone-night';
  await results(page,t,{touch:true,post:false});
  await toTitle(page);
  await runs(page,t,{touch:true});
 });
}
try{
 if(phoneRuns){
  for(const light of ['day','night']){
   const tag='844x390-phone'+(light==='day'?'':'-night');
   await session({w:844,h:390,touch:true,light,seed:light==='night',tag},async page=>{
    await finish(page);await toTitle(page);await runs(page,tag,{touch:true});
   });
  }
 }else await captureAll();
}finally{
 // Review every frame without transferring full-resolution duplicates over the tunnel.
 const sheet=await browser.newPage({viewport:{width:1560,height:960}});
 for(let i=0;i<files.length;i+=9){
  const batch=files.slice(i,i+9);
  await sheet.setContent('<body style="margin:0;background:#151515;color:white;font:17px monospace;display:grid;grid-template-columns:repeat(3,520px)">'+batch.map(f=>'<div style="height:320px">'+path.basename(f,'.jpg')+'<img style="display:block;width:520px" src="data:image/jpeg;base64,'+readFileSync(f).toString('base64')+'"></div>').join(''));
  await sheet.screenshot({path:path.join(out,'sheet-'+i/9+'.jpg'),quality:93});
 }
 await browser.close();
 if(server.listening)server.close();
 writeFileSync(path.join(out,'metrics.json'),JSON.stringify(counts,null,1));
}
console.log('files',files.length);console.log(files.map(f=>path.basename(f)).join('\n'));
if(errors.length){console.log('capture errors:',errors);process.exitCode=1;}
