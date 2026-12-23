import * as T from 'three';
import terrain from '../Content/Terrain.json' with {type:'json'};
import town from '../Content/Town.json' with {type:'json'};
import {groundAt as groundAt0} from './course-terrain.js';
let GC=0;const groundAt=(x,z,o)=>{GC++;return groundAt0(x,z,o);};
import {surfaceMaps} from './course-surface.js';
import {plantFlora} from './course-flora.js';
// merge-perf: the relief field is baked/computed in the loading worker (Tools/bake.js).
import {baked} from './bake.js';

// Hills: relief detail, limestone outcrops, the rock-cut face and hillside
// maquis.
//
// The ground heights are the baked DEM and are never moved here. Instead:
//
//   1. A relief grid is baked once from the terrain triangles (8.75 m cells,
//      560 x 1020): flow accumulation (multiple-flow-direction), convexity at
//      two scales, slope, exposure and maquis cover. It becomes one RGBA8
//      texture read by a marked block in the ground shader
//      (Tools/course-surface.js) for gullies, rills, ridges, terracettes,
//      scree, scrub, bed ledges and grey rock, and is exported as
//      reliefAt(x, z) for the vegetation lanes.
//   2. Weathered limestone outcrops (round 2): fracture-body shapes (ledges,
//      knuckles, slabs), mostly buried, grey with lichen, in clusters along
//      two or three resistant beds per hillside (the same bands the ground
//      shader paints as ledges, see bedAt), broken by noise into runs with
//      long gaps, plus knuckles on crests; none on smooth or concave lower
//      slopes. Sizes from a power law. Within 420 m of the road: instances in
//      one BatchedMesh; beyond, merged into the far-cover tiles.
//   3. Far maquis beyond the vegetation lane's corridor (about 150 m):
//      dark-green domed clumps, clustered by a cover field that thins with
//      height and exposure and thickens in gullies, merged per 400 m tile
//      into a second BatchedMesh, one tile per instance.
//   4. The rock-cut face skin and netting from Tools/course-dressing.js, in
//      the outcrops' limestone material, with two levels of detail.
//   5. Low dry-stone walls on the gentle ground of the coastal plains and
//      rock on the uphill side of hillside side streets.
//
// Draw calls: four (outcrops, far cover, netting, face). Everything is
// deterministic. At load: the bake, the near outcrops and the netting; the
// face, the far outcrops and the far cover follow a few ms per frame.

const SEED=20261213;
const CELL=8.75,X0=-3615,Z0=-7015,NX=560,NZ=1020;
const SLICE=[300,735];
const BED=[.019,-.031];       // bedding plane gradient, shared with the ground shader
export const RELIEF={grid:{CELL,X0,Z0,NX,NZ},near:420,scrubFrom:140};

function rng(salt){
  let a=(SEED^Math.imul(salt+1,0x9e3779b1))>>>0;
  const r=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
  r.range=(lo,hi)=>lo+(hi-lo)*r();
  return r;
}
const clamp=(x,a,b)=>x<a?a:x>b?b:x;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
// Lattice noise from a fixed table (no trig in the hot loops).
const LAT=(()=>{const r=rng(9),a=new Float32Array(65536);for(let i=0;i<a.length;i++)a[i]=r();return a;})();
const hash2=(x,z)=>LAT[((x&255)<<8)|(z&255)];
function vnoise(x,z){
  const ix=Math.floor(x),iz=Math.floor(z),fx=x-ix,fz=z-iz,sx=fx*fx*(3-2*fx),sz=fz*fz*(3-2*fz);
  const a=hash2(ix,iz),b=hash2(ix+1,iz),c=hash2(ix,iz+1),d=hash2(ix+1,iz+1);
  return a+(b-a)*sx+(c-a)*sz+(a-b-c+d)*sx*sz;
}
const fbm=(x,z)=>.55*vnoise(x,z)+.3*vnoise(x*2.13+7.1,z*2.13-3.3)+.15*vnoise(x*4.7-1.9,z*4.7+5.2);

// ------------------------------------------------------------------ grid
let field=null;
const cxOf=n=>X0+(n%NX+.5)*CELL,czOf=n=>Z0+(Math.floor(n/NX)+.5)*CELL;
// The field is a pure function of Content/: the game computes it in a
// worker while the models inflate and hands it over (Tools/bake.js
// provide, Tools/world-worker.js); otherwise it is computed here.
// (merge-perf: performance round 3's split re-applied to main's bake.)
function bake(course){
  if(field)return field;
  const t0=performance.now();
  let steps=null;
  const source=baked('relief-field',()=>{const {steps:s,...f}=reliefField(course,typeof window!=='undefined');steps=s;return f;},{once:true});
  // Move the one-use lattice out of the bake cache. The long-lived field
  // needs only the relief maps after the bank geometry is built.
  let lattice=null;
  if(source.bankKeys){
    lattice={};
    for(const key of source.bankKeys){lattice[key]=source[key];delete source[key];}
    delete source.bankKeys;
  }
  field={...source,cxOf,czOf,steps,lattice};
  field.ms=performance.now()-t0;
  return field;
}
export function reliefField(course,banks=typeof WorkerGlobalScope!=='undefined'){
  const t0=performance.now();
  const N=NX*NZ,v=terrain.vertices;
  const H=new Float32Array(N).fill(-4),land=new Uint8Array(N);
  // Rasterise the TIN at the cell centres.
  for(const f of terrain.batches)for(let j=0;j<f.length;j+=3){
    const a=f[j]*5,b=f[j+1]*5,c=f[j+2]*5;
    const ax=(v[a]*.01-X0)/CELL-.5,az=(v[a+2]*.01-Z0)/CELL-.5;
    const bx=(v[b]*.01-X0)/CELL-.5,bz=(v[b+2]*.01-Z0)/CELL-.5;
    const cx=(v[c]*.01-X0)/CELL-.5,cz=(v[c+2]*.01-Z0)/CELL-.5;
    const i0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),i1=Math.min(NX-1,Math.floor(Math.max(ax,bx,cx)));
    const k0=Math.max(0,Math.ceil(Math.min(az,bz,cz))),k1=Math.min(NZ-1,Math.floor(Math.max(az,bz,cz)));
    if(i0>i1||k0>k1)continue;
    const ux=bx-ax,uz=bz-az,wx=cx-ax,wz=cz-az,det=ux*wz-uz*wx;
    if(Math.abs(det)<1e-9)continue;
    const ya=v[a+1]*.01,yb=v[b+1]*.01,yc=v[c+1]*.01;
    for(let k=k0;k<=k1;k++)for(let i=i0;i<=i1;i++){
      const px=i-ax,pz=k-az,r=(px*wz-pz*wx)/det,s=(pz*ux-px*uz)/det;
      if(r<-1e-6||s<-1e-6||r+s>1+1e-6)continue;
      const n=k*NX+i;H[n]=ya+(yb-ya)*r+(yc-ya)*s;land[n]=1;
    }
  }
  const tR=performance.now();
  // Distance to the route and the nearest route index (vector propagation
  // on a grid of twice the cell, then each cell measured to its seed).
  const P=course.points,D=new Float32Array(N),J=new Int32Array(N);
  const PX=Float64Array.from(P,p=>p[0]),PZ=Float64Array.from(P,p=>p[1]);
  {
    const C2=CELL*2,MX=NX>>1,MZ=NZ>>1,M=MX*MZ,D2=new Float64Array(M).fill(1e18),J2=new Int32Array(M).fill(-1);
    for(let j=0;j<P.length;j++){
      const i=Math.floor((PX[j]-X0)/C2),k=Math.floor((PZ[j]-Z0)/C2);
      if(i<0||k<0||i>=MX||k>=MZ)continue;
      const n=k*MX+i,dx=X0+(i+.5)*C2-PX[j],dz=Z0+(k+.5)*C2-PZ[j],d=dx*dx+dz*dz;
      if(d<D2[n]){D2[n]=d;J2[n]=j;}
    }
    for(let dir=0;dir<2;dir++){
      const st=dir?-1:1;
      for(let k=dir?MZ-1:0;k!==(dir?-1:MZ);k+=st){
        const pz=Z0+(k+.5)*C2;
        for(let i=dir?MX-1:0;i!==(dir?-1:MX);i+=st){
          const n=k*MX+i,px=X0+(i+.5)*C2;
          let best=D2[n],bj=J2[n];
          for(let q=0;q<4;q++){
            let m;
            if(q===0){if(dir?i>=MX-1:i<=0)continue;m=n-st;}
            else{if(dir?k>=MZ-1:k<=0)continue;const di=q-2;if(dir?(i-di<0||i-di>=MX):(i+di<0||i+di>=MX))continue;m=dir?n+MX-di:n-MX+di;}
            const j=J2[m];if(j<0)continue;
            const dx=px-PX[j],dz=pz-PZ[j],d=dx*dx+dz*dz;
            if(d<best){best=d;bj=j;}
          }
          D2[n]=best;J2[n]=bj;
        }
      }
    }
    for(let k=0;k<NZ;k++){
      const k2=Math.min(MZ-1,k>>1),pz=Z0+(k+.5)*CELL;
      for(let i=0;i<NX;i++){
        const j=J2[k2*MX+Math.min(MX-1,i>>1)],n=k*NX+i;
        J[n]=j;
        if(j<0){D[n]=1e9;continue;}
        const dx=X0+(i+.5)*CELL-PX[j],dz=pz-PZ[j];D[n]=Math.sqrt(dx*dx+dz*dz);
      }
    }
  }
  const tD=performance.now();
  // Box blurs for convexity at two scales (separable, running sums).
  const blur=(src,r)=>{
    const tmp=new Float32Array(N),out=new Float32Array(N),w=2*r+1;
    for(let k=0;k<NZ;k++){
      let s=0;const row=k*NX;
      for(let i=-r;i<=r;i++)s+=src[row+clamp(i,0,NX-1)];
      for(let i=0;i<NX;i++){tmp[row+i]=s/w;s+=src[row+Math.min(NX-1,i+r+1)]-src[row+Math.max(0,i-r)];}
    }
    for(let i=0;i<NX;i++){
      let s=0;
      for(let k=-r;k<=r;k++)s+=tmp[clamp(k,0,NZ-1)*NX+i];
      for(let k=0;k<NZ;k++){out[k*NX+i]=s/w;s+=tmp[Math.min(NZ-1,k+r+1)*NX+i]-tmp[Math.max(0,k-r)*NX+i];}
    }
    return out;
  };
  const B3=blur(H,3),B10=blur(H,10);
  // Multiple-flow-direction accumulation, highest cell first (counting sort
  // on decimetres).
  const key=new Int32Array(N);let top=0;
  for(let n=0;n<N;n++){key[n]=land[n]?Math.max(0,Math.round(H[n]*10)+50):0;if(key[n]>top)top=key[n];}
  const start=new Int32Array(top+2);
  for(let n=0;n<N;n++)start[key[n]+1]++;
  for(let b=1;b<=top+1;b++)start[b]+=start[b-1];
  const order=new Int32Array(N),fill=start.slice();
  for(let n=0;n<N;n++)order[fill[key[n]]++]=n;
  const acc=new Float32Array(N).fill(1);
  const OFF=Int32Array.of(-1,1,-NX,NX,-NX-1,-NX+1,NX-1,NX+1),DL=Float64Array.of(1,1,1,1,.7071,.7071,.7071,.7071);
  const drop=new Float64Array(8);
  for(let o=N-1;o>=0;o--){
    const n=order[o];if(!land[n]){if(key[n]===0)break;continue;}
    const i=n%NX;
    if(i===0||i===NX-1||n<NX||n>=N-NX)continue;
    const h=H[n];let sum=0;
    for(let d=0;d<8;d++){
      const g=(h-H[n+OFF[d]])*DL[d];
      if(g>0){const w=g*g;drop[d]=w;sum+=w;}else drop[d]=0;
    }
    if(sum<=0)continue;
    const a=acc[n]/sum;
    for(let d=0;d<8;d++)if(drop[d]>0)acc[n+OFF[d]]+=a*drop[d];
  }
  const tF=performance.now();
  // Fields.
  const wet=new Float32Array(N),conv=new Float32Array(N),slope=new Float32Array(N),expo=new Float32Array(N),cover=new Float32Array(N);
  const LN2=1/Math.log(2);
  for(let k=0;k<NZ;k++){
    const row=k*NX,up=Math.min(NZ-1,k+1)*NX,dn=Math.max(0,k-1)*NX;
    for(let i=0;i<NX;i++){
      const n=row+i;
      if(!land[n])continue;
      const w=(Math.log(acc[n])*LN2-1.6)/7;
      wet[n]=w<0?0:w>1?1:w;
      const c=((H[n]+B3[n])*.5-B10[n])/4.5;
      conv[n]=c<-1?-1:c>1?1:c;
      const hx=H[row+(i<NX-1?i+1:i)]-H[row+(i>0?i-1:i)],hz=H[up+i]-H[dn+i];
      slope[n]=Math.sqrt(hx*hx+hz*hz)/(2*CELL);
    }
  }
  const wetS=blur(wet,1);
  // Patch noise on a 4x coarser lattice, bilinear in between.
  const CX=Math.ceil(NX/4)+2,CZ=Math.ceil(NZ/4)+2,coarse=new Float32Array(CX*CZ);
  for(let k=0;k<CZ;k++)for(let i=0;i<CX;i++){
    const x=X0+i*4*CELL,z=Z0+k*4*CELL;
    coarse[k*CX+i]=vnoise(x/150,z/150)*.5+vnoise(x/61+11,z/61-7)*.3+vnoise(x/23,z/23)*.2;
  }
  // Texture: r wetness, g convexity, b scree and rock skirts (filled by the
  // outcrops), a maquis cover.
  const data=new Uint8Array(N*4);
  const sm=(a,b,x)=>{let t=(x-a)/(b-a);t=t<0?0:t>1?1:t;return t*t*(3-2*t);};
  for(let k=0;k<NZ;k++){
    const ck=k/4,k0=ck|0,tz=ck-k0;
    for(let i=0;i<NX;i++){
      const n=k*NX+i;
      data[n*4+1]=128;
      if(!land[n])continue;
      const h=H[n],ws=wetS[n];
      let e=.42+.6*conv[n]+.25*sm(25,170,h)-.45*ws;e=e<0?0:e>1?1:e;
      expo[n]=e;
      // Maquis cover: patches from noise, more in hollows and gullies,
      // thinner with height, exposure and on very steep rock.
      const ci=i/4,i0=ci|0,tx=ci-i0,c0=k0*CX+i0;
      const patch=(coarse[c0]*(1-tx)+coarse[c0+1]*tx)*(1-tz)+(coarse[c0+CX]*(1-tx)+coarse[c0+CX+1]*tx)*tz;
      let c=.32+(patch-.5)*1.9+.5*ws-.4*(e-.45)-.3*sm(80,220,h)-.6*sm(.75,1.1,slope[n]);
      c=(c<0?0:c>1?1:c)*sm(1.5,5,h);
      cover[n]=c;
      data[n*4]=Math.round(ws*255);
      data[n*4+1]=Math.round((conv[n]*.5+.5)*255);
      data[n*4+3]=Math.round(c*255);
    }
  }
  const result={H,land,D,J,wet:wetS,conv,slope,expo,cover,data,steps:[tR-t0,tD-tR,tF-tD,performance.now()-tF].map(Math.round)};
  if(banks){
    // world-worker transfers top-level typed arrays. Keep them flat here
    // so the lattice crosses threads without a copy or a second message.
    const lattice=drain(bankLattice(course,result));
    Object.assign(result,lattice,{bankKeys:Object.keys(lattice)});
  }
  return result;
}

function sample(a,x,z){
  const fx=(x-X0)/CELL-.5,fz=(z-Z0)/CELL-.5;
  const i=clamp(Math.floor(fx),0,NX-2),k=clamp(Math.floor(fz),0,NZ-2),tx=clamp(fx-i,0,1),tz=clamp(fz-k,0,1);
  const n=k*NX+i;
  return (a[n]*(1-tx)+a[n+1]*tx)*(1-tz)+(a[n+NX]*(1-tx)+a[n+NX+1]*tx)*tz;
}
// Gradient of the baked height grid (bilinear), rise over run in x and z.
function gridGrad(f,x,z){
  const fx=(x-X0)/CELL-.5,fz=(z-Z0)/CELL-.5;
  const i=clamp(Math.floor(fx),1,NX-3),k=clamp(Math.floor(fz),1,NZ-3),tx=clamp(fx-i,0,1),tz=clamp(fz-k,0,1),H=f.H,n=k*NX+i;
  const gx=((H[n+1]-H[n])*(1-tz)+(H[n+NX+1]-H[n+NX])*tz)/CELL;
  const gz=((H[n+NX]-H[n])*(1-tx)+(H[n+NX+1]-H[n+1])*tx)/CELL;
  return [gx,gz];
}
// Relief hint for the vegetation lanes: wetness 0..1 (flow gathering in
// gullies and hollows), exposure 0..1 (ridges, convex shoulders, height),
// slope as rise over run, cover 0..1 the maquis density used here.
export function reliefAt(x,z,course){
  const f=field||bake(course||globalThis.course);
  return {wetness:sample(f.wet,x,z),exposure:sample(f.expo,x,z),slope:sample(f.slope,x,z),cover:sample(f.cover,x,z)};
}

