// Athens Racing's own icon set: one family, drawn for this game on a 24 x 24 grid.
// The drawing rules are in docs/interface.md, "Icons"; in short:
//
// - Live area 2..22. A circle is at most r 9, a square at most 18; the set reads
//   at 16 px (setting rows) and holds at 48.
// - Solids first. A shape is one silhouette; its detail is cut out of it
//   (evenodd), never drawn on top. Every solid is a skeleton traced with a 1 unit
//   round-joined stroke in the same colour, so its edges sit 0.5 outside the
//   coordinates below, its corners soften by 0.5 and cut-outs shrink by 0.5 a side.
//   A cut-out or a gap between solids is at least 1.5 units once traced.
// - Corners are cut, as Chakra Petch cuts its letters: square corners of boxes,
//   boards, screens and bars take a 45 degree chamfer (2 units on large shapes,
//   1 on small), never a radius. Round things (tyres, wheels, dials, lenses)
//   stay true circles.
// - One line weight, 2 units, butt-capped and mitred, for marks that must be
//   lines: waves, tracks, rings, the racing line. Check and close are 3.
// - Motorsport first: where a concept allows, the drawing is the thing from the
//   car or the circuit (a chequered flag, a tyre stack, a gear gate, a dash
//   warning lamp, the DSC car with its skid marks, a sector bar, a stopwatch).
// - Everything paints in currentColor, so a tile's CSS colours it, and every
//   icon holds white on the red focus fill.
//
// Keys are the names screens ask for. trial.js's icon(name) looks here first,
// so a name drawn here replaces its own table's drawing.

const f=v=>+v.toFixed(2);
const pt=(x,y)=>`${f(x)} ${f(y)}`;
// A point at `deg` clockwise from twelve o'clock.
const polar=(cx,cy,r,deg)=>{const a=deg*Math.PI/180;return [cx+r*Math.sin(a),cy-r*Math.cos(a)];};
// A closed circle as a path, so it can join a cut-out (evenodd) path.
const ring=(cx,cy,r)=>`M${pt(cx-r,cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2*r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2*r)} 0z`;
const oval=(cx,cy,rx,ry)=>`M${pt(cx-rx,cy)}a${f(rx)} ${f(ry)} 0 1 0 ${f(2*rx)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-2*rx)} 0z`;
const poly=pts=>'M'+pts.map(p=>pt(...p)).join('L')+'z';
// A box with chamfered corners: c is one cut for all four, or [tl, tr, br, bl].
function box(x,y,w,h,c=0){
  const [a,b,d,e]=Array.isArray(c)?c:[c,c,c,c];
  const p=[[x+a,y],[x+w-b,y],[x+w,y+b],[x+w,y+h-d],[x+w-d,y+h],[x+e,y+h],[x,y+h-e],[x,y+a]];
  return poly(p.filter((q,i)=>i===0||q[0]!==p[i-1][0]||q[1]!==p[i-1][1]));
}
// A band of a ring from a0 to a1 degrees, clockwise.
function arcBand(cx,cy,r0,r1,a0,a1){
  const large=((a1-a0)%360+360)%360>180?1:0;
  return `M${pt(...polar(cx,cy,r1,a0))}A${r1} ${r1} 0 ${large} 1 ${pt(...polar(cx,cy,r1,a1))}L${pt(...polar(cx,cy,r0,a1))}A${r0} ${r0} 0 ${large} 0 ${pt(...polar(cx,cy,r0,a0))}z`;
}
const arc=(cx,cy,r,a0,a1)=>{const large=((a1-a0)%360+360)%360>180?1:0;return `M${pt(...polar(cx,cy,r,a0))}A${r} ${r} 0 ${large} 1 ${pt(...polar(cx,cy,r,a1))}`;};

const solid=(d,extra='')=>`<path${extra} d="${d}"/>`;
const cut=d=>solid(d,' fill-rule="evenodd"');
const line=(d,w=2,extra='')=>`<path d="${d}" fill="none" stroke-width="${w}" stroke-linecap="butt" stroke-linejoin="miter"${extra}/>`;
// Solid without the tracing stroke (cells that must meet a line exactly).
const flat=d=>`<path d="${d}" stroke="none"/>`;
const wrap=inner=>`<g fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" stroke-linecap="round">${inner}</g>`;
// Part of the grid scaled about (cx, cy), stroke and all: a smaller copy of an icon.
const shrink=(inner,s,cx=12,cy=12)=>`<g transform="translate(${f(cx*(1-s))} ${f(cy*(1-s))}) scale(${s})">${inner}</g>`;
const place=(inner,x,y,deg=0)=>`<g transform="translate(${f(x)} ${f(y)})${deg?` rotate(${deg})`:''}">${inner}</g>`;
// An arrowhead with its tip at (x, y) pointing along `deg` (clockwise from up).
const head=(x,y,deg,l=4,w=3.25)=>{const [bx,by]=polar(x,y,-l,deg),[lx,ly]=polar(bx,by,w/2,deg-90),[rx,ry]=polar(bx,by,w/2,deg+90);return solid(poly([[x,y],[lx,ly],[rx,ry]]));};

