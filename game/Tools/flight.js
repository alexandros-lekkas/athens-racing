// The car off its wheels (Tools/coast.js hands it over and takes it back): one rigid body with four
// sprung wheels, bodywork that meets the ground on its own, and water. No tyre model, no gearbox.
//
//   takeOff(car,world,vz,pitchRate,rollRate,dt)   from the pose the car has, with the motion it has
//   fly(car,world,dt,controls)                 one step; 1 when it stands on its wheels again
//
// Axes: X = route x, Y = up, Z = route y, as three.js draws it. In the car: x forward, y up, z right.
// Everything is per kilogram of car (forces are accelerations, inertias are over the mass).
// The state lives in one object per car, made once: a step allocates nothing.
import {CAR} from './contact.js';
import {Z4} from './z4.js';
import {lockAt} from './rear-drive.js';

const G=9.81,H=Z4.cgHeight,SUB=4;
const RX=CAR.rollInertia,RY=Z4.yawInertia,RZ=CAR.pitchInertia;
const AIR=.5*Z4.airDensity*Z4.dragArea/CAR.mass;
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const wrap=x=>x-2*Math.PI*Math.round(x/(2*Math.PI));

// ---- Wheels ------------------------------------------------------------------
// The same springs as on the road (contact.js CAR). Travel is measured from the car at rest: down to
// where the spring carries nothing, up to the bump stop, then a hard rubber, then the rim.
const BASE=CAR.hubs[0][0]-CAR.hubs[2][0],FRONT=-CAR.hubs[2][0]/BASE;
const K=CAR.spring/CAR.mass,STOP=15*K,RIM=CAR.travel+.06;
const LOAD=[G*FRONT/2,G*FRONT/2,G*(1-FRONT)/2,G*(1-FRONT)/2];
const BUMP=1.25*CAR.damper/CAR.mass,REBOUND=1.6*CAR.damper/CAR.mass,RUBBER=4*CAR.damper/CAR.mass;

// ---- Bodywork ----------------------------------------------------------------
// Where the shell stands proud, measured on Generated/car.glb: bumpers, nose, tail, sills, shoulders,
// screen rail, roll hoops, bonnet and boot. x, y, z in the car from the road under its middle.
const HULL=new Float64Array([
  2.0,.17,-.72, 2.0,.17,.72, -2.1,.24,-.74, -2.1,.24,.74,  2.07,.52,-.55, 2.07,.52,.55, -2.22,.56,-.6, -2.22,.56,.6,
  .8,.13,-.86, .8,.13,.86, -.8,.13,-.86, -.8,.13,.86,  1.5,.7,-.9, 1.5,.7,.9, -1.4,.8,-.91, -1.4,.8,.91,
  .1,1.25,-.55, .1,1.25,.55, -.85,1.18,-.5, -.85,1.18,.5,  1.7,.8,0, -1.9,1.0,0]);
const POINTS=HULL.length/3,SCRAPE=.55,CRUSH=.08;
// ---- Water -------------------------------------------------------------------
// Skin that pushes water: x, y, z, outward normal, area (m²).
const SKIN=new Float64Array([
  1.35,.16,-.45,0,-1,0,1.1, 1.35,.16,.45,0,-1,0,1.1, 0,.14,-.45,0,-1,0,1.2, 0,.14,.45,0,-1,0,1.2, -1.45,.2,-.45,-.1,-.995,0,1.1, -1.45,.2,.45,-.1,-.995,0,1.1,
  2.0,.38,-.45,.94,-.34,0,.5, 2.0,.38,.45,.94,-.34,0,.5,
  1.4,.84,-.4,.17,.985,0,1, 1.4,.84,.4,.17,.985,0,1, .4,1.05,-.4,.5,.866,0,.5, .4,1.05,.4,.5,.866,0,.5,
  -.4,1.2,-.35,0,1,0,.6, -.4,1.2,.35,0,1,0,.6, -1.6,1,-.4,-.1,.995,0,.9, -1.6,1,.4,-.1,.995,0,.9,
  -2.2,.62,-.4,-1,0,0,.55, -2.2,.62,.4,-1,0,0,.55,
  1.05,.5,-.93,0,0,-1,1.3, -1.1,.55,-.93,0,0,-1,1.4, 1.05,.5,.93,0,0,1,1.3, -1.1,.55,.93,0,0,1,1.4]);
const SKINS=SKIN.length/7,RHO=1000/CAR.mass;
// Air it still holds: x, y, z, litres at first, seconds it takes to fill. The engine bay is open below and
// heavy, so it goes first; the boot holds its air longest.
const AIRS=new Float64Array([1.35,.5,-.45,340,.5, 1.35,.5,.45,340,.5, 0,.55,-.45,680,.8, 0,.55,.45,680,.8, -1.5,.62,-.45,560,1.15, -1.5,.62,.45,560,1.15]);
const CELLS=AIRS.length/5,LEFT=.07,FLOOD=.8;   // share that never fills; seconds afloat before it pours in
export const UNDER=4.5;                          // s in the water before the car is put back

