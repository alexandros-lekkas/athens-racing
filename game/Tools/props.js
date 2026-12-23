// Props that stand close to the road: parked cars and a scooter, small boats,
// beach umbrellas and sunbeds, benches, bins, bollards, bus shelters, kiosks
// (periptera), wooden utility poles and rock-fall netting anchors.
//
// Everything is built in code at start-up, no model or image files. Each
// model has a near version (smooth-shaded, up to 2600 triangles) and a far
// version (up to 300 triangles). All placed props share two BatchedMeshes
// (near and far, one draw call each with WEBGL_multi_draw) and one material.
// Route chunks switch between the two by their distance from the camera.
//
// Model space: metres, x forward (the car's nose, the boat's bow), y up from
// the ground, z to the right. A placed item {model, x, y, z, yaw} maps local
// (u, v, k) to world (x + cos(yaw)u - sin(yaw)k, y + v, z + sin(yaw)u + cos(yaw)k),
// the same frame as Tools/course-dressing.js.
//
// Per-vertex attribute `prop` = (paint, dirt, roughness). Paint 1 takes the
// instance colour (car body, canopy fabric, hull topsides, pole timber);
// paint 0 keeps the vertex colour (glass, tyres, lamps, plates). Dirt is a
// dust weight that each instance scales by its own amount.
import {groupedShader,groupedDepth,groupDraws} from './batch-groups.js';
import * as T from 'three';

// ------------------------------------------------------------ colours
const lin=hex=>{const c=new T.Color().setHex(hex);return [c.r,c.g,c.b];};
const WHITE=[1,1,1];
// [paint, dirt, roughness]
const M={
  paint:[1,.16,.28], paintMatte:[1,.45,.62], glass:[0,.045,.095], trim:[0,.4,.55], under:[0,.6,.95],
  tyre:[0,.65,.9], rim:[0,.5,.4], lamp:[0,.15,.12], plate:[0,.25,.45],
  fabric:[1,.15,.85], wood:[1,.35,.8], metal:[0,.3,.5], galv:[0,.35,.45], plastic:[0,.3,.6],
  stone:[0,.4,.9], dull:[0,.35,.8], porcelain:[0,.1,.25], straw:[1,.1,.95],
};
const C={
  body:WHITE, glass:lin(0x1a2026), trim:lin(0x1b1c1e), under:lin(0x121212), tyre:lin(0x1c1c1d),
  rim:lin(0xa9abad), rimDark:lin(0x3a3c3e), head:lin(0xd8dbd6), tail:lin(0x74101a), smoke:lin(0x4a535b), amber:lin(0xc77a1a),
  plate:lin(0xeeeeea), euro:lin(0x1f3f99), grille:lin(0x141516), steel:lin(0x8f9496), galv:lin(0x9ea4a3),
  darkSteel:lin(0x3c4245), wood:lin(0x7a5b3f), timber:WHITE, cream:lin(0xe8e2d2), green:lin(0x2f5a44),
  porcelain:lin(0xd6d4cc), insGlass:lin(0x5c8a7a), concrete:lin(0xb9b4aa), sand:lin(0xc9b48c),
  seat:lin(0x2a2624), blue:lin(0x2d5f8c), red:lin(0xa8322a), yellow:lin(0xd9a628), sign:lin(0xf0eee6),
};
// Greek street colours: mostly white, silver and grey, then black, blue, red.
export const CAR_PAINT=[
  [0xeef1f3,22],[0xb2bac1,18],[0x7f8894,12],[0x474d56,12],[0x14161b,14],
  [0x1b3a6b,7],[0x3a6fa8,5],[0xa81f1f,7],[0xb9ac90,1],[0x35584a,2],
];
const PAINT_TOTAL=CAR_PAINT.reduce((a,[,w])=>a+w,0);
export function carPaint(t){
  let k=t*PAINT_TOTAL;
  for(const [hex,w] of CAR_PAINT){if(k<w)return hex;k-=w;}
  return CAR_PAINT[0][0];
}

// ------------------------------------------------------------ math
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const len=a=>Math.hypot(a[0],a[1],a[2]);
const norm=a=>{const l=len(a);return l>1e-12?[a[0]/l,a[1]/l,a[2]/l]:[0,1,0];};
const lerp=(a,b,t)=>a+(b-a)*t;
const lerp3=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
// Piecewise-linear profile [[x,y],...] sampled at x.
function profile(pts,x){
  if(x<=pts[0][0])return pts[0][1];
  for(let i=1;i<pts.length;i++)if(x<=pts[i][0]){
    const [x0,y0]=pts[i-1],[x1,y1]=pts[i];
    return lerp(y0,y1,(x-x0)/(x1-x0||1));
  }
  return pts[pts.length-1][1];
}

// ------------------------------------------------------------ mesh kit
// A triangle soup with explicit normals, colours and the prop attribute.
// Smooth surfaces come from grids whose normals are averaged over the grid;
// separate parts meet at hard edges.
export class Kit{
  constructor(){this.p=[];this.n=[];this.c=[];this.m=[];this.stack=[];}
  get triangles(){return this.p.length/9;}
  // Transform subsequent parts: fn(point)->point, normals by the linear part.
  push(m){this.stack.push(m);}
  pop(){this.stack.pop();}
  _xf(p,isN){
    let q=p;
    for(let s=this.stack.length-1;s>=0;s--){
      const e=this.stack[s].elements;
      const x=e[0]*q[0]+e[4]*q[1]+e[8]*q[2],y=e[1]*q[0]+e[5]*q[1]+e[9]*q[2],z=e[2]*q[0]+e[6]*q[1]+e[10]*q[2];
      q=isN?[x,y,z]:[x+e[12],y+e[13],z+e[14]];
    }
    return isN?norm(q):q;
  }
  vert(p,n,col,mat){
    const P=this.stack.length?this._xf(p,false):p,N=this.stack.length?this._xf(n,true):n;
    this.p.push(P[0],P[1],P[2]);this.n.push(N[0],N[1],N[2]);this.c.push(col[0],col[1],col[2]);
    // dust collects low on the object
    const dirt=clamp(mat[1]*(.55+1.1*Math.max(0,1-P[1]/.75)),0,1);
    this.m.push(mat[0],dirt,mat[2]);
  }
  tri(a,b,c,col,mat,na,nb,nc){
    const f=cross(sub(b,a),sub(c,a)),l=len(f);
    if(l<1e-7)return;
    const fn=[f[0]/l,f[1]/l,f[2]/l];
    // A smooth normal must not point away from its face, or it shades black.
    const ok=n=>n&&dot(n,fn)>.05?n:fn;
    this.vert(a,ok(na),col,mat);this.vert(b,ok(nb),col,mat);this.vert(c,ok(nc),col,mat);
  }
  quad(a,b,c,d,col,mat){this.tri(a,b,c,col,mat);this.tri(a,c,d,col,mat);}
  // Grid of points P[i][j]. colour(i,j) gives [col,mat] for the quad from
  // (i,j) to (i+1,j+1), or null to leave it out. wrap closes j. orient 'out'
  // makes faces point away from `centre` on average, 'in' toward it.
  grid(P,colour,{wrap=false,orient='out',centre,smooth:sm=true}={}){
    const I=P.length,J=P[0].length,JJ=wrap?J:J-1;
    const N=P.map(r=>r.map(()=>[0,0,0]));
    let ctr=centre;
    if(!ctr){ctr=[0,0,0];let k=0;for(const r of P)for(const p of r){ctr=add(ctr,p);k++;}ctr=mul(ctr,1/k);}
    let facing=0;
    for(let i=0;i<I-1;i++)for(let j=0;j<JJ;j++){
      const j1=(j+1)%J,a=P[i][j],b=P[i+1][j],c=P[i+1][j1],d=P[i][j1];
      const f=add(cross(sub(b,a),sub(c,a)),cross(sub(c,a),sub(d,a)));
      for(const [ii,jj] of [[i,j],[i+1,j],[i+1,j1],[i,j1]])N[ii][jj]=add(N[ii][jj],f);
      const m=mul(add(add(a,b),add(c,d)),.25);
      facing+=dot(f,sub(m,ctr));
    }
    const flip=orient==='out'?facing<0:orient==='in'?facing>0:false;
    const nn=(i,j)=>{const n=norm(N[i][j]);return flip?mul(n,-1):n;};
    for(let i=0;i<I-1;i++)for(let j=0;j<JJ;j++){
      const cm=colour(i,j);if(!cm)continue;
      const [col,mat]=cm,j1=(j+1)%J;
      const a=P[i][j],b=P[i+1][j],c=P[i+1][j1],d=P[i][j1];
      const na=sm?nn(i,j):null,nb=sm?nn(i+1,j):null,nc=sm?nn(i+1,j1):null,nd=sm?nn(i,j1):null;
      if(flip){this.tri(a,c,b,col,mat,na,nc,nb);this.tri(a,d,c,col,mat,na,nd,nc);}
      else{this.tri(a,b,c,col,mat,na,nb,nc);this.tri(a,c,d,col,mat,na,nc,nd);}
    }
    return N;
  }
  // Axis-aligned box from min corner to max corner (flat faces, all six).
  box(min,max,col,mat,{bottom=true,top=true}={}){
    const [x0,y0,z0]=min,[x1,y1,z1]=max;
    const v=(a,b,c)=>[a?x1:x0,b?y1:y0,c?z1:z0];
    this.quad(v(0,0,1),v(1,0,1),v(1,1,1),v(0,1,1),col,mat); // +z
    this.quad(v(1,0,0),v(0,0,0),v(0,1,0),v(1,1,0),col,mat); // -z
    this.quad(v(1,0,1),v(1,0,0),v(1,1,0),v(1,1,1),col,mat); // +x
    this.quad(v(0,0,0),v(0,0,1),v(0,1,1),v(0,1,0),col,mat); // -x
    if(top)this.quad(v(0,1,1),v(1,1,1),v(1,1,0),v(0,1,0),col,mat);
    if(bottom)this.quad(v(0,0,0),v(1,0,0),v(1,0,1),v(0,0,1),col,mat);
  }
  // Box centred at c with size s, rotated by Euler angles (radians).
  obox(c,s,rot,col,mat,opt){
    const m=new T.Matrix4().compose(new T.Vector3(...c),new T.Quaternion().setFromEuler(new T.Euler(...rot)),new T.Vector3(1,1,1));
    this.push(m);this.box(mul(s,-.5),mul(s,.5),col,mat,opt);this.pop();
  }
  // Prism (cylinder) from a to b, radii r0 at a and r1 at b, n sides.
  // Smooth sides, flat caps. phase rotates the polygon.
  cyl(a,b,r0,r1,n,col,mat,{cap0=true,cap1=true,smooth:sm=true,phase=0,capCol}={}){
    const ax=norm(sub(b,a));
    const ref=Math.abs(ax[1])<.9?[0,1,0]:[1,0,0];
    const u=norm(cross(ax,ref)),w=cross(ax,u);
    const ring=(c,r)=>Array.from({length:n},(_,j)=>{const t=phase+j/n*Math.PI*2;return add(c,add(mul(u,Math.cos(t)*r),mul(w,Math.sin(t)*r)));});
    const A=ring(a,r0),B=ring(b,r1);
    // side normals, tilted for the taper
    const slope=(r0-r1)/(len(sub(b,a))||1);
    const sn=j=>{const t=phase+j/n*Math.PI*2;return norm(add(add(mul(u,Math.cos(t)),mul(w,Math.sin(t))),mul(ax,slope)));};
    for(let j=0;j<n;j++){
      const k=(j+1)%n;
      if(sm){this.tri(A[j],A[k],B[k],col,mat,sn(j),sn(k),sn(k));this.tri(A[j],B[k],B[j],col,mat,sn(j),sn(k),sn(j));}
      else this.quad(A[j],A[k],B[k],B[j],col,mat);
    }
    const cc=capCol??col;
    if(cap1&&r1>0)for(let j=1;j<n-1;j++)this.tri(B[0],B[j],B[j+1],cc,mat);
    if(cap0&&r0>0)for(let j=1;j<n-1;j++)this.tri(A[0],A[j+1],A[j],cc,mat);
    // make sure the side winding faces out; fix by test on first quad
    return {A,B};
  }
  // Flat polygon (convex, ordered counter-clockwise seen from the front).
  poly(pts,col,mat){for(let j=1;j<pts.length-1;j++)this.tri(pts[0],pts[j],pts[j+1],col,mat);}
  // Both faces of a polygon.
  poly2(pts,col,mat,back){this.poly(pts,col,mat);this.poly([...pts].reverse(),back??col,mat);}
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    g.setAttribute('prop',new T.Float32BufferAttribute(this.m,3));
    const atlas=new Float32Array(this.p.length/3*2);
    for(const [i,u,v] of this.tex??[]){atlas[2*i]=u;atlas[2*i+1]=v;}
    g.setAttribute('fleetUV',new T.BufferAttribute(atlas,2));
    g.computeBoundingBox();g.computeBoundingSphere();
    return g;
  }
}
// Cylinder side winding check: cyl() above winds A[j],A[k],B[k]; with
// u x w = ax the sides face outward when the ring runs counter-clockwise
// about ax, which it does. Caps: B fan faces +ax, A fan faces -ax.