// The ground shader's bed ledges (Tools/course-surface.js, relief block),
// evaluated here from the same noise texture so the rocks sit on the
// painted ledges: bedding level, its height within the 23 m bed cycle, and
// whether the bed runs here or is in a gap.
let NOISE=null;
function noiseTex(u,v,ch){
  if(!NOISE)NOISE=surfaceMaps().noise.image.data;
  const x=u*256-.5,y=v*256-.5,ix=Math.floor(x),iy=Math.floor(y),tx=x-ix,ty=y-iy;
  const at=(i,j)=>NOISE[(((j&255)<<8)|(i&255))*4+ch];
  return ((at(ix,iy)*(1-tx)+at(ix+1,iy)*tx)*(1-ty)+(at(ix,iy+1)*(1-tx)+at(ix+1,iy+1)*tx)*ty)/255;
}
export function bedAt(x,z,y){
  const mu=(.8*x+.6*z)*.0043,mv=(-.6*x+.8*z)*.0043;
  const du=(.6*x-.8*z)*.029,dv=(.8*x+.6*z)*.029;
  const lev=y+BED[0]*x+BED[1]*z+14*(noiseTex(mu,mv,1)-.5);
  const t=((lev/23)%1+1)%1*23;
  const run=smooth(.5,.6,noiseTex(mu,mv,2)+.45*(noiseTex(du,dv,0)-.5));
  const width=2.6+1.6*(noiseTex(du,dv,3)-.5);
  return {t,run,width};
}

// ---------------------------------------------------------- rock library
// Weathered limestone, not blocks. Each shape is a fracture body: the smooth
// minimum of 7 to 11 joint and bedding planes (broken faces, edges rounded
// by weathering), roughened by 3D noise, stretched into a ledge (long along
// the strike), a knuckle or a low pavement slab, and cut at a ground line
// so only 25 to 50 % of its height stands above it. Indexed, smooth normals.
// Local frame: x along the strike, z down the slope, y up; the ground line
// is y = 0 and the shape is 1 m long in x (the instance scale is its length
// in metres). `foot` lists the open rim below the ground line.
const hash3=(x,y,z)=>LAT[(Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791))&65535];
function vnoise3(x,y,z){
  const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z);
  let fx=x-ix,fy=y-iy,fz=z-iz;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);fz=fz*fz*(3-2*fz);
  const l=(a,b,t)=>a+(b-a)*t;
  const c=(dy,dz)=>l(hash3(ix,iy+dy,iz+dz),hash3(ix+1,iy+dy,iz+dz),fx);
  return l(l(c(0,0),c(1,0),fy),l(c(0,1),c(1,1),fy),fz);
}
function icosphere(level){
  const t=(1+Math.sqrt(5))/2;
  const v=[-1,t,0,1,t,0,-1,-t,0,1,-t,0,0,-1,t,0,1,t,0,-1,-t,0,1,-t,t,0,-1,t,0,1,-t,0,-1,-t,0,1];
  let f=[0,11,5,0,5,1,0,1,7,0,7,10,0,10,11,1,5,9,5,11,4,11,10,2,10,7,6,7,1,8,3,9,4,3,4,2,3,2,6,3,6,8,3,8,9,4,9,5,2,4,11,6,2,10,8,6,7,9,8,1];
  for(let k=0;k<v.length;k+=3){const l=Math.hypot(v[k],v[k+1],v[k+2]);v[k]/=l;v[k+1]/=l;v[k+2]/=l;}
  for(let s=0;s<level;s++){
    const mid=new Map(),nf=[];
    const m=(a,b)=>{const key=a<b?a*65536+b:b*65536+a;let i=mid.get(key);if(i!==undefined)return i;
      let x=v[a*3]+v[b*3],y=v[a*3+1]+v[b*3+1],z=v[a*3+2]+v[b*3+2];const l=Math.hypot(x,y,z);
      i=v.length/3;v.push(x/l,y/l,z/l);mid.set(key,i);return i;};
    for(let j=0;j<f.length;j+=3){
      const a=f[j],b=f[j+1],c=f[j+2],ab=m(a,b),bc=m(b,c),ca=m(c,a);
      nf.push(a,ab,ca,b,bc,ab,c,ca,bc,ab,bc,ca);
    }
    f=nf;
  }
  return {v,f};
}
const SPHERES=[icosphere(1),icosphere(2)];
function rockShape(r,kind,level){
  const {v:dirs,f:faces}=SPHERES[level-1];
  const nv=dirs.length/3,planes=[];
  // one or two weathered tops, tilted; joint faces round the sides
  const tops=kind==='slab'?1:1+(r()<.5?1:0);
  for(let k=0;k<tops;k++){const n=[r.range(-.4,.4),1,r.range(-.2,.5)],l=Math.hypot(...n);planes.push([n[0]/l,n[1]/l,n[2]/l,r.range(.5,.72)]);}
  const sides=6+Math.floor(r()*5),a0=r()*6.283;
  for(let k=0;k<sides;k++){
    const a=a0+(k+r.range(-.3,.3))/sides*6.283,n=[Math.cos(a),r.range(-.2,.45),Math.sin(a)],l=Math.hypot(...n);
    planes.push([n[0]/l,n[1]/l,n[2]/l,r.range(.6,.95)]);
  }
  const k=r.range(.06,.11),o=[r()*40,r()*40,r()*40];
  const S=kind==='ledge'?[r.range(1.8,2.7),r.range(.6,.85),r.range(.75,1.05)]
    :kind==='slab'?[r.range(1.4,1.9),r.range(.34,.48),r.range(1.1,1.5)]
    :[r.range(1,1.4),r.range(.7,1),r.range(.85,1.2)];
  const pos=new Float32Array(nv*3);
  for(let i=0;i<nv;i++){
    const dx=dirs[i*3],dy=dirs[i*3+1],dz=dirs[i*3+2];
    let s=0;
    for(const [nx,ny,nz,d] of planes){const c=Math.max(nx*dx+ny*dy+nz*dz,.03);s+=Math.exp(-d/c/k);}
    let rad=Math.min(1.2,-k*Math.log(s));
    rad*=1+.18*(vnoise3(dx*2.2+o[0],dy*2.2+o[1],dz*2.2+o[2])-.5)+.09*(vnoise3(dx*5.1+o[1],dy*5.1+o[2],dz*5.1+o[0])-.5);
    pos[i*3]=dx*rad*S[0];pos[i*3+1]=dy*rad*S[1];pos[i*3+2]=dz*rad*S[2];
  }
  // ground line: expose the top e of the height; normalise to 1 m long
  let y0=Infinity,y1=-Infinity,xr=0;
  for(let i=0;i<nv;i++){y0=Math.min(y0,pos[i*3+1]);y1=Math.max(y1,pos[i*3+1]);}
  const e=kind==='ledge'?r.range(.32,.46):kind==='slab'?r.range(.42,.55):r.range(.26,.42);
  const g=y1-e*(y1-y0);
  for(let i=0;i<nv;i++){pos[i*3+1]-=g;xr=Math.max(xr,Math.abs(pos[i*3]));}
  for(let i=0;i<nv*3;i++)pos[i]/=2*xr;
  const top=(y1-g)/(2*xr),cut=.03+.55*top;
  // keep faces reaching above -cut; reindex
  const keep=[],map=new Int32Array(nv).fill(-1);let n=0;
  for(let j=0;j<faces.length;j+=3){
    const a=faces[j],b=faces[j+1],c=faces[j+2];
    if(Math.max(pos[a*3+1],pos[b*3+1],pos[c*3+1])<-cut)continue;
    for(const q of [a,b,c])if(map[q]<0)map[q]=n++;
    keep.push(map[a],map[b],map[c]);
  }
  const P=new Float32Array(n*3);
  for(let i=0;i<nv;i++)if(map[i]>=0)P.set(pos.subarray(i*3,i*3+3),map[i]*3);
  // the open rim, and cavity occlusion from the neighbours' mean
  const edges=new Map(),nb=Array.from({length:n},()=>new Set());
  for(let j=0;j<keep.length;j+=3)for(let q=0;q<3;q++){
    const a=keep[j+q],b=keep[j+(q+1)%3],key=a<b?a*65536+b:b*65536+a;
    edges.set(key,(edges.get(key)||0)+1);nb[a].add(b);nb[b].add(a);
  }
  const rim=new Set();
  for(const [key,c] of edges)if(c===1){rim.add(Math.floor(key/65536));rim.add(key%65536);}
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(P,3));
  geo.setIndex(keep);
  geo.computeVertexNormals();
  const N=geo.attributes.normal.array,ao=new Float32Array(n);
  for(let i=0;i<n;i++){
    let mx=0,my=0,mz=0,l=0;
    for(const b of nb[i]){mx+=P[b*3];my+=P[b*3+1];mz+=P[b*3+2];}
    const c=nb[i].size||1;mx=mx/c-P[i*3];my=my/c-P[i*3+1];mz=mz/c-P[i*3+2];
    for(const b of nb[i])l+=Math.hypot(P[b*3]-P[i*3],P[b*3+1]-P[i*3+1],P[b*3+2]-P[i*3+2]);
    l=l/c||1;
    const concave=(mx*N[i*3]+my*N[i*3+1]+mz*N[i*3+2])/l;
    ao[i]=clamp(1-2.2*concave,.55,1)*(N[i*3+1]<-.2?.8:1);
  }
  geo.setAttribute('rockAO',new T.BufferAttribute(ao,1));
  // The shared cliff shader also reads rockH on these plane-based instances.
  geo.setAttribute('rockH',new T.BufferAttribute(new Float32Array(n),1));
  geo.computeBoundingBox();geo.computeBoundingSphere();
  const bb=geo.boundingBox;
  return {geo,kind,level,top,cut,depth:bb.max.z-bb.min.z,foot:Int32Array.from(rim),pos:P,index:keep,ao};
}
// A non-indexed triangle soup of a shape for the merged far tiles.
function soupOf(s){
  const pos=[],col=[];
  for(const j of s.index){pos.push(s.pos[j*3],s.pos[j*3+1],s.pos[j*3+2]);col.push(s.ao[j],s.ao[j],s.ao[j]);}
  return {pos,col};
}
export function rockLibrary(){
  const r=rng(1);
  const near=[],kinds={ledge:[],knuckle:[],slab:[],small:[],smallLedge:[]};
  const add=(kind,level,list)=>{const s=rockShape(r,kind,level);list.push(near.length);near.push(s);};
  for(let k=0;k<5;k++)add('ledge',2,kinds.ledge);
  for(let k=0;k<5;k++)add('knuckle',2,kinds.knuckle);
  for(let k=0;k<2;k++)add('slab',2,kinds.slab);
  for(let k=0;k<6;k++)add('knuckle',1,kinds.small);
  for(let k=0;k<4;k++)add('ledge',1,kinds.smallLedge);
  const far=[rockShape(r,'ledge',1),rockShape(r,'knuckle',1),rockShape(r,'knuckle',1)];
  for(const s of far)s.tri=soupOf(s);
  // the low-poly variants below 1.8 m (they cover a few dozen pixels)
  const pickBy=(rnd,kind,size)=>{
    const list=size<1.8?(kind==='ledge'?kinds.smallLedge:kinds.small):kinds[kind];
    return list[Math.floor(rnd()*list.length)];
  };
  return {near,far,kinds,pickBy};
}

// ------------------------------------------------------------ materials
// Limestone matched to the ground shader's steep faces (same bedding, the
// same cream-buff, iron stain and grey crust mix from the same noise), and
// the maquis clumps, in one program.
let shared=null;
export function reliefMaterial(){
  if(shared)return shared;
  const m=new T.MeshStandardMaterial({name:'Relief rock and maquis',vertexColors:true,roughness:.95,metalness:0});
  m.onBeforeCompile=s=>{
    const {noise}=surfaceMaps();
    s.uniforms.surfaceNoise={value:noise};
    s.vertexShader='attribute float cover;varying float vCover;varying vec3 vRelP,vNormalW;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vCover=cover;
      #ifdef USE_BATCHING
      mat3 bmN=mat3(batchingMatrix);
      vNormalW=mat3(modelMatrix)*(bmN*(objectNormal/max(vec3(dot(bmN[0],bmN[0]),dot(bmN[1],bmN[1]),dot(bmN[2],bmN[2])),vec3(1e-20))));
      #else
      vNormalW=mat3(modelMatrix)*objectNormal;
      #endif`).replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
      #ifdef USE_BATCHING
      vRelP=(modelMatrix*batchingMatrix*vec4(transformed,1.)).xyz;
      #else
      vRelP=(modelMatrix*vec4(transformed,1.)).xyz;
      #endif`);
    s.fragmentShader='uniform sampler2D surfaceNoise;varying float vCover;varying vec3 vRelP,vNormalW;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      {
        vec2 q=vRelP.xz;
        vec4 mac=texture2D(surfaceNoise,mat2(.8,-.6,.6,.8)*q*.0043);
        vec4 mid=texture2D(surfaceNoise,mat2(.6,.8,-.8,.6)*q*.029);
        vec4 fin=texture2D(surfaceNoise,q*.21+vRelP.y*vec2(.17,-.13));
        // weathered grey limestone, darker than the soil, as the near outcrops
        vec3 nW=finiteUnit(vNormalW);
        vec3 rockC=mix(vec3(.37,.365,.34),vec3(.25,.245,.235),clamp(mid.g*.8+.3*(mac.r-.5)+.2*(fin.r-.5),0.,1.));
        rockC=mix(rockC,vec3(.47,.40,.31),smoothstep(.6,.8,mid.b)*(1.-smoothstep(-.1,.5,nW.y))*.6);
        rockC=mix(rockC,vec3(.14,.14,.13),smoothstep(.55,.75,mid.a+.2*(fin.a-.5))*.5);
        // the far maquis: grey-green to olive with patchy browns
        vec3 plant=diffuseColor.rgb*(.8+.4*fin.g)*mix(vec3(1.),vec3(1.12,1.,.82),smoothstep(.55,.8,mid.r));
        diffuseColor.rgb=mix(plant,rockC*diffuseColor.rgb,vCover);
      }`).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(1.,.9,vCover);')
      .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
        material.specularColor=vec3(.025);material.specularF90=.2;`);
  };
  m.customProgramCacheKey=()=>'relief-cover';
  shared=m;
  return m;
}

