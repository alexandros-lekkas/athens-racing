import * as T from 'three';
import terrain from '../Content/Terrain.json' with {type:'json'};
import {FLORA,current} from './road-real.js';
import {ground9600} from './map-9600.js';
// Weather lane: the wet road, paint and kerbs (Tools/weather-look.js).
import {wetHeader,wetRoad,wetRoughness,wetStreaks,wetUniforms,wetSurface} from './weather-look.js';

// Ground and road surfaces for the procedural course.
//
// Everything here is decided at build time: two small tiling data textures,
// per-vertex site attributes, junction decals and shader chunks. Nothing runs
// per frame. Works in node as well as the browser (no DOM, no image files).
//
//   surfaceNoise   256² RGBA, four independent tileable fBm fields.
//   surfaceDetail  512² RGBA, a tileable Voronoi tile:
//                  r = distance to the nearest cell edge (cracks, joints),
//                  g = dome height inside the cell (pebbles, cushions),
//                  b = cell value (per-stone tone), a = fine fBm (grit, tufts).
//
// Texture fetches per fragment: terrain 8 (9 on gravel), procedural asphalt 4 on top of
// the 3 in play.js, paint 3, kerb 2, retaining wall 1.

let seed=0x5eed;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);

function lattice(period){
  const a=new Float32Array(period*period);
  for(let i=0;i<a.length;i++)a[i]=random();
  return a;
}
// Tileable value noise with quintic fade, summed over octaves.
function fbm(size,period,octaves,gain=.5){
  const out=new Float32Array(size*size);
  let amp=1,total=0;
  for(let o=0;o<octaves;o++,period*=2,amp*=gain){
    const g=lattice(period),step=period/size;
    for(let y=0;y<size;y++){
      const fy=y*step,iy=Math.floor(fy),ty=fy-iy,sy=ty*ty*ty*(ty*(ty*6-15)+10);
      const y0=iy%period*period,y1=(iy+1)%period*period;
      for(let x=0;x<size;x++){
        const fx=x*step,ix=Math.floor(fx),tx=fx-ix,sx=tx*tx*tx*(tx*(tx*6-15)+10);
        const x0=ix%period,x1=(ix+1)%period;
        const top=g[y0+x0]+(g[y0+x1]-g[y0+x0])*sx,bottom=g[y1+x0]+(g[y1+x1]-g[y1+x0])*sx;
        out[y*size+x]+=amp*(top+(bottom-top)*sy);
      }
    }
    total+=amp;
  }
  // Stretch to the full byte range so thresholds in the shaders are stable.
  let lo=Infinity,hi=-Infinity;
  for(const v of out){lo=Math.min(lo,v);hi=Math.max(hi,v);}
  for(let i=0;i<out.length;i++)out[i]=(out[i]-lo)/(hi-lo);
  return out;
}
function texture(size,channels){
  const data=new Uint8Array(size*size*4);
  for(let i=0;i<size*size;i++)for(let c=0;c<4;c++)
    data[i*4+c]=Math.max(0,Math.min(255,Math.round(channels[c][i]*255)));
  const t=new T.DataTexture(data,size,size,T.RGBAFormat);
  t.wrapS=t.wrapT=T.RepeatWrapping;
  t.magFilter=T.LinearFilter;
  t.minFilter=T.LinearMipmapLinearFilter;
  t.generateMipmaps=true;
  t.anisotropy=8;
  t.needsUpdate=true;
  return t;
}
function voronoi(size,cells){
  const px=new Float32Array(cells*cells),py=new Float32Array(cells*cells),value=new Float32Array(cells*cells);
  for(let i=0;i<cells*cells;i++){px[i]=.12+.76*random();py[i]=.12+.76*random();value[i]=random();}
  const edge=new Float32Array(size*size),dome=new Float32Array(size*size),tone=new Float32Array(size*size);
  const scale=cells/size,nx=new Float32Array(9),ny=new Float32Array(9);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const fx=(x+.5)*scale,fy=(y+.5)*scale,cx=Math.floor(fx),cy=Math.floor(fy);
    let d1=81,id=0,b=0;
    for(let j=-1,n=0;j<=1;j++)for(let i=-1;i<=1;i++,n++){
      const gx=cx+i,gy=cy+j,k=((gy+cells)%cells)*cells+(gx+cells)%cells;
      const qx=gx+px[k],qy=gy+py[k],d=(fx-qx)**2+(fy-qy)**2;
      nx[n]=qx;ny[n]=qy;
      if(d<d1){d1=d;id=k;b=n;}
    }
    // True distance to the nearest bisector, not F2-F1, so joints keep width.
    let e=9;
    const bx=nx[b],by=ny[b];
    for(let n=0;n<9;n++){
      if(n===b)continue;
      const dx=nx[n]-bx,dy=ny[n]-by,l=Math.sqrt(dx*dx+dy*dy);
      e=Math.min(e,-((fx-(bx+nx[n])/2)*dx+(fy-(by+ny[n])/2)*dy)/l);
    }
    const m=y*size+x;
    edge[m]=Math.min(1,Math.max(0,e)*2.2);
    dome[m]=Math.sqrt(Math.max(0,1-Math.sqrt(d1)/.62));
    tone[m]=value[id];
  }
  return [edge,dome,tone];
}
let maps;
export function surfaceMaps(){
  if(maps)return maps;
  seed=0x5eed;
  const noise=texture(256,[fbm(256,4,5),fbm(256,4,5),fbm(256,8,4,.55),fbm(256,4,5)]);
  noise.name='Surface noise';
  const [edge,dome,tone]=voronoi(512,16);
  const detail=texture(512,[edge,dome,tone,fbm(512,32,4,.6)]);
  detail.name='Surface detail';
  return maps={noise,detail};
}

// ---------------------------------------------------------------------------
// Course frame lookups shared by the terrain and the road.

export function stationLocator(course){
  const {points}=course;
  const cell=32,grid=new Map(),key=(x,z)=>(x+4096)*8192+(z+4096);
  const frames=points.map(([x,z,y,lanes,div,shoulder=0],i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
    const k=key(Math.floor(x/cell),Math.floor(z/cell));
    if(!grid.has(k))grid.set(k,[]);
    grid.get(k).push(i);
    // shoulder: the hard shoulder's width, the outer part of w (Tools/road-real.js)
    return {x,z,y,tx:dx/l,tz:dz/l,rx:-dz/l,rz:dx/l,w:Math.max(3.5,lanes*3.25+div),div,lanes,shoulder};
  });
  // Nearest point on the route polyline within `reach` cells, else null.
  function locate(x,z,reach=2){
    const cx=Math.floor(x/cell),cz=Math.floor(z/cell);
    let best=null,bd=Infinity;
    for(let i=-reach;i<=reach;i++)for(let j=-reach;j<=reach;j++){
      const list=grid.get(key(cx+i,cz+j));
      if(list)for(const n of list){
        const f=frames[n],d=(x-f.x)**2+(z-f.z)**2;
        if(d<bd){bd=d;best=n;}
      }
    }
    if(best===null)return null;
    let s=best*2,u=0,dist=Math.sqrt(bd),ix=best;
    for(const n of [best-1,best]){
      if(n<0||n+1>=frames.length)continue;
      const a=frames[n],b=frames[n+1],ex=b.x-a.x,ez=b.z-a.z,l2=ex*ex+ez*ez;
      const t=Math.max(0,Math.min(1,((x-a.x)*ex+(z-a.z)*ez)/l2));
      const px=a.x+ex*t,pz=a.z+ez*t,d=Math.hypot(x-px,z-pz);
      if(d<=dist+1e-6){dist=d;s=(n+t)*2;ix=t<.5?n:n+1;}
    }
    const f=frames[ix];
    u=(x-f.x)*f.rx+(z-f.z)*f.rz;
    // Interpolate the road height along the station.
    const i0=Math.min(frames.length-2,Math.floor(s/2)),t=s/2-i0;
    const y=frames[i0].y+(frames[i0+1].y-frames[i0].y)*t;
    return {s,u,i:ix,f,y,gap:Math.abs(u)-f.w};
  }
  // Frame at a fractional station, linear between samples like the ribbon.
  function at(s){
    const i=Math.max(0,Math.min(frames.length-2,Math.floor(s/2))),t=s/2-i,a=frames[i],b=frames[i+1];
    const r={};
    for(const k of ['x','z','y','rx','rz','w','div'])r[k]=a[k]+(b[k]-a[k])*t;
    return r;
  }
  return {frames,locate,at};
}

// Side-road mouths, recovered from the street surfaces baked into the
// terrain (code 10, from OSM sideRoads). [{side, s0, s1, s, width}]
let mouths;
export function junctions(course){
  if(mouths)return mouths;
  const {vertices:v}=terrain,{locate}=stationLocator(course);
  const hits=[];
  for(let j=0;j<v.length;j+=5){
    if(v[j+3]!==10)continue;
    const p=locate(v[j]/100,v[j+2]/100,1);
    if(p&&p.gap<1.3)hits.push([Math.sign(p.u),p.s]);
  }
  hits.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  mouths=[];
  let run=null;
  for(const [side,s] of hits){
    if(run&&run.side===side&&s-run.s1<7){run.s1=s;continue;}
    if(run)mouths.push(run);
    run={side,s0:s,s1:s};
  }
  if(run)mouths.push(run);
  const slice=course.slice||[840,1340];
  mouths=mouths.filter(m=>m.s1-m.s0>=3&&(m.s1<slice[0]-10||m.s0>slice[1]+10))
    .map(m=>({...m,s:(m.s0+m.s1)/2,width:m.s1-m.s0}));
  return mouths;
}
export function mouthAt(course,side,s0,s1){
  return junctions(course).some(m=>m.side===side&&s1>m.s0-.5&&s0<m.s1+.5);
}

// Built-up stretches, matching the raised kerbs in course-road.js and
// the Varkiza town range in full-course.py.
export const urbanAt=s=>s<1208||s>=3964&&s<5545;

// ---------------------------------------------------------------------------
// Shared GLSL.

const header=`
uniform sampler2D surfaceNoise, surfaceDetail;
float sHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
// Coverage of a line of width w at signed distance d, filtered by the
// pixel footprint so thin cracks fade instead of shimmering.
float sCoverage(float d,float w,float width){
  float fw=max(width,1e-4);
  return clamp((w*.5-abs(d))/fw+.5,0.,1.)*min(1.,w/fw);
}
float sLine(float d,float w){return sCoverage(d,w,fwidth(d));}
// Height-gradient bump from screen derivatives: no extra texture fetches.
// Fade for a bump component of wavelength L metres, given the pixel
// footprint in metres: full below L/16 per pixel, gone above L/6.
float sFade(float pix,float L){return 1.-smoothstep(L*.06,L*.16,pix);}
// A phrygana cushion or a loose stone in one sample of the Voronoi tile,
// at most one per 70 cm cell. fuzz roughens the outline. shrink scales the
// cushions (smaller near the road). Edges are filtered by the pixel
// footprint, and nothing is clipped by a cell edge, so outlines never
// stair-step. Returns (cushion cover, stone cover, radial position 0..1
// from the centre, radius in cells).
vec4 sTuft(vec4 c,float cellWidth,float fuzz,float shrubD,float stoneD,float shrink){
  float d=.62*(1.-c.g*c.g)+fuzz;
  float size=fract(c.b*13.7);
  float shrubOn=smoothstep(-.015,.015,shrubD-c.b);
  float stoneOn=smoothstep(-.015,.015,c.b-1.+stoneD);
  float rad=mix(mix(.15,.45,size*size)*shrink,mix(.05,.13,size),stoneOn);
  // fuzz includes a pixel fade. Filter the raw cell distance only.
  float w=.75*cellWidth+mix(.05,.012,stoneOn);
  float inside=(1.-smoothstep(rad-w,rad+w,d))*smoothstep(.0,.22,c.r);
  return vec4(inside*shrubOn,inside*stoneOn,clamp(d/rad,0.,1.),rad);
}
// GLSL ES leaves higher-order derivatives undefined. Differentiate the
// unfiltered profile once, then apply pixel fades and coverage as weights.
// In particular, never feed sLine, sFade(pix,...) or sTuft into sGrad.
vec2 sGrad(float h){return vec2(dFdx(h),dFdy(h));}
float sGroove(float d,float w){return 1.-smoothstep(.25*w,.75*w,abs(d));}
vec3 sBump(vec3 n,vec2 dh,vec3 p){
  vec3 dpx=dFdx(p),dpy=dFdy(p);
  // Derivatives must run across the whole quad, even where all bump
  // layers faded out. The incoming Three normal is already unit length.
  if(all(equal(dh,vec2(0.))))return n;
  vec3 r1=cross(dpy,n),r2=cross(n,dpx);
  float det=dot(dpx,r1);
  vec3 g=sign(det)*(dh.x*r1+dh.y*r2);
  // Degenerate derivatives (an edge-on surface close to the probe camera) would give
  // normalize(0) = NaN, and one NaN texel in the environment probe blackens the world.
  vec3 r=abs(det)*n-g;
  float norm2=dot(r,r);
  return norm2>1e-12&&norm2<1e36?r*inversesqrt(norm2):n;
}
`;

