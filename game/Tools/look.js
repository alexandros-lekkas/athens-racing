import * as T from 'three';
import {groundAt} from './course-terrain.js';

// Look around: the mouse, a finger or the pad's right stick orbits the
// chase camera around the car, or turns the driver's head in the cockpit.
// The wheel or a pinch sets the chase distance. Owner, 13 December: "I
// should be able to click and pan on the 3D mode", then (round 2) "it
// should move as I move my mouse around the screen".
//
// Mouse look styles (Settings "Mouse look", configure()):
//   pointer  Follow pointer (default): no button. The pointer's place on the
//            screen is the look direction (LOOK.follow): centre is straight
//            ahead, the side edges 120° round the car (more when held there)
//            or a 100° head turn, top and bottom the pitch limits. A third as
//            much over a menu screen, none over a menu panel; eases back when
//            the pointer leaves the window or rests 3 s while driving.
//   drag     Click and drag (round 1).
//   locked   A click in a run locks the pointer; the mouse turns the view like
//            a first-person game; Esc releases; back 1.5 s after it stops.
//   off      The mouse does not look (the wheel still zooms).
// Touch always drags and pinches; the pad's right stick always works.
//
//   const look=lookAround(canvas,{canStart:target=>bool,contacts:world});
//   look.world(root,carObject3D)        once: what the camera may not pass through
//   look.frame(dt,mode,drive,screen,title,speed)  every frame, before the cameras
//   look.head(camera,car)               cockpit: after the eye is placed and aimed
//   look.chase(camera,car,yaw,dt)       chase, title and results: after they set the camera
//   look.holding                        the player has the camera on a menu screen
//   look.reset()                        cut back to the game's own camera
//   look.configure(settings)            Settings: look, lookSpeed, invertLook (Tools/settings.js applySettings)
//
// Chase: full circle in yaw, from just above the road to 50° up, 3 to 12 m.
// While driving the view eases back behind the car about 1.5 s after the
// last input (sooner with speed). On the pause and results screens it stays
// where the player left it; on the title the slow orbit resumes after 4 s.
// The camera is pulled in along the ray from the car to the eye so it never
// passes through the ground, the car, walls or buildings, and stays above the sea.
// Nothing here allocates per frame once a mesh's collision grid exists.

const TAU=2*Math.PI;
const wrap=a=>a-TAU*Math.round(a/TAU);
const clamp=T.MathUtils.clamp;
const DEG=Math.PI/180;
export const LOOK={
  // Radians per pixel of drag, against the canvas height.
  drag:4.4, head:3.4,
  pitch:[-6*DEG,50*DEG], distance:[3,12],
  headYaw:100*DEG, headPitch:25*DEG,
  // Cockpit head turn: forward lean at 90° and sideways shift (m).
  lean:.07, side:.06,
  back:1.5, title:4, cursor:2,
  pivot:.72, margin:.28, sea:.45, clearance:.3,
  // Collision look-ahead (s) and how fast the eye pulls in ahead of an obstacle (rad/s).
  ahead:.45, pull:14,
  parkedSpeed:.6, // m/s, formerly 1 cm per frame at 60 Hz
  parkedPull:14, // m/s while waiting for a clear bearing
  lowLift:.08, // radians over low roadside markers
  through:.6, // s the arm ignores something the car itself has just driven through
  nearest:2, jump:.6, // m: closest the driving view comes to the car, and the largest instant pull-in
  // Round 2, "Follow pointer": the pointer's place on the screen is the look
  // direction. Centre is straight ahead; the screen edge is `yaw` round the
  // car (chase) or LOOK.headYaw (cockpit); held at the edge the chase view
  // keeps turning by `rate` after `delay` s, up to `more` (fractions of `yaw`).
  // `dead`: half-width of the still zone, a fraction of half the width
  // (0.06 = 6% of the width in all). `w`: critically damped response, rad/s
  // (2/w = 120 ms lag). The pointer's hold on the view (`gain`) eases in and
  // out at `up` and `down`; it is `menu` over a menu screen's scene, 0 over a
  // panel, when the pointer is out of the window, or `idle` s after it last
  // moved while driving.
  follow:{yaw:120*DEG, dead:.06, edge:.96, delay:.25, rate:.5, more:.5,
    w:2/.12, up:6, down:2.5, idle:3, menu:1/3, rearm:.02, minPixels:30, full:.20},
};
// Mouse look styles (Settings "Mouse look"): Follow pointer, Click and drag, Locked, Off.
export const STYLES=['pointer','drag','locked','off'];
// Signed distance past the dead zone, 0 to 1 over the rest of the half-screen.
const shape=(n,dead)=>{const a=Math.abs(n);return a<=dead?0:Math.sign(n)*Math.min(1,(a-dead)/(1-dead));};

// Exact critically damped step towards a fixed target. Same path at 60 and 120 Hz.
function damp(state,i,target,w,dt){
  const x=state[2*i],v=state[2*i+1],e=Math.exp(-w*dt),d=x-target,k=v+w*d;
  state[2*i]=target+(d+k*dt)*e;
  state[2*i+1]=(v-w*k*dt)*e;
}

// ---- Collision -----------------------------------------------------------------
// Static meshes the camera may not pass through, each with a lazily built 2D
// grid of its triangles on its two widest local axes. A segment query tests
// world bounds first, then only the cells under the segment.
const SOLID=/^(Mainland|Shore_Terrain|Shore_Limestone|Riviera buildings detail|Course edges|Course asphalt|Dressing props|Galvanised_steel|START gantry|FINISH gantry|Road end barrier|Median_limestone|Apron_wall|Relief outcrops|Relief rock-cut|Parking_aprons|Rolled_margins|Worn_asphalt|Poseidonos)/;
export function solidMesh(o){return o.isMesh&&!o.isInstancedMesh&&!o.isSkinnedMesh&&SOLID.test(o.name)&&!!o.geometry?.attributes?.position;}

// Index roadside contact bodies once in world XZ. A 12 m arm spans at
// most four cells, including on the predicted rays. Keep the body reference
// so breaking a sign or felling a small tree removes it from the test.
function roadside(world){
  const cells=new Map(),cell=x=>Math.floor(x/16);
  for(const body of world.bodies){
    const {kind,x,y,reach,s,src}=body;
    const tree=kind==='tree'||kind==='smalltree';
    if(!tree&&!['lamp','pole','sign','signal','fence'].includes(kind))continue;
    const base=src?.plant?.y??world.Z[world.index(s)];
    const height=tree?6*(src?.plant?.sy??1):kind==='fence'?1.5:kind==='sign'?3:8;
    const item={body,tree,lo:base-.5,hi:base+height};
    // Street fence bays have their own vertex ranges. A low promenade
    // railing can be cleared at a shallower angle than a tall park fence.
    if(kind==='fence'&&src?.type==='ranges'){
      let top=-Infinity;
      for(const [mesh,start,end] of src.parts){
        const pos=mesh.geometry.attributes.position;
        for(let v=start;v<end;v++)top=Math.max(top,pos.getY(v));
      }
      if(Number.isFinite(top))item.hi=top+.1;
    }
    const pad=reach+.5;
    for(let i=cell(x-pad);i<=cell(x+pad);i++)for(let j=cell(y-pad);j<=cell(y+pad);j++){
      const key=i*65536+j;
      if(!cells.has(key))cells.set(key,[]);
      cells.get(key).push(item);
    }
  }
  return function cast(a,b,best,reach=.8){
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,len2=dx*dx+dz*dz;
    const x0=cell(Math.min(a.x,b.x)),x1=cell(Math.max(a.x,b.x));
    const z0=cell(Math.min(a.z,b.z)),z1=cell(Math.max(a.z,b.z));
    for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
      const list=cells.get(i*65536+j);
      if(!list)continue;
      for(let k=0;k<list.length;k++){
        const {body:q,tree,lo,hi}=list[k];
        if(q.down)continue;
        // Thin posts may cross the sightline just like trunks. Only fences
        // block the entire arm. Keep a wider lens guard on predicted rays.
        if(q.kind!=='fence'&&(b.x-q.x)**2+(b.z-q.y)**2>(q.r+reach)**2)continue;
        const x=a.x-q.x,z=a.z-q.y;
        span[0]=0;span[1]=best;
        if(!slab(a.y,dy,lo,hi))continue;
        if(q.box){
          if(!slab(x*q.c+z*q.sn,dx*q.c+dz*q.sn,-q.hl-.15,q.hl+.15)||
             !slab(z*q.c-x*q.sn,dz*q.c-dx*q.sn,-q.hw-.15,q.hw+.15))continue;
        }else{
          const r=q.r+(tree ? .42 : .25),cross=x*dz-z*dx;
          const disc=r*r*len2-cross*cross;
          if(disc<0||len2<1e-10)continue;
          const mid=-(x*dx+z*dz),half=Math.sqrt(disc);
          span[0]=Math.max(span[0],(mid-half)/len2);
          if(span[0]>span[1]||span[0]>(mid+half)/len2)continue;
        }
        best=span[0];
      }
    }
    return best;
  };
}

