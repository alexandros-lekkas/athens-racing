import * as T from 'three';

// Shared geometry helpers for the procedural road, its joins, gates and furniture.
// Stations are metres along the course, u is metres right of the route,
// h is metres above the route and d is metres forward along it.

export const CHUNK=512;   // stations (2 m samples) per spatial batch

export function smooth(x){
 x=Math.max(0,Math.min(1,x));
 return x*x*(3-2*x);
}

export function lerp(a,b,t){return a+(b-a)*t;}

// Interpolate a frame at any station. Fields are linear between samples.
export function frameAt(frames,s){
 const n=frames.length-1,k=Math.max(0,Math.min(n-1e-9,s/2)),i=Math.floor(k),t=k-i;
 const a=frames[i],b=frames[Math.min(n,i+1)],f={};
 for(const key in a)f[key]=typeof a[key]==='number'?a[key]+(b[key]-a[key])*t:a[key];
 return f;
}

export const location=(f,u,h,d=0)=>[f.x+u*f.rx+d*f.ry,f.z+h,f.y+u*f.ry-d*f.rx];

// Vertex-coloured triangle soup emitted as one mesh.
export function batch(material){
 const xyz=[],rgb=[],uv=[],indices=[];
 function point(p,c){xyz.push(p[0],p[1],p[2]);rgb.push(c[0],c[1],c[2]);}
 function quad(a,b,c,d,color){
  const k=xyz.length/3;
  point(a,color);point(b,color);point(c,color);point(d,color);
  indices.push(k,k+1,k+2,k,k+2,k+3);
 }
 // Horizontal quad, wound to face up whatever the order of its corners.
 function flat(a,b,c,d,color){
  const ux=b[0]-a[0],uz=b[2]-a[2],vx=c[0]-a[0],vz=c[2]-a[2];
  if(uz*vx-ux*vz>=0)quad(a,b,c,d,color);else quad(a,d,c,b,color);
 }
 function tri(a,b,c,color){
  const k=xyz.length/3;
  point(a,color);point(b,color);point(c,color);
  indices.push(k,k+1,k+2);
 }
 function emit(parent,label,{shadow,flat}={}){
  if(!indices.length)return null;
  let g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  if(uv.length)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh=new T.Mesh(g,material);
  mesh.name=label;
  mesh.receiveShadow=true;
  mesh.castShadow=Boolean(shadow);
  parent.add(mesh);
  return mesh;
 }
 return {xyz,rgb,uv,indices,point,quad,flat,tri,emit,get empty(){return !indices.length;}};
}

// One batch per route chunk and material, so furniture adds no draw calls
// beyond the chunk meshes the camera already culls.
export function chunked(material){
 const chunks=new Map();
 function at(s){
  const k=Math.max(0,Math.floor(s/2/CHUNK));
  if(!chunks.has(k))chunks.set(k,batch(material));
  return chunks.get(k);
 }
 function emit(parent,label,options){
  const meshes=[];
  for(const [k,b] of [...chunks].sort((a,b)=>a[0]-b[0])){
   const m=b.emit(parent,label+' '+k*CHUNK*2,options);
   if(m)meshes.push(m);
   chunks.delete(k); // its lists are in the mesh now
  }
  return meshes;
 }
 return {at,emit,chunks};
}

// Closed box aligned to the local road frame.
export function box(q,f,u,h,d,width,height,depth,color){
 const c=[];
 for(const l of [-1,1])for(const k of [-1,1])for(const j of [-1,1])
  c.push(location(f,u+j*width/2,h+k*height/2,d+l*depth/2));
 for(const [a,b,e,g] of [[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]])
  q(c[a],c[b],c[e],c[g],color);
}