const registry=[];
function register(material,tag,install){
  const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    if(previous)previous.call(this,shader,renderer);
    const {noise,detail}=surfaceMaps();
    shader.uniforms.surfaceNoise={value:noise};
    shader.uniforms.surfaceDetail={value:detail};
    install(shader);
    material.userData.surfaceCompiled=true;
  };
  material.customProgramCacheKey=()=>key+'|surface-'+tag;
  material.userData.surface=tag;
  registry.push(material);
}

// ---------------------------------------------------------------------------
// Terrain: limestone, soil, scree, dry grass, scrub, sand, shore, verge.
// 8 texture fetches, 9 on gravel: 3 noise (1.5 km, 230 m, 34 m), 2 detail planar (top,
// fine), 1 grit, 2 detail side projections for steep faces, 1 offset detail
// sample toward the sun for the cushion contact shadow. No loops.

const terrainVertex=`
  vGround=(modelMatrix*vec4(transformed,1.)).xyz;
  vUp=mat3(modelMatrix)*objectNormal;
  vSite=site;vSurf=surf;vTrack=track;
`;
const terrainFragment=`
  vec3 P=vGround;
  vec3 Nw=finiteUnit(vUp);
  float slope=1.-Nw.y;
  vec2 q=P.xz;
  float gap=vSite.x,rise=vSite.y,shoreW=max(vSite.z,0.),greenW=min(vSite.w,1.);
  // Rock shelf between road and sea (terrainSite ROCK_SHELF): negative shore weight.
  float shelf=max(-vSite.z,0.)*smoothstep(2.,6.,gap);
  // The valley meadow at 9930-10440 (docs/street/8250-10988.md: "a flat
  // green valley floor of meadow, reeds and big eucalyptus trees ... In
  // April it is spring-green, not dry").
  float meadow=smoothstep(1.15,1.85,vSite.w);
  // Dense dark maquis (green 1.1, Tools/course-surface.js mapCover).
  float maquis=smoothstep(1.,1.1,vSite.w)*(1.-meadow);
  float street=vSurf.x,lot=vSurf.y,walk=vSurf.z;
  vec4 big=texture2D(surfaceNoise,q*.00067+vec2(.31,.67));
  vec4 mac=texture2D(surfaceNoise,mat2(.8,-.6,.6,.8)*q*.0043);
  vec4 mid=texture2D(surfaceNoise,mat2(.6,.8,-.8,.6)*q*.029);
  vec2 qc=q*.09;
  vec4 top=texture2D(surfaceDetail,qc);
  vec4 fine=texture2D(surfaceDetail,mat2(.8,.6,-.6,.8)*q*1.07);
  vec3 bw=pow(abs(Nw),vec3(5.));bw/=bw.x+bw.y+bw.z+1e-5;
  vec4 sx=texture2D(surfaceDetail,vec2(P.z,P.y*1.5)*.055+vec2(.5,.13));
  vec4 sz=texture2D(surfaceDetail,vec2(P.x,P.y*1.5)*.055+vec2(.25,.71));
  vec4 tri=sx*bw.x+sz*bw.z+top*bw.y;

  // Bedded limestone. Gently dipping beds of varying thickness, open
  // bedding planes, joints from the side-projected cell edges, iron stains.
  float cut=smoothstep(1.2,3.5,rise)*(1.-smoothstep(16.,30.,gap));
  float level=P.y+dot(q,vec2(.019,-.031))+.25*(mid.r-.5)+2.*(mac.g-.5);
  float bc=level/mix(.6,1.6,mac.b);
  float bedId=floor(bc),bf=fract(bc);
  // Beds show on near-vertical faces only: on a gentle cut they intersect
  // the surface at a shallow angle and draw wide zebra contours (8950 m).
  float steep=smoothstep(.4,.65,slope);
  float view=length(vViewPosition);
  vec3 fp=fwidth(P);
  float pix=max(max(fp.x,fp.y),fp.z);
  // Bed seams, per-bed tone and joints fade to their mean once a bed or a
  // joint cell spans too few pixels (survey 2: moire on the 8950 bank).
  float bedPix=fwidth(bc);
  float bedFade=1.-smoothstep(.12,.4,bedPix);
  float seam=sLine(min(bf,1.-bf),.06)*steep*bedFade;
  float bedTone=mix(.5,fract(sin(bedId*12.9898+floor(mac.r*4.)*4.1)*43758.5),bedFade);
  float jointFade=1.-smoothstep(.15,.45,fwidth(tri.r));
  float joint=mix(.06,sLine(tri.r,.09),jointFade)*smoothstep(.35,.6,tri.a);
  // Cream to buff limestone like the hand-modelled slice, orange-brown
  // iron staining and grey weathering crusts.
  vec3 rockC=mix(vec3(.44,.39,.31),vec3(.27,.25,.22),bedTone*.3*steep+.45*mid.g);
  rockC=mix(rockC,vec3(.40,.24,.12),smoothstep(.55,.85,mid.b+.35*(tri.a-.5))*.6);
  rockC=mix(rockC,vec3(.19,.18,.16),smoothstep(.6,.85,mid.a+.25*(tri.a-.5))*.4);
  rockC*=(1.-.3*seam)*(1.-.45*joint)*(.9+.2*fine.a)*(.9+.2*tri.b);
  // Smooth inputs only: the bump comes from screen derivatives, which are
  // evaluated per 2x2 pixel block and turn sharp masks into stair steps.
  vec2 bedGrad=sGrad(sin(6.2832*bc)),jointGrad=sGrad(sGroove(tri.r,.09));
  vec2 rockGrad=sGrad(tri.g);

  // Most of the DEM is gentler than 18 degrees: bare rock from about 30,
  // plus karst pavements (clints and grikes) on the higher ground.
  float rockW=smoothstep(.12,.26,slope+.10*(mid.g-.5)+.08*cut);
  float karst=smoothstep(.70,.76,mac.b*.6+mid.b*.5)*smoothstep(15.,35.,P.y)*smoothstep(5.,12.,gap);
  rockW=max(rockW,.9*karst);
  // Bare limestone pavement on the shore shelf, broken by soil and scrub pockets.
  rockW=max(rockW,shelf*(.5+.45*smoothstep(.35,.6,mid.b+.4*(mac.g-.5))));
  float screeW=smoothstep(.055,.13,slope+.08*(mid.r-.5))*(1.-rockW);

  // Gentle ground: golden grass or ochre and terra-rossa soil, dotted with
  // grey-green phrygana cushions and pale limestone heads, one per 70 cm
  // cell, their density following broad noise. Footpaths follow one noise
  // contour.
  float soilW=smoothstep(.47,.63,mac.r*.6+mid.b*.45+.2*big.r-.22*greenW);
  // Low cushions are sparse and small beside the road; the large shrubs
  // there are real geometry from the vegetation lane. Stones are pebbles
  // and cobbles only: boulders are geometry too.
  // Clumped by noise so they never line up as an even row of ovals.
  float nearRoad=smoothstep(3.,18.,gap+6.*(mid.g-.5));
  float shrubD=clamp(.32+.6*(mac.g-.45)+.35*(mid.a-.5)+.25*greenW+.3*maquis-.3*screeW,0.,.72+.16*maquis)*mix(.1,1.,nearRoad);
  float shrink=mix(.6,1.,nearRoad);
  float stoneD=clamp(.05+.3*(mac.b-.5)+.15*(mid.b-.5)+.3*screeW,0.,.25);
  // Ragged litter and dead stems rather than discs: a clean outline read as
  // dark ovals repeating over every flat (Eyes round 4).
  float fuzz=.62*(top.a-.5)+.34*(mid.a-.5)+.3*(fine.a-.5)*sFade(pix,.1);
  // Contact shadow on the down-sun side only: the cell sampled one
  // cushion-height shadow length toward the sun (the 8th fetch). Applied
  // to direct light below, so it vanishes inside cast shadows.
  vec3 sunW=vec3(0.,1.,0.);
  #if NUM_DIR_LIGHTS > 0
  sunW=(vec4(directionalLights[0].direction,0.)*viewMatrix).xyz;
  sunW/=max(length(sunW),1e-4);
  #endif
  vec2 sunH=sunW.xz/max(length(sunW.xz),1e-3);
  float reach=min(.13*length(sunW.xz)/max(sunW.y,.05),.32);
  vec4 sunCell=texture2D(surfaceDetail,qc+sunH*reach*.09);
  // Sample and differentiate both cells before branching. Once the mean
  // takes over, neither the crown nor its projected shadow contributes.
  float topWidth=fwidth(.62*(1.-top.g*top.g));
  float sunWidth=fwidth(.62*(1.-sunCell.g*sunCell.g));
  float farT=smoothstep(.008,.028,max(fwidth(qc.x),fwidth(qc.y)));
  vec4 tuft=vec4(0.,0.,0.,.1); // positive radius keeps sFade edges ordered
  float tuftShadow=0.;
  if(farT<1.){
    tuft=sTuft(top,topWidth,fuzz,shrubD,stoneD,shrink);
    vec4 caster=sTuft(sunCell,sunWidth,fuzz,shrubD,stoneD,shrink);
    // Fade the shadow where the dome would hide it from the viewer.
    vec2 toEye=cameraPosition.xz-P.xz;toEye/=max(length(toEye),1e-4);
    float shadowSeen=1.-smoothstep(-.1,.75,dot(toEye,sunH));
    tuftShadow=min(1.,caster.x+.7*caster.y)*(1.-tuft.x-tuft.y)*(1.-farT)*(1.-rockW)*shadowSeen*.35;
  }
  float scrubW=mix(tuft.x,shrubD*(.23+.45*maquis)*shrink*shrink,farT)*(1.-rockW)*mix(.18,1.,farT);
  float stoneW=mix(tuft.y,stoneD*.03,farT)*(1.-rockW);
  float dome=1.-tuft.z*tuft.z;
  // Dry Attica ground is ochre, tan and pale grey; any green is in the
  // cushions, and greyed. Yellow albedos turn olive under the blue dusk
  // fill, so the grass leans red-brown.
  vec3 grassC=mix(vec3(.40,.31,.18),vec3(.56,.45,.30),fine.a)*mix(.82,1.05,mid.g);
  grassC=mix(grassC,vec3(.33,.26,.17),smoothstep(.55,.9,big.g)*.45);
  // Stony grey-beige ground between the grass, typical of the limestone hills.
  grassC=mix(grassC,vec3(.40,.36,.30)*(.85+.3*fine.a),smoothstep(.35,.7,mac.b*.7+mid.r*.5-.1));
  vec3 soilC=mix(vec3(.40,.28,.16),vec3(.33,.20,.11),big.g)*(.85+.3*fine.a);
  // Grey-green cushions, browner in places, paler at the crown, twiggy.
  // No rim darkening in the albedo (it reads as a pit): the relief and
  // the contact shadow make the dome.
  // Leaf clusters speckle the crown light and dark; the mean matches the
  // far colour.
  vec3 scrubC=mix(vec3(.15,.16,.115),vec3(.20,.18,.125),mid.r)*(.86+.28*top.a);
  float leaf=smoothstep(.3,.7,fine.a+.25*(fine.g-.5));
  scrubC*=mix(1.,(.9+.2*dome)*(.6+.8*leaf),(1.-farT)*sFade(pix,.12));
  vec3 stoneC=mix(vec3(.50,.47,.41),vec3(.36,.34,.30),fine.b)*mix(1.,.8+.25*dome,1.-farT);
  vec3 screeC=mix(vec3(.47,.41,.31),vec3(.29,.24,.17),fine.b)*(.6+.5*fine.g);
  float path=sLine(mac.a-.5,.012)*smoothstep(.5,.62,big.g)*(1.-rockW)*(1.-screeW)*(1.-scrubW);

  // Beaches, shingle and the damp band above the waterline.
  float lowland=1.-smoothstep(1.2,3.2,P.y);
  float sandW=max(vSurf.w,shoreW*lowland*(1.-rockW)*smoothstep(.4,.6,mac.r));
  vec3 sandC=mix(vec3(.62,.52,.36),vec3(.50,.42,.30),fine.a*.6+mid.r*.4);
  float shingle=shoreW*(1.-sandW)*(1.-rockW);
  vec3 shingleC=mix(vec3(.42,.39,.34),vec3(.24,.22,.20),fine.b)*(.65+.45*fine.g);
  float damp=(1.-smoothstep(.25,1.1+.6*mid.r,P.y))*(1.-street);

  // Verge: crushed-stone shoulder against the kerb, a dusty margin, dry
  // weeds at the kerb and wall foot.
  float paved=max(street,max(lot,walk));
  // Paving, streets and car parks carry no cushions or stones, so no
  // contact shadows either (survey 7: specks on the 4300 promenade).
  // The shore material covers colour, but its buried tufts used to
  // emboss the sand and cast shadows through it.
  float looseGround=1.-clamp(max(sandW,shoreW),0.,1.);
  tuftShadow*=(1.-paved)*looseGround;
  float roadside=(1.-smoothstep(25.,40.,gap))*(1.-paved);
  // The gravel is solid against the kerb, then breaks into single pebbles
  // thinning out over a ragged edge into dust and ground.
  float ragged=.6*(mid.r-.5)+.4*(top.a-.5)+.2*(fine.a-.5);
  float shoulderEnd=1.05+.5*(mac.g-.5)+ragged;
  float gravelMean=1.-smoothstep(shoulderEnd-.35,shoulderEnd+.9,gap);
  float pebbleV=.6*fine.g+.4*fine.a;
  float pebbleT=1.-gravelMean;
  float pebbles=clamp((pebbleV-pebbleT)/max(fwidth(pebbleV),.02)+.5,0.,1.);
  float shoulder=mix(gravelMean,pebbles*smoothstep(.0,.08,gravelMean),sFade(pix,.25))*roadside;
  // Crushed stone of 2 to 3 cm, half sunk in dust: at the 6 cm of the fine
  // sample it read as cobbles laid beside the kerb.
  // Fetched only where gravel can show, so the open ground pays nothing.
  const mat2 gm=mat2(.6,.8,-.8,.6)*2.7;
  vec2 gx=gm*dFdx(q),gy=gm*dFdy(q);
  vec4 grit=fine;
  if(gap<3.5||lot>0.)grit=textureGrad(surfaceDetail,gm*q,gx,gy);
  vec3 gravelC=mix(vec3(.43,.38,.31),vec3(.30,.27,.22),grit.b)*(.76+.34*grit.g);
  gravelC=mix(gravelC,vec3(.44,.375,.285)*(.88+.2*fine.a),.25+.5*smoothstep(.35,.65,mid.b+.25*(top.a-.5)));
  float dust=(1.-smoothstep(.8,3.+2.5*mid.g,gap+1.5*ragged))*roadside;
  // Dry straw-coloured weed clumps at the kerb foot, in patches.
  float weedPatch=smoothstep(.5,.7,mid.a+.5*(top.a-.5))*(1.-smoothstep(.55,.75+.35*mid.b,gap));
  float weedV=fine.a+.5*(weedPatch-.5);
  float weed=clamp((weedV-.62)/max(fwidth(weedV),.02)+.5,0.,1.);
  weed=mix(weed,.4*weedPatch,1.-sFade(pix,.2))*weedPatch*roadside;
  vec3 weedC=mix(vec3(.55,.45,.29),vec3(.38,.33,.23),mid.a)*(.8+.3*fine.g);

  // Side streets, car parks and the paved promenade.
  vec3 streetC=vec3(.085,.084,.08)*(.8+.45*fine.a+.25*mid.r);
  streetC=mix(streetC,vec3(.25,.22,.17),smoothstep(.6,.8,mid.g)*.5);
  vec3 lotC=mix(vec3(.15,.145,.13)*(.8+.4*fine.a),gravelC,smoothstep(.45,.6,mac.r));
  vec2 slab=vTrack/vec2(.8,.6);
  vec2 sc=fract(slab)-.5;
  float slabJoint=max(sLine(.5-abs(sc.x),.035),sLine(.5-abs(sc.y),.045));
  vec3 walkC=mix(vec3(.50,.47,.41),vec3(.39,.36,.31),sHash(floor(slab))*.6+.4*mid.g)*(.9+.2*fine.a)*(1.-.45*slabJoint);

  vec3 ground=mix(grassC,soilC,soilW);
  ground=mix(ground,vec3(.46,.37,.25)*(.9+.2*fine.a),path);
  ground=mix(ground,scrubC,scrubW);
  ground=mix(ground,stoneC,stoneW);
  ground=mix(ground,screeC,screeW);
  {
    // Spring grass in clumps, darker rushes and reeds where it lies wet,
    // a few straw-dry patches; no bare soil showing through.
    vec3 meadowC=mix(vec3(.105,.15,.05),vec3(.19,.25,.085),fine.a*.55+mid.g*.45);
    meadowC=mix(meadowC,vec3(.075,.105,.045),smoothstep(.55,.8,mac.g+.3*(mid.a-.5))*.6);
    meadowC=mix(meadowC,vec3(.30,.27,.15),smoothstep(.68,.85,big.b+.3*(mid.r-.5))*.45);
    meadowC*=.85+.3*top.a;
    ground=mix(ground,meadowC,meadow*(1.-.7*stoneW)*(1.-.4*scrubW));
  }
  ground=mix(ground,rockC,rockW);
  ground=mix(ground,shingleC,shingle);
  ground=mix(ground,sandC,sandW);
  ground=mix(ground,ground*.55+vec3(.21,.18,.135),dust*.55*(1.-.5*rockW));
  // Between the gravel and the open slope: dry grass and low weeds in
  // patches, straw to olive, with trodden earth showing through.
  float fringe=smoothstep(.7,1.7,gap+ragged)*(1.-smoothstep(5.,14.,gap+7.*(mid.g-.5)))*roadside*(1.-rockW)*(1.-meadow)*(1.-shoreW);
  float sward=smoothstep(.40,.60,.55*mid.a+.25*top.a+.2*fine.a);
  ground=mix(ground,mix(vec3(.37,.30,.17),vec3(.165,.17,.085),smoothstep(.4,.65,mid.r+.3*(fine.b-.5)))*(.6+.65*fine.a),fringe*sward*.8);
  ground=mix(ground,gravelC,shoulder);
  ground=mix(ground,weedC,weed*(1.-rockW));
  ground=mix(ground,streetC,street);
  ground=mix(ground,lotC,lot);
  ground=mix(ground,walkC,walk);

  // Rockfall netting on the higher cuttings: wire-rope diamonds over a
  // fine mesh that reads as a grey veil.
  float net=cut*rockW*step(3.,rise)*smoothstep(.56,.62,big.r+.3*(mac.g-.5));
  vec2 face=bw.x>bw.z?vec2(P.z,P.y):vec2(P.x,P.y);
  vec2 cg=(fract(vec2(face.x+face.y,face.x-face.y)/3.2+.5)-.5)*3.2;
  float cable=max(sLine(cg.x,.025),sLine(cg.y,.025));
  ground=mix(ground,ground*.78+vec3(.035),net*.55);
  ground=mix(ground,vec3(.2,.21,.22),net*cable);

  ground*=(1.-.36*damp)*(.9+.2*big.a);
  diffuseColor.rgb=ground;

  // Coarse relief (cushions, stones, rock beds) holds to the middle
  // distance; grit and gravel only near the camera.
  // Cushions dome up about 0.6 of their radius, stones a little less.
  // The radial height scales with (1 - (d/radius)^2)^2. Apply
  // its slope here since fuzz and the outline already use derivatives.
  vec2 cellGrad=sGrad(.62*(1.-top.g*top.g)+.14*top.a);
  vec2 topGrad=sGrad(top.a),fineGrad=sGrad(fine.a),gritGrad=sGrad(fine.g);
  vec2 groundH=vec2(0.);
  // 1.6 m rock joints are the longest wavelength in this group.
  // Later relief (including 2.5 m maquis) has its own fades.
  float jointBump=sFade(pix,1.6);
  if(jointBump>0.){
    vec2 rockH=.06*bedGrad*steep*bedFade*sFade(pix,1.2);
    rockH+=(.055*rockGrad-.06*jointGrad*jointFade*smoothstep(.35,.6,tri.a))*jointBump;
    vec2 distGrad=cellGrad+.08*fineGrad*sFade(pix,.1);
    vec2 cellM=-4.*.694*tuft.z*dome*(1.-farT)*distGrad;
    groundH=.05*topGrad*sFade(pix,.35)*(1.-tuft.x);
    groundH+=(.10*tuft.x+.45*tuft.y)*cellM*sFade(pix,1.4*tuft.w)+.02*tuft.x*fineGrad*sFade(pix,.08);
    groundH=mix(groundH*looseGround,rockH,rockW);
    groundH+=sFade(pix,.06)*(.012*fineGrad+.012*gritGrad*max(max(shoulder,shingle),screeW));
    groundH*=1.-paved;
  }
  float groundRough=mix(1.,.92,rockW)-.15*damp;

  // ==== Relief detail: BEGIN (hills lane, Tools/course-relief.js) =========
  // Inputs only: reliefMap (r flow wetness, g convexity, b scree and rock
  // skirts, a maquis cover; 8.75 m cells) and reliefBox (x0, z0, 1/width,
  // 1/depth); off until courseRelief() hands them over. Darker, greener
  // gullies; paler, barer ridges (round 3: no terracettes or rills; the
  // cut-bank skin's attribute marks its gullies and ribs); scree fans under outcrops; maquis mottling; soil rather than
  // bedded rock on the fill banks under the road; rock seams and joints
  // fade to their mean with distance (the 8950 m bank). 1 texture fetch.
  {
    float on=step(1e-9,reliefBox.z);
    vec4 rel=texture2D(reliefMap,(q-reliefBox.xy)*reliefBox.zw);
    float wetR=rel.r,convR=rel.g*2.-1.,skirt=rel.b,coverR=rel.a;
    float nat=on*(1.-paved)*(1.-sandW)*(1.-shingle)*(1.-shoulder)*(1.-.85*dust)*(1.-weed);
    vec3 g=diffuseColor.rgb;
    // Rock detail filtered by distance: seams and joints average out.
    vec3 rockMean=mix(vec3(.44,.39,.31),vec3(.27,.25,.22),.12+.45*mid.g)*.93;
    float rockFar=smoothstep(.025,.09,pix)*rockW*on;
    g=mix(g,rockMean*(.92+.16*big.a)*(1.-.36*damp),rockFar*.85);
    groundH*=1.-rockFar;
    // Fill banks just below the road: soil, scree and scrub, not beds.
    float fillW=(1.-smoothstep(-2.2,-.6,rise))*(1.-smoothstep(10.,24.,gap+8.*(mid.r-.5)))*rockW*nat;
    vec3 fillC=mix(screeC,soilC,smoothstep(.4,.6,mid.b))*(.9+.2*fine.a);
    fillC=mix(fillC,scrubC,smoothstep(.62,.8,top.a+.3*(mid.g-.5))*.7);
    g=mix(g,fillC,fillW);
    groundH=mix(groundH,.03*sGrad(fine.g)*sFade(pix,.2),fillW);
    // Gullies: where flow gathers, darker, greener, scrubbier.
    float gully=smoothstep(.2,.7,wetR+.15*(mid.a-.5))*nat;
    float ravine=smoothstep(.5,.85,wetR+.2*(mid.r-.5))*nat;
    g=mix(g,g*vec3(.80,.86,.74),gully*.55);
    g=mix(g,scrubC*(.75+.3*mid.g),ravine*.5*(1.-.6*rockW));
    // (Round 3: the shader's fall-line rills are gone: their lines, spaced
    // from the interpolated facet normals, aliased into contour ripples at
    // grazing angles (1600, 7000). The cut-bank skin carries real gullies.)
    // Ridges and convex shoulders: paler, stonier, barer.
    float ridgeW=smoothstep(.12,.6,convR+.15*(mac.g-.5))*nat;
    g=mix(g,g*1.04+vec3(.012,.011,.009),ridgeW*.5);
    g=mix(g,mix(stoneC,rockC,.5)*(.95+.1*fine.a),ridgeW*smoothstep(.55,.72,mid.b+.2*convR)*.55*(1.-scrubW));
    // (Round 3: the goat-track terracettes are gone. Contour strips 0.62 m
    // apart drawn across the TIN's flat facets read as ruled ripples at 1600
    // and as a herringbone on the 8950 fill slope.)
    // Scree fans and rock skirts under the outcrops.
    float sk=smoothstep(.12,.55,skirt+.35*(top.a-.5)+.15*(mid.r-.5))*nat*(1.-.5*rockW);
    vec3 skC=mix(screeC,stoneC,.4*fine.b)*(.82+.36*fine.g);
    g=mix(g,skC,sk*.8);
    groundH=mix(groundH,.05*sGrad(fine.g)*sFade(pix,.25)+.03*sGrad(top.g)*sFade(pix,1.),sk*.8);
    // Maquis mottling, fading in with distance where real shrubs thin out.
    float mott=smoothstep(.3,.6,coverR*.9+.35*(mid.a-.5)+.25*(mac.g-.5)+.15*(fine.a-.5));
    float far=smoothstep(30.,140.,view);
    // broad cast of the cover from afar: grey-green where maquis is dense
    g=mix(g,g*vec3(.62,.68,.58)+vec3(.012,.018,.01),coverR*smoothstep(40.,300.,view)*.5*nat*(1.-.6*rockW));
    g=mix(g,scrubC*(.85+.35*mid.g)*vec3(.95,1.02,.95),mott*far*.25*nat*(1.-.7*rockW));
    // Open flats (the plain at 9850): no longer one washed-out sheet, but
    // dry grass, stubble and bare patches of different tone.
    float flatW=(1.-smoothstep(.015,.05,slope))*nat*(1.-rockW)*(1.-scrubW);
    vec3 flatC=g*mix(vec3(.80,.78,.70),vec3(1.02,.96,.86),smoothstep(.35,.65,mid.b+.4*(mac.a-.5)));
    g=mix(g,flatC,flatW*.8);
    g=mix(g,scrubC*(.9+.3*mid.g),flatW*smoothstep(.5,.75,coverR+.4*(mid.a-.5))*.45*smoothstep(12.,60.,view));
    // -- Round 2 (hills): broken grey ledges along the beds, weathered grey
    // on the steep rock, and close-range ground texture within ~150 m.
    // Two extra fetches of the Voronoi tile (1 m maquis cells, 0.19 m stones).
    float nearT=(1.-smoothstep(110.,190.,view))*nat;
    // Round 3: embankments below the road are made ground, not bedrock: no
    // bedding seams or ledges on them (they cross a fill slope's facets at
    // an angle and drew chevrons at 8950).
    float madeFill=(1.-smoothstep(-2.,-.4,rise))*(1.-smoothstep(30.,60.,gap));
    // Steep rock (cut banks, crags) as weathered grey limestone in joint
    // blocks of about 1 m, each its own tone (the cell values survive the
    // distance; thin lines fade to a mean darkening, so no moire), with dark
    // crevices, lichen, buff fresh breaks and scrub in the cracks. Replaces
    // the cream mean the far rock used to fall back to.
    vec3 greyRock=mix(vec3(.33,.325,.305),vec3(.23,.225,.215),clamp(.6*mid.g+.4*fine.b,0.,1.));
    greyRock=mix(greyRock,vec3(.15,.15,.14),smoothstep(.58,.78,mid.a+.25*(fine.a-.5))*.45);
    {
      vec3 rk=mix(vec3(.30,.29,.275),vec3(.18,.175,.165),clamp(.5*mid.g+.3*mac.r+.35*(tri.a-.5),0.,1.));
      rk*=.85+.3*bedTone;
      // discontinuous bedding seams, faded with distance
      float sm=sLine(min(bf,1.-bf),.07)*bedFade*steep*smoothstep(.4,.6,mid.r+.4*(fine.a-.5))*(1.-madeFill);
      rk*=1.-.5*sm;
      rk=mix(rk,vec3(.48,.41,.31),smoothstep(.64,.8,mid.b+.3*(tri.a-.5))*.6);
      rk=mix(rk,vec3(.40,.27,.16),smoothstep(.62,.8,mac.b+.3*(mid.r-.5))*.3);
      rk=mix(rk,vec3(.13,.13,.12),smoothstep(.58,.8,mid.a+.3*(tri.a-.5))*.55);
      // scrub rooted in the seams
      float crackVeg=max(sm,.3*(1.-bedFade))*smoothstep(.55,.7,mid.r+.3*(tri.a-.5));
      rk=mix(rk,scrubC*(.8+.4*fine.a),crackVeg*.8);
      rk*=mix(1.,.85+.3*fine.a,sFade(pix,.25));
      g=mix(g,rk,rockW*on*(1.-fillW));
    }
    // Resistant beds: every ~23 m of bedding level a 2 to 3.4 m bed outcrops
    // where noise lets it run, broken into ledges with long gaps between.
    // Tools/course-relief.js evaluates the same bands to seat its rocks.
    float lev=P.y+dot(q,vec2(.019,-.031))+14.*(mac.g-.5);
    float bedT=fract(lev/23.)*23.;
    float runL=smoothstep(.5,.6,mac.b+.45*(mid.r-.5));
    float ledgeOn=runL*smoothstep(.03,.07,slope)*nat*(1.-.7*rockW)*smoothstep(5.,12.,gap)*(1.-madeFill);
    float bedW=2.6+1.6*(mid.a-.5);
    float rag=.7*(top.a-.5)+.6*(mid.g-.5)+.35*(fine.a-.5)*sFade(pix,.3);
    float inBed=smoothstep(-.12,.12,bedT+rag)*(1.-smoothstep(bedW-.15,bedW+.15,bedT+rag));
    float scarp=inBed*(1.-smoothstep(.35,.9,bedT+.5*rag));
    float under=(1.-smoothstep(.2,1.6+.8*mid.b,23.-bedT-.4*rag));
    // soil pockets and scrub break the bed's top
    float pocket=smoothstep(.58,.66,top.a+.4*(mid.b-.5))*(1.-scarp);
    float ledge=inBed*(1.-pocket)*ledgeOn;
    float crackL=(1.-smoothstep(.0,.09+fwidth(top.r),top.r))*sFade(pix,.4);
    vec3 ledgeC=greyRock*.88*(1.-.45*crackL)*(.88+.24*fine.a)*mix(1.,.55,scarp);
    g=mix(g,ledgeC,ledge*.9);
    g=mix(g,mix(screeC,stoneC,.5)*.62,under*ledgeOn*.6);
    vec2 crackGrad=sGrad(1.-smoothstep(.0,.09,top.r))*sFade(pix,.4);
    groundH=mix(groundH,.06*sGrad(top.g)*(1.-crackL)-(.04+.06*top.g)*crackGrad,ledge*sFade(pix,1.));
    // Within ~150 m: flush bedrock patches with cracks and lichen on the
    // steeper and convex ground, maquis cushions in patches, stone scatter,
    // straw-dry grass patches, and deeper rills.
    float rockPatch=smoothstep(.64,.72,.55*mid.b+.25*big.b+.25*convR+1.4*slope+.25*(top.a-.5))*nearT*(1.-rockW)*(1.-ledge);
    g=mix(g,greyRock*(1.-.5*crackL)*(.85+.3*fine.a),rockPatch*.85);
    groundH=mix(groundH,.03*(sGrad(top.g)-crackGrad),rockPatch*sFade(pix,.8));
    // Hillsides (and, half as much, the open flats) are stony grey-brown,
    // not sand: less yellow, a little darker.
    float hill=max(smoothstep(.02,.06,slope),.55*(1.-greenW))*nat*(1.-rockW);
    g=mix(g,vec3(dot(g,vec3(.3,.59,.11)))*vec3(1.06,1.,.9),.3*hill)*mix(1.,.9,hill);
    // Maquis and phrygana in patches of 2 to 15 m, set by noise and the
    // cover field, with broken edges and crowns inside; at range the
    // patches become tone, never one flat tint.
    vec4 mq=texture2D(surfaceDetail,q*.06+vec2(.31,.17));
    float mqF=sFade(pix,2.5);
    #ifdef RELIEF_SKIN
    float skinOn=vSkin.y;
    #else
    float skinOn=0.;
    #endif
    float dens=clamp(.3+.5*coverR+.15*wetR-.25*ridgeW+1.5*slope+.2*skinOn+.45*maquis,0.,1.); // maquis: map check 5500-8250
    float field=.42*mid.a+.25*mid.r+.2*mac.g+.13*big.b;
    float patchP=smoothstep(-.06,.06,field-(1.-.6*dens));
    // shrubs as irregular dark speckle, dense in a patch and sparse
    // outside it; at range, the mean cover
    float sp=.65*mq.a+.35*top.a;
    float thr=.72-.42*patchP;
    // (ground lane, survey 7: pixel debris) threshold filtered by the pixel
    // footprint so a speck edge never collapses into one hard pixel
    float spw=max(.04,fwidth(sp));
    float speck=smoothstep(thr-spw,thr+spw,sp);
    float mqIn=mix(.08+.6*patchP,speck,mqF)*nat*smoothstep(4.,12.,gap)*(1.-rockW)*(1.-ledge)*(1.-.8*rockPatch);
    vec3 maqC=scrubC*mix(.75,.55+.55*smoothstep(thr,thr+.25,sp),mqF)*(.85+.3*mid.r)*mix(vec3(1.),vec3(1.14,1.03,.86),smoothstep(.6,.8,mid.r));
    g=mix(g,maqC,mqIn*.92);
    // (ground lane, survey 7) The speck bump was unmasked and stepped: on
    // paving, streets and car parks it drew the dark and light 2x2 "debris"
    // (4300, 4150, 3550, 4900). Now a smooth dome inside the shrub cover only.
    // Slope of smoothstep(thr-.04,thr+.3,sp) with the filtered
    // threshold held fixed over the footprint.
    float shrubT=clamp((sp-thr+.04)/.34,0.,1.);
    groundH+=.05*(6.*shrubT*(1.-shrubT)/.34)*sGrad(sp)*mqIn*mqF*sFade(pix,.6);
    // Warp the stone cells independently of the bedding. Use the low
    // tail of the cell values for density (the old reversed smoothstep
    // selected almost every cell on open sand).
    vec4 st=texture2D(surfaceDetail,q*.33+vec2(.71,.23)+.09*(vec2(top.a,mid.g)-.5));
    // (ground lane, survey 7) outline filtered by the footprint, and the
    // stones lean toward the soil tone so none reads as a dark pixel
    float stw=max(.045,fwidth(st.g));
    float sizeT=fract(st.b*17.3);
    float crown=st.g+.13*(fine.a-.5)-mix(.82,.59,sizeT);
    vec2 crownGrad=sGrad(max(0.,crown));
    float stoneFade=sFade(pix,.12);
    if(stoneFade>0.&&nearT!=0.){
      float stD=clamp(.06+.25*screeW+.3*slope+.15*(mid.b-.5)+.2*ridgeW+.08*skinOn,0.,.35)*(1.-ledge)*(1.-mqIn);
      float stIn=smoothstep(.0,.05,stD-st.b)*smoothstep(-stw,.09+stw,crown)
                 *stoneFade*nearT*looseGround;
      vec3 stC=mix(vec3(.39,.36,.31),vec3(.23,.20,.17),fract(st.b*7.));
      g=mix(g,stC,.45*stIn);
      groundH+=.012*stIn*crownGrad*sFade(pix,.2);
    }
    if(nearT!=0.){
      float dry=smoothstep(.55,.7,mid.b+.35*(big.r-.5))*(1.-smoothstep(.12,.3,slope))*(1.-mqIn)*(1.-ledge)*(1.-rockPatch)*nearT*(1.-rockW);
      g=mix(g,mix(vec3(.58,.49,.32),vec3(.46,.38,.24),fine.a)*(.9+.2*fine.g),dry*.6);
      g=mix(g,g*vec3(.82,.84,.78),smoothstep(.35,.6,wetR)*nearT*.4);
    }
    // -- Round 3 (hills): the cut-bank skin (Tools/course-relief.js) lays
    // metre-scale relief over the near slopes. Its attribute carries the
    // relief's concavity (gully floors positive, ribs and crest knobs
    // negative) and its weight; zero on the Mainland. Gully floors are
    // darker and cooler with scrub and fine scree, ribs paler and stonier.
    float skinC=0.,skinW=skinOn;
    #ifdef RELIEF_SKIN
    skinC=vSkin.x;
    #endif
    float gullyF=smoothstep(.04,.45,skinC)*skinW*nat;
    float ribF=smoothstep(.04,.4,-skinC)*skinW*nat;
    g=mix(g,g*vec3(.72,.76,.68),gullyF*.75);
    float gScrub=smoothstep(.5,.62,.6*mq.a+.4*mid.r+.3*gullyF)*gullyF*(1.-rockW);
    g=mix(g,maqC,gScrub*.85);
    g=mix(g,mix(stoneC,greyRock,.55)*(.85+.3*fine.a),ribF*smoothstep(.42,.6,mid.b+.4*(st.g-.5))*.65);
    g=mix(g,g*1.07+vec3(.01),ribF*.35);
    groundH+=.04*gScrub*sGrad(mq.a)*mqF;
    // Cut banks and near hillsides are not sand: stony ochre-brown ground,
    // terra rossa patches, grey cobbles and dark tufts, in patches of a few
    // metres and speckle at 20 to 40 cm (filtered by the pixel footprint).
    float bankAll=max(skinOn,smoothstep(.05,.14,slope)*(1.-smoothstep(60.,90.,gap)))*nat*(1.-.7*fillW);
    float bank=bankAll*(1.-rockW);
    float bp=.5*mq.a+.5*mid.b+.15*(fine.a-.5);
    vec3 bankC=mix(vec3(.43,.35,.25),vec3(.36,.26,.17),smoothstep(.45,.7,bp));
    bankC=mix(bankC,vec3(.42,.40,.36),smoothstep(.55,.75,.6*mq.g+.4*mac.b)*.6);
    bankC*=.84+.32*fine.a;
    g=mix(g,bankC*(1.-.25*gullyF)+.03*ribF,bank*.6*(1.-mqIn)*(1.-gScrub));
    // on the rock of the banks: blotchy weathering at 1 to 5 m and dark
    // crevices round the 1 m joint blocks
    float rb=bankAll*rockW;
    g*=mix(1.,.72+.56*smoothstep(.25,.75,bp),.8*rb);
    float crevice=(1.-smoothstep(.0,.05,top.r))*smoothstep(.55,.72,mid.a+.35*(fine.g-.5)+.2*(mq.b-.5));
    float crev=crevice*sFade(pix,.6);
    g*=1.-.2*crev*rb;
    float speckle=smoothstep(.62,.72,.6*st.a+.4*top.g);
    float spk=speckle*sFade(pix,.25);
    g=mix(g,mix(vec3(.16,.15,.11),vec3(.47,.45,.40),step(.5,fract(st.b*5.))),spk*bankAll*.55*(1.-mqIn));
    groundH+=.03*sGrad(speckle)*sFade(pix,.25)*bankAll-.03*sGrad(crevice)*sFade(pix,.6)*rb;
    // Weathered fill. Broken patches of angular aggregate in red
    // soil on the steep flanks, without contour lines across facets.
    float flank=madeFill*nat*smoothstep(.025,.16,slope)*sFade(pix,2.4);
    float chips=smoothstep(.39,.64,tri.b+.28*(top.a-.5)+.2*(mid.r-.5));
    vec3 rubble=mix(soilC*.79,greyRock*(.68+.54*tri.a),chips);
    g=mix(g,rubble*(.8+.4*top.a),.74*flank);
    groundH+=.065*flank*sGrad(tri.a+.35*tri.g)*sFade(pix,1.2);
    // Broad geology: greyer and cooler high up, ochre low down, uneven.
    g=mix(g,g*vec3(.93,.97,1.03),smoothstep(35.,140.,P.y)*.6*nat);
    g*=mix(1.,.9+.2*mac.r,nat);
    diffuseColor.rgb=g;
  }
  // ==== Relief detail: END ================================================
  // Paving, streets and car parks stay flat: no relief term may bump them.
  groundH*=1.-paved;
`;

