import * as T from 'three';
import {groundAt} from './course-terrain.js';

// The bathing places along the route (Tools/aegean.js builds them once, on
// the finished ground): umbrellas, loungers and towels, people, canteens,
// wooden piers, bathing platforms with ladders and steps, night lights.
// Everything here is modelled in code. What floats is in Tools/boats.js.
//
// One mesh, one material and one draw per place. Its triangles lie in the
// order of SECTIONS, and each hour draws one unbroken run of them:
//
//   closed   umbrellas folded, for dusk, night and rain
//   fixed    furniture, wood, concrete, lamps: always
//   open     umbrellas up
//   few      the people who stay for the evening
//   many     everyone else, full day only
const SECTIONS=['closed','fixed','open','few','many'];
const CROWD=180;
const REACH=620;                 // metres from the camera; beyond, a figure is under two pixels

const lin=hex=>{const c=new T.Color(hex);return [c.r,c.g,c.b];};
const NONE=[0,0,0],BULB=[1,.62,.3];
const WOOD=[0x9a8263,0x8d7657,0xa58d6d,0x86704f].map(lin),PILE=lin(0x5a4c3c),STEEL=lin(0xb9c0c4),
  CONCRETE=lin(0xaaa396),PALE=lin(0xe9e6dd),STRAW=lin(0xb39a68),REED=lin(0x9c8456),DARK=lin(0x2a2d30);
const SKIN=[0xc08a68,0xa87350,0xd0a07c,0x8f6043,0xb98060].map(lin);
const HAIR=[0x1d1714,0x2c211a,0x4a3626,0x8f8a84,0x6e5230].map(lin);
// Swimwear: strong colours only, nothing near a skin tone at a distance.
const CLOTH=[0x17355f,0xb02a22,0x15181d,0x17706b,0x2358a0,0x6d2148,0x1f5a36,0x3a2a6a].map(lin);
const TOWEL=[0xe8e2d2,0x3f78a8,0xc4553c,0xd9a441,0x5a9088,0xf0eee6,0x34506e].map(lin);

// Repeatable chance: the same beach on every load and machine.
function dice(seed){
  let a=Math.imul(seed+1,0x9e3779b1)>>>0;
  const r=()=>{a=a+0x6d2b79f5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
  r.range=(a,b)=>a+(b-a)*r();r.pick=l=>l[Math.floor(r()*l.length)];r.chance=p=>r()<p;
  return r;
}

// --------------------------------------------------------------- geometry
class Soup{
  constructor(){this.p=[];this.n=[];this.c=[];this.g=[];this.i=[];}
  vertex(p,n,c,g=NONE){
    this.p.push(p[0],p[1],p[2]);this.n.push(n[0],n[1],n[2]);this.c.push(c[0],c[1],c[2]);this.g.push(g[0],g[1],g[2]);
    return this.p.length/3-1;
  }
  // Three vertices, wound to face the way their normals point.
  face(a,b,c){
    const p=this.p,n=this.n,v=(k,j)=>p[k*3+j]-p[a*3+j],x=v(b,1)*v(c,2)-v(b,2)*v(c,1),y=v(b,2)*v(c,0)-v(b,0)*v(c,2),z=v(b,0)*v(c,1)-v(b,1)*v(c,0);
    const out=j=>n[a*3+j]+n[b*3+j]+n[c*3+j];
    if(x*out(0)+y*out(1)+z*out(2)<0)this.i.push(a,c,b);else this.i.push(a,b,c);
  }
  // Corners anticlockwise from the side that is seen.
  quad(a,b,c,d,col,glow){
    const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v=[d[0]-a[0],d[1]-a[1],d[2]-a[2]];
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...n)||1;
    n[0]/=l;n[1]/=l;n[2]/=l;
    const k=[a,b,c,d].map(p=>this.vertex(p,n,col,glow));
    this.i.push(k[0],k[1],k[2],k[0],k[2],k[3]);
  }
}
// A local frame: x ahead, z to the right, y up, turned by yaw about o.
// Course plan is Three (x, z); yaw 0 looks along +x.
class Frame{
  constructor(o,yaw=0,size=1){this.o=o;this.c=Math.cos(yaw)*size;this.s=Math.sin(yaw)*size;this.k=size;this.yaw=yaw;}
  at(x,y,z){return [this.o[0]+x*this.c-z*this.s,this.o[1]+y*this.k,this.o[2]+x*this.s+z*this.c];}
  dir(x,y,z){return [(x*this.c-z*this.s)/this.k,y,(x*this.s+z*this.c)/this.k];}
  // Box between two local corners. No underside unless asked.
  box(S,a,b,col,{under=false,glow,top}={}){
    const [x0,y0,z0]=a,[x1,y1,z1]=b,P=(x,y,z)=>this.at(x,y,z);
    S.quad(P(x0,y0,z1),P(x1,y0,z1),P(x1,y1,z1),P(x0,y1,z1),col,glow);
    S.quad(P(x1,y0,z0),P(x0,y0,z0),P(x0,y1,z0),P(x1,y1,z0),col,glow);
    S.quad(P(x1,y0,z1),P(x1,y0,z0),P(x1,y1,z0),P(x1,y1,z1),col,glow);
    S.quad(P(x0,y0,z0),P(x0,y0,z1),P(x0,y1,z1),P(x0,y1,z0),col,glow);
    S.quad(P(x0,y1,z1),P(x1,y1,z1),P(x1,y1,z0),P(x0,y1,z0),top??col,glow);
    if(under)S.quad(P(x0,y0,z0),P(x1,y0,z0),P(x1,y0,z1),P(x0,y0,z1),col,glow);
  }
  // A smooth limb: rings of n points about spine points [x, y, z, rx, rz].
  // Where the spine runs level the rings stand up across it.
  limb(S,rows,n,cols){
    let last=null;
    rows.forEach(([x,y,z,rx,rz],i)=>{
      const a=rows[Math.max(0,i-1)],b=rows[Math.min(rows.length-1,i+1)],level=Math.hypot(b[0]-a[0],b[2]-a[2])>Math.abs(b[1]-a[1]);
      const row=[],col=cols[Math.min(i,cols.length-1)];
      for(let k=0;k<n;k++){
        const t=(k+.5)/n*Math.PI*2,c=Math.cos(t),s=Math.sin(t);
        row.push(level?S.vertex(this.at(x,y+c*rx,z+s*rz),this.dir(0,c,s),col):S.vertex(this.at(x+c*rx,y,z+s*rz),this.dir(c,0,s),col));
      }
      // Two rings in one place only change the colour: no faces between them.
      const q=rows[i-1];
      if(last&&!(q[0]===x&&q[1]===y&&q[2]===z&&q[3]===rx))for(let k=0;k<n;k++){const j=(k+1)%n;S.face(last[k],row[k],row[j]);S.face(last[k],row[j],last[j]);}
      last=row;
    });
  }
}