// Box between two arbitrary world points with a square section (struts, chords).
export function strut(q,a,b,size,color,up=[0,1,0]){
 const dir=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
 const len=Math.hypot(...dir)||1;
 const t=dir.map(v=>v/len);
 let side=[t[1]*up[2]-t[2]*up[1],t[2]*up[0]-t[0]*up[2],t[0]*up[1]-t[1]*up[0]];
 let sl=Math.hypot(...side);
 if(sl<1e-4){side=[1,0,0];sl=1;}
 side=side.map(v=>v/sl);
 const n=[t[1]*side[2]-t[2]*side[1],t[2]*side[0]-t[0]*side[2],t[0]*side[1]-t[1]*side[0]];
 const r=size/2;
 const ring=p=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>[0,1,2].map(k=>p[k]+r*(x*side[k]+y*n[k])));
 const A=ring(a),B=ring(b);
 for(let j=0;j<4;j++){
  const k=(j+1)%4;
  q(A[j],A[k],B[k],B[j],color);
 }
 q(A[3],A[2],A[1],A[0],color);
 q(B[0],B[1],B[2],B[3],color);
}

// Station and right offset of a world point (Three x, z), nearest route sample.
export function projector(points){
 const cell=24,grid=new Map();
 const key=(x,z)=>Math.floor(x/cell)*100003+Math.floor(z/cell);
 points.forEach(([x,z],i)=>{
  const k=key(x,z);
  if(!grid.has(k))grid.set(k,[]);
  grid.get(k).push(i);
 });
 return function project(x,z,reach=2){
  let best=Infinity,bi=-1;
  const cx=Math.floor(x/cell),cz=Math.floor(z/cell);
  for(let r=0;r<=reach&&bi<0;r++)for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++){
   if(Math.max(Math.abs(a),Math.abs(b))!==r)continue;
   const list=grid.get((cx+a)*100003+(cz+b));
   if(list)for(const i of list){
    const d=(points[i][0]-x)**2+(points[i][1]-z)**2;
    if(d<best){best=d;bi=i;}
   }
  }
  if(bi<0)return null;
  const i=bi,a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
  const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy),tx=dx/L,ty=dy/L;
  const px=x-points[i][0],pz=z-points[i][1];
  return {s:i*2+px*tx+pz*ty,u:-px*ty+pz*tx,i,distance:Math.sqrt(best)};
 };
}

// A small stroke font for gantry banners, kilometre plates and sign numerals.
// Glyphs are polylines on a 4 × 6 box, drawn as flat ribbons.
const arc=(cx,cy,rx,ry,a0,a1,n=8)=>Array.from({length:n+1},(_,j)=>{
 const a=(a0+(a1-a0)*j/n)*Math.PI/180;
 return [cx+rx*Math.cos(a),cy+ry*Math.sin(a)];
});
export const GLYPHS={
 G:[[...arc(2,3,2,3,40,360,14),[4,2.7],[2.3,2.7]]],
 O:[arc(2,3,2,3,0,360,16)],
 P:[[[0,0],[0,6],[2.6,6],...arc(2.6,4.5,1.4,1.5,90,-90).slice(1),[0,3]]],
 S:[[...arc(2,4.5,1.8,1.5,-10,180),...arc(2,1.5,1.8,1.5,90,-180).slice(1)]],
 T:[[[0,6],[4,6]],[[2,6],[2,0]]],
 A:[[[0,0],[2,6],[4,0]],[[.7,2.1],[3.3,2.1]]],
 R:[[[0,0],[0,6],[2.6,6],...arc(2.6,4.5,1.4,1.5,90,-90).slice(1),[0,3]],[[2.1,3],[4,0]]],
 F:[[[4,6],[0,6],[0,0]],[[0,3.2],[3,3.2]]],
 I:[[[2,0],[2,6]],[[1,6],[3,6]],[[1,0],[3,0]]],
 N:[[[0,0],[0,6],[4,0],[4,6]]],
 H:[[[0,0],[0,6]],[[4,0],[4,6]],[[0,3.1],[4,3.1]]],
 K:[[[0,0],[0,6]],[[4,6],[0,2.2]],[[1.4,3.4],[4,0]]],
 M:[[[0,0],[0,6],[2,2.6],[4,6],[4,0]]],
 0:[arc(2,3,2,3,0,360,16)],
 1:[[[.9,4.8],[2.4,6],[2.4,0]],[[1,0],[3.8,0]]],
 2:[[...arc(2,4.2,1.9,1.8,160,-30),[0,0],[4,0]]],
 3:[[...arc(2,4.5,1.8,1.5,150,-90),...arc(2,1.6,1.9,1.6,90,-150).slice(1)]],
 4:[[[3,0],[3,6],[0,1.8],[4,1.8]]],
 5:[[[3.8,6],[.4,6],[.1,3.4],...arc(2,2,2,2,125,-150).slice(1)]],
 6:[[...arc(2,4.2,1.9,1.8,40,180),...arc(2,1.9,2,1.9,180,540,14)]],
 7:[[[0,6],[4,6],[1.4,0]]],
 8:[arc(2,4.6,1.6,1.4,-90,270,12),arc(2,1.6,2,1.6,90,450,14)],
 9:[[...arc(2,4.1,2,1.9,0,360,14),...arc(2,1.8,1.9,1.8,0,-140)]],
};

