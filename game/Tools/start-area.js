import * as T from 'three';
import {frameAt,location,batch,box,strut,lerp} from './road-kit.js';
import {groundAt} from './course-terrain.js';

// The start (course.start) and the finish (course.finish) dressed as the
// two ends of a closed-road time trial (start-area lane, 13 December):
//
//   a timing gantry: 400 mm aluminium box truss legs and beam with real
//     couplers, corner blocks, base plates and ballast; a printed banner
//     (the Athens Racing mark from favicon.svg, no sponsors); at the start
//     the five-column light bar with visors (setStartLights), at the finish
//     an LED destination board; LED floodlights that light the grid at dusk
//   photocell timing posts at the line, a rally start clock beside the grid
//   red and white water-filled barriers (jersey profile, interlocking lugs,
//     fill caps, fork slots, road dirt) shielding the gantry legs and closing
//     the side street, tyre stacks where a car could run off
//   crowd-control fencing with feet and printed scrim, feather flags, the
//     Greek flag, the event flag and the chequered flag, all moving in a
//     light sea breeze
//   a marshals' post: pagoda tent, table, timing screens, laptop, chairs,
//     cable ramps over the promenade; parking slots for the course car and
//     a van (placed by Tools/course-dressing.js with the props models)
//   painted start line and grid box with worn paint and launch rubber;
//     the chequered finish band; cones with reflective collars
//
// Nothing stands on the carriageways. Instanced where repeated (barriers,
// tyres, cones, fence panels, scrims). road.userData.startArea.items lists
// what Tools/colliders.js registers (contact lane kinds and debris sources).
// Works without a DOM (tests): the printed textures are then left out.

const LAMPS=5;
const OFF=new T.Color(.05,.012,.01),RED=new T.Color(5,.18,.06),GREEN=new T.Color(.25,4,.5);
let lamps=null;

// Light the start gantry: n = 0 all off, 1–5 that many red pairs from the
// left, -1 all green. Safe to call before the course is built.
export function setStartLights(n){
 if(!lamps)return;
 for(let j=0;j<LAMPS*2;j++){
  const column=j%LAMPS;
  lamps.setColorAt(j,n<0?GREEN:column<n?RED:OFF);
 }
 lamps.instanceColor.needsUpdate=true;
 lamps.userData.state=n;
}

const TAU=Math.PI*2;
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
const hash=(a,b=0)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;return s-Math.floor(s);};
const mix=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
// A local frame for instanced parts: x forward, y up, z right.
const LOCAL={x:0,y:0,z:0,rx:0,ry:1};
const hasDOM=typeof document!=='undefined'&&!!document.createElement;

// ------------------------------------------------------------------ colours
const C={
 alu:[.70,.72,.74],aluDark:[.46,.48,.5],node:[.56,.58,.6],black:[.025,.025,.028],housing:[.05,.055,.06],
 concrete:[.5,.48,.44],ballast:[.38,.37,.35],white:[.9,.9,.88],red:[.62,.05,.035],orange:[.85,.24,.03],
 retro:[.86,.86,.81],rubber:[.045,.045,.05],tread:[.07,.07,.075],yellow:[.85,.62,.04],navy:[.03,.05,.1],
 blue:[.07,.2,.45],canvas:[.92,.92,.9],wood:[.45,.36,.26],green:[.12,.32,.16],
};

// ------------------------------------------------------------------ geometry helpers
// Round tube between two points (n sides, open ends).
function tube(q,a,b,r,color,n=6){
 const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],L=Math.hypot(...d)||1,t=d.map(v=>v/L);
 const up=Math.abs(t[1])>.9?[1,0,0]:[0,1,0];
 let s=[t[1]*up[2]-t[2]*up[1],t[2]*up[0]-t[0]*up[2],t[0]*up[1]-t[1]*up[0]];
 const sl=Math.hypot(...s);s=s.map(v=>v/sl);
 const w=[t[1]*s[2]-t[2]*s[1],t[2]*s[0]-t[0]*s[2],t[0]*s[1]-t[1]*s[0]];
 const ring=p=>Array.from({length:n},(_,k)=>{const c=Math.cos(k*TAU/n)*r,e=Math.sin(k*TAU/n)*r;return [0,1,2].map(i=>p[i]+c*s[i]+e*w[i]);});
 const A=ring(a),B=ring(b);
 for(let k=0;k<n;k++){const j=(k+1)%n;q(A[k],A[j],B[j],B[k],color);}
}
// Upright lathe: rings [[radius, height], ...] about p, optional colour per band.
function lathe(q,p,rings,colors,n=10,cap=true){
 const R=rings.map(([r,h])=>Array.from({length:n},(_,k)=>[p[0]+r*Math.cos(k*TAU/n),p[1]+h,p[2]+r*Math.sin(k*TAU/n)]));
 for(let j=0;j+1<R.length;j++){
  const col=Array.isArray(colors[0])?colors[j]:colors;
  for(let k=0;k<n;k++){const i=(k+1)%n;q(R[j][k],R[j+1][k],R[j+1][i],R[j][i],col);}
 }
 if(cap){const top=R[R.length-1],c=[p[0],p[1]+rings[rings.length-1][1],p[2]],col=Array.isArray(colors[0])?colors[colors.length-1]:colors;
  for(let k=0;k<n;k+=2)q(c,top[(k+2)%n],top[(k+1)%n],top[k],col);}
}
// A box truss along A→B: four chords, zigzag lacing on each face, couplers
// every `segment` metres, and end plates. `up` orients the cross-section.
function truss(q,A,B,up,size,{segment=3,chord=.024,lace=.0085,color=C.alu,nodes=C.node,ends=true}={}){
 const d=[B[0]-A[0],B[1]-A[1],B[2]-A[2]],L=Math.hypot(...d),t=d.map(v=>v/L);
 let s=[t[1]*up[2]-t[2]*up[1],t[2]*up[0]-t[0]*up[2],t[0]*up[1]-t[1]*up[0]];
 const sl=Math.hypot(...s);s=s.map(v=>v/sl);
 const w=[t[1]*s[2]-t[2]*s[1],t[2]*s[0]-t[0]*s[2],t[0]*s[1]-t[1]*s[0]];
 const h=size/2-chord;
 const P=(x,a,b)=>[0,1,2].map(i=>A[i]+t[i]*x+s[i]*a*h+w[i]*b*h);
 const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
 for(const [a,b] of corners)tube(q,P(0,a,b),P(L,a,b),chord,color,6);
 const segs=Math.max(1,Math.round(L/segment)),seg=L/segs;
 const pitch=size*.95;
 for(let g=0;g<segs;g++){
  const x0=g*seg+.06,x1=(g+1)*seg-.06,bays=Math.max(1,Math.round((x1-x0)/pitch));
  for(let f=0;f<4;f++){
   const [a0,b0]=corners[f],[a1,b1]=corners[(f+1)%4];
   for(let k=0;k<bays;k++){
    const xa=x0+(x1-x0)*k/bays,xb=x0+(x1-x0)*(k+1)/bays;
    const flip=(k+f)%2;
    tube(q,P(flip?xa:xb,a0,b0),P(flip?xb:xa,a1,b1),lace,color,4);
   }
   // End braces of each segment.
   tube(q,P(x0,a0,b0),P(x0,a1,b1),lace,color,4);tube(q,P(x1,a0,b0),P(x1,a1,b1),lace,color,4);
  }
  // Conical couplers at each joint: a fat sleeve on every chord.
  if(g>0)for(const [a,b] of corners)tube(q,P(g*seg-.07,a,b),P(g*seg+.07,a,b),chord*1.7,nodes,6);
 }
 if(ends)for(const x of [0,L]){
  const e=size/2+.01,Q=(a,b)=>[0,1,2].map(i=>A[i]+t[i]*x+s[i]*a*e+w[i]*b*e);
  q(Q(-1,-1),Q(1,-1),Q(1,1),Q(-1,1),nodes);q(Q(-1,1),Q(1,1),Q(1,-1),Q(-1,-1),nodes);
 }
}
// Instanced mesh from a list of placements {p:[x,y,z], yaw, s:[sx,sy,sz], color}.
const _m=new T.Matrix4(),_q=new T.Quaternion(),_p=new T.Vector3(),_s=new T.Vector3(),_c=new T.Color(),_Y=new T.Vector3(0,1,0);
function instances(parent,geometry,material,list,name,{shadow=true,colors=false}={}){
 if(!list.length)return null;
 const mesh=new T.InstancedMesh(geometry,material,list.length);
 list.forEach((it,k)=>{
  _q.setFromAxisAngle(_Y,it.yaw);
  _m.compose(_p.set(...it.p),_q,_s.set(...(it.s||[1,1,1])));
  mesh.setMatrixAt(k,_m);
  if(colors)mesh.setColorAt(k,_c.setRGB(...(it.color||[1,1,1])));
 });
 mesh.name=name;mesh.castShadow=shadow;mesh.receiveShadow=true;mesh.userData.ownShading=true;
 mesh.computeBoundingSphere();mesh.computeBoundingBox?.();
 parent.add(mesh);
 return mesh;
}
// Geometry from a batch built in LOCAL coordinates.
function localGeometry(build){
 const b=batch(null);build(b);
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(b.xyz,3));
 g.setAttribute('color',new T.Float32BufferAttribute(b.rgb,3));
 if(b.uv.length)g.setAttribute('uv',new T.Float32BufferAttribute(b.uv,2));
 g.setIndex(b.indices);g.computeVertexNormals();g.computeBoundingSphere();
 return g;
}
// A batch whose quads can carry texture coordinates: quadUV(a,b,c,d,rect,color)
// maps rect [u0,v0,u1,v1] with a→(u0,v0), b→(u1,v0), c→(u1,v1), d→(u0,v1).
function printBatch(material){
 const b=batch(material);
 const quad=b.quad;
 b.quad=(a,bb,c,d,color)=>{quad(a,bb,c,d,color);b.uv.push(0,0,0,0,0,0,0,0);};
 b.tri=(a,bb,c,color)=>{b.point(a,color);b.point(bb,color);b.point(c,color);const k=b.xyz.length/3-3;b.indices.push(k,k+1,k+2);b.uv.push(0,0,0,0,0,0);};
 b.quadUV=(a,bb,c,d,r,color=[1,1,1])=>{quad(a,bb,c,d,color);b.uv.push(r[0],r[1],r[2],r[1],r[2],r[3],r[0],r[3]);};
 b.mark=()=>[b.xyz.length/3,b.indices.length];
 return b;
}
const marker=b=>()=>[b.xyz.length/3,b.indices.length];
// Order a printed quad's bottom edge A→B so that it reads left to right for
// a viewer standing at `eye` (world).
function readable(A,B,eye){
 const m=[(A[0]+B[0])/2,(A[2]+B[2])/2],D=[m[0]-eye[0],m[1]-eye[2]],right=[-D[1],D[0]];
 return (B[0]-A[0])*right[0]+(B[2]-A[2])*right[1]>=0?[A,B]:[B,A];
}
// A vertical printed quad on the bottom edge A→B from h0 to h1 above it.
function upright(b,A,B,h0,h1,r,eye){
 const [a,c]=readable(A,B,eye);
 b.quadUV([a[0],a[1]+h0,a[2]],[c[0],c[1]+h0,c[2]],[c[0],c[1]+h1,c[2]],[a[0],a[1]+h1,a[2]],r);
}

