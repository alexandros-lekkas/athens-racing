import * as T from 'three';
import {frameAt,location,smooth,lerp} from './road-kit.js';
import {CAPE,opposingAt,OPPOSING_RANGE,baked,current} from './road-real.js';
import {DASH} from './road-joins.js';
import {limestoneMaterial} from './course-relief.js';
import {groundAt} from './course-terrain.js';
import {baked as shipped} from './bake.js';

// The cape, 9300 to 9580 (docs/street/8250-10988.md, Tools/road-real.js).
//
// Content/Course.json already carries our roadway: the centreline was
// moved 5.75 m seaward onto it and its half width is 3.75 m, so the
// drive's clearance is the real roadway. This module draws what the
// symmetric course cannot:
//  - our roadway's paint: the left line (the right stripe of the double
//    centre line, which becomes the left edge line after the nose) and the
//    dashed lane divider;
//  - the opposing roadway, which leaves the old left carriageway, swings
//    inland behind a scrub strip and its own rails, and runs through its
//    own, longer tunnel, then comes back: asphalt, paint, yellow kerbs;
//  - chevron hatching in both gores, and W-beam rails on our left and on
//    both sides of the opposing roadway where they are apart;
//  - the rock: one natural limestone spur across both roadways, with the
//    arch over ours (at least 5.2 m either side of our centre at car
//    height, 4.4 m headroom over the lanes, never inside the clearance)
//    and the opposing tunnel through its thicker inland part.
// Offsets here are metres right of the BAKED centreline (uo) unless named
// u; u = uo − f.cs.

const OPP=CAPE.opposing;
const KERB=.48;
// The opposing roadway's centre (baked offset) at s, or null.
// s is a course station; the cape's shapes are in surveyed stations.
const opp=(f,s)=>opposingAt(baked(s),f.div);

// True where our roadway's left kerb exists: the main road's left edge is
// clear of the opposing roadway (island or scrub strip between), or the
// course is still the undivided road beyond it.
export function capeLeftKerb(frames,s){
 const f=frameAt(frames,s);
 const c=opp(f,s);
 if(c===null)return true;
 const right=c+OPP.half-f.cs,left=c-OPP.half-f.cs;
 return -f.w>right+.6||-f.w<left+.4;
}