// ----------------------------------------------------------------- people
// In swimwear, about 130 triangles. pose: stand, walk, sit (on the ground),
// lie (on the back, head toward -x), lounge (on a lounger).
// Everyone wears a suit; pale ones would read as bare skin.
function bather(S,o,yaw,r,pose='stand'){
  const child=pose!=='lounge'&&r.chance(.14),f=new Frame(o,yaw,child?r.range(.62,.74):r.range(.92,1.04));
  const skin=r.pick(SKIN),hair=r.pick(HAIR),suit=r.pick(CLOTH),one=r.chance(.3),two=!one&&r.chance(.45);
  // Children in swim shirts. `cut` ends a garment in a hard line: the ring is drawn twice, once in each colour.
  const chest=one||two||child?suit:skin,belly=one||child?suit:skin,cut=(ring,a,b)=>a===b?[[...ring,a]]:[[...ring,a],[...ring,b]];
  const body=rows=>f.limb(S,rows.map(q=>q.slice(0,5)),6,rows.map(q=>q[5]));
  if(pose==='lie'||pose==='lounge'){
    const y=pose==='lounge'?.42:.14,up=pose==='lounge'?.42:.05;
    for(const s of [-1,1])f.limb(S,[[.92,y+.02,s*.1,.05,.05],[.45,y+(s>0?.02:.16),s*.1,.055,.055],[.24,y+(s>0?.01:.08),s*.095,.075,.075],[.24,y+(s>0?.01:.08),s*.095,.08,.08],[.02,y,s*.09,.09,.09]],4,[skin,skin,skin,suit]);
    body([[.08,y,0,.105,.18,suit],...cut([-.07,y+.01,0,.095,.16],suit,belly),...cut([-.24,y+up*.35,0,.095,.165],belly,chest),...cut([-.4,y+up*.7,0,.1,.18],chest,skin),[-.5,y+up*.95,0,.05,.09,skin]]);
    for(const s of [-1,1])f.limb(S,[[-.44,y+up*.8,s*.2,.045,.045],[-.2,y+up*.2,s*.27,.035,.035],[.04,y,s*.26,.028,.028]],3,[skin]);
    f.limb(S,[[-.5,y+up,0,.05,.05],[-.6,y+up*1.15,0,.09,.075],[-.74,y+up*1.35,0,.05,.05]],5,[skin,skin,hair]);
    return;
  }
  const h=pose==='sit'?.12:.9,stride=pose==='walk'?.19:.03;
  for(const s of [-1,1]){
    if(pose==='sit')f.limb(S,[[0,.14,s*.09,.09,.09],[.18,.28,s*.1,.082,.082],[.18,.28,s*.1,.075,.075],[.38,.42,s*.11,.055,.055],[.62,.05,s*.12,.04,.04]],4,[suit,suit,skin]);
    else{const a=s*stride;f.limb(S,[[0,.92,s*.085,.09,.09],[a*.25,.71,s*.085,.088,.088],[a*.25,.71,s*.085,.075,.075],[a*.55+.02,.5,s*.085,.057,.057],[a,.08,s*.085,.036,.036],[a+.06,.01,s*.085,.1,.04]],4,[suit,suit,skin]);}
  }
  body([[0,h-.07,0,.12,.175,suit],...cut([0,h+.08,0,.1,.15],suit,belly),...cut([.005,h+.25,0,.107,.165],belly,chest),...cut([.01,h+.42,0,.1,.165],chest,skin),[0,h+.51,0,.055,.09,skin],[.01,h+.61,0,.044,.047,skin]]);
  const raised=pose==='stand'&&r.chance(.2);
  for(const s of [-1,1]){
    const lift=raised&&s>0,e=lift?[.12,h+.55,.28]:[-s*stride*.6-.03,h+.2,.235],w=lift?[.2,h+.8,.16]:pose==='sit'?[-.18,h+.02,.27]:[-s*stride*1.1+.05,h-.04,.22];
    f.limb(S,[[0,h+.46,s*.17,.048,.048],[e[0],e[1],s*e[2],.036,.036],[w[0],w[1],s*w[2],.028,.028]],3,[skin]);
  }
  f.limb(S,[[.01,h+.6,0,.05,.05],[.015,h+.69,0,.09,.072],[.01,h+.79,0,.09,.075],[0,h+.87,0,.04,.04]],5,[skin,skin,skin,hair]);
  f.limb(S,[[-.045,h+(two||one?.52:.66),0,.06,.075],[-.028,h+.79,0,.092,.086],[-.01,h+.89,0,.03,.03]],5,[hair]);
}