// ------------------------------------------------------------ vehicles
// Full loop from a half ring: right side (z>0) then mirrored left side.
function loop(half){
  const n=half.length,out=[...half];
  for(let j=n-2;j>=1;j--){const p=half[j];out.push([p[0],p[1],-p[2]]);}
  return out;
}
// Anonymous designs in metres. Axles are measured from the tail. Cabin
// stations are the rear sill, roof start/end, and windscreen foot.
const VEHICLES={
  supermini:{L:3.86,hw:.85,height:1.575,rw:.298,wheels:[.59,3.12],belt:.955,cab:[.08,.32,2.09,2.87],post:1.49,city:true},
  hatch:{L:4.26,hw:.89,height:1.46,rw:.31,wheels:[.72,3.36],belt:.96,cab:[.13,.53,2.24,3.05],post:1.73},
  saloon:{L:4.66,hw:.9,height:1.423,rw:.323,wheels:[.89,3.71],belt:.906,cab:[.68,1.5,2.48,3.47],post:2.05,sport:true},
  suv:{L:4.38,hw:.92,height:1.67,rw:.35,wheels:[.78,3.36],belt:1.06,cab:[.09,.39,2.44,3.12],post:1.75,rails:true},
  van:{L:4.9,hw:.95,height:2.15,rw:.33,wheels:[.86,3.95],belt:1.07,cab:[.015,.09,3.5,4.24],post:2.94,cargo:true},
  panel:{L:4.4,hw:.91,height:1.82,rw:.31,wheels:[.72,3.47],belt:1,cab:[.025,.14,2.92,3.59],post:2.37,cargo:true},
  pickup:{L:5.1,hw:.96,height:1.79,rw:.365,wheels:[1.08,4.22],belt:1.13,cab:[1.8,1.94,3.28,3.96],post:2.72,bed:true},
  bus:{L:10.6,hw:1.23,height:3.08,rw:.48,wheels:[2.64,8.17],belt:1.23,cab:[.02,.1,10.36,10.57],post:9.5,bus:true},
};
VEHICLES.taxi={...VEHICLES.saloon,taxi:true};

// One procedural atlas. Two alloy designs, reflector clusters, intake,
// destination, glass with dim seat silhouettes and 16 fictional plates.
// Pixel coordinates start at the canvas top left.
export function vehicleAtlas(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1024;
  const c=canvas.getContext('2d');
  function fill(color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h);}
  function disc(color,x,y,r){
    c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
  }
  for(let i=0;i<2;i++){
    c.save();c.translate(128+256*i,128);
    disc('#17191b',0,0,128);disc('#aeb5bc',0,0,118);disc('#262932',0,0,108);disc('#60636a',0,0,84);
    for(let j=0;j<(i?8:5);j++){
      c.rotate(2*Math.PI/(i?8:5));
      fill('#333840',-16,-114,32,104);fill('#c1c6cb',-13,-115,22,105);fill('#eef0ef',-13,-115,5,92);
      disc('#b8bcc0',0,0,34);disc('#25262a',0,-25,5);
    }
    disc('#61676d',0,0,16);c.restore();
  }
  for(let i=0;i<2;i++){
    const x=512+256*i;
    fill(i?'#510609':'#242934',x,0,256,128);
    // One moulded lens per lamp. Rear: a smoked red cover over two light
    // bars, a clear reversing strip and an amber end. Front: a dark housing
    // with a projector, a small high beam and a white running-light strip.
    const lens=c.createLinearGradient(0,0,0,128);
    if(i){lens.addColorStop(0,'#8d1019');lens.addColorStop(.45,'#5e080f');lens.addColorStop(1,'#35050a');}
    else{lens.addColorStop(0,'#59636c');lens.addColorStop(.4,'#2b3138');lens.addColorStop(1,'#14181d');}
    fill(lens,x+5,6,246,116);
    if(i){
      fill('#c9222a',x+16,26,196,15);fill('#e2574f',x+16,30,196,4);
      fill('#a3141d',x+16,54,196,11);
      fill('#b9b4ae',x+16,82,112,17);fill('#8f8b86',x+16,90,112,3);
      fill('#b5641c',x+136,82,76,17);
      fill('#6f0a12',x+222,16,22,96);
    }else{
      disc('#0d1013',x+150,66,40);disc('#8d99a4',x+150,66,34);disc('#39434d',x+150,66,27);
      disc('#c9d4dc',x+141,57,9);
      disc('#12161a',x+70,70,30);disc('#7c8790',x+70,70,24);disc('#cfd8de',x+64,63,7);
      fill('#eef3f6',x+14,16,226,9);fill('#c47a2c',x+206,40,30,58);
    }
  }
  fill('#11151a',512,128,256,128);
  for(let y=140;y<252;y+=19)fill('#444952',512,y,256,4);
  function sign(x,y,bg,ink,str){
    fill(bg,x,y,256,64);c.fillStyle=ink;c.font='bold 45px sans-serif';c.textAlign='center';c.fillText(str,x+128,y+49,235);
  }
  sign(768,128,'#1c201f','#e3ad52','122  ΑΘΗΝΑ');
  sign(768,192,'#f3d171','#202326','TAXI');
  for(let i=0;i<16;i++){
    const x=i%4*256,y=256+64*Math.floor(i/4);
    sign(x,y,'#e1e4e6','#171819','  '+['ΙΚΑ','ΥΝΡ','ΖΧΕ','ΙΟΜ'][i%4]+'-'+(1037+541*i));
    fill('#194397',x,y,25,64);c.font='bold 13px sans-serif';c.fillStyle='white';c.fillText('GR',x+12,y+52);
  }
  const g=c.createLinearGradient(0,512,0,768);
  g.addColorStop(0,'#0e1318');g.addColorStop(.5,'#1b232b');g.addColorStop(1,'#0c1014');
  fill(g,0,512,512,256);
  for(const x of [115,397]){
    fill('#10151a',x-24,142+512,48,70);
    c.fillStyle='#0f1419';c.beginPath();c.roundRect(x-48,602,96,68,16);c.fill();
    c.beginPath();c.roundRect(x-84,691,168,100,26);c.fill();
  }
  // Rubber seals, dashboard and a little reflected sky on the glass.
  fill('#0f151d',0,512,512,12);fill('#161c25',0,749,512,19);
  fill('#10171e',0,512,10,256);fill('#10171e',502,512,10,256);
  const gleam=c.createLinearGradient(0,512,130,740);
  gleam.addColorStop(0,'rgba(169,203,231,.2)');gleam.addColorStop(.63,'rgba(180,197,208,0)');
  fill(gleam,10,524,492,225);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.flipY=false;
  return map;
}

// Triangles with optional atlas coordinates. Order corners bottom left,
// bottom right, top right, top left as seen from outside.
function panel(k,points,tile,mat=M.trim,col=WHITE){
  const [x,y,w,h]=tile,uv=[[0,1],[1,1],[1,0],[0,0]];
  for(const ids of [[0,1,2],[0,2,3]]){
    const j=k.p.length/3;
    k.tri(...ids.map(i=>points[i]),col,mat);
    if(k.p.length/3===j)continue;
    k.tex??=[];
    for(const i of ids){
      const [u,v]=uv[i];
      k.tex.push([j+ids.indexOf(i),(x+3+u*(w-6))/1024,(y+3+v*(h-6))/1024]);
    }
  }
}

function wheel(k,x,z,r,side,far,style=0){
  const n=far?6:14,outer=z*side,inner=(z-(r>.4?.29:.203))*side;
  const ring=(radius,d)=>Array.from({length:n},(_,i)=>{
    const a=side*2*Math.PI*i/n-Math.PI/2;
    return [x+radius*Math.cos(a),r+radius*Math.sin(a),d];
  });
  const a=ring(r,outer),b=ring(r,inner);
  if(far){
    k.grid([b,a],()=>[C.tyre,M.tyre],{wrap:true,centre:[x,r,0]});
    k.poly([...b].reverse(),C.tyre,M.tyre);k.poly(a,C.tyre,M.tyre);
    return;
  }
  // Shoulder, sidewall, machined lip and recessed spoke face.
  const steel=style===2,R=r*(steel?.595:.699);
  const bead=ring(R,outer-side*.009),rim=ring(R*.92,outer-side*.03);
  k.grid([b,ring(r,outer-side*.041),ring(r*.928,outer),bead],()=>[C.tyre,M.tyre],{wrap:true,centre:[x,r,0]});
  k.poly([...b].reverse(),C.tyre,M.tyre);
  k.grid([bead,rim],()=>[steel?C.steel:C.rim,M.rim],{wrap:true,centre:[x,r,0]});
  k.tex??=[];
  for(let i=1;i<n-1;i++){
    const pts=[rim[0],rim[i],rim[i+1]],start=k.p.length/3;
    k.tri(...pts,steel?C.steel:WHITE,M.rim);
    pts.forEach(([u,v],j)=>k.tex.push([start+j,(128+256*(style%2)+side*124*(u-x)/(.92*R))/1024,(128-124*(v-r)/(.92*R))/1024]));
  }
}