// ------------------------------------------------------------------ printed artwork
// One atlas, 2048 × 1024: banners, scrims, valances, flags, feather flags.
const ATLAS={W:2048,H:1024};
const REGION={
 banner_START:[0,0,2048,128],banner_FINISH:[0,128,2048,256],banner_BACK:[0,256,2048,384],
 scrim_0:[0,384,512,512],scrim_1:[512,384,1024,512],scrim_2:[1024,384,1536,512],scrim_3:[1536,384,2048,512],
 valance_START:[0,512,1024,608],valance_FINISH:[1024,512,2048,608],
 leg_START:[0,608,128,1024],leg_FINISH:[128,608,256,1024],
 flag_gr:[256,608,640,864],flag_ev:[640,608,1024,864],flag_chq:[1024,608,1408,864],
 feather_0:[1408,608,1536,1024],feather_1:[1536,608,1664,1024],feather_2:[1664,608,1792,1024],
 fabric:[1792,608,2048,864],
};
// UV rect (u0, v0 bottom-left, u1, v1) for a region, inset against mip bleed.
function uvOf(name,inset=3){
 const [x0,y0,x1,y1]=REGION[name];
 return [(x0+inset)/ATLAS.W,1-(y1-inset)/ATLAS.H,(x1-inset)/ATLAS.W,1-(y0+inset)/ATLAS.H];
}
const FONT='"Barlow Condensed","Arial Narrow","Roboto Condensed",sans-serif';
// The Athens Racing mark (favicon.svg): a bold italic A with a red crossbar.
function mark(g,x,y,size,{plate=false,white='#ffffff'}={}){
 const k=size/64;
 g.save();g.translate(x,y);g.scale(k,k);
 if(plate){g.fillStyle='#0c1015';g.beginPath();g.roundRect(0,0,64,64,14);g.fill();}
 g.fillStyle=white;g.beginPath();g.moveTo(27.5,9);g.lineTo(40.5,9);g.lineTo(53,55);g.lineTo(41.2,55);g.lineTo(34.4,22.4);g.lineTo(20.2,55);g.lineTo(8,55);g.closePath();g.fill();
 g.fillStyle='#ff3b2f';g.beginPath();g.moveTo(17,37.6);g.lineTo(46.2,32.4);g.lineTo(47.9,40.4);g.lineTo(14,46.4);g.closePath();g.fill();
 g.restore();
}
function chequer(g,x,y,w,h,cols,rows,a='#f2f2ee',b='#0b0d10'){
 const cw=w/cols,ch=h/rows;
 for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){g.fillStyle=(i+j)%2?a:b;g.fillRect(x+i*cw,y+j*ch,Math.ceil(cw),Math.ceil(ch));}
}
// A slanted bar, the interface's accent (Tools/trial.js).
function slant(g,x,y,w,h,color,lean=.35){g.fillStyle=color;g.beginPath();g.moveTo(x+h*lean,y);g.lineTo(x+w,y);g.lineTo(x+w-h*lean,y+h);g.lineTo(x,y+h);g.closePath();g.fill();}
function text(g,str,x,y,size,{color='#fff',align='left',weight='700',italic=true,spacing=0,max}={}){
 g.font=`${italic?'italic ':''}${weight} ${size}px ${FONT}`;g.fillStyle=color;g.textAlign=align;g.textBaseline='middle';
 if('letterSpacing' in g)g.letterSpacing=spacing+'px';
 g.fillText(str,x,y,max);
 if('letterSpacing' in g)g.letterSpacing='0px';
}
function drawAtlas(g){
 const R=REGION,box=n=>R[n];
 g.clearRect(0,0,ATLAS.W,ATLAS.H);
 // Gantry banners: near-black field, chequered ends, the mark and wordmark,
 // the word, the route. 2048 × 128 for a 16.6 × 1.04 m skin.
 for(const label of ['START','FINISH','BACK']){
  const [x0,y0]=box('banner_'+label),W=2048,H=128;
  const grad=g.createLinearGradient(0,y0,0,y0+H);grad.addColorStop(0,'#141a22');grad.addColorStop(1,'#07090c');
  g.fillStyle=grad;g.fillRect(x0,y0,W,H);
  chequer(g,x0,y0+8,96,H-16,6,7);chequer(g,x0+W-96,y0+8,96,H-16,6,7);
  g.fillStyle='#ff3b2f';g.fillRect(x0,y0,W,6);g.fillRect(x0,y0+H-6,W,6);
  if(label==='BACK'){
   mark(g,x0+130,y0+16,96);
   text(g,'ATHENS RACING',x0+240,y0+64,56,{spacing:4,max:330});
   slant(g,x0+600,y0+30,70,68,'#ff3b2f');
   text(g,'VOULIAGMENI COAST TIME TRIAL',x0+1110,y0+64,74,{align:'center',spacing:3,max:780});
   slant(g,x0+1530,y0+30,70,68,'#ff3b2f');
   text(g,'10.3 KM',x0+W-140,y0+64,56,{align:'right',color:'#d8dce2',spacing:3,max:260});
   continue;
  }
  mark(g,x0+130,y0+16,96);
  text(g,'ATHENS RACING',x0+240,y0+50,52,{spacing:4});
  text(g,'VOULIAGMENI COAST',x0+242,y0+94,30,{color:'#aab3bf',weight:'600',spacing:6});
  slant(g,x0+W/2-330,y0+22,90,84,'#ff3b2f');
  text(g,label,x0+W/2+20,y0+66,120,{align:'center',spacing:14});
  slant(g,x0+W/2+300,y0+22,90,84,'#ff3b2f');
  text(g,label==='START'?'VOULIAGMENI ›':'› LOMVARDA',x0+W-140,y0+48,48,{align:'right',spacing:3});
  text(g,label==='START'?'LOMVARDA 10.3 KM':'TIMING LINE',x0+W-140,y0+94,30,{align:'right',color:'#aab3bf',weight:'600',spacing:6});
 }
 // Scrims for the crowd fences, 512 × 128 for a 2.2 × 0.55 m panel.
 {
  let [x,y]=box('scrim_0');g.fillStyle='#0c1015';g.fillRect(x,y,512,128);mark(g,x+24,y+22,84);
  text(g,'ATHENS RACING',x+124,y+64,62,{spacing:3});g.fillStyle='#ff3b2f';g.fillRect(x,y+118,512,10);
  [x,y]=box('scrim_1');g.fillStyle='#c8231b';g.fillRect(x,y,512,128);
  text(g,'VOULIAGMENI',x+256,y+52,66,{align:'center',spacing:6});text(g,'COAST TIME TRIAL',x+256,y+100,30,{align:'center',weight:'600',spacing:8});
  [x,y]=box('scrim_2');g.fillStyle='#f0f0ec';g.fillRect(x,y,512,128);chequer(g,x,y,512,24,32,2);chequer(g,x,y+104,512,24,32,2);
  text(g,'TIME TRIAL',x+256,y+64,60,{align:'center',color:'#0c1015',spacing:8});
  [x,y]=box('scrim_3');g.fillStyle='#14203a';g.fillRect(x,y,512,128);slant(g,x+30,y+34,60,60,'#ff3b2f');
  text(g,'10.3 KM',x+110,y+52,56,{spacing:4});text(g,'VOULIAGMENI › LOMVARDA',x+110,y+98,26,{weight:'600',color:'#c9d0da',spacing:5});
 }
 // Valances: red with white lettering and the mark.
 for(const label of ['START','FINISH']){
  const [x,y]=box('valance_'+label);g.fillStyle='#b8231a';g.fillRect(x,y,1024,96);
  g.fillStyle='#ffffff';g.fillRect(x,y+86,1024,4);
  mark(g,x+40,y+14,66);mark(g,x+1024-106,y+14,66);
  text(g,label==='START'?'TIMING · START':'TIMING · FINISH',x+512,y+50,62,{align:'center',spacing:8});
 }
 // Leg skins (vertical): mark, chequer, the word upright.
 for(const label of ['START','FINISH']){
  const [x,y]=box('leg_'+label),w=128,h=416;
  g.fillStyle='#0c1015';g.fillRect(x,y,w,h);mark(g,x+14,y+14,100);
  chequer(g,x,y+h-64,w,64,4,2);
  g.save();g.translate(x+w/2,y+250);g.rotate(-Math.PI/2);text(g,label,0,0,78,{align:'center',spacing:6});g.restore();
  g.fillStyle='#ff3b2f';g.fillRect(x,y+130,w,6);
 }
 // Flags, 384 × 256.
 {
  // Greece: nine stripes, a white cross on the blue canton (2:3).
  let [x,y]=box('flag_gr');const blue='#0d5eaf',sh=256/9;
  for(let k=0;k<9;k++){g.fillStyle=k%2?'#ffffff':blue;g.fillRect(x,y+k*sh,384,Math.ceil(sh));}
  g.fillStyle=blue;g.fillRect(x,y,5*sh,5*sh);g.fillStyle='#ffffff';g.fillRect(x+2*sh,y,sh,5*sh);g.fillRect(x,y+2*sh,5*sh,sh);
  [x,y]=box('flag_ev');g.fillStyle='#0c1015';g.fillRect(x,y,384,256);mark(g,x+132,y+40,120);
  text(g,'ATHENS RACING',x+192,y+204,44,{align:'center',spacing:4});g.fillStyle='#ff3b2f';g.fillRect(x,y+240,384,16);
  [x,y]=box('flag_chq');chequer(g,x,y,384,256,6,4);
 }
 // Feather flags (tall, 128 × 416): the free edge is to the right.
 {
  const art=[['#c8231b','ATHENS RACING','#ffffff'],['#0c1015','VOULIAGMENI','#ffffff'],['#f0f0ec','TIME TRIAL','#0c1015']];
  art.forEach(([bg,word,fg],k)=>{
   const [x,y]=box('feather_'+k);g.fillStyle=bg;g.fillRect(x,y,128,416);
   if(k===2)chequer(g,x,y+330,128,86,4,3);else mark(g,x+24,y+330,80,{white:fg==='#ffffff'?'#ffffff':'#0c1015'});
   g.save();g.translate(x+64,y+170);g.rotate(-Math.PI/2);text(g,word,0,0,word.length>11?48:58,{align:'center',color:fg,spacing:4});g.restore();
  });
 }
 // Tent fabric: white with seams.
 {const [x,y]=box('fabric');g.fillStyle='#f2f1ec';g.fillRect(x,y,256,256);g.fillStyle='#dad8d0';for(let k=1;k<4;k++)g.fillRect(x+k*64,y,2,256);}
}
// The rally start clock and the timing screens (lit), 1024 × 256.
const SCREEN={W:1024,H:256,clock_START:[0,0,512,256],clock_FINISH:[0,0,512,256],
 monitor_0:[512,0,768,160],monitor_1:[768,0,1024,160],board:[512,160,1024,256]};
