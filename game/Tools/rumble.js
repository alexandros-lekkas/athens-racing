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
//   strong (low) motor  the car's body: impacts, kerb strips, loose ground, a rail scrape
//   weak (high) motor   the drivetrain: wheelspin, the limiter, a gear change, ABS
//   left trigger        the brakes: ABS pulsing, a locked wheel
//   right trigger       the throttle: wheelspin and the traction cut
// It sends at most 20 effects a second, each 120 ms long so they overlap into
// a steady buzz, and a stop when everything has died away. update() allocates
// nothing.
export function feelRumble({pads=()=>globalThis.navigator?.getGamepads?.()??[]}={}){
  const effect={startDelay:0,duration:120,strongMagnitude:0,weakMagnitude:0,leftTrigger:0,rightTrigger:0};
  const noop=()=>{};
  const out={strong:0,weak:0,left:0,right:0,sends:0,type:''};
  let seen=-1,kerbs=-1,gear=0,kick=0,kerb=0,shift=0,clock=0,sent=-1,last=[0,0,0,0];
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
    if(!live){stop();return out;}
    clock+=dt;
    const decay=Math.exp(-dt/.12);
    kick*=decay;kerb*=decay;shift*=Math.exp(-dt/.08);
    const speed=Math.abs(p.speed||0),pace=Math.min(1,speed/15);
    // Wheels on a kerb strip ridge at a rate that rises with speed; the 20 Hz
    // send rate can only show it as a coarse beat, so beat at a quarter of it.
    let onKerb=0,loose=0;
    const surface=p.surface;
    if(surface&&surface.length>=4)for(let i=0;i<4;i++){
      const k=surface[i];
      if(k===1)onKerb+=.25;else if(k>=3)loose+=.25;
    }
    const ridge=onKerb>0?(((clock*Math.min(12,1+speed/3))%1)<.5?1:.45):0;
    const scrape=Math.min(1,p.scrape||0);
    out.strong=Math.min(1,Math.max(kick,kerb,.5*onKerb*ridge*pace,.16*loose*pace,.55*scrape));
    const spin=Math.max(0,((p.rearSlip||0)-.25)/.75);
    const limiter=p.limiter?(((clock*22)%1)<.5?.42:.08):0;
    const abs=p.abs?(p.absPulse?.42:.12):0;
    out.weak=Math.min(1,Math.max(abs,.35*spin,limiter,shift,.1*loose*pace,.3*scrape));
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