// -------------------------------------------------------------- furniture
function umbrella(P,o,yaw,colour,straw){
  const f=new Frame(o,yaw),R=straw?1.4:1.3,top=straw?2.75:2.5,rim=2.08,n=8;
  f.limb(P.fixed,[[0,-.25,0,.035,.035],[0,top,0,.03,.03]],4,[straw?PILE:PALE]);
  const cone=(S,col,r,lo,hi,under)=>{
    const tip=f.at(0,hi,0);
    for(let k=0;k<n;k++){
      const a=k/n*Math.PI*2,b=(k+1)/n*Math.PI*2,m=(a+b)/2,p=f.at(Math.cos(a)*r,lo,Math.sin(a)*r),q=f.at(Math.cos(b)*r,lo,Math.sin(b)*r);
      const slope=Math.hypot(r,hi-lo),nrm=f.dir(Math.cos(m)*(hi-lo)/slope,r/slope,Math.sin(m)*(hi-lo)/slope),c=k%2&&!straw?col.map(v=>v*.93):col;
      S.face(S.vertex(p,nrm,c),S.vertex(tip,nrm,c),S.vertex(q,nrm,c));
      if(under){const d=f.dir(0,-1,0),u=c.map(v=>v*.5),t=f.at(0,hi-.05,0);S.face(S.vertex(p,d,u),S.vertex(q,d,u),S.vertex(t,d,u));
        S.quad(q,p,[p[0],p[1]-.16,p[2]],[q[0],q[1]-.16,q[2]],c.map(v=>v*.88));}
    }
  };
  if(straw)cone(P.fixed,STRAW,R,rim,top,true);
  else{cone(P.open,colour,R,rim,top,true);cone(P.closed,colour,.17,1.15,2.52,false);}
}
function lounger(S,o,yaw,colour){
  const f=new Frame(o,yaw);
  for(const x of [-.7,.7])f.box(S,[x-.03,0,-.28],[x+.03,.3,.28],PALE);
  f.box(S,[-.2,.29,-.31],[.98,.36,.31],colour);
  const a=.29,P=(x,y,z)=>f.at(x,y,z);
  S.quad(P(-.2,a+.07,.31),P(-.2,a+.07,-.31),P(-.82,.76,-.31),P(-.82,.76,.31),colour);
  S.quad(P(-.2,a,-.31),P(-.2,a,.31),P(-.82,.7,.31),P(-.82,.7,-.31),colour.map(v=>v*.6));
}
function towel(S,o,yaw,colour,tilt=[0,0],back=-.95){
  const f=new Frame(o,yaw),h=(x,z)=>.03+x*tilt[0]+z*tilt[1],P=(x,z)=>f.at(x,h(x,z),z);
  const w=back<-.5?.45:.29;S.quad(P(back,w),P(.95,w),P(.95,-w),P(back,-w),colour);
  const Q=(x,z)=>{const p=P(x,z);p[1]+=.006;return p;};S.quad(Q(.6,w),Q(.75,w),Q(.75,-w),Q(.6,-w),colour.map(v=>1-(1-v)*.4));
}
// A string of warm bulbs between two points, sagging.
function bulbs(S,a,b,n){
  let last=a;
  for(let k=1;k<=n;k++){
    const t=k/n,p=a.map((v,j)=>v+(b[j]-v)*t);p[1]-=1.6*t*(1-t)*.6;
    const f=new Frame(p,0);if(k<n)f.box(S,[-.05,-.12,-.05],[.05,-.02,.05],PALE,{glow:BULB});
    S.quad(last,p,[p[0],p[1]-.02,p[2]],[last[0],last[1]-.02,last[2]],DARK);last=p;
  }
}
// Post with a small warm lantern.
function lantern(S,o,h=2.6){
  const f=new Frame(o);f.box(S,[-.04,-.3,-.04],[.04,h,.04],PILE);
  f.box(S,[-.1,h-.02,-.1],[.1,h+.2,.1],PALE,{under:true,glow:BULB});f.box(S,[-.14,h+.2,-.14],[.14,h+.24,.14],DARK);
}
// A canteen on a timber floor: hut, counter with a hatch, reed roof over the
// front, stools, crates. Faces +x, the sea. No name, no signs.
function canteen(P,o,yaw,r){
  const f=new Frame(o,yaw),S=P.fixed,wall=r.pick([0x2f6a92,0xe9e2d0,0x3d7a72].map(lin));
  f.box(S,[-3,-.8,-2.9],[3.2,.12,2.9],CONCRETE,{top:WOOD[2]});
  f.box(S,[-2.2,.12,-2.4],[0,2.5,2.4],wall);
  f.box(S,[-.02,1.1,-1.7],[.03,2.15,1.7],DARK,{glow:[.5,.32,.15]});
  f.box(S,[0,.12,-1.9],[.55,1.08,1.9],WOOD[1],{top:WOOD[2]});
  for(const z of [-2.7,0,2.7])f.box(S,[2.75,.1,z-.06],[2.87,2.62,z+.06],PILE);
  f.box(S,[-2.5,2.62,-3],[3.1,2.78,3],REED,{under:true,top:STRAW});
  for(const z of [-1.4,-.5,.4,1.3]){f.box(S,[.95,.12,z-.04],[1.03,.78,z+.04],STEEL);f.box(S,[.82,.78,z-.17],[1.16,.84,z+.17],WOOD[0]);}
  bulbs(S,f.at(2.85,2.6,-2.8),f.at(2.85,2.6,2.8),7);
  f.box(S,[-1.9,.12,2.5],[-1.2,1.9,3.1],PALE,{top:STEEL});
  // The side the road sees: door, a small lit window, crates and gas bottles,
  // lamps under the eaves.
  f.box(S,[-2.25,.12,-1.9],[-2.19,2.05,-1],WOOD[3]);
  f.box(S,[-2.26,1.25,.1],[-2.19,1.95,1.5],PALE);f.box(S,[-2.28,1.31,.16],[-2.25,1.89,1.44],DARK,{glow:[.6,.4,.2]});
  for(const [z,y,c] of [[.2,.12,0x8a3f2c],[.2,.42,0x2f6a92],[.75,.12,0xc79a3a]])f.box(S,[-2.75,y,z-.24],[-2.3,y+.28,z+.24],lin(c));
  for(const z of [1.6,1.95])f.limb(S,[[-2.45,.12,z,.13,.13],[-2.45,.62,z,.13,.13],[-2.45,.74,z,.05,.05]],6,[lin(0x3f78a8)]);
  bulbs(S,f.at(-2.55,2.66,-2.8),f.at(-2.55,2.66,2.8),7);
  bather(P.few,f.at(-.9,.14,.3),yaw,r,'stand');
  bather(P.few,f.at(1.6,.12,-.6),yaw+Math.PI,r,'stand');bather(P.many,f.at(1.7,.12,.8),yaw+2.6,r,'stand');
}
// Planks on piles from o along +x, over the water.
function pier(P,o,yaw,length,width,r,{ladder=true}={}){
  const f=new Frame(o,yaw),S=P.fixed,w=width/2;
  for(let x=0;x<length-.05;x+=.6){
    const c=r.pick(WOOD),k=r.range(.9,1.06);
    S.quad(f.at(x,0,w),f.at(x+.57,0,w),f.at(x+.57,0,-w),f.at(x,0,-w),c.map(v=>v*k));
  }
  for(const s of [-1,1])f.box(S,[0,-.24,s*(w-.12)-.06],[length,-.03,s*(w-.12)+.06],PILE,{under:true});
  for(let x=1.5;x<length+.1;x+=3)for(const s of [-1,1])f.box(S,[x-.1,-3.4,s*w-.1],[x+.1,.35+.25*(Math.round(x)%2),s*w+.1],PILE);
  if(ladder)rungs(S,f.at(length+.05,0,0),yaw,1.5);
  lantern(S,f.at(length-.4,0,w-.2),1.9);
}
// Steel bathing ladder: hoops over the edge at o, down the +x side.
function rungs(S,o,yaw,down){
  const f=new Frame(o,yaw);
  for(const s of [-1,1]){
    f.box(S,[.05,-down,s*.24-.02],[.09,.85,s*.24+.02],STEEL);
    f.box(S,[-.55,.81,s*.24-.02],[.09,.85,s*.24+.02],STEEL);f.box(S,[-.55,0,s*.24-.02],[-.51,.85,s*.24+.02],STEEL);
  }
  for(let y=-down+.15;y<-.05;y+=.3)f.box(S,[.05,y,-.24],[.1,y+.03,.24],STEEL);
}
// A concrete bathing platform on the rocks, its top at o; +x is seaward.
function platform(P,o,yaw,depth,width,r,down=1.6){
  const f=new Frame(o,yaw),S=P.fixed,w=width/2;
  f.box(S,[-depth,-3.2,-w],[0,0,w],CONCRETE,{top:CONCRETE});
  S.quad(f.at(-.35,.012,w),f.at(-.12,.012,w),f.at(-.12,.012,-w),f.at(-.35,.012,-w),lin(0x2f6a92));
  rungs(S,f.at(0,0,-w*.5),yaw,down);
  if(width>7)rungs(S,f.at(0,0,w*.55),yaw,down);
}
// Concrete steps up the slope: treads at points [x, y, z], sea end first,
// each on the ground there and never below the one before.
function steps(S,treads,yaw,run,width){
  let y=-Infinity;
  for(const o of treads){
    y=Math.max(y,o[1]+.1);
    new Frame([o[0],y,o[2]],yaw).box(S,[-run/2-.02,-.9,-width/2],[run/2+.02,0,width/2],CONCRETE,{top:CONCRETE.map(v=>v*1.08)});
  }
}