function buildVehicle(v,far){
  const {L,hw:w,height:H,rw:r,belt:B,wheels,cab:[a,b,c,d],post,cargo,bus,bed,rails,taxi}=v;
  const k=new Kit(),P=[WHITE,M.paint],K=[C.trim,M.trim],G=[C.glass,M.glass],U=[C.under,M.under];
  const {city,sport}=v;
  const sides=[-1,1],high=rails||bed||bus,lower=high?.245:sport?.134:.152,arch=r+(high?.061:.043);
  k.push(new T.Matrix4().makeTranslation(-L/2,0,0));
  const belt=x=>B+(bus?0:.062-.104*x/L-(city?.17:sport?.111:.127)*smooth(d,L,x));
  const width=x=>w-(bus?.04:city?.195:cargo?.102:.149)*(1-smooth(0,bus?.15:.46,Math.min(x,L-x)));
  // Rolled sides, lower sill, inset dark wheel wells and rounded corners.
  const stations=[0,L,a,d];
  if(!far){
    stations.push(.115,L-.115,post,lerp(d,L,.54));
    if(!bus)stations.push(wheels[0]+arch+.041,wheels[1]-arch-.041);
    for(const x of wheels)for(let i=0;i<=8;i++)stations.push(x+arch*Math.cos(i*Math.PI/8));
  }else if(!bus)stations.push(L-.43);
  const xs=[...new Set(stations)].sort((u,v)=>u-v);
  const body=xs.map(x=>{
    const f=width(x),y=belt(x),e=Math.min(x,L-x);
    const dist=Math.min(...wheels.map(u=>Math.abs(x-u)));
    const well=dist<arch+.0001;
    const lip=well?r+Math.sqrt(Math.max(0,arch**2-dist**2)):lower+.105*(1-smooth(0,.37,e));
    const flare=smooth(arch+.33,arch,dist),side=f-.026*(1-flare);
    const crease=Math.max(lip+.052,y-(city?.139:.103));
    const shoulder=lerp(lip,crease,.32);
    return loop(far?[[x,lower,0],[x,lower,f],[x,y,f],[x,y+.035,0]]:
      [[x,lower,0],[x,lower,f-.302],[x,lip,f-.292],[x,lip,side-.014],[x,lip+.032,side+.005],
       [x,shoulder,side-.024],[x,crease,side+.016],[x,y-.024,side-.003],[x,y+.017,side-.056],
       [x,y+.042,side-.149],[x,y+(sport?.09:.064),0]]);
  });
  const half=far?3:10;
  k.grid(body,(i,j)=>{
    const h=Math.min(j,2*half-1-j);
    if(h<(far?1:3))return U;
    if(!far&&h===3&&(high||cargo||city))return K;
    if(h===half-1&&bed&&xs[i]<a)return U;
    return P;
  },{wrap:true,centre:[L/2,.53,0]});
  for(const side of sides){
    const row=side<0?body[0]:body.at(-1);
    const mid=row.map(([x,y])=>[x,y,0]);
    k.grid(side<0?[mid,row]:[row,mid],()=>P,{wrap:true,orient:'asis',smooth:false});
    for(const x of wheels)wheel(k,x,w-(far?-.005:.038),r,side,far,cargo?2:high||sport?1:0);
  }
  // The cabin has its own raked A and C pillars. Side windows taper
  // independently of the bonnet and meet the bowed screens at the corners.
  const low=x=>belt(x)+.017,roof=x=>H-(sport?.102:.067)+(sport?.095:.055)*Math.sin(Math.PI*(x-b)/(c-b));
  const wide=x=>cargo?w-.089:width(x)-.077,narrow=w-(bus?.09:cargo?.14:city?.184:sport?.265:.222);
  // The glasshouse draws in toward the tail in plan, as real cabins do.
  const tuck=x=>cargo||bus||bed||city?0:.085*(1-smooth(b,b+1.15,x))+.03*smooth(c-.6,c,x);
  const foot=(x,s)=>[x,low(x),s*(wide(x)-.6*tuck(x+b-a))],top=(x,s)=>[x,roof(x)-.05,s*(narrow-tuck(x))];
  const edge=(x,X,s,t)=>lerp3(foot(x,s),top(X,s),t);
  const sections=bus?Array.from({length:9},(_,i)=>[lerp(a,d,i/8),lerp(b,c,i/8)]):
    [[a,b],...(cargo?[]:[[a+(bed?.13:city?.205:sport?.47:.35),b+.16]]),[post,post-.04],[d-.11,c-.085],[d,c]];
  const bays=far?[[a,b],[post,post],[d,c]]:sections;
  for(const s of sides){
    for(let i=1;i<bays.length;i++){
      const [x,X]=bays[i-1],[u,Ux]=bays[i],solid=cargo&&i===1||!far&&!bus&&(i===1||i===bays.length-1);
      const q=[foot(x,s),foot(u,s),top(Ux,s),top(X,s)];
      if(s<0)q.reverse();
      if(far||solid)k.quad(...q,...(solid?P:G));
      else {
        // A single headrest per side light. Reserve the paired view
        // for full-width windscreens.
        panel(k,s>0?q:[q[2],q[3],q[0],q[1]],[0,512,256,256],M.glass);
        const glassEdge=[foot(x,s),foot(u,s),edge(u,Ux,s,.052),edge(x,X,s,.052)].map(p=>add(p,[0,0,s*.01]));
        k.quad(...(s>0?glassEdge:glassEdge.reverse()),...K);
      }
      if(far)continue;
      if(i>1){
        const trim=(t,off)=>add(edge(x,X,s,t),[off,0,.009*s]);
        const line=[trim(0,-.045),trim(0,.045),trim(1,.045),trim(1,-.045)];
        k.quad(...(s>0?line:line.reverse()),...K);
      }
      const rail=[top(X,s),top(Ux,s),[Ux,roof(Ux),s*(narrow-.055-tuck(Ux))],[X,roof(X),s*(narrow-.055-tuck(X))]];
      k.quad(...(s>0?rail:rail.reverse()),...P);
    }
  }
  const roofRows=bays.map(([,x])=>{
    const z=(far?narrow:narrow-.055)-tuck(x),y=far?roof(x)-.05:roof(x);
    return far?[[x,y,-z],[x,y+.048,0],[x,y,z]]:
      [[x,y,-z],[x,y+.031,-z*.72],[x,y+.048,0],[x,y+.031,z*.72],[x,y,z]];
  });
  k.grid(roofRows,()=>P,{centre:[L/2,0,0]});
  for(const s of sides){
    const [x,X]=s<0?[a,b]:[d,c];
    const end=s<0&&cargo;
    const base=foot(x,s),tip=top(X,s);
    const q=[base,foot(x,-s),top(X,-s),tip];
    if(far||end)k.quad(...q,...(end?P:G));
    else {
      const centre=(u,v)=>add(lerp3(u,v,.5),[s*(bus?.017:.08),0,0]);
      const heel=centre(q[0],q[1]),peak=centre(q[3],q[2]);
      panel(k,[q[0],heel,peak,q[3]],[0,512,256,256],M.glass);
      panel(k,[heel,q[1],q[2],peak],[256,512,256,256],M.glass);
      k.tri(q[3],peak,q[2],...P);
    }
    const row=s<0?roofRows[0]:roofRows.at(-1);
    k.poly([tip,top(X,-s),...(s<0?[...row].reverse():row)],...P);
    if(!far)for(const side of sides){
      const l=edge(x,X,side,0),h=edge(x,X,side,1);
      const strip=[l,add(l,[s*.007,0,-side*.065]),add(h,[s*.007,0,-side*.065]),h];
      k.quad(...(side!==s?strip.reverse():strip),...P);
    }
    // Local right on an end face is -z at the nose and +z at the tail.
    const face=(z,y,depth=.027)=>[(s>0?L:0)+s*depth,y,-s*z];
    const rect=(z,y,hx,hy,depth)=>[face(z-hx,y-hy,depth),face(z+hx,y-hy,depth),face(z+hx,y+hy,depth),face(z-hx,y+hy,depth)];
    const f=width(s>0?L:0),y=belt(s>0?L:0)-.12;
    const head=s>0,utility=cargo||bed||bus;
    const mid=lower+.218;
    // Lens shapes, grille openings and bumper finishes by body family.
    for(const side of sides){
      const point=(u,h,depth=.03)=>face(side*f*u,y+h,depth);
      const lens=city?(head?[[.46,-.061],[.89,-.091],[.95,.096],[.55,.113]]:
        [[.69,-.118],[.94,-.094],[.95,.12],[.72,.091]]):
        sport?[[.37,-.033],[.93,-.072],[.95,.073],[.49,.045]]:
        rails?[[.5,-.066],[.96,-.082],[.91,.094],[.45,.072]]:
        utility?[[.54,-.093],[.95,-.118],[.95,.092],[.54,.092]]:
        [[.44,-.047],[.95,-.079],[.93,.107],[.53,.042]];
      const lamp=lens.map(([z,h])=>point(z,h));
      if(side<0)lamp.reverse();
      panel(k,lamp,[head?512:768,0,256,128],M.lamp);
      if(!far){
        const border=lamp.map(p=>add(p,[-s*.052,0,0]));
        k.grid([border,lamp],()=>[head?C.steel:C.tail,M.lamp],{wrap:true,smooth:false});
        if(city&&!head){
          k.cyl([a+.013,low(a)-.012,side*wide(a)],[b+.016,roof(b)-.143,side*narrow],.064,.05,8,C.tail,M.lamp);
        }
      }
      const intake=(h,lo,hi,rise,depth)=>{
        const poly=[face(0,h-rise,depth),face(side*f*lo,h-rise,depth),face(side*f*hi,h+rise,depth),face(0,h+rise,depth)];
        panel(k,side>0?poly:poly.reverse(),[512,128,256,128]);
      };
      if(head){
        if(city)intake(mid+.025,.59,.79,.124,.044);
        else if(sport){
          intake(y-.031,.292,.385,.066,.03);
          intake(mid,.76,.53,.06,.044);
        }else if(utility||rails){
          intake(y-.061,.408,.515,.136,.038);
          intake(mid,.86,.92,.113,.044);
          if(!far)for(let j=0;j<3;j++)
            k.quad(...rect(side*f*.216,y+.035-.081*j,f*.206,.009,.054),C.rim,M.rim);
        }else{
          intake(y-.022,.352,.45,.059,.03);
          intake(mid,.85,.67,.085,.044);
        }
      }else intake(mid-.058,.91,.86,utility?.103:.057,.029);
    }
    const plate=rect(0,head?mid+.03:y-.145,.26,.055,head?.056:.032);
    panel(k,plate,[0,256,256,64],M.plate);
    const mount=plate.map(p=>add(p,[-s*.062,0,0]));
    k.grid([mount,plate],()=>K,{wrap:true,smooth:false});
    if(far)continue;
    if(!head&&!cargo&&!bus&&!bed){
      const yy=belt(0)+.028;
      k.box([.015,yy,-f*.85],[.115,yy+.034,f*.85],...P);
      if(a<.2){
        k.cyl([a+.03,low(a)+.082,-.37],[a+.03,low(a)+.105,.195],.014,.014,5,...K);
        k.box([b-.12,roof(b)-.033,-narrow],[b+.12,roof(b)+.01,narrow],...P);
        k.box([b-.128,roof(b)-.022,-.2],[b-.11,roof(b),.2],C.tail,M.lamp);
      }
    }
    for(const side of sides){
      const lip=rect(side*f*.454,lower+.131,f*.454,.027,.02);
      k.quad(...lip,...K);
    }
    for(const side of sides){
      // Reflectors/fog lamp bezels and the return around the corner.
      k.quad(...rect(side*f*.79,mid,.076,.035,.036),head?C.steel:C.tail,M.lamp);
      const outer=(t,h)=>[head?L-t:t,y+h,side*(width(t)+.014)];
      const line=[face(-s*side*f*.94,y-.075,.026),outer(.163,-.045),
        outer(city?.238:head?(sport?.33:.25):sport?.4:.3,city?.11:.056),face(-s*side*f*.95,y+.089,.026)];
      k.poly(side===s?line.reverse():line,head?C.smoke:C.tail,M.lamp);
      k.grid([line,line.map(p=>add(p,[0,0,-side*.09]))],()=>[head?C.smoke:C.tail,M.lamp],{wrap:true,smooth:false});
    }
  }
  // Pull the bumper corners back with all their trim. Work in two
  // linear halves so the lamps stay on the end faces.
  function finish(){
    for(let i=0;i<k.p.length;i+=3){
      const x=k.p[i],y=k.p[i+1],z=k.p[i+2],end=L/2-Math.abs(x);
      // Occlusion in the rocker recess and highlight above the belt
      // crease, in linear light. Leave glass, tyres and chrome alone.
      if(k.m[i]===1){
        const h=y/belt(x+L/2);
        const shade=.48+.52*smooth(.16,.84,h)-.105*Math.exp(-((h-.7)**2)*100);
        for(let j=0;j<3;j++)k.c[i+j]*=shade;
      }
      if(end>.47)continue;
      const nose=x>0,round=bus?.035:nose?(city?.19:.165):cargo?.044:.14;
      const turn=far?round*Math.abs(z)/w:round*Math.max(0,Math.abs(z)-.27)/(w-.27);
      const rake=(nose?.095:.055)*smooth(B-.36,B+.09,y);
      const inset=(turn+rake+.075*(1-smooth(lower,lower+.18,y)))*(1-smooth(.02,.47,end));
      k.p[i]-=Math.sign(x)*inset;
      // The end roll changes the tangent plane. Transform the normals
      // along with the sheet metal, including the wrap around the lights.
      const amount=1-smooth(.02,.47,end),side=Math.sign(x);
      const slope=(a,b,v)=>{const u=clamp((v-a)/(b-a),0,1);return 6*u*(1-u)/(b-a);};
      const nx=k.n[i]/Math.max(.35,1-(turn+rake)*slope(.02,.47,end));
      const dy=(nose?.095:.055)*slope(B-.36,B+.09,y)-.075*slope(lower,lower+.18,y);
      const n=norm([nx,k.n[i+1]+nx*side*amount*dy,k.n[i+2]+nx*side*amount*round*z/((w-.27)*Math.max(.35,Math.abs(z)))]);
      k.n[i]=n[0];k.n[i+1]=n[1];k.n[i+2]=n[2];
    }
    return k;
  }
  if(far)return finish();
  // Mirrors on short stems, recessed door gaps, handles and rocker trim.
  for(const s of sides){
    const mx=d-.19,my=low(d)+.085;
    k.cyl([mx,my-.05,s*(w-.12)],[mx,my,s*(w+.085)],.025,.022,5,...K,{cap0:false,cap1:false});
    const mirror=(u,h,scale)=>Array.from({length:8},(_,j)=>{
      const phi=j*Math.PI/4;return [mx+u,my+h+.067*scale*Math.sin(phi),s*(w+.076)+.113*scale*Math.cos(phi)];
    });
    const rim=mirror(-.061,0,.92),cap=mirror(.068,.007,.32);
    k.grid([rim,mirror(-.022,.006,1),cap],()=>P,{wrap:true});
    k.poly(rim,C.steel,M.glass);k.poly(cap.reverse(),...P);
    const sidePanel=(x,u,y,h,z,cm)=>{
      const q=[[x,y,s*z],[u,y,s*z],[u,y+h,s*z],[x,y+h,s*z]];
      k.quad(...(s>0?q:q.reverse()),...cm);
    };
    if(bus){
      for(const [lo,hi] of [[.22,2.1],[3.18,7.63],[8.71,L-.22]])sidePanel(lo,hi,.48,.32,w+.002,[lin(0x24649b),M.trim]);
      sidePanel(.22,L-.22,1.05,.065,w+.002,[lin(0xe4b62a),M.trim]);
      if(s>0)for(const x of [.55,4.7,9.1]){
        for(const offset of [0,.54]){
          const u=x+offset;
          sidePanel(u,u+.535,.34,2.38,w+.012,K);
          sidePanel(u+.044,u+.49,.58,2.05,w+.018,G);
          sidePanel(u+.05,u+.48,1.05,.03,w+.02,[C.steel,M.metal]);
        }
      }
    }else{
      const sill=lower+.047;
      if(cargo){
        sidePanel(.38,post-.09,1.22,.024,w-.062,K);
        sidePanel(post-.08,post-.052,low(post),H-low(post)-.14,w-.093,K);
      }
      if(high||city||cargo)sidePanel(wheels[0]+arch,wheels[1]-arch,sill,.082,w+.007,K);
      sidePanel(wheels[0]+arch,wheels[1]-arch,sill,.031,w+.006,K);
      for(const x of [post,d-.105,...(cargo?[]:[a+(bed?.12:.61)])]){
        const bottom=Math.min(...wheels.map(u=>Math.abs(x-u)))<arch?2*r+.06:sill;
        const y=belt(x)-.105;
        const seam=(h,z,off)=>[x+off,h,s*z];
        const pts=[[bottom,w+.007],[lerp(bottom,y,.34),w+.005],[y,w+.017],[low(x),w-.006]];
        for(let i=1;i<pts.length;i++){
          const l=pts[i-1],u=pts[i];
          const line=[seam(...l,-.005),seam(...l,.005),seam(...u,.005),seam(...u,-.005)];
          k.quad(...(s>0?line:line.reverse()),C.rimDark,M.trim);
        }
      }
      for(const x of [post+.12,...(cargo?[]:[a+(bed?.43:.88)])]){
        sidePanel(x-.081,x+.081,belt(x)-.114,.038,w+.009,K);
        k.cyl([x-.071,belt(x)-.091,s*w],[x+.071,belt(x)-.091,s*w],.016,.014,5,...(cargo?K:[C.rim,M.metal]));
      }
    }
    if(rails)k.cyl([b+.08,H-.016,s*.57],[c-.11,H-.016,s*.57],.032,.032,5,...K);
    if(bed)k.box([.07,B+.045,s*.84-.05],[a,B+.15,s*.84+.05],...K);
  }
  if(bed){
    k.box([.11,B+.095,-.8],[a,B+.106,.8],...U);
    k.box([.04,B+.06,-.84],[.14,B+.15,.84],...P);
  }
  if(cargo){
    k.box([.005,.61,-.006],[.1,H-.1,.006],...K);
    for(const s of sides)k.box([.01,1.02,s*.754-.041],[.16,1.56,s*.754+.041],C.tail,M.lamp);
  }
  if(bus||taxi){
    const x=bus?L-.16:2.17,y=bus?H-.42:H+.04,w=bus?.83:.22,h=bus?.115:.075;
    if(taxi)k.box([x-.12,y-h,-w],[x+.12,y+h,w],C.yellow,M.plastic);
    else k.box([3,H-.09,-.81],[6.5,H+.18,.81],C.plate,M.plastic);
    for(const s of sides){
      const X=bus?(s>0?L+.01:-.01):x+s*.124;
      panel(k,[[X,y-h,s*w],[X,y-h,-s*w],[X,y+h,-s*w],[X,y+h,s*w]],[768,taxi?192:128,256,64]);
    }
  }
  return finish();
}
// Two-wheelers share running gear. A scooter has a step-through and leg
// shield; the motorcycle has a cradle frame, finned engine and fuel tank.
function bike(far,moto){
  const k=new Kit(),P=[WHITE,M.paint],K=[C.trim,M.trim],S=[C.steel,M.metal];
  const r=moto?.302:.226,axle=moto?.71:.612;
  const rod=(a,b,t,cm=K,n=far?4:6)=>k.cyl(a,b,t,t,n,...cm);
  function pod(rows,cm){
    const rings=rows.map(([x,y,h,w])=>Array.from({length:far?4:12},(_,j)=>{
      const t=j*Math.PI/(far?2:6);
      return [x,y+h*Math.sin(t),w*Math.cos(t)];
    }));
    k.grid(rings,()=>cm,{wrap:true});
    k.poly(rings[0],...cm);k.poly([...rings.at(-1)].reverse(),...cm);
  }
  for(const x of [-axle,axle]){
    if(far)k.cyl([x,r,-.065],[x,r,.065],r,r,8,C.tyre,M.tyre);
    else for(const s of [-1,1]){
      const z=x<0?.081:.058;
      k.cyl([x,r,0],[x,r,s*z],r,r,16,C.tyre,M.tyre,{cap0:false});
      k.cyl([x,r,s*z],[x,r,s*(z+.006)],r*.69,r*.69,12,C.rimDark,M.rim,{cap0:false});
      k.cyl([x,r,s*(z+.014)],[x,r,s*(z+.025)],r*.32,r*.32,12,...S);
      k.cyl([x,r,s*(z+.025)],[x,r,s*(z+.036)],.038,.029,8,...K);
      for(let i=0;i<5;i++){
        const a=i*Math.PI*.4,dx=Math.cos(a)*r*.31,dy=Math.sin(a)*r*.31;
        k.obox([x+dx,r+dy,s*(z+.009)],[r*.67,.023,.013],[0,0,a],...S,{bottom:false});
      }
    }
  }
  pod([[-.84,.68,.054,.084],[-.56,.63,.151,.208],[-.18,.59,.19,.207],[-.045,.52,.148,.135]],P);
  pod([[-.78,.764,.03,.106],[-.54,.785,.069,.189],[-.24,.759,.057,.184],[-.014,.747,.036,.087]],K);
  if(moto){
    pod([[-.09,.73,.079,.12],[.1,.805,.142,.233],[.31,.84,.142,.186],[.42,.84,.046,.09]],P);
    k.box([-.205,.284,-.162],[.255,.675,.162],C.darkSteel,M.metal);
  }else{
    k.box([-.21,.185,-.169],[.34,.245,.169],...K);
    pod([[.23,.54,.31,.155],[.344,.598,.391,.219],[.456,.63,.21,.115]],P);
  }
  rod([.39,1.08,-.366],[.39,1.08,.366],.021);
  rod([axle,r,0],[.39,1.08,0],.043,S);
  rod([-.02,.35,0],[-axle,r,0],.055);
  if(far)return k;
  for(const s of [-1,1]){
    rod([axle,r,.093*s],[.44,.95,.093*s],.026,S);
    rod([.39,1.08,.27*s],[.34,1.065,.375*s],.029);
    rod([.39,1.08,.24*s],[.38,1.284,.326*s],.01,S,4);
    k.cyl([.38,1.29,.326*s],[.35,1.29,.326*s],.066,.055,7,...K,{capCol:C.steel});
    rod([-.6,r,.114*s],[-.423,.575,.135*s],.035);
    rod([-.13,.67,.127*s],[.4,.829,.115*s],.027);
  }
  if(moto)for(let i=0;i<5;i++)k.box([.046,.427+i*.048,-.177],[.26,.444+i*.048,.177],...S);
  else k.box([-.48,.236,-.173],[-.114,.497,.151],...K);
  pod([[axle-.212,2*r+.012,.018,.052],[axle,2*r+.031,.044,.091],[axle+.16,2*r+.016,.019,.06]],P);
  k.cyl([.399,1.016,0],[.57,1.016,0],.129,.098,10,...(moto?K:P),{capCol:C.head});
  k.box([-.857,.634,-.085],[-.801,.71,.085],C.tail,M.lamp);
  k.box([-.859,.506,-.099],[-.828,.65,.099],...K);
  panel(k,[[-.865,.513,-.096],[-.865,.513,.096],[-.865,.6,.096],[-.865,.6,-.096]],[0,256,256,64],M.plate);
  rod([-.13,.269,.187],[-.764,.368,.187],.053,S);
  rod([-.763,.368,.187],[-.791,.373,.187],.034,K);
  for(const s of [-1,1]){
    rod([-.76,.679,s*.08],[-.77,.68,s*.188],.016);
    k.cyl([-.77,.68,s*.185],[-.811,.68,s*.185],.031,.025,7,C.amber,M.lamp);
    k.cyl([.484,1.004,s*.119],[.522,1.004,s*.172],.035,.028,7,C.amber,M.lamp);
  }
  rod([-.091,.34,-.099],[-.166,.01,-.281],.016);
  return k;
}

