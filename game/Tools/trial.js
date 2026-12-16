import {frameWindow,lowerGraphics} from './slow-frames.js';
import {interfaceCss,glide} from './interface.js';
import {tilesScreensCss} from './tiles-screens.js';
import {tilesHudCss,installTach} from './tiles-hud.js';
import {tilesTitleCss} from './tiles-title.js';
import {tilesPauseCss,offerDial,pausePress} from './tiles-pause.js';
import {tilesLanesCss} from './tiles-lanes.js';
import {UI_ICONS} from './ui-icons.js';
import {connectedPad,controllerReader,padLabels,buttonName} from './gamepad.js';
import {bindings,keysFor,padButton} from './bindings.js';
import {titlePose,finishPose} from './title.js';
import {predict,timingPlan,sectorSpans,FULL as COURSE_RUN,REVERSE as REVERSE_RUN,RUNS,STAGES,runById,dailyRun} from './modes.js';
import {minimap} from './minimap.js';
import {modeSelect} from './mode-select.js';
import {panelHtml as setupPanelHtml,optIcons} from './race-setup.js';
import {recordResult,currentStreak} from './results.js';
import {DriftScore,formatPoints} from './drift.js';
import faces from './fonts/display-face.js';
import {SETTINGS,TIERS,RULES,loadSettings,saveSettings,stepSetting,formatSetting,applySettings,readQuality,safeStorage} from './settings.js';
import {scoreboard,boardCss,boardTouchCss} from './scoreboard.js';
import {controlHtml,settingsCss,gridHtml,arrangeGrid,panelStep,settingHint} from './settings-groups.js';
import {createLesson} from './lesson.js';

const MINUS='−';
export const formatTime = seconds => {
  if(!Number.isFinite(seconds))return '—';
  const ms=Math.round(seconds*1000);
  return Math.floor(ms/60000)+':'+(ms%60000/1000).toFixed(3).padStart(6,'0');
};
// A time without trailing zeros: 5:35, 7:00, 6:35.5.
const shortTime=t=>formatTime(t).replace(/\.?0+$/,'');
const signed=(seconds,digits=3)=>(Math.abs(seconds)<.5*10**-digits?'±':seconds<0?MINUS:'+')+Math.abs(seconds).toFixed(digits);
// Whole milliseconds: a run level to the millisecond is never a record.
const ms=t=>Math.round(t*1000);
// Colour for a time difference: none when level to the millisecond.
const tone=d=>ms(d)===0?'':d<0?'ahead':'behind';
const KPH=3.6;
const ordinal=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]??'th');
// The count: three beats of a second (3, 2, 1) and GO; a retry is one beat.
// The gantry's five lamps light 1, 3 and 5 on the beats and go green on GO.
const FULL=3,QUICK=1,LAMPS={3:1,2:3,1:5};
const byTime=list=>[...list].sort((a,b)=>a.time-b.time);
const durationsOf=splits=>splits.map((t,i)=>t-(i?splits[i-1]:0));

