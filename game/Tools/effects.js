import * as T from 'three';
import {outputOnly} from './high-output.js';
import {night as block,WEATHER} from './night-light.js';
import {SLICE_RAIL} from './road-joins.js';

// Tyre smoke, dust, gravel, leaves and debris, sparks, glass glints, brake
// glow and the marks left on road, rail and wall; and the pad's rumble.
//
//   const fx=effects(scene,{software});   once, after the road and lights are in the scene
//   fx.update(pose,wheelWorldPositions,dt,daylight);   every frame (dt 0 while paused)
//   fx.reset();
//   warmEffects(renderer,scene,camera);   once at load, compiles all three programs
//   const pad=padRumble();  pad.update(pose,dt,{active,level});   every frame (Gamepad API)
//
// Three draw calls whatever happens: smoke, dust, gravel chips, leaves and
// plastic (one alpha-blended pool, lit by the scene's sun, sky and the car's
// lamps), sparks, glass glints and brake glow (additive), and the
// ring-buffered marks on the asphalt, the rail and the wall. Every buffer is
// allocated here; update() allocates nothing.
//
// Pose fields read (a missing field counts as 0): x y z yaw speed lateral
// yawRate steer rearSlip frontSlipAngle rearSlipAngle lockup handbrake
// contacts scrape s abs absPulse, and if supplied: lift (drive.lift), offset
// (drive.offset), brake (pedal 0..1), edgeKind (drive.edgeKind: rail, wall,
// seawall or bank), and from Tools/contact.js impact {id
// kind strength x y z age} and surface (per wheel, an index into SURFACES:
// asphalt kerb paving gravel sand grass).

export const MARK_QUADS=4000;
const SMOKE=400, SMOKE_SOFT=120, SPARKS=180, SPARKS_SOFT=72, GLOWS=4;
// Pool kinds: tyre smoke, dust, a solid chip (gravel, plastic, paint, bark), a
// leaf, and the water mist a rolling tyre lifts off a wet road.
const SMOKE_KIND=0, DUST_KIND=1, CHIP=2, LEAF=3, SPRAY=4;
const isSolid=kind=>kind===CHIP||kind===LEAF;
const G=9.81;
// Tread widths, front 255 and rear 275 mm, and the contact patch length.
const TREAD=[.255,.255,.275,.275], PATCH=.16;
// Marks sit this far above the road bed. The bed height comes from the course
// frames under each mark (flat across, linear between 2 m stations, plus the
// kerb top), because the contact points play.js supplies follow the car's axle
// chord and are up to 3 cm off the surface in a slide on a grade. Without a
// course in the scene the supplied height, less the car's 12 mm ride, is used.
const MARK_LIFT=.004, RIDE=.012;
// Kerb tops (Tools/course-road.js): 0.105 m in town, 0.035 m elsewhere.
const urban=t=>t<1208||t>=3964&&t<5545;
// A light onshore breeze. The sea lies west of the route, +Z in the scene.
const BREEZE=new T.Vector3(.22,0,-.55);
// The ground under a wheel (Tools/contact.js SURFACES: asphalt, kerb, paving,
// gravel, sand, grass) and what a tyre throws up from it per second at 15 m/s:
// dust puffs and bits (gravel chips, or on grass torn leaves and blades), the
// dust's colour (linear RGB), cloud size and density. Nothing from asphalt or
// a kerb top.
const PAVING=2, GRAVEL=3;
const GROUNDS=[null,null,
  {dust:5,bits:0,r:.6,g:.59,b:.56,size:.7,thick:.4},
  {dust:14,bits:12,r:.6,g:.54,b:.44,size:1,thick:.6},
  {dust:20,bits:3,r:.78,g:.67,b:.5,size:1.35,thick:.7},
  {dust:5,bits:9,r:.42,g:.36,b:.26,size:.8,thick:.4,leaf:true}];
// Plastic from cones, bins, chairs and bollards (linear RGB).
const PLASTIC=[[.85,.22,.03],[.85,.85,.82],[.07,.07,.07],[.55,.04,.03],[.85,.6,.05],[.08,.18,.1]];
const clamp01=x=>x<0?0:x>1?1:x;
const smooth=(a,b,x)=>{const t=clamp01((x-a)/(b-a));return t*t*(3-2*t);};

// A lumpy puff of smoke, density in the red channel. Value noise, seeded, so
// every build draws the same sprite. No texture file.
function puffSprite(){
  const N=128, data=new Uint8Array(N*N);
  let seed=7;
  const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const lattice=Array.from({length:3},(_,o)=>{
    const n=4<<o, g=new Float32Array((n+1)*(n+1));
    for(let i=0;i<g.length;i++)g[i]=rnd();
    return {n,g};
  });
  const noise=(x,y)=>{
    let sum=0,amp=.55;
    for(const {n,g} of lattice){
      const fx=x*n,fy=y*n,ix=Math.min(n-1,Math.floor(fx)),iy=Math.min(n-1,Math.floor(fy));
      let tx=fx-ix,ty=fy-iy;
      tx=tx*tx*(3-2*tx);ty=ty*ty*(3-2*ty);
      const a=g[iy*(n+1)+ix],b=g[iy*(n+1)+ix+1],c=g[(iy+1)*(n+1)+ix],d=g[(iy+1)*(n+1)+ix+1];
      sum+=amp*(a+(b-a)*tx+(c-a+(d-c-b+a)*tx)*ty);
      amp*=.5;
    }
    return sum/.9625;
  };
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const u=(x+.5)/N,v=(y+.5)/N,r=2*Math.hypot(u-.5,v-.5);
    const body=Math.max(0,1-r*r)**1.6;
    const lump=.48+.72*noise(u,v);
    data[y*N+x]=Math.round(255*clamp01(body*lump*1.15));
  }
  const texture=new T.DataTexture(data,N,N,T.RedFormat);
  texture.generateMipmaps=true;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Three consumes updateRanges on upload. Coalesce multiple simulation steps
// before a draw and reuse the same range, including across a ring wrap.
function dirtyQuads(attribute,capacity){
  const range={start:0,count:0};
  return (first,end)=>{
    const stride=4*attribute.itemSize;
    let lo=first*stride, hi=end*stride;
    if(end<first){lo=0;hi=capacity*stride;}
    if(attribute.updateRanges.length){
      lo=Math.min(lo,range.start);
      hi=Math.max(hi,range.start+range.count);
    }else attribute.updateRanges.push(range);
    range.start=lo;
    range.count=hi-lo;
    attribute.needsUpdate=true;
  };
}

function quadIndices(n){
  const indices=new Uint16Array(n*6);
  for(let i=0;i<n;i++){
    const j=i*4;
    indices[6*i]=j;indices[6*i+1]=j+1;indices[6*i+2]=j+2;
    indices[6*i+3]=j+2;indices[6*i+4]=j+1;indices[6*i+5]=j+3;
  }
  return indices;
}