function screenUV(name,inset=2){
 const [x0,y0,x1,y1]=SCREEN[name];
 return [(x0+inset)/SCREEN.W,1-(y1-inset)/SCREEN.H,(x1-inset)/SCREEN.W,1-(y0+inset)/SCREEN.H];
}
function drawScreens(g){
 g.fillStyle='#000';g.fillRect(0,0,1024,256);
 // Start clock: amber LED time of day over a red countdown.
 const led=(s,x,y,size,color)=>{g.shadowColor=color;g.shadowBlur=10;text(g,s,x,y,size,{color,italic:false,weight:'700',align:'center',spacing:6});g.shadowBlur=0;};
 g.fillStyle='#101214';g.fillRect(6,6,500,244);
 text(g,'START CLOCK',256,30,26,{color:'#8b9099',italic:false,weight:'600',align:'center',spacing:6});
 led('18:42:30',256,104,104,'#ffb21e');
 g.fillStyle='#1b1e22';g.fillRect(40,160,432,72);
 led('0:05',256,198,78,'#ff3226');
 // Monitor 0: the live timing list.
 g.fillStyle='#0b1524';g.fillRect(512,0,256,160);g.fillStyle='#ff3b2f';g.fillRect(512,0,256,18);
 text(g,'LIVE TIMING',522,10,16,{italic:false,weight:'700'});
 const rows=[['1','PAPADOPOULOS','6:58.41'],['2','KARRAS','7:02.17'],['3','NIKOLAOU','7:05.92'],['4','VLACHOS','7:11.30'],['5','MAVRIDIS','7:14.06']];
 rows.forEach(([p,n,t],k)=>{const y=34+k*24;g.fillStyle=k%2?'#0f1d31':'#13243b';g.fillRect(514,y-11,252,22);
  text(g,p,524,y,16,{italic:false,color:'#ffb21e'});text(g,n,544,y,15,{italic:false,weight:'600'});text(g,t,758,y,16,{italic:false,align:'right',color:'#e8f0ff'});});
 // Monitor 1: the course map with two sector marks.
 g.fillStyle='#0d1013';g.fillRect(768,0,256,160);
 g.strokeStyle='#e8ecef';g.lineWidth=4;g.beginPath();g.moveTo(800,20);g.bezierCurveTo(860,40,830,80,900,90);g.bezierCurveTo(960,98,940,130,1000,146);g.stroke();
 g.fillStyle='#ff3b2f';g.beginPath();g.arc(800,20,7,0,TAU);g.fill();g.fillStyle='#ffffff';g.beginPath();g.arc(1000,146,7,0,TAU);g.fill();
 g.fillStyle='#ffb21e';g.fillRect(858,52,10,10);g.fillRect(942,108,10,10);
 text(g,'SECTORS',780,146,15,{italic:false,color:'#8b9099'});
 // Finish board: identify the timing line without suggesting a run time.
 g.fillStyle='#060708';g.fillRect(512,160,512,96);
 led('LOMVARDA',768,208,70,'#ffb21e');
}
function textures(){
 if(!hasDOM)return {atlas:null,screens:null,paint:null};
 const make=(w,h,draw)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');draw(g);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;t.userData.redraw=()=>{draw(g);t.needsUpdate=true;};return t;};
 const atlas=make(ATLAS.W,ATLAS.H,drawAtlas),screens=make(SCREEN.W,SCREEN.H,drawScreens);
 // Redraw once the condensed face is ready (it is bundled with the page).
 document.fonts?.ready?.then(()=>{atlas.userData.redraw();screens.userData.redraw();});
 // Worn road paint: a mottled white with scuffs and grit holes, tiled.
 const paint=make(256,256,g=>{
  const img=g.createImageData(256,256);
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
   const n=hash(x*.37,y*.53),m=Math.sin(x*.07+Math.sin(y*.05)*2)*.5+.5,streak=Math.sin(y*.9+x*.02)*.5+.5;
   let v=.86+.1*m-.18*(n>.93)-.08*streak*(n>.6);
   if(n>.985)v=.35;
   const k=(y*256+x)*4;img.data[k]=img.data[k+1]=img.data[k+2]=Math.max(0,Math.min(255,v*255));img.data[k+3]=255;
  }
  g.putImageData(img,0,0);
 });
 paint.colorSpace=T.NoColorSpace;paint.wrapS=paint.wrapT=T.RepeatWrapping;
 return {atlas,screens,paint};
}
// A soft round pool (floodlit asphalt), no DOM needed.
function poolTexture(){
 const n=64,data=new Uint8Array(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const dx=(x+.5)/n*2-1,dy=(y+.5)/n*2-1,r=Math.hypot(dx,dy);
  const v=Math.pow(Math.max(0,1-r),1.6)*255,k=(y*n+x)*4;
  data[k]=data[k+1]=data[k+2]=v;data[k+3]=255;
 }
 const t=new T.DataTexture(data,n,n);t.needsUpdate=true;t.magFilter=T.LinearFilter;t.minFilter=T.LinearFilter;
 return t;
}