export function obstacles(root,test=solidMesh,contacts){
  const cast=contacts?roadside(contacts):null;
  const list=[];
  root.updateMatrixWorld(true);
  root.traverse(o=>{if(test(o))list.push(o);});
  const n=list.length,box=new Float64Array(n*6),inverse=list.map(()=>new T.Matrix4());
  const grids=new Array(n).fill(null),b=new T.Box3();
  list.forEach((m,i)=>{
    if(!m.geometry.boundingBox)m.geometry.computeBoundingBox();
    b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
    box.set([b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z],i*6);
    inverse[i].copy(m.matrixWorld).invert();
  });
  function build(i){
    const g=list[i].geometry,P=g.attributes.position,I=g.index;
    const count=(I?I.count:P.count)/3|0,bb=g.boundingBox;
    const ext=[bb.max.x-bb.min.x,bb.max.y-bb.min.y,bb.max.z-bb.min.z];
    // The two widest axes.
    const order=[0,1,2].sort((a,c)=>ext[c]-ext[a]),u=order[0],v=order[1];
    const lo=[bb.min.x,bb.min.y,bb.min.z];
    const cells=clamp(Math.ceil(Math.sqrt(count/6)),1,256);
    let nu=Math.max(1,Math.min(cells*2,Math.ceil(cells*Math.sqrt(ext[u]/Math.max(ext[v],1e-3))))),nv=Math.max(1,Math.ceil(cells*cells/nu));
    const tri=new Float32Array(count*9),box=new Float64Array(count*4),span=new Float32Array(count);
    const at=k=>I?I.getX(k):k;
    const range=new Int32Array(count*4);
    for(let t=0;t<count;t++){
      let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
      for(let c=0;c<3;c++){
        const k=at(t*3+c),x=P.getX(k),y=P.getY(k),z=P.getZ(k);
        tri[t*9+c*3]=x;tri[t*9+c*3+1]=y;tri[t*9+c*3+2]=z;
        const qu=u===0?x:u===1?y:z,qv=v===0?x:v===1?y:z;
        u0=Math.min(u0,qu);u1=Math.max(u1,qu);v0=Math.min(v0,qv);v1=Math.max(v1,qv);
      }
      box[t*4]=u0;box[t*4+1]=u1;box[t*4+2]=v0;box[t*4+3]=v1;span[t]=Math.max(u1-u0,v1-v0);
    }
    // Cells about one and a half median triangles wide, where that is finer
    // than the count alone gives: the terrain chunks are kilometres across
    // with their small triangles packed along the road, so a 40 to 100 m
    // cell held hundreds of them. Every triangle is still filed in every
    // cell its box overlaps, so a segment finds exactly the same hits.
    if(count>64){
      const size=Math.max(.5,1.5*span.slice().sort()[count>>1]);
      const limit=Math.min(262144,count*16);
      let fu=Math.ceil(ext[u]/size),fv=Math.ceil(ext[v]/size);
      if(fu*fv>limit){const k=Math.sqrt(limit/(fu*fv));fu=Math.max(1,Math.floor(fu*k));fv=Math.max(1,Math.floor(fv*k));}
      if(fu*fv>nu*nv){nu=Math.max(nu,fu);nv=Math.max(nv,fv);}
    }
    const su=Math.max(ext[u],1e-3)/nu,sv=Math.max(ext[v],1e-3)/nv;
    const counts=new Int32Array(nu*nv+1);
    for(let t=0;t<count;t++){
      const u0=box[t*4],u1=box[t*4+1],v0=box[t*4+2],v1=box[t*4+3];
      const a=clamp(Math.floor((u0-lo[u])/su),0,nu-1),c=clamp(Math.floor((u1-lo[u])/su),0,nu-1);
      const d=clamp(Math.floor((v0-lo[v])/sv),0,nv-1),e=clamp(Math.floor((v1-lo[v])/sv),0,nv-1);
      range.set([a,c,d,e],t*4);
      for(let x=a;x<=c;x++)for(let y=d;y<=e;y++)counts[x*nv+y+1]++;
    }
    for(let k=1;k<counts.length;k++)counts[k]+=counts[k-1];
    const fill=counts.slice(0,-1),items=new Int32Array(counts[counts.length-1]);
    for(let t=0;t<count;t++){
      const a=range[t*4],c=range[t*4+1],d=range[t*4+2],e=range[t*4+3];
      for(let x=a;x<=c;x++)for(let y=d;y<=e;y++)items[fill[x*nv+y]++]=t;
    }
    return grids[i]={tri,u,v,lu:lo[u],lv:lo[v],su,sv,nu,nv,start:counts,items,stamp:new Uint32Array(count),mark:0};
  }
  const o=new T.Vector3(),e=new T.Vector3(),q=new Float64Array(3),r=new Float64Array(3);
  // Fraction along the world segment a→b of the first triangle hit, or 1.
  function segment(a,b,limit=1,reach){
    let best=cast?cast(a,b,limit,reach):limit;
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
    for(let i=0;i<n;i++){
      // Slab test against the world bounds.
      const j=i*6;
      span[0]=0;span[1]=best;
      if(!slab(a.x,dx,box[j],box[j+3])||!slab(a.y,dy,box[j+1],box[j+4])||!slab(a.z,dz,box[j+2],box[j+5]))continue;
      const t0=span[0],t1=span[1];
      const g=grids[i]??build(i);
      o.copy(a).applyMatrix4(inverse[i]);e.copy(b).applyMatrix4(inverse[i]);
      q[0]=o.x;q[1]=o.y;q[2]=o.z;r[0]=e.x-o.x;r[1]=e.y-o.y;r[2]=e.z-o.z;
      const pu0=q[g.u]+r[g.u]*t0,pu1=q[g.u]+r[g.u]*t1,pv0=q[g.v]+r[g.v]*t0,pv1=q[g.v]+r[g.v]*t1;
      const ca=clamp(Math.floor((Math.min(pu0,pu1)-g.lu)/g.su),0,g.nu-1),cb=clamp(Math.floor((Math.max(pu0,pu1)-g.lu)/g.su),0,g.nu-1);
      const cc=clamp(Math.floor((Math.min(pv0,pv1)-g.lv)/g.sv),0,g.nv-1),cd=clamp(Math.floor((Math.max(pv0,pv1)-g.lv)/g.sv),0,g.nv-1);
      if(++g.mark>=0xffffffff){g.stamp.fill(0);g.mark=1;}
      const mark=g.mark,stamp=g.stamp,items=g.items,start=g.start,tri=g.tri;
      for(let x=ca;x<=cb;x++)for(let y=cc;y<=cd;y++){
        const c=x*g.nv+y;
        for(let k=start[c],end=start[c+1];k<end;k++){
          const t=items[k];
          if(stamp[t]===mark)continue;
          stamp[t]=mark;
          const h=hit(tri,t*9,q,r,best);
          if(h<best)best=h;
        }
      }
    }
    return best;
  }
  return {segment,roadside:cast,count:n,meshes:list,
    // Build every grid now (tests, or idle time) so no frame pays for it.
    prime(only){for(let i=only??0;i<(only==null?n:Math.min(n,only+1));i++)grids[i]??build(i);},
    get built(){return grids.filter(Boolean).length;}};
}