// Weathered limestone for the outcrops and the rock-cut face: mid grey,
// darker than the soil, with dark lichen crust and solution pits on the
// upper faces, warm buff breaks and iron stains on the steep and overhanging
// ones, fractures and grain from the Voronoi detail in triplanar projection
// at two scales (0.9 m and 0.14 m; nothing stretches on steep faces), all
// filtered by the pixel footprint. A soil ramp and contact darkening at the
// ground line: the outcrops carry their ground plane in the instance colour
// (gradient x, gradient z, height of the ground at the origin), the face its
// height above the ground in a vertex attribute. Shelves on the face grow
// scrub cushions.
const LIMESTONE=`
uniform sampler2D surfaceNoise,surfaceDetail;
varying vec3 vRelP,vNormalW;varying float vAO,vRockH,vSeed,vFace;
// As in course-surface, take first derivatives before the footprint fades.
vec2 rGrad(float h){return vec2(dFdx(h),dFdy(h));}
vec3 rBump(vec3 n,vec2 dh,vec3 p){
  vec3 dpx=dFdx(p),dpy=dFdy(p);
  vec3 r1=cross(dpy,n),r2=cross(n,dpx);
  float det=dot(dpx,r1);
  vec3 g=sign(det)*(dh.x*r1+dh.y*r2);
  vec3 r=abs(det)*n-g;
  float norm2=dot(r,r);
  return norm2>1e-12&&norm2<1e36?r*inversesqrt(norm2):n;
}
`;
let limestone=null;
export function limestoneMaterial(){
  if(limestone)return limestone;
  const m=new T.MeshStandardMaterial({name:'Relief limestone',roughness:.92,metalness:0});
  m.onBeforeCompile=s=>{
    const {noise,detail}=surfaceMaps();
    s.uniforms.surfaceNoise={value:noise};s.uniforms.surfaceDetail={value:detail};
    s.vertexShader=`attribute float rockAO,rockH;
      varying vec3 vRelP,vNormalW;varying float vAO,vRockH,vSeed,vFace;\n`+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vAO=rockAO;
      #ifdef USE_BATCHING
      mat3 bmN=mat3(batchingMatrix);
      vNormalW=mat3(modelMatrix)*(bmN*(objectNormal/max(vec3(dot(bmN[0],bmN[0]),dot(bmN[1],bmN[1]),dot(bmN[2],bmN[2])),vec3(1e-20))));
      #else
      vNormalW=mat3(modelMatrix)*objectNormal;
      #endif`).replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
      #ifdef USE_BATCHING
      vRelP=(modelMatrix*batchingMatrix*vec4(transformed,1.)).xyz;
      vec3 org=(modelMatrix*batchingMatrix[3]).xyz;
      vSeed=fract(sin(dot(floor(org.xz*4.),vec2(12.9898,78.233)))*43758.5);
      #ifdef USE_BATCHING_COLOR
      // the rock-cut face chunks carry (0, 0, -1000): height from the attribute
      vec3 gp=getBatchingColor(getIndirectIndex(gl_DrawID));
      vFace=step(gp.z,-500.);
      vRockH=mix(vRelP.y-(org.y+gp.z+gp.x*(vRelP.x-org.x)+gp.y*(vRelP.z-org.z)),rockH,vFace);
      #else
      vRockH=transformed.y;vFace=0.;
      #endif
      #else
      vRelP=(modelMatrix*vec4(transformed,1.)).xyz;
      vRockH=rockH;vSeed=.5;vFace=1.;
      #endif`);
    s.fragmentShader=LIMESTONE+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 rP=vRelP,rN=finiteUnit(vNormalW);
      vec2 rockHt=vec2(0.);vec3 rockLean=vec3(0.);
      {
        vec3 bw=pow(abs(rN),vec3(4.));bw/=bw.x+bw.y+bw.z+1e-5;
        vec4 big=texture2D(surfaceDetail,rP.zy*.07+vec2(.13,.71))*bw.x+texture2D(surfaceDetail,rP.xz*.07+vec2(.41,.29))*bw.y+texture2D(surfaceDetail,rP.xy*.07+vec2(.77,.05))*bw.z;
        vec4 fin=texture2D(surfaceDetail,rP.zy*.45+vec2(.37,.21))*bw.x+texture2D(surfaceDetail,rP.xz*.45+vec2(.6,.9))*bw.y+texture2D(surfaceDetail,rP.xy*.45+vec2(.19,.53))*bw.z;
        vec2 pq=rP.xz+rP.y*vec2(.61,-.47);
        vec4 mac=texture2D(surfaceNoise,pq*.012+vSeed);
        vec4 mid=texture2D(surfaceNoise,pq*.07+vSeed*3.1);
        vec3 fp=fwidth(rP);float pix=max(max(fp.x,fp.y),fp.z);
        float f1=1.-smoothstep(.03,.12,pix),f0=1.-smoothstep(.2,.7,pix);
        float up=rN.y;
        // weathered grey, per rock and in patches
        vec3 c=mix(vec3(.36,.355,.33),vec3(.245,.24,.225),clamp(mac.r*.9+.5*(vSeed-.5)+.25*(mid.g-.5),0.,1.));
        // on the face: tone by bedding level, and dark water streaks down it
        float along=bw.x>bw.z?rP.z:rP.x;
        vec4 band=texture2D(surfaceNoise,vec2(rP.y*.083+along*.0011,along*.0023+.37));
        vec4 strk=texture2D(surfaceNoise,vec2(along*.061,rP.y*.0045+.61));
        c*=mix(1.,.84+.32*band.r,vFace);
        c*=1.-.32*smoothstep(.55,.78,strk.g+.2*(mid.a-.5))*(1.-abs(up))*vFace;
        // fresh buff breaks on steep and overhanging faces, iron stains below them
        float brk=smoothstep(.62,.8,.6*big.b+.25*fin.b*f1+.45*(band.b-.5)+.2*(mid.b-.5))*(1.-smoothstep(-.15,.55,up));
        c=mix(c,vec3(.48,.415,.32),brk*.6);
        float stain=smoothstep(.62,.82,strk.b+.25*(mac.b-.5))*(1.-smoothstep(.1,.7,up));
        c=mix(c,vec3(.42,.31,.20),stain*.35);
        // dark lichen crust on the upper faces, pale rosettes, solution pits
        float lich=smoothstep(.52,.7,mid.a*.65+fin.a*.35*f1+.18*(up-.3)+.12*(mac.g-.5));
        c=mix(c,vec3(.14,.14,.13),lich*.65);
        float ros=smoothstep(.8,.88,fin.b)*smoothstep(.4,.62,mid.g)*f1*smoothstep(0.,.5,up);
        c=mix(c,vec3(.52,.53,.47),ros*.55);
        float pit=smoothstep(.72,.95,fin.g)*(1.-step(.33,fin.b))*smoothstep(.2,.7,up);
        c*=1.-.5*pit*f1;
        // fractures and grain
        float crack=(1.-smoothstep(.0,.06,big.r))*mix(.6,.25,vFace);
        c*=(1.-.6*crack*f0)*mix(1.,.84+.32*fin.a,f1)*mix(1.,.9+.2*big.g,f0);
        // Unresolved recesses should read as weathered stone from
        // above. Keep the recessed foot dark in a road-level view.
        float highView=smoothstep(35.,130.,cameraPosition.y-rP.y)*vFace;
        c*=mix(vAO,1.,.72*highView);
        c=mix(c,vec3(.44,.41,.35)*(.85+.3*band.r),.48*highView);
        // the ground line: contact darkening, then a ragged soil ramp
        float h=vRockH+.14*(mid.r-.5)+.06*(fin.a-.5)*f1;
        c*=mix(.6,1.,smoothstep(.0,.45,vRockH));
        c=mix(c,vec3(.36,.28,.185)*(.85+.3*mid.g),(1.-smoothstep(.02,.2,h))*.85);
        // scrub cushions on the face's shelves and in its cracks
        float shelf=smoothstep(.55,.85,up)*smoothstep(.55,.72,mid.g+.35*(big.g-.5)+.2*(mac.a-.5))*vFace;
        c=mix(c,vec3(.15,.16,.11)*(.8+.4*fin.a),shelf*.85);
        rockLean=(vec3(big.a,fin.a,mid.r)-.5)*vec3(1.4*f0,1.*f1,.7);
        rockHt+=.04*rGrad(shelf*big.g);
        rockHt+=(.07*rGrad(big.g*mix(1.,.35,vFace))-.05*rGrad(crack)*f0)*f0;
        rockHt+=(.016*rGrad(fin.g)-.02*rGrad(pit)*f1)*f1;
        diffuseColor.rgb=c;
      }`).replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      normal=rBump(normal,rockHt,-vViewPosition);
      // Each joint block leans its own way: planes, not folds.
      normal=finiteUnit(normal+(viewMatrix*vec4(rockLean,0.)).xyz);`)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=.92;')
      .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
        material.specularColor=vec3(.03);material.specularF90=.25;`);
  };
  m.customProgramCacheKey=()=>'relief-limestone5';
  limestone=m;
  return m;
}

// ------------------------------------------------------------ obstacles
function obstacles(road,course){
  // 4 m occupancy over the grid extent: building footprints (+3 m) and
  // every dressing mesh and olive (+2 m).
  const S=4,MX=Math.ceil(NX*CELL/S),MZ=Math.ceil(NZ*CELL/S),occ=new Uint8Array(MX*MZ);
  let bit=1;   // 1 solid (buildings, props, items), 2 flat ground overlays
  const mark=(x0,x1,z0,z1)=>{
    const i0=Math.max(0,Math.floor((x0-X0)/S)),i1=Math.min(MX-1,Math.floor((x1-X0)/S));
    const k0=Math.max(0,Math.floor((z0-Z0)/S)),k1=Math.min(MZ-1,Math.floor((z1-Z0)/S));
    for(let k=k0;k<=k1;k++)for(let i=i0;i<=i1;i++)occ[k*MX+i]|=bit;
  };
  for(const b of town.buildings){
    const o=b[4];let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;
    for(const [x,z] of o){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
    mark(x0-4,x1+4,z0-4,z1+4);
  }
  const L=road.userData.dressing;
  if(L){
    for(const o of L.olives)mark(o[0]-3,o[0]+3,o[2]-3,o[2]+3);
    for(const it of L.items)mark(it[1]-it[3]-2,it[1]+it[3]+2,it[2]-it[3]-2,it[2]+it[3]+2);
  }
  road.traverse(o=>{
    if(!o.isMesh||o.isInstancedMesh||o.isBatchedMesh)return;
    if(!/^Dressing|^Riviera/.test(o.name))return;
    bit=/^Dressing ground/.test(o.name)?2:1;
    const pa=o.geometry.attributes.position;if(!pa)return;
    o.updateWorldMatrix(true,false);
    const e=o.matrixWorld.elements,p=pa.array,st=pa.itemSize;
    const idx=o.geometry.index?.array,n=idx?idx.length:pa.count;
    for(let t=0;t<n;t+=3){
      let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;
      for(let q=0;q<3;q++){
        const j=(idx?idx[t+q]:t+q)*st,px=p[j],py=p[j+1],pz=p[j+2];
        const x=e[0]*px+e[4]*py+e[8]*pz+e[12],z=e[2]*px+e[6]*py+e[10]*pz+e[14];
        if(x<x0)x0=x;if(x>x1)x1=x;if(z<z0)z0=z;if(z>z1)z1=z;
      }
      mark(x0-2,x1+2,z0-2,z1+2);
    }
  });
  return (x,z,solidOnly)=>{
    const i=Math.floor((x-X0)/S),k=Math.floor((z-Z0)/S);
    return i<0||k<0||i>=MX||k>=MZ||(occ[k*MX+i]&(solidOnly?1:3))!==0;
  };
}

// ----------------------------------------------------------- placement
// Clearance from the kerb's outer line, refined around the grid's nearest index.
function corridor(course,f){
  const P=course.points,N=P.length;
  const edge=P.map(p=>Math.max(3.5,p[3]*3.25+p[4]));
  return (x,z)=>{
    const fx=Math.floor((x-X0)/CELL),fz=Math.floor((z-Z0)/CELL);
    if(fx<0||fz<0||fx>=NX||fz>=NZ)return [1e9,-1];
    const j0=f.J[fz*NX+fx];if(j0<0)return [1e9,-1];
    let best=1e9,at=j0;
    const span=f.D[fz*NX+fx]<60?40:12;
    for(let j=Math.max(0,j0-span);j<=Math.min(N-1,j0+span);j++){
      const dx=x-P[j][0],dz=z-P[j][1],c=Math.sqrt(dx*dx+dz*dz)-edge[j]-.48;
      if(c<best){best=c;at=j;}
    }
    return [best,at];
  };
}

const UP=new T.Vector3(0,1,0);
const _X=new T.Vector3(),_Y=new T.Vector3(),_Z=new T.Vector3(),_v=new T.Vector3();

// Seat a rock on the slope: its up between the ground normal and the
// vertical (so ledges stand proud on the downhill side and run into the
// hill above), its length along the strike, a few degrees of random tilt;
// sunk until the whole open rim is under the ground. Returns null when it
// would sit in the sea, or when it would have to sink so far that nothing
// shows. plane: the ground plane for the shader (gradient x, z, ground
// height at the origin relative to it).
function seatRock(shape,x,z,size,lean,yawJ,tiltX,tiltZ,m){
  const g0=groundAt(x,z);if(g0<.6)return null;
  const h=Math.max(1,size*.35);
  const a=groundAt(x+h,z),b=groundAt(x-h,z),c=groundAt(x,z+h),d=groundAt(x,z-h);
  if(a<.3||b<.3||c<.3||d<.3)return null;
  const gx=(a-b)/(2*h),gz=(c-d)/(2*h),s=Math.hypot(gx,gz);
  _Y.set(-gx,1,-gz).normalize().lerp(UP,lean).normalize();
  _Y.x+=tiltX;_Y.z+=tiltZ;_Y.normalize();
  // downhill in plan, turned a little
  let dx=s>.02?-gx/s:Math.cos(yawJ*9),dz=s>.02?-gz/s:Math.sin(yawJ*9);
  const cy=Math.cos(yawJ),sy=Math.sin(yawJ);[dx,dz]=[dx*cy-dz*sy,dx*sy+dz*cy];
  _Z.set(dx,0,dz).addScaledVector(_Y,-dz*_Y.z-dx*_Y.x).normalize();
  _X.crossVectors(_Y,_Z).normalize();
  m.makeBasis(_X,_Y,_Z).scale(_v.set(size,size,size)).setPosition(x,g0,z);
  const e=m.elements,P=shape.pos;
  let sink=0;
  for(const k of shape.foot){
    const px=P[k*3],py=P[k*3+1],pz=P[k*3+2];
    const wx=e[0]*px+e[4]*py+e[8]*pz+e[12],wy=e[1]*px+e[5]*py+e[9]*pz+e[13],wz=e[2]*px+e[6]*py+e[10]*pz+e[14];
    const gr=groundAt(wx,wz);if(gr<.3)return null;
    sink=Math.max(sink,wy-(gr-.04));
  }
  const top=shape.top*size;
  if(sink>.55*top)return null;
  m.elements[13]-=sink;
  return {base:g0-sink-shape.cut*size,top:g0-sink+top,plane:[gx,gz,sink],slope:s,down:[s>.02?-gx/s:0,s>.02?-gz/s:0]};
}

// Placement. Exposed rock comes in a few resistant beds per hillside (2 to
// 4 m thick in the bedding coordinate, about 24 to 34 m apart), broken along
// the strike by noise into runs with long bare gaps, on slopes over about
// 15 degrees; knuckle clusters on crests; the odd boulder in steep gullies.
// Nothing on smooth gentle ground or on the concave lower slopes. Each hit
// is a cluster: one lead rock (sizes from a power law: many small, few
// large) and smaller knuckles strung along the bed or scattered round it.
const pareto=(u,lo,hi,a)=>Math.min(hi,lo/Math.pow(1-.999*u,1/a));
function* place(course,f,blocked,gap,lib,band){
  // band 'near': within RELIEF.near of the route (at load); 'far': beyond it
  const r=rng(band==='near'?2:5);
  const near=[],far=[];
  const m=new T.Matrix4();
  const cut=j=>j>=4528&&j<=4862;
  const pick=list=>list[Math.floor(r()*list.length)];
  const tryRock=(x,z,size,variant,lean,isNear,dist,tone)=>{
    const [g,jj]=gap(x,z);
    if(g<5+size||(cut(jj)&&g<55))return null;
    if(blocked(x,z))return null;
    const o={code:-1};groundAt(x,z,o);
    const code=o.code;
    if(code===0||code===1||code===2||code===3||code===4||code===5||code===10)return null;
    const shape=(isNear?lib.near:lib.far)[variant];
    const placed=seatRock(shape,x,z,size,lean,r.range(-.35,.35),r.range(-.06,.06),r.range(-.06,.06),m);
    if(!placed)return null;
    if(g<size*.6+5)return null;
    const rec={x,z,v:variant,matrix:m.clone(),L:size,D:size*shape.depth,...placed,dist,j:jj,tint:tone};
    (isNear?near:far).push(rec);
    return rec;
  };
  for(let k=0;k<NZ;k++)for(let i=0;i<NX;i++){
    if(i===0&&k%32===0)yield;
    const n=k*NX+i;
    if(!f.land[n]||f.H[n]<2)continue;
    const dist=f.D[n],j=f.J[n];
    if(dist>1500||j<0)continue;
    if((dist<RELIEF.near)!==(band==='near'))continue;
    if(j>=SLICE[0]-20&&j<=SLICE[1]+20&&dist<260)continue;
    const s0=f.slope[n],cv=f.conv[n],wt=f.wet[n],y0=f.H[n];
    if(s0<.22&&cv<.22)continue;                 // smooth gentle ground
    if(cv<-.1&&wt<.5)continue;                  // concave lower slopes
    const isNear=dist<RELIEF.near;
    // a cheap first roll against the most this cell could get
    const pMax=Math.max(s0>.24?.75:0,cv>.22?.3:0,wt>.5&&s0>.25?.12:0)*(isNear?1:.5);
    const roll=r();
    if(roll>pMax)continue;
    let x=X0+(i+r())*CELL,z=Z0+(k+r())*CELL;
    // strike (along the contour) and downhill, from the grid
    const [gx,gz]=gridGrad(f,x,z),gs=Math.hypot(gx,gz)||1;
    // on a bed ledge: move up or down the slope onto the painted band
    let ledge=0;
    if(s0>.24){
      const b=bedAt(x,z,sample(f.H,x,z));
      if(b.run>.35){
        let d=b.width*r.range(.1,.7)-b.t;if(d<-11.5)d+=23;if(d>11.5)d-=23;
        const mv=d/Math.max(gs,.2);
        if(Math.abs(mv)<CELL*.8){
          x+=gx/gs*mv;z+=gz/gs*mv;
          const y=groundAt(x,z),b2=y>0?bedAt(x,z,y):null;
          if(b2&&b2.t>-.3&&b2.t<b2.width+.3)ledge=smooth(.35,.7,b2.run)*smooth(.24,.38,s0);
        }
      }
    }
    const crest=cv>.22?smooth(.22,.5,cv)*smooth(.62,.72,vnoise(x/55-4,z/55+8)*.7+vnoise(x/17,z/17)*.3)*smooth(12,30,y0)*(1-smooth(.7,.9,s0)):0;
    const gully=smooth(.5,.75,wt)*smooth(.25,.4,s0)*.12;
    let p=Math.max(ledge*.75,crest*.3,gully);
    if(!isNear)p*=.5;
    if(roll>p)continue;
    const kind=ledge*.75>=Math.max(crest*.3,gully)?'ledge':crest*.3>=gully?'crest':'gully';
    const u=r(),tone=r();
    const tx=-gz/gs,tz=gx/gs,dx=-gx/gs,dz=-gz/gs;
    if(kind==='ledge'){
      const lead=pareto(u,1.4,7,1.4)*(isNear?1:1.3);
      const shapes=lib.kinds.ledge;
      const lr=tryRock(x,z,lead,isNear?lib.pickBy(r,'ledge',lead):0,r.range(.3,.6),isNear,dist,tone);
      if(!lr)continue;
      // the rest of the ledge: smaller knuckles and short ledges along the bed
      const count=isNear?1+Math.floor(r()*4):Math.floor(r()*2);
      let offL=lead*.5,offR=lead*.5;
      for(let q=0;q<count;q++){
        const sz=Math.max(.45,lead*r.range(.12,.55));
        const side=q%2?1:-1,gapM=r.range(.2,2.8)*(r()<.2?3:1);
        const off=(side>0?offR:offL)+gapM+sz*.5;
        if(side>0)offR=off+sz*.5;else offL=off+sz*.5;
        const across=r.range(-.8,.8)*Math.sqrt(lead);
        const vv=isNear?lib.pickBy(r,r()<.5?'ledge':'knuckle',sz):1+Math.floor(r()*2);
        const sx=x+tx*off*side+dx*across,sz2=z+tz*off*side+dz*across,sy=groundAt(sx,sz2);
        if(sy<.6)continue;
        const b=bedAt(sx,sz2,sy);if(b.t<-.4||b.t>b.width+.4||b.run<.3)continue;
        tryRock(sx,sz2,sz,vv,r.range(.3,.6),isNear,dist,tone*.7+.3*r());
      }
      // a fallen block or two below it
      if(isNear&&r()<.35){
        const d=lead*r.range(.8,2.5),sz=Math.max(.4,lead*r.range(.1,.3));
        tryRock(x+dx*d+tx*r.range(-2,2),z+dz*d+tz*r.range(-2,2),sz,lib.pickBy(r,'knuckle',sz),r.range(.1,.4),isNear,dist,r());
      }
    }else if(kind==='crest'){
      const lead=pareto(u,.9,4.5,1.7)*(isNear?1:1.3);
      const crestKind=r()<.3&&lead>=1.8?'slab':'knuckle';
      if(!tryRock(x,z,lead,isNear?lib.pickBy(r,crestKind,lead):1,r.range(.4,.8),isNear,dist,tone))continue;
      const count=isNear?1+Math.floor(r()*4):Math.floor(r()*2);
      for(let q=0;q<count;q++){
        const a=r()*6.283,d=lead*.6+r.range(.5,5),sz=Math.max(.4,lead*r.range(.12,.6));
        const vv=isNear?lib.pickBy(r,'knuckle',sz):1+Math.floor(r()*2);
        tryRock(x+Math.cos(a)*d,z+Math.sin(a)*d,sz,vv,r.range(.4,.8),isNear,dist,tone*.7+.3*r());
      }
    }else{
      const lead=pareto(u,.8,3.2,1.8);
      if(!tryRock(x,z,lead,isNear?lib.pickBy(r,'knuckle',lead):1,r.range(.2,.5),isNear,dist,tone))continue;
      if(isNear&&r()<.6){
        const d=lead*r.range(1,3),sz=Math.max(.4,lead*r.range(.2,.5));
        tryRock(x+dx*d,z+dz*d,sz,lib.pickBy(r,'knuckle',sz),r.range(.2,.5),isNear,dist,r());
      }
    }
  }
  return {near,far};
}

// Hillside side streets (terrain faces with palette 10): rock on the cut
// (uphill) side, a scree and soil skirt on the fill (downhill) side.
function streetSides(course,f,blocked,gap,lib){
  const r=rng(4),v=terrain.vertices,rocks=[],fills=[];
  const faces=[];
  for(const b of terrain.batches)for(let j=0;j<b.length;j+=3){
    const a=b[j],c=b[j+1],d=b[j+2];
    if(v[a*5+3]===10&&v[c*5+3]===10&&v[d*5+3]===10)faces.push(a,c,d);
  }
  const count=new Map(),third=new Map(),key=(a,b)=>a<b?a*1e6+b:b*1e6+a;
  for(let j=0;j<faces.length;j+=3)for(let e=0;e<3;e++){
    const a=faces[j+e],b=faces[j+(e+1)%3],c=faces[j+(e+2)%3],id=key(a,b);
    count.set(id,(count.get(id)??0)+1);third.set(id,[a,b,c]);
  }
  const m=new T.Matrix4(),P=(id,k)=>v[id*5+k]*.01;
  for(const [id,n] of count){
    if(n!==1)continue;
    const [a,b,c]=third.get(id);
    const ax=P(a,0),az=P(a,2),bx=P(b,0),bz=P(b,2),cx=P(c,0),cz=P(c,2);
    const ex=bx-ax,ez=bz-az,l=Math.hypot(ex,ez);if(l<.5)continue;
    let nx=-ez/l,nz=ex/l;
    const mx=(ax+bx)/2,mz=(az+bz)/2;
    if((cx-mx)*nx+(cz-mz)*nz>0){nx=-nx;nz=-nz;}
    // skip the artificial ends where the bake clipped every street 90 m from
    // the route centreline: the dressing continues those as tracks
    {
      const [,jm]=gap(mx,mz);
      if(jm>=0){const dc=Math.hypot(mx-course.points[jm][0],mz-course.points[jm][1]);if(Math.abs(dc-90)<3)continue;}
    }
    const steps=Math.max(1,Math.round(l/3));
    for(let t=0;t<steps;t++){
      const u=(t+.5)/steps,x=ax+ex*u,z=az+ez*u;
      const y=groundAt(x,z),out=groundAt(x+nx*4,z+nz*4);
      if(y<1||out<0)continue;
      const [g]=gap(x,z);if(g<14)continue;
      const rise=out-y;
      // rock on the cut side in broken patches, not a row
      if(rise>.45&&r()<.3&&vnoise(x/14+3,z/14)>.45){
        const d=r.range(1.6,3.2),px=x+nx*d,pz=z+nz*d;
        if(blocked(px,pz,true))continue;
        const o={code:-1};groundAt(px,pz,o);if(o.code===10||o.code===2||o.code===1)continue;
        const L=pareto(r(),.6,2.4,1.6)*(1+.15*Math.min(rise,4));
        const vv=lib.pickBy(r,'knuckle',L);
        const placed=seatRock(lib.near[vv],px,pz,L,r.range(.2,.5),r.range(-.4,.4),0,0,m);
        if(!placed)continue;
        const [gq,jq]=gap(px,pz);if(gq<5+L*.6)continue;
        rocks.push({x:px,z:pz,v:vv,matrix:m.clone(),L,D:L*lib.near[vv].depth,...placed,dist:f.D[0],j:jq,
          down:[-nx,-nz],slope:Math.min(1,rise/4),tint:r()});
      }else if(rise<-.45)fills.push([x-nx*2,z-nz*2,Math.min(1,-rise/3)]);
    }
  }
  return {rocks,fills};
}

// Scree fans and rock skirts into the texture's blue channel.
function skirts(f,rocks,fills=[]){
  const N=NX*NZ,b=new Float32Array(N);
  for(const [x,z,w] of fills){
    const i=Math.round((x-X0)/CELL-.5),k=Math.round((z-Z0)/CELL-.5);
    if(i>=0&&k>=0&&i<NX&&k<NZ)b[k*NX+i]=Math.max(b[k*NX+i],.55*w);
  }
  for(const o of rocks){
    const len=o.L*(1.2+1.4*smooth(.3,.9,o.slope)),wide=o.L*.7;
    for(let t=0;t<=1;t+=.1){
      const x=o.x+o.down[0]*len*t,z=o.z+o.down[1]*len*t,rad=wide*(.5+.8*t);
      const fi=(x-X0)/CELL-.5,fk=(z-Z0)/CELL-.5,rr=rad/CELL;
      for(let k=Math.floor(fk-rr);k<=Math.ceil(fk+rr);k++)for(let i=Math.floor(fi-rr);i<=Math.ceil(fi+rr);i++){
        if(i<0||k<0||i>=NX||k>=NZ)continue;
        const d=Math.hypot(i-fi,k-fk)/Math.max(rr,.5);
        if(d>1.2)continue;
        const w=(1-smooth(.3,1.2,d))*(1-.6*t)*clamp(o.L/4,.35,1);
        const n=k*NX+i;b[n]=Math.max(b[n],w);
      }
    }
  }
  for(let n=0;n<N;n++)f.data[n*4+2]=Math.round(clamp(b[n],0,1)*255);
}

// ------------------------------------------------------------ far cover
// Merged per 400 m tile: far outcrops (low-poly), maquis clumps, dry-stone
// walls. Each tile is one geometry, instanced once in one BatchedMesh.
// Normals in 16 bits each (8 bytes a vertex in place of 12): a hundredth of a degree.
function shortNormals(n){
  const out=new Int16Array(n.length/3*4);
  for(let i=0,j=0;i<n.length;i+=3,j+=4){out[j]=Math.round(n[i]*32767);out[j+1]=Math.round(n[i+1]*32767);out[j+2]=Math.round(n[i+2]*32767);}
  return new T.BufferAttribute(out,4,true);
}
class Soup{
  constructor(){this.cap=0;this.count=0;this.idx=new Uint32Array(3*512);this.corners=0;this.grow(512);}
  grow(n){
    const cap=Math.max(n,this.cap*2),old=this.cap?this:null;
    const p=new Float32Array(cap*3),nn=new Float32Array(cap*3),c=new Float32Array(cap*3),k=new Float32Array(cap);
    if(old){p.set(this.p);nn.set(this.n);c.set(this.c);k.set(this.k);}
    Object.assign(this,{p,n:nn,c,k,cap});
  }
  get tris(){return this.corners/3;}
  tri(a,b,c){
    if(this.corners+3>this.idx.length){const old=this.idx;this.idx=new Uint32Array(old.length*2);this.idx.set(old);}
    this.idx[this.corners++]=a;this.idx[this.corners++]=b;this.idx[this.corners++]=c;
  }
  v(x,y,z,nx,ny,nz,r,g,b,k){
    if(this.count===this.cap)this.grow(this.cap+1);
    const i=this.count++,j=i*3;
    this.p[j]=x;this.p[j+1]=y;this.p[j+2]=z;this.n[j]=nx;this.n[j+1]=ny;this.n[j+2]=nz;
    this.c[j]=r;this.c[j+1]=g;this.c[j+2]=b;this.k[i]=k;
  }
  vert(p,n,c,k){this.v(p[0],p[1],p[2],n[0],n[1],n[2],c[0],c[1],c[2],k);}
  // Maquis clump: a low dome (6 tris) with sphere normals, sunk at its rim.
  clump(x,z,rad,h,col,r,cy,gr,f){
    // ground plane from the centre and the grid gradient (the far TIN
    // facets are tens of metres); the rim is sunk to cover the difference
    if(cy<.5)return false;
    const [gx,gz]=gr;
    if(Math.abs(gx)>3||Math.abs(gz)>3)return false;
    const n=6,a0=r()*6.28,sink=.35+.08*rad+.25*rad*Math.max(Math.abs(gx),Math.abs(gz));
    const top=[x+(r()-.5)*rad*.3,cy+h,z+(r()-.5)*rad*.3];
    const dr=col[0]*.62,dg=col[1]*.62,db=col[2]*.62;
    const ring=new Float32Array(n*5);
    for(let j=0;j<n;j++){
      const a=a0+j/n*6.283,rr=rad*(.8+.35*r()),c=Math.cos(a),s=Math.sin(a);
      const px=x+c*rr,pz=z+s*rr;
      // the lower of the plane and the baked grid there: creases between
      // TIN facets bend the ground away from the plane
      const plane=cy+gx*c*rr+gz*s*rr,gridY=sample(f.H,px,pz);
      let low=Math.min(plane,gridY);
      if(Math.abs(plane-gridY)>.12){const g=groundAt(px,pz);if(g<.3)return false;low=Math.min(low,g);}
      ring[j*5]=px;ring[j*5+1]=low-sink;ring[j*5+2]=pz;ring[j*5+3]=c;ring[j*5+4]=s;
    }
    const at=this.count;
    for(let a=0;a<n*5;a+=5)this.v(ring[a],ring[a+1],ring[a+2],ring[a+3]*.8,.6,ring[a+4]*.8,dr,dg,db,0);
    this.v(top[0],top[1],top[2],0,1,0,col[0],col[1],col[2],0);
    for(let j=0;j<n;j++)this.tri(at+j,at+n,at+(j+1)%n);
    return true;
  }
  mesh(shape,matrix,tint){
    const p=shape.tri.pos,c=shape.tri.col,e=matrix.elements,w=new Float64Array(9);
    for(let t=0;t<p.length;t+=9){
      for(let q=0;q<3;q++){
        const x=p[t+q*3],y=p[t+q*3+1],z=p[t+q*3+2];
        w[q*3]=e[0]*x+e[4]*y+e[8]*z+e[12];w[q*3+1]=e[1]*x+e[5]*y+e[9]*z+e[13];w[q*3+2]=e[2]*x+e[6]*y+e[10]*z+e[14];
      }
      const ax=w[3]-w[0],ay=w[4]-w[1],az=w[5]-w[2],bx=w[6]-w[0],by=w[7]-w[1],bz=w[8]-w[2];
      let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
      const l=Math.hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;
      for(let q=0;q<3;q++){const s=c[t+q*3]*tint;this.v(w[q*3],w[q*3+1],w[q*3+2],nx,ny,nz,s,s,s,1);}
      this.tri(this.count-3,this.count-2,this.count-1);
    }
  }
  // Dry-stone wall segment between two plan points (top and both faces).
  wall(a,b,h,th,r){
    const ya=groundAt(a[0],a[1]),yb=groundAt(b[0],b[1]);
    if(ya<.5||yb<.5)return false;
    const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz),nx=-dz/l*th/2,nz=dx/l*th/2;
    const A0=[a[0]+nx,ya-.2,a[1]+nz],A1=[a[0]-nx,ya-.2,a[1]-nz],B0=[b[0]+nx,yb-.2,b[1]+nz],B1=[b[0]-nx,yb-.2,b[1]-nz];
    const ha=h*(.85+.3*r()),hb=h*(.85+.3*r());
    // battered faces: the top is a quarter narrower on each side
    const top=(p,sg,k)=>[p[0]-sg*nx*.25,p[1]+.2+k,p[2]-sg*nz*.25];
    const TA0=top(A0,1,ha),TA1=top(A1,-1,ha),TB0=top(B0,1,hb),TB1=top(B1,-1,hb);
    // wind each quad so its face normal agrees with nn
    const quad=(p,q,s,t,nn,cc)=>{
      const ux=q[0]-p[0],uy=q[1]-p[1],uz=q[2]-p[2],vx=s[0]-p[0],vy=s[1]-p[1],vz=s[2]-p[2];
      const d=(uy*vz-uz*vy)*nn[0]+(uz*vx-ux*vz)*nn[1]+(ux*vy-uy*vx)*nn[2];
      const at=this.count;
      for(const v of [p,q,s,t])this.vert(v,nn,cc,1);
      if(d>=0){this.tri(at,at+1,at+2);this.tri(at,at+2,at+3);}else{this.tri(at,at+2,at+1);this.tri(at,at+3,at+2);}
    };
    const c1=[.62,.62,.62],c2=[.86,.86,.86];
    quad(A0,B0,TB0,TA0,[nx/th*2,0,nz/th*2],c1);
    quad(B1,A1,TA1,TB1,[-nx/th*2,0,-nz/th*2],c1);
    quad(TA0,TB0,TB1,TA1,[0,1,0],c2);
    return true;
  }
  geometry(){
    const g=new T.BufferGeometry(),n=this.count;
    g.setAttribute('position',new T.BufferAttribute(this.p.slice(0,n*3),3));
    g.setAttribute('normal',shortNormals(this.n.subarray(0,n*3)));
    g.setAttribute('color',new T.BufferAttribute(this.c.slice(0,n*3),3));
    g.setAttribute('cover',new T.BufferAttribute(this.k.slice(0,n),1));
    g.setIndex(new T.BufferAttribute(this.idx.slice(0,this.corners),1));
    g.computeBoundingBox();g.computeBoundingSphere();
    return g;
  }
}

const TILE=400;
// Keep the seeded stream and tile order across slices.
function* farCoverJob(course,f,blocked,gap,lib,farRocks,first){
  const r=rng(3),tiles=new Map(),items={clumps:[],walls:[]};
  const tile=(x,z)=>{const id=Math.floor((x-X0)/TILE)*1000+Math.floor((z-Z0)/TILE);if(!tiles.has(id))tiles.set(id,new Soup());return tiles.get(id);};
  // The two low skerries opposite station 500 have only waterline
  // and 45 cm vertices in Terrain.json. Seat fractured limestone on
  // their positive relief, overlapping the straight triangulated rim.
  const shoal=rng(521),m=new T.Matrix4(),scale=new T.Vector3();
  for(let u=330;u<680;u+=16)for(let v=610;v<940;v+=16){
    const x=u+9*shoal(),z=v+9*shoal(),y=groundAt(x,z);
    if(y<=.01||y>.46)continue;
    const r=9+9*shoal();
    m.makeRotationY(-.58+.9*(shoal()-.5)).scale(scale.set(r,3+9*shoal(),r*.8)).setPosition(x,y-.8,z);
    tile(x,z).mesh(lib.far[1+(shoal()>.5)],m,.8+.32*shoal());
  }
  // Maquis: one candidate per cell (beyond 150 m), per two cells beyond 700 m.
  const greens=[[.12,.14,.095],[.15,.16,.11],[.17,.17,.115],[.14,.135,.10],[.19,.185,.13]];
  const rowWork=k=>{for(let i=0;i<NX;i++){
    const n=k*NX+i;
    if(!f.land[n]||f.H[n]<2.5)continue;
    if(i<2||k<2||i>NX-3||k>NZ-3||!f.land[n-2]||!f.land[n+2]||!f.land[n-2*NX]||!f.land[n+2*NX])continue;
    const dist=f.D[n],j=f.J[n];
    if(dist<RELIEF.scrubFrom-20||dist>1700||j<0)continue;
    if(j>=SLICE[0]-20&&j<=SLICE[1]+20&&dist<RELIEF.scrubFrom)continue;
    const step=dist<700?2:3;
    if(i%step||k%step)continue;
    {
      const c=0;void c;
      const x=X0+(i+r()*step)*CELL,z=Z0+(k+r()*step)*CELL;
      const cov=sample(f.cover,x,z),roll=r(),sz=r(),hue=r();
      // ramp in over the vegetation lane's thinning edge
      const ramp=smooth(RELIEF.scrubFrom-20,RELIEF.scrubFrom+30,dist);
      if(roll>Math.min(1,.06+cov*1.5)*ramp)continue;
      if(sample(f.slope,x,z)>1.1)continue;
      if(blocked(x,z))continue;
      const o={code:-1};const y=groundAt(x,z,o);
      if(y<2||o.code===2||o.code===3||o.code===1||o.code===10||o.code===4||o.code===5)continue;
      if(dist<70&&gap(x,z)[0]<40)continue;
      // From afar the maquis reads as dark drifts, not single dots: the more
      // cover, the wider each clump, at a bush's height.
      const scale=(step===3?1.6:dist>400?1.25:1)*(1+.9*cov);
      const rad=(1.1+3*sz*sz)*scale,h=Math.min(rad*(.55+.25*hue),1.7+1.6*hue);
      const col=greens[Math.floor(hue*greens.length)];
      const T0=tile(x,z);
      if(!T0.clump(x,z,rad,h,col,r,y,gridGrad(f,x,z),f))continue;
      items.clumps.push(x,y,z,rad);
      // satellites make clusters
      if(cov>.55&&r()<.7){
        const a=r()*6.28,d=rad*(1.1+.6*r());
        const sx=x+Math.cos(a)*d,sz2=z+Math.sin(a)*d;
        if(!blocked(sx,sz2)){const sy=groundAt(sx,sz2);if(T0.clump(sx,sz2,rad*.7,h*.8,col,r,sy,gridGrad(f,sx,sz2),f))items.clumps.push(sx,sy,sz2,rad*.7);}
      }
    }
  }};
  const tail=()=>{
  // Dry-stone walls on gentle open ground: old terraces along the contour,
  // near the plains at 9850 to 10400 and 2300 to 2700 and scattered elsewhere.
  const plains=[[2250,2800,1.2],[9750,10500,1.6],[1500,1800,.5],[6100,6500,.5],[10500,10900,.8],[3000,3600,.4],[7600,8200,.4]];
  for(const [s0,s1,dens] of plains){
    for(let tries=0;tries<Math.round((s1-s0)/9*dens);tries++){
      const j=Math.floor((s0+(s1-s0)*r())/2),side=r()<.5?-1:1,u=r.range(25,220);
      const P=course.points,a=P[Math.max(0,j-1)],b=P[Math.min(P.length-1,j+1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      let x=P[j][0]-dz/l*u*side,z=P[j][1]+dx/l*u*side;
      const gr0=(()=>{const A=groundAt(x+2,z),B=groundAt(x-2,z),C=groundAt(x,z+2),Dd=groundAt(x,z-2);return [(A-B)/4,(C-Dd)/4];})();
      const s=Math.hypot(...gr0);
      if(s>.32)continue;
      const y0=groundAt(x,z);if(y0<2)continue;
      // walk along the contour
      // along the contour, or on flat ground along or across the road
      let dir=s>.03?[-gr0[1]/s,gr0[0]/s]:(r()<.5?[dx/l,dz/l]:[-dz/l,dx/l]);if(r()<.5)dir=[-dir[0],-dir[1]];
      const run=r.range(18,70);let prev=[x,z],ok=0;
      for(let t=0;t<run;t+=3.5){
        let nx=prev[0]+dir[0]*3.5,nz=prev[1]+dir[1]*3.5;
        // pull back to the contour
        const A=groundAt(nx+1.5,nz),B=groundAt(nx-1.5,nz),C=groundAt(nx,nz+1.5),Dd=groundAt(nx,nz-1.5);
        if(A<0||B<0||C<0||Dd<0)break;
        const gx=(A-B)/3,gz=(C-Dd)/3,gs=Math.hypot(gx,gz)||1;
        const dy=groundAt(nx,nz)-y0;
        if(s>.03){nx-=gx/gs*clamp(dy/gs,-1.5,1.5);nz-=gz/gs*clamp(dy/gs,-1.5,1.5);}
        if(blocked(nx,nz)||gap(nx,nz)[0]<8)break;
        const o={code:-1};groundAt(nx,nz,o);
        if(o.code===10||o.code===2||o.code===1||o.code===3)break;
        if(!tile(nx,nz).wall(prev,[nx,nz],.7,.55,r))break;
        dir=[(nx-prev[0])/3.5,(nz-prev[1])/3.5];const dl=Math.hypot(...dir)||1;dir=[dir[0]/dl,dir[1]/dl];
        prev=[nx,nz];ok++;
      }
      if(ok)items.walls.push([+x.toFixed(1),+z.toFixed(1),ok]);
    }
  }
  };
  yield* first();
  yield;
  for(const o of farRocks)tile(o.x,o.z).mesh(lib.far[o.v],o.matrix,.8+.35*o.tint);
  for(let row=0;row<NZ;row++){if(row%8===0)yield;rowWork(row);}
  yield;
  tail();
  return {tiles,items};
}

// ----------------------------------------------------- distance culling
// SwiftShader or llvmpipe (tests and previews), as play.js decides it.
const software=new WeakMap();
function softwareGL(renderer){
  if(!renderer)return false;
  if(!software.has(renderer)){
    let name='';
    try{const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');name=String(gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER));}catch{}
    software.set(renderer,/swiftshader|llvmpipe|software/i.test(name));
  }
  return software.get(renderer);
}
// Three's unsorted per-object cull (BatchedMesh.onBeforeRender) with each
// instance's bounding sphere kept from the last setMatrixAt, instead of
// re-reading every matrix in every pass (main, cascades, mirrors, probe),
// and the indirect texture re-sent only when the list changed. Same test
// and same arithmetic as Three, so the same instances draw.
const cullMatrix=new T.Matrix4(),cullFrustum=new T.Frustum(),cullSphere=new T.Sphere(),cullInstance=new T.Matrix4();
function sphereCulling(mesh){
  let spheres=new Float64Array(0),stale=new Uint8Array(0);
  const grow=n=>{
    if(n<=stale.length)return;
    const s=new Float64Array(4*n),d=new Uint8Array(n).fill(1);
    s.set(spheres);d.set(stale);spheres=s;stale=d;
  };
  for(const name of ['setMatrixAt','setGeometryIdAt']){
    const set=mesh[name];
    mesh[name]=function(i,v){const r=set.call(this,i,v);if(i<stale.length)stale[i]=1;return r;};
  }
  return (renderer,camera,geometry)=>{
    const inst=mesh._instanceInfo,info=mesh._geometryInfo,starts=mesh._multiDrawStarts,counts=mesh._multiDrawCounts;
    const texture=mesh._indirectTexture,ind=texture.image.data;
    const index=geometry.getIndex(),bytes=index===null?1:index.array.BYTES_PER_ELEMENT;
    grow(inst.length);
    cullMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    cullFrustum.setFromProjectionMatrix(cullMatrix,renderer.coordinateSystem);
    const [a,b,c,d,e,f]=cullFrustum.planes;
    let kept=0,changed=false;
    for(let i=0;i<inst.length;i++){
      const item=inst[i];
      if(!item.visible||!item.active)continue;
      const j=4*i;
      if(stale[i]){
        mesh.getMatrixAt(i,cullInstance);
        mesh.getBoundingSphereAt(item.geometryIndex,cullSphere).applyMatrix4(cullInstance);
        spheres[j]=cullSphere.center.x;spheres[j+1]=cullSphere.center.y;spheres[j+2]=cullSphere.center.z;spheres[j+3]=cullSphere.radius;
        stale[i]=0;
      }
      const x=spheres[j],y=spheres[j+1],z=spheres[j+2],r=-spheres[j+3];
      // Frustum.intersectsSphere, plane by plane.
      if(a.normal.x*x+a.normal.y*y+a.normal.z*z+a.constant<r||b.normal.x*x+b.normal.y*y+b.normal.z*z+b.constant<r||
         c.normal.x*x+c.normal.y*y+c.normal.z*z+c.constant<r||d.normal.x*x+d.normal.y*y+d.normal.z*z+d.constant<r||
         e.normal.x*x+e.normal.y*y+e.normal.z*z+e.constant<r||f.normal.x*x+f.normal.y*y+f.normal.z*z+f.constant<r)continue;
      const g=info[item.geometryIndex];
      starts[kept]=g.start*bytes;counts[kept]=g.count;
      if(ind[kept]!==i){ind[kept]=i;changed=true;}
      kept++;
    }
    // Version 0: never sent, whatever the array holds.
    if(changed||texture.version===0)texture.needsUpdate=true;
    mesh._multiDrawCount=kept;
    mesh._visibilityChanged=false;
  };
}
// Per-object culling on a BatchedMesh, with the camera's far plane pulled in
// to `reach` for the main and mirror cameras. Shadow cameras keep theirs.
function reachCulling(mesh,reach,tally,hook){
  const base=mesh.onBeforeRender.bind(mesh),proxy={projectionMatrix:new T.Matrix4(),matrixWorldInverse:null,matrixWorld:null};
  const cull=sphereCulling(mesh);
  let calls=0,tris=0;
  mesh.onBeforeRender=(renderer,scene,camera,geometry,material,group)=>{
    if(hook)hook(camera,renderer);
    calls=renderer.info.render.calls;tris=renderer.info.render.triangles;
    if(!mesh.perObjectFrustumCulled||mesh.sortObjects)return base(renderer,scene,!camera.isPerspectiveCamera||camera.far<=reach?camera:pull(camera),geometry,material,group);
    cull(renderer,!camera.isPerspectiveCamera||camera.far<=reach?camera:pull(camera),geometry);
  };
  function pull(camera){
    const set=globalThis.quality?.settings,n=camera.near;
    // Low draws the hills' far plants to coverReach (Tools/quality.js).
    const fa=Math.min(reach,set?.rockDetail??Infinity,mesh.name==='Relief far cover'?set?.coverReach??Infinity:Infinity);
    proxy.projectionMatrix.copy(camera.projectionMatrix);
    const e=proxy.projectionMatrix.elements;
    e[10]=-(fa+n)/(fa-n);e[14]=-2*fa*n/(fa-n);
    proxy.matrixWorldInverse=camera.matrixWorldInverse;proxy.matrixWorld=camera.matrixWorld;
    return proxy;
  }
  mesh.onAfterRender=renderer=>{
    const r=renderer.info.render;
    tally.calls+=r.calls-calls;tally.triangles+=r.triangles-tris;
  };
}

// --------------------------------------------------------------- netting
// Rock-fall netting from the rock cut's layout (Tools/course-dressing.js):
// galvanised wire-rope diamonds (3 m) over a fine double-twist mesh. The
// mesh is filtered by its pixel footprint, so with distance it averages to
// a grey veil instead of a moire.
function nettingMesh(data){
  if(!data||!data.index.length)return null;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(data.position,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));
  g.setIndex(data.index);
  g.computeVertexNormals();g.computeBoundingSphere();
  const m=new T.MeshStandardMaterial({name:'Galvanised rock-fall netting',color:0x8e9294,roughness:.55,metalness:.55,
    transparent:true,depthWrite:false,side:T.DoubleSide});
  m.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 vNet;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvNet=uv;');
    s.fragmentShader='varying vec2 vNet;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      {
        // wire coverage of a line family, filtered by the footprint
        #define WIRE(c,w) (clamp((w*.5-abs(fract(c)-.5))/max(fwidth(c),1e-4)+.5,0.,1.)*min(1.,w/max(fwidth(c),1e-4)))
        vec2 d=vec2(vNet.x+vNet.y,vNet.x-vNet.y);
        float rope=max(WIRE(d.x/3.,.017),WIRE(d.y/3.,.017));
        vec2 f=d/.16;
        float mesh=max(WIRE(f.x,.09),WIRE(f.y,.09));
        // past the Nyquist limit the fine mesh is its mean coverage
        float fw=max(fwidth(f.x),fwidth(f.y));
        mesh=mix(mesh,.3,smoothstep(.25,.6,fw));
        float a=max(rope,mesh);
        diffuseColor.a*=clamp(a*1.05,0.,.95);
        diffuseColor.rgb*=mix(.85,1.,rope);
      }`);
  };
  const mesh=new T.Mesh(g,m);
  mesh.name='Relief netting';
  mesh.userData.ownShading=true;mesh.castShadow=false;mesh.receiveShadow=true;
  mesh.renderOrder=1;
  return mesh;
}

