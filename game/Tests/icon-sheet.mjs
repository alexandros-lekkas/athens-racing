// The icon contact sheet: every icon in Tools/ui-icons.js at 16, 20, 24 and 40 px,
// light on the dark tile (#121317) and white on the red focus fill (#e5261c), its
// name under it. Icons trial.js still draws itself (its ICONS table, names the
// shared set does not cover) follow on their own page, so gaps in coverage show.
//
//   node Tests/icon-sheet.mjs <out-dir> [--resvg <dir holding node_modules/@resvg/resvg-js>]
//
// Writes one SVG per page and, with --resvg, a PNG of each at 1x (true pixels)
// and 2x. No browser: resvg rasterises the SVG.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {UI_ICONS} from '../Tools/ui-icons.js';

const here=dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2);
const out=args[0];
if(!out){console.error('usage: node Tests/icon-sheet.mjs <out-dir> [--resvg <dir>]');process.exit(1);}
const resvgDir=args.includes('--resvg')?args[args.indexOf('--resvg')+1]:null;
mkdirSync(out,{recursive:true});

// trial.js's own table, read from the source (trial.js needs a browser to import).
function trialIcons(){
  const src=readFileSync(join(here,'../Tools/trial.js'),'utf8');
  const a=src.indexOf('const SLANT='),b=src.indexOf('export function addIcon');
  if(a<0||b<0)return {};
  return new Function(src.slice(a,b)+';return ICONS;')();
}
const legacy=Object.entries(trialIcons()).filter(([k])=>!(k in UI_ICONS));

const SIZES=[16,20,24,40],GAP=10,PAD=12,PANEL_W=PAD*2+SIZES.reduce((s,v)=>s+v,0)+GAP*(SIZES.length-1);
const PANEL_H=40+PAD*2,NAME_H=18,CELL_W=PANEL_W*2+8,CELL_H=PANEL_H+NAME_H+14,COLS=4,ROWS=8;
const W=COLS*CELL_W+(COLS+1)*16;
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');

function cell(name,body,x,y){
  const icons=(x0,fill)=>{let cx=x0+PAD,s='';
    for(const z of SIZES){const iy=y+PAD+(40-z);// bottoms aligned
      s+=`<svg x="${cx}" y="${iy}" width="${z}" height="${z}" viewBox="0 0 24 24" color="${fill}" fill="${fill}">${body}</svg>`;cx+=z+GAP;}
    return s;};
  return `<rect x="${x}" y="${y}" width="${PANEL_W}" height="${PANEL_H}" rx="4" fill="#121317" stroke="#ffffff26"/>`
    +icons(x,'#e8e9ec')
    +`<rect x="${x+PANEL_W+8}" y="${y}" width="${PANEL_W}" height="${PANEL_H}" rx="4" fill="#e5261c"/>`
    +icons(x+PANEL_W+8,'#ffffff')
    +`<text x="${x+2}" y="${y+PANEL_H+15}" font-family="DejaVu Sans Mono" font-size="12" fill="#b9bac0">${esc(name)}</text>`;
}

function page(title,items){
  const rows=Math.ceil(items.length/COLS),H=48+rows*CELL_H+8;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#0b0c0f"/>`
    +`<text x="16" y="30" font-family="DejaVu Sans" font-weight="bold" font-size="16" fill="#ffffff">${esc(title)}</text>`;
  items.forEach(([n,b],i)=>{s+=cell(n,b,16+(i%COLS)*(CELL_W+16),48+Math.floor(i/COLS)*CELL_H);});
  return s+'</svg>';
}

const all=Object.entries(UI_ICONS);
const groups=[
  ['Tiles, actions and status',all.filter(([k])=>!/^(set|opt)-/.test(k))],
  ['Setting rows (set-*)',all.filter(([k])=>k.startsWith('set-'))],
  ['Option chips (opt-*)',all.filter(([k])=>k.startsWith('opt-'))],
  ['Still drawn by trial.js (not in the shared set)',legacy],
].filter(g=>g[1].length);

const pages=[];
for(const [title,items] of groups){
  for(let i=0,p=1,n=Math.ceil(items.length/(COLS*ROWS));i<items.length;i+=COLS*ROWS,p++)
    pages.push([n>1?`${title} ${p}/${n}`:title,items.slice(i,i+COLS*ROWS)]);
}
let Resvg=null;
if(resvgDir)Resvg=createRequire(join(resvgDir,'x.js'))('@resvg/resvg-js').Resvg;
pages.forEach(([title,items],i)=>{
  const name=`sheet-${String(i+1).padStart(2,'0')}`,svg=page(title,items);
  writeFileSync(join(out,name+'.svg'),svg);
  if(Resvg)for(const z of [1,2]){
    const png=new Resvg(svg,{fitTo:{mode:'zoom',value:z},font:{loadSystemFonts:true,defaultFontFamily:'DejaVu Sans'}}).render().asPng();
    writeFileSync(join(out,`${name}${z===2?'@2x':''}.png`),png);
  }
});
console.log(`${all.length} shared icons, ${legacy.length} still in trial.js, ${pages.length} pages -> ${out}`);
