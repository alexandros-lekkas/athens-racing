// Where another player's car is now, from 20 Hz packets that arrive late and
// sometimes not at all. Each packet carries the sender's room-clock stamp and
// ground velocity, so the receiver ages it and extrapolates. A new packet that
// disagrees with the running estimate does not snap the car: the difference is
// carried as an offset that fades out, so the car glides onto the new path.
//
//   const cars=remoteCars();
//   cars.update(id,pose,roomNow)   pose: [seq,x,y,z,yaw,pitch,roll,s,vx,vy,w,flags,stamp]
//   cars.at(id,roomNow)            -> {x,y,z,yaw,pitch,roll,s,vx,vy,w,flags,age,stale,solid}
const AHEAD=1;       // s: extrapolate at most this far past the last packet
const SURE=.6;       // s: older than this, the car is drawn but cannot be hit
const FADE=.14;      // s: time constant of the correction offset
const SNAP=8;        // m: larger disagreements are a tow or a reset, not lag
const STALE=1.6;     // s: no packet for this long (moving cars send 20 a second)
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Age of a 16-bit millisecond stamp against the room clock, in seconds. Never negative.
export function ageOf(stamp,now){
  const d=((Math.round(now)&65535)-stamp+65536)&65535;
  return d>=32768?0:d/1000;
}
export function remoteCars(){
  const cars=new Map();
  function predict(c,now){
    const p=c.pose,age=Math.max(0,c.age+(now-c.heard)/1000),k=Math.min(age,AHEAD);
    const vx=p[8],vy=p[9],w=p[10];
    // Constant speed along a constant turn: rotate the velocity with the yaw rate.
    let dx=vx*k,dy=vy*k;
    if(Math.abs(w*k)>1e-3){
      const a=w*k,s=Math.sin(a)/w,c1=(1-Math.cos(a))/w;
      dx=vx*s-vy*c1;dy=vy*s+vx*c1;
    }
    const along=Math.hypot(vx,vy)*k*Math.sign(vx*Math.cos(p[4])+vy*Math.sin(p[4])||1);
    return {x:p[1]+dx,y:p[2]+dy,z:p[3],yaw:p[4]+w*k,pitch:p[5],roll:p[6],s:p[7]+along,
      vx:vx*Math.cos(w*k)-vy*Math.sin(w*k),vy:vy*Math.cos(w*k)+vx*Math.sin(w*k),w,flags:p[11],age};
  }
  return {
    update(id,pose,now){
      const c=cars.get(id),age=ageOf(pose[12],now);
      if(!c){cars.set(id,{pose,age,heard:now,ex:0,ey:0,eyaw:0,set:now});return;}
      const before=this.at(id,now);
      c.pose=pose;c.age=age;c.heard=now;
      const after=predict(c,now);
      const ex=before.x-after.x,ey=before.y-after.y;
      if(Math.hypot(ex,ey)>SNAP){c.ex=c.ey=c.eyaw=0;c.jumped=now;}
      else{c.ex=ex;c.ey=ey;c.eyaw=wrap(before.yaw-after.yaw);}
      c.set=now;
    },
    at(id,now){
      const c=cars.get(id);
      if(!c)return null;
      const p=predict(c,now),f=Math.exp(-Math.max(0,now-c.set)/1000/FADE);
      p.x+=c.ex*f;p.y+=c.ey*f;p.yaw+=c.eyaw*f;
      // A parked car refreshes once a second, so only a moving car can go stale quickly.
      const moving=Math.hypot(p.vx,p.vy)>.5;
      p.stale=p.age>(moving?STALE:4);
      p.solid=!p.stale&&(!moving||p.age<SURE);
      p.jumped=c.jumped!=null&&now-c.jumped<500;
      return p;
    },
    has:id=>cars.has(id),
    delete:id=>cars.delete(id),
    clear:()=>cars.clear(),
    ids:()=>cars.keys()
  };
}
