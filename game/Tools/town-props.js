import * as T from 'three';
import {PART} from './town-facades.js';
import {lin,scale,WHITE,STEEL,WARM,NONE,add,mul,cross,UP} from './town-kit.js';

// Small models for the town's lots and streets, written straight into a
// town Builder (one merged mesh per cell): parked cars and scooters, taverna
// tables, parasols, menu boards, ice-cream fridges, pots, bins, street
// lamps, utility poles, cables, pergolas, washing lines and string lights.
// Positions are Three world [x, y, z] with y the ground; `x` is a unit
// horizontal axis [cx, 0, cz] along the object's length.

const side=x=>[-x[2],0,x[0]];
const at=(o,x,l,h,w)=>{const z=side(x);return [o[0]+x[0]*l+z[0]*w,o[1]+h,o[2]+x[2]*l+z[2]*w];};
const sub=(r,f)=>[r[0]+(r[2]-r[0])*f[0],r[1]+(r[3]-r[1])*f[1],r[0]+(r[2]-r[0])*f[2],r[1]+(r[3]-r[1])*f[3]];

// Greek street colours: mostly white, silver and grey, some red and blue, dusty.
export const PAINT=[0xe9e9e6,0xe4e4e0,0xd9dadb,0xb7bbbf,0xa9adb1,0x6a6e72,0x3a3d41,0x26282b,
  0x8c2a25,0x2f4d72,0x5d6b55,0xcfc6b0,0x7c1f1c,0xe6e2d6].map(lin);

// Side silhouettes [length along x, height] from the rear bumper, and the
// indices of the edges that are glass (rear window .. windscreen).
const BODY={
  hatch:{len:3.95,w:1.72,wheel:[-1.25,1.27],r:.31,glass:[4,6],pts:[[-1.97,.3],[1.97,.3],[2,.55],[1.94,.78],[1.25,.93],[.5,1.43],[-1.15,1.46],[-1.82,1.22],[-1.98,.88]]},
  saloon:{len:4.6,w:1.78,wheel:[-1.38,1.4],r:.32,glass:[4,6],pts:[[-2.3,.3],[2.3,.3],[2.33,.56],[2.26,.8],[1.35,.95],[.58,1.42],[-.82,1.44],[-1.55,1.0],[-2.27,.96],[-2.33,.62]]},
  suv:{len:4.4,w:1.82,wheel:[-1.35,1.35],r:.36,glass:[4,6],pts:[[-2.2,.38],[2.2,.38],[2.24,.7],[2.15,.96],[1.45,1.09],[.82,1.64],[-1.9,1.67],[-2.16,1.32],[-2.22,.82]]},
  van:{len:4.75,w:1.86,wheel:[-1.5,1.6],r:.33,glass:[4],pts:[[-2.37,.34],[2.37,.34],[2.4,.66],[2.3,.96],[1.72,1.16],[1.2,1.98],[-2.33,2.0],[-2.4,.72]]},
};
export const CAR_KINDS=['hatch','hatch','hatch','saloon','saloon','suv','van'];

// What stands on the ground here and how large it is drawn, for Tools/colliders.js:
// {kind, x, z, y, c, s, h, shapes: [[along, across, half length, half width] or [along, across, radius]]}
// in the thing's own axes ((c, s) in plan).
export const fixed=[];
const solid=(kind,o,x,h,shapes)=>{fixed.push({kind,x:o[0],z:o[2],y:o[1],c:x[0],s:x[2],h,shapes});};
const EAST=[1,0,0];

