import * as T from 'three';

// What the main pass shades and in which order (performance round 2,
// docs/reviews/perf-opaque-2.md).
//
// Three sorts opaque draws by material id before depth, so the order was the
// order the materials happened to be created in: the car's shell first, then
// the cabin trim behind it, the asphalt and the ground before the kerbs,
// buildings and trees standing on them. On the RTX 3060 Ti at 1080p the
// cockpit view shaded 2.85 fragments per pixel (5 to 7 around the wheel and
// the lower dash) and a tree crown 3 to 7.
//
//  - Opaque draws go out in ranks: the car, nearest part first as seen from
//    the camera; then what stands on the ground; vegetation; paint; asphalt;
//    ground; far hills; the sea. The sky was already last (renderOrder).
//    Within a rank the order is Three's (material, then depth).
//  - Parts of the car that the cabin hides from the driver's seat (the four
//    wheels, the lamps, the badges) are not drawn in the main view from there. Shadows, mirrors
//    and the probe still draw them.
//  - Vegetation is drawn depth-first (Tools/course-flora.js depthFirst): a
//    depth-only draw of each batch, then its lit draw with an EQUAL test.
//
// Draw order never changes a depth-tested opaque picture. Materials that do
// depend on it (no depth write or no depth test) keep their old place after
// everything ranked.
const LAST=1e6;
const WORLD=[
  [/^(Street furniture|Street cars|Props|Dressing props|Dressing wires|Scene$|Gantry|Riviera buildings|Course (kerbs|signs)|Relief (rock-cut|outcrops|cut-bank)|Galvanised|Median)/,100],
  [/[Ff]lora/,110],
  [/^(Course (markings|edges|mouths)|Street paint|Thermoplastic)/,120],
  [/^(Course asphalt|Poseidonos|Worn_asphalt|Parking_aprons|Rolled_margins|Road end)/,130],
  [/^(Mainland|Shore_|Slice limestone|Dressing ground|Relief bank)/,140],
  [/^(Relief far|Town skyline|Hazy)/,150],
  [/^(Saronic|Aegean)/,160]
];
const DEFAULT=105;
// Finishes of the car that show no pixel from the driver's seat with the head
// turned anywhere (100 degrees each way, 25 up and down; occlusion queries on
// the final depth, 23 December): badges, the lamps at both ends, the rear
// valance, and the printed dials behind the live screens.
const UNSEEN={
  Body:/^Z4_(Rotor|Lens|Blue|Brushed|LED|RearValance|Turned|Enamel|DayGuide|ShadowMesh|TailSmoke|Garnet|TailCore|TailReflector)$/,
  Interior:/^Z4_(LED|Lens)$/
};

// Too small for the mirrors of Low and Potato, whose glass is at most 230 by 58
// pixels: a draw each, and some 20,000 triangles (Low, counted 23 December).
const MIRROR_FINE=/^(Flora contact|Aegean collars|Contact shade|Contact marks|Parked contact|Street paint|Dressing wires|Speed_|Bin_trim|Bins|Porcelain_diffuser|Loose_gravel)/;
const MIRROR_TRIM=/^Z4_(TailSmoke|Graphite|GlossBlack)$/;

