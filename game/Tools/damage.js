// The Z4 shows what it hit (contact lane, round 2). Built at load from the
// car's own meshes (Generated/car.glb: Body, Windshield, wheels); the
// contact world (Tools/contact.js) decides what is damaged and queues it in
// drive.damage; this file draws it:
//   dents     the Body's vertices pushed along the impact with a falloff,
//             creased normals, clamped clear of the wheels (CPU, on a hit);
//   scuffs    a per-vertex mask in the paint shader: scratched clearcoat and
//             primer streaks along the direction of the scrape;
//   lamps     a cracked lens (crack lines) or a dead lamp (no emission);
//   mirrors   hanging from the door on a side swipe, gone on a harder one;
//   bonnet    lifted at the front after a big frontal;
//   glass     a cracked windscreen corner after a heavy frontal (cockpit too);
//   steam     and smoke from the nose after a very heavy one;
//   wheels    a bent wheel wobbles as it turns.
// Everything accumulates over the run and is put back on a retry (the
// world's clearCar bumps damage.reset). Damage 'off' shows nothing.
// Cost: nothing per frame but the wheel wobble and steam; a dent rewrites
// the touched vertex ranges once (a millisecond or two).
import {looseParts} from './loose-parts.js';
import * as T from 'three';

const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const LAMPS=new Set(['Z4_Lens','Z4_OpticCover','Z4_LED','Z4_DayGuide','Z4_TailSmoke','Z4_TailReflector','Z4_Garnet','Z4_TailCore']);
// Car-local (glTF: x forward, y up, z right) hubs, as Tools/contact.js CAR.hubs.
const HUBS=[[1.265,-.804],[1.265,.804],[-1.205,-.804],[-1.205,.804]];
const MOST=.27;       // deepest dent (m)