// ---------------------------------------------------------- rock-cut face
// The face skin from the rock cut's layout (Tools/course-dressing.js) in the
// outcrops' limestone material: 50 m chunks, each with a 0.5 m mesh and a
// 2 m one, in one BatchedMesh. Each main frame shows the fine mesh of the
// chunks within FACE_NEAR metres of the camera and the coarse one beyond.
const FACE_NEAR=80;
function cutFaceMesh(data,tally){
  if(!data||!data.chunks?.length)return null;
  const geo=({mesh:d})=>{
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(d.position,3));
    g.setAttribute('normal',shortNormals(d.normal));
    g.setAttribute('rockAO',new T.BufferAttribute(d.ao,1));
    g.setAttribute('rockH',new T.BufferAttribute(d.rockH,1));
    g.setIndex(new T.BufferAttribute(d.index,1));
    return g;
  };
  let v=0,ix=0;for(const c of data.chunks)for(const {mesh:d} of [c.fine,c.coarse]){v+=d.position.length/3;ix+=d.index.length;}
  const mesh=new T.BatchedMesh(data.chunks.length*2,v,ix,limestoneMaterial());
  mesh.name='Relief rock-cut face';
  const flag=new T.Color(0,0,-1000),I=new T.Matrix4(),lods=[];
  for(const c of data.chunks){
    const f=mesh.addInstance(mesh.addGeometry(geo(c.fine))),k=mesh.addInstance(mesh.addGeometry(geo(c.coarse)));
    mesh.setMatrixAt(f,I);mesh.setMatrixAt(k,I);mesh.setColorAt(f,flag);mesh.setColorAt(k,flag);
    mesh.setVisibleAt(f,false);
    lods.push({fine:f,coarse:k,bank:c.bank,centre:new T.Vector3(...c.centre)});
  }
  mesh.sortObjects=false;mesh.perObjectFrustumCulled=true;
  mesh.computeBoundingBox();mesh.computeBoundingSphere();
  mesh.userData.ownShading=true;mesh.castShadow=false;mesh.receiveShadow=true;
  mesh.userData.lods=lods;
  // Only the cape forms a distant silhouette. Like the underlying
  // cut-bank skin, the additional beds are local detail. Evaluate each
  // view independently so a mirror never inherits the chase camera LOD.
  const eye=new T.Vector3();
  reachCulling(mesh,1e9,tally,camera=>{
    if(!camera.isPerspectiveCamera)return;
    eye.setFromMatrixPosition(camera.matrixWorld);
    for(const l of lods){
      const d=l.centre.distanceToSquared(eye);
      const near=d<FACE_NEAR*FACE_NEAR&&camera.far>=1000;
      mesh.setVisibleAt(l.fine,near);
      mesh.setVisibleAt(l.coarse,!near&&(!l.bank||d<400*400));
    }
  });
  return mesh;
}