// Smoke: camera-facing puffs lit as soft spheres. Wrapped sun light from the
// sun side, a self-shadowed darker core, forward scattering when the sun is
// behind the smoke, the sky and ground fill, and the car's own lamps at dusk.
const smokeVertex=`
  attribute vec4 centerSize, tint;
  attribute vec4 spin;
  uniform vec3 sunDir, carPos, carFwd;
  uniform float beams, tail, sightline, loadFactor;
  varying vec4 shade;
  varying vec3 sight;
  varying vec3 lamp, sunEye;
  varying vec2 tex, corner;
  varying float aboveRoad, thick, flip;
  void main(){
    vec4 eye=modelViewMatrix*vec4(centerSize.xyz,1.);
    float c=cos(spin.x), s=sin(spin.x);
    // A leaf is long and narrow, and turns over as it falls.
    vec2 shape=position.xy*(spin.z>2.5 ? vec2(.42,1.) : vec2(1.));
    corner=mat2(c,s,-s,c)*shape;
    flip=abs(cos(spin.x*1.7+centerSize.x*3.1));
    eye.xy+=corner*centerSize.w;
    gl_Position=projectionMatrix*eye;
    shade=tint;
    // Thin out puffs that reach the camera rather than letting them fill the screen.
    shade.a*=smoothstep(.5,2.6,-eye.z);
    // Project the billboard onto the plane through the car (metres).
    // Interpolate across it so even a large puff keeps its outer billows.
    vec3 carEye=(viewMatrix*vec4(carPos+vec3(0.,.6,0.),1.)).xyz;
    sight.xy=eye.xy*(carEye.z/min(eye.z,-.5))-carEye.xy;
    // Give fresh smoke at the contact patches time to establish the slide.
    // Fade into protection as it ages, only in front of the car.
    sight.z=sightline*.99*loadFactor*smoothstep(.08,.26,spin.w)
                *smoothstep(0.,.65,eye.z-carEye.z)*step(.3,spin.z)
                // Spray (just over .3) keeps a veil in front of the car.
                *mix(.5,1.,step(.35,spin.z));
    // Soften the intersection of each billboard with the asphalt.
    aboveRoad=spin.y+corner.y*centerSize.w;
    thick=spin.z;
    tex=uv;
    sunEye=normalize((viewMatrix*vec4(sunDir,0.)).xyz);
    // Car lamps: tail lamps 2.1 m behind the centre of mass at 0.8 m, and the
    // two headlamp cones ahead. Light scattered by the smoke, not a surface.
    vec3 local=centerSize.xyz-carPos;
    float along=dot(local.xz,carFwd.xz), across=dot(local.xz,vec2(-carFwd.z,carFwd.x));
    vec3 rear=vec3(along+2.1,local.y-.75,across);
    float tailLight=tail*1.6/(1.+dot(rear,rear)*1.1)*(1.-smoothstep(-2.4,-.6,along));
    float ahead=along-2.;
    float cone=(1.-smoothstep(.2+.24*ahead,.5+.34*ahead,abs(abs(across)-.62)))*step(0.,ahead);
    float head=beams*2.6*cone/(1.+ahead*ahead*.03)*(1.-smoothstep(.2,1.8,local.y));
    lamp=vec3(1.,.035,.02)*tailLight+vec3(1.,.9,.74)*head;
  }`;
