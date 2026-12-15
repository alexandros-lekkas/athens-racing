// The road suspension handles kerbs and the first strip of verge. Beyond
// that, follow the terrain mesh, letting gravity take over at a drop.
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function coastStep(car,world,dt){
  const f=world.frame(car.s),out=Math.abs(car.offset)-f.w;
  if(out<.5&&!car.coast?.wet){car.coast=null;return;}
  const c=car.coast??={z:f.z,vz:0,pitch:0,roll:0,wet:0};
  // Use the same arc length and heading as Drive.pose. The contact grid's
  // uniformly spaced stations can land on a different face on steep cuts.
  const pose=car.at(car.s);
  const x=pose.x-car.offset*Math.sin(pose.yaw),y=pose.y+car.offset*Math.cos(pose.yaw);
  const h=world.terrain(x,y),shore=world.shore?.[world.index(car.s)];
  // A missing terrain triangle inland isn't water. Return from the
  // edge of the authored map through the normal timed recovery.
  // Tools/reverse.js runs the route backwards: the sea is then on the left.
  const seaward=(world.seaSide??1)*car.offset;
  const water=h<=0&&(h!==-1||seaward>=shore-2);
  // Far inland the road projection folds over on tight bends. Recover
  // beyond the playable scenery instead of pushing against a hidden wall.
  if(!water&&!c.wet&&((h===-1&&out>10)||(seaward<0&&out>55))){
    world.recover(car);
    return;
  }
  if(!c.wet){
    const blend=clamp((out-.5)/2,0,1);
    const target=water?0:h===-1?f.z:f.z+(h-f.z)*blend;
    const yaw=car.relativeYaw+pose.yaw,cs=Math.cos(yaw),sn=Math.sin(yaw);
    const sample=(dx,dy)=>{
      const v=world.terrain(x+dx,y+dy);
      return v===-1?h:v;
    };
    const pitch=clamp(Math.atan((sample(cs,sn)-sample(-cs,-sn))*.5),-.65,.65)*blend;
    const roll=clamp(Math.atan((sample(-sn,cs)-sample(sn,-cs))*.5),-.65,.65)*blend;
    c.vz-=9.81*dt;
    c.z+=c.vz*dt;
    c.airborne=c.z>target+.06;
    if(!c.airborne){
      c.z=target;
      c.vz=Math.min(0,car.speed*Math.sin(pitch)+car.lateral*Math.sin(roll));
      const dv=-9.81*Math.sin(pitch)*dt;
      car.speed+=dv;car.wheelSpeed+=dv;
      if(water){
        c.wet=dt;
        car.onEdge=car.inContact=false;
        car.lastContact=null;
        car.shake=.35;
      }
    }
    const t=1-Math.exp(-8*dt);
    c.pitch+=t*((c.z>target+.4?-.28:pitch)-c.pitch);
    c.roll+=t*(roll-c.roll);
  }else{
    c.wet+=dt;
    c.z=-.18*(1-Math.exp(-5*c.wet))-.55*c.wet;
    c.pitch+=(-.24-c.pitch)*dt*2;
    c.roll+=(.12-c.roll)*dt;
    if(c.wet>=4.5)world.recover(car);
  }
}