// --------------------------------------------------------- cut-bank skin
// Round 3 (survey 7, item 1): the near cut banks and hillsides were single
// smooth planes. The DEM, terrainHeight and the Mainland mesh stay as they
// are; instead a skin is laid over the slopes within about 100 m of the
// road, on a 1.09 m lattice aligned with the relief grid (8 x 8 per cell),
// raised 0.1 to 0.8 m above the ground by metre-scale relief: gullies down
// the fall line (irregular spacing from noise, 0.25 to 0.5 m deep), ribs
// between them, lumps at 1.4 and 3.4 m, and knobs on the convex crests that
// break the top edge. It never goes below the ground inside its region and
// sinks under it at the edges, where the terrain takes over. It is drawn
// with the ground's own material (same world-space texture, so no seam),
// with smooth terrain normals interpolated from the TIN plus the relief's
// gradient, so the TIN facets do not show. A `reliefSkin` attribute
// (concavity, weight; zero on the Mainland) lets the marked block in the
// ground shader darken and green the gully floors and pale the ribs.
// Two levels of detail (1.09 and 2.19 m) in 52 m chunks, one BatchedMesh.
const SUB=8,SH=CELL/SUB,SKIN_OUT=72;
let TIN=null;
function* buildTin(){
  if(TIN)return TIN;
  const v=terrain.vertices,nv=v.length/5,nrm=new Float32Array(nv*3);
  let nt=0;for(const f of terrain.batches)nt+=f.length/3;
  const tri=new Int32Array(nt*3);let t=0;
  for(const f of terrain.batches)for(let j=0;j<f.length;j+=3){
    if(t%24576===0)yield;
    const a=f[j],b=f[j+1],c=f[j+2];
    const ax=v[a*5]*.01,ay=v[a*5+1]*.01,az=v[a*5+2]*.01;
    const ux=v[b*5]*.01-ax,uy=v[b*5+1]*.01-ay,uz=v[b*5+2]*.01-az,wx=v[c*5]*.01-ax,wy=v[c*5+1]*.01-ay,wz=v[c*5+2]*.01-az;
    let nx=uy*wz-uz*wy,ny=uz*wx-ux*wz,nz=ux*wy-uy*wx;
    if(ny<0){nx=-nx;ny=-ny;nz=-nz;}
    for(const q of [a,b,c]){nrm[q*3]+=nx;nrm[q*3+1]+=ny;nrm[q*3+2]+=nz;}
    tri[t++]=a;tri[t++]=b;tri[t++]=c;
  }
  for(let i=0;i<nv;i++){const l=Math.hypot(nrm[i*3],nrm[i*3+1],nrm[i*3+2])||1;nrm[i*3]/=l;nrm[i*3+1]/=l;nrm[i*3+2]/=l;}
  // 24 m cells of triangle indices, as in course-terrain.js
  const cells=new Map();
  for(let k=0;k<nt;k++){
    if(k%8192===0)yield;
    const a=tri[k*3]*5,b=tri[k*3+1]*5,c=tri[k*3+2]*5;
    const x0=Math.floor(Math.min(v[a],v[b],v[c])/2400),x1=Math.floor(Math.max(v[a],v[b],v[c])/2400);
    const z0=Math.floor(Math.min(v[a+2],v[b+2],v[c+2])/2400),z1=Math.floor(Math.max(v[a+2],v[b+2],v[c+2])/2400);
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){const id=x*65536+z;let l=cells.get(id);if(!l)cells.set(id,l=[]);l.push(k);}
  }
  TIN={v,nrm,tri,cells,last:0};
  return TIN;
}
// Height, smooth (vertex-interpolated) normal and surface code of the
// rendered terrain, testing the last triangle hit first. out: [y,nx,ny,nz,code]
function tinTest(T0,k,x,z,out){
  const {v,nrm,tri}=T0;
  const a=tri[k*3],b=tri[k*3+1],c=tri[k*3+2],a5=a*5,b5=b*5,c5=c*5;
  const u=x*100-v[a5],w=z*100-v[a5+2];
  const bx=v[b5]-v[a5],bz=v[b5+2]-v[a5+2],cx=v[c5]-v[a5],cz=v[c5+2]-v[a5+2];
  const det=bx*cz-bz*cx;
  const r=(u*cz-w*cx)/det,s=(w*bx-u*bz)/det;
  if(!(r>=-1e-7&&s>=-1e-7&&r+s<=1.0000001))return false;
  const p=1-r-s;
  out[0]=(v[a5+1]*p+v[b5+1]*r+v[c5+1]*s)/100;
  const nx=nrm[a*3]*p+nrm[b*3]*r+nrm[c*3]*s,ny=nrm[a*3+1]*p+nrm[b*3+1]*r+nrm[c*3+1]*s,nz=nrm[a*3+2]*p+nrm[b*3+2]*r+nrm[c*3+2]*s;
  const l=Math.sqrt(nx*nx+ny*ny+nz*nz)||1;out[1]=nx/l;out[2]=ny/l;out[3]=nz/l;out[4]=v[a5+3];
  return true;
}
function tinAt(x,z,out){
  const T0=TIN;
  if(tinTest(T0,T0.last,x,z,out))return out[0];
  const list=T0.cells.get(Math.floor(x/24)*65536+Math.floor(z/24));
  if(list)for(let q=0;q<list.length;q++)if(tinTest(T0,list[q],x,z,out)){T0.last=list[q];return out[0];}
  out[0]=-1;return -1;
}