// `off` names parts to leave out, for comparing on a device: the page takes
// #nodraw=order,hidden,depthFirst (Tools/play.js).
// `small` gives the set of mirror targets while the level's glass is that small, else null.
export function drawOrder({renderer,camera,car,cockpit=()=>false,small:smallMirrors=()=>null,off=[]}){
  const switches={order:true,hidden:true,depthFirst:true,mirrorFine:true,...globalThis.__drawOrder};
  for(const name of off)if(name in switches)switches[name]=false;
  // ---- ranks ---------------------------------------------------------------
  const parts=[],hidden=new WeakSet(),point=new T.Vector3();
  car.updateWorldMatrix(true,true);
  car.traverse(o=>{
    if(!o.isMesh)return;
    // A few points of each part, in its own space, for its distance from the eye.
    const p=o.geometry.attributes.position,n=Math.min(24,p?.count??0),samples=new Float32Array(n*3);
    for(let i=0;i<n;i++){
      point.fromBufferAttribute(p,Math.floor(i*p.count/n));
      samples[i*3]=point.x;samples[i*3+1]=point.y;samples[i*3+2]=point.z;
    }
    parts.push({o,samples});
    o.userData.drawRank=0;
    for(let a=o;a&&a!==car;a=a.parent)if(/^Wheel_(FL|FR|RL|RR)$/.test(a.name)||UNSEEN[a.name]?.test(o.material?.name)){hidden.add(o);break;}
  });
  let rankedAt=-Infinity;
  const eye=new T.Vector3(),local=new T.Vector3(),inverse=new T.Matrix4();
  // Mean distance of each part from the camera. The camera moves little in
  // the car's frame, so four times a second is enough.
  function rankCar(now){
    if(now-rankedAt<250)return;
    rankedAt=now;
    eye.setFromMatrixPosition(camera.matrixWorld);
    for(const {o,samples} of parts){
      if(!samples.length)continue;
      local.copy(eye).applyMatrix4(inverse.copy(o.matrixWorld).invert());
      // Lengths in the part's space: scale back by its world scale.
      const e=o.matrixWorld.elements,scale=Math.cbrt(Math.abs(
        e[0]*(e[5]*e[10]-e[6]*e[9])-e[4]*(e[1]*e[10]-e[2]*e[9])+e[8]*(e[1]*e[6]-e[2]*e[5])))||1;
      let sum=0;
      for(let i=0;i<samples.length;i+=3)sum+=Math.hypot(samples[i]-local.x,samples[i+1]-local.y,samples[i+2]-local.z);
      const d=scale*sum/(samples.length/3);
      o.userData.drawRank=Number.isFinite(d)?Math.min(90,d):90;
    }
  }
  function rank(item){
    const m=item.material;
    if(!m.depthWrite||!m.depthTest)return LAST;
    const o=item.object;
    let r=o.userData.drawRank;
    if(r===undefined){
      const name=o.name||o.parent?.name||'';
      r=DEFAULT;
      for(const [test,value] of WORLD)if(test.test(name)){r=value;break;}
      o.userData.drawRank=r;
    }
    return r;
  }
  function sort(a,b){
    if(a.groupOrder!==b.groupOrder)return a.groupOrder-b.groupOrder;
    if(a.renderOrder!==b.renderOrder)return a.renderOrder-b.renderOrder;
    const ra=rank(a),rb=rank(b);
    if(ra!==rb)return ra-rb;
    if(a.material.id!==b.material.id)return a.material.id-b.material.id;
    if(a.z!==b.z)return a.z-b.z;
    return a.id-b.id;
  }
  if(switches.order)renderer.setOpaqueSort(sort);

  // ---- the main view's own draws ---------------------------------------------
  const draw=renderer.renderBufferDirect;
  let inside=false,mirrors=null;
  const fine=new WeakMap();
  function tooFine(object,material){
    let is=fine.get(object);
    if(is===undefined)fine.set(object,is=MIRROR_FINE.test(object.name||object.parent?.name||'')||MIRROR_TRIM.test(material.name));
    return is;
  }
  renderer.renderBufferDirect=function(view,scene,geometry,material,object,group){
    // The head-up readout away from the driver's eye: fully clear, so not drawn (Tools/instruments.js).
    if(object.userData.unseen)return;
    if(mirrors!==null&&view!==camera&&mirrors.has(this.getRenderTarget())&&tooFine(object,material))return;
    const pair=material.userData.depthFirst;
    if(!pair&&!(inside&&hidden.has(object)))return draw.apply(this,arguments);
    // The screen only: mirrors, the probe and shadows keep one plain draw.
    if(view!==camera||this.getRenderTarget())return draw.apply(this,arguments);
    if(!pair)return;
    if(!switches.depthFirst)return draw.apply(this,arguments);
    draw.call(this,view,scene,geometry,pair.pre,object,group);
    return draw.call(this,view,scene,geometry,pair.shade,object,group);
  };
  return {
    // Before the main render.
    frame(now=performance.now()){
      inside=switches.hidden&&!!cockpit();
      mirrors=switches.mirrorFine?smallMirrors():null;
      if(switches.order)rankCar(now);
    },
    sort,switches,
    get hiddenParts(){return parts.filter(p=>hidden.has(p.o)).length;}
  };
}