// Pale parking aprons and dusty shoulders scatter the headlights. Leave
// direct light intact and retain 18% of the asphalt grazing boost on both
// terrain and overlay, keeping the dusty apron near road brightness at 1960 m.
function shoulderLighting(mask){
  return T.ShaderChunk.lights_fragment_end.replace('nightDiffuse += beamColour',
    `nightDiffuse += (1.-.82*${mask})*beamColour`);
}

export function terrainMaterial(){
  // fog:true and the stock fog chunks, so main's shared aerial perspective
  // (Tools/daylight.js) fades distant ground with the sky.
  const m=new T.MeshStandardMaterial({name:'Course ground',roughness:1,fog:true});
  m.customProgramCacheKey=()=>'course-ground';
  // Relief inputs (hills lane): set by courseRelief() in Tools/course-relief.js.
  const reliefOff=new T.DataTexture(new Uint8Array([0,128,0,0]),1,1,T.RGBAFormat);
  reliefOff.needsUpdate=true;
  m.userData.relief={map:{value:reliefOff},box:{value:new T.Vector4(0,0,0,0)}};
  register(m,'ground',s=>{
    s.uniforms.reliefMap=m.userData.relief.map;s.uniforms.reliefBox=m.userData.relief.box;
    s.vertexShader='attribute vec4 site,surf;attribute vec2 track;\nvarying vec3 vGround,vUp;varying vec4 vSite,vSurf;varying vec2 vTrack;\n'+
      s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n'+terrainVertex);
    s.fragmentShader=header+'varying vec3 vGround,vUp;varying vec4 vSite,vSurf;varying vec2 vTrack;\nuniform sampler2D reliefMap;uniform vec4 reliefBox;\n'+
      s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+terrainFragment)
        .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=groundRough;')
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          normal=sBump(normal,groundH,-vViewPosition);`)
        // Dry soil and rock are matte: a low F0 and a weak grazing Fresnel,
        // so the sky probe leaves no wet sheen. Wet sand keeps some.
        .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
          material.specularColor=vec3(.025);
          material.specularF90=mix(.15,.6,damp);`)
        .replace('#include <lights_fragment_end>',`${shoulderLighting('lot')}
          reflectedLight.directDiffuse*=1.-.75*tuftShadow;`);
  });
  return m;
}

