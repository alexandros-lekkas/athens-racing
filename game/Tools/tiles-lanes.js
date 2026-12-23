// Tiles with cockpit on the screens other lanes hand-wrote (feel, replay,
// mobile, perf; rooms, rivals, modes, garage and controls style themselves).
// Keyed on their own selectors, written from the tokens in Tools/interface.js,
// so their screens match once those lanes merge. Every rule is inert while its element is absent.
//
// Their CSS uses `font:` shorthands with their own sizes; these rules set
// font-family, -style, -weight and tracking as longhands so desktop rem sizes
// and phone px floors stay theirs. No transform on hover, focus or press: their
// slides and pops become fades (tl-in, tl-out), their skews and slanted
// clip-paths go. One focused item fills red (--t-on); rows (their settings-like
// lists) take the settings anatomy: a quiet fill, a red rim and a red label.
// Notes on what CSS cannot fix: .scratch/lanes/interface/lanes-restyle.md.
const S='#trial#trial#trial';
const D='html:not([data-touch]) #trial#trial#trial';
const T='html[data-touch] #trial#trial#trial';
// Elements the lanes append to <body> (or to #trial-hud): doubled ids outrank theirs.
const B='html body';

// Shared declarations.
const fade='transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease),opacity var(--t-d) var(--t-ease)';
// No transform here: some of their panels centre themselves with translateX(-50%).
const tile=`border:0;border-radius:var(--t-r);clip-path:none;background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);${fade}`;
const on='background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)';
const hud='border:0;border-radius:var(--t-hr);clip-path:none;background:var(--t-hud);box-shadow:var(--t-tb);color:#fff;-webkit-backdrop-filter:none;backdrop-filter:none';
const label='font-family:var(--t-ui);font-style:normal;font-weight:700;text-transform:uppercase;letter-spacing:var(--t-tls);text-shadow:none';
const quiet='font-family:var(--t-ui);font-style:normal;font-weight:500;text-transform:none;letter-spacing:var(--t-uls);text-shadow:none';
const num='font-family:var(--t-num);font-style:normal;font-weight:var(--t-numw);letter-spacing:0;text-shadow:none';
const cap='border:0;border-radius:var(--t-kr);clip-path:none;background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb),0 .14rem 0 rgba(0,0,0,.35);font-family:var(--t-ui);font-style:normal;font-weight:700;text-transform:uppercase;letter-spacing:var(--t-uls);text-shadow:none';
const padBtn='border:0;background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb),0 .14rem 0 rgba(0,0,0,.35);font-family:var(--t-ui);font-style:normal;font-weight:800;text-shadow:none';
const rowOn='background:var(--t-segbg);box-shadow:inset 0 0 0 1px var(--t-red);color:#fff';

const motion=`
@keyframes tl-in{from{opacity:0}to{opacity:1}}
@keyframes tl-out{to{opacity:0}}
@keyframes tl-pulse{to{opacity:.55}}
@keyframes tl-no{50%{box-shadow:0 0 1.4rem var(--t-red-glow)}}
`;