// ----------------------------------------------------------------- places
// Stations in metres along the route, offsets in metres right of its centre
// line. What each stretch really has comes from open map data (beaches,
// steps, piers) and the road survey (Content/street); layouts are our own.
// They stand where the road has a clear line to them (a wall or a sand crest
// hides much of this shore), so rows sit high on the beach where it falls away.
export const PLACES=[
  // Sand cove under the promenade, seen from the start.
  {name:'cove',from:392,to:480,build(k){
    k.beach(396,474,{rows:3,gap:4.4,colour:0xe9e2d0,towels:7});
    k.lamps(404,470,28,22);k.walkers(398,472,4);
  },water:[{from:396,to:474,swimmers:9,kayaks:2,line:34}]},
  // The broad sand point below the bend.
  {name:'point',from:606,to:648,build(k){
    k.beach(610,642,{rows:4,gap:4.8,straw:true,towels:7});k.walkers(610,642,3);
  },water:[{from:608,to:646,swimmers:7,kayaks:1,line:30}]},
  // Flat rocks right below the rail: bathing platforms, ladders, steps, and a
  // wooden pier with small boats.
  {name:'rocks',from:868,to:1108,build(k){
    k.platform(884,7,4);k.platform(918,9,5,true);k.platform(988,6,4);k.platform(1034,8,3.6,true);k.platform(1080,6,3.4);
    k.pier(950,18,2.2);
    k.towels(903,972,9);k.towels(1000,1070,7);
  },water:[{from:872,to:936,swimmers:7,line:38},{from:964,to:1100,swimmers:10,kayaks:3,line:38,boats:[['rib',947,8,1.5],['kaiki',953.5,13,1.62],['rib',947,15.5,1.6]]}]},
  // Shingle beach by the gravel lay-by, with a canteen on its crest.
  {name:'canteen',from:1120,to:1330,build(k){
    k.canteen(1214,25);k.lamps(1142,1310,21.5,24);
    k.beach(1140,1250,{rows:3,gap:4.2,lead:9,colour:0x2f6f9a,towels:5});
    k.beach(1272,1318,{rows:2,gap:4.6,lead:9,straw:true,towels:3});
    k.walkers(1150,1310,3);k.strollers(1140,1310,23,7);
  },water:[{from:1130,to:1250,swimmers:9,line:40},{from:1270,to:1325,swimmers:5,kayaks:2}]},
  // The town beach beside the harbour.
  {name:'town beach',from:5060,to:5196,build(k){
    k.beach(5076,5190,{rows:3,gap:4.4,colour:0xd9a441,towels:12});
    k.lamps(5080,5190,60,27);k.walkers(5080,5190,7);
  },water:[{from:5080,to:5190,swimmers:12,line:34}]},
];

