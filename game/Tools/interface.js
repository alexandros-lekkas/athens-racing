// Athens Racing interface: tiles with cockpit (the owner, 16 December). Solid
// tiles in a row or a column, a larger primary tile, an icon on every tile,
// one unmistakable focused tile (filled red, no movement: state changes are
// fades), restrained otherwise (game/docs/interface.md). Class names from Tools/trial.js never change, so
// screens other lanes add inherit the look. Injected after trial.js's own CSS;
// selectors repeat #trial to outrank the older broadcast rules.
// Units: 1 rem is 1/120 of the window's width (trial.js), so a mockup's 1cqw is 1.2rem.
import './fonts/tile-faces.js'; // registers "Tile Chakra"
const S='#trial#trial#trial';
// Desktop layout only. The phone menus (html[data-touch]) keep their flow and take the tokens.
const D='html:not([data-touch]) #trial#trial#trial';
const BACK='html[data-touch] #trial#trial#trial#trial#trial :is(#trial-back,#trial-board-back,#trial-runs-back,#trial-credits-back,#trial-modes-back,#peer-close)';
const FLAT='body:is([data-quality=potato],[data-quality=low])';

// The look's tokens: tiles with cockpit (the owner, 16 December: look B, "use
// red as the color"). Chakra Petch, uppercase with wide tracking; near-black
// tiles with a thin light border and a small radius; the Cluster instrument
// face for numerals; the game's red as the one accent, kept for focus, the
// primary action and the live value (icons and key caps are neutral). Red on a dark tile is
// 5.2:1; white on the focused fill is 4.5:1 to 5.8:1.
const tokens=`
html{
 --t-red:#ff3b2f;--t-red-hi:#ff5a4e;--t-red-fill:#e5261c;--t-red-lo:#c81e16;--t-red-glow:rgba(255,59,47,.5);
 --t-ui:"Tile Chakra","Chakra Petch",Inter,system-ui,sans-serif;--t-num:"Cluster Semi Condensed","Tile Chakra",Inter,sans-serif;--t-numw:600;
 /* Five text sizes and three text colours, on every screen (the finish time and the speed are the only larger ones):
    f1 the title, f2 a screen's name, f3 the primary action and main values, f4 labels and rows, f5 small print and key caps. */
 --t-f1:5.6rem;--t-f2:3.4rem;--t-f3:2.2rem;--t-f4:1.8rem;--t-f5:1.5rem;
 --t-tx:#f4f4f6;--t-tx2:rgba(255,255,255,.68);--t-tx3:rgba(255,255,255,.46);
 --t-disp:700 1em var(--t-ui);--t-dsz:var(--t-f1);--t-case:uppercase;--t-dls:.04em;
 --t-tf:700 1em var(--t-ui);--t-tsz:var(--t-f3);--t-tls:.06em;--t-uls:.04em;--t-kcase:uppercase;
 --t-scrim:linear-gradient(180deg,rgba(0,0,0,.6),transparent 32%,transparent 52%,rgba(0,0,0,.88));
 /* No full-screen darkening behind panels (owner: "blur behind the UI elements rather than the dark"): a light vignette at most; the panels themselves blur the scene. */
 --t-scrim2:linear-gradient(180deg,rgba(0,0,0,.62),rgba(0,0,0,.4) 14%,transparent 30%),linear-gradient(0deg,rgba(0,0,0,.72),transparent 20%),radial-gradient(ellipse 120% 100% at 50% 50%,transparent 55%,rgba(0,0,0,.32));--t-scrim3:linear-gradient(90deg,rgba(0,0,0,.34),transparent 42%);
 /* The one ground for menus: dark on the left, gone by three quarters, many steps so no edge shows. Text and rows stand on it without a panel. */
 --t-field:linear-gradient(90deg,rgba(8,9,11,.93),rgba(8,9,11,.9) 24%,rgba(8,9,11,.76) 38%,rgba(8,9,11,.5) 52%,rgba(8,9,11,.22) 65%,rgba(8,9,11,.06) 74%,transparent 80%);
 --t-r:.4rem;--t-tile:rgba(13,14,17,.92);--t-tb:inset 0 0 0 1px rgba(255,255,255,.08);--t-tfg:var(--t-tx);
 --t-icon:#c2c4c9;
 /* Focus: one flat red fill. No rim, no glow. */
 --t-on:var(--t-red-fill);--t-onfg:#fff;--t-onicon:#fff;--t-onb:inset 0 0 0 1px var(--t-red-fill);--t-onsh:0 0 0 0 transparent;
 --t-chip:transparent;--t-chipfg:var(--t-red);--t-chipr:var(--t-r);
 --t-kbg:#1b1c21;--t-kfg:#f4f4f6;--t-kb:inset 0 0 0 1px rgba(255,255,255,.22);--t-kr:var(--t-r);
 /* Panels over the scene: a light dark tint on a real backdrop blur (set backdrop-filter:var(--t-panel-filter) on the panel). Potato and Low: a flat tint, no blur. */
 --t-panel:rgba(13,14,17,.72);--t-panel-filter:blur(1.8rem) saturate(1.15) brightness(.9);--t-panel-flat:rgba(15,16,19,.93);--t-line:rgba(255,255,255,.1);--t-accent:var(--t-red);--t-accfg:#fff;
 --t-segbg:rgba(255,255,255,.08);--t-segfg:var(--t-tx2);--t-sr:.3rem;--t-swr:var(--t-r);--t-knob:.24rem;
 --t-hud:rgba(10,10,12,.9);--t-hr:var(--t-r);--t-lift:0;
 /* The only colours besides red and neutrals, muted, each with one meaning: faster or better (good), slower or worse (bad). */
 --t-good:#5fbf8a;--t-bad:#d9a54a;
 /* The spacing scale: every padding, gap and margin in the interface comes from these (owner: cleaner, one grid). */
 --t-s1:.4rem;--t-s2:.8rem;--t-s3:1.2rem;--t-s4:1.6rem;--t-s5:2.4rem;--t-s6:4.8rem;
 --t-ease:cubic-bezier(.22,.8,.24,1);--t-d:.14s;--t-d2:.14s;--t-spring:var(--t-ease)}
/* The same five sizes on a phone, in px: a phone's rem follows its short side. */
html[data-touch]{--t-f1:28px;--t-f2:22px;--t-f3:18px;--t-f4:15px;--t-f5:13px;--t-r:5px}
@media (prefers-reduced-motion:reduce){html{--t-d:0s;--t-d2:0s}}
`;

