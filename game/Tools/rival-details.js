// The parts of a rival Z4 (Tools/rival-cars.js) that mesh reduction ruins:
// round tyres, closed wheel arches, plates, roundels and badges. They are
// taken out of the car's mesh before it is reduced and drawn again here from
// a few flat triangles, placed on the car's own surface wherever the model
// puts it. The registration is invented: Greek numbers never start with 0.
const PLATE='TYX 0417';
// Each glyph: strokes on a unit box, x right, y up.
const GLYPHS={
 T:[[0,1,1,1],[.5,1,.5,0]],Y:[[0,1,.5,.5],[1,1,.5,.5],[.5,.5,.5,0]],X:[[0,0,1,1],[0,1,1,0]],
 Z:[[0,1,1,1],[1,1,0,0],[0,0,1,0]],M:[[0,0,0,1],[0,1,.5,.35],[.5,.35,1,1],[1,1,1,0]],
 i:[[.5,0,.5,.62],[.5,.88,.5,1]],
 0:[[0,0,0,1],[0,1,1,1],[1,1,1,0],[1,0,0,0]],1:[[.6,0,.6,1],[.6,1,.2,.75]],
 4:[[.75,0,.75,1],[.75,1,0,.3],[0,.3,1,.3]],7:[[0,1,1,1],[1,1,.35,0]],' ':[]
};
const WHITE=[.83,.84,.88],BLACK=[.006,.008,.012],BLUE=[.012,.113,.47],CHROME=[.67,.68,.70];
const SATIN=[.32,.1,0,1],GLOSS=[.18,.35,0,1],METAL=[.28,.7,0,1],RUBBER=[.64,0,0,1],DARK=[.002,.002,.003],DULL=[.9,0,0,.35];
// Where the model has them (metres; x forward, y up, z right). `end` is the
// side they face: 1 the nose, -1 the tail.
const REGIONS=[
 {kind:'plate',end:-1,x:-1.99,y:[.53,.675],z:[-.28,.28]},
 {kind:'plate',end:1,x:2.145,y:[.295,.44],z:[-.28,.28]},
 {kind:'roundel',end:-1,x:-2.05,y:[.745,.842],z:[-.05,.05]},
 {kind:'roundel',end:1,x:2.0,y:[.652,.712],z:[-.05,.05]},
 {kind:'Z4',end:-1,x:-2.02,y:[.776,.819],z:[-.40,-.12],metal:true},
 {kind:'M40i',end:-1,x:-2.02,y:[.776,.819],z:[.12,.40],metal:true}
];
const inside=(r,x,y,z)=>r.end*x>r.end*r.x&&y>r.y[0]&&y<r.y[1]&&z>r.z[0]&&z<r.z[1];
const TYRE=f=>f>.63&&f<.65; // Z4_Tire's roughness, on the wheels only