// The relief function itself: metres above the ground before the region
// weight, at station metres s, offset u (metres right of the centreline),
// world x, z; `align` is how squarely the slope faces the road (gullies run
// across the stations only there), `crest` the convexity.
// Jointed limestone comes away in blocks: each about 3 m long and 1.5 m
// across the slope, standing out by its own amount with a plane face.
function jointBlock(s,u){
  const a=s/3.1,b=u/1.5,ia=Math.floor(a),ib=Math.floor(b);
  let best=9,h=0,da=0,db=0;
  for(let i=ia-1;i<=ia+1;i++)for(let k=ib-1;k<=ib+1;k++){
    const x=a-i-.5-.7*(hash2(i+11,k-7)-.5),z=b-k-.5-.7*(hash2(i-31,k+17)-.5),d=x*x+z*z;
    if(d<best){best=d;h=hash2(i+57,k+3);da=x*(hash2(i+5,k+71)-.5);db=z*(hash2(i-13,k-41)-.5);}
  }
  return .8*(h-.5)+.6*da+.6*db;
}
function skinRelief(s,u,x,z,align,crest){
  const warp=4.5*(vnoise(s/23+5.3,u/17+1.1)-.5)+1.5*(vnoise(s/6.1-2,u/9+4)-.5);
  const g=vnoise((s+warp)/7+.37*u/55,u/48+3.7);
  const dg=Math.abs(g-.5);
  const groove=1-smooth(0,.16,dg);
  const sq=smooth(.25,.6,align);
  const depth=.15+(.45+.55*vnoise(s/37+9,u/29-2))*sq;
  const rib=.22*smooth(.14,.4,dg)*sq;
  const rock=smooth(.45,.8,align);
  const lumps=.75*(1-.7*rock)*(vnoise(x/3.4,z/3.4)*.6+vnoise(x/7.9+3,z/7.9-1)*.4-.5)+.24*(vnoise(x/1.4+3,z/1.4-7)-.5)+.75*rock*jointBlock(s,u);
  const knobs=crest*1.4*Math.max(0,vnoise(x/2.6+11,z/2.6-5)-.38);
  // a gully floor stays above the ground (its colour comes from the skin)
  return {d:clamp(.62+rib+lumps+knobs-depth*groove,.1,1.3),groove};
}

function vertexIndex(slotOf){
  const SS=SUB*SUB;
  return (I,K)=>{const c=(K>>3)*NX+(I>>3);if(I<0||K<0||I>=NX*SUB||K>=NZ*SUB)return -1;const sl=slotOf[c];return sl<0?-1:sl*SS+(K&7)*SUB+(I&7);};
}

// The skin's height above the ground. The driving ground asks for it for as long as the page lives, so
// it is made out here, where it holds these two tables and not the whole build of the skin (50 MB).
function skinHeight(vidx,D){
  return (x,z)=>{
    const fi=(x-X0)/SH,fk=(z-Z0)/SH,I=Math.floor(fi),K=Math.floor(fk),tx=fi-I,tz=fk-K;
    const q=(a,b)=>{const id=vidx(I+a,K+b);return id<0?-.2:D[id];};
    return (q(0,0)*(1-tx)+q(1,0)*tx)*(1-tz)+(q(0,1)*(1-tx)+q(1,1)*tx)*tz;
  };
}

// Only terrain and centreline data are needed for steps 1 and 2. Run
// these in the loading worker while the main thread builds the road.
function* bankLattice(course,f){
  yield* buildTin();
  const P=course.points,Np=P.length,PX=Float64Array.from(P,p=>p[0]),PZ=Float64Array.from(P,p=>p[1]);
  // 1. Candidate cells: within 75 m of the road, sloping (3 x 3 cells),
  //    not the slice, not the rock cut's face (it has its own skin).
  const cand=[],o9=new Float64Array(5);
  for(let k=1;k<NZ-1;k++){if(k%48===0)yield;for(let i=1;i<NX-1;i++){
    const n=k*NX+i;
    if(!f.land[n]||f.D[n]>SKIN_OUT+8||f.J[n]<0)continue;
    const j=f.J[n];
    if(j>=SLICE[0]-25&&j<=SLICE[1]+25)continue;
    let s=0;for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)s=Math.max(s,f.slope[n+a*NX+b]);
    if(s<.17)continue;
    // any of nine sample points sloping enough, on open ground, in reach?
    let any=false;
    for(let b=0;b<=2&&!any;b++)for(let a=0;a<=2&&!any;a++){
      const x=X0+(i+a*.5)*CELL,z=Z0+(k+b*.5)*CELL;
      if(tinAt(x,z,o9)<1)continue;
      const c=o9[4];if(c<=5||c===10)continue;
      const ny=o9[2];if(Math.sqrt(Math.max(0,1-ny*ny))/ny<.2)continue;
      const dd=sample(f.D,x,z);if(dd<6||dd>SKIN_OUT+10)continue;
      any=true;
    }
    if(any)cand.push(n);
  }}
  // 2. Lattice vertices: each belongs to the cell holding it (local 0..7),
  //    so a cell's far edge lives in its neighbour (a halo slot if that is
  //    not a candidate).
  const slotOf=new Int32Array(NX*NZ).fill(-1);
  let slots=0;
  const slot=n=>{if(slotOf[n]<0){slotOf[n]=slots++;}return slotOf[n];};
  for(const n of cand)slot(n);
  for(const n of cand){slot(n+1);slot(n+NX);slot(n+NX+1);}
  const SS=SUB*SUB,cap=slots*SS;
  const used=new Uint8Array(cap);
  const X=new Float32Array(cap),Z=new Float32Array(cap),Y0=new Float32Array(cap).fill(-1),NN=new Float32Array(cap*3),
    S=new Float32Array(cap),U=new Float32Array(cap),RY=new Float32Array(cap),CL=new Float32Array(cap),CODE=new Uint8Array(cap),LI=new Uint16Array(cap),LK=new Uint16Array(cap);
  let count=0;
  const vidx=vertexIndex(slotOf);
  const o=new Float64Array(5);
  const vert=(I,K,j0)=>{
    const id=vidx(I,K);
    if(used[id])return id;
    used[id]=1;count++;
    const x=X0+I*SH,z=Z0+K*SH;
    X[id]=x;Z[id]=z;LI[id]=I;LK[id]=K;
    const y=tinAt(x,z,o);
    Y0[id]=y;NN[id*3]=o[1];NN[id*3+1]=o[2];NN[id*3+2]=o[3];CODE[id]=o[4];
    if(y<1){CL[id]=0;return id;}
    // nearest station near the cell's, then the clearance and frame
    let bj=j0,bd=1e18;
    for(let j=Math.max(0,j0-8),j1=Math.min(Np-1,j0+8);j<=j1;j++){const dx=x-PX[j],dz=z-PZ[j],d=dx*dx+dz*dz;if(d<bd){bd=d;bj=j;}}
    let best=1e9,bs=2*bj,bu=0,by=P[bj][2];
    for(let a=bj-1;a<=bj;a++){
      if(a<0||a+1>=Np)continue;
      const A=P[a],B=P[a+1],ex=B[0]-A[0],ez=B[1]-A[1],l2=ex*ex+ez*ez;
      const t=clamp(((x-A[0])*ex+(z-A[1])*ez)/l2,0,1),px=A[0]+ex*t,pz=A[1]+ez*t,d=Math.hypot(x-px,z-pz);
      if(d<best){best=d;bs=(a+t)*2;by=A[2]+(B[2]-A[2])*t;const l=Math.sqrt(l2);bu=((x-A[0])*-ez+(z-A[1])*ex)/l;}
    }
    const jj=Math.round(bs/2),e=Math.max(3.5,P[jj][3]*3.25+P[jj][4]);
    CL[id]=best-e-.48;
    S[id]=bs;U[id]=bu;RY[id]=by;
    return id;
  };
  const stride=(SUB+1)*(SUB+1),indices=new Int32Array(cand.length*stride);
  let q=0;
  for(const n of cand){
    if(q%(stride*96)===0)yield;
    const i=n%NX,k=(n-i)/NX,j0=f.J[n];
    for(let b=0;b<=SUB;b++)for(let a=0;a<=SUB;a++)indices[q++]=vert(i*SUB+a,k*SUB+b,j0);
  }
  const ALL=new Int32Array(count);
  for(let id=0,k=0;id<cap;id++)if(used[id])ALL[k++]=id;
  // Base slope and verge masks are independent of the dressing and trees.
  const w0=new Float32Array(cap);
  let sampleCount=0;
  for(const id of ALL){
    if(++sampleCount%8192===0)yield;
    if(Y0[id]<1||CODE[id]<=5||CODE[id]===10)continue;
    const ny=NN[id*3+1],tan=Math.sqrt(Math.max(0,1-ny*ny))/ny;
    const ws=Math.max(smooth(.22,.42,tan),.8*smooth(.2,.4,sample(f.slope,X[id],Z[id])));
    const wg=smooth(2.5,7,CL[id])*(1-smooth(SKIN_OUT-18,SKIN_OUT,CL[id]));
    w0[id]=ws*wg;
  }
  return {cand:Int32Array.from(cand),slotOf,used,w0,X,Z,Y0,NN,S,U,RY,CL,CODE,LI,LK,indices,ALL,lastTriangle:TIN.last};
}