// A parked car, about 110 triangles. o: ground point under its centre.
export function car(B,o,x,kind,paint){
  const m=BODY[kind],pts=m.pts,W=m.w/2;
  solid('kiosk',o,x,1.45,[[0,0,Math.max(...pts.map(p=>Math.abs(p[0]))),W]]);
  const belt=pts.reduce((a,p)=>Math.max(a,p[1]<1.05?p[1]:a),0);
  const half=h=>h>belt?W-.2*Math.min(1,(h-belt)/.5):W;
  const body=PART.white,glass=PART.glass,col=paint;
  const P=(p,s)=>at(o,x,p[0],p[1],s*half(p[1]));
  // Both sides: triangulated silhouette, glass band drawn over it.
  const tris=T.ShapeUtils.triangulateShape(pts.map(p=>new T.Vector2(p[0],p[1])),[]);
  const uvb=[[body[0],body[1]],[body[2],body[1]],[body[2],body[3]]];
  for(const s of [-1,1])for(const [a,b,c] of tris){
    const A=P(pts[a],s),Bp=P(pts[b],s),Cp=P(pts[c],s);
    if(s>0)B.tri(A,Bp,Cp,uvb,col);else B.tri(A,Cp,Bp,uvb,col);
  }
  // Perimeter: roof, bonnet, bumpers; the glass edges get the glass tile.
  for(let k=0;k<pts.length;k++){
    const p=pts[k],q=pts[(k+1)%pts.length];
    const isGlass=m.glass.includes(k);
    B.quad(P(p,-1),P(q,-1),P(q,1),P(p,1),isGlass?glass:body,isGlass?WHITE:col);
  }
  // Side windows: the part of the silhouette above the belt, inset.
  const top=pts.filter(p=>p[1]>belt+.05);
  if(top.length>=2){
    const xs=top.map(p=>p[0]),x0=Math.min(...xs)+.12,x1=Math.max(...xs)-.12,roof=Math.min(...top.map(p=>p[1]))-.06;
    const h0=belt+.04,h1=Math.max(h0+.2,roof);
    for(const s of [-1,1]){
      const n=s*(half(h0)+.012),n2=s*(half(h1)+.012);
      const a=at(o,x,x0+.25,h0,n),b=at(o,x,x1-.1,h0,n),c=at(o,x,x1-.35,h1,n2),d=at(o,x,x0+.45,h1,n2);
      if(s>0)B.quad(a,b,c,d,glass,WHITE);else B.quad(b,a,d,c,glass,WHITE);
    }
  }
  // Wheels: hexagonal, outer caps only.
  for(const l of m.wheel)for(const s of [-1,1]){
    const c=at(o,x,l,m.r,s*(W-.08)),ax=mul(side(x),s);
    const ring=[];
    for(let k=0;k<6;k++){const t=k/6*Math.PI*2+.26;ring.push(add(add(c,mul(x,Math.cos(t)*m.r)),[0,Math.sin(t)*m.r,0]));}
    const outer=ring.map(p=>add(p,mul(ax,.11))),inner=ring.map(p=>add(p,mul(ax,-.09)));
    const t=PART.tyre,tc=[(t[0]+t[2])/2,(t[1]+t[3])/2];
    // Tread on the upper half only (the rest faces the ground), then the disc.
    const U=k=>[tc[0]+(t[2]-t[0])*.4*Math.cos(k/6*6.28),tc[1]+(t[3]-t[1])*.4*Math.sin(k/6*6.28)];
    for(const k of [5,0,2,3])B.quad(inner[k],inner[(k+1)%6],outer[(k+1)%6],outer[k],[t[0],t[1],t[0]+.001,t[1]+.001],WHITE);
    for(let k=1;k<5;k++){
      const uv=[U(0),U(k),U(k+1)];
      if(s>0)B.tri(outer[0],outer[k],outer[k+1],uv,WHITE);else B.tri(outer[0],outer[k+1],outer[k],uv,WHITE);
    }
  }
  // Lamps and plate on the end faces.
  const rear=pts[0][0],front=pts[1][0];
  for(const s of [-1,1]){
    B.face(at(o,x,rear-.012,.82,s*(W-.22)),mul(x,-1),mul(side(x),-1),.16,.07,PART.tail,WHITE);
    B.face(at(o,x,front+.03,.66,s*(W-.25)),x,side(x),.17,.07,PART.head,WHITE);
  }
  B.face(at(o,x,rear-.014,.55,0),mul(x,-1),mul(side(x),-1),.26,.06,PART.plate,WHITE);
}