const css=`
/* A console racing game, in the grammar of a motorsport broadcast and a pit
   wall (the owner, 13 December: "it feels too web UI like, it does not feel
   like a racing game"; direction A of docs/hill-climb/ui.md). Slabs run off
   the left edge and end on one shared 10 degree diagonal; the focused slab
   grows, turns red and punches past it. White straps, hard red blocks,
   timing-tower rows, heavy condensed italic numerals, a prompt bar on every
   screen. One rem is 1/120 of the window's width (16 px at 1920x1080), or
   1/67.5 of its height when the window is wider than 16:9, so every screen
   is the same picture at any size. The accent is one variable. */
@font-face{font-family:"Barlow Condensed";font-style:italic;font-weight:800;font-display:block;src:url(data:font/woff2;base64,${faces[800]}) format("woff2")}
@font-face{font-family:"Barlow Condensed";font-style:italic;font-weight:900;font-display:block;src:url(data:font/woff2;base64,${faces[900]}) format("woff2")}
@property --h{syntax:"<length>";inherits:true;initial-value:5rem}
html{font-size:min(1.4815vh,.8333vw)}
#trial{--face:"Inter",system-ui,-apple-system,"Segoe UI",sans-serif;--display:"Barlow Condensed","Inter",system-ui,sans-serif;
 --deep:color-mix(in srgb,var(--accent) 86%,#000);--ink:#0c1015;--ink2:#161c25;--ink3:#232c38;--ink4:#33404f;--mute:#aeb8c4;--soft:#dfe5ec;
 --ahead:#62d98f;--behind:#ffb547;--purple:#ceaaff;--k:.1763;--plate:rgba(10,13,18,.92);--slab:rgba(22,28,37,.94);
 --quick:90ms;--snap:140ms;--slow:260ms;--out:cubic-bezier(.2,.9,.2,1);--over:cubic-bezier(.3,1.5,.5,1);
 position:fixed;inset:0;z-index:5;color:#fff;pointer-events:none;font:600 2rem/1 var(--display);text-transform:uppercase;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
#trial *{box-sizing:border-box}
#trial [hidden]{display:none!important}
#trial svg{display:block;overflow:visible}
#trial svg.ic{width:1em;height:1em;fill:currentColor;flex:none}
#trial svg.md{width:1em;height:1em;flex:none}
body[data-view=drive]:not([data-mouse=on]),body[data-view=drive]:not([data-mouse=on]) *{cursor:none!important}
#trial .ahead{color:var(--ahead)}#trial .behind{color:var(--behind)}#trial .purple{color:var(--purple)}#trial .muted{color:var(--mute)}
#trial .author{--m:#7fe3d4}#trial .gold{--m:#f2c94c}#trial .silver{--m:#cfd6de}#trial .bronze{--m:#f2b680}
/* ---- Screens: the scene graded, a dark glass wedge off three edges, a red stripe on its cut ---- */
#trial .screen{position:absolute;inset:0;pointer-events:auto;overflow:hidden;
 background:linear-gradient(180deg,rgba(7,10,15,.5) 0,rgba(7,10,15,0) 22%,rgba(7,10,15,0) 70%,rgba(7,10,15,.75) 100%)}
#trial .screen.dark{background:linear-gradient(90deg,rgba(7,10,15,.93) 0,rgba(7,10,15,.86) 38%,rgba(7,10,15,.25) 62%,rgba(7,10,15,.1) 100%),linear-gradient(180deg,rgba(7,10,15,.55) 0,rgba(7,10,15,0) 25%,rgba(7,10,15,0) 75%,rgba(7,10,15,.7) 100%)}
#trial .wedge,#trial .stripe{position:absolute;inset:0;pointer-events:none}
#trial .wedge{clip-path:polygon(0 0,var(--e) 0,calc(var(--e) - 100vh*var(--k)) 100%,0 100%);
 background:repeating-linear-gradient(100deg,rgba(255,255,255,.022) 0 .12rem,transparent .12rem .55rem),linear-gradient(90deg,rgba(8,11,16,.95) 0,rgba(8,11,16,.86) 70%,rgba(8,11,16,.78) 100%);
 -webkit-backdrop-filter:blur(1.1rem) saturate(.8);backdrop-filter:blur(1.1rem) saturate(.8)}
#trial .stripe{--a:var(--e);--b:calc(var(--e) + 1.1rem);background:var(--accent);clip-path:polygon(var(--a) 0,var(--b) 0,calc(var(--b) - 100vh*var(--k)) 100%,calc(var(--a) - 100vh*var(--k)) 100%)}
#trial .stripe.two{--a:calc(var(--e) + 1.9rem);--b:calc(var(--e) + 4.4rem);background:rgba(8,11,16,.55)}
#trial .screen>.wedge,#trial .screen>.stripe{animation:trial-wipe .2s var(--out) both}
#trial .screen>.stripe{animation-delay:.06s}
@keyframes trial-wipe{from{transform:translateX(-4rem)}to{transform:none}}
/* On software GL the first composited sample can last seconds. Show
   every row from that sample and animate only the short approach. */
@keyframes trial-in{from{transform:translateX(-.85rem)}to{transform:none}}
@keyframes trial-rise{from{opacity:0;transform:translateY(2.4rem)}to{opacity:1;transform:none}}
/* ---- Slabs. An item is a slab off the left edge whose far end is cut at 10 degrees; --w puts that cut on the diagonal. ---- */
#trial .item{position:relative;display:flex;align-items:center;margin:0;padding:0;border:0;border-radius:0;background:none;box-shadow:none;outline:none;
 color:var(--soft);font:inherit;text-transform:uppercase;text-align:left;cursor:pointer;white-space:nowrap}
#trial .tower{position:absolute;left:0}
#trial .tower .item{--h:5.4rem;width:var(--w,40rem);height:var(--h);margin-bottom:.5rem;padding-left:6rem;background:var(--slab);
 clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);animation:trial-in var(--slow) var(--out) both}
#trial .tower .item{animation:trial-arrive .18s var(--out) both}
@keyframes trial-arrive{from{transform:translateX(-1.6rem)}to{transform:none}}
#trial .tower .ico{width:4.6rem;margin-right:1.9rem;display:grid;place-items:center;font-size:2.7rem;color:#8c98a6;}
#trial .tower .lab{font:italic 800 3.6rem/1 var(--display);letter-spacing:.01em;}
#trial .tower .item.big{color:#fff}
#trial .tower .item:focus{color:#fff}
#trial .tower .item:focus::before{content:"";position:absolute;left:0;top:0;bottom:0;width:1.5rem;background:#fff}
#trial .tower .item:focus .ico{color:#fff}
#trial .tower .item:focus .lab{font-weight:900;letter-spacing:0}
/* The pad's A on the focused slab; data beside a row's word (the best time being erased). */
#trial .item .go{display:none;margin-left:auto;margin-right:calc(var(--h)*var(--k) + 2rem)}
#trial[data-input=pad] .tower .item:focus .go{display:grid}
#trial .item .num{margin-left:1.6rem;font:italic 800 .8em/1 var(--display);color:#fff}
#trial .tower .item .lab+.num{font-size:3rem;padding:.5rem 1.4rem;background:var(--ink);color:var(--behind)}
/* Head: a lower-third strap with a red block and the screen's name. */
#trial .headbar{--h:6.4rem;position:absolute;left:0;top:3.6rem;height:var(--h);min-width:38rem;padding-right:calc(var(--h)*var(--k) + 3rem);display:flex;align-items:center;background:var(--ink2);
 clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);animation:trial-in var(--slow) var(--out) both}
#trial .headbar .blk{flex:none;width:11.6rem;height:100%;display:grid;place-items:center;padding-left:3.6rem;background:var(--accent);font-size:3.5rem;
 clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}
#trial h1,#trial h2{margin:0;font-family:var(--display);text-transform:uppercase;white-space:nowrap}
#trial h2{margin-left:1.3rem;font:italic 900 4.9rem/1 var(--display);letter-spacing:.01em}
/* A plate: a free-standing parallelogram (actions, Back). Focus fills it red. */
#trial .act{--h:4.9rem;height:var(--h);gap:.9rem;padding:0 2.6rem 0 2.4rem;background:var(--slab);font:600 2.1rem/1 var(--display);letter-spacing:.03em;
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);transition:transform var(--snap) var(--over)}
#trial .act .ico{font-size:1.9rem;color:#95a1af}
#trial .act:is(:focus,:focus-within){background:var(--accent);color:#fff;transform:translateY(-.45rem)}
#trial .act:is(:focus,:focus-within) .ico{color:#fff}
#trial .back{position:absolute;left:6rem;bottom:2.1rem}
/* ---- The prompt bar: on every screen, the keys or the pad's buttons, whichever was used last ---- */
#trial-prompts{position:absolute;right:0;bottom:0;height:4.4rem;padding:0 6rem;display:flex;align-items:center;justify-content:flex-end;gap:3.4rem;
 font:600 2rem/1 var(--display);letter-spacing:.04em;color:#eef2f6}
#trial .pb{display:flex;align-items:center;gap:.9rem}
#trial .key{display:grid;place-items:center;flex:none;width:3.1rem;height:3.1rem;border-radius:50%;background:#fff;color:var(--ink);font:800 1.9rem/1 var(--display);letter-spacing:0;font-style:normal}
#trial .key::before{content:attr(data-k)}
#trial .cap{display:grid;place-items:center;flex:none;min-width:2.7rem;height:2.7rem;padding:0 .7rem;background:#fff;color:var(--ink);font:800 2.4rem/1 var(--display);letter-spacing:.02em;font-style:normal;
 clip-path:polygon(0 0,100% 0,100% calc(100% - .7rem),calc(100% - .7rem) 100%,0 100%)}
#trial .cap::before{content:attr(data-k)}
#trial-prompts[data-set=finished]{top:calc(var(--action-top) + 6rem);bottom:auto;right:auto;justify-content:flex-start;background:none;padding:0 0 0 6rem;gap:2.2rem;font-size:2.08rem;color:#bacadd}
#trial-prompts[data-set=finished] :is(.key,.cap){background:#b9c9dc}
#trial .dpad{width:3.35rem;height:3.35rem;flex:none}
#trial[data-input=pad] .kb,#trial:not([data-input=pad]) .gp{display:none}
/* ---- Title ---- */
#trial-brand{position:absolute;left:6rem;top:3.5rem;display:flex;align-items:center;gap:1.2rem;font:italic 800 2.5rem/1 var(--display);letter-spacing:.07em;white-space:nowrap}
#trial-brand svg{width:3.9rem;height:3.9rem}
#trial-head{position:absolute;left:0;top:8.9rem}
#trial-event i{font-size:0;width:.55rem;height:1.5rem;background:var(--accent);transform:skewX(-10deg)}
#trial-facts>div{display:flex;flex-direction:row-reverse;align-items:center;gap:.9rem;font:600 2rem/1 var(--display);letter-spacing:.03em;color:var(--soft);white-space:nowrap}
#trial-facts b{font:italic 800 3.7rem/1 var(--display);color:#fff;letter-spacing:0}
#trial-facts>div>.ic{font-size:3rem;color:var(--mute)}
#trial .medal{display:inline-flex;align-items:center;gap:.6rem;color:var(--m)}
#trial .medal i{display:block;font-size:3.2rem}
#trial .mdi{display:block;font-size:3.2rem;font-style:normal}
#trial .act .num{margin-left:.8rem;font:italic 800 2.3rem/1 var(--display);color:#fff}
body:not([data-ready]) #trial-menu>*,body:not([data-ready]) #trial-prompts,body:not([data-ready]) #trial-help{display:none!important}
body:not([data-ready]) #trial #trial-menu{background:none}
/* Pit wall. The five instruments share a pitch and never reflow on focus. */
#trial .screen.dark{--e:68rem;background:linear-gradient(90deg,#090e1770,transparent 76%)}
#trial .screen.dark::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--e);
 background:linear-gradient(130deg,#192c43c9,#060b12bf 38%,#36476440 79%,#becfe60d);backdrop-filter:blur(.65rem) saturate(.85);
 clip-path:polygon(0 0,100% 0,calc(100% - 11.9rem) 100%,0 100%)}
#trial #trial-credits{--e:90rem}
#trial #trial-runs{--e:90rem}
#trial #trial-runs:has(#trial-history>span:only-child){--e:47rem}
#trial #trial-runs::before,#trial #trial-credits::before{background:linear-gradient(100deg,#15283fe0,#08111ee6 55%,#51698942 96%,#afdbff66)}
#trial #trial-history>span:nth-child(8n+1){padding-left:4rem}
#trial #trial-history>span:nth-child(8n){min-width:6.5rem;font-size:2.65rem}
#trial-reset:not(:focus) .num{visibility:hidden}
#trial #trial-runs .act,#trial #trial-runs .num{font-size:2.7rem;letter-spacing:0}
#trial #trial-history>span{padding-inline-end:1.1rem}
#trial #trial-history>span:nth-child(8n){padding-inline-end:3.4rem}
#trial-history>span:not(:nth-child(8n+1)){padding-inline-start:1rem}
/* Reserve both action rows and the prompt bar on a 67.5rem-high screen. */
#trial-settings{--pitch:min(5.85rem,calc((100vh - 28.5rem)/var(--rows)))}
#trial .list{position:absolute;left:0;top:12rem}
#trial .list .item{--h:calc(var(--pitch) - .24rem);width:58rem;height:var(--h);margin-bottom:.24rem;padding-right:2rem;
 background:none;clip-path:polygon(0 0,100% 0,calc(100% - 1.13rem) 100%,0 100%);
 animation:trial-arrive .2s var(--out) both}
#trial .list .id{position:relative;display:flex;align-items:center;padding-left:4rem;gap:1.45rem;min-width:23rem;height:100%}
#trial .list .ico{display:grid;place-items:center;font-size:2.55rem;color:#c5d3e2}
#trial .list .n{font:italic 800 2.65rem/1 var(--display)}
#trial .list .value{margin-left:auto;display:flex;align-items:center;gap:1rem}
#trial .list b,#trial .field input{font:italic 800 3.05rem/1 var(--display);color:#fff;text-transform:uppercase}
/* The same value and icon nodes stay in the same column on focus.
   Invisible arrows reserve their space even on the resting row. */
#trial .list .item{width:63rem}
#trial .list .row .body{display:flex;flex:1;min-width:0}
#trial .list .item:not(:focus-within) .ar{visibility:hidden}
#trial .row .opts{display:flex;align-items:center;width:100%;justify-content:flex-end}
#trial .row .prev{margin-right:auto}
#trial .row .next{margin-left:1rem}
#trial .row .ar{flex:none}
#trial .row b{white-space:nowrap;letter-spacing:0;text-align:right}
#trial .row:not(:focus-within) .gauge{opacity:.68}
#trial .row:not(:focus-within) .gauge i{height:2rem}
#trial .row:not(:focus-within) .read{font-size:3.05rem}
#trial .list .item:focus-within{width:63rem;background:linear-gradient(110deg,#223448,#0c131eef);box-shadow:inset 0 .13rem #dcefff75;color:#fff}
#trial .list .item:focus-within .id{background:linear-gradient(110deg,var(--accent),#ff6557);color:var(--ink);clip-path:polygon(0 0,100% 0,calc(100% - 1.13rem) 100%,0 100%)}
#trial .list .item:focus-within .ico{color:inherit}
#trial .opt.art{width:3.95rem;height:4.4rem;display:grid;place-items:center;flex:none;color:#b4c6df}
#trial .opt.art.on{box-shadow:inset 0 -.28rem white;color:white}
#trial .opt.art .ic{font-size:3.18rem}
#trial .opt.art.on .ic{font-size:3.76rem}
#trial .drawn b{min-width:12rem}
#trial .ar{width:3rem;display:grid;place-items:center;font-size:2.55rem;color:white}
#trial .gauge{display:flex;gap:.37rem;margin:0 1rem}
#trial .gauge i{width:1.7rem;height:3.6rem;background:#546375;transform:skewX(-10deg)}
#trial .gauge i.on{background:linear-gradient(#fff,#bdcfe0)}
#trial .silent .gauge i.on{background:#91a5ba}
#trial .opts .read{min-width:8rem;font:italic 900 3.8rem/1 var(--display);text-align:right}
#trial .field input{width:19rem;padding:.4rem;border:0;border-radius:0;background:none;outline:none;text-align:right;caret-color:var(--accent)}
#trial .field input::placeholder{color:var(--mute);opacity:1}
#trial .field:focus-within input{background:#101c2a;color:white;box-shadow:inset 0 -.25rem white;clip-path:polygon(.85rem 0,100% 0,calc(100% - .85rem) 100%,0 100%)}
#trial .field:focus-within input::placeholder{color:#edf4fc}
#trial .field.bad .value::before{content:"M:SS";color:var(--behind);font:italic 800 2.45rem/1 var(--display)}
#trial .field.bad input{color:var(--behind);background:#341e1c}
#trial .acts{position:absolute;left:6rem;top:calc(12.4rem + var(--rows)*var(--pitch));display:flex;gap:.4rem}
#trial .acts.foot{top:auto;bottom:5.8rem}
#trial .acts .act:focus,#trial .back:focus,#trial .act:focus .ico,#trial .act:focus .num{color:var(--ink)}
/* ---- Confirm, pause ---- */
#trial-pause{--e:47rem}#trial-confirm{--e:53rem}
#trial #trial-pause,#trial #trial-confirm{background:rgba(7,10,15,.5)}
#trial-dim{display:none}
/* ---- Controls, runs, credits: timing-tower tables ---- */
#trial-keys{position:absolute;left:0;top:12.2rem;display:grid;grid-template-columns:max-content max-content max-content;row-gap:.06rem;font:600 2.05rem/1 var(--display);animation:trial-in var(--slow) var(--out) both}
#trial-keys>*{height:3.05rem;display:flex;align-items:center;background:var(--slab);white-space:nowrap}
#trial-keys span{padding:0 3rem 0 6rem;min-width:25rem;color:var(--soft);letter-spacing:.03em}
#trial-keys kbd{padding:0 3rem 0 1.4rem;min-width:17rem;font:italic 800 2.2rem/1 var(--display);color:#fff;background:rgba(10,13,18,.96)}
#trial-keys kbd:nth-child(3n){color:var(--mute);min-width:15rem;clip-path:polygon(0 0,100% 0,calc(100% - 3.05rem*var(--k)) 100%,0 100%)}
#trial-rules{position:absolute;left:22rem;bottom:2.1rem;height:4.9rem;margin:0;padding:0 2.4rem;display:flex;align-items:center;gap:1rem;background:var(--plate);font:600 2.57rem/1 var(--display);letter-spacing:.01em;color:white;text-transform:none;white-space:nowrap}
#trial-rules::before{content:"";width:.6rem;height:2.6rem;background:var(--behind);transform:skewX(-10deg)}
#trial-history{position:absolute;left:0;top:12.2rem;display:grid;grid-template-columns:repeat(8,max-content);row-gap:.3rem;font:italic 600 2.75rem/1 var(--display);animation:trial-in var(--slow) var(--out) both}
#trial-history>span{height:3.57rem;padding:0 1.5rem;display:flex;align-items:center;justify-content:flex-end;background:var(--slab);color:var(--soft);white-space:nowrap}
#trial-history>span:nth-child(8n+1){padding-left:6rem;min-width:19rem;justify-content:flex-start;font:600 2.14rem/1 var(--face);letter-spacing:0;color:#c7d4e4}
#trial-history>span:nth-child(8n+2){min-width:17rem;gap:.8rem;font:italic 800 3.14rem/1 var(--display);color:#fff;background:rgba(10,13,18,.96)}
#trial-history>span:nth-child(8n){min-width:13rem;padding-right:calc(3.75rem*var(--k) + 1.6rem);justify-content:flex-start;font:600 2.14rem/1 var(--face);letter-spacing:0;color:#c7d4e4;clip-path:polygon(0 0,100% 0,calc(100% - 3.75rem*var(--k)) 100%,0 100%)}
#trial-history>.head{height:3.3rem;font:700 var(--history-label,2.22rem)/1 var(--face)!important;letter-spacing:0;color:var(--soft)!important;background:var(--ink3)!important}
#trial-history>span.best{color:var(--ahead);font-weight:900}
#trial-history .mb{display:block;font-size:2.3rem;font-style:normal}
#trial-history>.void{color:#8a95a2!important}
#trial #trial-history>span:nth-child(8n){padding-left:1.55rem;border-left:.12rem solid #b2cfe137}
#trial-history .invalid-mark{flex:none;width:2.1rem;height:2.1rem;color:var(--behind)}
#trial-credit-list{position:absolute;left:0;top:12.2rem;margin:0;display:grid;grid-template-columns:max-content 60rem;row-gap:.4rem;user-select:text;-webkit-user-select:text;animation:trial-in var(--slow) var(--out) both}
#trial-credit-list dt{padding:0 2.4rem 0 6rem;display:flex;align-items:center;background:var(--ink3);font:italic 800 2.5rem/1 var(--display);letter-spacing:.01em;white-space:nowrap}
#trial-credit-list dd{margin:0;padding:.45rem 3.4rem .45rem 1.8rem;background:var(--slab);font:530 1.72rem/1.26 var(--face);text-transform:none;color:#e9eef3;clip-path:polygon(0 0,100% 0,calc(100% - 1.6rem) 100%,0 100%)}
#trial-credit-list .link{font:italic 800 2rem/1.3 var(--display);color:#fff;letter-spacing:.02em}
/* ---- Results: a broadcast finish. One classification bar across the screen, the medal struck onto it. ---- */
#trial .bar{position:absolute;left:0;right:0;top:4.6rem;height:17.4rem;padding-left:6rem;display:flex;align-items:center;gap:3rem;
 background:repeating-linear-gradient(100deg,rgba(255,255,255,.028) 0 .12rem,transparent .12rem .5rem),rgba(10,13,18,.95);animation:trial-bar .35s var(--out) both}
@keyframes trial-bar{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(-2rem 0 -8rem 0)}}
#trial .bar::before{content:"";position:absolute;left:0;right:0;top:-1.3rem;height:1.3rem;background:conic-gradient(#fff 25%,#0c1015 0 50%,#fff 0 75%,#0c1015 0) 0 0/1.3rem 1.3rem}
#trial .bar::after{content:"";position:absolute;left:0;right:0;bottom:0;height:.45rem;background:var(--accent)}
#trial-time{position:relative;flex:none;font:italic 900 14.6rem/1 var(--display);letter-spacing:-.012em;color:transparent;white-space:nowrap}
#trial-time::before{content:attr(data-show);position:absolute;left:0;top:0;color:#fff}
#trial-time.record::before{text-shadow:0 0 2.6rem rgba(98,217,143,.32)}
/* Details is a separate view. Only the summary waits for the count-up. */
#trial-results.rolling #trial-verdict{visibility:hidden}
#trial-verdict{flex:1;align-self:stretch;min-width:0;position:relative;display:grid;grid-template-columns:max-content;grid-auto-rows:max-content;align-content:center;row-gap:.9rem;justify-items:start;padding-right:23rem}
#trial-verdict .tag,#trial-verdict .vs{--h:4.6rem;height:var(--h);padding:0 2.6rem 0 2.2rem;display:flex;align-items:center;gap:1.4rem;background:var(--ink3);color:#fff;font:italic 900 3.2rem/1 var(--display);letter-spacing:.01em;white-space:nowrap;
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);animation:trial-in .16s var(--out) .5s both}
#trial-verdict .tag.ahead{background:var(--ahead);color:var(--ink)}
#trial-verdict .tag.behind{background:var(--behind);color:var(--ink)}
#trial-verdict .tag span,#trial-verdict .vs span{font:italic 800 3rem/1 var(--display);letter-spacing:0}
#trial-verdict .tag.behind span{font:600 2rem/1 var(--display);letter-spacing:.02em;text-transform:none}
#trial-verdict .vs{font-weight:800}#trial-verdict .vs.ahead{color:var(--ahead)}#trial-verdict .vs.behind{color:var(--behind)}
#trial-verdict .vs span{display:flex;align-items:center;gap:.7rem;color:#fff}
#trial-verdict .vs span::before{content:"PB";font:700 2.22rem/1 var(--face);color:var(--soft)}
#trial-verdict .medal{font:italic 900 6.4rem/.9 var(--display);letter-spacing:.01em;color:var(--m)}
#trial-verdict .medal i{position:absolute;right:3.6rem;top:.6rem;width:21rem;height:21rem;font-size:21rem;transform:rotate(-10deg);filter:drop-shadow(0 .9rem 1.2rem rgba(0,0,0,.6));animation:trial-stamp .32s cubic-bezier(.3,1.6,.5,1) .95s both}
@keyframes trial-stamp{0%{transform:rotate(-18deg) scale(1.38)}60%{transform:rotate(-10deg) scale(.91)}100%{transform:rotate(-10deg) scale(1)}}
#trial-verdict .medal i .rays{transform-origin:50% 50%;animation:trial-rays .5s var(--out) 1.12s both}
@keyframes trial-rays{0%{opacity:0;transform:scale(.7)}30%{opacity:1}100%{opacity:.85;transform:scale(1)}}
#trial-verdict .chips{display:flex;align-items:center;gap:2.6rem;font:600 2.2rem/1 var(--display);letter-spacing:.03em;color:var(--soft);white-space:nowrap}
#trial-verdict .chips>span{display:flex;flex-direction:row-reverse;align-items:center;gap:.8rem;color:#fff;font:italic 800 2.8rem/1 var(--display);letter-spacing:0}
#trial-verdict .chips>span>span{display:flex;align-items:center;gap:.6rem;font:600 2.2rem/1 var(--display);letter-spacing:.03em;color:var(--m,var(--soft))}
#trial-verdict .chips .ic{font-size:2.6rem}
#trial-verdict .chips>span{flex-direction:row}
#trial-verdict .chips>.ahead{color:var(--ahead)}#trial-verdict .chips>.behind{color:var(--behind)}
#trial-verdict .chips>.muted{font:600 2.2rem/1 var(--display);color:var(--mute)}
/* Sectors: timing-tower blocks, a cap in the sector's colour. */
#trial-table{position:absolute;left:6rem;top:25rem;display:flex;gap:.5rem}
#trial-table>div{width:18.4rem;display:grid;grid-template-columns:auto 1fr;background:rgba(10,13,18,.95)}
#trial-table>div:last-child{clip-path:polygon(0 0,100% 0,calc(100% - 9.3rem*var(--k)) 100%,0 100%)}
#trial-table .chip,#trial-table em{height:3.2rem;display:flex;align-items:center;background:var(--ink4);color:#fff;font-style:normal}
#trial-table .chip{grid-row:1;grid-column:1;padding:0 1.2rem 0 1.1rem;font:italic 900 2.6rem/1 var(--display)}
#trial-table em{grid-row:1;grid-column:2;justify-content:flex-end;padding-right:1.2rem;font:italic 800 2.4rem/1 var(--display)}
#trial-table b{grid-row:2;grid-column:1/3;padding:1.05rem 0 1.15rem 1.1rem;font:italic 800 4rem/1 var(--display)}
/* Keep the selected action still. Details opens below the prompts. */
#trial{--action-top:39.25rem;--result-shift:calc(var(--action-top) - 42rem)}
#trial:has(#trial-table.single){--result-shift:calc(var(--action-top) - 32rem)}
#trial .actions{position:absolute;left:0;top:var(--action-top);display:flex;align-items:flex-end}
#trial .actions .item{--h:6rem;height:var(--h);gap:1.1rem;padding:0 3rem 0 2.8rem;margin-left:-.75rem;background:var(--slab);font:italic 800 3.3rem/1 var(--display);
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);transition:--h var(--snap) var(--over)}
#trial .actions .item .ico{font-size:2.3rem;color:#95a1af}
#trial .actions .item.big{margin-left:0;padding-left:6rem;clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}

#trial .actions .item:is(:focus,:focus-within){--h:9rem;padding-right:calc(9rem*var(--k) + 2.6rem);background:linear-gradient(90deg,var(--accent) 0 62%,var(--deep) 100%);color:#fff;font-weight:900;font-size:7rem;text-shadow:.26rem .26rem 0 rgba(120,10,4,.55)}
#trial .actions .item:is(:focus,:focus-within) .ico{font-size:4.2rem;margin-right:.5rem;color:#fff}
#trial .actions .item.big:is(:focus,:focus-within)::before{content:"";position:absolute;left:0;top:0;bottom:0;width:1.5rem;background:#fff}
/* Photo: hidden without losing the focused word */
#trial.shutter>*{opacity:0!important;transition:none!important}
/* ---- Driving HUD: a broadcast overlay and a steering-wheel dash. Plain 92% ink plates, no blur: type holds 4.5:1 over sky or trees. ---- */
#trial-hud{position:absolute;inset:1rem}
/* The desktop inset fixes the HUD's dimensions. Allow shadows all the way
   to the viewport edge. The touch layout has an auto bottom and overflows. */
html:not([data-touch]) #trial-hud{contain:layout paint style;overflow-clip-margin:1rem}
#trial-top{position:absolute;left:50%;top:0;width:25rem;height:12.6rem;margin-left:-12.5rem;transition:transform var(--slow) var(--out),opacity var(--slow) var(--out)}
#trial-top>svg{position:absolute;left:0;top:0;width:25rem;height:12.6rem}
#trial-clock{position:absolute;height:1em;left:0;right:0;top:1.05rem;text-align:center;font:italic 800 5.2rem/1 var(--display);letter-spacing:.01em;white-space:nowrap}
#trial-clock .f{font-size:.77em;color:#edf4fc}
#trial-gap{position:absolute;left:50%;top:8.75rem;width:10rem;margin-left:-5rem;height:3.7rem;font:italic 800 3.5rem/3.7rem var(--display);text-align:center;color:#fff;white-space:nowrap}
#trial-gap.ahead{color:var(--ahead)}#trial-gap.behind{color:var(--behind)}
#trial-gap:empty,#trial-top.solo #trial-gap:not(.void){display:none}
#trial-gap.void{width:11.4rem;margin-left:-5.7rem;font:italic 800 2.65rem/3.7rem var(--display);letter-spacing:.03em;color:var(--behind)}
#trial-top .house{fill:url(#glass-clock)}#trial-top .edge{fill:var(--accent)}
#trial-top .tab{fill:var(--ink3)}#trial-top .wide{display:none;fill:url(#trial-hatch)}
#trial-top .tab:not(.wide){fill:#111d2b}
#trial-top:has(#trial-gap.void) .tab{display:none}#trial-top:has(#trial-gap.void) .wide{display:block}
#trial-top:has(#trial-gap:empty) .plate,#trial-top.solo:not(:has(#trial-gap.void)) .plate{display:none}
#trial-line .track{fill:#9db7d0;fill-opacity:.48}
#trial-top.stage #trial-line :is(.seg,.tick.k){display:none}
#trial-line .seg{fill:none}#trial-line .seg.purple{fill:var(--purple)}#trial-line .seg.ahead{fill:var(--ahead)}#trial-line .seg.behind{fill:var(--behind)}
#trial-fill{fill:#fff;transform-box:fill-box;transform-origin:0 50%;transform:scaleX(0)}
#trial-line .tick{fill:#fff}#trial-line .tick.k{fill:var(--ink)}
#trial-ghostmark{fill:#fff;stroke:var(--ink);stroke-width:1.75}
#trial-position{fill:#fff;stroke:var(--ink);stroke-width:1.6}
/* Keep each event on its own side of the central timer. */
#trial-banner,#trial-pen,#trial-hold{position:absolute;top:0;display:flex;align-items:center;white-space:nowrap;transition:transform var(--slow) var(--out),opacity var(--slow) var(--out)}
#trial-banner{--h:6rem;left:0;height:var(--h);padding-right:calc(var(--h)*var(--k) + 2.4rem);background:var(--plate);font:italic 800 3.6rem/1 var(--display);color:#fff;
 clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}
#trial-banner b{align-self:stretch;width:10.4rem;margin-right:.7rem;padding-right:2rem;display:flex;align-items:center;justify-content:flex-end;background:var(--ink4);color:#fff;font:italic 900 4rem/1 var(--display);
 clip-path:polygon(0 0,100% 0,calc(100% - 6rem*var(--k)) 100%,0 100%)}
#trial-banner.purple b{color:var(--purple)}#trial-banner.ahead b{color:var(--ahead)}#trial-banner.behind b{color:var(--behind)}
#trial-banner b{background:linear-gradient(110deg,#26354a,#0c1015)}
#trial #trial-banner{color:#fff}
#trial-banner em{margin-left:1.64rem;font:italic 800 3.5rem/1 var(--display);color:var(--soft)}
#trial-banner small{margin-left:2.35rem;font-size:3.14rem;color:#c5d4e5}
#trial-banner.purple em{color:var(--purple)}#trial-banner.ahead em{color:var(--ahead)}#trial-banner.behind em{color:var(--behind)}
#trial-banner.off{transform:translateX(-100%);opacity:0}
/* Splits (Tools/modes.js): each figure in its own colour, the ghost's behind its mark. */
#trial #trial-banner em.ahead{color:var(--ahead)}#trial #trial-banner em.behind{color:var(--behind)}#trial #trial-banner em:not(.ahead,.behind){color:var(--soft)}
#trial #trial-banner em.gh{display:flex;align-items:center;gap:.55rem;margin-left:2rem;font-size:3.1rem}
#trial #trial-banner em.gh :is(.ic,.md){width:2.6rem;height:2.6rem;flex:none}#trial #trial-banner em.gh .ic{color:var(--soft)}
#trial #trial-banner em.gh .mdi{display:contents}
#trial #trial-banner em.gh{margin-left:1.64rem;font-size:3.5rem}
/* A fixed plate: the chip lands in the same place at every line. */
#trial #trial-banner{width:37rem}
#trial #trial-banner small{font-size:2.9rem;color:#c9d6e4}
#trial #trial-banner b[data-vs]::after{font:700 1.95rem/1 var(--face);color:#dfe5ecb3;margin-top:.25rem}
@media(max-width:1280px){#trial #trial-banner{width:24rem}}
/* Runs: each sector column's best in purple. */
#trial #trial-history>span.purple{color:var(--purple)}
#trial-pen,#trial-hold{--h:5.2rem;left:calc(50% + 11.25rem);height:var(--h);padding:0 1.8rem 0 calc(var(--h)*var(--k) + 1.3rem);gap:.8rem;background:linear-gradient(110deg,#223145ed,#090e17f5);color:white;font:italic 800 3.6rem/1 var(--display);
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}
#trial-pen .ic{font-size:2.3rem}
#trial-pen small{margin-left:.45rem;font:600 2rem/1 var(--display);letter-spacing:.03em}
#trial-pen.off{transform:translateX(1.6rem);opacity:0;visibility:hidden}
#trial-pen:not(.off){transition:none;animation:trial-charge .19s var(--out)}
@keyframes trial-charge{from{transform:translateX(1rem)}65%{transform:translateX(-.35rem)}}
@keyframes trial-slam{0%{transform:translateX(100%)}45%{transform:translateX(-.9rem)}62%{transform:translateX(.5rem)}80%{transform:translateX(-.25rem)}100%{transform:none}}
/* Minimap: the route on a light ink plate with one cut corner. */
#trial-map{position:absolute;left:3rem;bottom:3rem;width:16rem;max-height:30vh;background:rgba(10,13,18,.6);clip-path:polygon(0 0,calc(100% - 1.9rem) 0,100% 1.9rem,100% 100%,0 100%);transition:transform var(--slow) var(--out),opacity var(--slow) var(--out)}
#trial-map canvas{display:block;width:100%;height:100%}
#trial-map i{position:absolute;display:block;transform:translate(-50%,-50%)}
#trial-map .car{width:1.5rem;height:1.5rem;background:var(--accent);clip-path:polygon(100% 50%,0 0,24% 50%,0 100%);filter:drop-shadow(0 0 .12rem #fff)}
#trial-map .ghost{width:.8rem;height:.8rem;background:var(--ink);border:.18rem solid #fff;transform:translate(-50%,-50%) rotate(45deg)}
/* The count: a giant numeral slammed onto a leaning ink plate; GO on a red slab. */
#trial-lights{position:absolute;top:max(10vh,7rem);left:50%;width:34rem;height:25rem;margin-left:-17rem;pointer-events:none;transition:opacity .07s var(--out)}
#trial-lights svg{width:100%;height:100%}
#trial-lights .plate{fill:var(--plate)}#trial-lights .bar{fill:var(--accent)}#trial-lights .slash{fill:#fff}
#trial-lights text{font:italic 900 196px var(--display);fill:#fff;letter-spacing:0}
#trial-lights[data-n=go]{top:12.6rem;scale:.63;transform-origin:center top}#trial-lights[data-n=go] .plate{fill:var(--accent)}#trial-lights[data-n=go] .bar{fill:#fff}
#trial-lights[data-n=go] text{font-size:170px;fill:var(--ink)}
#trial-lights.beat svg{animation:trial-beat .2s var(--over) both}
@keyframes trial-beat{from{opacity:0;transform:scale(1.45)}to{opacity:1;transform:none}}
#trial-lights.off{opacity:0}
body[data-trial=paused] #trial-lights{visibility:hidden}
#trial-lights[data-n=go].off{transition:opacity .09s ease-out}
body[data-trial=running] #trial-top,body[data-trial=running] aside{transition:none}
body[data-trial=countdown] #trial-top{transform:translateY(-110%);opacity:0}
body[data-trial=countdown] #trial-map{transform:translateX(-130%);opacity:0}
body[data-camera=cockpit] #trial-map{display:none}
body[data-trial=paused] #trial-map,body[data-trial=paused] #trial-banner,body[data-trial=paused] #trial-pen,body[data-trial=paused] aside{display:none}
#trial-pausebtn{--h:4rem;position:absolute;top:6.2rem;right:0;height:var(--h);padding:0 2.4rem 0 calc(var(--h)*var(--k) + 1.4rem);border:0;background:var(--plate);color:#fff;font:italic 900 2.4rem/1 var(--display);letter-spacing:.12em;cursor:pointer;pointer-events:auto;opacity:0;transition:opacity .3s;
 clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,100% 100%,0 100%)}
body[data-mouse=on] #trial-pausebtn{opacity:1}
/* ---- First-run keys: caps on an ink plate at the foot, gone after the first input ---- */
#trial-help{--h:5rem;position:absolute;left:50%;bottom:3rem;transform:translateX(-50%);height:var(--h);padding:0 calc(var(--h)*var(--k) + 2.4rem);display:grid;grid-template-columns:repeat(4,max-content max-content);align-content:center;gap:.8rem .9rem;align-items:center;
 background:var(--plate);font:600 1.9rem/1 var(--display);letter-spacing:.03em;color:#eef2f6;clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);transition:opacity 1.2s var(--out)}
#trial-help kbd{justify-self:end;height:2.6rem;min-width:2.6rem;padding:0 .8rem;display:grid;place-items:center;background:#fff;color:var(--ink);font:800 2.4rem/1 var(--display);letter-spacing:.04em;clip-path:polygon(0 0,100% 0,100% calc(100% - .7rem),calc(100% - .7rem) 100%,0 100%)}
/* Centre the strip between the 10.8rem map and the 20.74rem speed display. */
body[data-camera=chase] #trial-help{left:calc(50% - 5rem)}
#trial-help .kb,#trial-help .gp{display:contents}
#trial-help span{margin-right:1.2rem}
#trial-help .seconds,#trial-keys .seconds,#trial-hold{text-transform:none}
#trial-help.gone{opacity:0}
body[data-trial=menu] #trial-help{display:none}
/* A narrow strip of smoked glass keeps the orbit visible beside the type. */
#trial-menu,#trial-pause,#trial-modes{--e:43rem}
#trial #trial-pause{background:radial-gradient(ellipse at 53% 61%,transparent 18%,#050b175e 75%)}
#trial-pause::before{content:"";position:absolute;inset:0;backdrop-filter:brightness(1.38);mask-image:radial-gradient(ellipse 29% 42% at 51% 60%,#000,transparent)}
#trial .wedge{width:var(--e);background:linear-gradient(115deg,#273545bc,#090d14e0 53%,#121e2ea6);backdrop-filter:blur(1rem) saturate(.72)}
#trial .stripe{--b:calc(var(--e) + .16rem);background:linear-gradient(#fff7,transparent 28%,var(--accent) 78%,transparent)}
#trial .stripe.two{display:none}
#trial .tower .item{--h:5rem;margin-bottom:.45rem;background:linear-gradient(90deg,transparent,#aacaff0e)}
#trial .tower .item .lab{font-size:2.7rem}
#trial .tower .item .ico{width:2.6rem;font-size:2rem;color:#c4cbd2}
#trial .tower .item:focus{--h:6rem;background:linear-gradient(110deg,var(--accent),#fc6759)}
#trial .tower .item:focus .lab,#trial .tower .item:focus .ico{color:var(--ink);text-shadow:none;font-size:3.8rem}
#trial .tower .item:focus .ico{font-size:2.5rem}
#trial .tower .item:focus::before,#trial .list .item:is(:focus,:focus-within) .id::before,#trial .actions .item.big:focus::before{width:.32rem}
#trial .tower .item:focus::after,#trial .list .item:focus-within .id::after,#trial .actions .item:focus::after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,#fff5,transparent 65%);animation:glint .44s ease-out both;pointer-events:none}
@keyframes glint{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
/* Focus must already be readable on the first frame. */
#trial .opt.on{transition:color .12s ease-out}
#trial-prompts{height:4.45rem;font:700 2.33rem/1 var(--face);letter-spacing:-.015em;
 background:linear-gradient(90deg,transparent,#081321d9 5rem,#091422e6);pointer-events:none}
#trial .headbar{background:none;min-width:28rem}
#trial .headbar .blk{background:none;color:var(--accent)}
#trial h2{font-size:4rem}
#trial-keys>*,#trial-keys kbd,#trial-credit-list dt,#trial-credit-list dd,#trial-history>span,#trial-history>span:nth-child(8n+2){background:none}
#trial-keys>*,#trial-credit-list>*,#trial-history>span{box-shadow:inset 0 -.1rem #c1e0ff1e}
#trial-keys kbd:nth-child(3n),#trial-credit-list dd{color:var(--soft)}
#trial-history .void{color:#b4bfcc!important}
#trial-keys,#trial-credit-list,#trial-history{background:linear-gradient(100deg,#14213022,#08111d80);clip-path:polygon(0 0,100% 0,calc(100% - 2rem) 100%,0 100%)}
#trial #trial-device{position:absolute;left:30rem;top:4.2rem;width:26rem;height:5.6rem;justify-content:space-around;
 background:#08131ecc;color:white;font:italic 800 2.85rem/1 var(--display);clip-path:polygon(1rem 0,100% 0,calc(100% - 1rem) 100%,0 100%)}
#trial #trial-keys-screen .headbar .blk{color:#d8e6f4}
#trial #trial-device:focus{background:var(--selection);box-shadow:inset 0 .13rem #d3ecff73}
#trial-device svg{width:2.4rem;height:2.4rem}
/* Both device views use the same eleven baselines. Long bindings span
   the right half. Short keyboard commands share a row in pairs. */
#trial-keys{width:57rem;grid-template-columns:29rem 1fr}
#trial-keys>*{height:3.8rem;font:600 3rem/1 var(--display)}
#trial-keys span{grid-column:1;letter-spacing:.015em;min-width:0;padding:0 0 0 3.2rem}
#trial-keys kbd{font:italic 800 3.15rem/1 var(--display);min-width:0;padding:0 0 0 1.4rem;grid-column:2/-1}
#trial-keys[data-device=keys] kbd:nth-child(3n),
#trial-keys[data-device=pad] :is(kbd:nth-child(3n+2),.shortcut,.shortcut+kbd,span:has(+.shortcut)){display:none}
#trial-keys[data-device=keys]{grid-template-columns:24.75rem 4.25rem 21.75rem 1fr}
#trial-keys[data-device=keys]>*{grid-row:var(--line)}
#trial-keys[data-device=keys] .pair+kbd{grid-column:2;padding:0}
#trial-keys[data-device=keys] .second{grid-column:3;padding:0 0 0 1.4rem}
#trial-keys[data-device=keys] .second+kbd{grid-column:4;padding:0}
#trial-keys[data-device=keys] span:not(.pair,.second){grid-column:1/3}
#trial-keys[data-device=keys] span:not(.pair,.second)+kbd{grid-column:3/5}
#trial-keys[data-device=pad] kbd:nth-child(3n){clip-path:none;color:white}
#trial-keys[data-device=pad] kbd i{font:800 .9em/1 var(--display);background:#fff;color:var(--ink);width:2.95rem;height:2.95rem;display:grid;place-items:center;border-radius:50%}
#trial-keys time,#trial-keys em{margin-left:.32em;text-transform:none}
#trial-keys em{font:italic 800 2.64rem/1 var(--display);color:var(--behind)}
#trial-credit-list dd{text-wrap:pretty}
#trial .field:not(:focus-within) input::placeholder{color:var(--soft)}
#trial .list .ico,#trial-menu .tower .item:not(:focus) .ico{color:#e1ebf6}
#trial .screen.dark::before{background:linear-gradient(112deg,#192c43da,#060b12d6 45%,#152537a6 79%,#98bdd92b)}
#trial-keys,#trial-credit-list,#trial-history{backdrop-filter:blur(.55rem);background:linear-gradient(108deg,#1d30402e,#07101ba6)}
@media(max-aspect-ratio:8/5){
 #trial-credit-list dd{font-size:min(2rem,2.52vh)}
 #trial-rules{font:650 2.12rem/1 var(--face);letter-spacing:0}
 #trial-history>span{height:4.04rem}
}
#trial-results .bar{inset:0 auto 0 0;width:55.5rem;height:auto;padding:calc(12rem + var(--result-shift)) 0 0 6rem;flex-direction:column;align-items:flex-start;gap:1.3rem;clip-path:polygon(0 0,100% 0,80% 100%,0 100%);background:linear-gradient(145deg,#7999bb40,transparent 28%),linear-gradient(105deg,#101d2cee,#090f19e8 57%,#20304db5);animation:trial-arrive .2s var(--out) both}
#trial .bar::before,#trial .bar::after{display:none}
#trial #trial-results .bar::after{content:"";display:block;position:absolute;inset:0;height:auto;clip-path:polygon(calc(100% - .24rem) 0,100% 0,80% 100%,calc(80% - .24rem) 100%);background:linear-gradient(transparent,#d8eeffab 24%,#adc8ea33 76%,transparent)}
#trial-time{font-size:8.6rem}
#trial-verdict{display:flex;align-items:center;gap:1.5rem;flex:none;padding:0;flex-wrap:wrap;width:43rem}
#trial-verdict .tag,#trial-verdict .vs{padding:0;height:3.5rem;background:none;clip-path:none;font-size:2.8rem;animation-delay:.15s}
#trial-verdict .tag.ahead{background:none;color:var(--ahead)}
#trial-verdict .tag.behind{background:none;color:var(--behind);display:grid;height:auto;gap:.4rem}
#trial-results:not(.expanded) #trial-basis{display:none}
#trial-verdict .tag.behind span{font-size:2.45rem;color:var(--soft)}
#trial-verdict .medal{font-size:2.65rem}
#trial-verdict .medal i{position:static;width:3.5rem;height:3.5rem;font-size:3.5rem;animation-delay:.6s;filter:none}
#trial-verdict .medal i::after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 36%,#ffffffa6,transparent 62%);animation:glint .58s .94s both}
#trial-verdict .medal i{position:relative;inset:auto;overflow:hidden;clip-path:circle(49%)}
#trial-verdict .medal i .rays{display:none}
#trial-verdict .medal i::before{content:"";position:absolute;inset:.12rem;border:.13rem solid #fff9;border-bottom-color:#481b0c80;border-radius:50%}
#trial-verdict .tag.ahead{gap:.95rem;font-weight:900}
#trial-verdict .tag.ahead span{color:white;font-size:3.1rem}
#trial-verdict .medal{filter:drop-shadow(0 0 .65rem color-mix(in srgb,var(--m) 35%,transparent))}
#trial-verdict .medal i{background:var(--m)}
#trial-verdict .chips{width:100%;font-size:1.9rem;gap:2rem}
#trial-verdict .chips>span{font-size:2.9rem}
#trial-verdict .chips>span>span{font-size:2.65rem;letter-spacing:0}
#trial-table{top:calc(33rem + var(--result-shift));gap:2.35rem}
#trial-table.single{top:calc(25.5rem + var(--result-shift))}
#trial-table.single>div{width:auto;column-gap:1.3rem}
#trial-table.single :is(.chip,em){font-size:3.1rem;height:3.5rem}
#trial-table>div{width:11.95rem;column-gap:1.1rem;grid-template-columns:max-content 1fr;background:none}
#trial-table>div:last-child{clip-path:none}
#trial-table .chip,#trial-table em{height:2.8rem;background:none;padding:0;font-size:2.7rem}
#trial-table .purple{color:var(--purple)}#trial-table .ahead{color:var(--ahead)}#trial-table .behind{color:var(--behind)}
#trial-table b{padding:.36rem 0;font-size:3.18rem}
#trial-results:not(.expanded) .facts{display:none}
/* Each column starts directly beneath the corresponding sector. */
#trial-results .facts{position:absolute;top:45.8rem;left:6rem;display:grid;grid-template-columns:repeat(3,11.95rem);column-gap:2.35rem;row-gap:.8rem}
#trial-results .facts>div{display:grid;grid-template-columns:max-content max-content;align-content:start;column-gap:.7rem;row-gap:.35rem;white-space:nowrap}
#trial-results .facts span{grid-column:1/3;font:600 2.5rem/1 var(--display);color:#e5effa;letter-spacing:0}
#trial-results .facts b{font:italic 800 3rem/1 var(--display);text-transform:none}
#trial-results .facts small{margin-left:.5rem;font:600 2.45rem/1 var(--display);color:var(--soft)}
#trial-results .facts em{align-self:end;font:italic 800 2.5rem/1 var(--display)}
#trial-possible{grid-area:2/1}
#trial-results #trial-possible span{font-size:2.55rem;letter-spacing:-.01em}
#trial-target-box{grid-area:2/2}
#trial-rank-box{grid-area:2/3}
#trial-results #trial-rank{font-size:2.6rem;letter-spacing:-.02em}
#trial-results .target-diff.ahead{color:var(--ahead)}
#trial-results .target-diff.behind{color:var(--behind)}
/* Keep recoveries separate from hits, below Target and Rank when present. */
#trial-results #trial-recovery-box{grid-area:2/2/3/4;display:flex;align-items:baseline;gap:.7rem;align-self:start}
#trial-results #trial-recoveries{font-size:2.5rem}
#trial .actions,#trial .acts{background:linear-gradient(95deg,#080f19cf,#142030ad);clip-path:polygon(0 0,100% 0,calc(100% - .88rem) 100%,0 100%)}
#trial .acts .act:not(:focus),#trial .actions .item:not(:focus){background:none}
#trial .acts .act:focus{transform:none}
#trial .actions .item,#trial .actions .item:focus{--h:5rem;font-size:2.7rem;margin-left:.1rem;padding:0 1.15rem;flex:1 0 auto;justify-content:center;text-shadow:none}
#trial .actions .item:focus{background:linear-gradient(172deg,#ff8072,var(--accent) 54%,#ed352c);color:var(--ink)}
#trial .actions .item:focus .ico{color:inherit;font-size:2rem;margin:0}
/* Match the result glass at 16:9. Taller panes leave a little inset. */
#trial .actions{width:calc(55.5rem - var(--action-top)*.165 - 1rem);box-shadow:inset 0 .14rem #d0e7ff52,inset 0 -.16rem #040912}
#trial .actions .item.big{padding-left:6rem}
#trial .actions .item:not(.big) .ico{display:none}
#trial-settings .list .item:focus-within .id::after{content:none}
#trial-pause .tower .item:focus::after{opacity:.32}
#trial-facts .medal i,#trial-facts .mdi,#trial-facts>div>.ic{font-size:2.05rem}
#trial-facts .medal{color:var(--soft)}
#trial-facts .medal i{color:var(--m)}

#trial #trial-history>span.best{color:#7aeca7;text-shadow:0 .12rem .2rem #051018}
#trial-history>span:nth-child(8n+2){user-select:text;-webkit-user-select:text;cursor:text}
#trial-history .item{color:inherit;gap:.8rem;height:100%;padding:0 .6rem;margin-right:-.6rem}
#trial-history .item .ic{font-size:1.9rem}
#trial-history .item:focus{background:linear-gradient(145deg,#364c64,#132335);box-shadow:inset 0 -.36rem var(--accent);color:white}
/* GO fades in place below the live timing strip. */
#trial-top{z-index:1;scale:.78;transform-origin:top center}
/* Thin reflected edges on the instruments, without sampling the road. */
#trial-top .house,#trial-lights .plate{stroke:#d9ecff85;stroke-width:1.6}
#trial-top>svg{filter:drop-shadow(0 .28rem .24rem #02081070)}
#trial-top .tab:not(.wide){stroke:#90b1d266;stroke-width:1.6}
#trial-map,#trial-pen,#trial-hold{box-shadow:inset 0 .19rem #deefffd6,inset 0 -.26rem #02060bf0,inset 0 -.55rem .4rem #01050b55}
#trial-banner,#trial-banner>div::before{background:linear-gradient(165deg,#314459ee,#132233ed 27%,#070d16ec 75%);box-shadow:inset 0 .22rem #e8f6ffb0,inset 0 -.3rem #03080feb,inset 0 -.6rem .5rem #0005}
/* A sector may be slower than the previous sector while the car is ahead
   of its ghost. Identify both comparisons on their existing surfaces. */
#trial-gap-ghost{display:none;position:absolute;top:9.32rem;left:6.55rem;font-size:2.7rem;color:white}
#trial-top:not(.solo) #trial-gap:not(.void,:empty){width:8rem;margin-left:-2.75rem}
#trial-top:not(.solo) #trial-gap:not(.void,:empty)+#trial-gap-ghost{display:block}
#trial-banner b[data-vs]{width:9.25rem;flex-direction:column;justify-content:center;align-items:center;font-size:3.18rem;padding-right:.8rem}
#trial-banner b[data-vs]::after{content:attr(data-vs);font:800 2.82rem/1 var(--face);letter-spacing:0}
#trial-banner{left:auto;right:calc(50% + 11.35rem);scale:.8;transform-origin:top right}
#trial-pen,#trial-hold{scale:.8;transform-origin:top left}
#trial-map{width:10.8rem;left:0;bottom:0;padding:0;clip-path:polygon(0 0,94.5% 0,100% 100%,0 100%);background:linear-gradient(135deg,#203246d9,#060a11e6)}
body[data-trial=paused] #trial-hud,body[data-trial=paused] aside{visibility:hidden}

#trial .field input{text-align:right;width:14rem;padding-right:.15rem;font-size:3.05rem}
#trial .field .value{gap:1rem}
/* The last two choices continue the same vertical path as the settings.
   A sixth instrument row still leaves room for both and the prompt bar. */
#trial-settings .acts{left:0;flex-direction:column;gap:0;clip-path:none;background:none}
#trial-settings .acts .act,#trial .back{justify-content:flex-start;background:none;font:italic 800 2.6rem/1 var(--display);gap:1.45rem;clip-path:none}
#trial-settings .acts .act{width:28rem;padding-left:4rem}
#trial-settings .acts .act .ico{font-size:2.55rem}
#trial-settings .acts .act:focus,#trial .back:focus{color:white;transform:none;background:var(--selection);clip-path:polygon(0 0,100% 0,calc(100% - .88rem) 100%,0 100%)}
#trial-settings .acts .act:focus .ico,#trial .back:focus .ico{color:inherit}
#trial .back{left:0;padding-left:6rem}
#trial .back :is(.key,.cap),#trial-back:focus :is(.key,.cap){background:var(--ink);color:white}
#trial .tower .item .lab+.num{clip-path:polygon(.6rem 0,100% 0,calc(100% - .6rem) 100%,0 100%)}
#trial-prompts .key,#trial-prompts .cap{background:#d8e3ef}
#trial-prompts .key{font-size:2.28rem}
#trial .list .drawn .id{padding-left:8rem}
#trial .list .item[data-id=stability]:focus-within .n{display:flex;align-items:center;gap:1.55rem}
#trial .list .item[data-id=stability]:focus-within .n::after{content:attr(data-aid);font:650 2.58rem/1 var(--display);letter-spacing:0;text-transform:none;color:#f5f9ff}
/* The obsolete slanted label mask clipped the last glyph of Allows slip. */
#trial-settings .list .item:focus-within .id{background:none;color:white;clip-path:none}
#trial .list .row[data-id=stability] .prev{margin-left:1.55rem}
#trial-settings .list .item:focus-within .id::after{opacity:.26}
#trial-history{animation:trial-in .12s var(--out)}
#trial #trial-settings::before,#trial #trial-runs::before,#trial-history{backdrop-filter:none}
#trial-pause .wedge{background:linear-gradient(110deg,#0d1829be,#080e1ad4 44%,#4f668360);backdrop-filter:blur(.6rem)}
#trial-pause .tower .item:not(:focus){--h:5rem}
#trial :is(#trial-pause,#trial-modes) .tower .item:not(:focus){background:none}
#trial :is(#trial-pause,#trial-modes) .tower .item:focus{background:linear-gradient(100deg,#160b129e,#100e18bf 42%,#c2d7ff32)}
#trial :is(#trial-pause,#trial-modes) .tower .item:focus::before{left:3.95rem;width:.82rem;background:var(--accent);transform:skewX(-10deg)}
#trial #trial-modes .tower .item:focus .lab{color:white}
#trial #trial-modes .tower .item:focus .ico{color:var(--accent)}
/* Keep each row still while the sheet appears. */
#trial :is(#trial-settings,#trial-modes,#trial-confirm) .sheet .item{animation:none}
#trial #trial-modes .tower .item{--h:5.25rem}
#trial #trial-modes :is(.wedge,.stripe){animation:trial-in .16s cubic-bezier(.22,.6,.32,1) both}
#trial :is(#trial-modes,#trial-pause) .wedge,#trial #trial-settings::before{
 background:linear-gradient(155deg,#95bce624,transparent 28%),linear-gradient(112deg,#16283de8,#060b12df 45%,#132338cf 80%,#4765818c);mask-image:linear-gradient(100deg,#000 69%,#000b 93%,#0006)}
#trial :is(#trial-settings,#trial-modes) .sheet .item:focus-within{box-shadow:inset 0 .11rem #e2f2ff40,inset 0 -.16rem #02081352}
#trial :is(#trial-modes,#trial-pause) .tower .item:focus::after{opacity:.25}
/* Keep solid red for Start and Retry. The selection bar is painted
   inside each secondary action so it cannot change the measured hit box. */
#trial{--selection:linear-gradient(100deg,transparent 1.1rem,var(--accent) 1.13rem 1.75rem,transparent 1.78rem),radial-gradient(ellipse 78% 95% at 12% 0%,#ccecff38,transparent),linear-gradient(158deg,#304961ed,#102337ef)}
#trial :is(#trial-pause,#trial-modes,#trial-confirm) .tower .item:focus,
#trial #trial-settings .sheet .item:focus-within{background:var(--selection);box-shadow:inset 0 .12rem #e2f2ff61,inset 0 -.16rem #02081352;color:white}
#trial :is(#trial-pause,#trial-modes,#trial-confirm) .item:focus::before{display:none}
#trial #trial-confirm .item:focus :is(.lab,.ico){color:white}
#trial .actions .item:not(.big):focus{background:linear-gradient(150deg,#314a64,#101f31 68%);box-shadow:inset 0 -.5rem var(--accent),inset 0 .13rem #d3ecff73;color:white}
#trial .actions .item:not(.big):focus::after{opacity:.12}
#trial-results .actions .item:not(:focus){color:#f5f9ff}
#trial #trial-settings .acts #trial-back .pb .kb{width:2.55rem;display:flex;justify-content:center}
#trial[data-input=pad] #trial-settings .acts #trial-back .pb .kb{display:none}
#trial #trial-settings .acts #trial-back .pb{gap:1.45rem}
#trial #trial-settings::before,#trial :is(#trial-pause,#trial-modes) .wedge{
 mask-image:linear-gradient(100deg,#000 70%,#000b 88%,#0004 99%),linear-gradient(black 80%,transparent);mask-composite:intersect}
#trial #trial-settings::after{content:"";position:absolute;inset:0 auto 0 0;width:var(--e);pointer-events:none;
 clip-path:polygon(calc(100% - .2rem) 0,100% 0,calc(100% - 11.9rem) 100%,calc(100% - 12.1rem) 100%);
 background:linear-gradient(transparent,#def1ff99 20%,#accbea55 62%,transparent 94%)}
#trial :is(#trial-modes,#trial-pause) .stripe{background:linear-gradient(transparent,#def1ffb3 22%,#accbea55 60%,transparent 93%)}
/* Let the road carry through under the actions. Keep the prompts on dark glass. */
#trial #trial-results{background:none}
/* Results and the sector breakdown occupy the same space. */
#trial-results{--action-top:29rem;--result-shift:-3rem}
#trial-results .bar{mask-image:linear-gradient(black 34rem,transparent 39rem)}
#trial-prompts[data-set=finished],#trial-results:not(.expanded) #trial-table,
#trial-results.expanded :is(#trial-time,#trial-verdict),#trial-results.expanded .actions .item:not(#trial-details),
#trial-results #trial-basis,#trial-results .next-medal,#trial-results .chips:has(.next-medal:only-child){display:none}
#trial-results.expanded .actions{left:6rem;width:14rem}
#trial-results #trial-table{top:11rem}
#trial-results #trial-table em{display:none}
#trial-results #trial-table .chip{color:var(--soft)}
#trial-results #trial-table b{font-size:3.35rem}
#trial-results.expanded .facts{top:20rem;display:flex;flex-direction:column;gap:.8rem}
#trial-results.expanded .facts>div:not(#trial-walls-box,#trial-recovery-box),
#trial-results.expanded #trial-walls-box:has(em:empty){display:none}
#trial-results.expanded #trial-recovery-box,#trial-results.expanded #trial-walls-box{display:flex;align-items:baseline;margin:0}
#trial-results.expanded .facts em:not(:empty)::after{content:"s";margin-left:.45rem;font:600 2.45rem/1 var(--display);text-transform:none}
/* Details: one row per landmark sector, its colour on the chip and the gap. */
#trial-results.expanded{--action-top:34rem}
#trial-results #trial-table{top:9.6rem;flex-direction:column;gap:.5rem}
#trial-results #trial-table>div{width:auto;display:grid;grid-template-columns:4.4rem 12rem 12.5rem 8.6rem;align-items:baseline}
#trial-results #trial-table :is(.chip,span,b,em){grid-row:1;height:auto;padding:0}
#trial-results #trial-table .chip{grid-column:1;font-size:2.9rem}
#trial-results #trial-table span{grid-column:2;font:italic 700 2.7rem/1 var(--display);letter-spacing:.02em;color:#c7d4e4}
#trial-results #trial-table b{grid-column:3;justify-self:end}
#trial-results #trial-table em{grid-column:4;display:block;justify-self:end;font-size:2.5rem;color:var(--soft)}
#trial-results #trial-table :is(.chip,em).purple{color:var(--purple)}#trial-results #trial-table :is(.chip,em).ahead{color:var(--ahead)}#trial-results #trial-table :is(.chip,em).behind{color:var(--behind)}
#trial-results.expanded .facts{top:29rem}
/* Start the award when the time settles, independent of CSS playback during the count. */
#trial-results.rolling #trial-verdict :is(.tag.ahead,.medal i){animation:none}
#trial-results:not(.rolling) #trial-verdict .tag.ahead{animation:trial-best-arrive .24s var(--out) both}
#trial-results:not(.rolling) #trial-verdict .medal{animation:trial-award .16s ease-out .07s both}
@keyframes trial-award{from{opacity:0}to{opacity:1}}
#trial-results:not(.rolling) #trial-verdict .medal i{animation:trial-stamp .26s ease-out .07s both}
@media(max-width:720px){
 #trial-verdict .medal i{width:4.9rem;height:4.9rem;font-size:4.9rem}
 #trial-verdict:has(.medal) .vs{height:4.9rem}
}
#trial-results.rolling #trial-verdict .medal i::after{animation:none}
#trial-results:not(.rolling) #trial-verdict .medal i::after{animation:glint .28s .21s both}
@keyframes trial-best-arrive{from{opacity:0;transform:translateX(-1.6rem)}to{opacity:1;transform:none}}

#trial .list .item.silent .ico{font-size:3.4rem}
#trial .silent .read{font-size:2.45rem;color:var(--behind)}
#trial .silent .gauge i.on{background:repeating-linear-gradient(130deg,#d9e3ea 0 .45rem,#7890a6 .45rem .72rem)}

#trial .screen.dark::before{border-right:.1rem solid #a4caed73}
/* The split is a single instrument. Move all three fields together over a
   short distance so even the first frame contains complete numerals. */
#trial-banner{transition:opacity .09s,transform .15s var(--out);padding-left:.8rem}
#trial-banner.off{transform:translateX(-1.6rem)}
#trial-banner:not(.off){transition:transform .15s var(--out)}
#trial-banner em{letter-spacing:0;font-size:3.95rem}
#trial-banner span{font-size:3.61rem}
#trial-banner small i{font-size:.82em}
#trial-banner{padding-right:2.55rem}
#trial-clock .f{margin-left:.055em}
#trial-gap:not(.void){font-size:3.8rem}
#trial-pen .ic{font-size:3rem;color:var(--behind)}
#trial-pen::before{content:"";position:absolute;inset:0 auto 0 0;width:.48rem;transform-origin:left bottom;transform:skewX(-10deg);background:var(--behind)}
/* Keep both losses amber. The wall glyph distinguishes a simultaneous fee. */
#trial-hud:has(#trial-banner.behind:not(.off),#trial-gap.behind,#trial-gap.void) #trial-pen:not(.reverse){--behind:#e0eaf5}
#trial-pen.reverse span{color:var(--behind)}
#trial-pen.reverse .ic{display:none}
/* Borrow the charge slot without discarding a live penalty or reverse hint. */
#trial-hold{transition:none}
#trial-hold:empty{opacity:0}
#trial-hold:not(:empty) + #trial-pen{visibility:hidden}
#trial-hold:not(:empty)::after{content:"";position:absolute;inset:auto 0 0;height:max(2px,.55rem);background:var(--behind);transform-origin:left;transform:scaleX(var(--held))}
#trial-pen small{font-size:2.85rem;color:white;text-transform:none}
#trial-pen span:not(:has(small))::after{content:"s";margin-left:.45rem}
#trial-pen span:not(:has(small))::after,#trial-hold small{font:inherit;font-size:2.85rem;text-transform:none}
#trial-gap.void{font-size:3.1rem;letter-spacing:0;width:19rem;margin-left:-9.5rem}
#trial-map .car{width:2.5rem;height:2.5rem;background:none;filter:drop-shadow(0 0 .24rem #020810);clip-path:none}
#trial-map .car::before,#trial-map .car::after{content:"";position:absolute;inset:0;clip-path:polygon(100% 50%,0 0,21% 50%,0 100%)}
#trial-map .car::before{background:#070c14}
#trial-map .car::after{inset:13% 14%;background:#ff5740}
/* The split still shows its time and delta during a charge. Keep the
   charge amount and its label. An R3 preview retires this prediction. */
#trial-banner>div{display:flex;align-items:center;height:100%;position:relative}
@media(min-width:1281px){
 /* Keep the projection in layout so that neither the time nor the delta
    moves. Draw the shorter plate only behind the remaining text. */
 #trial-banner[data-interrupted]:has(small),
 #trial-hud:has(#trial-hold:not(:empty),#trial-pen:not(.off,.reverse)) #trial-banner:has(small){
   background:none;box-shadow:none;--short-plate:"";--projection:hidden}
 #trial-banner small{visibility:var(--projection,visible)}
 #trial-banner>div::before{content:var(--short-plate,none);position:absolute;inset:0 -2.55rem 0 -.8rem;z-index:-1;
   clip-path:polygon(0 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%)}
}
#trial-hud:has(#trial-banner:not(.off)) #trial-pen:not(.off):has(small) .ic{display:none}
/* The compact board compares one sector. Details retains Best sectors. */
@media(max-width:1280px){
 #trial-banner small,#trial-banner b[data-vs]::after{display:none}
 #trial-banner b[data-vs]{width:6.4rem;font-size:3.75rem}
 #trial-banner em[data-vs]::after{content:"vs " attr(data-vs);margin-left:.8rem;color:var(--soft);font:italic 800 2.85rem/1 var(--display)}
}
@media(max-width:1000px){
 #trial-top{scale:.87}
 #trial-banner span{font-size:3.33rem}
 #trial-banner em{font-size:3.75rem}
 #trial-banner,#trial-pen,#trial-hold{scale:.85}
 #trial-banner{right:calc(50% + 12.35rem)}
 #trial-pen,#trial-hold{left:calc(50% + 12.35rem)}
}
/* The font shorthand resets numeric variants on each element, including
   the live numeral spans and the pseudo-element used for the time roll. */
#trial,#trial *,#trial *::before,#trial *::after,aside b,#gear,#unit{font-variant-numeric:tabular-nums!important}
#trial-clock{font-size:4.95rem;font-kerning:none}
#trial .bumpers{font:800 2.38rem/1 var(--face);letter-spacing:0;color:white}
#trial-target::selection{background:#304762;color:white}
#trial[data-input=pad] #trial-target::selection{background:transparent;color:inherit}
#trial[data-input=pad] #trial-target{caret-color:transparent}
/* The benchmark's line (Tools/lap.js draws it with inline styles): the same plate, hung from the top edge. */
#bench{top:0!important;padding:1.1rem 3.4rem 1.2rem!important;border-radius:0!important;box-shadow:none!important;background:rgba(10,13,18,.92)!important;color:#fff!important;
 font:600 max(12px,1.9rem)/1.2 "Barlow Condensed","Inter",sans-serif!important;letter-spacing:.03em;font-variant-numeric:tabular-nums;clip-path:polygon(0 0,100% 0,calc(100% - 1rem) 100%,1rem 100%);border-top:.45rem solid var(--accent)}
/* Leave the road visible below the last action. The edge falls away
   behind the selected row while the heading stays on the same glass. */
#trial :is(#trial-pause,#trial-confirm,#trial-modes) .stripe{display:none}
#trial :is(#trial-pause,#trial-confirm,#trial-modes) .wedge{
 inset:1.55rem auto auto 0;width:46rem;height:38.5rem;clip-path:polygon(0 0,100% 0,85% 100%,0 100%);
 background:linear-gradient(154deg,#91b6dc44,transparent 39%),linear-gradient(110deg,#08101bf7,#0f2030df 70%,#273c519a);
 box-shadow:inset 0 .14rem #d3ecffa3;mask-image:linear-gradient(black 88%,transparent);
 backdrop-filter:blur(.48rem);animation:trial-in .16s var(--out) both}
/* The mode screen lists six runs and Back: its glass reaches the last row. */
#trial #trial-modes .wedge{height:55.5rem}
/* A small floating pane. Keep the refractive treatment off the running HUD. */
#trial #trial-pause .wedge{
 left:1.65rem;top:2rem;width:42rem;height:41.15rem;clip-path:none;mask-image:none;border-radius:3rem;
 background:radial-gradient(ellipse 85% 60% at 5% 0%,#dbf4ff44,transparent 72%),
 linear-gradient(138deg,#243c54a3,#091524c2 52%,#22394f8c);
 backdrop-filter:blur(1.15rem) saturate(1.45) brightness(.83);
 box-shadow:inset 0 .16rem .08rem #fff9,inset .12rem 0 .1rem #d2f3ff70,inset -.12rem -.12rem .12rem #e1f6ff70,
 inset 0 -1rem 2rem #c4eeff12,0 1.2rem 3rem #020b1c40}
#trial #trial-pause .tower .item{
 margin-left:3rem;width:39rem;padding-left:3rem;clip-path:none;border-radius:2.3rem;text-shadow:0 .12rem .5rem #031324bb}
#trial #trial-pause .tower .item{height:5.5rem;margin-bottom:.25rem;animation:none}
#trial #trial-pause .tower .item:focus{background:none;box-shadow:none}
/* Round the shared position once so only one row owns the accent, even at a tie. */
@property --pause-row{syntax:"<number>";inherits:true;initial-value:0}
#trial-pause .tower{--pause-row:0;--nearest:round(nearest,var(--pause-row),1)}
#trial-pause .tower:has(#trial-restart:focus){--pause-row:1}
#trial-pause .tower:has(#trial-psettings:focus){--pause-row:2}
#trial-pause .tower:has(#trial-pphoto:focus){--pause-row:4}
#trial-pause .tower:has(#trial-quit:focus){--pause-row:5}
#trial-resume{--slot:0}
#trial-restart{--slot:1}
#trial-psettings{--slot:2}
#trial-pphoto{--slot:4}
#trial-quit{--slot:5}
#trial-online-pause{--slot:3}
#trial-pause .tower:has(#trial-online-pause:focus){--pause-row:3}
#trial-skip-lesson{--slot:3}
#trial-history .aid{display:inline-grid;margin-left:.6rem;vertical-align:-.15em;color:var(--mute)}
aside.manual .rev{opacity:1}
aside.limit .rev{animation:shift-flash .125s steps(1) infinite}
@keyframes shift-flash{0%{fill:var(--accent)}50%{fill:#3b4654}}
html[data-motion] aside.limit .rev,html[data-motion] aside.limit .rev{animation:none;fill:var(--accent)}
@media (prefers-reduced-motion:reduce){aside.limit .rev{animation:none;fill:var(--accent)}}
#trial-pause .tower:has(#trial-skip-lesson:focus){--pause-row:3}
#trial #trial-menu .tower #trial-online{position:absolute;bottom:6.5rem;left:24.6rem;height:7.8rem;padding:0 2.8rem;clip-path:polygon(1.54rem 0,100% 0,calc(100% - 1.54rem) 100%,0 100%);background:linear-gradient(163deg,#45586ceb,#111e30ed)}
#trial #trial-menu .tower #trial-online:focus{background:linear-gradient(163deg,var(--accent),#bd1714 55%,#961016)}
#trial #trial-menu .tower #trial-online .lab{font:italic 800 3.1rem/1 var(--display);color:white}
#trial #trial-menu .tower #trial-online::before{display:none}
#trial-pause .tower .item{
 --delta:calc(var(--pause-row) - var(--slot));
 --light:clamp(0,1 - max(var(--delta),-1 * var(--delta)),1);
 --cue:clamp(0,1 - max(var(--nearest) - var(--slot),var(--slot) - var(--nearest)),1)}
#trial #trial-pause .tower .item .lab{
 font-size:3rem;font-weight:800;letter-spacing:.01em;text-shadow:inherit;
 color:color-mix(in srgb,white calc(100% * var(--light)),#e2ebf6)}
#trial #trial-pause .tower .item .ico{
 font-size:2.25rem;color:color-mix(in srgb,var(--accent) calc(100% * var(--cue)),#c4cbd2)}
#trial[data-input=pad] #trial-pause .tower .item .go{display:grid;opacity:var(--cue);transition:none!important}
#trial #trial-pause .tower::before{
 content:"";position:absolute;pointer-events:none;left:3rem;top:0;width:39rem;height:5.5rem;border-radius:2.3rem;
 opacity:0;transform:translateY(calc(var(--pause-row) * 5.75rem));
 background:linear-gradient(168deg,#effaff45,#c4e7ff20 56%,#95cfff32);
 box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66,0 .45rem 1rem #07142533}
#trial #trial-pause .tower:focus-within::before{opacity:1}
#trial #trial-pause .tower .item:focus::after{display:none}
@media(prefers-reduced-motion:no-preference){
 /* Move the light behind the choices, never their hit targets. */
 #trial #trial-pause .tower{transition:--pause-row .165s cubic-bezier(.21,.75,.25,1.04)}
 #trial #trial-pause :is(.wedge,.headbar){animation:glass-open .24s cubic-bezier(.2,.76,.22,1) backwards}
 #trial #trial-pause .tower{animation:menu-reveal .205s var(--out) .035s backwards}
 #trial #trial-menu .tower .item:not(.big){animation:menu-reveal .22s var(--out) .04s backwards}
 #trial #trial-menu #trial-head{animation:menu-lift .26s var(--out) backwards}
 #trial :is(#trial-settings,#trial-keys-screen,#trial-runs,#trial-credits,#trial-modes,#trial-confirm) :is(.sheet,.back,#trial-device,#trial-rules){
  animation:menu-reveal .21s var(--out) backwards}
 #trial :is(#trial-settings,#trial-keys-screen,#trial-runs,#trial-credits,#trial-modes,#trial-confirm) .headbar{
  animation:menu-enter .21s var(--out) backwards}
}
@keyframes glass-open{from{translate:-2rem .65rem;scale:.96;opacity:.65}}
@keyframes menu-lift{from{translate:0 1.6rem}}
@keyframes menu-reveal{from{opacity:.82}}
@keyframes menu-enter{from{translate:-1.8rem 0;opacity:.78}}
@supports not (backdrop-filter:blur(1px)){#trial #trial-pause .wedge{background:#102136ed}}
#trial #trial-settings{--pitch:min(5.15rem,calc((100vh - 28.5rem)/var(--rows)))}
#trial #trial-settings::before,#trial #trial-settings::after{
 top:1.55rem;bottom:auto;height:calc(24rem + (var(--rows) + var(--extra,0))*var(--pitch));
 mask-image:linear-gradient(black 88%,transparent)}
#trial #trial-settings::before{background:linear-gradient(154deg,#91b6dc44,transparent 37%),linear-gradient(110deg,#08101bf7,#0f2030e6 70%,#273c519a);
 box-shadow:inset 0 .14rem #d3ecffa3}
#trial #trial-confirm .wedge{width:55rem;height:26rem;clip-path:polygon(0 0,100% 0,91.6% 100%,0 100%)}
#trial #trial-confirm{background:linear-gradient(105deg,#07101c87,transparent)}
#trial #trial-confirm .tower .item:not(:focus){background:none}
#trial :is(#trial-pause,#trial-confirm) .tower .item:focus{color:white}
#trial #trial-settings .row:not(:focus-within) :is(.gauge,.opt.art){visibility:hidden}
#trial #trial-settings #trial-back:focus,#trial .back:focus{background:var(--selection);color:white}
#trial-results:not(.expanded) .next-medal,#trial-results:not(.expanded) .chips:has(.next-medal:only-child){display:none}
/* Keep the title, Start and secondary actions on the same side of the
   car. Only the text side needs a dark backing. */
#trial{--menu-x:calc(50% + 5rem)}
#trial #trial-menu{background:radial-gradient(ellipse 12% 6% at 36% 54%,#b5d8ff19,transparent),radial-gradient(ellipse 23% 16% at 26% 57%,#c2deff17,transparent),radial-gradient(ellipse 66% 110% at 98% 43%,#060b15ee,#091322aa 49%,transparent 84%),linear-gradient(180deg,#040b15b0,transparent 24%)}
#trial #trial-menu .tower :is(.ico,.go){display:none}
#trial-menu #trial-brand{left:4.7rem;top:4rem;font-size:2.5rem;letter-spacing:.045em;gap:.8rem;text-shadow:0 .2rem .42rem #030508}
#trial-menu #trial-brand svg{width:3.85rem;height:3.85rem}
#trial-menu #trial-facts{position:absolute;height:auto;pointer-events:none}
#trial-menu #trial-facts>div{font:650 1.98rem/1 var(--face);letter-spacing:-.02em}
#trial-menu #trial-head{top:22.3rem;bottom:auto;left:var(--menu-x);text-shadow:0 .15rem .5rem #000b}
#trial #trial-menu h1{font:italic 900 5.35rem/.94 var(--display);margin:0;white-space:nowrap;letter-spacing:-.016em;text-shadow:0 .26rem .54rem #0008}
#trial #trial-menu h1 span{display:inline}
#trial #trial-menu h1 span+span{font-weight:600;color:#e3edf8;letter-spacing:0}
#trial-menu #trial-event{display:flex;align-items:center;height:3.5rem;white-space:nowrap;font:italic 600 2.55rem/1 var(--display);letter-spacing:.02em;width:auto;padding:0;clip-path:none;gap:1.04rem;margin:.5rem 0 0;color:#f5f8ff}
#trial #trial-menu #trial-facts{top:4.5rem;left:auto;right:5rem;display:flex;gap:2.5rem;text-shadow:0 .14rem .44rem #000;align-items:center}
#trial #trial-menu #trial-facts>div{color:#ebeff5;gap:.65rem}
#trial #trial-menu #trial-facts b{font-size:3.15rem}
#trial #trial-menu .tower{top:48rem;bottom:auto;left:var(--menu-x);display:flex;align-items:center;gap:2.25rem}
#trial #trial-menu .tower .item{width:auto;height:5.4rem;margin:0;padding:0;clip-path:none;animation:none;transition:none;background:none;overflow:visible}
#trial #trial-menu .tower .item .lab{font-size:2.75rem;font-weight:700;letter-spacing:.025em;color:#e2ebf6;text-shadow:0 .2rem .3rem #000,0 0 .85rem #060b15}
#trial #trial-menu .tower .item:focus .lab{color:white;font-weight:900}
#trial #trial-menu .tower .item:not(.big):focus{background:linear-gradient(170deg,#7699be66,#15263cbb)}
#trial #trial-menu .tower .item:focus::before{inset:auto 0 0;width:100%;height:.42rem;background:var(--accent);box-shadow:0 0 1rem #ff3b2f80}
#trial #trial-menu .tower .item::after{display:none}
#trial #trial-menu .tower #trial-start{position:absolute;bottom:6.5rem;left:0;justify-content:center;width:24rem;height:7.8rem;clip-path:polygon(1.54rem 0,100% 0,calc(100% - 1.54rem) 100%,0 100%);background:linear-gradient(155deg,#334453ed,#0a121fe6);box-shadow:inset 0 .19rem #fff7,inset 0 -.3rem #0005}
#trial #trial-menu .tower #trial-start:focus{background:linear-gradient(163deg,var(--accent),#bd1714 24%,#961016)}
#trial #trial-menu .tower #trial-start::before{display:none}
#trial #trial-menu .tower #trial-start .lab{padding-inline:1.75rem;margin-inline:-1.75rem;font:italic 900 5.7rem/.95 var(--display);color:white;letter-spacing:.01em;text-shadow:0 .2rem .2rem #65080888}
#trial-prompts[data-set=menu]{background:none;top:56rem;height:4.5rem;bottom:auto;left:var(--menu-x);right:auto;padding:0;gap:2.6rem;color:#e3eaf3;text-shadow:0 .15rem .35rem #000;font-size:2rem}
/* Leave the camera in place while opening the garage screens. Pause
   still uses its original left edge and the live driving view. */
body[data-trial=menu] #trial :is(#trial-settings,#trial-modes){left:calc(50% - 3rem);--e:63rem;background:none}
body[data-trial=menu] #trial #trial-settings{overflow:visible}
body[data-trial=menu] #trial #trial-settings::before{top:0;height:calc(25.55rem + (var(--rows) + var(--extra,0))*var(--pitch));left:-8rem;width:calc(var(--e) + 8rem);clip-path:none;
 mask-image:linear-gradient(95deg,transparent 5.8rem,#000 16.3rem),linear-gradient(#000 88%,transparent);mask-composite:intersect;
 box-shadow:inset 0 1px #d3ecff82}
/* Size the glass from the same row pitch as the history grid. */
#trial #trial-runs{--run-pitch:3.87rem;--run-end:calc(15.5rem + var(--records,0)*var(--run-pitch));background:none}
@media(max-aspect-ratio:8/5){#trial #trial-runs{--run-pitch:4.34rem}}
#trial #trial-history>span:not(.head){height:calc(var(--run-pitch) - .3rem)}
#trial #trial-runs .acts{top:calc(var(--run-end) + 1.65rem);left:1.55rem;bottom:auto;background:none;clip-path:none}
#trial #trial-runs .act{padding:0 2.4rem 0 3rem;color:#e3edf8;font-style:italic}
#trial #trial-runs .act:focus,#trial #trial-history .item:focus{color:white;background:var(--selection);box-shadow:none}
#trial #trial-runs .act:focus :is(.num,.ico){color:white}
#trial #trial-history .item:focus{background-size:calc(100% + .8rem) 100%;background-position:right}
#trial #trial-runs::before{
 background:radial-gradient(ellipse 48rem 18rem at 11rem 0,#79baff33,transparent),linear-gradient(100deg,#15283ff5,#08111ef0 57%,#41597999);
 height:calc(var(--run-end) + 11rem);width:calc(var(--e) + 8rem);clip-path:none;border:0;
 mask-image:linear-gradient(95deg,#000 calc(100% - 16.5rem),transparent calc(100% - 6rem)),linear-gradient(#000 calc(100% - 5rem),transparent);mask-composite:intersect;box-shadow:inset 0 1px #d3ecff82}
body[data-trial=menu] #trial #trial-settings::after{display:none}
body[data-trial=menu] #trial #trial-modes{left:var(--menu-x)}
/* Keep the canopy clear. Local light falls off around Start, while
   the Controls glass fades diagonally over 10.5 rem (57 px at 640). */
#trial #trial-menu::before{content:"";position:absolute;inset:15rem 0 auto auto;width:72rem;height:49rem;pointer-events:none;
 background:radial-gradient(ellipse 25rem 13rem at 47% 51%,#79b8ef73,transparent),
 linear-gradient(156deg,#45628230,#08142266 24%,#071220c4 68%,#142c4366);
 mask-image:linear-gradient(101deg,transparent 10%,#000 29%),linear-gradient(transparent,#000 13%,#000 80%,transparent);mask-composite:intersect}
body[data-trial=menu] #trial #trial-keys-screen{background:linear-gradient(260deg,#08101b94,transparent 62%)}
body[data-trial=menu] #trial #trial-keys-screen::before{inset:1.55rem 0 auto auto;width:72rem;height:64.8rem;clip-path:none;backdrop-filter:none;
 background:linear-gradient(158deg,#5689b430,transparent 35%),linear-gradient(105deg,#12273bc4,#07111dec 55%,#172b41d1);
 mask-image:linear-gradient(99deg,transparent 7rem,#000 17.5rem),linear-gradient(transparent,#000 6%,#000 95%,transparent);mask-composite:intersect}
#trial-keys>*{box-shadow:none}
body[data-trial=menu] #trial-keys{background:linear-gradient(155deg,#456d9129,#0a1422a8 42%,#080f1c99 88%,#1d334c55);
 box-shadow:inset 0 1px #d3ecff82,inset 0 -1.2rem 1.5rem -.9rem #02081380}
/* Anchor both footer controls to the same glass as the bindings. */
#trial-keys-screen{--bindings-left:0rem}
body[data-trial=menu] #trial-keys-screen{--bindings-left:50%}
#trial-keys-screen :is(.headbar,#trial-keys){left:var(--bindings-left)}
#trial :is(#trial-keys-back,#trial-rules){bottom:max(3rem,calc(100% - 65.5rem));height:7.3rem}
#trial #trial-keys-back{left:var(--bindings-left);width:13.6rem;padding:0;justify-content:center}
#trial #trial-keys-back:not(:focus){background:#07101bd9;clip-path:polygon(0 0,100% 0,calc(100% - 1rem) 100%,0 100%)}
#trial #trial-rules{left:calc(var(--bindings-left) + 14rem);width:43rem;padding:.65rem .6rem 0 1.15rem;display:block;
 font:600 3.02rem/1.04 var(--display);letter-spacing:0;background:#08121fe8;color:#edf4ff;white-space:normal;text-wrap:balance;
 clip-path:polygon(1rem 0,100% 0,100% 100%,0 100%)}
#trial-rules::before{display:none}
#trial-rules .fees{white-space:nowrap;margin-right:1rem;padding-right:1rem;border-right:.17rem solid #aeb8c4;font-weight:800}
/* Carry the Pause lens edge into the existing submenu focus fill. */
#trial :is(#trial-settings,#trial-modes,#trial-confirm,#trial-runs,#trial-credits,#trial-keys-screen) :is(.sheet .item,.back,#trial-device):focus-within{
 clip-path:none;border-radius:1.8rem;box-shadow:inset 0 .13rem .09rem #fff9,inset 0 -.1rem .1rem #d3f1ff66}
/* Paused Settings and Controls share the same composition. Keep the
   car to the right of both panels and return on Back to Pause. */
body[data-trial=paused][data-camera=chase]:is([data-view=settings],[data-view=controls])>canvas{
 transform:translateX(min(22vw,26rem))}
body[data-trial=paused][data-camera=chase]{
 --pause-glass:linear-gradient(90deg,#101d30 min(22vw,26rem),transparent min(45vw,54rem))}
@media(prefers-reduced-motion:reduce){
 body[data-trial=paused][data-camera=chase][data-view=settings] #trial #trial-settings{background:var(--pause-glass)}
}
@media(prefers-reduced-motion:no-preference){
 body[data-trial=paused][data-camera=chase]>canvas{transition:transform .24s cubic-bezier(.32,.08,.28,1)}
 body[data-trial=paused][data-camera=chase] #trial::before{content:"";position:absolute;inset:0;
  background:var(--pause-glass);pointer-events:none;opacity:0;transition:opacity .12s ease-out .24s}
 body[data-trial=paused][data-camera=chase]:is([data-view=settings],[data-view=controls]) #trial::before{opacity:1;transition:none}
}
body[data-trial=paused] #trial #trial-keys-screen::before{width:69rem;clip-path:none;border:0;
 background:linear-gradient(100deg,#101d30 48%,#07111dea 78%,transparent);
 mask-image:linear-gradient(96deg,#000 58rem,transparent 68rem)}
body[data-trial=menu] #trial #trial-device{left:calc(50% + 30rem)}
#trial-prompts[data-set=menu] :is(.key,.cap){text-shadow:none}
/* Molded face buttons. Neutral four-dot diagrams for unknown USB pads. */
#trial .key[data-button],#trial #trial-keys .key[data-button]{
 width:3.35rem;height:3.35rem;border-radius:50%;box-sizing:border-box;
 background:radial-gradient(ellipse at 44% 0%,#596573 0,#2b333f 38%,#131925 75%);
 color:#fff;font:850 2.1rem/1 var(--face);text-shadow:0 .12rem .16rem #000;
 border:.12rem solid #9ca9ba;box-shadow:inset 0 .18rem .12rem #ffffff42,inset 0 -.26rem .2rem #020610a1,0 .21rem 0 #070b11,0 .3rem .45rem #0008}
#trial .key[data-button].position::before{content:"";height:.74rem;width:.74rem;border-radius:50%;background:currentColor;
 box-shadow:0 -1.74rem #ffffff55,.87rem -.87rem #ffffff55,-.87rem -.87rem #ffffff55;
 transform:translateY(.87rem)}
#trial .key.position[data-button=B]{rotate:-90deg}
#trial .key.position[data-button=X]{rotate:90deg}
#trial .key.position[data-button=Y]{rotate:180deg}
#trial #trial-menu .tower #trial-online .lab{font-size:3.3rem;text-shadow:0 .15rem .22rem #060b15a0}
#trial #trial-menu .tower #trial-online{background:linear-gradient(155deg,#334453ed,#0a121fe6);box-shadow:inset 0 .19rem #fff7,inset 0 -.3rem #0005}
#trial #trial-menu .tower #trial-online:focus{background:linear-gradient(163deg,var(--accent),#bd1714 24%,#961016)}
#trial #trial-menu .tower .item:not(.big):not(#trial-online) .lab{text-shadow:0 .14rem .35rem #0009}
#trial #trial-settings.setup{--pitch:7rem}
#trial #trial-settings.setup .acts{top:37rem}
#trial #trial-settings.setup #trial-pad-done{width:24rem}
#trial-pad-preview{position:absolute;top:28rem;left:4rem;display:flex;align-items:center;right:4rem;justify-content:space-between;
 border-top:.13rem solid #b7ccde6b;padding-top:2.4rem;font:700 2rem/1 var(--face);color:#e0e9f4}
#trial-pad-preview span{display:flex;align-items:center;gap:.8rem}
#trial-settings .row:is([data-id=pedals],[data-id=padLabels]) .body{flex:0 0 27rem;margin-left:auto}
#trial .list .row.link .ar{visibility:visible;opacity:.5}
#trial .list .row.link:focus-within .ar{opacity:1}
#trial-settings .row:is([data-id=pedals],[data-id=padLabels]) .opts{justify-content:space-between}
#trial-settings .row:is([data-id=pedals],[data-id=padLabels]) .ar{margin:0}
#trial #trial-settings.setup .row{padding-right:3rem}
#trial #trial-settings.setup .row .ar{visibility:visible}
#trial #trial-settings.setup .row:not(:focus-within) .ar{opacity:.45}
@media (prefers-reduced-motion:reduce){#trial *,#trial *::before,#trial *::after{animation:none!important;transition-property:opacity!important;transition-duration:.12s!important}
 #trial .item::after,#trial .id::after,#trial-verdict .medal i::after{display:none!important}
 #trial #trial-lights,#trial #trial-pen,#trial #trial-banner{transition:none!important}
 #trial-banner.off,#trial-pen.off{transform:none}}
`;

