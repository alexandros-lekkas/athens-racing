// BMW Z4 (G29) factory paints, wheel and caliper finishes: the one palette
// for every Z4 in the game (the player's car in the garage, the AI grid in
// Race, other drivers in a room). Only options BMW listed for the G29, by
// BMW's own names and codes: the German and Austrian Z4 customer price lists
// (03/2019, 03/2021, 07/2022, 11/2025), the 2018 launch and 2022 update press
// kits and the edition press releases (sources in game/LICENSING.md, "Real
// specs"). BMW publishes no colour values: `hex` is a close sRGB
// approximation of each paint in daylight, checked against the colour swatches
// in BMW's 2020 Z4 brochure. `finish` is the paint's own: solid
// (non-metallic), metallic, or frozen (BMW Individual matt metallic); a paint
// is offered only in its own finish. In the order the garage shows them.
export const Z4_PAINTS=[
 {id:'alpine-white',name:'Alpine White',code:'300',finish:'solid',hex:'#ecece7'},
 {id:'mineral-white',name:'Mineral White',code:'A96',finish:'metallic',hex:'#dfe2e1'},
 {id:'glacier-silver',name:'Glacier Silver',code:'A83',finish:'metallic',hex:'#bcc1c4'},
 {id:'skyscraper-grey',name:'Skyscraper Grey',code:'C4W',finish:'metallic',hex:'#6b7178'},
 {id:'frozen-grey',name:'Frozen Grey II',code:'C37',finish:'frozen',hex:'#6c6e6b'},
 {id:'black-sapphire',name:'Black Sapphire',code:'475',finish:'metallic',hex:'#101216'},
 {id:'misano-blue',name:'Misano Blue',code:'C1D',finish:'metallic',hex:'#0f5c9e'},
 {id:'portimao-blue',name:'Portimao Blue',code:'C31',finish:'metallic',hex:'#2756b0'},
 {id:'mediterranean-blue',name:'Mediterranean Blue',code:'C10',finish:'metallic',hex:'#13366f'},
 {id:'thundernight',name:'Thundernight',code:'C56',finish:'metallic',hex:'#3a2852'},
 {id:'san-francisco-red',name:'San Francisco Red',code:'C34',finish:'metallic',hex:'#a3120d'},
 {id:'frozen-deep-green',name:'Frozen Deep Green',code:'C7L',finish:'frozen',hex:'#26382f'},
];
const paint=id=>Z4_PAINTS.find(p=>p.id===id);
// The race grid (Tools/race.js): seven metallics that stay distinguishable
// side by side and at a distance (red, bright blue, purple, mid grey, silver,
// white, navy). The player keeps their own paint.
export const GRID=['san-francisco-red','portimao-blue','thundernight','skyscraper-grey','glacier-silver','mineral-white','mediterranean-blue'].map(paint);
// Rim finishes BMW lists for the G29's light-alloy wheels (price-list wording
// in Z4_WHEEL_DESIGNS). `bicolour` is Jet Black with burnished faces.
export const Z4_WHEELS=[
 {id:'ferric-grey',name:'Ferric Grey',rgb:[.16,.15,.14],metal:.55,rough:.4,hex:'#6f6c68'},
 {id:'bicolour',name:'Bicolour',rgb:[.009,.011,.015],metal:.35,rough:.22,hex:'#191b20'},
 {id:'jet-black',name:'Jet Black',rgb:[.012,.013,.016],metal:.35,rough:.22,hex:'#16171a'},
 {id:'orbit-grey',name:'Orbit Grey',rgb:[.09,.095,.1],metal:.6,rough:.32,hex:'#4a4d51'},
 {id:'cerium-grey',name:'Cerium Grey',rgb:[.26,.265,.27],metal:.5,rough:.55,hex:'#8a8d90'},
];
// M Sport brakes: blue-painted calipers with M lettering (2NH, standard on the
// M40i) or red high-gloss (3M2, from 2021). BMW offered no other colour.
export const Z4_CALIPERS=[
 {id:'blue',name:'Blue',rgb:[.009,.062,.32],hex:'#1c479a'},
 {id:'red',name:'Red',rgb:[.46,.012,.014],hex:'#b81c20'},
];
// Eight paints for a room's distinct cars: the room's integer paint slot
// (Tools/peer-room.js, 0-7) indexes this list. As far apart as the palette
// allows, in the order slots are handed out.
export const ROOM_PAINTS=['san-francisco-red','portimao-blue','alpine-white','frozen-deep-green','thundernight','glacier-silver','black-sapphire','misano-blue'].map(paint);
// G29 wheel castings, each only in the finishes BMW listed for it. The
// `standard` id is the car's own casting, the 19-inch 800 M: Bicolour Cerium
// Grey matt (1P5, M40i), and Bicolour Jet Black (1R8, 2024 editions).
export const Z4_WHEEL_DESIGNS=[
 {id:'standard',name:'19″ 800 M Double-spoke',finishes:['cerium-grey','bicolour']},
 {id:'772',name:'19″ 772 V-spoke',finishes:['ferric-grey']},
 {id:'798m',name:'18″ 798 M Double-spoke',finishes:['ferric-grey','orbit-grey']},
 {id:'799m',name:'19″ 799 M Double-spoke',finishes:['bicolour','jet-black']},
];
// Options earlier builds offered that BMW never listed for the G29, and the
// nearest real option a stored or received look takes instead (Tools/car-look.js
// cleanLook). Livery, stripe and pin are gone altogether: BMW sold no stripes for
// it, and such a look keeps its paint, wheels, calipers and plate. Wheels by casting; a finish a casting never had and that is not
// listed here takes the casting's first finish.
export const RETIRED={
 calipers:{black:'blue',gold:'red'},
 tint:{light:'clear',dark:'clear'},
 wheels:{standard:{'jet-black':'bicolour','orbit-grey':'cerium-grey','ferric-grey':'cerium-grey','reflex-silver':'cerium-grey','gold-bronze':'cerium-grey'}},
};