export function carDamage(shell,wheels,drive,{puffs=null,scene=null}={}){
  const body=shell.getObjectByName('Body');
  const meshes=[];
  body.traverse(o=>{if(o.isMesh)meshes.push(o);});
  // Own geometry (the ghost's shell shares the original), originals kept.
  const parts=meshes.map(mesh=>{
    mesh.geometry=mesh.geometry.clone();
    const g=mesh.geometry,pos=g.attributes.position,nor=g.attributes.normal,n=pos.count;
    const wreck=new T.BufferAttribute(new Float32Array(n*2),2);wreck.setUsage(T.DynamicDrawUsage);
    g.setAttribute('wreck',wreck);
    pos.setUsage(T.DynamicDrawUsage);nor?.setUsage(T.DynamicDrawUsage);
    return {mesh,g,pos,nor,n,p0:Float32Array.from(pos.array),n0:nor?Float32Array.from(nor.array):null,
      dent:new Float32Array(n*3),tilt:new Float32Array(n*3),wreck,name:mesh.material.name,lamp:LAMPS.has(mesh.material.name),
      dirty:false,lo:n,hi:0};
  });
  // The materials the body uses learn the mask (other car parts sharing a
  // material get a zero mask so their programs match).
  const patched=new Set();
  for(const P of parts){
    const m=P.mesh.material;
    if(patched.has(m))continue;
    patched.add(m);
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey;
    m.onBeforeCompile=(shader,renderer)=>{prev?.call(m,shader,renderer);patch(shader);};
    m.customProgramCacheKey=()=>(key?key.call(m):'')+'|wreck';
    m.needsUpdate=true;
  }
  shell.parent?.parent?.traverse?.(o=>{
    if(o.isMesh&&patched.has(o.material)&&!o.geometry.attributes.wreck){
      o.geometry.setAttribute('wreck',new T.BufferAttribute(new Float32Array(o.geometry.attributes.position.count*2),2));
    }
  });
  // Windscreen cracks, one per lower corner, built now and shown on a heavy frontal.
  const screen=shell.getObjectByName('Windshield');
  const cracks=[0,1].map(side=>crackDecal(screen,side));
  for(const c of cracks)if(c){shell.add(c);c.visible=false;}
  let serial=0,reset=-1,steamCarry=0;
  const mirror=[0,0];
  const _v=new T.Vector3(),_w=new T.Vector3();

  // One hit: dent and scuff the body around car-local (lx, ly), pushed along (nx, ny).
  function hit(e){
    if(e.zone<2&&e.dv>8)lift(clamp((e.dv-8)/8,.3,1),e.ly);
    const severity=clamp((e.dv-1.5)/12,0,1);
    const crush=clamp((e.dv-8)/14,0,1);
    const depth=.074*severity+.16*crush*crush;
    const scrape=e.slide>0?clamp(e.slide/35,.08,.32):.85*severity;
    const R=.24+.36*Math.sqrt(severity)+.23*crush;
    const cx=e.lx,cy=e.kind==='kerb'?.28:.5,cz=e.ly,nx=e.nx,nz=e.ny;
    // Stretch sliding contact along the panel tangent, even on an oblique corner.
    const stretch=e.slide>0?(Math.abs(nz)>.7?.38:.62):1;
    for(const P of parts){
      const p0=P.p0,D=P.dent,Tl=P.tilt,W=P.wreck.array;
      // Art/roadster.py assigns CarbonBlack to the painted skin. Trim,
      // plates and both roundels still dent, lenses use wreck.y alone.
      const paint=P.name==='Z4_CarbonBlack';
      let touched=false;
      for(let i=0;i<P.n;i++){
        const x=p0[i*3],y=p0[i*3+1],z=p0[i*3+2];
        const dx=x-cx,dz=z-cz;
        const along=dx*nx+dz*nz;
        if(Math.abs(along)>.62)continue;
        let mark=0;
        if(paint){
          const tangent=(dz*nx-dx*nz)*stretch;
          const height=(y-cy)*1.45;
          // The collision hull sits inside the trim and outside rounded corners.
          mark=scrape*(1-smooth(.10,.43,Math.abs(along)))*
            (1-smooth(.08,R*1.35,Math.sqrt(tangent*tangent+height*height)));
          if(mark>.002)W[i*2]=Math.min(1,W[i*2]+mark);
        }

        // Sample a common displacement for the plate, backing and raised
        // lettering (Art/roadster.py), blending into the surrounding bumper.
        const plateY=x>0?.356:.48;
        const rigid=Math.abs(x)>2?1-smooth(0,.14,Math.max(Math.abs(z)-.271,Math.abs(y-plateY)-.071)):0;
        const px=x+rigid*((x>0?2.15:-2.1)-x),py=y+rigid*(plateY-y),pz=z*(1-rigid);
        const a=(px-cx)*nx+(pz-cz)*nz;
        const ex=px-cx-a*nx,ez=pz-cz-a*nz,dy=(py-cy)*1.3;
        const r=Math.sqrt(ex*ex+dy*dy+ez*ez);
        const deep=1-smooth(.15,.60,Math.abs(a));
        const u=1-smooth(0,R,r),w=u*u*deep;
        if(depth>0&&w>.001&&(!P.lamp||e.dv>4)){
          // Clear of the wheels: nothing within 0.47 m of a hub on the car's flank moves.
          let clear=1;
          if(Math.abs(z)>.55)for(const h of HUBS){const d=Math.hypot(x-h[0],y-.335);if(Math.abs(z-h[1])<.4)clear=Math.min(clear,smooth(.4,.56,d));}
          const k=depth*w*clear;
          // Crumple: a ripple across the dent so it creases rather than bows.
          const crease=1+.35*Math.sin(px*31+py*23)*Math.sin(pz*27-py*19);
          D[i*3]+=nx*k*crease;D[i*3+2]+=nz*k*crease;D[i*3+1]-=.25*k*Math.abs(crease);
          const l=Math.hypot(D[i*3],D[i*3+1],D[i*3+2]);
          if(l>MOST){const s=MOST/l;D[i*3]*=s;D[i*3+1]*=s;D[i*3+2]*=s;}
          // The surface tilts towards the dent's middle on its slope, with wrinkles.
          const t=r/R,du=-6*t*(1-t)/R,g=depth*clear*2*u*du*deep*2.5/Math.max(r,.02);
          Tl[i*3]+=g*ex+k*8*Math.sin(y*57+z*13);Tl[i*3+1]+=g*dy+k*6*Math.sin(x*49);Tl[i*3+2]+=g*ez+k*8*Math.sin(x*41+y*9);
        }else if(mark<=.002)continue;
        touched=true;
        if(i<P.lo)P.lo=i;if(i>P.hi)P.hi=i;
      }
      if(touched)P.dirty=true;
    }
  }
  // A lamp cracked (1) or out (2): its own side and end.
  function lamp(k,state){
    for(const P of parts){
      if(!P.lamp)continue;
      const p0=P.p0,W=P.wreck.array,front=k<2,right=k&1;
      let any=false;
      for(let i=0;i<P.n;i++){
        const x=p0[i*3],z=p0[i*3+2];
        if(front?x<1.2:x>-1.4)continue;
        if(right?z<.05:z>-.05)continue;
        const v=state>=2?1:.45;
        if(W[i*2+1]<v){W[i*2+1]=v;any=true;if(i<P.lo)P.lo=i;if(i>P.hi)P.hi=i;}
      }
      if(any)P.dirty=true;
    }
  }
  // A mirror hanging (1) or gone (2): its housing and glass swing down about the door hinge.
  function swingMirror(side,state){
    const sz=side?1:-1;
    for(const P of parts){
      const p0=P.p0,D=P.dent;
      let any=false;
      for(let i=0;i<P.n;i++){
        const x=p0[i*3],y=p0[i*3+1],z=p0[i*3+2];
        if(x<.08||x>.32||y<.91||y>1.075||z*sz<.855)continue;
        // Rest position after the swing, as a displacement from the original.
        let qx,qy,qz;
        if(state>=2){qx=.2;qy=.93;qz=.86*sz;}   // gone: folded to nothing at the hinge
        else{
          // Hanging: 75° down about the fore-aft hinge, a little twisted back.
          const a=1.3,hy=.95,hz=.865*sz,ry=y-hy,rz=z-hz,c=Math.cos(a),s=Math.sin(a)*sz;
          qx=x-.03*(rz*sz);qy=hy+ry*c-rz*s;qz=hz+ry*s+rz*c;
        }
        D[i*3]=qx-x;D[i*3+1]=qy-y;D[i*3+2]=qz-z;
        any=true;if(i<P.lo)P.lo=i;if(i>P.hi)P.hi=i;
      }
      if(any)P.dirty=true;
    }
    if(puffs&&state>=2){
      shell.updateWorldMatrix(true,false);
      _v.set(.2,.95,.95*sz).applyMatrix4(shell.matrixWorld);
      puffs.burst('chips',10,_v.x,_v.y,_v.z,0,1,0,1.5,_v.y-.95);
      puffs.burst('glass',8,_v.x,_v.y,_v.z,0,1,0,1.2,_v.y-.95);
    }
  }
  // Buckle the struck half of the bonnet, tapering to the badge and wing seams.
  function lift(amount,side){
    for(const P of parts){
      if(P.name!=='Z4_CarbonBlack')continue;
      const p0=P.p0,D=P.dent;
      let any=false;
      for(let i=0;i<P.n;i++){
        const x=p0[i*3],y=p0[i*3+1],z=p0[i*3+2];
        if(x<.64||x>2||y<.72||Math.abs(z)>.8)continue;
        const span=smooth(.64,1.77,x)*(1-smooth(1.77,2,x));
        const across=(1-smooth(.05,.87,Math.abs(z-side*.65)))*(1-smooth(.61,.8,Math.abs(z)));
        const up=amount*.068*span*across*smooth(.72,.79,y);
        if(up<.0001)continue;
        D[i*3+1]=Math.max(D[i*3+1],up);
        any=true;if(i<P.lo)P.lo=i;if(i>P.hi)P.hi=i;
      }
      if(any)P.dirty=true;
    }
  }
  // Three clears ranges after drawing. Keep earlier hits (including a
  // full tow repair) queued when several updates precede the next draw.
  function queue(attribute,lo=0,hi=attribute.count){
    const size=attribute.itemSize;
    if(lo===0&&hi===attribute.count)attribute.clearUpdateRanges();
    attribute.addUpdateRange(lo*size,(hi-lo)*size);
    attribute.needsUpdate=true;
  }
  function upload(){
    for(const P of parts){
      if(!P.dirty)continue;
      const lo=P.lo,hi=P.hi+1,A=P.pos.array,p0=P.p0,D=P.dent;
      for(let i=lo*3;i<hi*3;i++)A[i]=p0[i]+D[i];
      queue(P.pos,lo,hi);
      if(P.nor){
        const N=P.nor.array,n0=P.n0,Tl=P.tilt;
        for(let i=lo;i<hi;i++){
          let x=n0[i*3]+Tl[i*3],y=n0[i*3+1]+Tl[i*3+1],z=n0[i*3+2]+Tl[i*3+2];
          if(!Tl[i*3]&&!Tl[i*3+1]&&!Tl[i*3+2])continue;
          const l=Math.hypot(x,y,z)||1;N[i*3]=x/l;N[i*3+1]=y/l;N[i*3+2]=z/l;
        }
        queue(P.nor,lo,hi);
      }
      queue(P.wreck,lo,hi);
      P.dirty=false;P.lo=P.n;P.hi=0;
    }
  }
  const loose=scene&&looseParts(scene,shell,wheels,parts,drive);
  function restore(){
    loose?.restore();
    for(const P of parts){
      P.pos.array.set(P.p0);queue(P.pos);
      if(P.nor){P.nor.array.set(P.n0);queue(P.nor);}
      P.dent.fill(0);P.tilt.fill(0);P.wreck.array.fill(0);queue(P.wreck);
      P.dirty=false;P.lo=P.n;P.hi=0;
    }
    for(const c of cracks)if(c)c.visible=false;
    mirror[0]=mirror[1]=0;
    lamps.fill(0);steamCarry=0;
  }
  const lamps=[0,0,0,0];
  // Each frame, after Tools/play.js has placed the car and turned its wheels.
  function update(dt,p){
    const D=drive.damage;
    if(!D)return;
    if(D.reset!==reset){reset=D.reset;serial=D.serial;restore();}
    if(D.serial!==serial){
      const first=Math.max(serial+1,D.serial-D.events.length+1);
      for(let id=first;id<=D.serial;id++){const e=D.events[(id-1)%D.events.length];if(e.id===id)hit(e);}
      serial=D.serial;
      for(let k=0;k<4;k++)if(D.lamp[k]>lamps[k]){lamps[k]=D.lamp[k];lamp(k,D.lamp[k]);}
      for(let k=0;k<2;k++)if(D.mirror[k]>mirror[k]){mirror[k]=D.mirror[k];swingMirror(k,D.mirror[k]);}
      for(let k=0;k<2;k++)if(D.crack[k]&&cracks[k])cracks[k].visible=true;
      upload();
    }
    loose?.update(dt,p);
    // A bent wheel wobbles about its hub as it turns.
    for(let i=0;i<4;i++){
      const w=D.wobble[i];
      if(w>0&&wheels[i]){const roll=drive.wheels[i].roll;wheels[i].rotation.x+=w*.06*Math.sin(roll);wheels[i].rotation.y+=w*.04*Math.cos(roll);}
    }
    // Steam (and smoke, worse) from the nose.
    if(puffs&&D.steam>0&&dt>0){
      steamCarry+=dt*(D.steam>1?11:6);
      shell.updateWorldMatrix(true,false);
      while(steamCarry>=1){
        steamCarry--;
        _v.set(1.85+Math.random()*.2,.72,(Math.random()-.5)*.9).applyMatrix4(shell.matrixWorld);
        _w.set(0,0,0);
        const v=p?.speed||0,yaw=p?.yaw||0;
        puffs.burst(D.steam>1&&Math.random()<.5?'smoke':'steam',1,_v.x,_v.y,_v.z,Math.cos(yaw)*v*.6,.6,Math.sin(yaw)*v*.6,.25,_v.y-1);
      }
    }
  }
  return {update,restore,loose,get parts(){return parts.length;},cracks};
}

