import * as T from 'three';
import {groundAt} from './course-terrain.js';
import {baked} from './bake.js';
import {floraLibrary} from './course-flora.js';

// The start sequence (owner, 13 December: "a 3 2 1 countdown when the race
// starts, where the camera pans from above"; 14 December: "it does a few weird
// camera angles", "should go from 3rd pov to first person by default, as part
// of the animation sequence").
//
//   const intro=startCamera(scene,obstacles);   obstacles from Tools/look.js
//   intro.prepare(car,yaw)                      at load: sample the path at the grid, lift it clear
//   intro.frame(camera,car,yaw,dt,state,remaining,mode,pad,enabled,hold)   every frame, after the game cameras
//   intro.pose(camera,car,yaw,u,mode)           the pose at u (0 to 1) of the long move, for rehearsals and stills
//   intro.active, intro.outside, intro.enter (0 outside, 1 in the seat), intro.figure (the driver's opacity), intro.beat (3, 2, 1, 0)
//
// One continuous move with no cut, the look held on the car and no roll: on 3
// the camera comes down from high above and behind the start line, on 2 it
// arrives behind the car in the chase position, and on 1 it glides forward
// over the boot and down into the driver's eye, settled before GO, so the run
// starts in first person. If the player's view is the chase camera, the same
// descent ends there instead. The pose is a function of the countdown clock
// (the trial's `remaining`), which runs on drawn frames, so a slow frame
// pauses the move and never skips part of it. A retry (one beat) starts in
// the chase position and only glides into the seat. While `hold` is set the
// camera waits on its first pose (Tools/play.js start gate).
// Poses are car-relative (x forward, y up, z right, on the car's heading).