// A parked scooter, about 200 triangles: solid wheels, a body with a tail, flat
// floor and leg shield drawn as side outlines, seat, bars and lamps.
const SCOOTER=[   // [half width, colour (0 paint, 1 dark, 2 seat), outline from the rear, counter-clockwise]
  [.15,0,[[-.86,.66],[-.62,.4],[-.2,.27],[.02,.3],[.02,.42],[-.06,.7],[-.8,.78]]],
  [.13,1,[[-.02,.24],[.4,.24],[.4,.31],[-.02,.31]]],
  [.19,0,[[.34,.24],[.44,.27],[.66,.94],[.6,1.0],[.54,.98],[.37,.45]]],
  [.12,2,[[-.76,.77],[-.06,.7],[-.1,.8],[-.36,.82],[-.44,.87],[-.76,.86]]],
  [.075,0,[[.42,.42],[.86,.38],[.8,.5],[.56,.54]]],
];
export function scooter(B,o,x,paint){
  solid('bollard',o,x,1.05,[[0,0,.86,.19]]);
  const z=side(x),body=PART.white,mid=[(body[0]+body[2])/2,(body[1]+body[3])/2],uv=[mid,mid,mid];
  for(const [w,c,pts] of SCOOTER){
    const col=c===0?paint:c===1?[.05,.05,.055]:[.09,.075,.065];
    const tris=T.ShapeUtils.triangulateShape(pts.map(p=>new T.Vector2(p[0],p[1])),[]);
    for(const s of [-1,1])for(const [a,b,d] of tris){
      const P=k=>at(o,x,pts[k][0],pts[k][1],s*w);
      if(s>0)B.tri(P(a),P(b),P(d),uv,col);else B.tri(P(a),P(d),P(b),uv,col);
    }
    for(let k=0;k<pts.length;k++){
      const p=pts[k],q=pts[(k+1)%pts.length];
      B.quad(at(o,x,p[0],p[1],-w),at(o,x,q[0],q[1],-w),at(o,x,q[0],q[1],w),at(o,x,p[0],p[1],w),body,col);
    }
  }
  for(const l of [-.58,.7]){
    const c=at(o,x,l,.23,0),R=.23,ring=[];
    for(let k=0;k<9;k++){const t=k/9*Math.PI*2;ring.push(add(mul(x,Math.cos(t)*R),[0,Math.sin(t)*R,0]));}
    const t=PART.tyre,m=[(t[0]+t[2])/2,(t[1]+t[3])/2],U=k=>[m[0]+(t[2]-t[0])*.46*Math.cos(k/9*6.283),m[1]+(t[3]-t[1])*.46*Math.sin(k/9*6.283)];
    for(let k=0;k<9;k++){
      const j=(k+1)%9,p=add(c,ring[k]),q=add(c,ring[j]);
      B.quad(add(p,mul(z,-.055)),add(q,mul(z,-.055)),add(q,mul(z,.055)),add(p,mul(z,.055)),[t[0],t[1],t[0]+.001,t[1]+.001],WHITE);
      if(k&&k<8)for(const s of [-1,1]){
        const P=[0,k,j].map(i=>add(add(c,ring[i]),mul(z,s*.055))),V=[U(0),U(k),U(j)];
        if(s>0)B.tri(P[0],P[1],P[2],V,WHITE);else B.tri(P[0],P[2],P[1],[V[0],V[2],V[1]],WHITE);
      }
    }
  }
  B.box(at(o,x,.55,1.05,0),x,.05,.06,.12,{side:body},paint,{});
  B.box(at(o,x,.5,1.07,0),x,.02,.02,.32,{side:PART.dark},WHITE,{});
  B.face(at(o,x,.605,1.05,0),x,z,.07,.045,PART.head,WHITE);
  B.face(at(o,x,-.84,.72,0),mul(x,-1),mul(z,-1),.09,.03,PART.tail,WHITE);
}