// ------------------------------------------------------------ boats
// Open boat (with outboard and thwarts) or a small kaiki-style boat with a
// wheelhouse. Length 5 m; instances scale it. Keel at y = 0.
function boatHull(k,far,cabin){
  const L=5,B=cabin?1.9:1.8,D=cabin?.95:.8;
  const xs=far?[0,.5,1.4,2.4,3.5,4.4,5]:[0,.25,.7,1.3,1.9,2.5,3.1,3.7,4.2,4.6,4.85,5];
  // sheer rises to the bow; beam tapers to the stem
  const sheer=x=>D+.05+.32*smooth(.4,1,x/L)**1.6;
  const beam=x=>{const t=x/L;return B/2*(t<.6?.9+.1*Math.sin(t/.6*Math.PI/2):Math.cos((t-.6)/.4*Math.PI/2)**.75)+(t>.99?0:.015);};
  const keel=x=>.0+.12*smooth(.7,1,x/L)**2;
  const ringH=x=>{ // half ring from keel to sheer, outer
    const w=Math.max(.02,beam(x)),y0=keel(x),y1=sheer(x),t=x/L;
    const dead=.18+.35*smooth(.5,1,t); // deadrise grows forward
    if(far)return [[x,y0,0],[x,y0+dead*w*.9,w*.85],[x,y1,w]];
    return [[x,y0,0],[x,y0+dead*w*.45,w*.5],[x,y0+dead*w*.9,w*.86],[x,y0+.32*(y1-y0),w*.99],[x,y0+.65*(y1-y0),w],[x,y1,w*.99]];
  };
  const outer=xs.map(x=>{const h=ringH(x);const r=[...h.slice().reverse().map(p=>[p[0],p[1],-p[2]]),...h.slice(1)];return r;});
  const n=outer[0].length;
  const hullCol=(i,j)=>{
    const h=Math.abs(j+.5-(n-1)/2)/((n-1)/2); // 0 keel, 1 gunwale (quad middle)
    if(far)return h>.6?[C.body,M.paint]:[C.cream,M.dull];
    if(h>.78)return [C.body,M.paint];      // topsides band, instance colour
    if(h<.2)return [lin(0x7a2f22),M.dull];  // antifouling
    return [C.cream,M.dull];
  };
  k.grid(outer,hullCol,{orient:'out',centre:[2.4,.5,0]});
  // transom
  const T0=outer[0];
  k.poly(T0,C.cream,M.dull);
  // inside: inner shell 4 cm in, floor and gunwale cap
  const inset=.045;
  const inner=xs.map((x,i)=>outer[i].map(p=>{
    const w=Math.max(0,Math.abs(p[2])-inset);return [i===0?x+.04:x,Math.max(p[1],keel(x)+.22),Math.sign(p[2])*w];
  }));
  // close the stem
  {const R=outer[outer.length-1];k.poly([...R].reverse(),C.cream,M.dull);k.poly(R,C.cream,M.dull);}
  if(!far){
    const ic=lin(0xbdb4a2);
    k.grid(inner,(i,j)=>[ic,M.dull],{orient:'in',centre:[2.4,1.6,0]});
    // gunwale cap between outer and inner top edges
    for(let i=0;i<xs.length-1;i++)for(const j of [0,n-1]){
      const a=outer[i][j],b=outer[i+1][j],c=inner[i+1][j],d=inner[i][j];
      if(j===0)k.quad(a,d,c,b,[C.body,M.paint][0],M.paint);else k.quad(a,b,c,d,C.body,M.paint);
    }
    // transom inner face and cap
    const ti=inner[0];
    k.poly([...ti].reverse(),ic,M.dull);
    // transom top: between the outer and the inner transom edges
    for(let j=0;j<n-1;j++){
      const a=outer[0][j],b=outer[0][j+1],c=inner[0][j+1],d=inner[0][j];
      if(Math.max(a[1],b[1])>keel(0)+.22)k.quad(a,b,c,d,C.body,M.paint);
    }
    // and across its top edge
    k.quad(outer[0][0],outer[0][n-1],inner[0][n-1],inner[0][0],C.body,M.paint);
  }else{
    // far: deck across the gunwales
    const top=xs.map((x,i)=>[outer[i][0],outer[i][n-1]]);
    for(let i=0;i<xs.length-1;i++)k.quad(top[i][0],top[i][1],top[i+1][1],top[i+1][0],lin(0xbdb4a2),M.dull);
  }
  return {L,B,D,sheer,beam,keel};
}
function boat(far,cabin){
  const k=new Kit();
  k.push(new T.Matrix4().makeTranslation(-2.5,0,0));
  const h=boatHull(k,far,cabin);
  const wood=lin(0x8a6a48);
  if(cabin){
    // foredeck and wheelhouse
    const x0=1.9,x1=3.1,w=h.beam(2.5)*.72,y0=h.sheer(2.5)-.05;
    k.box([x0,y0-.2,-w],[x1,y0+1.05,w],C.cream,M.dull,{bottom:false});
    k.box([x0+.05,y0+.55,-w-.01],[x1-.05,y0+.85,w+.01],C.glass,M.glass,{bottom:false,top:false});
    k.box([x0-.08,y0+1.05,-w-.08],[x1+.12,y0+1.12,w+.08],C.body,M.paint);
    if(!far){
      // foredeck
      const fx=[3.1,3.8,4.4,4.85];
      const deck=fx.map(x=>{const b=h.beam(x)-.05,y=h.sheer(x)-.04;return [[x,y,-b],[x,y+.03,0],[x,y,b]];});
      k.grid(deck,()=>[lin(0xcfc5b0),M.dull],{orient:'out',centre:[4,-1,0]});
      k.cyl([2.6,y0+1.12,.2],[2.6,y0+1.9,.2],.025,.02,5,C.steel,M.metal);
      // tyre fenders on the sides
      for(const s of [-1,1])k.cyl([2.2,h.sheer(2.2)-.35,s*(h.beam(2.2)+.06)],[2.2,h.sheer(2.2)-.05,s*(h.beam(2.2)+.06)],.08,.08,6,C.tyre,M.tyre);
    }
  }
  if(!far){
    // thwarts (seats across) and a bow seat
    for(const [x,wd] of cabin?[[1.0,.28]]:[[1.1,.26],[2.4,.26],[3.6,.24]]){
      const b=h.beam(x)-.06,y=h.sheer(x)-.28;
      k.box([x-wd/2,y,-b],[x+wd/2,y+.04,b],wood,M.wood);
    }
    // floorboards
    k.box([.4,.22,-.42],[3.9,.25,.42],wood,M.wood,{bottom:false});
  }
  // outboard motor on the transom
  {
    const y=h.sheer(0);
    k.box([-.42,y-.05,-.17],[.02,y+.32,.17],lin(0x2a2c2e),M.plastic);       // cowling
    k.box([-.36,y+.32,-.15],[-.02,y+.38,.15],lin(0x2a2c2e),M.plastic);
    if(!far){
      k.box([-.3,y-.65,-.05],[-.15,y-.05,.05],lin(0x3a3c3e),M.metal);         // leg
      k.box([-.36,y-.75,-.07],[-.06,y-.65,.07],lin(0x3a3c3e),M.metal);        // lower unit
      k.box([.02,y-.08,-.12],[.06,y+.04,.12],C.steel,M.metal);                // clamp bracket
      k.cyl([.02,y+.12,0],[.45,y+.05,0],.015,.015,4,C.steel,M.metal);         // tiller
    }
  }
  return k;
}