// ---- Feel: the lesson plates (Tools/lesson-a.js). ----
const feel=`
/* The lesson's in-race plates (#la, #la-skip in #trial): HUD chips, no slant; the live step fills red. */
${B} #la#la .p{${hud};padding:0 2.2em;transition:opacity var(--t-d) var(--t-ease)}
${B} #la#la .w{${label}}
${B} #la#la .x{${quiet};color:rgba(255,255,255,.72)}
${B} #la#la .p[data-tone=hot]{${on}}
${B} #la#la .p[data-tone=hot] .w{text-shadow:none}
${B} #la#la .p[data-tone=done]{box-shadow:var(--t-tb)}
${B} #la#la .ok{background:#fff;color:var(--t-red)}
${B} #la#la .bars i{transform:none;border-radius:.15em}
${B} #la#la .p.in,${B} #la#la .p[data-tone=hot].in,${B} #la#la .p[data-tone=done] .ok{animation:tl-in var(--t-d) var(--t-ease) both}
${B} #la#la .p[data-tone=hot] .g>*{animation:tl-pulse .5s ease-in-out infinite alternate}
${B} :is(#la#la,#la-skip#la-skip) .cap{${cap}}
${B} :is(#la#la,#la-skip#la-skip) .mold{${padBtn}}
${B} #la#la .tb{${label};border-color:rgba(255,255,255,.28);background:var(--t-kbg)}
${B} #la-skip#la-skip{${label};letter-spacing:var(--t-uls);color:rgba(255,255,255,.72)}
${B} #la-skip#la-skip .fill{background:var(--t-red)}
html[data-touch] body #la-skip#la-skip{${hud};border-radius:var(--t-r)}
@media (prefers-reduced-motion:reduce){${B} #la#la *,${B} #la#la .p{animation:none!important}}
`;

// ---- Replay: the transport bar (Tools/replay-screen.js) and the board's race-this-ghost button. ----
const replay=`
${S} #trial-replay-screen .rp-bar{${label};transform:none;animation:tl-in var(--t-d) var(--t-ease) both;transition:opacity var(--t-d) var(--t-ease)}
${S} #trial-replay-screen:is([data-ui=receded],[data-ui=hidden]) .rp-bar{transform:none}
${S} #trial-replay-screen .rp-plate{${tile};background:var(--t-panel);-webkit-backdrop-filter:none;backdrop-filter:none}
${S} #trial-replay-screen .rp-bar .item{clip-path:none;margin:.5rem .25rem;height:auto;border-radius:calc(var(--t-r)*.8);background:none;color:var(--t-tfg);box-shadow:none;${fade}}
${S} #trial-replay-screen .rp-bar .item .ic{color:var(--t-icon)}
${S} #trial-replay-screen .rp-bar .item:hover,${S} #trial-replay-screen.kbnav .rp-bar .item:focus{${on}}
${S} #trial-replay-screen .rp-bar .item:hover .ic,${S} #trial-replay-screen.kbnav .rp-bar .item:focus .ic{color:var(--t-onicon)}
${D} #trial-replay-screen .rp-bar .rp-play{background:var(--t-tile);box-shadow:var(--t-tb);margin-left:.5rem}
${D} #trial-replay-screen .rp-bar .rp-play:hover,${D} #trial-replay-screen.kbnav .rp-bar .rp-play:focus{${on}}
${S} #trial-replay-screen .rp-bar .rp-play .ic{filter:none}
${T} #trial-replay-screen .rp-bar .rp-play{${on};clip-path:none}
${T} #trial-replay-screen .rp-bar .rp-play .ic{color:#fff}
${T} #trial-replay-screen .rp-bar .item:active{${on}}
${S} #trial-replay-screen .rp-fill{background:#fff}
${S} #trial-replay-screen .rp-rail{background:var(--t-segbg)}
${S} :is(#trial-replay-screen .rp-sec,#trial-replay-screen .rp-hit,#trial-replay-screen .rp-head){transform:translate(-50%,-50%);border-radius:.15rem}
${S} #trial-replay-screen .rp-hit{background:var(--t-red)}
${S} #trial-replay-screen .rp-clock{clip-path:none;border-radius:var(--t-kr);background:var(--t-kbg);box-shadow:var(--t-kb);${num};color:#fff}
${S} #trial-replay-screen .rp-total{${num};color:rgba(255,255,255,.6)}
${S} #trial-replay-screen .rp-chips::before{transform:none;background:var(--t-line)}
${S} #trial-replay-screen[data-slow] .rp-rate{color:var(--t-red-hi)}
${S} #trial-replay-screen .sh{${padBtn}}
${S} #trial-replay-screen .kc,${S} #trial-replay-screen .rp-play .kc{${cap}}
${S} #trial-replay-screen .rp-hair i{background:var(--t-red)}
/* The board: the ghost button on a row is a small tile, red when focused. */
${S} .board li .race{border-radius:var(--t-kr);background:var(--t-kbg);box-shadow:var(--t-kb);color:var(--t-icon);${fade}}
${S} .board li .race:focus{${on}}
`;


