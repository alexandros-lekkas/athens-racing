// Solid shapes from what is drawn. A thing's triangles are cut to the height a
// car meets (Band) and their plan is covered with boxes and circles that keep
// to it within a few centimetres (fitPlan): one box for a wall, several for an
// L, a U or a bend, a circle for a pot or a post. Tools/colliders.js uses it for
// everything that has no exact footprint of its own; the result is worked out
// at pack time (Tools/bake.js), so the page only reads it.

// A car's body over the ground: the sill to the roof.
export const BAND={lo:.1,hi:1.4};
// Lower than this a wheel rolls over it (contact.js KERB.tall).
export const STEP=.25;

// Plan segments [x0, z0, x1, z1] of triangles inside the band over `ground`.
export class Band{
  constructor(ground,{lo=BAND.lo,hi=BAND.hi}={}){this.ground=ground;this.lo=lo;this.hi=hi;this.a=[];this.b=[];this.clear();}
  clear(){this.segs=[];this.top=-Infinity;return this;}
  // Corners p, q, r as [x, y, z].
  triangle(p,q,r){
    const g=this.ground,P=[p,q,r].map(v=>[v[0],v[2],v[1]-g(v[0],v[2])]);
    const top=Math.max(P[0][2],P[1][2],P[2][2]);
    if(top>this.top)this.top=top;
    if(top<this.lo||Math.min(P[0][2],P[1][2],P[2][2])>this.hi)return;
    const c=cut(cut(P,this.lo,1),this.hi,-1),n=c.length;
    if(n<2)return;
    let area=0,far=0,fi=0,fj=1;
    for(let i=0;i<n;i++){
      const s=c[i],t=c[(i+1)%n];area+=s[0]*t[1]-t[0]*s[1];
      for(let j=i+1;j<n;j++){const d=Math.hypot(s[0]-c[j][0],s[1]-c[j][1]);if(d>far){far=d;fi=i;fj=j;}}
    }
    // An upright face is one line in plan.
    if(Math.abs(area)<far*.01)this.segs.push([c[fi][0],c[fi][1],c[fj][0],c[fj][1]]);
    else for(let i=0;i<n;i++){const s=c[i],t=c[(i+1)%n];this.segs.push([s[0],s[1],t[0],t[1]]);}
  }
}
function cut(poly,h,side){
  const out=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=side*(a[2]-h),db=side*(b[2]-h);
    if(da>=0)out.push(a);
    if(da>=0!==db>=0){const t=da/(da-db);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,h]);}
  }
  return out;
}

