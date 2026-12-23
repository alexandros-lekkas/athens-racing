// An even picture while driving. Three measures, mildest first:
//  1. rhythm: a fast screen (105 to 180 Hz) that cannot be held gets every
//     second picture, so a steady 60 instead of a swing between 40 and 120;
//  2. resolution: Auto's render size goes down a little (STEPS);
//  3. quality: `spent` tells Tools/quality.js that a lower level is next.
// Judged on windows of 4 s: how many frames came late, not the median alone,
// which looks fine while every tenth frame takes three times as long. Two bad
// windows in a row are needed for each change. Nothing goes back up while the
// page is open (reset() starts afresh when the player changes a setting), so
// it cannot swing.
export const STEPS=[1,.94,.88,.83,.78,.74];
const WINDOW=4000,FAST=9.6,FASTEST=5.5,SIXTY=1000/60;
// allowed(): the render size is Auto's to choose. gpu(): {p50} of the graphics
// card's last measured frames in ms, or null. resized(): apply the new size.
export function framePace({allowed,gpu=()=>null,resized=()=>{},report=()=>{},off=false}){
 const drawn=new Float32Array(1024),raw=new Float32Array(1024);
 let n=0,m=0,rawAt=0,drawnAt=0,since=0,bad=0,refresh=Infinity,every=1,step=0,base=null,spent=false,proven=false,wasRunning=false;
 const late=(view,limit)=>{let k=0;for(const d of view)if(d>limit)k++;return k/view.length;};
 const clear=()=>{n=m=0;since=0;};
 const g={
  get scale(){return STEPS[step];},get step(){return step;},get every(){return every;},get refresh(){return refresh;},
  // True once the render size has done what it can, or was never the reason.
  get spent(){return spent||off||!allowed();},
  get enabled(){return !off;},
  set enabled(on){off=!on;if(off&&(step||every>1)){step=0;every=1;resized();}},
  reset(rhythm=true){if(rhythm)every=1;step=0;bad=0;base=null;spent=proven=false;clear();},
  // At the start of each screen refresh: true to leave this one out.
  skip(t,hold=false){
   const d=rawAt?t-rawAt:0;rawAt=t;
   if(d>0&&d<250&&m<raw.length)raw[m++]=d;
   // Half a refresh of slack: a picture that took longer is followed at once.
   if(every>1&&!hold&&!off&&drawnAt&&t>drawnAt&&t-drawnAt<(every-.5)*refresh)return true;
   return false;
  },
  // After skip() let it through. running: the player is driving.
  frame(t,running){
   const d=drawnAt?t-drawnAt:0;drawnAt=t;
   if(off||!running){clear();wasRunning=false;return;}
   // The first seconds after GO have late loading of their own.
   if(!wasRunning){wasRunning=true;clear();since=t+3000;return;}
   if(!since)since=t;
   if(t<since){n=m=0;return;}
   if(d>0&&d<250&&n<drawn.length)drawn[n++]=d;
   if(t-since<WINDOW)return;
   if(n>=60)judge(t);
   clear();
  }
 };
 function judge(t){
  const view=drawn.slice(0,n).sort(),beat=raw.slice(0,m).sort()[m*.1|0];
  // Longer than 20 ms is a machine that misses refreshes, not a screen.
  if(beat>=FASTEST&&beat<Math.min(refresh,20.5))refresh=beat;
  const median=view[n>>1],p95=view[Math.min(n-1,Math.ceil(n*.95)-1)];
  let mean=0;for(const d of view)mean+=d;mean/=n;
  const say=why=>report({why,scale:STEPS[step],step,every,refresh:refresh===Infinity?null:+refresh.toFixed(1),median:+median.toFixed(1),p95:+p95.toFixed(1),gpu:gpu()?.p50??null});
  const fast=every===1&&refresh>=FASTEST&&refresh<=FAST;
  if(fast){
   // Under 8% late frames a fast screen keeps its own rhythm.
   if(late(view,refresh*1.4)<=.08){bad=0;return;}
   if(++bad<2)return;
   bad=0;every=Math.floor(17.2/refresh);say('rhythm');return;
  }
  const target=refresh===Infinity?SIXTY:refresh*every;
  const slow=late(view,Math.max(21,target*1.4));
  if(base&&step>=3){
   const helped=mean<base.mean*.93||slow<base.slow*.6;
   base=null;
   // A quarter fewer pixels did not help: full size again, and leave it.
   if(!helped){step=0;bad=0;spent=true;resized();say('no gain, restored');return;}
   proven=true;
  }
  if(slow<=.05&&median<=Math.max(18,target*1.15)){bad=0;return;}
  if(++bad<2||g.spent)return;
  bad=0;
  const busy=gpu()?.p50;
  if(!step&&busy!=null&&busy<target*.5||step===STEPS.length-1){spent=true;say('not the resolution');return;}
  if(!proven)base??={mean,slow};
  step=Math.min(STEPS.length-1,step+(median>24?3:1));
  resized();say('down');
 }
 return g;
}
