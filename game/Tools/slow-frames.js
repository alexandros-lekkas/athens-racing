// Five consecutive slow two-second windows. A pause, lost tab, isolated
// hitch or change of graphics settings must not count towards the offer.
export function frameWindow(slowOnly=true){
 let last,elapsed=0,frames=0,windowMs=0,windowFrames=0,windows=0;
 function clear(){elapsed=frames=windowMs=windowFrames=windows=0;}
 return (now,active)=>{
  const dt=now-last;
  last=active?now:undefined;
  if(!active||!(dt>0&&dt<1000)){clear();return;}
  elapsed+=dt;frames++;windowMs+=dt;windowFrames++;
  if(windowMs<2000)return;
  if(slowOnly&&windowFrames*1000>=25*windowMs){clear();return;}
  windowMs=windowFrames=0;
  if(++windows<5)return;
  const fps=Math.round(frames*1000/elapsed);
  clear();
  return fps;
 };
}

export function lowerGraphics(tier,height){
 const next={ultra:'high',high:'medium',medium:'low',low:'potato',potato:'potato'}[tier];
 if(!next)return;
 const cap={high:1080,medium:900,low:720,potato:540}[next];
 const target=[1080,900,720,540,480,360].find(h=>h<=cap&&h<height);
 if(!target&&tier===next)return;
 return {tier:next,height:target||height};
}