// A taverna table with a cloth and two to four chairs (about 60 triangles).
export function tableSet(B,o,x,chairs,cloth,wood){
  standing.push([o[0],o[2],chairs>2?.8:.6,'table',o[1]]);
  solid('table',o,x,.95,[[0,0,.39,.39],[chairs>1?0:.42,0,chairs>1?.82:.4,.2],...chairs>2?[[0,chairs>3?0:.42,.2,chairs>3?.82:.4]]:[]]);
  const z=side(x),top=cloth?PART.cloth:PART.wood;
  B.box(at(o,x,0,.74,0),x,.38,.025,.38,{side:top,top},WHITE,{bottom:1});
  if(cloth)for(const [l,w,n,u] of [[.39,0,x,z],[-.39,0,mul(x,-1),z],[0,.39,z,x],[0,-.39,mul(z,-1),x]])
    B.face(at(o,x,l,.6,w),n,u,.38,.13,PART.cloth,WHITE);
  const leg=sub(PART.dark,[0,0,.2,1]);
  for(const d of [x,z])B.quad(add(o,mul(d,-.05)),add(o,mul(d,.05)),add(add(o,mul(d,.05)),[0,.72,0]),add(add(o,mul(d,-.05)),[0,.72,0]),leg,WHITE);
  const spots=[[.62,0,Math.PI],[-.62,0,0],[0,.62,-Math.PI/2],[0,-.62,Math.PI/2]].slice(0,chairs);
  for(const [l,w,a] of spots){
    const c=at(o,x,l,0,w),cx=Math.cos(a),sx=Math.sin(a);
    const f=[x[0]*cx-z[0]*sx,0,x[2]*cx-z[2]*sx],sf=side(f);  // chair faces the table along f
    const P=(u,v,h)=>add(add(add(c,mul(f,u)),mul(sf,v)),[0,h,0]);
    // Seat, front edge, back rest and two leg frames.
    B.quad(P(-.2,-.2,.46),P(-.2,.2,.46),P(.2,.2,.46),P(.2,-.2,.46),wood,WHITE);
    B.quad(P(-.2,-.2,.95),P(-.2,.2,.95),P(-.2,.2,.46),P(-.2,-.2,.46),wood,WHITE);
    for(const v of [-.19,.19])B.quad(P(-.2,v,0),P(.2,v,0),P(.2,v,.45),P(-.2,v,.45),leg,WHITE);
  }
}

// A square parasol on a pole: canvas pyramid and a short valance.
export function parasol(B,o,x,size,canvas){
  const z=side(x),h=2.35,top=add(o,[0,h+.35,0]);
  solid('umbrella',o,x,h,[[0,0,.03,.03]]);
  B.box(add(o,[0,(h+.3)/2,0]),x,.03,(h+.3)/2,.03,{side:PART.white},STEEL,{top:1,bottom:1});
  const c=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>add(add(add(o,[0,h,0]),mul(x,a*size)),mul(z,b*size)));
  const uv=PART.canvas;
  for(let k=0;k<4;k++){
    const a=c[k],b=c[(k+1)%4];
    B.tri(a,b,top,[[uv[0],uv[1]],[uv[2],uv[1]],[(uv[0]+uv[2])/2,uv[3]]],canvas);
    B.quad(add(a,[0,-.22,0]),add(b,[0,-.22,0]),b,a,sub(uv,[0,0,1,.3]),scale(canvas,.9));
  }
}

export function menuBoard(B,o,x){
  solid('chair',o,x,1.05,[[0,0,.3,.28]]);
  const z=side(x);
  for(const s of [-1,1]){
    const f=add(o,mul(z,s*.28)),t=add(o,[0,1.05,0]);
    const a=add(f,mul(x,-.3)),b=add(f,mul(x,.3));
    const c=add(t,mul(x,.3)),d=add(t,mul(x,-.3));
    if(s>0)B.quad(a,b,c,d,PART.menu,WHITE);else B.quad(b,a,d,c,PART.menu,WHITE);
  }
}

export function fridge(B,o,x){
  solid('bollard',o,x,.86,[[0,0,.45,.32]]);
  B.box(add(o,[0,.43,0]),x,.45,.43,.32,{side:PART.white,front:PART.fridge,top:PART.glass},WHITE,{bottom:1});
}

export function pot(B,o,r,h){
  if(h>=.25)solid('bin',o,EAST,h,[[0,0,r]]);
  B.prism(add(o,[0,h/2,0]),UP,r,h,6,PART.pot,WHITE);
  B.polygon([0,1,2,3,4,5].map(k=>[o[0]+Math.cos(k/6*6.283)*r*.95,o[2]+Math.sin(k/6*6.283)*r*.95]),[],o[1]+h-.06,true,PART.lawn,[.42,.36,.28]);
}

export function bin(B,o,x){
  solid('bollard',o,x,1.29,[[0,0,.65,.56]]);
  const z=side(x);
  B.box(add(o,[0,.63,0]),x,.6,.47,.48,{side:PART.bin},WHITE,{bottom:1,top:1});
  // Lid with a lip, two dark wheels and the bar the lorry lifts it by.
  B.box(add(o,[0,1.14,0]),x,.65,.05,.54,{side:PART.white,top:PART.white},[.07,.2,.1],{bottom:1});
  B.box(add(o,[0,1.24,0]),x,.6,.05,.36,{side:PART.white,top:PART.white},[.09,.25,.13],{bottom:1});
  for(const s of [-1,1])B.box(add(add(o,mul(x,s*.45)),[0,.09,0]),x,.07,.09,.4,{side:PART.white},[.05,.05,.05],{top:1,bottom:1});
  B.box(add(add(o,mul(z,.55)),[0,.95,0]),x,.6,.025,.025,{side:PART.white},[.35,.36,.37],{});
}

