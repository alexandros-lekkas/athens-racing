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
const SURE=.6;       // s: older than this, the car is drawn but cannot be hit...
const DRIFT=.8;      // m: ...unless its speed times its age stays under this
const FADE=.14;      // s: time constant of the correction offset
const SNAP=8;        // m: larger disagreements are a tow or a reset, not lag
const STALE=1.6;     // s: no packet for this long (moving cars send 20 a second)
const PUSH=.5;       // s: an estimated acceleration (braking, launching) applies this long
const ACC=12;        // m/s²: the most the Z4 gains or loses per second, either way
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
    let vx=p[8],vy=p[9];const w=p[10],speed=Math.hypot(vx,vy);
    // Direction of travel; a car at rest that is launching goes where it points.
    if(speed<.5){vx=Math.cos(p[4]);vy=Math.sin(p[4]);}else{vx/=speed;vy/=speed;}
    // Distance along the path with the estimated acceleration for up to PUSH seconds,
    // never running backwards: a braking car stops instead of reversing.
    const a=c.acc||0,ka=Math.min(k,PUSH);
    let v1=speed+a*ka;if(v1<0)v1=0;
    const tStop=a<0&&speed+a*ka<0?-speed/a:ka;
    const run=speed*tStop+.5*a*tStop*tStop+v1*(k-ka);
    // Along a constant turn: rotate the direction with the yaw rate.
    let dx=vx*run,dy=vy*run;
    if(Math.abs(w*k)>1e-3&&k>0){
      const turn=w*k,s=Math.sin(turn)/turn,c1=(1-Math.cos(turn))/turn;
      dx=(vx*s-vy*c1)*run;dy=(vy*s+vx*c1)*run;
    }
    const sign=Math.sign(p[8]*Math.cos(p[4])+p[9]*Math.sin(p[4])||1);
    const ct=Math.cos(w*k),st=Math.sin(w*k);
    return {x:p[1]+dx,y:p[2]+dy,z:p[3],yaw:p[4]+w*k,pitch:p[5],roll:p[6],s:p[7]+sign*run,
      vx:(vx*ct-vy*st)*v1,vy:(vy*ct+vx*st)*v1,w,flags:p[11],age};
  }
  return {
    update(id,pose,now){
      const c=cars.get(id),age=ageOf(pose[12],now);
      if(!c){cars.set(id,{pose,age,heard:now,ex:0,ey:0,eyaw:0,set:now});return;}
      const before=this.at(id,now);
      // Acceleration from the change of speed between two packets, on the sender's clock.
      const dt=((pose[12]-c.pose[12])&65535)/1000;
      if(dt>.02&&dt<.5){
        const a=(Math.hypot(pose[8],pose[9])-Math.hypot(c.pose[8],c.pose[9]))/dt;
        c.acc=.5*(c.acc||0)+.5*Math.max(-ACC,Math.min(ACC,a));
      }else if(dt>=.5)c.acc=0;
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
      // Hittable while the estimate is still close: fresh, or so slow that its age
      // cannot have moved it far (a creeping or parked car stays solid).
      p.solid=!p.stale&&(p.age<SURE||Math.hypot(p.vx,p.vy)*p.age<DRIFT);
      p.acc=c.acc||0;
      p.jumped=c.jumped!=null&&now-c.jumped<500;
      return p;
    },
    has:id=>cars.has(id),
    delete:id=>cars.delete(id),
    clear:()=>cars.clear(),
    ids:()=>cars.keys()
  };
}
