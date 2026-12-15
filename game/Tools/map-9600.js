// Map check, stations 9600 to 10988 (docs/map/9600-10988.md): what the
// satellite view shows beside the road that the baked data lacks. Data in
// Content/map/9600-10988.json; no imagery is stored in the repository.
//
//  - buildings: footprints traced on the satellite frames, in the
//    Content/Town.json entry format [route index, distance, height, levels,
//    outline]. They are appended to the shared Town.json object once, when
//    this module is first imported (Tools/course-town.js imports it), so the
//    town builder, flora clearance, dressing and colliders all see them.
//  - farmFree: station ranges where Tools/course-dressing.js lays no
//    farmland (there is none there in reality).
//  - stands: station and offset boxes where Tools/course-flora.js uses a
//    given tree-stand density instead of its noise field.
import town from '../Content/Town.json' with {type:'json'};
import MAP from '../Content/map/9600-10988.json' with {type:'json'};

if(!town.mapFixes9600){
  town.mapFixes9600=true;
  town.buildings.push(...MAP.buildings);
}

// The bake hashes numeric arrays. Include the stand plan even when a map
// revision leaves the building footprints unchanged.
export const standPrint=()=>[MAP.from,MAP.to,
  MAP.stands.map(r=>[r.from,r.to,r.side,r.u,r.stand]),
  MAP.standAreas.map(a=>[a.poly,a.stand])];

export const farmFree9600=s=>MAP.farmFree.some(r=>s>=r.from&&s<=r.to);

const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
// Stand density at course station s, offset u (metres, right positive) and
// plan position (x, z): boxes along the road blend over 15 m along it and
// 4 m across; areas (plan polygons traced on the satellite frames) set the
// value inside. A value above 1 keeps the wood dense on slopes and ridges,
// where Tools/course-flora.js otherwise thins it.
const inside=(x,z,poly)=>{
  let c=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [xi,zi]=poly[i],[xj,zj]=poly[j];
    if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)c=!c;
  }
  return c;
};
const boxes=MAP.standAreas.map(a=>{
  const xs=a.poly.map(p=>p[0]),zs=a.poly.map(p=>p[1]);
  return [Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)];
});
export function stand9600(s,u,stand,x,z){
  if(s<MAP.from-200||s>MAP.to+200)return stand;
  for(const r of MAP.stands){
    if(s<r.from-15||s>r.to+15||Math.sign(u)!==r.side)continue;
    const a=Math.abs(u);
    const w=smooth(r.from-15,r.from,s)*(1-smooth(r.to,r.to+15,s))*smooth(r.u[0]-4,r.u[0],a)*(1-smooth(r.u[1],r.u[1]+4,a));
    if(w>0)stand+=(r.stand-stand)*w;
  }
  if(x!==undefined)MAP.standAreas.forEach((a,k)=>{
    const b=boxes[k];
    if(x>=b[0]&&x<=b[1]&&z>=b[2]&&z<=b[3]&&inside(x,z,a.poly))stand=a.stand;
  });
  return stand;
}

// Terrain cover inside the traced areas (the fourth site value in
// Tools/course-surface.js terrainSite): 2 spring meadow, 0.7 greener ground
// under the wood. Returns the given value elsewhere.
export function ground9600(x,z,green){
  MAP.standAreas.forEach((a,k)=>{
    const b=boxes[k];
    if(a.ground!==undefined&&x>=b[0]&&x<=b[1]&&z>=b[2]&&z<=b[3]&&inside(x,z,a.poly))green=a.ground;
  });
  return green;
}