// Phone menus use normal flow, including in short landscape viewports.
// Only the active screen scrolls. Driving gestures pass through the HUD.
const touchCss=`
html[data-touch] #trial{--history-label:14px;-webkit-text-size-adjust:100%}
#trial-prompts,#trial-help,#trial-pausebtn,#trial-hold,#trial-pen.reverse,body[data-trial=paused] #trial-hud{display:none}
#trial .screen{
 position:absolute;inset:0;pointer-events:auto;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;
 display:flex;flex-direction:column;align-items:flex-start;gap:12px;
 padding:calc(14px + env(safe-area-inset-top)) calc(18px + env(safe-area-inset-right))
         calc(14px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
 background:linear-gradient(100deg,#070b11f7,#070b11dc min(410px,80%),#070b1140);
 font:italic 800 21px/1.05 var(--display);-webkit-tap-highlight-color:transparent;user-select:none}
.screen :where(div,nav,button,label,input,span,b,i,em,h1,h2,small,dl,dt,dd){all:unset;box-sizing:border-box}
.screen::before,.screen::after,.screen *::before,.screen *::after{content:none}
.screen>*{flex:none;width:min(100%,420px)}
.screen :is(.stripe,.wedge,.blk,.ico,.go,.kb,.gp,.gauge,.opt,.next-medal,#trial-basis){display:none}
.screen :is(.ahead,.behind,.purple,.muted){color:var(--mute)}
.screen .ahead{color:var(--ahead)}
.screen .behind{color:var(--behind)}
.screen .purple{color:var(--purple)}
.screen .medal{color:var(--m)}
.screen .medal i,.screen .mdi,.screen .mb{display:none}
.screen .headbar{font-size:34px}
.screen :is(.tower,.actions,.acts,.list){display:grid;gap:7px}
.screen :is(.tower,.actions){max-width:340px;grid-template-columns:repeat(2,minmax(0,1fr))}
.screen .item{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 10px;
 background:#141e2bee;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);touch-action:manipulation}
.screen .big{grid-column:1/-1;background:var(--accent);font-size:26px;min-height:54px}
.screen .item:active{background:white;color:var(--ink)}
.screen :is(.acts,.back){position:sticky;bottom:0;z-index:1}
/* Mobile lane: rows scroll under a solid footer band, never visibly under its buttons. */
.screen .acts{box-shadow:0 -8px 0 #070b11;background:#070b11}
.screen :is(.act,.back){background:#283646}
#trial-confirm .tower{grid-template-columns:1fr}
#trial :is(#trial-menu,#trial-results){background:linear-gradient(90deg,#040811cf,transparent 85%),linear-gradient(0deg,#030711ae,transparent 68%)}
#trial-brand{display:flex;align-items:center;gap:6px;font-size:16px;letter-spacing:.04em}
#trial-brand svg{width:20px;height:20px}
#trial-head,#trial-results .bar{text-shadow:0 2px 8px #0009}
#trial-head h1{display:block;font:italic 900 clamp(32px,9vw,46px)/1 var(--display);letter-spacing:-.02em}
#trial-event{display:block;font-size:17px;margin-top:6px}
#trial-menu .tower,#trial-results .actions{margin-top:auto}
#trial-facts{display:flex;flex-wrap:wrap;gap:12px;font-size:17px}
#trial-facts>div{display:flex;align-items:center;gap:5px}
#trial-facts b{font-size:21px}
#trial-facts svg{display:none}
#trial-settings .item:is(.row,.field){display:grid;grid-template-columns:36% 1fr;gap:0;padding:0 6px 0 15px;
 clip-path:none;font-size:clamp(17px,5vw,20px)}
#trial-settings :is(.opts,.value){display:grid;grid-template-columns:44px minmax(0,1fr) 44px;align-items:center;text-align:center}
#trial-settings .ar{display:grid;place-items:center;height:48px;color:var(--soft)}
#trial-settings .field .body{display:none}
#trial-target{width:100%;min-width:0;user-select:text;text-transform:none}
#trial-goal.bad{color:var(--behind)}
#trial-history{display:grid;grid-template-columns:1fr 1fr 48px 30px;align-items:center;font-size:17px}
#trial-history>span{display:flex;align-items:center;justify-content:center;min-height:48px}
#trial-history>span:is(:nth-child(8n+3),:nth-child(8n+4),:nth-child(8n+5),:nth-child(8n+6)){display:none}
#trial-history .item{width:100%;gap:4px;padding:0}
#trial-history .best{color:var(--ahead)}
#trial-history svg{width:16px;height:16px}
#trial-credit-list{font:500 15px/1.4 var(--face);text-transform:none;overflow-wrap:anywhere}
#trial-credit-list dt{display:block;margin:12px 0 3px;color:var(--mute);font-weight:700}
#trial-time{display:block;font-size:clamp(56px,16vw,80px);font-weight:900}
#trial-verdict{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:25px}
#trial-verdict .vs span::before{content:"PB · "}
#trial-verdict :is(.tag,.vs)>span{display:block;font-size:18px;margin-top:4px}
#trial-results:not(.expanded) :is(#trial-table,.facts),#trial-results.expanded .bar,
#trial-results.expanded .actions button:not(#trial-details){display:none}
#trial-table>div,.facts>div{display:flex;gap:8px;align-items:baseline}
#trial-table>div{padding:6px 0;font-size:24px}
#trial-table b{margin-right:auto}
#trial-results .facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px;font-size:18px}
#trial-results .facts>div{flex-wrap:wrap}
#trial-results .facts span{color:var(--mute)}
#trial-results .facts small{font-size:15px;text-transform:none}
#trial-details{grid-column:1/-1}
@media(orientation:portrait){
 #trial :is(#trial-menu,#trial-results){background:linear-gradient(#040811b5,transparent 38%,#04081122 52%,#040811cf)}
 .screen :is(.tower,.actions){max-width:420px}
 #trial-head h1 span{display:block;font-size:clamp(46px,14vw,64px);line-height:.92}
}
@media(max-height:420px){
 #trial .screen{gap:8px}
 #trial-brand{display:none}
 #trial-head h1{font-size:34px}
 #trial-event{margin-top:2px}
 .screen .item{min-height:44px}
 .screen .big{min-height:48px}
}
#trial .screen{scrollbar-width:none}
#trial .screen::-webkit-scrollbar{display:none}
#trial-pause .tower,#trial-menu .tower:has(#trial-runs-open[hidden]){grid-template-columns:repeat(3,minmax(0,1fr));font-size:clamp(17px,5vw,20px)}
@media(orientation:landscape){
 #trial #trial-menu{align-items:flex-end;background:linear-gradient(270deg,#040811d9,transparent 70%)}
 #trial-menu>:is(#trial-brand,#trial-head,.tower,#trial-facts){width:min(47vw,340px)}
 #trial-head h1{font-size:clamp(25px,5vw,43px)}
 #trial-menu .item{padding:0 3px;font-size:clamp(15px,2.5vw,20px)}
 #trial-menu .big{font-size:26px}
}
/* Preserve the clock artwork without tying legibility to the desktop rem. */
#trial-hud{inset:calc(env(safe-area-inset-top) + 6px) calc(env(safe-area-inset-right) + 6px) auto calc(env(safe-area-inset-left) + 6px)}
#trial-top,#trial-top>svg{width:120px;height:60px}
#trial-top{scale:1;margin-left:-60px}
#trial-clock{font-size:27px;top:4px}
#trial-gap{font:italic 800 16px/18px var(--display);top:42px;width:90px;margin-left:-45px;height:18px}
#trial-gap-ghost{display:none}
#trial-lights{width:136px;height:100px;margin-left:-68px;top:max(14vh,calc(env(safe-area-inset-top) + 46px))}
#trial-pen,#trial-banner{scale:1;left:0;right:auto;top:0;height:30px;font-size:18px;padding:0 9px}
#trial-pen :is(small,.ic),#trial-pen span::after{font-size:15px}
#trial-banner{top:63px}
#trial-banner :is(b,span,em){font-size:18px}
#trial-banner b{width:30px;padding:0 6px;margin-right:5px}
#trial-banner small,#trial-banner b::after,#trial-banner em::after{display:none}
@media(max-width:440px){
 #trial-top{left:0;margin:0}
 #trial-pen{top:63px}
 #trial-hud:has(#trial-pen:not(.off,.reverse)) #trial-banner{top:96px}
}
`;

