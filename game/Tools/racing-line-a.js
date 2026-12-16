// The racing line drawn on the road (Settings › Driving › Racing line, off by
// default): one painted ribbon along Tools/assists.js racingLine,
// from just ahead of the car to 150-250 m ahead (further the faster the car
// goes), where it fades out. 1.1 m wide by the car, widening to 2.6 m by
// 70 m so it shows either side of the car in chase and stays a band far off.
//
// Colour, worked out per vertex in the shader from the car's speed:
//  - blue where the car can carry its speed (flat out or holding it);
//  - amber where it is within a few m/s of having to brake;
//  - red over the stretch where, at its current speed, it has to brake: the
//    speed it must have there (the line's racing pace, reached from behind at
//    a comfortable COMFORT m/s²) is below the car's and still falling towards
//    the apex. Brake well and the red stays just ahead of the nose; brake late
//    and it starts under it. Mid-corner and on the exit it is blue again.
// Semi-transparent with soft edges, so the road's own markings show through.
// Unlit, dimmed at dusk and night so it reads as paint, not a glow.
//
// It sits on the drawn asphalt: Tools/course-road.js lays the bed flat across
// at the route's height, so the ribbon takes the route's height at each
// station (elevation and grade) plus LIFT, with a polygon offset as well.
//
// Cost: one draw call (front faces only). The geometry is a ring of stations
// every 2 m at fixed route stations; as the car moves on, only the new
// stations are written and uploaded (a few dozen bytes a frame at speed, the
// whole ring only after a restart or a jump back). Everything that changes
// with the car (fade, colour, braking zone) is uniforms. Off: the material is
// invisible, so nothing is drawn or updated.
//
// Why the first build "never showed" (fix/racing-line, Tests/racing-line-diag.mjs
// on the RTX 3060 Ti): it was drawn every frame, but as a pale chalk at half
// cover with no edge it only lifted the asphalt from grey 95 to 133, read as
// wear beside the white centre line; and its red came 170-200 m ahead, inside
// the distance fade. Hence saturated hues, more cover, a feathered edge, and
// amber well before the red.
import * as T from 'three';

const STEP=2;               // m between stations
const MAX=192;              // ring slots: 382 m, from ~110 m behind the car to AHEAD
const AHEAD=262;            // m kept ahead of the car (the longest drawn line is 250 m)
const HALF=.55;             // half width near the car, m
const WIDEN=2.4;            // width from 70 m ahead on, against near: it shows either side of the car in chase
const LIFT=.035;            // above the route height, m (the drawn bed is at +0..1 cm)
const NEAR=2,FADE_IN=10;    // m ahead of the car: begins, fully drawn
const COMFORT=8;            // m/s² a driver brakes at without drama
const GONE=-1e6;            // station outside the line: never drawn
// Paint: sky blue (apart from grey asphalt and green verges), amber, red
// (sRGB), and how much each covers the road.
const FLAT=0x3eb4ee,AMBER=0xf08a2e,RED=0xe0473a;   // amber leans orange: never the yellow of road paint
const OPACITY={flat:.8,amber:.86,red:.92};
// Brightness by time of day (fraction of the day paint), so the line stays
// paint on a dark road rather than a lamp.
const LEVEL={day:1,golden:.9,dusk:.68,night:.56};

const vertexShader=`
attribute vec4 station;   // route s, speed needed there, braking it needs (m/s²), side -1..1
attribute vec2 across;    // unit vector across the line towards side +1 (scene x, z)
uniform float lineS,lineSpeed,lineFar,lineLevel;
uniform vec3 lineFlat,lineAmber,lineRed;
uniform vec3 lineOpacity;
varying vec4 vPaint;
varying float vSide;
void main(){
  float d=station.x-lineS;
  float fade=smoothstep(${NEAR.toFixed(1)},${FADE_IN.toFixed(1)},d)*(1.-smoothstep(lineFar-60.,lineFar,d));
  // Still slowing towards the apex: a braking rate, not a held mid-corner speed.
  float slowing=smoothstep(1.5,4.,station.z);
  float over=lineSpeed-station.y;
  float warm=smoothstep(-6.,-.5,over)*slowing;
  float hot=smoothstep(.5,3.,over)*slowing;
  vec3 colour=mix(mix(lineFlat,lineAmber,warm),lineRed,hot)*lineLevel;
  float alpha=mix(mix(lineOpacity.x,lineOpacity.y,warm),lineOpacity.z,hot)*fade;
  vPaint=vec4(colour,alpha);
  vSide=station.w;
  // Wider with distance, so it stays a band rather than a hairline far off.
  float grow=${HALF.toFixed(2)}*(${WIDEN.toFixed(2)}-1.)*clamp((d-4.)/66.,0.,1.)*station.w;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position+vec3(across.x,0.,across.y)*grow,1.);
}`;
const fragmentShader=`
varying vec4 vPaint;
varying float vSide;
void main(){
  // Soft edges: full paint over the middle half, feathered to nothing at the sides.
  float edge=1.-smoothstep(.55,1.,abs(vSide));
  gl_FragColor=vec4(vPaint.rgb,vPaint.a*edge);
  #include <colorspace_fragment>
}`;