export function* capeRoad(road,frames,{lines,kerbs,paintRun,guardRail,railLog,asphalt,tone}){
 const [A,B]=OPPOSING_RANGE.map(current);
 const log={};
 // ---------------------------------------------------------------- paint
 // Our left line and lane dashes.
 const ourLeft=g=>lerp(g.div+.10,CAPE.shift-(CAPE.half-.20),g.cape)-g.cs;
 const ourLane=g=>lerp(g.div+3.25,CAPE.shift,g.cape)-g.cs;
 const white=[.80,.79,.74],chalk=[.65,.63,.55];
 for(let s=A;s<B-1e-6;s+=2){
  const f=frameAt(frames,s);
  paintRun(s,Math.min(B,s+2),ourLeft,lerp(.15,.12,f.cape),f.cape>.5?chalk:white);
 }
 for(let a=DASH.first+Math.ceil((A-DASH.first)/DASH.period)*DASH.period;a+DASH.length<B;a+=DASH.period)
  paintRun(a,a+DASH.length,ourLane,.124);

 // The opposing roadway: asphalt a few centimetres under the course bed
 // (the bed covers it where they overlap), its paint on top of whichever
 // surface is there.
 // One mesh; its lane frame (for the asphalt shader in
 // Tools/course-surface.js) is its own roadway's, set by laneFrame() once
 // courseSurface has labelled the course bed.
 const rxyz=[],rrgb=[],rlane=[],ruv=[],ridx=[];
 const surf=(f,u)=>Math.abs(u)<f.w+.02?.007:-.023;
 const oppPaint=(s0,s1,du,width,color)=>{
  for(let s=s0;s<s1-1e-6;s+=1){
   const fa=frameAt(frames,s),fb=frameAt(frames,Math.min(s1,s+1));
   const ca=opp(fa,s),cb=opp(fb,Math.min(s1,s+1));
   if(ca===null||cb===null)continue;
   const ua=ca+du-fa.cs,ub=cb+du-fb.cs,r=width/2;
   lines.at(s).quad(location(fa,ua-r,surf(fa,ua)),location(fa,ua+r,surf(fa,ua)),
    location(fb,ub+r,surf(fb,ub)),location(fb,ub-r,surf(fb,ub)),color);
  }
 };
 let ribbon=0;
 for(let s=A;s<B-1e-6;s+=1){
  const fa=frameAt(frames,s),fb=frameAt(frames,s+1);
  const ca=opp(fa,s),cb=opp(fb,s+1);
  if(ca===null||cb===null)continue;
  const n=6,k0=rxyz.length/3;
  for(const [f,c,t] of [[fa,ca,s],[fb,cb,s+1]]){
   const col=tone(t);
   for(let j=0;j<=n;j++){
    const u=-OPP.half+2*OPP.half*j/n;
    rxyz.push(...location(f,c+u-f.cs,-.03));rrgb.push(...col);rlane.push(t,u,OPP.half,0);ruv.push(1+t/500,.5+u/13.48);
   }
  }
  for(let j=0;j<n;j++)ridx.push(k0+j,k0+j+1,k0+n+2+j,k0+j,k0+n+2+j,k0+n+1+j);
  ribbon+=n;
 }
 // Its lines: the left stripe of the old centre line becomes its right
 // edge, its lane divider dashed, its outer edge line.
 for(let s=A;s<B-1e-6;s+=2){
  const f=frameAt(frames,s);
  const c=opp(f,s);
  if(c===null)continue;
  const k=Math.min(1,Math.abs(c+(f.div+3.25))/6);
  oppPaint(s,Math.min(B,s+2),3.25-(f.div+.10)+f.div,lerp(.15,.12,k),k>.5?chalk:white);
  oppPaint(s,Math.min(B,s+2),-3.05,.115,chalk);
 }
 for(let a=DASH.first+Math.ceil((A-DASH.first)/DASH.period)*DASH.period;a+DASH.length<B;a+=DASH.period)
  oppPaint(a,a+DASH.length,0,.124,chalk);

 // Separate stretch: where the opposing roadway is clear of the course bed.
 const apart=s=>{const f=frameAt(frames,s),c=opp(f,s);return c!==null&&c+OPP.half-f.cs<-f.w-.6;};
 let nose=A,back=B;
 while(nose<B&&!apart(nose))nose+=.5;
 while(back>nose&&!apart(back))back-=.5;
 log.nose=nose;log.rejoin=back;

 // Chevron hatching in both gores, between our left line and its right
 // edge line, up to the island noses.
 const gore=(s0,s1,dir)=>{
  for(let s=s0;s<s1;s+=3){
   const f=frameAt(frames,s),c=opp(f,s);
   if(c===null)continue;
   const uL=c+3.15-f.cs+.08,uR=ourLeft(f)-.08;
   if(uR-uL<.3)continue;
   const len=Math.min(4,(uR-uL)*.8),g=frameAt(frames,s+dir*len),r=.18;
   const gc=opp(g,s+dir*len);
   if(gc===null)continue;
   // The bars point back towards the nose, as a V either side of its axis.
   const mid=(uL+uR)/2;
   lines.at(s).flat(location(f,uL,.007,-r),location(f,uL,.007,r),location(g,mid,.007,r),location(g,mid,.007,-r),chalk);
   lines.at(s).flat(location(f,uR,.007,-r),location(f,uR,.007,r),location(g,mid,.007,r),location(g,mid,.007,-r),chalk);
  }
 };
 gore(A+6,nose-1,1);
 gore(back+1,B-6,-1);

 // Yellow kerbs on both sides of the opposing roadway where it is apart,
 // and on its outer (left) side where it runs beyond the course bed.
 const yellow=[.62,.48,.10],stone=[.36,.338,.285];
 for(let s=A;s<B-1e-6;s+=1){
  const fa=frameAt(frames,s),fb=frameAt(frames,s+1);
  const ca=opp(fa,s),cb=opp(fb,s+1);
  if(ca===null||cb===null)continue;
  for(const side of [-1,1]){
   if(side>0&&!(apart(s)&&apart(s+1)))continue;
   if(side<0&&!(ca-OPP.half-fa.cs<-fa.w-.4&&cb-OPP.half-fb.cs<-fb.w-.4))continue;
   const e=(f,c,x,h)=>location(f,c+side*(OPP.half+x)-f.cs,h);
   const q=kerbs.at(s);
   const col=apart(s)?yellow:stone;
   q.quad(e(fa,ca,0,-.03),e(fa,ca,.04,.1),e(fb,cb,.04,.1),e(fb,cb,0,-.03),col);
   q.quad(e(fa,ca,.04,.1),e(fa,ca,KERB,.1),e(fb,cb,KERB,.1),e(fb,cb,.04,.1),col);
   q.quad(e(fa,ca,KERB,.1),e(fa,ca,KERB,-.3),e(fb,cb,KERB,-.3),e(fb,cb,KERB,.1),stone);
  }
 }

 // Rails: our left side from the nose to the rejoin; the opposing roadway's
 // pair wherever it is out in the open and apart.
 const [t0,t1]=OPP.tunnel.map(current);
 const runs=[];
 if(back-nose>24){
  const run=[Math.ceil(nose+2),Math.floor(back-2)];
  guardRail(run,(s,f,x)=>-(f.w+.36+x));
  railLog.push({from:run[0],to:run[1],side:-1,cape:'our left'});
  runs.push(run);
  for(const [lo,hi] of [[Math.ceil(nose+4),t0-2],[t1+2,Math.floor(back-4)]]){
   if(hi-lo<12)continue;
   for(const side of [-1,1]){
    guardRail([lo,hi],(s,f,x)=>(opp(f,s)??0)+side*(OPP.half+.36+x)-f.cs);
    railLog.push({from:lo,to:hi,side,cape:'opposing'});
   }
  }
 }

 // ---------------------------------------------------------------- rock
 const t=performance.now();
 const rock=yield* capeRock(frames);
 log.rockMs=Math.round(performance.now()-t);
 if(rock)road.add(rock);
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(rxyz,3));
 g.setAttribute('color',new T.Float32BufferAttribute(rrgb,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(ruv,2));
 g.setIndex(ridx);g.computeVertexNormals();g.computeBoundingSphere();
 const mesh=new T.Mesh(g,asphalt);
 mesh.name='Cape opposing roadway';mesh.receiveShadow=true;
 road.add(mesh);
 // Its own roadway frame for the asphalt shader: station, offset from its
 // centre, its half width, no divider; rural, no junction.
 const laneFrame=()=>{
  g.setAttribute('lane',new T.Float32BufferAttribute(rlane,4));
  g.setAttribute('roadSite',new T.Float32BufferAttribute(new Float32Array(rlane.length/2),2));
 };
 return {...log,ribbon,rock:rock?rock.geometry.index.count/3:0,rails:runs.length,laneFrame};
}

