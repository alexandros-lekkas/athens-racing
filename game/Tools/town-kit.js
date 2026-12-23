import * as T from 'three';

// Shared geometry kit for the Riviera town (Tools/course-town.js and its
// helpers): deterministic randomness, a merged-mesh builder with colour and
// glow per vertex, and plan-polygon utilities. Plan (x, y) is Three (X, Z).

// ------------------------------------------------------------ randomness

export function hash(...v){
  let h=0x811c9dc5;
  for(const x of v){h=Math.imul(h^Math.round(x*100),0x01000193);h^=h>>>13;}
  return h>>>0;
}
export function random(seed){
  let s=seed>>>0||1;
  const r=()=>{s=Math.imul(s^s>>>15,0x2c1b3c6d)+0x297a2d39>>>0;s^=s>>>12;return (s>>>0)/4294967296;};
  r.pick=a=>a[Math.floor(r()*a.length)];
  r.range=(a,b)=>a+(b-a)*r();
  r.chance=p=>r()<p;
  return r;
}

// ---------------------------------------------------------------- colours

export const lin=hex=>{const c=new T.Color(hex);return [c.r,c.g,c.b];};
export const scale=(c,k)=>c.map(v=>Math.min(1,v*k));
// Plaster: white, cream, pale grey, sand. Nothing saturated.
// Half of them lean cool: under the game's warm sun a neutral white reads as
// sand, and the whole town went one colour.
export const PLASTER=[0xf3f8ff,0xf6faff,0xfbf8f0,0xeef4fb,0xf2ecdc,0xeaf0f4,0xeef2f4,0xf3ead6,0xf6faff,0xf4efe2,0xffffff,0xf0f6fc].map(lin);
// About one block in four carries a coloured render: ochre, sand, salmon,
// pale blue-grey or terracotta, all sun-bleached.
export const RENDER=[0xeeddb8,0xe8cfa6,0xeccfb6,0xe4c6b0,0xdde5e5,0xe4e2d2,0xf0e6d0].map(lin);
// Solid balcony fronts and ground floors picked out in a second colour.
export const ACCENT=[0xc99a62,0xb9785a,0x8fa3a8,0xd6c39c,0xa7a68c,0xffffff,0xc7b7a2].map(lin);
export const VILLA=[0xf5faff,0xf8fbff,0xfaf7f0,0xf4eee2,0xeee4d0,0xf8f4ea].map(lin);
export const AWNING=[
  ['canvas',0xe8dfc4],['canvas',0xd8c39a],['canvas',0xc49a5a],['canvas',0x8d8b62],['canvas',0xb9a27a],
  ['stripe',0x62806a],['stripe',0x9a7a5e],['wide',0x6f8296],['wide',0xc8a058],['canvas',0x7a8460],
].map(([tile,hex])=>[tile,lin(hex)]);
export const CANOPY=[0x3f5a48,0xe6ddc8,0x6a4a40,0x3d4a5c,0xc9b58c].map(lin);
export const CARS=[0xe8e8e6,0xb8bcc0,0x55595e,0x2a2d31,0x8a2a26,0x34506e,0xd8d2c0].map(lin);
export const WHITE=[1,1,1],STEEL=[.55,.57,.6];
export const WARM=[1,.58,.26],COOL=[.55,.68,1],SHOP=[.85,.6,.34],SIGNLIGHT=[.27,.27,.25],NONE=[0,0,0];

// ------------------------------------------------------------ vector bits

export const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const UP=[0,1,0];

// --------------------------------------------------------- mesh builder