const smokeFragment=`
  uniform sampler2D sprite;
  uniform vec3 sunColor, skyColor, groundColor;
  varying vec4 shade;
  varying vec3 sight;
  varying vec3 lamp, sunEye;
  varying vec2 tex, corner;
  varying float aboveRoad, thick, flip;
  void main(){
    float density=texture2D(sprite,tex).r;
    if(thick>1.5){
      // Solid bits: the lumpy sprite cut to a hard edge, lit flat, darker
      // as a chip or leaf turns edge-on to the light.
      float a=shade.a*smoothstep(.2,.36,density);
      if(a<.02)discard;
      vec3 sky=mix(groundColor,skyColor,.7);
      gl_FragColor=vec4(shade.rgb*(sunColor*(.25+.75*flip)*.9+sky*.85+lamp),a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    float alpha=shade.a*density*smoothstep(-.02,.2,aboveRoad);
    float gap=length(sight.xy*vec2(1.05,2.));
    // Many layers stack in a donut. Ease in the opacity slowly so the
    // transition stays soft even when the outside of the cloud saturates.
    float rim=smoothstep(.5,2.95,gap);
    alpha*=1.-sight.z*(1.-rim*rim);
    if(alpha<.003)discard;
    vec2 q=corner*2.;
    vec3 n=vec3(q,sqrt(max(0.,1.-dot(q,q))));
    vec3 world=(vec4(n,0.)*viewMatrix).xyz;
    // Wrapped diffuse: thin smoke passes light round to its shaded side.
    float lit=clamp(dot(n,sunEye)*.55+.45,0.,1.);
    // Self shadow: a dense centre in a thick plume sees less of the sun and sky.
    float core=1.-thick*.55*smoothstep(.25,.95,density);
    // Forward scatter towards a camera looking into the sun, strongest at thin edges.
    float towards=max(0.,-sunEye.z);
    float glow=(.5*towards*towards+1.3*pow(towards,8.))*(1.2-density);
    vec3 sky=mix(groundColor,skyColor,world.y*.5+.5);
    vec3 light=sunColor*(lit*core+glow*1.4)+sky*(.55+.45*core)+lamp;
    gl_FragColor=vec4(shade.rgb*light,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Sparks and glows: streaks drawn from each spark's tail to its head in eye
// space, additive and not tone mapped, so they read at dusk without bloom.
const sparkVertex=`
  attribute vec4 head, trail;
  varying vec2 along;
  varying float heat;
  void main(){
    vec4 a=modelViewMatrix*vec4(trail.xyz,1.), b=modelViewMatrix*vec4(head.xyz,1.);
    vec2 d=b.xy/max(.05,-b.z)-a.xy/max(.05,-a.z);
    float len=length(d);
    vec2 dir=len>1e-6 ? d/len : vec2(1.,0.);
    vec4 eye=mix(a,b,position.x+.5);
    // At least as long as it is wide, so a still glow is a round blob.
    eye.xy+=vec2(-dir.y,dir.x)*position.y*head.w+dir*position.x*head.w*step(len*-b.z,head.w);
    gl_Position=projectionMatrix*eye;
    along=position.xy*2.;
    heat=trail.w;
  }`;
const sparkFragment=`
  uniform vec3 glint;
  varying vec2 along;
  varying float heat;
  void main(){
    float r=1.-smoothstep(.2,1.,length(vec2(along.x*.7,along.y)));
    vec3 color;
    float alpha;
    if(heat<0.){
      // Brake disc: a dull cherry red, faint.
      color=vec3(1.,.16,.04)*.9;
      alpha=-heat*r*r;
    }else if(heat>1.5){
      // Glass: a cold glint of sky or lamp light, not a light of its own.
      float h=heat-2.;
      color=glint*mix(vec3(.75,.85,1.),vec3(1.),h);
      alpha=r*r*h;
    }else{
      color=mix(vec3(1.,.3,.05),vec3(1.,.85,.55),smoothstep(.3,.9,heat))*(1.6+2.4*heat);
      alpha=r*(.35+.65*heat);
    }
    gl_FragColor=vec4(color*alpha,1.);
  }`;

export function effects(scene,{software}={}) {
  const limit=software?SMOKE_SOFT:SMOKE, sparkLimit=software?SPARKS_SOFT:SPARKS;
  // Fewer, denser puffs under software GL keep the same look per metre.
  const rate=software?24:64, density=software?2.2:1;

  // ---- Smoke and dust pool (struct of arrays) ----
  const P={x:new Float32Array(limit),y:new Float32Array(limit),z:new Float32Array(limit),
    vx:new Float32Array(limit),vy:new Float32Array(limit),vz:new Float32Array(limit),
    age:new Float32Array(limit),life:new Float32Array(limit),strength:new Float32Array(limit),
    grow:new Float32Array(limit),size:new Float32Array(limit),floor:new Float32Array(limit),
    rot:new Float32Array(limit),turn:new Float32Array(limit),kind:new Uint8Array(limit),
    r:new Float32Array(limit),g:new Float32Array(limit),b:new Float32Array(limit)};
  const clouds=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1));
  const centers=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage);
  const tint=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage);
  const spin=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage);
  clouds.setAttribute('centerSize',centers);
  clouds.setAttribute('tint',tint);
  clouds.setAttribute('spin',spin);
  const centerArray=centers.array,tintArray=tint.array,spinArray=spin.array;
  const smokeUniforms={
    night:{value:outputOnly},sprite:{value:puffSprite()},
    sunDir:{value:new T.Vector3(.6,.4,.6).normalize()},sunColor:{value:new T.Color(1,.9,.8)},
    skyColor:{value:new T.Color(.5,.52,.56)},groundColor:{value:new T.Color(.3,.27,.22)},
    carPos:{value:new T.Vector3()},carFwd:{value:new T.Vector3(1,0,0)},
    beams:{value:0},tail:{value:0},sightline:{value:0},loadFactor:{value:0}
  };
  const smoke=new T.Mesh(clouds,new T.ShaderMaterial({
    name:'Tyre smoke',transparent:true,depthWrite:false,uniforms:smokeUniforms,
    vertexShader:smokeVertex,fragmentShader:smokeFragment
  }));

  // ---- Sparks and brake glow ----
  const S={x:new Float32Array(sparkLimit),y:new Float32Array(sparkLimit),z:new Float32Array(sparkLimit),
    vx:new Float32Array(sparkLimit),vy:new Float32Array(sparkLimit),vz:new Float32Array(sparkLimit),
    age:new Float32Array(sparkLimit),life:new Float32Array(sparkLimit),floor:new Float32Array(sparkLimit)};
  const streaks=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1));
  const heads=new T.InstancedBufferAttribute(new Float32Array((sparkLimit+GLOWS)*4),4).setUsage(T.DynamicDrawUsage);
  const trails=new T.InstancedBufferAttribute(new Float32Array((sparkLimit+GLOWS)*4),4).setUsage(T.DynamicDrawUsage);
  streaks.setAttribute('head',heads);
  const headArray=heads.array,trailArray=trails.array;
  streaks.setAttribute('trail',trails);
  const glint={value:new T.Color(1,1,1)};
  const sparks=new T.Mesh(streaks,new T.ShaderMaterial({
    name:'Sparks',transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false,
    uniforms:{glint},vertexShader:sparkVertex,fragmentShader:sparkFragment
  }));
  // Spark kinds: a hot steel spark, or a glass glint.
  const glassy=new Uint8Array(sparkLimit);

  // ---- Marks on the road and the rail: one ring of quads ----
  const road=new T.BufferGeometry();
  const points=new T.BufferAttribute(new Float32Array(MARK_QUADS*12),3).setUsage(T.DynamicDrawUsage);
  // x: opacity, y: serial number of the quad, z: across the tread (−1..1).
  const stamp=new T.BufferAttribute(new Float32Array(MARK_QUADS*12),3).setUsage(T.DynamicDrawUsage);
  const dirtyPoints=dirtyQuads(points,MARK_QUADS),dirtyStamps=dirtyQuads(stamp,MARK_QUADS);
  road.setIndex(new T.BufferAttribute(quadIndices(MARK_QUADS),1));
  road.setAttribute('position',points);
  road.setAttribute('mark',stamp);
  const serialHead={value:0};
  const markMaterial=new T.MeshBasicMaterial({
    name:'Tyre marks',color:0x0e0d0c,transparent:true,side:T.DoubleSide,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4
  });
  markMaterial.forceSinglePass=true;
  markMaterial.customProgramCacheKey=()=>'tyre-marks-2';
  markMaterial.onBeforeCompile=shader=>{
    shader.uniforms.markHead=serialHead;
    shader.vertexShader=`attribute vec3 mark;\nuniform float markHead;\nvarying vec2 markShade;\n`+
      shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      // The oldest fifth of the ring fades out as new marks are laid.
      float markAge=markHead-mark.y;
      markShade=vec2(mark.x*(1.-smoothstep(${(.8*MARK_QUADS).toFixed(1)},${MARK_QUADS.toFixed(1)},markAge)),mark.z);`);
    shader.fragmentShader=`varying vec2 markShade;\n`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      // Soft edges and the four longitudinal grooves of the tread.
      float edge=1.-smoothstep(.72,1.,abs(markShade.y));
      diffuseColor.a*=markShade.x*edge*(.8+.2*cos(markShade.y*15.7));`);
  };
  const marks=new T.Mesh(road,markMaterial);

  marks.name='Tyre tracks';
  // Mirror, probe and spectator draws can share the main pass's material.
  let chase=null;
  smoke.onBeforeRender=(_renderer,_scene,camera)=>{
    smokeUniforms.sightline.value=camera===chase?1:0;
  };
  smoke.name='Tyre smoke and dust';
  sparks.name='Sparks and brake glow';
  marks.frustumCulled=smoke.frustumCulled=sparks.frustumCulled=false;
  marks.renderOrder=1;
  smoke.renderOrder=2;
  sparks.renderOrder=3;
  scene.add(marks,smoke,sparks);

  // ---- Lights and course, found in the scene ----
  let sun=null,fill=null,course=null,searched=-1;
  const rails=[];
  function find(){
    for(const o of scene.children){
      if(o.isDirectionalLight&&o.castShadow&&o.intensity>0&&!sun)sun=o;
      if(o.isHemisphereLight&&!fill)fill=o;
      if(o.userData?.courseRoad&&!course){
        course=o.userData.courseRoad;
        for(const r of course.rails||[])rails.push(r);
        rails.push({from:SLICE_RAIL.from,to:SLICE_RAIL.to,side:1,slice:true});
      }
    }
  }
  find();
  // Station frame at s, without allocating: centre, right vector, half width.
  const frame={x:.5,y:.5,z:.5,rx:.5,ry:.5,w:3.5,ok:false};
  function frameAt(slot=STATION){
    const f=course?.frames,s=F[slot];
    frame.ok=!!(f&&f.length>1&&Number.isFinite(s));
    if(!frame.ok)return frame;
    const n=f.length-1,k=Math.max(0,Math.min(n-1e-9,s/2)),i=Math.floor(k),t=k-i,a=f[i],b=f[i+1];
    frame.x=a.x+(b.x-a.x)*t;frame.y=a.y+(b.y-a.y)*t;frame.z=a.z+(b.z-a.z)*t;
    frame.rx=a.rx+(b.rx-a.rx)*t;frame.ry=a.ry+(b.ry-a.ry)*t;frame.w=a.w+(b.w-a.w)*t;
    return frame;
  }
  // Height of the road bed under (x, z), found by projecting onto the
  // centreline from the car's station. Leaves the offset across in F[ACROSS].
  function roadY(x,z,given){
    if(!course?.frames){F[ACROSS]=0;return given-RIDE;}
    F[PROBE]=F[STATION];
    let f=frame;
    for(let k=0;k<3;k++){
      f=frameAt(PROBE);
      if(!f.ok){F[ACROSS]=0;return given-RIDE;}
      F[PROBE]+=(x-f.x)*f.ry-(z-f.y)*f.rx;
    }
    f=frameAt(PROBE);
    const u=(x-f.x)*f.rx+(z-f.y)*f.ry,edge=Math.abs(u)-f.w;
    F[ACROSS]=u;
    return f.z+(edge>.04&&edge<.48?(urban(F[PROBE])?.105:.035):0);
  }
  function railAt(side){
    const s=F[STATION];
    for(let i=0;i<rails.length;i++){
      const r=rails[i];
      if(side===r.side&&s>=r.from&&s<=r.to)return r;
    }
    return null;
  }

  // ---- State ----
  const wheels=Array.from({length:4},()=>({
    lx:.5,ly:.5,lz:.5, ax:.5,ay:.5,az:.5, bx:.5,by:.5,bz:.5, alpha:.5,width:.5,run:.5,on:false, carry:.5,grit:.5,
    want:.5,hx:.5,hz:.5,u:.5,edge:.5,chips:.5
  }));
  const scuff={on:false,x:.5,y:.5,z:.5,s:.5};
  const heat=new Float32Array(4);
  let next=0, sparkNext=0, head=0, contacts=0, serial=0;
  // Fractional state lives in a typed array: a captured `let` holding a
  // double would box a new number on every store.
  const F=new Float64Array(16), SPEED=0, ACCEL=1, SPARK=2, DUST=3, LAMP=4, SCRAPE=5, STATION=6, GROUND=7, IMPACT=8,
    PROBE=9, ACROSS=10, FLOOR=11, SEEN=12, SHOCK=13;
  // Arguments for the helpers below, for the same reason: doubles passed to a
  // call that is not inlined are boxed.
  const A=new Float64Array(16);
  const stats={smoke:0,sparks:0,glows:0,quads:0,emitted:0,dropped:0,impacts:0};
  function reset(){
    next=sparkNext=head=serial=contacts=0;
    F.fill(0);F[SEEN]=-1;
    clouds.instanceCount=streaks.instanceCount=0;
    serialHead.value=0;
    marks.visible=smoke.visible=sparks.visible=false;
    road.setDrawRange(0,0);
    P.life.fill(0);P.age.fill(0);S.life.fill(0);S.age.fill(0);heat.fill(0);glassy.fill(0);
    for(const w of wheels){w.alpha=w.width=w.carry=w.grit=w.run=w.chips=0;w.on=false;}
    scuff.on=false;
    stats.smoke=stats.sparks=stats.glows=stats.quads=stats.emitted=stats.dropped=stats.impacts=0;
  }
  reset();

  // Colour for the next puff, chip or leaf (linear RGB), and a size scale.
  function paint(r,g,b,size=1){A[8]=r;A[9]=g;A[10]=b;A[11]=size;}
  // Returns false when the oldest puff is still visible.
  // A: x y z vx vy vz strength slow r g b size; F[FLOOR] is the ground under it.
  function puff(kind){
    if(P.age[next]<P.life[next]){stats.dropped++;return false;}
    const i=next,slow=A[7];
    next=(next+1)%limit;
    stats.emitted++;
    P.kind[i]=kind;P.age[i]=0;P.strength[i]=A[6];
    P.x[i]=A[0];P.y[i]=A[1];P.z[i]=A[2];P.floor[i]=isSolid(kind)?F[FLOOR]:A[1];
    P.vx[i]=A[3];P.vy[i]=A[4];P.vz[i]=A[5];
    P.r[i]=A[8];P.g[i]=A[9];P.b[i]=A[10];
    P.rot[i]=Math.random()*6.283;P.turn[i]=.35;
    if(kind===CHIP){
      P.life[i]=1.1+.9*Math.random();
      P.size[i]=(.025+.035*Math.random())*A[11];
      P.grow[i]=0;P.turn[i]=(Math.random()-.5)*30;
    }else if(kind===LEAF){
      P.life[i]=2+1.4*Math.random();
      P.size[i]=(.05+.035*Math.random())*A[11];
      P.grow[i]=0;P.turn[i]=(Math.random()-.5)*9;
    }else if(kind===SMOKE_KIND){
      // A slow slide billows: bigger, longer-lived puffs. At speed they are
      // left behind in a narrower wake.
      // Only thick smoke billows: a light scrub at low speed stays a wisp.
      const billow=slow*A[6];
      P.life[i]=(1.15+.55*Math.random())*(1+.55*billow);
      P.size[i]=.45+.15*Math.random();
      P.grow[i]=(2.3+1.1*Math.random())*(1+.5*billow);
    }else if(kind===SPRAY){
      // Mist: short-lived, and gone sooner than smoke at any speed.
      P.life[i]=.5+.45*Math.random();
      P.size[i]=.3+.15*Math.random();
      P.grow[i]=(1.7+1.1*Math.random())*A[11];
    }else{
      // Dust: sand hangs longer in a bigger, softer cloud (size scale > 1).
      P.life[i]=(.55+.5*Math.random())*(.6+.4*A[11]);
      P.size[i]=(.3+.12*Math.random())*Math.min(1.4,A[11]);
      P.grow[i]=(1.5+.8*Math.random())*A[11];
    }
    return true;
  }
  // A: x y z vx vy vz floor
  function spark(glass=0){
    const i=sparkNext;
    if(S.age[i]<S.life[i]&&S.age[i]<.6*S.life[i])return;
    sparkNext=(sparkNext+1)%sparkLimit;
    S.x[i]=A[0];S.y[i]=A[1];S.z[i]=A[2];S.vx[i]=A[3];S.vy[i]=A[4];S.vz[i]=A[5];S.floor[i]=A[6];
    S.age[i]=0;S.life[i]=glass?.6+.6*Math.random():.18+.32*Math.random();
    glassy[i]=glass;
  }

  // A: four corners (start left, start right, end left, end right), then the
  // opacity at the start and at the end.
  function quad(){
    const j=head*4,v=points.array,m=stamp.array;
    for(let k=0;k<12;k++)v[j*3+k]=A[k];
    for(let k=0;k<4;k++){
      m[(j+k)*3]=A[k<2?12:13];m[(j+k)*3+1]=serial;m[(j+k)*3+2]=k&1?1:-1;
    }
    head=(head+1)%MARK_QUADS;
    serial++;
    road.drawRange.count=Math.min(MARK_QUADS*6,road.drawRange.count+6);
    marks.visible=true;
  }

  // Lay the strip under one tyre from its last point to `pos`. Width across the
  // path is the tread seen along the direction of travel: the full tread when
  // rolling, the patch length when sliding sideways.
  // The wanted opacity and the tyre's heading come in w.want, w.hx, w.hz.
  // A[6..11] already hold the new end; add the strip's last end and opacity.
  function corners(w){
    A[0]=w.ax;A[1]=w.ay;A[2]=w.az;A[3]=w.bx;A[4]=w.by;A[5]=w.bz;
    A[12]=w.alpha;
    quad();
  }
  function track(w,pos,i){
    const tread=TREAD[i],alpha=w.want,hx=w.hx,hz=w.hz,speed=F[GROUND];
    const y=roadY(pos.x,pos.z,pos.y)+MARK_LIFT;
    w.u=F[ACROSS];w.edge=frame.ok?frame.w:Infinity;
    if(!(alpha>.004)){
      if(w.on&&w.alpha>0){
        // Close the strip to a point: a tapered end.
        const dx=pos.x-w.lx,dz=pos.z-w.lz,d=Math.sqrt(dx*dx+dz*dz);
        if(d>.02&&d<6){
          A[6]=A[9]=pos.x;A[7]=A[10]=y;A[8]=A[11]=pos.z;A[13]=0;
          corners(w);
        }
      }
      w.on=false;w.alpha=0;
      return;
    }
    if(!w.on){
      // A new strip starts from a point.
      w.on=true;w.run=0;w.alpha=0;w.width=0;
      w.lx=pos.x;w.ly=y;w.lz=pos.z;
      w.ax=w.bx=pos.x;w.ay=w.by=y;w.az=w.bz=pos.z;
      return;
    }
    const dx=pos.x-w.lx,dz=pos.z-w.lz,d2=dx*dx+dz*dz;
    const spacing=Math.min(.5,Math.max(.1,speed*.02));
    if(d2<spacing*spacing)return;
    if(d2>36){w.on=false;w.alpha=0;return;}
    const d=Math.sqrt(d2),tx=dx/d,tz=dz/d;
    const along=Math.abs(tx*hx+tz*hz),side=Math.abs(tx*hz-tz*hx);
    w.run+=d;
    // Taper in over the first 0.7 m, and with a slip that is only just there.
    const grow=smooth(0,.7,w.run)*(.45+.55*smooth(0,.3,alpha));
    const half=.5*(tread*along+PATCH*side)*grow;
    const nx=-tz*half,nz=tx*half;
    // Each corner on the bed beneath it, so a strip across a grade or a crown
    // does not tilt off the surface.
    const ya=roadY(pos.x+nx,pos.z+nz,pos.y)+MARK_LIFT,yb=roadY(pos.x-nx,pos.z-nz,pos.y)+MARK_LIFT;
    A[6]=pos.x+nx;A[7]=ya;A[8]=pos.z+nz;A[9]=pos.x-nx;A[10]=yb;A[11]=pos.z-nz;A[13]=alpha*grow;
    corners(w);
    w.ax=pos.x+nx;w.ay=ya;w.az=pos.z+nz;
    w.bx=pos.x-nx;w.by=yb;w.bz=pos.z-nz;
    w.lx=pos.x;w.ly=y;w.lz=pos.z;
    w.alpha=alpha*grow;
  }

  // A burst of debris at A[12..14] (scene x, y, z), strength A[15], by the
  // kind of thing struck (Tools/contact.js KINDS[].sound).
  function debris(kind,vx,vz,carX,carZ){
    const X=A[12],Y=A[13],Z=A[14],k=A[15],scale=(.35+.65*k)*(software?.45:1),floor=F[FLOOR];
    let dx=X-carX,dz=Z-carZ;
    const d=Math.sqrt(dx*dx+dz*dz)||1;dx/=d;dz/=d;
    const glass=Math.round((kind==='glass'?40:kind==='car'?18:0)*scale);
    const hot=Math.round((kind==='post'?14:kind==='car'?8:0)*scale);
    const chips=Math.round((kind==='bollard'?16:kind==='post'?6:kind==='car'?10:kind==='tree'?4:0)*scale);
    const leaves=Math.round((kind==='tree'?26:0)*scale);
    const dust=Math.round((kind==='wall'?2:kind==='kerb'?(k>.2?3:0):kind==='tree'||kind==='glass'?3:2)*scale+.4);
    for(let j=0;j<glass+hot;j++){
      const fly=1+3*k*Math.random();
      A[0]=X+(Math.random()-.5)*.4;A[1]=Y+(Math.random()-.3)*.4;A[2]=Z+(Math.random()-.5)*.4;
      A[3]=vx*(.4+.4*Math.random())+dx*fly+(Math.random()-.5)*2;A[4]=.5+2.8*Math.random();
      A[5]=vz*(.4+.4*Math.random())+dz*fly+(Math.random()-.5)*2;A[6]=floor;
      spark(j<glass?1:0);
    }
    for(let j=0;j<chips;j++){
      const fly=1+3*k*Math.random(),q=Math.random();
      A[0]=X+(Math.random()-.5)*.3;A[1]=Y+(Math.random()-.5)*.3;A[2]=Z+(Math.random()-.5)*.3;
      A[3]=vx*(.3+.4*Math.random())+dx*fly+(Math.random()-.5)*2;A[4]=1+3*Math.random();
      A[5]=vz*(.3+.4*Math.random())+dz*fly+(Math.random()-.5)*2;A[6]=1;A[7]=0;
      if(kind==='tree')paint(.2,.14,.08,1.2);
      else if(kind==='post')paint(q<.5?.8:.1,q<.5?.8:.2,q<.5?.78:.5,.8);
      else{const c=PLASTIC[Math.min(PLASTIC.length-1,Math.floor(q*PLASTIC.length))];paint(c[0],c[1],c[2],kind==='bollard'?2:1.3);}
      puff(CHIP);
    }
    for(let j=0;j<leaves;j++){
      const q=Math.random();
      A[0]=X+(Math.random()-.5)*1.2;A[1]=Y+Math.random()*1.2;A[2]=Z+(Math.random()-.5)*1.2;
      A[3]=vx*.25+dx*1.5*Math.random()+(Math.random()-.5)*1.5;A[4]=.4+1.6*Math.random();
      A[5]=vz*.25+dz*1.5*Math.random()+(Math.random()-.5)*1.5;A[6]=1;A[7]=0;
      // Torn sprigs as much as single leaves.
      paint(q<.45?.1:q<.8?.17:.36,q<.45?.17:q<.8?.23:.29,q<.45?.05:q<.8?.07:.13,1.6);
      puff(LEAF);
    }
    for(let j=0;j<dust;j++){
      A[0]=X+(Math.random()-.5)*.5;A[1]=Math.max(floor+.1,Y-.2);A[2]=Z+(Math.random()-.5)*.5;
      A[3]=vx*.3+dx*(.5+Math.random())+(Math.random()-.5);A[4]=.3+.6*Math.random();
      A[5]=vz*.3+dz*(.5+Math.random())+(Math.random()-.5);A[6]=.7;A[7]=0;
      if(kind==='tree')paint(.45,.38,.27);else if(kind==='glass')paint(.75,.76,.76,.7);else paint(.68,.63,.53);
      puff(DUST_KIND);
    }
  }

  // A dark scuff along the two ridges of a W-beam rail, behind the contact.
  function scrapeRail(side){
    const s=F[STATION],strength=F[IMPACT];
    const r=railAt(side);
    const f=frameAt();
    if(!r||r.slice||!f.ok||s-r.from<5||r.to-s<5||strength<.05){scuff.on=false;return;}
    const u=side*(f.w+.352);
    const x=f.x+u*f.rx,z=f.y+u*f.ry,y=f.z;
    if(scuff.on){
      const d=Math.abs(s-scuff.s);
      if(d<.25)return;
      if(d<8){
        const a=Math.min(.75,.25+.6*strength);
        for(let k=0;k<2;k++){
          const lo=k?.72:.565,hi=lo+.045;
          A[0]=A[3]=scuff.x;A[1]=scuff.y+lo;A[4]=scuff.y+hi;A[2]=A[5]=scuff.z;
          A[6]=A[9]=x;A[7]=y+lo;A[10]=y+hi;A[8]=A[11]=z;
          A[12]=A[13]=a;
          quad();
        }
      }
    }
    scuff.on=true;scuff.x=x;scuff.y=y;scuff.z=z;scuff.s=s;
  }

  // A grey streak on a wall's face at sill height where the flank rubs it,
  // or on a rail the course does not list, a scuff along its two ridges.
  function scrapeWall(side,carX,carZ,steel){
    const strength=F[IMPACT],f=frameAt();
    if(!f.ok||strength<.2){scuff.on=false;return;}
    const u=(carX-f.x)*f.rx+(carZ-f.y)*f.ry+side*.96;
    const x=f.x+u*f.rx,z=f.y+u*f.ry,y=f.z;
    if(scuff.on){
      const d=Math.abs(F[STATION]-scuff.s);
      if(d<.25)return;
      if(d<8){
        const a=Math.min(steel?.75:.6,(steel?.25:.2)+(steel?.6:.5)*strength);
        for(let k=0;k<(steel?2:1);k++){
          const lo=steel?(k?.72:.565):.3,hi=lo+(steel?.045:.09);
          A[0]=A[3]=scuff.x;A[1]=scuff.y+lo;A[4]=scuff.y+hi;A[2]=A[5]=scuff.z;
          A[6]=A[9]=x;A[7]=y+lo;A[10]=y+hi;A[8]=A[11]=z;
          A[12]=A[13]=a;
          quad();
        }
      }
    }
    scuff.on=true;scuff.x=x;scuff.y=y;scuff.z=z;scuff.s=F[STATION];
  }

  function update(p,positions,frameDt,daylight){
    if(!(frameDt>0))return;
    const dt=frameDt<.1?frameDt:.1;
    if(!sun||!fill||!course){if(searched<=0){find();searched=30;}else searched--;}
    const speed=p.speed||0, lateral=p.lateral||0, yaw=p.yaw||0;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const vx=c*speed-s*lateral,vz=s*speed+c*lateral,ground=Math.hypot(speed,lateral);
    F[ACCEL]+=((speed-F[SPEED])/dt-F[ACCEL])*(1-Math.exp(-dt/.15));
    F[SPEED]=speed;
    const accel=F[ACCEL];
    const moving=clamp01((ground-.35)/2);
    const lock=clamp01(((p.lockup||0)-.16)/.6)*moving;
    const spinning=clamp01(((p.rearSlip||0)-.2)/.7)**1.5;
    // Straight Sport / Traction starts peak around .39 on the grid. Keep
    // the lower threshold for tracks, but require more spin to make smoke.
    const spinSmoke=smooth(.42,.9,p.rearSlip||0);
    // A hard stop spikes slip on both axles before the tyres can heat up.
    // Keep existing drift smoke in the wake and ease fresh emissions back
    // in even if another, weaker contact replaces the impact telemetry.
    const I=p.impact;
    F[SHOCK]=Math.max(0,F[SHOCK]-dt);
    if(I&&I.id!==F[SEEN]&&F[SEEN]>=0&&I.kind==='wall'&&I.strength>.2)
      F[SHOCK]=Math.max(F[SHOCK],.55*smooth(.2,.65,I.strength));
    const tyreRate=rate*(1-smooth(0,.25,F[SHOCK]));
    const front=Math.max(lock*(p.handbrake?0:1),moving*clamp01((Math.abs(p.frontSlipAngle||0)-.16)/.3));
    const rear=Math.max(lock,spinning,moving*clamp01((Math.abs(p.rearSlipAngle||0)-.1)/.3));
    // Loads: crest lift, lateral and longitudinal transfer (0.45 m CoM height,
    // 1.61 m track, 2.47 m wheelbase).
    const lift=Number.isFinite(p.lift)?p.lift:1;
    const ay=speed*(p.yawRate||0)/G, ax=accel/G;
    const slow=1-smooth(4,16,ground);
    const start=head,serialStart=serial;
    // Water on the road (Tools/weather.js), 0 in the dry.
    const wet=block[WEATHER].y;
    F[GROUND]=ground;F[STATION]=p.s||0;
    const abs=!!p.abs&&!p.handbrake;
    const surfaces=p.surface&&p.surface.length>=4?p.surface:null;
    let floor=0;
    for(let i=0;i<4;i++){
      const w=wheels[i],pos=positions[i],isFront=i<2,right=i&1?1:-1;
      floor+=pos.y*.25;
      const amount=isFront?front:rear;
      const load=Math.max(.2,lift*(1-right*ay*.56+(isFront?-ax:ax)*.36));
      const heading=yaw+(isFront?p.steer||0:0);
      w.want=.78*amount*Math.min(1.15,.5+.5*load);
      // ABS holds each tyre at the peak of its slip: a faint shadow, pulsed.
      if(abs&&ground>4)w.want=Math.max(w.want,(p.absPulse?.13:.07)*Math.min(1.15,.5+.5*load));
      // Water keeps the rubber off the road and cool.
      w.want*=1-.85*wet;
      w.hx=Math.cos(heading);w.hz=Math.sin(heading);
      // Off the ground it marks, smokes and throws up nothing (Tools/flight.js).
      const off=!!p.air&&!p.air.down[i];
      if(off)w.want=0;
      track(w,pos,i);
      if(off){w.carry=w.grit=w.chips=0;continue;}
      // Smoke: thin at the limit, thick in a held slide.
      // A locked tyre smokes less than one spinning or sliding sideways.
      // Sideways, smoke follows how fast the rubber slides over the road,
      // not the angle alone: a slow spin after a knock scrubs, it does not smoke.
      const angle=Math.abs((isFront?p.frontSlipAngle:p.rearSlipAngle)||0);
      // The heat goes as force times sliding speed, so it grows faster than linearly.
      const scrub=clamp01((ground*Math.sin(Math.min(angle,1.57))-2)/5)**1.5;
      const smoky=Math.max(isFront?0:spinSmoke,moving*scrub*clamp01((angle-(isFront?.16:.1))/.3),.45*lock*(isFront&&p.handbrake?0:1))*(1-.9*wet);
      if(amount>0&&smoky>0){
        w.carry+=dt*tyreRate*Math.sqrt(smoky)*(isFront?.7:1);
        while(w.carry>=1){
          w.carry--;
          // The air round the car carries fresh smoke a little way with it.
          const inherit=.3-.12*slow;
          A[0]=pos.x+(Math.random()-.5)*.25;A[1]=pos.y+.12;A[2]=pos.z+(Math.random()-.5)*.25;
          A[3]=vx*inherit+(Math.random()-.5)*(.8+1.6*slow);A[4]=.5+Math.random()*(.5+.6*slow);A[5]=vz*inherit+(Math.random()-.5)*(.8+1.6*slow);
          A[6]=smoky;A[7]=slow;paint(.78,.78,.79);
          puff(SMOKE_KIND);
        }
      }else w.carry=0;
      // What the tyre throws up off the asphalt, by the ground under it
      // (Tools/contact.js), or without one, beyond the course's road edge.
      // track() has just projected this wheel onto the course (w.u, w.edge).
      const under=surfaces?surfaces[i]:course&&Math.abs(w.u)>w.edge+.06?GRAVEL:0;
      if(under>=PAVING&&ground>2){
        // A driven wheel spinning on loose ground throws far more.
        const spin=isFront?1:1+2.5*spinning;
        // Little at walking pace: the tyre has to be moving to throw anything.
        const pace=Math.min(1,ground/15)**1.4*spin*(software?.4:1);
        const g=GROUNDS[under];
        F[FLOOR]=pos.y-RIDE;
        w.grit+=dt*g.dust*pace*(1-wet);
        while(w.grit>=1){
          w.grit--;
          A[0]=pos.x+(Math.random()-.5)*.3;A[1]=pos.y+.08;A[2]=pos.z+(Math.random()-.5)*.3;
          A[3]=vx*.15+(Math.random()-.5)*1.4;A[4]=.5+Math.random()*.7;A[5]=vz*.15+(Math.random()-.5)*1.4;
          A[6]=g.thick;A[7]=0;paint(g.r,g.g,g.b,g.size);
          puff(DUST_KIND);
        }
        w.chips+=dt*g.bits*pace;
        while(w.chips>=1){
          w.chips--;
          // Flung back off the tread and up, slower than the car.
          A[0]=pos.x+(Math.random()-.5)*.25;A[1]=pos.y+.05;A[2]=pos.z+(Math.random()-.5)*.25;
          const back=.45+.25*Math.random();
          A[3]=vx*back+(Math.random()-.5)*2;A[4]=1+2.2*Math.random();A[5]=vz*back+(Math.random()-.5)*2;
          A[6]=1;A[7]=0;
          const k=Math.random();
          if(g.leaf)paint(k<.6?.11:.3,k<.6?.17:.26,k<.6?.05:.12,.6);
          else paint(g.r*(.45+.3*k),g.g*(.45+.3*k),g.b*(.45+.3*k),1);
          puff(g.leaf?LEAF:CHIP);
        }
      }else{
        w.chips=0;
        // Spray off a wet road: nothing at a crawl, then with the square of
        // the speed. The rear tyres throw most of what is seen. Low and
        // Potato (no road reflections) lift half as much.
        const lifted=wet*smooth(6,34,ground)*(isFront?.4:1);
        if(lifted>.01){
          w.grit+=dt*(software?10:26)*(block[WEATHER+1].x>0?1:.5)*Math.min(1,ground/24)*(isFront?.4:1)*wet;
          while(w.grit>=1){
            w.grit--;
            // The wake drags the mist along, so it trails each tyre unbroken.
            const carried=.62+.3*Math.random();
            // Anywhere along the path since the last frame, so no gaps at speed.
            const back=dt*Math.random();
            A[0]=pos.x-vx*back+(Math.random()-.5)*.2;A[1]=pos.y+.08;A[2]=pos.z-vz*back+(Math.random()-.5)*.2;
            A[3]=vx*carried+(Math.random()-.5)*1.6;A[4]=.5+1.3*Math.random()*lifted;A[5]=vz*carried+(Math.random()-.5)*1.6;
            A[6]=lifted;A[7]=0;paint(.74,.77,.8,.7+.5*lifted);
            puff(SPRAY);
          }
        }else w.grit=0;
      }
    }
    F[FLOOR]=floor-RIDE;

    // ---- Impacts (Tools/contact.js): debris by what was struck ----
    let bodyHit=false,hitSide=0;
    if(I&&I.id!==F[SEEN]){
      const first=F[SEEN]<0;
      F[SEEN]=I.id;
      const kind=I.kind;
      bodyHit=kind==='post'||kind==='bollard'||kind==='tree'||kind==='glass'||kind==='car';
      // Things that give way (shrubs, bins, posts) barely slow the car, so
      // their debris follows the car's speed as much as the impact's.
      const k=Math.max(I.strength*1.3,bodyHit&&kind!=='car'?Math.min(1,ground/20):0);
      if(!first&&k>.04&&ground>.5){
        stats.impacts++;
        // The point it was recorded at (route x, y, z up), or the car's side.
        const carX=p.x||0,carZ=p.y||0;
        let X=I.x,Z=I.y,Y=I.z;
        if(!X&&!Z){
          const side=Number.isFinite(p.offset)&&p.offset?Math.sign(p.offset):lateral>=0?1:-1;
          X=carX+c*1.4-s*side*.9;Z=carZ+s*1.4+c*side*.9;Y=floor+.4;
        }
        if(!(Y>F[FLOOR]))Y=F[FLOOR]+.3;
        hitSide=(-(X-carX)*s+(Z-carZ)*c)>=0?1:-1;
        A[12]=X;A[13]=Y;A[14]=Z;A[15]=Math.min(1,k);
        // Steel shares the wall sound event. Its sparks come from the
        // scrape below. edgeKind alone can outlive the last rail contact.
        const rail=kind==='wall'&&(p.edge==='rail'||(p.edgeKind==='rail'&&p.scrape>0));
        if(!rail)debris(kind,vx,vz,carX,carZ);
      }
    }

    // ---- Barrier contact ----
    // A struck post, tree or car is debris above, not a barrier.
    const scrape=clamp01(p.scrape||0), newContact=(p.contacts||0)>contacts&&!bodyHit;
    contacts=p.contacts||0;
    if((scrape>0||newContact)&&ground>1){
      let side=0;
      if(hitSide&&!scrape)side=hitSide;
      else if(Number.isFinite(p.offset)&&p.offset)side=Math.sign(p.offset);
      else{
        const f=frameAt();
        if(f.ok){
          const u=((p.x||0)-f.x)*f.rx+((p.y||0)-f.y)*f.ry;
          side=u>=0?1:-1;
        }else side=(lateral||p.steer||0)>0?1:-1;
      }
      // Right of the car in the scene: (−sin yaw, cos yaw).
      const rx=-s*side,rz=c*side;
      // What the car is against: the contact world's boundary kind
      // (drive.edgeKind: rail, wall, seawall, bank) when play.js passes it,
      // else a rail of the course's own list on that side, else stone.
      const edge=p.edgeKind;
      const steel=edge?edge==='rail':!!railAt(side), earth=edge==='bank';
      const impact=Math.max(scrape,newContact?.4:0);
      F[IMPACT]=impact;
      const along=Math.min(1,ground/14);
      const carX=p.x||0,carZ=p.y||0,carY=(p.z||0);
      if(steel){
        F[SPARK]+=dt*(software?55:145)*impact*along+(newContact?(software?3:6)*Math.min(1,ground/10):0);
        while(F[SPARK]>=1){
          F[SPARK]--;
          // The front corner usually meets the rail; some along the flank.
          const at=Math.random()<.6?1.5+.45*Math.random():-1.2+2.7*Math.random();
          const x=carX+c*at+rx*.93,z=carZ+s*at+rz*.93,y=carY+.28+.3*Math.random();
          const kick=2+4*Math.random();
          A[0]=x;A[1]=y;A[2]=z;
          A[3]=vx*(.55+.35*Math.random())+rx*kick*.35+(Math.random()-.5)*3;
          A[4]=1+3.4*Math.random();
          A[5]=vz*(.55+.35*Math.random())+rz*kick*.35+(Math.random()-.5)*3;
          A[6]=floor;
          spark();
        }
        if(railAt(side))scrapeRail(side);else scrapeWall(side,carX,carZ,true);
      }else{
        F[DUST]+=dt*(software?18:46)*impact*along+(newContact?(software?3:8):0);
        while(F[DUST]>=1){
          F[DUST]--;
          const at=-1.6+3.6*Math.random();
          A[0]=carX+c*at+rx*.95;A[1]=floor+.1;A[2]=carZ+s*at+rz*.95;
          A[3]=vx*.25+rx*(.6+Math.random())+(Math.random()-.5);A[4]=.35+.6*Math.random();A[5]=vz*.25+rz*(.6+Math.random())+(Math.random()-.5);
          A[6]=.8;A[7]=0;
          if(earth)paint(.5,.42,.32);else paint(.68,.63,.53);
          puff(DUST_KIND);
        }
        // The body grinding on stone: a few sparks once it is pressed hard,
        // low on the flank, and a streak on the wall face.
        if(scrape>.25){
          F[SPARK]+=dt*(software?40:110)*(scrape-.25)*along;
          while(F[SPARK]>=1){
            F[SPARK]--;
            const at=Math.random()<.6?1.6+.4*Math.random():-1.4+3*Math.random();
            A[0]=carX+c*at+rx*.93;A[1]=floor+.2+.2*Math.random();A[2]=carZ+s*at+rz*.93;
            A[3]=vx*(.5+.3*Math.random())-rx*.6+(Math.random()-.5)*2;A[4]=.6+2*Math.random();
            A[5]=vz*(.5+.3*Math.random())-rz*.6+(Math.random()-.5)*2;
            A[6]=floor;
            spark();
          }
        }else F[SPARK]=0;
        scrapeWall(side,carX,carZ,false);
      }
    }else{F[SPARK]=F[DUST]=0;scuff.on=false;}
    if(serial!==serialStart){dirtyPoints(start,head);dirtyStamps(start,head);}
    F[SCRAPE]=scrape;
    serialHead.value=serial;

    // ---- Brakes: front discs take 70% of the braking energy, and cool slowly ----
    const braking=Number.isFinite(p.brake)?p.brake>.05:accel<-3.2;
    // Only what the brakes take: less rolling, air and engine drag.
    const decel=Math.max(0,-accel-(1.6+speed*(.013+.00031*speed)));
    const work=decel*Math.max(0,speed)*dt/2600;
    const cool=Math.exp(-dt/28);
    for(let i=0;i<4;i++)heat[i]=Math.min(1.2,heat[i]*cool+work*(i<2?1:.55));
    F[LAMP]+=((braking?1:0)-F[LAMP])*(1-Math.exp(-dt/.05));

    // ---- Lighting ----
    const lightCycle=scene.userData.lightCycle;
    const state=scene.userData.daylight;
    const beams=lightCycle?.state?.preset?.beams??(state?(state==='day'?0:state==='golden'?.55:1):(daylight?0:1));
    smokeUniforms.beams.value=beams;
    smokeUniforms.tail.value=beams*(.3+.7*F[LAMP]);
    if(sun){
      smokeUniforms.sunDir.value.copy(sun.position).sub(sun.target.position).normalize();
      smokeUniforms.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity*.3);
    }
    if(fill){
      smokeUniforms.skyColor.value.copy(fill.color).multiplyScalar(fill.intensity*1.9);
      smokeUniforms.groundColor.value.copy(fill.groundColor).multiplyScalar(fill.intensity*1.4);
    }
    // Glass catches the sky by day and the lamps at dusk.
    glint.value.setScalar(state==='day'||!state&&daylight?1.1:state==='golden'||state==='sunrise'?.9:.6);
    smokeUniforms.carPos.value.set(p.x||0,p.z||0,p.y||0);
    smokeUniforms.carFwd.value.set(c,0,s);

    // ---- Simulate smoke, newest first so a chase view draws back to front ----
    const drag=1-Math.exp(-dt*1.6), lift_=1-Math.exp(-dt*.9), chipDrag=Math.exp(-dt*.35), leafDrag=1-Math.exp(-dt*2.6);
    let n=0,smokeLoad=0;
    for(let k=1;k<=limit;k++){
      const i=(next-k+limit)%limit;
      if(P.age[i]>=P.life[i])continue;
      P.age[i]+=dt;
      if(P.age[i]>=P.life[i])continue;
      const kind=P.kind[i],dust=kind===DUST_KIND,mist=kind===SPRAY,solid=isSolid(kind);
      const t=P.age[i]/P.life[i];
      let size,alpha,thick;
      if(solid){
        if(kind===CHIP){
          // Thrown: gravity and a little air drag, a dead bounce, then it lies still.
          P.vy[i]-=G*dt;
          P.vx[i]*=chipDrag;P.vy[i]*=chipDrag;P.vz[i]*=chipDrag;
        }else{
          // A leaf: carried by the breeze, falling at under a metre a second,
          // swinging side to side.
          const swing=Math.sin(P.age[i]*6.5+P.rot[i])*1.4;
          P.vx[i]+=(BREEZE.x+swing*.6-P.vx[i])*leafDrag;
          P.vz[i]+=(BREEZE.z-swing*.4-P.vz[i])*leafDrag;
          P.vy[i]+=(-.75-P.vy[i])*leafDrag;
        }
        P.x[i]+=P.vx[i]*dt;P.y[i]+=P.vy[i]*dt;P.z[i]+=P.vz[i]*dt;
        size=P.size[i];
        // The ground under it, while it moves (the road plane carried out
        // across the verge).
        if(course&&(P.vx[i]||P.vz[i]))P.floor[i]=roadY(P.x[i],P.z[i],P.floor[i]+RIDE);
        if(P.y[i]<P.floor[i]+.3*size){
          P.y[i]=P.floor[i]+.3*size;
          if(P.vy[i]<-.6&&kind===CHIP){P.vy[i]*=-.25;P.vx[i]*=.45;P.vz[i]*=.45;P.turn[i]*=.5;}
          else{P.vx[i]=P.vz[i]=P.vy[i]=0;P.turn[i]=0;}
        }
        P.rot[i]+=P.turn[i]*dt;
        alpha=.95*smooth(0,.04,P.age[i])*(1-smooth(.65,1,t));
        thick=kind===LEAF?3:2;
      }else{
        P.vx[i]+=(BREEZE.x-P.vx[i])*drag;
        P.vz[i]+=(BREEZE.z-P.vz[i])*drag;
        P.vy[i]+=((mist?-.9:dust?-.15:.45)-P.vy[i])*lift_;
        P.x[i]+=P.vx[i]*dt;P.y[i]+=P.vy[i]*dt;P.z[i]+=P.vz[i]*dt;
        size=P.size[i]+P.grow[i]*(1-Math.exp(-2.2*P.age[i]))*(dust?.8:1);
        // Keep the puff's lower edge near the road rather than under it.
        if(P.y[i]<P.floor[i]+.1*size)P.y[i]=P.floor[i]+.1*size;
        P.rot[i]+=.35*dt;
        // Fade in over 0.15 s and out to exactly zero: nothing pops.
        const fade=smooth(0,.15,P.age[i])*(1-t)*(1-t);
        const strength=P.strength[i];
        alpha=Math.min(.85,(mist?.26*strength:(dust?.19:.16)*(.35+.65*strength))*density*fade);
        if(!dust)smokeLoad+=alpha;
        // From .3 up a puff between the chase camera and the car gives way to it, spray by half.
        thick=mist?.31:dust?.2:Math.min(1,.4+.6*strength);
      }
      const j4=n*4;
      spinArray[j4]=P.rot[i];spinArray[j4+1]=solid?1:P.y[i]-P.floor[i];
      spinArray[j4+2]=thick;spinArray[j4+3]=P.age[i];
      centerArray[j4]=P.x[i];centerArray[j4+1]=P.y[i];centerArray[j4+2]=P.z[i];centerArray[j4+3]=size;
      tintArray[j4]=P.r[i];tintArray[j4+1]=P.g[i];tintArray[j4+2]=P.b[i];tintArray[j4+3]=alpha;
      n++;
    }
    // Use a lighter touch on isolated wisps. Sum their fading alpha instead
    // of counting particles so both emission rates taper off smoothly.
    smokeUniforms.loadFactor.value=.5+.5*smooth(2,6,smokeLoad);
    clouds.instanceCount=n;
    smoke.visible=n>0;
    if(n){centers.needsUpdate=tint.needsUpdate=spin.needsUpdate=true;}

    // ---- Sparks: gravity, drag, a dead bounce on the road ----
    let m=0;
    const sparkDrag=Math.exp(-dt*1.2);
    for(let i=0;i<sparkLimit;i++){
      if(S.age[i]>=S.life[i])continue;
      S.age[i]+=dt;
      if(S.age[i]>=S.life[i])continue;
      S.vy[i]-=G*dt;
      S.vx[i]*=sparkDrag;S.vy[i]*=sparkDrag;S.vz[i]*=sparkDrag;
      S.x[i]+=S.vx[i]*dt;S.y[i]+=S.vy[i]*dt;S.z[i]+=S.vz[i]*dt;
      const glass=glassy[i];
      if(S.y[i]<S.floor[i]+.01){
        S.y[i]=S.floor[i]+.01;
        // Glass skitters and lies glinting; a spark dies on a dead bounce.
        if(glass){S.vy[i]=Math.abs(S.vy[i])*.2;S.vx[i]*=.35;S.vz[i]*=.35;}
        else{S.vy[i]=Math.abs(S.vy[i])*.3;S.vx[i]*=.6;S.vz[i]*=.6;}
      }
      const h=1-S.age[i]/S.life[i];
      // A streak as long as a 1/55 s exposure; glass twinkles as it tumbles.
      const e=glass?1/240:1/55;
      const j=m*4;
      headArray[j]=S.x[i];headArray[j+1]=S.y[i];headArray[j+2]=S.z[i];headArray[j+3]=glass?.026:.03;
      trailArray[j]=S.x[i]-S.vx[i]*e;trailArray[j+1]=S.y[i]-S.vy[i]*e;trailArray[j+2]=S.z[i]-S.vz[i]*e;
      trailArray[j+3]=glass?2+h*(.3+.7*Math.abs(Math.sin(S.age[i]*23+i))):h*h;
      m++;
    }
    stats.sparks=m;
    // Brake discs: a faint glow through the spokes after long hard stops, after dark.
    const night=state?(state==='day'?0:state==='golden'||state==='sunrise'?.6:1):(daylight?0:1);
    stats.glows=0;
    if(night>.2){
      for(let i=0;i<4;i++){
        const g=smooth(.35,1.1,heat[i])*night*.8;
        if(g<.01)continue;
        const pos=positions[i],right=i&1?1:-1;
        // Hub height 0.335 m, just outboard of the disc face and behind the
        // spokes, so the glow shows between them and nowhere else.
        const hx=pos.x-s*right*.035,hz=pos.z+c*right*.035,hy=pos.y+.335;
        const j=m*4;
        headArray[j]=trailArray[j]=hx;headArray[j+1]=trailArray[j+1]=hy;headArray[j+2]=trailArray[j+2]=hz;
        headArray[j+3]=.34;trailArray[j+3]=-g;
        m++;stats.glows++;
      }
    }
    streaks.instanceCount=m;
    sparks.visible=m>0;
    if(m)heads.needsUpdate=trails.needsUpdate=true;
    stats.smoke=n;
    stats.quads=Math.min(serial,MARK_QUADS);
  }
  const api={update,reset,protectChase(camera){chase=camera;},stats,objects:{smoke,sparks,marks},heat};
  scene.userData.effects=api;
  return api;
}

// Compile the three programs and upload the sprite at load, so the first slide
// does not stall. Call after effects() and before the first frame.
export function warmEffects(renderer,scene,camera){
  const fx=scene.userData.effects;
  if(!fx)return;
  for(const o of Object.values(fx.objects)){
    const visible=o.visible;
    o.visible=true;
    renderer.compile(o,camera,scene);
    o.visible=visible;
  }
  const sprite=fx.objects.smoke.material.uniforms.sprite.value;
  renderer.initTexture?.(sprite);
}

// Controller rumble through the Gamepad API ('dual-rumble' on the pad's
// vibrationActuator: Chrome and Edge; elsewhere this does nothing). The
// strong (low) motor carries impacts, kerbs, the verge and a rail scrape; the
// weak (high) motor the ABS pulse, wheelspin and the rev limiter.
//
//   const pad=padRumble();
//   pad.update(pose,dt[,level]);   every frame; dt 0 (paused, menus) stops it
//   pad.level=1;                  Settings "Vibration": 1 on, 0 off (the default level)
//
// It sends at most 20 effects a second, each 120 ms long so they overlap
// into a steady buzz, and a stop when everything has died away.
export function padRumble({pads=()=>globalThis.navigator?.getGamepads?.()??[]}={}){
  const effect={startDelay:0,duration:120,strongMagnitude:0,weakMagnitude:0};
  const noop=()=>{};
  // seen impact, kerbs, kick, kerb kick, clock, last send, last strong, last weak
  const S=new Float64Array(8);
  const SEEN=0,KERBS=1,KICK=2,KERB=3,CLOCK=4,SENT=5,STRONG=6,WEAK=7;
  const out={strong:0,weak:0,sends:0};
  S[SEEN]=S[KERBS]=-1;S[SENT]=-1;
  function actuator(){
    const list=pads();
    for(let i=0;i<(list?.length||0);i++){
      const g=list[i];
      if(g&&g.connected!==false&&g.vibrationActuator?.playEffect)return g.vibrationActuator;
    }
    return null;
  }
  function send(strong,weak){
    const a=actuator();
    S[STRONG]=strong;S[WEAK]=weak;S[SENT]=S[CLOCK];
    if(!a)return;
    out.sends++;
    effect.strongMagnitude=strong;effect.weakMagnitude=weak;
    try{a.playEffect('dual-rumble',effect)?.catch?.(noop);}catch{}
  }
  function stop(){
    S[KICK]=S[KERB]=0;out.strong=out.weak=0;
    if(S[STRONG]>0||S[WEAK]>0){
      const a=actuator();
      S[STRONG]=S[WEAK]=0;
      if(a){try{(a.reset?a.reset():a.playEffect('dual-rumble',{startDelay:0,duration:0,strongMagnitude:0,weakMagnitude:0}))?.catch?.(noop);}catch{}}
    }
  }
  function update(p,dt,level=api.level){
    const I=p.impact,kerbs=p.kerbs;
    // Keep counting while stopped, so a pause never replays an old impact.
    if(I&&I.id!==S[SEEN]){
      if(S[SEEN]>=0&&I.strength>.03&&dt>0&&level>0)S[KICK]=Math.max(S[KICK],Math.min(1,I.strength*1.5));
      S[SEEN]=I.id;
    }
    if(Number.isFinite(kerbs)&&kerbs!==S[KERBS]){
      if(S[KERBS]>=0&&kerbs>S[KERBS]&&dt>0&&level>0)S[KERB]=Math.max(S[KERB],.35);
      S[KERBS]=kerbs;
    }
    if(!(dt>0)||!(level>0)){stop();return out;}
    S[CLOCK]+=dt;
    const decay=Math.exp(-dt/.12);
    S[KICK]*=decay;S[KERB]*=decay;
    const speed=Math.abs(p.speed||0),pace=Math.min(1,speed/15);
    let ground=0,loose=0;
    const surface=p.surface;
    if(surface&&surface.length>=4)for(let i=0;i<4;i++){
      const k=surface[i];
      if(k===1)ground+=.25;else if(k>=3)loose+=.25;
    }
    const strong=Math.min(1,Math.max(S[KICK],S[KERB],(.2*ground+.14*loose)*pace,.45*(p.scrape||0)));
    const spin=Math.max(0,((p.rearSlip||0)-.3)/.7);
    const limiter=p.limiter?(((S[CLOCK]*22)%1)<.5?.45:.1):0;
    const weak=Math.min(1,Math.max(p.abs?(p.absPulse?.5:.15):0,.35*spin,limiter,.1*loose*pace));
    out.strong=strong*level;out.weak=weak*level;
    const quiet=out.strong<.02&&out.weak<.02;
    if(quiet){if(S[STRONG]>0||S[WEAK]>0)stop();return out;}
    const changed=Math.abs(out.strong-S[STRONG])>.08||Math.abs(out.weak-S[WEAK])>.08;
    if(S[CLOCK]-S[SENT]>=.05||changed&&S[CLOCK]-S[SENT]>=.016)send(out.strong,out.weak);
    return out;
  }
  const api={update,stop,state:out,level:1};
  return api;
}