// ---- Parts shared across the family ---------------------------------------

// The car, side on, nose right: a coupe on a long bonnet, its wheels set in
// arches cut up into the body, a clear gap round each tyre.
const CAR_BODY='M2.5 15.25V11.25L3.5 10.25 6.5 10 9 6.75H13L15.75 9.75 20 10.5 21.5 11.75V15.25H20.75'
  +'A3.5 3.5 0 0 0 13.75 15.25H10.25A3.5 3.5 0 0 0 3.25 15.25z';
const CAR_WHEELS=ring(6.75,15.25,1.75)+ring(17.25,15.25,1.75);
const car=(hole='')=>(hole?cut(CAR_BODY+hole):solid(CAR_BODY))+solid(CAR_WHEELS);
// A crack down through the door, cut out of the body.
const CRACK=poly([[11.25,7.25],[9.5,10],[11.75,11.75],[10,14.75],[12.5,14.75],[14.25,11.75],[12,10],[13.75,7.25]]);
// The car seen from above, nose up, centred on the origin: screen and rear window cut out.
function carTop(len=16,hw=4.25){
  const h=len/2,a=hw-1,b=hw-1.75;
  return cut(`M${pt(-hw,-h+3)}L${pt(-hw+1.75,-h)}H${f(hw-1.75)}L${pt(hw,-h+3)}V${f(h-1.5)}L${pt(hw-1.5,h)}H${f(-hw+1.5)}L${pt(-hw,h-1.5)}z`
    +poly([[-a,-h+4.25],[a,-h+4.25],[b,-h+7.25],[-b,-h+7.25]])
    +poly([[-b,h-5],[b,h-5],[a,h-2.5],[-a,h-2.5]]));
}
// The DSC lamp: the car over its two skid marks; `marks` draws them.
const dsc=marks=>shrink(car(),.82,12,1)+marks;
const SKIDS='M7.75 16c-2.5 1.75 2.5 3.75 0 5.75M16.25 16c-2.5 1.75 2.5 3.75 0 5.75';


// The brake lamp from the dash: a disc in brackets, `inner` drawn inside it.
const lamp=inner=>{
  const p=d=>pt(...polar(12,12,9.5,d));
  return line(ring(12,12,6.25))+line(`M${p(-135)}A9.5 9.5 0 0 1 ${p(-45)}M${p(45)}A9.5 9.5 0 0 1 ${p(135)}`)+inner;
};


// The racing wheel: a flat-bottomed rim on three spokes round a hub.
function wheel(c=[12,12],R=9,t=1.5){
  const flatAt=(r)=>{const y=c[1]+r*.72,dx=Math.sqrt(r*r-(y-c[1])**2);return `M${pt(c[0]-dx,y)}A${r} ${r} 0 1 1 ${pt(c[0]+dx,y)}z`;};
  return cut(flatAt(R)+flatAt(R-t))
    +solid(box(c[0]-R+1,c[1]-.5,2*R-2,1.75))+solid(box(c[0]-1,c[1],2,R*.72))+solid(ring(c[0],c[1]+.4,2.4));
}

// The cog: eight teeth round a hex bore (a wheel nut).
function cog(){
  const c=12,n=8,tip=9,root=6.75,pts=[];
  for(let i=0;i<n;i++){const a=i*360/n;pts.push(polar(c,c,root,a-15),polar(c,c,tip,a-8.5),polar(c,c,tip,a+8.5),polar(c,c,root,a+15));}
  const hex=Array.from({length:6},(_,i)=>polar(c,c,3.6,i*60+30));
  return cut(poly(pts)+poly(hex));
}