// ------------------------------------------------------------ the spur
// One limestone spur across both roadways at about 9485, as a signed
// distance field in road coordinates (station s, baked offset uo, height
// h above the road at s) polygonised by naive surface nets on a 0.9 m
// grid, then mapped to the world through the course frames. Its outside
// is roughened and bedded; the arch over our roadway and the opposing
// tunnel are cut out of it and only ever widened by the noise.
const HASH=(()=>{let a=20261213>>>0;const t=new Float32Array(4096);
 for(let i=0;i<t.length;i++){a=a+0x6d2b79f5>>>0;let x=a;x=Math.imul(x^x>>>15,x|1);x^=x+Math.imul(x^x>>>7,x|61);t[i]=((x^x>>>14)>>>0)/4294967296*2-1;}
 return t;})();
const hash3=(x,y,z)=>HASH[(Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791))&4095];
function noise3(x,y,z){
 const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z),fx=x-ix,fy=y-iy,fz=z-iz;
 const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy),sz=fz*fz*(3-2*fz);
 const l=(a,b,t)=>a+(b-a)*t;
 const c00=l(hash3(ix,iy,iz),hash3(ix+1,iy,iz),sx),c10=l(hash3(ix,iy+1,iz),hash3(ix+1,iy+1,iz),sx);
 const c01=l(hash3(ix,iy,iz+1),hash3(ix+1,iy,iz+1),sx),c11=l(hash3(ix,iy+1,iz+1),hash3(ix+1,iy+1,iz+1),sx);
 return l(l(c00,c10,sy),l(c01,c11,sy),sz);
}
const fbm=(x,y,z)=>.55*noise3(x*.11,y*.11,z*.11)+.3*noise3(x*.26+5.1,y*.26,z*.26-2.3)+.15*noise3(x*.61,y*.61+7.7,z*.61);
const smax=(a,b,k)=>{const h=Math.max(k-Math.abs(a-b),0)/k;return Math.max(a,b)+h*h*k*.25;};
// Crest height of the spur above the road, by baked offset.
const CREST=[[-64,3],[-52,8],[-36,14],[-18,15.5],[-5,13],[5.75,10],[11,8],[16,3.5],[22,-3],[28,-9]];
function crest(uo){
 if(uo<=CREST[0][0])return CREST[0][1];
 for(let k=1;k<CREST.length;k++)if(uo<=CREST[k][0]){
  const [a,ha]=CREST[k-1],[b,hb]=CREST[k],t=smooth((uo-a)/(b-a));
  return ha+(hb-ha)*t;
 }
 return CREST.at(-1)[1];
}
// Arch over our roadway: a rounded profile 5.3 m either side of its centre
// at the road, 5.9 m at the crown. At 1.4 m (car roof) it is still 5.2 m
// out, and 4.4 m up it is 4.1 m out, beyond both lanes.
function archVoid(un,h){
 const {clear,crown}=CAPE.arch;
 const q=Math.pow(Math.pow(Math.abs(un)/clear,2.4)+Math.pow(Math.max(h,0)/crown,2.4),1/2.4);
 return (q-1)*clear;
}
function tunnelVoid(ut,h){
 const q=Math.pow(Math.pow(Math.abs(ut)/4.9,2.4)+Math.pow(Math.max(h,0)/5.8,2.4),1/2.4);
 return (q-1)*4.9;
}
export function capeField(s,uo,h){
 const S0=CAPE.arch.s,un=uo-CAPE.shift;
 // A knoll whose crest runs across both roadways: 18 m thick over ours
 // (the arch), about 60 m inland where the opposing tunnel runs (portals
 // at about 9440 and 9532). Its faces are near-vertical at our arch and
 // slope back inland; the crest falls into the sea on one side and into
 // the hillside on the other.
 const inland=smooth((-2-uo)/14);
 const T=CAPE.arch.half+21*inland;
 const run=lerp(.35,1.6,inland);
 const ds=Math.abs(s-S0+.06*(uo-5.75));
 const top=crest(uo)-Math.max(0,ds-T)/run;
 let d=(h-top)/Math.sqrt(1+1/(run*run));
 d=smax(d,-70-uo,3);
 if(d<5){
  // Weathering, and the limestone's beds: each about 1.9 m thick, gently
  // dipping and wandering, weathers back at its foot and stands out at its
  // lip, so the outside steps in ledges with small overhangs (as the hills
  // lane's cut faces do) instead of reading as one smooth lump.
  const n=fbm(s,uo,h*1.6);
  const b=(h+.035*(s-CAPE.arch.s)-.02*uo+.9*noise3(s*.06,uo*.06,7.3))/1.9;
  const tb=b-Math.floor(b),hard=.55+.45*noise3(Math.floor(b)*3.1,s*.025,uo*.025);
  const ledge=hard*(.75*(1-tb)*(1-tb)-.28*smooth((tb-.55)/.35))+.5*(1-smooth(tb/.08));
  d+=1.7*n+ledge*smooth((h+6)/4)-.3;
 }
 // Voids: our arch and the opposing tunnel, widened by the noise only.
 const a=archVoid(un,h)-.35*Math.abs(noise3(s*.3,un*.3,h*.3));
 const c=opposingAt(s,1);
 const t=c===null?99:tunnelVoid(uo-c,h)-.3*Math.abs(noise3(s*.27+3,uo*.27,h*.27));
 return Math.max(d,-a,-t);
}