// What one step works with, shared by all cars (a step runs to its end before the next car's).
const g0=new Float64Array(5),r0=new Float64Array(5);
const at=new Float64Array(4*(POINTS+4)),slope=new Float64Array(2*(POINTS+4)),sea=new Uint8Array(POINTS+4);
const J=new Float64Array(6),k0=new Float64Array(3);

export class Flight{
  constructor(){
    this.p=new Float64Array(3);this.v=new Float64Array(3);this.q=new Float64Array(4);this.w=new Float64Array(3);
    this.R=new Float64Array(9);this.I=new Float64Array(6);
    this.x=new Float64Array(4);this.sunk=new Float64Array(4);
    this.lift=new Float64Array(4);          // the wheels' travel, as contact.js ride.lift
    this.air=new Float64Array(CELLS);this.dry=new Float64Array(3);
    this.spin=new Float64Array(3);          // world turn rate, for drawing between two steps
    this.euler=new Float64Array(3);         // yaw, pitch, roll as drawn, continuous
    this.entry={speed:0,down:0,x:0,y:0,yaw:0};
    // What the camera, the sound and the effects read as pose().air.
    // touch: share of the wheels on the ground; scrape: the bodywork slides on it, 0 to 1; climb: m/s upwards.
    this.out={touch:0,scrape:0,climb:0,along:0,tilt:0,x:0,y:0,z:0,spin:this.spin,time:0,
      ground:new Float64Array(4),down:new Uint8Array(4)};
  }
}

// Point and heading of the route at a station, as Drive.at() without a new object.
function route(car,s){
  s=clamp(s,0,car.length);
  const k=car.knots;let lo=0,hi=k.length-1;
  while(hi-lo>1){const mid=(hi+lo)>>1;if(k[mid].s<s)lo=mid;else hi=mid;}
  const a=k[lo],b=k[hi],t=(s-a.s)/(b.s-a.s);
  r0[0]=a.x+(b.x-a.x)*t;r0[1]=a.y+(b.y-a.y)*t;r0[2]=a.z+(b.z-a.z)*t;
  r0[3]=a.yaw+wrap(b.yaw-a.yaw)*t;r0[4]=a.grade+(b.grade-a.grade)*t;
}
// Put the car's station, offset and heading at a world point. Where the route folds over inside a tight bend
// the station gains no more than it may on the road (twice the way driven).
function place(car,x,z,yaw,from,most){
  let s=car.s,d=0;
  for(let i=0;i<5;i++){
    route(car,s);
    d=(x-r0[0])*Math.cos(r0[3])+(z-r0[1])*Math.sin(r0[3]);
    if(Math.abs(d)<1e-7)break;
    s=clamp(s+d,Math.max(0,from-most),Math.min(car.length,from+most));
  }
  route(car,s);
  const c=Math.cos(r0[3]),n=Math.sin(r0[3]);
  car.s=s;car.offset=(z-r0[1])*c-(x-r0[0])*n;car.relativeYaw=wrap(yaw-r0[3]);
  // Where that is, for a point the station could not follow.
  k0[0]=r0[0]-car.offset*n;k0[1]=r0[1]+car.offset*c;
}

// The ground at a world point: g0 = height (-Infinity over the sea), its slope along x and z. The road and
// the verge are the route's own height, the hillside is the terrain, as Tools/coast.js mixes them.
const f0={x:0,y:0,z:0,tx:1,ty:0,w:0,i:0,t:0};
let wet0=false;
function height(world,car,x,z){
  const along=(x-f0.x)*f0.tx+(z-f0.y)*f0.ty,u=(z-f0.y)*f0.tx-(x-f0.x)*f0.ty,road=f0.z+along*f0.grade;
  const out=Math.abs(u)-f0.w;wet0=false;
  if(out<=.5)return road;
  const h=world.terrain(x,z),seaward=(world.seaSide??1)*u;
  if(h<=0&&(h!==-1||seaward>=f0.shore-2)){wet0=true;return -Infinity;}
  if(h===-1)return road;
  return road+(h-road)*Math.min(1,(out-.5)/2);
}
const calm=(a,b)=>a*b<=0||!(Math.abs(a)<1e9&&Math.abs(b)<1e9)?0:Math.abs(a)<Math.abs(b)?a:b;
function ground(world,car,x,z,y){
  const h=height(world,car,x,z),wet=wet0;
  g0[0]=h;g0[1]=g0[2]=0;
  // The smaller of the two sides' slopes: flat right up to an edge, steep only on the face itself.
  if(y<h+.6){const e=.2;
    g0[1]=calm((height(world,car,x+e,z)-h)/e,(h-height(world,car,x-e,z))/e);
    g0[2]=calm((height(world,car,x,z+e)-h)/e,(h-height(world,car,x,z-e))/e);
  }
  wet0=wet;
}