function* cutBankSkinJob(course,f,blocked,gap,plants,rockAvoid,lib){
  const t0=performance.now(),P=course.points,Np=P.length;
  const {cand,slotOf,used,w0,X,Z,Y0,NN,S,U,RY,CL,CODE,LI,LK,indices,ALL,lastTriangle}=
    f.lattice??(yield* bankLattice(course,f));
  f.lattice=null;
  // Continue the same triangle search at shared edges as the inline job.
  yield* buildTin();
  TIN.last=lastTriangle;
  const vidx=vertexIndex(slotOf),count=ALL.length,cap=used.length;
  const cellVerts=[],stride=(SUB+1)*(SUB+1);
  for(let i=0;i<indices.length;i+=stride)cellVerts.push(indices.subarray(i,i+stride));
  const tV=performance.now();
  // 3. Region weight: off the verge and road, on slopes, not on streets,
  //    lots, beaches or the shore, clear of buildings, dressing, trees and
  //    outcrops; then smoothed over the lattice so the edges ramp.
  // the rock cut's face (Tools/course-dressing.js) has its own skin
  const inFace=id=>S[id]>2*4522&&S[id]<2*4868&&U[id]<0&&CL[id]<80;
  const nb=(id,da,db)=>{const q=vidx(LI[id]+da,LK[id]+db);return q>=0&&used[q]?q:undefined;};
  let yc=0;
  for(const id of ALL){
    if(++yc%8192===0)yield;
    if(w0[id]>0&&(inFace(id)||blocked(X[id],Z[id])||rockAvoid(X[id],Z[id])))w0[id]=0;
  }
  // trees keep the bare ground at their foot (their contact shadow is on it)
  for(const p of plants){
    if(p.cls!==0)continue;
    const rad=2.6,i0=Math.floor((p.x-rad-X0)/SH),i1=Math.ceil((p.x+rad-X0)/SH),k0=Math.floor((p.z-rad-Z0)/SH),k1=Math.ceil((p.z+rad-Z0)/SH);
    for(let K=k0;K<=k1;K++)for(let I=i0;I<=i1;I++){const id=vidx(I,K);if(id>=0)w0[id]=0;}
  }
  let w=w0;
  for(let pass=0;pass<2;pass++){
    const out=new Float32Array(cap);
    for(const id of ALL){
      if(++yc%8192===0)yield;
      if(Y0[id]<1)continue;
      let s=w[id]*2,n=2;
      // Neighbours within the same 8x8 slot are contiguous. Only cross
      // slot boundaries through the lookup. Unused vertices have Y0=-1.
      const right=(id&7)===7?nb(id,1,0):id+1,left=(id&7)===0?nb(id,-1,0):id-1;
      const up=(id&56)===56?nb(id,0,1):id+8,down=(id&56)===0?nb(id,0,-1):id-8;
      if(Y0[right]>=1){s+=w[right];n++;}
      if(Y0[left]>=1){s+=w[left];n++;}
      if(Y0[up]>=1){s+=w[up];n++;}
      if(Y0[down]>=1){s+=w[down];n++;}
      out[id]=s/n;
    }
    w=out;
  }
  // 4. The relief, its height and its slope.
  const D=new Float32Array(cap).fill(-.2),G=new Float32Array(cap);
  for(const id of ALL){
    if(++yc%8192===0)yield;
    // Keep hard zeros on the verge, streets and shore after smoothing.
    if(Y0[id]<1||CODE[id]<=5||CODE[id]===10||CL[id]<2||inFace(id))w[id]=0;
    if(w[id]<=0)continue;
    const nx=NN[id*3],nz=NN[id*3+2],h=Math.hypot(nx,nz)||1;
    // the road's right vector at this station
    const j=clamp(Math.round(S[id]/2),1,Np-2),A=P[j-1],B=P[j+1],ex=B[0]-A[0],ez=B[1]-A[1],l=Math.hypot(ex,ez);
    const align=Math.abs((nx*-ez+nz*ex)/l/h)*smooth(.03,.12,h);
    const cv=sample(f.conv,X[id],Z[id]);
    const r=skinRelief(S[id],U[id],X[id],Z[id],align,smooth(.06,.35,cv));
    D[id]=-.2+(r.d+.2)*smooth(0,.35,w[id]);
    G[id]=r.groove;
  }
  const tR=performance.now();
  // the visible surface: ground plus the skin where it is above it
  const at=skinHeight(vidx,D);
  const o2=new Float64Array(5);
  const surf=(x,z)=>{const y=tinAt(x,z,o2);return y<.3?-1:y+Math.max(0,at(x,z));};
  // 5. Geometry in 6 x 6-cell chunks, two levels of detail.
  const CH=6,chunks=new Map();
  const chunkOf=n=>{const i=n%NX,k=(n-i)/NX;return Math.floor(i/CH)*4096+Math.floor(k/CH);};
  cand.forEach((n,c)=>{const key=chunkOf(n);if(!chunks.has(key))chunks.set(key,[]);chunks.get(key).push(c);});
  const across=[[2,0],[-2,0],[0,2],[0,-2]];
  const lap=id=>{
    let s=0,m=0;
    for(const [a,b] of across){const q=nb(id,a,b);if(q!==undefined){s+=D[q];m++;}}
    return m===4?(s-4*D[id])/(4*SH*SH):0;
  };
  const out=[];let fineTris=0,coarseTris=0,verts=0;
  const lodGeo=(list,step)=>{
    const local=new Map(),idx=[];
    const L=id=>{let k=local.get(id);if(k===undefined){k=local.size;local.set(id,k);}return k;};
    for(const c of list){
      const vv=cellVerts[c];
      for(let b=0;b<SUB;b+=step)for(let a=0;a<SUB;a+=step){
        const p00=vv[b*(SUB+1)+a],p10=vv[b*(SUB+1)+a+step],p01=vv[(b+step)*(SUB+1)+a],p11=vv[(b+step)*(SUB+1)+a+step];
        if(Y0[p00]<1||Y0[p10]<1||Y0[p01]<1||Y0[p11]<1)continue;
        if(Math.max(D[p00],D[p10],D[p01],D[p11])<=0)continue;
        // split along the shorter height difference
        if(Math.abs(Y0[p00]+D[p00]-Y0[p11]-D[p11])<Math.abs(Y0[p10]+D[p10]-Y0[p01]-D[p01]))
          idx.push(L(p00),L(p01),L(p11),L(p00),L(p11),L(p10));
        else idx.push(L(p00),L(p01),L(p10),L(p10),L(p01),L(p11));
      }
    }
    if(!idx.length)return null;
    const n=local.size,pos=new Float32Array(n*3),nor=new Float32Array(n*3),site=new Float32Array(n*4),surf=new Int8Array(n*4),track=new Float32Array(n*2),skin=new Int16Array(n*2);
    for(const [id,k] of local){
      const y=Y0[id]+D[id];
      pos[k*3]=X[id];pos[k*3+1]=y;pos[k*3+2]=Z[id];
      // the slope of the relief over two lattice steps either way
      const dx=(D[nb(id,1,0)??id]-D[nb(id,-1,0)??id])/((nb(id,1,0)!==undefined)+(nb(id,-1,0)!==undefined)||1)/SH;
      const dz=(D[nb(id,0,1)??id]-D[nb(id,0,-1)??id])/((nb(id,0,1)!==undefined)+(nb(id,0,-1)!==undefined)||1)/SH;
      const ny=Math.max(NN[id*3+1],.2);
      let ax=NN[id*3]/ny-dx,az=NN[id*3+2]/ny-dz;const l=Math.hypot(ax,1,az);
      nor[k*3]=ax/l;nor[k*3+1]=1/l;nor[k*3+2]=az/l;
      const c=CODE[id],g=CL[id]+.48;
      site[k*4]=g;site[k*4+1]=y-RY[id];site[k*4+2]=0;site[k*4+3]=c===7?.7:c===8?1:0;
      if(g<80){track[k*2]=S[id];track[k*2+1]=U[id];}
      skin[k*2]=Math.round(32767*clamp(lap(id)*2.2,-1,1));skin[k*2+1]=Math.round(32767*clamp(w[id]*1.5,0,1));
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(pos,3));
    geo.setAttribute('normal',shortNormals(nor));
    geo.setAttribute('site',new T.BufferAttribute(site,4));
    geo.setAttribute('surf',new T.BufferAttribute(surf,4)); // all zero here
    geo.setAttribute('track',new T.BufferAttribute(track,2));
    geo.setAttribute('reliefSkin',new T.BufferAttribute(skin,2,true));
    geo.setIndex(new T.BufferAttribute(n>65535?new Uint32Array(idx):new Uint16Array(idx),1));
    geo.computeBoundingBox();geo.computeBoundingSphere();
    verts+=n;
    return geo;
  };
  // Maquis bushes in patches (more in the gullies) and loose stones
  // (gully floors, the toe, the ribs) across the faces, one soup per chunk.
  const rs=rng(8);
  const mm=new T.Matrix4(),scatter=[],bank=[];let bushes=0,stones=0;
  for(const list of chunks.values()){
    yield;
    const soup=new Soup();
    for(const c of list){
      const vv=cellVerts[c];
      for(let b=0;b<SUB;b++)for(let a=0;a<SUB;a++){
        const id=vv[b*(SUB+1)+a];
        const ww=w[id];if(ww<.4||CL[id]<4.5)continue;
        const x=X[id]+(rs()-.5)*SH,z=Z[id]+(rs()-.5)*SH;
        const patch=smooth(.48,.66,vnoise(x/16+2,z/16-9)*.55+vnoise(x/5.5,z/5.5)*.45+.25*G[id]+.25*(sample(f.cover,x,z)-.3));
        const roll=rs();
        // In cracks and on ledges, hardly ever on the open face.
        const ledge=Math.min(1,smooth(.62,.86,NN[id*3+1])+1.2*smooth(.15,.5,G[id]));
        const pb=ww*(.01+.14*patch)*(.12+.88*ledge);
        if(roll<pb){
          const y=surf(x,z);if(y<.3)continue;
          const t=rs(),kind=t<.55?'lentisk':t<.85?'garrigue':'cushion';
          const sc=kind==='lentisk'?.5+.6*rs()*rs():.7+.45*rs();
          // Rooted in the face: tipped most of the way to its normal and sunk, so no flat foot hangs out below.
          const ny=Math.max(NN[id*3+1],.2),fall=Math.hypot(NN[id*3],NN[id*3+2])/ny;
          const j=Math.round(S[id]/2),dry=.06*smooth(.4,.8,sample(f.expo,x,z));
          const jt=rs()*.12-.06;
          bank.push({kind,v:Math.floor(rs()*4),x,y:y-.05-.22*sc*Math.min(1,fall),z,s:sc,lean:.8*Math.atan(fall),tilt:Math.atan2(NN[id*3+2],NN[id*3]),yaw:rs()*6.283,i:Math.floor(j/600)*600,
            tint:[1+jt+dry*.6,1+jt+dry*.3,1+jt-dry]});
          bushes++;
        }else if(roll<pb+ww*(.006+.035*G[id]+.02*smooth(4.5,9,CL[id])*(1-smooth(9,14,CL[id])))){
          const size=pareto(rs(),.25,.9,2),sh=lib.far[Math.floor(rs()*lib.far.length)];
          const y=surf(x,z);if(y<.3)continue;
          _Y.set(NN[id*3],NN[id*3+1],NN[id*3+2]).lerp(UP,.35).normalize();
          const yaw=rs()*6.283;_Z.set(Math.cos(yaw),0,Math.sin(yaw)).addScaledVector(_Y,-(Math.cos(yaw)*_Y.x+Math.sin(yaw)*_Y.z)).normalize();
          _X.crossVectors(_Y,_Z).normalize();
          mm.makeBasis(_X,_Y,_Z).scale(_v.set(size,size,size)).setPosition(x,y-sh.top*size*.45-.04,z);
          soup.mesh(sh,mm,.75+.4*rs());stones++;
        }
      }
    }
    scatter.push(soup.tris?soup.geometry():null);
  }
  let k=0;
  for(const list of chunks.values()){
    const sc=scatter[k++];
    yield;
    const fine=lodGeo(list,1);if(!fine)continue;
    const coarse=lodGeo(list,2)||fine;
    fineTris+=fine.index.count/3;coarseTris+=coarse.index.count/3;
    out.push({fine,coarse,scatter:sc,centre:fine.boundingSphere.center.clone()});
  }
  return {chunks:out,at,surf,groove:G,bank,stats:{bushes,stones,scatterTriangles:scatter.reduce((a,g)=>a+(g?g.index.count/3:0),0),cells:cand.length,vertices:count,fineTriangles:fineTris,coarseTriangles:coarseTris,chunkVertices:verts,
    ms:Math.round(performance.now()-t0),steps:[tV-t0,tR-tV,performance.now()-tR].map(Math.round)}};
}

function drain(job){for(;;){const r=job.next();if(r.done)return r.value;}}

// The skin in one BatchedMesh with the ground's material: the fine level
// within SKIN_NEAR of the camera, the coarse one to SKIN_REACH.
const SKIN_NEAR=95,SKIN_REACH=340;
function* skinMesh(skin,material,tally){
  if(!skin.chunks.length)return null;
  let v=0,ix=0;for(const c of skin.chunks)for(const g of [c.fine,c.coarse]){v+=g.attributes.position.count;ix+=g.index.count;}
  const mesh=new T.BatchedMesh(skin.chunks.length*2,v,ix,material);
  mesh.name='Relief cut-bank skin';
  const I=new T.Matrix4(),lods=[];
  for(const c of skin.chunks){
    if(lods.length%12===11)yield;
    const f=mesh.addInstance(mesh.addGeometry(c.fine));
    const k=c.coarse===c.fine?f:mesh.addInstance(mesh.addGeometry(c.coarse));
    mesh.setMatrixAt(f,I);mesh.setMatrixAt(k,I);
    if(k!==f)mesh.setVisibleAt(f,false);
    lods.push({fine:f,coarse:k,centre:c.centre});
  }
  mesh.sortObjects=false;mesh.perObjectFrustumCulled=true;
  mesh.computeBoundingBox();mesh.computeBoundingSphere();
  mesh.userData.ownShading=true;mesh.castShadow=true;mesh.receiveShadow=true;
  mesh.userData.lods=lods;
  reachCulling(mesh,SKIN_REACH,tally,camera=>{
    if(!camera.isPerspectiveCamera||camera.far<1000)return;
    for(const l of lods){
      if(l.fine===l.coarse)continue;
      const near=l.centre.distanceTo(camera.position)<SKIN_NEAR;
      mesh.setVisibleAt(l.fine,near);mesh.setVisibleAt(l.coarse,!near);
    }
  });
  return mesh;
}
// The bushes and stones on the skin: one BatchedMesh in the relief
// material, one geometry per chunk, to SCATTER_REACH.
const SCATTER_REACH=150;
function scatterMesh(skin,tally){
  const geos=skin.chunks.map(c=>c.scatter).filter(Boolean);
  if(!geos.length)return null;
  let v=0,ix=0;for(const g of geos){v+=g.attributes.position.count;ix+=g.index.count;}
  const mesh=new T.BatchedMesh(geos.length,v,ix,reliefMaterial());
  mesh.name='Relief bank scrub';
  const I=new T.Matrix4(),white=new T.Color(1,1,1);
  for(const g of geos){const k=mesh.addInstance(mesh.addGeometry(g));mesh.setMatrixAt(k,I);mesh.setColorAt(k,white);}
  mesh.sortObjects=false;mesh.perObjectFrustumCulled=true;
  mesh.computeBoundingBox();mesh.computeBoundingSphere();
  mesh.userData.ownShading=true;mesh.castShadow=true;mesh.receiveShadow=true;
  reachCulling(mesh,SCATTER_REACH,tally);
  return mesh;
}
// The ground material reads the skin attribute (zero on the Mainland).
// The last word on open hillside, run at the end of the ground shader
// (Tools/course-surface.js, whose variables it reads). Attica's coast hills
// are pale grey limestone soil under knee-high phrygana, with straw between
// the bushes; the ground shader's own tones lean to beach sand. Beaches,
// paving, the kerb's gravel and the meadow keep theirs. Two fetches: the
// relief map again, at coordinates already in cache, and one 3 m cell tile
// that keeps the scrub mottled out to the skyline.
const HILLSIDE=`
  // Grain for rock seen from the side: the planar grain smears down it.
  vec4 rockGrain=texture2D(surfaceDetail,(bw.x>bw.z?P.zy:P.xy)*vec2(.43,.55)+vec2(.29,.83));
  {
    float grain=mix(fine.a,rockGrain.a,steep);
    vec4 hr=texture2D(reliefMap,(q-reliefBox.xy)*reliefBox.zw);
    vec4 far3=texture2D(surfaceDetail,mat2(.8,.6,-.6,.8)*q*.024+vec2(.17,.53));
    float open=step(1e-9,reliefBox.z)*(1.-paved)*(1.-clamp(sandW,0.,1.))*(1.-clamp(shingle,0.,1.))*(1.-shoulder)*(1.-weed)*(1.-meadow);
    float wild=open*smoothstep(1.5,7.,gap+3.*(mid.g-.5));
    vec3 g=diffuseColor.rgb;
    // Mostly its own tone: the cell cracks painted below this drew polygons
    // on bare soil.
    float lum=mix(min(dot(g,vec3(.3,.59,.11)),.34),.215*(.75+.5*fine.a),.75);
    groundH*=1.-.6*open*(1.-rockW);
    // Soil: grey to buff, never orange; half as much on the dusty verge.
    vec3 stony=lum*mix(vec3(1.13,1.,.78),vec3(1.04,1.,.90),smoothstep(.35,.65,mid.a+.2*(mac.b-.5)));
    g=mix(g,stony*mix(1.,.86,wild),open*mix(.55,.85,wild)*(1.-rockW));
    // Straw in the gaps.
    float straw=smoothstep(.44,.62,mid.b+.4*(fine.a-.5)+.2*(big.r-.5));
    g=mix(g,vec3(.30,.25,.145)*(.75+.5*fine.a),.45*straw*wild*(1.-rockW));
    // Limestone in joint blocks, each its own tone, with dark open joints,
    // black weathering runs and a little rust. Same cells as the bump.
    float lichen=smoothstep(.56,.8,mix(mid.a,.35*mid.a+.65*tri.a,steep)+.35*(rockGrain.a-.5));
    vec3 lime=mix(vec3(.50,.455,.375),vec3(.37,.345,.29),clamp(.55*bedTone*steep+.5*mix(mid.g,tri.g,.6*steep),0.,1.));
    lime*=.86+.28*mix(.5,tri.a,jointFade);
    lime=mix(lime,vec3(.19,.185,.17),lichen*.5);
    lime=mix(lime,vec3(.40,.27,.16),smoothstep(.66,.82,mix(mid.b,tri.a,.5*steep)+.3*(rockGrain.a-.5))*.4);
    lime*=(1.-.4*sLine(tri.r,.05)*jointFade*smoothstep(.5,.66,mix(mid.g,rockGrain.a,.5)))*(1.-.4*seam)*(.8+.4*grain)*(1.-.35*sLine(rockGrain.r,.05)*sFade(pix,.35));
    g=mix(g,lime,.95*rockW*open);
    // Phrygana: a cushion in most 70 cm cells near the camera, 3 m clumps
    // beyond, thicker in hollows, thin on ribs, rooted in the ledges too.
    float hug=clamp(.47+.9*(mid.a-.5)+.5*(mac.g-.5)+.4*hr.a+.25*hr.r-.3*max(0.,hr.g*2.-1.)+.2*maquis,.15,.92)*(1.-.75*rockW)*(1.-.6*steep);
    // Few are round or alike: each cell has its own size, the noise eats the
    // rim, and they gather in patches with bare ground between (seen from
    // above, one even spot in every cell was polka dots).
    float knot=smoothstep(.44,.62,mid.g+.5*(big.a-.5)+.35*(mid.b-.5));
    float inCell=smoothstep(.62,.8,top.g-.5*fract(top.b*7.3)+1.5*(fine.a-.5)+.5*(mid.a-.5)+.26*knot)*smoothstep(-.06,.06,hug*(.12+.5*knot)-top.b);
    float clumpF=sFade(pix,3.);
    float clumps=smoothstep(.70-.55*hug-.04,.70-.55*hug+.12,.62*(far3.g-.08)+.38*far3.a);
    float cover=mix(mix(hug*.85,clumps*.95,clumpF),max(inCell,.55*clumps),1.-farT);
    vec3 bushC=mix(vec3(.070,.080,.040),vec3(.130,.122,.072),.5+.5*sin(mix(far3.b,top.b,1.-farT)*14.));
    bushC=mix(bushC,vec3(.165,.155,.10),smoothstep(.5,.75,mid.r)*.4)*(.72+.5*fine.a);
    g=mix(g,bushC,cover*wild*mix(.62,.9,farT)*(1.-.85*rockW));
    groundH=mix(groundH,.12*sGrad(top.g*top.g)*sFade(pix,.7),inCell*wild*(1.-farT)*.7*(1.-.85*rockW));
    // The 3 m clumps stand up as mounds: a lit and a dark side each.
    groundH=mix(groundH,.75*sGrad(far3.g*far3.g)*sFade(pix,3.),clumps*wild*(1.-rockW)*farT*.8);
    // The open verge, 1.5 to 14 m out: stones, thyme cushions between the
    // plants, and the two worn wheel lines of cars that pulled over.
    float verge=open*(1.-rockW)*smoothstep(1.2,2.6,gap)*(1.-smoothstep(9.,15.,gap+5.*(mid.g-.5)));
    if(verge>.01){
      g=mix(g,vec3(dot(g,vec3(.333)))*vec3(1.09,1.,.84)*.86,verge*.6);
      float worn=smoothstep(.42,.6,mid.r+.35*(mac.b-.5));
      float wheel=max(1.-abs(gap-2.7-.8*(mac.g-.5))/.34,1.-abs(gap-4.2-.8*(mac.g-.5))/.34);
      g*=1.-.2*smoothstep(0.,.6,wheel+.5*(fine.a-.5))*worn*verge;
      float thyme=smoothstep(.62,.82,top.g-.34*fract(top.b*7.3)+1.3*(fine.a-.5)+.2*knot)*step(top.b,.3*knot)*(1.-farT);
      g=mix(g,mix(vec3(.12,.12,.07),vec3(.20,.18,.115),fine.a),thyme*verge*.55);
      float stone=smoothstep(.5,.72,fine.g)*step(.8,fine.b+.25*(mid.b-.5))*sFade(pix,.09);
      g=mix(g,mix(vec3(.43,.41,.36),vec3(.25,.24,.215),fract(fine.b*23.)),stone*verge*.8);
      groundH=mix(groundH,.1*sGrad(top.g*top.g)*sFade(pix,.7),thyme*verge)+.02*sGrad(fine.g*fine.g)*stone*verge;
    }
    // The mapped promenade paths behind the sea fence at 240 to 560 m are
    // a few terrain triangles wide: drawn as paving they were slabs with sharp
    // slanted corners, so they stay trodden sand.
    float walkway=max(street,lot)*step(0.,vTrack.y)*step(236.,vTrack.x)*step(vTrack.x,560.);
    g=mix(g,sandC*(.9+.2*mid.g),walkway);
    diffuseColor.rgb=g;
  }
`;
function skinShader(m){
  if(m.userData.reliefSkin)return;
  m.userData.reliefSkin=true;
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey();
  m.onBeforeCompile=function(s,r){
    prev.call(this,s,r);
    if(this.defines?.NO_RELIEF_SKIN)return;
    s.vertexShader='attribute vec2 reliefSkin;varying vec2 vSkin;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvSkin=reliefSkin;');
    s.fragmentShader='#define RELIEF_SKIN\nvarying vec2 vSkin;\n'+s.fragmentShader;
    // Rock breaks along planes: let the facets of the mesh show on it.
    s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_maps>',`
      {
        // Rock breaks along planes: the facets of the mesh, roughened by
        // smooth noise, and stepped beds. (A tilt and tone for each joint
        // cell drew a checkerboard at 6500.)
        float breaks=rockW*(1.-paved);
        vec3 facet=cross(dFdx(vViewPosition),dFdy(vViewPosition));
        float n2=dot(facet,facet);
        vec3 lean=(vec3(tri.a,rockGrain.a,mid.r)-.5)*vec3(1.5*jointFade,1.1*sFade(pix,.4),.7);
        lean.y+=(bf-.42)*.8*steep*bedFade;
        normal=finiteUnit(normal+breaks*(.45*(n2>1e-20?facet*inversesqrt(n2)*(gl_FrontFacing?1.:-1.):normal)+(viewMatrix*vec4(lean,0.)).xyz));
      }
      #include <normal_fragment_maps>`);
    const last='groundH*=1.-paved;',at=s.fragmentShader.lastIndexOf(last);
    if(at>0)s.fragmentShader=s.fragmentShader.slice(0,at)+HILLSIDE+s.fragmentShader.slice(at);
  };
  m.customProgramCacheKey=()=>key+'|relief-skin12';
}
// Plants and rocks on the skin stand on it: lift each by the skin's height
// above the ground at its foot (the lowest of five points).
function liftOnto(at,x,z,rad){
  let m=Infinity;
  for(const [a,b] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]])m=Math.min(m,at(x+a*rad,z+b*rad));
  return Math.max(0,m);
}

