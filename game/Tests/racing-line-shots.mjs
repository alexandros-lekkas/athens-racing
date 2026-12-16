// Stills and a video of the racing line in real runs (not part of npm test):
//   node Tests/racing-line-shots.mjs [day,night,video]
// Medium preset, 1280x720, the game running (never paused). Writes
// .scratch/racing-line/racing-line-1..6.jpg (day: straight chase, braking
// cockpit, bend chase; night: straight cockpit, braking chase, bend cockpit)
// and racing-line.webm (15 s of the game canvas in chase through a braking
// zone and the bend after it).
import {mkdirSync,writeFileSync} from 'node:fs';
import {launch,openGame,drive} from './racing-line-page.mjs';
const out='.scratch/racing-line';mkdirSync(out,{recursive:true});
const only=process.argv[2]?.split(',');
const browser=await launch();
const errors=[];
// The R41 approach: a straight into a tight bend (Tests/feel-shots.mjs autobrake).
const APPROACH=1150;
// In chase the car hides the road for ~12 m ahead, so there it drives 1.3 m
// right of the line (as a player is, more often than not) to show its start.
const BESIDE=1.3;
const line=page=>page.evaluate(()=>({...window.__debug.racingLineA,s:Math.round(__debug.drive.s),kmh:Math.round(__debug.drive.speed*3.6)}));
const until=(page,fn,arg,t=90000)=>page.waitForFunction(fn,arg,{timeout:t,polling:50});
async function shot(page,n,label){
  const info=await line(page);
  await page.screenshot({path:`${out}/racing-line-${n}.jpg`,quality:88});
  console.log('shot',n,label,JSON.stringify(info));
}
async function view(page,want){
  // The run starts in chase (#chase); C toggles to the cockpit once it is under way.
  if(want==='cockpit'){await page.keyboard.press('KeyC');await page.waitForTimeout(600);}
}
async function light(name,first,views){
  // Straight: out of the start along the first straight.
  {
    const {page,context}=await openGame(browser,{store:{'vouliagmeni.settings.v1':{line:'on',light:name}},hash:'&chase',errors});
    await drive(page,24,null,'line',views[0]==='chase'?BESIDE:0);
    await view(page,views[0]);
    await until(page,()=>__debug.drive.s-(__debug.drive.startS??0)>=330&&window.__debug.racingLineA.brakeFrom<0);
    await shot(page,first,name+' straight '+views[0]);
    await context.close();
  }
  // Braking zone, then the bend: the R41 approach at 30 m/s, braking late to 15.
  {
    const {page,context}=await openGame(browser,{store:{'vouliagmeni.settings.v1':{line:'on',light:name}},hash:'&chase',errors});
    await drive(page,30,APPROACH,'line',views[1]==='chase'||views[2]==='chase'?BESIDE:0);
    await view(page,views[1]);
    await until(page,()=>{const b=window.__debug.racingLineA.brakeFrom;return b>=15&&b<=32;});
    await shot(page,first+1,name+' braking '+views[1]);
    await page.evaluate(()=>{window.bot.speed=15;});
    if(views[2]!==views[1]){await page.keyboard.press('KeyC');await page.waitForTimeout(300);}
    await page.waitForFunction(()=>{const l=__debug.game.aids.line,s=__debug.drive.s+12,j=Math.round((s-l.from)/l.step);return Math.abs(l.curvature[j])>1/90;},null,{timeout:60000,polling:50});
    await shot(page,first+2,name+' bend '+views[2]);
    await context.close();
  }
}
try{
  if(!only||only.includes('day'))await light('day',1,['chase','cockpit','chase']);
  if(!only||only.includes('night'))await light('night',4,['cockpit','chase','cockpit']);
  if(!only||only.includes('video')){
    const {page,context}=await openGame(browser,{store:{'vouliagmeni.settings.v1':{line:'on',light:'day'}},hash:'&chase',errors});
    await drive(page,30,APPROACH-250,'line',BESIDE);
    await until(page,()=>__debug.drive.speed>25);
    // The canvas itself, 15 s at 30 fps; the bot brakes for the bend once the red is near.
    const b64=await page.evaluate(()=>new Promise((resolve,reject)=>{
      const canvas=window.__debug.renderer.domElement,stream=canvas.captureStream(30);
      const type=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
      const rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:6e6}),parts=[];
      rec.ondataavailable=e=>parts.push(e.data);rec.onerror=e=>reject(e.error);
      rec.onstop=async()=>{const buf=await new Blob(parts,{type}).arrayBuffer();let s='';const u=new Uint8Array(buf);
        for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));resolve(btoa(s));};
      const watch=setInterval(()=>{const b=window.__debug.racingLineA.brakeFrom;if(b>=0&&b<14)window.bot.speed=15;},50);
      rec.start(1000);setTimeout(()=>{clearInterval(watch);rec.stop();},15000);
    }));
    writeFileSync(`${out}/racing-line.webm`,Buffer.from(b64,'base64'));
    console.log('video',(b64.length*.75/1e6).toFixed(1),'MB',JSON.stringify(await line(page)));
    await context.close();
  }
}catch(e){errors.push('failed: '+e.message.split('\n')[0]);}
finally{await browser.close();}
console.log(errors.length?'errors:\n'+errors.join('\n'):'no page errors');
process.exitCode=errors.length?1:0;