// The chequered flag on its pole, the cloth in a shallow wave.
function chequer(){
  const x0=6.5,x1=21,y0=3.5,y1=13.5,cols=4,rows=3,amp=.9,w=(x1-x0)/cols,h=(y1-y0)/rows;
  const off=x=>amp*Math.sin((x-x0)/(x1-x0)*2*Math.PI);
  const q=(x,y)=>[x,y+off(x)];
  let cells='';
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++)if((r+c)%2===0){
    const xa=x0+c*w,xb=xa+w,ya=y0+r*h,yb=ya+h;
    cells+=poly([q(xa,ya),q(xb,ya),q(xb,yb),q(xa,yb)]);
  }
  const edge=[];for(let i=0;i<=8;i++){const x=x0+i*(x1-x0)/8;edge.push(q(x,y0));}
  const low=[];for(let i=8;i>=0;i--){const x=x0+i*(x1-x0)/8;low.push(q(x,y1));}
  return line('M5 22V2.5')+line('M'+[...edge,...low.slice(0,1)].map(p=>pt(...p)).join('L')+'M'+low.map(p=>pt(...p)).join('L'),1.5)
    +line(`M${pt(...q(x1,y0))}V${f(y1+off(x1))}`,1.5)+flat(cells);
}

// The stopwatch: a ring with its crown and side button, the hand at one o'clock.
function stopwatch(hand=35){
  const c=[12,13.5];
  return cut(ring(...c,8.5)+ring(...c,7.5))+solid(box(10.25,2.5,3.5,1.5,.5))+solid(box(11.25,4,1.5,1.5))
    +place(solid(box(-.9,-1,1.8,2,.4)),...polar(...c,9.6,45),45)
    +line(`M${pt(...c)}L${pt(...polar(...c,5,hand))}`)+solid(ring(...c,1.1))
    +line(`M12 6.75v1.5M18.75 13.5h-1.5M12 20.25v-1.5M5.25 13.5h1.5`,1.5);
}

// A dial: an arc of ticks from 7 to 5 o'clock, the needle at `deg`, the last
// stretch solid (the red line on a tach).
function dial(deg=50,red=true){
  const c=[12,13],ticks=[];
  for(let a=-120;a<=120;a+=60){const [x0,y0]=polar(...c,8.75,a),[x1,y1]=polar(...c,6.5,a);ticks.push(`M${pt(x0,y0)}L${pt(x1,y1)}`);}
  return line(arc(...c,9.25,-120,120),1.5)+line(ticks.join(''),1.5)+(red?solid(arcBand(...c,7,8.75,75,120)):'')
    +line(`M${pt(...polar(...c,-2,deg))}L${pt(...polar(...c,6.75,deg))}`,2)+solid(ring(...c,1.75));
}

// Clouds and skies, for the weather and the time of day.
const CLOUD=([x,y])=>{const B=y+4;return [ring(x-5.75,B-2.75,2.75),ring(x+5.25,B-3.25,3.25),ring(x-.5,y-.75,4.5),box(x-5.75,B-3.25,11,3.25)].map(d=>solid(d)).join('');};
function sunDisc(cx,cy,r,rays=8,r0=r+2.5,r1=r+4.25,from=0,step=360/rays){
  const rs=[];for(let i=0;i<rays;i++){const a=from+i*step,[x0,y0]=polar(cx,cy,r0,a),[x1,y1]=polar(cx,cy,r1,a);rs.push(`M${pt(x0,y0)}L${pt(x1,y1)}`);}
  return solid(ring(cx,cy,r))+line(rs.join(''));
}
// The sun on the horizon, `h` units up from the line.
function horizonSun(lift=0,rays=5){
  const c=[12,16.5-lift],r=4.5,rs=[];
  const spread=rays===5?[-62,-31,0,31,62]:[-45,0,45];
  for(const d of spread){const [x0,y0]=polar(...c,r+2.5,d),[x1,y1]=polar(...c,r+4.25,d);rs.push(`M${pt(x0,y0)}L${pt(x1,y1)}`);}
  const disc=lift?solid(`M${pt(c[0]-r,c[1])}a${r} ${r} 0 0 1 ${2*r} 0${lift>=r?`a${r} ${r} 0 0 1 ${-2*r} 0`:`v${f(Math.min(lift,16.5-c[1]))}h${-2*r}`}z`):solid(`M${pt(c[0]-r,c[1])}a${r} ${r} 0 0 1 ${2*r} 0z`);
  return disc+line(rs.join(''))+solid(box(2.5,18.5,19,1,.5));
}

