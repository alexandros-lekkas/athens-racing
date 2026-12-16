// The racing line drawn on the road (feel lane, Settings › Driving › Racing
// line), build a: one continuous painted ribbon half a metre wide, laid on
// the asphalt along Tools/assists.js racingLine from just ahead of the car
// to 150-250 m ahead (further the faster the car goes), where it fades out.
//
// Colour: a pale chalk neutral where the car can carry its speed, warming to
// the game's accent red only over the stretch where the car, at its current
// speed, has to brake: where the speed it must have at each point ahead
// (the line's racing-pace profile, then reached from behind at a
// comfortable COMFORT m/s²) is below the car's speed and still falling
// towards the apex. Brake well and the red stays just ahead of the nose;
// brake late and it starts under it. Mid-corner and on the exit it is pale.
//
// The ribbon is paint, not light: a lit standard material, so sun, shade,
// headlamps and the air of each light state fall on it as on the road. It
// lifts a little at dusk and night (dim retroreflective paint) so the
// braking stretch past the headlamps still reads. Semi-transparent, so the
// road's own markings show through it.
//
// Cost: one draw call, at most MAX-1 quads (≤ 2·MAX triangles), rebuilt
// in place each frame with no allocation. Off: the material is invisible
// (nothing drawn) and the line is never built.
import * as T from 'three';

const MAX=132;              // stations, every 2 m: 262 m of ribbon at most
const HALF=.25;             // half width, m
const LIFT=.012;            // above the bed, m (with polygon offset, as tyre marks)
const NEAR=1.5,FADE_IN=8;   // m ahead of the car: begins, fully drawn
const COMFORT=8;            // m/s² a driver brakes at without drama
const REACH=330;            // m looked past the drawn end for braking (69 m/s at 8 m/s²)
const CARRY=0xd6d1c4, BRAKE=0xd8392b;   // chalk; the accent (#ff3b2f) as paint
// Carry sits well under the road's white paint (r1a shots: .42 read as
// bright as a marking in cockpit by day).
const OPACITY={carry:.34,brake:.8};
// Self-light by time of day (fraction of the paint's albedo).
const GLOW={day:0,golden:0,dusk:.035,night:.055};