// What stands on the ground already, in 8 m cells: keep off it.
function occupied(road,course){
  // Only near the places themselves.
  const areas=PLACES.map(q=>{const b=new T.Box2();for(let s=q.from-20;s<=q.to+20;s+=10){const p=course.points[Math.round(s/2)];if(p)b.expandByPoint(new T.Vector2(p[0],p[1]));}return b.expandByScalar(110);});
  const near=(x,z)=>{for(const b of areas)if(x>=b.min.x&&x<=b.max.x&&z>=b.min.y&&z<=b.max.y)return true;return false;};
  const cells=new Map(),key=(x,z)=>Math.floor(x/8)*65536+Math.floor(z/8);
  const add=(x,z,r)=>{if(!near(x,z))return;const k=key(x,z);let c=cells.get(k);if(!c)cells.set(k,c=[]);c.push(x,z,r);};
  for(const it of road.userData.dressing?.items??[])add(it[1],it[2],Math.min(6,it[3]||.5));
  for(const p of road.userData.scenery?.placed??[])add(p.x,p.z,.8);
  road.traverse(o=>{for(const p of o.plants??[])if(!p.hidden&&p.kind!=='grass')add(p.x,p.z,p.cls===1?.9:.7);});
  const free=(x,z,r)=>{
    for(let a=-8;a<=8;a+=8)for(let b=-8;b<=8;b+=8){const c=cells.get(key(x+a,z+b));
      if(c)for(let j=0;j<c.length;j+=3)if((c[j]-x)**2+(c[j+1]-z)**2<(c[j+2]+r)**2)return false;}
    return true;
  };
  return {add,free};
}