// The speed the line needs at each of its samples, reached from behind at
// COMFORT (a backward pass over the racing pace), and the braking that takes.
// Independent of the car, so it is worked out once per line.
export function lineEnvelope(line,comfort=COMFORT){
  const {n,step,speed}=line,need=new Float32Array(n),brake=new Float32Array(n);
  need[n-1]=speed[n-1];
  for(let j=n-2;j>=0;j--){const a=need[j+1];need[j]=Math.min(speed[j],Math.sqrt(a*a+2*comfort*step));}
  for(let j=0;j<n;j++){const a=need[j],b=need[Math.min(n-1,j+1)];brake[j]=(a*a-b*b)/(2*step);}
  return {need,brake};
}

// The ribbon's two edge points at route station s into out (scene x, y, z for
// left then right), its needed speed and braking (6, 7) and the unit vector
// across it (8, 9: scene x, z).
export function stationAt(s,{line,drive,envelope},out){
  const f=drive.at(s),L=line.at(s,scratch);
  const sn=Math.sin(f.yaw),cs=Math.cos(f.yaw),u=L.offset;
  // Drive's lateral axis: x -= sin(yaw)·u, y += cos(yaw)·u.
  const cx=f.x-sn*u,cy=f.y+cs*u,z=f.z+LIFT;
  // Across the line itself (it slants against the road by du/ds).
  const q=Math.tan(L.heading),dx=cs-sn*q,dy=sn+cs*q,l=Math.hypot(dx,dy);
  const ax=-dy/l*HALF,ay=dx/l*HALF;
  // Route (x, y, z) is scene (x, z, y). Left is the line's +lateral side.
  out[0]=cx+ax;out[1]=z;out[2]=cy+ay;
  out[3]=cx-ax;out[4]=z;out[5]=cy-ay;
  out[8]=ax/HALF;out[9]=ay/HALF;
  return envelopeAt(s,line,envelope,out);
}
// Needed speed and braking at route station s into out[6], out[7].
export function envelopeAt(s,line,{need,brake},out){
  const k=Math.min(Math.max((s-line.from)/line.step,0),line.n-1),j=Math.min(line.n-2,Math.floor(k)),t=k-j;
  out[6]=need[j]+(need[j+1]-need[j])*t;
  out[7]=brake[j]+(brake[j+1]-brake[j])*t;
  return out;
}
const scratch={};

