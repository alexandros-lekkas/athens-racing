import {buildTownSteps,claimFrontage} from './course-town.js';
import {drain} from './steps.js';
import * as T from 'three';
import townData from '../Content/Town.json' with {type:'json'};
import {groundAt} from './course-terrain.js';
import {courseFlora} from './course-flora.js';
import {streetClaims} from './course-street.js';

// performance round 4: a generator for the loading page's slices (Tools/steps.js).
export function courseScenery(road,course){return drain(courseScenerySteps(road,course));}
export function* courseScenerySteps(road,course) {
  // Keep trees and roadside props off the building lots and terraces.
  claimFrontage(course);
  const town=yield* buildTownSteps(road,course);
  yield;
  const lots=town.buildings.map(b=>b.lot);
  // Contact lane: the town's building outlines, and each placed thing with
  // its instance parts (Tools/colliders.js, Tools/debris.js).
  const placed=[];
  let kind='',pending=[];
  road.userData.scenery={town,placed};
  const {points,shore}=course;
  // Audited street (Content/street): its lamps, chevrons, stops and kiosks win.
  const street=streetClaims(course);
  let seed=9384;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const pick=a=>a[Math.floor(rand()*a.length)];
  const geo=[new T.BoxGeometry(),new T.CylinderGeometry(.36,.54,1,6,1,true),new T.IcosahedronGeometry(1,0)];
  // Break the regular facets of the crown clusters and shade their undersides.
  const crown=geo[2],pos=crown.attributes.position,colors=[];
  for(let j=0;j<pos.count;j++){
    const x=pos.getX(j),y=pos.getY(j),z=pos.getZ(j);
    const r=1+.18*Math.sin(x*17+y*5+z*11);
    pos.setXYZ(j,x*r,y*r,z*r);
    const light=.83+y*.28;
    colors.push(light,light,light);
  }
  crown.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const mat=new T.MeshStandardMaterial({roughness:.92});
  mat.name='Attica_Course scenery';
  const foliage=mat.clone();
  foliage.vertexColors=true;
  // A tile of small overlapping leaf shadows breaks up large, flat crown
  // facets. Generate once and mipmap it so the flecks resolve at speed.
  const size=128,pixels=new Uint8Array(size*size*4);
  for(let j=0;j<size*size;j++){
    const x=j%size,y=j>>7;
    const patch=Math.sin(x*.49+Math.cos(y*.41)*2)+Math.sin(y*.64+Math.cos(x*.27));
    const detail=Math.sin(j*74.913)*.17;
    const value=Math.min(255,201+patch*24+detail*255);
    pixels.set([value,value,value,255],j*4);
  }
  foliage.map=new T.DataTexture(pixels,size,size);
  foliage.map.wrapS=foliage.map.wrapT=T.RepeatWrapping;
  foliage.map.repeat.set(2,1);
  foliage.map.generateMipmaps=true;
  foliage.map.minFilter=T.LinearMipmapLinearFilter;
  foliage.map.magFilter=T.LinearFilter;
  foliage.map.needsUpdate=true;
  const obj=new T.Object3D(), tint=new T.Color();
  const batches=geo.map(()=>[]);
  // Bound batches spatially for frustum culling on the 11 km route.
  function flush(){
    batches.forEach((items,k)=>{
      if(!items.length)return;
      const mesh=new T.InstancedMesh(geo[k],k===2?foliage:mat,items.length);
      items.forEach(([matrix,color],j)=>{
        mesh.setMatrixAt(j,matrix);
        mesh.setColorAt(j,tint.setHex(color));
      });
      mesh.computeBoundingSphere();
      road.add(mesh);
      for(const rec of pending)for(const part of rec.parts)if(part[0]===k&&!part[2])part[2]=mesh;
      items.length=0;
    });
    pending=[];
  }
  const edge=points.map(p=>Math.max(3.5,p[3]*3.25+p[4]));
  // Offset curves can fold back across another turn or a widening median.
  const grid=new Map();
  const key=(x,z)=>Math.floor(x/32)*65536+Math.floor(z/32);
  points.forEach(([x,z],i)=>{
    const k=key(x,z);
    if(!grid.has(k))grid.set(k,[]);
    grid.get(k).push(i);
  });
  function clear(x,z,r){
    for(let a=-32;a<=32;a+=32)for(let b=-32;b<=32;b+=32){
      const cell=grid.get(key(x+a,z+b));
      if(cell)for(const j of cell){
        const p=points[j];
        if((x-p[0])**2+(z-p[1])**2<(edge[j]+r)**2)return false;
      }
    }
    return true;
  }
  // Trees, shrubs, palms and ground cover live in course-flora.js.
  const stops=new Map(),blocks=new Map();
  for(const [s,u] of townData.stops)stops.set(Math.round(s/2),u);
  for(const outline of lots){
    const xs=outline.map(p=>p[0]),zs=outline.map(p=>p[1]);
    const box=[Math.min(...xs)-2,Math.max(...xs)+2,Math.min(...zs)-2,Math.max(...zs)+2];
    for(let a=box[0];a<=box[1]+32;a+=32)for(let b=box[2];b<=box[3]+32;b+=32){
      const id=key(a,b);
      if(!blocks.has(id))blocks.set(id,[]);
      blocks.get(id).push(box);
    }
  }
  for(let i=0;i<points.length;i++){
    if(i%390===0)flush();
    if(i>=310&&i<=722)continue;
    const s=i*2,[x,z]=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const yaw=Math.atan2(b[1]-a[1],b[0]-a[0]);
    const c=Math.cos(yaw),t=Math.sin(yaw);
    const town=s>=3964&&s<5545, beach=s<1208;
    const cove=(s>=2233&&s<3298)||(s>=9903&&s<10796);
    function place(d,clearance,make,plant=false,X=x-t*d,Z=z+c*d){
      if(d+clearance>shore[i])return;

      if(!clear(X,Z,clearance))return;
      const surface={};
      const y=groundAt(X,Z,surface);
      if(y<.25||surface.code===10||plant&&[1,2,3].includes(surface.code))return;
      if(blocks.get(key(X,Z))?.some(([l,r,f,b])=>X>l&&X<r&&Z>f&&Z<b))return;
      const rec={kind,x:X,z:Z,y,yaw,u:d,s,parts:[]};
      placed.push(rec);pending.push(rec);
      function part(k,u,h,v,w,height,depth,color,lean=0,angle=0){
        obj.position.set(X+c*u-t*v,y+h,Z+t*u+c*v);
        obj.rotation.set(0,-yaw+angle,lean,'YXZ');
        obj.scale.set(w,height,depth);
        obj.updateMatrix();
        rec.parts.push([k,batches[k].length,null]);
        batches[k].push([obj.matrix.clone(),color]);
      }
      make(part,y);
    }
    if(i%19===0&&!street.near('lamp_post',s,45)){
      const side=town&&i%38===0?1:-1;kind='lamp';
      place(side*(edge[i]+1.35),.6,p=>{
        p(1,0,3.98,0,.16,8.4,.16,0x888982);
        p(1,0,.34,0,.27,.9,.27,0x676968);
        p(0,0,8.14,-side*.81,.095,.09,1.75,0x97978e);
        p(0,0,8.1,-side*1.95,.36,.16,.83,0x5a6264);
        p(0,0,8.01,-side*1.95,.29,.045,.69,0xeee7ce);
      });
    }
    // Outside chevrons on the tightest bends. Road right is local +Z.
    if(i%6===0&&i>730&&i+15<points.length&&!town&&!street.covers('sign_warning',s)){
      const a=points[i-15],b=points[i+15];
      const turn=(x-a[0])*(b[1]-z)-(z-a[1])*(b[0]-x);
      if(Math.abs(turn)>380){
        const side=-Math.sign(turn);kind='chevron';
        place(side*(edge[i]+1.1),.58,p=>{
          p(1,0,.82,0,.09,2.25,.09,0x747671);
          p(0,0,1.65,0,.09,.88,.83,0xf6f1da);
          for(const k of [-1,1]){
            // Two diagonal arms meeting at the tip toward the bend.
            p(0,-.06,1.65+k*.174,0,.49,.15,.055,0x25282b,-side*k*.79,Math.PI/2);
          }
        });
      }
    }
    // Mapped stops, with narrower poles where an entire shelter won't fit.
    if(stops.has(i)&&!street.covers('bus_stop',s)&&!street.covers('bus_shelter',s)){
      const u=stops.get(i),side=Math.sign(u),d=side*(edge[i]+2);kind=town||beach?'shelter':'busstop';
      place(d,.72,p=>{
        p(1,0,1.56,0,.105,3.5,.105,0x777879);
        p(0,0,2.9,0,.11,.65,.61,0x275e85);
        p(0,-.06,2.95,0,.025,.24,.42,0xe2e4d9);
        if(!town&&!beach)return;
        for(const a of [-1.6,1.6])p(1,a,1.1,side*.7,.14,3,.14,0x37454a);
        p(0,0,2.58,0,3.85,.16,1.91,0x526066);
        p(0,0,1.35,side*.74,3.35,1.9,.11,0x728585);
        p(0,0,.52,side*.28,3,.12,.56,0x865e42);
      });
    }
    if([185,2200,2420,2580,2730].includes(i)&&!street.covers('kiosk',s)){
      kind='kiosk';
      place(edge[i]+5,2.2,p=>{
        p(0,0,1,0,3.4,3,2.8,0xd1bc91);
        p(0,0,1.53,-1.42,2.75,1,.14,0x334449);
        p(0,0,1.03,-1.65,3.1,.13,.72,0xebdebf);
        p(0,0,2.6,0,4.3,.26,3.85,0x37616a);
        p(0,0,2.3,-1.9,4.3,.38,.1,0xc09955);
      });
    }
    // Retaining courses under the steeper inland cuts.
    if(!town&&!beach&&i%2===0){
      const d=-edge[i]-2.6;
      const rise=groundAt(x-t*(d-5),z+c*(d-5))-points[i][2];
      kind='wall';
      if(rise>2.3)place(d,.65,p=>{
        const h=Math.min(rise*.43,2.15);
        p(0,0,h*.5-.45,0,4.1,h+.9,.57,0xa49a8a);
        p(0,0,h,.02,4.14,.17,.69,0xc7bba4);
      });
    }
    for(const side of [-1,1]){
      if(rand()>(side===1?.32:.83))continue;
      const d=side*(edge[i]+3+rand()*(side===1?24:43));
      // Loose limestone boulders. Vegetation is placed by courseFlora.
      kind='rock';
      place(d,2.6,p=>{
        if(rand()>((town||beach||cove)?.62:.78)*.28)return;
        const r=.7+rand()*1.8;
        const shade=()=>pick([0xad9984,0x928575,0xc3b4a0]);
        p(2,0,r*.16,0,r,r*.67,r*.82,shade(),rand()*.42);
        p(2,r*.75,r*.08,.34,r*.72,r*.53,r*.62,shade(),-.3);
      },true);
    }
  }
  flush();
  yield;
  courseFlora(road,course);
}