// The rock's signed field on its 0.8 m grid: a pure function of the course
// data, about 900k samples. performance round 4: computed in the loading
// worker (Tools/world-worker.js) and handed over through Tools/bake.js
// provide('cape-field'); computed here when it is not.
function capeGridSize(){
 const step=.8,S=[9426,9548].map(current),U=[-70,30],H=[-18,19];
 const nx=Math.ceil((S[1]-S[0])/step)+1,ny=Math.ceil((U[1]-U[0])/step)+1,nz=Math.ceil((H[1]-H[0])/step)+1;
 return {step,S,U,H,nx,ny,nz};
}
export function capeGrid(){
 const {step,S,U,H,nx,ny,nz}=capeGridSize();
 const F=new Float32Array(nx*ny*nz);
 const id=(i,j,k)=>(k*ny+j)*nx+i;
 for(let k=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)
  F[id(i,j,k)]=capeField(baked(S[0]+i*step),U[0]+j*step,H[0]+k*step);
 return F;
}
// A generator for the load's 8 ms slices (course-road.js courseRoadSteps).
function* capeRock(frames){
 const {step,S,U,H,nx,ny,nz}=capeGridSize();
 const id=(i,j,k)=>(k*ny+j)*nx+i;
 const F=shipped('cape-field',capeGrid,{once:true});
 // One vertex per cell with a sign change: the mean of its edge crossings.
 const cell=new Int32Array((nx-1)*(ny-1)*(nz-1)).fill(-1);
 const cid=(i,j,k)=>(k*(ny-1)+j)*(nx-1)+i;
 const P=[];
 const E=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
 const corner=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];
 const v=new Float32Array(8);
 for(let k=0;k<nz-1;k++){yield;for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
  let inside=0;
  for(let c=0;c<8;c++){v[c]=F[id(i+corner[c][0],j+corner[c][1],k+corner[c][2])];if(v[c]<0)inside++;}
  if(inside===0||inside===8)continue;
  let x=0,y=0,z=0,n=0;
  for(const [a,b] of E){
   if((v[a]<0)===(v[b]<0))continue;
   const t=v[a]/(v[a]-v[b]),ca=corner[a],cb=corner[b];
   x+=ca[0]+(cb[0]-ca[0])*t;y+=ca[1]+(cb[1]-ca[1])*t;z+=ca[2]+(cb[2]-ca[2])*t;n++;
  }
  cell[cid(i,j,k)]=P.length/3;
  P.push(S[0]+(i+x/n)*step,U[0]+(j+y/n)*step,H[0]+(k+z/n)*step);
 }}
 // A quad round every grid edge with a sign change.
 const idx=[];
 const quad=(a,b,c,d,flip)=>{if(a<0||b<0||c<0||d<0)return;if(flip)idx.push(a,c,b,a,d,c);else idx.push(a,b,c,a,c,d);};
 for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++)for(let i=0;i<nx-1;i++){
  const p=F[id(i,j,k)],q=F[id(i+1,j,k)];
  if((p<0)===(q<0))continue;
  quad(cell[cid(i,j-1,k-1)],cell[cid(i,j,k-1)],cell[cid(i,j,k)],cell[cid(i,j-1,k)],p<0);
 }
 for(let k=1;k<nz-1;k++)for(let j=0;j<ny-1;j++)for(let i=1;i<nx-1;i++){
  const p=F[id(i,j,k)],q=F[id(i,j+1,k)];
  if((p<0)===(q<0))continue;
  quad(cell[cid(i-1,j,k-1)],cell[cid(i-1,j,k)],cell[cid(i,j,k)],cell[cid(i,j,k-1)],p<0);
 }
 for(let k=0;k<nz-1;k++)for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++){
  const p=F[id(i,j,k)],q=F[id(i,j,k+1)];
  if((p<0)===(q<0))continue;
  quad(cell[cid(i-1,j-1,k)],cell[cid(i,j-1,k)],cell[cid(i,j,k)],cell[cid(i-1,j,k)],p<0);
 }
 if(!idx.length)return null;
 // The p<0 case above already reverses the positive-axis winding for
 // the left-handed (forward, right, up) world map. Reversing it again
 // exposes the far wall through the portal and sends AO rays into stone.
 // Limestone samples world positions directly (triplanar, no UV seam).
 const n=P.length/3,xyz=new Float32Array(n*3),ao=new Float32Array(n),rh=new Float32Array(n);
 const [t0,t1]=CAPE.opposing.tunnel;
 for(let m=0;m<n;m++){
  if(m%1024===1023)yield;
  const s=P[m*3],uo=P[m*3+1],h=P[m*3+2],f=frameAt(frames,s);
  const p=location(f,uo-f.cs,h);
  xyz.set(p,m*3);
  const g=groundAt(p[0],p[2]);
  rh[m]=g>-.5?Math.max(0,p[1]-Math.max(g,f.z-.09)):h;
  // Darker inside the voids: the arch a little, the long tunnel deeply.
  const sb=baked(s),un=uo-CAPE.shift,c=opposingAt(sb,1);
  let k=1;
  if(Math.abs(un)<6.6&&h<6.8)k=Math.min(k,lerp(.55,1,smooth((h-5)/2)));
  if(c!==null&&Math.abs(uo-c)<6.4&&h<6.7&&sb>t0-6&&sb<t1+6){
   const depth=Math.min(sb-(t0-6),t1+6-sb);
   k=Math.min(k,lerp(.6,.12,smooth(depth/22)));
  }
  ao[m]=k;
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(xyz,3));
 g.setAttribute('rockH',new T.BufferAttribute(rh,1));
 g.setIndex(n>65535?new T.Uint32BufferAttribute(idx,1):new T.Uint16BufferAttribute(idx,1));
 g.computeVertexNormals();
 // Occlusion from the field itself: how far the rock closes in along the
 // normal (ledge feet, the corners under each lip, the arch's inner walls)
 // and how much of the sky straight above is rock (under the overhangs and
 // the arch's roof). Seven field samples per vertex, about 0.3 s.
 const N=g.attributes.normal.array;
 for(let m=0;m<n;m++){
  if(m%512===511)yield;
  const s=P[m*3],uo=P[m*3+1],h=P[m*3+2],f=frameAt(frames,s),sb=baked(s);
  const nx=N[m*3],ny=N[m*3+1],nz=N[m*3+2];
  const ns=nx*f.ry-nz*f.rx,nu=nx*f.rx+nz*f.ry,nh=ny;
  let occ=0;
  for(const [d,w] of [[.5,.5],[1.3,.3],[3,.2]])occ+=w*Math.max(0,d-capeField(sb+ns*d,uo+nu*d,h+nh*d))/d;
  let sky=1;
  for(const [z,w] of [[1.5,.2],[4,.3],[8,.25],[14,.15]])if(capeField(sb+ns*.6,uo+nu*.6,h+nh*.6+z)<0)sky-=w;
  // (Lifted by a quarter where open: the cape's rock is pale, "pink-white"
  // in the survey, paler than the shaded cut faces the material was tuned on.)
  ao[m]*=Math.max(.2,(1-.6*Math.min(1,Math.max(0,occ-.2)/.8))*(.5+.5*sky))*1.25;
 }
 g.setAttribute('rockAO',new T.BufferAttribute(ao,1));
 g.computeBoundingSphere();
 const mesh=new T.Mesh(g,limestoneMaterial());
 mesh.name='Cape arch';
 mesh.castShadow=mesh.receiveShadow=true;
 return mesh;
}