export function racingLineView(scene,host){
  const {drive,world,settings}=host;
  const pos=new Float32Array(MAX*6),nor=new Float32Array(MAX*6),band=new Float32Array(MAX*6);
  const index=new Uint16Array((MAX-1)*6);
  for(let i=0;i<MAX-1;i++){
    const a=2*i;
    // Left, right, next left / right, next right, next left: faces up.
    index.set([a,a+1,a+2,a+1,a+3,a+2],i*6);
  }
  const g=new T.BufferGeometry();
  const P=new T.BufferAttribute(pos,3).setUsage(T.DynamicDrawUsage);
  const N=new T.BufferAttribute(nor,3).setUsage(T.DynamicDrawUsage);
  const B=new T.BufferAttribute(band,3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',P);g.setAttribute('normal',N);g.setAttribute('band',B);
  g.setIndex(new T.BufferAttribute(index,1));
  g.setDrawRange(0,0);

  const uniforms={lineCarry:{value:new T.Color(CARRY)},lineBrake:{value:new T.Color(BRAKE)},lineGlow:{value:0}};
  const material=new T.MeshStandardMaterial({
    name:'Racing line paint',color:0xffffff,roughness:.7,metalness:0,transparent:true,depthWrite:false,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4,
  });
  material.visible=false;
  material.customProgramCacheKey=()=>'racing-line-a-1';
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='attribute vec3 band;\nvarying vec3 vBand;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vBand=band;');
    shader.fragmentShader='uniform vec3 lineCarry;\nuniform vec3 lineBrake;\nuniform float lineGlow;\nvarying vec3 vBand;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      // band: x across (-1..1), y opacity, z braking (0 carry .. 1 brake).
      // Edges: a pixel of antialiasing, a soft painted feather, and a ribbon
      // narrower than a pixel fades instead of breaking into dashes.
      float across=abs(vBand.x),fw=max(fwidth(vBand.x),1e-4);
      float edge=clamp((1.-across)/fw,0.,1.)*smoothstep(0.,.3,1.-across);
      diffuseColor.rgb=mix(lineCarry,lineBrake,vBand.z);
      diffuseColor.a=vBand.y*edge;`)
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*lineGlow;');
  };
  const mesh=new T.Mesh(g,material);
  mesh.name='Racing line';
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;
  mesh.castShadow=false;
  mesh.renderOrder=1;
  // Kept out of the mirrors and the reflection probe (Tools/quality.js
  // cullWorld shows it in the main pass only); its draw is switched by the
  // material, not by visible, which cullWorld owns.
  mesh.userData.mirror=false;
  mesh.userData.cull=false;
  mesh.visible=false;
  scene.add(mesh);

  // Scratch, reused every frame.
  const F={},L={};
  const S=new Float64Array(MAX),Z=new Float64Array(MAX);
  const env=new Float32Array(Math.ceil((262+REACH)/2)+8);
  const debug={on:false,speed:0,far:0,brakeFrom:-1,brakeTo:-1};
  if(globalThis.window?.__debug)window.__debug.racingLineA=debug;
  let light='';

  // The profile's window: from, step, first index, last slot.
  const E=new Float64Array(4);
  function envAt(s){
    const m=E[3],x=Math.min(Math.max((s-E[0])/E[1]-E[2],0),m-1e-6),i=Math.floor(x),t=x-i;
    return env[i]+(env[Math.min(i+1,m)]-env[i])*t;
  }
  const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};

  function hide(){
    material.visible=false;
    debug.on=false;
  }

  return {
    mesh,
    update(p,dt,state){
      const on=settings.line&&settings.line!=='off'&&(state==='countdown'||state==='running'||state==='paused');
      if(!on){if(material.visible)hide();return;}
      const line=host.aids.line;
      // Drawn in the main pass even if cullWorld never registered the mesh
      // (it toggles visible per pass for the ones it did).
      if(!mesh.visible)mesh.visible=true;
      const v=Math.max(0,p.speed||0),s0=p.s;
      // The drawn length grows with speed: 150 m at 72 km/h, 250 m by 144 km/h.
      const far=Math.min(250,150+Math.max(0,v-20)*5);
      const end=Math.min(line.to,world.length??drive.length??Infinity);
      let k=Math.ceil((s0+NEAR)/2);
      let n=0;
      for(;n<MAX;n++,k++){
        const s=2*k;
        if(s>end||s-s0>far+2)break;
        S[n]=s;
      }
      if(n<2){g.setDrawRange(0,0);material.visible=true;debug.on=true;return;}

      // Speed it must have at each line sample from here on, reached from
      // behind at COMFORT: the racing-pace profile, then a backward pass.
      const {from,step,speed}=line,ln=line.n;
      const j0=Math.max(0,Math.floor((s0-from)/step));
      const j1=Math.min(ln-1,Math.ceil((s0+far+REACH-from)/step),j0+env.length-1);
      env[j1-j0]=speed[j1];
      for(let j=j1-1;j>=j0;j--){
        const ahead=env[j+1-j0];
        env[j-j0]=Math.min(speed[j],Math.sqrt(ahead*ahead+2*COMFORT*step));
      }
      E[0]=from;E[1]=step;E[2]=j0;E[3]=j1-j0;

      // Bed heights first (for the grade), then the ribbon.
      for(let i=0;i<n;i++)Z[i]=world.frame(S[i],F).z;
      let brakeFrom=-1,brakeTo=-1;
      for(let i=0;i<n;i++){
        const s=S[i],d=s-s0;
        line.at(s,L);
        world.frame(s,F);
        const u=L.offset,cx=F.x-F.ty*u,cy=F.y+F.tx*u,z=Z[i]+LIFT;
        // Across the line itself (it slants against the road by du/ds).
        const q=Math.tan(L.heading),r=1/Math.sqrt(1+q*q);
        const ax=(-F.ty-F.tx*q)*r*HALF,ay=(F.tx-F.ty*q)*r*HALF;
        const o=i*6;
        // Route (x, y, z) is scene (x, z, y).
        pos[o]=cx-ax;pos[o+1]=z;pos[o+2]=cy-ay;
        pos[o+3]=cx+ax;pos[o+4]=z;pos[o+5]=cy+ay;
        const a=Math.max(0,i-1),b=Math.min(n-1,i+1),grade=(Z[b]-Z[a])/(2*(b-a));
        const nx=-F.tx*grade,nz=-F.ty*grade,nl=1/Math.sqrt(1+nx*nx+nz*nz);
        nor[o]=nor[o+3]=nx*nl;nor[o+1]=nor[o+4]=nl;nor[o+2]=nor[o+5]=nz*nl;
        // Braking: slower than the car here, and still slowing (the
        // profile falls at a braking rate, not a held mid-corner speed).
        const e=envAt(s),e2=envAt(s+2),fall=(e*e-e2*e2)/4;
        const heat=smooth(.5,3,v-e)*smooth(1.5,4,fall);
        if(heat>.5){if(brakeFrom<0)brakeFrom=d;brakeTo=d;}
        const alpha=(OPACITY.carry+(OPACITY.brake-OPACITY.carry)*heat)
          *smooth(NEAR,FADE_IN,d)*(1-smooth(far-60,far,d));
        band[o]=-1;band[o+3]=1;
        band[o+1]=band[o+4]=alpha;
        band[o+2]=band[o+5]=heat;
      }
      P.needsUpdate=N.needsUpdate=B.needsUpdate=true;
      P.clearUpdateRanges();N.clearUpdateRanges();B.clearUpdateRanges();
      P.addUpdateRange(0,n*6);N.addUpdateRange(0,n*6);B.addUpdateRange(0,n*6);
      g.setDrawRange(0,(n-1)*6);

      const now=scene.userData.daylight;
      if(now!==light){light=now;uniforms.lineGlow.value=GLOW[now]??0;}
      material.visible=true;
      debug.on=true;debug.speed=v;debug.far=far;debug.brakeFrom=brakeFrom;debug.brakeTo=brakeTo;
    },
  };
}