// The paint learns the mask: scuffed clearcoat and pale primer streaks
// along the car, cracked lenses with dead lamps.
function patch(shader){
  shader.vertexShader='attribute vec2 wreck;\nvarying vec2 vWreck;\nvarying vec3 vWreckP;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nvWreck=wreck;vWreckP=position;');
  shader.fragmentShader='varying vec2 vWreck;\nvarying vec3 vWreckP;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    float scuff=0.;
    // Evaluate derivatives before the mask branch, including at the
    // edge of a dent. The same projection runs along doors and bumpers.
    float run=vWreckP.x+vWreckP.z;
    float crossRun=vWreckP.x-vWreckP.z;
    float y=vWreckP.y*39.+.62*sin(crossRun*8.+vWreckP.y*13.);
    float footprint=fwidth(y);
    if(vWreck.x>.001){
      // Stagger the gouges. Each has its own pitch, centre, rake and
      // tapered ends, with small chips interrupting the exposed primer.
      float row=floor(y);
      float offset=fract(sin(row*78.233)*24634.6345);
      float u=run*(3.+offset*4.)+offset;
      vec3 seed=fract(sin(vec3(13.71,31.43,57.29)*row+
                          vec3(47.17,11.31,23.53)*floor(u))*4375.3);
      float along=fract(u)-.5;
      float centre=.5+.46*(seed.x-.5)+along*(seed.y-.5)*.8;
      float grain=fract(sin(dot(floor(vec2(crossRun*260.,y*9.)),vec2(12.9898,78.233)))*43758.5453);
      float wear=clamp(vWreck.x*1.35,0.,1.);
      float taper=1.-smoothstep(.04,.22+.27*seed.y,abs(along));
      float width=(.025+.12*seed.z*wear)*taper*(.45+.85*grain);
      float aa=clamp(footprint*.5,.014,.5);
      float gouge=1.-smoothstep(max(0.,width-aa),width+aa,abs(fract(y)-centre));
      gouge*=min(1.,width/aa);
      gouge=mix(gouge,width*2.,smoothstep(.36,1.,footprint));
      float primer=gouge*smoothstep(.22,.74,wear+.5*seed.z);
      scuff=wear*(.55+.45*grain);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.100,.094),scuff);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.53,.52,.49),primer*wear);
    }
    float crack=0.;
    if(vWreck.y>.001){
      vec3 q=vWreckP*vec3(55.,70.,55.);
      float c1=abs(sin(q.y+sin(q.z*.9)*2.6+q.x*.3)),c2=abs(sin(q.z*1.3-q.y*.7+sin(q.x*1.1)*2.));
      crack=(1.-smoothstep(.0,.09,min(c1,c2)))*step(.3,vWreck.y);
      diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.45*vWreck.y),vec3(.75),crack*.6);
    }`).replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    roughnessFactor=mix(roughnessFactor,.75,scuff);`).replace('#include <emissivemap_fragment>',`
    #include <emissivemap_fragment>
    totalEmissiveRadiance*=1.-smoothstep(.5,.95,vWreck.y)-.35*step(.3,vWreck.y)*(1.-smoothstep(.5,.95,vWreck.y));`);
  // The clearcoat goes where the paint is scuffed.
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',
    '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat*=1.-scuff;\n#endif');
}

