// A car falling into the sea: the crown or fan of water, what runs off the
// body, the rings, foam and boil on the surface, the car seen under the
// water, and the wash over the windscreen (Tools/aegean.js makes it, play.js
// drives it).
//
//   const w=updateSea.splash;          made with the sea, so the hour lights it as it lights the foam
//   w.attach(shell,camera);            once, when the car is in
//   w.warm(renderer,camera);           once at load: every program is built and drawn before GO
//   w.update(pose,dt,{simple,beams});  only while pose.submerged, and once after it
//   w.reset();
//
// Nothing is drawn, uploaded or worked out while the car is dry. In the water:
// the surface (one draw), the thrown water (one instanced draw whose flight is
// worked out on the card, so only new drops are sent) and, not on Low, the
// paint once behind the surface and once above it. No render targets.
//
// How hard it hit comes from pose.entry {speed, down, yaw} (Tools/coast.js),
// m/s along and into the water.
import * as T from 'three';

const DROPS=720, FEW=240, STRIDE=12, G=9.81;
// Kinds of thrown water, with their drag (1/s): beads, a torn sheet, mist, and a thread that runs off the body.
const BEADS=0, SHEET=1, MIST=2, THREAD=3;
const REACH=30;            // half the width of the drawn surface, m
export const SEAT=.42;     // s the seat's camera stays inside with the wash on the glass
// Only the main camera draws on this layer: a mirror or the sky probe would need programs of its own.
const LAYER=1;
const clamp=(x,a,b)=>x<a?a:x>b?b:x, smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};

const shared=`
  // Where it went in (x, z), seconds since, 0..1 how hard.
  uniform vec4 splashAt;
  // Its heading there (x, z), m/s along and down into the water.
  uniform vec4 splashHit;
  // The car now: x, z, heading (x, z).
  uniform vec4 splashCar;
  // What of it stands out of the water: half length, middle along the car, 0..1 out; seconds since the roof went under (-1 before).
  uniform vec4 splashBody;
  // The headlamps under water: x, y, z, strength.
  uniform vec4 splashLamp;
  // The surface's height at the car, and the paint.
  uniform vec4 splashPaint;
`;

const surfaceVertex=water=>`
  varying vec3 ray;
  varying float ringSlope;
  ${shared}
  ${water}
  // Two trains of waves: the blow, then the hole closing behind the car.
  float train(float r, float t, float size) {
    if (t <= 0.) return 0.;
    float at = r - 1.4 - 3.1*t, width = 1.1 + .42*t;
    return size*exp(-at*at/(width*width) - t/2.6)*cos(2.5*at/(1. + .12*t))*smoothstep(.2,1.6,r);
  }
  float rings(float r, vec2 p) {
    float size = .1 + .26*splashAt.w;
    float h = train(r,splashAt.z,size) + train(r,splashAt.z-.85,.6*size);
    if (splashBody.w > 0.) h += train(length(p-splashCar.xy),splashBody.w,.16);
    return h;
  }
  void main() {
    vec2 p = splashCar.xy + position.xz;
    float r = length(p-splashAt.xy), h = rings(r,p);
    ringSlope = (rings(r+.12,p+normalize(p-splashCar.xy+1e-4)*.12) - h)/.12;
    vec3 world = vec3(p.x,0.,p.y);
    world.y = seaHeight(p,length(p-cameraPosition.xz)) + .03 + max(h,0.);
    ray = world - cameraPosition;
    gl_Position = projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
  }`;