// Gamepad: a pad silhouette with the d-pad and two buttons cut out.
const PAD='M7.5 6h9l1.75.5 1.5 1.75 1.5 7.25c.35 2.25-.5 3.75-2 3.75-1 0-1.75-.5-2.5-1.5l-1.25-1.75h-7L7.25 17.75c-.75 1-1.5 1.5-2.5 1.5-1.5 0-2.35-1.5-2-3.75l1.5-7.25 1.5-1.75z';
const PAD_CUTS='M6.5 8.75h2.5v2h2v2.5h-2v2h-2.5v-2h-2v-2.5h2z'+ring(15.75,12.75,1.75)+ring(17.75,10,1.75);
const controller=()=>cut(PAD+PAD_CUTS);

// Screens: a monitor with a chamfered frame on its stand; `inner` sits in the glass.
const SCREEN='M2.5 5.5L4.5 3.5H19.5L21.5 5.5V14.5L19.5 16.5H4.5L2.5 14.5z';
const GLASS=box(4.25,5.25,15.5,9.5,1);
const STAND=solid('M10.75 16.5h2.5v2.5H10.75z')+solid(box(7.5,19,9,1.5,.5));
const monitor=inner=>cut(SCREEN+GLASS)+STAND+inner;

const SPEAKER='M3 9H6.75L11.5 4.75V19.25L6.75 15H3z';
const WAVES=line(arc(12,12,4,50,130)+arc(12,12,8,40,140));
const CAMERA='M2.5 8.5 3.5 7.5H7.25L9 5H15L16.75 7.5H20.5L21.5 8.5V18.5L20.5 19.5H3.5L2.5 18.5z'+ring(12,13.25,4.5);
const SHIELD='M12 2.75 19 5.25V11c0 4.5-3 7.75-7 9.5-4-1.75-7-5-7-9.5V5.25z';
// A sector bar in three slanted parts, one tone: the sector's part stands tall, the other two low.
function sector(on){
  const k=.2,para=(x,y0,y1)=>poly([[x+k*(y1-y0),y0],[x+4.75+k*(y1-y0),y0],[x+4.75,y1],[x,y1]]);
  return [1.75,8.5,15.25].map((x,i)=>solid(para(x,i===on-1?6:13,18))).join('');
}

// The racing line through a bend: the road's two edges, the line dashed, the apex marked.
function racingLine(){
  return line('M3.5 21.5V13A9.5 9.5 0 0 1 13 3.5H21.5M13.5 21.5V17A2.75 2.75 0 0 1 16.25 14.25H21.5')
    +line('M6.75 21.5C7.25 15.75 10 12.25 14.75 11.25 17.25 10.75 19.75 9.5 21.5 7',2,' stroke-dasharray="2.5 2"');
}

// A hand, palm out, for one-handed play.
function hand(){
  return line('M8.25 12V6.25M11.5 11V4M14.75 11V4.75M18 12V7.75',2.5)+line('M7.75 16 4.5 11.75',2.5)
    +solid('M7.5 11.5H18.75V15.25L14 20.5H11.5L7.5 16.5z');
}


// The crash barrier: a board on two legs, hazard stripes cut through it.
const BARRIER=cut(box(2.5,6,19,9,1.5)+[4.5,10,15.5].map(x=>poly([[x+3,7.5],[x+5.5,7.5],[x+2.5,13.5],[x,13.5]])).join(''))
  +solid(box(5,15,2.5,6)+box(16.5,15,2.5,6));

// A plain flag on its pole, waving.
const FLAG=line('M5 22V2.5')+solid('M6.5 3.5C9.5 2.25 12 5 15.25 4 17.5 3.25 19.5 3 21 3.5V13C19.5 12.5 17.5 12.75 15.25 13.5 12 14.5 9.5 11.75 6.5 13z');

// The podium: second, first, third, their tops chamfered.
const PODIUM=solid(box(2.5,10.5,4.75,11,[1.25,1.25,0,0]))+solid(box(9.63,4,4.75,17.5,[1.25,1.25,0,0]))+solid(box(16.75,14,4.75,7.5,[1.25,1.25,0,0]));

// Arrows and chevrons, solid with cut corners.
const BACK=poly([[2.75,12],[10.25,4.5],[10.25,9.25],[21.25,9.25],[21.25,14.75],[10.25,14.75],[10.25,19.5]]);
const chevron=(dir=1)=>{const P=([x,y])=>[12+dir*(x-12),y];return solid(poly([[8,3.5],[12.5,3.5],[19,12],[12.5,20.5],[8,20.5],[14.5,12]].map(P)));};

