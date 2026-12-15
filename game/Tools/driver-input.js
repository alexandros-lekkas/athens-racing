// Timestamp keyboard changes so taps shorter than a render frame reach the simulation.
const direction=code=>code==='KeyD'||code==='ArrowRight'?1:
  code==='KeyA'||code==='ArrowLeft'?-1:0;

export class DriverInput {
  constructor(){this.clear();}
  clear(){
    this.events=[];
    this.held=new Set();
    this.reverseDelay=0;
  }
  edge(code,down,time){
    if(['KeyA','KeyD','ArrowLeft','ArrowRight','KeyW','KeyS','ArrowUp','ArrowDown','Space','KeyQ','KeyE','KeyG','KeyX','KeyV'].includes(code))
      this.events.push({code,down,time});
  }
  heldSteer(){
    // Set preserves press order, including across aliases. Roll directly
    // onto opposite lock even when the first key has yet to come up.
    let keySteer=0;
    for(const code of this.held)keySteer=direction(code)||keySteer;
    return keySteer;
  }
  merge(pad){
    const down=(a,b)=>this.held.has(a)||this.held.has(b);
    return {...pad,
      keySteer:this.heldSteer(),
      throttle:down('KeyW','ArrowUp')?1:pad.throttle??0,
      brake:down('KeyS','ArrowDown')?1:pad.brake??0,
      handbrake:this.held.has('Space')||!!pad.handbrake,
      // Round 7 (handling): paddles, selector lever, Driving Experience
      // Control and the DSC button. Held states; the drive finds the edges.
      shiftUp:this.held.has('KeyE')||!!pad.shiftUp,
      shiftDown:this.held.has('KeyQ')||!!pad.shiftDown,
      gearLever:this.held.has('KeyG')||!!pad.gearLever,
      modeButton:this.held.has('KeyX')||!!pad.modeButton,
      dscButton:this.held.has('KeyV')||!!pad.dscButton};
  }
  sample(time,pad,speed,step){
    // Steering consumes one sign per fixed tick. Give a complete countersteer
    // tap inside this tick one sample, without changing the held key order.
    let press=null,tap=0;
    while(this.events.length && this.events[0].time<=time+1e-7){
      const event=this.events.shift();
      const {code,down}=event;
      const dir=direction(code);
      if(down && dir && !this.held.has(code)){
        tap=0;
        press=event.time>=time-step*1000-1e-7 && this.heldSteer()===-dir ? event : null;
      }else if(!down && press?.code===code && event.time>press.time){
        tap=dir;
      }
      if(down)this.held.add(code);else this.held.delete(code);
    }
    const controls=this.merge(pad);
    if(tap && controls.keySteer===-tap)controls.keySteer=tap;
    const {throttle,brake}=pedals(controls,speed);
    // S doubles as reverse. Give the driver time to release it after a stop.
    if(!controls.brake)this.reverseDelay=0;
    // Match the powertrain rest threshold. Wall pressure can leave a few
    // mm/s of forward creep, which must not keep restarting this delay.
    else if(speed>=.05)this.reverseDelay=.32;
    else if(this.reverseDelay>0){
      this.reverseDelay-=step;
      return {...controls,throttle:0,brake:0};
    }
    return {...controls,throttle,brake};
  }
}

export function pedals({throttle,brake},speed){
  if(!throttle || !brake)return {throttle,brake};
  // Overlap requests deceleration, never a direction change.
  return {throttle:speed<0?throttle:0,brake:speed>0?brake:0};
}