// Narrow span[0..1] to where p+d*t lies in [lo,hi]; false when empty.
const span=new Float64Array(2);
function slab(p,d,lo,hi){
  if(Math.abs(d)<1e-12)return p>=lo&&p<=hi;
  let s=(lo-p)/d,f=(hi-p)/d;
  if(s>f){const w=s;s=f;f=w;}
  if(s>span[0])span[0]=s;
  if(f<span[1])span[1]=f;
  return span[0]<=span[1];
}

// Möller–Trumbore, double sided. Returns the segment fraction or Infinity.
function hit(t,j,o,d,best){
  const ax=t[j],ay=t[j+1],az=t[j+2];
  const e1x=t[j+3]-ax,e1y=t[j+4]-ay,e1z=t[j+5]-az,e2x=t[j+6]-ax,e2y=t[j+7]-ay,e2z=t[j+8]-az;
  const px=d[1]*e2z-d[2]*e2y,py=d[2]*e2x-d[0]*e2z,pz=d[0]*e2y-d[1]*e2x;
  const det=e1x*px+e1y*py+e1z*pz;
  if(Math.abs(det)<1e-12)return Infinity;
  const inv=1/det,sx=o[0]-ax,sy=o[1]-ay,sz=o[2]-az;
  const u=(sx*px+sy*py+sz*pz)*inv;
  if(u<0||u>1)return Infinity;
  const qx=sy*e1z-sz*e1y,qy=sz*e1x-sx*e1z,qz=sx*e1y-sy*e1x;
  const v=(d[0]*qx+d[1]*qy+d[2]*qz)*inv;
  if(v<0||u+v>1)return Infinity;
  const s=(e2x*qx+e2y*qy+e2z*qz)*inv;
  return s>=0&&s<best?s:Infinity;
}

// A pivot ray touching a trunk beside the car would retract the arm by
// several metres in one frame. Instead use the near flora batch's existing
// coverage ramp (course-flora.js) on the individual tree crossing the view.
// The depth material, distant bands and collision bodies stay solid.
function bindTreeCoverage(root,sight){
  root.traverse(o=>{
    if(!o.plants||!o.chunks)return;
    for(const chunk of o.chunks){
      if(chunk.kind!=='near')continue;
      const m=chunk.mesh.material;
      if(m.userData.chaseSight){m.userData.chaseSight.value=sight;continue;}
      const uniform=m.userData.chaseSight={value:sight};
      const compile=m.onBeforeCompile,key=m.customProgramCacheKey;
      m.customProgramCacheKey=()=>key.call(m)+'-chase';
      m.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer);
        shader.uniforms.chaseSight=uniform;
        // XZ ground plane, eye to pivot. Match the eye so mirror and
        // environment renders never inherit the main view's cutaway.
        shader.vertexShader='uniform vec4 chaseSight;\n'+shader.vertexShader.replace(
          '#include <logdepthbuf_vertex>',`
          if(vTree>.5 && floraDistance<15. && distance(cameraPosition.xz,chaseSight.xy)<.001){
            vec2 arm=chaseSight.zw-chaseSight.xy;
            vec2 offset=floraOrigin.xz-chaseSight.xy;
            float t=dot(offset,arm)/max(.001,dot(arm,arm));
            float gap=length(offset-arm*clamp(t,0.,1.));
            // A fixed-width corridor also fades trunks at the screen edge
            // beside the eye. Allow for trunk width, then widen with depth
            // towards the car. Cap both ramps at the original clearance.
            float depth=max(0.,t)*length(arm);
            float radius=clamp(.42*floraScale,.28,.55);
            float cover=smoothstep(min(.55,radius+.09*depth),
                                   min(1.35,radius+.10+.22*depth),gap);
            // Ease back to full coverage before the trunk passes behind the car.
            vFade*=mix(cover,1.,smoothstep(.85,1.,t));
          }
          #include <logdepthbuf_vertex>`);
      };
      m.needsUpdate=true;
    }
  });
}

// Street furniture batches mix signs with walls, fences and lights. Give
// each sign one ID so front, back, rim and supports fade together. Widely
// spaced supports can be classified as kiosks. Measure the retroreflective
// face (course-street.js) instead of using the pole's contact radius.
function bindSignCoverage(root,contacts,sight,pivot){
  if(!contacts)return;
  const materials=new Set(),panels=[0,0,0,0],box=new T.Box3(),point=new T.Vector3();
  for(const {kind,src} of contacts.bodies){
    if((kind!=='sign'&&kind!=='kiosk')||src?.type!=='ranges')continue;
    for(const [mesh,start,end] of src.parts){
      const g=mesh.geometry,{glow,position}=g.attributes;
      if(!glow||mesh.material.name!=='Street furniture')continue;
      box.makeEmpty();
      for(let v=start;v<end;v++)if(glow.getX(v)>7.5)box.expandByPoint(point.fromBufferAttribute(position,v));
      if(box.isEmpty())continue;
      materials.add(mesh.material);
      box.getCenter(point);
      const radius=point.distanceTo(box.max);
      if(!g.attributes.chaseSign)g.setAttribute('chaseSign',new T.Uint8BufferAttribute(position.count,1));
      g.attributes.chaseSign.array.fill(panels.length/4,start,end);
      panels.push(point.x,point.y,point.z,radius);
    }
  }
  const bounds=new Float32Array(panels);
  // Shared program and debris pool require the same layout in every chunk.
  root.traverse(o=>{
    if(materials.has(o.material)&&!o.geometry.attributes.chaseSign)
      o.geometry.setAttribute('chaseSign',new T.Uint8BufferAttribute(o.geometry.attributes.position.count,1));
  });
  for(const m of materials){
    if(m.userData.signSight){
      m.userData.signSight.value=sight;
      m.userData.signPivot.value=pivot;
      continue;
    }
    const eye=m.userData.signSight={value:sight},target=m.userData.signPivot={value:pivot};
    const compile=m.onBeforeCompile,key=m.customProgramCacheKey;
    m.customProgramCacheKey=()=>key.call(m)+'-chase-sign-'+panels.length;
    m.onBeforeCompile=function(shader,renderer){
      compile.call(this,shader,renderer);
      shader.uniforms.signSight=eye;
      shader.uniforms.signPivot=target;
      shader.uniforms.signPanels={value:bounds};
      shader.vertexShader=`attribute float chaseSign;
        uniform vec4 signSight,signPanels[${panels.length/4}];
        uniform vec3 signPivot;
        varying float vSignFade;
      `+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        vSignFade=0.;
        // Only static world-space batches, never detached debris copies.
        if(chaseSign>.5 && length(modelMatrix[3].xyz)<.001 && distance(cameraPosition.xz,signSight.xy)<.001){
          vec4 panel=signPanels[int(chaseSign)];
          vec3 arm=signPivot-cameraPosition, offset=panel.xyz-cameraPosition;
          float len=max(.01,length(arm));
          float t=dot(offset,arm)/(len*len);
          float gap=length(offset-arm*clamp(t,0.,1.))-panel.w;
          // Widen towards the car. Restore signs beyond the pivot.
          float width=1.35*max(t,0.);
          vSignFade=(1.-smoothstep(width,width+.55,gap))*(1.-smoothstep(.88,1.08,t));
        }
      `);
      shader.fragmentShader='varying float vSignFade;\n'+shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
        if(vSignFade>0.){
          float noise=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))));
          if(noise<vSignFade)discard;
        }`);
    };
  }
}