const CALM=25; // 1/s: how fast a turn dies in a low hop
// Rotation from the drawn angles (three.js order YXZ), and back, on the turn nearest the last one.
function fromEuler(F,yaw,pitch,roll){
  const y=-yaw/2,x=roll/2,z=pitch/2,c1=Math.cos(x),c2=Math.cos(y),c3=Math.cos(z),s1=Math.sin(x),s2=Math.sin(y),s3=Math.sin(z),q=F.q;
  q[0]=s1*c2*c3+c1*s2*s3;q[1]=c1*s2*c3-s1*c2*s3;q[2]=c1*c2*s3-s1*s2*c3;q[3]=c1*c2*c3+s1*s2*s3;
  F.euler[0]=yaw;F.euler[1]=pitch;F.euler[2]=roll;
}
const near=(a,b)=>a+2*Math.PI*Math.round((b-a)/(2*Math.PI));
function toEuler(F){
  const R=F.R,E=F.euler,sx=clamp(-R[5],-1,1);
  let roll=Math.asin(sx),yaw=E[0],pitch=E[1];
  if(Math.abs(sx)<.99999){yaw=-Math.atan2(R[2],R[8]);pitch=Math.atan2(R[3],R[4]);}
  // Two sets of angles draw the same car: past 90 degrees of roll the other one keeps the heading.
  const y1=near(yaw,E[0]),p1=near(pitch,E[1]),r1=near(roll,E[2]);
  const y2=near(yaw+Math.PI,E[0]),p2=near(pitch+Math.PI,E[1]),r2=near(Math.PI-roll,E[2]);
  const one=Math.abs(y1-E[0])+Math.abs(p1-E[1])+Math.abs(r1-E[2]),two=Math.abs(y2-E[0])+Math.abs(p2-E[1])+Math.abs(r2-E[2]);
  if(two<one){E[0]=y2;E[1]=p2;E[2]=r2;}else{E[0]=y1;E[1]=p1;E[2]=r1;}
}
// The matrix (rows) and the inverse inertia in the world.
function turned(F){
  const q=F.q,R=F.R,I=F.I,x=q[0],y=q[1],z=q[2],w=q[3];
  R[0]=1-2*(y*y+z*z);R[1]=2*(x*y-z*w);R[2]=2*(x*z+y*w);
  R[3]=2*(x*y+z*w);R[4]=1-2*(x*x+z*z);R[5]=2*(y*z-x*w);
  R[6]=2*(x*z-y*w);R[7]=2*(y*z+x*w);R[8]=1-2*(x*x+y*y);
  const a=1/RX,b=1/RY,c=1/RZ;
  I[0]=a*R[0]*R[0]+b*R[1]*R[1]+c*R[2]*R[2];I[1]=a*R[0]*R[3]+b*R[1]*R[4]+c*R[2]*R[5];I[2]=a*R[0]*R[6]+b*R[1]*R[7]+c*R[2]*R[8];
  I[3]=a*R[3]*R[3]+b*R[4]*R[4]+c*R[5]*R[5];I[4]=a*R[3]*R[6]+b*R[4]*R[7]+c*R[5]*R[8];I[5]=a*R[6]*R[6]+b*R[7]*R[7]+c*R[8]*R[8];
}
// An impulse (per kg) at an arm from the centre of mass.
function push(F,rx,ry,rz,jx,jy,jz){
  const v=F.v,w=F.w,I=F.I,tx=ry*jz-rz*jy,ty=rz*jx-rx*jz,tz=rx*jy-ry*jx;
  v[0]+=jx;v[1]+=jy;v[2]+=jz;
  w[0]+=I[0]*tx+I[1]*ty+I[2]*tz;w[1]+=I[1]*tx+I[3]*ty+I[4]*tz;w[2]+=I[2]*tx+I[4]*ty+I[5]*tz;
}
// How easily the point at an arm gives along a direction: its share of 1/mass.
function give(F,rx,ry,rz,nx,ny,nz){
  const I=F.I,tx=ry*nz-rz*ny,ty=rz*nx-rx*nz,tz=rx*ny-ry*nx;
  return 1+tx*(I[0]*tx+I[1]*ty+I[2]*tz)+ty*(I[1]*tx+I[3]*ty+I[4]*tz)+tz*(I[2]*tx+I[4]*ty+I[5]*tz);
}