function site(road,course,place,taken,seed){
  const P=course.points,N=P.length,height=road.userData.driveGround??groundAt,r=dice(seed);
  const parts=Object.fromEntries(SECTIONS.map(n=>[n,new Soup()]));
  const frame=s=>{const i=Math.max(1,Math.min(N-2,Math.round(s/2))),a=P[i-1],b=P[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);return [P[i],(b[0]-a[0])/l,(b[1]-a[1])/l,i];};
  const at=(s,d)=>{const [p,c,t,i]=frame(s),u=s-i*2;return [p[0]+c*u-t*d,p[1]+t*u+c*d];};
  const yaw=s=>{const [,c,t]=frame(s);return Math.atan2(t,c);};
  const h=(s,d)=>height(...at(s,d));
  // Offset of the water's edge: the first water met going out from the road.
  const edges=new Map(),edge=s=>{
    const k=Math.round(s);if(edges.has(k))return edges.get(k);
    let dry=false,found=null;
    // From near the mapped shore where that is far, in 2 m strides, then back by quarters.
    for(let d=Math.max(7,(course.shore[Math.round(k/2)]??0)-45);d<140;d+=2){
      const y=h(k,d);
      if(y>.3)dry=true;else if(dry&&y<=.05){found=d;while(h(k,found-.25)<=.05)found-=.25;break;}
    }
    edges.set(k,found);return found;
  };
  const point=(s,d,lift=0)=>{const [x,z]=at(s,d);return [x,height(x,z)+lift,z];};
  const slope=(s,d)=>(h(s,d+1)-h(s,d-1))/2;
  const crowd=()=>r.chance(.3)?parts.few:parts.many;
  // Room for something r wide at (s,d): dry, no steeper than `steep`, free.
  const room=(s,d,size,steep=.42)=>{
    const [x,z]=at(s,d),y=height(x,z);
    return y>.3&&Math.abs(slope(s,d))<steep&&Math.abs(height(...at(s+1,d))-height(...at(s-1,d)))<steep*2&&taken.free(x,z,size);
  };
  const claim=(s,d,size)=>{const [x,z]=at(s,d);taken.add(x,z,size);};
  const sun=s=>yaw(s)+Math.PI/2;       // towards the sea
  const kit={
    beach(from,to,{rows=2,gap=4.4,colour=0xe9e2d0,straw=false,towels=0,lead=5.4}={}){
      const canopy=lin(colour),bed=r.pick([PALE,lin(0x3f78a8),lin(0xa58560)]);
      for(let s=from;s<=to;s+=3.9){
        const e=edge(s);if(e==null)continue;
        for(let row=0;row<rows;row++){
          const d=e-lead-row*gap,S=s+(row%2)*.5;
          if(d<9||!room(S,d,1.5))continue;
          const face=sun(S)+r.range(-.08,.08);
          umbrella(parts,point(S,d),r()*6.28,canopy,straw);claim(S,d,1.9);
          for(const k of [-1,1]){
            const o=point(S+k*.95,d+.35,.02),f=face;
            lounger(parts.fixed,o,f,bed);
            const used=r();
            if(used<.6)towel(parts.many,[o[0],o[1]+.35,o[2]],f,r.pick(TOWEL),[0,0],-.18);
            if(used<.36)bather(crowd(),o,f,r,'lounge');
          }
          if(r.chance(.3))bather(crowd(),point(S+r.range(-1.6,1.6),d+1.9),r()*6.28,r,'stand');
        }
      }
      this.towels(from,to,towels);
    },
    // Towels by the water with people on and round them.
    towels(from,to,n){
      for(let k=0,tries=0;k<n&&tries<n*8;tries++){
        const s=r.range(from,to),e=edge(s);if(e==null)continue;
        const d=e-r.range(1.9,3.6);if(!room(s,d,1,.5))continue;
        const y=sun(s)+r.range(-.5,.5),o=point(s,d),g=slope(s,d),S=crowd(),who=r();
        towel(S,o,y,r.pick(TOWEL),[g*Math.cos(y-sun(s)),g*Math.sin(y-sun(s))*-1]);
        bather(S,o,y,r,who<.5?'lie':who<.85?'sit':'stand');claim(s,d,1);k++;
      }
    },
    // Along the wet sand, and knee-deep.
    walkers(from,to,n){
      for(let k=0;k<n;k++){
        const s=r.range(from,to),e=edge(s);if(e==null)continue;
        const wade=r.chance(.45),d=wade?e+r.range(.4,1.6):e-r.range(.6,1.3),o=point(s,d);
        if(wade)o[1]=-r.range(.25,.6);
        bather(crowd(),o,yaw(s)+(r.chance(.5)?0:Math.PI)+r.range(-.3,.3),r,wade?'stand':'walk');
        if(r.chance(.4)){const q=[o[0]+.7,o[1],o[2]+.5];bather(crowd(),q,yaw(s)+r()*6.28,r,'stand');}
      }
    },
    // Along the top of the beach, d metres from the centre line.
    strollers(from,to,d,n){
      for(let k=0,tries=0;k<n&&tries<n*6;tries++){
        const s=r.range(from,to),D=d+r.range(-1.2,1.2);if(!room(s,D,.6))continue;
        const S=crowd(),turn=r.chance(.5)?0:Math.PI,pose=r.chance(.65)?'walk':'stand';
        bather(S,point(s,D),yaw(s)+turn,r,pose);if(r.chance(.5))bather(S,point(s+.2,D+.75),yaw(s)+turn+.1,r,pose);k++;
      }
    },
    platform(s,width,depth,stairs=false){
      const e=edge(s);if(e==null)return;
      const o=point(s,e+.9);o[1]=.95;
      platform(parts,o,sun(s),depth,width,r);claim(s,e-1,width/2);
      if(stairs){
        const treads=[];
        for(let d=e-depth+.6;d>8.6&&h(s,d)<h(s,d-.5)-.02;d-=.5){const o=point(s,d);o[1]=Math.max(o[1],.95);treads.push(o);}
        steps(parts.fixed,treads,sun(s),.5,1.5);
      }
      lantern(parts.fixed,(p=>[p[0],.95,p[2]])(point(s-width/2+.4,e-depth+1.3)),2.3);
      const n=2+Math.floor(r()*3);
      for(let k=0;k<n;k++){
        const u=s+r.range(-width/2+.8,width/2-.8),q=point(u,e+.9-r.range(.7,depth-.8));q[1]=.96;
        const y=sun(s)+r.range(-.7,.7),S=crowd(),who=r();
        if(who<.45){towel(S,q,y,r.pick(TOWEL));bather(S,q,y,r,'lie');}else bather(S,q,y,r,who<.7?'sit':'stand');
      }
    },
    // Low lanterns along the top of the sand.
    lamps(from,to,d,step){for(let s=from;s<=to;s+=step)if(room(s,d,.5)){lantern(parts.fixed,point(s,d),2.3);claim(s,d,.4);}},
    canteen(s,d){const o=point(s,d);canteen(parts,o,sun(s),r);claim(s,d,4.5);},
    pier(s,length,width){
      const e=edge(s);if(e==null)return;
      const o=point(s,e-4.5);o[1]=1;pier(parts,o,sun(s),length+4.5,width,r);claim(s,e-3,2);
      for(const [u,pose] of [[.45,'stand'],[.8,'sit'],[.93,'stand']]){const q=point(s+r.range(-.6,.6),e+length*u);q[1]=1.01;bather(crowd(),q,sun(s)+r.range(-.6,.6),r,pose);}
    },
  };
  place.build(kit);
  return parts;
}

