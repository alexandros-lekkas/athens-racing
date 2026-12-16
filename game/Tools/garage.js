// The garage: the driver's own Z4 on the start grid, turned like a car on a
// showroom turntable, with the parts in a slim dock along the foot, the
// focused part's choices in a carousel just above it and the driver's card in
// the top corner, from which the goals open. Builder C (hill climb 1).
//
// Cost: DOM only. Choices go to the car through look.apply (material values
// and uniforms, no new programs). With the garage closed, frame() compares
// two strings and returns.
import {PAINTS,FINISHES,WHEELS,WHEEL_OPTIONS,CALIPERS,TINTS,LIVERIES,plateText,plateGreek,PLATE_MAX} from './car-look.js';
import {GOALS,goalFor} from './profile.js';
import {formatTime} from './trial.js';
import {titlePose} from './title.js';
import {padLabels} from './gamepad.js';
import {rude} from './leaderboard/worker.js';

const NAME='garage',GOALS_NAME='garage-goals';
const svg=(body,cls='ic',box='0 0 24 24')=>`<svg class="${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
const GLYPH={
 garage:'<path d="M12 2.2 23 8.4v13.4h-3.4V10.6H4.4v11.2H1V8.4z"/><path d="M6.4 12.6h11.2v2.2H6.4zM6.4 16.2h11.2v2.2H6.4zM6.4 19.8h11.2V22H6.4z"/>',
 lock:'<path fill-rule="evenodd" d="M6.6 10.2V7.4a5.4 5.4 0 0 1 10.8 0v2.8h1.8v12.3H4.8V10.2zm2.9 0h5V7.4a2.5 2.5 0 0 0-5 0z"/>',
 open:'<path fill-rule="evenodd" d="M6.6 10.2V7.4a5.4 5.4 0 0 1 10.4-2.1l-2.7 1.1A2.5 2.5 0 0 0 9.5 7.4v2.8h9.7v12.3H4.8V10.2z"/>',
 check:'<path d="M2.6 12.6 5 10.2l4.4 4.4 9.6-9.6 2.4 2.4-12 12z"/>',
 back:'<path d="M15.5 2.5 6 12l9.5 9.5 2.3-2.3L10.6 12l7.2-7.2z"/>',
};
const glyph=(n,cls='ic')=>svg(GLYPH[n],cls);

// The dock. Stripe and Pinstripe belong to the livery: they show only while
// it has a layout.
const CATS=[
 {key:'paint',label:'Paint',list:PAINTS},
 {key:'livery',label:'Livery',list:LIVERIES},
 {key:'stripe',label:'Stripe',list:PAINTS,sub:true},
 {key:'pin',label:'Pinstripe',list:PAINTS,sub:true},
 {key:'wheels',label:'Wheels',list:WHEEL_OPTIONS},
 {key:'calipers',label:'Calipers',list:CALIPERS},
 {key:'tint',label:'Tint',list:TINTS},
 {key:'plate',label:'Plate',list:null},
];
const NOUN={wheels:' wheels',calipers:' calipers',livery:'',stripe:' stripe',pin:' pinstripe'};
const LISTS={paint:PAINTS,finish:FINISHES,livery:LIVERIES,wheels:WHEELS,calipers:CALIPERS,tint:TINTS};
const goalOf=(key,id)=>goalFor(key==='stripe'||key==='pin'?'paint':key,id);
const paintHex=id=>(PAINTS.find(p=>p.id===id)??PAINTS[0]).swatch;
const km=m=>{const k=m/1000;return k<100?k.toFixed(1):String(Math.round(k));};
// Goal progress in words: "12.3 / 50 km", "2 / 3", nothing for a yes/no goal.
function progress(g){
 if(g.done||g.target<=1)return '';
 return g.unit==='km'?`${km(g.value)} / ${g.target/1000} km`:`${g.value} / ${g.target}`;
}

// ---- Chip art ------------------------------------------------------------------
function wheelArt({design,id,swatch}){
 // One mirrored half of the real casting, repeated around five axes.
 const paths={
  standard:'M.4-3 1.4-10 3.8-12 4.9-16.5 6-16 5-12 3.6-10 1.7-3Z',
  '772':'M1-3 2-8 4-15 4-17 7-15 5.5-14 3-8 1.8-3Z',
  '798m':'M.1-2.4 .8-8 1.7-16 3.8-15.6 2.3-8 1.2-3Z',
  '799m':'M1-3 1.5-7 2-7.5 2.5-17 3.7-17 2.2-3Z'
 };
 const bright=design==='standard'||id==='jet-black'?swatch:'#d8dbe0';
 const radius=design==='798m'?16:17.4;
 const spokes=[0,72,144,216,288].map(a=>`<g transform="rotate(${a})"><path d="${paths[design]}"/><path d="${paths[design]}" transform="scale(-1 1)"/></g>`).join('');
 return svg(`<circle r="23.5" fill="#0c0e11"/><circle r="${radius}" fill="#50545a" stroke="${bright}" stroke-width="1.2"/><circle r="12" fill="#34383c"/><g style="fill:${bright};stroke:${swatch};stroke-width:.55">${spokes}<circle r="4.4"/></g><circle r="1.9" fill="#0c0e11"/>`,'sw wheel','-24 -24 48 48');
}
function caliperArt(color){
 const holes=Array.from({length:10},(_,i)=>`<circle r="1.1" cx="0" cy="-14" transform="rotate(${i*36})"/>`).join('');
 return svg(`<circle r="21.5" fill="#6b7179"/><circle r="21.5" fill="none" stroke="#9aa1a9" stroke-width="1"/><g fill="#41464d">${holes}</g><circle r="8.4" fill="#262a30"/><path d="M8.6-19.6A21.5 21.5 0 0 1 21.3 3.2" fill="none" style="stroke:${color}" stroke-width="10" stroke-linecap="round"/><path d="M11.4-15.4A17 17 0 0 1 17.2 0" fill="none" stroke="#ffffff55" stroke-width="1.6" stroke-linecap="round"/>`,'sw caliper','-24 -24 48 48');
}
// A layout drawn on the car seen from above (centre, twin) or from the side.
function liveryArt(id,look){
 const body=paintHex(look.paint),band=paintHex(look.stripe),pin=paintHex(look.pin);
 if(id==='side')return svg(`<path d="M3 30h42l2-6-6-3-9-1-7-6H16l-6 6-6 1-2 4z" fill="${body}" stroke="#ffffff59" stroke-width=".8"/><path d="M5 25.2h38" stroke="${pin}" stroke-width="3.6"/><path d="M5 25.2h38" stroke="${band}" stroke-width="2"/><circle cx="12" cy="30" r="4.2" fill="#0c0e11"/><circle cx="37" cy="30" r="4.2" fill="#0c0e11"/>`,'sw livery','0 0 48 40');
 // From above, nose to the right: the bands run nose to tail, under the open cabin.
 const lanes=id==='twin'?[16.6,23.4]:id==='centre'?[20]:[];
 const w=id==='twin'?3.4:6;
 const bands=lanes.map(y=>`<rect x="2" y="${y-w/2-.9}" width="44" height="${w+1.8}" fill="${pin}"/><rect x="2" y="${y-w/2}" width="44" height="${w}" fill="${band}"/>`).join('');
 const shape='M5 12q0-4 5-4.6l26-.4q7 .4 9 4.5 1 4.5 1 8.5t-1 8.5q-2 4.1-9 4.5l-26-.4q-5-.6-5-4.6z';
 return svg(`<defs><clipPath id="gx-top-${id}"><path d="${shape}"/></clipPath></defs><path d="${shape}" fill="${body}" stroke="#ffffff59" stroke-width=".8"/><g clip-path="url(#gx-top-${id})">${bands}</g><path d="M17 12.6h8l2.6 2v10.8l-2.6 2h-8q-1.6-7.4 0-14.8z" fill="#0b0f14"/>`,'sw livery','0 0 48 40');
}
function art(key,item,look){
 if(key==='paint'||key==='stripe'||key==='pin')return `<i class="sw paint" style="--c:${item.swatch}"></i>`;
 if(key==='finish')return `<i class="sw paint ${item.id}" style="--c:${paintHex(look.paint)}"></i>`;
 if(key==='wheels')return wheelArt(item);
 if(key==='calipers')return caliperArt(item.swatch);
 if(key==='tint')return `<i class="sw tint" style="--o:${(item.opacity*1.25).toFixed(2)}"></i>`;
 if(key==='livery')return liveryArt(item.id,look);
 return '';
}
// A small flat swatch for a part (toast, goals).
function mini(part,id){
 const item=LISTS[part]?.find(x=>x.id===id);
 if(!item)return '';
 if(part==='finish')return `<i class="gx-mini ${id}" style="--c:#8f9aa6"></i>`;
 if(part==='livery')return `<i class="gx-mini lv" style="--c:#2a3440"></i>`;
 return `<i class="gx-mini${part==='wheels'?' round':''}" style="--c:${item.swatch}"></i>`;
}
const partName=(part,id)=>(LISTS[part]?.find(x=>x.id===id)?.name??id)+(NOUN[part]??'');

const css=`
#trial #trial-garage{background:radial-gradient(ellipse 62% 54% at 50% 50%,transparent 55%,#050a1240),linear-gradient(180deg,#050a128c 0,transparent 19%,transparent 60%,#050a12d9 100%);touch-action:none;cursor:grab;overflow:hidden}
#trial #trial-garage.drag{cursor:grabbing}
#trial-garage .item{outline:none}
#trial #trial-garage .headbar,#trial #trial-gxgoals .headbar{pointer-events:none}
/* Driver's card: off the right edge, cut on the shared 10 degree line. */
#trial #trial-garage .gx-card{position:absolute;right:0;top:3.6rem;width:37rem;padding:1.7rem 5.2rem 1.9rem 4.6rem;display:grid;gap:1.15rem;justify-items:stretch;white-space:nowrap;cursor:pointer;
 background:linear-gradient(115deg,#1b3047e8,#08111ced 62%);clip-path:polygon(2.9rem 0,100% 0,100% 100%,0 100%);box-shadow:inset 0 .13rem #d3ecff59;color:#fff}
#trial #trial-garage .gx-card:focus{background:linear-gradient(170deg,#3d5d80f0,#15263cf2)}
#trial #trial-garage .gx-card::after{content:"";position:absolute;left:0;right:0;bottom:0;height:.42rem;background:transparent}
#trial #trial-garage .gx-card:focus::after{background:var(--accent);box-shadow:0 0 1rem #ff3b2f80}
#trial-garage .gx-who,#trial-gxgoals .gx-who{font:italic 900 3.7rem/1 var(--display);letter-spacing:.005em;overflow:hidden;text-overflow:ellipsis}
#trial-garage .gx-best,#trial-gxgoals .gx-best{display:flex;align-items:center;gap:1.4rem;font:italic 800 3rem/1 var(--display)}
#trial-garage .gx-best .none,#trial-gxgoals .gx-best .none{color:var(--mute)}
.gx-medals{display:flex;gap:.55rem;margin-left:auto}
.gx-medals i{display:block;width:1.9rem;height:1.9rem;border-radius:50%;box-shadow:inset 0 0 0 .16rem color-mix(in srgb,var(--m,#8796a8) 75%,#8796a8);opacity:.6}
.gx-medals i.on{background:radial-gradient(circle at 35% 30%,#fff9,transparent 55%),var(--m);box-shadow:inset 0 0 0 .14rem #0005,0 0 .7rem color-mix(in srgb,var(--m) 45%,transparent);opacity:1}
#trial-garage .gx-stats,#trial-gxgoals .gx-stats{display:flex;gap:2.4rem;font:600 2rem/1 var(--display);letter-spacing:.03em;color:#c6d2df}
.gx-stats b{margin-right:.5rem;font:italic 800 2.6rem/1 var(--display);color:#fff;letter-spacing:0}
#trial-garage .gx-goals{display:flex;align-items:center;gap:1.2rem;font:600 2.05rem/1 var(--display);letter-spacing:.04em;color:#dfe7f0}
.gx-segs{display:flex;gap:.3rem;flex:1}
.gx-segs i{flex:1;height:1.25rem;background:#ffffff3d;transform:skewX(-10deg)}
.gx-segs i.on{background:linear-gradient(#fff,#c4d4e4)}
#trial-garage .gx-goals b{font:italic 800 2.5rem/1 var(--display);color:#fff}
#trial-garage .gx-open{display:flex;margin-left:.6rem}
#trial-garage .gx-open .cap{min-width:2.5rem;height:2.5rem;font-size:2rem}
/* The carousel: the focused choice sits centred above the dock. */
#trial #trial-garage .gx-strip{position:absolute;left:0;right:0;bottom:11.2rem;height:12.6rem;display:block;background:none;cursor:default;clip-path:none}
#trial-garage .gx-rail{position:absolute;left:0;right:0;top:0;height:9.6rem;overflow:hidden;
 mask-image:linear-gradient(90deg,transparent 3%,#000 14%,#000 86%,transparent 97%)}
#trial-garage .gx-track{position:absolute;left:50%;top:0;height:100%;display:flex;align-items:center;gap:1.5rem;transition:transform .24s var(--out)}
#trial-garage .gx-chip{position:relative;flex:none;width:6.6rem;height:6.6rem;display:grid;place-items:center;cursor:pointer;opacity:.8;transition:transform .16s var(--out),opacity .16s}
#trial-garage .gx-chip.cur{opacity:1;transform:scale(1.2)}
#trial-garage .gx-chip::after{content:"";position:absolute;left:30%;right:30%;bottom:-.5rem;height:.3rem;background:transparent;transform:skewX(-10deg)}
#trial-garage .gx-chip.on::after{background:#ffffffb0}
#trial-garage .gx-chip.cur::after{left:12%;right:12%;bottom:-.85rem;height:.45rem;background:#fff}
#trial-garage .gx-strip:focus-within .gx-chip.cur::after{background:var(--accent);box-shadow:0 0 .9rem #ff3b2f90}
#trial-garage .sw{display:block;flex:none}
#trial-garage .sw.paint{width:5.6rem;height:4.6rem;transform:skewX(-10deg);
 background:linear-gradient(162deg,color-mix(in srgb,var(--c) 52%,#fff) 0,var(--c) 36%,color-mix(in srgb,var(--c) 64%,#000) 100%);box-shadow:inset 0 .14rem #ffffff60,inset 0 -.2rem #0006,0 .35rem .9rem #000a}
#trial-garage .sw.paint.metallic{background:linear-gradient(118deg,color-mix(in srgb,var(--c) 70%,#000) 0,color-mix(in srgb,var(--c) 40%,#fff) 38%,color-mix(in srgb,var(--c) 85%,#000) 55%,color-mix(in srgb,var(--c) 55%,#fff) 72%,color-mix(in srgb,var(--c) 60%,#000) 100%)}
#trial-garage .sw.paint.matte{background:color-mix(in srgb,var(--c) 88%,#6a6f76);box-shadow:inset 0 0 0 .1rem #ffffff1a,0 .35rem .9rem #000a}
#trial-garage .sw.tint{width:6rem;height:4.2rem;clip-path:polygon(16% 0,84% 0,100% 100%,0 100%);
 background:linear-gradient(rgba(4,8,12,var(--o)),rgba(4,8,12,var(--o))),linear-gradient(165deg,#d8ecff,#7ea7c9 45%,#3e6488)}
#trial-garage .sw.wheel,#trial-garage .sw.caliper{width:6rem;height:6rem;border-radius:50%;filter:drop-shadow(0 .3rem .5rem #000a)}
#trial-garage .sw.livery{width:6.4rem;height:5.3rem;filter:drop-shadow(0 .3rem .5rem #000a)}
#trial-garage .gx-chip.lock .sw{filter:brightness(.8) saturate(.85)}
#trial-garage .gx-chip.lock .sw.wheel,#trial-garage .gx-chip.lock .sw.caliper,#trial-garage .gx-chip.lock .sw.livery{filter:brightness(.8) saturate(.85) drop-shadow(0 .3rem .5rem #000a)}
#trial-garage .gx-chip .gx-lock{position:absolute;width:2.9rem;height:2.9rem;padding:.45rem;border-radius:50%;background:#0a1019d9;fill:#fff;box-shadow:0 .1rem .4rem #000a}
#trial-garage .gx-label{position:absolute;left:50%;bottom:0;height:2.6rem;transform:translateX(-50%);display:flex;align-items:center;gap:1.3rem;white-space:nowrap;
 font:italic 800 2.9rem/1 var(--display);text-shadow:0 .15rem .45rem #000d;pointer-events:none}
#trial-garage .gx-label .why{display:flex;align-items:center;gap:.7rem;font:600 2.15rem/1 var(--display);letter-spacing:.03em;color:#d3dde8}
#trial-garage .gx-label .why .ic{width:1.9rem;height:1.9rem}
#trial-garage .gx-label .why small{font:inherit;color:#aebccb}
/* The plate: printed as the car wears it, typed straight onto. */
#trial-garage .gx-plate{position:absolute;left:50%;top:.9rem;transform:translateX(-50%);width:33rem;height:6.8rem;display:flex;align-items:stretch;
 background:#f4f4ef;box-shadow:inset 0 0 0 .3rem #202226,0 .4rem 1.2rem #000b;cursor:text}
#trial-garage .gx-eu{flex:none;width:3.6rem;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:.6rem;margin:.3rem 0 .3rem .3rem;background:#1d4fb0;color:#fff;font:600 1.7rem/1 var(--display);font-style:normal}
#trial-garage .gx-eu::before{content:"";width:1.7rem;height:1.7rem;margin-bottom:auto;margin-top:.8rem;border-radius:50%;border:.22rem dotted #f5cf2a}
#trial-garage .gx-plate input{all:unset;flex:1;min-width:0;text-align:center;font:600 5rem/1 "Barlow Condensed","Inter",sans-serif;font-style:normal;letter-spacing:.06em;color:#16181b;text-transform:uppercase;caret-color:var(--accent)}
#trial-garage .gx-plate input::placeholder{color:#8a9099;font-size:3.6rem;letter-spacing:.04em}
#trial-garage .gx-strip:focus .gx-plate,#trial-garage .gx-plate:focus-within{box-shadow:inset 0 0 0 .3rem #202226,0 0 0 .32rem var(--accent),0 .4rem 1.2rem #000b}
#trial-garage .gx-strip.bad .gx-plate{box-shadow:inset 0 0 0 .3rem #202226,0 0 0 .32rem var(--behind),0 .4rem 1.2rem #000b}
#trial-garage .gx-strip.bad .gx-plate input{color:#a3560b}
#trial-garage .gx-strip.bad .gx-label,#trial-garage .gx-strip.bad .gx-label .why{color:var(--behind)}
#trial-garage .gx-strip:not(.plate) .gx-plate,#trial-garage .gx-strip.plate .gx-rail{display:none}
/* The dock: the parts, one slim bar; the pad's bumpers at its ends. */
#trial #trial-garage .gx-dock{position:absolute;left:50%;bottom:5.4rem;transform:translateX(-50%);height:5rem;padding:0 1.6rem;display:flex;align-items:stretch;gap:0;cursor:default;
 background:linear-gradient(100deg,#0b1521e0,#142438e8);clip-path:polygon(.9rem 0,100% 0,calc(100% - .9rem) 100%,0 100%);box-shadow:inset 0 .13rem #d3ecff47}
#trial #trial-garage .gx-dock:focus{background:linear-gradient(170deg,#3a5878f0,#15263cf2)}
#trial-garage .gx-tab{position:relative;display:flex;align-items:center;gap:.7rem;padding:0 1.75rem;font:italic 800 2.55rem/1 var(--display);letter-spacing:.015em;color:#b7c4d4;cursor:pointer}
#trial-garage .gx-tab:hover{color:#fff}
#trial-garage .gx-tab.sub{padding:0 1.25rem;font-size:2.15rem;color:#9fb0c3}
#trial-garage .gx-tab.sub::before{content:"";width:1.15rem;height:1.15rem;background:var(--c);transform:skewX(-10deg);box-shadow:0 0 0 .12rem #ffffff40}
#trial-garage .gx-tab.on{color:#fff}
#trial-garage .gx-tab.off{opacity:.35;cursor:default}
#trial-garage .gx-tab.off:hover{color:#9fb0c3}
#trial-garage .gx-tab.on::after{content:"";position:absolute;left:1.2rem;right:1.2rem;bottom:0;height:.42rem;background:#fff}
#trial-garage .gx-dock:focus .gx-tab.on::after{background:var(--accent);box-shadow:0 0 1rem #ff3b2f80}
#trial-garage .gx-bump{display:flex;align-items:center;padding:0 .6rem}
#trial-garage .gx-btn{display:grid;place-items:center;min-width:3.6rem;height:2.7rem;padding:0 .6rem;border-radius:.7rem;background:#d8e3ef;color:var(--ink);font:800 1.85rem/1 var(--face);font-style:normal}
#trial-garage .gx-btn::before{content:attr(data-k)}
#trial:not([data-input=pad]) #trial-garage .gx-bump{display:none}
/* Back sits in the prompt bar's row, like the bar's own items. */
#trial-garage .gx-back,#trial-gxgoals .gx-back{position:absolute;left:0;bottom:0;height:4.45rem;padding:0 3rem 0 6rem;display:flex;align-items:center;border:0;background:none;color:#eef2f6;font:700 2.33rem/1 var(--face);letter-spacing:-.015em;text-transform:uppercase;cursor:pointer}
#trial-garage .gx-back:hover,#trial-gxgoals .gx-back:hover{color:#fff;text-decoration:underline .2rem var(--accent);text-underline-offset:.5rem}
#trial .gx-back .gx-chev{display:none}
/* Goals: the card opened down the right side; the car moves left. */
#trial #trial-gxgoals{background:linear-gradient(270deg,#050a12b0,transparent 55%);overflow:hidden}
#trial #trial-gxgoals .gx-panel{position:absolute;right:0;top:3.6rem;bottom:5.4rem;width:62rem;padding:1.7rem 5.2rem 2rem 13.2rem;display:flex;flex-direction:column;gap:1.15rem;white-space:nowrap;
 background:linear-gradient(115deg,#1b3047ee,#08111cf2 45%,#0a1522ee);clip-path:polygon(10.6rem 0,100% 0,100% 100%,0 100%);box-shadow:inset 0 .13rem #d3ecff59}
#trial-gxgoals .gx-head{display:grid;gap:1.5rem}
#trial-gxgoals .gx-list{display:flex;flex-direction:column;gap:.25rem;margin-top:1.3rem}
#trial #trial-gxgoals .gx-goal{position:relative;height:4.5rem;display:grid;grid-template-columns:2.6rem 1fr auto 6.4rem;align-items:center;gap:1.5rem;padding:0 1.4rem 0 1.6rem;color:#c3cfdc;cursor:default;background:#ffffff08}
#trial #trial-gxgoals .gx-goal:focus{background:linear-gradient(170deg,#3a5878f0,#15263cf2);color:#fff}
#trial #trial-gxgoals .gx-goal:focus::before{content:"";position:absolute;left:0;top:0;bottom:0;width:.42rem;background:var(--accent)}
#trial-gxgoals .gx-goal .n{font:italic 800 2.55rem/1 var(--display)}
#trial-gxgoals .gx-goal.done{color:#fff}
#trial-gxgoals .gx-goal .st{width:2.2rem;height:2.2rem;fill:currentColor}
#trial-gxgoals .gx-goal:not(.done) .st{fill:#7d8b9b}
#trial-gxgoals .gx-goal .p{font:600 2.1rem/1 var(--display);letter-spacing:.02em;color:#aebccb}
#trial-gxgoals .gx-goal .gv{display:flex;gap:.5rem;justify-content:flex-end}
#trial-gxgoals .gx-goal::after{content:"";position:absolute;left:5.7rem;bottom:0;height:.2rem;width:calc((100% - 7.1rem)*var(--k));background:#ffffff80}
#trial-gxgoals .gx-goal.done::after{display:none}
.gx-mini{display:block;width:2.1rem;height:2.1rem;flex:none;background:linear-gradient(160deg,color-mix(in srgb,var(--c) 55%,#fff),var(--c) 45%,color-mix(in srgb,var(--c) 70%,#000));transform:skewX(-10deg);box-shadow:0 0 0 .1rem #ffffff38}
.gx-mini.round{border-radius:50%;transform:none;box-shadow:inset 0 0 0 .45rem #0c0e11,0 0 0 .1rem #ffffff38}
.gx-mini.metallic{background:linear-gradient(118deg,#3d444c,#e8edf2 40%,#5b636c 58%,#c9d1d9 76%,#444b53)}
.gx-mini.matte{background:#7d858e}
.gx-mini.lv{background:linear-gradient(90deg,var(--c) 30%,#f4f4ef 30% 42%,var(--c) 42% 58%,#f4f4ef 58% 70%,var(--c) 70%)}
/* Unlocks: a short notice off the right edge, wherever the driver is. */
#gx-toasts{position:absolute;right:0;top:12.4rem;display:flex;flex-direction:column;align-items:flex-end;gap:.6rem;pointer-events:none;z-index:3}
body[data-view=garage] #gx-toasts,body[data-view=garage-goals] #gx-toasts{top:3.6rem;right:auto;left:50%;transform:translateX(-50%);align-items:center}
#gx-toasts .gx-toast{height:6rem;padding:0 4.6rem 0 3.4rem;display:flex;align-items:center;gap:1.4rem;white-space:nowrap;color:#fff;
 background:linear-gradient(115deg,#1d3349f2,#08111cf5);clip-path:polygon(1.06rem 0,100% 0,100% 100%,0 100%);box-shadow:inset 0 .13rem #d3ecff70,inset .42rem 0 var(--accent);
 animation:gx-in .26s var(--out) both,gx-out .3s ease-in 4.7s forwards}
body[data-view=garage] #gx-toasts .gx-toast,body[data-view=garage-goals] #gx-toasts .gx-toast{clip-path:polygon(1.06rem 0,100% 0,calc(100% - 1.06rem) 100%,0 100%);padding:0 3.4rem}
#gx-toasts .gx-toast .ic{width:2.5rem;height:2.5rem;color:#fff}
#gx-toasts .gx-toast b{font:italic 900 2.8rem/1 var(--display)}
#gx-toasts .gx-toast .parts{display:flex;align-items:center;gap:.7rem;font:600 2.1rem/1 var(--display);letter-spacing:.02em;color:#d3dde8}
#gx-toasts .gx-toast .parts .gx-mini{margin-left:.6rem}
@keyframes gx-in{from{opacity:0;transform:translateX(3rem)}}
@keyframes gx-out{to{opacity:0;transform:translateX(2rem)}}
@media (prefers-reduced-motion:reduce){#trial-garage .gx-track{transition:none}}
/* ---- Phones: same composition in pixels; the car keeps the middle. ---- */
html[data-touch] #trial #trial-garage{display:block;padding:0;overflow:hidden;touch-action:none;
 background:linear-gradient(180deg,#050a12b8 0,transparent 24%,transparent 62%,#050a12e6 86%)}
html[data-touch] #trial-garage .headbar{display:none}
html[data-touch] #trial #trial-garage .gx-back,html[data-touch] #trial #trial-gxgoals .gx-back{position:absolute;left:calc(6px + env(safe-area-inset-left));top:calc(8px + env(safe-area-inset-top));bottom:auto;height:44px;padding:0 14px 0 6px;
 display:flex;align-items:center;gap:4px;width:auto;background:#141e2bd9;clip-path:polygon(0 0,100% 0,calc(100% - 8px) 100%,0 100%);font:italic 800 19px/1 var(--display);color:#fff}
html[data-touch] #trial-garage .gx-back .pb,html[data-touch] #trial-gxgoals .gx-back .pb{display:flex;align-items:center;gap:2px}
html[data-touch] #trial .gx-back .gx-chev{display:block;width:22px;height:22px;fill:#fff}
html[data-touch] #trial #trial-garage .gx-card{right:0;top:calc(8px + env(safe-area-inset-top));width:min(236px,64vw);min-height:0;padding:9px 12px 10px 22px;gap:7px;display:grid;justify-content:stretch;
 clip-path:polygon(14px 0,100% 0,100% 100%,0 100%);background:linear-gradient(115deg,#1b3047e8,#08111ced 62%)}
html[data-touch] #trial-garage .gx-who{display:block;font:italic 900 20px/1 var(--display)}
html[data-touch] #trial-garage .gx-best{display:flex;gap:8px;font:italic 800 17px/1 var(--display)}
html[data-touch] .gx-medals{display:flex;gap:4px}
html[data-touch] .gx-medals i{display:block;width:11px;height:11px;border-radius:50%}
html[data-touch] #trial-garage .gx-stats{display:flex;gap:10px;font:600 12px/1 var(--display);color:#c6d2df}
html[data-touch] .gx-stats b{display:inline;margin-right:3px;font:italic 800 15px/1 var(--display);color:#fff}
html[data-touch] #trial-garage .gx-goals{display:flex;align-items:center;gap:7px;font:600 12px/1 var(--display)}
html[data-touch] .gx-segs{display:flex;gap:2px;flex:1}
html[data-touch] .gx-segs i{display:block;flex:1;height:7px}
html[data-touch] #trial-garage .gx-goals b{display:inline;font:italic 800 15px/1 var(--display)}
html[data-touch] #trial #trial-garage .gx-strip{display:block;left:0;right:0;width:auto;bottom:calc(64px + env(safe-area-inset-bottom));height:96px;min-height:0;padding:0;background:none;clip-path:none}
html[data-touch] #trial-garage .gx-rail{display:block;height:68px;mask-image:linear-gradient(90deg,transparent,#000 16%,#000 84%,transparent)}
html[data-touch] #trial-garage .gx-track{display:flex;gap:12px}
html[data-touch] #trial-garage .gx-chip{display:grid;width:50px;height:50px}
html[data-touch] #trial-garage .gx-chip::after{content:"";display:block}
html[data-touch] #trial-garage .sw{display:block}
html[data-touch] #trial-garage .sw.paint{width:42px;height:34px}
html[data-touch] #trial-garage .sw.tint{width:46px;height:32px}
html[data-touch] #trial-garage .sw.wheel,html[data-touch] #trial-garage .sw.caliper{width:46px;height:46px}
html[data-touch] #trial-garage .sw.livery{width:50px;height:42px}
html[data-touch] #trial-garage .gx-chip .gx-lock{width:18px;height:18px}
html[data-touch] #trial-garage .gx-label{display:flex;height:24px;gap:9px;font:italic 800 20px/1 var(--display)}
html[data-touch] #trial-garage .gx-label .why{display:flex;gap:5px;font:600 14px/1 var(--display)}
html[data-touch] #trial-garage .gx-label .why .ic{width:13px;height:13px}
html[data-touch] #trial-garage .gx-plate{display:flex;top:6px;width:min(250px,70vw);height:54px}
html[data-touch] #trial-garage .gx-eu{display:flex;width:26px;font-size:12px;padding-bottom:5px}
html[data-touch] #trial-garage .gx-eu::before{content:"";display:block;width:12px;height:12px;margin-top:6px}
html[data-touch] #trial-garage .gx-plate input{font-size:36px;user-select:text;-webkit-user-select:text}
html[data-touch] #trial-garage .gx-plate input::placeholder{font-size:26px}
html[data-touch] #trial #trial-garage .gx-dock{display:flex;left:0;right:0;width:auto;transform:none;bottom:calc(8px + env(safe-area-inset-bottom));height:48px;min-height:0;padding:0 6px;justify-content:safe center;overflow-x:auto;scrollbar-width:none;clip-path:none;touch-action:pan-x;
 mask-image:linear-gradient(90deg,transparent,#000 5%,#000 92%,transparent)}
html[data-touch] #trial-garage .gx-tab{display:flex;flex:none;padding:0 6.5px;font:italic 800 15px/1 var(--display)}
html[data-touch] #trial-garage .gx-tab.sub{padding:0 5px;font-size:13px;gap:3px}
/* A phone's dock has no room to rest the stripe colours: they appear with a layout. */
html[data-touch] #trial-garage .gx-tab.off{display:none}
html[data-touch] #trial-garage .gx-tab.sub::before{content:"";display:block;width:8px;height:8px}
html[data-touch] #trial-garage .gx-tab.on::after{content:"";display:block;left:6px;right:6px;height:3px}
html[data-touch] #trial #trial-gxgoals{display:block;padding:0;overflow:auto;touch-action:pan-y;background:#060b14e6}
html[data-touch] #trial-gxgoals .headbar{display:none}
html[data-touch] #trial #trial-gxgoals .gx-panel{position:static;width:auto;margin:calc(60px + env(safe-area-inset-top)) 0 0;padding:0 14px calc(20px + env(safe-area-inset-bottom)) 16px;display:flex;gap:8px;clip-path:none;background:none;box-shadow:none}
html[data-touch] #trial-gxgoals .gx-head{display:grid;gap:10px}
html[data-touch] #trial-gxgoals .gx-who{display:block;font:italic 900 30px/1 var(--display)}
html[data-touch] #trial-gxgoals .gx-best{display:flex;gap:10px;font:italic 800 22px/1 var(--display)}
html[data-touch] #trial-gxgoals .gx-stats{display:flex;gap:14px;font:600 14px/1 var(--display);color:#c6d2df}
html[data-touch] #trial-gxgoals .gx-list{display:flex;gap:4px;margin-top:8px}
html[data-touch] #trial #trial-gxgoals .gx-goal{display:grid;height:48px;min-height:0;grid-template-columns:18px 1fr auto 46px;gap:10px;padding:0 10px;clip-path:none;justify-content:stretch;background:#ffffff0a}
html[data-touch] #trial-gxgoals .gx-goal .n{display:block;font:italic 800 18px/1 var(--display)}
html[data-touch] #trial-gxgoals .gx-goal .p{display:block;font:600 14px/1 var(--display)}
html[data-touch] #trial-gxgoals .gx-goal .st{width:16px;height:16px}
html[data-touch] #trial-gxgoals .gx-goal .gv{display:flex;gap:4px}
html[data-touch] #trial-gxgoals .gx-goal:not(.done)::after{content:"";display:block;left:38px;width:calc((100% - 48px)*var(--k));height:2px}
html[data-touch] .gx-mini{display:block;width:14px;height:14px}
html[data-touch] #gx-toasts{top:calc(64px + env(safe-area-inset-top))}
html[data-touch] body[data-view=garage] #gx-toasts{top:calc(150px + env(safe-area-inset-top))}
html[data-touch] #gx-toasts .gx-toast{height:42px;padding:0 16px 0 14px;gap:8px}
html[data-touch] #gx-toasts .gx-toast b{font-size:18px}
html[data-touch] #gx-toasts .gx-toast .parts{font-size:14px;gap:5px}
html[data-touch] #gx-toasts .gx-toast .ic{width:16px;height:16px}
/* Portrait phones: every choice at once, a centred grid of up to six a row, no sliding. */
@media (orientation:portrait){
 html[data-touch] #trial #trial-garage .gx-strip{height:154px}
 html[data-touch] #trial-garage .gx-rail{height:120px;overflow:visible;mask-image:none}
 html[data-touch] #trial-garage .gx-track{position:static;width:min(100%,360px);height:auto;margin:0 auto;flex-wrap:wrap;justify-content:center;align-content:center;row-gap:14px;transform:none!important;transition:none}
}
@media (orientation:landscape){
 html[data-touch] #trial #trial-garage .gx-strip{bottom:calc(52px + env(safe-area-inset-bottom));height:80px}
 html[data-touch] #trial-garage .gx-rail{height:56px}
 html[data-touch] #trial #trial-garage .gx-dock{height:40px;left:50%;right:auto;transform:translateX(-50%);max-width:100%}
 html[data-touch] #trial #trial-garage .gx-card{width:220px}
}
`;

export function garageScreen({trial,look,profile,touch}){
 const root=document.getElementById('trial');
 const style=document.createElement('style');style.textContent=css;root.append(style);
 const B=(k,cls='key')=>`<i class="${cls}" data-button="${k}" data-k="${k}"></i>`;
 const backMarkup=`<span class="pb">${glyph('back','gx-chev')}<span class="gp">${B('B')}</span><span class="kb"><i class="cap" data-k="Esc"></i></span>Back</span>`;

 // ---- The garage screen -------------------------------------------------------
 const el=document.createElement('div');
 el.className='screen';el.id='trial-garage';el.hidden=true;
 el.innerHTML=`<div class="headbar"><span class="blk">${glyph('garage')}</span><h2>Garage</h2></div>
<button class="item gx-card" id="trial-garage-card" aria-label="Driver and goals"></button>
<div class="item gx-strip" id="trial-garage-strip" tabindex="-1" role="listbox" aria-label="Choices">
 <div class="gx-rail"><div class="gx-track"></div></div>
 <label class="gx-plate"><i class="gx-eu">GR</i><input id="trial-garage-plate" aria-label="Number plate" maxlength="${PLATE_MAX+2}" placeholder="Standard" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"></label>
 <div class="gx-label" aria-live="polite"></div>
</div>
<div class="item gx-dock" id="trial-garage-dock" tabindex="-1" role="tablist" aria-label="Parts"></div>
<button class="gx-back" type="button">${backMarkup}</button>`;
 const $=s=>el.querySelector(s);
 const card=$('.gx-card'),strip=$('.gx-strip'),track=$('.gx-track'),label=$('.gx-label'),dock=$('.gx-dock'),input=$('input');

 // ---- Goals: a screen of its own over the garage, so Back closes only it ---------
 const goalsEl=document.createElement('div');
 goalsEl.className='screen';goalsEl.id='trial-gxgoals';goalsEl.hidden=true;
 goalsEl.innerHTML=`<div class="headbar"><span class="blk">${glyph('check')}</span><h2>Goals</h2></div>
<div class="gx-panel"><div class="gx-head"></div><div class="gx-list" role="list"></div></div>
<button class="gx-back" type="button">${backMarkup}</button>`;
 const goalHead=goalsEl.querySelector('.gx-head'),goalList=goalsEl.querySelector('.gx-list');

 // ---- State -------------------------------------------------------------------
 let cat=0;                     // index into CATS
 const cursor={};               // key -> index of the choice under the cursor
 let previewing=false;          // the car shows a locked choice
 const saved=()=>profile.look;
 // Stripe and Pinstripe keep their places in the dock; without a layout they rest dimmed and are skipped.
 const cats=()=>CATS;
 const inert=c=>!!c.sub&&saved().livery==='none';
 const current=()=>cats()[Math.min(cat,cats().length-1)];
 const indexOf=(c,look=saved())=>Math.max(0,c.list.findIndex(x=>x.id===look[c.key]&&(c.key!=='wheels'||x.design===look.design)));
 const unlocked=(key,id)=>profile.unlocked(key,id);

 // ---- Camera: a turntable round the car ------------------------------------------
 let wheelFocus=0,yaw=.62,lift=0,zoom=1,idle=0,age=0,showing=false,lastState=trial.state,bumpers=[false,false],goalKey=false,creep=1;
 // The grid's right-hand side is barriers, a lamp post and cones within the
 // orbit: the turntable keeps to the open arc from the front three-quarter
 // round the left flank to the tail (radians from ahead towards the car's left).
 const ARC=[.05,3.45],hold=a=>Math.max(ARC[0],Math.min(ARC[1],a));
 const base=aspect=>7.25+Math.max(0,Math.min(2.4,(1.5-aspect)*2.2));
 const ease=x=>x>=1?1:x*x*(3-2*x);
 function pose(goals){
  return (t,aspect)=>{
   const want={angle:yaw,radius:base(aspect)*zoom,height:Math.max(.7,Math.min(3,1.38+lift)),offset:goals&&aspect>1.2?-.26:0};
   // Move in smoothly when browsing Wheels. Keep drag, lift and zoom.
   // The cropped view stays on the open side of the front-left hub.
   if(wheelFocus>0&&!goals){
    const f=ease(wheelFocus),angle=1.16+(yaw-.62)*.48;
    want.forward=1.265*f;want.left=.916*f;want.aimY=.55-.36*f;
    want.angle+=(angle-want.angle)*f;
    want.radius+=(1.89*zoom-want.radius)*f;
    want.height+=(.59+.38*lift-want.height)*f;
   }
   const k=ease(Math.min(1,age/.75));
   if(k>=1)return want;
   // Ease out of the title's framing as the garage opens.
   const from=titlePose(t,aspect,false);
   return {angle:from.angle+(want.angle-from.angle)*k,radius:from.radius+(want.radius-from.radius)*k,
    forward:(want.forward??0)*k,left:(want.left??0)*k,aimY:.55+((want.aimY??.55)-.55)*k,
    height:from.height+(want.height-from.height)*k,offset:from.offset+(want.offset-from.offset)*k};
  };
 }
 // Fit the car's width on narrow panes by widening the vertical angle.
 const fov=aspect=>360/Math.PI*Math.atan(Math.max(Math.tan(19*Math.PI/180),2.6/(base(aspect)*aspect)));
 // The free-look camera (Tools/look.js) must not take the right stick while the garage turns the car.
 const lookCtl=trial.game?.look,muted=lookCtl&&Object.getOwnPropertyDescriptor(lookCtl,'muted');
 if(muted?.set&&muted.configurable)Object.defineProperty(lookCtl,'muted',{get:muted.get,set(v){muted.set.call(this,v||showing);},configurable:true,enumerable:true});

 // Drag the scene (mouse or touch) to turn the car; the wheel zooms.
 let drag=null;
 el.addEventListener('pointerdown',e=>{
  if(e.button>0||e.target.closest('.item,button,input,label'))return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY};
  try{el.setPointerCapture(e.pointerId);}catch{}
  el.classList.add('drag');idle=0;
 });
 el.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const h=Math.max(1,innerHeight);
  yaw=hold(yaw-(e.clientX-drag.x)/h*2.4);
  lift=Math.max(-.68,Math.min(1.6,lift+(e.clientY-drag.y)/h*2.2));
  drag.x=e.clientX;drag.y=e.clientY;idle=0;
 });
 const drop=e=>{if(drag&&e.pointerId===drag.id){drag=null;el.classList.remove('drag');}};
 el.addEventListener('pointerup',drop);el.addEventListener('pointercancel',drop);
 el.addEventListener('wheel',e=>{if(e.target.closest('.gx-dock'))return;e.preventDefault();zoom=Math.max(.78,Math.min(1.32,zoom*Math.exp(e.deltaY*.001)));idle=0;},{passive:false});

 // ---- Driver's card and goals -----------------------------------------------------
 const medalsHtml=()=>`<span class="gx-medals">${['bronze','silver','gold','author'].map(m=>`<i class="${m}${profile.medals[m]?' on':''}" title="${m}"></i>`).join('')}</span>`;
 const bestHtml=()=>profile.best?`<span>${formatTime(profile.best)}</span>`:'<span class="none">—:——.———</span>';
 const statsHtml=()=>{const t=profile.totals;return `<span><b>${km(t.distance)}</b>km</span><span><b>${t.runs}</b>${t.runs===1?'run':'runs'}</span><span><b>${t.clean}</b>clean</span>`;};
 function renderCard(){
  const goals=profile.goals(),done=goals.filter(g=>g.done).length;
  card.innerHTML=`<span class="gx-who">${esc(profile.name||'Driver')}</span>
<span class="gx-best">${bestHtml()}${medalsHtml()}</span>
<span class="gx-stats">${statsHtml()}</span>
<span class="gx-goals">Goals<span class="gx-segs">${goals.map((g,i)=>`<i${i<done?' class="on"':''}></i>`).join('')}</span><b>${done}/${goals.length}</b><span class="gx-open"><span class="gp">${B('Y')}</span><span class="kb"><i class="cap" data-k="G"></i></span></span></span>`;
  relabel(card);
 }
 function renderGoals(){
  goalHead.innerHTML=`<div class="gx-who">${esc(profile.name||'Driver')}</div>
<div class="gx-best">${bestHtml()}${medalsHtml()}</div><div class="gx-stats">${statsHtml()}</div>`;
  goalList.innerHTML=profile.goals().map((g,i)=>{
   const k=g.done?1:Math.max(0,Math.min(1,g.value/g.target));
   return `<div class="item gx-goal${g.done?' done':''}" id="trial-gxgoal-${i}" tabindex="-1" role="listitem" style="--k:${k.toFixed(3)}"
 aria-label="${g.name}${g.done?', done':progress(g)?', '+progress(g):''}. Unlocks ${g.gives.map(([p,id])=>partName(p,id)).join(', ')}">
 ${glyph(g.done?'check':'lock','st')}<span class="n">${g.name}</span><span class="p">${progress(g)}</span><span class="gv">${g.gives.map(([p,id])=>mini(p,id)).join('')}</span></div>`;
  }).join('');
 }

 // ---- The dock and the carousel ----------------------------------------------------
 function renderDock(){
  const list=cats(),here=current();
  dock.innerHTML=`<span class="gx-bump">${B('LB','gx-btn')}</span>`+list.map((c,i)=>
   `<span class="gx-tab${c.sub?' sub':''}${c===here?' on':''}${inert(c)?' off':''}" role="tab" aria-selected="${c===here}"${inert(c)?' aria-disabled="true"':''} data-i="${i}"${c.sub?` style="--c:${paintHex(saved()[c.key])}"`:''}>${c.label}</span>`).join('')+
   `<span class="gx-bump">${B('RB','gx-btn')}</span>`;
  relabel(dock);
  if(touch)dock.querySelector('.gx-tab.on')?.scrollIntoView({inline:'center',block:'nearest'});
 }
 function renderStrip(){
  const c=current();
  strip.classList.toggle('plate',!c.list);
  strip.classList.remove('bad');
  if(!c.list){
   if(document.activeElement!==input)input.value=saved().plate;
   plateLabel();
   return;
  }
  const look=saved();
  cursor[c.key]??=indexOf(c);
  track.innerHTML=c.list.map((item,i)=>{
   const locked=!unlocked(c.key,item.id);
   return `<span class="gx-chip${locked?' lock':''}" data-i="${i}" role="option" aria-label="${item.name}${locked?', locked':''}">${art(c.key,item,look)}${locked?glyph('lock','gx-lock'):''}</span>`;
  }).join('');
  // Land on the saved choice without sliding there.
  track.style.transition='none';mark();void track.offsetWidth;track.style.transition='';
 }
 // Cursor, equipped mark, the name under the focused choice and the track's position.
 function mark(){
  const c=current();if(!c.list)return;
  const i=cursor[c.key],on=indexOf(c),chips=track.children;
  for(let j=0;j<chips.length;j++){
   chips[j].classList.toggle('cur',j===i);chips[j].classList.toggle('on',j===on);
   chips[j].setAttribute('aria-selected',j===i);
  }
  const chip=chips[i];
  if(chip)track.style.transform=`translateX(${-(chip.offsetLeft+chip.offsetWidth/2)}px)`;
  const item=c.list[i],goal=!unlocked(c.key,item.id)&&goalOf(c.key,item.id);
  const name=c.key==='wheels'&&(goal||innerWidth<480)?item.name.replace(/ (Double-spoke|V-spoke)/,''):item.name;
  if(goal){
   const g=profile.goals().find(x=>x.id===goal.id),p=progress(g);
   label.innerHTML=`<span>${name}</span><span class="why">${glyph('lock')}${g.name}${p?`<small>· ${p}</small>`:''}</span>`;
  }else label.innerHTML=`<span>${name}</span>`;
 }
 function plateLabel(error){
  strip.classList.toggle('bad',!!error);
  label.innerHTML=error?`<span class="why">${error}</span>`:`<span>${saved().plate?plateGreek(saved().plate):'Standard plate'}</span>`;
 }
 function renderAll(){renderCard();renderDock();renderStrip();}

 // Show a choice on the car: kept if unlocked, only previewed if locked.
 function choose(i){
  const c=current();if(!c.list)return;
  i=Math.max(0,Math.min(c.list.length-1,i));
  const item=c.list[i];
  cursor[c.key]=i;
  const choice={...saved(),[c.key]:item.id};
  if(c.key==='wheels')choice.design=item.design;
  if(unlocked(c.key,item.id)){
   const was=saved().livery;
   const next=profile.setLook(choice);
   look.apply(next);previewing=false;
   // A layout added or removed shows or hides its two colours in the dock.
   if((was==='none')!==(next.livery==='none'))renderDock();
   else if(c.key==='stripe'||c.key==='pin'||c.key==='paint')renderDock();
   if(c.key==='paint')renderLivery();
  }else{look.apply(choice);previewing=true;}
  mark();
 }
 // The livery and finish chips are drawn in the car's colours: redraw on paint changes.
 function renderLivery(){if(current().key==='finish'||current().key==='livery')renderStrip();}
 function revert(){
  if(!previewing)return;
  previewing=false;look.apply(saved());
  const c=current();if(c.list){cursor[c.key]=indexOf(c);mark();}
 }
 function step(x){
  const c=current();if(!c.list)return;
  const i=Math.max(0,Math.min(c.list.length-1,cursor[c.key]+x));
  if(i===cursor[c.key])return;
  trial.sound('move');choose(i);
 }
 function setCat(i,dir=0){
  const list=cats();
  i=(i+list.length)%list.length;
  // Stepping past a resting stripe tab skips it; a tap on one does nothing.
  while(inert(list[i])){if(!dir)return;i=(i+dir+list.length)%list.length;}
  if(list[i]===current())return;
  revert();
  cat=i;const c=current();
  if(c.list)cursor[c.key]=indexOf(c);
  trial.sound('move');
  renderDock();renderStrip();
  handle.refresh();
 }

 // ---- The plate ---------------------------------------------------------------------
 function typed(){
  const raw=input.value,text=plateText(raw,rude);
  if(text==null){plateLabel(plateError(raw));return;}
  look.apply(profile.setLook({...saved(),plate:text}));
  plateLabel();
 }
 // Why typed text cannot be a plate, in the fewest words: the first letter a Greek plate lacks, the length, or a refused word.
 function plateError(raw){
  if(plateText(raw)!=null)return 'Not allowed on a plate';
  for(const c of raw.normalize('NFC').toLocaleUpperCase('el'))if(plateText(c)==null&&c.trim()&&c!=='-')return `No ${esc(c)} on Greek plates`;
  return `${PLATE_MAX} characters at most`;
 }
 input.addEventListener('input',typed);
 input.addEventListener('blur',()=>{input.value=saved().plate;if(!current().list)plateLabel();});
 input.addEventListener('focus',()=>input.select());

 // ---- Pointer and activation --------------------------------------------------------
 strip.addEventListener('click',e=>{
  if(!current().list){
   if(e.target===input)return;
   // Enter or A: start typing, then keep it.
   if(document.activeElement===input){trial.sound('select');handle.focus(strip);}
   else{input.focus();}
   return;
  }
  const chip=e.target.closest('.gx-chip');
  if(chip&&+chip.dataset.i!==cursor[current().key]){trial.sound('move');choose(+chip.dataset.i);}
 });
 strip.addEventListener('focusout',e=>{if(!strip.contains(e.relatedTarget))revert();});
 dock.addEventListener('click',e=>{
  const tab=e.target.closest('.gx-tab');
  if(tab)setCat(+tab.dataset.i);
  else if(!e.target.closest('.gx-bump'))handle.focus(strip);    // Enter or A on the dock: up to its choices
 });
 card.addEventListener('click',()=>goalsScreen.open());
 // The menus take key presses; G arrives on its release.
 addEventListener('keyup',e=>{if(e.code==='KeyG'&&trial.view===NAME&&document.activeElement!==input&&!e.repeat)goalsScreen.open();});
 for(const b of [el,goalsEl])b.querySelector('.gx-back').addEventListener('click',()=>handle.back());

 // Pad face-button letters follow the connected pad, like the prompt bar's.
 function relabel(scope){
  const pads=navigator.getGamepads?.()??[],pad=[...pads].find(p=>p?.connected);
  const labels=padLabels(pad?.id??'',trial.settings?.padLabels??'auto');
  const generic=labels.A==='↓',positions={A:'bottom',B:'right',X:'left',Y:'top'};
  for(const b of scope.querySelectorAll('[data-button]')){
   const k=b.dataset.button;b.dataset.k=labels[k]??k;
   if(positions[k]){b.classList.toggle('position',generic);b.setAttribute('aria-label',generic?positions[k]+' face button':labels[k]);}
  }
 }

 const handle=trial.addScreen(NAME,{element:el,focus:'garage-strip',
  menu:{id:'garage-open',art:null,label:'Garage',after:'online'},
  pose:pose(false),fov,
  horizontal(item,x){
   if(item===strip)step(x);
   else if(item===dock)setCat(cats().indexOf(current())+x,x);
  },
  prompts:item=>item===card?'actions':item===strip&&!current().list?'actions':'settings',
  render(){
   // Opened from the title: the camera starts its move from the title's framing.
   if(!showing){showing=true;age=0;yaw=.62;lift=0;zoom=1;idle=0;}
   // Every open starts on the saved look.
   previewing=false;look.apply(saved());
   for(const c of CATS)if(c.list)cursor[c.key]=indexOf(c);
   renderAll();relabel(el);
  }});
 const goalsScreen=trial.addScreen(GOALS_NAME,{element:goalsEl,focus:'gxgoal-0',pose:pose(true),fov,
  prompts:()=>'navigate',render(){renderGoals();relabel(goalsEl);}});

 // ---- Unlock notices ----------------------------------------------------------------------
 const toasts=document.createElement('div');
 toasts.id='gx-toasts';toasts.setAttribute('role','status');root.append(toasts);
 function toast(goals){
  for(const g of [goals??[]].flat()){
   const goal=GOALS.find(x=>x.id===(typeof g==='string'?g:g?.id));
   if(!goal)continue;
   const n=document.createElement('div');
   n.className='gx-toast';
   n.innerHTML=`${glyph('open')}<b>${goal.name}</b><span class="parts">${goal.gives.map(([p,id])=>mini(p,id)+partName(p,id)).join('')}</span>`;
   toasts.append(n);
   while(toasts.children.length>3)toasts.firstElementChild.remove();
   setTimeout(()=>n.remove(),5100);
  }
  // Whatever unlocked is choosable at once if the garage is open.
  if(showing)renderAll();
 }
 profile.onUnlock(toast);

 function frame(dt){
  const v=trial.view,on=v===NAME||v===GOALS_NAME;
  if(!on){
   if(showing){showing=false;wheelFocus=0;revert();}
   // A distance goal can complete mid-run: announce it when the run stops.
   if(trial.state!==lastState){if(lastState==='running')profile.check();lastState=trial.state;}
   return;
  }
  showing=true;
  age+=dt;idle+=dt;
  const inspect=v===NAME&&current().key==='wheels';
  wheelFocus=Math.max(0,Math.min(1,wheelFocus+(inspect?1:-1)*dt/.5));
  // The right stick turns the car and raises the eye; the bumpers change part.
  const pads=navigator.getGamepads?.()??[];
  for(const p of pads){
   if(!p?.connected||p.mapping!=='standard')continue;
   const ax=Math.abs(p.axes[2]??0)>.15?p.axes[2]:0,ay=Math.abs(p.axes[3]??0)>.15?p.axes[3]:0;
   if(ax||ay){yaw=hold(yaw-ax*1.9*dt);lift=Math.max(-.68,Math.min(1.6,lift+ay*1.3*dt));idle=0;}
   const lb=!!p.buttons[4]?.pressed,rb=!!p.buttons[5]?.pressed;
   if(v===NAME&&lb&&!bumpers[0])setCat(cats().indexOf(current())-1,-1);
   if(v===NAME&&rb&&!bumpers[1])setCat(cats().indexOf(current())+1,1);
   bumpers=[lb,rb];
   // Y opens the goals from the garage (G on the keyboard).
   const y=!!p.buttons[3]?.pressed;
   if(v===NAME&&y&&!goalKey)goalsScreen.open();
   goalKey=y;
   break;
  }
  // Left alone, the turntable creeps round.
  if(idle>3&&!drag){
   yaw=hold(yaw+creep*.075*dt*Math.min(1,(idle-3)/2));
   if(yaw>=ARC[1]||yaw<=ARC[0])creep=yaw>=ARC[1]?-1:1;
  }
 }
 return {frame,toast,
  open:()=>{if(trial.view!==NAME)handle.open();},
  // For screenshots and tests: turn the car to an angle.
  spin(a,l=0){yaw=hold(a);lift=l;idle=-1e9;}};
}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);}
