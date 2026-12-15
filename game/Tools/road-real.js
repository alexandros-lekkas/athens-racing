// The road as it really is: corrections to the baked course from the
// Street View survey (docs/street/*.md, 13 December 2026).
//
// Shared by the bake (Tools/road-real-bake.mjs, which rewrites
// Content/Course.json and patches Content/Terrain.json once) and the road
// builder (Tools/course-road.js, Tools/road-cape.js), so both agree on
// where the hard shoulders and the cape's separate roadways are.
//
// Course.json points keep their meaning, [x, y, z, lanes, divider]: half
// width = max(3.5, lanes × 3.25 + divider). Where the real road has a hard
// shoulder, a sixth value gives the shoulder width (metres, the outer part
// of that half width, both sides). Traffic lanes stay 3.25 m. Everything
// that only needs the paved width (terrain, flora, town, street offsets)
// keeps working unchanged.

import DRIFT from '../Content/RoadDrift.json' with {type:'json'};

const clamp=(x,a,b)=>x<a?a:x>b?b:x;

// From the cape on, course stations lag the surveyed (baked) ones by a
// drift that grows to about 11 m (Tools/road-real-bake.mjs keeps every
// station's arc length while our roadway takes the longer outside line).
// The tables and the street survey below are in surveyed stations.
function driftAt(s){
 const {from,step,drift}=DRIFT;
 if(s<from||!drift.length)return 0;
 const x=(s-from)/step,k=Math.min(drift.length-2,Math.floor(x)),t=Math.min(1,x-k);
 return drift[k]+(drift[k+1]-drift[k])*t;
}
// Surveyed station of course station s, and the inverse.
export const baked=s=>s-driftAt(s);
export function current(b){let s=b;for(let k=0;k<4;k++)s=b+driftAt(s);return s;}
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
const lerp=(a,b,t)=>a+(b-a)*t;

// 5375 to 6770. docs/street/2750-5500.md: "the game widens the road to
// about three lanes each way after the junction. The real road has two wide
// southbound lanes". docs/street/5500-8250.md: "Each way has two 3.5 m lanes
// and a 2.5 m hard shoulder" (5500 to 6280), "two lanes and a 3 m right
// shoulder filled with white chevron hatching" (6340 to 6710), then two
// lanes each way with narrow shoulders. The real carriageway is 9.5 m, so
// with the game's 3.25 m lanes the shoulder is 3.0 m.
export const SHOULDER={
 from:5350,to:6770,
 wide:7.8,           // two wide lanes past the crossroads (half width with the 1 m divider)
 full:10.5,          // 1 m divider + 2 × 3.25 + 3.0 shoulder
 shoulder:3.0,
 hatch:[6340,6710],  // chevron-hatched right shoulder round the headland
};

// Target half width and shoulder at station s, given the baked half width.
export function shoulderAt(s,baked){
 const S=SHOULDER;
 if(s<S.from||s>S.to)return null;
 if(s<5385)return {w:lerp(baked,S.wide,smooth((s-S.from)/35)),shoulder:0};
 if(s<5450)return {w:S.wide,shoulder:0};
 if(s<5520){const t=smooth((s-5450)/70);return {w:lerp(S.wide,S.full,t),shoulder:S.shoulder*t};}
 if(s<6700)return {w:S.full,shoulder:S.shoulder};
 const t=smooth((s-6700)/70);
 return {w:lerp(S.full,baked,t),shoulder:S.shoulder*(1-t)};
}

// Medians (round 2). docs/street/0-2750.md: "The median widens to 4 to 6 m
// of lawn between yellow kerbs, with a single row of tall Washingtonia fan
// palms" (240-720), "Median narrows to about 3 m of grass" (720-780), "From
// 780 to 800 the median opens". docs/street/5500-8250.md: "The median widens
// to about 5 m of grass with a row of big leaning tamarisk trees. There is a
// galvanised W-beam guard rail on each side of it" (5560-6280; the audit puts
// the rails at u ±1.8, 0.3 m off the lane edge). The baked divider is 1 m
// (a 2 m median). Lanes stay 3.25 m, so the half width grows by the extra
// divider; the start (241) keeps its width. [from, to, divider, ease]:
export const MEDIAN=[
 [241,790,[[241,1],[275,2.5],[715,2.5],[735,1.5],[765,1.5],[790,1]]],
 [5540,6290,[[5540,1],[5575,2.2],[6255,2.2],[6290,1]]],
];
// Target divider half width at station s, or null where the baked one stands.
export function medianAt(s){
 for(const [a,b,K] of MEDIAN){
  if(s<=a||s>=b)continue;
  for(let k=1;k<K.length;k++)if(s<=K[k][0]){
   const [s0,d0]=K[k-1],[s1,d1]=K[k];
   return lerp(d0,d1,smooth((s-s0)/(s1-s0)));
  }
 }
 return null;
}
// How much wider each carriageway sits than baked (the divider minus the
// baked 1 m) at s. The audited street items are placed from the game's kerb
// (docs/street/0-2750.md: "Kerb-side items are placed relative to the
// game's own road half-width"), so Tools/course-street.js moves roadside
// items out by this much.
export const medianWidening=s=>{const d=medianAt(s);return d===null?0:Math.max(0,d-1);};