// ------------------------------------------------------------ beach
// Umbrella: pole, ribbed canopy of eight panels with a valance (fabric) or a
// thick thatched cone with a fringe (straw). Canopy takes the instance colour.
function umbrella(far,straw){
  const k=new Kit(),n=far?6:(straw?10:8),R=straw?1.35:1.25,yTop=straw?2.85:2.45,yRim=straw?2.1:2.12;
  const pole=straw?lin(0x8a7458):lin(0xd8d4cc);
  k.cyl([0,-.3,0],[0,yTop,0],straw?.05:.022,straw?.04:.02,far?4:6,pole,M.wood,{cap0:false});
  const mat=straw?M.straw:M.fabric,top=C.body,under=straw?lin(0x8c7f6a):lin(0xb9b9b9);
  // rib tips droop; panel middles sag between them (2 points per panel)
  const pts=[];
  for(let j=0;j<n*2;j++){
    const t=j/(n*2)*Math.PI*2,rib=j%2===0,r=rib?R:R*.93;
    pts.push([Math.cos(t)*r,yRim+(rib?0:.04),Math.sin(t)*r]);
  }
  const mid=pts.map(p=>[p[0]*.55,lerp(yTop,yRim,.48)+(straw?.04:.06),p[2]*.55]);
  const apex=[0,yTop+.02,0];
  const ringN=far?n:n*2;
  const rim=far?pts.filter((_,j)=>j%2===0):pts,midR=far?mid.filter((_,j)=>j%2===0):mid;
  // top surface: apex -> mid ring -> rim
  for(let j=0;j<ringN;j++){
    const q=(j+1)%ringN;
    k.tri(apex,midR[q],midR[j],top,mat,[0,1,0],norm([midR[q][0],1.4,midR[q][2]]),norm([midR[j][0],1.4,midR[j][2]]));
    k.quad(midR[j],midR[q],rim[q],rim[j],top,mat);
  }
  // underside, a few cm below, darker
  const dy=straw?.14:.03;
  const uMid=midR.map(p=>[p[0],p[1]-dy,p[2]]),uRim=rim.map(p=>[p[0]*.985,p[1]-dy*.4,p[2]*.985]),uApex=[0,yTop-dy-.02,0];
  for(let j=0;j<ringN;j++){
    const q=(j+1)%ringN;
    k.tri(uApex,uMid[j],uMid[q],under,mat);
    k.quad(uMid[j],uRim[j],uRim[q],uMid[q],under,mat);
  }
  if(far){
    const drop=straw?.3:.14;
    for(let j=0;j<ringN;j++){const q=(j+1)%ringN,a=rim[j],b=rim[q];k.quad(a,b,[b[0],b[1]-drop,b[2]],[a[0],a[1]-drop,a[2]],top,mat);}
  }
  // valance / fringe: a band hanging from the rim, both faces
  if(!far){
    for(let j=0;j<ringN;j++){
      // straw hangs in uneven tufts
      const drop=straw?.26+.12*((j*7)%3)/2:.16,drop2=straw?.26+.12*(((j+1)*7)%3)/2:.16;
      const q=(j+1)%ringN,a=rim[j],b=rim[q];
      const a2=[a[0]*1.01,a[1]-drop,a[2]*1.01],b2=[b[0]*1.01,b[1]-drop2,b[2]*1.01];
      k.quad(a,b,b2,a2,top,mat);
      const ai=uRim[j],bi=uRim[q],ai2=[ai[0],a2[1],ai[2]],bi2=[bi[0],b2[1],bi[2]];
      k.quad(ai,ai2,bi2,bi,under,mat);
      k.quad(a2,b2,bi2,ai2,under,mat); // hem
    }
    // ribs under the fabric
    if(!straw)for(let j=0;j<n;j++){
      const p=pts[j*2];
      k.cyl([0,yTop-.18,0],[p[0]*.97,p[1]-.045,p[2]*.97],.008,.008,3,lin(0xcfcfcf),M.metal,{cap0:false,cap1:false,smooth:false});
    }
    // finial
    k.cyl([0,yTop,0],[0,yTop+.12,0],.035,.0,5,straw?lin(0x6e5a40):C.body,mat,{cap0:false});
  }
  return k;
}
// Sunbed: frame on four legs, slatted bed and a raised back toward +x.
function sunbed(far){
  const k=new Kit(),frame=lin(0xe6e4dc),slat=C.body,mat=M.wood;
  // local: length along x (1.9 m), width z (0.62 m), back at +x
  if(far){
    k.box([-.95,.0,-.31],[.35,.32,.31],slat,M.wood);
    k.obox([.62,.52,0],[.62,.06,.6],[0,0,1.05],slat,M.wood);
    return k;
  }
  const y=.3;
  for(const s of [-1,1])k.box([-.95,y-.06,s*.31-.025],[.95,y,s*.31+.025],frame,M.plastic);
  for(const x of [-.9,.88])for(const s of [-1,1])k.box([x-.025,0,s*.29-.025],[x+.025,y-.06,s*.29+.025],frame,M.plastic);
  for(const x of [-.95,.95])k.box([x-.02,y-.06,-.31],[x+.02,y-.01,.31],frame,M.plastic);
  // seat slats
  for(let j=0;j<9;j++){
    const x0=-.92+j*.145;
    k.box([x0,y,-.3],[x0+.11,y+.025,.3],slat,mat);
  }
  // raised back: hinged at x=.4, tilted up 55 degrees
  const back=new T.Matrix4().compose(new T.Vector3(.38,y+.025,0),new T.Quaternion().setFromEuler(new T.Euler(0,0,.95)),new T.Vector3(1,1,1));
  k.push(back);
  for(let j=0;j<5;j++){const x0=.02+j*.13;k.box([x0,0,-.29],[x0+.1,.025,.29],slat,mat);}
  for(const s of [-1,1])k.box([0,-.04,s*.29-.02],[.68,0,s*.29+.02],frame,M.plastic);
  k.pop();
  // prop under the back
  for(const s of [-1,1])k.cyl([.78,y-.02,s*.25],[.68,y+.35,s*.25],.012,.012,4,frame,M.plastic,{smooth:false});
  return k;
}

