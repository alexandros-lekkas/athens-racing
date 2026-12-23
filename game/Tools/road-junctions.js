import * as T from 'three';
import terrain from '../Content/Terrain.json' with {type:'json'};
import {frameAt,location,chunked,box,smooth,lerp,projector,lettering,CHUNK} from './road-kit.js';
import {groundAt} from './course-terrain.js';

// Junction mouths where mapped side roads meet the route. The side roads
// are baked into Content/Terrain.json as palette 10 ("street") triangles,
// clipped 0.5 m outside each kerb. A mouth is a run of street vertices on
// the kerb line with more street further out (the road leaving the route).
// This lane builds the mouth and the first 6 m; the dressing lane owns the
// rest of each side road.

export const RADIUS=4,APRON=6;

export function findMouths(course,frames,{skip=[]}={}){
 const {points,start,finish}=course,v=terrain.vertices,project=projector(points);
 const end=(points.length-1)*2;
 const edge=[],throat=[];
 const seen=new Uint8Array(v.length/5);
 for(const faces of terrain.batches)for(const id of faces){
  if(seen[id])continue;
  seen[id]=1;
  const j=id*5;
  if(v[j+3]!==10)continue;
  const p=project(v[j]/100,v[j+2]/100);
  if(!p)continue;
  const gap=Math.abs(p.u)-frames[p.i].w;
  const item={s:p.s,side:Math.sign(p.u),gap};
  if(gap>-.6&&gap<1.5)edge.push(item);
  else if(gap>=3.5&&gap<16)throat.push(item);
 }
 edge.sort((a,b)=>a.side-b.side||a.s-b.s);
 const groups=[];
 for(const e of edge){
  const g=groups.at(-1);
  if(g&&g.side===e.side&&e.s-g.s1<4)g.s1=e.s;
  else groups.push({side:e.side,s0:e.s,s1:e.s});
 }
 const mouths=[];
 for(const g of groups){
  const width=g.s1-g.s0;
  if(width<2.8||width>32)continue;
  const near=throat.filter(t=>t.side===g.side&&t.s>g.s0-12&&t.s<g.s1+12);
  if(near.length<2)continue;
  const centre=(g.s0+g.s1)/2;
  // Skew: how far the side road's centre drifts along the route per metre out.
  let sx=0,sy=0;
  for(const t of near){sx+=(t.s-centre)*t.gap;sy+=t.gap*t.gap;}
  const skew=Math.max(-.8,Math.min(.8,sx/sy));
  const k0=g.s0-RADIUS,k1=g.s1+RADIUS;
  if(k0<20||k1>end-60)continue;
  if(skip.some(([a,b])=>k1>a&&k0<b))continue;
  if([start,finish].some(S=>k1>S-6&&k0<S+6))continue;
  if(mouths.some(m=>m.side===g.side&&k0<m.k1+2&&k1>m.k0-2))continue;
  mouths.push({side:g.side,s0:g.s0,s1:g.s1,k0,k1,e0:g.s0-RADIUS+.6,e1:g.s1+RADIUS-.6,skew,width});
 }
 return mouths.sort((a,b)=>a.s0-b.s0);
}

// Curvature over ±20 m, 1/m, positive when the route turns right.
function bend(frames,s){
 const a=frameAt(frames,s-20),b=frameAt(frames,s+20);
 const cross=a.rx*b.ry-a.ry*b.rx;
 return -Math.asin(Math.max(-1,Math.min(1,cross)))/40;
}

