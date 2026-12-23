// One multi-draw for every anchorage, including wet bands, lights and floats.
// Geometry is already in Three coordinates after GLTFLoader + unquantize.
import * as T from 'three';
import {outputOnly} from './high-output.js';
import {PLACES,bathing,seaside} from './seaside.js';

function paints(){
  // Texel centres in Art/boats.py. Hardware sRGB decode, no filtering between paints.
  const pixels=[];
  for(const rgb of [0xf8f8f3,0xe5dfcf,0x1568a2,0xbc3826,0xb47c4b,0x173445,0x182d46,0xadb8ba,
                    0x455158,0xf2b934,0xffebb2,0x193034,0xadd7d9,0xc0e1e4,0x257777,0x20232b])
    pixels.push(rgb>>16,(rgb>>8)&255,rgb&255,255);
  const texture=new T.DataTexture(new Uint8Array(pixels),16,1);
  texture.colorSpace=T.SRGBColorSpace;
  texture.needsUpdate=true;
  return texture;
}

// Reshape both LODs in local metres before BatchedMesh computes its bounds.
// Use the deck heights from Art/boats.py, independent of vertex/index order.
// Keep the source geometries reusable when the scene is rebuilt.
function yacht(name,source){
  const kind=name.replace(/(Near|Far)$/,'');
  const deck={sloop:1,cat:1.44,motor:1.53,cruiser:2.51}[kind];
  if(!deck)return source;
  const power=kind==='motor'||kind==='cruiser';
  const levels=kind==='cruiser'?2:1;
  const length=lengths[kind];
  const g=source.clone(),{position:p,uv}=g.attributes;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const paint=Math.floor(uv.getX(i)*16);
    const h=y-deck;
    if(h<-.015)continue;
    const rig=Math.abs(uv.getY(i)-.5)>.008;
    if(rig)continue;
    // The glass has two rings per level. Reuse its unused V for the
    // reveal and the shadow from the cantilevered roof above it.
    if(paint===5){
      const rise=power?1.94:kind==='cat'?1.48:.76;
      uv.setY(i,h%rise>rise*.65?1:0);
    }
    if(power){
      // Sweep the house back from the foredeck and step the upper saloon
      // inboard. Preserve the foredeck pads, outboard rails and fenders.
      if(Math.abs(z)>length*.132 || x>length*.26 || x< -length*.43)continue;
      const storey=T.MathUtils.clamp(h/1.94,0,levels);
      const forward=T.MathUtils.smoothstep(x/length,-.21,.23);
      const upper=Math.max(0,storey-1);
      const arch=T.MathUtils.smoothstep(h-1.94*levels,0,1.51);
      p.setXYZ(i,x+length*(.036*(1-forward)*storey-.032*forward*storey+.048*arch),
        y-h*.12-storey*(.34*forward+.09*(1-forward))-.23*arch,z*(1-.12*upper));
    }else{
      // Fine entry on the coachroof. Keep the rig, boom and canvas
      // separate from the roof and the deck moulding below it.
      const cat=kind==='cat',height=cat?1.48:.76;
      const pillar=paint===7 && (!cat || h<1.46);
      if(paint!==0 && paint!==1 && paint!==5 && !pillar)continue;
      if(h<.08 || h>height+.09 || Math.abs(z)>(cat?2.64:1.43) ||
         x<(cat?-3.2:-3.8) || x>(cat?2.58:4))continue;
      const front=T.MathUtils.smoothstep(x,-1,cat?2.5:3.8);
      p.setXYZ(i,x-.46*front*h/height,y-h*(.06+.29*front),z*(1-.16*front));
    }
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// Swimmers, kayaks and swim lines, modelled here in metres about the water's
// surface. V .25 makes them ride the local crest like the mooring balls.
function small(kind){
  const p=[],u=[],i=[];
  const put=(x,y,z,c)=>{p.push(x,y,z);u.push((c+.5)/16,.25);return p.length/3-1;};
  // A tapering body along rows [x, y, z, half height, half width].
  const loft=(rows,n,paint)=>{
    let last=null;
    for(const [x,y,z,a,b,c=paint] of rows){
      const row=[];for(let k=0;k<n;k++){const t=(k+.5)/n*Math.PI*2;row.push(put(x,y+Math.sin(t)*a,z+Math.cos(t)*b,c));}
      if(last)for(let k=0;k<n;k++){const j=(k+1)%n;i.push(last[k],row[k],row[j],last[k],row[j],last[j]);}
      last=row;
    }
  };
  const skin=4,hair=15;
  if(kind==='swimmer'){
    loft([[-.55,-.1,0,.07,.13],[-.1,-.02,0,.1,.19],[.12,.02,0,.06,.1]],5,skin);
    loft([[.1,.05,0,.04,.05],[.17,.12,0,.12,.085],[.28,.13,0,.1,.08],[.35,.1,0,.03,.03]],6,skin);
    loft([[.08,.16,0,.05,.05,hair],[.16,.19,0,.09,.09,hair],[.26,.22,0,.05,.07,hair]],5,hair);
    loft([[.02,.02,.2,.04,.04],[.3,.25,.3,.035,.035],[.62,.02,.26,.025,.025]],4,skin);
    loft([[.02,0,-.2,.04,.04],[-.3,-.06,-.32,.03,.03]],4,skin);
  }else if(kind==='kayak'){
    loft([[-1.75,.12,0,.02,.02],[-1.1,.07,0,.13,.26],[0,.05,0,.15,.34],[1.1,.07,0,.13,.26],[1.8,.14,0,.02,.02]],6,9);
    loft([[-.3,.2,0,.02,.02],[-.25,.21,0,.03,.2],[.45,.21,0,.03,.2],[.5,.2,0,.01,.01]],5,8);
  }else if(kind==='paddler'){
    // Sits in a kayak drawn beside it.
    loft([[-.02,.18,0,.1,.16],[-.02,.2,0,.12,.17]],5,3);
    const ring=(y,a,b,c)=>{const q=[];for(let k=0;k<6;k++){const t=(k+.5)/6*Math.PI*2;q.push(put(Math.cos(t)*a,y,Math.sin(t)*b,c));}return q;};
    let last=null;for(const [y,a,b,c] of [[.15,.13,.17,3],[.45,.11,.16,3],[.68,.12,.2,3],[.76,.05,.07,skin],[.84,.07,.07,skin],[.95,.095,.08,skin],[1.04,.07,.065,hair],[1.08,.02,.02,hair]]){
      const row=ring(y,a,b,c);if(last)for(let k=0;k<6;k++){const j=(k+1)%6;i.push(last[k],row[j],row[k],last[k],last[j],row[j]);}last=row;}
    loft([[.02,.64,.2,.045,.045],[.25,.5,.36,.035,.035],[.42,.62,.4,.03,.03]],4,skin);
    loft([[.02,.64,-.2,.045,.045],[.25,.44,-.34,.035,.035],[.42,.46,-.36,.03,.03]],4,skin);
    // Double paddle across the lap.
    for(const [a,b] of [[-1,-1],[1,1]])loft([[.42,.54,0,.015,.015,0],[.43,.54+a*.12,b*.75,.018,.018,0]],3,0);
    for(const b of [-1,1]){const q=[put(.42,.54+b*.1,b*.72,9),put(.5,.54+b*.13,b*.8,9),put(.5,.54+b*.24,b*1.15,9),put(.36,.54+b*.24,b*1.15,9),put(.36,.54+b*.13,b*.8,9)];i.push(q[0],q[1],q[2],q[0],q[2],q[3],q[0],q[3],q[4]);}
  }else{
    // Eight metres of swim line: rope and four floats.
    loft([[-4,.02,0,.018,.018],[4,.02,0,.018,.018]],3,0);
    for(const x of [-3,-1,1,3])loft([[x-.17,.05,0,.02,.02],[x-.09,.05,0,.13,.13],[x+.09,.05,0,.13,.13],[x+.17,.05,0,.02,.02]],6,x===3?9:3);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(p),3));
  g.setAttribute('uv',new T.BufferAttribute(new Float32Array(u),2));
  g.setIndex(new T.BufferAttribute(new Uint16Array(i),1));
  return g;
}
const SMALL=['swimmer','kayak','paddler','line'];