export function rivalDetails(Part,{body,cabin,wheels,hubs}){
 // Triangles of `index` the drawn parts below replace, left out.
 const keep=(index,test)=>{
  const out=new Uint32Array(index.length);let n=0;
  for(let k=0;k<index.length;k+=3){
   if(test(index[k])&&test(index[k+1])&&test(index[k+2]))continue;
   out[n++]=index[k];out[n++]=index[k+1];out[n++]=index[k+2];
  }
  return out.slice(0,n);
 };
 const at=(src,i)=>[src.position[3*i],src.position[3*i+1],src.position[3*i+2]];
 const region=i=>{
  const p=at(body,i);
  // Paint under the folded-roof cover: reduced, it pokes through the cover.
  if(body.tag[4*i]>.5)return p[1]>.84&&p[0]<-1.06&&p[0]>-1.43+.20*Math.abs(p[2])**3&&Math.abs(p[2])<.56?REGIONS.length:-1;
  if(body.tag[4*i+2]>.5)return -1; // lamps
  return REGIONS.findIndex(r=>inside(r,...p)&&(!r.metal||body.finish[4*i+1]>.4));
 };
 const regions=new Int8Array(body.position.length/3);
 const found=REGIONS.map(()=>[]);
 for(let i=0;i<regions.length;i++){const r=regions[i]=region(i);if(r>=0&&r<REGIONS.length)found[r].push(at(body,i));}

 // Flat triangles on a sheet fitted through the model's own part:
 // u runs to the reader's right, v up, both in metres from its middle.
 const tag=[0,0,0,0];
 function sheet(part,{end},points){
  let y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity;
  for(const [,y,z] of points){y0=Math.min(y0,y);y1=Math.max(y1,y);z0=Math.min(z0,z);z1=Math.max(z1,z);}
  const cy=(y0+y1)/2,cz=(z0+z1)/2,[a,b,c]=plane(points.map(([x,y,z])=>[y-cy,z-cz,x]));
  let proud=0;for(const [x,y,z] of points)proud=Math.max(proud,end*(x-a-b*(y-cy)-c*(z-cz)));
  const lift=Math.min(proud,.008),length=Math.hypot(1,b,c),normal=[end/length,-end*b/length,-end*c/length];
  const vertex=(u,v,tint,finish,out=0)=>{const z=-end*u;return part.vertex([a+b*v+c*z+end*(lift+out),cy+v,cz+z],normal,tint,finish,tag);};
  return {half:[(z1-z0)/2,(y1-y0)/2],vertex,
   quad(u0,v0,u1,v1,tint,finish,out){const q=[[u0,v0],[u1,v0],[u1,v1],[u0,v1]].map(p=>vertex(...p,tint,finish,out));part.indices.push(q[0],q[1],q[2],q[0],q[2],q[3]);},
   text(string,u0,v0,width,height,stroke,tint,finish,out,gap=.42,slant=0){
    const w=width/([...string].reduce((s,c)=>s+(c===' '||c==='i'?.45:1)+gap,-gap));let u=u0;
    for(const c of string){
     const wide=(c===' '||c==='i'?.45:1)*w;
     for(const [ax,ay,bx,by] of GLYPHS[c]){
      const p=(x,y)=>[u+stroke/2+x*(wide-stroke)+slant*y*height,v0+stroke/2+y*(height-stroke)],[x0,y0]=p(ax,ay),[x1,y1]=p(bx,by);
      const l=Math.hypot(x1-x0,y1-y0),dx=(x1-x0)/l*stroke/2,dy=(y1-y0)/l*stroke/2;
      const q=[[x0-dx+dy,y0-dy-dx],[x1+dx+dy,y1+dy-dx],[x1+dx-dy,y1+dy+dx],[x0-dx-dy,y0-dy+dx]].map(p=>vertex(...p,tint,finish,out));
      part.indices.push(q[0],q[1],q[2],q[0],q[2],q[3]);
     }
     u+=wide+gap*w;
    }
   }};
 }
 const marks=new Part(),plates=new Part(),named=new Part();
 REGIONS.forEach((r,j)=>{
  if(found[j].length<4)return;
  const on=sheet(marks,r,found[j]),[hw,hh]=on.half;
  if(r.kind==='plate'){
   const near=sheet(named,r,found[j]);
   for(const s of [on,near,sheet(plates,r,found[j])]){
    s.quad(-hw,-hh,hw,hh,BLACK,GLOSS,0);
    s.quad(-hw+.044,-hh+.005,hw-.005,hh-.005,WHITE,SATIN,.0015);
    s.quad(-hw+.005,-hh+.005,-hw+.044,hh-.005,BLUE,SATIN,.0015);
   }
   for(const s of [on,near])s.text(PLATE,-hw+.070,-hh+.022,2*hw-.095,2*hh-.044,.0105,BLACK,SATIN,.003);
  }else if(r.kind==='roundel'){
   const R=Math.max(hw,hh),S=20,fan=(radius,out,tint,finish)=>{
    for(let k=0;k<S;k++){
     const t=tint(k),a=2*Math.PI*k/S,b=2*Math.PI*(k+1)/S,sy=hh/R,sx=hw/R;
     marks.indices.push(on.vertex(0,0,t,finish,out),on.vertex(radius*Math.cos(a)*sx,radius*Math.sin(a)*sy,t,finish,out),on.vertex(radius*Math.cos(b)*sx,radius*Math.sin(b)*sy,t,finish,out));
    }
   };
   fan(R,0,()=>CHROME,METAL);fan(R*.93,.001,()=>BLACK,GLOSS);
   // Blue at the reader's upper left and lower right.
   fan(R*.60,.002,k=>Math.floor(4*k/S)%2?BLUE:WHITE,SATIN);
  }else on.text(r.kind,-hw,-hh,2*hw*.94,2*hh,.0085,CHROME,METAL,.001,.30,.18);
 });

 // Dark wheel houses, open to the wheel, so nothing shows past it.
 const liners=new Part(),S=12,R=.392;
 for(const h of hubs){
  const s=Math.sign(h.z)||1,ring=(z,inward)=>Array.from({length:S+1},(_,k)=>{
   const a=Math.PI*(1.12*k/S-.06),c=Math.cos(a),q=Math.sin(a);
   return liners.vertex([h.x+R*c,h.y+R*q,s*z],inward?[-c,-q,0]:[0,0,s],DARK,DULL,tag);
  });
  const outer=ring(.862,true),inner=ring(.50,true),wall=ring(.50,false),low=liners.vertex([h.x,h.y-.12,s*.50],[0,0,s],DARK,DULL,tag);
  for(let k=0;k<S;k++){
   const q=[outer[k],inner[k],inner[k+1],outer[k],inner[k+1],outer[k+1],low,wall[k],wall[k+1]];
   if(s>0)liners.indices.push(...q);
   else for(let i=0;i<9;i+=3)liners.indices.push(q[i],q[i+2],q[i+1]);
  }
 }

 // A tyre turned on a lathe to the model's own radius and width.
 function tyre(src,segments,hub){
  const part=new Part(),n=src.position.length/3;
  const hx=hub.x,hy=hub.y; // where the wheel turns, not the middle of its vertices
  let radius=0,rim=Infinity,z0=Infinity,z1=-Infinity,first=-1;
  for(let i=0;i<n;i++)if(TYRE(src.finish[4*i])){first=i;break;}
  if(first<0)return null;
  for(let i=0;i<n;i++)if(TYRE(src.finish[4*i])){
   const [x,y,z]=at(src,i),r=Math.hypot(x-hx,y-hy);
   radius=Math.max(radius,r);rim=Math.min(rim,r);z0=Math.min(z0,z);z1=Math.max(z1,z);
  }
  const s=Math.sign(z0+z1)||1,outer=(s>0?z1:z0)-s*.007,inner=s>0?z0:z1,tint=Array.from(src.tint.subarray(3*first,3*first+3)),own=Array.from(src.tag.subarray(4*first,4*first+4));
  // Radius, place across, and the normal's radial and outward parts.
  const profile=[[rim,outer-s*.012,.25,.97],[.6*rim+.4*radius,outer,.05,1],[radius-.013,outer-s*.006,.55,.83],[radius,outer-s*.026,1,.12],[radius,inner+s*.026,1,-.12],[radius-.02,inner,.5,-.86]];
  const rings=profile.map(([r,z,nr,nz])=>Array.from({length:segments},(_,k)=>{
   const a=2*Math.PI*k/segments,c=Math.cos(a),q=Math.sin(a),l=Math.hypot(nr,nz);
   return part.vertex([hx+r*c,hy+r*q,z],[nr*c/l,nr*q/l,s*nz/l],tint,RUBBER,own);
  }));
  for(let j=0;j+1<rings.length;j++)for(let k=0;k<segments;k++){
   const a=rings[j][k],b=rings[j][(k+1)%segments],c=rings[j+1][k],d=rings[j+1][(k+1)%segments];
   if(s>0)part.indices.push(a,c,b,b,c,d);else part.indices.push(a,b,c,b,d,c);
  }
  return part.seal();
 }
 return {
  // Near: the car's own badges stay, only the player's plate goes.
  unplated:index=>keep(index,i=>REGIONS[regions[i]]?.kind==='plate'),
  body:index=>keep(index,i=>regions[i]>=0),
  // Past the near level nobody sees the footwells: their triangles go to the seats and hoops.
  cabin:index=>keep(index,i=>cabin.position[3*i+1]<.66),
  wheel:(src,index)=>keep(index,i=>TYRE(src.finish[4*i])),
  tyres:segments=>wheels.map((w,i)=>tyre(w,segments,hubs[i])).filter(Boolean),
  marks:marks.seal(),named:named.seal(),plates:plates.seal(),liners:liners.seal()
 };
}

// Least squares x = a + b*y + c*z through [y,z,x] rows (y and z about their middle).
function plane(rows){
 let n=rows.length,y=0,z=0,x=0;
 for(const r of rows){y+=r[0];z+=r[1];x+=r[2];}
 y/=n;z/=n;x/=n;
 let yy=1e-9,yz=0,zz=1e-9,xy=0,xz=0;
 for(const r of rows){const u=r[0]-y,v=r[1]-z,w=r[2]-x;yy+=u*u;yz+=u*v;zz+=v*v;xy+=u*w;xz+=v*w;}
 const d=yy*zz-yz*yz||1e-9,b=(xy*zz-xz*yz)/d,c=(xz*yy-xy*yz)/d;
 return [x-b*y-c*z,b,c];
}