// A cracked corner of the windscreen: the glass's own triangles near the
// lower corner, lifted 2 mm each way, with a drawn star of cracks.
let crackTexture=null;
function crackDecal(screen,side){
  if(!screen?.geometry)return null;
  const g=screen.geometry,pos=g.attributes.position,idx=g.index;
  const sz=side?1:-1;
  // The corner: the screen's lower front edge, 0.42 m out from the middle.
  let best=null;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    if(x<.2||z*sz<.3||z*sz>.55)continue;
    const score=x-Math.abs(z*sz-.42)*2;
    if(!best||score>best[3])best=[x,y,z,score];
  }
  if(!best)return null;
  const c=new T.Vector3(best[0]-.12,best[1]+.07,best[2]);
  const R=.27,tri=idx?idx.count/3:pos.count/3,out=[],uv=[];
  const a=new T.Vector3(),b=new T.Vector3(),d=new T.Vector3(),n=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3();
  // The plane's axes from the nearest triangle.
  let found=false;
  for(let t=0;t<tri;t++){
    const i0=idx?idx.getX(t*3):t*3,i1=idx?idx.getX(t*3+1):t*3+1,i2=idx?idx.getX(t*3+2):t*3+2;
    a.fromBufferAttribute(pos,i0);b.fromBufferAttribute(pos,i1);d.fromBufferAttribute(pos,i2);
    if(a.distanceTo(c)>R&&b.distanceTo(c)>R&&d.distanceTo(c)>R)continue;
    if(!found){n.copy(b).sub(a).cross(d.clone().sub(a)).normalize();if(n.y<0)n.negate();u.set(0,0,1).cross(n).normalize();v.copy(n).cross(u);found=true;}
    for(const p of [a,b,d]){
      out.push(p.x+n.x*.002,p.y+n.y*.002,p.z+n.z*.002);
      const q=p.clone().sub(c);uv.push(.5+q.dot(u)/(2*R),.5+q.dot(v)/(2*R));
    }
  }
  if(!out.length)return null;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(out,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  crackTexture??=drawCracks();
  const mat=new T.MeshBasicMaterial({map:crackTexture,transparent:true,depthWrite:false,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-2,toneMapped:false,opacity:.9});
  const mesh=new T.Mesh(geo,mat);
  mesh.name='Windscreen crack';mesh.renderOrder=6;
  mesh.position.copy(screen.position);mesh.quaternion.copy(screen.quaternion);mesh.scale.copy(screen.scale);
  return mesh;
}
function drawCracks(){
  const S=256,cv=typeof document!=='undefined'?document.createElement('canvas'):null;
  if(!cv)return null;
  cv.width=cv.height=S;
  const x=cv.getContext('2d');
  x.clearRect(0,0,S,S);
  let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  // The impact star and rings.
  x.strokeStyle='rgba(235,240,245,.95)';x.lineCap='round';
  const branch=(px,py,ang,len,w)=>{
    if(len<6||w<.3)return;
    x.lineWidth=w;x.beginPath();x.moveTo(px,py);
    let qx=px,qy=py;
    for(let k=0;k<5;k++){ang+=(rnd()-.5)*.5;qx+=Math.cos(ang)*len/5;qy+=Math.sin(ang)*len/5;x.lineTo(qx,qy);}
    x.stroke();
    if(rnd()<.6)branch(qx,qy,ang+(rnd()-.5)*1.4,len*.55,w*.7);
    if(rnd()<.4)branch(px+(qx-px)*.5,py+(qy-py)*.5,ang+(rnd()<.5?-1:1)*(.6+rnd()),len*.5,w*.6);
  };
  for(let k=0;k<11;k++)branch(S/2,S/2,k/11*Math.PI*2+rnd()*.3,40+rnd()*80,2.2);
  x.lineWidth=1;
  for(const r of [10,22,37]){x.beginPath();for(let k=0;k<=24;k++){const a=k/24*Math.PI*2,rr=r*(.8+.4*rnd());x.lineTo(S/2+Math.cos(a)*rr,S/2+Math.sin(a)*rr);}x.stroke();}
  const g=x.createRadialGradient(S/2,S/2,0,S/2,S/2,14);g.addColorStop(0,'rgba(255,255,255,.8)');g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle=g;x.fillRect(0,0,S,S);
  const t=new T.CanvasTexture(cv);t.colorSpace=T.SRGBColorSpace;
  return t;
}
