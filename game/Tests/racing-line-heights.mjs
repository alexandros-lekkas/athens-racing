// Racing line diagnosis (not part of npm test): how far the drawn road
// surface under the line sits from the route height the ribbon uses.
//   node Tests/racing-line-heights.mjs [station,...]
import {launch,openGame} from './racing-line-page.mjs';
const browser=await launch(),errors=[];
const {page}=await openGame(browser,{store:{'vouliagmeni.settings.v1':{line:'on',light:'day'}},hash:'&chase',errors});
const stations=(process.argv[2]??'300,560,700,1200,1300,1380,1420,1500,2500,4000').split(',').map(Number);
const out=await page.evaluate(stations=>{
  const {scene,drive}=__debug,line=__debug.game.aids.line;
  const T={Raycaster:null};
  // Three's classes through objects already in the scene.
  const ray=new (scene.getObjectByName('Racing line').geometry.boundingSphere?.constructor??Object)();
  void ray;
  const Vec=__debug.camera.position.constructor;
  const meshes=[];scene.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh&&!o.isBatchedMesh&&o.name!=='Racing line'&&o.visible!==false&&o.geometry?.attributes?.position)meshes.push(o);});
  // A minimal downward ray against triangles near (x, z), per mesh, using bounds first.
  const a=new Vec(),b=new Vec(),c=new Vec(),inv=[];
  for(const m of meshes){m.updateWorldMatrix(true,false);if(!m.geometry.boundingBox)m.geometry.computeBoundingBox();const bb=m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);inv.push(bb);}
  function hits(x,z){
    const res=[];
    meshes.forEach((m,mi)=>{
      const bb=inv[mi];if(x<bb.min.x||x>bb.max.x||z<bb.min.z||z>bb.max.z)return;
      const g=m.geometry,P=g.attributes.position,I=g.index,n=I?I.count:P.count;
      for(let t=0;t<n;t+=3){
        const i0=I?I.getX(t):t,i1=I?I.getX(t+1):t+1,i2=I?I.getX(t+2):t+2;
        a.fromBufferAttribute(P,i0).applyMatrix4(m.matrixWorld);b.fromBufferAttribute(P,i1).applyMatrix4(m.matrixWorld);c.fromBufferAttribute(P,i2).applyMatrix4(m.matrixWorld);
        const d=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);if(Math.abs(d)<1e-9)continue;
        const l1=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/d,l2=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/d,l3=1-l1-l2;
        if(l1<-1e-6||l2<-1e-6||l3<-1e-6)continue;
        res.push({name:m.name||m.parent?.name,mat:m.material?.name,y:+(l1*a.y+l2*b.y+l3*c.y).toFixed(3),tris:n/3});
      }
    });
    return res.sort((p,q)=>q.y-p.y).slice(0,3);
  }
  return stations.map(s=>{
    const f=drive.at(s),L=line.at(s,{}),sn=Math.sin(f.yaw),cs=Math.cos(f.yaw);
    const row={s,offset:+L.offset.toFixed(2),routeZ:+f.z.toFixed(3)};
    for(const du of [-.4,0,.4]){
      const u=L.offset+du,x=f.x-sn*u,y=f.y+cs*u;
      const h=hits(x,y).filter(h=>h.y<f.z+1.5);
      row['u'+du]=h.map(h=>`${h.name}|${h.mat}|${(h.y-f.z).toFixed(3)}|${h.tris}`).join(' ; ');
    }
    return row;
  });
},stations);
for(const r of out)console.log(JSON.stringify(r));
await browser.close();
console.log(errors.length?'errors:\n'+errors.join('\n'):'no page errors');