// ------------------------------------------------------------ street
// Seafront bench: two cast-iron end frames, four seat slats, three back slats.
function bench(far){
  const k=new Kit(),iron=lin(0x2c3133),wood=C.body;
  // local: length along x (1.8 m), seat depth along z (+z is the back)
  if(far){
    k.box([-.9,.38,-.24],[.9,.46,.22],wood,M.wood);
    k.obox([0,.68,.28],[1.8,.42,.06],[-.18,0,0],wood,M.wood);
    for(const x of [-.82,.82])k.box([x-.04,0,-.24],[x+.04,.4,.26],iron,M.metal);
    return k;
  }
  for(const x of [-.78,.78]){
    // end frame: front leg, back leg rising into the back support, seat rail, arm
    k.box([x-.03,0,-.24],[x+.03,.42,-.18],iron,M.metal);
    k.obox([x,.45,.24],[.06,.95,.06],[-.18,0,0],iron,M.metal);
    k.box([x-.03,.36,-.25],[x+.03,.41,.26],iron,M.metal);
    k.box([x-.035,.62,-.27],[x+.035,.66,.2],iron,M.metal);
    k.box([x-.03,.42,-.25],[x+.03,.62,-.21],iron,M.metal);
  }
  for(let j=0;j<4;j++){const z=-.24+j*.12;k.box([-.92,.41,z],[.92,.445,z+.095],wood,M.wood);}
  for(let j=0;j<3;j++){
    const y=.55+j*.13;
    k.obox([0,y,.2+ (y-.45)*.18],[1.84,.1,.03],[-.18,0,0],wood,M.wood);
  }
  return k;
}
// Municipal litter bin on a post: green drum, galvanised rim and lid.
function bin(far){
  const k=new Kit(),body=lin(0x41584c);
  if(far){k.cyl([0,0,0],[0,.95,0],.24,.24,6,body,M.metal,{cap0:false});return k;}
  k.cyl([0,0,-.28],[0,.98,-.28],.035,.035,6,C.galv,M.galv,{cap0:false});
  k.cyl([0,.25,0],[0,.9,0],.22,.25,10,body,M.metal);
  k.cyl([0,.88,0],[0,.93,0],.265,.265,10,C.galv,M.galv);
  k.cyl([0,.93,0],[0,.99,0],.24,.18,10,body,M.metal);
  k.box([-.11,.55,-.27],[.11,.62,-.24],C.galv,M.galv);
  return k;
}
// Steel bollard with a domed cap and a reflective band.
function bollard(far){
  const k=new Kit(),steel=lin(0x4a5256);
  if(far){k.cyl([0,0,0],[0,.9,0],.07,.07,4,steel,M.metal,{cap0:false});return k;}
  k.cyl([0,0,0],[0,.8,0],.075,.07,8,steel,M.metal,{cap0:false,cap1:false});
  k.cyl([0,.8,0],[0,.9,0],.07,.0,8,steel,M.metal,{cap0:false});
  k.cyl([0,.66,0],[0,.72,0],.078,.078,8,lin(0xe6e6e0),M.lamp,{cap0:false,cap1:false});
  k.cyl([0,.6,0],[0,.66,0],.078,.078,8,lin(0xb02a22),M.lamp,{cap0:false,cap1:false});
  return k;
}
// Bus shelter: two posts, a sloped roof with a blue fascia, a glass back
// panel, a bench and a timetable panel. Open side faces -z (the road).
function shelter(far){
  const k=new Kit(),frame=lin(0x37454a),fascia=lin(0x275e85),glass=lin(0x6f8a90);
  if(far){
    k.box([-1.9,2.45,-.95],[1.9,2.62,.95],fascia,M.metal);
    k.box([-1.85,.1,.85],[1.85,2.45,.92],glass,M.glass);
    for(const x of [-1.8,1.8])k.box([x-.06,0,-.85],[x+.06,2.45,-.73],frame,M.metal);
    return k;
  }
  for(const x of [-1.8,1.8]){
    k.box([x-.06,0,-.86],[x+.06,2.5,-.74],frame,M.metal);
    k.box([x-.06,0,.8],[x+.06,2.55,.92],frame,M.metal);
    // side glass
    k.box([x-.012,.25,-.7],[x+.012,2.3,.78],glass,M.glass);
  }
  k.box([-1.86,.1,.83],[1.86,2.4,.87],glass,M.glass);
  k.box([-1.9,.08,.8],[1.9,.16,.9],frame,M.metal);
  // roof sloping back, with fascia front and back
  k.obox([0,2.6,0],[3.92,.1,2.0],[-.05,0,0],lin(0xb8bec0),M.metal);
  k.box([-1.96,2.45,-1.05],[1.96,2.72,-.95],fascia,M.paintMatte);
  k.box([-1.4,2.48,-1.052],[-.2,2.66,-1.051],C.sign,M.plate);
  // bench
  k.box([-1.4,.45,.35],[1.4,.5,.75],lin(0x865e42),M.wood);
  for(const x of [-1.2,1.2])k.box([x-.04,0,.5],[x+.04,.45,.6],frame,M.metal);
  // timetable / ad panel at one end
  k.box([1.6,.6,-.62],[1.74,2.0,.7],frame,M.metal);
  k.box([1.74,.7,-.55],[1.745,1.9,.62],lin(0xe7e2d2),M.plate);
  k.box([1.595,.7,-.55],[1.6,1.9,.62],lin(0xd59a3a),M.plate);
  return k;
}
// Periptero (street kiosk): a small booth under a wide flat roof, hung with
// magazines, a drinks fridge beside it and an advert board on top. The
// serving window faces -z.
function kiosk(far){
  const k=new Kit(),booth=lin(0x37616a),roof=lin(0x2f4a50),fridge=lin(0xe8e8e2);
  if(far){
    k.box([-1.0,0,-.8],[1.0,2.3,.8],booth,M.metal);
    k.box([-1.6,2.3,-1.35],[1.6,2.55,1.35],roof,M.metal);
    k.box([-1.3,2.55,-.1],[1.3,3.15,.1],C.sign,M.plate);
    return k;
  }
  k.box([-1.0,0,-.8],[1.0,2.3,.8],booth,M.metal);
  // serving window and counter
  k.box([-.7,1.0,-.81],[.7,2.0,-.8],C.glass,M.glass,{bottom:false,top:false});
  k.box([-.8,.95,-.98],[.8,1.0,-.8],lin(0x9aa0a0),M.metal);
  // magazines and goods hung on the sides and front, colourful panels
  const cols=[0xc23b2e,0xe5d24a,0x3c6fb4,0xeeeeee,0x2f8a4e,0xd87a2a,0x8a3c8c,0xf0f0f0];
  let c=0;
  for(const [x0,x1,z,face] of [[-1.0,-.72,-.8,-1],[.72,1.0,-.8,-1]])for(let row=0;row<4;row++){
    const y=.6+row*.36;
    k.box([x0+.02,y,z-.025],[x1-.02,y+.3,z-.005],lin(cols[c++%cols.length]),M.plate,{bottom:false});
  }
  for(const s of [-1,1])for(let row=0;row<4;row++)for(let col=0;col<3;col++){
    const y=.6+row*.36,z0=-.7+col*.5;
    const x=s*1.0;
    k.box(s>0?[x+.005,y,z0]:[x-.025,y,z0],s>0?[x+.025,y+.3,z0+.42]:[x-.005,y+.3,z0+.42],lin(cols[(c++)%cols.length]),M.plate,{bottom:false});
  }
  // wide roof with a coloured fascia
  k.box([-1.6,2.3,-1.35],[1.6,2.55,1.35],roof,M.metal);
  k.box([-1.62,2.3,-1.37],[1.62,2.38,1.37],lin(0xc09955),M.metal);
  // advert board on the roof
  k.box([-1.3,2.55,-.08],[1.3,3.1,.08],lin(0xd8d6ce),M.plate);
  k.box([-1.25,2.6,-.082],[1.25,3.05,-.081],lin(0xb8312a),M.plate);
  k.box([-1.25,2.6,.081],[1.25,3.05,.082],lin(0x2d5f8c),M.plate);
  // drinks fridge beside the booth
  k.box([1.05,0,-.55],[1.75,1.85,.15],fridge,M.plastic);
  k.box([1.1,.2,-.556],[1.7,1.6,-.55],lin(0x5a7f9a),M.glass);
  k.box([1.05,1.6,-.56],[1.75,1.82,-.55],lin(0xc8322a),M.plate);
  // stools / crates
  k.box([-1.5,0,-1.2],[-1.1,.35,-.85],lin(0x2f5aa8),M.plastic);
  return k;
}

