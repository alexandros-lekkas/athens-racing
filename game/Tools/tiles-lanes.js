// Tiles with cockpit on the screens other lanes hand-wrote (garage and wheels,
// feel, replay, mobile, perf; rooms, rivals and modes now style themselves). Keyed on their own
// selectors, written from the tokens in Tools/interface.js, so their screens
// match once those lanes merge. Every rule is inert while its element is absent.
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

// ---- Garage and wheels (Tools/garage.js on lane/garage and lane/wheels: same selectors). ----
const garage=`
${S} #trial-garage{background:var(--t-scrim)}
${T} #trial-gxgoals{background:var(--t-scrim2)}
${D} #trial-gxgoals{background:linear-gradient(270deg,rgba(0,0,0,.82),rgba(0,0,0,.25) 45%,transparent)}
${S} #trial-garage .gx-card{${tile};color:#fff}
${D} #trial-garage .gx-card{right:4.8rem;top:4.32rem;padding:2rem 2.4rem}
${S} #trial-garage .gx-card:focus{${on}}
${S} #trial-garage .gx-card::after{display:none}
${S} :is(#trial-garage,#trial-gxgoals) .gx-who{${label};letter-spacing:var(--t-dls)}
${S} :is(#trial-garage,#trial-gxgoals) .gx-best{${num}}
${S} :is(#trial-garage,#trial-gxgoals) .gx-best .none{color:rgba(255,255,255,.45)}
${S} :is(#trial-garage,#trial-gxgoals) .gx-stats{${quiet};color:rgba(255,255,255,.72)}
${S} :is(#trial-garage,#trial-gxgoals) .gx-stats b{${num};color:#fff}
${S} #trial-garage .gx-goals{${label};letter-spacing:var(--t-uls);color:rgba(255,255,255,.8)}
${S} #trial-garage .gx-goals b{${num};color:#fff}
${S} #trial-garage .gx-segs i{transform:none;border-radius:.2rem;background:rgba(255,255,255,.18)}
${S} #trial-garage .gx-segs i.on{background:var(--t-red)}
${S} #trial-garage .gx-card:focus .gx-segs i.on{background:#fff}
${S} #trial-garage .gx-card:focus :is(.gx-stats,.gx-goals,.gx-best .none){color:rgba(255,255,255,.9)}
/* The strip of choices: tiles; the chosen one rimmed white, red when the strip has focus. Nothing scales or slides. */
${S} #trial-garage .gx-track{transition:none}
${S} #trial-garage .gx-chip{transform:none;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);opacity:.85;${fade}}
${S} #trial-garage .gx-chip.cur{transform:none;opacity:1;box-shadow:inset 0 0 0 .2rem #fff}
${S} #trial-garage .gx-strip:focus-within .gx-chip.cur{box-shadow:var(--t-onb),inset 0 0 0 .2rem var(--t-red),var(--t-onsh)}
${S} #trial-garage .gx-chip::after{display:none}
${S} #trial-garage .sw.paint{transform:none;border-radius:.4rem}
${S} #trial-garage .sw.tint{clip-path:none;border-radius:.4rem}
${S} #trial-garage .gx-chip .gx-lock{background:var(--t-kbg);fill:var(--t-red);box-shadow:var(--t-kb)}
${S} #trial-garage .gx-label{${label};text-shadow:0 .1rem .5rem rgba(0,0,0,.6)}
${S} #trial-garage .gx-label .why,${S} #trial-garage .gx-label .why small{${quiet};color:rgba(255,255,255,.78)}
${S} #trial-garage .gx-label .why .ic{color:var(--t-red)}
${S} #trial-garage .gx-strip.bad :is(.gx-label,.gx-label .why){color:var(--t-red-hi)}
${S} #trial-garage .gx-strip:focus .gx-plate,${S} #trial-garage .gx-plate:focus-within{box-shadow:inset 0 0 0 .3rem #202226,0 0 0 .3rem var(--t-red),var(--t-onsh)}
${S} #trial-garage .gx-plate input{caret-color:var(--t-red)}
/* The parts dock: a panel of tab tiles; the open tab fills red while the dock has focus. */
${S} #trial-garage .gx-dock,${S} #trial-garage .gx-dock:focus{${tile};padding:.5rem;gap:.3rem}
${T} #trial-garage .gx-dock{padding:4px;gap:2px}
${S} #trial-garage .gx-tab{${label};color:var(--t-segfg);border-radius:var(--t-sr);${fade}}
${S} #trial-garage .gx-tab:hover,${S} #trial-garage .gx-tab.on{color:#fff}
${S} #trial-garage .gx-tab.on{background:var(--t-segbg)}
${S} #trial-garage .gx-dock:focus .gx-tab.on{${on}}
${S} #trial-garage .gx-tab.on::after{display:none}
${S} #trial-garage .gx-tab.sub::before{transform:none;border-radius:.2rem}
${S} #trial-garage .gx-btn{${cap}}
${S} #trial-garage .gx-btn::before{font-family:var(--t-ui)}
/* Back: a prompt on the desktop (bottom left, as #trial-prompts), a tile on the phone. */
${D} :is(#trial-garage,#trial-gxgoals) .gx-back{left:4.8rem;bottom:3.12rem;height:auto;padding:0;font:600 1.62rem/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);
 color:rgba(255,255,255,.86);text-shadow:0 .1rem .5rem rgba(0,0,0,.5)}
${D} :is(#trial-garage,#trial-gxgoals) .gx-back:hover{color:#fff;text-decoration:none}
${T} :is(#trial-garage,#trial-gxgoals) .gx-back{${tile};${label};padding:0 14px 0 8px}
${T} :is(#trial-garage,#trial-gxgoals) .gx-back:active{${on}}
${T} .gx-back .gx-chev{fill:var(--t-red)}
${T} .gx-back:active .gx-chev{fill:#fff}
/* Goals: one panel of rows. */
${D} #trial-gxgoals .gx-panel{right:4.8rem;top:4.32rem;bottom:8.4rem;width:58rem;padding:2.4rem 2.4rem 2rem;${tile}}
${T} #trial-gxgoals .gx-panel{clip-path:none}
${S} #trial-gxgoals .gx-list{gap:0}
${S} #trial-gxgoals .gx-goal{clip-path:none;border-radius:var(--t-sr);background:none;box-shadow:inset 0 -1px var(--t-line);color:rgba(255,255,255,.7);${fade}}
${S} #trial-gxgoals .gx-goal.done{color:#fff}
${S} #trial-gxgoals .gx-goal:focus{${rowOn}}
${S} #trial-gxgoals .gx-goal:focus .n{color:var(--t-red-hi)}
${S} #trial-gxgoals .gx-goal:focus::before{display:none}
${S} #trial-gxgoals .gx-goal .n{${label}}
${S} #trial-gxgoals .gx-goal .p{${num};color:rgba(255,255,255,.72)}
${S} #trial-gxgoals .gx-goal .st{fill:var(--t-red)}
${S} #trial-gxgoals .gx-goal:not(.done) .st{fill:rgba(255,255,255,.4)}
${S} #trial-gxgoals .gx-goal::after{background:var(--t-red)}
${S} .gx-mini{transform:none;border-radius:.3rem}
${S} .gx-mini.round{border-radius:50%}
/* Unlock toasts: a tile, the icon in red; they fade, never slide. */
${S} #gx-toasts .gx-toast,${B} #gx-toasts#gx-toasts .gx-toast{${tile};color:#fff;padding:0 3rem 0 2.4rem;animation:tl-in var(--t-d) var(--t-ease) both,tl-out .3s ease-in 4.7s forwards}
${D} #gx-toasts{right:4.8rem}
${S} #gx-toasts .gx-toast .ic,${B} #gx-toasts#gx-toasts .gx-toast .ic{color:var(--t-red)}
${S} #gx-toasts .gx-toast b,${B} #gx-toasts#gx-toasts .gx-toast b{${label}}
${S} #gx-toasts .gx-toast .parts,${B} #gx-toasts#gx-toasts .gx-toast .parts{${quiet};color:rgba(255,255,255,.78)}
`;

