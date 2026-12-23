// Plays a tape (Tools/replay-tape.js) back as the pose Tools/play.js draws the
// car from. Station follows a cubic through the recorded speeds so slow
// motion stays smooth at 20 samples a second; the rest blend linearly and
// never across a recover (CUT).
import {CH,CHANNELS,CUT,BRAKE,HANDBRAKE,SUBMERGED,TOUCHING,value,duration} from './replay-tape.js';

const wrap=x=>x-2*Math.PI*Math.round(x/(2*Math.PI));
const hubs=[[2.47,-.804],[2.47,.804],[0,-.804],[0,.804]];

export class ReplayPlayer {
  // road: the Drive (at, axleChord).
  constructor(tape,road){
    this.tape=tape;this.road=road;
    this.duration=duration(tape);
    this.rate=tape.rate;
    const n=tape.n,sCh=tape.ch[CH.s],flags=tape.ch[CH.flags];
    // Distance rolled, for wheel spin (a recover does not spin the wheels).
    this.rolled=new Float64Array(n);
    for(let i=1;i<n;i++)this.rolled[i]=this.rolled[i-1]+(flags[i]&CUT?0:(sCh[i]-sCh[i-1])/100);
    this.wheel=hubs.map(()=>({steer:0,roll:0}));
    this.surface=new Uint8Array(4);this.lift=new Float64Array(4);
    this.events=(tape.events??[]).slice().sort((a,b)=>a.t-b.t);
  }
  // Index and blend for time t (seconds of physical time).
  locate(t){
    const x=Math.max(0,Math.min(this.tape.n-1,t*this.rate));
    const i=Math.min(this.tape.n-2,Math.floor(x));
    return [i,x-i];
  }
  // Clock (official, with penalty time) at t, in seconds.
  clock(t){
    const [i,u]=this.locate(t),c=this.tape.ch[CH.clock];
    return (c[i]+(c[i+1]-c[i])*u)/1000;
  }
  // Physical time at which the official clock reads c (for markers, sectors).
  timeAtClock(c){
    const a=this.tape.ch[CH.clock];let lo=0,hi=this.tape.n-1;c*=1000;
    if(c<=a[0])return 0;if(c>=a[hi])return this.duration;
    while(hi-lo>1){const m=(lo+hi)>>1;if(a[m]<=c)lo=m;else hi=m;}
    return (lo+(c-a[lo])/Math.max(1,a[hi]-a[lo]))/this.rate;
  }
  timeAtStation(s){
    const a=this.tape.ch[CH.s];s*=100;
    for(let i=1;i<this.tape.n;i++)if(a[i]>=s&&!(this.tape.ch[CH.flags][i]&CUT))return (i-1+(s-a[i-1])/Math.max(1,a[i]-a[i-1]))/this.rate;
    return this.duration;
  }
  // Fill p (a pose from Drive.pose()) with the recorded car at t.
  pose(p,t){
    const T=this.tape,[i,u0]=this.locate(t),j=i+1,flags=T.ch[CH.flags];
    const cut=!!(flags[j]&CUT),u=cut?(u0<1?0:1):u0;
    const v=(k)=>{const a=T.ch[k][i],b=T.ch[k][j],sc=CHANNELS[k][1];return (a+(b-a)*u)/sc;};
    // Station: cubic Hermite through both ends with their speeds as slopes.
    const h=1/this.rate,s0=value(T,CH.s,i),s1=value(T,CH.s,j);
    let s=s0+(s1-s0)*u;
    if(!cut){
      const m0=value(T,CH.speed,i)*h,m1=value(T,CH.speed,j)*h,uu=u*u,uuu=uu*u;
      const hermite=(2*uuu-3*uu+1)*s0+(uuu-2*uu+u)*m0+(-2*uuu+3*uu)*s1+(uuu-uu)*m1;
      // Keep it between the samples (a stop or a reverse bends the cubic).
      if(hermite>=Math.min(s0,s1)-.05&&hermite<=Math.max(s0,s1)+.05)s=hermite;
    }
    const f=this.road.at(s),chord=this.road.axleChord(s),offset=v(CH.offset);
    const ya=T.ch[CH.yaw][i]/4000,yb=T.ch[CH.yaw][j]/4000,yawRel=ya+wrap(yb-ya)*u;
    const pick=k=>(u<.5?T.ch[k][i]:T.ch[k][j]);
    const F=pick(CH.flags),S=pick(CH.surface);
    for(let w=0;w<4;w++){this.surface[w]=(S>>(4*w))&15;this.lift[w]=v(CH.lift0+w);}
    const steer=v(CH.steer),speed=v(CH.speed);
    p.s=s;p.offset=offset;
    p.x=f.x-Math.sin(f.yaw)*offset;p.y=f.y+Math.cos(f.yaw)*offset;
    p.z=chord.z+v(CH.z);p.yaw=f.yaw+yawRel;
    // The short way round, for a car that rolled over.
    const lean=k=>{const a=value(T,k,i);return a+wrap(value(T,k,j)-a)*u;};
    p.pitch=chord.pitch+lean(CH.pitch);p.groundPitch=0;p.groundRoll=lean(CH.roll);
    p.bodyPitch=v(CH.bodyPitch);p.bodyRoll=v(CH.bodyRoll);
    p.axleUp=v(CH.axleUp);p.axlePitch=v(CH.axlePitch);p.axleForward=v(CH.axleForward);
    p.groundLift=v(CH.groundLift);p.wheelLift=this.lift;
    p.steer=steer;p.speed=speed;p.rpm=v(CH.rpm);p.gear=pick(CH.gear);
    p.handbrake=!!(F&HANDBRAKE);p.submerged=F&SUBMERGED?1:0;p.touching=!!(F&TOUCHING);
    p.rearSlip=v(CH.rearSlip);p.frontSlipAngle=v(CH.frontSlipAngle);p.rearSlipAngle=v(CH.rearSlipAngle);
    p.lockup=v(CH.lockup);p.scrape=v(CH.scrape);p.lateral=v(CH.lateral);p.yawRate=v(CH.yawRate);
    p.surface=this.surface;p.finished=false;p.shake=0;p.slip=Math.abs(p.rearSlip);
    p.lift=0;
    this.brake=F&BRAKE?1:0;
    this.throttle=v(CH.throttle);
    // Wheels: Ackermann from the front road-wheel angle, spin from distance rolled.
    const turn=Math.tan(steer)/2.47,rolled=this.rolled[i]+(this.rolled[j]-this.rolled[i])*u;
    for(let w=0;w<4;w++){
      const [arm,right]=hubs[w];
      this.wheel[w].steer=Math.atan2(turn*arm,1-turn*right);
      this.wheel[w].roll=wrap(rolled/.335);
    }
    this.cut=cut;
    return p;
  }
  // Events in (from, to], in time order.
  *between(from,to){
    for(const e of this.events){if(e.t>to)break;if(e.t>from)yield e;}
  }
}
export {duration};