// The cape, 9340 to 9560. docs/street/8250-10988.md: "At 9340 the
// directions part at a kerbed island nose ... Our direction continues alone
// on a one-way, two-lane roadway with a dashed divider. It has
// yellow-painted kerbs and W-beam rails on both sides ... Our road then
// passes under a natural rock arch at about 9475 to 9495 ... The opposing
// roadway runs inland behind a scrub strip and its own pair of rails, and
// passes through a separate, longer and darker tunnel in the same rock. At
// 9535 to 9580 the roadways rejoin over white chevron hatching."
// Content/street/8250-10988.json puts our roadway between u ≈ +2 (bollards
// on its inner kerb) and u ≈ +9.5 (its seaward rail): centre +5.75, half
// width 3.75. The course centreline is moved onto our roadway, so the
// drive's symmetric clearance (half width − 0.94) is the real roadway and
// the arch never overlaps it.
export const CAPE={
 split:[9300,9350],   // centreline eases onto our roadway (nose at about 9340)
 join:[9530,9580],    // and back (chevron hatching on the rejoin)
 shift:5.75,          // metres right of the baked centreline
 half:3.75,           // our roadway's half width (two 3.5 m lanes, 0.4 m strips)
 arch:{s:9485,half:9,clear:5.3,crown:5.9},   // natural arch over our roadway
 // The opposing roadway (northbound), in metres right of the baked
 // centreline: it leaves the old left carriageway, swings inland behind a
 // scrub strip and runs through its own tunnel (portals at about 9440 and
 // 9530), then comes back.
 opposing:{half:3.6,inland:-17.5,tunnel:[9440,9532]},
};

// 0 → 1 → 0 over the split, the separate stretch and the rejoin.
export function capeWeight(s){
 const {split,join}=CAPE;
 if(s<=split[0]||s>=join[1])return 0;
 if(s<split[1])return smooth((s-split[0])/(split[1]-split[0]));
 if(s>join[0])return 1-smooth((s-join[0])/(join[1]-join[0]));
 return 1;
}
// Centreline shift (metres right of the baked centreline) at station s.
export const capeShift=s=>CAPE.shift*capeWeight(s);

// True where the cape's rock stands at course station s, u metres right of
// the course centreline, outside our arch: lamp columns and poles keep off
// it (Tools/course-street.js). The spur is about 18 m thick over our
// roadway (Tools/road-cape.js capeField); this is its footprint with 4 m to
// spare along the road.
export function capeRockAt(s,u){
 const b=baked(s),{arch}=CAPE;
 if(Math.abs(b-arch.s)>arch.half+4)return false;
 const un=u+capeShift(b)-CAPE.shift;
 return Math.abs(un)>arch.clear-.3&&un>-75&&un<16;
}

// Opposing roadway centre, metres right of the BAKED centreline, at s.
// It starts as the baked left carriageway (− divider − 3.25) and swings
// inland ahead of our split, so the nose opens between the two.
export function opposingAt(s,bakedDiv=1){
 const o=CAPE.opposing,base=-(bakedDiv+3.25);
 const out=smooth((s-9290)/95),back=1-smooth((s-9520)/62);
 const k=Math.min(out,back);
 if(k<=0)return null;
 return lerp(base,o.inland,k);
}
export const OPPOSING_RANGE=[9290,9582];

// The audited street items (Content/street/*.json) are in course stations
// and offsets: Tools/road-real-street.mjs moved them once (round 1 did it
// here at load).