// The car leaves the ground: c holds the height and the lean it is drawn with.
export function takeOff(car,world,vz,pitchRate,rollRate,dt=0){
  const F=car.flight??=new Flight(),c=car.coast,R=F.R;
  route(car,car.s);
  const yaw=r0[3]+car.relativeYaw,cy=Math.cos(yaw),sy=Math.sin(yaw);
  const x=r0[0]-car.offset*Math.sin(r0[3]),z=r0[1]+car.offset*Math.cos(r0[3]);
  fromEuler(F,yaw,c.pitch,-c.roll);turned(F);
  F.p[0]=x+R[1]*H;F.p[1]=c.z+R[4]*H;F.p[2]=z+R[7]*H;
  const run=Math.hypot(car.speed,car.lateral),part=run>1?1/Math.hypot(1,vz/run):1;
  car.speed*=part;car.lateral*=part;car.wheelSpeed*=part;vz*=part;
  F.v[0]=car.speed*cy-car.lateral*sy;F.v[1]=vz;F.v[2]=car.speed*sy+car.lateral*cy;
  // Yaw about the upright, pitch about the car's own right, roll about its nose.
  F.w[0]=-rollRate*cy+pitchRate*-sy;F.w[1]=-car.yawRate;F.w[2]=-rollRate*sy+pitchRate*cy;
  c.z+=vz*dt;F.p[1]+=vz*dt;
  F.x.fill(0);F.sunk.fill(-1);F.air.fill(0);
  for(let i=0;i<4;i++)F.lift[i]=car.ride?clamp(car.ride.lift[i],-LOAD[i]/K,CAR.travel):0;
  F.front=car.speed/CAR.tyre;F.s=car.s;F.time=F.calmTime=F.stood=F.over=F.bangTime=F.bang=0;F.quiet=9;F.touch=F.scraped=0;
  F.out.time=0;F.top=F.p[1];
  c.airborne=true;c.high=9;
  world.pose(car,car.prior);
  report(F);
}

// Remember the hardest knock of a landing. dv: the speed taken there; n: the push on the car, in the world.
function knock(F,dv,lx,ly,lz,nx,ny,nz,body){
  if(dv<=F.bang||F.quiet<.3&&dv<1.6*F.last)return;
  const R=F.R;
  F.bang=dv;F.bx=lx;F.bz=lz;F.by=ly;F.body=body;
  F.nx=R[0]*nx+R[3]*ny+R[6]*nz;F.ny=R[1]*nx+R[4]*ny+R[7]*nz;F.nz=R[2]*nx+R[5]*ny+R[8]*nz;
}
// One landing is one hit: its hardest knock within a twentieth of a second.
function land(car,world,F,dt){
  F.quiet+=dt;
  if(!(F.bang>.8)){F.bang=0;return;}
  F.bangTime+=dt;
  if(F.bangTime<.05)return;
  const W=world.world??world,R=F.R,dv=F.bang,x=F.bx,y=F.by-H,z=F.bz,sunk=car.coast.wet>0;
  if(!sunk)W.impact(car,F.body?'wall':'kerb',dv,F.p[0]+R[0]*x+R[1]*y+R[2]*z,F.p[2]+R[6]*x+R[7]*y+R[8]*z,F.p[1]+R[3]*x+R[4]*y+R[5]*z,F.body?'ground':'kerb');
  else car.shake=Math.max(car.shake,clamp(dv/14,0,1));
  if(dv>=3)W.damage(car,dv,x,z,F.nx,F.nz,sunk?'water':'ground',0,F.ny);
  F.last=dv;F.quiet=F.bang=F.bangTime=0;
}