const clamp=T.MathUtils.clamp;
// A pose: position, aim and field of view.
const X=0,Y=1,Z=2,AX=3,AY=4,AZ=5,FOV=6,N=7;
const key=(x,y,z,ax,ay,az,fov)=>Float64Array.of(x,y,z,ax,ay,az,fov);
// The chase camera at rest (Tools/chase-camera.js framing(0)) and the driver's eye (Tools/play.js OFFSETS[1]), until the live ones are read.
const CHASE=key(-6.55,1.82,0,3.5,.72,0,56),EYE=key(-.765,1.095,-.362,9.2,.35,-.4,48);
// The move's keys and their times as fractions of the three beats. The path is a spline through them in time
// (velocity continuous, at rest at both ends), so the speed along it comes from their spacing.
//  0     high above and behind the start line
//  .30   well down, already on the car's line
//  .55   closing behind the tail, a little above the chase camera
//  .67   the chase position (end of beat 2), still moving
//  .80   over the boot
//  .90   above the head restraint
//  .965  in the driver's eye, where it stays until GO
const HIGH=key(-36,29,-4,1,.72,0,54),DOWN=key(-17,9.4,-1,1,.72,0,54),CLOSE=key(-8.9,2.9,0,2.2,.72,0,55.5);
const BOOT=[-3.3,1.74,-.19],REST=[-1.42,1.47,-.335];
const TIMES=[0,.30,.55,.67,.80,.90,.965],CHASE_AT=3,END=TIMES.at(-1);
// Chase ending: the same descent, slowing all the way into the chase camera.
const NEAR=[-2.35,1.08,0],CHASE_TIMES=[0,.30,.60,.92],CHASE_END=CHASE_TIMES.at(-1);
// Fill `keys` (an array of poses) for an ending at E on a road of the given slope (rise per metre forward).
function keysFor(keys,E,cockpit,slope){
  const set=(i,x,y,z,ax,ay,az,fov)=>{const k=keys[i];k[X]=x;k[Y]=y+slope*Math.max(x,-12);k[Z]=z;k[AX]=ax;k[AY]=ay+slope*Math.min(ax,4);k[AZ]=az;k[FOV]=fov;};
  const mix=(a,b,t)=>a+(b-a)*t;
  set(0,...HIGH);set(1,...DOWN);
  if(!cockpit){
    // Closing on the live chase camera from just behind and above it.
    const k=keys[2];k.set(E);k[X]+=NEAR[0];k[Y]+=NEAR[1];k[AX]=mix(1,E[AX],.55);k[FOV]=mix(54,E[FOV],.7);
    keys[3].set(E);
    return 4;
  }
  set(2,...CLOSE);set(3,...CHASE);
  // Over the boot and above the head restraint, the look swinging from the car to the road ahead.
  const a4=.42,a5=.86;
  set(4,BOOT[0],BOOT[1],BOOT[2],mix(CHASE[AX],E[AX],a4),mix(CHASE[AY],E[AY]-slope*4,a4),mix(0,E[AZ],a4),mix(56,E[FOV],a4));
  set(5,REST[0],REST[1],REST[2],mix(CHASE[AX],E[AX],a5),mix(CHASE[AY],E[AY]-slope*4,a5),mix(0,E[AZ],a5),mix(56,E[FOV],a5));
  keys[6].set(E);
  return 7;
}
// The spline through `n` keys at `times`, evaluated at u: cubic Hermite spans with
// finite-difference velocities (zero at both ends).
function spline(out,keys,times,n,u){
  if(u<=times[0]){out.set(keys[0]);return;}
  if(u>=times[n-1]){out.set(keys[n-1]);return;}
  let i=0;while(u>times[i+1])i++;
  const h=times[i+1]-times[i],s=(u-times[i])/h,s2=s*s,s3=s2*s;
  const h00=2*s3-3*s2+1,h10=s3-2*s2+s,h01=-2*s3+3*s2,h11=s3-s2;
  const a=keys[i],b=keys[i+1];
  for(let k=0;k<N;k++){
    const m0=i===0?0:(b[k]-keys[i-1][k])/(times[i+1]-times[i-1]);
    const m1=i+2>=n?0:(keys[i+2][k]-a[k])/(times[i+2]-times[i]);
    out[k]=h00*a[k]+h10*h*m0+h01*b[k]+h11*h*m1;
  }
}
// The pose at u (0 to 1 of the three beats) for an ending at E. Exported for Tests/clean-start.mjs.
const scratch=Array.from({length:7},()=>new Float64Array(N));
export function startPath(out,u,E,cockpit,slope=0){
  const n=keysFor(scratch,E,cockpit,slope);
  spline(out,scratch,cockpit?TIMES:CHASE_TIMES,n,u);
  return out;
}
export const START_PATH={TIMES,CHASE_TIMES,END,CHASE_END,chaseAt:TIMES[CHASE_AT],CHASE,EYE};

// Species heights and classes from the flora library (was course-flora.js
// floraKinds, removed by the cleanup lane on 13 December).
function floraKinds(){
  return Object.fromEntries(Object.entries(floraLibrary()).map(([k,l])=>[k,{
    cls:['tree','shrub','grass'][l[0].cls],height:l.map(x=>x.height)}]));
}