// One indexed geometry about its own centre, and where each section starts.
function weld(parts){
  const count=SECTIONS.reduce((a,n)=>a+parts[n].p.length/3,0),box=new T.Box3(),v=new T.Vector3();
  for(const n of SECTIONS)for(let k=0,p=parts[n].p;k<p.length;k+=3)box.expandByPoint(v.set(p[k],p[k+1],p[k+2]));
  const centre=box.getCenter(new T.Vector3()).round(),pos=new Float32Array(count*3),nrm=new Int8Array(count*4),col=new Uint8Array(count*4),glow=new Uint8Array(count*4),index=[],starts={};
  const o=[centre.x,centre.y,centre.z],byte=x=>Math.max(0,Math.min(255,Math.round(x*255)));let base=0;
  for(const n of SECTIONS){
    const S=parts[n];starts[n]=index.length;for(const k of S.i)index.push(k+base);
    const m=S.p.length/3;
    for(let k=0;k<m;k++)for(let j=0;j<3;j++){
      pos[(base+k)*3+j]=S.p[k*3+j]-o[j];nrm[(base+k)*4+j]=Math.round(S.n[k*3+j]*127);
      col[(base+k)*4+j]=byte(Math.sqrt(S.c[k*3+j]));glow[(base+k)*4+j]=byte(S.g[k*3+j]);
    }
    base+=m;
  }
  starts.end=index.length;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(pos,3));
  g.setAttribute('normal',new T.BufferAttribute(nrm,4,true));
  g.setAttribute('tone',new T.BufferAttribute(col,4,true));
  g.setAttribute('glow',new T.BufferAttribute(glow,4,true));
  g.setIndex(new T.BufferAttribute(count>65535?Uint32Array.from(index):Uint16Array.from(index),1));
  g.computeBoundingSphere();g.computeBoundingBox();
  return {geometry:g,centre,starts};
}

