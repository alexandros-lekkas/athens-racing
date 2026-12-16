// BMW Z4 (G29) factory paints, wheel and caliper finishes: the one palette
// for every Z4 in the game (the player's car in the garage, the AI grid in
// Race, other drivers in a room). Names as BMW gives them: BMW Group press
// releases for the 2023 Z4 (Thundernight, Portimao Blue, Skyscraper Grey;
// Frozen Grey as BMW Individual), BMW's Z4 brochures (Alpine White, San
// Francisco Red, Misano Blue) and the 2018 launch range (Mineral White,
// Glacier Silver, Mediterranean Blue). BMW publishes no colour values: `hex`
// is a close sRGB approximation of each paint seen in daylight (sources in
// game/LICENSING.md). `finish` is the paint's own: solid (non-metallic),
// metallic, or frozen (BMW Individual matt metallic). `code` is BMW's paint
// code where verified.
export const Z4_PAINTS=[
 {id:'black-sapphire',name:'Black Sapphire',code:'475',finish:'metallic',hex:'#101216'},
 {id:'alpine-white',name:'Alpine White',code:'300',finish:'solid',hex:'#ecece7'},
 {id:'mineral-white',name:'Mineral White',code:'',finish:'metallic',hex:'#dcdcd6'},
 {id:'glacier-silver',name:'Glacier Silver',code:'',finish:'metallic',hex:'#a9adb0'},
 {id:'skyscraper-grey',name:'Skyscraper Grey',code:'C4W',finish:'metallic',hex:'#6b7178'},
 {id:'san-francisco-red',name:'San Francisco Red',code:'',finish:'metallic',hex:'#9c1520'},
 {id:'misano-blue',name:'Misano Blue',code:'',finish:'metallic',hex:'#1d3f8f'},
 {id:'mediterranean-blue',name:'Mediterranean Blue',code:'',finish:'metallic',hex:'#22354f'},
 {id:'portimao-blue',name:'Portimao Blue',code:'C31',finish:'metallic',hex:'#2c63b5'},
 {id:'thundernight',name:'Thundernight',code:'C56',finish:'metallic',hex:'#3a2852'},
 {id:'frozen-grey',name:'Frozen Grey II',code:'C37',finish:'frozen',hex:'#62666a'},
 {id:'frozen-deep-green',name:'Frozen Deep Green',code:'C7L',finish:'frozen',hex:'#26382f'},
];
// The race grid (Tools/race.js): seven metallics that stay distinguishable
// side by side and at a distance (red, bright blue, purple, mid grey, silver,
// white, navy). The player keeps their own paint.
export const GRID=['san-francisco-red','portimao-blue','thundernight','skyscraper-grey','glacier-silver','mineral-white','mediterranean-blue']
 .map(id=>Z4_PAINTS.find(p=>p.id===id));
export const paintHex=paint=>parseInt(paint.hex.slice(1),16);
// Rim finishes BMW offers on its light-alloy wheels.
export const Z4_WHEELS=[
 {id:'ferric-grey',name:'Ferric Grey',rgb:[.16,.15,.14],metal:.55,rough:.4,hex:'#6f6c68'},
 {id:'jet-black',name:'Jet Black',rgb:[.012,.013,.016],metal:.35,rough:.22,hex:'#16171a'},
 {id:'orbit-grey',name:'Orbit Grey',rgb:[.09,.095,.1],metal:.6,rough:.32,hex:'#4a4d51'},
 {id:'reflex-silver',name:'Reflex Silver',rgb:[.6,.61,.63],metal:.85,rough:.28,hex:'#c9cbcd'},
 {id:'cerium-grey',name:'Cerium Grey',rgb:[.26,.265,.27],metal:.5,rough:.55,hex:'#8a8d90'},
 {id:'gold-bronze',name:'Gold Bronze',rgb:[.3,.21,.1],metal:.8,rough:.34,hex:'#8f7144'},
];
// M Sport brake calipers: blue as standard, red as an option; black and the
// M Carbon gold as BMW paints them on other M cars.
export const Z4_CALIPERS=[
 {id:'blue',name:'Blue',rgb:[.012,.113,.47],hex:'#1d5db6'},
 {id:'red',name:'Red',rgb:[.46,.012,.014],hex:'#b81c20'},
 {id:'black',name:'Black',rgb:[.012,.013,.016],hex:'#16171a'},
 {id:'gold',name:'Gold',rgb:[.5,.33,.06],hex:'#c69a3d'},
];
// Eight paints for a room's distinct cars (Tools/peer-room.js slots 0-7):
// as far apart as the palette allows, in the order slots are handed out.
export const ROOM_PAINTS=['san-francisco-red','portimao-blue','alpine-white','frozen-deep-green','thundernight','glacier-silver','black-sapphire','misano-blue']
 .map(id=>Z4_PAINTS.find(p=>p.id===id).hex);
// Wheel designs. Each is keyed by id with a name, the rim finishes it comes in
// (ids from Z4_WHEELS) and a mesh hook. `mesh: null` is the model's own wheel
// (Generated/car.glb). A modelled design sets `mesh(wheel)` to a function
// that returns an Object3D for one hub node (Wheel_FL, FR, RL, RR, glTF axes:
// x forward, y up, z right, hub at the origin); Tools/car-look.js hangs it on
// that node in place of the model's own parts and paints its Z4_FerricGrey /
// Z4_FerricFold materials with the chosen finish. The Wheels lane adds the
// real G29 designs here.
export const Z4_WHEEL_DESIGNS=[
 {id:'standard',name:'Standard',finishes:Z4_WHEELS.map(w=>w.id),mesh:null},
];