// ------------------------------------------------------------ poles
// Wooden utility pole, 8.9 m from 0.4 m below ground, crossarm across z at
// 8.05 m with three pin insulators topping out at 8.25 m (the wire
// attachment height used by the dressing), a telephone bracket at 6.6 m.
// With a transformer: a can transformer on a bracket at 5.8 m with bushings
// and fuse cut-outs.
function pole(far,transformer){
  const k=new Kit(),wood=C.body,arm=lin(0x5d4d3d);
  k.cyl([0,-.4,0],[0,8.5,0],.14,.1,far?4:8,wood,M.wood,{cap0:false});
  k.box([-.06,8.05,-1.05],[.06,8.17,1.05],arm,M.wood);
  if(far){
    if(transformer)k.cyl([.38,5.5,0],[.38,6.4,0],.28,.28,5,lin(0x8d9393),M.galv);
    return k;
  }
  // pole top cap and arm braces
  k.cyl([0,8.5,0],[0,8.56,0],.1,.06,8,lin(0x4a4642),M.metal,{cap0:false});
  for(const s of [-1,1])k.cyl([0,7.55,0],[0,8.06,s*.55],.022,.022,4,C.galv,M.galv,{smooth:false});
  // pin insulators
  for(const z of [-.9,0,.9]){
    if(z===0){k.cyl([0,8.5,0],[0,8.62,0],.035,.035,6,C.porcelain,M.porcelain);continue;}
    k.cyl([0,8.17,z],[0,8.2,z],.015,.015,4,C.galv,M.galv,{cap0:false,smooth:false});
    k.cyl([0,8.17,z],[0,8.25,z],.045,.03,7,C.insGlass,M.porcelain,{cap0:true});
  }
  // telephone bracket
  k.box([-.03,6.55,.08],[.03,6.62,.2],C.galv,M.galv);
  k.cyl([0,6.6,.15],[0,6.66,.15],.025,.025,5,C.porcelain,M.porcelain);
  // pole number plate and step bolts
  k.box([.1,2.4,-.05],[.105,2.55,.05],lin(0xd8d0b0),M.plate);
  if(transformer){
    const x=.45,can=lin(0x8d9393);
    k.box([.1,5.75,-.18],[.32,5.83,.18],C.galv,M.galv);
    k.cyl([x,5.4,0],[x,6.4,0],.3,.3,10,can,M.galv);
    k.cyl([x,6.4,0],[x,6.48,0],.3,.22,10,can,M.galv);
    for(const z of [-.12,.12])k.cyl([x,6.48,z],[x,6.72,z],.03,.022,6,C.porcelain,M.porcelain);
    // cooling fins as a ring of thin boxes
    for(let j=0;j<6;j++){
      const t=j/6*Math.PI*2+.3;
      k.obox([x+Math.cos(t)*.31,5.85,Math.sin(t)*.31],[.05,.7,.012],[0,-t,0],can,M.galv);
    }
    // fuse cut-outs on a small arm and drop leads
    k.box([-.05,7.4,-.6],[.05,7.48,.6],arm,M.wood);
    for(const z of [-.5,.5])k.obox([.02,7.25,z],[.04,.32,.04],[0,0,.25],C.porcelain,M.porcelain);
  }
  return k;
}
// Anchor plate for rock-fall netting: a square plate with a nut.
function anchor(far){
  const k=new Kit(),plate=lin(0x7d8384);
  k.box([-.15,0,-.15],[.15,.025,.15],plate,M.galv,{bottom:false});
  if(!far)k.cyl([0,.025,0],[0,.09,0],.03,.03,6,lin(0x6a6f70),M.galv,{cap0:false});
  return k;
}
// Boat trailer: drawbar, two rails, axle and wheels. Length 5 m.
function trailer(far){
  const k=new Kit(),steel=lin(0x55595b);
  k.box([-2.3,.36,-.62],[2.1,.44,-.52],steel,M.metal);
  k.box([-2.3,.36,.52],[2.1,.44,.62],steel,M.metal);
  k.box([2.1,.34,-.05],[3.1,.42,.05],steel,M.metal);
  if(far)return k;
  for(const x of [-1.6,-.2,1.2])k.box([x-.04,.33,-.62],[x+.04,.4,.62],steel,M.metal);
  for(const s of [-1,1])k.cyl([-.4,.25,s*.68],[-.4,.25,s*.86],.25,.25,10,C.tyre,M.tyre,{capCol:C.rimDark});
  k.box([-.45,.22,-.7],[-.35,.28,.7],steel,M.metal);
  for(const s of [-1,1])k.box([-.75,.5,s*.86-.1],[-.05,.54,s*.86+.1],steel,M.metal);
  k.box([3.0,.2,-.04],[3.08,.42,.04],steel,M.metal);
  return k;
}

// ------------------------------------------------------------ library
const BUILDERS={
  ...Object.fromEntries(Object.entries(VEHICLES).map(([m,v])=>[m,f=>buildVehicle(v,f)])),
  scooter:f=>bike(f,false),
  motorcycle:f=>bike(f,true),
  boat:f=>boat(f,false),
  kaiki:f=>boat(f,true),
  trailer:f=>trailer(f),
  umbrella:f=>umbrella(f,false),
  strawUmbrella:f=>umbrella(f,true),
  sunbed:f=>sunbed(f),
  bench:f=>bench(f),
  bin:f=>bin(f),
  bollard:f=>bollard(f),
  shelter:f=>shelter(f),
  kiosk:f=>kiosk(f),
  pole:f=>pole(f,false),
  transformer:f=>pole(f,true),
  anchor:f=>anchor(f),
};
export const MODELS=Object.keys(BUILDERS);
// Read by Tools/colliders.js for car-shaped contact boxes.
export const VEHICLE_SIZES=Object.fromEntries(Object.entries(VEHICLES).map(([k,v])=>[k,{length:v.L,width:2*v.hw,height:v.height}]));
VEHICLE_SIZES.scooter={length:1.75,width:.78,height:1.36};
VEHICLE_SIZES.motorcycle={length:2.04,width:.78,height:1.36};
// Fit a single rigid plane to the four tyre contacts (two for bikes).
// The axle midpoint can be offset from the model origin.
export function parkOnGround(item,ground){
  const {model,x,z,yaw}=item,v=VEHICLES[model];
  const [rear,front]=v?v.wheels.map(u=>u-v.L/2):model==='scooter'?[-.612,.612]:[-.71,.71];
  const track=v?v.hw-.12:0,c=Math.cos(yaw),s=Math.sin(yaw);
  const at=(u,k)=>ground(x+u*c-k*s,z+u*s+k*c);
  const fl=at(front,-track),fr=at(front,track),rl=at(rear,-track),rr=at(rear,track);
  if(![fl,fr,rl,rr].every(Number.isFinite))return null;
  const pitch=(fl+fr-rl-rr)/(2*(front-rear)),roll=track?(fr+rr-fl-rl)/(4*track):0;
  const twist=Math.abs(fl+rr-fr-rl)/4;
  if(twist>.065||Math.hypot(pitch,roll)>.2)return null;
  item.normal=norm([s*roll-c*pitch,1,-c*roll-s*pitch]);
  item.y=(fl+fr+rl+rr)/4-pitch*(front+rear)/2-.012-twist*.55;
  return item;
}

let library=null;
// {name: {near: Kit, far: Kit}}
export function propLibrary(){
  if(library)return library;
  library={};
  for(const [name,b] of Object.entries(BUILDERS))library[name]={near:b(false),far:b(true)};
  return library;
}
export function propTriangles(){
  return Object.fromEntries(Object.entries(propLibrary()).map(([k,v])=>[k,{near:v.near.triangles,far:v.far.triangles}]));
}

// ------------------------------------------------------------ material
const PROP_VERTEX=`
attribute vec3 prop;
attribute vec2 fleetUV;
varying vec2 vFleetUV;
varying vec3 vProp;
varying vec3 vPropWorld;
`;
const PROP_FRAGMENT=`
uniform sampler2D fleetMap;
varying vec2 vFleetUV;
varying vec3 vProp;
varying vec3 vPropWorld;
float propHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float propNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mix(propHash(i),propHash(i+vec3(1,0,0)),f.x),mix(propHash(i+vec3(0,1,0)),propHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(propHash(i+vec3(0,0,1)),propHash(i+vec3(1,0,1)),f.x),mix(propHash(i+vec3(0,1,1)),propHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
let material=null;
export function propMaterial(){
  if(material)return material;
  const m=new T.MeshPhysicalMaterial({name:'Props',vertexColors:true,roughness:.6,metalness:0,clearcoat:1,clearcoatRoughness:.135});
  m.envMapIntensity=.75;
  const atlas=typeof document==='undefined'?null:vehicleAtlas();
  m.onBeforeCompile=(s,renderer)=>{
    s.uniforms.fleetMap={value:atlas};
    s.vertexShader=PROP_VERTEX+s.vertexShader
      .replace('#include <color_vertex>',`
        vColor=vec3(1.);
        #ifdef USE_COLOR
          vColor*=color;
        #endif
        float propId=0.;
        #ifdef USE_BATCHING_COLOR
          propId=getIndirectIndex(gl_DrawID);
          vColor*=mix(vec3(1.),getBatchingColor(propId),prop.x);
        #endif
        vFleetUV=fleetUV;
        if(fleetUV.y>.25 && fleetUV.y<.3125){
          float plate=mod(propId,16.);
          vFleetUV+=vec2(.25*mod(plate,4.),.0625*floor(plate/4.));
        }
        // each instance has its own amount of dust
        vProp=vec3(prop.x,prop.y*(.25+.75*fract(sin(propId*12.9898+4.1)*43758.5453)),prop.z);`)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        {vec4 w=vec4(transformed,1.);
        #ifdef USE_BATCHING
          w=batchingMatrix*w;
        #endif
        vPropWorld=(modelMatrix*w).xyz;}`);
    s.fragmentShader=PROP_FRAGMENT+s.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        if(vFleetUV.x>0.) diffuseColor.rgb*=texture2D(fleetMap,vFleetUV).rgb;
        {float n=propNoise(vPropWorld*vec3(2.3,4.,2.3))*.6+propNoise(vPropWorld*11.)*.4;
         float dust=clamp(vProp.y*(.55+.9*n),0.,.85);
         diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.31,.24),dust*.28);}`)
      .replace('#include <lights_physical_fragment>',`
        #include <lights_physical_fragment>
        material.clearcoat=vProp.x*(1.-smoothstep(.3,.37,vProp.z))*.78;
        if(vProp.z<.1) material.clearcoat=.32;`)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(vProp.z,.95,clamp(vProp.y,0.,1.)*.6);`);
    // One instanced draw per prop model (Tools/batch-groups.js).
    groupedShader(s,renderer);
  };
  m.customProgramCacheKey=()=>'props-v2';
  material=m;
  return m;
}