// Map check 5500-8250 (docs/map/5500-8250.md, satellite and Street View):
// the hills from 6380 to 8250 are under dense dark maquis on both sides of
// the road, and the shore from 6780 to 8250 is a low limestone cliff with
// scrub to the rock edge, not a sand or shingle band. Stations, current.
export const MAP_COVER={maquis:[6380,8250],cliff:[6780,8250]};
function mapCover({points},locate){
  const [a,b]=[MAP_COVER.maquis[0]/2,MAP_COVER.maquis[1]/2].map(Math.round);
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let i=a;i<=b&&i<points.length;i++){
    x0=Math.min(x0,points[i][0]);x1=Math.max(x1,points[i][0]);
    z0=Math.min(z0,points[i][1]);z1=Math.max(z1,points[i][1]);
  }
  const none={maquis:false,cliff:false},M=320;
  return (x,z,p)=>{
    if(x<x0-M||x>x1+M||z<z0-M||z>z1+M)return none;
    // Out to 300 m from the road, past the near lookup's reach.
    if(!p)p=locate(x,z,10);
    if(!p)return none;
    const s=p.s,[m0,m1]=MAP_COVER.maquis,[c0,c1]=MAP_COVER.cliff;
    return {maquis:s>=m0&&s<m1&&p.gap>2.5&&p.gap<300,cliff:p.u>0&&s>=c0&&s<c1};
  };
}