export function hullOf(points){
  const p=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const turn=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const half=list=>{const h=[];for(const q of list){while(h.length>1&&turn(h[h.length-2],h[h.length-1],q)<=1e-9)h.pop();h.push(q);}h.pop();return h;};
  const h=[...half(p),...half(p.reverse())];
  return h.length?h:[points[0]];
}
// The smallest rectangle round a hull: {x, y, c, s, hl, hw}, hl along (c, s).
function rectOf(hull){
  let best=null;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const c=l>1e-6?(b[0]-a[0])/l:1,s=l>1e-6?(b[1]-a[1])/l:0;
    let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
    for(const [x,y] of hull){const u=x*c+y*s,v=-x*s+y*c;if(u<u0)u0=u;if(u>u1)u1=u;if(v<v0)v0=v;if(v>v1)v1=v;}
    const area=(u1-u0+.02)*(v1-v0+.02);
    if(!best||area<best.area-1e-9)best={area,c,s,u0,u1,v0,v1};
  }
  let {c,s,u0,u1,v0,v1}=best;
  const u=(u0+u1)/2,v=(v0+v1)/2,x=u*c-v*s,y=u*s+v*c;
  let hl=(u1-u0)/2,hw=(v1-v0)/2;
  if(hw>hl){[hl,hw]=[hw,hl];[c,s]=[-s,c];}
  return {x,y,c,s,hl,hw,r:0,area:best.area};
}
const near2=(segs,x,y,limit)=>{
  let best=Infinity;
  for(const [ax,ay,bx,by] of segs){
    const dx=bx-ax,dy=by-ay,q=dx*dx+dy*dy,t=q?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/q)):0;
    const ex=ax+dx*t-x,ey=ay+dy*t-y,d=ex*ex+ey*ey;
    if(d<best){best=d;if(d<limit)return d;}
  }
  return best;
};
// How far the shape's outline stands off the drawn plan, at its worst.
function excess(shape,segs,enough){
  let worst=0;const limit=enough*enough;
  const test=(x,y)=>{const d=near2(segs,x,y,limit);if(d>worst)worst=d;};
  if(shape.r){for(let k=0;k<16;k++)test(shape.x+shape.r*Math.cos(k*Math.PI/8),shape.y+shape.r*Math.sin(k*Math.PI/8));return Math.sqrt(worst);}
  const {x,y,c,s,hl,hw}=shape,step=Math.max(.08,hl/16),n=Math.max(1,Math.ceil(2*hl/step)),m=Math.max(1,Math.ceil(2*hw/step));
  for(let k=0;k<=n;k++)for(const w of [-hw,hw]){const u=-hl+2*hl*k/n;test(x+u*c-w*s,y+u*s+w*c);}
  // An end too narrow to drive into may be open: a wall in stretches has none drawn between them.
  if(hw>.3)for(let k=1;k<m;k++)for(const u of [-hl,hl]){const w=-hw+2*hw*k/m;test(x+u*c-w*s,y+u*s+w*c);}
  return Math.sqrt(worst);
}
const ends=segs=>{const p=[];for(const s of segs)p.push([s[0],s[1]],[s[2],s[3]]);return p;};
// The two sides of a line u = at in the frame (c, s).
function split(segs,c,s,at){
  const lo=[],hi=[];
  for(const q of segs){
    const a=q[0]*c+q[1]*s-at,b=q[2]*c+q[3]*s-at;
    if(a<=1e-6&&b<=1e-6)lo.push(q);
    else if(a>=-1e-6&&b>=-1e-6)hi.push(q);
    else{const t=a/(a-b),x=q[0]+(q[2]-q[0])*t,y=q[1]+(q[3]-q[1])*t;(a<0?lo:hi).push([q[0],q[1],x,y]);(a<0?hi:lo).push([x,y,q[2],q[3]]);}
  }
  return [lo,hi];
}
// Boxes and circles over the plan of one thing. `tol`: how far an outline may
// stand off the drawing; `fill`: a gap narrower than this is no way in.
export function fitPlan(segs,{tol=.045,depth=7,round=true}={}){
  if(!segs.length)return [];
  const hull=hullOf(ends(segs)),rect=rectOf(hull);
  // A long run in halves first, down to lengths where a bend shows.
  if(rect.hl>2.4){
    const [lo,hi]=split(segs,rect.c,rect.s,rect.x*rect.c+rect.y*rect.s);
    if(lo.length&&hi.length)return [...fitPlan(lo,{tol,depth,round}),...fitPlan(hi,{tol,depth,round})];
  }
  const err=excess(rect,segs,tol*.5);
  if(err<=tol||rect.hl<.05)return [rect];
  if(round&&rect.hl<1.6&&rect.hw>.6*rect.hl){
    const r=(rect.hl+rect.hw)/2,disc={...rect,r,hl:0,hw:0,c:1,s:0};
    const out=Math.max(...hull.map(([x,y])=>Math.hypot(x-disc.x,y-disc.y)))-r;
    if(out<=tol&&excess(disc,segs,tol*.5)<=tol)return [disc];
  }
  if(!depth)return [rect];
  // Where to cut: the drawing's own corners, and even steps on a long bend.
  let best=null;
  for(const [c,s,half] of [[rect.c,rect.s,rect.hl],[-rect.s,rect.c,rect.hw]]){
    if(half<.06)continue;
    const mid=rect.x*c+rect.y*s,at=new Set();
    for(let k=1;k<8;k++)at.add(+(half*(k/4-1)).toFixed(3));
    const u=hull.length<40&&segs.length<400?ends(segs).map(p=>+(p[0]*c+p[1]*s-mid).toFixed(2)):[];
    const each=[...new Set(u)].sort((a,b)=>a-b);
    for(let k=0;k<each.length;k+=Math.max(1,Math.floor(each.length/14)))at.add(each[k]);
    for(const a of at){
      if(Math.abs(a)>half-.03)continue;
      const [lo,hi]=split(segs,c,s,mid+a);
      if(!lo.length||!hi.length)continue;
      const L=rectOf(hullOf(ends(lo))),H=rectOf(hullOf(ends(hi)));
      const score=L.area+H.area+.002*Math.abs(a)/half;
      if(!best||score<best.score)best={score,lo,hi};
    }
  }
  if(!best)return [rect];
  if(best.score>rect.area*.97){
    // No cut saves room, but the box stands well off the drawing (posts at its corners, a hollow): halves.
    if(excess(rect,segs,tol*.5)<=Math.max(.1,tol*1.5))return [rect];
    const [lo,hi]=split(segs,rect.c,rect.s,rect.x*rect.c+rect.y*rect.s);
    if(!lo.length||!hi.length)return [rect];
    best={lo,hi};
  }
  const o={tol,depth:depth-1,round};
  return [...fitPlan(best.lo,o),...fitPlan(best.hi,o)];
}
// Boxes that carry on from each other: neither's end is an edge to catch on.
// Bit 1 the start of the box (against its direction), bit 2 the far end.
export function seams(shapes){
  for(const a of shapes)a.seam=0;
  for(let i=0;i<shapes.length;i++)for(let j=i+1;j<shapes.length;j++){
    const a=shapes[i],b=shapes[j];
    if(a.r||b.r||a.hl<a.hw||b.hl<b.hw||Math.abs(a.c*b.c+a.s*b.s)<.7||Math.abs(a.hw-b.hw)>.06)continue;
    for(const d of [-1,1])for(const e of [-1,1]){
      if(Math.hypot(a.x+d*a.hl*a.c-b.x-e*b.hl*b.c,a.y+d*a.hl*a.s-b.y-e*b.hl*b.s)>.12)continue;
      a.seam|=d<0?1:2;b.seam|=e<0?1:2;
    }
  }
  return shapes;
}
// The connected pieces of an indexed mesh between two index positions: lists of
// first-index-of-triangle. Corners within 5 mm are one.
export function piecesOf(pos,idx,i0,i1,keep=null){
  const ids=new Map(),own=new Map(),up=[];
  const root=a=>{while(up[a]!==a){up[a]=up[up[a]];a=up[a];}return a;};
  const id=v=>{
    let k=own.get(v);if(k!==undefined)return k;
    const key=Math.round(pos[v*3]*200)+','+Math.round(pos[v*3+1]*200)+','+Math.round(pos[v*3+2]*200);
    k=ids.get(key);if(k===undefined){k=up.length;up.push(k);ids.set(key,k);}
    own.set(v,k);return k;
  };
  const list=[];
  for(let t=i0;t<i1;t+=3){
    if(keep&&!keep(idx[t],idx[t+1],idx[t+2]))continue;
    const a=root(id(idx[t])),b=root(id(idx[t+1]));if(a!==b)up[a]=b;
    const c=root(id(idx[t+2])),d=root(b);if(c!==d)up[c]=d;
    list.push(t);
  }
  const out=new Map();
  for(const t of list){const r=root(own.get(idx[t]));let l=out.get(r);if(!l)out.set(r,l=[]);l.push(t);}
  return [...out.values()];
}