// ------------------------------------------------------------------ materials
function materials(tex){
 const std=(name,o={})=>new T.MeshStandardMaterial({name,vertexColors:true,...o});
 const M={
  alu:std('Event aluminium',{roughness:.34,metalness:.78}),
  print:std('Event print',{roughness:.66,side:T.DoubleSide,map:tex.atlas}),
  plastic:std('Event plastic',{roughness:.52}),
  barrier:std('Water barrier plastic',{roughness:.46}),
  rubber:std('Tyre rubber',{roughness:.93}),
  cone:std('Event cones',{roughness:.5}),
  paint:std('Event paint',{roughness:.62,map:tex.paint,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),
  marks:new T.MeshStandardMaterial({name:'Launch rubber',vertexColors:true,transparent:true,depthWrite:false,roughness:.8,
   polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3}),
  screen:new T.MeshBasicMaterial({name:'Event screens',map:tex.screens,color:0xffffff}),
  glow:new T.MeshBasicMaterial({name:'Floodlight lenses',vertexColors:true,toneMapped:false,side:T.DoubleSide}),
  pool:new T.MeshBasicMaterial({name:'Floodlit asphalt',map:poolTexture(),color:0x000000,transparent:true,depthWrite:false,
   blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}),
 };
 // Retroreflective collars on the cones (Tools/night-light.js reflectorKey: the rail white).
 M.cone.defines={NIGHT_RETRO:'nightReflector( vColor )'};
 // Flags in a sea breeze: each vertex carries [weight from the pole, phase].
 const flag=std('Event flags',{roughness:.7,side:T.DoubleSide,map:tex.atlas});
 const time={value:0};
 flag.onBeforeCompile=s=>{
  s.uniforms.windTime=time;
  s.vertexShader='uniform float windTime;\nattribute vec2 flutter;\n'+s.vertexShader.replace('#include <begin_vertex>',`
   #include <begin_vertex>
   float fw=flutter.x,fp=flutter.y;
   float wave=sin(windTime*5.3-fw*7.5+fp)*.6+sin(windTime*8.1-fw*11.+fp*1.7)*.25;
   transformed+=normal*wave*fw*fw*.16;
   transformed.y-=fw*fw*(.05+.03*sin(windTime*1.3+fp));
  `);
 };
 flag.customProgramCacheKey=()=>'event-flag-wind';
 M.flag=flag;M.windTime=time;
 // Fence scrims: one instanced quad, each instance maps its own atlas rect.
 const scrim=std('Event scrims',{roughness:.7,side:T.DoubleSide,map:tex.atlas});
 scrim.onBeforeCompile=s=>{
  s.vertexShader='attribute vec4 scrimRect;\n'+s.vertexShader.replace('#include <uv_vertex>',`
   #include <uv_vertex>
   #ifdef USE_MAP
   vMapUv=scrimRect.xy+uv*scrimRect.zw;
   #endif
  `);
 };
 scrim.customProgramCacheKey=()=>'event-scrim';
 M.scrim=scrim;
 return M;
}

// ------------------------------------------------------------------ the instanced parts
// Water-filled barrier, 1.5 m long (x), 0.9 m high, jersey profile across z.
function barrierGeometry(){
 const L=.75,prof=[[.27,0],[.27,.06],[.2,.28],[.12,.7],[.09,.82],[.06,.88],[0,.9]];
 return localGeometry(b=>{
  const q=b.quad;
  const dirt=h=>mix([.58,.52,.43],[1,1,1],smooth((h-.02)/.38));
  const P=(x,z,h)=>location(LOCAL,z,h,x);
  // Sides and crest: a band per profile step, both sides, with moulded ribs.
  for(const side of [-1,1])for(let j=0;j+1<prof.length;j++){
   const [za,ha]=prof[j],[zb,hb]=prof[j+1];
   const ca=dirt(ha),cb=dirt(hb);
   const k=b.xyz.length/3;
   const pts=side>0?[P(-L,za,ha),P(L,za,ha),P(L,zb,hb),P(-L,zb,hb)]:[P(L,-za,ha),P(-L,-za,ha),P(-L,-zb,hb),P(L,-zb,hb)];
   for(let e=0;e<4;e++)b.point(pts[e],e<2?ca:cb);
   b.indices.push(k,k+1,k+2,k,k+2,k+3);
  }
  // Ends: the profile closed, a lug on +x (two knuckles), sockets on -x.
  for(const e of [-L,L]){
   const s=e>0?1:-1;
   for(let j=0;j+1<prof.length;j++){
    const [za,ha]=prof[j],[zb,hb]=prof[j+1];
    const pts=[P(e,-za,ha),P(e,za,ha),P(e,zb,hb),P(e,-zb,hb)];
    if(s<0)q(pts[0],pts[1],pts[2],pts[3],dirt((ha+hb)/2).map(v=>v*.92));else q(pts[3],pts[2],pts[1],pts[0],dirt((ha+hb)/2).map(v=>v*.92));
   }
  }
  for(const h of [.18,.62]){
   box(q,LOCAL,0,h,L+.05,.16,.1,.1,[.82,.82,.8]);
   box(q,LOCAL,0,h,-L+.002,.17,.11,.004,[.18,.17,.16]);
  }
  // Locking pin through the knuckles.
  tube(q,P(L+.06,0,.1),P(L+.06,0,.84),.016,[.3,.3,.32],5);
  // Fill cap and drain plug, fork slots, moulded grip groove.
  lathe(q,P(.45,0,.895),[[.07,0],[.07,.03],[.055,.045]],[.85,.85,.83],8);
  for(const side of [-1,1]){
   for(const x of [-.38,.38]){
    const z=side*(.27-.004);
    const a=P(x-.14,z,.03),c=P(x+.14,z,.03),d=P(x+.14,z,.13),e=P(x-.14,z,.13);
    if(side>0)q(a,c,d,e,[.08,.07,.07]);else q(c,a,e,d,[.08,.07,.07]);
   }
   const z=side*(.12+.008),y0=.55,y1=.6;
   const a=P(-L*.8,z,y0),c=P(L*.8,z,y0),d=P(L*.8,z*.96,y1),e=P(-L*.8,z*.96,y1);
   if(side>0)q(a,c,d,e,[.62,.6,.58]);else q(c,a,e,d,[.62,.6,.58]);
  }
 });
}
// A stack of four tyres (0.62 m across, 0.2 m each) on a strap.
function tyreGeometry(){
 return localGeometry(b=>{
  const q=b.quad,n=8,ro=.31,ri=.19,w=.2,bev=.035;
  for(let t=0;t<4;t++){
   const y=t*w,top=t===3;
   const ring=(r,h)=>Array.from({length:n},(_,k)=>[r*Math.cos((k+t*.5)*TAU/n),y+h,r*Math.sin((k+t*.5)*TAU/n)]);
   const lo=ring(ro-bev,0),t0=ring(ro,bev),t1=ring(ro,w-bev),hi=ring(ro-bev,w);
   for(let k=0;k<n;k++){
    const j=(k+1)%n;
    q(t0[k],t1[k],t1[j],t0[j],C.tread);q(lo[k],t0[k],t0[j],lo[j],C.rubber);q(t1[k],hi[k],hi[j],t1[j],C.rubber);
   }
   if(top){
    const i0=ring(ri,w),i1=ring(ri,w-.16);
    for(let k=0;k<n;k++){const j=(k+1)%n;q(hi[k],i0[k],i0[j],hi[j],[.7,.7,.68]);q(i0[k],i1[k],i1[j],i0[j],[.02,.02,.02]);}
   }
  }
  // A white strap band facing out, either side.
  for(const z of [-1,1]){
   const a=[-.06,0,z*.315],bb=[.06,0,z*.315],c=[.06,.8,z*.315],d=[-.06,.8,z*.315];
   if(z<0)q(bb,a,d,c,[.78,.77,.73]);else q(a,bb,c,d,[.78,.77,.73]);
  }
 });
}
// A traffic cone (EN 13422, 750 mm): weighted square foot, a round body
// with two white retroreflective collars.
function coneGeometry(){
 return localGeometry(b=>{
  const q=b.quad;
  box(q,LOCAL,0,.018,0,.4,.036,.4,[.035,.035,.04]);
  box(q,LOCAL,0,.045,0,.3,.02,.3,[.05,.05,.055]);
  const r=h=>.135-(.135-.026)*h/.71;
  const bands=[[.055,.3,C.orange],[.3,.43,C.retro],[.43,.5,C.orange],[.5,.58,C.retro],[.58,.71,C.orange]];
  lathe(q,[0,0,0],[[r(.055),.055],...bands.flatMap(([a,bb])=>[[r(bb),bb]])],bands.map(x=>x[2]),10,false);
  lathe(q,[0,.71,0],[[r(.71),0],[.02,.012],[0,.016]],C.orange,10,false);
 });
}
// One crowd-control barrier, 2.3 m (x) by 1.1 m, hot-dip galvanised: frame
// tubes, 14 infill bars, flat feet across, hook and eye.
function fenceGeometry(){
 return localGeometry(b=>{
  const q=b.quad,L=1.15,steel=[.64,.66,.68],foot=[.5,.52,.54];
  const P=(x,h,z=0)=>location(LOCAL,z,h,x);
  for(const x of [-L,L])tube(q,P(x,.07),P(x,1.1),.019,steel,5);
  for(const h of [.18,1.08])tube(q,P(-L,h),P(L,h),.017,steel,5);
  for(let k=1;k<12;k++){const x=-L+2*L*k/12;tube(q,P(x,.18),P(x,1.08),.008,steel,3);}
  for(const x of [-L+.08,L-.08]){
   box(q,LOCAL,0,.012,x,.7,.024,.06,foot);
   tube(q,P(x,.024,0),P(x,.2,0),.012,foot,3);
  }
  // Hook onto the next barrier.
  tube(q,P(L,.95),P(L+.07,.9),.008,steel,3);
 });
}
// A printed scrim tied to a barrier's road face, 2.2 × 0.62 m, as a unit quad
// pair (front and back) mapped to one atlas region.
function scrimGeometry(){
 const L=1.1,h0=.34,h1=.96,z=-.03;
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute([-L,h0,z, L,h0,z, L,h1,z, -L,h1,z],3));
 // Read from the road side (-z): the print runs from +x to -x.
 g.setAttribute('uv',new T.Float32BufferAttribute([1,0, 0,0, 0,1, 1,1],2));
 g.setAttribute('color',new T.Float32BufferAttribute(new Array(12).fill(1),3));
 g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals();g.computeBoundingSphere();
 return g;
}