// Street lamp: tapered pole, arm and a head that glows at dusk.
export function streetLamp(B,o,toward){
  const x=toward,h=6.2;
  solid('lamp',o,x,h,[[0,0,.07,.07]]);
  B.box(add(o,[0,h/2,0]),x,.07,h/2,.07,{side:PART.white},[.42,.43,.44],{top:1,bottom:1});
  B.box(add(add(o,mul(x,.6)),[0,h-.05,0]),x,.65,.035,.035,{side:PART.white},[.42,.43,.44],{});
  const head=add(add(o,mul(x,1.2)),[0,h-.12,0]);
  B.box(head,x,.3,.07,.14,{side:PART.white,top:PART.white,bottom:PART.glowPanel},[.42,.43,.44],{});
  B.face(add(head,[0,-.075,0]),[0,-1,0],x,.26,.11,PART.glowPanel,WHITE,WARM);
  return add(head,[0,-.3,0]);
}

// Wooden utility pole with a crossarm; returns the wire attachment points.
export function utilityPole(B,o,along,h=8.5){
  solid('pole',o,along,h,[[0,0,.11,.11]]);
  const z=side(along);
  B.box(add(o,[0,h/2-.5,0]),along,.11,h/2+.5,.11,{side:PART.wood},[.86,.82,.76],{bottom:1});   // a metre of it in the ground
  B.box(add(o,[0,h-.5,0]),z,.85,.05,.05,{side:PART.wood},[.8,.76,.7],{});
  return [-.7,0,.7].map(s=>add(add(o,mul(z,s)),[0,h-.42,0]));
}

// A sagging cable from a to b: a strip of thin quads facing up and sideways.
export function cable(B,a,b,sag=.5,segs=6,width=.025){
  const pts=[];
  for(let k=0;k<=segs;k++){const t=k/segs;pts.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t-sag*4*t*(1-t),a[2]+(b[2]-a[2])*t]);}
  const d=[b[0]-a[0],0,b[2]-a[2]],l=Math.hypot(d[0],d[2])||1,s=[-d[2]/l*width,0,d[0]/l*width];
  const uv=sub(PART.dark,[.3,.3,.7,.7]);
  for(let k=0;k<segs;k++){
    const p=pts[k],q=pts[k+1];
    B.quad(add(p,[0,-width,0]),add(q,[0,-width,0]),add(q,[0,width,0]),add(p,[0,width,0]),uv,WHITE);
    B.quad(add(p,mul(s,-1)),add(q,mul(s,-1)),add(q,s),add(p,s),uv,WHITE);
  }
}

// Bulbs strung under a canopy edge from a to b, glowing at dusk.
export function stringLights(B,a,b,sag=.25){
  const n=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[2]-a[2])/2));
  const d=[b[0]-a[0],0,b[2]-a[2]],l=Math.hypot(d[0],d[2])||1,u=[d[0]/l,0,d[2]/l];
  const nrm=[-u[2],0,u[0]];
  for(let k=0;k<n;k++){
    const t0=k/n,t1=(k+1)/n;
    const p=[a[0]+(b[0]-a[0])*t0,a[1]+(b[1]-a[1])*t0-sag*4*t0*(1-t0),a[2]+(b[2]-a[2])*t0];
    const q=[a[0]+(b[0]-a[0])*t1,a[1]+(b[1]-a[1])*t1-sag*4*t1*(1-t1),a[2]+(b[2]-a[2])*t1];
    B.quad(add(p,[0,-.42,0]),add(q,[0,-.42,0]),add(q,[0,.08,0]),add(p,[0,.08,0]),PART.bulbs,WHITE,WARM);
    void nrm;
  }
}