// ---- The controller ------------------------------------------------------------------
export function lookAround(element,{canStart=()=>true,ground=groundAt,storage=null,contacts=null}={}){
  const sight=new T.Vector4();
  // Pointer state. Two touches pinch.
  const pointers=new Map();
  let dragId=null,dragMouse=false,dx=0,dy=0,pinch=1,wheel=0,lastInput=-Infinity,lastMove=-Infinity,clock=0,pinchFrom=0,captured=null;
  let padSeen=false,stickX=0,stickY=0;
  const css=document.createElement('style');
  css.textContent='body[data-look=drag],body[data-look=drag] *{cursor:none!important;user-select:none!important;-webkit-user-select:none!important}';
  document.head.append(css);
  element.style.touchAction='none';
  element.style.userSelect='none';
  element.style.webkitUserSelect='none';
  const allowed=e=>e.target===element||canStart(e.target);
  // ---- Mouse look style (round 2) ----------------------------------------------------
  // From the saved settings (rows the interface lane adds: look, lookSpeed,
  // invertLook), configure() when they change, or #look=pointer|drag|locked|off (tools; pinned).
  let style='pointer',sens=1,invert=false,pinned=null;
  try{const m=/(?:^#|[#&])look=(\w+)/.exec(location.hash);if(m&&STYLES.includes(m[1]))pinned=style=m[1];}catch{}
  const unlock=()=>{try{if(document.pointerLockElement===element)document.exitPointerLock();}catch{}};
  function configure(o){
    if(!o||typeof o!=='object')return;
    if(!pinned&&STYLES.includes(o.look))style=o.look;
    const s=Number(o.lookSpeed);if(o.lookSpeed!=null&&s>0&&s<=4)sens=s;
    if(o.invertLook!=null)invert=!!o.invertLook;
    if(style!=='locked')unlock();
  }
  try{configure(JSON.parse(storage?.getItem('vouliagmeni.settings.v1')??'null'));}catch{}
  // Follow pointer: where the mouse is, whether it is in the window and over
  // the scene (not a menu panel), and when it last moved.
  let mouseX=0,mouseY=0,mouseIn=false,following=false,lastMouse=-Infinity,overPanel=false,screenWas=null;
  // Measure displacement from a resting point, never accumulated jitter. Blend
  // back to absolute aim with travel, so crossing the threshold by a pixel
  // cannot queue a full turn even if the pointer then stops at the edge.
  let anchorX=0,anchorY=0,fromX=0,fromY=0;
  let width=0,height=0,focused=true,absoluteX=false,absoluteY=false,moved=false;
  // Reading clientHeight after the clock and HUD writes forces synchronous
  // layout. One CSS-size sample per resize serves pointer, cockpit and chase.
  let resized=true;
  const invalidateSize=()=>{resized=true;};
  addEventListener('resize',invalidateSize);
  const sizes=globalThis.ResizeObserver&&new ResizeObserver(invalidateSize);
  sizes?.observe(element);
  function anchor(){
    anchorX=mouseX;anchorY=mouseY;
    absoluteX=absoluteY=moved=false;
  }
  function rest(){
    anchor();fromX=fromY=0;
    following=false;
  }
  function leave(){mouseIn=false;rest();}
  // Locked: movement since the last frame, and when it last moved.
  let lx=0,ly=0,lastLock=-Infinity;
  const locked=()=>document.pointerLockElement===element;
  function down(e){
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(!allowed(e))return;
    if(e.pointerType==='mouse'){
      // Follow pointer and Off never drag with the mouse; Locked takes the
      // pointer on a click in a run (drags on the menu screens).
      if(style==='pointer'||style==='off')return;
      if(style==='locked'&&!ctx.screen){
        e.preventDefault();
        if(!locked()&&e.target===element&&!muted){
          try{const r=element.requestPointerLock({unadjustedMovement:true});r?.catch?.(()=>{try{element.requestPointerLock()?.catch?.(()=>{});}catch{}});}
          catch{try{element.requestPointerLock();}catch{}}
        }
        return;
      }
    }
    e.preventDefault();e.stopPropagation();
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    try{element.setPointerCapture(e.pointerId);captured=element;}catch{}
    if(pointers.size===1){dragId=e.pointerId;dragMouse=e.pointerType==='mouse';document.body.dataset.look='drag';}
    if(pointers.size===2){const [a,b]=pointers.values();pinchFrom=Math.hypot(a[0]-b[0],a[1]-b[1]);}
    lastInput=clock;
  }
  function move(e){
    lastMove=clock;
    if(e.pointerType==='mouse'&&!locked()){
      mouseX=e.clientX;mouseY=e.clientY;
      overPanel=!allowed(e);
      if(!mouseIn||!focused||muted||overPanel||style!=='pointer')rest();
      else{
        const F=LOOK.follow;
        const distance=Math.max(Math.abs(mouseX-anchorX),Math.abs(mouseY-anchorY));
        const threshold=Math.max(F.rearm*width,F.minPixels);
        if(distance>threshold){
          if(!following){
            // Do not amplify the last off-centre target as gain rises again.
            // Start the spring at the visible turn, even mid-return.
            follow[0]=turnX;follow[2]=turnY;follow[1]=follow[3]=0;
            edge.fill(0);edgeHeld=0;
            if(ctx.drive){gain[0]=1;gain[1]=0;}
          }
          following=moved=true;lastMouse=clock;
        }else if(moved)lastMouse=clock;
      }
      mouseIn=focused;
    }
    if(!pointers.has(e.pointerId))return;
    e.preventDefault();e.stopPropagation();
    const p=pointers.get(e.pointerId),mx=e.clientX-p[0],my=e.clientY-p[1];
    p[0]=e.clientX;p[1]=e.clientY;
    if(pointers.size>=2){
      const [a,b]=pointers.values(),d=Math.hypot(a[0]-b[0],a[1]-b[1]);
      if(pinchFrom>0&&d>0)pinch*=pinchFrom/d;
      pinchFrom=d;
    }else if(e.pointerId===dragId){dx+=mx;dy+=my;}
    lastInput=clock;
  }
  function up(e){
    if(!pointers.has(e.pointerId))return;
    e.preventDefault();e.stopPropagation();
    pointers.delete(e.pointerId);
    try{captured?.releasePointerCapture(e.pointerId);}catch{}
    if(e.pointerId===dragId){dragId=pointers.size?pointers.keys().next().value:null;}
    if(!pointers.size){dragId=null;delete document.body.dataset.look;}
    pinchFrom=0;
    lastInput=clock;
  }
  addEventListener('pointerdown',down,true);
  addEventListener('pointermove',move,true);
  addEventListener('pointerup',up,true);
  addEventListener('pointercancel',up,true);
  addEventListener('lostpointercapture',e=>{if(pointers.has(e.pointerId))up(e);},true);
  // A drag never clicks a menu item, selects text or opens the context menu.
  addEventListener('click',e=>{if(e.target===element)e.stopPropagation();},true);
  addEventListener('selectstart',e=>{if(dragId!=null)e.preventDefault();},true);
  addEventListener('contextmenu',e=>{if(dragId!=null||allowed(e))e.preventDefault();},true);
  addEventListener('wheel',e=>{
    if(!allowed(e))return;
    e.preventDefault();
    wheel+=e.deltaY*(e.deltaMode===1?33:e.deltaMode===2?400:1)*(e.ctrlKey?3:1);
    lastMove=clock;
  },{passive:false,capture:true});
  addEventListener('mousemove',e=>{
    lastMove=clock;
    // Locked: turn by the mouse's movement, like a first-person game.
    if(locked()&&!muted){lx+=e.movementX||0;ly+=e.movementY||0;lastLock=lastInput=clock;}
  },{passive:true,capture:true});
  // The pointer left the window: the view eases back to the game's camera.
  addEventListener('mouseout',e=>{if(!e.relatedTarget)leave();},true);
  document.documentElement.addEventListener('mouseleave',leave);
  addEventListener('focus',()=>{focused=true;leave();});
  addEventListener('gamepadconnected',()=>{padSeen=true;});
  addEventListener('blur',()=>{focused=false;leave();for(const id of [...pointers.keys()])up({pointerId:id,preventDefault(){},stopPropagation(){}});});

  // ---- State -------------------------------------------------------------------------
  // Chase orbit: yaw from behind the car (left positive), elevation, distance,
  // then the aim relative to the pivot (lead along the view, side, rise), roll and fov.
  const YAW=0,EL=1,DIST=2,LEAD=3,SIDE=4,RISE=5,ROLL=6,FOV=7,FRAMING=[DIST,LEAD,SIDE,RISE,ROLL,FOV];
  const S=new Float64Array(16),G=new Float64Array(8),O=new Float64Array(8);
  let back=0,muted=false;
  const headState=new Float64Array(4);
  const zoomState=new Float64Array(2);zoomState[0]=1;
  let zoomTarget=1;
  try{const z=Number(storage?.getItem('vouliagmeni.zoom.v1'));if(z>.2&&z<3)zoomTarget=zoomState[0]=z;}catch{}
  let free=false,holding=false,returning=false,ctx={mode:0,drive:false,screen:false,title:false,speed:0};
  let headYaw=0,headPitch=0,headHeld=false;
  // Collision smoothing: fast in, eased out, and a lift over the roof.
  const clip=new Float64Array(2),lift=new Float64Array(2);clip[0]=1;
  const lastK=new T.Vector3();let seen=false,lastHz=0,lastEl=0,passing=0;
  let world=null,carBox=null,carRef=null,boxFrames=3;
  // The car's solid box in its own frame, from the body after the suspension
  // is placed (so measured over the first frames), without glass or the shadow card.
  function measureCar(){
    const car=carRef;
    car.updateMatrixWorld(true);
    inv.copy(car.matrixWorld).invert();
    const b=new T.Box3(),m=new T.Box3();
    car.traverse(o=>{
      if(!o.isMesh||!o.geometry?.attributes?.position||!o.visible)return;
      const name=o.name+' '+(o.material?.name??'');
      if(o.material?.transparent||/shadow|glass|windscreen/i.test(name))return;
      if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
      m.copy(o.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv,o.matrixWorld));
      if(m.max.x-m.min.x<8)b.union(m);
    });
    carBox=b.isEmpty()?null:b;
  }
  const K=new T.Vector3(),P=new T.Vector3(),A=new T.Vector3(),F=new T.Vector3(),U=new T.Vector3(),W=new T.Vector3();
  const ONE=new T.Vector3(1,1,1),Q0=new T.Quaternion(),Q1=new T.Quaternion(),M=new T.Matrix4(),UP=new T.Vector3(0,1,0),Z=new T.Vector3(0,0,1);
  const L=new T.Vector3(),D=new T.Vector3(),inv=new T.Matrix4(),axis=new T.Vector3(),neck=new T.Vector3();

  function read(camera,car,yaw,out){
    K.copy(car.position);K.y+=LOOK.pivot;
    P.copy(camera.position).sub(K);
    const dist=Math.max(1e-3,P.length()),hz=Math.atan2(P.z,P.x);
    out[YAW]=wrap(hz-(yaw+Math.PI));
    out[EL]=Math.asin(clamp(P.y/dist,-1,1));
    out[DIST]=dist;
    F.set(0,0,-1).applyQuaternion(camera.quaternion);
    A.copy(camera.position).addScaledVector(F,dist).sub(K);
    U.set(-Math.cos(hz),0,-Math.sin(hz));W.set(-U.z,0,U.x);
    out[LEAD]=A.dot(U);out[SIDE]=A.dot(W);out[RISE]=A.y;
    A.add(K);
    M.lookAt(camera.position,A,UP);Q0.setFromRotationMatrix(M);
    Q1.copy(Q0).invert().multiply(camera.quaternion);
    out[ROLL]=wrap(2*Math.atan2(Q1.z,Q1.w));
    out[FOV]=camera.fov;
  }
  // Place the camera from a state, pulled in along the ray where something is in the way.
  function write(camera,car,yaw,s,dt,collide){
    K.copy(car.position);K.y+=LOOK.pivot;
    const zoom=zoomState[0];
    let dist=clamp(s[DIST]*zoom,LOOK.distance[0],LOOK.distance[1]);
    if(Math.abs(zoom-1)<1e-4&&s[DIST]<LOOK.distance[0])dist=s[DIST];
    let el=s[EL];
    let hz=yaw+Math.PI+s[YAW];
    let shown=1,raise=0;
    if(collide&&world){
      // A parked pointer sweep can accelerate through the entire forecast
      // between frames. If we have to wait for clearance, catch up at a
      // bounded angular speed. Leave drag, driving and camera cuts alone.
      const parked=following&&ctx.drive&&!free&&dt>0&&seen&&
        Math.abs(ctx.speed)<LOOK.parkedSpeed&&
        // Drive advances in whole 120 Hz ticks. Allow for a tick straddling
        // the frame boundary while still guarding sideways motion and cuts.
        K.distanceToSquared(lastK)<(LOOK.parkedSpeed*Math.ceil(dt*120-1e-8)/120)**2;
      const travel=LOOK.parkedPull*dt/dist,shortest=clip[0]-travel;
      if(parked)hz=lastHz+clamp(wrap(hz-lastHz),-20*dt,20*dt);
      // Find the lowest lift (0 to 60°) whose ray leaves the car before anything else is hit.
      let want=0,fraction=1;
      // Scenery without a contact body (a rock or a house far off the road, a
      // bush) can pass through the car. It would block the arm at its root and
      // drop the eye into the cabin, so leave the arm alone while it goes by,
      // then ease in if something still stands behind the car.
      if(!ctx.drive)passing=0;
      else if(dt>0){
        dir(hz,el,D);
        P.copy(K).addScaledVector(D,Math.min(dist,carExit(car,D,dist)));
        if(passing>0)passing+=dt;
        else if(Math.abs(ctx.speed)>LOOK.parkedSpeed&&world.segment(K,P)<1)passing=dt;
      }
      const through=passing>0&&passing<LOOK.through;
      for(let step=0;step<6;step++){
        const e=Math.min(1.25,el+step*.2);
        dir(hz,e,D);
        const exit=carExit(car,D,dist);
        P.copy(K).addScaledVector(D,dist);
        const f=world.segment(K,P);
        // A few degrees can clear a low kilometre marker without losing
        // most of the boom. Verify the entire raised ray, including fences.
        if(parked&&!step&&f<.7){
          dir(hz,e+LOOK.lowLift,D);
          P.copy(K).addScaledVector(D,dist);
          if(world.segment(K,P)===1){want=LOOK.lowLift;break;}
        }
        const reach=f*dist-LOOK.margin;
        if(reach>=exit+.05||step===5){want=e-el;fraction=clamp(Math.max(reach,Math.min(exit+.05,dist))/dist,.05,1);if(f>=1)fraction=1;break;}
      }
      // Look ahead: where the ray will be over the next LOOK.ahead s if the
      // orbit angles and the pivot keep moving as they are (an orbit, a pointer
      // look easing round, the car driving past a pole). Something about to
      // cross the ray pulls the eye in early and smoothly, so the hard pull-in
      // below is a small step.
      // On an idle return yaw accelerates from rest. Give the arm more
      // warning while parked so it can ease in before reaching a fence.
      const idleReturn=!following&&!free&&gain[1]<0&&Math.abs(ctx.speed||0)<1;
      const ahead=idleReturn ? .65 : LOOK.ahead;
      let soon=fraction;
      if(through){want=0;fraction=soon=1;}
      const e0=el+want;
      if(dt>0&&seen&&!through&&K.distanceToSquared(lastK)<9){
        const vh=clamp(wrap(hz-lastHz)/dt,-6,6),ve=clamp((e0-lastEl)/dt,-3,3);
        W.copy(K).sub(lastK).divideScalar(dt);
        if(W.lengthSq()>.01||Math.abs(vh)>.05||Math.abs(ve)>.05){
          // Samples no more than about 4° or 0.5 m apart, at most 10.
          const n=clamp(Math.ceil(Math.max(Math.abs(vh)*dist,Math.abs(ve)*dist,Math.sqrt(W.lengthSq()))*ahead/.45),1,10);
          for(let k=1;k<=n;k++){
            const tau=ahead*k/n;
            A.copy(K).addScaledVector(W,tau);
            const angle=clamp(e0+ve*tau,LOOK.pitch[0],1.25);
            dir(hz+vh*tau,angle,D);
            F.copy(A).addScaledVector(D,dist);
            // Include the first part of the pull-in in the forecast too.
            // Otherwise a trunk just short of the desired eye can suddenly
            // intersect the easing arm as we pass a second obstacle.
            const f=world.segment(A,F,1,1.8);
            if(f>=1)continue;
            // Do not anticipate a deep pull if the same small lift clears it.
            if(parked&&f<.7){
              dir(hz+vh*tau,angle+LOOK.lowLift,D);
              F.copy(A).addScaledVector(D,dist);
              if(world.segment(A,F,1,1.8)===1)continue;
              dir(hz+vh*tau,angle,D);
            }
            // Do not predict the arm from the far side of a post or wall
            // the car is about to strike. The impact changes the path or
            // knocks the post down. Keep earlier samples and always test
            // the actual arm below, including while backing into a gap.
            if(ctx.drive&&world.segment(K,A)<1)break;
            soon=Math.min(soon,clamp(Math.max(f*dist-LOOK.margin,carExit(car,D,dist)+.05)/dist,.05,1));
          }
        }
      }
      // Raise or retract on the last clear bearing first. The final ray test still
      // takes precedence if the pivot or pitch changed under us.
      if(parked&&want===LOOK.lowLift&&want>lift[0]+travel){
        hz=lastHz;
        want=lift[0]+travel;
      }
      if(parked&&fraction<shortest){
        hz=lastHz;
        fraction=shortest;
      }
      lastK.copy(K);lastHz=hz;lastEl=e0;seen=true;
      // Lift and pull in at once, let go gently. A long pull-in while driving
      // (the forecast missed it) is eased as well: a flash of wall beats a cut.
      if(ctx.drive&&dt>0&&!parked&&!passing&&((clip[0]-fraction)*dist>LOOK.jump||(want-lift[0])*dist>LOOK.jump))passing=LOOK.through;
      if((want>=lift[0]&&!passing)||!(dt>0)){lift[0]=want;lift[1]=0;}else damp(lift,0,want,5,dt);
      raise=lift[0];
      const goal=Math.min(fraction,soon);
      if((fraction<=clip[0]&&!passing)||!(dt>0)){clip[0]=fraction;clip[1]=0;}
      if(dt>0){
        // A stationary orbit can see the entire railing enter the forecast
        // at once. Limit the predicted approach, never the hard clearance.
        const minReach=idleReturn?clip[0]-8*dt/dist:parked?shortest:0;
        damp(clip,0,goal,goal<clip[0]?LOOK.pull:4,dt);
        clip[0]=Math.max(minReach,clip[0]);
      }
      if(clip[0]>fraction&&!passing){clip[0]=fraction;clip[1]=Math.min(0,clip[1]);}
      shown=clip[0];
      // Re-test at the final angle so easing out never passes through, and
      // never leave the eye inside the car while the clear ray allows it outside.
      let clear=1,out=0;
      for(let pass=0;pass<2;pass++){
        dir(hz,el+raise,D);P.copy(K).addScaledVector(D,dist);
        const f=world.segment(K,P);
        clear=f>=1?1:Math.max(.05,(f*dist-LOOK.margin)/dist);
        out=Math.min(1,Math.max(carExit(car,D,dist)+.05,ctx.drive?LOOK.nearest:0)/dist);
        // A lift easing down that would leave the eye in the car goes back to the clear angle.
        if(passing||clear>=out||Math.abs(raise-want)<1e-6)break;
        raise=lift[0]=want;lift[1]=0;
      }
      if(passing){
        shown=Math.max(shown,out);
        if(!through&&shown<=clear+.01)passing=0;
      }else shown=ctx.drive?clamp(shown,out,Math.max(clear,out)):Math.min(Math.max(shown,Math.min(out,clear)),clear);
      // The longer reverse boom can clear a trunk while the easing eye
      // is still inside it. Parked sweeps already wait on a clear bearing.
      if(ctx.speed< -LOOK.parkedSpeed&&world.roadside&&shown<.9999){
        P.copy(K).addScaledVector(D,dist*shown);
        const f=world.roadside(K,P,1);
        if(f<1){
          // When approaching from beyond the trunk, stop on its far
          // side instead of jumping all the way through it to the car.
          if((1-f)*shown*dist>.45&&clear===1){
            let lo=shown,hi=clear;
            for(let i=0;i<6;i++){
              const mid=(lo+hi)/2;
              P.copy(K).addScaledVector(D,dist*mid);
              if(world.roadside(K,P,1)<1)lo=mid;else hi=mid;
            }
            shown=hi;
          }else{
            // The roadside cylinders already include 42 cm for trees,
            // 25 cm for poles. A second full margin makes the eye jump.
            shown=Math.max(.05,shown*f-.03/dist);
          }
          clip[0]=shown;clip[1]=0;
        }
      }
    }
    el+=raise;
    dir(hz,el,D);
    P.copy(K).addScaledVector(D,dist*shown);
    // Above the ground under the eye and above the sea.
    const g=ground?ground(P.x,P.z):-1;
    const floor=Math.max(LOOK.sea,g>-.5?g+LOOK.clearance:-Infinity);
    if(P.y<floor){
      P.y=floor;
      // Lifted over a grazing slope: the new ray may pass over or under a rail.
      if(collide&&world&&!passing){
        const f=world.segment(K,P);
        if(f<1){const len=K.distanceTo(P);P.sub(K).multiplyScalar(Math.max(.05,f-LOOK.margin/len,ctx.drive?Math.min(1,LOOK.nearest/len):0)).add(K);
          // A bank between the car and the eye can stand higher than that line.
          const g=ground?ground(P.x,P.z):-1;
          if(g>-.5)P.y=Math.max(P.y,g+LOOK.clearance);
        }
      }
    }
    U.set(-Math.cos(hz),0,-Math.sin(hz));W.set(-U.z,0,U.x);
    A.copy(K).addScaledVector(U,s[LEAD]).addScaledVector(W,s[SIDE]);A.y+=s[RISE];
    camera.position.copy(P);
    camera.lookAt(A);
    if(s[ROLL])camera.rotateZ(s[ROLL]);
    if(camera.fov!==s[FOV]){camera.fov=s[FOV];camera.updateProjectionMatrix();}
    return shown<.999||raise>1e-4||P.y===floor;
  }
  function dir(hz,el,out){const c=Math.cos(el);return out.set(c*Math.cos(hz),Math.sin(el),c*Math.sin(hz));}
  // Distance along the ray from the pivot at which it leaves the car's box.
  function carExit(car,d,max){
    if(!carBox)return 0;
    inv.compose(car.position,car.quaternion,ONE).invert();
    L.copy(K).applyMatrix4(inv);
    axis.copy(d).transformDirection(inv);
    let t=max;
    for(let k=0;k<3;k++){
      const o=L.getComponent(k),v=axis.getComponent(k),lo=carBox.min.getComponent(k),hi=carBox.max.getComponent(k);
      if(Math.abs(v)<1e-9)continue;
      t=Math.min(t,Math.max((lo-o)/v,(hi-o)/v));
    }
    return Math.max(0,t);
  }

  // Follow pointer: the smoothed pointer place (x, vx, y, vy; -1 to 1 past the
  // dead zone), its hold on the view (gain), and the extra chase turn from
  // holding it at the edge. turnX, turnY: what this frame applies.
  const follow=new Float64Array(4),gain=new Float64Array(2),edge=new Float64Array(2);
  let edgeHeld=0,aimX=0,aimY=0,turnX=0,turnY=0,lookYaw=0,lookPitch=0;

  function reset(){
    free=holding=returning=false;back=0;
    dx=dy=0;pinch=1;wheel=0;lx=ly=0;
    headYaw=headPitch=0;headState.fill(0);
    clip[0]=1;clip[1]=0;lift[0]=lift[1]=0;seen=false;passing=0;
    lastInput=lastLock=-Infinity;
    rest();gain.fill(0);follow.fill(0);edge.fill(0);edgeHeld=0;aimX=aimY=0;
    turnX=turnY=lookYaw=lookPitch=0;screenWas=null;
  }
  // Wake each axis independently. When absolute aim is behind the hand
  // (e.g. moving left from a rest at 80%), use the displacement instead.
  // Limit that excursion and ease it to zero at the centre dead zone.
  function wake(delta,from,target,size,threshold,full){
    const moved=Math.abs(delta);
    if(moved<=threshold)return from;
    if(delta*(target-from)>=0)return from+T.MathUtils.smoothstep(moved,threshold,full)*(target-from);
    const relative=clamp(Math.sign(delta)*2*(moved-threshold)*sens/size,-.2,.2);
    return from+relative*T.MathUtils.smoothstep(Math.abs(target-from),0,.25);
  }
  // Follow pointer, once per frame: where the pointer is says where to look.
  function pointer(dt,c){
    const F=LOOK.follow,t=dt>0?dt:0;
    // A menu opened or closed under a still pointer: look again at what is under it.
    if(c.screen!==screenWas){
      if(screenWas&&!c.screen)rest();
      screenWas=c.screen;
      if(c.screen)unlock();
      if(mouseIn)try{const el=document.elementFromPoint(mouseX,mouseY);if(el)overPanel=!(el===element||canStart(el));}catch{}
    }
    // A resize changes the mapping under a stationary mouse. Keep the old
    // target (including any edge extension) until a deliberate move.
    const measure=resized||!sizes;
    const W=measure?Math.max(1,element.clientWidth||innerWidth):width;
    const H=measure?Math.max(1,element.clientHeight||innerHeight):height;
    resized=false;
    if(W!==width||H!==height){
      width=W;height=H;
      anchor();
      if(following){
        fromX=aimX+edge[0];fromY=aimY;
        edge.fill(0);edgeHeld=0;
      }
    }
    if(muted){rest();gain.fill(0);follow.fill(0);edge.fill(0);edgeHeld=0;turnX=turnY=0;return;}
    if(following&&(overPanel||style!=='pointer'||(c.drive&&clock-lastMouse>F.idle)))rest();
    const on=following&&(c.mode===0||c.mode===1);
    // Full over the scene while driving, a third over a menu screen's scene, none over a panel.
    const want=on&&!overPanel?(c.screen?F.menu:1):0;
    if(t>0)damp(gain,0,want,want>gain[0]?F.up:F.down,t);
    if(want>0){
      const nx=(mouseX-W/2)/(W/2),ny=(mouseY-H/2)/(H/2);
      const threshold=Math.max(F.minPixels,F.rearm*W),full=Math.max(threshold+1,F.full*W);
      const sign=invert?-1:1;
      const x=clamp(shape(nx,F.dead)*sens,-1,1),y=clamp(shape(ny,F.dead*W/H)*sens,-1,1)*sign;
      const dx=mouseX-anchorX,dy=(mouseY-anchorY)*sign;
      if(x===fromX||Math.abs(dx)>=full&&dx*(x-fromX)>0)absoluteX=true;
      if(y===fromY||Math.abs(dy)>=full&&dy*(y-fromY)>0)absoluteY=true;
      aimX=absoluteX?x:wake(dx,fromX,x,W,threshold,full);
      aimY=absoluteY?y:wake(dy,fromY,y,H,threshold,full);
      // Held at the edge, the chase view keeps turning, up to all the way round.
      if(absoluteX&&c.mode===0&&Math.abs(nx)>=F.edge){
        edgeHeld+=t;
        if(edgeHeld>F.delay){edge[0]=clamp(edge[0]+Math.sign(nx)*F.rate*t,-F.more,F.more);edge[1]=0;}
      }else edgeHeld=0;
    }else edgeHeld=0;
    if(!edgeHeld&&t>0)damp(edge,0,0,3,t);
    if(t>0){damp(follow,0,aimX+edge[0],F.w,t);damp(follow,1,aimY,F.w,t);}
    turnX=gain[0]*follow[0];turnY=gain[0]*clamp(follow[2],-1,1);
  }
  // Read input once per frame. ctx: mode (0 chase, 1 cockpit), drive (running
  // or counting down), screen (title, pause or results), title, speed (m/s).
  function frame(dt,mode,drive,screen,title,speed){
    sight.set(1e6,1e6,1e6,1e6); // off for inspection, replays and other views
    // The start sequence owns the camera: input waits.
    if(muted){dx=dy=0;wheel=0;pinch=1;lx=ly=0;}
    const c=ctx;
    c.mode=mode;c.drive=drive;c.screen=screen;c.title=title;c.speed=speed;
    clock+=Math.max(0,dt||0);
    // The pad's right stick: a rate in the chase view, a position in the cockpit.
    stickX=stickY=0;
    if(padSeen){
      try{
        const pads=navigator.getGamepads?.();
        for(let i=0;pads&&i<pads.length;i++){
          const p=pads[i];
          if(p?.connected&&p.mapping==='standard'){
            const ax=p.axes[2]??0,ay=p.axes[3]??0;
            stickX=Math.abs(ax)>.15?Math.sign(ax)*(Math.abs(ax)-.15)/.85:0;
            stickY=Math.abs(ay)>.15?Math.sign(ay)*(Math.abs(ay)-.15)/.85:0;
            break;
          }
        }
      }catch{}
      if(stickX||stickY)lastInput=clock;
    }
    if(wheel||pinch!==1){
      zoomTarget=clamp(zoomTarget*Math.exp(wheel*.0012)*pinch,LOOK.distance[0]/6.64,LOOK.distance[1]/6.64);
      wheel=0;pinch=1;
      try{storage?.setItem('vouliagmeni.zoom.v1',zoomTarget.toFixed(3));}catch{}
    }
    if(dt>0)damp(zoomState,0,zoomTarget,10,dt);
    pointer(dt,c);
    const h=height;
    if(c.mode===1&&muted){headState.fill(0);headYaw=headPitch=lookYaw=lookPitch=0;dx=dy=lx=ly=0;return;}
    if(c.mode===1){
      // Locked: the head stays where the mouse left it, and eases back 1.5 s after it stops while driving.
      const lockHold=style==='locked'&&clock-lastLock<(c.drive?LOOK.back:Infinity);
      const v=invert?-1:1,dv=dragMouse?v:1;
      headHeld=dragId!=null||!!(stickX||stickY)||lockHold;
      if(dragId!=null){
        headYaw=clamp(headYaw-dx/h*LOOK.head*sens,-LOOK.headYaw,LOOK.headYaw);
        headPitch=clamp(headPitch-dy*dv/h*LOOK.head*sens,-LOOK.headPitch,LOOK.headPitch);
      }else if(stickX||stickY){headYaw=-stickX*LOOK.headYaw;headPitch=-stickY*LOOK.headPitch;}
      else if(lockHold){
        headYaw=clamp(headYaw-lx/h*LOOK.head*sens,-LOOK.headYaw,LOOK.headYaw);
        headPitch=clamp(headPitch-ly*v/h*LOOK.head*sens,-LOOK.headPitch,LOOK.headPitch);
      }
      else headYaw=headPitch=0;
      dx=dy=lx=ly=0;
      const direct=dragId!=null||lockHold;
      if(dt>0){
        if(direct){headState[0]=headYaw;headState[2]=headPitch;headState[1]=headState[3]=0;}
        else{damp(headState,0,headYaw,headHeld?9:6,dt);damp(headState,1,headPitch,headHeld?9:6,dt);}
      }else if(direct){headState[0]=headYaw;headState[2]=headPitch;}
      // Follow pointer adds to it: the screen edge is a 100° head turn, the top and bottom 25°.
      lookYaw=clamp(headState[0]-clamp(turnX,-1,1)*LOOK.headYaw,-LOOK.headYaw,LOOK.headYaw);
      lookPitch=clamp(headState[2]-turnY*LOOK.headPitch,-LOOK.headPitch,LOOK.headPitch);
      return;
    }
    headState.fill(0);headYaw=headPitch=lookYaw=lookPitch=0;
    if(c.mode!==0){dx=dy=lx=ly=0;free=holding=false;return;}
    // Chase deltas wait for chase(), which knows the pose they start from.
  }
  // Cockpit: turn the head about the car's vertical axis and the eye's own
  // horizontal one. The eye moves a few centimetres to the side it looks and
  // leans forward as it turns, the way a driver looks over a shoulder: the
  // car's headrest is 2 cm behind the eye, so a neck behind the eye would
  // put the view inside it from about 45° (round 1 did).
  function head(camera,car){
    const yaw=lookYaw,pitch=lookPitch;
    if(!yaw&&!pitch)return;
    Q0.setFromAxisAngle(axis.set(0,1,0).applyQuaternion(car.quaternion),yaw);
    camera.quaternion.premultiply(Q0);
    camera.rotateX(pitch);
    neck.set(LOOK.lean*(1-Math.cos(yaw)),0,-LOOK.side*Math.sin(yaw)).applyQuaternion(car.quaternion);
    camera.position.add(neck);
  }
  // Chase, title and results cameras: called after they have placed the camera.
  function chase(camera,car,yaw,dt){
    if(ctx.mode!==0){free=holding=false;return;}
    if(carRef&&boxFrames<3){boxFrames++;measureCar();}
    const h=height||1;
    const active=!muted&&(dragId!=null||!!(stickX||stickY)||dx||dy||lx||ly);
    read(camera,car,yaw,G);
    // Taking the camera, or taking it back during a return, starts from what is on screen.
    if(active&&(!free||back>0)){
      for(let i=0;i<8;i++){S[2*i]=free?O[i]:G[i];S[2*i+1]=0;}
      free=true;back=0;returning=false;
    }
    if(free){
      const t=dt>0?dt:0;
      if(dx||dy||stickX||stickY||lx||ly){
        // A drag moves the camera with the pointer; Locked turns the view with the mouse.
        const v=invert?-1:1,dv=dragMouse?v:1;
        S[2*YAW]=wrap(S[2*YAW]+(lx-dx)/h*LOOK.drag*sens-stickX*2.6*Math.max(t,1/60));
        S[2*EL]=clamp(S[2*EL]+(dy*dv+ly*v)/h*LOOK.drag*sens+stickY*1.4*Math.max(t,1/60),LOOK.pitch[0],LOOK.pitch[1]);
      }
      const idle=clock-lastInput;
      const speed=Math.abs(ctx.speed||0);
      const wait=ctx.drive?LOOK.back*clamp(1-speed/50,.35,1):ctx.title?LOOK.title:Infinity;
      returning=dragId==null&&!(stickX||stickY)&&idle>wait;
      holding=ctx.screen&&!returning;
      // While driving, the framing (distance, aim, roll, fov) follows the
      // game camera; on a screen it stays as the player left it.
      if(t>0&&ctx.drive)for(let k=0;k<FRAMING.length;k++)damp(S,FRAMING[k],G[FRAMING[k]],4,t);
      // The return is a timed ease (zero speed at both ends) from the held
      // view to the game's camera, which may itself be moving (the title orbit).
      if(returning)back+=t;
      const span=ctx.drive?clamp(1.4/(1+speed/20),.6,1.4):2;
      const x=clamp(back/span,0,1),k=x*x*x*(x*(6*x-15)+10);
      for(let i=0;i<8;i++){
        const d=i===YAW||i===ROLL?wrap(G[i]-S[2*i]):G[i]-S[2*i];
        O[i]=S[2*i]+d*k;
      }
      O[YAW]=wrap(O[YAW]);
      if(k>=1){free=holding=returning=false;back=0;}
      else for(let i=0;i<8;i++)G[i]=O[i];
    }
    dx=dy=lx=ly=0;
    // Follow pointer: on top of whatever the camera is doing (the chase
    // camera, a drag's return, the title or results orbit), round the car by
    // up to LOOK.follow.yaw and within the pitch limits.
    if(turnX||turnY){
      G[YAW]=wrap(G[YAW]+turnX*LOOK.follow.yaw);
      const e=G[EL];
      G[EL]=turnY>0?e+turnY*Math.max(0,LOOK.pitch[1]-e):e+turnY*Math.max(0,e-LOOK.pitch[0]);
    }
    // The chase camera itself is left exactly as it was unless the player
    // zoomed, looked around, or something is in the way.
    if(!free&&Math.abs(zoomState[0]-1)<1e-4&&!world)return;
    write(camera,car,yaw,G,dt,true);
    if(!muted)sight.set(camera.position.x,camera.position.z,car.position.x,car.position.z);
  }
  return {frame,head,chase,reset,
    world(root,car,test){
      world=root?obstacles(root,test,contacts):null;
      if(root){
        bindTreeCoverage(root,sight);
        bindSignCoverage(root,contacts,sight,K);
      }
      carRef=car??null;boxFrames=0;
      // Build the collision grids in idle time, one mesh at a time, so no frame pays for them.
      const w=world;let i=0;
      const idle=globalThis.requestIdleCallback??(f=>setTimeout(f,40));
      const next=()=>{if(world!==w||i>=w.count)return;w.prime(i++);idle(next);};
      if(w)idle(next);
      return world;
    },
    get holding(){return holding;},get free(){return free;},get returning(){return returning;},
    get dragging(){return dragId!=null;},
    get muted(){return muted;},set muted(v){muted=!!v;},
    get angles(){return {orbitYaw:free?S[2*YAW]:0,orbitPitch:free?S[2*EL]:0,headYaw:lookYaw,headPitch:lookPitch,zoom:zoomState[0],clip:clip[0],lift:lift[0],
      followX:turnX,followY:turnY,gain:gain[0],edge:edge[0],overPanel,mouseIn};},
    // Settings: {look:'pointer'|'drag'|'locked'|'off', lookSpeed (1 normal), invertLook}.
    configure,get style(){return style;},
    // Tools and tests: set the style even when #look= pinned it.
    set style(v){if(STYLES.includes(v)){style=v;if(v!=='locked')unlock();}},get locked(){return locked();},
    get obstacles(){return world;},get carBox(){return carBox;},
    // Cursor: hidden while dragging (CSS above) and after 2 s still during a run.
    cursor(running){
      const hide=running&&clock-lastMove>LOOK.cursor;
      const want=hide?'none':'';
      if(element.style.cursor!==want)element.style.cursor=want;
    }};
}
