// The course driven backwards: Lomvarda to Vouliagmeni.
//
// Everything that drives the car (Tools/browser-drive.js, rear-drive.js,
// lap.js, trial.js, practice.js, the warmer) assumes the car travels
// towards increasing station. Rather than teach each of them the other
// direction, the reverse run gets its own route: the same points in the
// opposite order. Its station s' = L − s, its tangent is the original's
// turned by π and its offset is the original's negated, so every world
// position is unchanged and the forward-assuming code works as it is.
//
// The contact world (Tools/contact.js, built once by Tools/colliders.js) is
// indexed by the original stations and sides. ReversedWorld stands in front
// of it: each call converts the car's route-relative fields (s, offset,
// relativeYaw and the laneAt it reads) to the original frame, delegates,
// and converts back. Fields only the world keeps (pinS, pinOffset,
// ride.side, scoredEdge, endFace) stay in the original frame throughout.
// Recovery, the automatic pin exit and the tow are direction-bound (back
// up towards s = 0, runway towards +s, relativeYaw 0, the right lane):
// ReversedWorld runs ContactWorld's own code for them in the reversed
// frame, so they put the car in the reverse lane facing the reverse way.
//
// Usage (Tools/play.js): `const drive=reverseDrive(course,world)` in place
// of the forward Drive set-up, and `drive.route` (reverseCourse) wherever
// the forward course gives start, finish, points or the record id.
import {Drive} from './browser-drive.js';
import {ContactWorld} from './contact.js';

const tau=2*Math.PI;
const wrap=x=>x-tau*Math.round(x/tau);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

// The reversed course, for Drive, trial.js (start, finish, id), the warmer,
// the instruments and the minimap. Points keep their columns: lanes,
// divider and shoulder are symmetric about the centreline.
//
// Start: the grid is the original finish line (10548), so the reverse car
// stands 4 m beyond it facing back, with 440 m of road behind it. Finish:
// the original start line (241), under the start gantry, so the timed
// distance is the same 10,307 m. The run-off is then the 241 m of road
// before the original station 0, with a 40° bend and a single lane each
// way 80-160 m past the line. play.js's post-finish brake (0.8, no steer)
// stops the Z4 on the road from 200 km/h (124 m); from 220 km/h it runs
// wide at the bend after the result is in. Moving the line further in
// does not cure that (a finish at original 440 or 520 also ends against
// the road edge or the median from 220 km/h) and would leave it under no
// gantry, so the cure is a rollout that follows the road (see the report).
export function reverseCourse(course){
  const length=routeLength(course.points);
  return {
    id:(course.id??'10307')+'-reverse',
    reversed:true,
    step:course.step??2,
    length,
    start:length-course.finish,
    finish:length-course.start,
    points:course.points.slice().reverse(),
    // The forward course, for consumers indexed by original station
    // (shore, street, slice, surroundings): map the pose with mirror().
    forwardCourse:course,
  };
}

// Same sum, same order as Tools/contact.js ContactWorld, so the two agree
// on L to the last bit.
export function routeLength(points){
  let s=0;
  for(let i=1;i<points.length;i++)s+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
  return s;
}

// Reverse-frame (s', offset', relativeYaw') to the original frame and back:
// the map is its own inverse.
export const mirror=(length,{s,offset=0,relativeYaw=0})=>({s:length-s,offset:-offset,relativeYaw:wrap(relativeYaw+Math.PI)});

function flip(car,length){
  car.s=length-car.s;
  car.offset=-car.offset;
  car.relativeYaw=wrap(car.relativeYaw+Math.PI);
}

// A ContactWorld seen from the reversed route.
export class ReversedWorld{
  constructor(world,{laneAt}={}){
    this.world=world;
    this.length=world.length;
    // Lane in the reversed frame (positive: right of the reverse driver).
    this.laneAt=laneAt??(s=>Math.max(1.6,world.frame(world.length-s).w-1.75));
    // The same lane in the original frame (negative offset: the original left carriageway).
    this.worldLane=s=>-this.laneAt(this.length-s);
    // The sea is to the reverse driver's left (Tools/coast.js reads this).
    this.seaSide=-1;
    // Side arrays as the reverse driver sees them: [left, right] by original index (frame().i).
    this.limit=[world.limit[1],world.limit[0]];
    this.limitKind=[world.limitKind[1],world.limitKind[0]];
    this.kerbH=[world.kerbH[1],world.kerbH[0]];
    this.kerbW=[world.kerbW[1],world.kerbW[0]];
    this.verge=[world.verge[1],world.verge[0]];
    this.surface=[world.surface[1],world.surface[0]];
    this.recoveries=0;
    this.probe={s:0,offset:0,relativeYaw:0};
  }

  // ------------------------------------------------ read-through state
  get terrain(){return this.world.terrain;}
  get shore(){return this.world.shore;}
  get bodies(){return this.world.bodies;}
  get islands(){return this.world.islands;}
  get marks(){return this.world.marks;}
  get markSerial(){return this.world.markSerial;}
  get events(){return this.world.events;}
  get eventSerial(){return this.world.eventSerial;}
  get eventCount(){return this.world.eventCount;}
  get resetSerial(){return this.world.resetSerial;}
  get stats(){return this.world.stats;}
  get grid(){return this.world.grid;}
  get W(){return this.world.W;}
  get Z(){return this.world.Z;}
  get n(){return this.world.n;}
  get step2(){return this.world.step2;}
  get recoverHits(){return this.world.recoverHits;}
  set recoverHits(v){this.world.recoverHits=v;}
  get recoverPenalty(){return this.world.recoverPenalty;}
  set recoverPenalty(v){this.world.recoverPenalty=v;}

