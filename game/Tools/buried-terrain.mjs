// Pack time only. Certify one-metre squares inside an upward-facing sheet.
// A covered centre with no open or silhouette edge in the square means the
// entire square is covered. Keep the lowest possible cover for each square.
export function buriedTerrain(doc,{vertices:v,batches}){
 const cover=new Map(),key=(x,z)=>x*65536+z;
 for(const node of doc.getRoot().listNodes()){
  if(!node.getName().startsWith('Shore_Terrain_'))continue;
  const m=node.getWorldMatrix();
  for(const mesh of node.getMesh().listPrimitives()){
   const pos=mesh.getAttribute('POSITION'),idx=mesh.getIndices().getArray();
   const points=Array.from({length:pos.getCount()},(_,i)=>{
    const [x,y,z]=pos.getElement(i,[]);
    return [0,1,2].map(k=>x*m[k]+y*m[k+4]+z*m[k+8]+m[k+12]);
   });
   const cells=new Map(),edges=new Set(),n=points.length;
   function edge(a,b){
    if(!edges.delete(b*n+a))edges.add(a*n+b);
   }
   for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    const [x,y,z]=points[a],[u,h,w]=points[b],[s,l,t]=points[c];
    const det=(u-x)*(t-z)-(w-z)*(s-x);
    if(det>=0)continue;
    edge(a,b);edge(b,c);edge(c,a);
    // meetReturnBend lowers this part of the apron at runtime.
    const low=Math.max(x,u,s)>452&&Math.min(z,w,t)<-114?-Infinity:Math.min(y,h,l);
    for(let j=Math.floor(Math.min(x,u,s));j<=Math.max(x,u,s);j++)
     for(let k=Math.floor(Math.min(z,w,t));k<=Math.max(z,w,t);k++){
      const id=key(j,k),cell=cells.get(id)??{floor:Infinity,inside:false};
      const dx=j+.5-x,dz=k+.5-z;
      const r=(dx*(t-z)-dz*(s-x))/det,q=((u-x)*dz-(w-z)*dx)/det;
      if(r>=0&&q>=0&&r+q<=1)cell.inside=true;
      cell.floor=Math.min(cell.floor,low);
      cells.set(id,cell);
     }
   }
   // Leave a margin at every seam for position quantisation.
   for(const e of edges){
    const [x,,z]=points[Math.floor(e/n)],[u,,w]=points[e%n];
    for(let j=Math.floor(Math.min(x,u)-.05);j<=Math.max(x,u)+.05;j++)
     for(let k=Math.floor(Math.min(z,w)-.05);k<=Math.max(z,w)+.05;k++)cells.delete(key(j,k));
   }
   for(const [id,c] of cells)if(c.inside&&c.floor>0)cover.set(id,Math.max(cover.get(id)??0,c.floor));
  }
 }
 function buried(a,b,c){
  const top=Math.max(v[a+1],v[b+1],v[c+1])/100;
  if(top<=0||!v[a+1]||!v[b+1]||!v[c+1])return false;
  for(let x=Math.floor(Math.min(v[a],v[b],v[c])/100);x<=Math.max(v[a],v[b],v[c])/100;x++)
   for(let z=Math.floor(Math.min(v[a+2],v[b+2],v[c+2])/100);z<=Math.max(v[a+2],v[b+2],v[c+2])/100;z++)
    if(!(cover.get(key(x,z))>top+.15))return false;
  return true;
 }
 return batches.map(f=>{
  const hidden=[];
  for(let j=0;j<f.length;j+=3)if(buried(f[j]*5,f[j+1]*5,f[j+2]*5))hidden.push(j);
  return hidden;
 });
}
