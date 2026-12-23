// The start is clean (owner, 14 December: "the start of the game is not clean ... it freezes on 3",
// "it does a few weird camera angles", "should go from 3rd pov to first person by default",
// "has a bit of a jiggle when we start driving"). A real browser with drawing on, every frame
// timed from the page's first draw to three seconds after GO (Tools/start-trace.mjs), on
//   /play                 the public entry: no title, the count as soon as the start is ready
//   title, Start          the normal path
//   title, chase          the player's view is the chase camera (#chase; the camera key sets the same)
//   /play, CPU x4         the same under four times CPU throttle (hardware only)
// and for each:
//   budget      from the first frame of the count to 3 s after GO no frame is over
//               50 ms on a GPU, 100 ms under CPU x4. Software GL (SwiftShader, where a frame
//               takes hundreds of milliseconds whatever it draws) has its own budget: no frame
//               over 4 times the median frame of the same window.
//   nothing new no program is linked and under 4 MB of new buffers is made in that window
//   the count   3, 2 and 1 each stay up for their full beat: at least 20 drawn frames and 0.95 s,
//               and on a GPU the 3 for no more than 1.3 s (it does not sit there waiting)
//   the camera  one continuous move: no roll, and against the count's clock it never moves
//               faster than 50 m/s, turns faster than 60 degrees a second or zooms faster than
//               20 degrees a second; from 0.1 s before GO to 1.5 s after, against the car, no
//               frame steps over 3 cm or 0.5 degrees, and the body's pitch not over 0.2 degrees
//   the view    the run begins in the driver's eye, and in the chase camera if the player chose it
// Usage: node Tests/clean-start.mjs [page] [software] [only=play,title,chase,throttle]
//   (default dist/index.html; CHROMIUM names the browser; `software` forces SwiftShader)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {traceStart,describe} from '../Tools/start-trace.mjs';

const args=process.argv.slice(2),page=args.find(a=>!a.includes('=')&&a!=='software')||'dist/index.html';
const software=args.includes('software')||!(process.platform==='win32'||process.platform==='darwin'||process.env.START_GPU==='1');
const only=args.find(a=>a.startsWith('only='))?.slice(5).split(',');
const BUDGET={gpu:50,throttled:100,softwareTimesMedian:4};
const runs=[['play','play',{}],['title','title',{}],['chase','title',{hash:'chase'}],['throttle','play',{throttle:4}]]
 .filter(([name])=>(only?only.includes(name):true)&&!(software&&name==='throttle'));
const results={};
for(const [name,path,extra] of runs){
 // The trace server has no offline worker (/sw.js): on a slow machine the page would ask for it mid-run.
 const hash=(extra.hash?extra.hash+'&':'')+'swdelay=9999999';
 // Software GL: a small window, and the start gate waits for the whole warm-up however long it takes.
 const options=software?{width:480,height:270,timeout:1200000,...extra,hash:'gate=900000&'+hash}:{gpu:1,...extra,hash};
 const {summary}=await traceStart(page,path,options);
 console.log(describe(summary));
 const f=summary.frames,soft=/swiftshader|llvmpipe|software/i.test(summary.gpu),label=`${name} (${soft?'software GL':summary.gpu.replace(/^ANGLE \(|\)$/g,'').slice(0,60)})`;
 assert.deepEqual(summary.errors,[],label+': no page errors');
 assert.ok(Number.isFinite(summary.go),label+': the run started');
 // The frame budget.
 if(soft)assert.ok(f.worst<=BUDGET.softwareTimesMedian*f.median,`${label}: software GL budget, worst frame ${f.worst} ms against a median of ${f.median} ms`);
 else{
  const budget=extra.throttle?BUDGET.throttled:BUDGET.gpu;
  assert.ok(f.worst<=budget,`${label}: worst frame ${f.worst} ms from the first frame of the count to 3 s after GO (budget ${budget} ms)`);
 }
 // Nothing is compiled or uploaded once the count has begun.
 assert.equal(summary.links.count+summary.links.drive,0,label+': no program linked during the count or the first three seconds');
 assert.ok(summary.uploads.countMB+summary.uploads.driveMB<4,`${label}: ${summary.uploads.countMB+summary.uploads.driveMB} MB of buffers uploaded after the count began`);
 // Each numeral for its full beat.
 assert.deepEqual(Object.keys(summary.numerals).sort(),['1','2','3'],label+': 3, 2 and 1 were shown');
 for(const n of ['3','2','1']){
  const beat=summary.numerals[n];
  assert.ok(beat.frames>=20&&beat.ms>=950,`${label}: "${n}" stayed ${beat.ms} ms over ${beat.frames} frames`);
  if(!soft&&!extra.throttle)assert.ok(beat.ms<=1300,`${label}: "${n}" stayed ${beat.ms} ms`);
 }
 // One continuous camera move, and a still hand-over at GO.
 const c=summary.continuity,rate=soft?1.5:1;
 assert.ok(c.count.rollDeg<.05,`${label}: the start camera rolled ${c.count.rollDeg} degrees`);
 assert.ok(c.count.speed<=50*rate&&c.count.turnRate<=60*rate&&c.count.fovRate<=20*rate,`${label}: the start camera jumped: ${JSON.stringify(c.count)}`);
 assert.ok(c.handover.posStep<=.03&&c.handover.dirStepDeg<=.5&&c.handover.fovStep<=.2,`${label}: the camera stepped at GO: ${JSON.stringify(c.handover)}`);
 assert.ok(c.handover.bodyPitchStepDeg<=.2&&c.handover.axleStep<=.003,`${label}: the body jolted at GO: ${JSON.stringify(c.handover)}`);
 // The view the run begins in.
 const want=name==='chase'?0:1;
 assert.equal(summary.start.view,want,label+': the run begins in '+(want?'the driver\'s eye':'the chase camera'));
 assert.equal(summary.start.camera,want?'cockpit':'chase',label+': the HUD says so');
 assert.equal(summary.start.intro,0,label+': the start sequence has let go of the camera at GO');
 results[name]={gpu:summary.gpu,ready:summary.ready?.title,gateMs:summary.gateMs,worst:f.worst,median:f.median,over34:f.over34,numerals:summary.numerals,continuity:c,links:summary.links,start:summary.start};
}
if(process.env.CLEAN_START_OUT)fs.writeFileSync(process.env.CLEAN_START_OUT,JSON.stringify(results,null,1));
console.log('clean-start ok',JSON.stringify(Object.fromEntries(Object.entries(results).map(([k,r])=>[k,{worst:r.worst,median:r.median,gateMs:r.gateMs}]))));
