// A driver in the car: real hands and forearms that hold, turn and let go of
// the wheel and reach for the car's switches, and the person they belong to:
// the body is drawn by Tools/driver-figure.js, and moves here with the car
// (leaning in bends and under braking, looking into corners and at the
// mirrors, breathing). Nothing is allocated per frame.
//
//   const person=createDriver(car,{mirrors});          // after the shell is built (Tools/play.js)
//   person.update(pose,dt,{view,steer,mode,events,road}); // every frame, after the Steering rotation is set; road: its heading a second or so on
//
// Axes are the car shell's (GLB): +X forward, +Y up, +Z to the passenger's
// side. The driver sits on the left at z = -.362 (the wheel and eye line).
//
import * as T from 'three';
import {rimAngle} from './gamepad.js';
import {skinMaterial} from './driver-skin.js';
import {driverFigure} from './driver-figure.js';

const V=T.Vector3,Q=T.Quaternion,M=T.Matrix4;
const TAU=Math.PI*2,DEG=Math.PI/180;
const clamp=(x,a,b)=>x<a?a:x>b?b:x;
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
const lerp=(a,b,t)=>a+(b-a)*t;

// --- Car geometry (Art/roadster.py, read from the exported car) -------------
export const CABIN={
 hub:[-.21,.805,-.362],          // Steering pivot; also the wheel centre
 column:[1,-.2,0],               // play.js rotates Steering about this axis
 rim:.1715,rimDepth:.009,        // rim centre-line radius and its offset toward the driver (Art/roadster.py `rim`)
 eye:[-.765,1.095,-.362],        // play.js cockpit camera (OFFSETS[1])
 shoulder:[-.68,.912,.185],      // x, y, half width
 upper:.29,fore:.265,            // upper arm and forearm (shoulder-elbow, elbow-wrist)
 // Reach targets: fingertip point and the direction of the press.
 targets:{
  mode:{at:[-.331,.590,-.060],press:[.25,-1,0],hand:1},       // SPORT on the console bank
  screen:{at:[-.131,.826,-.040],press:[1,-.05,.12],hand:1},   // centre display, left half
  park:{at:[-.452,.598,-.005],press:[.15,-1,0],hand:1,pull:1},// parking brake switch, pulled up
  light:{at:[-.1965,.681,-.604],press:[1,-.3,-.05],hand:-1,via:[-.03,-.07,-.02]}, // light switch left of the column, under the stalk
 },
};
// Rest grip: hand-relative rim angle (0 = quarter to three, +up). The thumbs
// rest on the thumb rests of the M rim, 21 degrees above the spokes.
const REST=(globalThis.__GRIP_REST??3)*DEG,LOW=-99*DEG,HIGH=125*DEG,HARD=26*DEG;
// The real rim section (Art/roadster.py `rim`, the 380 mm wheel: a 37 by 34
// mm section, flatter front and back, swelling into thumb rests about 21
// degrees above both spokes whose inner edge bulges 11 mm into the opening),
// in metres: radial offset from CABIN.rim and depth from CABIN.rimDepth,
// for local rim angle a (0 at 3 o'clock, + up) and section angle phi (0
// outward, + toward the driver).
function thumbSwell(a){const s=Math.asin(clamp(Math.sin(a),-1,1));return Math.exp(-(((s-.37)/.15)**2));}
export function rimSection(a,phi,out){
 const swell=thumbSwell(a),c=Math.cos(phi),s=Math.sin(phi);
 const u=Math.sign(c)*Math.abs(c)**.75,v=Math.sign(s)*Math.abs(s)**.85;
 const radial=18.5*u-11*swell*Math.max(0,-c)**1.2;
 const depth=(17+4*swell*Math.max(0,s))*v;
 out.x=(radial-swell)*.001;out.y=depth*.001;
 return out;
}

// --- Hand dimensions (adult, slim driving glove) -----------------------------
// Hand space: origin at the rim section centre under the palm, X from the
// palm toward the bar (palmar), Y along the bar toward the index finger for
// the left hand (the right hand is mirrored), Z toward the wrist.
const FINGERS=[ // y offset, segment lengths, radius, knuckle offset along Z
 {y:.0250,len:[.041,.025,.020],r:.0082,z:-.002,splay:-.05},
 {y:.0082,len:[.045,.028,.021],r:.0085,z:-.006,splay:-.012},
 {y:-.0084,len:[.042,.027,.020],r:.0080,z:-.003,splay:.025},
 {y:-.0243,len:[.034,.021,.018],r:.0070,z:.004,splay:.07},
];
const WRIST=[-.034,0,.074];       // wrist joint in hand space
const PALM_X=-.035;               // palm centre plane
const FINGER_GAP=.0012;           // air between a finger and the rim
// Rim directions in hand space (x,z): radial outward and toward the driver.
// The palm's place round the rim section: 0 puts it on the outer face (the
// back of the hand facing out, fingers wrapping the dash side, the wrist
// trailing toward the driver), 45 degrees on the outer-driver diagonal.
const ROLL=(globalThis.__GRIP_ROLL??8)*DEG,CR=Math.cos(ROLL),SR=Math.sin(ROLL);
const RO=[-CR,-SR],RN=[-SR,CR];
// The rim crosses the palm on a slant (from the base of the index toward the
// heel of the hand), which drops the wrist below the grip and keeps it
// straight with a forearm rising from the elbow.
const TILT=(globalThis.__GRIP_TILT??14)*DEG;
const toHand=(radial,depth,out)=>{out.x=radial*RO[0]+depth*RN[0];out.z=radial*RO[1]+depth*RN[1];return out;};

// Wrap path: the rim section in hand space grown by a finger's radius.
// Returns a closed polyline of {x,z} running palm side → front → inner → back.
function wrapPath(a,grow,y=0,side=-1){
 // The rim curves toward the wheel centre along its length: a digit y metres
 // along the rim from the grip point meets a section moved inward by this.
 const shift=CABIN.rim-Math.sqrt(CABIN.rim*CABIN.rim-y*y);
 const pts=[],s={x:0,y:0},h={x:0,z:0},n=96;
 for(let i=0;i<n;i++){
  // phi runs from outward (0) toward the front (negative depth) and on round.
  const phi=-i/n*TAU;
  rimSection(a,phi,s);
  toHand(s.x,s.y,h);
  pts.push({x:h.x,z:h.z});
 }
 // Grow along the outward normal of the polygon.
 const out=pts.map((p,i)=>{
  const a0=pts[(i+n-1)%n],b0=pts[(i+1)%n];
  let tx=b0.x-a0.x,tz=b0.z-a0.z;const l=Math.hypot(tx,tz);tx/=l;tz/=l;
  // Normal pointing away from the centre.
  let nx=tz,nz=-tx;if(nx*p.x+nz*p.z<0){nx=-nx;nz=-nz;}
  return {x:p.x+nx*grow-RO[0]*shift,z:p.z+nz*grow-RO[1]*shift};
 });
 // A slanted rim: a digit's plane cuts the section longer, and further along
 // the bar it meets the bar nearer the wrist or the fingertips.
 const sc=1/Math.cos(TILT),dz=y*side*Math.tan(TILT);
 for(const p of out){p.z=p.z*sc+dz;}
 return out;
}
// Walk a closed path from the point nearest `start`, in path order, placing
// joints `len` apart (chords). Writes cumulative flex angles about -Y.
function wrapChain(path,start,lens,angles,joints){
 let best=0,bd=1e9;
 for(let i=0;i<path.length;i++){const d=(path[i].x-start.x)**2+(path[i].z-start.z)**2;if(d<bd){bd=d;best=i;}}
 let px=start.x,pz=start.z,idx=best;
 for(let k=0;k<lens.length;k++){
  // Advance along the path until the chord from (px,pz) reaches len.
  let qx=px,qz=pz;
  for(let step=0;step<path.length;step++){
   const j=(idx+1)%path.length,p=path[j];
   const d=Math.hypot(p.x-px,p.z-pz);
   if(d>=lens[k]){
    // Interpolate on the segment idx→j for the exact chord length.
    const a=path[idx];let lo=0,hi=1;
    for(let it=0;it<20;it++){const m=(lo+hi)/2,x=a.x+(p.x-a.x)*m,z=a.z+(p.z-a.z)*m;if(Math.hypot(x-px,z-pz)<lens[k])lo=m;else hi=m;}
    qx=a.x+(p.x-a.x)*lo;qz=a.z+(p.z-a.z)*lo;
    break;
   }
   idx=j;
  }
  // Flex: angle of the chord from -Z toward +X, unwrapped (cumulative).
  let ang=Math.atan2(qx-px,-(qz-pz));
  const prev=k?angles[k-1]:0;
  ang=prev+Math.atan2(Math.sin(ang-prev),Math.cos(ang-prev));
  angles[k]=ang;
  if(joints){joints[k].x=qx;joints[k].z=qz;}
  px=qx;pz=qz;
 }
}

// --- The driver -----------------------------------------------------------------
// Rest-space relief follows the grip through skinning. Coordinates in mm,
// distal along the middle metacarpal, positive across toward the index.
// Shape the thumb pad separately from the dorsal knuckles and tendons.
function sculptHand(geo,cal,side,origin){
 const {position,normal,relief,skinIndex,skinWeight,color}=geo.attributes;
 const [base,proximal,distal]=cal.thumb.th;
 const wrist=cal.bones.find(b=>b.name==='wrist').i;
 const p=new V(),n=new V(),q=new V(),gauss=x=>Math.exp(-x*x);
 const thumbAxis=distal.head.clone().sub(proximal.head).normalize();
 const thumbStart=proximal.head.clone().sub(cal.wrist).dot(thumbAxis)*1000;
 thumbAxis.applyQuaternion(cal.Rm);
 const idx=cal.idx,K=cal.fingers.map(f=>{
  const d=f.knuckle.clone().sub(cal.wrist);
  return [1000*d.y*idx,-1000*d.z];
 });
 for(let i=0;i<position.count;i++){
  p.fromBufferAttribute(position,i);
  if(p.x*idx<0)continue;
  n.fromBufferAttribute(normal,i);
  q.subVectors(p,origin);
  const x=q.dot(cal.Y)*1000*idx,y=-q.dot(cal.Z)*1000;
  // Measure along the proximal thumb. A uniform offset across the
  // two joints left a triangular base and a pinched IP crease.
  const along=q.dot(thumbAxis)*1000-thumbStart;
  // Share the palmar slope of the first metacarpal with the heel.
  // Without this transition the saddle pulls a narrow fold away
  // from the wrist when the thumb opposes the curled fingers.
  const heel=smooth((y+3)/11)*gauss((x-21)/14)*gauss((y-21)/18)*smooth(q.dot(cal.X)*80);
  let thumb=0,pad=0,wristSlot=-1,baseSlot=-1;
  for(let k=0;k<4;k++){
   const bone=skinIndex.getComponent(i,k),w=skinWeight.getComponent(i,k);
   if(bone===wrist)wristSlot=k;
   if(bone===base.i)baseSlot=k;
   if(bone===base.i||bone===proximal.i)thumb+=w;
   if(bone===distal.i)pad+=w;
  }
  if(wristSlot>=0&&baseSlot>=0){
   const w=skinWeight.getComponent(i,baseSlot),share=.52*heel*w;
   skinWeight.setComponent(i,baseSlot,w-share);
   skinWeight.setComponent(i,wristSlot,skinWeight.getComponent(i,wristSlot)+share);
  }
  // Cool the first web and the flushed fold at the thumb base.
  // Fade out before the wrist, index knuckle and nail.
  const web=smooth((x-10)/22)*smooth((y-3)/25)*smooth((85-y)/23)*smooth((68-x)/18);
  // Retain more of the local albedo across the exposed left saddle.
  const tint=side<0?web*(1-.74*gauss((y-40)/32)):web;
  color.setXYZ(i,1-.16*tint,1+.065*tint,1+.14*tint);
  const neck=Math.max(smooth((along-4)/31),smooth(pad/.58));
  // Keep the bearing surface on the leather as the thumb rolls over
  // the wheel. Round the free side into the nail without widening
  // the shaft or pushing the bearing surface into the rim.
  const contact=smooth((-.08-n.dot(cal.Z))/.48);
  p.addScaledVector(n,pad*lerp(.00018,.00055,contact)+thumb*lerp(-.0034,lerp(.00065,.0019,contact),neck));
  p.addScaledVector(cal.X,.0033*heel);
  // Taper the outer shoulder of the thumb into the proximal shaft.
  const shoulder=smooth(y/18)*smooth((x-25)/12)*gauss((x-47)/14)*gauss((y-41)/14);
  p.addScaledVector(cal.Y,-idx*.006*shoulder);
  // Retract the free edge toward the thumb MCP. Fade across the
  // thickness of the web before reaching the pad on the leather.
  const depth=q.dot(cal.X)*1000;
  const edge=gauss((y-75)/20)*gauss(Math.max(0,38-x)/19)*smooth((62-x)/16)
            *gauss(Math.max(0,6-depth)/16)*smooth((36-depth)/18);
  p.addScaledVector(cal.Z,.011*edge).addScaledVector(cal.Y,-idx*.006*edge);
  // Pare back the exposed side of the index base and saddle.
  // Leave the bearing surface under the metacarpal on the leather.
  const outer=smooth((idx*n.dot(cal.Y)+.15)/.85)*smooth((.55-n.dot(cal.X))/.55);
  const indexBase=gauss((y-99)/18)*gauss((x-34)/13);
  const saddle=gauss((y-45)/23)*gauss((x-36)/11);
  p.addScaledVector(n,-outer*(.003*indexBase+.0025*saddle));
  position.setXYZ(i,p.x,p.y,p.z);
  const dorsal=smooth((-.08-n.dot(cal.X))/.66);
  relief.setXYZ(i,x,y,dorsal);
  // Thicken the palmar pads just proximal to the phalanges. Leave
  // the measured finger radii and the channels between pads alone.
  if(n.dot(cal.X)>0 && y>65 && y<110){
   let pad=0;
   for(const [kx,ky] of K)pad+=gauss((x-kx)/11)*gauss((y-ky+9)/8);
   p.addScaledVector(cal.X,.0032*pad*smooth(n.dot(cal.X)/.7));
   position.setXYZ(i,p.x,p.y,p.z);
  }
  if(!dorsal||y<0||y>127)continue;
  // The thumb extensor runs obliquely from the wrist. Give the
  // ridge a shallow hollow on its index side, fading before the MCP.
  const dx=x-13-.62*y,envelope=smooth(y/18)*gauss((y-27)/24);
  const ridge=1.15*gauss(dx/5.6)*envelope,hollow=(side<0?.45:.95)*gauss((dx+9)/6.5)*envelope;
  let height=ridge-hollow,slopeX=-2*dx*ridge/31.36+2*(dx+9)*hollow/42.25;
  let slopeY=-.62*slopeX-2*(y-27)*height/576;
  for(let f=0;f<4;f++){
   const [kx,ky]=K[f],base=(1.1-f)*6;
   const t=clamp(y/ky,0,1),lean=(kx-base)/ky;
   const dx=x-lerp(base,kx,t),dy=y-ky;
   const peak=(f===1?1.05:.65)*gauss(dx/8.4)*gauss(dy/10);
   const tendon=(1.34+.13*side)*gauss(dx/5)*smooth(y/35)*smooth((ky-y)/14);
   height+=peak+tendon;
   slopeX-=2*dx*(peak/70.56+tendon/25);
   slopeY-=2*(dy*peak/100-dx*lean*tendon/25);
  }
  p.addScaledVector(n,height*.001*dorsal);
  n.addScaledVector(cal.Y,-slopeX*dorsal*idx).addScaledVector(cal.Z,slopeY*dorsal).normalize();
  position.setXYZ(i,p.x,p.y,p.z);normal.setXYZ(i,n.x,n.y,n.z);
 }
}