// ------------------------------------------------------------ placement
// Items: {model, x, y, z, yaw, s (scale, default 1), color (hex or [r,g,b]
// linear), i (route index for chunking)}. Returns a Props object added to
// `group`: two BatchedMeshes (near and far) whose instances are switched on
// and off by route chunk from update(camera), which the renderer calls for
// every view (isLOD), like the flora.
// Vehicle chunks are 30 m of route split by a 30 m world cell, so a
// lot that runs back from the road switches row by row, not all at once.
export const PROP_BANDS={near:90,far:900,chunk:30,cell:60};
const PARKING_BANDS={near:48,far:480,chunk:15,cell:30};
export const propBands=it=>VEHICLE_SIZES[it.model]?PARKING_BANDS:PROP_BANDS;
export const propChunk=it=>{
  const bands=propBands(it),prefix=bands===PARKING_BANDS?'v':'';
  return it.i!=null
  ?prefix+Math.floor(it.i/bands.chunk)+':'+Math.floor(it.x/bands.cell)+','+Math.floor(it.z/bands.cell)
  :prefix+'g'+Math.floor(it.x/120)+','+Math.floor(it.z/120);
};
class PropsLOD extends T.Object3D{
  constructor(){
    super();this.name='Props';this.isLOD=true;this.autoUpdate=true;this.userData.ownShading=true;
    this.geometry=new T.BufferGeometry();this.geometry.setAttribute('position',new T.Float32BufferAttribute([],3));
    this.chunks=[];this.last=new T.Vector3(Infinity,0,0);this.nearRevision=0;
  }
  update(camera){
    const c=_eye.setFromMatrixPosition(camera.matrixWorld);
    // Mirrors and the probe sit at the car too; only a move of a metre or
    // more re-evaluates the chunks.
    if(c.distanceToSquared(this.last)<1)return;
    this.last.copy(c);
    for(const k of this.chunks){
      const b=k.box,dx=Math.max(b.min.x-c.x,0,c.x-b.max.x),dz=Math.max(b.min.z-c.z,0,c.z-b.max.z);
      const d=Math.hypot(dx,dz);
      const state=d<k.bands.near?1:d<k.bands.far?2:0;
      if(state===k.state)continue;
      if(state===1||k.state===1)this.nearRevision++;
      k.state=state;
      for(const [mesh,ids,on] of [[this.near,k.near,1],[this.far,k.far,2]])
        for(const id of ids)mesh.setVisibleAt(id,state===on);
    }
  }
}
const _eye=new T.Vector3();
const _q2=new T.Quaternion(),_up=new T.Vector3(0,1,0),_n=new T.Vector3();
const _m=new T.Matrix4(),_q=new T.Quaternion(),_e=new T.Euler(),_p=new T.Vector3(),_s=new T.Vector3(),_c=new T.Color();
// Alternate geometry in the same batch. A compressed front corner and
// buckled bonnet; the running gear and the contact transform stay put.
function dented(geo,size){
  const g=geo.clone(),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const f=smooth(.49,.98,x*2/size.length)*smooth(.21,.56,y)*smooth(-.63,.37,z/size.width);
    p.setXYZ(i,x-.315*f,y+f*(.073*Math.sin(21*x+6*z)-.06),z-.089*f);
  }
  g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

// Soft ambient occlusion under the near vehicles. One instanced draw per
// visible lot system. Read the actual batch transforms so a shoved vehicle
// takes its patch along, including when the camera is stationary.
function contactPatches(lod){
  const entries=[];
  lod.items.forEach(({model},id)=>{
    const size=VEHICLE_SIZES[model];
    if(size)entries.push([id,new T.Vector3(size.length*1.14,1,size.width*1.36)]);
  });
  if(!entries.length)return;
  const mat=new T.MeshBasicMaterial({name:'Parked shadow',color:0x101017,transparent:true,
    opacity:.64,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  mat.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 patchCoord;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npatchCoord=uv*2.-1.;');
    s.fragmentShader='varying vec2 patchCoord;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 q=abs(patchCoord);
      diffuseColor.a*=1.-smoothstep(.48,1.,length(q*q));
      #include <opaque_fragment>`);
  };
  const plane=new T.PlaneGeometry().rotateX(-Math.PI/2).translate(0,.044,0);
  const patches=new T.InstancedMesh(plane,mat,entries.length);
  patches.name='Parked contact';patches.frustumCulled=false;patches.userData.ownShading=true;
  const m=new T.Matrix4();
  let revision=-1,matrices=-1,count=0;
  patches.onBeforeRender=renderer=>{
    // The small mirror targets and cubemap do not resolve tyre patches.
    if(renderer.getRenderTarget()){patches.count=0;return;}
    // PropsLOD owns near membership. Three bumps the matrix texture's
    // version for every setMatrixAt, including collisions and restarts.
    const version=lod.near._matricesTexture.version;
    if(revision===lod.nearRevision&&matrices===version){patches.count=count;return;}
    revision=lod.nearRevision;matrices=version;
    let n=0;
    for(const [id,scale] of entries)if(lod.near.getVisibleAt(id)){
      lod.near.getMatrixAt(id,m);patches.setMatrixAt(n++,m.scale(scale));
    }
    patches.count=count=n;
    if(n){patches.instanceMatrix.clearUpdateRanges();patches.instanceMatrix.addUpdateRange(0,n*16);patches.instanceMatrix.needsUpdate=true;}
  };
  lod.add(patches);
}

export function plantProps(group,items,name='Props'){
  const lib=propLibrary(),mat=propMaterial();
  const used=[...new Set(items.map(it=>it.model))];
  const lod=new PropsLOD();lod.name=name;
  const geos={near:{},far:{}};
  for(const band of ['near','far'])for(const m of used)geos[band][m]=lib[m][band].geometry();
  const mk=band=>{
    let verts=0;
    for(const m of used)verts+=geos[band][m].attributes.position.count*(VEHICLE_SIZES[m]?2:1);
    const mesh=new T.BatchedMesh(Math.max(1,items.length),Math.max(3,verts),0,mat);
    mesh.name=`${name} ${band}`;
    const ids=Object.fromEntries(used.map(m=>[m,mesh.addGeometry(geos[band][m])]));
    const dents={};
    for(const m of used)if(VEHICLE_SIZES[m])dents[m]=mesh.addGeometry(dented(geos[band][m],VEHICLE_SIZES[m]));
    mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.ownShading=true;
    mesh.sortObjects=false;mesh.perObjectFrustumCulled=true;
    mesh.customDepthMaterial=groupedDepth();
    groupDraws(mesh);
    return {mesh,ids,dents};
  };
  const near=mk('near'),far=mk('far');
  const chunks=new Map();
  for(const it of items){
    _e.set(it.pitch??0,-(it.yaw??0),it.roll??0,'YXZ');_q.setFromEuler(_e);
    if(it.normal)_q.premultiply(_q2.setFromUnitVectors(_up,_n.set(...it.normal)));
    const s=it.s??1;
    _m.compose(_p.set(it.x,it.y,it.z),_q,_s.set(s,it.sy??s,s));
    const col=it.color==null?_c.setRGB(1,1,1):Array.isArray(it.color)?_c.setRGB(...it.color):_c.setHex(it.color);
    const key=propChunk(it);
    if(!chunks.has(key))chunks.set(key,{bands:propBands(it),near:[],far:[],box:new T.Box3(),state:-1});
    const ch=chunks.get(key);
    for(const [b,list] of [[near,ch.near],[far,ch.far]]){
      const id=b.mesh.addInstance(b.ids[it.model]);
      b.mesh.setMatrixAt(id,_m);b.mesh.setColorAt(id,col);b.mesh.setVisibleAt(id,false);
      list.push(id);
    }
    ch.box.expandByPoint(_p);
  }
  near.mesh.computeBoundingBox();near.mesh.computeBoundingSphere();
  far.mesh.computeBoundingBox();far.mesh.computeBoundingSphere();
  lod.near=near.mesh;lod.far=far.mesh;
  lod.chunks=[...chunks.values()];
  lod.add(near.mesh,far.mesh);
  lod.items=items;
  lod.setDented=(id,on=true)=>{
    const model=items[id]?.model;
    if(!VEHICLE_SIZES[model])return;
    for(const b of [near,far])b.mesh.setGeometryIdAt(id,(on?b.dents:b.ids)[model]);
  };
  contactPatches(lod);
  group.add(lod);
  return lod;
}

// ------------------------------------------------------------ netting
// Rock-fall netting draped on a slope. rows[i][j] are surface points
// [x, y, z] (already lifted off the ground by the caller); i runs along the
// road, j up the slope. u (metres along) and v (metres up) drive a
// procedural diamond mesh with support ropes that fades to an even grey
// sheen where the mesh is finer than a pixel.
export function nettingMesh(runs){
  const p=[],t=[],idx=[];
  for(const {rows,uv} of runs){
    const I=rows.length,J=rows[0].length,base=p.length/3;
    for(let i=0;i<I;i++)for(let j=0;j<J;j++){p.push(...rows[i][j]);t.push(...uv[i][j]);}
    for(let i=0;i<I-1;i++)for(let j=0;j<J-1;j++){
      const a=base+i*J+j,b=base+(i+1)*J+j,c=base+(i+1)*J+j+1,d=base+i*J+j+1;
      const ok=k=>Number.isFinite(p[k*3+1]);
      if(![a,b,c,d].every(ok))continue;
      idx.push(a,b,c,a,c,d);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(t,2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the net lies on the ground; make normals face up the open side
  const n=g.attributes.normal;
  for(let k=0;k<n.count;k++)if(n.getY(k)<0)n.setXYZ(k,-n.getX(k),-n.getY(k),-n.getZ(k));
  g.computeBoundingSphere();g.computeBoundingBox();
  const m=new T.MeshStandardMaterial({name:'Rockfall netting',color:0x8d908e,roughness:.6,metalness:.2,
    side:T.DoubleSide,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4});
  m.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
      {vec2 q=vUv;
       // diamond mesh, 0.3 m, from two diagonal families of wires
       vec2 d=vec2(q.x+q.y,q.x-q.y)/.3;
       vec2 w=fwidth(d);
       vec2 f=abs(fract(d)-.5);
       float wire=max(1.-smoothstep(.5-.06-w.x,.5-.06+w.x,.5-f.x+.0),1.-smoothstep(.5-.06-w.y,.5-.06+w.y,.5-f.y));
       // support ropes every 4 m along and 3 m up
       vec2 r=abs(fract(q/vec2(4.,3.))-.5)*vec2(4.,3.);
       vec2 rw=fwidth(q);
       float rope=max(1.-smoothstep(.02,.02+rw.x*1.5,r.x),1.-smoothstep(.02,.02+rw.y*1.5,r.y));
       // where the diamonds are below a pixel, fade to their mean coverage
       float px=max(w.x,w.y);
       float cover=mix(wire,.24,smoothstep(.25,.9,px));
       diffuseColor.a=max(cover*.8,rope*.85);
       diffuseColor.rgb*=mix(1.,.82,rope);
       if(diffuseColor.a<.04)discard;}
      #include <alphatest_fragment>`);
    s.vertexShader=s.vertexShader;
  };
  m.customProgramCacheKey=()=>'rockfall-net-v1';
  // uv attribute needs USE_UV: a tiny map-free trick is to enable it explicitly
  m.defines={USE_UV:''};
  // One pass for both faces (three.js would otherwise draw a transparent
  // double-sided mesh twice).
  m.forceSinglePass=true;
  const mesh=new T.Mesh(g,m);
  mesh.name='Rockfall netting';
  mesh.userData.ownShading=true;
  mesh.receiveShadow=true;mesh.castShadow=false;
  mesh.renderOrder=1;
  // Hidden beyond 800 m, where it is lost in the haze anyway.
  const lod=new NetLOD(mesh,g.boundingBox);
  return lod;
}
class NetLOD extends T.Object3D{
  constructor(mesh,box){
    super();this.name='Rockfall netting LOD';this.isLOD=true;this.autoUpdate=true;this.userData.ownShading=true;
    this.geometry=new T.BufferGeometry();this.geometry.setAttribute('position',new T.Float32BufferAttribute([],3));this.mesh=mesh;this.box=box;this.add(mesh);
  }
  update(camera){
    const c=_eye.setFromMatrixPosition(camera.matrixWorld),b=this.box;
    const dx=Math.max(b.min.x-c.x,0,c.x-b.max.x),dz=Math.max(b.min.z-c.z,0,c.z-b.max.z);
    this.mesh.visible=Math.hypot(dx,dz)<800;
  }
}
