import {moorFleet} from './boats.js';
import {terrainHeight,groundAt} from './course-terrain.js';
import * as T from 'three';
import {drain} from './steps.js';
import {bakedSteps} from './bake.js';
import {dayClouds} from './day-clouds.js';
import {seaSplash} from './splash.js';

function windTexture() {
  // Independent, repeatable slope components. Mipmaps integrate distant ripples.
  const data = new Uint8Array(256 * 256 * 2);
  let seed = 713;
  for (let i = 0; i < data.length; ++i) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const map = new T.DataTexture(data, 256, 256, T.RGFormat);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// Shared with the island materials, which fade through the same air.
const atmosphere = `
  uniform vec3 solar;
  uniform float daylight;
  // Extinction per metre, added density at sea level and its scale height.
  uniform vec3 haze;

  vec3 horizon(float facing) {
    vec3 dusk = mix(vec3(.47,.47,.56), vec3(1.2,.56,.16), facing);
    return mix(dusk,vec3(.66,.80,.94),daylight);
  }

  // Clear sky at sine elevation h, before cloud, glow and the disc.
  vec3 gradient(float h, float facing) {
    vec3 color = mix(horizon(facing), mix(vec3(.215,.293,.505),vec3(.19,.44,.85),daylight), smoothstep(.0,.36,h));
    return mix(color, mix(vec3(.032,.089,.255),vec3(.052,.197,.55),daylight), smoothstep(.26,.92,h));
  }

  vec3 glow(float r) {
    return mix(vec3(1.,.47,.15),vec3(1.,.92,.75),daylight)*(.33*exp(-4.*r) + .62*exp(-29.*r));
  }

  // Light surviving a straight path between two heights. Marine haze
  // thins with altitude, so a waterline fades before the crest above it.
  float clearAir(float range, float from, float to) {
    float scaleHeight = max(haze.z,1e-4);
    float a = exp(-max(from,0.)/scaleHeight), b = exp(-max(to,0.)/scaleHeight);
    float climb = (max(to,0.) - max(from,0.))/scaleHeight;
    float layer = abs(climb) < .01 ? .5*(a+b) : (a-b)/climb;
    return exp(-haze.x*range*(1. + haze.y*layer));
  }

  // The sky where direction d meets the horizon. Long paths converge on it.
  vec3 airlight(vec3 d) {
    vec3 level = vec3(d.x,0.,d.z)/max(length(d.xz),.0001);
    float r = length(level - solar);
    return horizon(exp(-1.6*r*r)) + glow(r);
  }
`;

const common = `
  #include <common>
  varying vec3 ray;
  uniform sampler2D wind;
  uniform float seconds;
` + atmosphere + `
  uniform vec3 sunLight;
`;

const sky = `
  uniform sampler2D clouds;
  vec3 shade() {
    vec3 d = finiteUnit(ray);
    float h = max(d.y, 0.);
    float r = length(d - solar);
    float facing = exp(-1.6 * r*r);
    vec3 color = gradient(h, facing);

    // Fair-weather clouds: one panorama rendered offline (Art/day-clouds.py),
    // cumulus cover, the light on them and thin cirrus. It turns very slowly
    // with the wind. The gradient is taken by hand across its seam.
    vec2 at = vec2(atan(d.z,d.x)*.1591549 + seconds*.00003, h/.66);
    vec2 atX = dFdx(at), atY = dFdy(at);
    atX.x -= floor(atX.x + .5); atY.x -= floor(atY.x + .5);
    vec3 sky = textureGrad(clouds,at,atX,atY).rgb;
    // The panorama is coarser than the screen: cutting the cover through its
    // middle keeps real edges, and one fine sample frays them.
    float fray = textureGrad(wind,at*vec2(5.,.7),atX*vec2(5.,.7),atY*vec2(5.,.7)).x - .5;
    float cover = smoothstep(.2,.72,sky.r + 1.1*fray*sky.r*(1.-sky.r))*smoothstep(.02,.1,daylight);
    vec3 lit = mix(vec3(.82,.53,.445),vec3(.92,.965,1.),daylight);
    color = mix(color,lit,.42*sky.b);
    // Sunlit tops, soft blue-grey undersides, and more air in front of the far ones.
    vec3 cumulus = lit*mix(vec3(.33,.4,.51),vec3(1.62,1.56,1.46),smoothstep(.12,.88,sky.g));
    color = mix(color,cumulus,cover*(.3 + .65*smoothstep(.02,.2,h)));
    color += glow(r)*(1.-.5*cover);
    float edge = max(.0006, .6*fwidth(r));
    vec3 disc = mix(vec3(3.6,2.05,.82),vec3(5.,4.6,4.),daylight)*(1.-smoothstep(.012-edge,.012+edge,r))*(1.-cover);
    return color + disc;
  }
`;

// Grid coordinates are 0.4 m sample indices. Recycle six rows at
// once so every index buffer (strides 1, 2 and 3) keeps its diagonal and
// world-space samples. Only the stretched outer rings move with the eye.
function seaGrid() {
  const grid = new T.PlaneGeometry(252, 252, 252, 252);
  const p = grid.attributes.position;
  for (let i = 0; i < p.count; ++i) p.setXYZ(i,p.getX(i),0,-p.getY(i));
  grid.deleteAttribute('normal');
  grid.deleteAttribute('uv');
  return grid;
}

// Weather lane: the sea state (night[WEATHER].w, shared by reference once
// Tools/weather-look.js hands it over) scales the wind sea on the GPU and the
// CPU alike, and lifts the crest limit offshore so bigger waves keep their tops.
export const seaWeather = {value: new T.Vector4()};
const SEA_GAIN = 1.4, SEA_LIFT = .55;
export const seaScale = () => 1 + SEA_GAIN*seaWeather.value.w;

// Crossing wind seas, roughly 23, 14, 8 and 5 metres. Frequency follows
// deep-water dispersion sqrt(g*k). The second harmonic sharpens the peaks.
const waves = `
  const vec4 kx = vec4(.202,-.237,.697,-.302);
  const vec4 kz = vec4(-.184,-.381,-.362,-1.221);
  // Weather lane: seaWeather = night[WEATHER] (cover, wet, rain, sea); the
  // sea state raises the wind sea up to 2.4 times (seaScale on the CPU).
  uniform vec4 seaWeather;
  #define amplitude ( vec4(.23,.145,.095,.045)*( 1. + ${SEA_GAIN.toFixed(2)}*seaWeather.w ) )
  // Slow lateral refraction bends each wave front over several wavelengths.
  // Its derivative below keeps the reflection in step with the mesh.
  const vec4 bendX = vec4(.074,.12,-.103,.331);
  const vec4 bendZ = vec4(.076,-.078,-.19,-.081);
  const vec4 bend = vec4(1.42,1.31,1.65,1.53);
  vec4 phaseAt(vec2 p, out vec4 crossPhase) {
    crossPhase = bendX*p.x + bendZ*p.y - seconds*vec4(.19,-.25,.37,.49);
    return kx*p.x + kz*p.y - seconds*vec4(1.637,2.099,2.778,3.512)
           + bend*sin(crossPhase);
  }
`;


// A sparse 1 m signed distance field to the waterline, sea positive. Only
// the 64 m squares within reach of the coast near the route need storage.
// The first eight rows hold a 128² page table (column, row + 1, and a land
// flag for unstored squares), followed by 66² pages with one duplicate
// sample either side for hardware filtering. Each page texel holds the
// distance twice, finely to ±12 m for the foam line and coarsely to ±40 m
// for shoaling, then how rocky the nearest shore is and how exposed.
const size = 2048, tile = 64, stride = tile+2, columns = 31, rows = 30;
const origin = [-64,-96]; // tile coordinates of the page table's corner
const fine = 12, coarse = 40, reach = coarse+2, route = 900;
const inTable = (tx,tz) => tx>=origin[0] && tx<origin[0]+128 && tz>=origin[1] && tz<origin[1]+128;
const slot = (tx,tz) => tx-origin[0]+128*(tz-origin[1]);

// The waterline is where the ground as drawn crosses sea level: the
// Mainland batches after road-joins.js has sunk the sea sheets off the
// slice, the hand-modelled ground and its limestone blocks, all together.
// Kind: 1 procedural ground, 2 slice ground, 3 limestone blocks.
function groundMeshes(road) {
  const list = [];
  road.updateMatrixWorld(true);
  road.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh) return;
    const kind = mesh.name==='Mainland' ? 1 : mesh.name.startsWith('Shore_Terrain_') ? 2
               : mesh.name.startsWith('Shore_Limestone_') ? 3 : 0;
    if (!kind) return;
    const p = mesh.geometry.attributes.position, e = mesh.matrixWorld.elements;
    const xyz = new Float32Array(p.count*3);
    for (let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      xyz[3*i]=e[0]*x+e[4]*y+e[8]*z+e[12];
      xyz[3*i+1]=e[1]*x+e[5]*y+e[9]*z+e[13];
      xyz[3*i+2]=e[2]*x+e[6]*y+e[10]*z+e[14];
    }
    const index = mesh.geometry.index?.array ?? Uint32Array.from({length:p.count},(_,i)=>i);
    list.push({xyz,index,kind});
  });
  // The procedural ground stops at the mapped coast with its rim at sea
  // level. Hang a skirt off every open edge near sea level so the rim is a
  // crossing like any other, not a step from land to nothing.
  const weld = new Map(), key = (m,i) => Math.round(m.xyz[3*i]*200)+','+Math.round(m.xyz[3*i+2]*200);
  for (const m of list) {
    if (m.kind===3) continue;
    const {xyz,index} = m;
    for (let t=0;t<index.length;t+=3)
      for (let j=0;j<3;j++) {
        const a=index[t+j], b=index[t+(j+1)%3];
        if (Math.abs(xyz[3*a+1])>.6 || Math.abs(xyz[3*b+1])>.6) continue;
        const ka=key(m,a), kb=key(m,b), id = ka<kb ? ka+'|'+kb : kb+'|'+ka;
        const seen = weld.get(id);
        if (seen) seen.n++;
        else weld.set(id,{n:1,m,a,b,c:index[t+(j+2)%3]});
      }
  }
  const skirt = [];
  for (const {n,m:{xyz},a,b,c} of weld.values()) {
    if (n!==1) continue;
    const ax=xyz[3*a], az=xyz[3*a+2], bx=xyz[3*b], bz=xyz[3*b+2];
    const len = Math.hypot(bx-ax,bz-az);
    if (len<1e-4) continue;
    let nx=(az-bz)/len, nz=(bx-ax)/len;
    if (nx*(xyz[3*c]-ax)+nz*(xyz[3*c+2]-az)>0) {nx=-nx; nz=-nz;}
    // Continue the rim triangle's own fall, so the crossing lands where
    // the ground would have met the water, at least 1 in 20.
    const ay=xyz[3*a+1], by=xyz[3*b+1], out=3;
    const inward=-(nx*(xyz[3*c]-ax)+nz*(xyz[3*c+2]-az));
    const fall=out*Math.max(.05,inward>.05 ? (xyz[3*c+1]-(ay+by)/2)/inward : .5);
    skirt.push(ax,ay,az, bx,by,bz, bx+out*nx,by-fall,bz+out*nz,
               ax,ay,az, bx+out*nx,by-fall,bz+out*nz, ax+out*nx,ay-fall,az+out*nz);
  }
  if (skirt.length) list.push({xyz:Float32Array.from(skirt),index:Uint32Array.from({length:skirt.length/3},(_,i)=>i),kind:1});
  return list;
}

function eachTriangle(meshes,visit) {
  for (const {xyz,index,kind} of meshes)
    for (let t=0;t<index.length;t+=3) {
      const a=3*index[t], b=3*index[t+1], c=3*index[t+2];
      visit(xyz[a],xyz[a+1],xyz[a+2],xyz[b],xyz[b+1],xyz[b+2],xyz[c],xyz[c+1],xyz[c+2],kind);
    }
}

// Highest ground over every sample in [x0,x1]×[z0,z1] spaced one metre at
// half-metre offsets from the origin (ox,oz), kept in a row-major array.
function splat(ax,ay,az,bx,by,bz,cx,cy,cz,kind,ox,oz,w,h,height,kinds,offset) {
  const i0=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-ox-.5)), i1=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)-ox-.5));
  const j0=Math.max(0,Math.ceil(Math.min(az,bz,cz)-oz-.5)), j1=Math.min(h-1,Math.floor(Math.max(az,bz,cz)-oz-.5));
  if (i0>i1 || j0>j1) return;
  const ux=bx-ax, uz=bz-az, vx=cx-ax, vz=cz-az, det=ux*vz-uz*vx;
  if (Math.abs(det)<1e-9) return;
  const eps=1e-6;
  for (let j=j0;j<=j1;j++) {
    const pz=oz+j+.5-az;
    for (let i=i0;i<=i1;i++) {
      const px=ox+i+.5-ax;
      const r=(px*vz-pz*vx)/det, s=(pz*ux-px*uz)/det;
      if (r<-eps || s<-eps || r+s>1+eps) continue;
      const y=ay+r*(by-ay)+s*(cy-ay), k=offset+j*w+i;
      if (y>height[k]) {height[k]=y; kinds[k]=kind;}
    }
  }
}

// Height of a triangle over (px,pz), or -Infinity outside it.
function heightIn(ax,ay,az,bx,by,bz,cx,cy,cz,px,pz) {
  const ux=bx-ax, uz=bz-az, vx=cx-ax, vz=cz-az, det=ux*vz-uz*vx;
  if (Math.abs(det)<1e-9) return -Infinity;
  const qx=px-ax, qz=pz-az, r=(qx*vz-qz*vx)/det, s=(qz*ux-qx*uz)/det;
  return r<-1e-6 || s<-1e-6 || r+s>1+1e-6 ? -Infinity : ay+r*(by-ay)+s*(cy-ay);
}