// Vegetation of the right kind (docs/street/*.md, "For the world lanes").
// floraAllowed(kind, s, u, gap, roll): may a plant of this kind stand at
// station s, u metres right of the centreline (the sea side is u > 0),
// gap metres beyond the kerb? roll is a stable random number in [0, 1).
// Shrubs, grass and flowers are always allowed; this only thins trees.
export const FLORA={palmsFrom:4330,valley:[9930,10440]};
const TREES=new Set(['pine','cypress','olive','date','fan','eucalyptus','tamarisk']);
export function floraAllowed(kind,s,u,gap,roll){
 if(!TREES.has(kind))return true;
 s=baked(s);
 const sea=u>0,near=gap<150;
 // 1340-2750 (docs/street/0-2750.md): "nearly treeless. The real hillside is
 // low grey-green phrygana scrub on pale limestone with red-brown earth;
 // trees are rare and small."
 if(s>=1340&&s<2750&&near)return kind==='tamarisk'?roll<.3:roll<.1;
 // 2750-3600: "Inland should be a bare white/grey limestone cut with low
 // scrub (phrygana), and the sea side open scrub and bare rock, with no
 // woodland." A few pines over the beach car park at 3240-3300, the odd
 // cypress on the open scrub hill at 3130-3400.
 if(s>=2750&&s<3610&&near){
  if(sea)return kind==='pine'&&s>=3240&&s<3300&&gap<40&&roll<.5;
  return kind==='cypress'&&s>=3130&&s<3400&&roll<.35;
 }
 // 3960-4330: "pines, not palms. Palms start at about 4330 (Alkionides)."
 if(s>=3960&&s<FLORA.palmsFrom&&sea&&(kind==='date'||kind==='fan'))return false;
 // 5800-8250, sea side: "open low scrub with the sea in plain view almost
 // everywhere", not umbrella-pine woodland. Tamarisks by the stream.
 if(s>=5800&&s<8250&&sea&&near)return kind==='tamarisk'&&s>=6240&&s<6360;
 // 6340-6710, inland: "a bare rocky scrub hill with a red-earth cut".
 if(s>=6340&&s<6710&&!sea&&gap<60)return kind==='cypress'&&roll<.4;
 // 9930-10440, right: the valley floor's "big eucalyptus trees" and
 // tamarisks, not pines and cypresses.
 if(s>=FLORA.valley[0]&&s<FLORA.valley[1]&&sea&&near)return kind==='eucalyptus'||kind==='tamarisk'||kind==='olive'&&roll<.3;
 // 6710-7470 and 7600-8250, inland: "a near-vertical pale limestone rock
 // cut ... with cypresses and scrub".
 if((s>=6710&&s<7470||s>=7600&&s<8250)&&!sea&&gap<45)return kind==='cypress'&&roll<.6;
 // 8250-9930: "low maquis, cypress and lentisk. Stone pines are rare here."
 if(s>=8250&&s<9930&&near){
  if(kind==='pine')return roll<.12;
  if(kind==='eucalyptus'||kind==='olive')return roll<.3;
 }
 return true;
}

// Buildings where the survey found them (docs/street/2750-5500.md). For a
// Content/Town.json footprint [i, d, h, levels, outline], returns null or
// overrides for Tools/course-town.js:
//   outline  the footprint moved (metres, plan)
//   family   'villa' | 'shop' | 'block'
//   levels   storeys above the street
//   plaster  [r, g, b] linear, hip true, roofTint [r, g, b]
export function townReal([i,,,levels,outline],course){
 const P=course.points,s=i*2;
 const p=P[i],a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)];
 const l=Math.hypot(b[0]-a[0],b[1]-a[1]),rx=-(b[1]-a[1])/l,ry=(b[0]-a[0])/l;
 const half=Math.max(3.5,p[3]*3.25+p[4]);
 const us=outline.map(([x,y])=>(x-p[0])*rx+(y-p[1])*ry);
 const right=us.reduce((x,y)=>x+y,0)>0,gap=Math.min(...us.map(u=>Math.abs(u)))-half;
 // 4370, right: "the 'Alkionides' restaurant, a white two-storey villa with
 // a dark hipped tiled roof, a round window and a lawn with palms".
 if(right&&s>4340&&s<4400&&gap<20)return {family:'villa',levels:2,plaster:[.92,.92,.9],hip:true,roofTint:[.3,.29,.3]};
 // 4800-4900, right: "a large open paved forecourt lies in front of the
 // marina club buildings, set well back" ("set back about 20 m"); the club
 // building is two storeys.
 if(right&&s>4790&&s<4910&&gap<20){
  const d=20-gap;
  return {outline:outline.map(([x,y])=>[x+rx*d,y+ry*d]),levels:Math.min(levels,2),family:'shop'};
 }
 // 4930-5300, left: "continuous ground-floor shops and cafés with awnings
 // under 3–4 storey blocks".
 if(!right&&s>4925&&s<5305&&gap<24&&levels>=2)return {family:'shop',levels:Math.max(3,Math.min(4,levels))};
 return null;
}