// Map check (docs/map/8250-9600.md): between the road and the sea the real
// shore here is a bare limestone shelf with scrub pockets, not sand. Course
// stations; the sea side only. Flagged as a negative shore weight (rock shelf).
export const ROCK_SHELF=[[8250,9600]];

// Per-vertex site data for the terrain from the baked surface codes:
// site = (metres beyond the road edge, height above the road, shore, green;
// green 1.1 is the map check's dense maquis; shore -1 is the rock shelf),
// surf = (street, car park, pavement, beach), track = (station, offset).
// green 2 marks the valley meadow (code 8 there, Tools/road-real-bake.mjs;
// elsewhere 7 and 8 are random greener patches).
export function terrainSite(course){
  const {locate}=stationLocator(course);
  const [v0,v1]=FLORA.valley.map(current);
  // The shelf reaches 100 m from the road: look further than locate's default there.
  const box=ROCK_SHELF.map(([a,b])=>{
    const pts=course.points.slice(Math.floor(a/2),Math.ceil(b/2)+1);
    return [Math.min(...pts.map(p=>p[0]))-120,Math.max(...pts.map(p=>p[0]))+120,Math.min(...pts.map(p=>p[1]))-120,Math.max(...pts.map(p=>p[1]))+120];
  });
  const cover=mapCover(course,locate);
  return (x,y,z,code)=>{
    let p=locate(x,z);
    if(!p&&box.some(([x0,x1,z0,z1])=>x>x0&&x<x1&&z>z0&&z<z1))p=locate(x,z,4);
    const gap=p?p.gap:999,rise=p?y-p.y:0;
    const near=p&&p.gap<80;
    const meadow=code===8&&p&&p.u>0&&p.s>v0&&p.s<v1;
    const shelf=p&&p.u>0&&p.gap<130&&code!==3&&ROCK_SHELF.some(([a,b])=>p.s>=a&&p.s<=b);
    const c=cover(x,z,p);
    return {
      site:[gap,rise,shelf?-1:c.cliff?0:code===4?1:code===5?.6:0,ground9600(x,z,meadow?2:c.maquis?1.1:code===7?.7:code===8?1:0)],
      surf:[code===10?1:0,code===2?1:0,code===1?1:0,code===3?1:0],
      track:near?[p.s,p.u]:[0,0]
    };
  };
}

// ---------------------------------------------------------------------------
// Procedural asphalt. Chained after play.js, which supplies the aggregate
// grain and lane wear on 'Attica asphalt'. 4 more fetches.