// Owner's taste: the fewest words that still say what a control does.
// Read across each Keyboard row. Gamepad skips the five unbound
// commands, keeping the same reading order and recovery position.
// Feel lane: keys and buttons come from Tools/bindings.js, so every prompt
// follows a rebinding. k() is an action's keys, p() its button (face buttons
// drawn by position, so labelButtons can print the pad's own legend).
const k=(id,all=false)=>{const n=keysFor(bindings,id);return (all?n:n.slice(0,1)).join('  ')||'—';};
const p=(id,pad)=>{const i=padButton(id);return i>=0&&i<4?btn('ABXY'[i]):buttonName(i,pad);};
const arrowsKept=()=>['gas','left','brake','right'].every((id,i)=>bindings.keys[id][1]===['ArrowUp','ArrowLeft','ArrowDown','ArrowRight'][i]);
const driveKeys=()=>['gas','left','brake','right'].map(id=>k(id)).join(' ')+(arrowsKept()?'  or arrows':'');
const controlRows=(cost,pad,stick)=>[
  ['Drive',driveKeys(),stick?'Left stick ↔ ↑ ↓':`Left stick, ${p('gas',pad)}, ${p('brake',pad)}`,1],
  ['Parking brake',k('handbrake'),p('handbrake',pad),2],
  ['Paddles',`${k('down')}  ${k('up')}`,`${p('down',pad)}  ${p('up',pad)}`,3],
  ['Look','Move mouse','Right stick',4],
  [`Recover <em class="seconds">+${cost} s</em>`,k('recover'),`Hold ${p('recover',pad)} <time class="seconds">0.75 s</time>`,5],
  [`Tow & repair <em class="seconds">+${cost} s</em>`,'T',null,6],
  ['D / S · Driving','G',pad.View,7,'pair'],
  ['DSC','V','D-pad down',7,'second'],
  ['Camera',k('camera'),p('camera',pad),8,'pair'],
  ['Centre screen','I',null,8,'second'],
  ['Restart',k('restart'),p('restart',pad),9,'pair'],
  ['Pause','Esc',pad.Start,9,'second'],
  ['Photo · Results','P',pad.View,10,'pair'],
  ['Sound','M',null,10,'second'],
  ['Time of day','L',null,11,'pair'],
  ['Main beam','H',null,11,'second']
];
const controlRow=([label,key,pad,line,slot=''])=>{
  const binding=!pad?'—':/^[AXY]$/.test(pad)?btn(pad):pad;
  return `<span class="${slot}" style="--line:${line}">${label}</span><kbd style="--line:${line}"${pad?'':' class="shortcut" aria-label="Keyboard '+key+'"'}>${key}</kbd><kbd>${binding}</kbd>`;
};
const introKeys=cost=>[[`${k('left')} ${k('right')}`,'Steer'],[k('gas'),'Gas'],[k('brake'),'Brake'],[k('recover'),'Recover','+'+cost+' s'],['Esc','Pause']];
const introPad=(cost,pad,stick)=>[['L stick','Steer'],[stick?'↑':p('gas',pad),'Gas'],[stick?'↓':p('brake',pad),'Brake'],['Hold '+p('recover',pad),'Recover','+'+cost+' s'],[pad.Start,'Pause']];

// ---- Vector parts ------------------------------------------------------------------
// Everything is inline SVG on one 24-unit grid; shapes scale with the type.
const SLANT=Math.tan(10*Math.PI/180);
const f1=v=>+v.toFixed(2);
const rays=(n,r0,r1,w)=>Array.from({length:n},(_,i)=>`<rect x="${-w/2}" y="${-r1}" width="${w}" height="${r1-r0}" transform="rotate(${i*360/n})"/>`).join('');
const LINE='fill="none" stroke="currentColor"';
const ICONS={
  start:'<path d="M5.5 2.5 21.5 12l-16 9.500z"/>',
  ghost:`<path d="M3 21V12a9 9 0 0 1 18 0v9l-4.5-3-4.5 3-4.5-3z" ${LINE} stroke-width="2.5"/><circle cx="8.5" cy="11" r="1.85"/><circle cx="15.5" cy="11" r="1.85"/>`,
  runs:`<path d="M9.400 1.200h5.200V4H9.400z"/><circle cx="12" cy="14" r="7.300" ${LINE} stroke-width="2.700"/><path d="M10.900 14.400 15 9.200l1.700 1.300-4.100 5.300z"/>`,
  settings:`<g transform="translate(12 12)"><circle r="5.700" ${LINE} stroke-width="3.700"/>${rays(8,6.6,11.2,4)}</g>`,
  credits:'<path d="M12 1.200l3.100 6.900 7.500.8-5.600 5.100 1.600 7.400L12 17.600l-6.600 3.800L7 14 1.400 8.900l7.500-.8z"/>',
  quality:`<path d="M2.600 4.200h18.800v12H2.600z" ${LINE} stroke-width="2.500"/><path d="M7.500 19h9v2.400h-9z"/>`,
  volume:`<path d="M2.500 8.800h4.600L13 4v16l-5.900-4.800H2.500z"/><path d="M16 8.600a5 5 0 0 1 0 6.800M18.700 5.400a9.400 9.400 0 0 1 0 13.200" ${LINE} stroke-width="2.300"/>`,
  stability:`<path fill-rule="evenodd" d="M6.200 2.200h11.600L20.400 8v5.800H3.600V8zM7.700 4.400 6.400 7.800h11.200l-1.300-3.400z"/><path d="M4.600 13.800h3.800v2.700H4.600zM15.600 13.800h3.800v2.700h-3.800z"/><path d="M7 18c-2.200 1.600 2.200 2.600 0 4.600M17 18c-2.200 1.600 2.200 2.600 0 4.600" ${LINE} stroke-width="2"/>`,
  mode:'<path d="M1 4.500h3.800l4.600 7.500-4.600 7.500H1L5.600 12zM8 4.500h3.800l4.600 7.500-4.600 7.500H8l4.600-7.500zM15 4.500h3.800l4.600 7.500-4.600 7.500H15l4.600-7.500z"/>',
  camera:'<path d="M1.800 6.200h13.400v11.600H1.800z"/><path d="M16.600 10.400 22.400 6.600v10.800l-5.800-3.800z"/>',
  units:'<path d="M12 3.600A10.200 10.200 0 0 0 1.800 13.800V18h3.400v-4.200a6.800 6.800 0 0 1 13.600 0V18h3.400v-4.200A10.200 10.200 0 0 0 12 3.600z"/><path d="M10.400 15.400 16.800 8l1.500 1.200-4.900 8.500z"/>',
  light:`<g transform="translate(12 12)"><circle r="4.700"/>${rays(8,6.7,10.6,2.3)}</g>`,
  sun:`<g transform="translate(12 12)"><circle r="5"/>${rays(8,7,11,2.6)}</g>`,
  lowsun:`<path d="M4.600 16a7.400 7.400 0 0 1 14.800 0z"/><path d="M1 17.600h22v2.600H1z"/><g transform="translate(12 16)">${[-60,-30,0,30,60].map(a=>`<rect x="-1.300" y="-13" width="2.600" height="3.600" transform="rotate(${a})"/>`).join('')}</g>`,
  sunset:'<path d="M6 16.600a5.600 5.600 0 0 1 11.200 0z"/><path d="M1 17.600h22v2.400H1zM5.500 21.300h13v1.900h-13z"/><path d="M18.800 1.500l1.300 3.300 3.300 1.300-3.300 1.300-1.300 3.300-1.300-3.300-3.300-1.300 3.300-1.300z"/>',
  moon:'<path d="M14.500 2.200a10 10 0 1 0 7.400 15.600A8.600 8.600 0 0 1 14.500 2.200z"/><path d="M19 3.200l.9 2.200 2.200.9-2.200.9-.9 2.200-.9-2.200-2.200-.9 2.200-.9z"/>',
  resolution:`<path d="M2.5 4h19v16h-19zM7 11V8.5h3M17 13v2.5h-3" ${LINE} stroke-width="2.5"/>`,
  target:`<circle cx="12" cy="12" r="6.800" ${LINE} stroke-width="2.500"/><circle cx="12" cy="12" r="2.300"/><path d="M10.800 0h2.400v5.200h-2.400zM10.800 18.800h2.400V24h-2.400zM0 10.800h5.200v2.400H0zM18.800 10.800H24v2.400h-5.200z"/>`,
  bench:'<path d="M2.600 13h5v8.400h-5zM9.500 8h5v13.400h-5zM16.400 2.600h5v18.800h-5z"/>',
  keyboard:`<rect x="1.5" y="5" width="21" height="14" ${LINE} stroke-width="2"/><path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8" stroke="currentColor" stroke-width="2"/>`,
  controls:`<path d="M6 5H18L22.5 17 20 20 15.5 15H8.5L4 20 1.5 17Z M6 10H10M8 8V12" ${LINE} stroke-width="2.5"/><circle cx="15.5" cy="10" r="1.9"/>`,
  reset:'<path d="M9 1.600h6V4h5.200v2.500H3.800V4H9zM5.400 8.200h13.200L17.300 22.400H6.700z"/>',
  back:'<path d="M10.800 3v5.400H22v7.200H10.800V21L1.600 12z"/>',
  retry:`<path d="M12.500 4.600a7.700 7.700 0 1 0 7.200 10.200" ${LINE} stroke-width="3"/><path d="M11.600 0 18.600 4.600l-7 4.600z"/>`,
  photo:'<path fill-rule="evenodd" d="M7.800 3h8.400l1.600 2.700h4.400v15H1.800v-15h4.400zM12 8.600a4.300 4.300 0 1 0 .01 0z"/>',
  menu:'<path d="M2.600 2.600h8v8h-8zM13.400 2.600h8v8h-8zM2.600 13.400h8v8h-8zM13.400 13.400h8v8h-8z"/>',
  wall:'<path d="M1.500 3.500h9.600v4.900H1.500zM12.900 3.500h9.600v4.900h-9.600zM1.500 9.900h4.600v4.900H1.500zM7.900 9.900h8.200v4.900H7.900zM17.900 9.900h4.600v4.900h-4.600zM1.500 16.300h9.600v4.900H1.500zM12.900 16.300h9.600v4.900h-9.600z"/>',
  pause:'<path d="M4.500 3h5.500v18H4.500zM14 3h5.500v18H14z"/>',
  warn:'<path fill-rule="evenodd" d="M12 1.500 23 21.500H1zM10.700 8.500v7h2.600v-7zM10.700 17.200v2.500h2.600v-2.500z"/>',
  flag:'<path d="M3 1.500h2.400V22.500H3zM6.600 3h14.400l-3.400 5 3.400 5H6.600z"/>',
  rank:'<path d="M9 2h6v20H9zM1.500 9h6v13h-6zM16.500 13h6v9h-6z"/>',
  left:'<path d="M16.500 2.500 5.500 12l11 9.500z"/>',
  right:'<path d="M7.500 2.500 18.500 12l-11 9.500z"/>',
};
// Drawn choices for a setting's values: the time of day as a sun, a low sun,
// a half-set sun with a star, a crescent moon.
ICONS.assist=`<path d="M3 20c3-7 6-9 9-9s5-3 9-8" ${LINE} stroke-width="2.6" stroke-dasharray="3.2 2.6" stroke-linecap="round"/>`;
ICONS.access=`<circle cx="12" cy="12" r="10" ${LINE} stroke-width="2.2"/><circle cx="12" cy="6.6" r="1.9"/><path d="M6.4 9.4h11.2v2.2h-3.9v3l2.1 5.2-2.1.8-1.7-4.4-1.7 4.4-2.1-.8 2.1-5.2v-3H6.4z"/>`;
ICONS.phone='<path d="M6.500 1.500h11v21h-11z" fill="none" stroke="currentColor" stroke-width="2.400"/><path d="M10 18.500h4v2h-4z"/>';
ICONS.silent='<path d="M1 8h4l6-5v18l-6-5H1zM13 9l2-2 3 3 3-3 2 2-3 3 3 3-2 2-3-3-3 3-2-2 3-3z"/>';
const carGlyph='<path d="M4 10l2-5h12l2 5 2 2v6h-3v-2H5v2H2v-6zm3-3-1 3h12l-1-3zM5 12v2h14v-2z" fill-rule="evenodd"/>';
ICONS.steady=carGlyph;
ICONS.slip=carGlyph+'<path d="M7 18q-5 2 0 4m9-4q-5 2 0 4" stroke="currentColor" fill="none" stroke-width="2"/>';
ICONS.free=carGlyph+'<path d="M2 20 21 2" stroke="currentColor" stroke-width="2"/>';
// Weather lane: a clear sky, a cloud, a cloud with rain, a cloud with a bolt.
const CLOUD='<path d="M6.500 17.500a4.500 4.500 0 0 1-.6-8.960A6 6 0 0 1 17.400 7.200a4.400 4.400 0 0 1 .6 8.760l-.3.040z"/>';
ICONS.clear='<g transform="translate(12 12)"><circle r="4.200"/>'+rays(8,6,9.600,2.200)+'</g>';
ICONS.cloud=CLOUD;
// Sunrise: a half sun on the horizon with a rising arrow over it.
ICONS.sunrise='<path d="M5.200 17a6.800 6.800 0 0 1 13.600 0z"/><path d="M1 18.400h22v2.400H1z"/><path d="M12 1.200l4.400 4.600h-3v3.300h-2.800V5.800h-3z"/>';
ICONS.rain='<g transform="translate(0 -3)">'+CLOUD+'</g><path d="M7.200 17.200l1.900 1-1.600 4-1.900-1zM12.200 17.200l1.900 1-1.600 4-1.900-1zM17.200 17.200l1.900 1-1.600 4-1.900-1z"/>';
ICONS.storm='<g transform="translate(0 -3)">'+CLOUD+'</g><path d="M12.600 14.600h3.600l-2.200 3.400h2.800L10.600 24l1.600-4.600H9.600z"/>';
// Replay and share (Tools/theatre.js adds its own with addIcon).
ICONS.replay=`<path d="M11.500 4.600a7.700 7.700 0 1 1-7.200 10.200" ${LINE} stroke-width="3"/><path d="M12.400 0 5.400 4.600l7 4.600z"/><path d="M10 9.200 16.200 13 10 16.800z"/>`;
ICONS.share=`<path d="M12 1.200 18.200 7.400h-4.300v7.800h-3.800V7.400H5.800z"/><path d="M3.200 11v10.300h17.600V11" ${LINE} stroke-width="2.600"/>`;
export function addIcon(name,svg){ICONS[name]=svg;}
const CHOICES={stability:{1:'steady',0.5:'slip',0:'free'},light:{sunrise:'sunrise',day:'sun',golden:'lowsun',dusk:'sunset',night:'moon'},
  weather:{clear:'clear',overcast:'cloud',rain:'rain',storm:'storm'}};
const icon=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${UI_ICONS[n]??ICONS[n]??''}</svg>`;
const ico=n=>`<i class="ico">${icon(n)}</i>`;
// The Athens Racing mark (favicon.svg at the repo root): a bold italic A with the brand's red crossbar.
const A_PATH='<path d="M27.5 9H40.5L53 55H41.2L34.4 22.4L20.2 55H8Z"/><path d="M17 37.6L46.2 32.4L47.9 40.4L14 46.4Z"/>';
// A medal: a notched disc struck with the mark. The small one is flat in the
// medal's colour (--m); the big one on the results is machined, with the
// event engraved round its rim and the rays of the strike behind it.
const notch=(n,r0,r1)=>Array.from({length:n*2},(_,i)=>{const a=(i+.5)*Math.PI/n,r=i%2?r0:r1;return (50+r*Math.sin(a)).toFixed(1)+','+(50-r*Math.cos(a)).toFixed(1);}).join(' ');
const DISC=`<svg class="md" viewBox="0 0 100 100" aria-hidden="true"><polygon points="${notch(16,44,49)}" fill="var(--m,#aeb8c4)"/><circle cx="50" cy="50" r="35" fill="none" stroke="rgba(12,16,21,.42)" stroke-width="4"/><g transform="translate(26.5 25) scale(.76)" fill="rgba(12,16,21,.78)">${A_PATH}</g></svg>`;
const METAL={author:['#d8fff7','#7fe3d4','#2f9c8c','#0f4a42'],gold:['#fff3bd','#f2c94c','#a8821a','#5a4306'],silver:['#ffffff','#cfd6de','#8793a0','#3b444e'],bronze:['#f3c79f','#d0905a','#8a5527','#4f2d10']};
function struck(id){
  const [hi,mid,lo,deep]=METAL[id];
  const ticks=Array.from({length:48},(_,i)=>`<rect x="-.7" y="-38.2" width="1.4" height="${i%4?2.2:4}" transform="rotate(${i*7.5})"/>`).join('');
  const burst=Array.from({length:28},(_,i)=>{const l=i%2?16:30,a=(i*360/28+4)%180;return a>52&&a<128?'':`<rect x="-1.6" y="${-66-l/2.2}" width="3.2" height="${l/2.2}" opacity="${i%2?.45:.8}" transform="rotate(${i*360/28+4})"/>`;}).join('');
  return `<svg class="md" viewBox="0 0 100 100" aria-hidden="true"><defs>