const vertex=`
  #include <batching_pars_vertex>
  varying vec3 ray;
  varying vec3 paint;
  varying vec3 detail; // band coordinate, rig coverage, topside mask
  uniform float viewportHeight;
  float surface(vec2 p){
    float d=distance(cameraPosition.xz,p);
    return d<165. ? seaHeight(p,d) : .03;
  }
  void main(){
    mat4 m=getBatchingMatrix(getIndirectIndex(gl_DrawID));
    vec3 anchor=m[3].xyz;
    vec3 offset=mat3(m)*position;
    vec3 world=anchor+offset;
    float id=floor(uv.x*16.);
    detail=vec3(uv.y,0.,id==0. && abs(uv.y-.5)>.4 ? 1. : 0.);
    float sea=surface(world.xz);
    if(id==12. || id==13.){
      // Allow for linear interpolation of the displaced sea grid between
      // samples. Beyond the last wave band leave just depth clearance.
      world.y=sea+.018+.047*(1.-smoothstep(70.,165.,distance(world.xz,cameraPosition.xz)));
    }else if(abs(uv.y-.25)<.001){
      // A mooring ball follows the local crest, without hull averaging.
      world.y+=surface(anchor.xz);
    }else{
      // Centre differences keep the response symmetric on both tacks.
      // Sample along the hull so the bow follows long swells, not chop.
      vec2 fore=m[0].xz*3.6, beam=m[2].xz*1.65;
      float bow=surface(anchor.xz+fore),stern=surface(anchor.xz-fore);
      float port=surface(anchor.xz-beam),starboard=surface(anchor.xz+beam);
      float pitch=clamp((bow-stern)*.09,-.058,.058);
      float roll=clamp((starboard-port)*.18,-.075,.075);
      world.xz-=(m[0].xz*pitch+m[2].xz*roll)*position.y;
      world.y+=.21*(bow+stern)+.26*(port+starboard)
              +dot(vec2(pitch,roll),position.xz);
      if(id!=0. && id!=5. && abs(uv.y-.5)>.008){
        // Widen subpixel stays in the camera right direction. Reduce
        // opacity in proportion to the actual projected diameter.
        float pixel=max(.0001,2.*distance(world,cameraPosition)/
                         max(1.,viewportHeight*projectionMatrix[1][1]));
        float radius=abs(uv.y-.5)*length(m[0].xz);
        float halfWidth=max(radius+.36*pixel,.95*pixel);
        world+=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x)
               *sign(uv.y-.5)*halfWidth;
        detail.xy=vec2(sign(uv.y-.5),min(1.,radius/halfWidth));
      }
    }
    ray=world-cameraPosition;
    // Use easting and heading so the ferry keeps its paint while moving along Z.
    float tint=fract(anchor.x*.117+m[0].z*.4);
    if(id==3. && tint<.47 && abs(uv.y-.25)>.001)id=2.;
    if(id==6. && tint>.65)id=14.;
    // Small floats keep their colour: the damp waterline is for hulls.
    paint=vec3((id+.5)/16.,abs(uv.y-.25)<.001 ? 1. : world.y-sea,position.x);
    gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
  }`;

