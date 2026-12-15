// Racing line, build c: brake points only (feel lane, Settings › Driving › Racing line).
// A thin, low-contrast dashed line where to place the car, one painted band
// across it where the car, as it is going now, has to start braking, and a
// small dot at the next apices. One ribbon, one draw call, one material: the
// dashes, the band and the dots are drawn in its fragment shader.
import * as T from 'three';

const AHEAD=125;         // ribbon segments (one per 2 m road station): ~250 m
const BEHIND=2;          // stations kept behind the car (chase camera)
const HALF=1.6;          // ribbon half-width (m), the band's reach either side
const LIFT=.01;          // over the road bed, with a polygon offset like tyre marks
const DECEL=7.5;         // comfortable braking (m/s²) the band is placed for
const GAP=2.5;           // speed to lose (m/s) before a band is worth painting
const REACH=320;         // how far ahead braking targets are searched (m)
const TIGHT=1/150;       // curvature (1/m) that makes a bend worth an apex dot
const PERIOD=3;          // dash period (m); BASE is a multiple of it
const BASE=24;

// Pale steel for the line, warmer white for the apex, a muted brick red band.
const LINE=0xa7bfcc,APEX=0xe8eef0,BAND=0xc4473a;
// Self-light so the paint stays legible beyond the headlights, never glowing.
const GLOW={day:0,golden:0,dusk:.07,night:.14};