// Relax the web across UV islands. Use the same one-ring neighbourhood
// on both copies of a seam, while preserving the original texture charts.
function fairGrip(geo){
 const {position,normal,relief,skinIndex,skinWeight}=geo.attributes;
 const welded=new Map(),vertices=[],v=new V();
 for(let i=0;i<position.count;i++){
  const p=v.fromBufferAttribute(position,i),key=p.toArray().join();
  let node=welded.get(key);
  if(!node){
   const x=relief.getX(i),y=relief.getY(i);
   const web=smooth((x-8)/10)*smooth((y+20)/20)*smooth((66-y)/20);
   const knuckle=smooth((x-30)/10)*smooth((y-28)/15)*smooth((83-y)/17);
   const heel=smooth((-x-9)/15)*smooth((y+13)/18)*smooth((69-y)/22);
   // Distribute the bend across the centre of the palm heel.
   const bend=.6*smooth((y+27)/11)*smooth((33-34*relief.getZ(i)-y)/16)*smooth((27-Math.abs(x))/10);
   const weights=new Map();
   for(let k=0;k<4;k++)if(skinWeight.getComponent(i,k))weights.set(skinIndex.getComponent(i,k),skinWeight.getComponent(i,k));
   node={weights,p:p.clone(),n:new V(),adj:new Set(),strength:Math.max(web,knuckle,heel,bend)};
   welded.set(key,node);
  }
  vertices.push(node);
 }
 const idx=geo.index.array;
 for(let j=0;j<idx.length;j+=3){
  const a=vertices[idx[j]],b=vertices[idx[j+1]],c=vertices[idx[j+2]];
  a.adj.add(b).add(c);b.adj.add(a).add(c);c.adj.add(a).add(b);
 }
 const patch=[...welded.values()].filter(n=>n.strength>0);
 for(let pass=0;pass<4;pass++){
  for(const node of patch){
   v.set(0,0,0);
   const w=new Map(),t=.65*node.strength;
   for(const [b,a] of node.weights)w.set(b,a*(1-t));
   for(const other of node.adj){
    v.add(other.p);
    for(const [b,a] of other.weights)w.set(b,(w.get(b)||0)+a*t/node.adj.size);
   }
   node.blend=w;
   node.next=v.clone().multiplyScalar(1/node.adj.size);
  }
  for(const node of patch){node.p.lerp(node.next,.28*node.strength);node.weights=node.blend;}
 }
 // Blend the new surface normals across chart boundaries as well.
 const edge=new V();
 for(let j=0;j<idx.length;j+=3){
  const a=vertices[idx[j]],b=vertices[idx[j+1]],c=vertices[idx[j+2]];
  v.subVectors(b.p,a.p).cross(edge.subVectors(c.p,a.p)).normalize();
  a.n.add(v);b.n.add(v);c.n.add(v);
 }
 for(let i=0;i<vertices.length;i++){
  const {p,n,weights,strength}=vertices[i];
  if(!strength)continue;
  const w=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4);
  const sum=w.reduce((s,b)=>s+b[1],0);
  for(let k=0;k<4;k++){
   skinIndex.setComponent(i,k,w[k]?.[0]||0);
   skinWeight.setComponent(i,k,(w[k]?.[1]||0)/sum);
  }
  position.setXYZ(i,p.x,p.y,p.z);
  v.fromBufferAttribute(normal,i).lerp(n.normalize(),.72*strength).normalize();
  normal.setXYZ(i,v.x,v.y,v.z);
 }
}