export function startCamera(scene,world){
  const kinds=floraKinds();
  let plants=null;
  const G=new Float64Array(N),S=new Float64Array(N);
  const P=new T.Vector3(),A=new T.Vector3(),F=new T.Vector3();
  const a=new T.Vector3(),b=new T.Vector3();
  // Lift above the path (metres), sampled along u for the chase and cockpit endings.
  const SAMPLES=240,lift=[new Float32Array(SAMPLES+1),new Float32Array(SAMPLES+1)];
  let prepared=null;
  let active=false,outside=false,close=false,enter=0,figure=1,beat=0,total=0,longest=3,quick=false,last='menu',was=null,counted=0;

  // Car-relative pose ↔ camera.
  function toWorld(out,car,yaw,x,y,z){
    const c=Math.cos(yaw),s=Math.sin(yaw),o=car.position;
    return out.set(o.x+x*c-z*s,o.y+y,o.z+x*s+z*c);
  }
  function read(camera,car,yaw,out){
    const c=Math.cos(yaw),s=Math.sin(yaw),o=car.position;
    const px=camera.position.x-o.x,pz=camera.position.z-o.z;
    out[X]=px*c+pz*s;out[Y]=camera.position.y-o.y;out[Z]=-px*s+pz*c;
    // Aim 10 m along the view: far enough to be stable, near enough to interpolate.
    F.set(0,0,-1).applyQuaternion(camera.quaternion);
    const ax=camera.position.x+F.x*10-o.x,az=camera.position.z+F.z*10-o.z;
    out[AX]=ax*c+az*s;out[AY]=camera.position.y+F.y*10-o.y;out[AZ]=-ax*s+az*c;
    out[FOV]=camera.fov;
  }
  function place(camera,car,yaw,s,up){
    toWorld(P,car,yaw,s[X],s[Y]+up,s[Z]);
    // Never under the ground or the sea, whatever the lift table says.
    const g=groundAt(P.x,P.z);
    const floor=Math.max(.8,g>-.5?g+.3:-Infinity);
    if(P.y<floor&&up>0)P.y=floor;
    toWorld(A,car,yaw,s[AX],s[AY],s[AZ]);
    camera.position.copy(P);
    // No roll: the camera's up is the world's.
    camera.up.set(0,1,0);
    camera.lookAt(A);
    if(camera.fov!==s[FOV]){camera.fov=s[FOV];camera.updateProjectionMatrix();}
  }
  // Road slope along the car's heading, from its attitude (Tools/play.js sets rotation 'YXZ': z is pitch).
  const slopeOf=car=>Math.tan(clamp(car.rotation?.z??0,-.3,.3));

  // ---- Clearance at load -------------------------------------------------------------
  function gatherPlants(){
    plants=[];
    scene.traverse(o=>{if(Array.isArray(o.plants))for(const p of o.plants)plants.push(p);});
  }
  // Height the camera must rise to at a world point to be clear of the
  // ground, the sea, trees and anything solid within 3 m above it.
  function need(p,low){
    let y=p.y;
    const g=groundAt(p.x,p.z);
    y=Math.max(y,1,g>-.5?g+(low?.35:1.2):-Infinity);
    for(let k=0;k<12;k++){
      let moved=false;
      for(const q of near){
        const kind=kinds[q.kind];if(!kind||kind.cls==='grass')continue;
        const h=(kind.height[q.v%kind.height.length]??kind.height[0])*(q.sy??1),dx=p.x-q.x,dz=p.z-q.z,d=Math.hypot(dx,dz);
        // Trees: trunk to the top and the crown from 40% of the height; shrubs: all of it.
        const tree=kind.cls==='tree',top=q.y+h+.6;
        const inCrown=d<q.r+.6&&y<top&&y>(tree?q.y+.4*h-.6:q.y-1);
        const inTrunk=tree&&d<.7&&y<top;
        if(inCrown||inTrunk){y=top;moved=true;}
      }
      if(world){
        a.set(p.x,y+3,p.z);b.set(p.x,y-.3,p.z);
        const f=world.segment(a,b);
        if(f<1){y=a.y-f*3.3+.6;moved=true;}
      }
      if(!moved)break;
    }
    return y-p.y;
  }
  // Extra lift (0 to 14 m) at which a point lifted by `base` sees the car's
  // roof and has nothing solid within 0.7 m round it.
  const roof=new T.Vector3(),SIDE=[[.7,0,0],[-.7,0,0],[0,0,.7],[0,0,-.7],[0,.7,0]];
  function view(p,base,car){
    if(!world)return 0;
    roof.set(car.x,car.y+1.1,car.z);
    for(let extra=0;extra<=14;extra+=.5){
      a.set(p.x,p.y+base+extra,p.z);
      if(world.segment(a,roof)<1)continue;
      let clear=true;
      for(const d of SIDE){b.set(a.x+d[0],a.y+d[1],a.z+d[2]);if(world.segment(a,b)<1){clear=false;break;}}
      if(clear)return extra;
    }
    return 0;
  }
  let near=[];
  // The grid's lift is worked out at pack time (Tools/bake.js); anywhere else it is sampled here.
  function prepare(car,yaw){
    const o=car.position,at=[o.x,o.y,o.z,yaw].map(v=>v.toFixed(3)).join();
    const {report,chase,eye}=baked('start-lift '+at,()=>({report:clearPath(car,yaw),chase:lift[0].slice(),eye:lift[1].slice()}));
    lift[0].set(chase);lift[1].set(eye);
    prepared={x:o.x,z:o.z};
    return report;
  }
  function clearPath(car,yaw){
    if(!plants)gatherPlants();
    const o=car.position,slope=slopeOf(car);
    near=plants.filter(q=>Math.hypot(q.x-o.x,q.z-o.z)<140);
    const out=new Float64Array(N);
    for(const [v,cockpit] of [[0,false],[1,true]]){
      const E=cockpit?EYE:CHASE,req=new Float32Array(SAMPLES+1);
      // Only the descent is checked: from the chase position on, the camera is over the car, which the path's own keys clear.
      const stop=cockpit?TIMES[CHASE_AT]:CHASE_END;
      const pts=[];
      for(let i=0;i<=SAMPLES;i++){
        const u=i/SAMPLES;
        startPath(out,u,E,cockpit,slope);
        const p=toWorld(new T.Vector3(),car,yaw,out[X],out[Y],out[Z]);
        req[i]=u>stop?0:need(p,u>.5);
        // The car stays in view and nothing solid is within arm's reach of the lens.
        if(u<=stop)req[i]+=view(p,req[i],o);
        pts.push(p);
      }
      // The swept path between samples must be clear as well.
      for(let pass=0;pass<20&&world;pass++){
        let changed=false;
        for(let i=0;i<SAMPLES;i++){
          if(i/SAMPLES>stop)continue;
          a.copy(pts[i]);a.y+=req[i];b.copy(pts[i+1]);b.y+=req[i+1];
          if(world.segment(a,b)<1){req[i]+=.5;req[i+1]+=.5;changed=true;}
        }
        if(!changed)break;
      }
      // Smooth: a raised cosine around each requirement, never below it. A
      // smoothed lift can raise a clear sample into a crown above it, so
      // check the lifted path again and repeat until every sample is clear.
      const w=Math.round(.07*SAMPLES),L=lift[v],lifted=new T.Vector3();
      for(let pass=0;pass<12;pass++){
        L.fill(0);
        for(let i=0;i<=SAMPLES;i++){
          if(!(req[i]>0))continue;
          for(let j=Math.max(0,i-w);j<=Math.min(SAMPLES,i+w);j++){
            const k=.5*(1+Math.cos(Math.PI*(j-i)/w));
            L[j]=Math.max(L[j],req[i]*k);
          }
        }
        let more=false;
        for(let i=0;i<=SAMPLES;i++){
          if(i/SAMPLES>stop)continue;
          lifted.copy(pts[i]);lifted.y+=L[i];
          const extra=need(lifted,i/SAMPLES>.5);
          if(extra>.01){req[i]=L[i]+extra;more=true;}
        }
        if(!more)break;
      }
      // Into the chase position and the car on the designed path alone.
      for(let i=0;i<=SAMPLES;i++){const u=i/SAMPLES;L[i]*=1-T.MathUtils.smootherstep(u,stop-.1,stop);}
    }
    return {lifted:[...lift[0]].filter(x=>x>.01).length,maxLift:Math.max(...lift[0],...lift[1]),plants:near.length};
  }
  function liftAt(u,cockpit){
    const L=lift[cockpit?1:0],x=clamp(u,0,1)*SAMPLES,i=Math.min(SAMPLES-1,Math.floor(x)),f=x-i;
    return L[i]+(L[i+1]-L[i])*f;
  }

  // ---- Every frame -------------------------------------------------------------------------
  // The camera at u of the long move, for an ending in the pose the camera has now (the game's own
  // chase or cockpit camera, just placed). Also sets how far into the cabin it is.
  function pose(camera,car,yaw,u,mode){
    const cockpit=mode===1,end=cockpit?END:CHASE_END;
    read(camera,car,yaw,G);
    if(u>=end){
      // Settled: the game's camera, untouched.
      outside=!cockpit;close=true;enter=cockpit?1:0;figure=cockpit?0:1;
      return;
    }
    startPath(S,u,G,cockpit,slopeOf(car));
    place(camera,car,yaw,S,liftAt(u,cockpit));
    if(cockpit){
      // The driver fades as the camera comes over the boot and is gone before it reaches the head restraint.
      const d=Math.hypot(S[X]-G[X],S[Y]-G[Y],S[Z]-G[Z]);
      figure=T.MathUtils.smoothstep(d,.75,2.4);
      enter=1-T.MathUtils.smoothstep(d,.05,1.6);
      outside=d>.3;
    }else{outside=true;enter=0;figure=1;}
    // Near enough to see the mirrors' glass.
    close=S[X]>-14;
  }
  // state, remaining: the trial's. mode: 0 chase, 1 cockpit. Called after the
  // game has placed its camera, which is read as the end pose. Returns true
  // while it owns the camera. `hold`: wait on the first pose (the count has not begun).
  function frame(camera,car,yaw,dt,state,remaining,mode,pad,enabled,hold=false){
    const counting=state==='countdown'||state==='paused'&&last==='countdown';
    if(state!==was){
      // A new countdown: long from the title, short on a retry.
      if(state==='countdown'&&was!=='paused'){
        total=remaining;
        quick=total<longest*.75;
        if(!quick)longest=total;
        active=enabled&&(mode===0||mode===1)&&!(quick&&mode===0);
        if(active&&(!prepared||Math.hypot(prepared.x-car.position.x,prepared.z-car.position.z)>30))prepare(car,yaw);
      }
      // GO: the move ended in the game's camera before the count did, so there is nothing to hand over.
      if(state!=='countdown'&&state!=='paused')active=false;
      if(state!=='paused')last=state;
      was=state;
    }
    const beatLength=longest/3;
    beat=counting&&!hold?clamp(Math.ceil(remaining/beatLength-1e-9),1,3):0;
    if(!active){outside=false;close=true;enter=mode===1?1:0;figure=mode===1?0:1;return false;}
    const cockpit=mode===1;
    // The quick countdown is the tail of the full one: from the chase position into the seat.
    const c=hold?0:clamp(1-remaining/total,0,1);
    const u=quick?TIMES[CHASE_AT]+(END-TIMES[CHASE_AT])*Math.min(1,c/.9):c;
    pose(camera,car,yaw,u,mode);
    return true;
  }
  // The pose at u for a rehearsal draw (Tools/play.js): the flags the frame set are kept.
  function rehearse(camera,car,yaw,u,mode){
    const keep=[outside,enter,figure,close];
    pose(camera,car,yaw,u,mode);
    const now={enter,figure};
    [outside,enter,figure,close]=keep;
    return now;
  }
  return {frame,prepare,pose,rehearse,
    // Lift a point needs to be clear of ground, sea, trees and solids (0 when clear). For tests.
    clearance(x,y,z){if(!plants)gatherPlants();if(!near.length)near=plants.filter(q=>Math.hypot(q.x-x,q.z-z)<200);return need(new T.Vector3(x,y,z),true);},
    // A new run or the menu: the next countdown starts a fresh sequence.
    restart(){was=null;active=false;outside=false;},
    get active(){return active;},get outside(){return outside;},get enter(){return enter;},get close(){return close;},get figure(){return figure;},get beat(){return beat;},
    get quick(){return quick;},get total(){return total;},get lift(){return lift;},
    // For tests: the path's world points for the given end (chase or cockpit), lifted.
    sample(car,yaw,cockpit,n=60){
      const out=new Float64Array(N),E=cockpit?EYE:CHASE,list=[];
      for(let i=0;i<=n;i++){const u=i/n;startPath(out,u,E,cockpit,slopeOf(car));const p=toWorld(new T.Vector3(),car,yaw,out[X],out[Y]+liftAt(u,cockpit),out[Z]);list.push([u,p.x,p.y,p.z]);}
      return list;
    }};
}