<linearGradient id="trial-m1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".45" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
<linearGradient id="trial-m2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${lo}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${hi}"/></linearGradient>
<linearGradient id="trial-m3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".5" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
<clipPath id="trial-mc"><circle cx="50" cy="50" r="33"/></clipPath></defs>
<g class="rays" transform="translate(50 50)" fill="${mid}">${burst}</g>
<polygon points="${notch(20,45.2,49.4)}" fill="url(#trial-m1)"/><circle cx="50" cy="50" r="41.2" fill="url(#trial-m2)"/><circle cx="50" cy="50" r="38.6" fill="${deep}"/>
<g transform="translate(50 50)" fill="${mid}">${ticks}</g><circle cx="50" cy="50" r="33" fill="url(#trial-m3)"/>
<g clip-path="url(#trial-mc)"><path d="M10 78 62 10h14L24 78z" fill="#fff" opacity=".2"/><path d="M34 86 86 18h5L39 86z" fill="#fff" opacity=".14"/></g>
<g transform="translate(26.6 24.6) scale(.76)"><g fill="${hi}" transform="translate(-.9 -.9)">${A_PATH}</g><g fill="${deep}">${A_PATH}</g></g></svg>`;
}
// The pad's buttons and the keyboard's keys in the prompt bar. The letters are
// drawn by CSS from data-k, so they never join a control's text.
// The active axis is solid white. Cut the chevrons in ink, even at 360p.
// The d-pad as the key caps are drawn (Tools/interface.js): a dark cross with a thin light
// border, the arms of the axis in use marked in red.
const dpad=axis=>`<svg class="dpad" data-axis="${axis}" viewBox="0 0 28 28" aria-hidden="true">
 <g transform="rotate(${axis==='v'?90:0} 14 14)">
  <path d="M10 1.5h8a1 1 0 0 1 1 1V9h6.5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H19v6.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V19H2.5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H9V2.5a1 1 0 0 1 1-1z" fill="#141418" stroke="rgba(255,255,255,.35)" stroke-width="1"/>
  <path fill="var(--t-red,#ff3b2f)" d="M3.5 14l5-4v8zm21 0-5-4v8z"/>
 </g></svg>`;
const pb=(pad,keys,word)=>`<span class="pb"><span class="gp">${pad}</span><span class="kb">${keys}</span>${word}</span>`;
const btn=k=>`<i class="key" data-button="${k}" data-k="${k}"></i>`,cap=k=>`<i class="cap" data-k="${k}"></i>`;
const vertical=pb(dpad('v'),cap('↑ ↓'),'Navigate'),horizontal=pb(dpad('h'),cap('← →'),'Navigate');
const back=pb(btn('B'),cap('Esc'),'Back'),changeValue=pb(dpad('h'),cap('← →'),'Change');
const adjust=changeValue+vertical+pb('<span class="shoulders"></span>',cap('Q E'),'Group');
const PROMPTS={
  menu:pb(btn('A'),cap('Enter'),'Select')+horizontal,
  settings:adjust+back,
  controller:changeValue+vertical,
  navigate:vertical,
  history:pb(btn('A'),cap('Enter'),'Select')+horizontal+back,
  back,
  confirm:pb(btn('A'),cap('Enter'),'Select')+pb(btn('B'),cap('Esc'),'Back'),
  paused:pb(btn('A'),cap('Enter'),'Select')+vertical+back,
  finished:pb(btn('A'),cap('Enter'),'Select')+horizontal,
  actions:pb(btn('A'),cap('Enter'),'Select')+vertical+back,
  rooms:pb(btn('A'),cap('Enter'),'Select')+horizontal+back,
  volume:adjust+'<span class="kb"><span class="pb">'+cap('M')+'Mute</span></span>'+back,
  muted:adjust+'<span class="kb"><span class="pb">'+cap('M')+'Unmute</span></span>'+back,
  goal:pb(dpad('h'),cap('← →'),'Seconds')+pb(btn('A'),cap('Enter'),'Set')+back,
  race:pb(btn('A'),cap('Enter'),'Race ghost')+vertical+back,
  setup:pb(dpad('h'),cap('← →'),'Change')+vertical+back, // lane modes: a race setup row
  modeList:pb(btn('A'),cap('Enter'),'Setup')+vertical+back, // lane modes: a run in the list opens its setup
  modeStart:pb(btn('A'),cap('Enter'),'Start')+vertical+back, // lane modes: the setup's Start
};
// Clock and split markers share the same axis at every HUD size.
const trackStart=27,trackWidth=196;
const trackX=fraction=>(trackStart+trackWidth*fraction).toFixed(2);
function topSvg(fractions){
  const edges=[0,...fractions,1];
  const segments=edges.slice(1).map((end,i)=>
    `<rect class="seg" id="trial-seg${i+1}" x="${trackX(edges[i])}" width="${f1((end-edges[i])*trackWidth)}"/>`);
  return `<svg viewBox="0 0 250 80" aria-hidden="true"><g id="trial-line">
<rect class="track" x="${trackStart}" width="${trackWidth}"/><rect id="trial-fill" x="${trackStart}" width="${trackWidth}"/>
${segments.join('')}${fractions.map(f=>`<rect class="tick k" x="${+trackX(f)-2}" width="4"/>`).join('')}
${fractions.map(f=>`<path class="gate" d="M${trackX(f)} 53v14"/>`).join('')}
<path id="trial-position" d="M-3 54h6v12l-3 3-3-3z"/><path id="trial-ghostmark" d="M0 66l5 6h-10z" hidden/></g></svg>`;
}
function countSvg(){
  const lamps=Array.from({length:5},(_,i)=>`<circle cx="${98+i*36}" cy="221" r="12"/>`);
  return `<svg viewBox="0 0 340 250" aria-hidden="true"><text x="170" y="183" text-anchor="middle">3</text>
    <rect x="73" y="199" width="194" height="44" rx="12" fill="var(--t-hud)"/><g>${lamps.join('')}</g></svg>`;
}

// hooks.finish(rawTime, record, walls, date) receives each full run.
// hooks.delta(time, station) returns clock seconds against the selected
// run, or null when there is none. hooks.resume() runs when a pause ends
// (Tools/play.js re-applies the keys physically held). hooks.sound(name)
// plays an interface sound. hooks.game carries optional live handles: motor,
// drive, ghost, ambience, light(name), lightName(), isDay(), mode(value?), mute(value).
// Rows are data: a scale gets a gauge, a list its choices as plates.
const settingRow=r=>`<button class="item row" data-id="${r.id}"><span class="id">${CHOICES[r.id]?'':ico(r.id==='padLabels'||r.id==='pedals'?'controls':ICONS[r.id]?r.id:'settings')}<span class="n">${r.label}</span></span><span class="body"><span class="opts"></span></span></button>`;
export function trialMenu(course,onReset,hooks={}){
  const game=hooks.game??{};
  const recoverHits=game.drive?.world?.recoverHits??20;
  const recoveryCost=recoverHits*RULES.penalty;
  const limitRule=`Limit ${RULES.perMinute*RULES.penalty} s/min of <span style="white-space:nowrap">run time</span> before fees · ${RULES.floor*RULES.penalty} s minimum`;
  const params=new URLSearchParams(location.hash.slice(1));
  // hooks.practice may be a function so a start position chosen later still counts.
  const isPractice=()=>!!(typeof hooks.practice==='function'?hooks.practice():hooks.practice);
  const practice=isPractice();
  // Station previews (#m=) and inspection views keep the game camera on the
  // title screen. Results always get the slow move around the car.
  const inspection=params.has('heading');
  const orbitMenu=!practice&&!inspection,orbitEnd=!inspection;
  const store=safeStorage();
  const settings=loadSettings(store);
  // The startup link can override an expensive saved preset before the first frame.
  for(const id of ['quality','resolution','light','weather']){
    // Ultra was removed (16 December): old links mean High.
    const value=id==='quality'&&params.get(id)==='ultra'?'high':params.get(id);
    if(SETTINGS.find(row=>row.id===id).values.includes(value))settings[id]=value;
  }
  // Tools/change-guard.js undid a Graphics or Resolution change: keep this copy in step,
  // or the next save of any setting would write the failed choice back.
  addEventListener('settingsundo',e=>{Object.assign(settings,e.detail);if(visible()==='settings')renderSettings();});
  let padId=connectedPad()?.id??'',labels;
  const id=course?.id??'10307';
  const introKey='vouliagmeni.intro.v1',targetKey='vouliagmeni.target.v1',penaltyKey='vouliagmeni.penalty.v1';
  // The run's records (Tools/modes.js RUNS): the full course keeps its keys.
  let run=COURSE_RUN,tiers=byTime(TIERS),key,sectorKey,splitKey,wallKey,historyKey;
  const span=course.finish-course.start,first=course.start;
  // Sectors end at landmarks (Tools/modes.js). The run also stamps the two
  // thirds the leaderboard stores, unseen.
  const plan=timingPlan(course),spans=sectorSpans(course),SN=spans.length;
  const fractions=plan.gates.slice(0,-1).map(g=>(g-first)/span);
  game.gates=plan.gates.slice(0,-1);
  const calm=globalThis.matchMedia?.('(prefers-reduced-motion:reduce)');
  const read=(k,ok)=>{try{const v=JSON.parse(store?.getItem(k));return ok(v)?v:null;}catch{return null;}};
  const write=(k,v)=>{try{if(!store)return false;store.setItem(k,JSON.stringify(v));return true;}catch{return false;}};
  const times=n=>v=>Array.isArray(v)&&v.length===n&&v.every(t=>Number.isFinite(t)&&t>0);

  const session=game.session,ghosts=game.ghosts;
  const ghostRow={id:'ghost',label:'Ghost',get values(){return ghostChoices();}};
  let setup=false,asked=settings.padReady,rescueReady=false,keyCapture=null;
  const runAids=new Set();
  // M stores a mute flag, the inverse of the old hidden Sound row.
  const rows=SETTINGS.filter(r=>!r.hidden||r.id==='mute')
    .map(r=>r.id==='mute'?{...r,label:'Mute',format:v=>v?'On':'Off'}:r);
  rows.push(ghostRow);
  function ghostChoices(){
    return ghosts.row.options.filter(label=>
      (label!=='Best'||ghosts.best)&&(label!=='Last'||ghosts.recent[0]));
  }
  function ghostLabel(){
    // The recording uses the drive clock. Runs includes the wall penalty.
    if(ghosts.pinned)return formatTime(history.find(r=>r.date===ghosts.pinned.date)?.time??ghosts.pinned.time);
    return ghosts.row.options[['best','last','next','off'].indexOf(ghosts.kind)];
  }
  const timing=game.timing={predicted:null};
  game.practice=sector=>{if(game.rooms?.active)return game.rooms.open();game.useRun(sector?'stage-'+spans[sector-1].id:'full');retry(true);};

  const GO='<i class="key go" data-button="A" data-k="A"></i>';
  const word=(id,art,label,cls='',sub='')=>`<button class="item${cls}" id="trial-${id}">${art?ico(art):''}<span class="lab">${label}</span>${sub?`<small class="sub">${sub}</small>`:''}${GO}</button>`;
  const plate=(id,art,label,extra='',cls='')=>`<button class="item act${cls}" id="trial-${id}">${ico(art)}<span>${label}</span>${extra}</button>`;
  const head=(art,title)=>`<div class="headbar"><span class="blk">${icon(art)}</span>${title}</div>`;
  const root=document.createElement('section');
  root.id='trial';
  // Keep desktop specificity out of the phone layout. The shared HUD and
  // typefaces still come from the base layer on touch devices.
  const touch=document.documentElement.hasAttribute('data-touch');
  // Lane modes: the mode-select screen's design (Tools/mode-select.js).
  const modeUi=modeSelect({icon,ico,head,back,GO,word,formatTime,shortTime,medalDisc:m=>disc(m),touch});
  root.innerHTML=`<style>${touch?'@layer trialBase {'+css+boardCss+modeUi.css+'}'+touchCss+boardTouchCss+modeUi.touchCss:css+boardCss+modeUi.css}${interfaceCss}${tilesTitleCss}${tilesPauseCss}${settingsCss}${tilesScreensCss}${tilesHudCss}${tilesLanesCss}</style>
<div id="trial-hud">
 <div id="trial-top">${topSvg(fractions)}<svg class="watch" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${UI_ICONS.runs}</svg><div id="trial-clock"><span class="m">0:00</span><span class="f">.000</span></div><div id="trial-gap" aria-label="Live gap to ghost"></div><i id="trial-gap-ghost">${icon('ghost')}</i></div>
 <div id="trial-hold" role="status" aria-atomic="true"></div>
 <div id="trial-pen" class="off">${icon('wall')}<span></span></div>
 <div id="trial-banner" class="off"></div>
 <button id="trial-rescue" tabindex="-1" hidden></button>
 <button id="trial-pausebtn" tabindex="-1" aria-label="Pause"></button>
</div>
<div id="trial-lights" class="off">${countSvg()}</div>
<div id="trial-dim" hidden></div>
<div class="screen" id="trial-menu">
 <div id="trial-head"><h1></h1><div id="trial-event"></div></div>
 <nav class="tower sheet">
  ${word('start','start','Start',' big','Time trial')}${word('online','multiplayer','Multiplayer')}${word('modes-open','menu','Modes')}
  ${word('board-open','leaderboard','Leaderboard')}${word('runs-open','runs','Runs')}${word('open','settings','Settings')}${word('credits-open','credits','Credits')}
 </nav>
</div>
<div class="screen dark" id="trial-rooms">${head('multiplayer','<h2>Multiplayer</h2>')}</div>
<div class="screen" id="trial-modes">${modeUi.html}</div>
<div class="screen" id="trial-pause"><div class="t-panel pause-panel">
 ${head('pause','<h2>Paused</h2>')}
 <nav class="tower">
  ${word('resume','resume','Resume',' big')}${word('restart','restart','Restart')}${word('psettings','settings','Settings')}${word('online-pause','multiplayer','Multiplayer')}${word('skip-lesson','right','Skip lesson')}${word('pphoto','photo','Photo')}${word('quit','menu','Menu')}
 </nav>
 <div id="trial-pause-note" aria-hidden="true"></div></div></div>
<div class="screen" id="trial-results">
 <div class="bar"><div id="trial-time"></div><div id="trial-verdict"></div></div>
 <div id="trial-table"></div>
 <div class="facts"><div id="trial-walls-box"><span>Hits</span><b id="trial-walls"></b><em id="trial-walls-pen" class="behind"></em></div>
  <div id="trial-recovery-box" hidden><span>Recoveries</span><b id="trial-recoveries"></b><em id="trial-recovery-pen" class="behind"></em></div>
  <div id="trial-possible" hidden><span>Best sectors</span><b></b></div>
  <div><span>Top</span><b id="trial-top-speed"></b></div><div><span>Average</span><b id="trial-average"></b></div>
  <div id="trial-target-box" hidden><span>Target</span><b id="trial-target-diff"></b></div>
  <div id="trial-rank-box"><span>Rank</span><b id="trial-rank"></b></div></div>
 <ol class="board" id="trial-board" hidden></ol>
 <div id="trial-post" hidden><label class="item" id="trial-name-box"><input id="trial-name" aria-label="Name for the leaderboard" placeholder="Name" maxlength="16" autocomplete="nickname" autocapitalize="words" spellcheck="false" enterkeyhint="send"></label><button class="item" id="trial-send">${icon('send')}<span>Post</span></button></div>
 <div class="actions sheet"><button class="item big" id="trial-retry">${ico('restart')}<span>Retry</span></button><button class="item" id="trial-replay" hidden>${ico('replay')}<span>Replay</span></button><button class="item" id="trial-photo">${ico('photo')}<span>Photo</span></button><button class="item" id="trial-share" hidden>${ico('share')}<span>Share</span></button><button class="item" id="trial-menu-button">${ico('menu')}<span>Menu</span></button><button class="item" id="trial-details" aria-expanded="false">${ico('runs')}<span>Details</span></button></div>
</div>
<div class="screen dark grouped grid" id="trial-settings"><div class="glass">
 <div class="top">${head('settings','<h2>Settings</h2>')}<div class="acts sheet"><button class="item act" id="trial-back">${icon('back')}${back}</button></div></div>
 ${gridHtml(rows,touch)}
 <div id="trial-pad-preview" hidden></div>
 <div class="acts done sheet"><button class="item act" id="trial-pad-done" hidden>${pb(btn('A'),cap('Enter'),'Done')}</button></div>
</div></div>
<div class="screen" id="trial-confirm"><div class="t-panel pause-panel">
 ${head('warn','<h2 id="trial-ask"></h2>')}
 <nav class="tower">${word('cancel','back','Cancel',' big')}<button class="item" id="trial-erase"></button></nav></div>
</div>
<div class="screen dark" id="trial-keys-screen">
 ${head('controls','<h2>Controls</h2>')}
 <button class="item" id="trial-device" aria-describedby="trial-rules" aria-controls="trial-keys">${icon('left')}<span aria-live="polite"></span>${icon('right')}</button>
 <div id="trial-keys" class="sheet"></div>
 <p id="trial-rules" aria-description="The limit uses run time before hit and recovery fees."><span class="fees">Hit +${RULES.penalty} s</span><span class="limit">${limitRule}</span></p>
 <button class="item act back" id="trial-keys-back" aria-describedby="trial-rules">${back}</button>
</div>
<div class="screen dark" id="trial-runs">
 ${head('runs','<h2>Runs</h2>')}
 <div id="trial-history" class="sheet"></div>
 <div class="acts sheet foot"><button class="item act" id="trial-runs-back">${back}</button>${plate('reset','reset','Reset best time','<b class="num" id="trial-reset-best"></b>')}</div>
</div>
<div class="screen dark" id="trial-board-screen">
 ${head('leaderboard','<h2>Leaderboard</h2>')}
 <ol class="board sheet" id="trial-board-list"></ol>
 <button class="item act back" id="trial-board-back">${back}</button>
</div>
<div class="screen dark" id="trial-credits">
 ${head('credits','<h2>Credits</h2>')}
 <dl id="trial-credit-list" class="sheet">
  <dt>Map data</dt><dd>© OpenStreetMap contributors, under the Open Database Licence (ODbL) 1.0.<br><span class="link">openstreetmap.org/copyright</span></dd>
  <dt>Elevation</dt><dd>EU-DEM v1.1. Produced using Copernicus data and information funded by the European Union: EU-DEM layers.</dd>
  <dt>Type</dt><dd>Chakra Petch, © The Chakra Petch Project Authors. Inter, © The Inter Project Authors. Barlow Condensed, © The Barlow Project Authors. Cluster Semi Condensed (from Saira Semi Condensed), © The Saira Project Authors. SIL Open Font Licence 1.1.</dd>
  <dt>Engine</dt><dd>Three.js, © three.js authors, MIT licence. meshoptimizer, © Arseny Kapoulkine, MIT licence.</dd>
  <dt>Sound</dt><dd>Freesound (CC0 1.0) · editboy23, orlandorizo, peqdavid5, blaukreuz, audible-edge, OBXJohn, kyles, bsumusictech, FunWithSound, EwanPenman11, craigsmith, deerlord, colorsCrimsonTears, apinasaundi, emainta, Kinoton, LewisEmmott5, sengjinn.</dd>
  <dt>Car and coast</dt><dd>Modelled for this game. The car is an approximation of a BMW Z4 M40i; no manufacturer assets are used.</dd>
  <dt>Privacy</dt><dd>Anonymous performance data (device and frame rate) is collected. No names, no IP addresses.</dd>
 </dl>
 <button class="item act back" id="trial-credits-back">${back}</button>