// Circular arrows: a band round most of a circle, the head at its start.
function turn(dir=-1,c=[12,13],r=7.5,t=2){
  // dir -1: anticlockwise (restart), the head at the top pointing left.
  const a0=dir<0?20:-20,a1=dir<0?340:-340;
  const band=dir<0?arcBand(...c,r-t/2,r+t/2,a0,a0+300):arcBand(...c,r-t/2,r+t/2,60,360);
  const [hx,hy]=polar(...c,r,dir<0?20:0);
  return solid(band)+(dir<0?head(hx-3.75,hy,270,4.5,6):head(hx+3.75,hy,90,4.5,6));
}

// The video camera and its modes.
const MOVIE=solid(box(2.5,7,12.5,10.5,1.25))+solid(poly([[16.5,10.5],[21.5,7.5],[21.5,17],[16.5,14]]));

// A padlock: shackle as a band, body chamfered, the keyhole cut.
const lockBody=cut(box(4.75,10.75,14.5,10.25,1.5)+ring(12,15,1.6)+box(11.25,15.5,1.5,2.75));
const shackle=open=>open?solid(arcBand(12,8,3.25,4.75,-90,90))+solid(box(7.25,8,1.5,2.75))+solid(box(15.25,8,1.5,0.5)):
  solid(arcBand(12,8,3.25,4.75,-90,90))+solid(box(7.25,8,1.5,2.75))+solid(box(15.25,8,1.5,2.75));

// ---- The set ---------------------------------------------------------------