// Timber pergola with a vine or cane roof over a rectangle centred at o.
export function pergola(B,o,x,hl,hw,h,roof='vine',col=[.86,.8,.72]){
  const z=side(x);
  for(const a of [-1,1])for(const b of [-1,1])solid('bollard',at(o,x,a*(hl-.1),0,b*(hw-.1)),x,h,[[0,0,.07,.07]]);
  for(const a of [-1,1])for(const b of [-1,1])
    B.box(add(add(add(o,mul(x,a*(hl-.1))),mul(z,b*(hw-.1))),[0,h/2,0]),x,.07,h/2,.07,{side:PART.wood},col,{bottom:1,top:1});
  for(const b of [-1,1])B.box(add(add(o,mul(z,b*(hw-.1))),[0,h+.05,0]),x,hl,.06,.06,{side:PART.wood},col,{});
  const c=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>add(add(add(o,mul(x,a*hl)),mul(z,b*hw)),[0,h+.13,0]));
  B.quad(c[0],c[1],c[2],c[3],roof==='vine'?PART.vine:PART.cane,WHITE);
  if(roof==='vine'){
    // Trailing growth down one post.
    const p=add(add(o,mul(x,-(hl-.1))),mul(z,hw-.02));
    B.quad(add(p,mul(x,-.4)),add(p,mul(x,.5)),add(add(p,mul(x,.5)),[0,h+.1,0]),add(add(p,mul(x,-.4)),[0,h+.1,0]),sub(PART.vine,[0,0,.5,1]),WHITE);
  }
}

// Washing on a line between two T posts (roofs) or on a balcony rail.
export function washing(B,o,x,len=2.4,h=1.7,posts=true){
  const z=side(x);
  if(posts)for(const s of [-1,1]){
    const p=add(o,mul(x,s*len/2));
    B.box(add(p,[0,h/2,0]),x,.025,h/2,.025,{side:PART.white},STEEL,{bottom:1});
    B.box(add(p,[0,h,0]),z,.35,.02,.02,{side:PART.white},STEEL,{});
  }
  for(const s of posts?[-.25,.25]:[0]){
    const a=add(add(o,mul(x,-len/2)),mul(z,s)),b=add(add(o,mul(x,len/2)),mul(z,s));
    B.quad(add(a,[0,h-.95,0]),add(b,[0,h-.95,0]),add(b,[0,h+.05,0]),add(a,[0,h+.05,0]),PART.washing,WHITE);
  }
}

// Low hexagonal shrub pot for steps and shop fronts, with a plant record.
export function potPlant(B,plants,o,i,kind='oleander',s=.45){
  pot(B,o,.3,.55);
  plants.push({kind,v:i,x:o[0],y:o[1]+.5,z:o[2],s,i:i>>0});
}

// Citrus tree: short trunk and three crossed cards of glossy leaves and
// oranges (about 22 triangles).
export function citrus(B,o,s=1,yaw=0){
  const h=2.6*s,r=1.15*s;
  solid('smalltree',o,EAST,h,[[0,0,.07*s]]);
  B.box(add(o,[0,.45*s,0]),[1,0,0],.06*s,.45*s,.06*s,{side:PART.wood},[.7,.62,.52],{top:1,bottom:1});
  for(let k=0;k<3;k++){
    const a=yaw+k*Math.PI/3,d=[Math.cos(a)*r,0,Math.sin(a)*r];
    const c=add(o,[0,h-r,0]);
    B.quad(add(add(c,mul(d,-1)),[0,-r*.95,0]),add(add(c,d),[0,-r*.95,0]),add(add(c,d),[0,r,0]),add(add(c,mul(d,-1)),[0,r,0]),PART.citrus,WHITE);
  }
  B.quad(add(o,[-r,h-r*.55,-r]),add(o,[r,h-r*.55,-r]),add(o,[r,h-r*.55,r]),add(o,[-r,h-r*.55,r]),PART.citrus,[.9,.95,.9]);
}

