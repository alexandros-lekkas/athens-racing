// Rock faces for the contact world, along the line where a bumper meets them.
//
// Ground steeper than about 50 degrees that rises over a metre is hit, gentler
// ground is driven (Tools/coast.js). On every metre of road the first such face
// inland is looked for in the ground the car drives on, and with it the strip
// where that face passes between ankle and bonnet. The wall runs inside that
// strip, as straight as it allows, so nothing is felt where no rock is seen.
import {FACES} from './slice-fit.js';

const FACE={reach:16,steep:1.19,rise:1,clear:1.5};
const LOW=.2,HIGH=1.1;   // of the face, over its foot: the strip a bumper meets
export const HALF=.2;    // half the thickness of the wall behind that line
// Rows {run, x, y, yaw, hl, s}: boxes end to end, one `run` for each face.
export function* cliffSteps(road,course,world){
  const h=world.terrain,out=[],beds=bedFront(road,world);
  const ranges=[...FACES,...(road.userData.dressing?.cutRuns??[]),...(beds.size?[[Math.min(...beds.keys()),Math.max(...beds.keys())]]:[]),...(course.slice?[course.slice]:[])]
    .map(r=>r.slice()).sort((a,b)=>a[0]-b[0]).reduce((l,r)=>{const q=l.at(-1);if(q&&r[0]<=q[1]+2)q[1]=Math.max(q[1],r[1]);else l.push(r);return l;},[]);
  for(const [from,to] of ranges){
    let run=[];
    const flush=()=>{if(run.length>1)boxes(run,h,out);run=[];};
    for(let s=from;s<=to;s++){
      if(s%64===0)yield;
      const f=world.frame(s),at=u=>h(f.x+f.ty*u,f.y-f.tx*u),w=f.w,front=beds.get(s);
      let q=foot(at,w);
      if(front!==undefined&&(!q||front<q.a))q={a:front-.05,b:front+.2,u:0,bed:true};
      if(!q){flush();continue;}
      Object.assign(q,{s,x:f.x,y:f.y,nx:f.ty,ny:-f.tx});
      const a=run.at(-1);
      // On along the same face: the two strips face each other, or there is steep rock between.
      if(a&&!joined(a,q,h))flush();
      run.push(q);
    }
    flush();
  }
  return out;
}
// The hand-made cut is drawn as beds in front of the ground's own face
// (Tools/road-joins.js): how far out their nearest stone is at each metre.
function bedFront(road,world){
  const out=new Map(),pr={s:0,u:0};
  const mesh=road.getObjectByName('Slice limestone beds');
  if(!mesh)return out;
  const p=mesh.geometry.attributes.position.array;let near=null;
  for(let i=0;i<p.length;i+=3){
    const x=p[i],y=p[i+1],z=p[i+2];
    near??=world.nearest(x,z);
    world.project(x,z,near,pr);near=pr.s;
    const s=Math.round(pr.s),up=y-world.frame(pr.s).z;
    if(pr.u>0||up<.3||up>1.3)continue;
    out.set(s,Math.min(out.get(s)??Infinity,-pr.u));
  }
  return out;
}
function foot(at,w){
  let lo=at(w+FACE.clear);
  for(let u=w+FACE.clear;u<w+FACE.reach;u+=.25){
    const next=at(u+.25);
    if(at(u+.5)-lo>FACE.steep*.5){
      let top=at(u+.5),v=u+.5;
      while(top-lo<=FACE.rise){const n=at(v+.25);if(n-top<=FACE.steep*.25)break;top=n;v+=.25;}
      if(top-lo>FACE.rise){
        const cross=y=>{let a=u;while(at(a+.05)<lo+y&&a<v)a+=.05;return a;};
        return {a:cross(LOW),b:cross(HIGH),u:0};
      }
    }
    lo=next;
  }
  return null;
}
const pointOf=(q,u)=>[q.x+q.nx*u,q.y+q.ny*u];
function joined(a,q,h){
  if(q.a<=a.b+.6&&a.a<=q.b+.6)return true;
  // A step: rock all the way between the nearer strip's back and the further one's front?
  const [n,f]=a.a<q.a?[a,q]:[q,a],A=pointOf(n,n.b),B=pointOf(f,f.a),base=h(...pointOf(f,f.a-.3));
  for(let t=.2;t<.95;t+=.2)if(h(A[0]+(B[0]-A[0])*t,A[1]+(B[1]-A[1])*t)<base+.5)return false;
  return true;
}
function climbs(x,y,nx,ny,h){
  const at=d=>h(x+nx*d,y+ny*d);let lo=at(0);
  for(let d=.1;d<=1.5;d+=.1)lo=Math.min(lo,at(-d));
  for(let d=0;d<=.55;d+=.05)if(at(d)-lo>=.1)return true;
  return false;
}
function boxes(run,h,out){
  // The straightest line inside the strips.
  for(const q of run)q.u=(q.a+q.b)/2;
  for(let k=0;k<30;k++){
    const v=run.map((q,i)=>Math.max(q.a,Math.min(q.b,((run[i-1]??q).u+(run[i+1]??q).u)/2)));
    run.forEach((q,i)=>{q.u=v[i];});
  }
  // As few boxes as keep to it within the strips.
  const P=run.map(q=>pointOf(q,q.u)),keep=[0];
  for(let i=0;i<run.length-1;){
    let j=i+1;
    for(let k=i+2;k<run.length&&run[k].s-run[i].s<=6;k++){
      const A=P[i],B=P[k],l=Math.hypot(B[0]-A[0],B[1]-A[1]);
      if(run.slice(i+1,k).every((q,m)=>{const p=P[i+1+m];return Math.abs((p[0]-A[0])*(B[1]-A[1])-(p[1]-A[1])*(B[0]-A[0]))/l<Math.min(.12,(q.b-q.a)/2+.03);}))j=k;
    }
    keep.push(j);i=j;
  }
  const line=keep.map(i=>[...P[i],run[i].s,run[i].nx,run[i].ny,run[i].bed]);
  // An end turns into the hill as far as there is rock over it.
  const turn=(e,d)=>{
    const c=Math.SQRT1_2,dx=(e[3]-d*e[4])*c,dy=(e[4]+d*e[3])*c,base=h(e[0],e[1]);let l=0;
    while(l<2&&h(e[0]+dx*(l+.25),e[1]+dy*(l+.25))>base+.3)l+=.25;
    return l>=.5?[e[0]+dx*l,e[1]+dy*l,e[2],e[3],e[4]]:null;
  };
  const a=turn(line[0],-1),b=turn(line.at(-1),1);
  if(a)line.unshift(a);if(b)line.push(b);
  let id=(out.at(-1)?.run??-1)+1;
  for(let i=1;i<line.length;i++){
    const [x0,y0,s,nx,ny,bed0]=line[i-1],[x1,y1,,,,bed]=line[i],l=Math.hypot(x1-x0,y1-y0);if(l<.05)continue;
    // The wall stands behind the line, in the rock.
    const ox=-(y1-y0)/l,oy=(x1-x0)/l,k=ox*nx+oy*ny>=0?HALF:-HALF;
    // Two faces joined across a hollow: no wall where the ground does not climb behind it.
    if(!bed0&&!bed&&!climbs((x0+x1)/2,(y0+y1)/2,ox*Math.sign(k),oy*Math.sign(k),h)){id++;continue;}
    out.push({run:id,x:(x0+x1)/2+ox*k,y:(y0+y1)/2+oy*k,yaw:Math.atan2(y1-y0,x1-x0),hl:l/2,s});
  }
}
