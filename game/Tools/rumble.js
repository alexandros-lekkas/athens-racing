// Controller rumble (feel lane), through the Gamepad API's vibrationActuator:
// 'dual-rumble' in Chrome and Edge, and 'trigger-rumble' where the pad and
// browser offer it (Xbox One and Series pads in Chromium on Windows). Elsewhere
// it does nothing. Replaces Tools/effects.js padRumble with the same API:
//
//   const pad=feelRumble();
//   pad.update(pose,dt[,level]);   every frame; dt 0 (paused, menus) stops it
//   pad.level=1;                  Settings › Controls › Vibration, 0 to 1
//
// Each signal has its own place so the hands can tell them apart:
//   strong (low) motor  the car's body: impacts, kerb strips, loose ground, a rail scrape,
//                       a heavy thump into standing water, and a low growl when the rear
//                       tyres slide sideways
//   weak (high) motor   the drivetrain: wheelspin, the limiter, a gear change, ABS;
//                       a fine scrub when the front tyres slide past their grip, and a
//                       thin washed-out buzz while a tyre floats on water
// Loose ground has its own grain (GROUND): gravel spits, sand drags evenly,
// grass rolls slowly under the car, paving ticks.
//   left trigger        the brakes: ABS pulsing, a locked wheel
//   right trigger       the throttle: wheelspin and the traction cut
// It sends at most 20 effects a second, each 120 ms long so they overlap into
// a steady buzz, and a stop when everything has died away. update() allocates
// nothing.
// By Tools/contact.js SURFACES index: strong and weak level with all four wheels
// on it, how much of it comes and goes, and the length of one grain in metres.
const GROUND=[null,null,[.05,.12,.8,1.2],[.34,.24,.75,.9],[.30,.03,.12,3],[.22,.06,.6,5]];
// A repeatable 0 to 1 for each grain.
const grain=n=>{const x=Math.sin(n*127.1+11.7)*43758.5453;return x-Math.floor(x);};
export function feelRumble({pads=()=>globalThis.navigator?.getGamepads?.()??[]}={}){
  const effect={startDelay:0,duration:120,strongMagnitude:0,weakMagnitude:0,leftTrigger:0,rightTrigger:0};
  const noop=()=>{};
  const out={strong:0,weak:0,left:0,right:0,sends:0,type:''};
  let seen=-1,kerbs=-1,gear=0,kick=0,kerb=0,shift=0,pool=0,clock=0,run=0,sent=-1,last=[0,0,0,0];
  function actuator(){
    const list=pads();
    for(let i=0;i<(list?.length||0);i++){
      const g=list[i];
      if(g&&g.connected!==false&&g.vibrationActuator?.playEffect)return g.vibrationActuator;
    }
    return null;
  }
  // 'trigger-rumble' only where the actuator lists it; it carries both motors too.
  const triggers=a=>Array.isArray(a.effects)?a.effects.includes('trigger-rumble'):false;
  function send(a){
    last[0]=out.strong;last[1]=out.weak;last[2]=out.left;last[3]=out.right;sent=clock;
    if(!a)return;
    out.sends++;
    effect.strongMagnitude=out.strong;effect.weakMagnitude=out.weak;
    const both=triggers(a);
    effect.leftTrigger=both?out.left:0;effect.rightTrigger=both?out.right:0;
    out.type=both?'trigger-rumble':'dual-rumble';
    try{a.playEffect(out.type,effect)?.catch?.(noop);}catch{}
  }
  function stop(){
    kick=kerb=shift=0;out.strong=out.weak=out.left=out.right=0;
    if(last[0]>0||last[1]>0||last[2]>0||last[3]>0){
      last[0]=last[1]=last[2]=last[3]=0;
      const a=actuator();
      if(a){try{(a.reset?a.reset():a.playEffect('dual-rumble',{startDelay:0,duration:0,strongMagnitude:0,weakMagnitude:0}))?.catch?.(noop);}catch{}}
    }
  }
  function update(p,dt,level=api.level){
    const I=p.impact;
    // Keep counting while stopped, so a pause never replays an old event.
    const live=dt>0&&level>0;
    if(I&&I.id!==seen){
      if(seen>=0&&I.strength>.03&&live)kick=Math.max(kick,Math.min(1,.25+I.strength*1.4));
      seen=I.id;
    }
    if(Number.isFinite(p.kerbs)&&p.kerbs!==kerbs){
      if(kerbs>=0&&p.kerbs>kerbs&&live)kerb=Math.max(kerb,.5);
      kerbs=p.kerbs;
    }
    const g=p.gear|0;
    if(g!==gear){if(gear>0&&g>0&&live)shift=.35;gear=g;}
    const water=p.puddle||0;
    if(!live){pool=water;stop();return out;}
    clock+=dt;run+=Math.abs(p.speed||0)*dt;
    const decay=Math.exp(-dt/.12);
    kick*=decay;kerb*=decay;shift*=Math.exp(-dt/.08);
    const speed=Math.abs(p.speed||0),pace=Math.min(1,speed/15);
    // Wheels on a kerb strip ridge at a rate that rises with speed; the 20 Hz
    // send rate can only show it as a coarse beat, so beat at a quarter of it.
    let onKerb=0,low=0,high=0;
    const surface=p.surface;
    if(surface&&surface.length>=4)for(let i=0;i<4;i++){
      const k=surface[i];
      if(k===1)onKerb+=.25;
      else if(GROUND[k]){
        const [a,b,grit,size]=GROUND[k],now=1-grit*grain(Math.floor(run/size)*4+i);
        low+=.25*a*now;high+=.25*b*now;
      }
    }
    const ridge=onKerb>0?(((clock*Math.min(12,1+speed/3))%1)<.5?1:.45):0;
    const scrape=Math.min(1,p.scrape||0);
    // Tyres sliding across the road, from 7 degrees. Cornering grip peaks below that.
    const across=a=>Math.min(1,Math.max(0,(Math.abs(a||0)-.12)/.3))*pace;
    const tail=across(p.rearSlipAngle),nose=across(p.frontSlipAngle),chatter=.7+.3*grain(Math.floor(clock*18));
    // Water: only the way in thumps, then the hand gets used to it.
    pool=Math.min(water,pool+(water-pool)*(1-Math.exp(-dt/.2)));
    const splash=Math.min(.8,1.3*(water-pool))*pace;
    const float=Math.min(1,Math.max(0,((p.aquaplane||0)-.35)/.4))*(.6+.4*grain(Math.floor(clock*18)+7));
    out.strong=Math.min(1,Math.max(kick,kerb,splash,.5*onKerb*ridge*pace,low*pace,.3*tail*chatter,.55*scrape));
    const spin=Math.max(0,((p.rearSlip||0)-.25)/.75);
    const limiter=p.limiter?(((clock*22)%1)<.5?.42:.08):0;
    const abs=p.abs?(p.absPulse?.42:.12):0;
    out.weak=Math.min(1,Math.max(abs,.35*spin,limiter,shift,high*pace,.3*nose*chatter,.26*float,.3*scrape));
    out.left=Math.min(1,p.abs?(p.absPulse?.7:.2):Math.max(0,((p.lockup||0)-.12)*1.2));
    out.right=Math.min(1,.8*spin);
    out.strong*=level;out.weak*=level;out.left*=level;out.right*=level;
    const quiet=out.strong<.02&&out.weak<.02&&out.left<.02&&out.right<.02;
    if(quiet){if(last[0]>0||last[1]>0||last[2]>0||last[3]>0)stop();return out;}
    const changed=Math.abs(out.strong-last[0])>.08||Math.abs(out.weak-last[1])>.08||Math.abs(out.left-last[2])>.08||Math.abs(out.right-last[3])>.08;
    if(clock-sent>=.05||changed&&clock-sent>=.016)send(actuator());
    return out;
  }
  const api={update,stop,state:out,level:1};
  return api;
}