// The tile, the primary tile, a row and a column, the key cap and pad button.
const components=`
${S} .tile,${S} .tower .item{position:relative;display:flex;flex-direction:column;justify-content:flex-end;align-items:flex-start;margin:0;
 border:0;border-radius:var(--t-r);clip-path:none;background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);text-shadow:none;
 font:var(--t-tf);text-transform:var(--t-case);letter-spacing:var(--t-tls);text-align:left;white-space:nowrap;animation:none;
 transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${S} .tower .item:not(:focus):not(:focus-within),${S} .act:not(:focus):not(:focus-within){transition:none}
${S} .tower .item::before,${S} .tower .item::after,${S} .tower::before{content:none;display:none}
${S} .tower .item .lab{font:inherit;font-size:var(--t-tsz);line-height:1;letter-spacing:inherit;color:inherit;text-transform:inherit;padding:0;margin:0}
${S} .tower .item .sub{display:block;margin-top:.6rem;font:500 var(--t-f5)/1.1 var(--t-ui);letter-spacing:0;text-transform:none;color:inherit;opacity:.72}
${S} .tower .item .ico{position:absolute;display:block;width:auto;margin:0;color:var(--t-icon);transition:color var(--t-d) var(--t-ease)}
${S} .tower .item .ico .ic{width:1em;height:1em}
${S} .tower .item .go,${S} .tower .item .num:empty{display:none!important}
${S} .tower .item:is(:focus,:focus-within),${S} .tile.on{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} .tower .item:is(:focus,:focus-within) .lab{color:inherit}
${S} .tower .item:is(:focus,:focus-within) .ico{color:var(--t-onicon)}
${S} .tower .item:is(:focus,:focus-within) .lab{font-size:var(--t-tsz);font-weight:inherit;letter-spacing:inherit}
${S} :is(.tower .item,.act,.tile){transform:none!important}
${S} .tower .item:active{filter:brightness(.92)}
${S} .tower .item:disabled{opacity:.45}

/* Panel over the scene: tint on a backdrop blur, flat on Potato and Low. */
${S} .t-panel{background:var(--t-panel);-webkit-backdrop-filter:var(--t-panel-filter);backdrop-filter:var(--t-panel-filter);box-shadow:var(--t-tb);border-radius:var(--t-r)}

/* A list in a panel is one surface: its rows carry no box of their own, only the focused one is filled. */
${S} .t-panel .tower .item:not(:focus,:focus-within){background:none;box-shadow:none}

/* Key caps and pad buttons. */
${S} .cap{display:inline-grid;place-items:center;flex:none;min-width:2.9rem;height:2.9rem;padding:0 .9rem;border-radius:var(--t-kr);clip-path:none;
 background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb);font:700 var(--t-f5)/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);font-style:normal;text-shadow:none}
${S} .key,${S} .key[data-button]{display:inline-grid;place-items:center;flex:none;width:3rem;height:3rem;border-radius:50%;border:0;
 background:var(--t-kbg);color:var(--t-kfg);box-shadow:var(--t-kb);font:700 var(--t-f5)/1 var(--t-ui);font-style:normal;letter-spacing:0;text-shadow:none}
${S} .key[data-button].position{width:3.4rem;height:3.4rem}
${S} .key[data-button].position::before{width:.95rem;height:.95rem;background:var(--t-red);box-shadow:0 -1.9rem rgba(255,255,255,.42),.95rem -.95rem rgba(255,255,255,.42),-.95rem -.95rem rgba(255,255,255,.42);transform:translateY(.95rem)}
${S}[data-input=pad] .kb,${S}:not([data-input=pad]) .gp{display:none}
`;