// Tables and people, [x, z, radius, kind, height of the floor under them] (Tools/colliders.js).
export const standing=[];
// A person, about 140 triangles: tapered limbs and torso with rounded
// shading, clothes in plain summer colours. o: the ground under the hips (for
// 'sit', a chair 46 cm high); x: the way they face. seed picks the look.
const SKIN=[0xc99873,0xb98460,0xd8ab88,0x9a6a4a].map(lin),HAIR=[0x1d1714,0x2c211a,0x4a3626,0x8f8a84,0x14110f].map(lin);
const TOPS=[0xf1efe8,0x2f4a6b,0xb8453a,0xd9c79a,0x5f7f78,0x20242b,0xe3b9a4,0x7f94ad,0xf4f2ec,0xc98a3d].map(lin);
const LEGS=[0x2b3444,0xb9a582,0x20232a,0x54606e,0xe6e0d2,0x7a6b57].map(lin);
export function person(B,o,x,seed,pose='stand'){
  if(pose!=='sit'){standing.push([o[0],o[2],.32,'wall',o[1]]);solid('wall',o,x,1.75,[[0,0,.25]]);}
  const from=B.k,z=side(x),pick=(a,k)=>a[Math.abs(Math.imul(seed+k*31,2654435761)>>>7)%a.length];
  const skin=pick(SKIN,1),hair=pick(HAIR,2),top=pick(TOPS,3),leg=pick(LEGS,4);
  const dress=pick([0,0,0,1],5),shorts=pick([0,1,1],6),size=pick([.94,1,1.03,.97,.9],7);
  const P=([a,h,w])=>add(add(add(o,mul(x,a*size)),mul(z,w*size)),[0,h*size,0]);
  const uv=PART.white,U=(uv[0]+uv[2])/2,V=(uv[1]+uv[3])/2;
  // Rings of n points about the spine points, [along x, up, across, rx, rz].
  const tube=(rows,n,cols)=>{
    let last=null;
    rows.forEach(([a,h,w,rx,rz],i)=>{
      const up=rows[Math.min(i+1,rows.length-1)],lo=rows[Math.max(i-1,0)];
      const lean=Math.abs(up[1]-lo[1])<Math.abs(up[0]-lo[0]);   // a level limb rings about x
      const row=[];
      for(let k=0;k<n;k++){
        const t=(k+.5)/n*Math.PI*2,c=Math.cos(t),s=Math.sin(t);
        const p=P(lean?[a,h+c*rx,w+s*rz]:[a+c*rx,h,w+s*rz]);
        const m=add(mul(z,s),lean?[0,c,0]:mul(x,c));
        row.push(B.vertex(p,m,U,V,cols[Math.min(i,cols.length-1)],NONE));
      }
      if(last)for(let k=0;k<n;k++){const j=(k+1)%n;B.index(last[k],last[j],row[j],last[k],row[j],row[k]);}
      last=row;
    });
  };
  const sit=pose==='sit',hip=sit?.5:.92,stride=pose==='walk'?.2:.03;
  // Legs and shoes.
  for(const s of [-1,1]){
    const w=s*.085,bare=shorts||dress?skin:leg,shoe=LEGS[(seed&1)*4];
    if(sit){
      tube([[-.02,.54,w,.08,.08],[.42,.52,w,.06,.06]],4,[leg]);
      tube([[.42,.55,w,.055,.055],[.42,.09,w,.04,.04],[.5,.02,w,.1,.045]],4,[bare,bare,shoe]);
    }else{
      const a=s*stride;
      tube([[0,.9,w,.08,.08],[a*.55+.02,.5,w,.058,.058],[a,.1,w,.038,.038],[a+.06,.02,w,.11,.045]],4,[dress?top:leg,bare,bare,shoe]);
    }
  }
  // Skirt or shirt, shoulders and neck.
  const h=hip;
  if(dress&&!sit)tube([[0,.5,0,.18,.2],[0,.98,0,.11,.15]],6,[top]);
  tube([[0,h-.06,0,.115,.165],[0,h+.16,0,.1,.145],[.01,h+.4,0,.12,.2],[0,h+.52,0,.06,.1],[.01,h+.62,0,.045,.048]],6,[top,top,top,skin,skin]);
  // Arms: on the table, swinging, or down.
  for(const s of [-1,1]){
    const w=s*.225,e=sit?[.14,h+.2]:[-s*stride*.6-.03,h+.2],hand=sit?[.36,h+.25]:[-s*stride*1.1+.05,h-.05];
    tube([[0,h+.47,s*.15,.04,.05],[-.005,h+.4,s*.205,.05,.045],[e[0],e[1],w,.038,.038],[hand[0],hand[1],w*.95,.028,.028]],4,[top,top,skin,skin]);
  }
  // Head, then hair as a cap that sits over the back.
  tube([[.01,h+.6,0,.05,.05],[.02,h+.69,0,.09,.07],[.01,h+.79,0,.09,.074],[0,h+.86,0,.045,.04]],6,[skin]);
  tube([[-.045,h+(dress?.58:.69),0,.065,.075],[-.026,h+.79,0,.092,.085],[-.01,h+.885,0,.03,.03]],6,[hair]);
  (B.solid??=[]).push([from,B.k]);
}