// Douglas–Peucker on an open or closed run of points.
function simplify(points,tolerance,longest) {
  const keep = new Uint8Array(points.length);
  keep[0]=keep[points.length-1]=1;
  const stack=[[0,points.length-1]];
  while (stack.length) {
    const [a,b]=stack.pop();
    if (b-a<2) continue;
    const [ax,az]=points[a], [bx,bz]=points[b], dx=bx-ax, dz=bz-az, len=Math.hypot(dx,dz);
    let worst=-1, at=-1;
    for (let i=a+1;i<b;i++) {
      // A closed run starts and ends at one point: measure from it.
      const [x,z]=points[i], e=len>1e-6 ? Math.abs((x-ax)*dz-(z-az)*dx)/len : Math.hypot(x-ax,z-az);
      if (e>worst) {worst=e; at=i;}
    }
    if (worst>tolerance || len>longest) {keep[at]=1; stack.push([a,at],[at,b]);}
  }
  return points.filter((_,i)=>keep[i]);
}

// performance round 4: a generator for the loading page's slices
// (Tools/steps.js); play.js runs it and hands the map to aegean().
export function shoreField(course,road){return drain(shoreFieldSteps(course,road));}
export function* shoreFieldSteps(course,road) {
  // The map itself is drawn at pack time (Tools/bake.js); without a baked one it is drawn here.
  const shore=yield* bakedSteps('shore-map',()=>shoreBakeSteps(course,road));
  return shoreTexture(shore);
}
function* shoreBakeSteps(course,road) {
  const started = performance.now(), stages = {};
  let last = started;
  const mark = name => {const now=performance.now(); stages[name]=Math.round(now-last); last=now;};
  // Squares near the route, and those within one square of them.
  const wanted = new Uint8Array(128*128), useful = new Uint8Array(128*128);
  for (let i=0;i<course.points.length;i+=10) {
    const [x,z] = course.points[i];
    for (let tz=Math.floor((z-route)/tile);tz<=Math.floor((z+route)/tile);tz++)
      for (let tx=Math.floor((x-route)/tile);tx<=Math.floor((x+route)/tile);tx++)
        if (inTable(tx,tz)) wanted[slot(tx,tz)]=1;
  }
  for (let tz=origin[1];tz<origin[1]+128;tz++)
    for (let tx=origin[0];tx<origin[0]+128;tx++)
      if (wanted[slot(tx,tz)])
        for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++) if (inTable(tx+a,tz+b)) useful[slot(tx+a,tz+b)]=1;

  // Squares a crossing triangle touches, and the ground at every centre.
  const meshes = groundMeshes(road);
  const crossing = new Uint8Array(128*128), centre = new Float32Array(128*128).fill(-99);
  eachTriangle(meshes,(ax,ay,az,bx,by,bz,cx,cy,cz,kind) => {
    const lo=Math.min(ay,by,cy), hi=Math.max(ay,by,cy);
    const x0=Math.floor((Math.min(ax,bx,cx)-1)/tile), x1=Math.floor((Math.max(ax,bx,cx)+1)/tile);
    const z0=Math.floor((Math.min(az,bz,cz)-1)/tile), z1=Math.floor((Math.max(az,bz,cz)+1)/tile);
    if (lo<=0 && hi>0)
      for (let tz=z0;tz<=z1;tz++) for (let tx=x0;tx<=x1;tx++)
        if (inTable(tx,tz) && useful[slot(tx,tz)]) crossing[slot(tx,tz)]=1;
    // Ground at the centre of each square, for squares without a page.
    const i0=Math.ceil((Math.min(ax,bx,cx)-32)/tile), i1=Math.floor((Math.max(ax,bx,cx)-32)/tile);
    const j0=Math.ceil((Math.min(az,bz,cz)-32)/tile), j1=Math.floor((Math.max(az,bz,cz)-32)/tile);
    for (let tz=j0;tz<=j1;tz++) for (let tx=i0;tx<=i1;tx++) {
      if (!inTable(tx,tz)) continue;
      const y=heightIn(ax,ay,az,bx,by,bz,cx,cy,cz,tx*tile+32,tz*tile+32), k=slot(tx,tz);
      if (y>centre[k]) centre[k]=y;
    }
  });

  mark('scan');
  yield;
  // A shallow beach can end at a steep submerged skirt. Interpolating
  // heights across that crease places the breaker inland, behind the
  // beach. Intersect the actual sea-level segments with the sample grid.
  // Keep the raster's topology and fall back to its heights on ambiguous
  // sides (overlaps, multiple crossings or a bank ending above zero).
  const side = (gx,gz,across) => (gx+20000)*80000+(gz+20000)*2+across;
  const cuts = new Map();
  function recordCuts(x,z,u,v,vertical) {
    // Walk rows at half metres. Transpose for columns.
    if (z===v) return;
    for (let j=Math.ceil(Math.min(z,v)-.5);j<=Math.floor(Math.max(z,v)-.5);j++) {
      const along=x+(u-x)*(j+.5-z)/(v-z);
      const i=Math.floor(along-.5), key=vertical ? side(j,i,1) : side(i,j,0);
      const f=along-.5-i, old=cuts.get(key);
      cuts.set(key,old===undefined || Math.abs(old-f)<1e-5 ? f : NaN);
    }
  }
  // A is the only vertex on its side of sea level.
  function cutTriangle(ax,ay,az,bx,by,bz,cx,cy,cz) {
    const r=ay/(ay-by), s=ay/(ay-cy);
    const x=ax+r*(bx-ax), z=az+r*(bz-az), u=ax+s*(cx-ax), v=az+s*(cz-az);
    recordCuts(x,z,u,v,false);
    recordCuts(z,x,v,u,true);
  }
  // Rasterise the ground over every square that may hold or reach the line.
  const raster = new Int32Array(128*128).fill(-1);
  let rasters = 0;
  for (let k=0;k<128*128;k++) if (crossing[k]) {
    const tx=k%128, tz=(k-tx)/128;
    for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++) {
      const u=tx+a, v=tz+b;
      if (u<0 || v<0 || u>=128 || v>=128) continue;
      const n=u+128*v;
      if (raster[n]<0 && (wanted[n] || crossing[n])) raster[n]=rasters++;
    }
  }
  const area = stride*stride;
  const height = new Float32Array(rasters*area).fill(-99), kinds = new Uint8Array(rasters*area);
  eachTriangle(meshes,(ax,ay,az,bx,by,bz,cx,cy,cz,kind) => {
    if (ay<-2 && by<-2 && cy<-2) return;
    if (kind!==3 && Math.min(ay,by,cy)<=0 && Math.max(ay,by,cy)>0) {
      if ((ay>0)===(by>0)) cutTriangle(cx,cy,cz,ax,ay,az,bx,by,bz);
      else if ((ay>0)===(cy>0)) cutTriangle(bx,by,bz,cx,cy,cz,ax,ay,az);
      else cutTriangle(ax,ay,az,bx,by,bz,cx,cy,cz);
    }
    const x0=Math.floor((Math.min(ax,bx,cx)+1)/tile), x1=Math.floor((Math.max(ax,bx,cx)+1)/tile);
    const z0=Math.floor((Math.min(az,bz,cz)+1)/tile), z1=Math.floor((Math.max(az,bz,cz)+1)/tile);
    for (let tz=z0-1;tz<=z1;tz++) for (let tx=x0-1;tx<=x1;tx++) {
      if (!inTable(tx,tz)) continue;
      const r=raster[slot(tx,tz)];
      if (r<0) continue;
      splat(ax,ay,az,bx,by,bz,cx,cy,cz,kind,tx*tile-1,tz*tile-1,stride,stride,height,kinds,r*area);
    }
  });
  mark('raster');
  yield;
  // Ground height anywhere: bilinear in a rasterised square, else its centre.
  function groundHeight(x,z) {
    const tx=Math.floor(x/tile), tz=Math.floor(z/tile);
    if (!inTable(tx,tz)) return -99;
    const r=raster[slot(tx,tz)];
    if (r<0) return centre[slot(tx,tz)];
    const fx=x-tx*tile+.5, fz=z-tz*tile+.5, i=Math.min(Math.floor(fx),stride-2), j=Math.min(Math.floor(fz),stride-2);
    const s=fx-i, t=fz-j, o=r*area+j*stride+i;
    return (height[o]*(1-s)+height[o+1]*s)*(1-t)+(height[o+stride]*(1-s)+height[o+stride+1]*s)*t;
  }
  const kindAt = (x,z) => {
    const tx=Math.floor(x/tile), tz=Math.floor(z/tile), r=inTable(tx,tz) ? raster[slot(tx,tz)] : -1;
    if (r<0) return 1;
    const i=Math.max(0,Math.min(stride-1,Math.round(x-tx*tile+.5))), j=Math.max(0,Math.min(stride-1,Math.round(z-tz*tile+.5)));
    return kinds[r*area+j*stride+i] || 1;
  };

  // Marching squares over the crossing squares. Each cell runs from one
  // sample to the next; square (tx,tz) owns cells 1 to 64 so neighbours
  // share none. Endpoints are named by the cell side they lie on, so runs
  // join across cells and squares. Land lies on the left of travel, so
  // (−dz,dx) points out to sea.
  const pieces = new Map();  // start side -> [end side, x0,z0, x1,z1]
  for (let k=0;k<128*128;k++) {
    if (!crossing[k] || raster[k]<0) continue;
    yield;
    const tx=k%128+origin[0], tz=Math.floor(k/128)+origin[1], base=raster[k]*area;
    for (let j=1;j<=64;j++) for (let i=1;i<=64;i++) {
      const o=base+j*stride+i;
      const h0=height[o], h1=height[o+1], h2=height[o+stride+1], h3=height[o+stride];
      const mask=(h0>0)|(h1>0)<<1|(h2>0)<<2|(h3>0)<<3;
      if (!mask || mask===15) continue;
      const h=[h0,h1,h2,h3], land=[h0>0,h1>0,h2>0,h3>0];
      const gx=tx*tile-1+i, gz=tz*tile-1+j;  // sample index of corner 0
      // Corners 0 (gx,gz), 1 (gx+1,gz), 2 (gx+1,gz+1), 3 (gx,gz+1); sides 0..3 between them.
      const X=[gx+.5,gx+1.5,gx+1.5,gx+.5], Z=[gz+.5,gz+.5,gz+1.5,gz+1.5];
      const names=[side(gx,gz,0),side(gx+1,gz,1),side(gx,gz+1,0),side(gx,gz,1)];
      const material=[kinds[o],kinds[o+1],kinds[o+stride+1],kinds[o+stride]];
      const point = e => {
        const a=e, b=(e+1)%4, cut=cuts.get(names[e]);
        // Preserve the smoothed contour at steep, overlapping rock.
        // Correct shallow toes where the error exceeds simplification.
        const linear=h[a]/(h[a]-h[b]), exact=e<2 ? cut : 1-cut;
        const shift=land[a] ? exact-linear : linear-exact;
        const shallow=material[land[a] ? a : b]!==3 && Math.max(h[a],h[b])<.25;
        const t=shallow && Number.isFinite(cut) && shift>.1 ? exact : linear;
        return [X[a]+(X[b]-X[a])*t, Z[a]+(Z[b]-Z[a])*t];
      };
      // Going round the cell (0,1,2,3 is counter-clockwise in x,z), an
      // entry side passes from sea to land and an exit side back to sea.
      // Travelling from entry to exit keeps land on the left.
      const entries=[], exits=[];
      for (let e=0;e<4;e++) {
        if (!land[e] && land[(e+1)%4]) entries.push(e);
        if (land[e] && !land[(e+1)%4]) exits.push(e);
      }
      // Saddles: the mean of the corners decides whether the lands join
      // through the middle, cutting off each sea corner instead.
      const joined = entries.length===2 && h[0]+h[1]+h[2]+h[3]>0;
      for (const e of entries) {
        let f=(e+1)%4;
        if (joined) f=(e+3)%4;
        else while (!exits.includes(f)) f=(f+1)%4;
        const p=point(e), q=point(f);
        pieces.set(names[e],[names[f],p[0],p[1],q[0],q[1]]);
      }
    }
  }
  mark('march');
  yield;
  // Join the pieces into runs and simplify them.
  const runs = [];
  const used = new Set();
  const heads = new Set(pieces.keys());
  for (const [, [end]] of pieces) heads.delete(end);
  const follow = start => {
    const points=[];
    let at=start;
    while (pieces.has(at) && !used.has(at)) {
      used.add(at);
      const [end,x0,z0,x1,z1]=pieces.get(at);
      if (!points.length) points.push([x0,z0]);
      points.push([x1,z1]);
      at=end;
    }
    if (points.length>1) runs.push(simplify(points,.1,16));
  };
  for (const start of heads) follow(start);
  for (const start of pieces.keys()) if (!used.has(start)) follow(start);

  mark('chain');
  yield;
  // Edges with land on the left: rock from the slope just inland and the
  // mapped beaches, limestone blocks always rock.
  const surface = {}, edges = [];
  for (const run of runs)
    for (let n=1;n<run.length;n++) {
      const [x,z]=run[n-1], [u,v]=run[n], len=Math.hypot(u-x,v-z);
      if (len<1e-6) continue;
      const mx=(x+u)/2, mz=(z+v)/2, ix=(v-z)/len, iz=-(u-x)/len;  // inland unit
      const kind=kindAt(mx+ix*.6,mz+iz*.6);
      // The shore's slope over the first metres and a little further in:
      // a steep last step on an otherwise gentle shore counts for less.
      const near=Math.max(groundHeight(mx+ix*1.5,mz+iz*1.5)/1.5,groundHeight(mx+ix*4,mz+iz*4)/4);
      const slope=.65*near+.35*Math.max(0,groundHeight(mx+ix*9,mz+iz*9)/9);
      let rock;
      if (kind===3) rock=1;
      else if (kind===2) rock=T.MathUtils.smoothstep(slope,.16,.5);
      else {
        // Surface codes from the ground bake: 3 beach, 4 waterline, 5 shore,
        // 9 cut rock. Flat ground at the water is a shelf whatever its code.
        groundAt(mx+ix*2.5,mz+iz*2.5,surface);
        const code=surface.code;
        rock = code===3 ? .5*T.MathUtils.smoothstep(slope,.3,.8)
             : code===4 || code===5 ? T.MathUtils.smoothstep(slope,.2,.65)
             : code===9 ? Math.max(.6,T.MathUtils.smoothstep(slope,.12,.45))
             : T.MathUtils.smoothstep(slope,.14,.5);
        // A quay or wall at the water is rock to the sea, whatever it is coded.
        rock=Math.max(rock,T.MathUtils.smoothstep(near,1.,1.8));
      }
      edges.push([[x,z],[u,v],rock,len,mx,mz,-ix,-iz]);
    }

  // Rock varies edge by edge. Average along the coast.
  const along = (values,radius) => {
    const cells = new Map(), cell = k => Math.floor(k/radius);
    edges.forEach((e,i) => {
      const id = cell(e[4])*65536+cell(e[5]);
      if (!cells.has(id)) cells.set(id,[]);
      cells.get(id).push(i);
    });
    return edges.map((e,i) => {
      let sum = 0, weight = 0;
      for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++)
        for (const j of cells.get((cell(e[4])+a)*65536+cell(e[5])+b) ?? []) {
          const r2 = ((edges[j][4]-e[4])**2+(edges[j][5]-e[5])**2)/(radius*radius);
          if (r2>=1) continue;
          const w = (edges[j][3]+.1)*(1-r2);
          sum += w*values[j]; weight += w;
        }
      return weight ? sum/weight : values[i];
    });
  };
  const rocks = along(edges.map(e => e[2]),9);
  // Exposure: the share of points on arcs out to 120 m in front of each
  // edge that are open sea. Bays and harbours come out sheltered.
  const open = edges.map(([a,b,,len,x,z,sx,sz]) => {
    const tx=(b[0]-a[0])/len, tz=(b[1]-a[1])/len;
    let sea = 0, count = 0;
    for (const r of [15,30,60,120])
      for (let angle=-1.2;angle<=1.21;angle+=.6) {
        const c=Math.cos(angle), s=Math.sin(angle);
        sea += groundHeight(x+r*(sx*c+tx*s),z+r*(sz*c+tz*s))<=0 ? 1 : 0;
        count++;
      }
    return T.MathUtils.smoothstep(sea/count,.4,.95);
  });
  const exposure = along(open,25);
  // Where crests throw spray: rocky, exposed waterline near the route, one
  // anchor every 2 to 4 m along it. x, z, seaward x, z, rock, exposure.
  const spray=[];
  let carry=0, seed=91;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  edges.forEach(([[x,z],[u,v],,len,,,sx,sz],i)=>{
    const rock=rocks[i], openness=exposure[i];
    if (rock<.5 || openness<.3) {carry=0; return;}
    let at=carry;
    for (; at<len; at+=2+2*random()) {const f=at/len; spray.push(x+(u-x)*f,z+(v-z)*f,sx,sz,rock,openness);}
    carry=at-len;
  });

  mark('edges');
  yield;
  // Distance to the nearest edge, page by page: exactly on each texel to
  // the reach of the fine channel, and on a 4 m lattice beyond it, which
  // also carries a smooth blend of the edges' rock and exposure so nothing
  // steps where the nearest edge changes.
  const data = new Uint8Array(size*size*4);
  const pageOf = new Int32Array(128*128).fill(-1);
  let pages = 0;
  // The atlas ends at row 1987. Pack 10x10 patches in the spare rows,
  // one per page (8 m centres plus a one-texel border on all sides).
  // Keep the distance channels intact for boats, spray and wet ground.
  const best = [], blend = [], near = fine+1.5;
  const lattice = 18, spacing = 4;  // samples at 64 tx − 2 + 4k, k = 0..17
  function page(k) {
    if (pageOf[k]<0) {
      if (pages>=columns*rows) throw Error('Coast exceeds shore atlas');
      pageOf[k]=pages++;
      best.push(new Float32Array(area).fill(Infinity));
      const sums=new Float32Array(lattice*lattice*4);
      for (let i=3;i<sums.length;i+=4) sums[i]=Infinity;
      blend.push(sums);
    }
    return pageOf[k];
  }
  for (const [index,[a,b,,len,mx,mz,sx,sz]] of edges.entries()) {
    if (!(index&63)) yield;
    const [x,z]=a, [u,v]=b, dx=u-x, dz=v-z, len2=len*len;
    // Even a rock-lined cove can have a shallow toe. Test the actual
    // bank independently of the alongshore average used for foam.
    const rise=groundHeight(mx-1.5*sx,mz-1.5*sz);
    const flat=rise>0 && rise<.09;
    const bed=groundHeight(mx+sx,mz+sz);
    const shallow=bed<=0 && bed>-.35;
    const rock=rocks[index], openness=exposure[index], far=reach+spacing;
    const left=Math.min(x,u)-far, right=Math.max(x,u)+far;
    const top=Math.min(z,v)-far, bottom=Math.max(z,v)+far;
    for (let tz=Math.floor((top+2)/tile)-1;tz<=Math.floor((bottom+2)/tile);tz++)
      for (let tx=Math.floor((left+2)/tile)-1;tx<=Math.floor((right+2)/tile);tx++) {
        if (!inTable(tx,tz)) continue;
        const k=slot(tx,tz);
        if (!wanted[k]) continue;
        // The lattice and its blend.
        const lx=tx*tile-2, lz=tz*tile-2;
        let p=pageOf[k], sums=p<0 ? null : blend[p];
        const i0=Math.max(0,Math.ceil((left-lx)/spacing)), i1=Math.min(lattice-1,Math.floor((right-lx)/spacing));
        const j0=Math.max(0,Math.ceil((top-lz)/spacing)), j1=Math.min(lattice-1,Math.floor((bottom-lz)/spacing));
        for (let j=j0;j<=j1;j++) for (let i=i0;i<=i1;i++) {
          const px=lx+spacing*i-x, pz=lz+spacing*j-z;
          let f=(px*dx+pz*dz)/len2;
          f=f<0 ? 0 : f>1 ? 1 : f;
          const ex=px-f*dx, ez=pz-f*dz, d2=ex*ex+ez*ez;
          if (d2>far*far) continue;
          const d=Math.sqrt(d2);
          if (!sums) {
            if (d>reach) continue;
            p=page(k); sums=blend[p];
          }
          const w=Math.min(len,2+d)/(1+(d/5)**3), o=4*(j*lattice+i);
          sums[o]+=w; sums[o+1]+=w*rock; sums[o+2]+=w*openness;
          if (d<sums[o+3]) sums[o+3]=d;
        }
        if (p<0) continue;
        // A Low triangle can reach well beyond the flat itself. Include
        // its neighbours and taper out over another 11 metres.
        if (flat || shallow) {
          const base=maskBase(p);
          for (let j=0;j<10;j++) for (let i=0;i<10;i++) {
            const px=tx*tile-4+8*i-x, pz=tz*tile-4+8*j-z;
            const f=Math.max(0,Math.min(1,(px*dx+pz*dz)/len2));
            const d2=(px-f*dx)**2+(pz-f*dz)**2;
            if (d2>=26*26) continue;
            const o=4*(base+j*size+i);
            const weight=Math.round(255*(1-T.MathUtils.smoothstep(d2,15*15,26*26)));
            if (flat) data[o]=Math.max(data[o],weight);
            if (shallow) data[o+1]=Math.max(data[o+1],weight);
          }
        }
        // Exact distances on the page's own texels near the line.
        const x0=tx*tile-1, z0=tz*tile-1, row=best[p], limit=near*near;
        for (let j=Math.max(0,Math.ceil(Math.min(z,v)-near-z0-.5));j<=Math.min(stride-1,Math.floor(Math.max(z,v)+near-z0-.5));j++) {
          const pz=z0+j+.5-z;
          let t0=0, t1=1;
          if (Math.abs(dz)>1e-9) {
            t0=(pz-near)/dz; t1=(pz+near)/dz;
            if (t0>t1) [t0,t1]=[t1,t0];
            if (t0>1 || t1<0) continue;
            t0=Math.max(t0,0); t1=Math.min(t1,1);
          } else if (Math.abs(pz)>near) continue;
          const from=Math.max(0,Math.ceil(x+Math.min(t0*dx,t1*dx)-near-x0-.5));
          const to=Math.min(stride-1,Math.floor(x+Math.max(t0*dx,t1*dx)+near-x0-.5));
          const o=j*stride;
          for (let i=from;i<=to;i++) {
            const px=x0+i+.5-x;
            let f=(px*dx+pz*dz)/len2;
            f=f<0 ? 0 : f>1 ? 1 : f;
            const ex=px-f*dx, ez=pz-f*dz, d2=ex*ex+ez*ez;
            if (d2<=limit && d2<row[o+i]) row[o+i]=d2;
          }
        }
      }
  }

  mark('paint');
  yield;
  // Quantise. The sign is the ground's own: land wherever it stands above
  // the sea, sampled at the texel itself, so no edge can paint land into
  // open water or water onto a hill.
  const fineScale=127/fine, coarseScale=127/coarse;
  let landFlags=0;
  for (let k=0;k<128*128;k++) {
    const tx=k%128+origin[0], tz=Math.floor(k/128)+origin[1], p=pageOf[k];
    if (p<0) {
      if (centre[k]>0) {data[4*k+2]=255; landFlags++;}
      continue;
    }
    data[4*k]=p%columns;
    data[4*k+1]=Math.floor(p/columns)+1;
    const base=(8+Math.floor(p/columns)*stride)*size+(p%columns)*stride;
    const r=raster[k], dist=best[p], sums=blend[p];
    // Normalise the lattice once: rock, exposure, distance, weight.
    const norm=new Float32Array(lattice*lattice*4);
    for (let q=0;q<norm.length;q+=4) {
      const w=sums[q];
      norm[q]=w ? sums[q+1]/w : 0; norm[q+1]=w ? sums[q+2]/w : 0;
      norm[q+2]=Math.min(sums[q+3],reach); norm[q+3]=w ? 1 : 0;
    }
    for (let j=0;j<stride;j++) {
      const z=tz*tile-1+j+.5, fz=(z-(tz*tile-2))/spacing, b=Math.min(lattice-2,Math.floor(fz)), t=fz-b;
      for (let i=0;i<stride;i++) {
        const x=tx*tile-1+i+.5;
        const h = r>=0 ? height[r*area+j*stride+i] : groundHeight(x,z);
        // Bilinear from the 4 m lattice.
        const fx=(x-(tx*tile-2))/spacing, a=Math.min(lattice-2,Math.floor(fx)), s=fx-a;
        const q0=4*(b*lattice+a), q1=q0+4, q2=q0+4*lattice, q3=q2+4;
        const w0=(1-s)*(1-t)*norm[q0+3], w1=s*(1-t)*norm[q1+3], w2=(1-s)*t*norm[q2+3], w3=s*t*norm[q3+3];
        const w=w0+w1+w2+w3;
        const far=(1-s)*(1-t)*norm[q0+2]+s*(1-t)*norm[q1+2]+(1-s)*t*norm[q2+2]+s*t*norm[q3+2];
        const exact=dist[j*stride+i];
        const d=(h>0 ? -1 : 1)*Math.min(exact<Infinity ? Math.sqrt(exact) : Math.max(far,near),reach);
        // Rounding a low dry texel towards zero can bury the filtered
        // rim during drawdown. Round its land distance up within the
        // first two fine steps (19 cm). Keep the swell channel unbiased.
        const toe=h>0 && h<.25 && d*fineScale>-2;
        const fr=toe ? Math.floor(128+d*fineScale) : Math.round(128+d*fineScale);
        const cr=Math.round(128+d*coarseScale);
        const o=4*((base+j*size+i));
        data[o]=fr<1 ? 1 : fr>255 ? 255 : fr;
        data[o+1]=cr<1 ? 1 : cr>255 ? 255 : cr;
        data[o+2]=w ? Math.round(255*(w0*norm[q0]+w1*norm[q1]+w2*norm[q2]+w3*norm[q3])/w) : 153;
        data[o+3]=w ? Math.round(255*(w0*norm[q0+1]+w1*norm[q1+1]+w2*norm[q2+1]+w3*norm[q3+1])/w) : 204;
      }
    }
  }
  mark('quantise');
  yield;
  return {data,pageOf,spray,pages,edges:edges.length,rasters,landFlags};
}
// Where each page's 10x10 mask patch starts, in texels.
const maskBase = p => (8+rows*stride+10*Math.floor(p/204))*size+10*(p%204);
function shoreTexture({data,pageOf,spray,pages,edges,rasters,landFlags}) {
  const map=new T.DataTexture(data,size,size,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  // Coarse signed distance at a point, nearest texel, for load-time use.
  const distance = (x,z) => {
    const tx=Math.floor(x/tile), tz=Math.floor(z/tile);
    if (!inTable(tx,tz)) return reach;
    const k=slot(tx,tz), p=pageOf[k];
    if (p<0) return data[4*k+2] ? -reach : reach;
    const i=Math.min(stride-1,Math.floor(x-tx*tile+1)), j=Math.min(stride-1,Math.floor(z-tz*tile+1));
    return (data[4*((8+Math.floor(p/columns)*stride+j)*size+(p%columns)*stride+i)+1]-128)*coarse/127;
  };
  // Bilinear distance, rock, exposure, low bank and shallow bed,
  // matching the shader for CPU wave queries and tests.
  const sample = (x,z) => {
    const tx=Math.floor(x/tile), tz=Math.floor(z/tile);
    if (!inTable(tx,tz)) return [reach,.6,.8,0,0];
    const k=slot(tx,tz), p=pageOf[k];
    if (p<0) return [data[4*k+2] ? -reach : reach,.6,.8,0,0];
    const u=x-tx*tile+1-.5, v=z-tz*tile+1-.5, i=Math.max(0,Math.min(stride-2,Math.floor(u))), j=Math.max(0,Math.min(stride-2,Math.floor(v)));
    const s=Math.min(1,Math.max(0,u-i)), t=Math.min(1,Math.max(0,v-j)), base=(8+Math.floor(p/columns)*stride)*size+(p%columns)*stride;
    const at=(c,a,b)=>data[4*(base+(j+b)*size+i+a)+c];
    const f=c=>(at(c,0,0)*(1-s)+at(c,1,0)*s)*(1-t)+(at(c,0,1)*(1-s)+at(c,1,1)*s)*t;
    const far=(f(1)-128)*coarse/127, near=(f(0)-128)*fine/127, w=T.MathUtils.smoothstep(Math.abs(far),9,11);
    const a=(x-tx*tile+4)/8, b=(z-tz*tile+4)/8, col=Math.floor(a), row=Math.floor(b);
    const o=4*(maskBase(p)+col+row*size);
    const line=k=>mix(data[k],data[k+4],a-col);
    const mask=k=>mix(line(k),line(k+4*size),b-row)/255;
    return [near+(far-near)*w,f(2)/255,f(3)/255,mask(o),mask(o+1)];
  };
  // Edges on the outer bake boundary can lack a stored waterline.
  // Emit spray only where the actual filtered shore supports it.
  let kept=0;
  for (let i=0;i<spray.length;i+=6) {
    if (Math.abs(sample(spray[i],spray[i+1])[0])>.5) continue;
    for (let j=0;j<6;j++) spray[kept++]=spray[i+j];
  }
  spray.length=kept;
  Object.assign(map.userData,{pages,edges,rasters,landFlags,distance,sample,spray:Float32Array.from(spray)});
  return map;
}

// Light the foam and the sea bed as daylight.js lights the land: its
// preset's direct light (colour times power) on faces toward the sun and
// its sky irradiance everywhere, both linear (aegean() copies them from
// the light cycle's state when it changes). Diffuse: albedo over pi.
const boatLighting = `
  uniform vec3 skyLight;
  vec3 lit(vec3 albedo, vec3 n) {
    return albedo*(sunLight*max(dot(n,solar),0.) + skyLight)*.3183;
  }
`;

// Tools/night.js patches these expressions in the shared sea and collar
// shaders. Boat materials have separate uniforms and use the live preset.
const lighting = `
  uniform float seaDusk;
  vec3 lit(vec3 albedo, vec3 n) {
    vec3 sunColor = mix(vec3(1.,.52,.25)*4.1, vec3(1.,.83,.63)*4.85, daylight);
    vec3 skyColor = mix(vec3(.66,.75,1.)*.96, vec3(.54,.72,1.)*1.06, daylight)*1.35;
    return albedo*(sunColor*max(dot(n,solar),0.) + skyColor)*.3183;
  }
  // Match part of the diffuse sky probe that lights wash on land.
  vec3 litFoam(float albedo, vec3 n) {
    return lit(vec3(albedo),n)*(1. + .55*seaDusk);
  }
`;

const coast = `
  uniform sampler2D shoreMap;
  // Signed metres to the waterline (sea positive), how rocky the shore
  // is, and how exposed it is to the open sea.
  vec3 shoreAt(vec2 p, out vec2 masks) {
    masks = vec2(0.);
    vec2 cell = floor(p/64.) - vec2(-64.,-96.);
    if (any(lessThan(cell,vec2(0.))) || any(greaterThanEqual(cell,vec2(128.)))) return vec3(42.,.6,.8);
    float id = dot(cell,vec2(1.,128.));
    vec4 entry = textureLod(shoreMap,(vec2(mod(id,2048.),floor(id/2048.))+.5)/2048.,0.);
    vec2 page = floor(entry.rg*255.+.5);
    if (page.y<.5) return vec3(entry.b>.5 ? -42. : 42.,.6,.8);
    vec2 uv = (page-vec2(0.,1.))*66. + vec2(1.,9.) + mod(p,64.);
    vec4 field = textureLod(shoreMap,uv/2048.,0.);
    float far = (field.g*255.-128.)*${(coarse/127).toFixed(6)};
    float index = page.x + ${columns}.*(page.y-1.);
    vec2 patchUV = vec2(mod(index,204.),floor(index/204.))*10. + vec2(1.,${9+rows*stride}.) + mod(p,64.)/8.;
    masks = textureLod(shoreMap,patchUV/2048.,0.).rg;
    return vec3(mix((field.r*255.-128.)*${(fine/127).toFixed(6)},far,smoothstep(9.,11.,abs(far))),field.ba);
  }
  vec3 shoreAt(vec2 p) {vec2 unused; return shoreAt(p,unused);}

  // A calm to breezy Saronic swell: about 4.2 s between crests.
  const float surfOmega = 1.5;
  // Synthetic beds from kind = (rock, exposure). Sand shelves at 1:11 on
  // open coast and more gently in sheltered bays; rock drops away.
  vec2 bedAt(vec2 kind) {return vec2(mix(.03,.55,kind.x),mix(mix(.04,.09,kind.y),.45,kind.x));}
  float depthAt(float d, vec2 kind) {vec2 b = bedAt(kind); return b.x + b.y*max(d,0.);}
  // Seconds for a crest to reach the waterline, from c = sqrt(g h) over
  // the linear bed. Waves slow, shorten and turn with the depth contours.
  float travel(float d, vec2 kind) {
    vec2 b = bedAt(kind);
    return 2.*(sqrt(9.81*(b.x+b.y*max(d,0.))) - sqrt(9.81*b.x))/(9.81*b.y);
  }
  // Cross swell bends the approach over sand. Refract back onto the
  // shared impact clock at the foot so spray and run-up stay in step.
  float approach(vec2 p, float d, float rock) {
    return (1.-rock)*smoothstep(0.,6.,d)
         * (1.05*sin(dot(p,vec2(.105,-.18))+.11*seconds)
          + .48*sin(dot(p,vec2(.29,.084))-.16*seconds));
  }
  // Crests reach the waterline whenever this passes a multiple of 2π.
  // Slow alongshore terms keep them from arriving everywhere at once.
  float surfPhase(vec2 p, float d, vec2 kind) {
    return surfOmega*(seconds + travel(d,kind)) + approach(p,d,kind.x)
         + 1.3*sin(dot(p,vec2(.021,-.013)) + .05*seconds)
         + .7*sin(dot(p,vec2(-.0061,.017)) - .031*seconds)
         + .35*sin(dot(p,vec2(.043,.029)) + .07*seconds)
         // Crests meet a shore obliquely and reach it progressively along
         // it, more so off rock where deep water runs to the foot.
         + mix(.55,1.5,kind.x)*sin(dot(p,vec2(.071,.043)))
         + mix(.3,.9,kind.x)*sin(dot(p,vec2(-.039,.118)) + 1.7)
         // Crossing short swells stagger the impact by up to half a second.
         // Keep less curvature over steep beds where travel time is short.
         + mix(1.,.38,kind.x)*(.52*sin(dot(p,vec2(.26,.32)) + .29*seconds)
                             + .28*sin(dot(p,vec2(-.49,.21)) - .41*seconds));
  }
  // Each crest keeps its own size on the way in; every fifth or so is larger.
  float surfSet(vec2 p, float crest) {
    return .74 + .26*sin(crest*.21 + dot(p,vec2(.0093,.0141)));
  }
  // Crest-to-trough height, shoaling until it breaks at 0.78 of the depth.
  // Sheltered water is calmer. breaking is the unbroken height over that limit.
  float surfHeight(vec2 p, float d, vec2 kind, float phase, out float breaking) {
    float h = depthAt(d,kind);
    float shoal = .36*mix(.35,1.15,kind.y)*surfSet(p,phase)*pow(2.5/max(h,.03),.25);
    breaking = shoal/(.78*h);
    return min(shoal,.78*h);
  }
  // Peaked crests with a steep front face, normalised to zero mean.
  // slope is d(shape)/d(phase).
  float surfShape(float phase, float breaking, out float slope) {
    float s = clamp(1.3*(breaking-.5),0.,.85), k = 1. + 2.*clamp(breaking-.45,0.,1.);
    float w = phase - s*(1.-cos(phase));
    float c = max(.5+.5*cos(w),0.);
    slope = -k*pow(max(c,1e-4),k-1.)*.5*sin(w)*(1.-s*sin(phase));
    return pow(c,k) - .5*pow(k,-.42);
  }
`;

// The sea's surface for any shader: seaLevel(p) is the height of the drawn
// sea at world (x, z) = p as seen from this camera (bands the grid cannot
// carry are retired with range exactly as the sea mesh does), and
// seaNormal(p) its unit normal. Needs the uniforms seconds and shoreMap
// (update.sea.uniforms). Exported for floating things such as boats.
export const seaSurface = `
  uniform float seconds;
  ${waves}
  ${coast}
  // Height of the sea at p, seen from range metres away.
  float seaHeight(vec2 p, float range) {
    vec2 masks;
    vec3 bank = shoreAt(p,masks);
    float d = bank.x, rock = bank.y;
    vec2 kind = bank.yz;
    vec4 crossPhase;
    vec4 c = cos(phaseAt(p,crossPhase));
    // Retire displacement before the grid can undersample each band.
    vec4 weight = 1. - smoothstep(vec4(94.,68.,39.,21.),
                                 vec4(161.,117.,80.,53.),vec4(range));
    // The wind sea gives way to the shore-bound swell over the shelf.
    // Off rock the water is deep almost at once and keeps its chop.
    // Off rock some chop slaps right up to the foot.
    float open = max(smoothstep(mix(1.5,.5,rock),mix(34.,9.,rock),d),.35*smoothstep(.35,.8,rock)*smoothstep(0.,1.5,d));
    float height = open*dot(amplitude*weight, c + .105*(2.*c*c - 1.));
    float detail = 1. - smoothstep(70.,170.,range);
    if (d < 40. && d > -3.) {
      float phase = surfPhase(p,d,kind), breaking, slope;
      float surf = surfHeight(p,d,kind,phase,breaking);
      surf *= surfShape(phase,breaking,slope);
      height += (1.-smoothstep(28.,40.,d))*detail*surf;
      // Carry the broken wave through the depth limit as a bore. Follow
      // the foam's crest clock to the foot, then delay the thin inland
      // tongue. On rock the surge piles up and falls back faster.
      if (d < 2.) {
        float hard = smoothstep(.15,.95,rock);
        float clock = phase + min(d,0.)*mix(1.1,.4,hard);
        float age = fract(clock/6.2832 + .16) - .16;
        float set = surfSet(p,clock-age*6.2832);
        float pulse = smoothstep(-.13,.035,age)*(1.-smoothstep(.055,mix(.64,.42,hard),age));
        float surge = mix(.18,.41,hard)*mix(.55,1.,kind.y)*set;
        float heel = mix(.056,surge,smoothstep(-.42*hard,.36-.28*hard,d));
        float bore = .009 + heel*pulse;
        height = mix(height,bore,detail*(1.-smoothstep(.25,2.,d)))*smoothstep(-1.5,-.65,d);
      }
    }
    // Leave a shallow cushion over the foot even at low tide. Allow a
    // coarse cell to straddle the line without pulling the lip underwater.
    // Retire short breakers before sparse triangles can span both the
    // peak and dry land. Retire the buried skirt before the breakers:
    // at stride 3 one inland corner can pull down a whole beach.
    // Widen the level shelf offshore as the outer cells stretch.
    // A centimetre of interpolation error can move a flat beach by
    // metres. Keep the extra displacement range on steep banks.
    // Where a few centimetres move contact by metres, settle the
    // stretched grid before it can bridge the skirt and a crest.
    float coarse = max(smoothstep(42.,70.+35.*rock,range),.97*masks.x*smoothstep(23.,40.,range));
    float spacing = 2. + .00048*range*range;
    // Submerged shelves can be nearly level even beneath steep rock.
    // Limit drawdown over the first two metres, then recover full chop.
    float floorLevel = .009 - mix(.16,.04,masks.y*(1.-smoothstep(2.,5.,d)))*max(d,0.);
    float gap = max(.035-abs(height-floorLevel),0.);
    height = max(height,floorLevel) + .25*gap*gap/.035;
    float limit = .066 + .22*smoothstep(-.44,.28,d) + .33*smoothstep(.1,.65,d) + ${SEA_LIFT.toFixed(2)}*seaWeather.w*smoothstep(1.,8.,d);
    height = min(height,limit) - .3*max(0.,-d-spacing)*(1.-smoothstep(48.,78.,range));
    float shelf = min(3.*spacing,29.);
    height = mix(height,.03,coarse*(1.-smoothstep(shelf,min(40.,5.*spacing+6.),d)));
    // Once every wave band is retired, even a small slope between
    // offshore and buried vertices can move contact by metres on flats.
    return mix(height,.03,smoothstep(85.,165.,range));
  }
  float seaLevel(vec2 p) {return seaHeight(p,length(p - cameraPosition.xz));}
  vec3 seaNormal(vec2 p) {
    float range = length(p - cameraPosition.xz), e = .35;
    float dx = seaHeight(p+vec2(e,0.),range) - seaHeight(p-vec2(e,0.),range);
    float dz = seaHeight(p+vec2(0.,e),range) - seaHeight(p-vec2(0.,e),range);
    return normalize(vec3(-dx,2.*e,-dz));
  }
`;

// The same surface on the CPU, term for term, from the baked field's
// sample(x, z) (shoreField(...).userData.sample). range is the distance
// from the camera, as in the shader (0 keeps every band). Metres.
const smooth = (a,b,x) => {const t=Math.min(1,Math.max(0,(x-a)/(b-a))); return t*t*(3-2*t);};
const mix = (a,b,t) => a+(b-a)*t;
const W = {kx:[.202,-.237,.697,-.302], kz:[-.184,-.381,-.362,-1.221], amplitude:[.23,.145,.095,.045],
  bendX:[.074,.12,-.103,.331], bendZ:[.076,-.078,-.19,-.081], bend:[1.42,1.31,1.65,1.53],
  cross:[.19,-.25,.37,.49], omega:[1.637,2.099,2.778,3.512], near:[94,68,39,21], far:[161,117,80,53]};
// Shared by the CPU surface and the spray contact sweep.
export function shorePhase(x,z,t,rock) {
  return 1.5*t
      +1.3*Math.sin(.021*x-.013*z+.05*t)+.7*Math.sin(-.0061*x+.017*z-.031*t)+.35*Math.sin(.043*x+.029*z+.07*t)
      +mix(.55,1.5,rock)*Math.sin(.071*x+.043*z)+mix(.3,.9,rock)*Math.sin(-.039*x+.118*z+1.7)
      +mix(1,.38,rock)*(.52*Math.sin(.26*x+.32*z+.29*t)+.28*Math.sin(-.49*x+.21*z-.41*t));
}

export function seaLevel(sample,x,z,seconds,range=0) {
  const [d,rock,exposure,flat=0,shallow=0]=sample(x,z), t=seconds;
  let sum=0;
  for (let i=0;i<4;i++) {
    const cross=W.bendX[i]*x+W.bendZ[i]*z-t*W.cross[i];
    const c=Math.cos(W.kx[i]*x+W.kz[i]*z-t*W.omega[i]+W.bend[i]*Math.sin(cross));
    sum+=W.amplitude[i]*seaScale()*(1-smooth(W.near[i],W.far[i],range))*(c+.105*(2*c*c-1));
  }
  const open=Math.max(smooth(mix(1.5,.5,rock),mix(34,9,rock),d),.35*smooth(.35,.8,rock)*smooth(0,1.5,d));
  let height=open*sum;
  if (d<40 && d>-3) {
    const bx=mix(.03,.55,rock), by=mix(mix(.04,.09,exposure),.45,rock), h=bx+by*Math.max(d,0);
    const travel=2*(Math.sqrt(9.81*h)-Math.sqrt(9.81*bx))/(9.81*by);
    const approach=(1-rock)*smooth(0,6,d)*(1.05*Math.sin(.105*x-.18*z+.11*t)+.48*Math.sin(.29*x+.084*z-.16*t));
    const phase=shorePhase(x,z,t,rock)+1.5*travel+approach;
    const set=.74+.26*Math.sin(phase*.21+.0093*x+.0141*z);
    const shoal=.36*mix(.35,1.15,exposure)*set*Math.pow(2.5/Math.max(h,.03),.25);
    const breaking=shoal/(.78*h), height0=Math.min(shoal,.78*h);
    const sk=Math.min(.85,Math.max(0,1.3*(breaking-.5))), k=1+2*Math.min(1,Math.max(0,breaking-.45));
    const w=phase-sk*(1-Math.cos(phase)), c=.5+.5*Math.cos(w);
    height+=(1-smooth(28,40,d))*(1-smooth(70,170,range))*height0*(Math.pow(c,k)-.5*Math.pow(k,-.42));
    if (d<2) {
      const hard=smooth(.15,.95,rock), clock=phase+Math.min(d,0)*mix(1.1,.4,hard);
      const age=clock/6.2832-Math.floor(clock/6.2832+.16);
      const strength=.74+.26*Math.sin((clock-age*6.2832)*.21+.0093*x+.0141*z);
      const pulse=smooth(-.13,.035,age)*(1-smooth(.055,mix(.64,.42,hard),age));
      const surge=mix(.18,.41,hard)*mix(.55,1,exposure)*strength;
      const heel=mix(.056,surge,smooth(-.42*hard,.36-.28*hard,d));
      const bore=.009+heel*pulse;
      height=mix(height,bore,(1-smooth(70,170,range))*(1-smooth(.25,2,d)))*smooth(-1.5,-.65,d);
    }
  }
  const coarse=Math.max(smooth(42,70+35*rock,range),.97*flat*smooth(23,40,range)), spacing=2+.00048*range*range;
  const floor=.009-mix(.16,.04,shallow*(1-smooth(2,5,d)))*Math.max(d,0), gap=Math.max(.035-Math.abs(height-floor),0);
  height=Math.max(height,floor)+.25*gap*gap/.035;
  const limit=.066+.22*smooth(-.44,.28,d)+.33*smooth(.1,.65,d)+SEA_LIFT*seaWeather.value.w*smooth(1,8,d);
  height=Math.min(height,limit)-.3*Math.max(0,-d-spacing)*(1-smooth(48,78,range));
  height=mix(height,.03,coarse*(1-smooth(Math.min(3*spacing,29),Math.min(40,5*spacing+6),d)));
  return mix(height,.03,smooth(85,165,range));
}
export function seaNormal(sample,x,z,seconds,range=0) {
  const e=.35, f=(u,v)=>seaLevel(sample,u,v,seconds,range);
  const dx=f(x+e,z)-f(x-e,z), dz=f(x,z+e)-f(x,z-e), l=Math.hypot(dx,2*e,dz);
  return [-dx/l,2*e/l,-dz/l];
}

const waterVertex = seaSurface + `
  vec3 seaRay() {
    // Subtract the eye's fractional grid address BEFORE stretching.
    // On wrapping, index i+6 gives exactly the old offset of i. Even
    // the shortest side has 123 samples to reach the distant horizon.
    vec2 i = position.xz - (mod(cameraPosition.xz*2.5+3.,6.)-3.);
    vec2 q = max(abs(i)-56.,0.);
    vec2 offset = sign(i)*min(vec2(9500.),0.4*abs(i)+.28*q*q/max(vec2(.13),123.13-abs(i)));
    float height = seaHeight(cameraPosition.xz + offset,length(offset));
    return vec3(offset.x,height-cameraPosition.y,offset.y);
  }
`;

const water = `
  ${coast}
  ${waves}
  ${lighting}
  vec2 slope(vec2 p) {
    return texture2D(wind,p/256.).rg * 2. - 1.;
  }

  vec3 shade() {
    vec3 d = finiteUnit(ray);
    vec2 p = (ray + cameraPosition).xz;
    float t = seconds;
    #ifdef SIMPLE_SEA
    // Keep displaced waves, the actual shoreline and the daylight cycle.
    // Two moving slope samples replace the layered surf and seabed shader.
    vec2 ripple = slope(p*.8 + t*vec2(.6,-.25)) + .45*slope(p*3.1 - t*vec2(.3,1.4));
    vec3 normal = normalize(vec3(.09*ripple.x,1.,.09*ripple.y));
    float shore = shoreAt(p).x;
    vec3 reflection = reflect(d,normal);
    float edge = 1.-clamp(-dot(d,normal),0.,1.);
    vec3 blue = mix(vec3(.04,.33,.32),vec3(.007,.069,.148),smoothstep(0.,32.,shore));
    blue = mix(blue,vec3(dot(blue,vec3(.2126,.7152,.0722))),clamp(.6*seaWeather.x + .3*seaWeather.w,0.,.85));
    vec3 surface = mix(blue*(1.+.22*ripple.x),gradient(max(0.,reflection.y),.5),.74*pow(edge,4.));
    surface += .35*sunLight*pow(clamp(dot(reflection,solar),0.,1.),95.)*(1.-seaWeather.x);
    surface = mix(surface,litFoam(.75,normal),1.-smoothstep(0.,.65+.28*ripple.y,abs(shore)));
    return mix(airlight(d),surface*(1.-.62*seaDusk),clearAir(length(ray),cameraPosition.y,0.));
    #else
    // Resolve the same slopes beyond the displaced mesh until individual
    // wavelengths become subpixel. Filter along each direction separately.
    vec4 crossPhase;
    vec4 phase = phaseAt(p,crossPhase);
    vec4 turn = bend*cos(crossPhase);
    vec4 resolved = 1. - smoothstep(vec4(.9), vec4(3.1), fwidth(phase));
    vec4 c = cos(phase);
    vec4 slopeWeight = amplitude*resolved*sin(phase)*(1.+.42*c);
    float peak = dot(resolved*c,vec4(.36,.27,.22,.15));
    vec2 q = mat2(.38,.925,-.925,.38)*p;
    // Broad gusts advect with the wind, curling and roughening the small waves.
    vec2 gust = slope(mat2(.069,.034,-.034,.069)*p - vec2(.16,-.21)*t);
    q += 1.9*gust;
    vec2 swell = slope(q*vec2(.44,.21) - vec2(.84,.13)*t);
    vec2 chop = slope((q + .42*swell)*vec2(2.3,.84) - vec2(2.1,-.43)*t);
    vec2 fine = slope(mat2(7.,2.,-4.,3.)*q - vec2(4.9,.74)*t);
    float rough = (1. + .46*gust.x)*(1. + .5*seaWeather.w);
    // Wind slicks and gusty patches hundreds of metres across break up the
    // repeating ripple maps and whitecaps when seen from above.
    float slick = smoothstep(.32,.68,.45*texture2D(wind,p*.000013+vec2(.0000021,-.0000013)*t).g
                                   + .55*texture2D(wind,mat2(.6,.8,-.8,.6)*p*.000047).r + .07*gust.x);
    // Wind rows: smooth streaks tens of metres apart and hundreds long,
    // laid down the wind and wandering with the gusts. From height they
    // break the even texture of the open sea into lanes.
    vec2 down = vec2(.6,-.8), across2 = vec2(.8,.6);
    float lane = texture2D(wind,vec2(dot(p,down)*.00011,dot(p,across2)*.0021+.25*gust.x)+vec2(.43,.17)).g;
    float rows = smoothstep(.56,.8,lane)*smoothstep(.2,.6,slick+.25);
    slick *= 1. - .55*rows;
    // The last degree below the horizon is a few pixels tall: lanes there would
    // draw broken dark and light lines along the sky's edge.
    float far = smoothstep(.03,.004,-d.y);
    slick = mix(slick,.25,far);
    vec2 tilt = rough*(.045*swell + .035*gust + .089*chop + .056*fine)*mix(.3,1.35,slick);
    slopeWeight *= mix(.62,1.22,slick);
    vec2 normalXZ = vec2(dot(kx + bendX*turn,slopeWeight),dot(kz + bendZ*turn,slopeWeight));

    // The shore-bound swell, its slope across the depth contours and the
    // white water it leaves after breaking.
    vec3 bank = shoreAt(p);
    float dist = bank.x, rock = bank.y, exposure = bank.z;
    vec2 kind = bank.yz;
    float open = max(smoothstep(mix(1.5,.5,rock),mix(34.,9.,rock),dist),.35*smoothstep(.35,.8,rock));
    normalXZ *= open;
    tilt *= mix(.35,1.,smoothstep(0.,6.,dist));
    float foam = 0., lip = 0., face = 0., depth = depthAt(dist,kind);
    float coastPhase = surfPhase(p,0.,kind);
    float surfPhaseHere = coastPhase + surfOmega*travel(dist,kind) + approach(p,dist,rock);
    // Contour normal from screen derivatives of the distance field.
    vec2 dx = dFdx(p), dy = dFdy(p);
    float det = dx.x*dy.y - dx.y*dy.x;
    vec2 across = vec2(dFdx(dist)*dy.y - dFdy(dist)*dx.y, dFdy(dist)*dx.x - dFdx(dist)*dy.x)/(abs(det)>1e-9 ? det : 1e-9);
    across /= max(length(across),.2);
    vec2 rippleUV=q*.035+.02*swell;
    vec2 rippleDx=dFdx(rippleUV),rippleDy=dFdy(rippleUV);
    vec2 distGrad=vec2(dFdx(dist),dFdy(dist));
    float sharp = (1. - smoothstep(.9,3.1,fwidth(surfPhaseHere)))*(1.-smoothstep(28.,40.,dist));
    if (dist < 40.) {
      float breaking, shapeSlope;
      float height = surfHeight(p,dist,kind,surfPhaseHere,breaking);
      surfShape(surfPhaseHere,breaking,shapeSlope);
      float rise = height*shapeSlope*surfOmega/sqrt(9.81*depth);
      normalXZ -= sharp*clamp(rise,-1.2,1.2)*across;
      // Wrap so the crest sits at zero, its front (shoreward) negative and
      // the water it has passed positive.
      float wrapped = mod(surfPhaseHere+3.1416,6.2832)-3.1416;
      float crest = surfPhaseHere - wrapped;
      float set = surfSet(p,crest);
      // Never project absolute world coordinates onto a changing
      // tangent: a tiny bend would jump hundreds of noise texels.
      // Stretch in contour distance, with fixed world drift along it.
      vec2 axis = vec2(.8,.6);
      float alongShore = dot(p,axis);
      vec2 shoreDx=vec2(dot(dx,axis),distGrad.x),shoreDy=vec2(dot(dy,axis),distGrad.y);
      #define FOAM_WIND(k,offset) textureGrad(wind,vec2(alongShore,dist)*k+offset,shoreDx*k,shoreDy*k)
      float streak = .6*FOAM_WIND(vec2(.0019,.034),vec2(.13,.71)).r
                   + .4*FOAM_WIND(vec2(.0061,.1),vec2(.52,.29)+.0013*t).g;
      #undef FOAM_WIND
      vec2 drift = p + vec2(.31*t,-.17*t);
      float bubbles = .5*textureGrad(wind,drift*.012,dx*.012,dy*.012).r + .3*textureGrad(wind,rippleUV,rippleDx,rippleDy).g + .2*textureGrad(wind,p*.0035,dx*.0035,dy*.0035).r;
      // Sample in both world axes so groups survive bends where the
      // streak axis is nearly perpendicular to the beach. Change the
      // seed only between crests, when lip and wake are both zero.
      float broken = smoothstep(.78,1.08,breaking)*(1.-smoothstep(26.,34.,dist));
      vec2 seed = vec2(.0391,.0517)*crest;
      vec2 groups = textureGrad(wind,p*.00064+seed,dx*.00064,dy*.00064).rg;
      vec2 patches = textureGrad(wind,p*.0021-seed,dx*.0021,dy*.0021).rg;
      float section = smoothstep(.23,.55,.55*groups.r+.45*patches.g+.19*(set-.74));
      // The steepening face before it spills, lit through from behind.
      face = smoothstep(.6,.9,breaking)*(1.-.6*broken)*smoothstep(-1.4,-.4,wrapped)*(1.-smoothstep(-.35,.05,wrapped))
           *(1.-smoothstep(26.,34.,dist))*section*smoothstep(.85,1.,set+.1*streak);
      // The spilling crest, then the bore it becomes, thinning to lace.
      float width = .28+.38*section+.79*groups.g+.23*(patches.g-.5);
      float front = (wrapped+.76*(patches.r-.5)+.45*(streak-.5))/width;
      lip = broken*section*smoothstep(-.64,-.13,front)*(1.-smoothstep(.0,.48,front));
      float trail = broken*smoothstep(-.22,.14,front)*(1.-smoothstep(.18,2.7,wrapped))
                  *(.25+.75*section)*(.45+.55*set);
      // Residual foam drifts in the surf zone between sets.
      float zone = smoothstep(.85,1.2,breaking)*(1.-smoothstep(8.,24.,dist));
      // The waterline: the bore runs out onto the land and leaves foam
      // that drains back with the water; on rock it bursts and churns.
      // Start compressing against the foot just before contact. Wrap
      // in the quiet interval so the wash cannot flash on at cycle zero.
      float arrival = fract(coastPhase/6.2832 + .1) - .1;
      float strength = surfSet(p,coastPhase - arrival*6.2832);
      float impact = smoothstep(-.095,.025,arrival)*(1.-smoothstep(.15,.83,arrival));
      #define SURF_WIND(uv,k) textureGrad(wind,uv,dx*k,dy*k)
      float clumps = SURF_WIND(p*.0013+vec2(.0,.00006)*t,.0013).g;
      float rimNoise = .65*SURF_WIND(p*.0021+vec2(.00002,-.000015)*t,.0021).r + .35*SURF_WIND(p*.0071,.0071).g;
      #undef SURF_WIND
      float reach = (.35 + 2.2*exposure*(1.-.6*rock))*(.6+.8*rimNoise)*strength;
      float rim = (1.-smoothstep(.0,reach*(1.-.75*smoothstep(.0,.6,arrival)),dist))
                *(.24+.76*impact)*smoothstep(.24,.62,rimNoise + .15*clumps);
      // A narrow slap then a broken fan of returning water. Keep the
      // strongest white at the impact and let blue show through the wash.
      float hard = smoothstep(.2,.6,rock);
      float spreadOut = .38 + (.85+2.6*exposure)*strength*smoothstep(-.03,.37,arrival);
      float churn = hard*impact*exp(-max(dist,0.)/spreadOut)
                  *(.42+.68*strength)*(.55+.55*exposure)*(.45+.8*clumps);
      // Water shows between the larger fans. As the wash recedes only
      // small islands of bubbles survive in the returning sheet.
      float fan = smoothstep(.24,.76,.55*clumps+.45*rimNoise);
      float slap = smoothstep(-.06,.04,arrival)*(1.-smoothstep(.19,.48,arrival));
      float wash = churn*(.29+.79*fan+slap*(.10+.56*fan)) + (.56-.19*hard)*rim;
      float froth = (.87+.22*hard)*lip + .47*trail*(.25+.94*fan) + .21*zone*fan;
      float density = min(.94, froth + wash);
      float grain = mix(.9*bubbles+.08,.24+.78*streak,lip*.78);
      foam = smoothstep(1.-density,1.36-density,grain);
      // Blend unresolved ripples towards partial coverage, so thin
      // crests cannot blink between white and empty in distant bays.
      foam = mix(min(1.,.11*zone+.46*wash+.32*lip),foam,sharp);
      // A broken tongue of white water rebounds offshore after impact.
      // Keep this in world metres even when the mesh can no longer
      // resolve a breaker. Both ends vanish before the crest clock wraps.
      float run = smoothstep(.015,.72,arrival);
      float radius = (.55+2.7*strength)*(.55+.85*fan)*(.7+.4*exposure);
      float backwash = abs(dist - radius*run + .74*(rimNoise-.5));
      float ribbon = 1.-smoothstep(.06,.45+.6*fan,backwash);
      float rebound = ribbon*smoothstep(-.04,.16,arrival)*(1.-smoothstep(.35,.89,arrival));
      // Between impacts let daylight show through the pool, leaving
      // isolated clumps instead of outlining every shoreline facet.
      // Keep the full contact band in dim light and at impact.
      float pool = 1.-smoothstep(.04,.5+1.05*fan+.35*impact,abs(dist));
      float lace = smoothstep(.26,.69,.65*bubbles+.35*rimNoise);
      pool *= mix(1.,.04+.36*fan*lace,daylight*(1.-impact));
      float water = max(pool*(.21+.23*impact+.34*lace),rebound*(.31+.55*lace));
      foam = max(foam,water*(.63+.37*hard));
      float toe = 1.-smoothstep(0.,.22+.26*rimNoise,dist);
      foam = max(foam,seaDusk*hard*toe*(.24+.42*fan+.28*bubbles));
    }
    normalXZ += vec2(.38*tilt.x+.925*tilt.y,-.925*tilt.x+.38*tilt.y);
    vec3 n = normalize(vec3(normalXZ.x,1.,normalXZ.y));
    vec3 reflected = reflect(d,n);
    float facing = exp(-3.2*(1.-dot(d,solar)));
    float h = max(0.,reflected.y);
    float grazing = 1.-clamp(-dot(d,n),0.,1.);
    // Light scattered back out of deep water, lit by the sky and sun.
    vec3 deep = mix(vec3(.009,.083,.116),vec3(.005,.112,.187),daylight);
    // The Saronic is a deep blue rather than cyan.
    deep *= mix(vec3(1.,.86,1.06),vec3(1.,.8,.95),daylight);
    vec3 deepBase = deep;
    deep *= max(.12,1.+.2*swell.x+.2*gust.y+.22*chop.y+.45*peak);
    // Shallow water: light crosses the depth twice to the bed and back.
    // Clear over sand, turquoise over the shelf, darker over rock and the
    // dark meadows of sea grass. The bed shelves at its own rate along the
    // coast, so the shallows widen and narrow rather than trace the line,
    // and it falls away steeply short of the field's 40 m reach.
    // Keep the shelf's mip gradients defined across the edge of the shallow pass.
    #define BED_WIND(M,offset) textureGrad(wind,(M)*p+offset,(M)*dx,(M)*dy)
    if (dist < 42.) {
      float shelf = .5 + .8*BED_WIND(.000049,vec2(.17,.61)).g + .5*BED_WIND(mat2(.8,.6,-.6,.8)*.00016,vec2(.4,.1)).r;
      vec2 bed = bedAt(kind);
      float seen = bed.x + bed.y*max(dist,0.)/shelf + .007*pow(max(dist-12.,0.),2.);
      // Meadows tens of metres across with ragged edges, rotated octaves
      // so no texel grid shows.
      float meadow = .5*BED_WIND(mat2(.8,.6,-.6,.8)*.00014,vec2(.3,.9)).r
                   + .3*BED_WIND(mat2(.28,-.96,.96,.28)*.00041,vec2(.7,.2)).g
                   + .2*BED_WIND(mat2(.6,-.8,.8,.6)*.0013,vec2(.1,.4)).r;
      float grass = smoothstep(.6,.66,meadow + .08*shelf - .06)*smoothstep(1.2,3.,seen);
      vec3 sand = mix(vec3(.39,.37,.3),vec3(.3,.29,.24),.5*rock);
      vec3 bedAlbedo = mix(mix(sand,vec3(.085,.09,.075),smoothstep(.45,.85,rock)),vec3(.03,.05,.028),grass*(1.-.4*rock));
      // Sand ripples focus the sun into a moving net of caustics.
      vec2 width = .011*(abs(dx)+abs(dy));
      float net = BED_WIND(.011,vec2(.0011,.0007)*t).r + BED_WIND(mat2(.8,.6,-.6,.8)*.011*1.21,-vec2(.0009,-.0012)*t).g;
      float caustic = smoothstep(1.05,1.4,net)*(1.-smoothstep(.25,.6,256.*(width.x+width.y)))*(1.-grass)*(1.-rock);
      #undef BED_WIND
      vec3 bedColor = lit(bedAlbedo,vec3(0.,1.,0.)) + .5*bedAlbedo*sunLight*max(solar.y,0.)*.3183*caustic*exp(-.8*seen);
      vec3 through = exp(-2.*max(seen,0.)*vec3(.42,.075,.05));
      vec3 scatter = lit(mix(vec3(.011,.09,.125),vec3(.007,.056,.084),rock),vec3(0.,1.,0.));
      vec3 shallow = bedColor*through + scatter*(1.-through)*(1.+.2*swell.x);
      // The open sea's light and dark streaks only show where the bed is lost.
      // Where the bed is lost also wanders with the shelf, so from height
      // the shallows are not a band of even width round the coast.
      float lost = max(max(smoothstep(30.,40.,dist),smoothstep(10.,34.,dist*(1.3-.38*shelf))),smoothstep(.25,.9,1.-through.g));
      deep = mix(shallow,mix(deepBase,deep,lost),lost);
      // Light through a steepening face and a spilling lip.
      deep += (.6*face + .4*lip)*lit(vec3(.02,.15,.12),solar);
    }

    // A bounded solar path. Retain a soft lobe as subpixel waves average away.
    float alignment = clamp(dot(reflected,solar),0.,1.);
    // At low sun the reflection breaks into brighter patches on wind ripples.
    float sunPath = mix(3.8 + 2.6*gust.y, 1., daylight);
    float glint = .30*pow(alignment,170.) + 1.6*pow(alignment,1700.);
    vec3 body = mix(vec3(1.,.51,.17),vec3(1.,.95,.82),daylight);

    // Toward the horizon one pixel spans hundreds of metres and the wind
    // map filters flat. Carry the lost slope variance of each wave band
    // into the reflection, above a floor for unmapped capillaries. By day
    // the floor is higher: the breeze keeps the sea from mirroring the pale
    // horizon in every trough, so it stays blue between the calm lanes.
    float range = length(ray);
    vec3 texels = .25*length(fwidth(p))*vec3(.3,1.6,6.);
    float variance = .0004 + .002*daylight + rough*rough*dot(texels*texels/(1.+texels*texels),vec3(.0015,.00264,.001045));
    variance += dot(1.-resolved*resolved,vec4(.001,.0011,.0014,.0008));
    // Slicks and wind rows are smoother: they mirror the sky more evenly.
    variance *= mix(.27,1.7,slick)*(1. - .45*far);
    // Unresolved facets tilt toward the eye. They raise the mirrored
    // sky above the horizon and keep grazing water short of a mirror.
    float incidence = min(1.,sqrt(pow(clamp(-dot(d,n),0.,1.),2.) + 6.*variance));
    float mirror = .02 + .98*pow(1.-incidence,5.);
    // Filter about .09 in sine elevation at the dusk horizon.
    // Sample above the horizon at grazing incidence so small
    // normal changes cannot switch a whole facet from blue to salmon.
    // Keep the actual slope variance for Fresnel and glitter below.
    // Average the facet with the mean water plane for the broad
    // twilight reflection. Filter its strength as well as its colour.
    float eye = clamp(-d.y,0.,1.);
    float planeWeight = .42*seaDusk;
    float skyHeight = sqrt(mix(h*h,eye*eye,planeWeight) + 2.6*variance + .0081*seaDusk);
    grazing = mix(grazing,1.-eye,planeWeight);
    vec3 up = normalize(vec3(reflected.x,skyHeight,reflected.z));
    float r = length(up - solar);
    // After sunset reduce body scatter and sky fill. Use the same
    // reflected sky as offshore so tilted facets above the bright
    // horizon band reflect the darker blue sky instead.
    // Rough water reflects only part of the narrow sunset band. Keep
    // the full warm airlight for the distant shoreline and horizon.
    float band = exp(-1.6*r*r)*(1. - .30*seaDusk);
    vec3 skyReflection = gradient(up.y,band);
    // With no direct sun, mute the turquoise return from the shelf
    // and open water at constant linear luminance before exposure.
    float scatterY = dot(deep,vec3(.2126,.7152,.0722));
    deep = mix(deep,.82*mix(deep,vec3(scatterY),.62),seaDusk);
    vec3 tint = mix(vec3(.205,.293,.385),vec3(.49,.30,.205),facing);
    tint = mix(tint,vec3(.19,.418,.64),daylight);
    if (seaDusk > .5) tint = .82*skyReflection;
    // Weather lane: under cloud the water loses its blue and turquoise.
    float seaGrey = clamp(.6*seaWeather.x + .3*seaWeather.w,0.,.85);
    deep = mix(deep,dot(deep,vec3(.2126,.7152,.0722))*vec3(.84,.98,1.04),seaGrey)*(1. - .25*seaWeather.w);
    tint = mix(tint,vec3(dot(tint,vec3(.2126,.7152,.0722))),seaGrey);
    vec3 color = mix(deep,tint, .78*pow(grazing,4.));
    // Filter the blue fill too. A facet tilted below the horizon
    // otherwise loses all its fill while its neighbours still see sky.
    h = mix(h,eye,planeWeight);
    color += vec3(.025,.045,.057)*smoothstep(.04,.44,h)*(1. - .24*seaDusk);
    color += body*glint*sunPath*(1.-foam)*(1.-seaWeather.x);
    // Keep the offshore water cooler than the haze above it.
    vec3 distant = mix(deep, skyReflection + (.6 - .3*seaDusk)*glow(r), mirror);
    if (seaDusk > .5) distant *= vec3(.87,.98,1.04);
    // Glitter from the share of facets that face halfway to the sun. A
    // low sun draws a narrow column that widens toward the viewer.
    vec3 halfway = finiteUnit(solar - d);
    float steep = max(halfway.y,.05);
    vec2 miss = halfway.xz/steep - n.xz/n.y;
    float facets = exp(-.5*dot(miss,miss)/variance)/(6.2832*variance);
    float glare = .02 + .98*pow(1.-clamp(-dot(d,halfway),0.,1.),5.);
    // The moon is a smaller disc: its path is narrower and sparser.
    float glitter = min(2.4, .0095*sunPath*glare*facets/(4.*pow(steep,4.)*(max(-d.y,0.) + 1.5*sqrt(variance))));
    glitter *= solar.y > -.02 ? 1. : 0.;
    distant += body*glitter*(1.-seaWeather.x);
    color = mix(color, distant, smoothstep(30.,260.,range));

    // Flecks of aerated water only where several crests run together.
    float breakingSea = open*smoothstep(.29 - .3*seaWeather.w,.81 - .22*seaWeather.w,peak + .27*gust.y)*mix(.08,.75,slick*slick)*(1. + 1.3*seaWeather.w);
    float fleck = breakingSea*smoothstep(.3,.75,.54*swell.y+.67*chop.x+.49*fine.y);
    vec3 white = litFoam(.82,n);
    color = mix(color,white,clamp(.03*breakingSea + .45*fleck,0.,1.));
    // Foam is lit, not luminous: grey at dusk, white by day.
    color = mix(color,white,foam);
    // The horizon is a soft edge: the last few pixels thin into its haze.
    return mix(airlight(d), color, clearAir(range,cameraPosition.y,0.)*(1.-.7*smoothstep(.016,.0,-d.y)));
    #endif
  }
`;

// play.js installs the existing ground detail after aegean() is created.
// Chain it once before the first probe capture. Use the same clock and
// shoreline as the sea: a sheet of wash runs up sand and drains back,
// leaving a darker wet band and foam lace; on rock the waterline rises,
// slaps and throws spray. Wetness lowers roughness, so the scene's own
// sun and sky give the glints.
const wash = `
  float bankFoam = 0.;
  // Compute gradients before either divergent shoreline test.
  vec2 bankDx=dFdx(bankPoint.xz), bankDy=dFdy(bankPoint.xz);
  #define BANK_WIND(uv,k) textureGrad(wind,uv,bankDx*k,bankDy*k)
  // Only ground near sea level pays for the shore lookups.
  if (bankPoint.y < 2.4) {
    vec3 bank = shoreAt(bankPoint.xz);
    float dist = bank.x, rock = bank.y, exposure = bank.z;
    vec2 kind = bank.yz;
    if (dist > -16.) {
      vec2 p = bankPoint.xz;
      float y = max(bankPoint.y,0.);
      vec2 grit = BANK_WIND(p*.012,.012).rg - .5;
      float lace = .55*BANK_WIND(p*.06+.07*seconds*vec2(.3,-.2),.06).r + .45*BANK_WIND(p*.15,.15).g;
      // Where in its period the swell is at this stretch of shore: 0 as a
      // crest reaches the waterline.
      float phase = surfPhase(p,0.,kind);
      float cycle = fract(phase/6.2832);
      float crest = phase - 6.2832*cycle;
      // How far up the shore this point lies, in units of the reach of the
      // largest wave of a set. On sand the swash runs another 2–4 m
      // beyond the sea mesh toe, measured on the smooth distance field so
      // large flat triangles do not facet the front. On rock and walls the
      // water rises instead, by about its height.
      float scale = mix(.55,1.,exposure);
      float steep = smoothstep(.56,.98,rock);
      float upward = scale*mix(1.10,1.59,steep), inland = scale*mix(5.65,1.65,steep);
      // Cusps and lobes along the beach, bigger on sand.
      float lobes = BANK_WIND(p*.0006,.0006).g + .5*BANK_WIND(p*.002+.02,.002).r - .75;
      // On a steep face the wet line runs down in streaks a hand to a metre wide.
      float runnels = BANK_WIND(p*vec2(.31,.29),vec2(.31,.29)).r + .5*BANK_WIND(p*.9,.9).g - .75;
      // A broken impact throws fingers up the face. Vary their height
      // over metres as well as cutting fine holes through the white.
      float fanHeight = mix(1.,.80+.46*smoothstep(-.24,.23,lobes),steep);
      float level = max(-dist/inland, y/upward)/fanHeight + .06*grit.x + (.37-.15*steep)*lobes + .18*steep*runnels;
      // Each wave rushes up quickly to its own reach, then drains slowly.
      // Horizontal swash scales with sqrt(wave height) on sand.
      // Keep impact on a vertical wall proportional to wave height.
      float reach0 = surfSet(p,crest);
      reach0 = mix(sqrt(reach0),reach0,steep);
      float edge = reach0*(cycle < .3 ? 1.-pow(1.-cycle/.3,2.) : pow(max(1.-(cycle-.3)/.7,0.),1.6));
      float sheet = (1. - smoothstep(edge-.08, edge+.035, level))*step(dist,.5);
      // Seconds since the water last left this point, over this wave and
      // the three before it: a glossy film for a few seconds, then a damp
      // darkening that dries off between the larger waves of a set.
      float period = 6.2832/surfOmega, since = 1e3;
      for (int k=0; k<4; k++) {
        float j = float(k), reach = surfSet(p,crest - 6.2832*j);
        reach = mix(sqrt(reach),reach,steep);
        float share = clamp(level/max(reach,.01),0.,1.);
        float left = .3 + .7*(1.-pow(share,.625));
        float ago = (j + cycle - left)*period;
        // Dampness fades at the high-water mark, including old sets.
        if (k>0 || cycle > left)
          since = min(since,ago+80.*smoothstep(reach-.04,reach+.105,level));
      }
      if (sheet > .5 || dist > 0.) since = 0.;
      float shine = exp(-since/mix(1.45,1.2,steep));
      float damp = max(exp(-since/mix(16.,30.,steep)),.5*(1.-smoothstep(.05,.6,level+.15*grit.y)));
      // Foam at the running edge, lace left behind as it drains.
      float rush = smoothstep(0.,.065,cycle)*(1.-smoothstep(.30,.66,cycle));
      float stretch = .6*BANK_WIND(p*.00045+.00003*seconds,.00045).g + .4*BANK_WIND(p*.0015,.0015).r;
      // Aerated tongues are thickest just behind the moving toe. Keep
      // holes through the sheet and let the last bubbles lag on retreat.
      float tongue = smoothstep(.25,.68,stretch+.46*grit.y);
      float front = 1.-smoothstep(.025,.12+.16*tongue,abs(level-edge+.072));
      float froth = rush*(.82+.28*reach0)*(.24+.76*tongue);
      // Keep a translucent sheet beneath the bank foam. Isolated
      // bright grains on the shaded wall otherwise read as gravel.
      float pores = mix(.24,1.,smoothstep(.19,.62,lace+.32*grit.x));
      float foam = froth*(front+.48*sheet)*pores;
      // As the film drains it leaves a lace of bubbles for a second or two.
      foam += (1.-sheet)*exp(-since/.9)*smoothstep(.7,.92,lace)*.8*step(.05,since)*(1.-steep);
      // Spray thrown up rock and walls just after each crest strikes.
      float strike = smoothstep(.0,.05,cycle)*(1.-smoothstep(.12,.38,cycle));
      // Bound the burst horizontally too: low ground behind a wall
      // can be several metres inland and still below the splash height.
      float splash = strike*reach0*rock*(1.-smoothstep(.35,1.65,-dist));
      float spray = splash*(1.-smoothstep(.22,(.45+1.41*reach0)*fanHeight,y - .45*grit.x));
      foam += spray*(.61+.68*tongue)*pores;
      foam = clamp(foam,0.,.95)*step(dist,.5)*(1.-smoothstep(2.12,2.4,y));
      // On steep rock only the foot holds dense bubbles. Let the wet
      // film climb higher, but drop the white fringe with the bore,
      // ahead of the draining sheet. Airborne spray is drawn separately.
      float slapHeight = .41*scale*reach0*(1.-smoothstep(.055,.42,cycle));
      float fringe = .10 + slapHeight*(.65+.55*tongue);
      foam *= 1.-steep*smoothstep(.55*fringe,fringe+.08,y);
      // Sheet water over the bed, then the wetting.
      float wet = max(damp,shine);
      diffuseColor.rgb *= mix(1.,mix(.68,.81,rock),wet*(.35+.65*shine));
      diffuseColor.rgb *= mix(vec3(1.),vec3(.76,.88,.92),sheet*.7);
      bankFoam = foam;
      roughnessFactor = mix(roughnessFactor,mix(.45,.55,rock),damp);
      roughnessFactor = mix(roughnessFactor,.28,shine*(1.-foam));
      roughnessFactor = mix(roughnessFactor,.18,sheet*(1.-foam));
    }
  }
  #undef BANK_WIND
`;

function wetGround(road,uniforms) {
  const seen = new Set();
  road.traverse(mesh=>{
    if (!mesh.isMesh || !(mesh.name==='Mainland' || /^Shore_(Terrain|Limestone)_/.test(mesh.name))) return;
    const m=mesh.material;
    if (seen.has(m)) return;
    seen.add(m);
    const compile=m.onBeforeCompile, key=m.customProgramCacheKey();
    m.customProgramCacheKey=()=>key+'-wash';
    m.onBeforeCompile=function(shader,renderer) {
      compile.call(this,shader,renderer);
      for (const name of ['shoreMap','seconds','wind']) shader.uniforms[name]=uniforms[name];
      shader.uniforms.bankSun=uniforms.sunLight;
      shader.uniforms.bankSky=uniforms.skyLight;
      shader.uniforms.bankDirection=uniforms.solar;
      shader.vertexShader='varying vec3 bankPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nbankPoint=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader=`
        varying vec3 bankPoint;
        uniform vec3 bankSun, bankSky, bankDirection;
        uniform sampler2D wind;
        uniform float seconds;
        ${coast}
      `+shader.fragmentShader
        // The ground shader sets roughness after roughnessmap_fragment.
        .replace('#include <lights_physical_fragment>',wash+'\n#include <lights_physical_fragment>')
        // Bubbles scatter skylight even against a steep shaded wall.
        // Apply before scene fog and tonemapping, independent of rock bump.
        .replace('#include <opaque_fragment>',`
          vec3 bankWhite = .82*.3183*(bankSky + bankSun*max(bankDirection.y,0.));
          outgoingLight = mix(outgoingLight,bankWhite,bankFoam);
          #include <opaque_fragment>`);
    };
    m.needsUpdate=true;
  });
}

// Where hulls and piles stand in the water: a foam collar on the sea
// around each, and a dark wet band on the hull or pile itself just above
// the water. Built once from the sea-level crossings of the moored boats
// (instances in the props batches) and the jetty piles, as one mesh.
// Attribute collar = (metres out from the hull, 0 water / 1 hull).
export function hullCollars(road,distance,spray=new Float32Array(0)) {
  const position=[], collar=[], width=.5, low=-.2, high=.32;
  const A=new T.Vector3(), B=new T.Vector3(), C=new T.Vector3(), u=new T.Vector3(), v=new T.Vector3();
  const lerp=(p,q,y)=>{const t=(y-p.y)/(q.y-p.y); return [p.x+(q.x-p.x)*t,y,p.z+(q.z-p.z)*t];};
  // Keep the part of a polygon on one side of a level.
  const clip=(poly,y,above)=>{
    const out=[];
    poly.forEach((p,i)=>{
      const q=poly[(i+1)%poly.length], pin=above ? p[1]>=y : p[1]<=y, qin=above ? q[1]>=y : q[1]<=y;
      if (pin) out.push(p);
      if (pin!==qin) {const t=(y-p[1])/(q[1]-p[1]); out.push([p[0]+(q[0]-p[0])*t,y,p[2]+(q[2]-p[2])*t]);}
    });
    return out;
  };
  let faces=0, things=0;
  function triangle() {
    const lo=Math.min(A.y,B.y,C.y), hi=Math.max(A.y,B.y,C.y);
    if (hi<low || lo>high) return;
    u.subVectors(B,A).cross(v.subVectors(C,A));
    const flat=Math.hypot(u.x,u.z);
    if (flat<.35*u.length()) return;
    const nx=u.x/flat, nz=u.z/flat;
    if (distance((A.x+B.x+C.x)/3+nx*.6,(A.z+B.z+C.z)/3+nz*.6)<.3) return;
    faces++;
    // The wet band: the face between low and high.
    let poly=clip(clip([A.toArray(),B.toArray(),C.toArray()],low,true),high,false);
    for (let i=1;i+1<poly.length;i++)
      for (const q of [poly[0],poly[i],poly[i+1]]) {position.push(...q); collar.push(0,1);}
    // The collar: out from the sea-level crossing along the face normal.
    if (!(lo<0 && hi>0)) return;
    const ends=[];
    for (const [p,q] of [[A,B],[B,C],[C,A]]) if ((p.y>0)!==(q.y>0)) ends.push(lerp(p,q,0));
    if (ends.length<2) return;
    const [[ax,,az],[bx,,bz]]=ends;
    const quad=[[ax,az,0],[bx,bz,0],[bx+nx*width,bz+nz*width,width],[ax,az,0],[bx+nx*width,bz+nz*width,width],[ax+nx*width,az+nz*width,width]];
    for (const [x,z,w] of quad) {position.push(x,0,z); collar.push(w,0);}
  }
  const corner=(target,attribute,index,i,matrix)=>target.fromBufferAttribute(attribute,index ? index.getX(i) : i).applyMatrix4(matrix);
  const instance=new T.Matrix4(), world=new T.Matrix4(), range={};
  road.updateMatrixWorld(true);
  road.traverse(o=>{
    if (o.isBatchedMesh) {
      if (!/ near$/.test(o.name)) return;
      const {attributes:{position:p},index}=o.geometry;
      for (let id=0;id<o._instanceInfo.length;id++) {
        const g=o.getGeometryIdAt(id);
        if (g<0) continue;
        o.getMatrixAt(id,instance);
        world.multiplyMatrices(o.matrixWorld,instance);
        const y=world.elements[13], x=world.elements[12], z=world.elements[14];
        if (y<-1.5 || y>.3 || distance(x,z)<1) continue;
        o.getGeometryRangeAt(g,range);
        const before=faces;
        for (let i=range.start;i+2<range.start+range.count;i+=3) {
          corner(A,p,index,i,world); corner(B,p,index,i+1,world); corner(C,p,index,i+2,world);
          triangle();
        }
        if (faces>before) things++;
      }
    } else if (o.isMesh && !o.isInstancedMesh && o.material?.name==='Dressing props') {
      const {attributes:{position:p},index}=o.geometry;
      const n=(index ?? p).count;
      for (let i=0;i+2<n;i+=3) {
        corner(A,p,index,i,o.matrixWorld); corner(B,p,index,i+1,o.matrixWorld); corner(C,p,index,i+2,o.matrixWorld);
        triangle();
      }
    }
  });
  // Spray plumes ride in the same draw: one camera-facing quad per anchor,
  // collar.y = 2, corner = (−1 to 1 across, 0 to 1 up), spray = (seaward
  // x, z, rock, exposure). The vertex shader shapes and times each plume.
  const collars=position.length/3, corners=new Array(2*collars).fill(0), plume=new Array(4*collars).fill(0);
  for (let k=0;k+5<spray.length;k+=6) {
    const [x,z,sx,sz,rock,openness]=spray.subarray(k,k+6);
    for (const [cx,cy] of [[-1,0],[1,0],[1,1],[-1,0],[1,1],[-1,1]]) {
      position.push(x,0,z); collar.push(0,2); corners.push(cx,cy); plume.push(sx,sz,rock,openness);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geometry.setAttribute('collar',new T.Float32BufferAttribute(collar,2));
  geometry.setAttribute('corner',new T.Float32BufferAttribute(corners,2));
  geometry.setAttribute('spray',new T.Float32BufferAttribute(plume,4));
  geometry.userData={faces,boats:things,triangles:collars/3,plumes:spray.length/6};
  return geometry;
}

// Even on the coarse grid the centre of the splash must intersect water.
// Only the top leans out. The foot stays locked to the same patch of rock.
export const plumeBase = {offset:.25, y:-.6, duration:.34};

const collarVertex = `
  attribute vec2 collar;
  attribute vec2 corner;
  attribute vec4 spray;
  varying vec3 ray;
  varying vec3 band;
  // Spray: across and up the plume, how much is left of it, a seed.
  varying vec4 plume;
  ${waterVertex}
  void main() {
    vec3 world = position;
    plume = vec4(0.);
    if (collar.y > 1.5) {
      // A plume for each crest that strikes this rock: thrown up as the
      // crest arrives, spreading and falling back within about two seconds.
      // Not every crest throws one at every anchor; bigger waves of a set do.
      vec2 p = position.xz, kind = spray.zw;
      float range = length(p - cameraPosition.xz);
      float phase = surfPhase(p,0.,kind);
      float cycle = fract(phase/6.2832);
      float crest = phase - 6.2832*cycle;
      float set = surfSet(p,crest);
      float seed = fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);
      float chance = fract(seed*7.31 + crest*.0983);
      float power = clamp((set-.72)/.25 + .6*kind.y - .25,0.,1.)*smoothstep(.5,.8,kind.x)*step(.3,chance);
      float life = cycle/${plumeBase.duration};
      if (power < .05 || life > 1. || range > 320.) {gl_Position = vec4(2.,2.,2.,1.); return;}
      float rise = 4.*life*(1.-life);
      float height = .18 + power*(.65 + 1.45*fract(seed*3.7))*rise;
      float width = .7 + power*(.6 + 1.65*life) + .55*fract(seed*5.1);
      vec3 right = normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]) + vec3(1e-5,0.,0.));
      float outflow = ${plumeBase.offset} + corner.y*.6*life;
      float y = mix(${plumeBase.y},height,corner.y);
      world = vec3(p.x,y,p.y) + vec3(spray.x,0.,spray.y)*outflow + right*corner.x*.5*width;
      plume = vec4(corner.x,y/height,smoothstep(0.,.09,life)*(1.-smoothstep(.42,1.,life)),seed);
      band = vec3(0.,2.,0.);
      ray = world - cameraPosition;
      gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*ray,1.);
      return;
    }
    float range = length(world.xz - cameraPosition.xz);
    float sea = seaHeight(world.xz, range);
    // The collar rides the sea; the wet band stays on the hull.
    if (collar.y < .5) world.y = sea + .025;
    band = vec3(collar, world.y - sea);
    ray = world - cameraPosition;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*ray,1.);
  }
`;

const collarFragment = `
  varying vec3 band;
  varying vec4 plume;
  void main() {
    vec3 d = finiteUnit(ray);
    float range = length(ray);
    vec2 p = (ray + cameraPosition).xz;
    float lace = .55*texture2D(wind,p*.09+seconds*vec2(.013,-.008)).r + .45*texture2D(wind,p*.23-seconds*vec2(.01,.017)).g;
    vec3 white = litFoam(.8,vec3(0.,1.,0.));
    vec3 color; float alpha;
    if (band.y > 1.5) {
      // Spray: a ragged column of droplets, dense at the base, torn at the
      // edges, lit like foam and bright where the sun shines through it.
      vec2 uv = vec2(plume.x,max(0.,plume.y));
      float shape = 1. - length(vec2(uv.x/(.86-.25*uv.y),uv.y));
      vec2 q = uv*vec2(1.,2.) + plume.w*17. + vec2(0.,-.3*seconds);
      float drops = .45*texture2D(wind,q*.05).r + .35*texture2D(wind,q*.13+.5).g + .2*texture2D(wind,q*.31+.2).r;
      float mist = smoothstep(.06,.68,shape + .65*(drops-.5))
                 *(1.-smoothstep(.78,1.,max(abs(uv.x),uv.y)));
      alpha = mist*smoothstep(.35,.7,drops + .45*shape - .2*uv.y)*plume.z*.72;
      float through = pow(max(dot(d,solar),0.),6.);
      color = white*vec3(.93,.97,1.) + sunLight*.07*through;
    } else if (band.y < .5) {
      // Foam pressed against the hull, broken into lace outward, over a
      // darker band of water in the hull's lee.
      float outward = band.x/.5;
      float foam = smoothstep(.2,.6,(1.-outward)*(.45+.8*lace) - .15*outward);
      float contact = .32*(1.-smoothstep(0.,.6,outward));
      alpha = foam*.85 + contact*(1.-foam*.85);
      color = mix(vec3(.004,.018,.024),white,foam*.85/max(alpha,1e-3));
    } else {
      // Wet and darker up to where the last wave reached, with a little
      // spray lace at the water.
      float above = band.z;
      float wet = 1. - smoothstep(.05,.2+.05*lace,above);
      float spray = (1.-smoothstep(.0,.06,abs(above-.02)))*smoothstep(.45,.75,lace);
      alpha = max(.55*wet,.7*spray);
      color = mix(vec3(.008,.009,.008),white,.7*spray/max(alpha,1e-3));
    }
    float air = clearAir(range,cameraPosition.y,0.);
    gl_FragColor = vec4(mix(airlight(d),color,air),alpha*air);
    if (gl_FragColor.a < .004) discard;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Pass requestAnimationFrame's millisecond timestamp before any camera renders.
export function aegean(scene, road, sun, course, given={}) {
  const direction = new T.Vector3(.77, .102, .63).normalize();
  const uniforms = {
    daylight: {value: 0},
    seaDusk: {value: 0},
    solar: {value: direction},
    haze: {value: new T.Vector3(.00004,3,45)},
    wind: {value: windTexture()},
    clouds: {value: dayClouds()},
    shoreMap: {value: given.shoreMap ?? shoreField(course,road)},
    seconds: {value: 0},
    // Weather lane: the weather vector of the night block (Tools/weather-look.js).
    seaWeather,
    // Until the light cycle reports a preset: the golden opening light.
    sunLight: {value: new T.Vector3(4.2,3.45,2.85)},
    skyLight: {value: new T.Vector3(.75,.72,.72)},
  };
  function material(isSky) {
    return new T.ShaderMaterial({
      uniforms,
      depthWrite: !isSky,
      side: isSky ? T.BackSide : T.DoubleSide,
      vertexShader: `
        varying vec3 ray;
        ${isSky ? '' : waterVertex}
        void main() {
          ray = ${isSky ? 'position' : 'seaRay()'};
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*ray,1.);
          ${isSky ? 'gl_Position.z = gl_Position.w;' : ''}
        }`,
      fragmentShader: common + (isSky ? sky : water) + `
        void main() {
          gl_FragColor = vec4(shade(),1.);
          // Finite and non-negative before the probe blurs it (performance
          // round 4): Metal keeps a NaN where D3D clamps it, and one NaN
          // texel in the probe darkens every lit material.
          if (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.,0.,0.,1.);
          gl_FragColor.rgb = min(max(gl_FragColor.rgb, vec3(0.)), vec3(6e4));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
  }
  const dome = new T.Mesh(new T.BoxGeometry(2,2,2), material(true));
  dome.frustumCulled = false;
  dome.renderOrder = 1000;
  scene.add(dome);
  const sea = material(false);
  sea.name = 'Aegean';
  let waterMesh;
  road.traverse(o => {
    if (o.isMesh && o.material.name === 'Aegean') {
      waterMesh = o;
      o.material = sea;
      o.geometry = seaGrid();
      o.frustumCulled = false;
    }
  });
  if (!waterMesh) {
    waterMesh = new T.Mesh(seaGrid(),sea);
    waterMesh.frustumCulled = false;
    road.add(waterMesh);
  }
  if (course.boatModels) moorFleet(scene,road,course,uniforms,waterVertex,common+boatLighting);
  // Waterlines on moored hulls and jetty piles: one more draw.
  const field=uniforms.shoreMap.value.userData;
  const collarGeometry=hullCollars(road,field.distance,field.spray);
  if (collarGeometry.attributes.position.count) {
    const collars=new T.Mesh(collarGeometry,new T.ShaderMaterial({
      uniforms, transparent:true, depthWrite:false, side:T.DoubleSide,
      polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-4,
      vertexShader:collarVertex,
      fragmentShader:common+lighting+collarFragment
    }));
    collars.name='Aegean collars';
    collars.frustumCulled=false;
    collars.renderOrder=1;
    collars.userData.ownShading=true;
    scene.add(collars);
  }
  // A car falling in (Tools/splash.js): made here so the hour and the night light it as they do the foam.
  const splash=seaSplash(scene,waterMesh,uniforms,{common,lighting,surface:seaSurface},
    (x,z)=>seaLevel(field.sample,x,z,uniforms.seconds.value));
  let prepared=false, preset=null;
  const color=new T.Color();
  // The boats, spray and caustics follow the live light preset.
  function follow(light) {
    preset=light;
    uniforms.seaDusk.value = light.name === 'dusk' ? 1 : 0;
    color.setHex(light.direct ?? 0xffffff);
    uniforms.sunLight.value.set(color.r,color.g,color.b).multiplyScalar(light.power ?? 4.6);
    const [r,g,b]=light.sky ?? [.5,.5,.5];
    // The sky probe adds about as much again where envDiffuse is 1.
    const probe=1+.9*(light.envDiffuse ?? 1)*(light.chroma!=null ? 1 : 0);
    uniforms.skyLight.value.set(r,g,b).multiplyScalar(probe);
  }
  const update = (ms, target) => {
    if (!prepared) {wetGround(road,uniforms); prepared=true;}
    const light=scene.userData.lightCycle?.state?.preset;
    if (light && light!==preset) follow(light);
    uniforms.seconds.value = ms * .001;
    if (!Number.isFinite(direction.lengthSq()) || direction.x**2+direction.z**2 < 1e-10)
      direction.set(.6,.255,.76).normalize();
    if (!Number.isFinite(target.lengthSq())) return;
    sun.target.position.copy(target);
    sun.position.copy(target).addScaledVector(direction, 78);
  };
  update.setLighting = (vector, day, extinction) => {
    if (vector?.every(Number.isFinite) && vector[0]**2+vector[2]**2 > 1e-10)
      direction.fromArray(vector).normalize();
    uniforms.daylight.value = day ? 1 : 0;
    if (extinction) uniforms.haze.value.x = extinction;
  };
  // Lets other distant materials fade through the same air as the water.
  update.atmosphere = {glsl: atmosphere, uniforms};
  // The sea's surface for things that float (the boats lane): seaSurface
  // in a vertex shader with these two uniforms gives seaLevel(p) and
  // seaNormal(p) exactly as drawn; level and normal give the same on the
  // CPU at the current time, for placing and tests.
  update.sea = {
    glsl: seaSurface,
    uniforms: {seconds: uniforms.seconds, shoreMap: uniforms.shoreMap, seaWeather},
    level: (x,z,range=0) => seaLevel(field.sample,x,z,uniforms.seconds.value,range),
    normal: (x,z,range=0) => seaNormal(field.sample,x,z,uniforms.seconds.value,range)
  };
  update.splash=splash;
  return update;
}

// Weather lane: the shader texts, for Tests/weather-look.mjs to check that
// the twilight and weather edits (Tools/night.js) still find their anchors.
export const shaderText = {atmosphere, common, sky, water, lighting, collarFragment};