export function buildMouths(road,course,frames,mouths,{parts,lines,signs,surfaces}){
 const apron=surfaces;
 const chalk=[.65,.63,.55],stone=[.36,.338,.285],red=[.62,.035,.03],white=[.86,.86,.82],grey=[.4,.42,.45];
 const urban=t=>t<1208||t>=3964&&t<5545;
 const log=[];
 for(const m of mouths){
  const {side,s0,s1,skew}=m;
  const fC=frameAt(frames,(s0+s1)/2);
  // A point in mouth coordinates: station along the route and gap beyond the asphalt edge.
  const P=(s,gap,lift=0)=>{
   const f=frameAt(frames,s),p=location(f,side*(f.w+gap),0);
   const g=groundAt(p[0],p[2]);
   const blend=smooth(gap/APRON);
   let y=f.z+lerp(0,(g===-1?f.z:g)-f.z,blend);
   if(g!==-1&&gap>.5)y=Math.max(y,g+.03);
   p[1]=y+lift;
   return p;
  };
  // Boundary: a quarter circle off the kerb line, then straight along the side road.
  const boundary=(s,dir)=>{
   const pts=[];
   for(let j=0;j<=8;j++){
    const a=j/8*Math.PI/2;
    pts.push([s-dir*RADIUS+dir*RADIUS*Math.sin(a),RADIUS*(1-Math.cos(a))]);
   }
   for(const g of [RADIUS+1,APRON])pts.push([s,g]);
   return pts.map(([t,g])=>[t+skew*g,g]);
  };
  // Mirror the parameterisation: left runs k0 → side road, right runs k1 → side road.
  const L=boundary(s0,1),R=boundary(s1,-1);
  const A=apron.at(s0);
  const tone=t=>[.13*t,.127*t,.121*t];
  for(let j=0;j+1<L.length;j++){
   const a=P(...L[j],.004),b=P(...R[j],.004),c=P(...R[j+1],.004),d=P(...L[j+1],.004);
   const t=.97+.05*Math.sin(j*1.7+s0);
   A.flat(a,b,c,d,tone(t));
  }
  // Radius kerbs along both boundaries, on the outside of the mouth.
  const kerbH=urban(s0)?.105:.06;
  for(const [line,out] of [[L,-1],[R,1]]){
   const q=parts.at(s0).quad;
   for(let j=0;j+1<line.length;j++){
    const [sa,ga]=line[j],[sb,gb]=line[j+1];
    const ds=sb-sa,dg=gb-ga,len=Math.hypot(ds,dg)||1;
    // Outward normal in (s, gap) space.
    let ns=-dg/len,ng=ds/len;
    if(ns*out<0){ns=-ns;ng=-ng;}
    const k=.3;
    const a0=P(sa,ga),a1=P(sa+ns*k,ga+ng*k),b0=P(sb,gb),b1=P(sb+ns*k,gb+ng*k);
    const up=(p,h)=>[p[0],p[1]+h,p[2]];
    const shade=j%2?[.30,.283,.24]:stone;
    q(a0,up(a0,kerbH),up(b0,kerbH),b0,shade);
    q(up(a0,kerbH),up(a1,kerbH),up(b1,kerbH),up(b0,kerbH),shade);
    q(up(a1,kerbH),up(a1,-.3),up(b1,-.3),up(b1,kerbH),stone);
   }
  }
  // Give-way or stop line across the exit lane, 0.5 m back from the main
  // road's edge, and a give-way triangle 3 m further back.
  const centre=(s0+s1)/2,exit=side>0?[centre,s1-.3]:[s0+.3,centre];
  const tight=Math.abs(bend(frames,centre))>1/140;
  const lineGap=.55,ln=lines.at(s0);
  const paintQuad=(s,g,ds,dg,col=chalk)=>{
   const a=P(s,g,.012),b=P(s+ds,g,.012),c=P(s+ds,g+dg,.012),d=P(s,g+dg,.012);
   ln.flat(a,b,c,d,col);
  };
  const exitWidth=exit[1]-exit[0];
  if(tight){
   paintQuad(exit[0]+skew*lineGap,lineGap,exitWidth,.5);
  }else{
   for(let x=exit[0];x+.3<exit[1];x+=.75)paintQuad(x+skew*lineGap,lineGap,.5,.5);
  }
  if(!tight&&exitWidth>1.6){
   // Elongated triangle pointing at the main road, outline only.
   const cs=(exit[0]+exit[1])/2,g0=lineGap+2.2,len=2.4,half=Math.min(.55,exitWidth/2-.2);
   const apex=[cs+skew*g0,g0],bl=[cs-half+skew*(g0+len),g0+len],br=[cs+half+skew*(g0+len),g0+len];
   for(const [a,b] of [[apex,bl],[bl,br],[br,apex]]){
    const ds=b[0]-a[0],dg=b[1]-a[1],l=Math.hypot(ds,dg),n=[-dg/l*.07,ds/l*.07];
    const pa=P(a[0]-n[0],a[1]-n[1],.012),pb=P(b[0]-n[0],b[1]-n[1],.012),
          pc=P(b[0]+n[0],b[1]+n[1],.012),pd=P(a[0]+n[0],a[1]+n[1],.012);
    ln.flat(pa,pb,pc,pd,chalk);
   }
  }
  // Give-way (triangle) or stop (octagon) sign on the exit side corner,
  // facing traffic leaving the side road.
  const ss=side>0?s1+RADIUS*.55:s0-RADIUS*.55,sg=RADIUS*.75+1.1;
  const base=P(ss,sg);
  const f=frameAt(frames,ss);
  // Sign plane: normal along +gap (towards the side road), axis along the route.
  const nx=side*f.rx,nz=side*f.ry,ax=f.ry,az=-f.rx;
  const S=(a,h,o=0)=>[base[0]+ax*a+nx*o,base[1]+h,base[2]+az*a+nz*o];
  const sq=signs.at(ss).quad;
  const pq=parts.at(ss).quad;
  // Contact lane: the sign's place and its vertex and index ranges (Tools/colliders.js).
  const sb=signs.at(ss),pb=parts.at(ss),start=[pb.xyz.length/3,pb.indices.length,sb.xyz.length/3,sb.indices.length];
  pq(S(-.035,0,-.04),S(.035,0,-.04),S(.035,2.6,-.04),S(-.035,2.6,-.04),grey);
  pq(S(0,0,-.075),S(0,0,-.005),S(0,2.6,-.005),S(0,2.6,-.075),grey);
  if(tight){
   const ring=r=>Array.from({length:8},(_,k)=>{const a=(k+.5)*Math.PI/4;return [r*Math.cos(a),2.2+r*Math.sin(a)];});
   const o=ring(.4),i=ring(.34);
   for(let k=0;k<8;k++){
    const a=o[k],b=o[(k+1)%8];
    // The sign material is double-sided. Give passing traffic the
    // galvanised back, with the printed face towards exiting drivers.
    sq(S(0,2.2),S(...a),S(...b),S(0,2.2),grey);
    sq(S(0,2.2,.01),S(...a,.01),S(...b,.01),S(0,2.2,.01),red);
   }
   lettering(sq,'STOP',(x,y)=>S(side*x,2.12+y,.022),{height:.16,weight:.026,color:white,spacing:1.28});
   for(let k=0;k<8;k++){
    const a=o[k],b=o[(k+1)%8],c=i[(k+1)%8],d=i[k];
    sq(S(a[0],a[1],.018),S(b[0],b[1],.018),S(c[0],c[1],.018),S(d[0],d[1],.018),white);
   }
  }else{
   const tri=(r,o,col)=>{
    const pts=[0,1,2].map(k=>{const a=-Math.PI/2+k*2*Math.PI/3;return [r*Math.cos(a),2.15+r*Math.sin(a)];});
    sq(S(...pts[0],o),S(...pts[1],o),S(...pts[2],o),S(...pts[2],o),col);
   };
   tri(.52,0,grey);
   tri(.52,.01,red);
   tri(.36,.016,white);
  }
  const post={x:base[0],y:base[2],s:ss,chunk:Math.max(0,Math.floor(ss/2/CHUNK)),
   ranges:[['parts',start[0],pb.xyz.length/3,start[1],pb.indices.length],['signs',start[2],sb.xyz.length/3,start[3],sb.indices.length]]};
  log.push({side,from:m.k0,to:m.k1,mouth:[s0,s1],kind:tight?'stop':'give way',post});
 }
 return log;
}