export function racingLineView(scene,host){
  const N=AHEAD+BEHIND+1;
  const position=new Float32Array(N*2*3),lane=new Float32Array(N*2*2),normal=new Float32Array(N*2*3);
  for(let i=0;i<N*2;i++)normal[i*3+1]=1;
  const index=[];
  // Wound to face up: the road's lateral axis is mirrored (Drive's frame),
  // so left, right, next-left is anticlockwise seen from above.
  for(let k=0;k<N-1;k++){const a=k*2;index.push(a,a+1,a+2,a+1,a+3,a+2);}
  const geometry=new T.BufferGeometry();
  const posAttr=new T.BufferAttribute(position,3).setUsage(T.DynamicDrawUsage);
  const laneAttr=new T.BufferAttribute(lane,2).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',posAttr);
  geometry.setAttribute('normal',new T.BufferAttribute(normal,3));
  geometry.setAttribute('lane',laneAttr);
  geometry.setIndex(index);

  // x: car station (relative to the base), y: self-light, z: band self-light boost.
  const uCar=new T.Vector4(0,0,1.6,0);
  // x: band station, y: band depth (m), z: band opacity.
  const uBrake=new T.Vector4(0,2,0,0);
  // x,y: first apex station and opacity; z,w: the second.
  const uApex=new T.Vector4(0,0,0,0);
  const cLine=new T.Color(LINE),cApex=new T.Color(APEX),cBand=new T.Color(BAND);
  const material=new T.MeshStandardMaterial({
    name:'Racing line c',color:0xffffff,roughness:.78,metalness:0,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4
  });
  material.forceSinglePass=true;
  material.customProgramCacheKey=()=>'racing-line-c-1';
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{lineCar:{value:uCar},lineBrake:{value:uBrake},lineApex:{value:uApex},
      lineColour:{value:cLine},apexColour:{value:cApex},bandColour:{value:cBand}});
    shader.vertexShader='attribute vec2 lane;\nvarying vec2 vLane;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLane=lane;');
    shader.fragmentShader=`varying vec2 vLane;
uniform vec4 lineCar,lineBrake,lineApex;
uniform vec3 lineColour,apexColour,bandColour;
float dotAt(float s,float a,float fs,float fa,float sc){
  // A 0.28 m dot that never shrinks under about two pixels.
  float ra=max(.28,2.*fa),rs=max(.28,2.5*fs);
  float d=length(vec2(a/ra,(s-sc)/rs)),e=max(fa/ra,fs/rs);
  return 1.-smoothstep(1.-e,1.+e,d);
}
`+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
  float lineSelf=0.;
  {
  float s=vLane.x,a=vLane.y,d=s-lineCar.x;
  float fs=max(fwidth(s),1e-4),fa=max(fwidth(a),1e-4);
  // The line: 16 cm, never thinner than ~1.5 px (fading instead), dashed near
  // and continuous where the dashes would shimmer.
  float hw=.08,w=max(hw,.75*fa);
  float core=(1.-smoothstep(w-.5*fa,w+.5*fa,abs(a)))*hw/w;
  float ph=mod(s,${PERIOD.toFixed(1)});
  float dash=clamp((.5-abs(ph-.5))/fs+.5,0.,1.);
  dash=mix(dash,${(1/PERIOD).toFixed(3)},smoothstep(.35,1.2,fs));
  float reach=smoothstep(3.,12.,d)*(1.-smoothstep(115.,175.,d));
  float la=.5*core*dash*reach;
  // Apex dots on the line.
  float pa=.82*max(lineApex.y*dotAt(s,a,fs,fa,lineApex.x),lineApex.w*dotAt(s,a,fs,fa,lineApex.z))*smoothstep(1.,6.,d)*(1.-smoothstep(130.,190.,d));
  // The brake band: its near edge is the brake point; at least 3 px deep.
  float b=s-lineBrake.x,depth=max(lineBrake.y,3.*fs);
  float bandMask=smoothstep(-.5*fs,.5*fs,b)*(1.-smoothstep(depth-.5*fs,depth+.5*fs,b))
    *(1.-smoothstep(${(HALF-.35).toFixed(2)}-fa,${(HALF-.1).toFixed(2)},abs(a)));
  float ba=.85*lineBrake.z*bandMask*smoothstep(-3.,1.,d)*(1.-smoothstep(205.,240.,d));
  // Over-composite line, apex, band.
  vec3 c=lineColour;float alpha=la;
  float a2=pa+alpha*(1.-pa);c=a2>0.?(apexColour*pa+c*alpha*(1.-pa))/a2:c;alpha=a2;
  float a3=ba+alpha*(1.-ba);c=a3>0.?(bandColour*ba+c*alpha*(1.-ba))/a3:c;alpha=a3;
  if(alpha<.003)discard;
  diffuseColor=vec4(c,alpha*diffuseColor.a);
  lineSelf=lineCar.y*mix(1.,lineCar.z,ba/max(alpha,1e-3));
  }`)
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n  totalEmissiveRadiance=diffuseColor.rgb*lineSelf;');
  };
  const mesh=new T.Mesh(geometry,material);
  mesh.name='Racing line';
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;mesh.castShadow=false;
  mesh.renderOrder=1;
  mesh.visible=false;
  // quality.js shows mirror=false objects on every main pass and hides them
  // offscreen, so the holder carries the flag and the mesh its own visibility.
  const holder=new T.Group();
  holder.name='Racing line holder';
  holder.userData.mirror=false;
  holder.add(mesh);
  scene.add(holder);

  let line=null,apices=null,apexCount=0;
  const at={offset:0,speed:0,curvature:0,heading:0},f={};
  let built=-1,base=0;
  // Brake band state: where it is drawn, the target it brakes for, latched once close.
  let band=0,target=0,has=false,latched=false,latchTo=0,show=0,lost=0,vLast=-1,sLast=0,accel=0,depth=2;
  const debug=globalThis.__debug?(globalThis.__debug.lineC={band:0,target:0,show:0,latched:false,apex:0,speed:0}):null;

  // Apex of each bend tighter than TIGHT: the station where the line is most
  // to the inside (the middle of the run if it holds there).
  function findApices(){
    const {n,from,step,offset,curvature}=line;
    apices=new Float64Array(Math.ceil(n/3)+1);apexCount=0;
    let i=0;
    while(i<n){
      const sg=Math.sign(curvature[i]);
      if(Math.abs(curvature[i])<TIGHT){i++;continue;}
      let j=i;
      while(j<n&&Math.abs(curvature[j])>=TIGHT&&Math.sign(curvature[j])===sg)j++;
      if((j-i)*step>=6){
        let best=-Infinity;
        for(let t=i;t<j;t++)best=Math.max(best,offset[t]*sg);
        let a=-1,b=-1;
        for(let t=i;t<j;t++)if(offset[t]*sg>=best-.03){if(a<0)a=t;b=t;}
        apices[apexCount++]=from+(a+b)/2*step;
      }
      i=j;
    }
  }

  // Ribbon from station index i0 (road stations, 2 m), lying on the road bed.
  function build(i0){
    const world=host.world,step=world.step2;
    base=Math.floor(i0*step/BASE)*BASE;
    for(let k=0;k<N;k++){
      const s=(i0+k)*step;
      world.frame(s,f);
      line.at(s,at);
      const edge=Math.max(0,f.w-.2),u=at.offset;
      const z=f.z+LIFT;
      for(let side=0;side<2;side++){
        const uu=Math.max(-edge,Math.min(edge,u+(side?HALF:-HALF)));
        const o=(k*2+side)*3;
        position[o]=f.x-f.ty*uu;position[o+1]=z;position[o+2]=f.y+f.tx*uu;
        const q=(k*2+side)*2;
        lane[q]=s-base;lane[q+1]=uu-u;
      }
    }
    posAttr.needsUpdate=true;laneAttr.needsUpdate=true;
    built=i0;
  }

  // Where the car, as it is going, must start braking for the line's speed
  // ahead: the earliest meeting of its own speed curve (its present
  // acceleration, if any) with a DECEL braking curve down to each target.
  function brakePoint(s,v,acc){
    const {from,step,n,speed}=line;
    const i0=Math.max(0,Math.ceil((s-from)/step)),i1=Math.min(n-1,i0+Math.ceil(REACH/step));
    let best=Infinity,bi=-1;
    for(let i=i0;i<=i1;i++){
      const sT=from+i*step,vt=speed[i];
      const reach2=v*v+2*acc*(sT-s);
      if(reach2<=(vt+GAP)*(vt+GAP))continue;
      const x=(vt*vt-v*v+2*DECEL*sT+2*acc*s)/(2*(DECEL+acc));
      // A brake point already behind the car is missed; it cannot be painted.
      if(x>s&&x<best){best=x;bi=i;}
    }
    // The band holds until the slowest point of the bend it brakes for.
    if(bi>=0){while(bi<n-1&&speed[bi+1]<=speed[bi]+.05)bi++;target=from+bi*step;}
    return best;
  }

  return {
    update(p,dt,state){
      const on=host.settings.line&&host.settings.line!=='off'&&(state==='countdown'||state==='running'||state==='paused');
      if(!on){if(mesh.visible)mesh.visible=false;vLast=-1;return;}
      // A new run, a restart or a jump: forget the band.
      if(vLast<0||Math.abs(p.s-sLast)>50){latched=has=false;show=0;}
      sLast=p.s;
      if(!line){line=host.aids.line;findApices();}
      mesh.visible=true;
      const world=host.world,s=p.s,v=Math.max(0,p.speed);
      const i0=Math.max(0,Math.floor(s/world.step2)-BEHIND);
      if(i0!==built)build(i0);

      // Acceleration, smoothed; only what the car is gaining counts.
      if(dt>0&&state==='running'&&vLast>=0){const raw=(v-vLast)/dt;accel+=(Math.max(-20,Math.min(20,raw))-accel)*Math.min(1,dt*2.5);}
      else accel=0;
      vLast=v;
      if(latched&&(s>latchTo||s>band+250))latched=false;
      if(!latched){
        // No new band while the car is still shedding speed: it would flicker.
        const x=state==='running'&&(has||accel>-2.5)?brakePoint(s,v,Math.max(0,Math.min(4,accel))):Infinity;
        if(x<Infinity){
          // Follow small moves smoothly; jump to a new bend.
          if(!has||Math.abs(x-band)>12||dt===0)band=x;else band+=(x-band)*Math.min(1,dt*5);
          has=true;lost=0;
          // Close, or the driver is already braking for it: paint it down.
          if(band-s<Math.max(8,v*.6)||accel<-2.5){latched=true;latchTo=target;}
        }else if(has&&(lost+=dt)>.4)has=false;
      }
      const want=has||latched?1:0;
      show=dt>0?show+(want-show)*Math.min(1,dt*6):want;

      // Next two apices ahead.
      let lo=0,hi=apexCount;
      while(lo<hi){const m=(lo+hi)>>1;if(apices[m]<s-3)lo=m+1;else hi=m;}
      uApex.set(lo<apexCount?apices[lo]-base:0,lo<apexCount?1:0,lo+1<apexCount?apices[lo+1]-base:0,lo+1<apexCount?1:0);
      uCar.x=s-base;
      uCar.y=GLOW[scene.userData.daylight]??0;
      if(!latched)depth=Math.max(1.2,Math.min(3.5,.6+.07*v));
      uBrake.set(band-base,depth,show,0);
      if(debug){debug.band=band;debug.target=target;debug.show=show;debug.latched=latched;debug.apex=lo<apexCount?apices[lo]:0;debug.speed=v;}
    }
  };
}