const fragment=`
  uniform sampler2D atlas;
  varying vec3 paint;
  varying vec3 detail; // band coordinate, rig coverage, topside mask
  void main(){
    vec3 d=finiteUnit(ray);
    vec3 n=finiteUnit(cross(dFdx(ray),dFdy(ray)));
    float id=floor(paint.x*16.);
    vec3 base=texture2D(atlas,vec2(paint.x,.5)).rgb;
    float alpha=1.;
    // Dark portlights inset into the gelcoat. Filter away the small
    // apertures before their spacing drops below the pixel footprint.
    vec2 port=vec2(paint.z/1.49,(detail.x-.56)*5.8);
    vec2 aa=min(vec2(1.),fwidth(port));
    float edge=fwidth(detail.x);
    if(detail.z>.5){
      vec2 q=abs(vec2(fract(port.x+.5)-.5,port.y));
      float hole=length(vec2(max(0.,q.x-.125)*9.,q.y*2.));
      float feather=clamp(aa.x*5.+aa.y,.07,.8);
      float mask=(1.-smoothstep(.82-feather,.82+feather,hole))*
                 (1.-smoothstep(.19,.62,aa.x))*step(abs(paint.z),3.7);
      base=mix(base,vec3(.014,.043,.057),mask);
      // Boot stripe follows the hull, even as the crest crosses it.
      base*=.26+.74*smoothstep(.04-edge,.07+edge,detail.x);
    }
    vec3 color=lit(base,n)*(.76+.24*n.y);
    float night=1.-smoothstep(.15,.23,solar.y);
    if(id==5.){
      vec3 r=reflect(d,n);
      float pane=fract(paint.z*.74+.15*detail.x);
      float frame=mix(smoothstep(.01,.055,min(pane,1.-pane)),.94,smoothstep(.03,.16,aa.x));
      float shade=1.-.56*smoothstep(.64,1.,detail.x);
      color+=gradient(r.y,.32)*(.05+.18*detail.x);
      color+=vec3(.48,.215,.062)*night*(.62+.11*cos(paint.z*.9));
      color*=shade*mix(.24,1.,frame);
    }
    if(id==10.) color+=night*vec3(6.,4.,1.9);
    vec2 wakeUV=(ray+cameraPosition).xz*.17+seconds*.009;
    vec2 wakeDx=dFdx(wakeUV),wakeDy=dFdy(wakeUV);
    if(id==12.){
      // Soft occlusion under the overhang and a broken reflection in
      // the lee. Fade the outside edge before the strip meets the sea.
      vec2 ripple=textureGrad(wind,wakeUV*.22,wakeDx*.22,wakeDy*.22).rg-.5;
      float band=detail.x+.22*ripple.x;
      alpha=.74*(1.-smoothstep(.12,1.,band));
      float broken=smoothstep(.17,.48,band+.42*ripple.y);
      // Both the shadow and the reflected side follow dusk irradiance.
      vec3 contact=mix(vec3(.004,.019,.026),vec3(.23,.32,.34),broken*.66);
      color=lit(contact,vec3(0.,1.,0.));
      if(alpha<.005)discard;
    }else if(id==13.){
      float lace=textureGrad(wind,wakeUV,wakeDx,wakeDy).r;
      if(lace<.47 || lace<.52-paint.z*.001)discard;
      color*=.68;
    }else{
      // Blue-green bounce below the turn of the bilge, with a damp
      // waterline. Shade the underside of the rubbing strake.
      float dry=smoothstep(.03,.56,paint.y);
      color*=mix(vec3(.16,.33,.41),vec3(1.),dry);
      color*=1.-detail.z*.36*smoothstep(.71,1.,detail.x);
      if(detail.y>0.){
        float feather=clamp(edge,.06,1.);
        alpha=min(1.,detail.y*1.62)*(1.-smoothstep(1.-feather,1.1,abs(detail.x)));
        if(alpha<.01)discard;
        // The ribbon faces the camera. Average diffuse light around a
        // thin vertical cylinder instead: mean positive cosine is 1/pi.
        float incidence=length(solar.xz)*.3183;
        color=base*(skyLight+sunLight*incidence)*.3183;
        if(id==7.)color*=.46;
      }
    }
    float air=clearAir(length(ray),cameraPosition.y,cameraPosition.y+ray.y);
    gl_FragColor=vec4(mix(airlight(d),color,air),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const lengths={kaiki:8.7,rib:7.6,cat:13.6,motor:15.4,cruiser:29,sloop:12.8,buoy:.6,ferry:87};

export function moorFleet(scene,road,course,uniforms,water,lighting){
  const models=course.boatModels, ids={}, sites=[];
  let vertices=0,indices=0;
  models.traverse(o=>{
    if(!o.isMesh)return;
    vertices+=o.geometry.attributes.position.count;
    indices+=o.geometry.index.count;
  });
  const floats=SMALL.map(small);
  for(const g of floats){vertices+=g.attributes.position.count;indices+=g.index.count;}
  const mat=new T.ShaderMaterial({
    // Render after opaque water. Explicit blending keeps hulls, rigging
    // and contact strips together in the same depth-tested multi-draw.
    uniforms:{...uniforms,night:{value:outputOnly},atlas:{value:paints()},viewportHeight:{value:720}},
    side:T.DoubleSide,blending:T.CustomBlending,
    blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    vertexShader:water+vertex,fragmentShader:lighting+fragment
  });
  mat.name='Saronic fleet';
  const fleet=new T.BatchedMesh(512,vertices,indices,mat);
  // The Aegean dome draws at 1000. Blend stays over the sky as well.
  fleet.renderOrder=1001;
  fleet.name='Saronic fleet';
  fleet.userData.ownShading=true;
  fleet.sortObjects=false;
  fleet.frustumCulled=false;
  models.traverse(o=>{if(o.isMesh)ids[o.name]=fleet.addGeometry(yacht(o.name,o.geometry));});
  SMALL.forEach((kind,k)=>{ids[kind+'Near']=ids[kind+'Far']=fleet.addGeometry(floats[k]);});
  const matrix=new T.Matrix4(), distance=uniforms.shoreMap.value.userData.distance;
  function place(kind,x,z,yaw,scale=1){
    const radius=lengths[kind]*scale*.54;
    if(distance(x,z)<Math.min(39,radius+1) || sites.some(p=>(p.x-x)**2+(p.z-z)**2<(radius+p.radius+2)**2))return;
    const near=ids[kind+'Near'],far=ids[kind+'Far'];
    const id=fleet.addInstance(far);
    matrix.makeRotationY(-yaw).scale(new T.Vector3(scale,scale,scale)).setPosition(x,0,z);
    fleet.setMatrixAt(id,matrix);
    sites.push({id,kind,x,z,radius,near,far});
    return true;
  }
  // Alongside a pier, closer to the shore than an anchorage may lie.
  function tie(kind,x,z,yaw){
    if(distance(x,z)<2)return;
    const near=ids[kind+'Near'],far=ids[kind+'Far'],id=fleet.addInstance(far);
    matrix.makeRotationY(-yaw).scale(new T.Vector3(.72,.72,.72)).setPosition(x,0,z);
    fleet.setMatrixAt(id,matrix);sites.push({id,kind,x,z,radius:3,near,far});
  }
  let seed=437;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  // Use the existing jetty alignments and sheltered positions. Keep the
  // dressing lane's prevailing heading, with a little swing on each rode.
  function anchor(kind,x,z,yaw=-2.2+.98*(random()-.5),scale=.81+.35*random()){
    if(place(kind,x,z,yaw,scale)&&random()<.58){
      const lead=lengths[kind]*scale*.57+3.1;
      place('buoy',x+Math.cos(yaw)*lead,z+Math.sin(yaw)*lead,yaw);
    }
  }
  for(const [x,,z,yaw,len,type] of road.userData.dressing.boats){
    if(type==='jetty')anchor('rib',x,z,yaw,.73);
    if(type==='moored')anchor(len<6?'rib':len<8?'kaiki':'sloop',x,z);
  }
  // Additional anchorages, measured from course stations and checked
  // against the final signed water field, including the hand-built slice.
  const bays=[
    [330,965,'motor sloop cruiser rib sloop cat motor sloop rib motor sloop cruiser sloop cat'],
    [1010,1250,'sloop motor rib'],[1630,1940,'sloop cat motor sloop'],
    [3280,3570,'cat sloop motor'],[4630,5060,'kaiki motor rib kaiki sloop kaiki cat motor rib kaiki sloop'],
    [5720,5960,'rib sloop kaiki'],[6970,7320,'sloop cat motor'],[9240,9600,'motor sloop cat']
  ];
  for(const [start,end,list] of bays){
    const kinds=list.split(' ');
    kinds.forEach((kind,j)=>{
      for(let attempt=0;attempt<6;attempt++){
        const i=Math.round((start+(end-start)*(j+random())/kinds.length)/2);
        const [x,z]=course.points[i],a=course.points[i-1],b=course.points[i+1];
        const dx=b[0]-a[0],dz=b[1]-a[1];
        const d=(course.shore[i]+(kind==='cruiser'?140:24)+random()*102)/Math.hypot(dx,dz);
        const before=sites.length;
        anchor(kind,x-dz*d,z+dx*d);
        if(sites.length>before)break;
      }
    });
  }
  // Off the bathing places (Tools/seaside.js): swimmers and paddlers by full
  // day, swim lines and tied-up boats at every hour. All in open water.
  const bathers=(kind,x,z,yaw,clear)=>{
    if(distance(x,z)<clear)return false;
    matrix.makeRotationY(-yaw).setPosition(x,0,z);
    const id=fleet.addInstance(ids[kind+'Near']);fleet.setMatrixAt(id,matrix);
    sites.push({id,kind,x,z,radius:.6,near:ids[kind+'Near'],far:ids[kind+'Near'],reach:kind==='line'?500:380,bather:kind!=='line'});
    return true;
  };
  for(const place of PLACES)for(const w of place.water??[]){
    const spot=(s,out)=>{
      const i=Math.round(s/2),[x,z]=course.points[i],a=course.points[i-1],b=course.points[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const c=(b[0]-a[0])/l,t=(b[1]-a[1])/l;
      // `out` metres beyond the water's edge as the sea sees it.
      let d=Math.max(8,course.shore[i]-30);while(d<course.shore[i]+30&&distance(x-t*d,z+c*d)<0)d+=1;
      return [x-t*(d+out),z+c*(d+out),Math.atan2(t,c)];
    };
    if(w.swimmers)for(let k=0;k<w.swimmers;k++){const [x,z,yaw]=spot(w.from+(w.to-w.from)*random(),2.5+random()*random()*(w.out??22));bathers('swimmer',x,z,yaw+random()*6.28,1.4);}
    if(w.kayaks)for(let k=0;k<w.kayaks;k++){const [x,z,yaw]=spot(w.from+(w.to-w.from)*(k+random())/w.kayaks,14+random()*24),turn=yaw+(random()-.5)*2;if(bathers('kayak',x,z,turn,4))bathers('paddler',x,z,turn,3);}
    if(w.line){
      let last=null;
      for(let s=w.from;s<=w.to;s+=2){const q=spot(s,w.line);
        if(!last){last=q;continue;}
        const l=Math.hypot(q[0]-last[0],q[1]-last[1]);if(l<8)continue;
        bathers('line',(q[0]+last[0])/2,(q[1]+last[1])/2,Math.atan2(q[1]-last[1],q[0]-last[0]),5);last=q;}
    }
    for(const [kind,s,out,turn] of w.boats??[]){const [x,z,yaw]=spot(s,out);tie(kind,x,z,yaw+turn);}
  }
  // Offshore crossing. Wrap beyond the north and south ends of the route.
  place('ferry',2880,1200,-Math.PI/2);
  const beaches=seaside(scene,road,course);
  fleet.userData.beaches=beaches;
  const draw=fleet.onBeforeRender;
  fleet.onBeforeRender=function(renderer,scene,camera,geometry,material){
    mat.uniforms.viewportHeight.value=renderer.domElement.height;
    const eye=camera.position,light=scene.userData.lightCycle?.state?.preset;
    const full=bathing(light?.name??'day',light?.weather??'clear');
    for(let i=0;i<sites.length;i++){
      const p=sites[i], underway=p.kind==='ferry';
      if(underway){
        p.z=8000-(uniforms.seconds.value*8+9600)%22000;
        matrix.makeRotationY(Math.PI/2).setPosition(p.x,0,p.z);
        fleet.setMatrixAt(i,matrix);
      }
      const d=(eye.x-p.x)**2+(eye.z-p.z)**2;
      fleet.setVisibleAt(i,underway||(p.bather?full&&d<p.reach**2:d<(p.reach??950)**2));
      fleet.setGeometryIdAt(i,d<145*145?p.near:p.far);
    }
    beaches.update(camera.position);
    draw.call(this,renderer,scene,camera,geometry,material);
  };
  scene.add(fleet);
}
