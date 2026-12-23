// One multi-draw for every anchorage, including wet bands, lights and floats.
// Geometry is already in Three coordinates after GLTFLoader + unquantize.
import * as T from 'three';
import {outputOnly} from './high-output.js';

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
    paint=vec3((id+.5)/16.,world.y-sea,position.x);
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
  const fleet=new T.BatchedMesh(256,vertices,indices,mat);
  // The Aegean dome draws at 1000. Blend stays over the sky as well.
  fleet.renderOrder=1001;
  fleet.name='Saronic fleet';
  fleet.userData.ownShading=true;
  fleet.sortObjects=false;
  fleet.frustumCulled=false;
  models.traverse(o=>{if(o.isMesh)ids[o.name]=fleet.addGeometry(yacht(o.name,o.geometry));});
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
  // Offshore crossing. Wrap beyond the north and south ends of the route.
  place('ferry',2880,1200,-Math.PI/2);
  const draw=fleet.onBeforeRender;
  fleet.onBeforeRender=function(renderer,scene,camera,geometry,material){
    mat.uniforms.viewportHeight.value=renderer.domElement.height;
    const eye=camera.position;
    for(let i=0;i<sites.length;i++){
      const p=sites[i], underway=p.kind==='ferry';
      if(underway){
        p.z=8000-(uniforms.seconds.value*8+9600)%22000;
        matrix.makeRotationY(Math.PI/2).setPosition(p.x,0,p.z);
        fleet.setMatrixAt(i,matrix);
      }
      const d=(eye.x-p.x)**2+(eye.z-p.z)**2;
      fleet.setVisibleAt(i,underway||d<950*950);
      fleet.setGeometryIdAt(i,d<145*145?p.near:p.far);
    }
    draw.call(this,renderer,scene,camera,geometry,material);
  };
  scene.add(fleet);
}