// What an hour shows: [first section, first section left out].
export function shown(light,weather,tier){
  if(weather==='rain'||weather==='storm'||light==='dusk'||light==='night')return ['closed','open'];
  if(tier==='potato')return ['fixed','few'];
  const full=light==='day'&&weather!=='overcast';
  if(tier==='low')return ['fixed',full?'many':'few'];
  return ['fixed',full?'end':'many'];
}

// People are in the water in the full day only.
export const bathing=(light,weather)=>light==='day'&&weather==='clear';

export function seaside(scene,road,course){
  const lamps={value:0};
  const material=new T.MeshStandardMaterial({name:'Seaside',roughness:.86,metalness:0,side:T.DoubleSide,shadowSide:T.BackSide});
  material.onBeforeCompile=s=>{
    s.uniforms.seasideLamps=lamps;
    s.vertexShader='attribute vec4 tone;attribute vec4 glow;varying vec3 vTone;varying vec3 vGlow;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvTone=tone.rgb*tone.rgb;vGlow=glow.rgb;');
    s.fragmentShader='uniform float seasideLamps;varying vec3 vTone;varying vec3 vGlow;\n'+s.fragmentShader
      .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb=vTone;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vGlow*seasideLamps;');
  };
  material.customProgramCacheKey=()=>'seaside';
  const meshes=[],report=[];let taken=null;
  function build(k){
    const place=PLACES[k],mark=performance.now();
    taken??=occupied(road,course);
    const {geometry,centre,starts}=weld(site(road,course,place,taken,k+41)),mesh=new T.Mesh(geometry,material);
    mesh.name='Seaside '+place.name;mesh.position.copy(centre);
    mesh.castShadow=mesh.receiveShadow=true;mesh.userData.ownShading=true;mesh.userData.starts=starts;
    mesh.onBeforeRender=(renderer,scene,camera)=>trim(mesh,camera);
    mesh.onBeforeShadow=(renderer,object,camera)=>trim(mesh,camera);
    mesh.updateMatrixWorld();scene.add(mesh);meshes.push(mesh);
    report.push({name:place.name,ms:performance.now()-mark,triangles:Object.fromEntries(SECTIONS.map((n,j)=>[n,((starts[SECTIONS[j+1]]??starts.end)-starts[n])/3]))});
  }
  // The first place while loading, so that its program compiles with the
  // others; the rest one at a time over the first frames.
  const left=PLACES.map((q,k)=>{const p=course.points[Math.round((q.from+q.to)/4)];return {k,x:p[0],z:p[1]};});
  let wait=0;build(left.shift().k);
  // A place in reach is built at once, the others every fourth frame.
  function more(eye){
    const gap=q=>Math.hypot(q.x-eye.x,q.z-eye.z);
    left.sort((a,b)=>gap(a)-gap(b));
    if(gap(left[0])<REACH||++wait%4===0)build(left.shift().k);
    if(!left.length)taken=null;
  }
  // Each place sets what it draws right before it is drawn, so an hour, a
  // weather or a jump along the route never shows the last frame's beach.
  const where=new T.Vector3(),hour=()=>scene.userData.lightCycle?.state?.preset;
  function trim(mesh,camera){
    const preset=hour(),q=mesh.userData.starts,tier=typeof window!=='undefined'?window.quality?.tier:null;
    const [a,b]=shown(preset?.name??'day',preset?.weather??'clear',tier);
    const away=where.setFromMatrixPosition(camera.matrixWorld).distanceTo(mesh.position)-mesh.geometry.boundingSphere.radius;
    // The day crowd is a few pixels high from CROWD metres: left out beyond.
    const end=away>REACH?q[a]:b==='end'&&away>CROWD?q.many:q[b];
    mesh.geometry.setDrawRange(q[a],end-q[a]);
    lamps.value=preset?.name==='dusk'?1.6:preset?.name==='night'?1.2:preset?.beams?.35:0;
  }
  // Once a frame.
  function update(eye){if(left.length)more(eye);}
  return {meshes,update,trim,report,finish(){while(left.length)build(left.shift().k);}};
}