export function racingLineView(scene,host){
  const {drive,settings}=host;
  const pos=new Float32Array(MAX*6),sta=new Float32Array(MAX*8),acr=new Float32Array(MAX*4);
  // Quads between consecutive slots, the last one closing the ring. The seam
  // (newest slot to oldest) joins two stations the fade has already hidden.
  const index=new Uint16Array(MAX*6);
  for(let i=0;i<MAX;i++){
    const a=2*i,b=2*((i+1)%MAX);
    // Left, right, next left; right, next right, next left: faces up.
    index.set([a,b,a+1,a+1,b,b+1],i*6);
  }
  for(let i=0;i<MAX;i++)sta[i*8]=sta[i*8+4]=GONE;
  const g=new T.BufferGeometry();
  const P=new T.BufferAttribute(pos,3).setUsage(T.DynamicDrawUsage);
  const S=new T.BufferAttribute(sta,4).setUsage(T.DynamicDrawUsage);
  const A=new T.BufferAttribute(acr,2).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',P);g.setAttribute('station',S);g.setAttribute('across',A);
  g.setIndex(new T.BufferAttribute(index,1));

  const uniforms={
    lineS:{value:0},lineSpeed:{value:0},lineFar:{value:150},lineLevel:{value:1},
    lineFlat:{value:new T.Color(FLAT)},lineAmber:{value:new T.Color(AMBER)},lineRed:{value:new T.Color(RED)},
    lineOpacity:{value:new T.Vector3(OPACITY.flat,OPACITY.amber,OPACITY.red)}};
  const material=new T.ShaderMaterial({name:'Racing line paint',uniforms,vertexShader,fragmentShader,
    transparent:true,depthWrite:false,toneMapped:false,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-8});
  material.visible=false;
  const mesh=new T.Mesh(g,material);
  mesh.name='Racing line';
  mesh.frustumCulled=false;   // the ring's bounds change every frame
  mesh.matrixAutoUpdate=false;
  // After the road, the kerbs and the paint, with the other see-through things.
  mesh.renderOrder=1;
  // Tools/quality.js cullWorld leaves it alone.
  mesh.userData.cull=false;
  scene.add(mesh);
  // The main view only: the mirrors and the reflection probe never show it.
  // Ultra's main pass reaches this hook with no target (Tools/cinema.js).
  let on=false;
  const before=scene.onBeforeRender;
  scene.onBeforeRender=function(r,s,camera,target){
    mesh.visible=on&&!target;
    return before.call(this,r,s,camera,target);
  };

  const debug={on:false,speed:0,far:0,brakeFrom:-1,brakeTo:-1,writes:0,rewrites:0,
    // Scene points of the ribbon's middle d metres ahead of the car, with the
    // paint the shader gives them (for tests and captures).
    sample(ds){return ds.map(d=>{
      if(!state.ready)return null;
      const s=state.s0+d;stationAt(s,state,tmp);
      return {d,x:(tmp[0]+tmp[3])/2,y:tmp[1],z:(tmp[2]+tmp[5])/2,heat:heat(tmp[6],tmp[7])};
    });}};
  if(globalThis.window?.__debug)window.__debug.racingLineA=debug;
  const state={ready:false,line:null,drive,envelope:null,s0:0};
  const tmp=new Float32Array(10);
  const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
  // The shader's braking weight, for the debug readout.
  const heat=(need,brake)=>smooth(.5,3,state.speed-need)*smooth(1.5,4,brake);

  // Ring state: stations k (route s = STEP·k) from head-MAX+1 to head.
  let head=-Infinity;
  function write(k){
    const slot=((k%MAX)+MAX)%MAX,s=k*STEP,o=slot*6,q=slot*8;
    const line=state.line,inside=s>=line.from&&s<=line.to;
    // Past either end of the line: a hidden copy of the end station, so the
    // quads out to it collapse instead of stretching to a stale slot.
    stationAt(Math.min(Math.max(s,line.from),line.to),state,tmp);
    pos.set(tmp.subarray(0,6),o);
    sta[q]=sta[q+4]=inside?s:GONE;
    sta[q+1]=sta[q+5]=tmp[6];
    sta[q+2]=sta[q+6]=tmp[7];
    sta[q+3]=1;sta[q+7]=-1;
    acr[slot*4]=acr[slot*4+2]=tmp[8];acr[slot*4+1]=acr[slot*4+3]=tmp[9];
    debug.writes++;
    return slot;
  }
  function upload(first,count){
    P.addUpdateRange(first*6,count*6);S.addUpdateRange(first*8,count*8);A.addUpdateRange(first*4,count*4);
  }
  function fill(to){
    const from=Math.max(head+1,to-MAX+1);
    if(from>to)return;
    if(to-from+1>=MAX)debug.rewrites++;
    let run=-1,len=0;
    for(let k=from;k<=to;k++){
      const slot=write(k);
      if(run>=0&&slot===run+len)len++;
      else{if(len)upload(run,len);run=slot;len=1;}
    }
    if(len)upload(run,len);
    P.needsUpdate=S.needsUpdate=A.needsUpdate=true;
    head=to;
  }

  function hide(){
    material.visible=false;on=false;mesh.visible=false;
    debug.on=false;
  }

  return {
    mesh,debug,
    update(p,dt,mode){
      const want=settings.line&&settings.line!=='off'&&(mode==='countdown'||mode==='running'||mode==='paused');
      // Kept while off too, so debug.sample still points at the road ahead.
      state.s0=p.s;state.speed=Math.max(0,p.speed||0);
      if(!want){if(material.visible)hide();return;}
      if(!state.line){
        state.line=host.aids.line;
        state.envelope=lineEnvelope(state.line);
      }
      const v=Math.max(0,p.speed||0),s0=p.s;
      // The drawn length grows with speed: 150 m at 72 km/h, 250 m by 144 km/h.
      const far=Math.min(250,150+Math.max(0,v-20)*5);
      const want0=Math.ceil((s0+AHEAD)/STEP);
      // A jump back past the ring's tail (restart, recovery) rewrites it.
      if(!material.visible||s0-NEAR<(head-MAX+1)*STEP)head=-Infinity;
      fill(want0);
      state.ready=true;
      const u=uniforms;
      u.lineS.value=s0;u.lineSpeed.value=v;u.lineFar.value=far;
      u.lineLevel.value=LEVEL[scene.userData.daylight]??1;
      material.visible=true;on=true;
      // Where the red is, for tests and captures (a scan of the envelope, no upload).
      let from=-1,to=-1;
      for(let d=NEAR;d<=far;d+=STEP){
        envelopeAt(s0+d,state.line,state.envelope,tmp);
        if(heat(tmp[6],tmp[7])>.5){if(from<0)from=d;to=d;}else if(from>=0)break;
      }
      debug.brakeFrom=from;debug.brakeTo=to;
      debug.on=true;debug.speed=v;debug.far=far;
    },
  };
}