export class Builder{
  constructor(){this.v=0;this.k=0;this.cap=0;this.grow(8192);this.I=new Uint32Array(12288);}
  grow(cap){
    const resize=(a,n)=>{const b=new a.constructor(n);b.set(a);return b;};
    if(!this.cap){
      this.P=new Float32Array(cap*3);this.N=new Float32Array(cap*3);this.U=new Float32Array(cap*2);
      this.C=new Float32Array(cap*3);this.G=new Float32Array(cap*3);
    }else{
      this.P=resize(this.P,cap*3);this.N=resize(this.N,cap*3);this.U=resize(this.U,cap*2);
      this.C=resize(this.C,cap*3);this.G=resize(this.G,cap*3);
    }
    this.cap=cap;
  }
  get triangles(){return this.k/3;}
  index(a,b=-1,c,d,e,f){
    if(this.k+6>this.I.length){const g=new Uint32Array(this.I.length*2);g.set(this.I);this.I=g;}
    const I=this.I;
    I[this.k++]=a;
    if(b<0)return;
    I[this.k++]=b;I[this.k++]=c;I[this.k++]=d;I[this.k++]=e;I[this.k++]=f;
  }
  vertex(p,n,u,v,c,g){
    if(this.v>=this.cap)this.grow(this.cap*2);
    const k=this.v++,j=k*3,P=this.P,N=this.N,C=this.C,G=this.G;
    P[j]=p[0];P[j+1]=p[1];P[j+2]=p[2];N[j]=n[0];N[j+1]=n[1];N[j+2]=n[2];
    C[j]=c[0];C[j+1]=c[1];C[j+2]=c[2];G[j]=g[0];G[j+1]=g[1];G[j+2]=g[2];
    this.U[k*2]=u;this.U[k*2+1]=v;
    return k;
  }
  // Corners in order bottom-left, bottom-right, top-right, top-left as
  // seen from the front. uv = [u0,v0,u1,v1] or four explicit pairs.
  quad(a,b,c,d,uv,col=WHITE,glow=NONE){
    const ex=b[0]-a[0],ey=b[1]-a[1],ez=b[2]-a[2],fx=d[0]-a[0],fy=d[1]-a[1],fz=d[2]-a[2];
    let nx=ey*fz-ez*fy,ny=ez*fx-ex*fz,nz=ex*fy-ey*fx;
    const l=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if(l<1e-9)return;
    const n=[nx/l,ny/l,nz/l];
    const k=this.v;
    if(typeof uv[0]==='number'){
      this.vertex(a,n,uv[0],uv[1],col,glow);this.vertex(b,n,uv[2],uv[1],col,glow);
      this.vertex(c,n,uv[2],uv[3],col,glow);this.vertex(d,n,uv[0],uv[3],col,glow);
    }else{
      this.vertex(a,n,uv[0][0],uv[0][1],col,glow);this.vertex(b,n,uv[1][0],uv[1][1],col,glow);
      this.vertex(c,n,uv[2][0],uv[2][1],col,glow);this.vertex(d,n,uv[3][0],uv[3][1],col,glow);
    }
    this.index(k,k+1,k+2,k,k+2,k+3);
  }
  // One triangle with explicit uvs [[u,v]x3]; flips to face `up` when given.
  tri(a,b,c,uv,col=WHITE,glow=NONE){
    const ex=b[0]-a[0],ey=b[1]-a[1],ez=b[2]-a[2],fx=c[0]-a[0],fy=c[1]-a[1],fz=c[2]-a[2];
    let nx=ey*fz-ez*fy,ny=ez*fx-ex*fz,nz=ex*fy-ey*fx;
    const l=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if(l<1e-9)return;
    const n=[nx/l,ny/l,nz/l],k=this.v;
    const cols=Array.isArray(col[0])?col:[col,col,col];
    this.vertex(a,n,uv[0][0],uv[0][1],cols[0],glow);this.vertex(b,n,uv[1][0],uv[1][1],cols[1],glow);
    this.vertex(c,n,uv[2][0],uv[2][1],cols[2],glow);
    this.index(k);this.index(k+1);this.index(k+2);
  }
  // Quad with a colour and glow per corner (a, b, c, d as for quad).
  quad4(a,b,c,d,uv,cols,glows){
    const ex=b[0]-a[0],ey=b[1]-a[1],ez=b[2]-a[2],fx=d[0]-a[0],fy=d[1]-a[1],fz=d[2]-a[2];
    let nx=ey*fz-ez*fy,ny=ez*fx-ex*fz,nz=ex*fy-ey*fx;
    const l=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if(l<1e-9)return;
    const n=[nx/l,ny/l,nz/l],k=this.v,g=glows??[NONE,NONE,NONE,NONE];
    this.vertex(a,n,uv[0],uv[1],cols[0],g[0]);this.vertex(b,n,uv[2],uv[1],cols[1],g[1]);
    this.vertex(c,n,uv[2],uv[3],cols[2],g[2]);this.vertex(d,n,uv[0],uv[3],cols[3],g[3]);
    this.index(k,k+1,k+2,k,k+2,k+3);
  }
  // A rectangle centred at o facing n, u along its width, half sizes hu, hv.
  face(o,n,u,hu,hv,uv,col,glow){
    const v=cross(n,u),U=mul(u,hu),V=mul(v,hv);
    const a=add(add(o,mul(U,-1)),mul(V,-1)),b=add(add(o,U),mul(V,-1));
    this.quad(a,b,add(add(o,U),V),add(add(o,mul(U,-1)),V),uv,col,glow);
  }
  // Oriented box: centre o, unit horizontal axis x, half sizes. Faces get
  // uv.side, uv.top, uv.bottom, uv.front (+z), uv.back (-z).
  box(o,x,hx,hy,hz,uv,col,skip={}){
    const z=[-x[2],0,x[0]];
    const f=(k,n,u,hu,hv,t)=>{if(!skip[k]&&t)this.face(add(o,mul(n,k==='top'||k==='bottom'?hy:k==='front'||k==='back'?hz:hx)),n,u,hu,hv,t,col);};
    f('front',z,x,hx,hy,uv.front??uv.side);
    f('back',mul(z,-1),mul(x,-1),hx,hy,uv.back??uv.side);
    f('right',x,mul(z,-1),hz,hy,uv.side);
    f('left',mul(x,-1),z,hz,hy,uv.side);
    f('top',UP,x,hx,hz,uv.top??uv.side);
    f('bottom',[0,-1,0],x,hx,hz,uv.bottom??uv.side);
  }
  // Horizontal polygon (plan points [x,z]) at height y, with holes.
  polygon(outline,holes,y,up,uv,col=WHITE){
    const pts=[...outline,...holes.flat()];
    const tris=T.ShapeUtils.triangulateShape(outline.map(([x,z])=>new T.Vector2(x,z)),
      holes.map(h=>h.map(([x,z])=>new T.Vector2(x,z))));
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(const [x,z] of outline){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
    const s=Math.max(x1-x0,z1-z0,1),n=up?UP:[0,-1,0];
    for(let [a,b,c] of tris){
      const A=pts[a],B=pts[b],C=pts[c];
      const ny=(B[1]-A[1])*(C[0]-A[0])-(B[0]-A[0])*(C[1]-A[1]);
      if((ny>0)!==up)[b,c]=[c,b];
      for(const k of [a,b,c]){
        const [x,z]=pts[k];
        this.index(this.vertex([x,y,z],n,uv[0]+(uv[2]-uv[0])*(x-x0)/s,uv[1]+(uv[3]-uv[1])*(z-z0)/s,col,NONE));
      }
    }
  }
  // Closed prism along axis a (for tanks and rolled awnings).
  prism(o,a,r,len,sides,uv,col){
    const side=Math.abs(a[1])<.9?UP:[1,0,0];
    const e1=cross(a,side),l=Math.hypot(...e1),b=mul(e1,1/l),c=cross(a,b);
    const ring=k=>{const t=k/sides*Math.PI*2;return add(mul(b,Math.cos(t)*r),mul(c,Math.sin(t)*r));};
    const h=mul(a,len/2);
    for(let k=0;k<sides;k++){
      const p=ring(k),q=ring(k+1);
      const v0=uv[1]+(uv[3]-uv[1])*k/sides,v1=uv[1]+(uv[3]-uv[1])*(k+1)/sides;
      this.quad(add(add(o,mul(h,-1)),p),add(add(o,mul(h,-1)),q),add(add(o,h),q),add(add(o,h),p),
        [[uv[0],v0],[uv[0],v1],[uv[2],v1],[uv[2],v0]],col);
    }
  }
  geometry(origin){
    const g=new T.BufferGeometry(),n=this.v;
    const pos=new Float32Array(n*3);
    for(let k=0;k<n*3;k+=3){pos[k]=this.P[k]-origin[0];pos[k+1]=this.P[k+1]-origin[1];pos[k+2]=this.P[k+2]-origin[2];}
    // What casts the near sun shadow: walls, slabs, awnings, rails. Faces that
    // look straight up add nothing (the sides under them cast the same shape)
    // and parts under about half a metre square cost more than they show.
    // Whole figures (this.solid) are kept, or people would seem to float.
    const cast=[],P=this.P,I=this.I;
    for(let k=0;k<this.k;k+=3){
      const a=I[k]*3,b=I[k+1]*3,c=I[k+2]*3;
      const ex=P[b]-P[a],ey=P[b+1]-P[a+1],ez=P[b+2]-P[a+2],fx=P[c]-P[a],fy=P[c+1]-P[a+1],fz=P[c+2]-P[a+2];
      const nx=ey*fz-ez*fy,ny=ez*fx-ex*fz,nz=ex*fy-ey*fx,l=Math.hypot(nx,ny,nz);
      if(l>.42&&ny<.97*l||this.solid?.some(([p,q])=>k>=p&&k<q))cast.push(I[k],I[k+1],I[k+2]);
    }
    const normal=new Int8Array(n*3),col=new Uint8Array(n*3),glow=new Uint8Array(n*3);
    const byte=v=>v<=0?0:v>=1?255:Math.round(v*255);
    for(let k=0;k<n*3;k++){normal[k]=Math.round(this.N[k]*127);col[k]=byte(this.C[k]);glow[k]=byte(this.G[k]);}
    g.setAttribute('position',new T.BufferAttribute(pos,3));
    g.setAttribute('normal',new T.BufferAttribute(normal,3,true));
    g.setAttribute('uv',new T.BufferAttribute(this.U.slice(0,n*2),2));
    g.setAttribute('color',new T.BufferAttribute(col,3,true));
    g.setAttribute('glow',new T.BufferAttribute(glow,3,true));
    const index=this.I.slice(0,this.k);
    g.setIndex(new T.BufferAttribute(n>65535?index:Uint16Array.from(index),1));
    g.userData.cast=new T.BufferAttribute(n>65535?Uint32Array.from(cast):Uint16Array.from(cast),1);
    g.computeBoundingSphere();
    return g;
  }
}

// --------------------------------------------------------------- polygons

export function signedArea(o){
  let a=0;
  for(let j=0;j<o.length;j++){const p=o[j],q=o[(j+1)%o.length];a+=p[0]*q[1]-q[0]*p[1];}
  return a/2;
}
export function clean(outline){
  let o=outline.map(p=>[p[0],p[1]]);
  if(o.length>3&&Math.hypot(o[0][0]-o.at(-1)[0],o[0][1]-o.at(-1)[1])<.05)o.pop();
  for(let pass=0;pass<3;pass++){
    o=o.filter((p,j)=>{
      const a=o[(j+o.length-1)%o.length],b=o[(j+1)%o.length];
      const ux=p[0]-a[0],uz=p[1]-a[1],vx=b[0]-p[0],vz=b[1]-p[1];
      const lu=Math.hypot(ux,uz),lv=Math.hypot(vx,vz);
      if(lu<.4)return false;
      return Math.abs((ux*vz-uz*vx)/(lu*lv||1))>.035||(ux*vx+uz*vz)<0;
    });
  }
  // Outward normal of each edge (-tz, tx) needs clockwise order in plan.
  if(signedArea(o)>0)o.reverse();
  return o;
}
export function inside([x,z],o){
  let c=false;
  for(let j=0,k=o.length-1;j<o.length;k=j++){
    const [xa,za]=o[j],[xb,zb]=o[k];
    if((za>z)!==(zb>z)&&x<(xb-xa)*(z-za)/(zb-za)+xa)c=!c;
  }
  return c;
}
export function segmentsCross(a,b,c,d){
  const o=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
  return o(a,b,c)*o(a,b,d)<0&&o(c,d,a)*o(c,d,b)<0;
}
// Move every edge inward by r. Returns null when the result folds.
export function inset(o,r){
  const n=o.length,out=[];
  for(let j=0;j<n;j++){
    const a=o[(j+n-1)%n],p=o[j],b=o[(j+1)%n];
    const t1=norm2([p[0]-a[0],p[1]-a[1]]),t2=norm2([b[0]-p[0],b[1]-p[1]]);
    // Inward normals are (tz, -tx).
    const n1=[t1[1],-t1[0]],n2=[t2[1],-t2[0]];
    const m=norm2([n1[0]+n2[0],n1[1]+n2[1]]),c=m[0]*n1[0]+m[1]*n1[1];
    if(c<.35)return null;
    out.push([p[0]+m[0]*r/c,p[1]+m[1]*r/c]);
  }
  for(let j=0;j<n;j++){
    const e=[o[(j+1)%n][0]-o[j][0],o[(j+1)%n][1]-o[j][1]],f=[out[(j+1)%n][0]-out[j][0],out[(j+1)%n][1]-out[j][1]];
    if(e[0]*f[0]+e[1]*f[1]<=0)return null;
    if(!inside(out[j],o))return null;
  }
  for(let j=0;j<n;j++)for(let k=j+2;k<n;k++){
    if(j===0&&k===n-1)continue;
    if(segmentsCross(out[j],out[(j+1)%n],out[k],out[(k+1)%n]))return null;
  }
  if(Math.abs(signedArea(out))<Math.abs(signedArea(o))*.3)return null;
  return out;
}
export function norm2(v){const l=Math.hypot(v[0],v[1])||1;return [v[0]/l,v[1]/l];}

export function segDist(p,a,b){
  const ex=b[0]-a[0],ez=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((p[0]-a[0])*ex+(p[1]-a[1])*ez)/(ex*ex+ez*ez||1)));
  return Math.hypot(a[0]+ex*t-p[0],a[1]+ez*t-p[1]);
}