function wheels(F,car,h,controls){
  const R=F.R,p=F.p,v=F.v,w=F.w,ux=R[1],uy=R[4],uz=R[7];
  const brake=clamp(+controls?.brake||0,0,1),hand=!!controls?.handbrake;
  let touch=0;
  for(let i=0;i<4;i++){
    const hub=CAR.hubs[i],lx=hub[0],lz=hub[1],k=POINTS+i;
    const ax=R[0]*lx+R[1]*-H+R[2]*lz,ay=R[3]*lx+R[4]*-H+R[5]*lz,az=R[6]*lx+R[7]*-H+R[8]*lz;
    const sx=slope[2*k],sz=slope[2*k+1],hgt=at[4*k+1]+sx*(p[0]+ax-at[4*k])+sz*(p[2]+az-at[4*k+2]);
    const l=1/Math.sqrt(1+sx*sx+sz*sz),nx=-sx*l,ny=l,nz=-sz*l,lean=ux*nx+uy*ny+uz*nz;
    const droop=-LOAD[i]/K;
    let x=droop;
    if(hgt>-1e9&&lean>.35)x=(hgt-p[1]-ay)*ny/lean;
    // What the smoothed pose on the hillside had it sunk in by is no compressed spring.
    if(F.sunk[i]<0)F.sunk[i]=Math.max(0,x-CAR.travel*.5);
    F.sunk[i]*=1-4*h;x-=F.sunk[i];
    if(x>.55)x=droop;   // a step taller than the wheel: the bodywork meets it
    if(x<=droop){F.out.down[i]=0;F.x[i]=droop;F.lift[i]+=clamp(droop-F.lift[i],-2.2*h,2.2*h);continue;}
    touch++;F.out.down[i]=1;
    // The arm to the tyre's foot on the ground.
    const fx=ax+ux*x,fy=ay+uy*x,fz=az+uz*x;
    let vx=v[0]+w[1]*fz-w[2]*fy,vy=v[1]+w[2]*fx-w[0]*fz,vz=v[2]+w[0]*fy-w[1]*fx;
    const into=-(vx*nx+vy*ny+vz*nz),spring=Math.min(x,RIM);
    let N=LOAD[i]+K*spring+(into>0?BUMP:REBOUND)*into;
    if(spring>CAR.travel)N+=STOP*(spring-CAR.travel)+Math.max(0,RUBBER*into);
    N=Math.max(0,N)*h;
    const soft=give(F,fx,fy,fz,nx,ny,nz);
    if(x>RIM){
      // On the rim: no spring left, and no bounce either.
      N=Math.max(N,into/soft);
      p[0]+=nx*.1*(x-RIM);p[1]+=ny*.1*(x-RIM);p[2]+=nz*.1*(x-RIM);
    }else N=Math.min(N,Math.max(LOAD[i]*h*6,into/soft));
    if(x>CAR.travel&&into>1)knock(F,into,lx,0,lz,nx,ny,nz,false);
    push(F,fx,fy,fz,nx*N,ny*N,nz*N);
    F.N+=N;
    F.x[i]=x;F.lift[i]=clamp(x,droop,CAR.travel+.02);
    // The tyre across and along the ground.
    const steer=i<2?car.steer:0,cs=Math.cos(steer),sn=Math.sin(steer);
    let dx=R[0]*cs+R[2]*sn,dy=R[3]*cs+R[5]*sn,dz=R[6]*cs+R[8]*sn;
    const d=dx*nx+dy*ny+dz*nz;dx-=d*nx;dy-=d*ny;dz-=d*nz;
    const m=1/(Math.hypot(dx,dy,dz)||1);dx*=m;dy*=m;dz*=m;
    const ox=ny*dz-nz*dy,oy=nz*dx-nx*dz,oz=nx*dy-ny*dx;
    vx=v[0]+w[1]*fz-w[2]*fy;vy=v[1]+w[2]*fx-w[0]*fz;vz=v[2]+w[0]*fy-w[1]*fx;
    const along=vx*dx+vy*dy+vz*dz,side=vx*ox+vy*oy+vz*oz,grip=1.05*(car.groundGrip?.[i<2?0:1]??1)*N;
    let a=-.35*side/give(F,fx,fy,fz,ox,oy,oz);
    const hold=brake>0?brake:hand&&i>1?1:0;
    let b=clamp(-.35*along/give(F,fx,fy,fz,dx,dy,dz),-(hold+.03)*grip,(hold+.03)*grip);
    const most=Math.hypot(a,b);if(most>grip){a*=grip/most;b*=grip/most;}
    push(F,fx,fy,fz,a*ox+b*dx,a*oy+b*dy,a*oz+b*dz);
    // It takes up the ground's speed, or stands still under the brake.
    const roll=hold>.5?0:along;
    if(i<2)F.front+=(roll/CAR.tyre-F.front)*Math.min(1,30*h);else car.wheelSpeed+=(roll-car.wheelSpeed)*Math.min(1,30*h);
  }
  return touch;
}

function bodywork(F,h){
  const R=F.R,p=F.p,v=F.v,w=F.w;
  let touch=0,outX=0,outZ=0;
  for(let pass=0;pass<2;pass++)for(let k=0;k<POINTS;k++){
    if(!(at[4*k+3]<1.2))continue;   // far above the ground this step
    const lx=HULL[3*k],ly=HULL[3*k+1]-H,lz=HULL[3*k+2];
    const ax=R[0]*lx+R[1]*ly+R[2]*lz,ay=R[3]*lx+R[4]*ly+R[5]*lz,az=R[6]*lx+R[7]*ly+R[8]*lz;
    const sx=slope[2*k],sz=slope[2*k+1],deep=at[4*k+1]+sx*(p[0]+ax-at[4*k])+sz*(p[2]+az-at[4*k+2])-p[1]-ay;
    if(!(deep>0))continue;
    const l=1/Math.sqrt(1+sx*sx+sz*sz);
    let nx=-sx*l,ny=l,nz=-sz*l,into=deep*l,face=false;
    if(into>.45){face=true;
      // Inside a step or a face: out the way the car's middle is, not up over it.
      const r=Math.hypot(ax,az)||1;nx=-ax/r;ny=0;nz=-az/r;into=.05;
    }
    if(!pass)touch=1;
    const vx=v[0]+w[1]*az-w[2]*ay,vy=v[1]+w[2]*ax-w[0]*az,vz=v[2]+w[0]*ay-w[1]*ax,vn=vx*nx+vy*ny+vz*nz;
    if(!pass){
      // All the points inside a face push it out together, at a walking pace.
      const q=face?Math.max(0,.0015-outX*nx-outZ*nz):.12*into;
      if(face){outX+=nx*q;outZ+=nz*q;}
      p[0]+=nx*q;p[1]+=ny*q;p[2]+=nz*q;
    }
    if(vn>=0)continue;
    if(vn<-1)knock(F,-vn,lx,ly+H,lz,nx,ny,nz,true);
    const j=-(1+(vn<-1.5?CRUSH:0))*vn/give(F,ax,ay,az,nx,ny,nz);
    push(F,ax,ay,az,nx*j,ny*j,nz*j);
    // Metal over earth.
    const ux=v[0]+w[1]*az-w[2]*ay,uy=v[1]+w[2]*ax-w[0]*az,uz=v[2]+w[0]*ay-w[1]*ax,un=ux*nx+uy*ny+uz*nz;
    const tx=ux-un*nx,ty=uy-un*ny,tz=uz-un*nz,t=Math.hypot(tx,ty,tz);
    if(t<1e-6)continue;
    const f=Math.min(SCRAPE*j,t/give(F,ax,ay,az,tx/t,ty/t,tz/t))/t;
    push(F,ax,ay,az,-tx*f,-ty*f,-tz*f);
  }
  return touch;
}