</div>
<div id="trial-prompts" hidden></div>
<div id="trial-help" hidden></div>`;
  document.body.append(root);
  const get=id=>root.querySelector('#trial-'+id);
  // Desktop Settings: Back is the Esc / B prompt in the footer (Tools/interface.js); touch keeps the tile.
  if(!touch)for(const id of ['back','board-back','credits-back','keys-back','runs-back'])get(id).hidden=true;
  // A click on the footer's Back prompt does what Esc does.
  get('prompts').addEventListener('click',e=>{const pb=e.target.closest('.pb');if(pb&&/back$/i.test(pb.textContent.trim()))dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));});
  // The game's own speed readout and the map join the HUD layer.
  const map=touch?null:minimap(course,fractions,true);
  if(map)get('hud').append(map.element);
  get('controls').hidden=false; // touch: opens the touch setup (Tools/touch-setup.js)
  // Rooms race the forward course.
  if(course.reversed)for(const k of ['online','online-pause'])get(k).hidden=true;
  get('skip-lesson').hidden=true;
  const target=get('target');
  const screens={rooms:get('rooms'),modes:get('modes'),menu:get('menu'),paused:get('pause'),finished:get('results'),settings:get('settings'),confirm:get('confirm'),controls:get('keys-screen'),runs:get('runs'),credits:get('credits'),board:get('board-screen')};
  const defaults={modes:null,menu:'start',paused:'resume',finished:'retry',settings:null,confirm:'cancel',controls:'keys-back',runs:'runs-back',credits:'credits-back',board:'board-back'};
  // All panels stay visible. Focus and the one-line hint follow the actual row.
  const groupKey='vouliagmeni.settingsGroup';
  function firstRow(){
    const visible='.list>.item:not([hidden]):not([data-off])';
    let group;
    if(!setup&&!touch)try{group=store?.getItem(groupKey);}catch{}
    return [...screens.settings.querySelectorAll(visible)].find(row=>row.dataset.group===group)??screens.settings.querySelector(visible);
  }
  function showGroup(direction){
    const next=panelStep(screens.settings,current(),direction);
    if(next&&next!==current()){sound('tab');focusOn(next);}
  }
  screens.settings.addEventListener('focusin',e=>{
    const item=e.target.closest('.item');
    updateHint(item);
    if(!item?.dataset.group||setup)return;
    screens.settings.dataset.group=item.dataset.group;
    if(!touch)try{store?.setItem(groupKey,item.dataset.group);}catch{}
    if(touch)item.scrollIntoView({block:'nearest'});
  });
  screens.settings.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch')e.target.closest('button.item')?.focus({preventScroll:true});
  });
  layoutRows();
  // Screens other modules add, all through addScreen(name, spec) below
  // (Tools/replay-screen.js, Tools/garage.js): name -> spec.
  const added={},runListeners=new Set();
  function addScreen(name,{element,focus=null,menu:entry,...spec}){
    root.querySelector('#trial-prompts').before(element);element.hidden=true;
    screens[name]=element;defaults[name]=focus;added[name]=spec;
    if(entry){
      const button=document.createElement('div');button.innerHTML=word(entry.id,entry.art??(UI_ICONS[name]?name:null),entry.label);
      const el=button.firstElementChild,after=get(entry.after);
      if(entry.icon)el.querySelector('.ico').innerHTML=entry.icon;
      (after??screens.menu.querySelector('.tower').lastElementChild).after(el);
      el.addEventListener('click',()=>enter(name,el.id));
      labelButtons(el);
    }
    return {open:focusId=>enter(name,undefined,focusId),back:leave,focus:focusOn,
      refresh(){if(visible()===name){actions=[...element.querySelectorAll('.item:not([hidden])')];prompts(name);}}};
  }

  // ---- Stored runs -------------------------------------------------------------
  const ordered=v=>times(3)(v)&&v[0]<v[1]&&v[1]<v[2];
  let best,bestSectors,bestSplits,bestWalls,history;
  function loadRun(next){
    run=next;
    // The full course keeps its original keys; other runs (a stage, the day's
    // challenge) are keyed by their store. A run over the whole road has sectors.
    const main=run.id==='full',full=!run.stage,k=(kind,v=1)=>`vouliagmeni.${kind}.${run.store??run.id}.v${v}`;
    key=main?'vouliagmeni.lomvarda.v1.'+id:k('best');
    sectorKey=main?'vouliagmeni.sectors.v2.'+id:full?k('sectors'):null;
    splitKey=main?'vouliagmeni.splits.v1.'+id:full?k('splits'):null;
    wallKey=main?'vouliagmeni.walls.v1.'+id:k('walls');
    historyKey=main?'vouliagmeni.history.v1.'+id:k('history');
    tiers=run.drift?[]:byTime(full?TIERS:ghosts?.tiers??TIERS);
    best=read(key,full?ordered:times(1));
    bestSectors=sectorKey&&read(sectorKey,v=>Array.isArray(v)&&v.length===SN&&v.every(t=>t===null||Number.isFinite(t)&&t>0));
    // Cumulative sector stamps of the best run, for the splits against it.
    bestSplits=splitKey&&read(splitKey,v=>times(SN)(v)&&v.every((t,i)=>!i||t>v[i-1]));
    bestWalls=read(wallKey,v=>Array.isArray(v)&&v.every(Number.isFinite))??[];
    history=readHistory();
    shownHistory=null;
    // Only today's challenge keeps records: earlier days' go.
    if(run.store?.startsWith('daily-'))try{
      for(let i=store.length;i--;){const k=store.key(i);if(/^vouliagmeni\.\w+\.daily-/.test(k)&&!k.includes(run.store))store.removeItem(k);}
    }catch{}
  }
  // A hand-edited or older entry keeps only the fields that read back.
  const readHistory=()=>(read(historyKey,v=>Array.isArray(v))??[]).filter(r=>r&&Number.isFinite(r.time)&&Number.isFinite(r.date)).map(r=>({
    date:r.date,time:r.time,sectors:Array.isArray(r.sectors)&&r.sectors.length===3&&r.sectors.every(Number.isFinite)?r.sectors:null,
    splits:Array.isArray(r.splits)&&r.splits.length===SN&&r.splits.every(Number.isFinite)?r.splits:null,
    // Legacy hits include recovery charges. Only show measured impacts.
    impacts:Number.isSafeInteger(r.impacts)&&r.impacts>=0?r.impacts:undefined,
    hits:Number.isFinite(r.hits)?r.hits:0,contacts:Number.isFinite(r.contacts)?r.contacts:0,light:typeof r.light==='string'?r.light:'',
    weather:typeof r.weather==='string'?r.weather:'clear',condition:r.condition==='wet'?'wet':'dry',valid:r.valid!==false,assists:typeof r.assists==='string'?r.assists:''})).slice(-10);
  let shownHistory;
  // The reverse page (Tools/play.js #reverse) drives only the reverse course.
  const home=course.reversed?{...REVERSE_RUN,from:course.start,to:course.finish}:COURSE_RUN;
  if(course.reversed)ghosts?.use?.(home);
  loadRun(home);
  if(!touch)get('start').insertAdjacentHTML('beforeend',`<svg class="route" aria-hidden="true" preserveAspectRatio="xMaxYMid meet">
    <polyline fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"/><circle fill="currentColor"/></svg>`);
  renderHead();
  // Lane modes: drive the full course or a stage (Tools/modes.js runById).
  game.useRun=runId=>{
    const next=runById(runId);
    if(!next||game.rooms?.active)return false;
    // The chosen way to drive is a preference: kept in this browser across reloads.
    if(!course.reversed)write(RUN_KEY,next.id);
    session?.use?.(next);
    ghosts?.use?.(next);
    switchRun(next);
    renderHead();
    if(visible()==='menu')renderTitle();
    return true;
  };
  game.run=()=>run;
  const RUN_KEY='vouliagmeni.run.v1';
  // The day's challenge brings its light; leaving it restores the player's.
  function switchRun(next){
    const lit=run.light;
    loadRun(next);
    if(run.light)game.light?.(run.light);
    else if(lit)game.light?.(settings.light);
  }
  // A mode chosen across a reload (#run=, from the reverse page) is chosen again.
  {const want=params.get('run')??read(RUN_KEY,v=>typeof v==='string');
   if(params.has('run')){params.delete('run');globalThis.history.replaceState?.(null,'',location.pathname+location.search+(params.size?'#'+params.toString().replace(/=(?=&|$)/g,''):''));}
   if(want&&want!=='full'&&!course.reversed)queueMicrotask(()=>game.useRun(want));}
  // A stored target that does not parse is dropped (it would block nothing,
  // but it would show as an error the player never typed).
  let goal=null;
  {
    let saved=null;try{saved=store?.getItem(targetKey);}catch{}
    const t=parseTime(saved??'');
    if(t.ok&&t.seconds){goal=t.seconds;target.value=shortTime(goal);}
    else if(saved){try{store.removeItem(targetKey);}catch{}}
  }

  let state,prior,remaining=FULL,marks,lastS,lastTime,splitUntil,top=0,from=null,lit=0,tenth=-1,green=0,penUntil=0,penShown=0;
  let unfocused=0,overlay=null,stack=[],introDone=false,applied=false,lastMode=null,orbitClock=0,blend=null,applyTimer=0;
  let lastServed=0,blocked=0,hint='',padThrottle=false;
  let recoveryUnits=0,recoveries=0,towUnits=0,seenTows=0;
  let pens=[],seenContacts=0,seenHits=0,seenRecovered=0,lastWall=0,lastSpeed=0,resultsAge=0,openedAt=0,confirmAction=null,photoPending=false,mouseIdle=0;
  let penaltySeen=false,counting=null,pending=false,drift=null;
  try{introDone=!!store?.getItem(introKey);penaltySeen=!!store?.getItem(penaltyKey);}catch{}
  const help=get('help');
  // Even returning players get the guide on the first start of a page.
  // Auto-start can finish the countdown before the player looks at the tab.
  let firstStart=true,guide=false,movingFor=0;
  const card=rows=>rows.map(([k,v,extra])=>`<kbd>${k}</kbd><span>${v}${extra?` <em>${extra}</em>`:''}</span>`).join('');
  help.innerHTML=`<div class="kb">${card(introKeys(recoveryCost))}</div><div class="gp"></div>`;
  function labelButtons(scope){
    for(const el of scope.querySelectorAll('[data-button]')){
      const k=el.dataset.button;
      el.dataset.k=labels[k];
      const positions={A:'bottom',B:'right',X:'left',Y:'top'};
      const generic=labels.A==='↓';
      el.classList.toggle('position',generic);
      el.setAttribute('aria-label',generic?positions[k]+' face button':labels[k]);
    }
    const bumpers=scope.querySelector('.bumpers');
    if(bumpers)bumpers.textContent=`${labels.LB} −10s　${labels.RB} +10s`;
    for(const el of scope.querySelectorAll('.shoulders'))el.innerHTML=cap(labels.LB)+cap(labels.RB);
  }
  function updateLabels(id){
    padId=id;
    labels=padLabels(id,settings.padLabels);
    const stick=settings.pedals==='stick';
    get('keys').innerHTML=controlRows(recoveryCost,labels,stick).map(controlRow).join('');
    help.querySelector('.kb').innerHTML=card(introKeys(recoveryCost));
    help.querySelector('.gp').innerHTML=card(introPad(recoveryCost,labels,stick));
    if(rescueReady)rescueLabel();
    labelButtons(root);
    if(setup)previewPad();
  }
  updateLabels(padId);
  help.classList.add('intro');
  help.hidden=true;
  const sound=name=>hooks.sound?.(name);

  // ---- First-run lesson (feel lane, Tools/lesson.js) ---------------------------------
  // The first Start runs a short untimed lesson on the opening stretch, then the
  // real run. Finished or skipped, it never comes back by itself; Settings ›
  // Lesson replays it. Automated browsers skip it unless the link says #lesson.
  const lessonKey='vouliagmeni.lesson.v1';
  let lessonOn=false,lessonDue=!(globalThis.navigator?.webdriver&&!params.has('lesson'));
  try{if(store?.getItem(lessonKey))lessonDue=false;}catch{}
  const lesson=createLesson({root,touch,sound,recoveryCost,variant:params.get('lesson'),
    device:()=>touch?'touch':root.dataset.input==='pad'?'pad':'keys',
    labels:()=>labels,padId:()=>padId,stick:()=>settings.pedals==='stick',
    // The player's own keys and buttons for an action (Tools/bindings.js ids: gas, brake, left, right, recover...).
    keys:id=>keysFor(bindings,id),button:id=>padButton(id)});
  function lessonEnd(finished){
    if(!lessonOn)return;
    lessonOn=false;lesson.stop();
    root.removeAttribute('data-lesson');
    get('skip-lesson').hidden=true;get('online-pause').hidden=false;
    if(finished){lessonDue=false;try{store?.setItem(lessonKey,'1');}catch{}}
  }
  function lessonFrame(dt,p){
    const d=game.drive;
    const verdict=lesson.frame(dt,{state,s:p.s-first,speed:p.speed,offset:d?.offset??0,width:d?.courseWidth?.(p.s)??5,
      yaw:d?.relativeYaw??0,recoveries:d?.recovered??0,trouble:!rescue.hidden},game.controls??{});
    if(verdict==='done'||verdict==='skip'){lessonEnd(true);retry(false);}
  }

  // ---- Leaderboard (Tools/scoreboard.js) ---------------------------------------------
  const nameInput=get('name');
  const typingIn=el=>!!el&&(el===target||el===nameInput||el.matches?.('#trial-rooms input,#trial .screen input'));
  const listActions=v=>[...screens[v].querySelectorAll('.item:not([hidden]):not([data-off])')];
  const board=scoreboard({root,store,touch,icon,formatTime,sound,race:hooks.race&&(id=>hooks.race(id)),ghost:ms=>hooks.ghost?.(ms),
    // The name plate appears after the screen opened: re-read its items, and
    // put focus back on the default when the focused one went away.
    refresh(){
      const v=visible();if(!v)return;
      actions=listActions(v);
      const c=current();
      if(!c||!actions.includes(c))focusOn(get(defaults[v])??actions[0]);
    },
    menus(on){
      get('board-open').hidden=!on;
      const v=visible();
      if(v==='menu'){actions=listActions(v);for(const t of screens[v].querySelectorAll('[data-tower]'))layout(t);}
    }});
  get('board-open').hidden=true;
  // One line while the car is off the road, stuck or facing back down it for
  // two seconds; it goes once the car is back on the road. A tap on phones.
  const rescue=get('rescue'),roadFrame={};let troubleFor=0;
  function rescueLabel(){
    const hint=touch?'':`<span class="kb"><kbd>${k('recover')}</kbd></span><span class="gp">Hold <kbd>${p('recover',labels)}</kbd></span>`;
    rescue.innerHTML=`${hint}Recover<em>+${recoveryCost} s</em>`;
    labelButtons(rescue);
  }
  function showRescue(on){
    if(rescue.hidden!==on)return;
    rescue.hidden=!on;
    // The larger trouble prompt takes over from the regular touch shortcut.
    const shortcut=touch&&document.querySelector('#touch-drive [data-control=recover]');
    if(shortcut)shortcut.hidden=on;
  }
  rescueLabel();rescueReady=true;
  rescue.classList.toggle('tp',touch);
  rescue.addEventListener('click',()=>{
    if(state!=='running'||rescue.hidden)return;
    if(touch)document.querySelector('#touch-drive [data-control=recover]')?.click();
    else game.drive?.recover();
  });
  function rescueHint(d,dt){
    const w=d.world?.frame?d.world.frame(d.s,roadFrame).w:null;
    const off=Number.isFinite(w)&&Math.abs(d.offset)>w+.6;
    const back=Number.isFinite(d.relativeYaw)&&Math.cos(d.relativeYaw)<-.2;
    const stuck=(d.stuckTime??0)>.6||Math.abs(d.speed)<1&&!!(d.onEdge||d.inContact);
    troubleFor=off||back||stuck?troubleFor+dt:0;
    showRescue(troubleFor>2);
  }

  // ---- Screens and focus -------------------------------------------------
  const visible=()=>root.hidden?null:overlay??(['menu','paused','finished'].includes(state)?state:null);
  // Screens decide which actions exist when they open. A direction change
  // needs only their order, even while the entrance animation is running.
  let actions=[];
  function focusOn(el){
    if(!el)return;
    (el.matches('.field')?el.querySelector('input'):el).focus({preventScroll:true});

  }
  // Every slab of a tower ends on the same 10 degree line (x = E at the top
  // of the screen): unfocused slabs stop `inset` short of it, the focused one
  // punches `pop` past it. Positions are worked out from the tower's own
  // numbers (top, E, row height, focused height, gap, inset, pop, in rem),
  // not measured, so a slab in the middle of its grow lands in the right place.
  function layout(tower){
    const item=current();
    const [top,E,h,tall,gap,inset,pop]=tower.dataset.tower.split(',').map(Number);
    tower.style.top=top+'rem';
    let y=top;
    for(const el of tower.querySelectorAll('.item')){
      if(el.hidden)continue;
      const on=el===item;
      el.style.setProperty('--w',(E-SLANT*y+(on?pop:-inset)).toFixed(3)+'rem');
      y+=(on?tall:h)+gap;
    }
  }

  root.addEventListener('focusin',e=>{
    const view=visible();
    if(view==='menu')return;
    const tower=e.target.closest('[data-tower]');
    if(tower)layout(tower);
    prompts(view);
  });
  const current=()=>{const a=document.activeElement;return a?.closest?.('.item');};
  function moveFocus(direction){
    if(!overlay&&state==='finished'&&screens.finished.classList.contains('expanded'))return;
    const list=actions;if(!list.length)return;
    const i=list.indexOf(current());
    const next=list[i<0?0:(i+direction+list.length)%list.length];
    if(next!==list[i])sound('move');
    focusOn(next);
  }
  function render(){
    const view=visible();
    for(const [name,el] of Object.entries(screens)){
      el.toggleAttribute('hidden',name!==view);
    }
    const hud=state==='running'||state==='countdown'||state==='paused';
    get('hud').hidden=!hud||!!overlay;
    get('dim').hidden=state!=='paused'||!!overlay;
    if(document.body.dataset.trial!==state)document.body.dataset.trial=state;
    document.body.dataset.view=view??'drive';
    document.body.dataset.hud=hud&&!overlay?'on':'off';
    if(view==='menu')renderTitle();
    if(view==='settings')renderSettings();
    if(view==='runs')renderHistory();
    if(view==='modes'){resetSetup();modeUi.render(modeEntries(),run.id,screens.modes);}
    added[view]?.render?.();
    // The prompt bar names what the pad or the keys do on this screen.
    prompts(view);
    updateHelp();
  }
  function prompts(view){
    const bar=get('prompts'),item=current();
    let set=view==null?null:PROMPTS[view]?view:'back';
    if(view==='modes')set=item?.matches('#trial-setup .row')?'setup':item?.matches('#trial-setup-start')?'modeStart':item?.matches('[data-run]')?'modeList':'actions';
    if(view==='rooms')set='rooms';
    if(added[view]?.prompts)set=added[view].prompts(item)??set;
    if(view==='runs')set=item?.hasAttribute('data-date')?'race':'history';
    if(view==='settings'){
      if(setup)set='controller';
      if(item?.matches('.act,.link'))set='actions';
      if(item?.matches('.field'))set='goal';
      if(item?.dataset.id==='volume')set=settings.mute?'muted':'volume';
    }
    if(item?.matches('#trial-back,#trial-modes-back'))set='navigate';
    if(added[view]?.prompt){const html=added[view].prompt(item);bar.toggleAttribute('hidden',!html);if(bar.dataset.set!==html){bar.dataset.set=html;bar.innerHTML=html;labelButtons(bar);}return;}
    bar.toggleAttribute('hidden',!PROMPTS[set]);
    if(set&&bar.dataset.set!==set){bar.dataset.set=set;bar.innerHTML=PROMPTS[set];labelButtons(bar);}
  }
  function open(name,focusId){
    if(root.contains(document.activeElement))document.activeElement.blur();
    openedAt=performance.now();
    // A direction held on the pad as this screen opens waits for release.
    padBlock=heldDir!=null;
    render();
    const screen=screens[visible()];
    if(touch&&screen)screen.scrollTop=0;
    if(name==='settings'&&touch&&!focusId)screen.querySelector('.cols').scrollTop=0;
    actions=screen?[...screen.querySelectorAll('.item:not([hidden]):not([data-off])')]:[];
    if(name==='menu'&&document.body.dataset.ready)board.probe();
    const want=focusId?root.querySelector('#'+focusId):name==='modes'?screens.modes.querySelector(`[data-run="${run.id}"]`):defaults[name]?get(defaults[name]):name==='settings'?firstRow():null;
    focusOn(want&&actions.includes(want)?want:actions[0]);
  }
  function show(next,focusId){
    const was=state;
    timedFrame=false;clearHold();
    showRescue(false);troubleFor=0;
    if(next!=='finished')board.hide();
    if(setup)setupScreen(false);
    state=next;
    overlay=null;stack=[];
    if(next==='menu'||next==='countdown'){
      get('banner').classList.add('off');
      get('pen').classList.add('off');
      get('gap').textContent='';
    }
    // The title and results cameras orbit in chase mode. Restore the player's
    // camera for the run.
    if(game.mode&&applied){
      if((next==='menu'||next==='finished')&&(was==='running'||was==='paused'||was==='countdown'))lastMode=game.mode();
      if(next==='menu'&&orbitMenu||next==='finished'&&orbitEnd)game.mode(0);
      if(next==='countdown'&&was!=='paused'&&lastMode!=null)game.mode(lastMode);
    }
    if(next==='menu'||next==='finished'){orbitClock=0;blend=null;}
    if(next==='finished')resultsAge=0;
    open(next,focusId);
  }
  // Sub-screens stack over the menu, pause or results screen.
  function enter(name,from,focusId){
    stack.push({overlay,focus:from??current()?.id});
    overlay=name;
    sound('select');
    open(name,focusId);
  }
  function leave(){
    if(!overlay)return false;
    if(overlay==='confirm'&&offer)resolveOffer('kept');
    sound('back');
    // An unreadable target is put back as it was rather than kept.
    if(overlay==='settings'&&!setup&&game.raceSetup===undefined&&!commitTarget()){
      target.value=goal?shortTime(goal):'';
      get('goal').classList.remove('bad');
      target.removeAttribute('aria-invalid');
    }
    if(setup&&overlay==='settings')setupScreen(false);
    const {overlay:previous,focus}=stack.pop()??{};
    overlay=previous??null;
    open(overlay??visible(),focus);
    return true;
  }
  function ask(question,action,label,then,art='reset',lost='',fps=null){
    get('ask').textContent=question;
    if(fps!=null)get('ask').insertAdjacentHTML('afterbegin',`<span class="fps"><b>${fps}</b> FPS · </span>`);
    const value=fps!=null?offerDial:lost?`<span class="num"><b>${lost}</b></span>`:'';
    get('erase').innerHTML=`${ico(art)}<span class="lab">${label}</span>${value}${GO}`;
    labelButtons(get('erase'));
    confirmAction={action,then};
    enter('confirm');
  }

  // Use the game's confirmation menu. Pause solo driving before taking
  // input. Online races only get the offer when the driver pauses.
  const lowFrames=frameWindow(),followup=frameWindow(false);
  let offer=null,sample=null,previousTier,previousHeight,waiting=false,measured=false;
  function resolveOffer(choice){
    const {q}=offer;
    offer=null;
    get('cancel').querySelector('.lab').textContent='Cancel';
    sample.choice=choice;
    if(choice!=='kept'){
      settings.quality=sample.to;
      if(sample.target<sample.height)settings.resolution=String(sample.target);
      saveSettings(settings,store);
      q.setResolution(settings.resolution);
      q.set(settings.quality);
    }
    window.report?.('tuning',sample);
  }
  function performanceFrame(t,q,height){
    if(measured)return;
    const active=!document.hidden&&document.hasFocus();
    if(offer){
      if(overlay!=='confirm'){resolveOffer('kept');return;}
      if(active&&offer.last!=null)offer.left-=Math.min(1000,t-offer.last);
      offer.last=active?t:null;
      if(offer.left<=0){resolveOffer('timer');leave();return;}
      const second=Math.ceil(offer.left/1000);
      if(second!==offer.second){
        offer.second=second;
        const dial=get('erase').querySelector('.dial');
        dial.querySelector('b').textContent=second;
        dial.querySelector('.sweep').setAttribute('stroke-dashoffset',10-second);
      }
      return;
    }
    const driving=active&&state==='running'&&!overlay;
    if(sample){
      if(waiting){
        if(!active||state!=='paused'||overlay)return;
        if(q.tier!==sample.from||height!==sample.height){waiting=false;measured=true;return;}
      }else{
        if(q.tier!==(sample.choice==='kept'?sample.from:sample.to)){measured=true;return;}
        const after=followup(t,driving&&height===previousHeight);
        previousHeight=height;
        if(after!=null){
          measured=true;
          window.report?.('tuning',{...sample,after,actual:height});
        }
        return;
      }
    }else{
      const before=lowFrames(t,driving&&previousTier===q.tier&&previousHeight===height);
      previousHeight=height;
      previousTier=q.tier;
      if(before==null)return;
      const next=lowerGraphics(q.tier,height);
      if(!next)return;
      sample={before,from:q.tier,height,to:next.tier,target:next.height,choice:'offered'};
      if(game.rooms?.active){waiting=true;return;}
      pause();
    }
    waiting=false;
    offer={q,left:10000,last:t};
    window.report?.('tuning',sample);
    const name=formatSetting(SETTINGS.find(r=>r.id==='quality'),sample.to);
    const label=sample.target<sample.height?name+' · <b>'+sample.target+'</b>p':name;
    get('cancel').querySelector('.lab').textContent='Keep settings';
    ask('Lower graphics?',()=>resolveOffer('applied'),label,'paused','set-quality','',sample.before);
  }

  // ---- Title -------------------------------------------------------------------
  // The next medal not yet reached, or the best one when all are.
  const medalFor=t=>Number.isFinite(t)?tiers.find(m=>ms(t)<=ms(m.time))??null:null;
  const nextTier=t=>{const won=medalFor(t);const i=won?tiers.indexOf(won):tiers.length;return i>0?tiers[i-1]:null;};
  const bigMedal=m=>`<span class="medal ${m.id}"><i>${struck(m.id).replace(/\n/g,'')}</i>${m.name}</span>`;
  const disc=m=>`<i class="mdi ${m.id}">${DISC}</i>`;
  const LIGHT_NAMES={day:'Day',golden:'Golden hour',dusk:'Dusk',night:'Night'};
  // What the mode screen lists (Tools/mode-select.js contract): the full
  // course, its stages, the day's challenge, the reverse course and drift.
  function modeEntries(){
    // Reverse and Drift stay off the list until they have been verified in a
    // browser: #extra-modes shows them (the reverse page itself is #reverse).
    const extra=params.has('extra-modes')||course.reversed;
    const list=[...RUNS.filter(r=>!r.drift),dailyRun(),...(extra?[{...REVERSE_RUN,from:0,to:10307},...RUNS.filter(r=>r.drift)]:[])];
    return list.map(r=>{
      const full=!r.stage,mine=r.id===run.id&&r.store===run.store;
      const saved=mine?best:read(r.id==='full'?'vouliagmeni.lomvarda.v1.'+(course.forwardCourse?.id??id):`vouliagmeni.best.${r.store??r.id}.v1`,full?ordered:times(1));
      const t=saved?.at(-1)??null,list=r.drift?[]:mine?tiers:byTime(ghosts?.tiersFor?.(r)??TIERS);
      const won=Number.isFinite(t)?list.find(m=>ms(t)<=ms(m.time))??null:null;
      const i=won?list.indexOf(won):list.length;
      const today=r.id==='daily'?[r.stage?STAGES[r.stage-1].name:'Full course',LIGHT_NAMES[r.light]]:[];
      const streak=r.id==='daily'?currentStreak(store,r.day):0;
      if(streak>1)today.push(streak+' days');
      if(r.drift)today.push(STAGES[r.stage-1].name);
      return {id:r.id,kind:r.drift?'drift':r.reversed?'reverse':r.id==='daily'?'daily':full?'full':'stage',name:r.name,stage:r.drift?null:r.stage??null,km:+((r.to-r.from)/1000).toFixed(1),
        best:r.drift?null:t,points:r.drift?t:null,medal:won&&{id:won.id,name:won.name},next:i>0?list[i-1]:null,note:today.join(' · '),streak,soon:false};
    });
  }
  function renderHead(){
    const stage=run.stage,km=`<b>${((run.to-run.from)/1000).toFixed(1)}</b> km`;
    get('head').querySelector('h1').innerHTML=run.id==='daily'?'<span>Daily</span>':stage?`<span>${run.name}</span>`:'<span>Vouliagmeni</span> <span>Coast</span>';
    const info=run.id==='daily'?[stage?STAGES[stage-1].name:'Full course',LIGHT_NAMES[run.light],km]
      :[run.reversed?'Reverse':stage?`Stage <b>${stage}</b>`:null,km,'BMW Z4 M40i'];
    get('event').innerHTML=info.filter(Boolean).join(' · ');
    if(!touch)drawTitleRoute();
  }
  // Same north-up projection as the HUD map. Sample only when the event
  // changes. The dot marks the grid, including on a reversed route.
  function drawTitleRoute(){
    const svg=get('start').querySelector('.route'),step=course.step??2;
    const points=Array.from({length:161},(_,i)=>{
      const [south,west]=course.points[Math.round((run.from+(run.to-run.from)*i/160)/step)];
      return [-west,south];
    });
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);
    const w=Math.max(...xs)-x,h=Math.max(...ys)-y,pad=Math.max(w/2,h)*.09;
    svg.setAttribute('viewBox',[x-pad,y-pad,w+2*pad,h+2*pad].join(' '));
    svg.firstElementChild.setAttribute('points',points.join(' '));
    const start=svg.lastElementChild;
    start.setAttribute('cx',xs[0]);start.setAttribute('cy',ys[0]);start.setAttribute('r',pad*.72);
  }
  function renderTitle(){
    // Start is always present, including offline and on touch. Stages have a
    // single stamp, the full course has three, and drift stores points.
    const record=best&&(run.drift?formatPoints(best[0]):formatTime(best.at(-1)));
    get('start').querySelector('.sub').innerHTML=practice?'Practice · Not counted'
      :record?`Best <b id="trial-best">${record}</b>`:run.drift?'Points':'Time trial';
    // Runs lists the full course: its sectors and its saved ghosts.
    get('runs-open').hidden=run!==COURSE_RUN||!history.length&&!best;
  }
  function renderHistory(){
    get('reset').hidden=!best;
    get('reset-best').textContent=formatTime(best?.at(-1));
    // Finishing a run replaces history and updates the available recordings.
    if(shownHistory===history)return;
    shownHistory=history;
    const day=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short'}),clock=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    const lights={sunrise:'Sunrise',golden:'Golden',dusk:'Dusk',day:'Day',night:'Night'};
    const head=['','Time',...spans.map((_,i)=>'S'+(i+1)),'Hits',''].map((h,i)=>`<span class="head${i===0||i===SN+3?' left':''}">${h}</span>`).join('');
    // The best counted run is marked in the accent, each counted run carries
    // its medal's bar, and the light is named only where it changes.
    // Equal times leave the first counted winner highlighted.
    const top=history.reduce((best,r)=>r.valid!==false&&(!best||r.time<best.time)?r:best,null);
    let lastLight=null;
    const columnBest=spans.map((_,i)=>Math.min(...history.filter(r=>r.valid!==false&&r.splits).map(r=>ms(r.splits[i]))));
    const rows=[...history].reverse().map(r=>{
      const d=new Date(r.date),won=r.valid!==false?medalFor(r.time):null;
      const cls=r.valid===false?' class="void"':r===top?' class="best"':'';
      const s=r.splits?r.splits.map((t,i)=>`<span${r.valid!==false&&ms(t)===columnBest[i]?' class="purple"':''}>${formatTime(t).slice(0,-2)}</span>`).join(''):'<span>—</span>'.repeat(SN);
      const light=r.light!==lastLight&&Object.hasOwn(lights,r.light)
        ?`<i role="img" aria-label="${lights[r.light]}">${icon(CHOICES.light[r.light])}</i>`:'';
      lastLight=r.light;
      const time=formatTime(r.time);
      const cell=ghosts.recent.some(run=>run.date===r.date)
        ?`<button class="item" data-date="${r.date}" aria-label="Race ghost ${time}">${icon('ghost')}${time}</button>`
        :time;
      return `<span class="left muted">${day.format(d)} ${clock.format(d)}</span><span${cls}>${won?`<i class="mb ${won.id}">${DISC}</i>`:r.valid===false?'<svg class="invalid-mark" role="img" aria-label="Not counted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="9.5"/><path d="M5 19 19 5"/></svg>':''}${cell}</span>${s}<span>${r.impacts??'—'}</span><span class="left muted">${light}${r.assists?`<i class="aid" role="img" aria-label="Assisted">${icon('assist')}</i>`:''}</span>`;
    });
    get('runs').style.setProperty('--records',rows.length);
    get('history').innerHTML=rows.length?head+rows.join(''):'<span>No recent runs</span>';
  }

  // ---- Run control ---------------------------------------------------------
  // "6:30", "6:30.5", "390.5" (seconds), "630" (6:30) or "6" (6:00). Empty is no target.
  function parseTime(text){
    const value=String(text).trim();
    if(!value)return {ok:true,seconds:null};
    let m,seconds=NaN;
    if((m=/^(\d{1,2}):([0-5]\d(?:\.\d{1,3})?)$/.exec(value)))seconds=+m[1]*60+ +m[2];
    else if((m=/^(\d{1,2})([0-5]\d)$/.exec(value)))seconds=+m[1]*60+ +m[2];
    else if(/^\d{1,2}$/.test(value))seconds=+value*60;
    else if(/^\d{1,4}(\.\d{1,3})?$/.test(value))seconds=+value;
    const ok=seconds>=30&&seconds<6000;
    return {ok,seconds:ok?seconds:null};
  }
  function updateHint(item){
    const hint=get('desc'),head=item?.closest('.panel')?.querySelector('.group-head');
    if(head&&head!==hint.parentElement)head.append(hint);
    hint.textContent=item?.matches('.field.bad')?'Use 0:30 to 99:59. Seconds must be under 60.':item?.dataset.about??'';
  }
  function commitTarget(){
    const t=parseTime(target.value);
    get('goal').classList.toggle('bad',!t.ok);
    target.setAttribute('aria-invalid',String(!t.ok));
    if(target===document.activeElement)updateHint(get('goal'));
    if(!t.ok)return false;
    goal=t.seconds;
    target.value=goal?shortTime(goal):'';
    try{goal?store?.setItem(targetKey,target.value):store?.removeItem(targetKey);}catch{}
    return true;
  }
  function start(){
    sound('select');
    // The lesson drives the opening stretch of the full course (Tools/modes.js runs).
    if(lessonDue&&!practice&&run.id==='full'&&!session?.sector&&!game.rooms?.active)lessonOn=true;
    retry(false);
  }
  // Weather lane: a run is wet if it was ever wet from the count to the finish (switching to Clear late keeps it wet).
  let runWet=false;
  function retry(quick=true,online=false){
    if(game.rooms?.active&&!online)return game.rooms.open();
    runWet=game.condition?.()==='wet';
    if(online&&run!==home){session?.use?.(home);ghosts?.use?.(home);switchRun(home);renderHead();}
    game.motor?.start?.();
    onReset('run');
    timing.predicted=null;
    game.ghosts?.sync(best?.at(-1),bestWalls);
    if(lessonOn&&game.ghosts)game.ghosts.disabled=true;
    runAids.clear();
    if(lessonOn){root.dataset.lesson='';get('skip-lesson').hidden=false;get('online-pause').hidden=true;lesson.start();}
    remaining=quick||lessonOn?QUICK:FULL;
    marks=[];pens=[];recoveryUnits=recoveries=towUnits=seenTows=0;
    lastS=lastTime=lastServed=splitUntil=top=green=penUntil=0;
    seenContacts=seenHits=seenRecovered=lastWall=lastSpeed=blocked=0;hint='';
    tenth=-1;from=null;
    drift=run.drift?new DriftScore():null;shownDrift='';lostFor=0;
    // The numeral, its sound and the gantry's lamps wait for the first tick of the clock:
    // play.js holds the count at its start gate until the start can be drawn smoothly.
    lit=0;pending=true;
    get('lights').classList.add('off');
    setClock(0);
    if(drift){clockMain.data='0';clockFrac.data='';get('gap').textContent='';}
    get('fill').style.transform='scaleX(0)';
    for(let n=1;n<=SN;n++)get('seg'+n).setAttribute('class','seg');
    get('top').classList.toggle('solo',practice);
    get('top').classList.toggle('stage',!!session?.sector);
    guide=firstStart||!introDone;firstStart=false;movingFor=0;
    show('countdown');
  }
  function menu(){
    lessonEnd(false);
    timing.predicted=null;
    ghosts.pinned=null;
    onReset('menu');
    get('lights').classList.add('off');
    show('menu');
  }
  function pause(){
    if(state==='paused'){
      if(overlay)return;
      state=prior;open(prior);
      sound('resume');
      hooks.resume?.();
    }else if(state==='running'||state==='countdown'){
      prior=state;
      sound('pause');
      show('paused');
    }
  }
  // Lose the window, lose nothing: pause a run in progress.
  function autoPause(){if((state==='running'||state==='countdown')&&!overlay)pause();}
  addEventListener('blur',autoPause);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)autoPause();});
  // Public retry: the R key and the pad's X button, from anywhere but a sub-screen.
  function externalRetry(){
    if(overlay||typingIn(document.activeElement))return;
    if(state==='menu')start();else retry(true);
  }

  // ---- Sound -----------------------------------------------------------------
  // The interface sounds come through hooks.sound; without them, a plain beep.
  function countSound(){if(hooks.sound)sound('count');else beep(587,.16);}
  function goSound(){if(hooks.sound)sound('go');else beep(1175,.42);}
  function beep(frequency,length){
    const motor=game.motor,c=motor?.ctx;
    if(!c||c.state==='closed')return;
    const o=c.createOscillator(),g=c.createGain(),t=c.currentTime+.01;
    o.type='triangle';
    o.frequency.value=frequency;
    g.gain.setValueAtTime(0,t);
    g.gain.linearRampToValueAtTime(.32,t+.006);
    g.gain.setTargetAtTime(0,t+length,.025);
    o.connect(g).connect(motor.master??c.destination);
    o.start(t);o.stop(t+length+.25);
  }

  // ---- Settings ----------------------------------------------------------------
  // Each row's control comes from Tools/settings-groups.js controlHtml.
  const readings=new Map();
  function renderSettings(changed){
    arrangeGrid(screens.settings,game.raceSetup===undefined);
    const quality=readQuality();
    for(const row of rows){
      if(changed&&row.id!==changed&&!(changed==='mute'&&row.id==='volume'))continue;
      const el=screens.settings.querySelector(`[data-id=${row.id}]`);
      if(!el)continue;
      const value=row===ghostRow?ghostLabel():settings[row.id];
      let text=formatSetting(row,value),sub=null;
      // Keep the Auto chip short and name the detected tier in the panel hint.
      if(row.id==='quality'&&value==='auto'){text='Auto';if(quality)sub='('+formatSetting(row,quality)+')';}
      if(row.id==='resolution'&&value==='auto'){
        if(quality==='potato')sub='(540p)';
        else if(globalThis.quality?.auto720)sub='(720p)';
      }
      if(row.id==='quality')el.hidden=!rowShown(el);
      const reading=row.id==='volume'&&settings.mute?'Muted':text;
      const previous=readings.get(row);
      if(previous?.reading===reading&&previous.value===value&&previous.sub===sub)continue;
      readings.set(row,{value,reading,sub});
      if(row.id==='volume')el.classList.toggle('silent',settings.mute);
      el.setAttribute('aria-label',row.label+', '+reading);
      el.dataset.about=row.id==='quality'&&sub?'Auto chose '+formatSetting(row,quality)+'.':settingHint(row,value);
      if(el===document.activeElement)updateHint(el);
      el.querySelector('.opts').innerHTML=controlHtml(row,value,reading,{sub,dynamic:row===ghostRow,name:v=>formatSetting(row,v)});
    }
  }
  function change(id,direction){
    if(id==='goal'){stepGoal(direction);return;} // lane modes: the race setup's Target row
    if(id==='ghost'){
      const choices=ghostChoices(),i=choices.indexOf(ghostLabel());
      // A pinned recording is outside the list and lasts only for this race.
      ghosts.choose(choices[i<0?(direction>0?0:choices.length-1):(i+direction+choices.length)%choices.length]);
    }else{
      if(!stepSetting(settings,id,direction))return;
      const controller=id==='padLabels'||id==='pedals';
      if(controller&&!setup)asked=settings.padReady=true;
      saveSettings(settings,store);
      if(controller)updateLabels(padId);
      else applySettings(settings,game,id);
      if(id==='hands')updateLabels(padId);
    }
    sound('toggle');
    renderSettings(id==='quality'?undefined:id);
    if(id==='mute')prompts('settings');
    renderSetup(id);
  }
  function eraseBest(){
    best=bestSectors=bestSplits=null;bestWalls=[];
    for(const k of [key,sectorKey,splitKey,wallKey,key+'.wet'])try{store?.removeItem(k);}catch{}
    game.ghosts?.sync(null,[]);
    const ghost=game.ghost;
    if(ghost){ghost.best=null;try{ghost.storage?.removeItem(ghost.key);}catch{}}
  }
  screens.settings.addEventListener('click',e=>{
    const arrow=e.target.closest('[data-adjust]');
    if(arrow){if(touch)e.preventDefault();nudgeTarget(Number(arrow.dataset.adjust));return;}
    const row=e.target.closest('.row');
    if(!row)return;
    if(touch&&row.dataset.id==='volume'&&settings.mute){
      settings.mute=false;
      saveSettings(settings,store);
      applySettings(settings,game,'mute');
      renderSettings('mute');
      return;
    }
    const step=e.target.closest('[data-step]')?.dataset.step;
    change(row.dataset.id,step==null?(e.target.closest('.prev')?-1:1):Number(step));
  });
  // ---- Buttons -----------------------------------------------------------------
  const on=(id,fn)=>get(id).addEventListener('click',fn);
  function setupScreen(active){
    setup=active;
    const screen=screens.settings;
    screen.classList.toggle('setup',active);
    screen.querySelector('h2').textContent=active?'Controller':'Settings';
    screen.querySelector('.blk').innerHTML=icon(active?'controls':'settings');
    layoutRows();
    get('back').hidden=active||!touch;
    get('pad-preview').hidden=get('pad-done').hidden=!active;
    if(active)previewPad();
  }
  function rowShown(el){
    if(setup)return ['pedals','padLabels'].includes(el.dataset.id);
    return el.dataset.id!=='quality'||globalThis.quality!=null;
  }
  function layoutRows(){
    for(const el of screens.settings.querySelectorAll('.row'))el.hidden=!rowShown(el);
    get('goal').hidden=get('controls').hidden=setup;
    get('lesson').hidden=setup||!!game.rooms?.active||!!course.reversed;
  }
  function previewPad(){
    const preview=get('pad-preview');
    const stick=settings.pedals==='stick';
    preview.innerHTML=`<span>${stick?'↑':p('gas',labels)} Gas</span><span>${stick?'↓':p('brake',labels)} Brake</span><span>${btn('A')} Select</span><span>${btn('B')} Back</span>`;
    labelButtons(preview);
  }
  on('pad-done',()=>{
    settings.padReady=true;
    saveSettings(settings,store);
    leave();
  });
  on('start',start);
  on('modes-open',()=>enter('modes','trial-modes-open'));
  // ---- Lane modes: race setup (Tools/race-setup.js) ---------------------------------
  // Choosing a way to drive opens its setup beside the list: the Race rows of
  // Settings (the same ids and storage, the same controls), then Start. Esc / B
  // (or the Back tile on touch) goes back to the list.
  const SETUP_LABELS={light:'Time of day',weather:'Weather',ghost:'Ghost',goal:'Target'};
  const setupPanel=()=>screens.modes.querySelector('#trial-setup');
  // The day's challenge brings its own light; the target counts on the full course only.
  const setupIds=r=>Object.keys(SETUP_LABELS).filter(id=>!(id==='light'&&r.light)&&!(id==='goal'&&r.id!=='full'));
  function setupControl(id){
    if(id==='goal')return controlHtml({id,values:[]},null,goal?shortTime(goal):'None',{dynamic:true});
    const row=rows.find(r=>r.id===id),value=row===ghostRow?ghostLabel():settings[id];
    return optIcons(id,controlHtml(row,value,formatSetting(row,value),{dynamic:row===ghostRow,name:v=>id==='light'&&v==='golden'?'Golden':formatSetting(row,v)}),row.values);
  }
  function renderSetup(id){
    const el=setupPanel()?.querySelector(`.row[data-id="${id}"] .opts`);
    if(el)el.innerHTML=setupControl(id);
  }
  function stepGoal(x){
    const keep=document.activeElement;
    nudgeTarget(x);
    if(keep&&document.activeElement!==keep)keep.focus({preventScroll:true});
    renderSetup('goal');
  }
  function openSetup(item){
    const screen=screens.modes,panel=setupPanel();
    screen.dataset.stage='setup';
    for(const el of screen.querySelectorAll('[data-run]'))el.classList.toggle('chosen',el===item);
    panel.innerHTML=setupPanelHtml({ico,name:item.querySelector('.lab')?.textContent??run.name,note:item.dataset.kind==='daily'?item.querySelector('.sub')?.textContent:null,
      rows:setupIds(run).map(id=>({id,label:SETUP_LABELS[id],control:setupControl(id)}))});
    panel.hidden=false;
    actions=[...panel.querySelectorAll('.item')].filter(el=>touch||el.id!=='trial-setup-back');
    focusOn(get('setup-start'));
    prompts('modes');
  }
  function resetSetup(){
    const panel=setupPanel();
    delete screens.modes.dataset.stage;
    if(panel){panel.hidden=true;panel.innerHTML='';}
  }
  function closeSetup(){
    const screen=screens.modes;
    if(screen.dataset.stage!=='setup')return false;
    const chosen=screen.querySelector('[data-run].chosen');
    resetSetup();
    chosen?.classList.remove('chosen');
    actions=[...screen.querySelectorAll('.item:not([hidden]):not([data-off])')];
    sound('back');
    focusOn(chosen??actions[0]);
    prompts('modes');
    return true;
  }
  added.modes={back:closeSetup};
  screens.modes.addEventListener('click',e=>{
    if(e.target.closest('#trial-modes-back'))return leave();
    if(e.target.closest('#trial-setup-back'))return closeSetup();
    if(e.target.closest('#trial-setup-start'))return start();
    const row=e.target.closest('#trial-setup .row');
    if(row){
      const step=e.target.closest('[data-step]')?.dataset.step;
      change(row.dataset.id,step==null?(e.target.closest('.prev')?-1:1):Number(step));
      return;
    }
    const item=e.target.closest('[data-run]');
    if(!item||item.disabled)return;
    const back=item.dataset.run==='reverse';
    if(back!==!!course.reversed){
      const h=new URLSearchParams(location.hash.slice(1));
      if(back)h.set('reverse','');else h.delete('reverse');
      h.set('run',item.dataset.run);
      location.hash=h.toString().replace(/=(?=&|$)/g,'');location.reload();
      return;
    }
    if(!back&&!game.useRun(item.dataset.run))return;
    openSetup(item);
  });
  on('open',()=>{layoutRows();enter('settings','trial-open');});
  on('runs-open',()=>enter('runs','trial-runs-open'));
  on('history',e=>{
    const button=e.target.closest('[data-date]');
    if(button&&ghosts.selectRun(Number(button.dataset.date)))start();
  });
  on('runs-back',leave);
  on('credits-open',()=>enter('credits','trial-credits-open'));
  on('board-open',()=>{enter('board','trial-board-open');board.openScreen(run.category);});
  on('board-back',leave);
  on('credits-back',leave);
  on('resume',pause);
  on('online',()=>game.rooms.open());
  on('online-pause',()=>game.rooms.open());
  on('restart',()=>retry(true));
  on('psettings',()=>{layoutRows();enter('settings','trial-psettings');});
  on('skip-lesson',()=>{lessonEnd(true);retry(false);});
  // The lesson drives the opening stretch of the full course: a chosen stage or the daily is set aside for it.
  on('lesson',()=>{if(game.rooms?.active||course.reversed)return;if(run.id!=='full'&&!game.useRun('full'))return;lessonOn=true;while(leave());retry(false);});
  on('quit',()=>game.rooms?.active?game.rooms.open():ask('Leave this run?',menu,'Leave',null,'menu'));
  on('retry',()=>retry(true));
  on('photo',photo);
  // Tools/theatre.js: replay and share on the results, photo mode on pause.
  on('replay',()=>hooks.replay?.());
  on('share',()=>hooks.share?.());
  on('pphoto',()=>hooks.photo?.('paused'));
  function details(show){
    screens.finished.classList.toggle('expanded',show);
    get('details').querySelector('span').textContent=show?'Back':'Details';
    get('details').querySelector('.ico').innerHTML=icon(show?'back':'runs');
    get('details').setAttribute('aria-expanded',String(show));
  }
  on('details',()=>details(!screens.finished.classList.contains('expanded')));
  on('menu-button',()=>game.rooms?.active?game.rooms.open():menu());
  function showDevice(pad){
    get('keys-screen').querySelector('.blk').innerHTML=icon(pad?'controls':'keyboard');
    get('keys').dataset.device=pad?'pad':'keys';
    get('device').querySelector('span').textContent=pad?'Gamepad':'Keyboard';
    get('device').setAttribute('aria-label',pad?'Gamepad. Show keyboard controls':'Keyboard. Show gamepad controls');
  }
  function inputDevice(pad){
    if(pad)root.dataset.input='pad';
    else delete root.dataset.input;
    if(visible()==='controls')showDevice(pad);
  }
  const switchDevice=()=>showDevice(get('keys').dataset.device!=='pad');
  on('device',switchDevice);
  on('controls',()=>{if(touch)return game.touchSetup?.();if(game.openControls)return game.openControls();showDevice(root.dataset.input==='pad');enter('controls','trial-controls');});
  on('keys-back',leave);
  on('back',leave);
  on('reset',()=>ask('Reset best time?',eraseBest,'Reset','runs','reset',best?formatTime(best.at(-1)):''));
  on('cancel',leave);
  on('erase',()=>{
    const {action,then}=confirmAction??{};
    confirmAction=null;
    if(then){action?.();leave();}
    else action?.();
  });
  on('pausebtn',()=>{if(!visible())pause();});
  target.addEventListener('focus',()=>target.select());
  target.addEventListener('input',()=>{
    get('goal').classList.remove('bad');
    target.removeAttribute('aria-invalid');
    updateHint(get('goal'));
  });
  target.addEventListener('change',commitTarget);
  // Pointer focus follows hover so there is only ever one highlight.
  pausePress(screens.paused);pausePress(screens.confirm);
  glide(root); // interface.js: one gliding glass highlight per list
  root.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch')return;
    if(e.pointerType==='mouse'&&root.dataset.input)inputDevice(false);
    const item=e.target.closest?.('.item');
    if(item&&!item.contains(document.activeElement))focusOn(item);
  });
  // The cursor hides while driving and comes back with the mouse, with a pause button.
  addEventListener('mousemove',()=>{mouseIdle=2.5;if(!document.body.dataset.mouse)document.body.dataset.mouse='on';},{passive:true});

  function activate(){
    const item=current();
    if(!item||!visible()){
      const d=defaults[visible()];
      if(d)get(d).click();
      return;
    }
    if(item.matches('#trial-name-box,#trial-send')){board.submit();return;}
    if(item.matches('.field')){if(visible()==='rooms')moveFocus(1);else commitTarget();return;}
    // Title actions provide their own cue, just as on pointer clicks.
    if(visible()!=='menu'&&!item.matches('.row'))sound('select');
    item.click();
  }
  function goBack(){
    if(added[visible()]?.back?.())return;
    if(leave())return;
    if(state==='finished')details(false);
    if(state==='paused')pause();
    // The results stay until the player picks Retry or Menu: Esc meant as
    // pause just after the line must not throw them away.
  }

  // ---- Photo -------------------------------------------------------------------
  // Hide the interface for a frame, then copy the canvas straight after the
  // next render, before the browser clears its drawing buffer.
  function photo(){
    if(state!=='finished'||photoPending)return;
    if(hooks.photo?.('finished'))return;
    photoPending=true;
    root.classList.add('shutter');
  }
  function capture(){
    const canvas=document.querySelector('body > canvas')??document.querySelector('canvas');
    const done=()=>setTimeout(()=>root.classList.remove('shutter'),120);
    if(!canvas?.toBlob){done();return;}
    try{
      canvas.toBlob(blob=>{
        done();
        if(!blob)return;
        const a=document.createElement('a');
        a.href=URL.createObjectURL(blob);
        a.download='vouliagmeni-'+(get('time').textContent||'photo').replace(/[:.]/g,'-')+'.png';
        document.body.append(a);a.click();a.remove();
        const label=get('photo').querySelector('span');label.textContent='Saved';
        setTimeout(()=>{label.textContent='Photo';},1600);
        setTimeout(()=>URL.revokeObjectURL(a.href),4000);
      },'image/png');
    }catch(err){console.warn(err);done();}
  }

  // ---- Keyboard ------------------------------------------------------------------
  // Keys held since before a screen opened (a brake held through the pause, a
  // throttle held over the line) never navigate it by key repeat.
  const held=new Set(),downAt=new Map();
  addEventListener('keydown',e=>{
    // Feel lane: a screen listening for a key to bind takes it first.
    if(keyCapture?.(e)){e.preventDefault();e.stopImmediatePropagation();return;}
    if(document.body.hasAttribute('data-touch-setup'))return; // the touch setup screen takes the keys
    if(!e.repeat){held.add(e.code);downAt.set(e.code,performance.now());}
    if(root.dataset.input)inputDevice(false);
    const ui=visible(),typing=typingIn(e.target);
    if(e.code==='KeyM'&&!typing){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat){game.motor?.start?.();settings.mute=!settings.mute;saveSettings(settings,store);applySettings(settings,game,'mute');if(ui==='settings'){renderSettings('mute');prompts(ui);}}
      return;
    }
    if(!ui){
      if(e.code==='Escape'){
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat)pause();
      }
      // Keys pressed during the countdown still reach the car, so a held throttle launches on green.
      return;
    }
    // R restarts from the title, pause and results (Tools/play.js calls retry). L still switches the light.
    if(!typing&&(e.code==='KeyR'&&!overlay||e.code==='KeyL'))return;
    e.stopImmediatePropagation();
    if(added[ui]?.keys?.(e))return;
    const stale=e.repeat&&(downAt.get(e.code)??-Infinity)<openedAt;
    if(ui==='settings'&&!setup&&(e.code==='Tab'||(e.code==='KeyQ'||e.code==='KeyE')&&!typing)){e.preventDefault();if(!stale&&!e.repeat)showGroup(e.code==='KeyQ'||e.shiftKey?-1:1);return;}
    if(e.code==='Tab'){e.preventDefault();if(!stale)moveFocus(e.shiftKey?-1:1);return;}
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)&&!typing)e.preventDefault();
    if(stale)return;
    // Multiplayer lane: spectating and reactions take their keys first in the room view.
    if(ui==='rooms'&&!typing&&game.rooms?.key?.(e.code,e.repeat)){e.preventDefault();return;}
    if(e.code==='KeyP'&&ui==='finished'&&!e.repeat&&!typing){photo();return;}
    // In the name field the arrows move the caret and Esc leaves it.
    if((e.target===nameInput||ui==='rooms'&&typing)&&(e.code==='ArrowLeft'||e.code==='ArrowRight'||e.code==='Home'||e.code==='End'))return;
    if(e.target===nameInput&&e.code==='Escape'){e.preventDefault();focusOn(get(defaults[ui])??actions[0]);return;}
    if(e.code==='Escape'||(e.code==='Backspace'&&!typing)){e.preventDefault();if(!e.repeat)goBack();return;}
    if(ui==='credits'&&(e.code==='ArrowUp'||e.code==='ArrowDown')){e.preventDefault();screens.credits.scrollBy({top:(e.code==='ArrowUp'?-1:1)*innerHeight*.12});return;}
    if(e.code==='ArrowUp'||e.code==='ArrowDown'){e.preventDefault();moveFocus(e.code==='ArrowUp'?-1:1);return;}
    if((e.code==='ArrowLeft'||e.code==='ArrowRight')&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
      e.preventDefault();
      horizontalInput(e.code==='ArrowLeft'?-1:1,ui,e.repeat);
      return;
    }
    if(e.code==='Enter'||e.code==='NumpadEnter'||(e.code==='Space'&&!typing)){
      e.preventDefault();
      if(e.repeat)return;
      // Space is the parking brake: it never acts on the results, and nothing acts
      // on them for a moment after the line.
      if(ui==='finished'&&(e.code==='Space'||resultsAge<.8))return;
      activate();
    }
  },true);
  addEventListener('keyup',e=>{held.delete(e.code);if(typingIn(e.target))e.stopImmediatePropagation();},true);
  addEventListener('blur',()=>held.clear());

  // ---- Gamepad navigation ----------------------------------------------------------
  const readMenuPad=controllerReader();let repeatAt=0,repeatDir=null,padBlock=false,heldDir=null;
  function pollPad(dt){
    const pad=connectedPad(),input=readMenuPad(pad);
    if(document.body.hasAttribute('data-touch-setup'))return pad; // and the pad
    if(pad&&(pad.id??'')!==padId)updateLabels(pad.id??'');
    if(timedFrame)recoveryHint(pad);
    timedFrame=false;
    padThrottle=settings.pedals==='stick'?pad?.axes[1]<-.3:(pad?.buttons[padButton('gas')]?.value??0)>.2;
    if(!pad){heldDir=repeatDir=null;return null;}
    // ...and reads the pad itself while it listens for a button.
    if(keyCapture){heldDir=repeatDir=null;padBlock=true;return pad;}
    const begin=input.getButtonDown('CC_RIGHT'),a=input.getButtonDown('RC_BOTTOM'),b=input.getButtonDown('RC_RIGHT');
    const lb=input.getButtonDown('BUMPER_LEFT'),rb=input.getButtonDown('BUMPER_RIGHT'),view=input.getButtonDown('CC_LEFT');
    const ui=visible();
    // Wait for deliberate controller use. Never interrupt a live drive.
    if(!asked&&!touch&&(ui==='menu'||ui==='paused')&&
       (pad.buttons.some(k=>k?.pressed)||Math.abs(pad.axes[0])>.6||Math.abs(pad.axes[1])>.6)){
      asked=true;
      inputDevice(true);
      setupScreen(true);
      enter('settings');
      padBlock=true;
      return pad;
    }
    if(begin){
      inputDevice(true);
      if(ui==='menu')start();
      else if(ui==='finished'&&resultsAge>=.8)retry(true);
      else if(!ui||state==='paused'&&!overlay)pause();
      return pad;
    }
    const y=(pad.buttons[12]?.pressed?-1:0)+(pad.buttons[13]?.pressed?1:0)||(Math.abs(pad.axes[1]??0)>.5?Math.sign(pad.axes[1]):0);
    const x=(pad.buttons[14]?.pressed?-1:0)+(pad.buttons[15]?.pressed?1:0)||(Math.abs(pad.axes[0]??0)>.5?Math.sign(pad.axes[0]):0);
    const dir=y?'y'+y:x?'x'+x:null;
    heldDir=dir;
    if(!root.dataset.input&&(dir||pad.buttons.some(k=>k?.pressed)))inputDevice(true);
    if(!ui)return pad;
    if(added[ui]?.pad?.(pad,input,dt))return pad;
    // A direction held since before this screen opened (steering over the
    // line) waits for release.
    if(padBlock&&dir)return pad;
    padBlock=false;
    // Multiplayer lane: spectating takes the bumpers, the d-pad and B in the room view.
    if(ui==='rooms'&&game.rooms?.pad?.({lb,rb,a,b,dir:dir!==repeatDir?dir:null})){repeatDir=dir;return pad;}
    repeatAt-=dt;
    if(dir&&(dir!==repeatDir||repeatAt<=0)){
      repeatAt=dir===repeatDir?.12:.38;
      if(y&&ui==='credits')screens.credits.scrollBy({top:y*innerHeight*.12});
      else if(y)moveFocus(y);
      else horizontalInput(x,ui,dir===repeatDir);
    }
    repeatDir=dir;
    if(ui==='settings'&&!setup&&(lb||rb))showGroup(rb?1:-1);
    if(view&&ui==='finished')photo();
    if(a&&!(ui==='finished'&&resultsAge<.8))activate();
    else if(b)goBack();
    return pad;
  }
  function horizontalInput(x,ui,repeating){
    if(added[ui]?.horizontal){added[ui].horizontal(current(),x,repeating);return;}
    if(ui==='rooms'){moveFocus(x);return;}
    if(ui==='controls'){if(!repeating){focusOn(get('device'));switchDevice();}return;}
    const row=current();
    if(row?.matches('.row'))change(row.dataset.id,x);
    else if(row?.matches('.field'))nudgeTarget(x,repeating);
    else if(ui==='menu'||ui==='modes'||ui==='confirm'||ui==='finished'||row?.matches('.acts .act'))moveFocus(x);
  }
  // Typed times and the directional controls share the same target.
  function nudgeTarget(seconds,repeating=false){
    commitTarget();
    // Require a fresh press to clear, and another to seed a new time.
    if(seconds<0&&goal===30){
      if(!repeating){target.value='';commitTarget();}
      return;
    }
    if(repeating&&goal==null)return;
    const full=run.id==='full';
    const base=goal??(full&&best?Math.ceil(best.at(-1)):full?nextTier(best?.at(-1))?.time??420:420);
    const next=Math.max(30,Math.round(base)+(goal==null?0:seconds));
    target.value=shortTime(next);
    commitTarget();if(!touch)target.select();sound('toggle');
  }

  // ---- Help ------------------------------------------------------------------------
  function updateHelp(){
    const on=guide&&(state==='countdown'||state==='running')&&!overlay;
    if(touch)document.body.toggleAttribute('data-intro',on);
    if(on){help.hidden=false;help.classList.remove('gone');return;}
    if(help.hidden||help.classList.contains('gone'))return;
    if(state!=='running'||overlay){help.hidden=true;return;}
    help.classList.add('gone');
    setTimeout(()=>{if(help.classList.contains('gone'))help.hidden=true;},700);
  }

  // The clock: minutes and seconds large, the fraction smaller. Two text
  // nodes. Replacing a span's children each tick makes Blink re-evaluate
  // :has() selectors on the HUD, trial and body, even on a solo run.
  const clockMain=get('clock').querySelector('.m').firstChild;
  const clockFrac=get('clock').querySelector('.f').firstChild;
  function setClock(t){
    const text=formatTime(t),dot=text.indexOf('.');
    const a=text.slice(0,dot),b=text.slice(dot);
    if(clockMain.data!==a)clockMain.data=a;
    if(clockFrac.data!==b)clockFrac.data=b;
  }

  // ---- Simulation tick (not called while paused) -------------------------------------
  const penaltyAt=list=>s=>RULES.penalty*list.filter(x=>x<=s).length;
  // Countdown lights: one source for the HUD and the gantry (Tools/play.js).
  // Sector i starts at the previous split, or at the grid; a practice start
  // part-way through a sector leaves it untimed.
  const split=i=>marks[plan.display[i]];
  const sectorStart=i=>i?split(i-1):from<=first+1e-6?0:NaN;
  const beatNow=()=>Math.max(1,Math.ceil(remaining-1e-6));
  function lightCount(){return LAMPS[beatNow()]??5;}
  // Replace the count in place. The higher note marks GO.
  function beat(n){
    const el=get('lights');
    el.dataset.n=n;
    const count=n==='go'?0:lightCount();
    el.querySelectorAll('circle').forEach((lamp,i)=>lamp.setAttribute('fill',i<count?'var(--t-red)':'var(--t-segbg)'));
    el.querySelector('text').textContent=n==='go'?'GO':n;
    if(n==='go')goSound();else{lit=+n;countSound();}
  }
  // A sector's colour and the number beside it always share one reference:
  // purple is a best sector, with its gain on the previous best; green and
  // amber compare with the last counted run, and show the gap to it. Both
  // come from whole milliseconds, and a tie has no colour.
  function sectorCompare(i,t){
    if(!Number.isFinite(t))return {tone:'',diff:null};
    const best=bestSectors?.[i];
    if(!Number.isFinite(best))return {tone:'purple',diff:null};
    const d=ms(t)-ms(best);
    if(d<0)return {tone:'purple',diff:d/1000};
    if(session?.sector)return {tone:d?'behind':'',diff:d/1000};
    const last=history.findLast?.(r=>r.valid!==false&&Array.isArray(r.splits))?.splits?.[i];
    const e=Number.isFinite(last)?ms(t)-ms(last):d;
    return {tone:e<0?'ahead':e>0?'behind':'',diff:e/1000,reference:Number.isFinite(last)?'Last':'Best'};
  }
  const sectorTone=(i,t)=>sectorCompare(i,t).tone;
  // The ghost the splits compare with, when it is not the best run itself.
  function ghostMark(){
    if(practice||!ghosts||ghosts.disabled||!ghosts.reference)return null;
    if(!ghosts.pinned&&ghosts.kind==='best')return null;
    if(!ghosts.pinned&&ghosts.kind==='next')return {art:disc(ghosts.tier),name:ghosts.tier.name};
    return {art:icon('ghost'),name:'ghost'};
  }
  function banner(n,sector,stamp,ghostGap){
    const el=get('banner');
    el.toggleAttribute('data-interrupted',holdStart!=null);
    const {tone}=sectorCompare(n-1,sector);
    el.className=practice?'':tone;
    const pb=practice||!Number.isFinite(bestSplits?.[n-1])?null:stamp-bestSplits[n-1];
    const mark=pb==null&&ghostGap!=null?ghostMark():null;
    const diff=(d,cls='')=>`<em class="${cls} ${ms(d)===0?'':d<0?'ahead':'behind'}">${signed(d,2)}</em>`;
    // One gap: to the best run, or on a first run to the ghost (with its
    // mark), else the sector's own time. The pill under the clock keeps the
    // live gap to the ghost.
    el.innerHTML=`<div><b>S${n}</b>`+(pb!=null?diff(pb,'pb'):mark?diff(ghostGap,'gh').replace('">',`">${mark.art}`):`<span>${formatTime(sector)}</span>`)+'</div>';
    if(pb!=null){
      el.querySelector('b').dataset.vs='PB';
      el.querySelector('em.pb').dataset.vs='PB';
      el.querySelector('em.pb').setAttribute('aria-label',signed(pb)+' versus personal best');
    }
    if(mark)el.querySelector('em.gh').setAttribute('aria-label',signed(ghostGap)+' versus '+mark.name);
    get('seg'+n)?.setAttribute('class','seg '+(practice?'':tone));
    if(timing.predicted!=null){
      // Match the clock's quieter fractions without rounding the prediction.
      const [whole,fraction]=formatTime(Math.round(timing.predicted*10)/10).slice(0,-2).split('.');
      el.insertAdjacentHTML('beforeend',`<small>→ ${whole}<i>.${fraction}</i></small>`);
    }
    return tone;
  }
  // Mirror the release gate in gamepad.js for display only. The input reader
  // alone fires Backspace. Keep the live region stable while the line fills.
  let armedPad,holdStart,timedFrame=false;
  function clearHold(){
    armedPad=undefined;
    if(holdStart==null)return;
    holdStart=undefined;
    get('hold').textContent='';
    get('hold').style.removeProperty('--held');
  }
  function recoveryHint(pad){
    if(document.hidden||!pad||pad.buttons[9]?.pressed||pad.buttons[padButton('restart')]?.pressed){
      clearHold();return;
    }
    if(!pad.buttons[padButton('recover')]?.pressed){
      clearHold();armedPad=pad.index;return;
    }
    if(armedPad!==pad.index){clearHold();return;}
    const now=performance.now(),el=get('hold');
    if(holdStart==null){
      holdStart=now;
      if(splitUntil)get('banner').toggleAttribute('data-interrupted',true);
      el.innerHTML=`<span>${buttonName(padButton('recover'),labels)} · Recover +${recoveryCost}<small> s</small></span>`;
    }
    el.style.setProperty('--held',Math.min(1,(now-holdStart)/750));
  }
  // One event slot. A real time charge always preempts the driving hint.
  function penalise(s,count,recovery){
    // Only the next split can include this charge in its projection.
    timing.predicted=null;
    if(splitUntil)get('banner').toggleAttribute('data-interrupted',true);
    for(let i=0;i<count;i++)pens.push(s);
    penShown=count+(penUntil>0&&!recovery?penShown:0);
    penUntil=1.35;
    const el=get('pen'),label=!penaltySeen&&!recovery;
    if(label){penaltySeen=true;try{store?.setItem(penaltyKey,'1');}catch{}}
    hint='';
    el.classList.remove('reverse');
    el.querySelector('span').innerHTML='+'+(penShown*RULES.penalty).toFixed(1)+
      (recovery?'<small>s recovery</small>':label?'<small>s wall</small>':'');
    el.classList.remove('off');
  }
  function towBlocked(){
    const el=get('pen');
    penShown=0;penUntil=1.8;hint='';
    el.querySelector('span').innerHTML='<small>No clear tow point</small>';
    el.classList.add('reverse');
    el.classList.remove('off');
  }
  function reverseHint(d,dt){
    // A queued physics sample can still contain the last throttle after keyup.
    const driving=padThrottle||held.has('KeyW')||held.has('ArrowUp');
    const pinned=driving&&(d.onEdge||d.pinGrace>0)&&d.contactThrottle>.2&&!d.contactBrake&&
      !d.handbrakeSwitch&&Math.abs(d.speed)<1&&Math.abs(d.lateral)<1&&Math.abs(d.yawRate)<.35;
    blocked=pinned?blocked+dt:0;
    const key=blocked>=1.35&&blocked<4.35&&penUntil<=0?(padThrottle?(settings.pedals==='stick'?'↓':buttonName(padButton('brake'),labels)):k('brake')):'';
    if(key===hint)return;
    hint=key;
    const el=get('pen');
    el.classList.toggle('reverse',!!key);
    if(key)el.querySelector('span').innerHTML=key+'<small>Reverse</small>';
    el.classList.toggle('off',!key);
  }
  // The interpolated clock excludes both outstanding debt and the part
  // served after this gate in the crossing frame. Only finish clears debt.
  function dueAtGate(drive,gate,servedThisFrame){
    const past=(drive.s-gate)/Math.max(1e-6,drive.s-lastS);
    return (drive.penaltyDue??0)+servedThisFrame*past;
  }
  const budgetHits=()=>pens.length-towUnits;
  const hitLimit=raw=>Math.max(RULES.floor,RULES.perMinute*raw/60);
  function tick(dt,drive){
    if(state==='countdown'){
      if(!(dt>0))return;
      if(pending){pending=false;beat(String(beatNow()));get('lights').classList.remove('off');}
      remaining=game.rooms?.countdown()??remaining-dt;
      if(remaining<=1e-8){
        drive.timing=true;
        beat('go');
        green=.57;
        show('running');
      }else if(beatNow()!==lit)beat(String(beatNow()));
      return;
    }
    if(state!=='running')return;
    // Feel lane: every assist used at any point of the run tags it.
    if(settings.autobrake)runAids.add('autobrake');if(settings.steerhelp)runAids.add('steer');
    if(settings.line&&settings.line!=='off')runAids.add('line');if(settings.gearbox==='manual')runAids.add('manual');
    if(guide){
      movingFor=Math.abs(drive.speed)>1?movingFor+dt:0;
      if(movingFor>=1.25){guide=false;updateHelp();}
    }
    const raw=drive.clock;
    // Clear the sight line early without shortening the gantry or changing launch timing.
    if(green>0){
      const previous=green;
      green-=dt;
      if(previous>.29&&green<=.29)get('lights').classList.add('off');
    }
    // The clock already includes the part of each crash charge served so far.
    const served=(drive.wallPenalty??0)+(drive.recoverPenalty??0)-(drive.penaltyDue??0);
    const servedThisFrame=Math.max(0,served-lastServed);
    lastServed=served;
    const sectorRun=session?.sector?session.sample(drive):null;
    const contacts=drive.contacts??0,recovered=drive.recovered??0;
    const newContacts=contacts-seenContacts,newRecoveries=recovered-seenRecovered;
    const hardHits=drive.hits??0,newHits=hardHits-seenHits;
    const tows=drive.timedTows??0,newTows=tows-seenTows;
    seenTows=tows;
    seenContacts=contacts;seenHits=hardHits;seenRecovered=recovered;
    if(penUntil>0&&(penUntil-=dt)<=0)get('pen').classList.add('off');
    // Only arm from a release sampled in live driving, never on the GO transition.
    timedFrame=drive.timing;
    if(!timedFrame||newRecoveries)clearHold();
    if(sectorRun?.seconds===null){lastS=drive.s;return;}
    top=Math.max(top,drive.speed);
    // ContactWorld counts hard impacts per wheel/body at the physics step.
    // A cut can outlast another hit or share a frame with a light brush.
    const wall=drive.wallTime;
    if(newContacts>0){
      // Only timed recoveries add contacts. Reserve hard hits first so a
      // simultaneous impact and recovery are both counted exactly once.
      const recovery=Math.min(newContacts-newHits,newRecoveries*recoverHits);
      if(recovery>0){
        recoveryUnits+=recovery;
        recoveries+=newRecoveries;
        // T pays the same fee as Backspace and automatic rescue. Only T
        // is exempt from the hit limit. Keep every unit in pens for ghosts.
        towUnits+=Math.min(recovery,newTows*recoverHits);
      }
      let hits=newHits+recovery;
      if(drive.hits==null){
        // The bare slice has only the legacy barrier and engine cut.
        const hard=wall!=null?wall>0&&wall>lastWall-.5*dt:(lastSpeed-drive.speed)*KPH>=10;
        if(hard)hits=newContacts;
      }
      if(hits>0)penalise(drive.s,hits,recovery>0);
    }
    lastWall=wall??0;lastSpeed=drive.speed;
    reverseHint(drive,dt);
    rescueHint(drive,dt);
    const pen=pens.length*RULES.penalty,time=raw+pen;
    if(sectorRun&&drift){
      // Drift: the clock housing shows the banked points, the plate the open chain.
      drift.update(dt,drive,game.drive?.courseWidth);lastDt=dt;
      showDrift();
      if(sectorRun.done)finishDrift(drive,sectorRun.seconds+pen+dueAtGate(drive,session.exit,servedThisFrame));
      lastS=drive.s;
      return;
    }
    if(sectorRun){
      setClock(sectorRun.seconds+pen);
      if(sectorRun.done)finish(drive,sectorRun.seconds+pen+dueAtGate(drive,session.exit,servedThisFrame));
      else liveGap(sectorRun.seconds,sectorRun.seconds,drive.s,pen,session.entry);
      lastS=drive.s;
      return;
    }
    // A practice start past a split leaves that split untimed (NaN).
    if(from==null){from=lastS=drive.s;lastTime=raw;}
    const stations=plan.stations;
    while(marks.length<stations.length){
      const k=marks.length,gate=stations[k];
      if(drive.s<gate)break;
      const at=lastTime+(raw-lastTime)*(gate-lastS)/Math.max(1e-6,drive.s-lastS);
      const stamp=gate<=from?NaN:at+pen+dueAtGate(drive,gate,servedThisFrame);
      marks.push(stamp);
      const n=plan.display.indexOf(k)+1;
      if(n>0&&n<SN&&Number.isFinite(stamp)){
        timing.predicted=practice?null:predict(stamp,n,bestSectors);
        const sector=stamp-sectorStart(n-1);
        if(Number.isFinite(sector)){
          const base=practice?null:hooks.delta?.(at,gate);
          const ghostGap=base==null?null:stamp-(at-base)-penaltyAt(game.ghosts?.walls??bestWalls)(gate);
          const t=banner(n,sector,stamp,ghostGap);
          splitUntil=raw+2.5;get('banner').classList.remove('off');
          if(!practice)sound(t==='behind'?'split-behind':'split-ahead');
        }
      }
    }
    if(marks.length===stations.length){finish(drive);return;}
    lastTime=raw;
    lastS=drive.s;
    setClock(time);
    if(splitUntil&&raw>=splitUntil){splitUntil=0;get('banner').classList.add('off');}
    // The gap changes at 10 Hz of race time with one decimal, in a fixed-width
    // box. Over the wall budget the plate says so instead, until the run is
    // back under it.
    liveGap(raw,raw,drive.s,pen,first);
  }
  // `clock` is the ghosts' clock (a stage's from its first timed metre), `raw`
  // the run time before charges.
  function liveGap(clock,raw,s,pen,from){
    const step=Math.floor(raw*10);
    if(step!==tenth&&!practice){
      tenth=step;
      const over=budgetHits()>hitLimit(raw);
      const base=hooks.delta?.(clock,s);
      const gap=base==null?null:base+pen-penaltyAt(game.ghosts?.walls??bestWalls)(s);
      const live=get('gap');
      // Within a twentieth either way the runs are level: no colour.
      const level=gap!=null&&Math.abs(gap)<.05;
      const text=over?'Not counted':gap==null||s<from+30?'':level?'±0.0':signed(gap,1);
      if(live.textContent!==text)live.textContent=text;
      const cls=over?'void':gap==null||level||!text?'':gap<0?'ahead':'behind';
      if(live.className!==cls)live.className=cls;
    }
  }
  // ---- Drift (Tools/drift.js) -----------------------------------------------------
  let shownDrift='',lostFor=0,lastDt=0;
  function showDrift(){
    const text=formatPoints(drift.score);
    if(clockMain.data!==text){clockMain.data=text;clockFrac.data='';}
    const live=get('gap'),open=drift.pending;
    if(drift.event==='lost')lostFor=1.2;
    else if(lostFor>0)lostFor-=lastDt;
    const chain=open?`×${drift.multiplier.toFixed(1).replace('.0','')} ${formatPoints(open)}`:lostFor>0?'Lost':'';
    if(chain!==shownDrift){
      shownDrift=chain;live.textContent=chain;live.className=chain==='Lost'?'behind':chain?'ahead':'';
    }
  }
  function finishDrift(drive,total){
    drive.penaltyDue=0;
    const points=drift.finish(),previous=best?.[0]??null,practising=isPractice();
    const invalid=!practising&&budgetHits()>hitLimit(total-pens.length*RULES.penalty);
    const counts=!practising&&!invalid&&points>0;
    const record=counts&&(previous==null||points>previous);
    const date=Date.now();
    if(record){best=[points];write(key,best);}
    if(!practising){
      history.push({date,time:total,points,hits:pens.length,impacts:pens.length-recoveryUnits,contacts:drive.contacts??0,light:game.lightName?.()??settings.light,valid:!invalid});
      history=history.slice(-10);write(historyKey,history);
      recordResult(store,{run:'drift',category:run.category,date,time:+total.toFixed(3),points,counted:counts,record,medal:null,sectors:null,hits:pens.length-recoveryUnits,light:game.lightName?.()??settings.light});
    }
    sound(record?'best':'finish');
    const time=get('time');
    time.textContent=formatPoints(points);
    counting=calm?.matches||!points?null:{to:points,t:0,fmt:formatPoints};
    screens.finished.classList.toggle('rolling',!!counting);
    time.dataset.show=counting?'0':time.textContent;
    time.classList.toggle('record',record);
    const strap=[];
    if(invalid)strap.push('<span class="tag behind">Not counted</span>');
    else if(record)strap.push('<span class="tag ahead">New best'+(previous?`<span>+${formatPoints(points-previous)}</span>`:'')+'</span>');
    else if(previous)strap.push(`<span class="vs behind">${MINUS}${formatPoints(previous-points)}<span>${formatPoints(previous)}</span></span>`);
    get('verdict').innerHTML=strap.join('');
    get('table').classList.remove('single');
    get('table').innerHTML=[['Best chain',formatPoints(drift.best)],['Chains',String(drift.chains)],['Lost',String(drift.lost)]]
      .map(([k,v])=>`<div><i class="chip"></i><span>${k}</span><b>${v}</b><em></em></div>`).join('');
    get('details').hidden=false;
    get('walls').textContent=String(pens.length-recoveryUnits);get('walls-pen').textContent='';
    get('recovery-box').hidden=true;get('possible').hidden=true;get('target-box').hidden=true;get('rank-box').hidden=true;
    get('top-speed').innerHTML=Math.round(top*KPH)+'<small> km/h</small>';
    get('average').innerHTML=Math.round((session.exit-session.entry)/Math.max(1e-3,total)*KPH)+'<small> km/h</small>';
    // A drift board carries no assist tag: an assisted run stays off it (feel lane).
    if(counts&&!runAids.size)board.offer({category:run.category,value:points,device:touch?'touch':root.dataset.input==='pad'?'pad':'keyboard'});
    get('lights').classList.add('off');get('pen').classList.add('off');
    details(false);
    show('finished');
  }
  function finish(drive,sectorTime){
    const index=(session?.sector??0)-1;
    drive.penaltyDue=0;
    const total=sectorTime??marks.at(-1),pen=pens.length*RULES.penalty,raw=total-pen;
    const splits=plan.display.map(i=>marks[i]),thirds=plan.board.map(i=>marks[i]);
    const previous=best,prevSectors=bestSectors;
    // A stage counts on its own records (loadRun); a #m= start never counts.
    const stage=index>=0,practising=isPractice();
    const complete=stage?Number.isFinite(total):marks.every(Number.isFinite);
    // Keep the score in half-second units for ghosts and old history readers.
    // Only timed events reach pens, so sector run-up hits stay out too.
    const hits=pens.length,impacts=hits-recoveryUnits;
    const budget=hitLimit(raw);
    const invalid=!practising&&budgetHits()>budget;
    const counts=!practising&&complete&&!invalid;
    if(counts&&run.id==='full')game.rooms?.finish(total);
    // Weather lane: a wet run (Rain, Storm) keeps its own best under wetKey and
    // leaves the dry best, sectors, ghost and leaderboard alone.
    const wet=runWet||game.condition?.()==='wet',condition=wet?'wet':'dry';
    const wetBest=wet?read(key+'.'+condition,stage?times(1):ordered):null;
    // Multiplayer lane: a Contact room run reports to the room only, not to the board or the best ghost.
    const ranked=counts&&!game.rooms?.unranked;
    const record=ranked&&(wet?!wetBest||ms(total)<ms(wetBest.at(-1)):!previous||ms(total)<ms(previous.at(-1)));
    const sectors=stage?[total]:splits.map((t,i)=>t-sectorStart(i));
    // Sector colours: purple a best sector, green faster than the last run,
    // amber slower. A run that does not count gets none. A stage is one sector.
    const compared=sectors.map((t,i)=>practising||invalid||stage?{tone:'',diff:null}:sectorCompare(i,t));
    const tones=compared.map(c=>c.tone);
    let saved=true;
    if(counts&&!stage&&!wet){
      bestSectors=sectors.map((t,i)=>Number.isFinite(t)&&tones[i]==='purple'?t:prevSectors?.[i]??null);
      saved=write(sectorKey,bestSectors)&&saved;
    }
    if(record&&wet)saved=write(key+'.'+condition,stage?[total]:thirds)&&saved;
    else if(record){
      best=stage?[total]:thirds;bestWalls=pens.slice();
      saved=write(key,best)&&saved;
      if(!stage){bestSplits=splits;saved=write(splitKey,bestSplits)&&saved;}
      saved=write(wallKey,bestWalls)&&saved;
    }
    const date=Date.now();
    if(!practising&&complete){
      hooks.finish?.(raw,record&&!wet,pens.slice(),date,total);
      game.ghosts?.sync(best?.at(-1),bestWalls);
      history.push({date,time:total,sectors:stage?null:durationsOf(thirds).map(t=>+t.toFixed(3)),splits:stage?null:sectors.map(t=>+t.toFixed(3)),hits,impacts,contacts:drive.contacts??0,
        light:game.lightName?.()??settings.light,weather:game.weatherName?.()??settings.weather,condition,valid:!invalid,assists:[...runAids].sort().join(',')});
      history=history.slice(-10);
      saved=write(historyKey,history)&&saved;
    }
    sound(record?'best':'finish');
    const unit=KPH,label=' km/h';
    // The time counts up over 0.6 s (frame, below); the element's own text is
    // the final time from the first frame, so its box never changes.
    const time=get('time');
    time.textContent=formatTime(total);
    counting=calm?.matches?null:{to:total,t:0};
    screens.finished.classList.toggle('rolling',!!counting);
    time.dataset.show=counting?formatTime(0):time.textContent;
    time.classList.toggle('record',record);
    // The summary pairs a single comparison with the earned medal.
    const strap=[],chips=[];
    const won=counts?medalFor(total):null,next=counts?nextTier(total):null;
    // Lane 4 and anything else reads finished runs here (Tools/results.js).
    if(!practising&&complete)recordResult(store,{run:run.base??run.id,category:run.category??'',date,time:+total.toFixed(3),counted:counts,record,
      medal:won?.id??null,sectors:stage?null:sectors.map(t=>+t.toFixed(3)),hits:impacts,light:game.lightName?.()??settings.light},{daily:run.day??null});
    if(practising&&!invalid)strap.push('<span class="tag muted">Practice</span>');
    else if(invalid){
      const limit=Math.floor(budget)*RULES.penalty;
      const limitedRecoveries=recoveries-towUnits/recoverHits;
      const events=`${impacts} hit${impacts===1?'':'s'} · ${limitedRecoveries} recover${limitedRecoveries===1?'y':'ies'}`;
      strap.push(`<span class="tag behind">Not counted<span id="trial-events" hidden>${events}</span><span id="trial-charge">Penalty +${(budgetHits()*RULES.penalty).toFixed(1)} s · limit ${limit.toFixed(1)} s</span><span id="trial-basis">Run time excludes hit and recovery fees</span></span>`);
    }
    else if(record)strap.push('<span class="tag ahead">New best'+(previous?`<span>${signed(total-previous.at(-1))}</span>`:'')+'</span>');
    else if(previous)strap.push(`<span class="vs ${tone(total-previous.at(-1))}">${signed(total-previous.at(-1))}<span>${formatTime(previous.at(-1))}</span></span>`);
    if(next)chips.push(`<span class="next-medal ${next.id}">${(total-next.time).toFixed(1)} s<span>to ${next.name}</span></span>`);
    const goalBox=get('target-box');
    goalBox.hidden=!(goal&&counts&&run.id==='full'&&goal!==next?.time);
    if(!goalBox.hidden){
      get('target-diff').className='target-diff '+tone(total-goal);
      get('target-diff').textContent=signed(total-goal);
    }
    if(!saved)chips.push('<span class="muted">Not saved</span>');
    if(runAids.has('autobrake'))chips.push('<span class="muted">Auto brake · not posted</span>');
    else if(runAids.size&&run.id!=='full'&&run.category&&counts)chips.push('<span class="muted">Assisted · not posted</span>');
    for(const node of [get('time'),get('details')]){
      if(invalid)node.setAttribute('aria-describedby','trial-events trial-charge trial-basis');
      else node.removeAttribute('aria-describedby');
    }
    get('verdict').innerHTML=strap.join('')+(won?bigMedal(won):'')+(chips.length?`<span class="chips">${chips.join('')}</span>`:'');
    // Sectors as three columns, each under a bar in its colour, with the
    // difference to that colour's reference (sectorCompare). Untimed sectors
    // (a practice start part-way) are left out.
    get('table').classList.toggle('single',stage);
    get('table').innerHTML=sectors.map((t,i)=>{
      if(!Number.isFinite(t))return '';
      const diff=compared[i].diff==null?'':signed(compared[i].diff);
      const n=stage?index:i;
      return `<div><i class="chip ${tones[i]}">S${n+1}</i><span>${spans[n].name}</span><b>${formatTime(t)}</b><em class="${tones[i]}">${diff}</em></div>`;
    }).join('');
    // A late practice start can reach the line with no timed sectors.
    get('details').hidden=!pen&&!get('table').childElementCount;
    const rescuePen=recoveryUnits*RULES.penalty;
    get('walls').textContent=String(impacts);
    get('walls-pen').textContent=pen>rescuePen?'+'+(pen-rescuePen).toFixed(1):'';
    get('recovery-box').hidden=!recoveries;
    get('recoveries').textContent=String(recoveries);
    get('recovery-pen').textContent=recoveries?'+'+rescuePen.toFixed(1):'';
    const possible=predict(0,0,bestSectors);
    const box=get('possible');
    box.hidden=stage||!(possible&&!practising&&best&&ms(possible)<=ms(best.at(-1))-50);
    if(!box.hidden)box.querySelector('b').textContent=formatTime(possible);
    get('top-speed').innerHTML=Math.round(top*unit)+`<small>${label}</small>`;
    get('average').innerHTML=Math.round((index>=0?spans[index].to-spans[index].from:course.finish-from)/raw*unit)+`<small>${label}</small>`;
    renderRank(counts?history[history.length-1]:null);
    // Every finished run, for the driver's profile (Tools/garage.js) and other listeners.
    // Modes lane: the full course is 'trial' (medals, best); a stage, the daily or
    // the reverse course keeps its own results under its run id. `course` marks a
    // run over the whole road, which adds to the run totals.
    const summary={mode:practising?'practice':run.id==='full'?'trial':run.id,course:!run.stage&&!stage,time:total,raw,counts,valid:!invalid,record,
      clean:counts&&impacts===0&&recoveries===0,impacts,recoveries,sector:stage?index+1:null,medal:run.id==='full'&&!runAids.has('autobrake')?won?.id??null:null,date,
      // Feel lane: the run's assists; automatic braking earns no medal (Tools/profile.js).
      assists:[...runAids].sort().join(',')};
    for(const f of runListeners)try{f(summary);}catch(e){console.warn(e);}
    if(!practising&&complete&&!introDone){introDone=true;try{store?.setItem(introKey,'1');}catch{}}
    const device=touch?'touch':root.dataset.input==='pad'?'pad':'keyboard',assists=[...runAids].sort().join(',');
    // Only dry runs go to the board until it has a wet category (lane 3 keys on `condition`).
    // Feel lane: automatic braking keeps a run off every board; other assists post
    // to the full-course board with their tag.
    if(ranked&&!wet&&run.id==='full'){
      const t=ms(total),[a,b]=durationsOf(thirds).map(ms);
      if(!runAids.has('autobrake'))board.offer({ms:t,sectors:[a,b,t-a-b],device,condition,assists});
    }
    // Other runs post to their own boards (Tools/leaderboard/worker.js categories).
    // Wet runs and Contact rooms stay off these boards too (weather and multiplayer lanes).
    // Category boards carry no assist tag, so any assisted run stays off them (feel lane).
    else if(ranked&&!wet&&run.category&&!assists)board.offer({category:run.category,ms:ms(total),device});
    get('lights').classList.add('off');
    get('pen').classList.add('off');
    details(false);
    show('finished');
  }
  // "3rd of 10" among valid stored runs.
  function renderRank(run){
    const valid=history.filter(r=>r.valid!==false);
    const box=get('rank-box');
    box.hidden=!run||valid.length<2;
    if(box.hidden)return;
    const sorted=valid.map(r=>r.time).sort((a,b)=>a-b);
    get('rank').textContent=`${ordinal(sorted.indexOf(run.time)+1)} of ${valid.length}`;
  }

  // ---- Every frame, paused or not ------------------------------------------------------
  const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
  function orbit(dt,p,camera){
    orbitClock+=dt;
    const t=orbitClock,ending=state==='finished';
    // Angle from straight ahead towards the car's left, the side with the
    // other carriageway, so the camera stays over the road.
    // A front three-quarter view leaves the right side for the menu.
    // Wide tables retain their separate rear view.
    const table=state==='menu'&&(overlay==='credits'||overlay==='board'||(overlay==='runs'&&history.length>0));
    const {angle,radius,height,offset,fov:finishFov,forward=0,left=0,aimY=.55}=ending?
      finishPose(t,camera.aspect):added[overlay]?.pose?.(t,camera.aspect)??titlePose(t,camera.aspect,table,overlay==='runs');
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const dx=Math.cos(angle),dl=Math.sin(angle);
    // Forward is (c, s) and left is (s, -c) in Three's x/z.
    // The Garage can orbit a part of the car, e.g. the front rim.
    const cx=p.x+forward*c+left*s,cz=p.y+forward*s-left*c;
    const x=cx+radius*(dx*c+dl*s),z=cz+radius*(dx*s-dl*c),y=p.z+height;
    // The opening and tables reserve opposite sides for their text.
    const vx=cx-x,vz=cz-z,len=Math.hypot(vx,vz)||1;
    const shift=touch&&!ending&&camera.aspect<1?0:radius*offset;
    const aim=[cx+vz/len*shift,p.z+aimY,cz-vx/len*shift];
    if(!blend)blend={from:camera.position.clone(),aim:aim.slice(),t:0};
    blend.t+=dt;
    // Cut to a car-relative pose at the line. Blending from a fixed point
    // on the track leaves the moving car behind scenery on the first beat.
    const k=ending?1:ease(blend.t/.01);
    camera.position.set(blend.from.x+(x-blend.from.x)*k,blend.from.y+(y-blend.from.y)*k,blend.from.z+(z-blend.from.z)*k);
    camera.lookAt(aim[0],aim[1],aim[2]);
    // Retain the same horizontal composition as the 16:9 title on narrower
    // panes. Widen only the vertical angle, without stretching the image.
    const fov=ending?finishFov:added[overlay]?.fov?added[overlay].fov(camera.aspect):camera.aspect>=16/9?38:
      Math.min(68,360/Math.PI*Math.atan(Math.tan(19*Math.PI/180)*16/9/camera.aspect));
    if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
  }
  // The roadside replay pans past the centre posts. Raise the eye and
  // preserve its yaw and the horizontal space reserved for the time sheet.
  function frameFinish(camera,p){
    const eye=camera.position;
    const dx=p.x+1.15*Math.cos(p.yaw)-eye.x,dz=p.y+1.15*Math.sin(p.yaw)-eye.z;
    const distance=Math.hypot(dx,dz);
    const lift=Math.min(3.1,distance*.26);
    eye.y+=lift;
    const shift=Math.tan(camera.fov*Math.PI/360)*camera.aspect*.36;
    camera.lookAt(eye.x+dx+dz*shift,p.z+.68,eye.z+dz-dx*shift);
    camera.fov*=.89;
    camera.updateProjectionMatrix();
    game.replay.eye.copy(eye);
  }
  const tach=installTach(),fill=get('fill'),cursor=get('position'),mark=get('ghostmark');
  let lastProgress=-1,lastGhost=-1;
  function frame(dt,p,camera,inspecting){
    if((state==='countdown'||state==='running'||state==='paused')&&game.condition?.()==='wet')runWet=true;
    if(!applied){
      applied=true;
      applySettings(settings,game);
      if(run.light)game.light?.(run.light);
      if(game.mode)lastMode=game.mode();
      if(orbitMenu&&game.mode&&state==='menu')game.mode(0);
    }
    // A screen always has a focused word: the title's words appear with the
    // first drawn frame, and the title comes back from a benchmark while the
    // interface is still hidden.
    if(document.body.dataset.ready){
      const v=visible();
      if(!v||root.contains(document.activeElement)||document.body.hasAttribute('data-touch-setup'))unfocused=0;
      else if(++unfocused>2){unfocused=0;open(v);}
    }
    pollPad(dt);
    if(lessonOn&&(state==='running'||state==='countdown'||state==='paused'))lessonFrame(dt,p);
    if(state==='finished')resultsAge+=dt;
    if(counting){
      counting.t+=dt;
      const k=Math.min(1,counting.t/.6),done=k>=1;
      get('time').dataset.show=(counting.fmt??formatTime)(done?counting.to:counting.to*(1-(1-k)**3));
      if(done){counting=null;screens.finished.classList.remove('rolling');}
    }
    if(mouseIdle>0&&(mouseIdle-=dt)<=0)delete document.body.dataset.mouse;
    if(photoPending){photoPending=false;queueMicrotask(capture);}
    // Keep the stored time of day in step with the L key.
    if(game.isDay&&!params.has('heading')&&!run.light&&(applyTimer+=dt)>.5){
      applyTimer=0;
      const light=game.lightName?.()??(game.isDay()?'day':'dusk');
      if(light!==settings.light){settings.light=light;saveSettings(settings,store);}
    }
    const cockpit=game.mode?.()===1;
    const cameraName=cockpit?'cockpit':'chase';
    if(document.body.dataset.camera!==cameraName)document.body.dataset.camera=cameraName;
    if(state==='running'||state==='countdown'||state==='paused'){
      const a=session?.sector?session.entry:first,b=session?.sector?session.exit:course.finish;
      const progress=Math.max(0,Math.min(1,(p.s-a)/(b-a)));
      const step=Math.round(progress*1000);
      if(step!==lastProgress){
        lastProgress=step;
        fill.style.transform=`scaleX(${step/1000})`;
        cursor.setAttribute('transform',`translate(${trackX(step/1000)} 0)`);
      }
      const lead=state!=='countdown'&&!practice?game.ghost?.at?.(Math.max(0,game.runClock?.()??game.drive?.clock??0)):null;
      const ghostStep=lead?Math.round(Math.max(0,Math.min(1,(lead.s-a)/(b-a)))*1000):-1;
      if(ghostStep!==lastGhost){
        mark.toggleAttribute('hidden',!lead);
        if(lead)mark.setAttribute('transform',`translate(${trackX(ghostStep/1000)} 0)`);
        lastGhost=ghostStep;
      }
      if(!cockpit){
        map?.update(p,lead);
        tach(game.motor?.rpm,p.limiter);
      }
    }
    if(!inspecting&&(state==='menu'&&orbitMenu||state==='finished'&&orbitEnd))orbit(dt,p,camera);
  }
  // Throttle for the engine while the car is held on the grid.
  function rev(pad=0){
    return Math.max(pad||0,held.has('KeyW')||held.has('ArrowUp')?1:0);
  }
  menu();
  // Menu items are display:none until the first draw. Focus before its paint,
  // even when the next animation frame takes seconds on a slow renderer.
  if(!document.body.dataset.ready){
    const ready=new MutationObserver(()=>{
      ready.disconnect();
      if(visible()==='menu'&&!root.contains(document.activeElement))focusOn(get('start'));
      if(visible()==='menu')board.probe();
    });
    ready.observe(document.body,{attributes:true,attributeFilter:['data-ready']});
  }
  return {performanceFrame,pauseForGraphics:autoPause,
    graphicsReady(){
      if(state==='paused'&&overlay==='settings')leave();
      if(visible()&&!root.contains(document.activeElement))focusOn(actions[0]);
    },
    get state(){return state;},get remaining(){return remaining;},get view(){return visible();},
    // Start lights for the gantry: 1 to 5 red, -1 green, 0 off.
    get lights(){
      if(state==='countdown'||state==='paused'&&prior==='countdown')return pending?0:lightCount();
      return (state==='running'||state==='paused')&&green>0?-1:0;
    },
    roomPanel:screens.rooms,
    roomWord:(id,art,label)=>word('peer-'+id,art,label).replace('id="trial-peer-','id="peer-'),
    roomOpen(){if(visible()!=='rooms')enter('rooms');},
    roomBack:leave,
    roomLabels(active){
      for(const id of ['online','online-pause'])get(id).querySelector('.lab').textContent=active?'Race room':'Multiplayer';
      get('retry').querySelector('span:not(.ico)').textContent=active?'Race room':'Retry';
    },
    // force: the room changed phase (connecting, lobby, race, over, podium): light its next step again.
    roomFocus(id,force=false){
      if(visible()!=='rooms')return;
      actions=listActions('rooms').filter(el=>!el.closest('[hidden]')&&!el.disabled);
      if(force||!actions.includes(current())||current()===actions[0]&&current()?.matches('.field'))focusOn(actions.find(el=>el.id==='peer-'+id)??actions[0]);
    },
    relabel:()=>updateLabels(padId),
    game,tick,frame,frameFinish,rev,towBlocked,retry:externalRetry,roomStart:()=>retry(false,true),menu,settings,
    enter:(name,focusId)=>enter(name,null,focusId),leave,refresh(){const v=visible();if(v==='menu')renderTitle();if(v)actions=listActions(v);},icon,labelButtons:el=>labelButtons(el),get input(){return root.dataset.input||'';},touch,
    // Another module's screen (Tools/replay-screen.js over the results and the
    // pause menu, Tools/garage.js over the title, Tools/controls-b.js stacked
    // over Settings; Esc and the pad's B go back). One spec object:
    //   element  a .screen section (required)
    //   focus    the item id focused on open
    //   menu     {id, art, label, after, icon}: a word on the title's list after `after`
    //   pose(t,aspect), fov(aspect)   the title camera while it is open
    //   horizontal(item,x,repeating)  left and right
    //   prompts(item)                 a prompt set ('settings', 'actions', 'navigate'...)
    //   prompt(item)                  or the prompt bar's own HTML ('' hides it)
    //   keys(e), pad(pad,input,dt), back()   take input before the menus (return true)
    //   render()                      on every open
    // Returns {open(focusId), back, focus, refresh}.
    addScreen,
    // Open an added screen on top of the current one (focus returns there on Back).
    openScreen:(name,focusId)=>enter(name,current()?.id,focusId),
    back:leave,
    refocus(){const v=visible();if(!v)return;actions=listActions(v);if(!actions.includes(current()))focusOn(actions[0]);prompts(v);},
    // A screen listening for a key or button to bind takes it before the menus.
    setCapture(fn){keyCapture=fn||null;},
    // Each finished run: {mode:'trial'|'practice'|'sector'|<run id>, time, counts, clean, medal, record, ...}.
    onRun(f){runListeners.add(f);return ()=>runListeners.delete(f);},
    sound:name=>sound(name)};
}
