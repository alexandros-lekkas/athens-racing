// Athens Racing's own icon set: one family, drawn for this game on a 24 x 24 grid.
// The drawing rules are in docs/interface.md, "Icons"; in short:
//
// - One line: 2 units, butt ends, mitred corners, the same in every icon. Its
//   centre stays within 2.5..21.5, so all of them weigh and measure the same.
// - Outlines. Solid is only what is too small to have an inside: a dot, a play
//   head, the squares of the flag, and the one part an icon points out.
// - Square corners are cut at 45 degrees, as Chakra Petch cuts its letters.
//   Round things (tyres, wheels, dials, lenses) are true circles.
// - Few parts, at least 2 units apart where they can be: it has to read at 16 px.
// - Motorsport first: the flag, the podium, the stopwatch, the gear gate, the
//   warning lamps of the dash.
// - Everything paints in currentColor, so a tile's CSS colours it.
//
// Keys are the names screens ask for. trial.js's icon(name) looks here first,
// so a name drawn here replaces its own table's drawing.

const f=v=>+v.toFixed(2);
const pt=(x,y)=>`${f(x)} ${f(y)}`;
// A point at `deg` clockwise from twelve o'clock.
const polar=(cx,cy,r,deg)=>{const a=deg*Math.PI/180;return [cx+r*Math.sin(a),cy-r*Math.cos(a)];};
const ring=(cx,cy,r)=>`M${pt(cx-r,cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2*r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2*r)} 0z`;
const poly=pts=>'M'+pts.map(p=>pt(...p)).join('L')+'z';
// A box with its corners cut by c.
const box=(x,y,w,h,c=0)=>c?poly([[x+c,y],[x+w-c,y],[x+w,y+c],[x+w,y+h-c],[x+w-c,y+h],[x+c,y+h],[x,y+h-c],[x,y+c]]):`M${pt(x,y)}h${f(w)}v${f(h)}h${f(-w)}z`;
const arc=(cx,cy,r,a0,a1)=>`M${pt(...polar(cx,cy,r,a0))}A${r} ${r} 0 ${a1-a0>180?1:0} 1 ${pt(...polar(cx,cy,r,a1))}`;
const rays=(cx,cy,r0,r1,list)=>list.map(a=>`M${pt(...polar(cx,cy,r0,a))}L${pt(...polar(cx,cy,r1,a))}`).join('');

const line=(...d)=>`<path d="${d.join('')}"/>`;
const solid=(...d)=>`<path d="${d.join('')}" fill="currentColor" stroke="none"/>`;
const dot=(x,y,r=1.5)=>solid(ring(x,y,r));
const wrap=inner=>`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" stroke-linecap="butt">${inner}</g>`;
const place=(inner,x,y,deg=0)=>`<g transform="translate(${f(x)} ${f(y)})${deg?` rotate(${deg})`:''}">${inner}</g>`;

// ---- Parts shared across the family ---------------------------------------