// Floating, filling and pushing through the water at height 0. Returns how much of the car's air is under.
function water(F,h){
  const R=F.R,p=F.p,v=F.v,w=F.w;
  let under=0,all=0;
  for(let k=0;k<CELLS;k++){
    const lx=AIRS[5*k],ly=AIRS[5*k+1]-H,lz=AIRS[5*k+2],litres=AIRS[5*k+3];
    const ax=R[0]*lx+R[1]*ly+R[2]*lz,ay=R[3]*lx+R[4]*ly+R[5]*lz,az=R[6]*lx+R[7]*ly+R[8]*lz;
    const share=clamp(.5-(p[1]+ay)/.9,0,1);
    all+=litres;under+=share*litres;
    if(!share)continue;
    F.air[k]+=share*h;
    const left=LEFT+(1-LEFT)*Math.exp(-Math.max(0,F.air[k]-FLOOD*(k<2?.35:k<4?.8:1))/AIRS[5*k+4]);
    push(F,ax,ay,az,0,litres*.001*RHO*G*share*left*h,0);
  }
  for(let k=0;k<SKINS;k++){
    const o=7*k,lx=SKIN[o],ly=SKIN[o+1]-H,lz=SKIN[o+2],mx=SKIN[o+3],my=SKIN[o+4],mz=SKIN[o+5];
    const ax=R[0]*lx+R[1]*ly+R[2]*lz,ay=R[3]*lx+R[4]*ly+R[5]*lz,az=R[6]*lx+R[7]*ly+R[8]*lz;
    const share=clamp(.5-(p[1]+ay)/.3,0,1);
    if(!share)continue;
    const nx=R[0]*mx+R[1]*my+R[2]*mz,ny=R[3]*mx+R[4]*my+R[5]*mz,nz=R[6]*mx+R[7]*my+R[8]*mz;
    const vx=v[0]+w[1]*az-w[2]*ay,vy=v[1]+w[2]*ax-w[0]*az,vz=v[2]+w[0]*ay-w[1]*ax,vn=vx*nx+vy*ny+vz*nz;
    if(vn<=0)continue;
    const j=Math.min(RHO*SKIN[o+6]*share*(.5*vn*vn+.4*vn)*h,.3*vn/give(F,ax,ay,az,nx,ny,nz));
    if(vn>3&&F.wetTime<.25)knock(F,Math.min(vn,j/h/12),lx,ly+H,lz,-nx,-ny,-nz,true);
    push(F,ax,ay,az,-nx*j,-ny*j,-nz*j);
  }
  // Skin friction and everything too small to have a face of its own.
  const wet=under/all,d=Math.exp(-(.5+.05*Math.hypot(v[0],v[1],v[2]))*wet*h),e=Math.exp(-.9*wet*h);
  v[0]*=d;v[1]*=d;v[2]*=d;w[0]*=e;w[1]*=e;w[2]*=e;
  return wet;
}

function report(F){
  const O=F.out,v=F.v;
  O.touch=F.touch;O.climb=v[1];O.along=Math.hypot(v[0],v[2]);O.tilt=Math.acos(clamp(F.R[4],-1,1));
  O.x=F.p[0];O.y=F.p[2];O.z=F.p[1];
  O.scrape=F.scraped?clamp(O.along/12,0,1):0;
  F.spin.set(F.w);
}