// ---- Rivals (Tools/race.js, HUD climb), modes (Tools/mode-select.js, Tools/race-setup.js) style themselves. ----

// ---- Mobile: touch setup, the rotate prompt, the lost-context cover (all on <body>), the footer band. ----
const mobile=`
${B} #touch-setup#touch-setup{background:var(--t-scrim2);${label}}
@media(orientation:portrait){${B} #touch-setup#touch-setup{padding-top:calc(66px + env(safe-area-inset-top))}}
${B} #touch-setup#touch-setup h2{${label};letter-spacing:var(--t-dls)}
${B} #touch-setup#touch-setup button{${tile};${label}}
${B} #touch-setup#touch-setup button svg{color:var(--t-icon)}
${B} #touch-setup#touch-setup button[aria-checked=true]{color:#fff;background:#34363d;box-shadow:inset 0 0 0 1px rgba(255,255,255,.42)}
${B} #touch-setup#touch-setup button:focus-visible,${B} #touch-setup#touch-setup button:active{${on}}
/* The chosen steering stays white on grey, also in focus: red is Done alone. */
${B} #touch-setup#touch-setup button[aria-checked=true]:focus-visible:not(:active){background:#34363d;box-shadow:inset 0 0 0 2px var(--t-red-hi)}
${B} #touch-setup#touch-setup button:is(:focus-visible,:active,[aria-checked=true]) svg{color:#fff}
${B} #touch-setup#touch-setup .note{${quiet};color:var(--t-red-hi)}
${B} #touch-setup#touch-setup .row{${tile};padding-left:14px}
${B} #touch-setup#touch-setup .row button{background:var(--t-segbg);box-shadow:none;border-radius:var(--t-sr)}
${B} #touch-setup#touch-setup .row button:active{${on}}
${B} #touch-setup#touch-setup .pips i{transform:none;border-radius:2px;background:rgba(255,255,255,.18)}
${B} #touch-setup#touch-setup .pips i.on{background:var(--t-tfg)}
${B} #touch-setup#touch-setup :is(.done,.finish){${on}}
${B} #touch-setup#touch-setup.moving{background:rgba(0,0,0,.32)}
${B} #touch-rotate#touch-rotate{background:rgba(4,4,6,.95);${label}}
${B} #touch-rotate#touch-rotate button{clip-path:none;border-radius:var(--t-r);${label};${fade}}
${B} #touch-rotate#touch-rotate .full{${on}}
${B} #touch-rotate#touch-rotate .stay{background:none;box-shadow:none;color:rgba(255,255,255,.72)}
${B} #touch-rotate#touch-rotate button:active{${on}}
${B} #touch-rotate#touch-rotate .phone .arc{stroke:var(--t-red)}
${B} #gl-lost#gl-lost{background:#0d0e11;${label};letter-spacing:var(--t-uls)}
${B} #gl-lost#gl-lost button{${on};border-radius:var(--t-r);${label}}
${T} .screen .acts{background:#08080a;box-shadow:0 -8px 0 #08080a}
`;

// ---- Perf: the one-line note when a Graphics or Resolution change is undone (inline style: !important). ----
const perf=`
${B} #change-note#change-note{background:var(--t-hud)!important;border-radius:var(--t-hr)!important;box-shadow:var(--t-tb)!important;padding:.7em 1.2em!important;
 font:600 14px/1.2 var(--t-ui)!important;letter-spacing:var(--t-uls)!important;text-transform:uppercase!important;transition:opacity var(--t-d) var(--t-ease)!important}
`;

export const tilesLanesCss=motion+feel+replay+mobile+perf;