const surfaceFragment=`
  ${shared}
  varying float ringSlope;
  void main() {
    vec3 d = finiteUnit(ray);
    vec2 p = (ray+cameraPosition).xz, q = p - splashAt.xy;
    float age = splashAt.z, hard = splashAt.w;
    float edge = 1. - smoothstep(${(REACH*.72).toFixed(1)},${(REACH*.98).toFixed(1)},length(p-splashCar.xy));
    vec2 drift = p + vec2(.11,-.07)*seconds;
    float coarse = texture2D(wind,drift*.0062).r, middle = texture2D(wind,drift*.019+.37).g;
    float fine = texture2D(wind,p*.057+vec2(.013,-.011)*seconds).r;
    float grain = clamp((.46*coarse+.34*middle+.2*fine-.27)/.46,0.,1.);

    // The hole it made: white at once, then a ring of foam that widens and breaks up from the middle.
    vec2 way = splashHit.xy, side = vec2(-way.y,way.x);
    float slide = clamp(splashHit.z*.2,0.,7.);
    float grow = (1.3+2.6*hard)*(1.-exp(-1.25*age));
    vec2 oval = vec2(dot(q,way)-.45*slide,dot(q,side))/vec2(2.+.5*slide+grow,1.45+grow);
    float e = length(oval) + .55*(coarse-.5) + .3*(middle-.5);
    float density = (1.-smoothstep(.5,1.12,e))*1.25*exp(-age*mix(.62,.36,hard));
    float rim = (e-.92)/.2;
    density = max(density,exp(-rim*rim)*1.05*exp(-age*.33));
    // The track from there to the car.
    vec2 path = splashCar.xy - splashAt.xy;
    float along = clamp(dot(q,path)/max(dot(path,path),.01),0.,1.);
    float track = length(q-path*along)/(1.15+.42*min(age,3.));
    density = max(density,(1.-smoothstep(.55,1.35,track+.5*(coarse-.5)))*.92*exp(-age*.3));
    // Round what stands out of the water: slapping foam, and shade in its lee.
    vec2 c = p - splashCar.xy;
    vec2 body = vec2(dot(c,splashCar.zw)-splashBody.y,dot(c,vec2(-splashCar.w,splashCar.z)));
    vec2 away = abs(body) - vec2(splashBody.x,.93);
    float off = length(max(away,0.)) + min(max(away.x,away.y),0.);
    float lap = .5+.5*sin(5.2*seconds+2.*body.x+9.*coarse);
    float collar = splashBody.z*(1.-smoothstep(.05,.5+.35*lap+.5*exp(-age),off+.5*(middle-.5)));
    density = max(density,collar*(.72+.4*lap));
    // The air leaving it once it is under: a white boil that comes in gulps, then thins.
    float under = splashBody.w;
    if (under > 0.) {
      float gulp = .62+.38*sin(7.3*under+2.4*sin(3.1*under));
      float boil = length(body/vec2(1.9+.5*under,1.05+.45*under)) + .7*(middle-.5) + .5*(fine-.5);
      density = max(density,(1.-smoothstep(.25,1.1,boil))*1.25*gulp*exp(-under*.55));
    }
    density *= edge;
    float foam = smoothstep(1.-density,1.22-density,grain)*step(.02,density);

    // Air just under the surface: paler water round the foam.
    vec3 up = vec3(0.,1.,0.);
    vec3 pale = lit(vec3(.16,.44,.47),up);
    float milk = .55*clamp(density,0.,1.)*(.55+.45*grain);
    // The rings: their near faces mirror the sky low down, their far faces show the deep.
    vec2 out2 = normalize(q+1e-4);
    vec3 n = normalize(vec3(-ringSlope*out2.x,1.,-ringSlope*out2.y)), m = reflect(d,n);
    float flatter = pow(1.-clamp(-d.y,0.,1.),4.), tilted = pow(1.-clamp(-dot(d,n),0.,1.),4.);
    float turn = tilted - flatter;
    vec3 sky = gradient(max(m.y,.02),.5);
    float ring = clamp((turn>0. ? 1.5 : 1.15)*abs(turn)+.5*abs(ringSlope),0.,.62)*edge;
    vec3 color = turn>0. ? sky*.8 : lit(vec3(.006,.035,.045),up);
    float alpha = ring;
    float lee = .5*splashBody.z*(1.-smoothstep(0.,.7,off))*(1.-foam);
    color = mix(color,vec3(.002,.008,.011),lee/max(lee+alpha,.001)); alpha = max(alpha,lee);
    color = mix(color,pale,milk/max(milk+alpha*(1.-milk),.001)); alpha = 1.-(1.-alpha)*(1.-milk);
    vec3 white = litFoam(.8,normalize(vec3(n.x+.35*(middle-.5),1.,n.z+.35*(fine-.5))))*(.8+.3*grain);
    // The lamps still burn for a moment under water.
    vec3 to = vec3(p.x,splashPaint.w,p.y)-splashLamp.xyz;
    float lamp = splashLamp.w*exp(-dot(to.xz,to.xz)*.16)*edge;
    white += lamp*vec3(.5,.62,.55);
    color = mix(color,white,foam); alpha = 1.-(1.-alpha)*(1.-.96*foam);
    float shine = lamp*(.75+.5*middle);
    color = mix(color,vec3(.3,.85,.72)*(.25+shine),clamp(shine,0.,.75)*(1.-foam)); alpha = max(alpha,clamp(shine,0.,.75));
    if (alpha < .004) discard;
    gl_FragColor = vec4(color,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Every drop flies its own arc from the numbers it was born with: air drag and gravity in closed form.
const dropVertex=`
  attribute vec4 born, thrown, look;
  uniform float splashClock;
  varying vec3 ray;
  varying vec4 drop;  // across, along (-1..1), share of its life, kind
  varying vec2 seed;  // for the noise; height over the water
  void main() {
    float t = splashClock - born.w, life = thrown.w, kind = look.z;
    if (t < 0. || t >= life) {gl_Position = vec4(2.,2.,2.,1.); return;}
    float drag = kind > 2.5 ? .5 : kind > 1.5 ? 2.1 : kind > .5 ? .7 : .35;
    float weight = kind > 2.5 ? ${G} : kind > 1.5 ? 2.2 : ${G};
    float left = exp(-drag*t), run = (1.-left)/drag;
    vec3 at = born.xyz + thrown.xyz*run - vec3(0.,weight*(t-run)/drag,0.);
    vec3 speed = thrown.xyz*left - vec3(0.,weight*run,0.);
    float share = t/life, size = mix(look.x,look.y,sqrt(share));
    vec3 eye = (viewMatrix*vec4(at,1.)).xyz, go = mat3(viewMatrix)*speed;
    float rate = length(go.xy);
    vec2 line = rate > .05 ? go.xy/rate : vec2(0.,1.);
    // Longer the faster it flies, never a needle.
    float reach = kind > 2.5 ? 2.2+.35*rate : kind > 1.5 ? 1. : 1.+min(1.5,.1*rate);
    vec2 c = position.xy*2.;
    vec2 at2 = line*c.y*size*.5*reach + vec2(line.y,-line.x)*c.x*size*.5*(kind > 2.5 ? .28 : 1.);
    eye.xy += at2;
    drop = vec4(c,share,kind);
    ray = (vec4(eye,0.)*viewMatrix).xyz;
    seed = vec2(look.w,ray.y+cameraPosition.y);
    // Thin what flies at the lens.
    drop.z = mix(1.,share,smoothstep(.5,1.6,-eye.z));
    gl_Position = projectionMatrix*vec4(eye,1.);
  }`;
const dropFragment=`
  varying vec4 drop;
  varying vec2 seed;
  void main() {
    vec2 q = drop.xy; float r = dot(q,q), share = drop.z, kind = drop.w;
    if (r > 1.) discard;
    float body = 1.-r, a;
    vec2 at = q*vec2(1.,.55) + seed.x*37.;
    float n = .55*texture2D(wind,at*.0135).r + .45*texture2D(wind,at*.039+.21).g;
    float bead = texture2D(wind,at*.048+.6).r;
    if (kind > 2.5) a = smoothstep(.0,.6,body)*smoothstep(.3,.55,n+.2*body)*.7*(1.-share*share);
    else if (kind > 1.5) a = .34*body*body*(.4+n)*(1.-share)*(1.-share)*smoothstep(0.,.12,share);
    else if (kind > .5) {
      // A sheet that tears: holes open through it as it flies, and beads are left of it.
      float hold = n*.95+.5*body-.62*share;
      a = max(smoothstep(.5,.66,hold)*.86,smoothstep(.6,.72,bead)*smoothstep(.02,.3,body)*.8*(1.-share));
    } else a = smoothstep(.61,.72,bead)*smoothstep(0.,.35,body)*(1.-share*share);
    a *= smoothstep(-.05,.16,seed.y+.25);
    if (a < .01) discard;
    vec3 d = finiteUnit(ray);
    // Thick water is grey-green, its torn edges white; the sun comes through it from behind.
    vec3 color = litFoam(mix(.5,.86,smoothstep(.35,.7,n)),normalize(vec3(.3*q.x,1.,.3*q.y)))*vec3(.95,.985,1.);
    color += sunLight*.09*pow(max(dot(d,solar),0.),5.)*(1.-seaWeather.x);
    gl_FragColor = vec4(color,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// The paint once more: behind the surface it shows dim and green through the water; above it, wet and dark up to where the water reached.
const hullVertex=`
  varying vec3 ray, face;
  void main() {
    vec4 world = modelMatrix*vec4(position,1.);
    face = mat3(modelMatrix)*normal;
    ray = world.xyz-cameraPosition;
    gl_Position = projectionMatrix*viewMatrix*world;
  }`;
const hullFragment=`
  ${shared}
  varying vec3 face;
  void main() {
    vec3 d = finiteUnit(ray), world = ray+cameraPosition, n = finiteUnit(face);
    float high = world.y-splashPaint.w, lace = texture2D(wind,world.xz*.045+vec2(.03,.02)*seconds).r;
    vec3 color; float a;
    if (high < 0.) {
      float through = -high/max(.3,-d.y);
      a = .72*exp(-.95*through);
      color = lit(splashPaint.rgb,n)*exp(-through*vec3(1.1,.28,.3)) + .4*lit(vec3(.01,.09,.1),vec3(0.,1.,0.));
    } else {
      float line = high-.1*(lace-.5);
      float foam = (1.-smoothstep(.0,.05,line))*smoothstep(.42,.6,lace);
      a = max(.62*(1.-smoothstep(.03,.4,line)),.16);
      color = mix(vec3(.004,.006,.007),litFoam(.75,vec3(0.,1.,0.)),.8*foam); a = max(a,.8*foam);
    }
    gl_FragColor = vec4(color,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Water thrown over the glass, seen from the seat.
const washVertex=`
  varying vec3 ray, glass;
  void main() {
    glass = position;
    vec4 world = modelMatrix*vec4(position,1.);
    ray = world.xyz-cameraPosition;
    gl_Position = projectionMatrix*viewMatrix*world;
  }`;
const washFragment=`
  ${shared}
  varying vec3 glass;
  void main() {
    float age = splashAt.z, hard = splashAt.w;
    // It comes over the bonnet and runs up and back.
    float up = clamp((glass.y-.86)/.4,0.,1.);
    vec2 at = vec2(glass.z,glass.y*1.6-2.6*age);
    float n = .5*texture2D(wind,at*.011+.13).r + .32*texture2D(wind,at*vec2(.05,.016)).g + .18*texture2D(wind,at*.09).r;
    float arrive = smoothstep(up*.13,up*.13+.07,age+.04);
    float cover = arrive*(.72+.4*hard-.5*smoothstep(.2,.42,age));
    float a = smoothstep(1.-cover,1.2-cover,clamp((n-.25)/.5,0.,1.));
    vec3 color = litFoam(mix(.3,.78,smoothstep(.45,.68,n)),vec3(0.,1.,0.))*vec3(.9,.98,1.);
    a = max(.94*a,.4*arrive);
    gl_FragColor = vec4(color,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// `text` holds the sea's own shader pieces (Tools/aegean.js), `level(x,z)` the height of its surface.
export function seaSplash(scene,sea,uniforms,text,level){
  const V=()=>({value:new T.Vector4()});
  Object.assign(uniforms,{splashAt:V(),splashHit:V(),splashCar:V(),splashBody:V(),splashLamp:V(),splashPaint:V(),splashClock:{value:0}});
  const U=uniforms, front=text.common+text.lighting;
  const material=(name,vertexShader,fragmentShader,more)=>Object.assign(new T.ShaderMaterial({uniforms,vertexShader,fragmentShader:front+fragmentShader,transparent:true,depthWrite:false,...more}),{name});
  const add=(name,geometry,mat,order)=>{
    const o=new T.Mesh(geometry,mat);
    o.name=name;o.visible=o.frustumCulled=o.castShadow=o.receiveShadow=o.matrixAutoUpdate=o.matrixWorldAutoUpdate=false;o.renderOrder=order;
    o.userData.cull=false;o.userData.ownShading=true;o.layers.set(LAYER);
    scene.add(o);return o;
  };
  const cells=(n)=>{const g=new T.PlaneGeometry(2*REACH,2*REACH,n,n).rotateX(-Math.PI/2);g.deleteAttribute('normal');g.deleteAttribute('uv');return g;};
  const fineGrid=cells(92),wideGrid=cells(46);
  const surface=add('Splash surface',fineGrid,material('Splash surface',surfaceVertex(text.surface),surfaceFragment,
    {side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-4}),1);
  // Thrown water: one ring of instances, written once each.
  const geometry=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1));
  const data=new T.InstancedInterleavedBuffer(new Float32Array(DROPS*STRIDE),STRIDE).setUsage(T.DynamicDrawUsage),D=data.array;
  ['born','thrown','look'].forEach((n,i)=>geometry.setAttribute(n,new T.InterleavedBufferAttribute(data,4,i*4)));
  geometry.instanceCount=FEW;
  const drops=add('Splash water',geometry,material('Splash water',dropVertex,'\nuniform vec4 seaWeather;\n'+dropFragment),5);
  const nothing=new T.BufferGeometry();
  nothing.setAttribute('position',new T.BufferAttribute(new Float32Array(9),3));nothing.setAttribute('normal',new T.BufferAttribute(new Float32Array(9),3));
  // Drawn after the sea and before the car, only where the sea is in front of it. An opaque draw that blends.
  const below=add('Splash hull below',nothing,material('Splash hull below',hullVertex,hullFragment,{transparent:false,blending:T.CustomBlending,depthFunc:T.GreaterDepth}),-1);
  const wetted=add('Splash hull above',nothing,material('Splash hull above',hullVertex,hullFragment,{polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2}),1);
  const wash=add('Splash wash',nothing,material('Splash wash',washVertex,washFragment,{side:T.DoubleSide,depthTest:true,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4}),6);
  const all=[surface,drops,below,wetted,wash];

  let paint=null,limit=DROPS,next=0,first=0,sent=0;
  const S={age:-1,clock:0,speed:0,down:0,hard:0,run:0,shed:0,air:0,x:0,z:0,yaw:0,level:0,lamp:1,tail:1,gone:-1,simple:false};
  // A point of the car (forward, up, to the right) in the world.
  const M=new T.Matrix4(),spot=new T.Vector3(),at=(x,y,z)=>spot.set(x,y,z).applyMatrix4(M);
  const rnd=(a=0,b=1)=>a+(b-a)*Math.random();

  function attach(car,camera){
    camera.layers.enable(LAYER);
    car.updateWorldMatrix(true,true);
    car.getObjectByName('Body')?.traverse(o=>{if(o.isMesh&&/CarbonBlack/.test([o.material].flat()[0]?.name))paint??=o;});
    const glass=car.getObjectByName('Windshield');
    const pane=glass?.isMesh?glass:glass?.children.find(o=>o.isMesh);
    if(paint)below.geometry=wetted.geometry=paint.geometry;
    if(pane){wash.geometry=pane.geometry;wash.userData.at=pane;}
  }
  // Every program, and its first draw: play.js calls this behind the loading bar with the camera of the rehearsal.
  function warm(renderer,camera,draw){
    for(const o of all)o.visible=true;
    U.splashCar.value.set(camera.position.x,camera.position.z,1,0);
    try{if(draw)draw();else for(const o of all)renderer.compile(o,camera,scene);}
    finally{for(const o of all)o.visible=false;}
  }
  function spawn(kind,x,y,z,vx,vy,vz,life,small,large,late=0){
    const i=next*STRIDE;
    D[i]=x;D[i+1]=y;D[i+2]=z;D[i+3]=S.clock+late;
    D[i+4]=vx;D[i+5]=vy;D[i+6]=vz;D[i+7]=life;
    D[i+8]=small;D[i+9]=large;D[i+10]=kind;D[i+11]=Math.random();
    next=(next+1)%limit;sent++;
  }
  // Only what was thrown since the last frame goes to the card.
  function send(){
    if(!sent)return;
    data.clearUpdateRanges();
    if(sent>=limit)data.addUpdateRange(0,limit*STRIDE);
    else if(first+sent<=limit)data.addUpdateRange(first*STRIDE,sent*STRIDE);
    else{data.addUpdateRange(first*STRIDE,(limit-first)*STRIDE);data.addUpdateRange(0,(first+sent-limit)*STRIDE);}
    data.needsUpdate=true;first=next;sent=0;
  }
  // From the car's own sides, forward and to the right of its middle, into the world.
  const cs=()=>Math.cos(S.yaw), sn=()=>Math.sin(S.yaw);
  function off(kind,lx,y,lz,vf,vu,vs,life,small,large,late){
    const c=cs(),s=sn();
    spawn(kind,S.x+lx*c-lz*s,y,S.z+lx*s+lz*c,vf*c-vs*s,vu,vf*s+vs*c,life,small,large,late);
  }
  // The blow. Dropping in throws a crown up all round; skimming in throws a low fan forward and to the sides.
  function crown(share){
    const flat=S.speed/(S.speed+2.2*S.down+3), up=Math.min(12.5,2.6+.98*S.down+.05*S.speed);
    const n=Math.round((70+90*S.hard)*share);
    for(let i=0;i<n;i++){
      const a=Math.random()*6.2832,c=Math.cos(a),s=Math.sin(a),h=Math.pow(Math.random(),.6);
      const out=(1.1+.34*S.down+.13*S.speed*flat)*rnd(.55,1.15);
      const rise=up*(1-.62*flat)*(.35+.65*h),kind=i%8===7?MIST:i%5<3?SHEET:BEADS;
      const life=Math.min(2.6,2*rise/G+.35+rnd(0,.3));
      off(kind,c*2,S.level-.05,s*.95,out*c+flat*S.speed*rnd(.25,.62),kind===MIST?rise*1.25:rise,out*s*(1+.8*flat),
        life,kind===MIST?1.1:rnd(.45,.8),kind===MIST?rnd(2.4,3.8):rnd(1.1,1.9+.9*S.hard),rnd(0,.14));
    }
  }
  // Ploughing on: water peels off the bow to both sides for as long as it has way on.
  function plough(speed,dt,share){
    S.run+=speed*7.5*share*dt;
    for(;S.run>=1;S.run--){
      const side=Math.random()<.5?-1:1,kind=Math.random()<.72?SHEET:BEADS;
      off(kind,rnd(.4,2.05),S.level,side*rnd(.75,1),speed*rnd(.3,.75),1.1+speed*rnd(.05,.17),side*(1+speed*rnd(.12,.34)),
        rnd(.55,1.05),rnd(.35,.6),rnd(1,1.9),0);
    }
  }
  // What it lifted runs back off the bonnet, the screen, the boot and the sills.
  function runoff(dt,share){
    S.shed+=(100+150*S.hard)*share*Math.exp(-S.age/.75)*dt;
    for(;S.shed>=1;S.shed--){
      const lx=rnd(-2,2),side=Math.random()<.5?-1:1,lz=side*rnd(.82,.98),y=at(lx,(Math.abs(lx)<.9?1.1:.82)*rnd(.75,1),lz).y;
      if(y<S.level+.12)continue;
      off(Math.random()<.7?THREAD:BEADS,lx,y,lz,rnd(-.4,.4),rnd(0,.5),side*rnd(.3,1),rnd(.35,.75),rnd(.2,.34),rnd(.3,.5),0);
    }
  }
  // Air coming up where it went down.
  function bubbles(under,dt,share){
    S.air+=70*share*Math.exp(-under/1.4)*dt;
    for(;S.air>=1;S.air--)off(BEADS,rnd(-1.6,1.6),S.level+.02,rnd(-.8,.8),rnd(-.5,.5),rnd(.8,2.4),rnd(-.5,.5),rnd(.25,.5),rnd(.2,.35),rnd(.3,.6),0);
  }

  // The last of it goes under: the water shuts over it and throws up a short column.
  function close(share){
    S.gone=0;
    for(let i=Math.round(26*share);i>0;i--)
      off(i%2?BEADS:SHEET,rnd(-.8,.8),S.level,rnd(-.4,.4),rnd(-.7,.7),rnd(1.8,4.6),rnd(-.7,.7),rnd(.5,1),.3,rnd(.6,1),rnd(0,.25));
  }

  function enter(p,simple){
    const e=p.entry;
    S.age=0;S.run=S.shed=S.air=0;S.gone=-1;
    S.speed=Math.abs(e?.speed??Math.hypot(p.speed||0,p.lateral||0));S.down=Math.max(0,e?.down??2);
    S.hard=clamp(Math.hypot(1.5*S.down,.5*S.speed)/20,.08,1);
    S.yaw=p.yaw;S.x=p.x;S.z=p.y;S.level=level(p.x,p.y);
    limit=simple?FEW:DROPS;geometry.instanceCount=limit;next=first=sent=0;D.fill(0);S.clock=1;S.simple=simple;
    surface.geometry=simple?wideGrid:fineGrid;
    // The course it was on, not its nose: it may come in sideways.
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),f=p.speed||0,l=p.lateral||0,v=Math.hypot(f,l);
    U.splashAt.value.set(p.x,p.y,0,S.hard);
    U.splashHit.value.set(v>.5?(f*c-l*s)/v:c,v>.5?(f*s+l*c)/v:s,S.speed,S.down);
    const colour=paint&&[paint.material].flat()[0].color;
    if(colour)U.splashPaint.value.set(colour.r,colour.g,colour.b,S.level);
    crown(simple?.42:1);
    sea.renderOrder=-2;
    surface.visible=drops.visible=true;below.visible=wetted.visible=!simple&&!!paint;
  }
  const api={
    objects:all,attach,warm,
    // Seconds since it went in, on the drawn clock; -1 while it is dry.
    get age(){return S.age;},
    get hard(){return S.hard;},
    // How much of the headlamps' light still leaves the water, 0 to 1.
    get lamps(){return S.age<0?1:S.lamp;},
    // The same for the tail lamps, which stay dry longer.
    get tails(){return S.age<0?1:S.tail;},
    get level(){return S.level;},
    // The camera may stay in the seat this long (never under water).
    get seated(){return S.age>=0&&S.age<SEAT;},
    update(p,dt,{simple=false,beams=0,seat=false}={}){
      if(!p.submerged){if(S.age>=0)reset();return;}
      if(S.age<0)enter(p,simple);
      else{S.age+=dt;S.clock+=dt;}
      const share=S.simple?.4:1,speed=Math.hypot(p.speed||0,p.lateral||0);
      S.x=p.x;S.z=p.y;S.yaw=p.yaw;S.level=level(p.x,p.y);
      if(paint){paint.updateWorldMatrix(true,false);M.copy(paint.matrixWorld);}
      // The stretch of the body that stands out of the water, whichever way up it is.
      let lo=9,hi=-9,top=-Infinity;
      for(let i=0;i<=12;i++){
        const lx=-2.1+.35*i,y=Math.max(at(lx,.85,.9).y,at(lx,.85,-.9).y,at(lx,.2,.9).y,at(lx,.2,-.9).y,Math.abs(lx)<.8?at(lx,1.15,0).y:-Infinity);
        top=Math.max(top,y);
        if(y>S.level){lo=Math.min(lo,lx-.17);hi=Math.max(hi,lx+.17);}
      }
      const out=hi>lo?smooth(0,.35,top-S.level):0;
      if(hi<lo)lo=hi=0;
      if(S.gone<0&&top<S.level)close(share);
      else if(S.gone>=0)S.gone+=dt;
      if(dt>0){
        if(speed>2.5&&S.age<1.6)plough(speed,dt,share);
        if(S.age<3&&S.gone<0)runoff(dt,share);
        if(S.gone>=0)bubbles(S.gone,dt,share);
      }
      send();
      U.splashClock.value=S.clock;
      U.splashAt.value.z=S.age;
      U.splashCar.value.set(p.x,p.y,Math.cos(p.yaw),Math.sin(p.yaw));
      U.splashBody.value.set(Math.max(.05,(hi-lo)/2),(hi+lo)/2,out,S.gone);
      U.splashPaint.value.w=S.level;
      // The lamps: dim with the water over them, flicker, and die after three seconds.
      const lampY=at(1.86,.66,0).y,deep=Math.max(0,S.level-lampY);
      const dying=1-smooth(2.1,3.1,S.age),flicker=S.age>1.4&&Math.sin(S.age*47)+Math.sin(S.age*31)>1.1?.25:1;
      S.tail=dying*flicker;S.lamp=Math.exp(-3.4*deep)*S.tail;
      const glow=beams*Math.exp(-.75*deep)*dying*flicker*smooth(0,.25,deep);
      U.splashLamp.value.set(p.x+2.6*Math.cos(p.yaw),lampY,p.y+2.6*Math.sin(p.yaw),glow);
      if(below.visible){below.matrixWorld.copy(M);wetted.matrixWorld.copy(M);}
      wash.visible=seat&&S.age<SEAT&&!!wash.userData.at;
      if(wash.visible){wash.userData.at.updateWorldMatrix(true,false);wash.matrixWorld.copy(wash.userData.at.matrixWorld);}
    },
    reset,
    get live(){return S.age<0?0:limit;}
  };
  function reset(){
    if(S.age<0)return;
    S.age=S.gone=-1;S.lamp=S.tail=1;
    for(const o of all)o.visible=false;
    sea.renderOrder=0;
    U.splashAt.value.set(0,0,0,0);
  }
  return api;
}