// Lay text on a plane. place(x,y) maps glyph-box coordinates (metres) to world.
export function lettering(q,text,place,{height,weight,color,spacing=1.35,anchor=.5}){
 const scale=height/6,advance=4*scale*spacing;
 const total=text.length*advance-(advance-4*scale);
 let x0=-total*anchor;
 for(const ch of text){
  const strokes=GLYPHS[ch];
  if(strokes)for(const line of strokes){
   for(let j=0;j+1<line.length;j++){
    const [ax,ay]=line[j],[bx,by]=line[j+1];
    const dx=(bx-ax)*scale,dy=(by-ay)*scale,len=Math.hypot(dx,dy)||1;
    const nx=-dy/len*weight/2,ny=dx/len*weight/2;
    // Extend each segment by half the stroke so joints stay closed.
    const ex=dx/len*weight/2*.9,ey=dy/len*weight/2*.9;
    const A=[x0+ax*scale-ex,ay*scale-ey],B=[x0+bx*scale+ex,by*scale+ey];
    q(place(A[0]+nx,A[1]+ny),place(B[0]+nx,B[1]+ny),place(B[0]-nx,B[1]-ny),place(A[0]-nx,A[1]-ny),color);
   }
  }
  x0+=advance;
 }
}

// Upright tapered prism (cones, bollards): base centre p, radii r0 → r1.
export function taper(q,p,height,r0,r1,color,sides=8){
 const ring=(r,h)=>Array.from({length:sides},(_,k)=>{const a=k*2*Math.PI/sides;return [p[0]+r*Math.cos(a),p[1]+h,p[2]+r*Math.sin(a)];});
 const A=ring(r0,0),B=ring(r1,height);
 for(let k=0;k<sides;k++){const j=(k+1)%sides;q(A[k],B[k],B[j],A[j],color);}
 if(r1>0)for(let k=1;k+1<sides;k++)q(B[0],B[k+1],B[k],B[k],color);
}
// Traffic cone with a square foot and two reflective bands.
export function trafficCone(q,f,u,h,d=0){
 const orange=[.8,.22,.02],white=[.86,.86,.82],black=[.02,.02,.022];
 box(q,f,u,h+.02,d,.4,.04,.4,black);
 const p=location(f,u,h+.04,d);
 const H=.66,r=t=>.15-.12*t;
 const bands=[[0,.32,orange],[.32,.44,white],[.44,.56,orange],[.56,.66,white],[.66,1,orange]];
 for(const [a,b,c] of bands)taper(q,[p[0],p[1]+a*H,p[2]],(b-a)*H,r(a),r(b),c);
}