const roadFragment=`
  float rS=vLane.x,rU=vLane.y,rW=vLane.z,rDiv=vLane.w;
  float rA=abs(rU),rSide=rU<0.?-1.:1.;
  float lu=max(rA-rDiv,0.);
  // Traffic lanes end at the edge line; a hard shoulder (vShoulder, the
  // outer part of rW) gets no wheel tracks, oil, patches or covers.
  float rLaneW=rW-vShoulder,carriage=1.-smoothstep(-.05,.05,rA-rLaneW);
  float laneId=floor(lu/3.25),inLane=lu-laneId*3.25;
  float junction=vRoadSite.x,urban=vRoadSite.y;
  vec2 rq=vRoadP.xz;
  // Chippings about 1.5 cm across, rotated off the world axes.
  vec4 agg=texture2D(surfaceDetail,mat2(.8,.6,-.6,.8)*rq*4.3);
  // The along-road noise tile is 107 m long: drift across it slowly so the
  // crack and wear pattern does not repeat every 107 m (about 1 degree of
  // slant, invisible on cracks that already meander).
  vec4 along=texture2D(surfaceNoise,vec2(rS*.0093,rU*.071+rSide*.27+rS*.00144));
  vec4 midR=texture2D(surfaceNoise,rq*.11);
  // Alligator cells about 9 cm (a 16-cell tile 1.4 m long; the Voronoi
  // and the warp spread them over roughly 5-15 cm). The scale must be a
  // constant: a varying factor times a 10 km station coordinate gives
  // huge derivatives, the coarsest mip, and no cracks at all.
  const float gScale=.72;
  // LOD bias -2: coarse mips average the thin cell edges away at grazing
  // angles; sLine below does the anti-aliasing instead.
  vec4 cellA=texture2D(surfaceDetail,vec2(rS,rU)*gScale+(midR.xy-.5)*.35+.3,-2.);
  vec3 rc=diffuseColor.rgb;
  vec2 roadH=vec2(0.);
  float rRough=0.;
  vec3 rfp=fwidth(vRoadP);
  float rPix=max(max(rfp.x,rfp.y),rfp.z);
  float fSmall=sFade(rPix,.06),fLarge=sFade(rPix,.5);

  // Weathering. The base tone is fresh binder; Attica's roads bleach to a
  // mid grey within a few years. Each stretch of 200 to 700 m was laid at its
  // own time, the two carriageways separately, with a butt joint between.
  // Uneven tone runs along the road: round blotches foreshorten into bands across it.
  // Never cooler than neutral: pale asphalt in shade already takes the sky's blue.
  float secN=floor(rS/460.),secAt=secN*460.+90.+240.*sHash(vec2(secN,41.+rSide))+14.*sHash(vec2(secN+.5*laneId,rSide*7.+3.));
  // Laid lane by lane, so the joints of neighbouring lanes never line up
  // into one seam across the road, and each wanders a little.
  float secS=rS+(midR.y-.5)*.5;
  float secId=secN+step(secAt,secS);
  float secH=sHash(vec2(secId,rSide*3.+57.)),laneH=sHash(vec2(secId+.5*laneId,rSide*5.+23.));
  float bleach=mix(1.25,1.7,secH)*mix(1.,.84,step(.8,laneH))*(.94+.06*laneH*2.);
  rc*=bleach*(.90+.2*along.x)*mix(vec3(1.01,1.,.985),vec3(1.035,1.,.95),secH);
  float butt=sLine(secS-secAt,.03)*smoothstep(.42,.6,agg.a+.6*(midR.z-.5));
  rc*=1.-.22*butt*step(.12,abs(secH-sHash(vec2(secId-1.+2.*step(secS,secAt),rSide*3.+57.))));

  // Pale limestone chippings, polished in the wheel tracks.
  float track=(1.-smoothstep(.15,.5,abs(abs(inLane-1.625)-.82)))*carriage;
  float chipStone=smoothstep(.6,.9,agg.g)*step(.7,agg.b);
  rc*=1.+chipStone*(.22+.3*track)-.08*(1.-agg.g)+.2*track;
  vec2 chipGrad=sGrad(agg.g);

  // Resurfaced patches with tar-sealed seams, a lane or a wheel track wide.
  float cid=floor(rS/21.);
  vec2 pk=vec2(cid,laneId*5.3+rSide*17.);
  float h1=sHash(pk),h2=sHash(pk+3.1),h3=sHash(pk+7.7),h4=sHash(pk+11.3);
  // Sparse (survey 2: too many, too dark, hard-edged; survey 7: the seams
  // read as drawn scribbles): one 21 m cell in fifteen to twenty-five,
  // mostly only a shade off the road around them.
  float hasPatch=step(h1,mix(.055,.10,urban))*step(laneId*3.25+1.,rLaneW-rDiv);
  float pLen=mix(3.5,14.,h2);
  float pC=cid*21.+1.+pLen*.5+(19.-pLen)*h3;
  float full=step(.45,h4);
  float cu=laneId*3.25+(full>.5?1.625:(h3<.5?.82:2.43));
  float hu=full>.5?1.6:.5+.25*h2;
  // Saw-cut outline: a nearly straight box along the lane or wheel track
  // (a few centimetres of drift, chipped by the aggregate), with a soft
  // edge. The old noise-pushed outline wandered half a metre and its seam
  // read as a black squiggle (survey 7, 1000 and 9400 m).
  vec2 pw=(midR.xy-.5)*.06+(agg.a-.5)*.012;
  vec2 pb=vec2(abs(rS-pC)-pLen*.5,abs(lu-cu)-hu)+pw+.08;
  float dP=length(max(pb,0.))+min(max(pb.x,pb.y),0.)-.08;
  float pSoft=.02+fwidth(dP);
  float inPatch=hasPatch*(1.-smoothstep(-pSoft,pSoft,dP));
  // Sealant on part of the joint only, a thin band, about 0.65 of the
  // asphalt tone rather than black.
  float seamOn=smoothstep(.35,.55,agg.a+.6*(midR.z-.5));
  float tarSeam=hasPatch*sLine(dP,.012+.008*h4)*seamOn;
  float patchTone=h2>.4?.74:1.08;
  rc=mix(rc,rc*patchTone*(.94+.12*agg.a),inPatch);
  rc=mix(rc,rc*.65,tarSeam);
  rRough-=.15*tarSeam;
  vec2 patchGrad=sGrad(1.-smoothstep(-.02,.02,dP));
  vec2 seamGrad=sGrad(sGroove(dP,.012+.008*h4));

  // Longitudinal cracks on the lane joints and along the outer edge,
  // transverse shrinkage cracks, fatigue cracking in the wheel tracks.
  float lj=lu-floor(lu/3.25+.5)*3.25-.3;
  // Straight-ish: at most a few centimetres of wander along the joint.
  float meander=(along.z-.5)*.5+(midR.w-.5)*.1;
  float longOn=smoothstep(.72,.77,along.w);
  float sealedL=step(.7,along.y);
  float crack=longOn*max(sLine(lj+.3*meander,mix(.009,.03,sealedL)),
                         sLine(rW-rA-.45-.35*meander,.01));
  float tid=floor(rS/13.);
  // Each crack keeps to one lane, wanders and breaks off: drawn from kerb to
  // median it read as a ruled seam across the road (Eyes round 4, 400 m).
  float tLane=laneId*7.+rSide*3.,th=sHash(vec2(tid,tLane));
  float tPos=tid*13.+13.*sHash(vec2(tid,9.+tLane));
  float tWobble=.17*sin(rU*1.7+th*35.)+.045*sin(rU*5.3+th*17.)+(midR.w-.5)*.3+(agg.a-.5)*.02;
  float sealedT=step(.6,sHash(vec2(tid,21.)));
  float tCrack=step(th,.12)*smoothstep(.40,.56,midR.z+.25*(agg.a-.5))*sLine(rS-tPos+tWobble,mix(.009,.03,sealedT));
  // Fatigue cracking only in the wheel tracks of the worn stretches, in
  // patches a few metres long; the rest of the road stays sound.
  float wheel=(1.-smoothstep(.12,.38,abs(abs(inLane-1.625)-.82)+.12*(midR.w-.5)))*carriage;
  float worn=smoothstep(.6,.7,along.y);
  float fatigue=wheel*worn*smoothstep(.45,.6,midR.z+.3*(along.x-.5))*(1.-inPatch);
  // Cracks about 8 mm wide with ravelled edges whatever the cell size;
  // some sides still closed.
  // Fade on the finer screen axis (like anisotropic filtering): at the
  // chase camera's grazing angle the long axis of the footprint is 3 cm,
  // the short one under a centimetre. sLine still filters each line.
  float rPixMin=min(length(dFdx(vRoadP)),length(dFdy(vRoadP)));
  float gFade=sFade(rPixMin,.12);
  float gator=fatigue*sLine(cellA.r,.3*gScale)*smoothstep(.3,.5,cellA.a+.3*(midR.y-.5))*gFade;
  rc*=1.-.2*fatigue*(1.-gFade)*smoothstep(.3,.5,midR.y);
  float sealed=max(sealedL*crack,sealedT*tCrack);
  crack=max(max(crack,tCrack),.5*gator);
  // Fines and water darken the whole tired patch, not only its cracks.
  rc*=1.-.12*fatigue;
  float crackFade=1.-.75*smoothstep(25.,90.,length(vViewPosition));
  crack*=crackFade;sealed*=crackFade;
  // Open cracks are dark hairlines; sealant is a low-contrast band.
  rc*=1.-.65*max(crack-sealed,0.)-.35*sealed;
  rRough-=.3*sealed;
  // No bump on the single long and transverse cracks: a groove narrower than
  // a pixel turned one wall to the sun and drew white or dotted seams that
  // flashed past in motion.
  vec2 cellGrad=sGrad(sGroove(cellA.r,.3*gScale));
  // Only the broad patch lip survives beyond the fine bump fade.
  // Keep the cell sample, coverage and every gradient unconditional:
  // a neighbouring lane in the quad can still need them.
  if(fSmall>0.){
    roadH+=.0012*chipGrad*sFade(rPix,.03);
    roadH+=.005*hasPatch*patchGrad*sign(1.-patchTone)*fLarge
          +.002*hasPatch*seamGrad*seamOn*fSmall;
    roadH-=.008*fSmall*crackFade*.5*cellGrad*fatigue*gFade*smoothstep(.3,.5,cellA.a+.3*(midR.y-.5));
  }else if(hasPatch>0.&&fLarge>0.){
    roadH=.005*patchGrad*sign(1.-patchTone)*fLarge;
  }

  // Oil and rubber down the lane centres, heavier where cars stop to turn.
  float centre=(1.-smoothstep(.25,.6,abs(inLane-1.625)))*carriage;
  float oil=centre*(.12+.88*junction)*smoothstep(.3,.7,midR.x+.3*junction);
  rc*=1.-.3*oil*(.4+.6*junction);
  rRough-=.05*oil*junction;   // more gloss mirrored the blue sky in streaks at low sun
  // The strip between the wheels stays dark with drips, all along the lane.
  rc*=1.-.13*centre*(.45+.55*along.x);
  // Skid marks: a pair of streaks that build up over 10 to 25 m and stop
  // short. Common before junctions and tight bends, rare elsewhere.
  float brake=max(vRoadSite.z*rSide,0.);
  float kId=floor(rS/58.);
  vec2 kk=vec2(kId,laneId+rSide*7.+3.);
  float kh=sHash(kk+4.),kT=(rS-kId*58.-4.-20.*sHash(kk+2.))/(9.+18.*kh);
  kT=rSide>0.?kT:1.-kT;
  float kEnv=smoothstep(0.,.45,kT)*(1.-smoothstep(.96,1.,kT))*step(sHash(kk+1.),.16+.5*junction+.8*brake)*carriage;
  float kU=abs(abs(inLane-1.625-.5*(kh-.5)-.4*(fract(kh*7.)-.5)*kT*kT)-.78);
  float skid=kEnv*(1.-smoothstep(.07,.1+fwidth(kU),kU))*(.55+.45*agg.a);
  rc*=1.-.42*skid;
  rRough-=.05*skid;

  // Cast-iron manhole covers in the built-up stretches.
  float mId=floor(rS/37.);
  vec2 mk=vec2(mId,rSide*13.+laneId);
  float mS=mId*37.+4.+29.*sHash(mk+5.);
  float mU=laneId*3.25+mix(1.,2.25,sHash(mk+9.));
  vec2 md=vec2(rS-mS,lu-mU);
  float mr=length(md);
  float lidWidth=fwidth(mr),rimWidth=fwidth(mr-.36),gridWidth=fwidth(md.x*14.);
  vec2 lidGrad=sGrad(1.-smoothstep(.33,.34,mr));
  vec2 rimGrad=sGrad(sGroove(mr-.36,.05));

  // Gully gratings against the kerb.
  float gId=floor(rS/27.);
  vec2 gk=vec2(gId,rSide*31.);
  float gS=gId*27.+3.+21.*sHash(gk);
  vec2 gd=vec2(abs(rS-gS),rW-rA);
  float gw=fwidth(gd.x)+.01;
  float frameD=max(gd.x-.5,abs(gd.y-.29)-.23);
  float frameWidth=fwidth(frameD),barWidth=fwidth(rS*11.);
  float grate=(1.-smoothstep(.48,.50,gd.x))*smoothstep(.05,.07,gd.y)*(1.-smoothstep(.505,.525,gd.y));
  vec2 grateGrad=sGrad(grate*(1.-smoothstep(.22,.38,abs(fract((rS-gS)*11.)-.5))));
  // Both pieces of ironwork share the interpolated urban mask. Filter
  // their profiles above, shade only where the mask contributes.
  float inG=0.;
  if(urban!=0.){
    float hasM=urban*step(sHash(mk),.6)*step(mU+.6,rLaneW-rDiv);
    float lid=hasM*(1.-smoothstep(.33,.34+lidWidth,mr));
    float rim=hasM*sCoverage(mr-.36,.05,rimWidth);
    vec2 gp=abs(fract(md*14.)-.5);
    float grid=mix(smoothstep(.3,.38,max(gp.x,gp.y)),.5,smoothstep(.15,.5,gridWidth));
    rc=mix(rc,vec3(.05,.046,.042)*(1.+.6*agg.a)*(1.-.35*grid),lid);
    rc=mix(rc,rc*.5,rim);
    rRough-=.3*lid*(1.-grid);
    float hasG=urban*step(sHash(gk+2.),.8);
    inG=hasG*(1.-smoothstep(.49-gw,.49+gw,gd.x))*smoothstep(.06-gw,.06+gw,gd.y)*(1.-smoothstep(.515-gw,.515+gw,gd.y));
    float bars=mix(smoothstep(.22,.38,abs(fract((rS-gS)*11.)-.5)),.55,smoothstep(.15,.5,barWidth));
    rc=mix(rc,mix(vec3(.004),vec3(.06,.055,.05),bars),inG);
    rc=mix(rc,rc*.62,hasG*sCoverage(frameD,.045,frameWidth));
    if(fSmall>0.){
      roadH+=hasM*(.004*lidGrad*(1.-grid)-.008*rimGrad)*fSmall;
      roadH-=.015*hasG*grateGrad*fSmall;
    }
  }

  // Dust in the gutter; on rural edges the binder is gone and the
  // chippings show.
  float edgeIn=rW-rA;
  float gutter=1.-smoothstep(.05,.5+.25*midR.y,edgeIn);
  rc=mix(rc,vec3(.27,.235,.18)*(.8+.4*agg.a),gutter*.55*(1.-inG));
  // Where side roads and driveways join, the mouth was cut in later: a tar
  // joint along the edge and a strip of newer, darker mix outside it.
  float mouthOn=smoothstep(.90,.96,junction)*carriage;
  float mouthD=edgeIn-1.15+.05*(along.z-.5);
  rc*=1.-.14*mouthOn*(1.-smoothstep(-.03,.03,mouthD));
  rc*=1.-.35*mouthOn*sLine(mouthD,.03)*smoothstep(.3,.5,agg.a+.5*(midR.z-.4));
  // Beach sand blown over the kerb on the sea side of the two bays, thinned
  // to streaks by the traffic.
  float beach=urban*step(0.,rU)*smoothstep(.46,.62,along.y);
  float sand=beach*(1.-smoothstep(.15,.5+1.7*along.x,edgeIn+.5*(midR.y-.5)))*smoothstep(.2,.65,.6*agg.a+.6*midR.z);
  rc=mix(rc,vec3(.42,.35,.25)*(.85+.3*agg.a),.7*sand*(1.-inG));
  rRough+=.06*sand;
  float ravel=(1.-urban)*(1.-smoothstep(.1,.35+.25*along.y,edgeIn))*smoothstep(.45,.6,agg.a+.3*(midR.z-.5));
  rc=mix(rc,vec3(.24,.22,.185)*(.6+.8*agg.g),ravel);
  roadH-=.008*sGrad(ravel)*fSmall;
  rRough+=.05*gutter;
  // The shoulder: untrafficked, so the binder stays a shade paler and
  // greyer, with grit and the odd chipping loose on it.
  float sh=1.-carriage;
  rc=mix(rc,rc*1.1+vec3(.006,.006,.005)*agg.g,sh*.8);
  rc=mix(rc,vec3(.27,.24,.195)*(.7+.6*agg.a),sh*.18*smoothstep(.5,.75,midR.y+.4*(agg.b-.5)));
  rRough+=.04*sh;
  diffuseColor.rgb=rc;
`;

