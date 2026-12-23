// "Lower graphics?" without an answer (Tools/trial.js performanceFrame): ten seconds of slow frames pause a solo
// run and ask. On automatic the countdown lowers the settings; a level picked by hand or a fixed resolution stays.
//   node Tests/low-fps-offer.mjs [page]   (default dist/index.html; npm run build first)
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const url=pathToFileURL(path.resolve(process.argv[2]||'dist/index.html')).href+'#norender&debug';
const KEY='vouliagmeni.settings.v1';
const CASES=[
 {name:'both automatic',set:{},lowers:true},
 {name:'level by hand',set:{quality:'medium'},lowers:false},
 {name:'resolution fixed',set:{resolution:'720'},lowers:false},
 {name:'level by hand, button pressed',set:{quality:'medium'},press:true,lowers:true},
 {name:'resolution fixed, button pressed',set:{resolution:'720'},press:true,lowers:true},
 {name:'level in the address',set:{},hash:'&quality=low',lowers:false},
 {name:'both automatic, button pressed',set:{},press:true,lowers:true},
];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
 for(const {name,set,hash='',press,lowers} of CASES){
  const context=await browser.newContext({viewport:{width:960,height:540}}),page=await context.newPage(),errors=[];
  page.setDefaultTimeout(120000);page.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(([KEY,set])=>{
   localStorage.setItem(KEY,JSON.stringify({padReady:true,...set}));
   // The clock is stepped by hand, as in Tests/flow.mjs.
   let fn,now=1e6;
   window.requestAnimationFrame=f=>{fn=f;return 1;};
   window.ok=()=>Boolean(fn&&fn.name!=='tick'&&document.querySelector('#boot[aria-valuenow="100"]')&&document.querySelector('#trial-clock'));
   window.advance=(seconds,hz)=>{for(let i=0;i<seconds*hz;i++)fn(now+=1000/hz);};
  },[KEY,set]);
  await page.goto(url+hash);
  await page.waitForFunction(()=>window.ok(),null,{polling:100,timeout:300000});
  await page.evaluate(()=>advance(.2,30));
  const got=await page.evaluate(([KEY,press])=>{
   const now=()=>({tier:quality.tier,resolution:quality.resolution,stored:localStorage.getItem(KEY)}),samples=[];
   window.report=(kind,data)=>{if(kind==='tuning')samples.push(data.choice);};
   document.querySelector('#trial-start').click();advance(4,30);
   const before=now();
   advance(12,20);
   const asked=document.body.dataset.view,countdown=!!document.querySelector('#trial-erase .countdown'),focus=document.activeElement.id;
   advance(6,30);const waiting=document.body.dataset.view;
   if(press)document.querySelector('#trial-erase').click();else advance(5,30);
   return {before,after:now(),asked,countdown,focus,waiting,view:document.body.dataset.view,trial:document.body.dataset.trial,choice:samples.at(-1)};
  },[KEY,!!press]);
  assert.equal(got.asked,'confirm',name+': the question comes');assert.equal(got.waiting,'confirm',name+': it waits for an answer');
  assert.equal(got.countdown,!Object.keys(set).length&&!hash,name+': the countdown stands on the button only if it will apply');
  assert.equal(got.view,'paused',name+': back to the pause');assert.equal(got.trial,'paused');
  assert.equal(got.choice,press?'applied':lowers?'timer':'kept',name);
  if(lowers){
   assert.notDeepEqual([got.after.tier,got.after.resolution],[got.before.tier,got.before.resolution],name+': lowered');
   assert.notEqual(got.after.stored,got.before.stored,name+': saved');
  }else assert.deepEqual(got.after,got.before,name+': level, resolution and stored settings unchanged');
  assert.deepEqual(errors,[]);
  console.log('ok',name,JSON.stringify([got.before.tier,got.before.resolution]),'->',JSON.stringify([got.after.tier,got.after.resolution]),got.choice);
  await context.close();
 }
 console.log('PASS low fps offer');
}finally{await browser.close();}
