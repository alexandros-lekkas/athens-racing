// Map check 5500-8250 (docs/map/5500-8250.md): landmarks missing from the
// OpenStreetMap footprints, traced as massing from 2026 satellite imagery
// (Google; reference only, kept out of git): Ribas Live Stage at 7300
// inland and the Ribas Riviera club at 7400-7600 inland, whose tiered
// amphitheatre is three flat segments. Same entries as Content/Town.json
// ([station/2, metres from the route, height, storeys, outline]).
//
// Importing this module appends them once to the shared Town.json object,
// so every reader of town.buildings sees them: the town (course-town.js),
// flora and the relief field, both in the page and in the pack-time bake
// and the loading worker (Tools/pack.mjs, Tools/world-worker.js). The bake
// fingerprint covers town.buildings, so Tools/pack.mjs applies
// withMapLandmarks() to the copy it prints too. Existing indices unchanged.
import town from '../Content/Town.json' with {type:'json'};
export const MAP_LANDMARKS=[
 [3652,47,6.8,2,[[-930.97,-3226.08],[-948.26,-3248.87],[-926.27,-3267.05],[-908.98,-3244.14]]], // Ribas Live Stage
 [3655,68,3.4,1,[[-940.38,-3259.14],[-946.61,-3268.58],[-932.5,-3274.13],[-926.27,-3264.69]]], // its annex
 [3708,117,6.8,2,[[-895.74,-3353.67],[-895.74,-3384.37],[-867.52,-3384.37],[-867.52,-3353.67]]], // Riviera club pool house, west wing
 [3719,156,6.8,2,[[-901.86,-3384.37],[-898.09,-3445.75],[-872.22,-3444.34],[-872.22,-3384.37]]], // pool house
 [3790,86,3.4,1,[[-723.36,-3457.43],[-715.72,-3449.76],[-715.72,-3438.92],[-723.36,-3431.25],[-734.16,-3431.25],[-741.8,-3438.92],[-741.8,-3449.76],[-734.16,-3457.43]]], // fan-roofed pavilion
 [3763,93,6.8,2,[[-775.63,-3423.53],[-772.07,-3419.95],[-772.07,-3414.89],[-775.63,-3411.31],[-780.67,-3411.31],[-784.23,-3414.89],[-784.23,-3419.95],[-780.67,-3423.53]]], // round tower
 [3770,59,3.4,1,[[-740.16,-3390.7],[-737.19,-3404.16],[-749.44,-3412.77],[-754.89,-3388.09]]], // north tier
 [3779,65,3.4,1,[[-737.19,-3404.16],[-725.6,-3411.57],[-728.2,-3426.36],[-749.44,-3412.77]]], // east tier
 [3786,58,3.4,1,[[-725.6,-3411.57],[-713.51,-3409.43],[-706.03,-3422.44],[-728.2,-3426.36]]], // south-east tier
 [3776,45,3.4,1,[[-738.12,-3386.04],[-738.12,-3403.27],[-716.13,-3403.27],[-716.13,-3386.04]]] // stage hall
];
const added=new WeakSet();
export function withMapLandmarks(t){
  if(!added.has(t.buildings)){t.buildings.push(...MAP_LANDMARKS.map(b=>structuredClone(b)));added.add(t.buildings);}
  return t;
}
withMapLandmarks(town);