// Move every edge outward by r with capped mitres. Null when it folds.
export function outset(o,r){
  const n=o.length,out=[];
  for(let j=0;j<n;j++){
    const a=o[(j+n-1)%n],p=o[j],b=o[(j+1)%n];
    const t1=norm2([p[0]-a[0],p[1]-a[1]]),t2=norm2([b[0]-p[0],b[1]-p[1]]);
    const n1=[-t1[1],t1[0]],n2=[-t2[1],t2[0]];
    const m=norm2([n1[0]+n2[0],n1[1]+n2[1]]),c=Math.max(.55,m[0]*n1[0]+m[1]*n1[1]);
    out.push([p[0]+m[0]*r/c,p[1]+m[1]*r/c]);
  }
  for(let j=0;j<n;j++){
    const e=[o[(j+1)%n][0]-o[j][0],o[(j+1)%n][1]-o[j][1]],f=[out[(j+1)%n][0]-out[j][0],out[(j+1)%n][1]-out[j][1]];
    if(e[0]*f[0]+e[1]*f[1]<=0)return null;
  }
  for(let j=0;j<n;j++)for(let k=j+2;k<n;k++){
    if(j===0&&k===n-1)continue;
    if(segmentsCross(out[j],out[(j+1)%n],out[k],out[(k+1)%n]))return null;
  }
  return out;
}