// ------------------------------------------------------------------ build
// With defer (browser default), High prepares the full view in loading
// tasks. Other tiers use slices during rendering. finish() always completes
// synchronously and ready resolves once everything is in the scene.
export function courseRelief(road,course,opts={}){return drain(courseReliefSteps(road,course,opts));}
// courseRelief in steps, for the load's 8 ms slices (Tools/play.js runSliced
// through courseDressingSteps): the near outcrops yield every 32 rows.
export function* courseReliefSteps(road,course,opts={}){
  const defer=opts.defer??(typeof window!=='undefined');
  // The ground shader's shared noise textures: built here on first use
  // instead of at the ground's first shader compile (the game pays for them
  // either way), so timed apart.
  const tm=performance.now();surfaceMaps();const sharedMs=performance.now()-tm;
  const t0=performance.now();
  let f=bake(course);
  const tBake=performance.now()-t0;
  const ph=[performance.now()];
  let blocked=obstacles(road,course);ph.push(performance.now());
  let gap=corridor(course,f);
  const shapes=rockLibrary();ph.push(performance.now());const gc=[GC];
  yield;
  let {near}=yield* place(course,f,blocked,gap,shapes,'near');ph.push(performance.now());gc.push(GC);
  yield;
  let streets=streetSides(course,f,blocked,gap,shapes);
  near.push(...streets.rocks);ph.push(performance.now());gc.push(GC);
  skirts(f,near,streets.fills);ph.push(performance.now());
  let far=[];
  let job=farCoverJob(course,f,blocked,gap,shapes,far,function*(){
    // the far outcrops first, merged into the tiles; their scree into the texture
    far.push(...(yield* place(course,f,blocked,gap,shapes,'far')).far);
    yield;
    skirts(f,[...near,...far],streets.fills);
    if(tex)tex.needsUpdate=true;
  });
  const tally={calls:0,triangles:0};
  const mat=reliefMaterial();
  // Outcrops within reach of the road: one BatchedMesh, instanced shapes.
  // The instance colour carries the ground plane for the shader's soil ramp.
  const geos=shapes.near.map(s=>s.geo);
  let verts=0,index=0;for(const g of geos){verts+=g.attributes.position.count;index+=g.index.count;}
  const rocks=new T.BatchedMesh(Math.max(1,near.length),verts,index,limestoneMaterial());
  rocks.name='Relief outcrops';
  const ids=geos.map(g=>rocks.addGeometry(g));
  const col=new T.Color();
  for(const o of near){
    const k=rocks.addInstance(ids[o.v]);
    rocks.setMatrixAt(k,o.matrix);
    rocks.setColorAt(k,col.setRGB(o.plane[0],o.plane[1],o.plane[2]));
  }
  rocks.sortObjects=false;rocks.perObjectFrustumCulled=true;
  rocks.computeBoundingBox();rocks.computeBoundingSphere();
  rocks.castShadow=true;rocks.receiveShadow=true;rocks.userData.ownShading=true;
  road.add(rocks);
  const net=nettingMesh(road.userData.dressing?.netting);
  if(net)road.add(net);
  // Hand the relief texture to the ground shader (Tools/course-surface.js).
  const tex=new T.DataTexture(f.data,NX,NZ,T.RGBAFormat);
  tex.wrapS=tex.wrapT=T.ClampToEdgeWrapping;
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;
  tex.needsUpdate=true;
  let hooked=0;
  road.traverse(o=>{
    const rel=o.isMesh&&o.material?.userData?.relief;
    if(!rel)return;
    rel.map.value=tex;rel.box.value.set(X0,Z0,1/(NX*CELL),1/(NZ*CELL));hooked++;
    skinShader(o.material);
    if(!o.geometry.attributes.reliefSkin)o.geometry.setAttribute('reliefSkin',new T.BufferAttribute(new Float32Array(o.geometry.attributes.position.count*2),2));
  });
  const nearTris=near.reduce((a,o)=>a+geos[o.v].index.count/3,0);
  const layout={
    outcrops:near.map(o=>({x:o.x,z:o.z,base:o.base,top:o.top,L:o.L,D:o.D,v:o.v,j:o.j,matrix:o.matrix.elements.slice()})),
    farOutcrops:[],
    clumps:[],walls:[],
    stats:{near:near.length,streetRocks:streets.rocks.length,streetFills:streets.fills.length,far:0,
      nearTriangles:nearTris,hooked,bakeMs:Math.round(tBake),bakeSteps:f.steps,groundCalls:GC,gc,phases:ph.slice(1).map((t,k)=>Math.round(t-ph[k])),ms:0,deferred:defer},
    tally,shapes,meshes:[rocks,null,net,null,null,null],tileGeometries:0,nearGeometries:geos,texture:{width:NX,height:NZ},
  };
  // The cut-bank skin, with the ground's material; then the near outcrops
  // and the plants on it are lifted onto it.
  // High builds after settleFlora, before the title. Keep new objects out
  // of culling and program selection until the warmer calls finish().
  const early=defer&&globalThis.quality?.tier==='high';
  // The other levels collect them too: all of it joins the road at once, in publish().
  const target=defer?new T.Group():road;
  function* skinSteps(){
    const plants=[];
    road.traverse(o=>{if(Array.isArray(o.plants))for(const p of o.plants)plants.push(p);});
    const S=yield* cutBankSkinJob(course,f,blocked,gap,plants,()=>false,shapes);
    layout.skin={at:S.at,stats:S.stats};layout.stats.skin=S.stats;
    let ground=null;
    road.traverse(o=>{if(!ground&&o.isMesh&&o.name==='Mainland'&&o.material?.userData?.relief)ground=o.material;});
    if(!ground||!S.chunks.length)return null;
    yield;
    let tt=performance.now();const tm={};
    const mesh=yield* skinMesh(S,ground,tally);tm.skin=performance.now()-tt;
    yield;
    tt=performance.now();const sc=scatterMesh(S,tally);tm.scatter=performance.now()-tt;
    yield;tt=performance.now();
    // lift the outcrops standing on it
    const m=new T.Matrix4();let rocksLifted=0,plantsLifted=0;
    near.forEach((o,k)=>{
      let dy=liftOnto(S.at,o.x,o.z,o.L*.45);if(dy<=.005)return;
      // The bank can taper between the five lift samples. Limit the
      // translation at every open rim vertex using seatRock's burial.
      const shape=shapes.near[o.v];
      for(const j of shape.foot){
        _v.fromArray(shape.pos,3*j).applyMatrix4(o.matrix);
        const h=groundAt(_v.x,_v.z)+Math.max(0,S.at(_v.x,_v.z));
        dy=Math.min(dy,h-.04-_v.y);
        if(dy<=.005)return;
      }
      o.matrix.elements[13]+=dy;o.base+=dy;o.top+=dy;rocks.setMatrixAt(k,o.matrix);
      const L0=layout.outcrops[k];L0.matrix=o.matrix.elements.slice();L0.base=o.base;L0.top=o.top;L0.lift=dy;
      rocksLifted++;
    });
    // and the shrubs and grass (trees keep bare ground at their foot)
    let n=0;
    for(const p of plants){
      if(++n%4096===0)yield;
      if(p.cls===0||p.hinter)continue;
      const dy=liftOnto(S.at,p.x,p.z,Math.min(1,(p.r??1)*.5));if(dy<=.005)continue;
      p.y+=dy;p.lifted=(p.lifted||0)+dy;plantsLifted++;
      for(const [mesh,k] of p.refs??[]){
        mesh.getMatrixAt(k,m);m.elements[13]+=dy;mesh.setMatrixAt(k,m);
        if(mesh.isInstancedMesh)mesh.instanceMatrix.needsUpdate=true;
      }
    }
    Object.assign(S.stats,{rocksLifted,plantsLifted});tm.lift=performance.now()-tt;
    yield;tt=performance.now();
    // maquis on the faces: the vegetation lane's own shrubs, batched per
    // 1.2 km of route (near and mid bands only)
    let lod=null;
    const shelves=road.userData.dressing?.shelfPlants??[];
    for(const p of shelves){
      // A broad shelf can cross a higher terrain facet or skin between its ends.
      p.y=Math.max(p.y,S.surf(p.x,p.z)-.04);
      p.i=Math.floor(p.i/600)*600;
    }
    if(early)yield;
    if(S.bank.length||shelves.length){lod=plantFlora(target,S.bank.concat(shelves),'Relief bank flora');lod.userData.ownShading=true;layout.bankFlora=lod;}
    tm.flora=performance.now()-tt;S.stats.finishMs=Object.fromEntries(Object.entries(tm).map(([k,v])=>[k,Math.round(v)]));
    TIN=null; // the last lookup in the terrain's triangles was above
    // everything appears in the same frame
    target.add(mesh);layout.meshes[4]=mesh;
    if(sc){target.add(sc);layout.meshes[5]=sc;}
    return mesh;
  }
  let farMs=0,resolve;
  layout.ready=new Promise(r=>resolve=r);
  function* prepare(){
    const face=cutFaceMesh(road.userData.dressing?.cutFaceMesh,tally);
    if(face)target.add(face);
    if(face)road.userData.dressing.cutFaceMesh.chunks=null; // copied into the batch above
    layout.meshes[3]=face;
    yield;
    yield* skinSteps();
    yield;
    const {tiles,items}=yield* job;
    const tileGeos=[];
    for(const [id,tile] of tiles){
      tiles.delete(id);
      if(tile.tris)tileGeos.push(tile.geometry());
      if(tileGeos.length%8===0)yield;
    }
    let tv=0,ti=0;for(const g of tileGeos){tv+=g.attributes.position.count;ti+=g.index.count;}
    const cover=new T.BatchedMesh(Math.max(1,tileGeos.length),Math.max(3,tv),Math.max(3,ti),mat);
    cover.name='Relief far cover';
    const I=new T.Matrix4();
    // white per-instance colours: both batches then share one program variant
    const white=new T.Color(1,1,1);
    for(const g of tileGeos){
      if(cover.instanceCount%8===0)yield;
      const k=cover.addInstance(cover.addGeometry(g));
      cover.setMatrixAt(k,I);cover.setColorAt(k,white);
    }
    cover.sortObjects=false;cover.perObjectFrustumCulled=true;
    cover.computeBoundingBox();cover.computeBoundingSphere();
    cover.castShadow=false;cover.receiveShadow=true;cover.userData.ownShading=true;
    reachCulling(cover,2600,tally);
    target.add(cover);
    layout.tileGeometries=tileGeos.length; // the batch above holds their data
    layout.clumps=items.clumps;layout.walls=items.walls;
    layout.farOutcrops=far.map(o=>({x:o.x,z:o.z,base:o.base,top:o.top,L:o.L,D:o.D,v:o.v,j:o.j,matrix:o.matrix.elements.slice()}));layout.stats.far=far.length;
    Object.assign(layout.stats,{clumps:items.clumps.length/4,walls:items.walls.length,tiles:tileGeos.length,
      farTriangles:tileGeos.reduce((a,g)=>a+g.index.count/3,0),groundCalls:GC});
    return cover;
  }
  let steps=prepare();
  let cover=null;
  const work=ms=>{
    if(cover)return;
    const t=performance.now();
    do{
      const r=steps.next();
      if(r.done){
        cover=r.value;
        // The functions below live as long as the page. Nothing else needs the working data they could still reach.
        f=field=blocked=gap=streets=near=far=job=steps=null;
        break;
      }
    }while(performance.now()-t<ms);
    const dt=performance.now()-t;
    farMs+=dt;
    layout.stats.farMs=Math.round(farMs);
    layout.stats.maxSliceMs=Math.max(layout.stats.maxSliceMs??0,dt);
    layout.stats.slices=(layout.stats.slices??0)+1;
  };
  function publish(){
    if(!cover||layout.meshes[1])return;
    // `hidden` (play.js): not drawn until the warm-up has their programs and buffers ready (Tools/quality.js hold).
    if(layout.hidden)for(const m of target.children)m.layers.mask=0;
    if(defer)road.add(...target.children);
    layout.meshes[1]=cover;
    resolve(layout);
  }
  layout.finish=()=>{work(Infinity);publish();return layout;};
  // A slice of `ms` from outside a picture (behind the loading screen). True when this one finished the job.
  layout.step=ms=>{if(!layout.meshes[1]){work(ms);publish();}return !!layout.meshes[1];};
  if(early){
    // play.js attaches the road only once all slice plants are in place
    // and their instance references have been settled. Let the browser
    // service input and paint between slices before loading continues.
    const added=()=>{
      road.removeEventListener('added',added);
      const scheduler=globalThis.scheduler;
      if(scheduler?.postTask&&scheduler.yield){
        scheduler.postTask(async()=>{
          while(!cover){work(7);if(!cover)await scheduler.yield();}
        },{priority:'user-blocking'});
      }else{
        const channel=new MessageChannel();
        channel.port1.onmessage=()=>{
          work(7);
          if(!cover)channel.port2.postMessage(0);
          else{channel.port1.close();channel.port2.close();}
        };
        channel.port2.postMessage(0);
      }
    };
    road.addEventListener('added',added);
  }
  // In the browser: a few ms per main frame, or all of it when frames are
  // slow on software GL, driven from the outcrops' render callback. A slow
  // frame on a real GPU (the owner's Mac at 20 to 30 fps on the title) is
  // the GPU's time, not spare CPU: there it takes a bounded 12 ms slice,
  // never the whole job in one frame (2.5 s on the Mac, 13 December).
  let lastFrame=0,lastWork=0;
  reachCulling(rocks,RELIEF.near+180,tally,(camera,renderer)=>{
    if(layout.meshes[1]||!camera.isPerspectiveCamera||camera.far<1000)return;
    // frame time without this job's own slice
    const now=performance.now(),dt=lastFrame?now-lastFrame-lastWork:16;
    work(dt>40?(softwareGL(renderer)?Infinity:12):4);publish();
    lastWork=performance.now()-now;lastFrame=now;
  });
  if(defer){rocks.frustumCulled=false;}else layout.finish();
  layout.stats.ms=Math.round(performance.now()-t0-(defer?0:farMs));
  layout.stats.syncMs=Math.round(performance.now()-t0);
  layout.stats.sharedMapsMs=Math.round(sharedMs);
  road.userData.relief=layout;
  if(typeof window!=='undefined')window.__relief=layout;
  return layout;
}