// Screens.
const screens=`
${S} .screen{background:var(--t-scrim)}
${S} .screen.dark{background:var(--t-scrim2)}
${S} :is(.wedge,.stripe){display:none}
${S} h2{margin:0;font:var(--t-disp);font-size:var(--t-f2);letter-spacing:var(--t-dls);text-transform:var(--t-case);text-shadow:none}
${S} .headbar{clip-path:none;background:none;min-width:0;height:auto;padding:0;gap:1.2rem;animation:none}
${S} .headbar .blk{display:none}
${D} .headbar{left:var(--t-s6);top:var(--t-s6)}
${S} .act{clip-path:none;border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);font-size:var(--t-f4);
 letter-spacing:var(--t-tls);text-transform:var(--t-case);font-style:normal;transition:background var(--t-d) var(--t-ease),color var(--t-d) var(--t-ease),box-shadow var(--t-d) var(--t-ease)}
${S} .act .ico{color:var(--t-icon)}
${S} .act:is(:focus,:focus-within){background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb),var(--t-onsh)}
${S} .act:is(:focus,:focus-within) :is(.ico,.num){color:var(--t-onicon)}

/* Prompt bar: small and out of the way, bottom left. */
${D} #trial-prompts:not([data-set=finished]){left:var(--t-s6);right:auto;bottom:var(--t-s5);top:auto;height:var(--t-s6);padding:0;margin:0;gap:var(--t-s5);justify-content:flex-start;
 background:none;box-shadow:none;transform:none;font:600 var(--t-f5)/1 var(--t-ui);letter-spacing:var(--t-uls);text-transform:var(--t-kcase);color:var(--t-tx);
 text-shadow:0 .1rem .5rem rgba(0,0,0,.5)}
${S} .pb{gap:var(--t-s2)}
${S} #trial-prompts .pb{pointer-events:auto;cursor:pointer}

/* Practice opens from the title over the same scene: the column on the left, no shifted panel. */
html:not([data-touch]) body #trial#trial#trial #trial-practice{left:0;right:0}
/* Desktop: Back is the Esc / B prompt in the footer (clickable), never a tile. Touch keeps its tiles. */
${D} :is(#trial-board-back,#trial-credits-back,#trial-keys-back,#trial-runs-back,#trial-practice-back){display:none}

/* ---- Potato and Low: nothing blurs. ---- */
${FLAT} ${S} *{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
body:is([data-quality=potato],[data-quality=low]){--t-panel:var(--t-panel-flat);--t-panel-filter:none}

/* ---- Phone: its own flow, the same tiles. ---- */
html[data-touch] ${S} .screen .tower .item{border-radius:var(--t-r);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);font:var(--t-tf);font-size:var(--t-f4);text-transform:var(--t-case);letter-spacing:var(--t-tls)}
html[data-touch] ${S} .screen .tower .item .lab{font-size:var(--t-f4)}
html[data-touch] ${S} .screen .tower .item .ico{position:static;font-size:20px}
html[data-touch] ${S} .screen .tower .item.big{background:var(--t-on);color:var(--t-onfg);font-size:var(--t-f3)}
html[data-touch] ${S} .screen .tower .item.big .ico{color:var(--t-onicon)}
html[data-touch] ${S} .screen .tower .item:not(.big):active{background:var(--t-on);box-shadow:none;color:#fff}
html[data-touch] ${S} .screen :is(h1,h2){font:var(--t-disp);text-transform:var(--t-case);letter-spacing:var(--t-dls)}
html[data-touch] ${S} .screen h2{font-size:var(--t-f2)}
/* Phone Back: one small tile in the top right corner of every screen, quiet unless a key or a thumb is on it. */
html[data-touch] ${S} .screen h2{max-width:calc(100% - 112px);min-height:32px}
${BACK}{position:fixed;z-index:2;
 top:calc(10px + env(safe-area-inset-top));right:calc(18px + env(safe-area-inset-right));left:auto;bottom:auto;
 display:flex;align-items:center;justify-content:center;gap:8px;width:max-content;min-width:88px;min-height:44px;height:44px;padding:0 14px;margin:0;
 font:var(--t-tf);font-size:var(--t-f4);letter-spacing:var(--t-tls);background:var(--t-tile);box-shadow:var(--t-tb);color:var(--t-tfg);border-radius:var(--t-r)}
${BACK} :is(.ic,.ico){display:block;font-size:18px;color:var(--t-icon)}
${BACK}:active{background:var(--t-on);color:var(--t-onfg);box-shadow:var(--t-onb)}
${BACK}:focus-visible:not(:active){box-shadow:inset 0 0 0 2px var(--t-red-hi)}
html[data-touch] ${S} #trial-event{font:600 var(--t-f5)/1.2 var(--t-ui);text-transform:none}
html[data-touch] ${S} .screen .tower .item{flex-direction:row;align-items:center;justify-content:flex-start;gap:8px;min-height:48px;padding:0 10px;letter-spacing:.04em}
html[data-touch] ${S} .screen .tower .item .lab{font-size:var(--t-f5);letter-spacing:var(--t-uls);overflow:hidden;text-overflow:ellipsis}
html[data-touch] ${S} .screen .tower .item .sub{display:none}
html[data-touch] ${S} .screen .tower .item.big .lab{font-size:var(--t-f3)}
html[data-touch] ${S} :is(#trial-menu,#trial-pause) .tower,html[data-touch] ${S} :is(#trial-menu,#trial-pause) .tower:has(#trial-runs-open[hidden]){grid-template-columns:repeat(2,minmax(0,1fr))}
html[data-touch] ${S} .screen .tower .item.big{grid-column:1/-1}
html[data-touch] ${S} #trial-menu #trial-facts:not(:has(.practice)){display:none}
html[data-touch] ${S} #trial-head h1{font:var(--t-disp);font-size:var(--t-f1);letter-spacing:var(--t-dls);text-transform:var(--t-case)}
html[data-touch] ${S} #trial-event{color:var(--t-tx2);letter-spacing:var(--t-uls)}
`;

export const interfaceCss=tokens+components+screens;
// Selector prefixes for the per-surface modules (tiles-title.js, tiles-pause.js, ...).
export {S,D,FLAT};

// Focus is the one highlight: the focused tile fills red. Nothing moves.
// Mouse hover already moves focus in trial.js; a touch press does the same
// here. No requestAnimationFrame: the game owns the frame loop.
export function glide(root){
  root.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch')return;
    const item=e.target.closest?.('.tower .item');
    if(item&&!item.disabled)item.focus({preventScroll:true});
  });
}