// ------------------------------------------------------------------ build
export function startArea(road,course,frames,{start,finish,mouths=[]}){
 mouths=mouths.map(m=>({side:m.side,from:m.from??m.k0,to:m.to??m.k1}));
 const tex=textures(),M=materials(tex);
 // Batches and instance lists, fresh for each gate (each gate's meshes cull on their own).
 let metal,print,plastic,flags,screens,glow,pools,marks,flutter,place;
 const geo={barrier:barrierGeometry(),tyre:tyreGeometry(),cone:coneGeometry(),fence:fenceGeometry(),scrim:scrimGeometry()};
 const items=[],slots=[],log=[],floods=[],gantries=[],paints=[],claims=[],lensMatrices=[];
 const routeYaw=(f,extra=0)=>-(Math.atan2(f.rx,f.ry)+extra);
 const yawOf=f=>Math.atan2(f.rx,f.ry);
 const gnd=(f,u,d=0,fallback=0)=>{const p=location(f,u,0,d),y=groundAt(p[0],p[2]);return y===-1?f.z+fallback:y;};
 const inMouth=(s,side)=>mouths.some(m=>m.side===side&&s>m.from-3&&s<m.to+3);
 // Placement of one instance at station s, offset u (right), local yaw.
 const put=(list,s,u,{yaw=0,dh=0,color,scale,lift=null}={})=>{
  const f=frameAt(frames,s),g=lift??gnd(f,u);
  const p=location(f,u,0);p[1]=g+dh;
  const it={p,yaw:yawOf(f)+yaw,color,s:scale,station:s,u,f};
  list.push(it);return it;
 };

 // ---------------------------------------------------------- emit one gate
 // One merged gantry per gate ('START gantry', 'FINISH gantry': Tests/road.mjs
 // and the camera's obstacles in Tools/look.js), paint per gate ('START paint').
 const per=[];
 const night=scene=>{const p=scene?.userData?.lightCycle?.state?.preset;return p?Math.max(p.lamps??0,.3*(1-(p.daylight??1))):(scene?.userData?.daylight==='dusk'?1:0);};
 const lens=new T.Color();
 // Time of day: lenses and pools light up when the street lamps do
 // (Tools/daylight.js presets: lamps), screens brighten a little.
 const onGlow=(r,scene)=>{const n=night(scene);M.glow.color.copy(lens.setRGB(.06+3.2*n,.06+3.0*n,.07+2.6*n));};
 const onPool=(r,scene)=>{const n=night(scene);M.pool.color.setRGB(.03*n,.026*n,.02*n);};
 const onScreen=(r,scene)=>{const n=night(scene);M.screen.color.setScalar(.72+.5*n);};
 const onFlag=()=>{M.windTime.value=(typeof performance!=='undefined'?performance.now():0)/1000%1000;};
 function emitGate(label,firstItem){
  const name=(label==='START'?'Start':'Finish')+' area ';
  const out={};
  const own=m=>{if(m)m.userData.ownShading=true;return m;};
  const [G]=gantries[gantries.length-1],[P]=paints[paints.length-1];
  out.gantry=own(G.emit(road,label+' gantry',{shadow:true}));
  out.paint=own(P.emit(road,label+' paint'));
  metal.mesh=out.metal=own(metal.emit(road,name+'metal',{shadow:true}));
  print.mesh=out.print=own(print.emit(road,name+'print',{shadow:true}));
  plastic.mesh=out.plastic=own(plastic.emit(road,name+'plastic',{shadow:true}));
  screens.mesh=out.screens=own(screens.emit(road,name+'screens'));
  out.glow=own(glow.emit(road,name+'floodlights'));
  out.pools=own(pools.emit(road,name+'floodlit pools'));
  if(out.screens){out.screens.castShadow=false;out.screens.onBeforeRender=onScreen;}
  if(out.glow){out.glow.castShadow=out.glow.receiveShadow=false;out.glow.onBeforeRender=onGlow;}
  if(out.pools){out.pools.castShadow=out.pools.receiveShadow=false;out.pools.renderOrder=-1;out.pools.onBeforeRender=onPool;}
  if(marks.indices.length){
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.Float32BufferAttribute(marks.xyz,3));
   g.setAttribute('color',new T.Float32BufferAttribute(marks.rgb,4));
   g.setIndex(marks.indices);g.computeVertexNormals();g.computeBoundingSphere();
   out.marks=own(new T.Mesh(g,M.marks));out.marks.name=name+'launch rubber';out.marks.receiveShadow=true;road.add(out.marks);
  }
  if(flags.indices.length){
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.Float32BufferAttribute(flags.xyz,3));
   g.setAttribute('color',new T.Float32BufferAttribute(flags.rgb,3));
   g.setAttribute('uv',new T.Float32BufferAttribute(flags.uv,2));
   g.setAttribute('flutter',new T.Float32BufferAttribute(flutter,2));
   g.setIndex(flags.indices);g.computeVertexNormals();g.computeBoundingSphere();
   g.boundingSphere.radius+=1;   // room for the wave
   out.flags=own(new T.Mesh(g,M.flag));out.flags.name=name+'flags';out.flags.castShadow=out.flags.receiveShadow=true;
   out.flags.onBeforeRender=onFlag;road.add(out.flags);
  }
  const inst={
   barrier:instances(road,geo.barrier,M.barrier,place.barrier,name+'water barriers',{colors:true}),
   tyre:instances(road,geo.tyre,M.rubber,place.tyre,name+'tyre stacks'),
   cone:instances(road,geo.cone,M.cone,place.cone,name+'cones'),
   fence:instances(road,geo.fence,M.alu,place.fence,name+'crowd fences'),
   scrim:instances(road,geo.scrim,M.scrim,place.scrim,name+'scrims',{shadow:false}),
  };
  if(inst.scrim){
   const rect=new Float32Array(place.scrim.length*4);
   place.scrim.forEach((it,k)=>rect.set([it.rect[0],it.rect[1],it.rect[2]-it.rect[0],it.rect[3]-it.rect[1]],k*4));
   inst.scrim.geometry=geo.scrim.clone();
   inst.scrim.geometry.setAttribute('scrimRect',new T.InstancedBufferAttribute(rect,4));
  }
  // Colliders (Tools/colliders.js): debris sources, instanced parts by
  // index, merged parts by the vertex and index ranges recorded while building.
  for(const it of items.slice(firstItem)){
   if(it.ranges){
    const parts=[];
    for(const [b,[v0,i0],[v1,i1]] of it.ranges)if(b.mesh&&v1>v0)parts.push([b.mesh,v0,v1,i0,i1]);
    it.src=parts.length?{type:'ranges',parts}:null;delete it.ranges;
   }
   if(it.water!=null){it.src=inst.barrier?{type:'inst',parts:[[inst.barrier,it.water]]}:null;delete it.water;}
   if(it.cone!=null){it.src=inst.cone?{type:'inst',parts:[[inst.cone,it.cone]]}:null;delete it.cone;}
   if(it.fence!=null){it.src=inst.fence?{type:'inst',parts:[[inst.fence,it.fence],...(inst.scrim?[[inst.scrim,it.fence]]:[])]}:null;delete it.fence;}
  }
  const triangles=Object.values(out).filter(Boolean).reduce((a,m)=>a+m.geometry.index.count/3,0)+
   Object.values(inst).filter(Boolean).reduce((a,m)=>a+m.geometry.index.count/3*m.count,0);
  per.push({label,triangles,counts:{barriers:place.barrier.length,tyres:place.tyre.length,cones:place.cone.length,fences:place.fence.length,
   flagVertices:flutter.length/2},drawn:Object.values(out).filter(Boolean).length+Object.values(inst).filter(Boolean).length+(label==='START'?1:0)});
 }
 for(const [S,label] of [[start,'START'],[finish,'FINISH']]){
  metal=batch(M.alu);print=printBatch(M.print);plastic=batch(M.plastic);flags=printBatch(M.flag);screens=printBatch(M.screen);
  glow=batch(M.glow);pools=printBatch(M.pool);marks=batch(M.marks);flutter=[];
  place={barrier:[],tyre:[],cone:[],fence:[],scrim:[]};
  const firstItem=items.length;
  const F=frameAt(frames,S),w=F.w,div=F.div||0,isStart=label==='START';
  const at=(u,h,d=0)=>location(F,u,h,d);
  const towerU=w+1.55,legTop=7.0,size=.4,beamH=6.62,depth=size;
  const G=batch(M.alu);
  // ---------------------------------------------------------- the gantry
  const fwd=[F.ry,0,-F.rx];
  for(const side of [-1,1]){
   const u0=side*towerU,base=gnd(F,u0,0,-.1)-F.z;
   // Base plate with four outriggers, on a levelled concrete pad.
   const pad=Math.max(base,0)+.06;
   box(G.quad,F,u0,(pad+Math.min(base,0)-.3)/2,0,1.2,pad-Math.min(base,0)+.3,1.2,C.concrete);
   box(G.quad,F,u0,pad+.012,0,.82,.024,.82,C.aluDark);
   for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){
    strut(G.quad,at(u0+a*.2,pad+.04,b*.2),at(u0+a*.62,pad+.04,b*.62),.06,C.aluDark);
    box(G.quad,F,u0+a*.66,pad+.03,b*.66,.16,.03,.16,C.black);
   }
   for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]])box(G.quad,F,u0+a*.33,pad+.045,b*.33,.04,.05,.04,C.black);
   // Ballast blocks on the outboard side.
   box(G.quad,F,u0+side*1.05,pad+.3,0,.6,.6,1.2,C.ballast);
   box(G.quad,F,u0+side*1.05,pad+.75,0,.6,.3,1.2,C.ballast);
   // The leg: a 400 mm truss to the corner block.
   truss(G.quad,at(u0,pad+.03,0),at(u0,beamH-size/2-.05,0),fwd,size,{segment:2.5});
   box(G.quad,F,u0,beamH,0,size+.1,size+.1,size+.1,C.node);
   // Leg skin: a printed sleeve over the lower half of each leg, three faces.
   const r=uvOf('leg_'+label),sk=size/2+.03,lo=pad+.4;
   for(const [ua,da,ub,db,eu,ed] of [[-side*sk,-sk,-side*sk,sk,-side*4,0],[-sk,-sk,sk,-sk,0,-4],[-sk,sk,sk,sk,0,4]])
    upright(print,at(u0+ua,0,da),at(u0+ub,0,db),lo,lo+1.9,r,at(u0+eu,1.5,ed));
  }
  // The beam, corner block to corner block.
  truss(G.quad,at(-towerU+size/2+.05,beamH,0),at(towerU-size/2-.05,beamH,0),[0,1,0],size,{segment:3});
  // The banner: a keder-framed skin under the beam on both faces.
  const half=towerU-.55,top=beamH-size/2-.06,bottom=top-1.04;
  for(const [face,name] of [[-depth/2-.05,'banner_'+label],[depth/2+.05,'banner_BACK']]){
   const r=uvOf(name),flip=face>0;
   const A=at(-half,bottom,face),B=at(half,bottom,face),Cc=at(half,top,face),D=at(-half,top,face);
   if(!flip)print.quadUV(A,B,Cc,D,r);else print.quadUV(B,A,D,Cc,r);
   for(const h of [bottom-.01,top+.01])tube(G.quad,at(-half,h,face),at(half,h,face),.018,C.alu,5);
   for(const u of [-half,half])tube(G.quad,at(u,bottom,face),at(u,top,face),.018,C.alu,5);
   // Bungee ties from the keder to the bottom chord.
   for(let k=0;k<=8;k++){const u=-half+2*half*k/8;tube(G.quad,at(u,top+.01,face),at(u,beamH-size/2+.02,face*.6),.006,C.black,3);}
  }
  // Floodlights: four LED heads on the approach face, tilted down onto the
  // grid (start) or the line (finish).
  for(const u of [-6.3,-2.5,2.5,6.3]){
   if(Math.abs(u)>half)continue;
   const h=beamH+size/2+.05,d=-depth/2-.02;
   box(G.quad,F,u,h+.05,d,.06,.12,.06,C.aluDark);
   strut(G.quad,at(u-.3,h+.1,d-.05),at(u+.3,h+.1,d-.05),.03,C.aluDark);
   for(const s of [-1,1])strut(G.quad,at(u+s*.29,h+.1,d-.05),at(u+s*.29,h+.3,d-.2),.025,C.aluDark);
   // The head: 0.55 × 0.36, tilted 40 degrees down toward the approach.
   const tilt=.7,ct=Math.cos(tilt),st=Math.sin(tilt);
   const c0=[0,.32,-.24];
   const H=(x,y,z)=>at(u+x,h+c0[1]+y*ct-z*st,d+c0[2]-(y*st+z*ct));
   const hx=.27,hy=.18,hz=.05;
   const corners=[[-hx,-hy,-hz],[hx,-hy,-hz],[hx,hy,-hz],[-hx,hy,-hz],[-hx,-hy,hz],[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz]].map(([x,y,z])=>H(x,y,z));
   for(const [a,b,c,e] of [[0,1,2,3],[5,4,7,6],[4,0,3,7],[1,5,6,2],[3,2,6,7],[4,5,1,0]])G.quad(corners[a],corners[b],corners[c],corners[e],C.housing);
   // Cooling fins on the back.
   for(let k=-2;k<=2;k++)G.quad(H(k*.09,-hy,-hz-.04),H(k*.09+.012,-hy,-hz-.04),H(k*.09+.012,hy,-hz-.04),H(k*.09,hy,-hz-.04),C.housing);
   // Lens (lit at dusk) on the face that looks down and back along the approach.
   const lens=[H(-hx+.03,-hy+.03,hz+.005),H(hx-.03,-hy+.03,hz+.005),H(hx-.03,hy-.03,hz+.005),H(-hx+.03,hy-.03,hz+.005)];
   glow.quad(lens[1],lens[0],lens[3],lens[2],[1,1,1]);
   floods.push({lens:lens.map(p=>p.slice()),u,label});
   // The lens as night-light.js reads a street lamp head (lampHeads: the
   // course scenery's lens colour, 0.29 × 0.045): the dusk pools then light
   // the grid and the car under the gantry too.
   const o=H(0,0,hz),X=H(1,0,hz).map((v,k)=>v-o[k]),N=H(0,0,hz+1).map((v,k)=>v-o[k]);
   lensMatrices.push(new T.Matrix4().makeBasis(new T.Vector3(...X),new T.Vector3(...N),new T.Vector3(...X).cross(new T.Vector3(...N)).negate())
    .scale(new T.Vector3(.29,.045,.36)).setPosition(...o));
  }
  // Floodlit pools on the grid or the line.
  {
   const lane=(div+w)/2,d0=isStart?-8:-3;
   for(const [u,len,wid] of [[lane,22,10],[-lane,16,9]]){
    const f0=frameAt(frames,S+d0-len/2),f1=frameAt(frames,S+d0+len/2);
    pools.quadUV(location(f0,u-wid/2,.03),location(f0,u+wid/2,.03),location(f1,u+wid/2,.03),location(f1,u-wid/2,.03),[0,0,1,1]);
   }
  }
  // ---------------------------------------------------------- start lights / finish board
  if(isStart){
   const hw=1.38,low=bottom-.86,high=bottom-.06,dep=.3;
   const plate=C.housing;
   // Housing: a deep box with a bevelled face frame, hung from the banner frame.
   box(G.quad,F,0,(low+high)/2,0,2*hw,high-low,dep,plate);
   box(G.quad,F,0,high-.03,-dep/2-.015,2*hw+.06,.06,.03,C.black);
   box(G.quad,F,0,low+.03,-dep/2-.015,2*hw+.06,.06,.03,C.black);
   for(const s of [-1,1])box(G.quad,F,s*(hw+.0),(low+high)/2,-dep/2-.015,.06,high-low,.03,C.black);
   for(const u of [-hw+.25,hw-.25])tube(G.quad,at(u,high,0),at(u,bottom-.01,-depth/2-.05),.02,C.alu,5);
   const lens=new T.CylinderGeometry(.115,.115,.04,20);
   lens.rotateX(Math.PI/2);
   const mat=new T.MeshBasicMaterial({name:'Start lamps',toneMapped:true});
   const inst=new T.InstancedMesh(lens,mat,LAMPS*2);
   const m=new T.Matrix4(),yaw=Math.atan2(F.ry,-F.rx);
   for(let j=0;j<LAMPS*2;j++){
    const column=j%LAMPS,row=Math.floor(j/LAMPS);
    const u=(column-(LAMPS-1)/2)*.5,h=low+.22+row*.36;
    const p=at(u,h,-dep/2-.012);
    m.makeRotationY(yaw).setPosition(p[0],p[1],p[2]);
    inst.setMatrixAt(j,m);inst.setColorAt(j,OFF);
    // A tube visor over each lamp: a half cylinder open below.
    const n=7,R=.15,len=.17;
    for(let k=0;k<n;k++){
     const a0=Math.PI*k/n,a1=Math.PI*(k+1)/n;
     const P0=d=>at(u+R*Math.cos(a0),h+R*Math.sin(a0),-dep/2-d),P1=d=>at(u+R*Math.cos(a1),h+R*Math.sin(a1),-dep/2-d);
     G.quad(P0(0),P1(0),P1(len),P0(len),C.black);G.quad(P0(len),P1(len),P1(0),P0(0),C.black);
    }
    // A bezel ring.
    for(let k=0;k<10;k++){const a0=TAU*k/10,a1=TAU*(k+1)/10,rr=.135,ri=.115;
     G.quad(at(u+ri*Math.cos(a0),h+ri*Math.sin(a0),-dep/2-.006),at(u+rr*Math.cos(a0),h+rr*Math.sin(a0),-dep/2-.006),
      at(u+rr*Math.cos(a1),h+rr*Math.sin(a1),-dep/2-.006),at(u+ri*Math.cos(a1),h+ri*Math.sin(a1),-dep/2-.006),[.12,.12,.13]);}
   }
   inst.name='Start lights';inst.computeBoundingSphere();inst.userData.ownShading=true;
   road.add(inst);lamps=inst;setStartLights(0);
  }else{
   // LED destination board under the finish banner.
   const hw=1.5,low=bottom-.66,high=bottom-.06;
   box(G.quad,F,0,(low+high)/2,0,2*hw+.1,high-low+.1,.16,C.housing);
   const r=screenUV('board');
   screens.quadUV(at(-hw,low,-.085),at(hw,low,-.085),at(hw,high,-.085),at(-hw,high,-.085),r);
   for(const u of [-hw+.2,hw-.2])tube(G.quad,at(u,high+.05,0),at(u,bottom-.01,-depth/2-.05),.02,C.alu,5);
  }
  gantries.push([G,label]);

  // ---------------------------------------------------------- photocells at the line
  for(const sd of [-1,1]){
   const m0=marker(metal)();
   const u=sd*(w+.78),g=gnd(F,u,0,-.09)-F.z,h0=Math.max(g,-.1);
   for(const [a,b] of [[.24,0],[-.14,.2],[-.14,-.2]])tube(metal.quad,at(u+a*sd,h0,b),at(u,h0+.82,0),.012,C.black,4);
   tube(metal.quad,at(u,h0+.6,0),at(u,h0+.98,0),.016,C.alu,5);
   box(metal.quad,F,u,h0+1.04,0,.15,.14,.11,C.housing);
   box(metal.quad,F,u-sd*.08,h0+1.04,0,.006,.08,.08,sd>0?[.9,.3,.05]:C.retro);
   glow.quad(at(u-sd*.084,h0+1.1,-.03),at(u-sd*.084,h0+1.1,.03),at(u-sd*.084,h0+1.13,.03),at(u-sd*.084,h0+1.13,-.03),[.1,1,.25]);
   items.push({kind:'delineator',x:at(u,0)[0],z:at(u,0)[2],r:.12,ranges:[[metal,m0,marker(metal)()]]});
  }
  // ---------------------------------------------------------- painted line, grid box, rubber
  {
   const paint=batch(M.paint);paints.push([paint,label]);
   const mU=(f,u,d=0)=>location(f,u,.012,d);
   // Paint tiles the worn texture in world metres.
   const quadPaint=(a,b,c,d,col)=>{const k=paint.xyz.length/3;for(const p of [a,b,c,d]){paint.point(p,col);paint.uv.push(p[0]*.45,p[2]*.45);}paint.indices.push(k,k+1,k+2,k,k+2,k+3);};
   if(isStart){
    // A solid start line over our carriageway, 0.4 m.
    const u0=div+.12,u1=w-.12;
    for(let u=u0;u<u1-.01;u+=1){const ua=u,ub=Math.min(u+1,u1);quadPaint(mU(F,ua,-.2),mU(F,ub,-.2),mU(F,ub,.2),mU(F,ua,.2),C.white);}
    // Grid box as on a race grid: a front line and two sides, open behind.
    // Its old rear line lay across the bars of the pedestrian crossing.
    // Round the car's own place: play.js stands it 1.75 m inside the right edge.
    const c=w-(F.shoulder||0)-1.75;
    const outline=(s0,s1,u0,u1)=>{const a=frameAt(frames,s0),b=frameAt(frames,s1);quadPaint(mU(a,u0),mU(a,u1),mU(b,u1),mU(b,u0),C.white);};
    outline(S-6.4,S-1.1,c-1.38,c-1.26);
    outline(S-6.4,S-1.1,c+1.26,c+1.38);
    outline(S-1.22,S-1.1,c-1.26,c+1.26);
    // Launch rubber: two dark streaks per rear wheel from the box, fading.
    for(let r=0;r<14;r++){
     const sA=S-5.2+r*1.4,sB=sA+1.4,a=frameAt(frames,sA),b=frameAt(frames,sB);
     const fade=Math.pow(1-r/14,1.6),k0=marks.xyz.length/3;
     for(const off of [-.8,.8])for(const lane of [0]){
      const uA=c+off+.03*Math.sin(r*.9+off),uB=c+off+.03*Math.sin(r*.9+.9+off),hw2=.13;
      const k=marks.xyz.length/3;
      for(const [p,al] of [[location(a,uA-hw2,.014),fade],[location(a,uA+hw2,.014),fade],[location(b,uB+hw2,.014),fade*.85],[location(b,uB-hw2,.014),fade*.85]]){
       marks.xyz.push(...p);marks.rgb.push(.02,.02,.022,al*.62);
      }
      marks.indices.push(k,k+1,k+2,k,k+2,k+3);
     }
    }
   }else{
    // Chequered band across the whole road, edged with solid white.
    const cells=Math.floor((2*w-.6)/.3);
    for(let j=0;j<cells;j++)for(let r=0;r<2;r++){
     const u=-cells*.15+j*.3,d=r*.3-.3;
     quadPaint(mU(F,u,d),mU(F,u+.3,d),mU(F,u+.3,d+.3),mU(F,u,d+.3),(j+r)%2?[.03,.03,.035]:C.white);
    }
    for(const d of [-.42,.3])for(let u=-cells*.15;u<cells*.15-.01;u+=1){const ub=Math.min(u+1,cells*.15);quadPaint(mU(F,u,d),mU(F,ub,d),mU(F,ub,d+.12),mU(F,u,d+.12),C.white);}
   }
  }
  // ---------------------------------------------------------- water-filled barriers
  // Each leg: a short wall wrapped round the upstream face; and at the start
  // the closed side street. Alternating red and white.
  let colour=0;
  const barrierRun=(s0,s1,u,{dh=0}={})=>{
   const n=Math.max(1,Math.round(Math.abs(s1-s0)/1.52)),step=(s1-s0)/n;
   for(let k=0;k<n;k++){
    const s=s0+step*(k+.5);
    const it=put(place.barrier,s,u,{yaw:hash(s,u)*.03-.015,color:(colour++)%2?C.white:C.red,dh});
    items.push({kind:'waterBarrier',water:place.barrier.length-1,x:it.p[0],z:it.p[2],yaw:routeYaw(it.f,it.yaw-yawOf(it.f)),hl:.76,hw:.28});
   }
  };
  for(const side of [-1,1]){
   const u0=side*towerU;
   // Across the leg's upstream face and along its inside.
   const across=(s,ua,ub)=>{
    const n=Math.round(Math.abs(ub-ua)/1.52);
    for(let k=0;k<n;k++){
     const u=ua+(ub-ua)*(k+.5)/n;
     const it=put(place.barrier,s,u,{yaw:Math.PI/2+hash(s,u)*.03,color:(colour++)%2?C.white:C.red});
     items.push({kind:'waterBarrier',water:place.barrier.length-1,x:it.p[0],z:it.p[2],yaw:routeYaw(it.f,it.yaw-yawOf(it.f)),hl:.76,hw:.28});
    }
   };
   across(S-1.25,u0-side*.76,u0+side*2.28);
   barrierRun(S-.35,S+1.17,u0-side*.62);
  }
  // Tyre stacks: inside each leg, two deep behind the barriers.
  const tyreWall=(s0,s1,u,rows=2,side=1)=>{
   const n=Math.max(1,Math.round(Math.abs(s1-s0)/.63));
   for(let k=0;k<n;k++)for(let r=0;r<rows;r++){
    const s=s0+(s1-s0)*(k+.5)/n,uu=u+side*r*.6+(r%2)*.0;
    const it=put(place.tyre,s+(r%2?.31:0),uu,{yaw:hash(s,uu)*3});
    items.push({kind:'barrier',x:it.p[0],z:it.p[2],r:.33});
   }
  };
  // ---------------------------------------------------------- crowd fencing
  const fenceRun=(s0,s1,u,face)=>{
   const n=Math.max(1,Math.floor((s1-s0)/2.33));
   for(let k=0;k<n;k++){
    const s=s0+2.33*(k+.5),flip=face>0?Math.PI:0;
    const it=put(place.fence,s,u,{yaw:flip+hash(s)*.02});
    const sc=put(place.scrim,s,u,{yaw:flip+hash(s)*.02});
    sc.rect=uvOf('scrim_'+((k+(face>0?1:0))%4));
    items.push({kind:'fence',x:it.p[0],z:it.p[2],yaw:routeYaw(it.f,it.yaw-yawOf(it.f)),hl:1.17,hw:.04,fence:place.fence.length-1});
   }
  };
  // ---------------------------------------------------------- cones
  const cone=(s,u)=>{const f=frameAt(frames,s);const onRoad=Math.abs(u)<f.w;
   const it=put(place.cone,s,u,{yaw:hash(s,u)*TAU,lift:onRoad?f.z+.005:null});
   items.push({kind:'cone',x:it.p[0],z:it.p[2],r:.13,cone:place.cone.length-1});};
  // ---------------------------------------------------------- the marshals' post
  const post=isStart?{s:S+8,u:w+2.8,face:-1}:{s:S+6,u:-(w+3.4),face:1};
  if(post){
   const B=[print,metal,screens,plastic],m0=B.map(b=>marker(b)());
   marshalPost(frameAt(frames,post.s),post.u,post.face,label,{metal,print,plastic,screens,gnd});
   const m1=B.map(b=>marker(b)());
   const pf=frameAt(frames,post.s),pc=location(pf,post.u,0);
   items.push({kind:'awning',x:pc[0],z:pc[2],yaw:routeYaw(pf),hl:1.55,hw:1.55,
    ranges:B.map((b,k)=>[b,m0[k],m1[k]])});
  }
  // ---------------------------------------------------------- start clock (start), cable ramps
  if(isStart){
   const s=S+2.6,u=w+2.0,f=frameAt(frames,s),g=gnd(f,u,0,-.09)-f.z;
   const P=(du,h,dd=0)=>location(f,u+du,g+h,dd);
   const cv=marker(metal)(),sv=marker(screens)();
   const ends=()=>[[metal,cv,marker(metal)()],[screens,sv,marker(screens)()]];
   for(const du of [-.55,.55]){tube(metal.quad,P(du,0),P(du,2.05),.035,C.aluDark,6);box(metal.quad,f,u+du,g+.02,0,.3,.04,.5,C.black);}
   box(metal.quad,f,u,g+1.72,0,1.3,.74,.12,C.housing);
   const r=screenUV('clock_START');
   screens.quadUV(P(-.6,1.38,-.065),P(.6,1.38,-.065),P(.6,2.06,-.065),P(-.6,2.06,-.065),r);
   const c=location(f,u,0);
   items.push({kind:'sign',x:c[0],z:c[2],yaw:routeYaw(f),hl:.7,hw:.25,ranges:ends()});
  }
  // Cable ramp from the line to the post, over the verge.
  {
   const s=S+4.6,sd=Math.sign(post.u),u0=sd*(w+.75),u1=sd*(w+4.5),n=Math.max(1,Math.round(Math.abs(u1-u0)/.9));
   for(let k=0;k<n;k++){
    const ua=u0+(u1-u0)*k/n,ub=u0+(u1-u0)*(k+1)/n,f=frameAt(frames,s);
    const g=Math.max(gnd(f,(ua+ub)/2,0,-.09)-f.z,-.2);
    const P=(u,h,d)=>location(f,u,g+h,d);
    const prof=[[-.25,0],[-.09,.05],[.09,.05],[.25,0]];
    for(let j=0;j<3;j++){
     const [da,ha]=prof[j],[db,hb]=prof[j+1];
     plastic.quad(P(ua,ha,da),P(ua,hb,db),P(ub,hb,db),P(ub,ha,da),j===1?C.yellow:[.06,.06,.06]);
    }
    plastic.quad(P(ua+(ub-ua)*.02,.0505,-.08),P(ua+(ub-ua)*.02,.0505,.08),P(ua+(ub-ua)*.08,.0505,.08),P(ua+(ub-ua)*.08,.0505,-.08),[.04,.04,.04]);
   }
  }
  // ---------------------------------------------------------- the layout around each gate
  if(isStart){
   // Cones on the median nose and the kerb edges, funnelling to the line.
   for(let s=S-30;s<=S+14;s+=6){if(Math.abs(s-S)<3)continue;const f=frameAt(frames,s);cone(s,f.w-.35);}
   for(const s of [S-12,S-6,S+6,S+12])cone(s,(frameAt(frames,s).div||0)+.3);
   // Water barriers close the side street on the left (its mouth), set back from our lanes.
   for(const m of mouths)if(m.side<0&&m.to>S-45&&m.from<S+20){
    const f=frameAt(frames,(m.from+m.to)/2);
    barrierRun(m.from+.5,m.to-.5,-(f.w+1.4));
    // A second line staggered behind, as a proper closure.
    barrierRun(m.from+1.25,m.to-1.25,-(f.w+2.1));
    cone(m.from-1,-(f.w-.35));cone(m.to+1,-(f.w-.35));
   }
   // Crowd fences behind the promenade (right) and the far pavement (left).
   for(const [a,b] of [[S-40,S+40]]){
    let run=null;
    for(let s=a;s<=b;s+=1){const ok=!inMouth(s,1);if(ok&&run===null)run=s;if((!ok||s===b)&&run!==null){if(s-run>3)fenceRun(run,s,w+4.95,-1);run=null;}}
    run=null;
    for(let s=a;s<=b;s+=1){const ok=!inMouth(s,-1);if(ok&&run===null)run=s;if((!ok||s===b)&&run!==null){if(s-run>3)fenceRun(run,s,-(w+4.5),1);run=null;}}
   }
   // Tyre stacks against the left leg's outboard ballast and at the median nose.
   tyreWall(S-3.2,S-1.9,-(towerU+1.6),2,-1);
   tyreWall(S+1.9,S+3.2,towerU+1.75,1,1);
  }else{
   // Finish: cones along the kerbs into the line, tyre walls past it on
   // both verges where a braking car runs wide, fences beyond them.
   for(let s=S-24;s<=S+30;s+=6){if(Math.abs(s-S)<3)continue;const f=frameAt(frames,s);cone(s,f.w-.35);cone(s,-(f.w-.35));}
   for(const side of [-1,1]){
    let run=null;
    for(let s=S+9;s<=S+34;s+=1){const ok=!inMouth(s,side);if(ok&&run===null)run=s;if((!ok||s===S+34)&&run!==null){if(s-run>3)tyreWall(run,s,side*(w+1.25),1,side);run=null;}}
   }
   for(const [side,a,b] of [[1,S-36,S+10],[-1,S-36,S-4]]){
    let run=null;
    for(let s=a;s<=b;s+=1){const ok=!inMouth(s,side);if(ok&&run===null)run=s;if((!ok||s===b)&&run!==null){if(s-run>3)fenceRun(run,s,side*(w+4.6),-side);run=null;}}
   }
  }
  // ---------------------------------------------------------- flags
  {
   const sd=Math.sign(post.u);
   const poles=isStart?[[S+13,w+5.6,'flag_gr'],[S+15.5,w+5.6,'flag_ev'],[S+18,w+5.6,'flag_chq']]:
    [[S+11,-(w+5.4),'flag_gr'],[S+13.5,-(w+5.4),'flag_ev'],[S+16,-(w+5.4),'flag_chq']];
   for(const [s,u,name] of poles){
    const f=frameAt(frames,s),g=gnd(f,u,0,-.09)-f.z,H=7.2;
    const fv=marker(metal)();
    lathe(metal.quad,location(f,u,g),[[.05,0],[.045,H*.5],[.035,H]],C.white,8,false);
    lathe(metal.quad,location(f,u,g+H),[[.045,0],[.045,.06],[0,.09]],[.8,.7,.3],8,false);
    box(metal.quad,f,u,g+.06,0,.5,.12,.5,C.concrete);
    // The flag flies inland, with the sea breeze (toward -u), 1.8 × 1.2 m.
    flagCloth(flags,flutter,f,u,g+H-.12,-1,1.8,1.2,uvOf(name),hash(s));
    const c=location(f,u,0);
    items.push({kind:'pole',x:c[0],z:c[2],r:.08});
   }
   // Feather flags along the fences, behind them.
   const feathers=[];
   if(isStart){for(let s=S-36;s<=S+36;s+=9)if(Math.abs(s-S)>3){feathers.push([s,w+5.9]);if(!inMouth(s,-1))feathers.push([s+4.5,-(w+5.4)]);}}
   else for(let s=S-30;s<=S+12;s+=9)if(Math.abs(s-S)>3)feathers.push([s,w+5.7]);
   feathers.forEach(([s,u],k)=>{
    const f=frameAt(frames,s),g=gnd(f,u,0,-.09)-f.z;
    featherFlag(flags,flutter,metal,f,u,g,uvOf('feather_'+(k%3)),hash(s,u),3.6+.4*hash(u,s));
    const c=location(f,u,0);claims.push([c[0],c[2],.5]);
   });
  }
  log.push({label,station:S,centre:at(0,0),towers:[-towerU,towerU],post});
  // Course car and van slots (Tools/course-dressing.js places the models).
  if(isStart){
   slots.push({kind:'course-car',model:'suv',s:S+19,u:w+2.75,rel:0,color:0xf1f1ee});
   slots.push({kind:'course-van',model:'van',s:S+26.5,u:w+2.85,rel:0,color:0xeeeeea});
  }else{
   slots.push({kind:'course-car',model:'suv',s:S+16,u:-(w+3.3),rel:Math.PI,color:0xf1f1ee});
  }
  emitGate(label,firstItem);
 }
 if(lensMatrices.length){
  const lensMesh=new T.InstancedMesh(new T.CylinderGeometry(.7071,.7071,1,4,1).rotateY(Math.PI/4),
   new T.MeshStandardMaterial({name:'Attica_Course scenery',color:0xffffff,roughness:.3}),lensMatrices.length);
  const lensColour=new T.Color(0xeee7ce);
  lensMatrices.forEach((m,k)=>{lensMesh.setMatrixAt(k,m);lensMesh.setColorAt(k,lensColour);});
  lensMesh.name='Gantry flood lenses';lensMesh.userData.ownShading=true;lensMesh.castShadow=false;
  lensMesh.computeBoundingSphere();road.add(lensMesh);
 }
 // Footprints Tools/course-dressing.js claims before it places anything.
 for(const it of items)claims.push([it.x,it.z,(it.r||Math.max(it.hl||0,it.hw||0))+.25]);
 road.userData.startArea={items,slots,floods,claims,gates:per,
  triangles:per.reduce((a,g)=>a+g.triangles,0)};
 return log.map(({label,station,centre,towers})=>({label,station,centre,towers}));
}