export const UI_ICONS={
  // Title, pause and result tiles.
  start:chequer(),
  multiplayer:place(carTop(15,3.75),7,10.5)+place(carTop(15,3.75),17,13.5),
  garage:solid(poly([[2.5,21.5],[2.5,7.5],[6.5,3.5],[17.5,3.5],[21.5,7.5],[21.5,21.5],[18.5,21.5],[18.5,10],[5.5,10],[5.5,21.5]]))
    +solid('M7.5 12h9v1h-9zM7.5 15.25h9v1h-9zM7.5 18.5h9v1h-9z'),
  leaderboard:PODIUM,
  settings:cog(),
  practice:solid(poly([[10.85,3],[13.15,3],[14.15,6.5],[9.85,6.5]]))+solid(poly([[9.15,9],[14.85,9],[15.85,12.5],[8.15,12.5]]))
    +solid(poly([[7.45,15],[16.55,15],[17.4,18],[6.6,18]]))+solid(box(3,19.5,18,2,.5)),
  resume:solid(poly([[7,4.5],[19.5,12],[7,19.5]])),
  restart:turn(-1),
  menu:solid(box(3,3,7.5,7.5,1.5)+box(13.5,3,7.5,7.5,1.5)+box(3,13.5,7.5,7.5,1.5)+box(13.5,13.5,7.5,7.5,1.5)),
  display:monitor(''),
  sound:solid(SPEAKER)+place(WAVES,2,0),
  controls:controller(),
  driving:wheel(),
  race:cut(poly([[3,21],[9.25,3],[14.75,3],[21,21]])+poly([[11.2,5.5],[12.8,5.5],[12.95,8.25],[11.05,8.25]])+poly([[10.9,10.75],[13.1,10.75],[13.3,13.75],[10.7,13.75]])+poly([[10.55,16.25],[13.45,16.25],[13.7,19.25],[10.3,19.25]])),
  back:solid(BACK),
  runs:stopwatch(),
  credits:solid(poly(Array.from({length:10},(_,i)=>polar(12,12.75,i%2?3.75:9,i*36)))),
  photo:cut(CAMERA)+solid(ring(12,13.25,1.75)),
  ghost:cut('M4.5 20.75V10.75A7.5 7.5 0 0 1 19.5 10.75V20.75L17 18.75 14.5 20.75 12 18.75 9.5 20.75 7 18.75z'+poly([[7,9.25],[17,9.25],[17,12.5],[7.75,12.5]])),
  target:cut(ring(12,12,8.5)+ring(12,12,7.5))+cut(ring(12,12,4.75)+ring(12,12,3.75))+solid(ring(12,12,1)),
  weather:sunDisc(7.5,7.5,3,5,5,6.75,-135,45)+CLOUD([14,14.75]),
  time:horizonSun(),
  lock:shackle(false)+lockBody,
  unlock:shackle(true)+lockBody,
  link:line('M10.25 13.75a3.9 3.9 0 0 1 0-5.5l2.5-2.5a3.9 3.9 0 0 1 5.5 5.5l-1.25 1.25M13.75 10.25a3.9 3.9 0 0 1 0 5.5l-2.5 2.5a3.9 3.9 0 0 1-5.5-5.5l1.25-1.25',2.25),
  eye:cut('M2.5 12C5 7.5 8.25 5.5 12 5.5s7 2 9.5 6.5C19 16.5 15.75 18.5 12 18.5S5 16.5 2.5 12z'+ring(12,12,4.5))+solid(ring(12,12,2)),
  search:cut(ring(10.25,10.25,7)+ring(10.25,10.25,5.25))+place(solid(box(-1.25,0,2.5,6.5,.5)),15.75,15.75,-45),
  list:solid(box(3,4.5,3,3,.75)+box(3,10.5,3,3,.75)+box(3,16.5,3,3,.75))+solid(box(8.5,5.25,12.5,1.5)+box(8.5,11.25,10,1.5)+box(8.5,17.25,7.5,1.5)),
  send:solid(poly([[2.75,11.5],[21.25,3.25],[16.75,20.75],[12,15.25]]))+solid(poly([[9.5,16.5],[11.25,18.5],[9.5,21]])),
  exit:solid(poly([[3,3.5],[12.5,3.5],[12.5,7.5],[11,7.5],[11,5],[4.5,5],[4.5,19],[11,19],[11,16.5],[12.5,16.5],[12.5,20.5],[3,20.5]]))
    +solid(box(8.5,11.25,7.5,1.5))+solid(poly([[15,7.5],[21,12],[15,16.5]])),
  sector1:sector(1),
  sector2:sector(2),
  sector3:sector(3),
  check:line('M4.5 12.5 9.75 17.75 19.5 7',3),
  close:line('M5.5 5.5 18.5 18.5M18.5 5.5 5.5 18.5',3),

  // Names trial.js draws in its own table; drawn here, the family replaces them.
  quality:null,volume:null,resolution:null,silent:null,stability:null,assist:null,
  steady:null,slip:null,free:null,retry:null,light:null,play:null,
  pause:solid(box(5,3.5,5,17,1)+box(14,3.5,5,17,1)),
  replay:turn(1)+solid(poly([[10,10],[15,13],[10,16]])),
  share:solid(poly([[12,2.5],[17.25,8],[13.5,8],[13.5,14.5],[10.5,14.5],[10.5,8],[6.75,8]]))+solid(poly([[3,11],[6,11],[6,18.5],[18,18.5],[18,11],[21,11],[21,20],[19.5,21.5],[4.5,21.5],[3,20]])),
  flag:FLAG,
  rank:solid(box(3,3.5,3.5,4,.75)+box(3,10,3.5,4,.75)+box(3,16.5,3.5,4,.75))+solid(box(8.5,3.5,12.5,4,[0,1.5,1.5,0])+box(8.5,10,9.5,4,[0,1.5,1.5,0])+box(8.5,16.5,6.5,4,[0,1.5,1.5,0])),
  bench:dial(95),
  units:dial(20,false),
  mode:solid(poly([[2.5,5],[6,5],[10.5,12],[6,19],[2.5,19],[7,12]])+poly([[9.5,5],[13,5],[17.5,12],[13,19],[9.5,19],[14,12]]))+solid(poly([[16.5,5],[19.5,5],[21.5,8],[21.5,16],[19.5,19],[16.5,19],[21,12]])),
  camera:MOVIE,
  keyboard:cut(box(2.5,5.5,19,13,1.5)+box(4.5,8,2,2)+box(8,8,2,2)+box(11.5,8,2,2)+box(15,8,2,2)+box(17.5,11.25,2,2)+box(4.5,11.25,2,2)+box(8,11.25,2,2)+box(11.5,11.25,2,2)+box(15,11.25,1.5,2)+box(7,14.5,10,2)),
  reset:solid(box(4,5,16,2,.5))+solid('M9.5 5V3H14.5V5z')+cut(poly([[5.5,8.75],[18.5,8.75],[17.25,21],[6.75,21]])+box(9,11,1.5,7.5)+box(13.5,11,1.5,7.5)),
  warn:cut(poly([[10.5,3],[13.5,3],[22,19],[22,21],[2,21],[2,19]])+box(11,8.5,2,6.5)+box(11,16.75,2,2)),
  wall:BARRIER,
  left:chevron(-1),
  right:chevron(1),
  access:line(ring(12,12,9.25),1.75)+solid(ring(12,6.75,1.9))+solid('M6.5 9.5H17.5V11.5H13.5V14.25L15.5 19.25 13.75 20 12 15.75 10.25 20 8.5 19.25 10.5 14.25V11.5H6.5z'),
  phone:cut(box(6,2,12,20,2)+box(7.75,4.25,8.5,13,1))+solid(box(10.5,18.75,3,1)),
  sun:sunDisc(12,12,4.5,8,7,9.25),
  lowsun:horizonSun(2.75),
  sunset:horizonSun()+solid(poly([[18.75,2],[19.6,4.1],[21.75,5],[19.6,5.9],[18.75,8],[17.9,5.9],[15.75,5],[17.9,4.1]])),
  moon:solid('M14.25 3A9 9 0 1 0 21 16.25 7.25 7.25 0 0 1 14.25 3z')+solid(poly([[18.75,2],[19.4,3.85],[21.25,4.5],[19.4,5.15],[18.75,7],[18.1,5.15],[16.25,4.5],[18.1,3.85]])),
  sunrise:solid('M7.5 16.5a4.5 4.5 0 0 1 9 0z')+solid(box(2.5,18.5,19,1,.5))+solid(poly([[12,3],[16,7.5],[13.25,7.5],[13.25,11.5],[10.75,11.5],[10.75,7.5],[8,7.5]])),
  clear:sunDisc(12,12,4,8,6.5,8.75),
  cloud:CLOUD([12,11.5]),
  rain:CLOUD([12,8.75])+line('M8.25 15.5 7 19.5M12.5 15.5 11.25 19.5M16.75 15.5 15.5 19.5',2),
  storm:CLOUD([12,8.75])+solid(poly([[12.5,14],[16,14],[13.75,17.25],[16.25,17.25],[10.75,22],[11.75,18.75],[9.5,18.75]])),

  // Other screens' own maps (garage, replay, rooms, touch): the same things in the family.
  hide:cut('M2.5 12C5 7.5 8.25 5.5 12 5.5s7 2 9.5 6.5C19 16.5 15.75 18.5 12 18.5S5 16.5 2.5 12z'+ring(12,12,4.5))+solid(ring(12,12,2))+line('M3.5 20.5 20.5 3.5',2.5),
  'cam-chase':cut(poly([[7.5,4.5],[16.5,4.5],[18.5,9.5],[21.5,10.5],[21.5,16.5],[2.5,16.5],[2.5,10.5],[5.5,9.5]])+poly([[8.75,6],[15.25,6],[16.25,8.5],[7.75,8.5]])+box(4,11.25,4,2.5)+box(16,11.25,4,2.5))+solid(box(3.5,17.5,4,3,.75)+box(16.5,17.5,4,3,.75)),
  'cam-cockpit':line('M2.5 14.5 5.5 3.5H18.5L21.5 14.5')+solid(arcBand(12,21.5,4.25,6.25,-90,90))+solid(box(11,17,2,4.5)),
  'cam-trackside':solid(box(3,3.5,11,7.5,1.25))+solid(poly([[15,5.75],[20,3.5],[20,11],[15,8.75]]))+line('M8.5 11v4.75M8.5 15.75 4.5 21.5M8.5 15.75l4 5.75',2),
  'cam-drone':solid(box(9,9,6,6,1.25))+line('M9 9 6 6M15 9l3-3M9 15l-3 3M15 15l3 3',2)+line(ring(5,5,2.25)+ring(19,5,2.25)+ring(5,19,2.25)+ring(19,19,2.25),1.5),
  'cam-auto':null,
  recover:shrink(car(),.7,12,24)+solid(box(2.5,20.75,19,.5))+line(arc(12,9.5,6.5,-70,70))+head(...polar(...polar(12,9.5,6.5,-70),1.25,-160),-160,3.5,4.5),
  handbrake:lamp(line('M10 15.5V8.5H12.75A2 2 0 0 1 12.75 12.5H10',2)),
  plus:solid(box(10.75,4,2.5,16)+box(4,10.75,16,2.5)),
  minus:solid(box(4,10.75,16,2.5)),

  // Settings rows (ROW_ICON).
  'set-quality':monitor(solid(poly([[6.25,13.5],[10,8.5],[12.75,11.5],[14.25,10],[17.75,13.5]]))),
  'set-resolution':monitor(flat('M5.75 6.75h4v3.25h-4zM14.25 6.75h4v3.25h-4zM10 10h4v3.25h-4z')),
  'set-volume':null,
  'set-mute':solid(SPEAKER)+line('M14.75 9.25l5.5 5.5M20.25 9.25l-5.5 5.5',2.25),
  'set-pedals':line('M7 2.5V9')+solid(box(3,9,8,7.5,1.25))+solid(box(14,3.5,7,18,1.25)),
  'set-padLabels':solid(ring(12,5.25,2.25)+ring(5.25,12,2.25)+ring(18.75,12,2.25)+ring(12,18.75,2.25)),
  'set-vibration':shrink(controller(),.68)+line('M3 8.5a6.5 6.5 0 0 0 0 7M21 8.5a6.5 6.5 0 0 1 0 7',1.75),
  'set-stability':dsc(line(SKIDS)),
  'set-damage':car(CRACK),
  'set-gearbox':line('M5.5 5.5V18.5M12 5.5V18.5M18.5 5.5V18.5M5.5 12H18.5')+solid(ring(18.5,5.5,2.5)),
  'set-autobrake':lamp(line('M9.6 15 12 8.75 14.4 15M10.5 12.85h3')),
  'set-steerhelp':shrink(wheel([12,13.25],9),.78,12,13.25)+line(arc(12,13.25,10,-55,40))+head(...polar(12,13.25,10,55),55+90,3.5,4),
  'set-abs':cut(ring(12,12,8.75)+ring(12,12,6.25))+line('M7.25 12h1.5l1.75-3.75 3 7.5 1.75-3.75h1.5'),
  'set-line':racingLine(),
  'set-shake':shrink(cut(CAMERA)+solid(ring(12,13.25,1.75)),.68,12,12.75)+line('M2.75 9a6.5 6.5 0 0 0 0 7.5M21.25 9a6.5 6.5 0 0 1 0 7.5',1.75),
  'set-palette':solid(poly([[4.5,2.5],[14,2.5],[14,7.5],[7.5,7.5],[7.5,14],[2.5,14],[2.5,4.5]]))+solid(box(10,10,11.5,11.5,[0,0,2,0])),
  'set-hud':line('M3 8.5V3h5.5M15.5 3H21v5.5M21 15.5V21h-5.5M8.5 21H3v-5.5')+solid(box(8,9.25,8,5.5,1)),
  'set-contrast':line(ring(12,12,8.5))+solid('M12 3.5A8.5 8.5 0 0 0 12 20.5z'),
  'set-throttle':solid(box(3.5,3,7,18,1.25))+line('M17.25 3.5V12.5')+head(17.25,17.5,180,4.75,5.5)+solid(box(14,19.5,6.5,1.5)),
  'set-hands':hand(),
  'set-light':horizonSun(),
  'set-weather':null,
  'set-controls':cut(box(2.5,2.5,9,9,1.25)+box(4.5,4.5,5,5,.5))+shrink(controller(),.62,21.5,21),

  // Option chips (OPT_ICON).
  'opt-stability-1':place(carTop(),12,12)+line('M3.5 4v16M20.5 4v16'),
  'opt-stability-0.5':place(carTop(),13.25,11.25,22)+line('M3 15a9 9 0 0 0 4 5.75'),
  'opt-stability-0':place(carTop(),13.5,12,72)+line('M3 7a10 10 0 0 0 0 10'),
  'opt-damage-full':car(CRACK),
  'opt-damage-cosmetic':car(poly([[8.5,11.25],[16.5,10.25],[16.75,12.5],[8.75,13.5]])),
  'opt-damage-off':shrink(car(),.78,2,24)+shrink(solid(SHIELD),.48,22,1.5),
  'opt-gearbox-auto':cut(ring(12,12,9)+ring(12,12,8))+line('M8.6 16.6 12 7.25l3.4 9.35M9.8 13.5h4.4',2.25),
  'opt-gearbox-manual':line('M6 5V19M12 5V19M18 5V19M6 12H18',2.25),
};
// The same drawing under a second name.
const SAME={quality:'set-quality',resolution:'set-resolution',volume:'sound','set-volume':'sound',silent:'set-mute',
  stability:'set-stability',steady:'opt-stability-1',slip:'opt-stability-0.5',free:'opt-stability-0',retry:'restart',
  light:'sun','set-weather':'weather',play:'resume','cam-auto':'camera',assist:'set-steerhelp'};
for(const k in SAME)UI_ICONS[k]=UI_ICONS[SAME[k]];
for(const k in UI_ICONS)UI_ICONS[k]=wrap(UI_ICONS[k]);

export const uiIcon=(name,cls='ic')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${UI_ICONS[name]??''}</svg>`;
export const ROW_ICON=id=>UI_ICONS['set-'+id]?'set-'+id:null;
export const OPT_ICON=(id,v)=>UI_ICONS['opt-'+id+'-'+v]?'opt-'+id+'-'+v:null;