// ---- Feel: the controller screen (Tools/controls-b.js, #trial-cb) and the lesson plates (Tools/lesson-a.js). ----
const feel=`
${S} #trial-cb::before{background:rgba(8,8,10,.88);mask-image:none;-webkit-mask-image:none;clip-path:none;border:0;box-shadow:inset -1px 0 0 rgba(255,255,255,.08)}
${S} #trial-cb .cb-rows.in-r,${S} #trial-cb .cb-rows.in-l{animation:tl-in var(--t-d) var(--t-ease) both}
/* Device tabs: one tab tile; the shown device in white over a red bar, the whole tile red when focused. */
${S} #trial-cb .cb-tabs{${tile};color:var(--t-segfg)}
${S} #trial-cb .cb-tabs:focus{${on}}
${S} #trial-cb .cb-tabs .t{${label}}
${S} #trial-cb .cb-tabs .t.on{color:#fff}
${S} #trial-cb .cb-tabs .t.on::after{transform:none;border-radius:.15rem;height:.3rem;background:var(--t-red)}
${S} #trial-cb .cb-tabs:focus .t.on::after{background:#fff}
${S} #trial-cb .cb-tabs:focus .t:not(.on){color:rgba(255,255,255,.72)}
${S} #trial-cb .cb-tabs .hint{color:var(--t-red)}
${S} #trial-cb .cb-tabs:focus .hint{color:#fff}
/* Rows: the settings anatomy. */
${S} #trial-cb .cb-row{border-radius:var(--t-sr);background:none;box-shadow:inset 0 -1px var(--t-line);${fade}}
${S} #trial-cb .cb-row:focus{${rowOn}}
${S} #trial-cb .cb-row .n{${label}}
${S} #trial-cb .cb-row:focus .n{color:var(--t-red-hi)}
${S} #trial-cb .cb-row .n em{${num};color:var(--t-red-hi)}
${S} #trial-cb .cb-row .s small{${quiet};color:rgba(255,255,255,.6)}
${S} #trial-cb .cb-row:focus .s.sel :is(.cb-cap,.cb-pb,.key,.cb-dpad){outline-color:var(--t-red)}
${S} #trial-cb .cb-row .v b{${label}}
${S} #trial-cb .cb-row .v b.need{color:var(--t-red-hi)}
${S} #trial-cb .cb-row .ar{color:var(--t-red)}
${S} #trial-cb .cb-none{${num};color:rgba(255,255,255,.45)}
${S} #trial-cb .cb-listen{border-color:var(--t-red);border-radius:var(--t-kr);background:var(--t-kbg);${label}}
${S} #trial-cb .cb-listen.no{animation:tl-no .3s ease-out}
${S} #trial-cb .cb-row.flash{animation:tl-in .6s ease-out both}
/* Key caps and pad buttons: dark, bordered, red text. */
${S} .cb-cap,${S} .cb-cap.sm{${cap}}
${S} .cb-cap.none{background:none;box-shadow:var(--t-kb)}
${S} .cb-pb{${padBtn}}
${S} #trial-cb .cb-side{border-left-color:var(--t-line)}
${S} #trial-cb .cb-fx{${quiet};color:rgba(255,255,255,.72)}
${S} #trial-cb .cb-fx .g .ic{color:var(--t-icon)}
${S} #trial-cb .cb-fx em{${num};color:var(--t-red-hi)}
${S} #trial-cb .cb-foot .act .ic{color:var(--t-icon)}
${S} #trial-cb .cb-foot .act:focus .ic{color:var(--t-onicon)}
${S} #trial-cb .cb-note{${label};letter-spacing:var(--t-uls)}
${S} #trial-cb .cb-note::before{transform:none;border-radius:.15rem;background:rgba(255,255,255,.7)}
${S} #trial-cb .cb-note.warn{color:#fff}
${S} #trial-cb .cb-note.warn::before{background:var(--t-red)}
${S} #trial-cb .cb-empty b{${label}}
${S} #trial-cb .cb-empty span,${S} #trial-cb .cb-name{${quiet};color:rgba(255,255,255,.72)}
${S} #trial-cb .cb-deg{${num}}
${S} #trial-cb .cb-meter{${label};letter-spacing:var(--t-uls);color:rgba(255,255,255,.6)}
${S} #trial-cb .cb-bar{transform:none;border-radius:.2rem;background:var(--t-segbg);box-shadow:var(--t-tb)}
${S} #trial-cb .cb-bar i,${S} #trial-cb .cb-axes i{background:var(--t-red)}
/* Wheel calibration steps. */
${S} #trial-cb .cb-step{${label};color:rgba(255,255,255,.5)}
${S} #trial-cb .cb-step .k{transform:none;border-radius:var(--t-kr);${num}}
${S} #trial-cb .cb-step .k .ic{transform:none}
${S} #trial-cb .cb-step.done{color:rgba(255,255,255,.8)}
${S} #trial-cb .cb-step.done .k{color:#fff}
${S} #trial-cb .cb-step.now{color:#fff;background:var(--t-segbg);box-shadow:inset 0 0 0 1px var(--t-red);border-radius:var(--t-sr)}
${S} #trial-cb .cb-step.now .k{background:var(--t-red)}
${S} #trial-cb .cb-step .d{${quiet}}
${S} #trial-cb .cb-step .p i{background:var(--t-red)}
${S} #trial-cb .cb-step .p i.full{background:#fff}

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
${B} #touch-setup#touch-setup h2{${label};letter-spacing:var(--t-dls)}
${B} #touch-setup#touch-setup button{${tile};${label}}
${B} #touch-setup#touch-setup button svg{color:var(--t-icon)}
${B} #touch-setup#touch-setup button:focus-visible,${B} #touch-setup#touch-setup button:active,${B} #touch-setup#touch-setup button[aria-checked=true]{${on}}
${B} #touch-setup#touch-setup button:is(:focus-visible,:active,[aria-checked=true]) svg{color:#fff}
${B} #touch-setup#touch-setup .note{${quiet};color:var(--t-red-hi)}
${B} #touch-setup#touch-setup .row{${tile};padding-left:14px}
${B} #touch-setup#touch-setup .row button{background:var(--t-segbg);box-shadow:none;border-radius:var(--t-sr)}
${B} #touch-setup#touch-setup .row button:active{${on}}
${B} #touch-setup#touch-setup .pips i{transform:none;border-radius:2px;background:rgba(255,255,255,.18)}
${B} #touch-setup#touch-setup .pips i.on{background:var(--t-red)}
${B} #touch-setup#touch-setup :is(.done,.finish){${on}}
${B} #touch-setup#touch-setup.moving{background:rgba(0,0,0,.32)}
${B} #touch-rotate#touch-rotate{background:rgba(4,4,6,.95);${label}}
${B} #touch-rotate#touch-rotate button{clip-path:none;border-radius:var(--t-r);${label};${fade}}
${B} #touch-rotate#touch-rotate .full{${on}}
${B} #touch-rotate#touch-rotate .stay{background:none;box-shadow:none;color:rgba(255,255,255,.72)}
${B} #touch-rotate#touch-rotate button:active{${on}}
${B} #touch-rotate#touch-rotate .phone .arc{stroke:var(--t-red)}
${B} #gl-lost#gl-lost{background:var(--t-scrim2);${label};letter-spacing:var(--t-uls)}
${B} #gl-lost#gl-lost button{${on};border-radius:var(--t-r);${label}}
${T} .screen .acts{background:#08080a;box-shadow:0 -8px 0 #08080a}
`;

// ---- Perf: the one-line note when a Graphics or Resolution change is undone (inline style: !important). ----
const perf=`
${B} #change-note#change-note{background:var(--t-hud)!important;border-radius:var(--t-hr)!important;box-shadow:var(--t-tb)!important;padding:.7em 1.2em!important;
 font:600 14px/1.2 var(--t-ui)!important;letter-spacing:var(--t-uls)!important;text-transform:uppercase!important;transition:opacity var(--t-d) var(--t-ease)!important}
`;

export const tilesLanesCss=motion+garage+feel+replay+mobile+perf;