function installRoad(m){
  register(m,'asphalt',s=>{
    Object.assign(s.uniforms,wetUniforms);
    // Both the course bed and the slice receive explicit shoulder widths.
    s.vertexShader='attribute vec4 lane;attribute vec3 roadSite;attribute float roadShoulder;\nvarying vec4 vLane;varying vec3 vRoadSite;varying vec3 vRoadP;varying float vShoulder;\n'+
      s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        vLane=lane;vRoadSite=roadSite;vShoulder=roadShoulder;vRoadP=(modelMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader=header+wetHeader+'varying vec4 vLane;varying vec3 vRoadSite;varying vec3 vRoadP;varying float vShoulder;\n'+
      s.fragmentShader.replace('#include <roughnessmap_fragment>',roadFragment+wetRoad()+'\n#include <roughnessmap_fragment>')
        .replace('#include <metalnessmap_fragment>','roughnessFactor=clamp(roughnessFactor+rRough,.3,1.);\n'+wetRoughness+'#include <metalnessmap_fragment>')
        .replace('#include <lights_fragment_end>',wetStreaks()+'#include <lights_fragment_end>')
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          normal=sBump(normal,roadH,-vViewPosition);`);
  });
}

// Weather lane: paint and kerb stones under a water film.
const wetPaint=()=>wetSurface(.8,.3),wetKerb=()=>wetSurface(.68,.42);

// Worn, chipped paint: chips drop out, the rest picks up grime. 3 fetches.
function installPaint(m){
  register(m,'paint',s=>{
    s.vertexShader='varying vec3 vPaintP;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvPaintP=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=wetPaint().own+header+'varying vec3 vPaintP;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 pq=vPaintP.xz;
      vec4 pn=texture2D(surfaceNoise,pq*.21);
      vec4 pd=texture2D(surfaceDetail,pq*1.3);
      float worn=texture2D(surfaceNoise,pq*.0037+.5).r;
      float loss=.07+.30*smoothstep(.35,.85,worn);
      float keep=pn.r*.5+pd.a*.35+pd.g*.15;
      // Chip edges are filtered by the pixel footprint: the last pixel
      // before the bare asphalt blends to binder instead of stair-stepping.
      float kw=max(fwidth(keep),.004);
      if(keep<loss-kw)discard;
      float edge=1.-smoothstep(loss-kw,loss+kw,keep);
      float rim=1.-smoothstep(loss,loss+.08,keep);
      // Worn paint thins over the dark binder rather than vanishing.
      float thin=max(smoothstep(.2,.9,worn)*.45+.35*rim,edge);
      diffuseColor.rgb=mix(diffuseColor.rgb*(.8+.2*pn.g)*mix(vec3(1.),vec3(.93,.9,.84),pn.b),vec3(.135,.132,.126),thin*mix(.6+.4*pd.a,1.,edge));
      ${wetPaint().colour}
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+.18*(1.-pn.g),0.,1.);\n'+wetPaint().rough);
  });
}

// Kerb stones: one-metre units with joints, per-block tone, grime at the
// foot, tyre scuffs on the nose, stains. 2 fetches.
function installKerb(m){
  register(m,'kerb',s=>{
    s.vertexShader='attribute vec2 kerb;varying vec2 vKerb;varying vec3 vKerbP;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvKerb=kerb;vKerbP=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=wetKerb().own+header+'varying vec2 vKerb;varying vec3 vKerbP;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float ks=vKerb.x,kt=vKerb.y;
      float kb=sHash(vec2(floor(ks),3.7));
      vec4 kn=texture2D(surfaceNoise,vec2(ks*.37,kt*.5+vKerbP.y*.02));
      vec4 kd=texture2D(surfaceDetail,vec2(ks,kt*.6)*1.3);
      float joint=sLine(fract(ks+.5)-.5,.012);
      float foot=(1.-smoothstep(0.,.12,kt))+(smoothstep(.9,1.,kt));
      float scuff=smoothstep(.66,.9,kn.r+.12*(kd.a-.5))*(1.-smoothstep(.1,.45,kt+.2*(kd.g-.5)));
      vec3 kc=diffuseColor.rgb*(.82+.36*kb)*(.82+.36*kd.a);
      kc*=1.-.45*joint-.35*foot*kn.g-.3*scuff;
      kc=mix(kc,kc*vec3(.86,.74,.58),smoothstep(.6,.82,kn.b)*.6);
      kc*=1.-.25*(1.-smoothstep(.0,.03,kd.r))*smoothstep(.5,.7,kn.a);
      // Outside the built-up stretches the low margin is lost under the verge:
      // gravel, dust and dry weeds creep over it along a ragged edge, some of
      // the way to the asphalt (the coast road at 1000 and 2250 m, March 2026).
      float kst=abs(ks),rural=step(1208.,kst)*(1.-step(3964.,kst)*step(kst,5545.));
      vec4 kw=texture2D(surfaceNoise,vec2(ks*.043,sign(ks)*.21+.4));
      float kout=(kt-.15)/.7*.44+.04;
      float kedge=.42*smoothstep(.3,.7,.65*kw.r+.35*kn.a)+.16*(kd.a-.5);
      float kover=rural*smoothstep(-.05,.05,kout-kedge);
      // The cape's yellow kerbs are kept clear and repainted.
      kover*=smoothstep(.3,.6,diffuseColor.b/max(diffuseColor.r,.001));
      vec3 kg=mix(vec3(.43,.38,.31),vec3(.30,.27,.22),kd.b)*(.72+.4*kd.g);
      kg=mix(kg,mix(vec3(.37,.31,.205),vec3(.215,.21,.13),kn.b)*(.55+.8*kd.a),.7*smoothstep(.5,.66,kw.b+.5*(kn.g-.5)+.3*(kd.a-.5)));
      kc=mix(kc,kg,kover);
      diffuseColor.rgb=kc;
      ${wetKerb().colour}
      vec3 kfp=fwidth(vKerbP);
      vec2 kerbH=sGrad(-.004*sGroove(fract(ks+.5)-.5,.012)+.002*kd.g)*sFade(max(max(kfp.x,kfp.y),kfp.z),.05);
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n'+wetKerb().rough)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      normal=sBump(normal,kerbH,-vViewPosition);`);
  });
}

// Dressed-stone retaining walls from course-scenery.js: coursed blocks,
// mortar, weep holes with stains, rain streaks and a damp foot. The walls
// share a material with other scenery, so they are picked out by their
// instance colour, or by a material named 'Attica_Retaining wall'. 1 fetch.
const wallBody=new T.Color(0xa49a8a),wallCap=new T.Color(0xc7bba4);
function installWall(m,always){
  register(m,'wall'+(always?'-own':''),s=>{
    s.uniforms.wallBody={value:wallBody};
    s.uniforms.wallCap={value:wallCap};
    s.vertexShader='varying vec3 vWallLocal,vWallSize,vWallN,vWallP;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      #ifdef USE_INSTANCING
      vWallSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      #else
      vWallSize=vec3(1.);
      #endif
      vWallLocal=position*vWallSize;vWallN=objectNormal;
      vWallP=(modelMatrix*vec4(transformed,1.)).xyz;`);
    const test=always?'wallBodyW=1.;':`
      #if defined(USE_COLOR)
      wallBodyW=step(distance(vColor.rgb,wallBody),.02);
      wallCapW=step(distance(vColor.rgb,wallCap),.02);
      #endif
      `;
    // Branchless: derivatives (sLine, fwidth, the bump) are undefined in
    // non-uniform control flow. Inserted after play.js's world-space grain,
    // which smears vertically on wall faces, so the wall colour replaces it.
    s.fragmentShader=header+'uniform vec3 wallBody,wallCap;varying vec3 vWallLocal,vWallSize,vWallN,vWallP;\n'+
      s.fragmentShader.replace('#include <alphamap_fragment>',`
      float wallBodyW=0.,wallCapW=0.;
      ${test}
      float side=1.-step(.5,abs(vWallN.y));
      float yb=vWallLocal.y+vWallSize.y*.5;
      float wx=abs(vWallN.x)>.5?vWallLocal.z:vWallLocal.x;
      float row=floor(yb/.34);
      float len=.6+.22*sHash(vec2(row,3.));
      float bx=wx/len+.5*mod(row,2.)+sHash(vec2(row,7.));
      float block=sHash(vec2(floor(bx),row));
      vec2 j=vec2((fract(bx)-.5)*len,(fract(yb/.34)-.5)*.34);
      float mortar=max(sLine(len*.5-abs(j.x),.03),sLine(.17-abs(j.y),.03))*side;
      vec4 wn=texture2D(surfaceNoise,vec2(vWallP.x+vWallP.z,yb*.08)*vec2(.6,1.));
      vec3 wc=wallBody*mix(1.,(.78+.4*block),side)*(.85+.3*wn.a);
      wc=mix(wc,vec3(.27,.25,.21),.75*mortar);
      float hx=wx-floor(wx/2.05+.5)*2.05,hy=yb-.95;
      float hole=(1.-smoothstep(.045,.06,length(vec2(hx,hy))))*side;
      float streak=(1.-smoothstep(.03,.13,abs(hx+.02*sin(yb*9.))))*step(hy,0.)*(1.-smoothstep(0.,1.,-hy))*side;
      float rain=smoothstep(.55,.8,wn.r)*smoothstep(vWallSize.y-2.2,vWallSize.y-.3,yb)*side;
      float footDamp=(1.-smoothstep(.35,.9,yb))*side;
      wc*=(1.-.4*streak)*(1.-.28*rain)*(1.-.3*footDamp*wn.g);
      wc=mix(wc,vec3(.30,.22,.13),.35*streak*wn.b);
      wc=mix(wc,vec3(.006),hole);
      // Coping: dressed slabs a metre long, joints across the top and face.
      float cap=sLine(.5-abs(fract(wx/1.05)-.5),.012/1.05);
      vec3 cc=wallCap*(.86+.2*sHash(vec2(floor(wx/1.05),9.)))*(.9+.2*wn.a)*(1.-.5*cap);
      diffuseColor.rgb=mix(mix(diffuseColor.rgb,wc,wallBodyW),cc,wallCapW);
      vec3 wfp=fwidth(vWallP);
      float groove=max(sGroove(len*.5-abs(j.x),.03),sGroove(.17-abs(j.y),.03))*side;
      vec2 wallH=wallBodyW*sGrad(-.012*groove-.03*hole+.006*block)*sFade(max(max(wfp.x,wfp.y),wfp.z),.1);
      #include <alphamap_fragment>`).replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      normal=sBump(normal,wallH,-vViewPosition);`);
  });
}