export function createDriver(car,{mirrors=null,model:handsModel=null}={}){

 const steering=car.getObjectByName('Steering');
 const shell=steering?.parent??car;
 const rig=new T.Group();rig.name='Driver';
 // The door mirrors, rear view and probe never show the cabin (Tools/quality.js).
 rig.userData.mirror=false;
 shell.add(rig);
 const H=new V().fromArray(CABIN.hub);
 if(steering)H.copy(steering.position);
 const C=new V().fromArray(CABIN.column).normalize(),N=C.clone().negate();
 const R0=new V(0,0,1),U0=new V().crossVectors(N,R0).normalize(); // (.2,1,0): up in the wheel plane
 const centre=H.clone().addScaledVector(N,CABIN.rimDepth);

 // Bones: flat children of the rig, posed directly in shell space.
 const bones=[];
 const bone=name=>{const b=new T.Bone();b.name=name;rig.add(b);bones.push(b);return bones.length-1;};
 const ARM=side=>{
  const k=side<0?'L':'R';
  return {side,upper:bone('upper'+k),fore:[bone('fore0'+k),bone('fore1'+k),bone('fore2'+k)],hand:bone('hand'+k),
   fingers:FINGERS.map((f,i)=>[0,1,2].map(j=>bone('f'+i+j+k))),thumb:[0,1,2].map(j=>bone('t'+j+k))};
 };
 const arms=[ARM(-1),ARM(1)];
 const pelvis=bone('pelvis'),chest=bone('chest'),neck=bone('neck'),head=bone('head'),shades=bone('shades');
 for(const s of [-1,1]){bone('thigh'+s);bone('shin'+s);}
 const B_=i=>bones[i];

 // ---- Per-hand state ----
 const tmp={a:new V(),b:new V(),c:new V(),d:new V(),e:new V(),f:new V(),g:new V(),q:new Q(),q2:new Q(),m:new M()};
 const sec={x:0,y:0};
 const handState=arms.map(arm=>({
  arm,side:arm.side,mode:'grip',
  anchor:0,contact:0,feed:0, // wheel-local shuffle anchor, actual leather contact and blend
  pos:new V(),quat:new Q(),                        // hand frame now (shell space)
  fromPos:new V(),fromQuat:new Q(),t:0,dur:.2,     // flight
  target:0,slide:false,reach:null,phase:0,
  open:0,fist:.5,hail:0,point:0,paddle:0,press:0,thumbPress:0,tight:0,wave:0,
  wrist:new V(),elbow:new V(),shoulder:new V(),
  landed:0,paddleT:0,thumbT:0,fromPhi:0,paddleOn:false,thumbOn:false,
  angles:FINGERS.map(()=>[0,0,0]),caps:new Float32Array(66),thumbJoints:[new V(),new V(),new V(),new V()],
  wristLocal:new V(WRIST[0],-arm.side*WRIST[1],WRIST[2]),L2:CABIN.fore,tipLocal:new V(),
 }));
 const restAnchor=side=>side>0?REST:Math.PI-REST;
 for(const h of handState)h.contact=h.anchor=restAnchor(h.side);
 // Hand-relative angle: mirror the left so both use the right hand's sense.
 const rel=(side,phi)=>side>0?wrapAngle(phi):wrapAngle(Math.PI-phi);
 function wrapAngle(a){return Math.atan2(Math.sin(a),Math.cos(a));}

 // Finger wraps for a plain section and the thumb-rest swell, per finger.
 const PLAIN=-.3,SWELL=.37;
 // Clearance of a hand-space point (x,z) outside the bare rim section.
 // Clearance of a hand-space point (x,z) outside the bare rim section: its
 // distance from the section centre less the section's radius that way.
 // Polar tables are cached on each path (no allocation when posing).
 const polarOf=bare=>{
  if(bare.polar)return bare.polar;
  const n=bare.length,ang=new Float64Array(n),rad=new Float64Array(n);
  for(let i=0;i<n;i++){ang[i]=Math.atan2(bare[i].z,bare[i].x);rad[i]=Math.hypot(bare[i].x,bare[i].z);}
  return bare.polar={ang,rad,n};
 };
 const clearance=(bare,x,z)=>{
  const P=bare.polar??polarOf(bare),a=Math.atan2(z,x);
  let best=0,bd=1e9;
  for(let i=0;i<P.n;i++){let d=P.ang[i]-a;if(d>Math.PI)d-=TAU;else if(d<-Math.PI)d+=TAU;if(d<0)d=-d;if(d<bd){bd=d;best=P.rad[i];}}
  return Math.hypot(x,z)-best;
 };
 // Straight phalanges rest on the rim at their middle, not their joints:
 // grow the wrap path until every segment clears the section by its radius.
 const chordClear=(bare,x0,z0,x1,z1,r)=>{for(let k=0;k<=6;k++){const t=k/6;if(clearance(bare,x0+(x1-x0)*t,z0+(z1-z0)*t)<r)return false;}return true;};
 const grips=[PLAIN,SWELL].map(a=>{
  const res=FINGERS.map(f=>{
   const bare=wrapPath(a,0,f.y);
   const ang=[0,0,0],joints=[{x:0,z:0},{x:0,z:0},{x:0,z:0}];
   let start;
   for(let grow=f.r*.97+FINGER_GAP;grow<f.r+.02;grow+=.0004){
    const path=wrapPath(a,grow,f.y);
    // Knuckle start: the path point on the palm side, a little toward the front.
    start=nearestOnPath(path,Math.atan2(-.2,-1),f.z);
    wrapChain(path,start,f.len,ang,joints);
    let ok=true,px=start.x,pz=start.z;
    for(let j=0;j<3&&ok;j++){const r=f.r*(1-.08*(j+.5))+FINGER_GAP*.6;ok=chordClear(bare,px,pz,joints[j].x,joints[j].z,r);px=joints[j].x;pz=joints[j].z;}
    if(ok)break;
   }
   return {ang,start};
  });
  return res;
 });
 function nearestOnPath(path,dirAngle,dz){
  // The path point in direction (cos,sin) of (x,z) from the bar, nudged along z.
  let best=null,bd=-1e9;
  const cx=Math.cos(dirAngle),cz=Math.sin(dirAngle);
  for(const p of path){const d=(p.x*cx+p.z*cz)/Math.hypot(p.x,p.z);if(d>bd){bd=d;best=p;}}
  return {x:best.x,z:best.z+dz};
 }
 // Knuckle positions in hand space (from the plain grip; fixed on the palm).
 const KNUCKLE=FINGERS.map((f,i)=>new V(grips[0][i].start.x,f.y,grips[0][i].start.z));
 // Index and middle ease off the rim toward the paddle, then pull it.
 const PADDLE_REACH=[-.24,-.06,.02],PADDLE_PULL=[.12,.03,0];

 // Thumb: base, MCP, IP, tip. Grip: on the back-inner face of the rim,
 // pointing up the rim and over its inner edge onto the thumb rest.
 const THUMB_LEN=[.046,.032,.027];
 const CMC=[-.036,.010,.080],TMCP=[-.016,.036,.046];
 // Grip: the thumb lies on the back-inner face of the rim and over its inner
 // edge onto the thumb rest, following the real section (plain and swollen).
 const thumbGrip=a=>{
  const bare=wrapPath(a,0,.046);
  for(let grow=.0098+FINGER_GAP;grow<.03;grow+=.0004){
   const j=thumbChain(a,grow);
   if(chordClear(bare,j[1][0],j[1][2],j[2][0],j[2][2],.0125)&&chordClear(bare,j[2][0],j[2][2],j[3][0],j[3][2],.0115))return j;
  }
  return thumbChain(a,.03);
 };
 const thumbChain=(a,grow)=>{
  const path=wrapPath(a,grow,.046),y1=.043,y2=.046;

  // IP: the back-inner path point one phalanx from the MCP; tip: one more
  // phalanx on round the inner edge. Lengths exact, as fingerPose keeps them.
  let best=-1,bd=1e9;
  for(let i=0;i<path.length;i++){const p=path[i];if(p.z<0)continue;
   const d=Math.abs(Math.hypot(p.x-TMCP[0],y1-TMCP[1],p.z-TMCP[2])-THUMB_LEN[1]);if(d<bd){bd=d;best=i;}}
  const ip=path[best];let tip=ip;
  for(let k=1;k<path.length;k++){const p=path[(best-k+path.length)%path.length];if(Math.hypot(p.x-ip.x,y2-y1,p.z-ip.z)>=THUMB_LEN[2]){tip=p;break;}}
  const out=[CMC,TMCP,[ip.x,y1,ip.z],[tip.x,y2,tip.z]].map(q=>q.slice());
  for(let k=0;k<3;k++){const a0=out[k],b0=out[k+1],d=Math.hypot(b0[0]-a0[0],b0[1]-a0[1],b0[2]-a0[2]),s=THUMB_LEN[k]/d;
   const dx=(b0[0]-a0[0])*s,dy=(b0[1]-a0[1])*s,dz=(b0[2]-a0[2])*s;
   const shift=[a0[0]+dx-b0[0],a0[1]+dy-b0[1],a0[2]+dz-b0[2]];
   for(let m=k+1;m<4;m++)for(let c=0;c<3;c++)out[m][c]+=shift[c];}
  return out;
 };
 const THUMB={
  grips:[thumbGrip(PLAIN),thumbGrip(SWELL)],
  point:[CMC,[-.020,.040,.050],[.000,.040,.030],[.014,.030,.014]],
  open:[CMC,[-.024,.044,.052],[-.020,.070,.040],[-.012,.092,.030]],
  press:[CMC,[-.010,.036,.050],[.020,.038,.040],[.040,.030,.026]],
 };
 // Finger poses as cumulative flex per segment (radians from straight).
 const POSE={
  point:[[.10,.16,.20],[1.45,3.0,4.0],[1.50,3.1,4.1],[1.55,3.15,4.15]],
  open:[[-.16,.0,.12],[-.14,.02,.14],[-.12,.04,.16],[-.10,.06,.2]],
  hook:[[.55,1.05,1.40],[.55,1.10,1.45]],
 };

 // ---- Real hands: the MakeHuman forearms and hands (Art/hands.py) ------------
 // Every bone is posed directly in shell space from the hand frame and a few
 // pose weights; the arm solve places the wrist. Hand space as above: origin
 // on the rim section centre under the palm, X palmar, Y along the rim (index
 // at +Y on the left hand, -Y on the right), Z toward the wrist.
 const BAR_DZ=globalThis.__BAR_DZ??.004;
 const real=handsModel?setupReal(handsModel):null;
 function setupReal(model){
  model.updateMatrixWorld(true);
  let src=null;model.traverse(o=>{if(o.isSkinnedMesh&&!src)src=o;});
  if(!src)return null;
  const old=src.skeleton.bones,count=src.geometry.attributes.position.count;
  // Rest pose in model space, as float attributes (the page quantises them).
  const geo=new T.BufferGeometry(),p=new Float32Array(count*3),n=new Float32Array(count*3),v=new V(),nm=new T.Matrix3().getNormalMatrix(src.matrixWorld);
  for(let i=0;i<count;i++){
   src.getVertexPosition(i,v);v.applyMatrix4(src.matrixWorld);p[i*3]=v.x;p[i*3+1]=v.y;p[i*3+2]=v.z;
   v.fromBufferAttribute(src.geometry.attributes.normal,i).applyMatrix3(nm).normalize();n[i*3]=v.x;n[i*3+1]=v.y;n[i*3+2]=v.z;
  }
  geo.setAttribute('position',new T.BufferAttribute(p,3));geo.setAttribute('normal',new T.BufferAttribute(n,3));
  for(const k of ['uv','skinIndex','skinWeight'])geo.setAttribute(k,src.geometry.attributes[k].clone());
  // Hair density and thin skin (Art/skin.py vertex_masks).
  // The earlier GLB lacked these channels. Preserve a safe zero
  // default there while still rendering the rest-space relief.
  geo.setAttribute('mask',src.geometry.attributes.color??new T.BufferAttribute(new Float32Array(count*3),3));
  geo.setIndex(src.geometry.index);
  const Bm=old.map(b=>b.matrixWorld.clone());
  const at=name=>new V().setFromMatrixPosition(Bm[old.findIndex(b=>b.name===name)]);
  const nb=old.map(b=>{const x=new T.Bone();x.name='hand:'+b.name;rig.add(x);return x;});
  const skel=new T.Skeleton(nb,Bm.map(m=>m.clone().invert()));
  const mat=skinMaterial(src.material,{fore:[at('lowerarm01L'),at('wristL'),at('lowerarm01R'),at('wristR')],
   rim:{centre,axis:N,radius:CABIN.rim,section:.0175}});
  const mesh=new T.SkinnedMesh(geo,mat);mesh.name='DriverHands';mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=true; // no shadow casting: a skinned mesh with one bad bone corrupts the whole shadow map on Metal (owner's black ground)
  rig.add(mesh);mesh.bind(skel,new M());
  const index=name=>old.findIndex(b=>b.name===name);
  const headM=i=>new V().setFromMatrixPosition(Bm[i]);
  const rotM=i=>new Q().setFromRotationMatrix(Bm[i]);
  // Dominant bone per vertex.
  const si=geo.attributes.skinIndex,sw=geo.attributes.skinWeight,dom=new Int16Array(count);
  for(let i=0;i<count;i++){let b=-1,w=0;for(let k=0;k<4;k++){const x=sw.getComponent(i,k);if(x>w){w=x;b=si.getComponent(i,k);}}dom[i]=b;}
  const vertsOf=b=>{const out=[];for(let i=0;i<count;i++)if(dom[i]===b)out.push(new V(p[i*3],p[i*3+1],p[i*3+2]));return out;};
  mat.vertexColors=true;
  geo.setAttribute('color',new T.BufferAttribute(new Float32Array(count*3),3));
  geo.setAttribute('relief',new T.BufferAttribute(new Float32Array(count*3),3));
  const sides={};
  for(const h of handState){
   const s=h.side<0?'L':'R',idx=h.side>0?-1:1;
   const B=name=>index(name+s);
   const W0=headM(B('wrist')),E0=headM(B('lowerarm01')),K3=headM(B('finger3-1')),K2=headM(B('finger2-1')),K5=headM(B('finger5-1'));
   const F=new V().subVectors(K3,W0).normalize(),A=new V().subVectors(K2,K5).normalize();
   const X=h.side>0?new V().crossVectors(A,F):new V().crossVectors(F,A);X.normalize();
   const Z=F.clone().negate().addScaledVector(X,F.dot(X)).normalize(),Y=new V().crossVectors(Z,X);
   const Rm=new Q().setFromRotationMatrix(new M().makeBasis(X,Y,Z)),Rinv=Rm.clone().invert();
   const Kmid=new V().add(K2).add(K5).add(K3).add(headM(B('finger4-1'))).multiplyScalar(.25);
   // The rim lies across the base of the fingers, distal of the knuckles:
   // palm and finger-root skin under it sets how far palmar it sits.
   const DZ=BAR_DZ;let palm=0;
   for(const m of ['metacarpal1','metacarpal2','metacarpal3','metacarpal4','finger2-1','finger3-1','finger4-1','finger5-1'])
    for(const q of vertsOf(B(m))){const r=q.clone().sub(Kmid);const z=r.dot(Z);if(Math.abs(z+DZ)<.011)palm=Math.max(palm,r.dot(X));}
   // Rim extent toward the palm (back-outer quadrant), plus a hair of air.
   const bare=wrapPath(PLAIN,0,0,h.side);let ext=0;for(const q of bare)ext=Math.max(ext,-q.x);
   const O=Kmid.clone().addScaledVector(Z,-DZ).addScaledVector(X,palm+ext+.001);
   const toH=w=>w.clone().sub(O).applyQuaternion(Rinv);
   const cal={X,Y,Z,O,Rm,Rinv,idx,bones:[],fingers:[],thumb:null};
   // Every bone of this side: rest head and rotation in hand space.
   for(let i=0;i<old.length;i++){if(!old[i].name.endsWith(s))continue;
    cal.bones.push({i,name:old[i].name.slice(0,-1),head:toH(headM(i)),rot:Rinv.clone().multiply(rotM(i))});}
   const bone=name=>cal.bones.find(b=>b.name===name);
   cal.wrist=toH(W0);cal.elbow=toH(E0);cal.fore=W0.distanceTo(E0);
   // Fingers 2-5 (index to little), three phalanges each, and the thumb.
   const tipOf=(b,dir)=>{let L=0;for(const q of vertsOf(b.i)){const t=toH(q).sub(b.head).dot(dir);if(t>L)L=t;}return L;};
   const radiusOf=(b,dir)=>{let r=0;for(const q of vertsOf(b.i)){const d=toH(q).sub(b.head);const along=d.dot(dir);d.addScaledVector(dir,-along);r=Math.max(r,d.x);}return r;};
   for(const f of [2,3,4,5]){
    const ph=[1,2,3].map(j=>bone(`finger${f}-${j}`));
    const dirs=ph.map((b,j)=>j<2?ph[j+1].head.clone().sub(b.head).normalize():null);
    dirs[2]=dirs[1].clone();
    const lens=[ph[0].head.distanceTo(ph[1].head),ph[1].head.distanceTo(ph[2].head),0];
    lens[2]=tipOf(ph[2],dirs[2])-.002;
    const r=radiusOf(ph[1],dirs[1]);
    const knuckle=ph[0].head;
    // Grip wraps, plain section and thumb-rest swell: straight phalanges
    // resting on the real section at this finger's place along the rim.
    const wraps=[PLAIN,SWELL].map(a=>closeFinger(wrapPath(a,0,knuckle.y,h.side),knuckle,lens,r));
    const rest=dirs.map(d=>Math.atan2(d.x,-d.z));
    cal.fingers.push({f,mc:bone(`metacarpal${f-1}`),ph,lens,r,knuckle,wraps,rest,restY:dirs.map(d=>d.y),
     // Reach pose: index straight, the others curled into the palm.
     point:f===2?[rest[0]+.08,rest[1]+.12,rest[2]+.16]:[1.45,2.9,3.8]});
   }
   // Thumb: saddle (finger1-1), proximal, distal.
   const th=[1,2,3].map(j=>bone(`finger1-${j}`));
   const tdir=[th[1].head.clone().sub(th[0].head).normalize(),th[2].head.clone().sub(th[1].head).normalize()];
   tdir[2]=tdir[1].clone();
   const tl=[th[0].head.distanceTo(th[1].head),th[1].head.distanceTo(th[2].head),0];
   tl[2]=tipOf(th[2],tdir[2])-.002;
   const tr=radiusOf(th[1],tdir[1]);
   const cmc=th[0].head;
   // Grip: MCP toward the back-inner side of the rim, then IP and tip over
   // the inner edge onto the spoke (a path chain on the real section).
   const thumbGripFor=a=>{
    const bareT=wrapPath(a,0,idx*.045,h.side);let last=null;
    for(let grow=tr+.001;grow<tr+.02;grow+=.0004){
     const path=wrapPath(a,grow,idx*.045,h.side);
     // MCP: on the sphere round the CMC nearest a point behind the rim.
     const mt=new V(-.004,idx*.036,.042).sub(cmc).setLength(tl[0]).add(cmc);
     // Walk inward from the back of the section.
     let best=0,bd=1e9;for(let i=0;i<path.length;i++){const q=path[i];if(q.z<0||q.x<-.008)continue;const d=Math.abs(Math.hypot(q.x-mt.x,q.z-mt.z,idx*.044-mt.y)-tl[1]);if(d<bd){bd=d;best=i;}}
     const ip=path[best];let tip=ip;
     for(let k=1;k<path.length;k++){const q=path[(best-k+path.length)%path.length];if(Math.hypot(q.x-ip.x,q.z-ip.z)>=tl[2]){tip=q;break;}}
     const P1=mt,P2=new V(ip.x,idx*.044,ip.z),P3=new V(tip.x,idx*.047,tip.z);
     // Exact lengths.
     P2.sub(P1).setLength(tl[1]).add(P1);P3.sub(P2).setLength(tl[2]).add(P2);
     last=[P1,P2,P3];
     if(chordClear(bareT,P1.x,P1.z,P2.x,P2.z,tr+.0024)&&chordClear(bareT,P2.x,P2.z,P3.x,P3.z,tr*1.05+.0042))return last;
    }
    return last;
   };
   if(globalThis.__DEBUG_HANDS)console.log("thumb",s,tr,tl,cmc);
   // Solve the plain section independently. Requiring it to clear the
   // thumb rest too left the pad floating after a shuffle. The padded
   // thumb needs extra clearance over the swell, increasing toward the
   // tip. These are aim targets, realPose preserves each bone length.
   const tg=[thumbGripFor(PLAIN),thumbGripFor(SWELL)];
   tg[1][1].z+=.00165;
   tg[1][2].z+=.00330;
   const tRest=[cmc.clone().addScaledVector(tdir[0],tl[0])];tRest.push(tRest[0].clone().addScaledVector(tdir[1],tl[1]));tRest.push(tRest[1].clone().addScaledVector(tdir[2],tl[2]));
   // Open: the thumb lifts back toward the driver and out, clear of the rim.
   const tOpen=tg[0].map((q,j)=>q.clone().add(new V(-.012-.006*j,idx*.006*j,.022+.01*j)));
   cal.thumb={th,tl,tr,cmc,grip:tg,rest:tRest,open:tOpen,dirs:tdir};
   // Index fingertip of the reach pose (for placing the hand on a switch).
   {const fi=cal.fingers[0];let x=fi.knuckle.x,z=fi.knuckle.z,y=fi.knuckle.y;for(let j=0;j<3;j++){x+=Math.sin(fi.point[j])*fi.lens[j];z-=Math.cos(fi.point[j])*fi.lens[j];y+=fi.restY[j]*fi.lens[j];}
    cal.tip=new V(x+.003,y,z-.002);}
   sculptHand(geo,cal,h.side,W0);
   cal.named={};for(const b of cal.bones)cal.named[b.name]=b;
   {const km=new V();for(const fd of cal.fingers)km.add(fd.knuckle);km.multiplyScalar(.25);
    // Centre the palm occluder inside the metacarpals. Offsetting it
    // dorsally put the capsule axis through the back of the hand.
    cal.palmB=km.clone().add(new V(0,0,.008));cal.palmA=cal.wrist.clone().lerp(km,.35);}
   cal.rigid=cal.bones.filter(b=>b.name==='wrist'||b.name.startsWith('metacarpal'));
   sides[s]=cal;
   h.wristLocal.copy(cal.wrist);h.L2=cal.fore;h.tipLocal.copy(cal.tip);
  }
  fairGrip(geo);
  return {mesh,skel,bones:nb,sides,old,Bm};
 }
 // Skin: the baked albedo and normal map, a wrapped diffuse with a red-shifted
 // terminator (light scattered under the skin), soft specular.

 // Grasp closure: flex the knuckle until the first phalanx meets the rim,
 // then the middle joint, then the last, within each joint's range. The
 // phalanges end resting on the real section: none inside, none floating.
 function closeFinger(bare,k,lens,r){
  // Relative flexion per joint, stepped together (proximal first) until each
  // step would put some phalanx into the rim; each joint stops on its own.
  const rel=[0,0,0],lim=[1.62,1.95,1.35],gap=.0014,ang=[0,0,0];
  const hits=()=>{
   let x=k.x,z=k.z,cum=0;
   for(let m=0;m<3;m++){
    cum+=rel[m];
    const x1=x+Math.sin(cum)*lens[m],z1=z-Math.cos(cum)*lens[m],rr=r*(1-.08*m)+gap;
    for(let t=1;t<=6;t++){const px=x+(x1-x)*t/6,pz=z+(z1-z)*t/6;if(clearance(bare,px,pz)<rr)return true;}
    x=x1;z=z1;
   }
   return false;
  };
  const done=[false,false,false];
  for(let it=0;it<400&&!(done[0]&&done[1]&&done[2]);it++){
   for(let j=0;j<3;j++){
    if(done[j])continue;
    rel[j]+=.01;
    if(rel[j]>lim[j]||hits()){rel[j]-=.01;done[j]=true;}
   }
  }
  ang[0]=rel[0];ang[1]=rel[0]+rel[1];ang[2]=ang[1]+rel[2];
  return ang;
 }
 // Offsets to the three cumulative flex angles (radians), calibrated on
 // the skinned pads. Let the longer fingers bend more at the second
 // joint and bring the little finger in from its spread bind pose.
 // Spread the knuckles on top of the wheel and cup each metacarpal
 // toward the bar. Counter-rotate each phalanx to keep its pad planted.
 const highFan=[.145,.030,-.006,-.04],highCup=[.07,.016,.06,.10];
 const highCurl=[[.23,.17,.07],[.04,.01,-.02],[.06,.01,-.05],[.20,0,-.08]];
 const leftIndexCurl=[.25,.26,.07];
 // Hand-space offsets for the MCP, IP and tip targets on the upper arc.
 // Draw the saddle away from the index. Keep the IP high and
 // turn the last segment back over the near face of the rim.
 const leftThumb=[new V(0,-.006,-.001),new V(-.012,0,-.004),new V(-.026,.002,.005)];
 const rightThumb=[new V(0,.004,-.001),new V(-.010,-.002,-.003),new V(-.024,-.008,.004)];
 // Beyond the spoke rests, cup the knuckles inwards. Open the first
 // segment to clear the leather and hook the last segment back around it.
 const rimCup=[.065,0,.055,.09];
 const rimFlex=[[-.26,.01,.21],[0,0,0],[-.13,0,.14],[-.25,0,.23]];
 const gripCurl=[[-.045,.04,.045],[-.03,.07,.155],[-.018,.04,.09],[.10,.04,.025]];
 // Per-frame pose of one real hand.
 const rq=new Q(),rq2=new Q(),rv=new V(),rv2=new V(),rd=new V(),rd0=new V(),rj=new V();
 const TMP_ANG=[0,0,0];
 // A loose cupped hand while it travels between grips.
 const OPEN_CUP=[.06,.2,.32];
 // A loose fist while a hand crosses the wheel: nothing sticks out toward the rim.
 const FIST=[1.35,2.85,3.75];
 let FOREARM=null;
 function placeBone(b,headH,rotH,h){
  const bone=real.bones[b.i];
  bone.position.copy(headH).applyQuaternion(h.quat).add(h.pos);
  bone.quaternion.copy(h.quat).multiply(rotH);
 }
 // Rotate a rest bone so its direction d0 becomes d (hand space).
 function aimBone(b,d0,d,headH,h){
  rq.setFromUnitVectors(d0,d).multiply(b.rot);
  placeBone(b,headH,rq,h);
 }
 function upperArc(h){return smooth((h.pos.y-H.y-.05)/.11)*(1-h.open)*(1-h.point);}
 function realPose(h){
  const cal=h.side<0?real.sides.L:real.sides.R;
  const anchor=h.contact;
  // Forearm: lowerarm01 follows the elbow's twist, lowerarm02 the hand's.
  const E=h.elbow,W=h.wrist;
  fa.subVectors(W,E).normalize();
  // As the left hand rises over the hub, pronate the forearm gradually.
  // Share the roll across its two segments, keeping the finger targets fixed.
  const roll=h.side<0?.48*smooth((W.y-H.y+.04)/.18):0;
  for(let fk=0;fk<2;fk++){const name=FOREARM[fk][0],ref=FOREARM[fk][1];
   const b=cal.named[name];
   // Rest frame (hand space → shell via the bind hand frame): axis and dorsal.
   rd0.subVectors(cal.wrist,cal.elbow).normalize();
   rv.set(-1,0,0).addScaledVector(rd0,rd0.x).normalize();          // rest dorsal in hand space
   rv2.crossVectors(rv,rd0);
   basis.makeBasis(rv,rd0,rv2);rq2.setFromRotationMatrix(basis);   // hand-space rest forearm frame
   // Posed frame in shell space.
   X_.copy(ref).addScaledVector(fa,-ref.dot(fa)).normalize();
   if(roll)X_.applyAxisAngle(fa,fk?roll:roll*.5);
   Z_.crossVectors(X_,fa);
   basis.makeBasis(X_,fa,Z_);rq.setFromRotationMatrix(basis);
   // bone rotation (shell) = posedFrame * restFrame^-1 * (hand-space bone rot)
   rq.multiply(rq2.invert()).multiply(b.rot);
   const bone=real.bones[b.i];
   // Head: along the forearm in proportion.
   const t=rv.subVectors(b.head,cal.elbow).dot(rd0)/cal.fore;
   bone.position.copy(E).addScaledVector(fa,t*h.elbow.distanceTo(W));
   // rq is relative to hand space; convert by the hand-space→shell rotation of the bind: none needed,
   // as frames above are expressed consistently (hand-space rest vs shell posed).
   bone.quaternion.copy(rq);
  }
  // Share the bend through the heel of the palm at high lock. Pivot
  // at the centre of the wrist skin weights (19 mm into the palm)
  // to avoid a ridge. The distal forearm stays fixed.
  for(let i=0;i<cal.rigid.length;i++){const b=cal.rigid[i];placeBone(b,b.head,b.rot,h);}
  rd0.set(0,0,-1).applyQuaternion(h.quat);
  const ease=(.69+(h.side<0?.12:.09)*upperArc(h))*smooth((.96-rd0.dot(fa))/.24)*(1-h.point);
  if(ease>0){
   rq.setFromUnitVectors(rd0,fa);
   rq2.identity().slerp(rq,ease);
   const heel=real.bones[cal.named.wrist.i];
   heel.quaternion.premultiply(rq2);
   heel.position.addScaledVector(rd0,.019).addScaledVector(rd0.applyQuaternion(rq2),-.019);
  }
  // Carry the heel with the arm, tapering the shift into the fixed
  // metacarpal frame. The finger targets remain in wheel space.
  rv.subVectors(h.wristLocal,cal.wrist).applyQuaternion(h.quat);
  real.bones[cal.named.wrist.i].position.addScaledVector(rv,.78);
  // On the underside of the wheel cup the ulnar edge of the palm
  // towards the leather. Pivot each knuckle about its metacarpal base.
  const relax=(1-h.paddle)*(1-h.point)*(1-h.open);
  const grip=relax*(1-h.fist);
  // Use this wrap on the spoke grip as it rises. After a shuffle the
  // anchor can be on the far slope of the thumb rest or on plain rim.
  const high=grip*smooth((h.pos.y-H.y-.035)/.108)*smooth((h.side*Math.cos(anchor)-.975)/.020);
  // Wheel-local angle follows the leather even through a sliding regrip.
  const plain=grip*smooth((Math.abs(Math.sin(anchor))-.63)/.15);
  const under=grip*smooth((H.y-h.pos.y-.06)/.10);
  for(let fi=0;fi<4;fi++){
   const fd=cal.fingers[fi],leftIndex=h.side<0&&fi===0;
   // Thumb-rest swell under this finger (index side higher on the rim).
   const sw=thumbSwell(anchor+(h.side>0?1:-1)*fd.knuckle.y*cal.idx/CABIN.rim);
   // Limit extra flex so a braking downshift keeps the other fingers on the leather.
   for(let j=0;j<3;j++)TMP_ANG[j]=lerp(fd.wraps[0][j],fd.wraps[1][j],sw)+Math.min(.2,h.tight)*.03*(j+1)/2;
   // Paddle squeeze: index and middle reach the blade and pull it.
   if(fi>=2)TMP_ANG[2]-=.24*h.paddle;
   if(fi<2&&h.paddle>0)for(let j=0;j<3;j++)TMP_ANG[j]=lerp(TMP_ANG[j],lerp(padRest[fi][j],padPull[fi][j],h.press),h.paddle);
   rj.copy(fd.knuckle);
   if(high>0||plain>0){
    const mc=fd.mc;
    // Fan the raised left index clear of the web and ease the curl
    // below so its distal pad stays on the far side of the leather.
    const fan=((leftIndex?.158:highFan[fi])*high-(fi===0?.055:0)*plain)*cal.idx;
    rq.setFromAxisAngle(xAxis,fan).multiply(rq2.setFromAxisAngle(yAxis,-(leftIndex?.04:highCup[fi])*high-rimCup[fi]*plain));
    rj.sub(mc.head).applyQuaternion(rq).add(mc.head);
    placeBone(mc,mc.head,rq.multiply(mc.rot),h);
   }
   if(under>0&&fi>=2){
    const mc=fd.mc;
    rq.setFromAxisAngle(yAxis,-under*(fi===2?.09:.19));
    rj.sub(mc.head).applyQuaternion(rq).add(mc.head);
    placeBone(mc,mc.head,rq.multiply(mc.rot),h);
   }
   const cj=h.caps,co=fi*12;
   for(let j=0;j<3;j++){
    capPoint(cj,co+j*3,rj,h);
    let v=lerp(TMP_ANG[j],fd.point[j],h.point);
    v=lerp(v,OPEN_CUP[j],h.open);
    v=lerp(v,FIST[j],h.fist);
    const c=Math.sqrt(Math.max(0,1-fd.restY[j]*fd.restY[j]));
    // A little fan at the outer fingers. Ease back to the calibrated
    // joint paths during blade contact and when extending to a switch.
    const splay=(fi===3?-.034:fi===2?-.009:fi===0?.016:0)*cal.idx;
    if(j===2)v-=relax*(fi===3?.052:fi===1?.018:0)*(1+h.side*.22);
    v+=grip*gripCurl[fi][j]+plain*rimFlex[fi][j];
    if(fi>=2)v-=under*(fi===2?.095:.30)*(j===0?1:j===1?.13:0);
    v-=high*(leftIndex?leftIndexCurl[j]:highCurl[fi][j]);
    const lateral=fd.restY[j]*(1-.72*grip)+relax*splay*(1-.28*j)+(fi===0?.315:fi===1?.028:0)*h.side*h.paddle;
    const span=Math.sqrt(1-lateral*lateral);
    rd.set(Math.sin(v)*span,lateral,-Math.cos(v)*span);
    rd0.set(Math.sin(fd.rest[j])*c,fd.restY[j],-Math.cos(fd.rest[j])*c);
    aimBone(fd.ph[j],rd0,rd,rj,h);
    rj.addScaledVector(rd,fd.lens[j]);
   }
   capPoint(cj,co+9,rj,h);
  }
  // Thumb: aim each phalanx at its blended target joint.
  // The pad contacts the rim 38 mm along the arc after the grip tilt.
  const tc=cal.thumb,tsw=thumbSwell(anchor+h.side*.038/CABIN.rim);
  // Lay the thumb along its rest as the hand turns over or under.
  const tuck=grip*(1-h.thumbPress)*smooth((Math.abs(h.pos.y-H.y)-.06)/.09)*smooth((tsw-.3)/.5);
  // Raised grip: oppose the thumb along the leather, spreading the
  // saddle and bending the IP around the thumb rest. Ease back to the
  // calibrated wrap off the swell and before a paddle or button press.
  const oppose=high*(1-h.thumbPress)*smooth((tsw-.42)/.24);
  TJ[0].copy(tc.cmc);
  for(let j=0;j<3;j++){
   const g0=tc.grip[0][j],g1=tc.grip[1][j],r=tc.rest[j];
   rv.lerpVectors(g0,g1,tsw);
   // Unload the pad as the wrist rolls toward the paddle.
   if(j>0)rv.z+=.0012*h.paddle;
   if(j===2){rv.y+=cal.idx*.015*tuck;rv.z+=.003*tuck;}
   rv.addScaledVector(h.side<0?leftThumb[j]:rightThumb[j],oppose);
   // On the plain section lay the tip along the arc instead of
   // pointing into the opening. Keep the pad free for spoke presses.
   const along=plain*(1-h.thumbPress);
   if(j===0)rv.y-=cal.idx*.003*along;
   if(j===1){rv.x-=.006*along;rv.y+=cal.idx*.003*along;rv.z-=.002*along;}
   if(j===2){rv.x-=.016*along;rv.y+=cal.idx*.016*along;rv.z+=.001*along;}
   // Press a spoke button: the tip moves in over the spoke.
   if(h.thumbPress>0&&j>0)rv.addScaledVector(tmp.a.set(.7,0,-.3),.012*h.thumbPress*j/2);
   // Reach: the thumb rests by the curled fingers, between grip and rest.
   rv2.lerpVectors(g0,r,.35);rv.lerp(rv2,h.point*.6);
   rv.lerp(tc.open[j],h.open);
   // Raised, open hand: the thumb lies beside the palm.
   if(h.hail){rv2.copy(tc.rest[j]);rv2.x=lerp(tc.cmc.x,rv2.x,.3);rv.lerp(rv2,h.hail);}
   rd.subVectors(rv,TJ[j]).normalize();
   aimBone(tc.th[j],tc.dirs[j],rd,TJ[j],h);
   TJ[j+1].copy(TJ[j]).addScaledVector(rd,tc.tl[j]);
  }
  for(let j=0;j<4;j++)capPoint(h.caps,48+j*3,TJ[j],h);
  // Palm: from above the wrist to the middle of the knuckles.
  capPoint(h.caps,60,cal.palmA,h);capPoint(h.caps,63,cal.palmB,h);
 }
 // Hand-space point → shell space, into a capsule array (no allocation).
 const cpv=new V();
 function capPoint(arr,o,p,h){cpv.copy(p).applyQuaternion(h.quat).add(h.pos);arr[o]=cpv.x;arr[o+1]=cpv.y;arr[o+2]=cpv.z;}
 // Contact-shadow capsules for the skin shader: 15 phalanges and the palm per hand.
 const CAP_R=[.0085,.0086,.0081,.0071],THUMB_R=.0098;
 function uploadCaps(){
  if(!real)return;
  const A=real.mesh.material.userData.uniforms.capA.value,B=real.mesh.material.userData.uniforms.capB.value;
  let k=0;
  for(const h of handState){
   const c=h.caps;
   for(let f=0;f<5;f++)for(let j=0;j<3;j++){
    const o=f*12+j*3,r=(f<4?CAP_R[f]:THUMB_R)*(1-.1*j)*.85;
    A[k*4]=c[o];A[k*4+1]=c[o+1];A[k*4+2]=c[o+2];A[k*4+3]=r;
    B[k*4]=c[o+3];B[k*4+1]=c[o+4];B[k*4+2]=c[o+5];B[k*4+3]=r*.92;k++;
   }
   A[k*4]=c[60];A[k*4+1]=c[61];A[k*4+2]=c[62];A[k*4+3]=.014;
   B[k*4]=c[63];B[k*4+1]=c[64];B[k*4+2]=c[65];B[k*4+3]=.016;k++;
  }
  // A capsule that is not a number (before the first pose, or a hand off screen) must never reach the
  // renderer: three reads a NaN first element as an array of vectors and throws on every frame.
  for(let i=0;i<A.length;i++){if(A[i]!==A[i])A[i]=0;if(B[i]!==B[i])B[i]=0;}
 }
 const TJ=[new V(),new V(),new V(),new V()];
 // Authored in wheel space at the normal grip. Both sides use the same
 // flexion angles because the right hand is mirrored in bind space.
 const padRest=[[.535,1.16,1.37],[.53,1.27,1.22]];
 const padPull=[[.535,1.16,1.49],[.53,1.27,1.316]];
 // ---- Hand frame on the rim (shell space) ----
 // World angle phi on the rim (0 = right, +CCW seen by the driver).
 const rimPoint=(phi,out)=>out.copy(centre).addScaledVector(R0,CABIN.rim*Math.cos(phi)).addScaledVector(U0,CABIN.rim*Math.sin(phi));
 const basis=new M();
 function gripFrame(h,phi,pos,quat){
  rimPoint(phi,pos);
  const ro=tmp.a.copy(R0).multiplyScalar(Math.cos(phi)).addScaledVector(U0,Math.sin(phi));
  // X = -(cos ro + sin N) (palm toward the bar), Z = cos N - sin ro (toward the wrist), Y = ro×N.
  const X=tmp.b.copy(ro).multiplyScalar(-CR).addScaledVector(N,-SR);
  const Z=tmp.c.copy(N).multiplyScalar(CR).addScaledVector(ro,-SR);
  const Y=tmp.d.crossVectors(ro,N);
  // Slant about the palm axis: the wrist drops for both hands.
  // Flatten the slant during a pull to advance the index knuckle.
  const ps=-h.side*(real?TILT-.17*h.paddle:TILT),c=Math.cos(ps),sn=Math.sin(ps);
  tmp.e.copy(Y).multiplyScalar(c).addScaledVector(Z,sn);Z.multiplyScalar(c).addScaledVector(Y,-sn);Y.copy(tmp.e);
  basis.makeBasis(X,Y,Z);quat.setFromRotationMatrix(basis);
  // The left hand's Y points to the index finger; mirror for the right.
  // (Both frames are right-handed; the right hand's index is at -Y.)
 }
 // Pointing frame: index along `dir`, back of the hand toward `up`.
 function pointFrame(h,tip,dir,pos,quat,palm=null){
  const Z=tmp.c.copy(dir).normalize().negate();
  const X=tmp.b.set(0,-1,0);if(palm)X.copy(palm); // palm down
  X.addScaledVector(Z,-X.dot(Z)).normalize();
  const Y=tmp.d.crossVectors(Z,X);
  basis.makeBasis(X,Y,Z);quat.setFromRotationMatrix(basis);
  // Place so the index tip of the point pose lands on `tip`.
  pos.copy(h.tipLocal.lengthSq()?h.tipLocal:POINT_TIP[h.side>0?1:0]).applyQuaternion(quat);
  pos.subVectors(tip,pos);
 }
 // Index fingertip of the point pose in hand space, per hand.
 const POINT_TIP=[-1,1].map(side=>{
  const s=-side; // left hand: index at +Y
  const f=FINGERS[0],k=KNUCKLE[0],p=new V(k.x,s*k.y,k.z);
  let x=p.x,z=p.z;const ang=POSE.point[0];
  for(let j=0;j<3;j++){x+=Math.sin(ang[j])*f.len[j];z+=-Math.cos(ang[j])*f.len[j];}
  return new V(x+.004,p.y,z-.004);
 });

 // ---- Two-bone arm ----
 // Elbow limits: the door panel (z -0.61) and, on the right, short of the car's centre line.
 const ELBOW_L=-.565,ELBOW_R=-.02;
 const pole=new V();
 function solveArm(h,shoulder,wrist){
  const S=shoulder,W=wrist,L1=CABIN.upper,L2=h.L2;
  const d=tmp.e.subVectors(W,S);let dist=d.length();
  const max=L1+L2-1e-4,min=Math.abs(L1-L2)+.02;
  if(dist>0)d.divideScalar(dist);else d.set(1,0,0);
  // Let the shoulder follow the last centimetre of a far paddle pull.
  const follow=Math.min(.016*h.paddle,Math.max(0,dist-max));
  S.addScaledVector(d,follow);dist-=follow;
  if(dist>max||dist<min){dist=clamp(dist,min,max);W.copy(S).addScaledVector(d,dist);}
  const a=(L1*L1-L2*L2+dist*dist)/(2*dist),hh=Math.sqrt(Math.max(0,L1*L1-a*a));
  // Elbows down and slightly out, a little back.
  pole.set(-.2,-.62,h.side*(h.side<0?.55:.85));
  pole.addScaledVector(d,-pole.dot(d)).normalize();
  h.elbow.copy(S).addScaledVector(d,a).addScaledVector(pole,hh);
  // Keep the left elbow off the door and the right off the console.
  if(h.side<0&&h.elbow.z<ELBOW_L)h.elbow.z=ELBOW_L;
  if(h.side>0&&h.elbow.z>ELBOW_R)h.elbow.z=ELBOW_R;
  // Restore exact lengths after the clamp: re-solve the elbow on the
  // circle of solutions nearest the clamped point.
  if((h.side<0&&h.elbow.z===ELBOW_L)||(h.side>0&&h.elbow.z===ELBOW_R)){
   const w=tmp.f.subVectors(h.elbow,S);w.addScaledVector(d,-w.dot(d));
   if(w.lengthSq()>1e-10){w.normalize();h.elbow.copy(S).addScaledVector(d,a).addScaledVector(w,hh);}
  }
 }

 // ---- Pose writing ----
 const X_=new V(),Y_=new V(),Z_=new V(),P_=new V();
 function setBone(i,origin,x,y,z){
  const b=bones[i];b.position.copy(origin);basis.makeBasis(x,y,z);b.quaternion.setFromRotationMatrix(basis);
 }
 // Limb frame: Y along the limb, X toward `ref` (orthogonalised).
 function limbBone(i,from,to,ref){
  Y_.subVectors(to,from).normalize();
  X_.copy(ref).addScaledVector(Y_,-ref.dot(Y_));
  if(X_.lengthSq()<1e-8)X_.set(0,1,0).addScaledVector(Y_,-Y_.y);
  X_.normalize();Z_.crossVectors(X_,Y_);
  setBone(i,from,X_,Y_,Z_);
 }
 const olec=new V(),dorsal=new V(),twist=new V(),handX=new V(),fa=new V(),ua=new V();
 const jointA=new V(),jointB=new V(),seg=new V();
 const handQ=new Q(),local=new Q(),rotY=new Q(),splayQ=new Q(),yAxis=new V(0,1,0),xAxis=new V(1,0,0);
 function poseArm(h){
  const arm=h.arm,S=h.shoulder,E=h.elbow,W=h.wrist;
  // Back of the elbow: outside of the bend.
  ua.subVectors(E,S).normalize();fa.subVectors(W,E).normalize();
  olec.copy(ua).sub(fa);
  if(olec.lengthSq()<1e-6)olec.copy(pole);
  limbBone(arm.upper,S,E,olec);
  // Forearm twist from the elbow's reference to the back of the hand.
  handX.set(-1,0,0).applyQuaternion(h.quat); // dorsal side of the hand
  dorsal.copy(handX).addScaledVector(fa,-handX.dot(fa)).normalize();
  const o=tmp.f.copy(olec).addScaledVector(fa,-olec.dot(fa)).normalize();
  twist.copy(o).add(dorsal);
  if(twist.lengthSq()<1e-4)twist.crossVectors(fa,o);
  twist.normalize();
  P_.copy(E);limbBone(arm.fore[0],P_,W,o);
  limbBone(arm.fore[1],P_,W,twist);
  limbBone(arm.fore[2],P_,W,dorsal);
  // Hand.
  const hb=bones[arm.hand];hb.position.copy(h.pos);hb.quaternion.copy(h.quat);
  if(real){FOREARM??=[['lowerarm01',twist],['lowerarm02',dorsal]];realPose(h);return;}
  // Fingers: knuckle, then flex about -Y of the hand (mirrored hands share it).
  const s=-h.side;
  for(let i=0;i<4;i++){
   const f=FINGERS[i],k=KNUCKLE[i],ang=h.angles[i];
   jointA.set(k.x,s*k.y,k.z);
   splayQ.setFromAxisAngle(xAxis,s*f.splay*(1-.6*h.tight)*(1+h.open*.8));
   let cum=0;
   for(let j=0;j<3;j++){
    cum=ang[j];
    rotY.setFromAxisAngle(yAxis,-cum);
    local.copy(splayQ).multiply(rotY);
    const b=bones[arm.fingers[i][j]];
    b.quaternion.copy(h.quat).multiply(local);
    b.position.copy(jointA).applyQuaternion(h.quat).add(h.pos);
    seg.set(0,0,-f.len[j]).applyQuaternion(local);
    jointA.add(seg);
   }
  }
  // Thumb from its joint positions (hand space).
  const tj=h.thumbJoints;
  for(let j=0;j<3;j++){
   jointA.copy(tj[j]);jointB.copy(tj[j+1]);
   Z_.subVectors(jointA,jointB).normalize();             // -Z distal
   // Palmar side: toward the bar axis (hand-space Y line), else toward +X.
   X_.set(-jointB.x,0,-jointB.z);
   X_.addScaledVector(Z_,-X_.dot(Z_));
   if(X_.lengthSq()<1e-8)X_.set(1,0,0);
   X_.normalize();Y_.crossVectors(Z_,X_);
   // Hand-space to shell space.
   X_.applyQuaternion(h.quat);Y_.applyQuaternion(h.quat);Z_.applyQuaternion(h.quat);
   P_.copy(jointA).applyQuaternion(h.quat).add(h.pos);
   setBone(h.arm.thumb[j],P_,X_,Y_,Z_);
  }
 }
 // Blend the finger angles and thumb joints for this frame.
 function fingerPose(h,anchor){
  // Rim-rest swell under each finger: index side sits higher on the rim.
  for(let i=0;i<4;i++){
   const f=FINGERS[i];
   // Local rim angle under this finger (index toward the top of the rim).
   const a=anchor+(h.side>0?1:-1)*f.y/CABIN.rim;
   const sw=thumbSwell(a);
   const g0=grips[0][i].ang,g1=grips[1][i].ang,out=h.angles[i];
   for(let j=0;j<3;j++){
    let v=lerp(g0[j],g1[j],sw);
    v+=h.tight*(j===0?.02:.05)*(j+1)/2-(1-h.tight)*.0;
    // Paddle: index and middle hook behind the spoke, then pull.
    if(i<2&&h.paddle>0)v+=h.paddle*PADDLE_REACH[j]+h.press*PADDLE_PULL[j];
    v=lerp(v,POSE.point[i][j],h.point);
    v=lerp(v,POSE.open[i][j],h.open);
    out[j]=lerp(v,FIST[j],h.fist);
   }
  }
  const s=-h.side,tsw=thumbSwell(anchor+(h.side>0?1:-1)*.044/CABIN.rim);
  for(let j=0;j<4;j++){
   const g0=THUMB.grips[0][j],g1=THUMB.grips[1][j],p=THUMB.point[j],o=THUMB.open[j],pr=THUMB.press[j];
   let x=lerp(g0[0],g1[0],tsw),y=lerp(g0[1],g1[1],tsw),z=lerp(g0[2],g1[2],tsw);
   x=lerp(x,pr[0],h.thumbPress);y=lerp(y,pr[1],h.thumbPress);z=lerp(z,pr[2],h.thumbPress);
   x=lerp(x,p[0],h.point);y=lerp(y,p[1],h.point);z=lerp(z,p[2],h.point);
   x=lerp(x,o[0],h.open);y=lerp(y,o[1],h.open);z=lerp(z,o[2],h.open);
   // Lift the thumb clear of the rim while it opens or closes.
   const lift=4*h.open*(1-h.open)*(j>1?.016:.006);x-=lift*.5;z+=lift;

   h.thumbJoints[j].set(x,s*y,z);
  }
  // Keep thumb bone lengths exact (positions are blended).
  for(let j=0;j<3;j++){
   const a=h.thumbJoints[j],b=h.thumbJoints[j+1];
   seg.subVectors(b,a).setLength(THUMB_LEN[j]);b.copy(a).add(seg);
  }
 }

 // ---- Figure ----
 const eul=new T.Euler();
 // The rest pose comes with the model; the pelvis and legs stay in the seat.
 const figure=handsModel?driverFigure(handsModel,rig,bones):null;
 const restOf=i=>{
  const m=figure?figure.rest(bones[i].name):new M(),p=new V(),q=new Q();
  m.decompose(p,q,new V());bones[i].position.copy(p);bones[i].quaternion.copy(q);
  return {p,q};
 };
 const SEAT={pelvis:restOf(pelvis),chest:restOf(chest),neck:restOf(neck),head:restOf(head)};
 for(const b of bones)if(/^(thigh|shin)/.test(b.name))restOf(bones.indexOf(b));
 let lastView=-1,shownAlpha=-1;
 // How the body sits now (radians, metres): chest roll and pitch, head yaw, pitch and roll, breath, shrug.
 const sit={roll:0,pitch:0,yaw:0,nod:0,tilt:0,breath:0,shrug:0,twist:0};
 const chestQ=new Q(),neckQ=new Q();
 function poseFigure(){
  if(!figure)return;
  const P=SEAT.pelvis.p;
  // The torso pivots at the hips.
  // From the seat the body holds still under the camera and sits further back, below the eyes.
  const seat=lastView===1?1-shownAlpha:0,out=1-seat;
  own.set(-.12*seat,-.07*seat,0);
  chestQ.setFromEuler(eul.set(sit.roll*out,sit.twist*out,sit.pitch*out,'YXZ'));
  const c=bones[chest],n=bones[neck],h=bones[head];
  c.quaternion.copy(chestQ).multiply(SEAT.chest.q);
  c.position.subVectors(SEAT.chest.p,P).applyQuaternion(chestQ).add(P).add(own);c.position.y+=sit.breath*.6;
  // The neck takes half the head's turn; the head stays level over a leaning body.
  neckQ.setFromEuler(eul.set(sit.roll*.5+sit.tilt*.5,sit.twist*.5+sit.yaw*.4,sit.pitch*.55+sit.nod*.5,'YXZ'));
  n.quaternion.copy(neckQ);
  n.position.subVectors(SEAT.neck.p,P).applyQuaternion(chestQ).add(P).add(own);n.position.y+=sit.breath;
  h.position.subVectors(SEAT.head.p,SEAT.neck.p).applyQuaternion(neckQ).add(n.position);
  h.quaternion.setFromEuler(eul.set(sit.tilt,sit.yaw,sit.nod,'YXZ'));
  bones[shades].position.copy(h.position);bones[shades].quaternion.copy(h.quaternion);
 }
 // A shoulder joint carried by the chest.
 const own=new V();
 function carry(p){if(figure){p.sub(SEAT.pelvis.p).applyQuaternion(chestQ).add(SEAT.pelvis.p).addScaledVector(own,.65);p.y+=sit.shrug;}}

 // ---- Frame update core (used for the bind pose too) ----
 const shoulderBase=arms.map(a=>new V(CABIN.shoulder[0],CABIN.shoulder[1],CABIN.hub[2]+a.side*CABIN.shoulder[2]));
 if(steering)for(const s of shoulderBase)s.z+=H.z-CABIN.hub[2];
 function poseAll(th_,breath,lean_){
  poseFigure();
  for(const h of handState){
   h.shoulder.copy(shoulderBase[h.side>0?1:0]);
   carry(h.shoulder);
   h.shoulder.y+=breath;
   // Reaching hand leans its shoulder forward.
   h.shoulder.x+=lean_*(h.reach?1:.4);
   // The optional model-free fingers open straight. Clear the dash as they unfold.
   if(!real&&h.open)h.pos.addScaledVector(N,.028*h.open);
   fingerPose(h,h.mode==='fly'?h.target:h.anchor);
   if(real){
    // Roll the raised wrists toward the leather
    // before solving the elbow. Both forearm segments follow naturally.
    const side=h.side<0?real.sides.L:real.sides.R;
    const raised=upperArc(h);
    h.wristLocal.copy(side.wrist).applyAxisAngle(yAxis,(h.side<0?.177:.145)*raised);
   }
   h.wrist.copy(h.wristLocal).applyQuaternion(h.quat).add(h.pos);
   solveArm(h,h.shoulder,h.wrist);
   // If the arm could not reach, pull the hand back with it.
   tmp.g.copy(h.wristLocal).applyQuaternion(h.quat);
   h.pos.subVectors(h.wrist,tmp.g);
   poseArm(h);
  }
  uploadCaps();
 }

 // Bind pose: hands at rest on a straight wheel.
 for(const h of handState){h.contact=h.anchor=restAnchor(h.side);gripFrame(h,h.anchor,h.pos,h.quat);}
 poseAll(0,0,0);
 for(const b of bones)b.updateMatrix();

 rig.updateMatrixWorld(true);
 const skeleton=new T.Skeleton(bones);
 if(figure&&real)figure.hands(real.mesh);

 // ---- Live state ----
 // Scalar state in a typed array: closure variables holding doubles would
 // box a new number on every write.
 const ST=new Float64Array(12);
 const BD=new Float64Array(24);
 let lastMode,lastLight=null,lastFinished=false;
 let parkHeld=false;
 const queue=[];
 const api={handsMesh:real?.mesh??null,real,group:rig,figure,sit,skeleton,bones,hands:handState,cabin:CABIN,
  debug:{steer:null},info:null,trigger,update,setView,fade,reset};
 // Both hands back on the wheel at once, nothing queued.
 function reset(){
  queue.length=0;ST[9]=0;
  for(const h of handState){
   h.mode='grip';h.feed=0;h.slide=false;h.reach=null;h.contact=h.anchor=ST[0]+restAnchor(h.side);h.open=h.fist=h.hail=h.point=h.paddle=h.press=h.thumbPress=0;
   h.paddleOn=h.thumbOn=false;h.landed=ST[3];
  }
  ST[5]=0;
  BD.fill(0);
 }

 // After a shuffle the requested paddle may be on the opposite side.
 // Keep the grip rather than squeeze empty air or reach across the hub.
 function pull(h){
  if(h.mode!=='grip'||Math.abs(rel(h.side,h.contact)-REST)>3*DEG)return;
  h.paddleT=0;h.paddleOn=true;
 }
 function trigger(name){if(queue.length<8)queue.push(name);}
 // Keys the game already uses: L (light), I (screen page), M (mute), Space at
 // rest (parking brake). play.js may also pass `events` and `mode`.
 if(typeof addEventListener==='function'){
  addEventListener('keydown',e=>{
   if(e.repeat||e.target?.closest?.('input,textarea'))return;
   if(e.code==='KeyL')trigger('light');
   else if(e.code==='KeyI')trigger('screen');
   else if(e.code==='KeyM')trigger('mute');
   else if(e.code==='Space')parkHeld=true;
  });
  addEventListener('keyup',e=>{if(e.code==='Space')parkHeld=false;});
 }

 // The figure's opacity: 1 drawn, 0 not drawn at all (the cockpit: the camera is in its head), and
 // in between blended, as the start sequence brings the camera over the boot into the seat
 // (Tools/start-camera.js). The blended variant is its own program, compiled in the start's rehearsal.
 // Returns the opacity it replaced.
 function fade(alpha){
  const a=alpha>=.995?1:alpha<=.005?0:alpha,was=shownAlpha;
  if(a===shownAlpha)return was;
  if(figure){
   const m=figure.figure.material,blended=a>0&&a<1;
   if(m.transparent!==blended){m.transparent=blended;m.needsUpdate=true;}
   m.opacity=blended?a:1;
   m.colorWrite=m.depthWrite=a>0;
   figure.alpha=a;
  }
  shownAlpha=a;
  return was;
 }
 function setView(view){
  fade(view===1?0:1);
  lastView=view;
 }
 setView(0);

 // Start a reach with the given target key.
 function startReach(key){
  const target=CABIN.targets[key];if(!target)return false;
  const h=handState[target.hand>0?1:0],other=handState[target.hand>0?0:1];
  if(h.mode!=='grip'||other.mode!=='grip')return false;
  // Not with the wheel far round: the hand would cross the other arm.
  if(Math.abs(ST[0])>1.2)return false;
  h.mode='reach';h.reach=target;h.t=0;h.fromPos.copy(h.pos);h.fromQuat.copy(h.quat);
  return true;
 }
 const reachT={out:.34,press:.11,hold:.12,back:.34};
 const reachPos=new V(),reachQuat=new Q(),pressDir=new V(),tipAt=new V(),gripPos=new V(),gripQuat=new Q();

 // Past a comfortable reach the leather slides through a hand rather than
 // carrying it over the top, so the forearm stays low and off the road view.
 function lowArc(psi){const k=25*DEG;return psi>k?k+Math.min(psi-k,83*DEG)*.33:psi<-k?-k+Math.max(psi+k,-65*DEG)*.55:psi;}
 // Clear of the rim: back toward the driver and out from the wheel centre.
 const AHEAD=new V(1,0,.25),offA=new V(),offB=new V(),pathA=new V(),pathB=new V(),viaV=new V();
 function clearOff(phi,out){const b=.05,o=.045;return out.copy(N).multiplyScalar(b).addScaledVector(R0,o*Math.cos(phi)).addScaledVector(U0,o*Math.sin(phi));}
 // Staged move from A to B (u 0 → 1): leave A along offA (fingers opening),
 // travel with an arc toward the driver, arrive along offB and settle.
 // Phases of u: 0-.12 let go (fingers unwrap in place), .12-.25 back off
 // the rim, .25-.75 travel, .75-.88 approach, .88-1 close the grip.
 function transit(h,u,posA,quatA,oA,posB,quatB,oB,via=null){
  // During a shuffle back away as the fingers open to clear the dash.
  const shuffle=real&&h.mode==='fly';
  const a=shuffle?smooth(u/.14):smooth((u-.12)/.13),b=smooth((u-.25)/.5),c=shuffle?smooth((u-.86)/.14):smooth((u-.75)/.13);
  pathA.copy(posA).add(oA);pathB.copy(posB).add(oB);
  if(u<=.25){h.pos.copy(posA).addScaledVector(oA,a);h.quat.copy(quatA);}
  else if(u<=.75){h.pos.lerpVectors(pathA,pathB,b).addScaledVector(N,.03*Math.sin(Math.PI*b));if(via)h.pos.addScaledVector(via,Math.sin(Math.PI*b));h.quat.slerpQuaternions(quatA,quatB,b);}
  else{h.pos.lerpVectors(pathB,posB,c);h.quat.copy(quatB);}
 }
 // Fingers open while leaving a grip and close only once the hand is there.
 const opening=u=>u<.12?smooth(u/.12):u<.88?1:1-smooth((u-.88)/.12);
 function flyTo(h,psiTarget,previous,slide=false){
  h.slide=slide;
  h.mode='fly';h.t=0;h.dur=clamp(.26-Math.abs(ST[2])*.008,.16,.26);
  h.fromPos.copy(h.pos);h.fromQuat.copy(h.quat);h.fromPhi=h.contact-previous;
  const land=clamp(ST[0]+clamp(ST[2]*h.dur*.5,-.45,.45),-TAU,TAU);
  h.target=land+(h.side>0?psiTarget:Math.PI-psiTarget);
 }
 function update(pose={},dt=0,{view=lastView,steer=0,mode,events,light,road}={}){
  dt=clamp(dt||0,0,.1);ST[3]+=dt;
  if(view!==lastView)setView(view);
  // Wheel angle as play.js turns it.
  const target=api.debug.steer??rimAngle(pose.steer||0);
  if(api.debug.steer!=null&&steering)steering.quaternion.setFromAxisAngle(C,target);
  const previous=ST[0];
  ST[0]=target;
  const raw=dt>0?(ST[0]-ST[1])/dt:0;ST[1]=ST[0];
  ST[2]+=(raw-ST[2])*(dt>0?1-Math.exp(-dt/.05):0);
  ST[6]=Math.abs(ST[2])<.4?ST[6]+dt:0;
  // Events: paddles (pose.paddle edge), drive mode, the trial's finish.
  if(events)for(let i=0;i<events.length;i++)trigger(events[i]);
  const paddle=pose.paddle||0;
  if(paddle&&paddle!==ST[10]){
   // Direct input should never wait behind a queued console reach.
   const h=handState[paddle>0?1:0];
   pull(h);
  }
  ST[10]=paddle;
  if(mode!==undefined){if(lastMode!==undefined&&mode!==lastMode)trigger('mode');lastMode=mode;}
  if(pose.finished&&!lastFinished)trigger('finish');lastFinished=!!pose.finished;
  if(parkHeld&&Math.abs(pose.speed||0)<.3){trigger('park');parkHeld=false;}
  const lightName=light??findScene()?.userData?.daylight;
  if(lightName!==lastLight){
   lastLight=lightName;
   if(real)real.mesh.material.userData.uniforms.panelSpill.value=lightName==='night'?1:0;
   if(figure)figure.night.value=lightName==='night'?1:0;
  }
  // Grip: tighter under braking and on jolts, looser on a calm straight.
  // Contact retains the last hit. Only a fresh hit should close the grip.
  const hit=pose.impact;
  const impulse=typeof hit==="number"?hit:hit?.age<.1?hit.strength:0;
  const jolt=Math.max(impulse||0,pose.scrape?1:0);
  ST[8]=Math.max(ST[8]*Math.exp(-dt/.35),clamp(jolt,0,1));
  const tightTarget=clamp((pose.brake||0)*.8+ST[8],0,1)-(ST[6]>1.5&&Math.abs(ST[0])<.15?.6:0);
  // Input that cuts reaches short.
  const steering_=Math.abs(steer||0)>.12||Math.abs(ST[2])>1.2;
  ST[9]=Math.max(0,ST[9]-dt);
  // Process one queued event when a hand is free.
  if(queue.length&&ST[9]<=0){
   const ev=queue[0];
   let done=true;
   if(ev==='shift-up'||ev==='shift-down'){
    const h=handState[ev==='shift-up'?1:0];
    pull(h);
   }else if(ev==='mute'||ev==='volume-up'||ev==='volume-down'){
    const h=handState[0];if(h.mode==='grip'){h.thumbT=0;h.thumbOn=true;}
   }else if(ev==='finish'){
    const h=handState[1];if(h.mode==='grip'&&!steering_){h.mode='wave';h.t=0;BD[17]=2.2;h.fromPos.copy(h.pos);h.fromQuat.copy(h.quat);}
   }else{
    const key=ev==='light'?'light':ev==='screen'?'screen':ev==='mode'?'mode':ev==='park'?'park':null;
    // A busy hand (mid-regrip) takes the request a moment later; give up after a second.
    if(key)done=(!steering_&&startReach(key))||ST[4]>1;
   }
   if(done){queue.shift();ST[9]=.15;ST[4]=0;}else ST[4]+=dt;
  }
  // Shuffle: release a hand at the end of its arc while the other holds.
  const top=real?108*DEG:HIGH;
  // A slow quarter-turn keeps the paddle grip. For a fast sweep,
  // progressively feed the rim between 149 and 252 degrees/second.
  const fast=real?smooth((Math.abs(raw)-2.6)/1.8):0;
  const dir=Math.abs(ST[2])>.3?Math.sign(ST[2]):Math.abs(steer||0)>.12&&Math.sign(steer)!==Math.sign(ST[0])?Math.sign(steer):0;
  // Look a little ahead; on a countersteer (input against the wheel's
  // motion) look further, so the hands lead the reversal.
  const counter=Math.abs(steer)>.12&&Math.abs(ST[2])>.3&&Math.sign(steer)!==dir;
  const lead=dir*clamp(Math.abs(ST[2])*.04,0,.18)+(counter?dir*.45:0);
  for(const h of handState){
   const other=handState[h.side>0?0:1];
   if(h.mode!=='grip')continue;
   const psi=rel(h.side,h.anchor-ST[0]),psiNext=rel(h.side,h.anchor-ST[0]-lead);
   const ready=other.mode==='grip'&&(real||ST[3]-other.landed>.05);
   // Never lift the upper hand if its partner was already below
   // the hub. Bring the lower hand back first, on either lock.
   const canHold=!real||rel(other.side,other.anchor-previous)>=0;
   const low=psiNext<LOW||(real&&rel(h.side,h.anchor-previous)<0&&
     rel(other.side,other.anchor-ST[0]-lead)>top);
   if(ready&&canHold&&(low||psiNext>top)){
    flyTo(h,low?55*DEG:real?REST:-50*DEG,previous);
   }else if(psi<LOW-HARD||psi>HIGH+HARD){
    const c=clamp(psi,LOW-HARD,HIGH+HARD);h.anchor=ST[0]+(h.side>0?c:Math.PI-c);
   }else if(real&&ready&&canHold&&Math.abs(ST[0])>50*DEG&&ST[6]>.45&&ST[3]-other.landed>.12&&
            !h.paddleOn&&!other.paddleOn&&(h.pos.y<H.y-.125||h.pos.y>H.y+.153)){
    // A held bend outlasts the initial paddle grip. Recover the low
    // hand first, then unload the arm stretched across the instruments.
    flyTo(h,(psi<0?12:38)*DEG,previous,true);
   }else if(ready&&canHold&&ST[6]>.45&&Math.abs(ST[0])<.5&&Math.abs(psi-REST)>32*DEG&&ST[3]-other.landed>.25){
    // Settle back to quarter to three on a steady wheel.
    flyTo(h,REST,previous);
   }
  }
  // With only one hand on the wheel, feed the leather through the
  // palm at the travel limit until the returning fingers close.
  if(real)for(const h of handState){
   const other=handState[h.side>0?0:1];
   if(h.mode!=='grip'||other.mode!=='fly')continue;
   const psi=rel(h.side,h.anchor-ST[0]),c=clamp(psi,0,top);
   if(c!==psi)h.anchor=ST[0]+(h.side>0?c:Math.PI-c);
  }
  // Advance each hand.
  ST[7]+=dt*TAU/4.2;
  const breath=Math.sin(ST[7])*.0035;
  let leanTarget=0;
  for(const h of handState){
   h.tight+=(clamp(tightTarget,-.6,1)-h.tight)*(1-Math.exp(-dt/.12));
   // Paddle pull and thumb press timelines.
   if(h.paddleOn){
    h.paddleT+=dt;
    const t=h.paddleT;
    // Follow the same 7 degree pull and return as animatePaddles.
    const held=paddle===h.side||t<=.15;
    h.press+=((held?1:0)-h.press)*(1-Math.exp(-dt*(held?45:22)));
    h.paddle=smooth(t/.055)*(1-smooth((t-.155)/.12));
    if(t>.28||h.mode!=='grip'){h.paddleOn=false;h.paddle=h.press=0;}
   }
   if(h.thumbOn){h.thumbT+=dt;const t=h.thumbT;h.thumbPress=t<.12?smooth(t/.12):t<.3?1:1-smooth((t-.3)/.15);if(t>.45){h.thumbOn=false;h.thumbPress=0;}}
   if(h.mode==='grip'){
    // Anchor tracks the shuffle cadence. During a fast turn let the
    // leather feed through the grip at the ends of the comfortable
    // arc. Use the actual section under the fingers for the wrap.
    if(real){
     // Let the rim feed back on unwind until the next regrip.
     // Otherwise the same stretch recurs on the opposite arm.
     if(h.slide)h.feed=Math.min(1,h.feed+dt*6);
     else if(Math.abs(rel(h.side,h.anchor-previous)-REST)<5*DEG)h.feed=fast;
     else h.feed=Math.max(h.feed,Math.min(fast,h.feed+dt*6));
     const psi=rel(h.side,h.anchor-ST[0]);
     const c=lerp(lowArc(psi),clamp(psi,0,36*DEG),h.feed);
     h.contact=ST[0]+(h.side>0?c:Math.PI-c);
    }else h.contact=h.anchor;
    gripFrame(h,h.contact-ST[0]-h.side*(real?.04:.056)*h.paddle,h.pos,h.quat);
    // Squeezing a paddle: the hand rolls round the rim toward the blade.
    if(real&&h.paddle>0)h.quat.multiply(rotY.setFromAxisAngle(yAxis,-.38*h.paddle));
    h.open+=(0-h.open)*(1-Math.exp(-dt/.05));h.point+=(0-h.point)*(1-Math.exp(-dt/.06));h.fist=0;
   }else if(h.mode==='fly'){
    h.t+=dt/h.dur;
    // Keep the landing point inside a comfortable window as the wheel moves.
    // Both sides land above the hub. Their elevations add to
    // 180° minus their separation, so leave 46° between thumbs.
    const other=handState[h.side>0?0:1];
    const mate=rel(other.side,other.anchor-ST[0]);
    const psi=rel(h.side,h.target-ST[0]),lo=real?REST:LOW+25*DEG;
    const hi=real?Math.min(REST+50*DEG,134*DEG-mate):REST+50*DEG;
    if(psi<lo||psi>hi){const c=clamp(psi,lo,hi);h.target=ST[0]+(h.side>0?c:Math.PI-c);}
    const u=Math.min(1,h.t);
    // Feed the rim through a cupped hand, including the long
    // return. Interpolating the chord would cut through the hub.
    const start=rel(h.side,h.fromPhi);
    if(real&&(h.slide||Math.abs(start)<60*DEG)){
     const angle=lerp(start,rel(h.side,h.target-ST[0]),smooth(u));
     h.contact=ST[0]+(h.side>0?angle:Math.PI-angle);
     gripFrame(h,h.contact-ST[0],h.pos,h.quat);
     h.open=h.fist=h.point=0;
    }else{
     h.contact=h.target;
     gripFrame(h,h.target-ST[0],gripPos,gripQuat);
     clearOff(h.fromPhi,offA);clearOff(h.target-ST[0],offB);
     // More clearance for the extended middle finger by the light switch.
     if(real&&h.side<0){offA.addScaledVector(N,.022);offB.addScaledVector(N,.022);}
     transit(h,u,h.fromPos,h.fromQuat,offA,gripPos,gripQuat,offB);
     if(real&&u>.25&&u<.75){
      // Follow the outer arc so the fingers stay clear of the spokes.
      const r=tmp.a.subVectors(h.pos,centre);
      r.addScaledVector(N,-r.dot(N));
      h.pos.addScaledVector(r,(CABIN.rim+.045)/Math.max(r.length(),1e-6)-1);
     }
     h.open=opening(u);h.point=0;
     // Straighten the fingers while still clear of the leather.
     h.fist=smooth((u-.2)/.1)*(1-smooth((u-.65)/.10));
    }
    if(h.t>=1){h.mode='grip';h.feed=fast;h.contact=h.anchor=h.target;h.landed=ST[3];h.open=0;}
   }else if(h.mode==='reach'||h.mode==='wave'){
    h.t+=dt;
    const r=h.reach,wave=h.mode==='wave';
    const raised=wave&&lastView!==1&&!!figure; // seen from outside: an open hand in the air
    const out=raised?.5:wave?.3:reachT.out,press=raised?1.3:wave?.45:reachT.press,hold=wave?0:reachT.hold,back=raised?.6:wave?.3:reachT.back;
    const t1=out,t2=t1+press,t3=t2+hold,t4=t3+(wave?0:press),t5=t4+back;
    // Steering input arrives: go straight back the way it came.
    if(steering_&&h.t<t4)h.t=h.t<t1?t4+(1-h.t/t1)*back:t4;
    if(raised){
     // Above the windscreen, beside the head, rocking twice from the elbow.
     const rock=Math.sin(clamp((h.t-t1)/press,0,1)*TAU*2);
     tipAt.set(-.45,1.45,H.z+.33+.035*rock);
     pressDir.set(.12,1,-.16+.2*rock);
     pointFrame(h,tipAt,pressDir,reachPos,reachQuat,AHEAD);
     offB.copy(pressDir).normalize().multiplyScalar(-.03);
    }else if(wave){
     tipAt.copy(H).addScaledVector(R0,.21).addScaledVector(U0,.21).addScaledVector(N,.07);
     pressDir.set(.35,1,.15);
     pointFrame(h,tipAt,pressDir,reachPos,reachQuat);
     if(h.t>t1&&h.t<t2)reachPos.addScaledVector(R0,.014*Math.sin((h.t-t1)*24));
     offB.copy(pressDir).normalize().multiplyScalar(-.03);
    }else{
     pressDir.fromArray(r.press).normalize();
     tipAt.fromArray(r.at);
     // Press 7 mm (or pull the parking brake switch up 6 mm).
     let depth=-.004;
     if(h.t>t1&&h.t<t4)depth=h.t<t2?lerp(-.004,.003,smooth((h.t-t1)/press)):h.t<t3?.003:lerp(.003,-.004,smooth((h.t-t3)/press));
     if(r.pull&&h.t>t2&&h.t<t4)depth=.003-.009*smooth((h.t-t2)/press);
     tipAt.addScaledVector(pressDir,depth-.004);
     pointFrame(h,tipAt,pressDir,reachPos,reachQuat);
     offB.copy(pressDir).multiplyScalar(-.035);
    }
    gripFrame(h,h.contact-ST[0],gripPos,gripQuat);
    clearOff(h.contact-ST[0],offA);
    const u=h.t<t1?h.t/t1:h.t<t4?1:Math.max(0,1-(h.t-t4)/back);
    if(r?.via)viaV.fromArray(r.via);
    transit(h,u,gripPos,gripQuat,offA,reachPos,reachQuat,offB,r?.via?viaV:null);
    const b=smooth((u-.25)/.5);
    h.open=wave?(u<.12?smooth(u/.12):1):(h.side<0?.7:1)*smooth(u/.12)*(1-b);h.point=wave?0:b;h.fist=0;h.hail=raised?smooth(u/.3):0;
    if(!wave)leanTarget=Math.max(leanTarget,b*clamp(tipAt.distanceTo(h.shoulder)-.48,0,.08));
    if(h.t>=t5){h.mode='grip';h.hail=0;h.feed=0;h.slide=false;h.reach=null;h.landed=ST[3];h.point=0;}
   }
  }
  ST[5]+=(leanTarget-ST[5])*(1-Math.exp(-dt/.12));
  // The road's heading a second or so on, against the car's (0 when unknown or facing the wrong way).
  const bend=Number.isFinite(road)?wrapAngle(road-(pose.yaw||0)):0;
  BD[22]=Math.abs(bend)<1.3?bend:0;
  live(pose,dt,breath,steering_);
  poseAll(ST[0],breath,ST[5]);
  // The rolled sleeve rides up on the inside of a bent elbow. Tilt
  // only the cloth around the roll, keeping the open arm edge covered.
  if(real){
   const left=handState[0];
   const bend=smooth((left.wrist.y-H.y-.14)/.065);
   if(bend){
    const cloth=bones[left.arm.fore[0]];
    fa.subVectors(left.wrist,left.elbow).normalize();
    ua.subVectors(left.shoulder,left.elbow).normalize();
    X_.crossVectors(fa,ua).normalize();
    rotY.setFromAxisAngle(X_,.21*bend);
    cloth.quaternion.premultiply(rotY);
    cloth.position.addScaledVector(fa,.056).addScaledVector(fa.applyQuaternion(rotY),-.056);
   }
  }
  // Glasses by day only.
  const day=lightName==='day'||lightName==='golden'||lightName==='sunrise';
  bones[shades].scale.setScalar(day?1:1e-4);
 }

 // ---- The body in the moving car ----
 // Read from the pose alone (speed, heading), so replays move the driver as the drive did.
 // BD: 0 speed, 1 heading, 2 primed, 3 forward and 4 sideways acceleration, 5/6 roll and its
 // rate, 7/8 pitch, 9/10 head pitch, 11/12 head tilt, 13 yaw, 14 glance clock, 15 which mirror,
 // 16 flinch, 17 cheer, 18 idle clock, 19 nod, 20 calm time,
// 21 brace, 22 the road's turn ahead.
 const motion=()=>{const m=globalThis.document?.documentElement?.dataset?.motion;return m==='minimal'?.15:m==='reduced'?.5:1;};
 // A damped spring in slot i (rate in i+1), stepped finely enough for a slow frame.
 function sway(i,target,w,z,dt){
  const n=Math.ceil(dt/.02),h=n?dt/n:0;
  for(let k=0;k<n;k++){BD[i+1]+=(w*w*(target-BD[i])-2*z*w*BD[i+1])*h;BD[i]+=BD[i+1]*h;}
  return BD[i];
 }
 // Seconds between looks at a mirror, and which: 1 the driver's door, 2 the inside mirror.
 const GLANCE=[[7,2],[11,1],[8,2],[14,2],[9,1]];
 function live(pose,dt,breath,busy){
  const speed=pose.speed||0,yaw=pose.yaw||0,k=motion();
  if(dt>0){
   const turn=wrapAngle(yaw-BD[1])/dt,push=(speed-BD[0])/dt;
   // A jump (a reset, a recover, a cut in a replay) is not a movement.
   const cut=!BD[2]||Math.abs(turn)>9||Math.abs(push)>400;
   const f=1-Math.exp(-dt/.05);
   BD[3]+=((cut?0:clamp(push,-60,25))-BD[3])*f;
   BD[4]+=((cut?0:clamp(turn*speed,-15,15))-BD[4])*f;
   BD[0]=speed;BD[1]=yaw;BD[2]=1;
   // Hitting something: the head ducks and the shoulders come up.
   if(BD[3]<-22)BD[16]=1;else BD[16]*=Math.exp(-dt/.45);
   BD[21]+=(clamp(pose.brake||0,0,1)*smooth(speed/8)-BD[21])*(1-Math.exp(-dt/.09)); // braced on the pedal and the wheel
   BD[17]=Math.max(0,BD[17]-dt);BD[18]+=dt;
   // Glance at a mirror now and then on a calm straight, and at the start line.
   const calm=!busy&&Math.abs(ST[0])<.25&&speed>-.3;
   BD[20]=calm?BD[20]+dt:0;BD[14]+=dt;
   const next=GLANCE[BD[15]%GLANCE.length];
   if(BD[14]>=next[0]+.9){BD[14]=0;BD[15]++;}
   else if(BD[14]>next[0]&&BD[14]-dt<=next[0]&&BD[20]<1)BD[14]=next[0]-.5; // not now
  }
  const ax=BD[3],ay=BD[4],flinch=BD[16],brace=BD[21]*(1-flinch);
  // Thrown outward in a bend and forward under braking; the belt and the seat back stop the chest.
  sit.roll=clamp(sway(5,-.0034*ay*k,9,.62,dt),-.07,.07);
  sit.pitch=clamp(sway(7,((ax<0?.0052*(1-.4*brace):.0012)*ax+.012*brace)*k,10,.6,dt),-.17,.012)-ST[5]*1.3;
  // The head tips into the bend to stay level with the horizon and nods with the brakes and the gears.
  sit.tilt=clamp(sway(11,.0075*ay*k,7,.7,dt),-.13,.13);
  sit.nod=clamp(sway(9,((ax<0?.009*(1-.25*brace):.006)*ax-.16*flinch)*k,11,.5,dt),-.42,.14);
  // Eyes on the bend before the car turns in, then on its exit; over the shoulder in reverse.
  const reversing=speed<-.3?1:0;
  const mirror=GLANCE[BD[15]%GLANCE.length],g=BD[14]-mirror[0],glance=g>0&&g<.9?1:0;
  let yawT=-clamp(ST[0]*.09+(speed>2?ay/Math.max(speed,8)*.3+BD[22]*.5*k:0),-.6,.6),fast=.22;
  if(reversing)yawT=-.95;
  else if(glance){yawT=mirror[1]===1?.5:-.46;fast=.09;}
  // Standing still the head is never quite still.
  const idle=(1-smooth(Math.abs(speed)/6))*k,c=BD[18];
  yawT+=(.012*k+.04*idle)*(Math.sin(c*.43)+.6*Math.sin(c*1.07+1));
  const ease=1-Math.exp(-dt/(fast*.7)); // two steps, so a glance starts gently instead of snapping
  BD[23]+=(yawT-BD[23])*ease;BD[13]+=(BD[23]-BD[13])*ease;sit.yaw=BD[13];
  sit.twist=reversing?sit.yaw*.16:sit.yaw*.05;
  const cheer=smooth(BD[17]/.4)*k;
  BD[19]+=((reversing?.05:glance&&mirror[1]===2?.07:0)+(.006*k+.014*idle)*Math.sin(c*.61)+.1*cheer-BD[19])*(1-Math.exp(-dt/.2));
  sit.nod+=BD[19];
  sit.breath=breath*(1+.7*idle);
  sit.shrug=(.018*flinch+.006*cheer+.008*brace)*k;
  // Hair in the airflow over the windscreen; a breath of sea air when parked.
  if(figure){figure.wind.x=BD[18]%600;figure.wind.y=k*(.16+.84*smooth(Math.abs(speed)/34));}
 }
 let sceneRef=null;
 function findScene(){if(sceneRef)return sceneRef;let o=car;while(o.parent)o=o.parent;if(o.isScene)sceneRef=o;return sceneRef;}

 api.info={...figure?.tris,bones:bones.length};
 // Review tools (#debug) reach the driver through this.
 if(typeof location!=='undefined'&&location.hash.includes('debug'))globalThis.__driver=api;

 update({},0,{view:0});
 return api;
}