export function fly(car,world,dt,controls){
  const F=car.flight,c=car.coast,R=F.R,p=F.p,v=F.v,w=F.w;
  F.time+=dt;F.out.time=F.time;
  // The road under the car, for the ground at its wheels and corners.
  world.frame(car.s,f0);
  f0.grade=(route(car,car.s),r0[4]);f0.shore=world.shore?.[world.index(car.s)];
  // The body comes to rest on its springs, the hands stay on the wheel.
  const ease=Math.exp(-6*dt);
  car.heave*=ease;car.bodyPitch*=ease;car.bodyRoll*=ease;car.heaveRate=car.pitchRate=car.rollRate=0;
  const lock=lockAt(Math.abs(car.speed)),want=clamp((+controls?.steer||0)+(+controls?.keySteer||0),-1,1)*lock;
  car.steerCommand+=clamp(want-car.steerCommand,-1.5*dt,1.5*dt);car.steerAssist*=Math.exp(-5*dt);car.steer=car.steerCommand+car.steerAssist;
  const gas=c.wet?0:clamp(+controls?.throttle||0,0,1);
  let low=Infinity,open=0,clear=99;
  for(let k=0;k<POINTS+4;k++){
    const i=k-POINTS,lx=i<0?HULL[3*k]:CAR.hubs[i][0],ly=(i<0?HULL[3*k+1]:0)-H,lz=i<0?HULL[3*k+2]:CAR.hubs[i][1];
    const x=p[0]+R[0]*lx+R[1]*ly+R[2]*lz,y=p[1]+R[3]*lx+R[4]*ly+R[5]*lz,z=p[2]+R[6]*lx+R[7]*ly+R[8]*lz;
    ground(world,car,x,z,y);
    at[4*k]=x;at[4*k+1]=g0[0];at[4*k+2]=z;at[4*k+3]=y-g0[0];slope[2*k]=g0[1];slope[2*k+1]=g0[2];
    if(wet0)open++;else if(y-g0[0]<clear)clear=y-g0[0];
    if(i>=0)F.out.ground[i]=g0[0];
    if(y<low)low=y;
  }
  // Fallen in behind the ground (a hole in the mesh, a cliff's foot): up again, without speed.
  const middle=height(world,car,p[0],p[2]);
  if(!wet0&&p[1]<middle-.3){p[1]=middle+.2;if(v[1]<0)v[1]=0;}
  const h=dt/SUB,x0=p[0],z0=p[2];
  let scraped=0,wheelsDown=0,under=0;
  F.N=0;
  if(!c.wet)F.dry.set(v);
  F.wetTime=c.wet;
  // A hop is no fall: with the ground close under its middle and its wheels below it, the car hardly turns,
  // until it is well below its highest point or was hit hard.
  F.top=Math.max(F.top,p[1]);
  const calm=c.wet||wet0?0:CALM*clamp(1.2-(p[1]-H-middle),0,1)*clamp(1.6-F.top+p[1],0,1);
  for(let n=0;n<SUB;n++){
    v[1]-=G*h;
    const drag=1-AIR*Math.hypot(v[0],v[1],v[2])*h,still=1-.12*h;
    v[0]*=drag;v[1]*=drag;v[2]*=drag;w[0]*=still;w[1]*=still;w[2]*=still;
    // A turning body keeps its spin about the axis it chose, and tumbles about the middle one.
    const a=R[0]*w[0]+R[3]*w[1]+R[6]*w[2],b=R[1]*w[0]+R[4]*w[1]+R[7]*w[2],d=R[2]*w[0]+R[5]*w[1]+R[8]*w[2];
    const da=(RY-RZ)/RX*b*d*h,db=(RZ-RX)/RY*d*a*h,dd=(RX-RY)/RZ*a*b*h;
    w[0]+=R[0]*da+R[1]*db+R[2]*dd;w[1]+=R[3]*da+R[4]*db+R[5]*dd;w[2]+=R[6]*da+R[7]*db+R[8]*dd;
    wheelsDown=wheels(F,car,h,controls);
    scraped|=bodywork(F,h);
    if(open&&low<.5)under=water(F,h);
    if(calm){const k=1-calm*h*clamp((R[4]-.5)/.3,0,1);w[0]*=k;w[2]*=k;}
    const spin=Math.hypot(w[0],w[1],w[2]);
    if(spin>11){const k=11/spin;w[0]*=k;w[1]*=k;w[2]*=k;}
    p[0]+=v[0]*h;p[1]+=v[1]*h;p[2]+=v[2]*h;
    const q=F.q,x=q[0],y=q[1],z=q[2],o=q[3],e=h/2;
    q[0]+=e*(w[0]*o+w[1]*z-w[2]*y);q[1]+=e*(w[1]*o+w[2]*x-w[0]*z);q[2]+=e*(w[2]*o+w[0]*y-w[1]*x);q[3]+=e*(-w[0]*x-w[1]*y-w[2]*z);
    const l=1/Math.hypot(q[0],q[1],q[2],q[3]);q[0]*=l;q[1]*=l;q[2]*=l;q[3]*=l;
    turned(F);
  }
  // Wheels in the air keep turning; the engine spins the rear pair up.
  if(!wheelsDown){
    F.front*=1-.1*dt;
    if(controls?.brake>0||controls?.handbrake)car.wheelSpeed*=Math.exp(-12*dt);
    else car.wheelSpeed+=(gas*gas*22-.25*car.wheelSpeed)*dt*(gas&&car.wheelSpeed>55?0:1);
  }
  for(let i=0;i<4;i++){const W=car.wheels[i];W.roll=wrap(W.roll+(i<2?F.front:car.wheelSpeed/CAR.tyre)*dt);W.steer=i<2?car.steer:0;}
  F.touch=wheelsDown/4;
  toEuler(F);
  const yaw=F.euler[0];
  let cy=Math.cos(yaw),sy=Math.sin(yaw);
  car.speed=v[0]*cy+v[2]*sy;car.lateral=v[2]*cy-v[0]*sy;car.yawRate=clamp(-w[1],-8,8);
  const s0=F.s,most=2*Math.hypot(p[0]-x0,p[2]-z0)+.05;
  place(car,p[0],p[2],yaw,s0,most);
  p[0]=k0[0];p[2]=k0[1];
  // Walls, houses, trees, rails: a hit is taken by the body at the height it was hit.
  if(!c.wet){
    c.high=9;c.z=low;   // what it clears: contact.js compares this with the height of what stands there
    const v0=car.speed,l0=car.lateral,r0_=car.yawRate,a=p[0],b=p[2],wheel=car.wheelSpeed;
    world.step(car,dt,car.prior);
    if(!car.coast)return 0;
    const ds=car.speed-v0,dl=car.lateral-l0;
    if(ds||dl||car.yawRate!==r0_){
      const jx=ds*cy-dl*sy,jz=ds*sy+dl*cy,B=car.lastContact;
      v[0]+=jx;v[2]+=jz;w[1]-=car.yawRate-r0_;
      if(Math.hypot(ds,dl)>3)F.top=1e9;
      if(B&&B.top<Infinity&&Number.isFinite(B.base)){
        // Something lower than its middle trips it.
        const arm=clamp(B.base+B.top-p[1],-H,0)*.6;
        w[0]+=F.I[0]*arm*jz-F.I[2]*arm*jx;w[2]+=F.I[2]*arm*jz-F.I[5]*arm*jx;
      }
      car.wheelSpeed=wheel;
    }
    world.pose(car,car.prior);
    p[0]=car.prior.x;p[2]=car.prior.y;
    // Come down onto a wall it had been clearing, it is inside: out again little by little, never at once.
    const px=p[0]-a,pz=p[2]-b,far=Math.hypot(px,pz),near=Math.hypot(a-x0,b-z0)+.03;
    if(far>near){
      p[0]=a+px*near/far;p[2]=b+pz*near/far;
      place(car,p[0],p[2],yaw,car.s,far+.05);
      world.pose(car,car.prior);
    }
  }else{car.impact.age+=dt;car.shake*=Math.exp(-dt/.35);car.inContact=car.onEdge=false;car.lastContact=null;}
  land(car,world,F,dt);
  const out=Math.abs(car.offset)-f0.w,seaward=(world.seaSide??1)*car.offset;
  // From the middle back to the point on the road under it, which is what the pose is.
  place(car,p[0]-R[1]*H,p[2]-R[7]*H,yaw,F.s=car.s,.6);
  c.z=p[1]-R[4]*H;c.vz=v[1];c.pitch=F.euler[1];c.roll=-F.euler[2];
  car.lift+=(Math.min(2,F.N/dt/G)-car.lift)*(1-Math.exp(-dt/.05));
  car.accel=car.slip=car.rearSlip=car.lockup=0;
  const drift=wheelsDown>1&&car.speed>3?Math.atan2(car.lateral,car.speed):0;
  car.frontSlipAngle=car.rearSlipAngle=drift;
  F.scraped=scraped;c.high=Math.max(0,clear);
  report(F);
  // Into the water: from the first of it that carries the car.
  if(!c.wet&&under>.06){
    c.wet=dt;
    const E=F.entry,V=F.dry;
    E.speed=Math.hypot(V[0],V[2]);E.down=Math.max(0,-V[1]);E.x=p[0];E.y=p[2];E.yaw=yaw;
    car.shake=Math.max(car.shake,clamp((E.speed*.35+E.down)/14,.15,1));
  }else if(c.wet){
    c.wet+=dt;
    if(c.wet>=UNDER)world.recover(car);
    return 0;
  }
  // Off the map, as on the wheels (Tools/coast.js).
  if(!open){
    const hm=world.terrain(p[0],p[2]);
    if(hm===-1&&out>10||seaward<0&&out>55){world.recover(car);return 0;}
  }
  // On its roof, its side or hung up on an edge: put back once it has come to rest.
  const slow=Math.hypot(v[0],v[1],v[2]),turn=Math.hypot(w[0],w[1],w[2]);
  F.calmTime=(wheelsDown||scraped)&&slow<.7&&turn<.6?F.calmTime+dt:0;
  F.over=scraped&&R[4]<.5?F.over+dt:Math.max(0,F.over-dt);
  if(F.calmTime>2||F.over>6){world.recover(car);return 0;}
  // All four wheels carry it and it has stopped falling and leaning: the tyres take over.
  let level=true,sink=0;
  for(let i=0;i<4;i++){
    const k=POINTS+i;level&&=F.x[i]>-.6*LOAD[i]/K&&F.x[i]<CAR.travel;
    sink+=(v[1]-slope[2*k]*v[0]-slope[2*k+1]*v[2])/4;
  }
  const rolling=Math.abs(w[0]*cy+w[2]*sy),pitching=Math.abs(w[2]*cy-w[0]*sy);
  F.stood=level&&!open&&R[4]>.7&&Math.abs(sink)<1&&rolling<1.1&&pitching<.9?F.stood+dt:0;
  return F.stood>.02?F.stood>.35?2:1:0;
}