  // ------------------------------------------------ geometry in the reversed frame
  index(s){return this.world.index(this.length-s);}
  frame(s,f){
    const out=this.world.frame(this.length-s,f);
    out.tx=-out.tx;out.ty=-out.ty;
    return out;
  }
  project(x,y,near,out){
    this.world.project(x,y,this.length-near,out);
    out.s=this.length-out.s;out.u=-out.u;
    return out;
  }

  // ------------------------------------------------ car lifecycle
  attach(car){this.world.attach(car);car.world=this;this.car=car;}
  reset(){this.world.reset();}
  clearCar(car){this.world.clearCar(car);}
  repair(car){this.world.repair(car);}

  // Run fn on the car in the original frame. The world's own recovery
  // policies are redirected for the duration: the automatic pin exit
  // (contact.js checkPin) runs in the reversed frame here.
  inWorld(car,fn){
    const W=this.world,own=Object.hasOwn(car,'laneAt'),lane=car.laneAt,L=this.length;
    flip(car,L);
    car.laneAt=this.worldLane;
    // Called with the car in the original frame: turn it back for the
    // reversed-frame policy, and hand results over in the original frame.
    const back=fn=>{
      flip(car,L);
      if(own)car.laneAt=lane;else delete car.laneAt;
      try{return fn();}
      finally{car.laneAt=this.worldLane;flip(car,L);}
    };
    W.pinExit=c=>{const t=back(()=>this.pinExit(c));return t&&{s:L-t.s,offset:-t.offset};};
    W.recover=(c,{s,offset,penalty}={})=>back(()=>this.recover(c,{
      ...(s==null?{}:{s:L-s}),...(offset==null?{}:{offset:-offset}),...(penalty==null?{}:{penalty})}));
    try{return fn(W);}
    finally{
      delete W.pinExit;delete W.recover;
      if(own)car.laneAt=lane;else delete car.laneAt;
      flip(car,L);
    }
  }
  pose(car,out){return this.inWorld(car,W=>W.pose(car,out));}
  step(car,...rest){return this.inWorld(car,W=>W.step(car,...rest));}

  // ------------------------------------------------ the world's policies, reversed
  // ContactWorld's recovery, tow and pin exit, unchanged, run on this
  // object with the car in the reversed frame: they see the reversed
  // route's frame, lane and stations through the primitives below
  // (frame, overlap, islandAt, nearParkedCar), so they back the car up the
  // reverse route, never gain reverse station, check the runway ahead of a
  // reverse driver and leave it in the reverse lane with relativeYaw 0.
  overlap(probe,out){
    const q=this.probe;q.s=this.length-probe.s;q.offset=-probe.offset;q.relativeYaw=wrap(probe.relativeYaw+Math.PI);
    return this.world.overlap(q,out);
  }
  islandAt(x,y,s){return this.world.islandAt(x,y,this.length-s);}
  nearParkedCar(car,radius){
    const q=this.probe;q.s=this.length-car.s;q.offset=-car.offset;q.relativeYaw=wrap(car.relativeYaw+Math.PI);
    return this.world.nearParkedCar(q,radius);
  }
  // Backspace, a tow, the water, the edge of the map, a pin exit: back on
  // the road at walking pace (reverse-frame car and target).
  recover(car,opts){Policy.recover.call(this,car,opts);this.recoveries++;}
  towTarget(car){return Policy.towTarget.call(this,car);}
  pinExit(car){return Policy.pinExit.call(this,car);}
  acrossExit(...a){return Policy.acrossExit.apply(this,a);}
  laneExit(...a){return Policy.laneExit.apply(this,a);}
  lanesFrom(...a){return Policy.lanesFrom.apply(this,a);}
  clearPath(...a){return Policy.clearPath.apply(this,a);}
}
const Policy=ContactWorld.prototype;

// A ready reverse Drive on the course's contact world (or none: the bare
// barrier): its lane, width, grid slot and the reversed course as `route`.
export function reverseDrive(course,world,{DriveClass=Drive}={}){
  const route=reverseCourse(course);
  const P=route.points,step=route.step;
  const row=s=>P[clamp(Math.round(s/step),0,P.length-1)];
  const half=s=>{const [,,,lanes,div]=row(s);return Math.max(3.5,lanes*3.25+div);};
  const drive=new DriveClass(P);
  drive.route=route;
  drive.courseWidth=half;
  // Centre of the reverse carriageway's outermost lane (the original left).
  drive.laneAt=s=>half(s)-(row(s)[5]||0)-1.75;
  drive.startS=route.start-4;
  drive.startOffset=drive.laneAt(drive.startS);
  if(world)drive.attachWorld(new ReversedWorld(world,{laneAt:drive.laneAt}));
  drive.reset();
  return drive;
}