// The car from the side, nose right, and from above, nose up, round the origin.
const CAR=line('M4.5 17H2.5V13L6.5 11.8 9.5 7.5H15L18.5 11.8 21.5 13V17H19.5M9.5 17H14.5',ring(7,17,2.4),ring(17,17,2.4));
const CAR_TOP=line(box(-3.75,-7.5,7.5,15,2),'M-3.75 -2.5H3.75M-3.75 3.5H3.75');
const CRACK=line('M13 7.5 10.75 10.5 13.5 12.25 11.5 15');
// The brake lamps of the dash: a disc in brackets.
const lamp=(...inner)=>line(ring(12,12,6.5),arc(12,12,10,-130,-50),arc(12,12,10,50,130),...inner);
const SCREEN=box(3,4,18,12,1.5)+'M12 16V20.5M7.5 20.5H16.5';
const SPEAKER='M3 9.5H7L12 5V19L7 14.5H3z';
const CLOUD='M7 18.5H17.5A4 4 0 0 0 17.9 10.5 6.2 6.2 0 0 0 6 10.7 4 4 0 0 0 7 18.5z';
const EYE='M2.5 12C5 7.75 8.25 6 12 6S19 7.75 21.5 12C19 16.25 15.75 18 12 18S5 16.25 2.5 12z'+ring(12,12,2.75);
const TURN='M3.75 3.5V9.75H10M4 9.75A8.4 8.4 0 1 1 3.75 14.5';
const STAR=poly(Array.from({length:10},(_,i)=>polar(12,12.75,i%2?4:9.25,i*36)));
const POLE='M5 22V2.5';
const HORIZON='M2.5 19.5H21.5M7 19.5A5 5 0 0 1 17 19.5';
const SUN=line(ring(12,12,4),rays(12,12,6.75,9.5,[0,45,90,135,180,225,270,315]));
const LOCK=box(4.5,11,15,10,1.5)+'M12 14.25V17.75';
const gauge=deg=>line(arc(12,14,9,-115,115),`M12 14L${pt(...polar(12,14,6.25,deg))}`)+dot(12,14,1.75);
// The cog: eight teeth round a bore.
function cog(){
  const p=[];
  for(let i=0;i<8;i++){const a=i*45;p.push(polar(12,12,6.75,a-14),polar(12,12,9.25,a-9),polar(12,12,9.25,a+9),polar(12,12,6.75,a+14));}
  return line(poly(p),ring(12,12,2.75));
}
// The lap in three parts, one pointed out.
const sector=on=>[2.5,9.25,16].map((x,i)=>i===on-1?solid(box(x,6,5.5,14)):line(`M${x} 19H${x+5.5}`)).join('');

// ---- The set ---------------------------------------------------------------