// A flag on a pole at (f, u, top h): the hoist at the pole, flying toward
// side (-1: -u) with width × height, from an atlas rect.
function flagCloth(flags,flutter,f,u,h,side,width,height,r,phase){
 const nx=10,ny=5;
 const k0=flags.xyz.length/3;
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
  const x=i/nx,y=j/ny;
  // Hanging a little: the fly end droops and the cloth bows.
  const p=location(f,u+side*(.06+x*width),h-height+y*height-x*x*.12,.04*Math.sin(x*3+phase));
  flags.xyz.push(...p);flags.rgb.push(1,1,1);
  flags.uv.push(r[0]+(r[2]-r[0])*x,r[1]+(r[3]-r[1])*y);
  flutter.push(x,phase*6+y*.8);
 }
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const a=k0+j*(nx+1)+i,b=a+1,c=a+nx+2,d=a+nx+1;
  flags.indices.push(a,b,c,a,c,d);
 }
}
// A feather flag: a bowed pole and a tall printed sail with a rounded top.
function featherFlag(flags,flutter,metal,f,u,g,r,phase,H){
 const side=u>0?-1:1,w=.72;
 const P=(du,h)=>location(f,u+side*du,g+h);
 // Ground spike and the pole, bending over the top toward the fly side.
 tube(metal.quad,P(0,-.05),P(0,H*.62),.018,[.3,.32,.34],5);
 const bend=[[0,H*.62],[.05,H*.8],[.18,H*.93],[.38,H*.99],[.62,H]];
 for(let k=0;k+1<bend.length;k++)tube(metal.quad,P(bend[k][0],bend[k][1]),P(bend[k+1][0],bend[k+1][1]),.012,[.3,.32,.34],4);
 box(metal.quad,f,u,g+.02,0,.36,.04,.36,C.black);
 // Sail: rows up the pole, the fly edge follows the bend; the top rounds off.
 const rows=8,cols=3,k0=flags.xyz.length/3;
 const bottom=.55;
 for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
  const y=j/rows,x=i/cols,h=bottom+(H-bottom)*y;
  // Width narrows near the top to meet the bent tip.
  const top=smooth((y-.6)/.4);
  const lead=y>.62?lerp(0,.62,smooth((y-.62)/.38)):0;
  const ww=w*(1-.35*top);
  const du=lead+x*ww*(1-top*.4);
  const hh=h-top*x*.25;
  flags.xyz.push(...location(f,u+side*(.03+du),g+hh,0));flags.rgb.push(1,1,1);
  flags.uv.push(r[0]+(r[2]-r[0])*x,r[1]+(r[3]-r[1])*y);
  flutter.push(x*.6,phase*6+y*1.5);
 }
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const a=k0+j*(cols+1)+i,b=a+1,c=a+cols+2,d=a+cols+1;
  flags.indices.push(a,b,c,a,c,d);
 }
}
// The marshals' post at (f, u), its open side toward the road (face: -1
// the road is at -u). A 3 m pagoda tent with a printed valance, a table
// with two timing screens and a laptop, two folding chairs, a radio and a
// crate; a white back wall.
function marshalPost(f,u,face,label,{metal,print,plastic,screens,gnd}){
 const g=Math.max(gnd(f,u,0,-.09)-f.z,-.3);
 // Local: a along the road (d), b across toward the road side (-face*u).
 const P=(a,b,h)=>location(f,u+face*b,g+h,a);
 const eye=b=>location(f,u+face*b,g+1.5,0);
 const hw=1.5,eave=2.25,apex=3.55,leg=[.74,.76,.78];
 for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
  const foot=gnd(f,u+face*b*hw,a*hw,g)-f.z;
  box(metal.quad,f,u+face*b*hw,(foot+g+2.24)/2,a*hw,.04,g+2.24-foot,.04,leg);
  box(metal.quad,f,u+face*b*hw,foot+.01,a*hw,.16,.02,.16,leg);
  // Weight bags on the feet.
  box(plastic.quad,f,u+face*b*hw,foot+.08,a*hw+(a>0?-.18:.18),.22,.16,.12,[.08,.08,.09]);
 }
 // Scissor frame under the roof edge.
 for(let k=0;k<4;k++){
  const c=[[-1,-1],[1,-1],[1,1],[-1,1]];
  const [a0,b0]=c[k],[a1,b1]=c[(k+1)%4];
  for(let t=0;t<3;t++){
   const x0=t/3,x1=(t+1)/3;
   const A=(x,h)=>P(lerp(a0,a1,x)*hw,lerp(b0,b1,x)*hw,h);
   tube(metal.quad,A(x0,eave-.02),A(x1,eave-.4),.012,leg,4);tube(metal.quad,A(x0,eave-.4),A(x1,eave-.02),.012,leg,4);
  }
 }
 // Pagoda roof: concave panels rising to a tall peak, in the fabric print.
 const fab=uvOf('fabric'),rows=5;
 const corner=[[-1,-1],[1,-1],[1,1],[-1,1]];
 const roofAt=(a,b,t)=>{const r=1-t,h=eave+(apex-eave)*Math.pow(t,1.9);return P(a*(hw+.06)*r,b*(hw+.06)*r,h);};
 for(let k=0;k<4;k++){
  const [a0,b0]=corner[k],[a1,b1]=corner[(k+1)%4];
  for(let j=0;j<rows;j++){
   const t0=j/rows,t1=(j+1)/rows;
   const A=roofAt(a0,b0,t0),B=roofAt(a1,b1,t0),Cc=roofAt(a1,b1,t1),D=roofAt(a0,b0,t1);
   const ru=[fab[0],fab[1]+(fab[3]-fab[1])*t0,fab[2],fab[1]+(fab[3]-fab[1])*t1];
   print.quadUV(A,B,Cc,D,ru);
  }
 }
 // Finial.
 tube(metal.quad,P(0,0,apex-.05),P(0,0,apex+.35),.012,leg,4);
 // Valance with the print on all four sides (the road side reads TIMING).
 const val=uvOf('valance_'+label);
 for(let k=0;k<4;k++){
  const [a0,b0]=corner[k],[a1,b1]=corner[(k+1)%4],e=hw+.06;
  upright(print,P(a0*e,b0*e,0),P(a1*e,b1*e,0),eave-.3,eave,val,P((a0+a1)*3,(b0+b1)*3,1.5));
 }
 // Back wall (away from the road) with a slight sag.
 {
  const e=hw,b=-1;
  const r=uvOf('fabric');
  print.quadUV(P(-e,b*e,.06),P(e,b*e,.06),P(e,b*e,eave-.02),P(-e,b*e,eave-.02),r);
 }
 // Table with a cloth to the ground on the road side.
 const tb=.35,th=.74;
 box(plastic.quad,f,u+face*tb,g+th,0,.76,.04,1.82,C.white);
 for(const [a,b] of [[-.82,-.3],[.82,-.3],[-.82,.3],[.82,.3]])tube(metal.quad,P(a,tb+b,0),P(a,tb+b,th),.015,leg,4);
 upright(print,P(-.91,tb+.38,0),P(.91,tb+.38,0),.02,th,uvOf('valance_'+label),P(0,6,1));
 // Two monitors on stands, toward the back of the table, facing the road.
 [[-.45,'monitor_0'],[.45,'monitor_1']].forEach(([a,name])=>{
  const sb=tb-.18;
  box(plastic.quad,f,u+face*sb,g+th+.02,a,.18,.02,.22,[.06,.06,.07]);
  tube(metal.quad,P(a,sb,th+.02),P(a,sb,th+.2),.02,[.1,.1,.11],4);
  const W=.29,H0=th+.16,H1=th+.48;
  box(plastic.quad,f,u+face*(sb-.02),g+(H0+H1)/2,a,.035,H1-H0+.03,2*W+.03,[.05,.05,.055]);
  const r=screenUV(name),z=sb+.002;
  upright(screens,P(a-W,z,0),P(a+W,z,0),H0,H1,r,P(0,6,1.5));
 });
 // Laptop, radio, a timing printer box.
 box(plastic.quad,f,u+face*(tb+.12),g+th+.03,-.05,.26,.02,.36,[.12,.12,.13]);
 {const A=P(-.23,tb+.0,th+.04),B=P(.13,tb+.0,th+.04),Cc=P(.13,tb-.06,th+.27),D=P(-.23,tb-.06,th+.27);plastic.quad(A,B,Cc,D,[.1,.1,.11]);plastic.quad(D,Cc,B,A,[.1,.1,.11]);}
 box(plastic.quad,f,u+face*(tb+.05),g+th+.1,.75,.06,.16,.05,[.03,.03,.03]);
 box(plastic.quad,f,u+face*(tb-.05),g+th+.06,-.72,.22,.1,.26,[.85,.85,.82]);
 // Two folding chairs behind the table.
 for(const a of [-.45,.45]){
  const b=tb-.75,blue=[.1,.22,.42];
  box(plastic.quad,f,u+face*b,g+.45,a,.42,.035,.42,blue);
  {const A=P(a-.21,b-.2,.47),B=P(a+.21,b-.2,.47),Cc=P(a+.21,b-.26,.9),D=P(a-.21,b-.26,.9);plastic.quad(A,B,Cc,D,blue);plastic.quad(D,Cc,B,A,blue);}
  for(const [x,y] of [[-.19,-.19],[.19,-.19],[-.19,.19],[.19,.19]])tube(metal.quad,P(a+x,b+y,0),P(a+x*.9,b+y*.9,.45),.01,leg,4);
 }
 // A kit crate and a cooler by the back leg.
 box(plastic.quad,f,u+face*(-1.0),g+.2,1.0,.4,.4,.55,C.wood);
 box(plastic.quad,f,u+face*(-1.05),g+.18,.45,.36,.36,.45,[.75,.12,.1]);
}