// ---------------------------------------------------------------------------
// Build-time road dressing: lane and kerb attributes, junction decals.

// junctions:false leaves junction paint to Tools/road-junctions.js.
export function courseSurface(road,course,{asphalt,paint,kerb,junctions:marks=true}){
  const loc=stationLocator(course),mouthList=junctions(course);
  const junctionWeight=s=>{
    let w=0;
    for(const m of mouthList){
      const d=Math.max(0,Math.abs(s-m.s)-m.width/2);
      w=Math.max(w,1-Math.min(1,d/35));
    }
    return w;
  };
  // The 75 m before each bend tighter than 62 m radius, where drivers brake
  // late: 1 for the lanes going up the stations, -1 for the opposite ones.
  const bends=[],P=course.points;
  for(let i=10;i<P.length-10;i++){
    const a=P[i-10],b=P[i],c=P[i+10];
    let turn=Math.atan2(c[1]-b[1],c[0]-b[0])-Math.atan2(b[1]-a[1],b[0]-a[0]);
    turn-=2*Math.PI*Math.round(turn/2/Math.PI);
    if(Math.abs(turn)<20/62)continue;
    const last=bends.at(-1);
    if(last&&i*2-last[1]<60)last[1]=i*2;else bends.push([i*2,i*2]);
  }
  const ramp=d=>d>0&&d<75?Math.min(1,(75-d)/20):0;
  const braking=s=>bends.reduce((w,[a,b])=>{const r=ramp(a+8-s),l=ramp(s-b+8);return Math.max(r,l)>Math.abs(w)?(r>=l?r:-l):w;},0);
  const point=new T.Vector3();
  road.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const g=mesh.geometry,p=g.attributes.position;
    if(mesh.material===asphalt){
      const lane=new Float32Array(p.count*4),site=new Float32Array(p.count*3),shoulder=new Float32Array(p.count);
      for(let i=0;i<p.count;i++){
        point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
        const r=loc.locate(point.x,point.z,1);
        if(!r)continue;
        lane.set([r.s,r.u,r.f.w,r.f.div],i*4);
        shoulder[i]=r.f.shoulder;
        site.set([junctionWeight(r.s),urbanAt(r.s)?1:0,braking(r.s)],i*3);
      }
      g.setAttribute('lane',new T.BufferAttribute(lane,4));
      g.setAttribute('roadSite',new T.BufferAttribute(site,3));
      g.setAttribute('roadShoulder',new T.BufferAttribute(shoulder,1));
    }else if(mesh.material===kerb){
      const uv=new Float32Array(p.count*2);
      for(let i=0;i<p.count;i++){
        point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
        const r=loc.locate(point.x,point.z,1);
        if(!r)continue;
        // Profile coordinate: 0–.15 nose, .15–.85 top, .85–1 back face.
        const out=Math.abs(r.u)-r.f.w,h=point.y-r.y;
        const t=out<.03?.15*Math.min(1,h/.03):out<.47?.15+.7*(out-.04)/.44:.85+.15*Math.min(1,Math.max(0,(.03-h)/.39));
        uv.set([Math.sign(r.u)*r.s,t],i*2);
      }
      g.setAttribute('kerb',new T.BufferAttribute(uv,2));
      mesh.userData.ownShading=true;
    }
  });
  // play.js replaces onBeforeCompile on 'Attica asphalt' after this runs,
  // so the shader chain is installed later, from surfaces().
  pending={asphalt,paint,kerb};
  if(marks)junctionMarkings(road,course,loc,mouthList,paint);
}
let pending=null;

// Stop lines across the inbound half of each side-road mouth, and lane
// arrows on the main road before the wider junctions. Batched per 1 km.
function junctionMarkings(road,course,loc,mouthList,paint){
  const chunks=new Map();
  const white=[.82,.82,.77];
  const groundAt=terrainGround();
  function bucket(s){
    const k=Math.floor(s/1000);
    if(!chunks.has(k))chunks.set(k,{xyz:[],rgb:[],index:[]});
    return chunks.get(k);
  }
  // Main-road surface point at station s, offset u, as the ribbon draws it.
  const onRoad=(s,u)=>{const f=loc.at(s);return [f.x+u*f.rx,f.y+.009,f.z+u*f.rz];};
  const onGround=(s,u)=>{
    const f=loc.at(s),x=f.x+u*f.rx,z=f.z+u*f.rz,h=groundAt(x,z);
    return [x,(h>-1?h:f.y-.09)+.02,z];
  };
  function quad(b,pts){
    const k=b.xyz.length/3;
    for(const p of pts){b.xyz.push(...p);b.rgb.push(...white);}
    // Keep the upward face: wind each quad by its plan-view area.
    const [a,c,d]=[pts[0],pts[1],pts[2]];
    const area=(c[0]-a[0])*(d[2]-a[2])-(c[2]-a[2])*(d[0]-a[0]);
    if(area<0)b.index.push(k,k+1,k+2,k,k+2,k+3);
    else b.index.push(k,k+2,k+1,k,k+3,k+2);
  }
  for(const m of mouthList){
    const b=bucket(m.s);
    // Inbound half: the far side of the mouth for a road on the right.
    const [a0,a1]=m.side>0?[m.s,m.s1-.4]:[m.s0+.4,m.s];
    const f=loc.at(m.s),out=m.side*(f.w+.48+1.4);
    for(let s=a0;s<a1-.01;s+=.5){
      const e=Math.min(a1,s+.5);
      quad(b,[onGround(s,out),onGround(e,out),onGround(e,out+m.side*.4),onGround(s,out+m.side*.4)]);
    }
    if(m.width<5)continue;
    // Straight-and-turn arrow in the nearside lane, 22 m before the mouth.
    const dir=m.side;
    const start=dir>0?m.s0-22:m.s1+22;
    const g=loc.at(start);
    if(start<4||start>course.length-6)continue;
    if(course.slice&&start+6>course.slice[0]-4&&start-6<course.slice[1]+4)continue;
    const lanes=Math.max(1,Math.round((g.w-g.div)/3.25));
    const centre=m.side*(g.div+(lanes-.5)*3.25);
    if(Math.abs(centre)>g.w-1.2)continue;
    const map=(a,c)=>onRoad(start+dir*a,centre+m.side*c);
    const shape=[
      // Shaft in 0.5 m pieces so it follows the ribbon.
      ...[0,.5,1,1.5,2,2.5,3].map(a=>[[a,-.075],[a+.5,-.075],[a+.5,.075],[a,.075]]),
      [[3.5,-.32],[3.5,.32],[5,0],[5,0]],
    ];
    // Turn branch toward the side road and its head.
    const d=[.6,.8],n=[-.8,.6],b0=[1.9,.075],b1=[b0[0]+.95*d[0],b0[1]+.95*d[1]];
    shape.push([[b0[0]-.075*n[0],b0[1]-.075*n[1]],[b1[0]-.075*n[0],b1[1]-.075*n[1]],
                [b1[0]+.075*n[0],b1[1]+.075*n[1]],[b0[0]+.075*n[0],b0[1]+.075*n[1]]]);
    shape.push([[b1[0]-.27*n[0],b1[1]-.27*n[1]],[b1[0]+.27*n[0],b1[1]+.27*n[1]],
                [b1[0]+.6*d[0],b1[1]+.6*d[1]],[b1[0]+.6*d[0],b1[1]+.6*d[1]]]);
    for(const pts of shape)quad(b,pts.map(([a,c])=>map(a,c)));
  }
  for(const [k,{xyz,rgb,index}] of chunks){
    if(!index.length)continue;
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    g.setIndex(index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh=new T.Mesh(g,paint);
    mesh.name='Course junction markings '+k*1000;
    mesh.receiveShadow=true;
    road.add(mesh);
  }
}

let groundLookup=null;
export function setGroundLookup(fn){groundLookup=fn;}
function terrainGround(){return groundLookup||(()=>-1);}

// ---------------------------------------------------------------------------
// Called from surfaces.js after play.js has installed its own shaders.

export function finishSurfaces(road){
  if(pending){
    installRoad(pending.asphalt);
    installPaint(pending.paint);
    installKerb(pending.kerb);
    pending=null;
  }
  road.traverse(o=>{
    if(!o.isMesh)return;
    const m=o.material;
    // sliceFit attaches the ground material and replaces the bed after the original attribute passes.
    if(m.userData.reliefSkin&&!o.geometry.attributes.reliefSkin)
      o.geometry.setAttribute('reliefSkin',new T.BufferAttribute(new Float32Array(o.geometry.attributes.position.count*2),2));
    if(m.userData.surface==='asphalt'&&!o.geometry.attributes.roadShoulder)
      o.geometry.setAttribute('roadShoulder',new T.BufferAttribute(new Float32Array(o.geometry.attributes.position.count),1));
    if(m.userData.surface)return;
    // Dressing patterns 6 and 7 cover side paving and gravel. Fade the
    // correction out on darker side streets, leaving markings alone.
    if(m.name==='Dressing ground')register(m,'shoulder',s=>{
      const mask='(abs(vDress.z-6.5)<1. ? smoothstep(.20,.30,vColor.r) : 0.)';
      s.fragmentShader=s.fragmentShader.replace('#include <lights_fragment_end>',shoulderLighting(mask));
    });
    // Crossings, arrows and stop lines wear like the lines of the course.
    else if(m.name==='Street paint')installPaint(m);
    else if(m.name==='Attica_Retaining wall')installWall(m,true);
    else if(m.name==='Attica_Course scenery'&&o.isInstancedMesh&&o.geometry.type==='BoxGeometry')installWall(m,false);
  });
  debugHook(road);
}

// Debug only, behind #surfaceprobe: report compiled materials and allow a
// fixed aerial camera (#surfaceprobe&aerial=station,height,back,side).
function debugHook(road){
  if(typeof location==='undefined'||!location.hash.includes('surfaceprobe'))return;
  window.surfaceProbe={materials:()=>registry.map(m=>({name:m.name,tag:m.userData.surface,compiled:!!m.userData.surfaceCompiled,fog:m.fog}))};
  const scene=road.parent;
  if(!scene)return;
  const previous=scene.onBeforeRender,{at}=stationLocator(window.course);
  scene.onBeforeRender=(renderer,s,camera,target)=>{
    previous.call(scene,renderer,s,camera,target);
    const hash=new URLSearchParams(location.hash.slice(1)).get('aerial');
    if(!hash||target)return;
    const [st,height,back,side=0]=hash.split(',').map(Number);
    const f=at(st),g=at(st+2);
    const tx=g.x-f.x,tz=g.z-f.z,l=Math.hypot(tx,tz);
    camera.position.set(f.x-tx/l*back+f.rx*side,f.y+height,f.z-tz/l*back+f.rz*side);
    camera.fov=50;camera.updateProjectionMatrix();
    camera.lookAt(f.x,f.y,f.z);
    camera.updateMatrixWorld();
  };
}