export const UI_ICONS={
  // Tiles and actions.
  start:line(POLE,'M5 4H20V14.5H5')+solid('M10 4h5v5.25h-5zM5 9.25h5v5.25H5zM15 9.25h5v5.25h-5z'),
  multiplayer:line(ring(9,7.75,3.75),'M2.75 20.5V18.5L5.75 15H12.25L15.25 18.5V20.5M15.25 4.2A3.75 3.75 0 0 1 15.25 11.3M17 15H18.25L21.25 18.5V20.5'),
  garage:line('M3 21V8.5L12 3.5 21 8.5V21M7.5 21V12H16.5V21M7.5 16.5H16.5'),
  leaderboard:line('M3 20.5V12.5H9M9 20.5V4.5H15V20.5M15 15.5H21V20.5M2 20.5H22'),
  settings:cog(),
  practice:line('M10 3.5H14L18.5 20H5.5zM2.5 20H21.5M8 11H16'),
  resume:line('M7 4.5 19 12 7 19.5z'),
  restart:line(TURN),
  menu:line(box(3.5,3.5,6.5,6.5),box(14,3.5,6.5,6.5),box(3.5,14,6.5,6.5),box(14,14,6.5,6.5)),
  display:line(SCREEN),
  sound:line(SPEAKER,arc(12,12,4.5,50,130),arc(12,12,8.5,45,135)),
  controls:line('M7 6.5H17L20 8.75 21.5 16.5 19 18.75 15 15H9L5 18.75 2.5 16.5 4 8.75zM8.75 8.75V13M6.6 10.9H10.9')+dot(15.75,10.9),
  driving:line(ring(12,12,9),ring(12,12.5,2.25),'M3.2 11 9.75 12M20.8 11 14.25 12M12 14.75V21'),
  race:line('M8 3 3.5 21M16 3 20.5 21M12 3V6.5M12 10V14M12 17.5V21'),
  back:line('M21 12H4.5M11.5 4.75 4.25 12 11.5 19.25'),
  runs:line(ring(12,13.5,7.75),'M9 2.75H15M12 2.75V5.75M12 14.25V9M18 5.5 20 7.5'),
  credits:line(STAR),
  photo:line('M3 8H7.25L9.25 5H14.75L16.75 8H21V19.5H3z',ring(12,13.5,3.25)),
  ghost:line('M5 20.5V11A7 7 0 0 1 19 11V20.5L16.7 18.5 14.35 20.5 12 18.5 9.65 20.5 7.3 18.5z')+dot(9.5,11.25,1.4)+dot(14.5,11.25,1.4),
  target:line(ring(12,12,9),ring(12,12,4.5))+dot(12,12,1.25),
  weather:line('M7.5 20.5H16A3.6 3.6 0 0 0 16.4 13.3 5.2 5.2 0 0 0 6.4 13.4 3.6 3.6 0 0 0 7.5 20.5z',arc(16,8,3.75,-65,120),rays(16,8,5.75,7.5,[0,45,90])),
  time:line(HORIZON,rays(12,19.5,7.75,11,[-50,0,50])),
  lock:line(LOCK,'M8 11V7.5A4 4 0 0 1 16 7.5V11'),
  unlock:line(LOCK,'M8 11V7.5A4 4 0 0 1 15.75 6.1'),
  link:line('M10.25 13.75a3.9 3.9 0 0 1 0-5.5l2.5-2.5a3.9 3.9 0 0 1 5.5 5.5l-1.25 1.25M13.75 10.25a3.9 3.9 0 0 1 0 5.5l-2.5 2.5a3.9 3.9 0 0 1-5.5-5.5l1.25-1.25'),
  eye:line(EYE),
  hide:line(EYE,'M4 20 20 4'),
  search:line(ring(10.25,10.25,6.75),'M15 15 21 21'),
  list:line('M8.5 6H21M8.5 12H21M8.5 18H21M3 6H5.5M3 12H5.5M3 18H5.5'),
  send:line('M20.5 3.5 3.5 10 10.25 13.75 14 20.5zM20 4 10.25 13.75'),
  exit:line('M10.5 3.5H4V20.5H10.5M9 12H20M15 6.5 20.5 12 15 17.5'),
  sector1:sector(1),
  sector2:sector(2),
  sector3:sector(3),
  check:line('M4 12.5 9.5 18 20 6.5'),
  close:line('M5.5 5.5 18.5 18.5M18.5 5.5 5.5 18.5'),
  pause:line('M8 4.5V19.5M16 4.5V19.5'),
  replay:line(TURN)+solid('M10 9 15.75 12.5 10 16z'),
  share:line('M12 15.5V4M7 8.75 12 3.75 17 8.75M4.5 12.5V20.5H19.5V12.5'),
  flag:line(POLE,'M5 4H20L17 9.25 20 14.5H5'),
  rank:line('M3 6H21M3 12H15.5M3 18H10'),
  bench:gauge(60),
  units:gauge(0),
  mode:line('M5 5 11 12 5 19M12.5 5 18.5 12 12.5 19'),
  camera:line(box(2.5,6.5,13,11,1.5),'M15.5 11 21.5 7.5V16.5L15.5 13'),
  keyboard:line(box(2.5,5.5,19,13,1.5),'M6 9.75H8M11 9.75H13M16 9.75H18M7.5 14.25H16.5'),
  reset:line('M3.5 6.5H20.5M9 6.5V3.5H15V6.5M5.75 6.5 6.75 20.5H17.25L18.25 6.5M10 10.5V16.5M14 10.5V16.5'),
  warn:line('M12 3.75 21.25 20H2.75zM12 9.5V14M12 15.75V17.75'),
  wall:line(box(2.5,6,19,8.5),'M8 14.5 12 6M14 14.5 18 6M6 14.5V20.5M18 14.5V20.5'),
  left:line('M15.5 4.5 8 12 15.5 19.5'),
  right:line('M8.5 4.5 16 12 8.5 19.5'),
  plus:line('M12 4V20M4 12H20'),
  minus:line('M4 12H20'),
  access:line(ring(12,12,9.25),'M7 10H17M12 10V14.25M9 18.75 12 13.75 15 18.75')+dot(12,6.75),
  phone:line(box(6.5,2.75,11,18.5,1.5),'M10.25 17.75H13.75'),

  // The sky.
  sun:SUN,
  lowsun:line('M2.5 20.5H21.5',ring(12,12.5,4),rays(12,12.5,6.75,9.5,[-90,-45,0,45,90])),
  sunrise:line(HORIZON,'M12 12V3.5M8 7.25 12 3.25 16 7.25'),
  sunset:line(HORIZON,'M12 2.5V11M8 7.25 12 11.25 16 7.25'),
  moon:line('M20.5 14.25A8.75 8.75 0 1 1 9.75 3.5 7 7 0 0 0 20.5 14.25z'),
  cloud:place(line(CLOUD),0,-.5),
  rain:place(line(CLOUD),0,-3.75)+line('M8.25 17.5 7 21.5M12.75 17.5 11.5 21.5M17.25 17.5 16 21.5'),
  storm:place(line(CLOUD),0,-3.75)+line('M13 16.5 10.25 19.25H14L11.25 22'),

  // Cameras.
  'cam-chase':line('M3.5 17V12L6 10 8 4.5H16L18 10 20.5 12V17zM6 10H18M6.5 17V20.5M17.5 17V20.5M6.5 13.5H9M15 13.5H17.5'),
  'cam-cockpit':line('M2.75 14.5 5.75 4H18.25L21.25 14.5M6 20.5A6 6 0 0 1 18 20.5M2.75 14.5H21.25'),
  'cam-trackside':line(box(3.5,3.5,11.5,7),'M15 6 20.5 3.75V10.25L15 8M9.25 10.5V15.5M4.5 21.5 9.25 15 14 21.5'),
  'cam-drone':line(box(9,9,6,6),'M9 9 6.75 6.75M15 9 17.25 6.75M9 15 6.75 17.25M15 15 17.25 17.25',ring(5,5,2.4),ring(19,5,2.4),ring(5,19,2.4),ring(19,19,2.4)),

  // The controls themselves.
  recover:place(CAR,0,2.5)+line(arc(12,11,8.25,-65,40),'M18.25 .75V5.25H13.5'),
  handbrake:lamp('M10.75 16V8.75H12.4A1.9 1.9 0 0 1 12.4 12.55H10.75'),
  brake:lamp('M12 7.75V12.75M12 14.25V16.25'),
  gas:line('M5 12.25 12 5.25 19 12.25M5 19.25 12 12.25 19 19.25'),

  // Settings rows (ROW_ICON).
  'set-quality':line(SCREEN,'M6.5 13.25 10 8.75 12.5 11.5 14.25 9.75 17.5 13.25'),
  'set-resolution':line(SCREEN,'M7.25 10.5V7.75H10.25M16.75 9.5V12.25H13.75'),
  'set-mute':line(SPEAKER,'M15.75 9.5 20.75 14.5M20.75 9.5 15.75 14.5'),
  'set-pedals':line('M7 2.5V9',box(3,9,8,7.5,1),box(14.5,4,6,16.5,1)),
  'set-padLabels':line(ring(12,5.25,2.4),ring(5.25,12,2.4),ring(18.75,12,2.4),ring(12,18.75,2.4)),
  'set-vibration':line('M8.75 7H15.25L17.25 8.75 18.25 15.75 16 17.75 13.5 14.75H10.5L8 17.75 5.75 15.75 6.75 8.75zM2.5 7.5V16.5M21.5 7.5V16.5'),
  'set-stability':line('M4.5 12.5V8.5L6.5 7 8.25 3H15.75L17.5 7 19.5 8.5V12.5zM6.5 7.5H17.5M8 15c-2.5 2.25 2.5 4 0 6.5M16 15c-2.5 2.25 2.5 4 0 6.5'),
  'set-damage':CAR+CRACK,
  'set-gearbox':line('M5 5V19M12 5V19M19 5V19M5 12H19'),
  'set-autobrake':lamp('M9.4 15.75 12 8.25 14.6 15.75M10.25 13.5H13.75'),
  'set-steerhelp':line(ring(12,14.5,6.5),'M5.75 13.5H18.25M12 14.5V21',arc(12,14.5,11,-45,38),'M20 1.75V6.25H15.25'),
  'set-abs':line(ring(12,12,9),'M5.75 12H9L10.75 8 13.25 16 15 12H18.25'),
  'set-line':line('M3.5 21.5V13A9.5 9.5 0 0 1 13 3.5H21.5M14 21.5V17.5A3 3 0 0 1 17 14.5H21.5')
    +'<path d="M7.75 21.5C8 15.5 10.5 12 15 10.75 17.5 10 19.75 9.25 21.5 7.75" stroke-dasharray="3 2"/>',
  'set-shake':line('M6.25 8H9L10 6.5H14L15 8H17.75V17.5H6.25z',ring(12,12.75,1.75),'M2.75 7.5V16.5M21.25 7.5V16.5'),
  'set-palette':line(box(3,3,12,12),'M18.5 9H21V21H9V18.5'),
  'set-hud':line('M3 8.5V3.5H8M16 3.5H21V8.5M21 15.5V20.5H16M8 20.5H3V15.5M8 12H16'),
  'set-contrast':line(ring(12,12,8.75))+solid('M12 3.25A8.75 8.75 0 0 1 12 20.75z'),
  'set-throttle':line(box(3.5,3.5,7,17,1),'M17.25 4V18M13 14 17.25 18.25 21.5 14'),
  'set-hands':line('M8 14V6.25A1.65 1.65 0 0 1 11.3 6.25V11M11.3 11V4.65A1.65 1.65 0 0 1 14.6 4.65V11M14.6 11V6.25A1.65 1.65 0 0 1 17.9 6.25V14.5A6.5 6.5 0 0 1 11.4 21C8.5 21 7.25 19.75 6 17.5L3.6 13.6A1.65 1.65 0 0 1 6.4 11.9L8 14.25'),
  'set-controls':line(box(3,3,9,9,1),'M7.5 5.75V9.25',ring(16,16,5))+dot(16,16,1.75),

  // Option chips (OPT_ICON).
  'opt-stability-1':place(CAR_TOP,12,12)+line('M3.5 4.5V19.5M20.5 4.5V19.5'),
  'opt-stability-0.5':place(CAR_TOP,13.5,11.5,24)+line(arc(13.5,11.5,10.5,205,250)),
  'opt-stability-0':place(CAR_TOP,13.5,12,68)+line(arc(12,12,9.5,235,295)),
  'opt-damage-cosmetic':CAR+line('M10.5 12H14.5'),
  'opt-damage-off':line('M12 3 19.5 5.75V11.5C19.5 16 16.25 19.25 12 21 7.75 19.25 4.5 16 4.5 11.5V5.75zM8.25 11.75 11 14.5 15.75 9.25'),
  'opt-gearbox-auto':line(ring(12,12,9),'M8.25 16.75 12 7 15.75 16.75M9.75 13.5H14.25'),
};
// The same drawing under a second name.
const SAME={quality:'set-quality',resolution:'set-resolution',volume:'sound','set-volume':'sound',silent:'set-mute',
  stability:'set-stability',steady:'opt-stability-1',slip:'opt-stability-0.5',free:'opt-stability-0',retry:'restart',
  light:'sun',clear:'sun','set-light':'time','set-weather':'weather',play:'resume','cam-auto':'camera',assist:'set-steerhelp',
  'opt-damage-full':'set-damage','opt-gearbox-manual':'set-gearbox'};
for(const k in SAME)UI_ICONS[k]=UI_ICONS[SAME[k]];
for(const k in UI_ICONS)UI_ICONS[k]=wrap(UI_ICONS[k]);

export const uiIcon=(name,cls='ic')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${UI_ICONS[name]??''}</svg>`;
export const ROW_ICON=id=>UI_ICONS['set-'+id]?'set-'+id:null;
export const OPT_ICON=(id,v)=>UI_ICONS['opt-'+id+'-'+v]?'opt-'+id+'-'+v:null;
