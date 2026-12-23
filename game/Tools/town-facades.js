// Procedural facade atlases for the Riviera buildings (Tools/course-town.js).
// Two 1024 px sheets share one material: facades (sheet A, u in 0..1) and
// parts (sheet B, u in 1..2). Each sheet has a mask: red marks glass that can
// be lit at dusk, green marks plaster that takes the building's tint, blue
// marks smooth glass and metal. No image files: everything is painted here.

export const SIZE=1024;
// Sheet A: sixteen 256 px bays, each one 3.2 m wide by one 3.1 m storey.
export const BAY={plain:0,louvre:1,louvreShut:2,roll:3,rollShut:4,door:5,doorRoll:6,doorLouvre:7,
  small:8,stair:9,shop:10,shutter:11,lobby:12,parking:13,stone:14,picture:15};
export const BAY_W=3.2,FLOOR=3.1;
// Sheet B regions in pixels [x0,y0,x1,y1].
const B={
  rail:[0,0,256,128],glassRail:[256,0,512,128],parapet:[512,0,768,128],clearRail:[768,0,1024,128],
  canvas:[0,128,256,256],stripe:[256,128,512,256],wide:[512,128,768,256],hedge:[768,128,1024,256],
  roof:[0,256,256,384],tiles:[256,256,512,384],panel:[512,256,768,384],flowers:[768,256,1024,384],
  ac:[0,384,128,512],tank:[128,384,256,512],lamp:[256,384,384,512],pergola:[384,384,512,512],
  gate:[512,384,640,512],wall:[640,384,768,512],edge:[768,384,896,512],white:[896,384,1024,512],
  kiosk:[0,640,256,768],pump:[256,640,384,768],car:[384,640,512,768],floor:[512,640,640,768],
  ceiling:[640,640,768,768],pool:[768,640,896,768],garden:[896,640,1024,768],
};
for(let k=0;k<8;k++)B['sign'+k]=[(k&3)*256,512+(k>>2)*64,(k&3)*256+256,576+(k>>2)*64];
// Distant massing: one strip per storey, sixteen bays across.
export const STRIPS=['balcony','window','villa','shop','plain','stone','penthouse','lobby'];
STRIPS.forEach((s,k)=>B['far_'+s]=[0,768+k*32,1024,800+k*32]);
export const SIGN={taverna:0,cafe:1,fish:2,pharmacy:3,market:4,kiosk:5,bar:6,fuel:7};

const inset=1.5;
function uvRect([x0,y0,x1,y1],sheet){
  return [sheet+(x0+inset)/SIZE,1-(y1-inset)/SIZE,sheet+(x1-inset)/SIZE,1-(y0+inset)/SIZE];
}
export function bayUV(k){
  const x=(k&3)*256,y=(k>>2)*256;
  return uvRect([x+1,y+1,x+255,y+255],0);
}
// The stone bay at true scale: a piece w metres wide and h high, hung from
// its top edge so the coping always meets a whole course.
export const STONE_W=BAY_W;
export function stoneUV(w,h){
  const [u0,v0,u1,v1]=bayUV(BAY.stone);
  return [u0,v1-(v1-v0)*Math.min(1,h/FLOOR),u0+(u1-u0)*Math.min(1,w/BAY_W),v1];
}
export const PART=Object.fromEntries(Object.entries(B).map(([k,r])=>[k,uvRect(r,1)]));
// Sheet C (u in 2..3): ground covers, garden and street parts, car parts,
// church parts, more shop bays and signs (round 2: lots, streets, life).
const C={
  paving:[0,0,256,256],lawn:[256,0,512,256],gravel:[512,0,768,256],rubble:[768,0,1024,256],
  citrus:[0,256,128,384],vine:[128,256,256,384],washing:[256,256,512,384],
  bulbs:[512,256,640,320],glass:[640,256,704,320],tyre:[704,256,768,320],tail:[768,256,832,320],
  head:[832,256,896,320],plate:[896,256,960,320],dark:[960,256,1024,320],
  menu:[512,320,576,384],fridge:[576,320,640,384],cloth:[640,320,704,384],bin:[704,320,768,384],
  pot:[768,320,832,384],cane:[832,320,896,384],wood:[896,320,960,384],glowPanel:[960,320,1024,384],
  belfry:[0,384,128,512],churchWin:[128,384,256,512],churchDoor:[256,384,384,512],kerb:[384,384,512,512],
  scallop:[512,384,768,512],weeds:[768,384,1024,512],
  shopCafe:[0,512,256,768],shopBakery:[256,512,512,768],shopMarket:[512,512,768,768],shopGlass:[768,512,1024,768],
  signHotel:[0,768,256,832],signHotelB:[256,768,512,832],signSuper:[512,768,1024,832],
};
export const SIGNS2=12;
for(let k=0;k<SIGNS2;k++)C['more'+k]=[(k&3)*256,832+(k>>2)*64,(k&3)*256+256,896+(k>>2)*64];
for(const [k,r] of Object.entries(C))PART[k]=uvRect(r,2);
// Far strips keep their exact ends so sixteen bays map to u in 0..1 of the strip.
for(const s of STRIPS){
  const [x0,y0,x1,y1]=B['far_'+s];
  PART['far_'+s]=[1+x0/SIZE,1-(y1-1)/SIZE,1+x1/SIZE,1-(y0+1)/SIZE];
}

// ---------------------------------------------------------------- painting

function rng(seed){return()=>((seed=Math.imul(seed^seed>>>15,0x2c1b3c6d)+0x297a2d39>>>0)/4294967296);}

function sheet(){
  const c=document.createElement('canvas');c.width=c.height=SIZE;
  return c;
}

// A painter draws colour and mask together. Mask values are 0..1 for
// glow (lit glass), tint (plaster) and smooth (glass, metal).
function painter(color,mask){
  const c=color.getContext('2d'),m=mask.getContext('2d');
  const rgb=v=>`rgb(${Math.round(v[0]*255)},${Math.round(v[1]*255)},${Math.round(v[2]*255)})`;
  const p={c,m,
    frame(x,y,sx,sy){for(const g of [c,m])g.setTransform(sx,0,0,-sy,x,y);},
    reset(){for(const g of [c,m])g.setTransform(1,0,0,1,0,0);},
    rect(x,y,w,h,col,mk=[0,0,0]){c.fillStyle=col;c.fillRect(x,y,w,h);if(mk){m.fillStyle=rgb(mk);m.fillRect(x,y,w,h);}},
    shade(x,y,w,h,alpha,col='0,0,0'){c.fillStyle=`rgba(${col},${alpha})`;c.fillRect(x,y,w,h);},
    grad(x,y,w,h,stops,vertical=true,mk){
      const g=vertical?c.createLinearGradient(0,y,0,y+h):c.createLinearGradient(x,0,x+w,0);
      stops.forEach(([t,col])=>g.addColorStop(t,col));
      c.fillStyle=g;c.fillRect(x,y,w,h);
      if(mk){m.fillStyle=rgb(mk);m.fillRect(x,y,w,h);}
    },
    mask(x,y,w,h,mk){m.fillStyle=rgb(mk);m.fillRect(x,y,w,h);},
  };
  return p;
}

const PLASTER='rgb(247,245,240)';
const TINT=[0,1,0];

// Glass with a sky reflection, dark interior and an optional curtain.
function glass(p,x,y,w,h,r,{curtain=0,lit=1}={}){
  p.grad(x,y,w,h,[[0,'rgb(38,44,50)'],[.55,'rgb(62,74,86)'],[1,'rgb(118,136,150)']],true,[lit,0,1]);
  // Diagonal sky glint.
  p.c.save();p.c.beginPath();p.c.rect(x,y,w,h);p.c.clip();
  p.c.fillStyle='rgba(200,215,230,.16)';
  p.c.beginPath();p.c.moveTo(x+w*.15,y+h);p.c.lineTo(x+w*.45,y+h);p.c.lineTo(x+w*.1,y);p.c.lineTo(x-w*.2,y);p.c.fill();
  p.c.restore();
  if(curtain){
    const cw=w*curtain;
    p.grad(x+w-cw,y,cw,h,[[0,'rgba(214,206,188,.92)'],[1,'rgba(230,224,210,.9)']],false,[lit,0,.2]);
    for(let k=0;k<6;k++)p.shade(x+w-cw+cw*k/6,y,cw*.05,h,.08);
  }
}

function sill(p,x,y,w){
  p.rect(x-.06,y-.07,w+.12,.07,'rgb(226,224,216)',[0,0,.15]);
  // The two dirty tears under the ends of every old sill.
  for(const [a,len] of [[x-.05,.62],[x+w-.02,.48]]){const g=p.c.createLinearGradient(0,y-.1,0,y-.1-len);
    g.addColorStop(0,'rgba(78,66,52,.24)');g.addColorStop(1,'rgba(78,66,52,0)');p.c.fillStyle=g;p.c.fillRect(a,y-.1-len,.07,len);}
  p.shade(x-.06,y-.11,w+.12,.04,.18);
}

// Recessed opening with a reveal: the sun comes from the upper left.
function opening(p,x,y,w,h){
  p.rect(x,y,w,h,'rgb(70,72,72)',[0,0,0]);
  p.shade(x,y+h-.09,w,.09,.35);
  p.shade(x,y,.07,h,.25);
  p.rect(x+w-.04,y,.04,h,'rgb(206,203,196)',[0,.6,0]);
}

function alumFrame(p,x,y,w,h,col,mullions=1){
  const t=.05;
  p.rect(x,y,w,t,col,[0,0,.6]);p.rect(x,y+h-t,w,t,col,[0,0,.6]);
  p.rect(x,y,t,h,col,[0,0,.6]);p.rect(x+w-t,y,t,h,col,[0,0,.6]);
  for(let k=1;k<=mullions;k++)p.rect(x+w*k/(mullions+1)-t/2,y,t,h,col,[0,0,.6]);
}

function louvres(p,x,y,w,h,col,dark){
  p.rect(x,y,w,h,col,[0,0,.1]);
  for(let yy=y+.08;yy<y+h-.08;yy+=.055)p.rect(x+.05,yy,w-.1,.022,dark,null);
  p.rect(x,y,w,.05,dark,null);p.rect(x,y+h-.05,w,.05,dark,null);
  p.rect(x,y,.04,h,dark,null);p.rect(x+w-.04,y,.04,h,dark,null);
  p.rect(x,y+h*.48,w,.04,dark,null);
}

function rollShutter(p,x,y,w,h,down,col){
  // Box at the head, slats down to `down` of the opening.
  const d=h*down;
  for(let yy=y+h-d;yy<y+h;yy+=.045){
    p.rect(x,yy,w,.045,col,[0,0,.05]);
    p.shade(x,yy,w,.01,.22);
  }
  p.rect(x-.02,y+h-.04,w+.04,.06,'rgb(190,186,176)',[0,0,.2]);
}

function slabBand(p,k=0){
  // The next floor's slab edge and the faint run-off under it.
  p.rect(0,FLOOR-.24,BAY_W,.24,'rgb(240,238,233)',TINT);
  p.shade(0,FLOOR-.25,BAY_W,.015,.25);
  const r=rng(77+k*131);
  // Rain off the slab above: a soft dark band, then streaks that fade out.
  const fade=(x,y,w,len,a,col='78,68,54')=>{
    const g=p.c.createLinearGradient(0,y,0,y-len);
    g.addColorStop(0,`rgba(${col},${a})`);g.addColorStop(.35,`rgba(${col},${a*.6})`);g.addColorStop(1,`rgba(${col},0)`);
    p.c.fillStyle=g;p.c.fillRect(x,y-len,w,len);
  };
  fade(0,FLOOR-.25,BAY_W,.42,.13);
  for(let k=0;k<11;k++)fade(r()*BAY_W,FLOOR-.25,.03+r()*.13,.35+r()*1.35,.04+r()*.09);
  // Splash and damp at the foot of the wall.
  for(let k=0;k<7;k++){const x=r()*BAY_W;const g=p.c.createLinearGradient(0,0,0,.42);
    g.addColorStop(0,'rgba(86,76,62,.10)');g.addColorStop(1,'rgba(86,76,62,0)');p.c.fillStyle=g;p.c.fillRect(x,0,.3+r()*.5,.2+r()*.22);}
}

const SHUTTER={green:['rgb(72,96,78)','rgb(48,66,54)'],brown:['rgb(118,88,62)','rgb(82,60,42)'],
  white:['rgb(222,220,212)','rgb(178,176,170)'],grey:['rgb(150,152,150)','rgb(110,112,112)']};

function paintBay(p,k){
  p.rect(0,0,BAY_W,FLOOR,PLASTER,TINT);
  slabBand(p,typeof k==='number'?k:0);
  const W=1.25,H=1.42,X=(BAY_W-W)/2,Y=.92;
  const door=()=>{const w=2.1,h=2.32,x=(BAY_W-w)/2;opening(p,x,.04,w,h);return [x,.04,w,h];};
  switch(k){
    case BAY.plain:{
      p.shade(.3,.2,.05,2.4,.04);
      break;}
    case BAY.louvre:case BAY.louvreShut:{
      opening(p,X,Y,W,H);glass(p,X+.05,Y+.05,W-.1,H-.1,null,{curtain:.35});
      alumFrame(p,X+.04,Y+.04,W-.08,H-.08,'rgb(232,230,224)');
      sill(p,X,Y,W);
      const [col,dark]=SHUTTER.green;
      if(k===BAY.louvre){louvres(p,X-.62,Y,.6,H,col,dark);louvres(p,X+W+.02,Y,.6,H,col,dark);}
      else{louvres(p,X+.02,Y+.02,W/2-.02,H-.04,col,dark);louvres(p,X+W/2,Y+.02,W/2-.02,H-.04,col,dark);}
      break;}
    case BAY.roll:case BAY.rollShut:{
      opening(p,X,Y,W,H);glass(p,X+.05,Y+.05,W-.1,H-.1,null,{curtain:.5});
      alumFrame(p,X+.04,Y+.04,W-.08,H-.08,'rgb(170,150,120)');
      rollShutter(p,X+.03,Y,W-.06,H,k===BAY.roll?.42:1,k===BAY.roll?'rgb(214,204,184)':'rgb(150,120,92)');
      sill(p,X,Y,W);
      break;}
    case BAY.door:{
      const [x,y,w,h]=door();
      glass(p,x+.05,y+.02,w-.1,h-.07,null,{curtain:.42});
      alumFrame(p,x+.03,y,w-.06,h-.03,'rgb(236,234,228)');
      p.shade(x+w*.5,y,.05,h,.3);
      break;}
    case BAY.doorRoll:{
      const [x,y,w,h]=door();
      glass(p,x+.05,y+.02,w-.1,h-.07,null,{curtain:.2});
      alumFrame(p,x+.03,y,w-.06,h-.03,'rgb(120,96,72)');
      rollShutter(p,x+.03,y,w-.06,h,.68,'rgb(196,180,150)');
      break;}
    case BAY.doorLouvre:{
      const [x,y,w,h]=door();
      glass(p,x+.05,y+.02,w-.1,h-.07,null,{curtain:.3});
      alumFrame(p,x+.03,y,w-.06,h-.03,'rgb(232,230,224)');
      const [col,dark]=SHUTTER.brown;
      louvres(p,x+.03,y+.02,w*.48,h-.06,col,dark);
      break;}
    case BAY.small:{
      const w=.62,h=.6,x=(BAY_W-w)/2,y=1.75;
      opening(p,x,y,w,h);
      p.rect(x+.05,y+.05,w-.1,h-.1,'rgb(178,184,184)',[.55,0,.8]);
      alumFrame(p,x+.04,y+.04,w-.08,h-.08,'rgb(232,230,224)',0);
      sill(p,x,y,w);
      break;}
    case BAY.stair:{
      const w=.9,x=(BAY_W-w)/2;
      opening(p,x,0,w,FLOOR-.24);
      p.grad(x+.05,0,w-.1,FLOOR-.24,[[0,'rgb(120,128,130)'],[1,'rgb(160,168,170)']],true,[.7,0,.9]);
      for(let y=.5;y<FLOOR;y+=.6)p.rect(x,y,w,.04,'rgb(200,200,196)',[0,0,.6]);
      break;}
    case BAY.shop:{
      p.rect(0,0,BAY_W,FLOOR,'rgb(200,198,192)',TINT);
      slabBand(p);
      const x=.12,w=BAY_W-.24,h=2.55;
      p.rect(x,0,w,h,'rgb(60,60,58)',[0,0,0]);
      // Interior: counter, shelves, warm light.
      p.grad(x+.05,.05,w-.1,h-.1,[[0,'rgb(92,74,58)'],[.5,'rgb(130,112,90)'],[1,'rgb(168,152,128)']],true,[1,0,.7]);
      for(let y=.9;y<2.2;y+=.42)p.rect(x+.15,y,w-.3,.05,'rgb(80,64,50)',null);
      for(let i=0;i<18;i++){
        const bx=x+.2+(i%9)*.31,by=.95+Math.floor(i/9)*.42;
        p.rect(bx,by,.18,.28,['rgb(170,150,120)','rgb(140,120,110)','rgb(180,170,150)','rgb(120,130,120)'][i%4],null);
      }
      p.rect(x+.05,0,w-.1,.85,'rgba(70,58,46,.9)',null);
      alumFrame(p,x,0,w,h,'rgb(70,70,72)',2);
      p.rect(x+w*.5-.5,0,1,2.2,'rgba(30,30,30,.25)',null);
      break;}
    case BAY.shutter:{
      p.rect(0,0,BAY_W,FLOOR,'rgb(200,198,192)',TINT);
      slabBand(p);
      const x=.12,w=BAY_W-.24,h=2.55;
      for(let y=0;y<h;y+=.08){p.rect(x,y,w,.08,'rgb(150,152,150)',[0,0,.4]);p.shade(x,y,w,.015,.3);}
      p.rect(x,h-.25,w,.25,'rgb(120,122,122)',[0,0,.4]);
      // Faded tags on a closed shop shutter.
      p.c.fillStyle='rgba(60,70,90,.25)';p.c.fillRect(x+.6,.6,1.1,.35);
      break;}
    case BAY.lobby:{
      p.rect(0,0,BAY_W,FLOOR,'rgb(214,210,200)',[0,.5,0]);
      // Marble lining around a glazed entrance door.
      for(let y=0;y<2.6;y+=.6)for(let x=0;x<BAY_W;x+=.8)p.shade(x,y,.79,.59,((x*7+y*13)%5)*.02,'90,80,70');
      const x=.9,w=1.4,h=2.4;
      p.rect(x,0,w,h,'rgb(50,52,52)',[0,0,0]);
      glass(p,x+.06,.04,w-.12,h-.1,null,{lit:1});
      alumFrame(p,x+.04,0,w-.08,h-.04,'rgb(60,58,52)',1);
      p.rect(x+w*.5-.12,1,.04,.35,'rgb(200,190,150)',[0,0,1]);
      // Letter boxes.
      for(let i=0;i<6;i++)p.rect(2.45+(i%2)*.32,1.1+Math.floor(i/2)*.26,.28,.22,'rgb(150,140,110)',[0,0,.7]);
      break;}
    case BAY.parking:{
      p.rect(0,0,BAY_W,FLOOR,'rgb(196,194,188)',TINT);
      p.rect(0,0,BAY_W,.5,'rgb(150,148,142)',[0,.5,0]);
      p.rect(.4,.5,.08,FLOOR-.7,'rgb(140,140,138)',[0,0,.5]);
      p.rect(2.6,.5,.06,FLOOR-.7,'rgb(120,120,118)',[0,0,.5]);
      p.rect(1.2,2.2,.5,.6,'rgb(160,160,150)',[0,0,.4]);
      p.shade(0,0,BAY_W,FLOOR,.08);
      break;}
    case BAY.stone:{
      p.rect(0,0,BAY_W,FLOOR,'rgb(160,150,136)',[0,0,0]);
      const r=rng(5);
      for(let y=0;y<FLOOR;y+=.28){
        let x=-r()*.4;
        while(x<BAY_W){
          const w=.3+r()*.55,v=166+r()*36;
          p.rect(x+.02,y+.02,w-.03,.24,`rgb(${v+18|0},${v+8|0},${v-8|0})`,null);
          p.shade(x+.02,y+.02,w-.03,.04,.12);
          x+=w;
        }
      }
      break;}
    case BAY.picture:{
      const w=2.4,h=2.0,x=(BAY_W-w)/2,y=.5;
      opening(p,x,y,w,h);
      glass(p,x+.05,y+.05,w-.1,h-.1,null,{curtain:.3});
      alumFrame(p,x+.03,y+.03,w-.06,h-.06,'rgb(66,68,70)',1);
      sill(p,x,y,w);
      break;}
  }
}

// Fine plaster: soft mottling multiplied over the given regions. Small
// random canvases are scaled up with smoothing, which is far cheaper than
// a per-pixel pass at start-up.
function weather(color,rects,strength,seed){
  const c=color.getContext('2d'),r=rng(seed);
  const blot=n=>{
    const t=document.createElement('canvas');t.width=t.height=n;
    const g=t.getContext('2d'),img=g.createImageData(n,n);
    for(let j=0;j<n*n;j++){
      const v=255*(1-strength*r());
      img.data.set([v,v,v*.995,255],j*4);
    }
    g.putImageData(img,0,0);
    return t;
  };
  const coarse=blot(36),fine=blot(160);
  c.save();
  c.globalCompositeOperation='multiply';
  c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  for(const [x0,y0,x1,y1] of rects){
    c.save();c.beginPath();c.rect(x0,y0,x1-x0,y1-y0);c.clip();
    c.drawImage(coarse,0,0,SIZE,SIZE);
    c.globalAlpha=.6;c.drawImage(fine,0,0,SIZE,SIZE);c.globalAlpha=1;
    c.restore();
  }
  c.restore();
}

function paintParts(p){
  const at=(name,sx,sy)=>{
    const [x0,y0,x1,y1]=B[name];
    p.c.restore();p.m.restore();p.c.save();p.m.save();
    p.reset();
    for(const g of [p.c,p.m]){g.beginPath();g.rect(x0,y0,x1-x0,y1-y0);g.clip();}
    p.frame(x0,y1,(x1-x0)/sx,(y1-y0)/sy);
  };
  p.c.save();p.m.save();
  // Railings: 2 m by 1 m panels. Transparent pixels are cut out.
  at('rail',2,1);
  p.c.clearRect(0,0,2,1);
  for(const y of [.95,.06])p.rect(0,y-.03,2,.05,'rgb(70,72,74)',[0,0,.7]);
  for(let x=.05;x<2;x+=.125)p.rect(x,.06,.022,.9,'rgb(70,72,74)',[0,0,.7]);
  p.rect(0,0,.05,1,'rgb(70,72,74)',[0,0,.7]);p.rect(1.95,0,.05,1,'rgb(70,72,74)',[0,0,.7]);
  at('glassRail',2,1);
  p.c.clearRect(0,0,2,1);
  p.grad(.05,.08,1.9,.84,[[0,'rgb(150,160,156)'],[1,'rgb(196,204,200)']],true,[0,0,.9]);
  for(let x=.3;x<2;x+=.7)p.shade(x,.08,.12,.84,.08,'255,255,255');
  p.rect(0,.92,2,.08,'rgb(200,202,204)',[0,0,.8]);
  for(const x of [0,.98,1.96])p.rect(x,0,.04,1,'rgb(200,202,204)',[0,0,.8]);
  at('parapet',2,1);
  p.rect(0,0,2,1,PLASTER,TINT);p.rect(0,.9,2,.1,'rgb(245,243,238)',TINT);p.shade(0,.88,2,.02,.2);
  at('clearRail',2,1);
  p.c.clearRect(0,0,2,1);
  p.grad(0,.05,2,.85,[[0,'rgba(120,140,150,1)'],[1,'rgba(150,170,180,1)']],true,[0,0,1]);
  for(let x=.2;x<2;x+=.55)p.shade(x,.05,.18,.85,.1,'255,255,255');
  p.rect(0,.9,2,.1,'rgb(190,192,194)',[0,0,.9]);
  // Awning canvas: 2 m panels, tinted per balcony.
  at('canvas',2,1);
  p.rect(0,0,2,1,'rgb(236,234,230)',[0,1,0]);
  for(let x=0;x<2;x+=.5)p.shade(x,0,.012,1,.12);
  p.shade(0,0,2,.06,.18);
  at('stripe',2,1);
  for(let k=0;k<20;k++)p.rect(k*.1,0,.1,1,k%2?'rgb(240,238,232)':'rgb(236,234,230)',[0,k%2?0:1,0]);
  p.shade(0,0,2,.06,.18);
  at('wide',2,1);
  for(let k=0;k<8;k++)p.rect(k*.25,0,.25,1,k%2?'rgb(238,234,222)':'rgb(236,234,230)',[0,k%2?0:1,0]);
  p.shade(0,0,2,.06,.18);
  at('hedge',2,1);
  {const r=rng(31);p.rect(0,0,2,1,'rgb(52,70,40)',[0,0,0]);
   for(let k=0;k<420;k++){const v=r();p.c.fillStyle=`rgb(${50+v*50|0},${70+v*55|0},${36+v*30|0})`;
     p.c.beginPath();p.c.arc(r()*2,r(),.03+r()*.05,0,7);p.c.fill();}}
  // Flat roofs and decks are mapped once across the whole polygon, so keep
  // these tiles free of small detail that would stretch into streaks.
  at('roof',4,2);
  {const r=rng(41);p.rect(0,0,4,2,'rgb(196,193,186)',[0,.5,0]);
   for(let k=0;k<7;k++){p.c.fillStyle=`rgba(90,88,84,${.04+r()*.05})`;p.c.beginPath();p.c.arc(r()*4,r()*2,.3+r()*.6,0,7);p.c.fill();}}
  at('tiles',2,1);
  {const r=rng(43);p.rect(0,0,2,1,'rgb(150,82,52)',[0,0,0]);
   for(let y=0;y<1;y+=.1)for(let x=0;x<2;x+=.12){
     const v=r()*.25;
     p.grad(x,y,.12,.1,[[0,`rgb(${120+v*90|0},${62+v*40|0},${40+v*20|0})`],[.5,`rgb(${176+v*60|0},${100+v*30|0},${64+v*20|0})`],[1,`rgb(${118+v*80|0},${64+v*30|0},${42+v*20|0})`]],false);
     p.shade(x,y,.12,.018,.3);
   }}
  at('panel',2,1);
  p.rect(0,0,2,1,'rgb(190,192,196)',[0,0,1]);
  p.grad(.04,.04,1.92,.92,[[0,'rgb(26,34,52)'],[1,'rgb(52,66,92)']],true,[0,0,1]);
  for(let x=.04;x<1.96;x+=.16)p.rect(x,.04,.006,.92,'rgba(150,160,180,.6)',null);
  for(let y=.04;y<.96;y+=.16)p.rect(.04,y,1.92,.006,'rgba(150,160,180,.6)',null);
  at('flowers',2,1);
  {const r=rng(47);p.c.clearRect(0,0,2,1);
   for(let k=0;k<260;k++){const v=r();p.c.fillStyle=`rgb(${48+v*40|0},${70+v*40|0},${36+v*20|0})`;
     p.c.beginPath();p.c.arc(.1+r()*1.8,.1+r()*.85*(1-r()*.3),.03+r()*.05,0,7);p.c.fill();}
   for(let k=0;k<200;k++){const v=r();p.c.fillStyle=`rgb(${170+v*40|0},${48+v*30|0},${110+v*40|0})`;
     p.c.beginPath();p.c.arc(.15+r()*1.7,.2+r()*.75,.02+r()*.035,0,7);p.c.fill();}
   p.m.fillStyle='rgb(0,0,0)';p.m.fillRect(0,0,2,1);}
  at('ac',1,1);
  p.rect(0,0,1,1,'rgb(228,228,222)',[0,0,.3]);
  p.c.fillStyle='rgb(70,72,72)';p.c.beginPath();p.c.arc(.62,.5,.3,0,7);p.c.fill();
  for(let k=0;k<6;k++){p.c.strokeStyle='rgba(200,200,196,.8)';p.c.lineWidth=.012;p.c.beginPath();p.c.arc(.62,.5,.05*k+.04,0,7);p.c.stroke();}
  for(let y=.15;y<.9;y+=.06)p.rect(.06,y,.16,.02,'rgb(150,150,146)',null);
  at('tank',1,1);
  p.grad(0,0,1,1,[[0,'rgb(150,154,156)'],[.5,'rgb(230,232,232)'],[1,'rgb(170,172,174)']],true,[0,0,.8]);
  for(const x of [.03,.95])p.rect(x,0,.03,1,'rgb(120,122,124)',null);
  at('lamp',1,1);
  p.rect(0,0,1,1,PLASTER,TINT);
  p.rect(.36,.3,.28,.4,'rgb(60,58,52)',[0,0,.5]);
  p.rect(.4,.34,.2,.32,'rgb(236,226,196)',[1,0,.5]);
  at('pergola',1,1);
  p.c.clearRect(0,0,1,1);
  for(let x=0;x<1;x+=.25)p.rect(x+.02,0,.07,1,'rgb(120,96,70)',[0,0,0]);
  p.rect(0,.45,1,.1,'rgb(104,82,60)',[0,0,0]);
  at('gate',1,1);
  p.c.clearRect(0,0,1,1);
  p.rect(0,.92,1,.08,'rgb(46,48,48)',[0,0,.6]);p.rect(0,0,1,.06,'rgb(46,48,48)',[0,0,.6]);
  for(let x=.02;x<1;x+=.1)p.rect(x,0,.03,1,'rgb(46,48,48)',[0,0,.6]);
  at('wall',1,1);
  // Attic limestone laid in uneven courses. The stones differ little in tone:
  // a strong contrast read as two-colour brick from the road.
  {const r=rng(53);p.rect(0,0,1,1,'rgb(172,163,146)',[0,0,0]);
   for(let y=0;y<.9;){const h=.11+r()*.09;let x=-r()*.2;while(x<1){const w=.1+r()*.27,v=176+r()*30|0,t=r()*.018;
     p.rect(x+.007,y+.006+t,w-.013,h-.012-t,`rgb(${v+12},${v+4},${v-12})`,null);
     p.shade(x+.007,y+.006+t,w-.013,.014,.1);x+=w;}y+=h;}
   p.rect(0,.9,1,.1,'rgb(226,222,212)',[0,.6,0]);}
  at('edge',1,1);
  p.rect(0,0,1,1,'rgb(244,242,238)',TINT);
  {const r=rng(59);for(let k=0;k<10;k++){p.c.fillStyle=`rgba(80,70,58,${.09+r()*.12})`;const x=r();p.c.fillRect(x,0,.02+r()*.05,.25+r()*.6);}}
  p.shade(0,0,1,.05,.25);
  at('white',1,1);
  p.rect(0,0,1,1,'rgb(238,238,236)',[0,1,0]);
  at('kiosk',2,1);
  p.rect(0,0,2,1,'rgb(70,72,70)',[0,0,0]);
  {const r=rng(61);for(let k=0;k<70;k++){const v=r();p.rect(.05+r()*1.4,.08+r()*.8,.1,.14,
    `rgb(${120+v*110|0},${110+r()*90|0},${90+r()*90|0})`,[.9,0,0]);}}
  p.grad(1.5,.02,.46,.96,[[0,'rgb(130,150,160)'],[1,'rgb(200,210,214)']],true,[1,0,1]);
  for(let y=.15;y<1;y+=.2)p.rect(1.52,y,.42,.02,'rgb(90,90,90)',null);
  at('pump',1,1);
  p.rect(0,0,1,1,'rgb(226,226,222)',[0,0,.5]);
  p.rect(.15,.55,.7,.3,'rgb(40,46,52)',[.8,0,1]);
  p.rect(0,0,1,.12,'rgb(46,90,140)',[0,0,.4]);
  p.rect(.3,.2,.4,.2,'rgb(60,60,60)',[0,0,.3]);
  at('car',1,1);
  p.rect(0,0,1,1,'rgb(238,238,238)',[0,1,.8]);
  p.rect(0,.55,1,.45,'rgb(36,40,44)',[0,0,1]);
  at('floor',1,1);
  p.rect(0,0,1,1,'rgb(212,204,190)',[0,.4,0]);
  {const r=rng(73);for(let k=0;k<6;k++){p.c.fillStyle=`rgba(120,110,96,${.04+r()*.05})`;p.c.beginPath();p.c.arc(r(),r(),.1+r()*.2,0,7);p.c.fill();}}
  at('ceiling',1,1);
  p.rect(0,0,1,1,'rgb(232,230,226)',TINT);
  at('pool',1,1);
  p.grad(0,0,1,1,[[0,'rgb(52,128,146)'],[1,'rgb(86,164,176)']],true,[0,0,1]);
  {const r=rng(67);p.c.strokeStyle='rgba(200,236,240,.35)';p.c.lineWidth=.012;
   for(let k=0;k<14;k++){p.c.beginPath();let x=r(),y=r();p.c.moveTo(x,y);
     for(let j=0;j<4;j++){x+=r()*.2-.1;y+=r()*.2-.1;p.c.lineTo(x,y);}p.c.stroke();}}
  // Garden ground seen from above: dry grass, gravel paths, shrubs.
  at('garden',4,4);
  {const r=rng(71);p.rect(0,0,4,4,'rgb(150,146,104)',[0,0,0]);
   for(let k=0;k<500;k++){const v=r();p.c.fillStyle=`rgba(${120+v*60|0},${118+v*50|0},${74+v*30|0},.5)`;p.c.fillRect(r()*4,r()*4,.08,.08);}
   p.rect(0,1.7,4,.6,'rgb(206,198,180)',null);p.rect(2.6,0,.5,4,'rgb(206,198,180)',null);
   for(let k=0;k<26;k++){const v=r();p.c.fillStyle=`rgb(${56+v*40|0},${76+v*36|0},${44+v*20|0})`;
     p.c.beginPath();p.c.arc(r()*4,r()*4,.15+r()*.3,0,7);p.c.fill();}}
  p.c.restore();p.m.restore();
  p.reset();
  paintSigns(p);
  paintStrips(p);
}

// Generic seafront names, Greek and Latin letters. No real brands.
const SIGN_TEXT=[
  ['ΤΑΒΕΡΝΑ','Ο ΓΙΑΛΟΣ','rgb(30,62,92)','rgb(238,232,214)'],
  ['CAFÉ','ΑΚΤΗ','rgb(236,232,220)','rgb(60,60,58)'],
  ['ΨΑΡΟΤΑΒΕΡΝΑ','ΤΑ ΚΥΜΑΤΑ','rgb(238,236,228)','rgb(30,80,110)'],
  ['ΦΑΡΜΑΚΕΙΟ','PHARMACY','rgb(40,120,70)','rgb(240,240,236)'],
  ['MINI MARKET','ΠΑΝΤΟΠΩΛΕΙΟ','rgb(176,60,46)','rgb(244,236,220)'],
  ['ΠΕΡΙΠΤΕΡΟ','ΤΥΠΟΣ · ΑΝΑΨΥΚΤΙΚΑ','rgb(232,228,214)','rgb(150,40,36)'],
  ['BEACH BAR','ΑΜΜΟΣ','rgb(214,198,160)','rgb(50,50,48)'],
  ['ΚΑΥΣΙΜΑ','FUEL · SERVICE','rgb(28,84,130)','rgb(246,246,240)'],
];

function paintSigns(p){
  SIGN_TEXT.forEach(([big,small,bg,fg],k)=>{
    const [x0,y0]=B['sign'+k];
    p.rect(x0,y0,256,64,bg,[.75,0,.2]);
    p.c.fillStyle=fg;p.c.textAlign='center';p.c.textBaseline='middle';
    p.c.font='bold 30px Inter,sans-serif';
    p.c.fillText(big,x0+(k===3?140:128),y0+25,k===3?210:236);
    p.c.font='15px Inter,sans-serif';
    p.c.fillText(small,x0+128,y0+50,236);
    p.mask(x0,y0,256,64,[.75,0,.2]);
    if(k===3){p.rect(x0+12,y0+18,8,28,'rgb(120,230,140)',[1,0,0]);p.rect(x0+2,y0+28,28,8,'rgb(120,230,140)',[1,0,0]);}
  });
}

// One storey seen from far away: sixteen 64 px bays, 32 px high.
function paintStrips(p){
  STRIPS.forEach((s,k)=>{
    const y=768+k*32;
    p.rect(0,y,1024,32,PLASTER,TINT);
    p.rect(0,y,1024,4,'rgb(242,240,236)',TINT);
    for(let b=0;b<16;b++){
      const x=b*64;
      if(s==='balcony'||s==='penthouse'){
        p.rect(x+10,y+9,44,22,'rgb(70,76,82)',[1,0,.8]);
        if((b*7)%5<2)p.rect(x+10,y+9,44,12,'rgb(180,160,120)',[0,0,0]);
        p.rect(x,y+19,64,3,'rgb(120,124,126)',null);
      }else if(s==='window'){
        p.rect(x+18,y+10,26,16,'rgb(66,72,78)',[1,0,.8]);
        p.rect(x+12,y+10,6,16,'rgb(78,98,82)',null);p.rect(x+44,y+10,6,16,'rgb(78,98,82)',null);
      }else if(s==='villa'){
        p.rect(x+14,y+10,36,18,'rgb(66,72,78)',[1,0,.8]);
      }else if(s==='shop'){
        p.rect(x+3,y+6,58,26,'rgb(120,104,84)',[1,0,.8]);
      }else if(s==='stone'){
        p.rect(x,y,64,32,'rgb(176,164,146)',[0,0,0]);
      }else if(s==='lobby'){
        p.rect(x,y,64,32,'rgb(90,90,88)',[0,0,0]);
        if(b%3===1)p.rect(x+18,y+8,28,24,'rgb(80,86,90)',[1,0,.8]);
      }
    }
  });
}


// ---------------------------------------------------------------- sheet C

// Draw into a region in local metres (y up), clipped to the region.
function region(p,rect,sx,sy){
  const [x0,y0,x1,y1]=rect;
  p.c.restore();p.m.restore();p.c.save();p.m.save();
  p.reset();
  for(const g of [p.c,p.m]){g.beginPath();g.rect(x0,y0,x1-x0,y1-y0);g.clip();}
  p.frame(x0,y1,(x1-x0)/sx,(y1-y0)/sy);
}
const dot=(p,x,y,r,col)=>{p.c.fillStyle=col;p.c.beginPath();p.c.arc(x,y,r,0,7);p.c.fill();};

// Leaves as clusters of small ellipses; returns nothing. Mask stays clear.
function leaves(p,w,h,n,seed,palette,size=[.04,.08],shape=()=>true){
  const r=rng(seed);
  for(let k=0;k<n;k++){
    const x=r()*w,y=r()*h;
    if(!shape(x,y))continue;
    const v=r(),c=palette[Math.floor(r()*palette.length)];
    p.c.fillStyle=`rgb(${c[0]*(0.8+v*.4)|0},${c[1]*(0.8+v*.4)|0},${c[2]*(0.8+v*.4)|0})`;
    p.c.beginPath();p.c.ellipse(x,y,size[0]+r()*size[1],(size[0]+r()*size[1])*.6,r()*3,0,7);p.c.fill();
  }
}

const SIGN_TEXT2=[
  ['ΟΥΖΕΡΙ','ΤΟ ΚΑΪΚΙ','rgb(28,70,104)','rgb(240,232,210)'],
  ['ΣΟΥΒΛΑΚΙ','GRILL HOUSE','rgb(150,44,34)','rgb(246,232,200)'],
  ['ΑΡΤΟΠΟΙΕΙΟ','BAKERY · ΦΟΥΡΝΟΣ','rgb(232,214,170)','rgb(110,62,30)'],
  ['GELATO','ΠΑΓΩΤΑ · ICE CREAM','rgb(168,48,86)','rgb(250,240,232)'],
  ['ΚΑΦΕΤΕΡΙΑ','ΑΥΡΑ','rgb(40,44,46)','rgb(232,210,150)'],
  ['PIZZA','ΠΙΤΣΑΡΙΑ','rgb(36,110,60)','rgb(250,244,232)'],
  ['ΚΟΜΜΩΤΗΡΙΟ','HAIR · BEAUTY','rgb(240,240,236)','rgb(60,60,64)'],
  ['ΑΚΙΝΗΤΑ','REAL ESTATE · ΠΩΛΗΣΕΙΣ','rgb(30,48,80)','rgb(236,236,230)'],
  ['COCKTAIL BAR','ΜΠΛΕ','rgb(24,90,120)','rgb(240,246,248)'],
  ['ΖΑΧΑΡΟΠΛΑΣΤΕΙΟ','PATISSERIE','rgb(120,56,70)','rgb(246,234,220)'],
  ['RENT A CAR','ΕΝΟΙΚΙΑΣΕΙΣ','rgb(232,180,40)','rgb(30,30,30)'],
  ['ΚΡΕΠΕΡΙ','CRÊPES · WAFFLES','rgb(90,60,44)','rgb(246,226,190)'],
];
export const MORE={ouzeri:0,grill:1,bakery:2,gelato:3,cafe:4,pizza:5,hair:6,estate:7,cocktail:8,patisserie:9,rental:10,creperie:11};

function shopInterior(p,kind){
  p.rect(0,0,BAY_W,FLOOR,'rgb(205,202,195)',TINT);
  slabBand(p);
  const x=.1,w=BAY_W-.2,h=2.6;
  p.rect(x,0,w,h,'rgb(56,56,54)',[0,0,0]);
  const r=rng(90+kind.length);
  // The room behind the glass, drawn with depth: floor, side walls, a lit
  // back wall further off, and what stands between.
  const quad=(pts,col)=>{p.c.fillStyle=col;p.c.beginPath();pts.forEach(([a,b],k)=>k?p.c.lineTo(a,b):p.c.moveTo(a,b));p.c.closePath();p.c.fill();};
  const room=(floor,sides,back,ceiling)=>{
    const l=x+.05,q=x+w-.05,t=h-.05,L=x+.62,Q=x+w-.62,lo=.82,hi=2.12;
    p.mask(l,.05,q-l,t-.05,[1,0,.6]);
    quad([[l,.05],[q,.05],[Q,lo],[L,lo]],floor);quad([[l,t],[q,t],[Q,hi],[L,hi]],ceiling);
    quad([[l,.05],[L,lo],[L,hi],[l,t]],sides);quad([[q,.05],[Q,lo],[Q,hi],[q,t]],sides);
    p.c.fillStyle=back;p.c.fillRect(L,lo,Q-L,hi-lo);
    return {L,Q,lo,hi};
  };
  const glassy=()=>{   // the street's reflection, two slanting bands
    quad([[x+.2,.05],[x+.62,.05],[x+1.5,h-.05],[x+1.08,h-.05]],'rgba(190,210,225,.10)');
    quad([[x+1.9,.05],[x+2.06,.05],[x+2.94,h-.05],[x+2.78,h-.05]],'rgba(190,210,225,.08)');
  };
  const figure=(a,y,k,col)=>{p.rect(a-.1*k,y,.2*k,.5*k,col,null);dot(p,a,y+.62*k,.085*k,'rgb(84,58,44)');};
  if(kind==='cafe'){
    const {L,Q,lo}=room('rgb(74,54,40)','rgb(84,60,42)','rgb(150,112,74)','rgb(48,38,32)');
    // Bottles on two shelves over the bar, somebody behind it.
    for(const y of [1.42,1.74]){p.rect(L+.1,y,Q-L-.2,.03,'rgb(70,46,30)',null);
      for(let k=0;k<17;k++)p.rect(L+.13+k*.09,y+.03,.045,.13+r()*.08,['rgb(60,92,58)','rgb(176,120,50)','rgb(214,206,186)','rgb(110,46,34)'][r()*4|0],null);}
    figure(L+.55,1.02,.8,'rgb(226,222,212)');
    p.rect(L+.02,lo,Q-L-.04,.36,'rgb(70,48,34)',null);p.rect(L,lo+.36,Q-L,.05,'rgb(206,190,164)',null);
    // Guests and tables nearer the window.
    for(const [a,k,c] of [[x+.72,1,'rgb(58,74,96)'],[x+1.28,1,'rgb(150,64,52)'],[x+2.42,1.05,'rgb(222,214,198)']])figure(a,.48,k,c);
    for(const a of [x+1,x+2.15]){p.rect(a-.3,.66,.6,.05,'rgb(40,28,22)',null);p.rect(a-.025,.05,.05,.62,'rgb(34,25,20)',null);}
    for(const a of [x+.55,x+1.45,x+2.6]){p.rect(a-.17,.42,.34,.05,'rgb(34,25,20)',null);p.rect(a-.17,.05,.04,.4,'rgb(34,25,20)',null);p.rect(a+.13,.05,.04,.4,'rgb(34,25,20)',null);}
    for(const [a,y,k] of [[x+.75,2.18,1],[x+1.5,2.05,.7],[x+2.25,2.18,1]]){p.rect(a-.008,y,.016,h-.05-y,'rgb(24,20,18)',null);
      dot(p,a,y,.2*k,'rgba(255,206,130,.22)');dot(p,a,y,.085*k,'rgb(255,226,168)');}
    glassy();
    alumFrame(p,x,0,w,h,'rgb(40,34,30)',2);
  }else if(kind==='bakery'){
    p.grad(x+.05,.05,w-.1,h-.1,[[0,'rgb(120,96,70)'],[1,'rgb(200,180,150)']],true,[1,0,.6]);
    p.rect(x+.1,.05,w-.2,.95,'rgb(210,200,184)',null);
    p.rect(x+.15,.6,w-.3,.36,'rgba(200,220,230,.6)',null);
    for(let k=0;k<26;k++)dot(p,x+.25+r()*(w-.5),.68+r()*.22,.05+r()*.04,['rgb(196,140,70)','rgb(170,110,50)','rgb(220,170,100)'][k%3]);
    for(let y=1.4;y<2.4;y+=.4){p.rect(x+.15,y,w-.3,.04,'rgb(90,70,50)',null);
      for(let k=0;k<12;k++)dot(p,x+.3+k*.23,y+.12,.09,'rgb(184,128,62)');}
    alumFrame(p,x,0,w,h,'rgb(120,90,60)',2);
  }else if(kind==='market'){
    const {L,Q,lo,hi}=room('rgb(150,148,142)','rgb(120,122,122)','rgb(176,180,178)','rgb(126,128,128)');
    const tins=['rgb(168,64,54)','rgb(66,104,146)','rgb(206,178,92)','rgb(92,136,88)','rgb(222,220,212)','rgb(196,122,60)'];
    // Shelves down both sides, their rows closing toward the back wall.
    for(const side of [0,1])for(let row=0;row<4;row++)for(let k=0;k<7;k++){
      const f0=k/7,f1=(k+.86)/7,X=f=>side?x+w-.08-(x+w-.08-Q)*f:x+.08+(L-x-.08)*f;
      const Y=(f,v)=>.12+(lo+.04-.12)*f+(2.1+(hi-.2-2.1)*f-(.12+(lo+.04-.12)*f))*v;
      quad([[X(f0),Y(f0,row/4)],[X(f1),Y(f1,row/4)],[X(f1),Y(f1,(row+.7)/4)],[X(f0),Y(f0,(row+.7)/4)]],tins[(row*3+k*2+side+(r()*2|0))%6]);
    }
    // The fridge wall at the back, an island of fruit crates, the till.
    for(let k=0;k<4;k++){p.rect(L+.06+k*.42,lo+.06,.36,1.05,'rgb(206,224,230)',null);for(let j=0;j<4;j++)p.rect(L+.09+k*.42,lo+.12+j*.25,.3,.13,tins[(k+j*2)%6],null);}
    p.rect(x+1.02,.2,.78,.4,'rgb(120,88,56)',null);
    for(let k=0;k<18;k++)dot(p,x+1.08+(k%9)*.083,.62+(k>8?.07:0),.045,['rgb(214,120,40)','rgb(186,52,40)','rgb(120,150,60)'][(k/3|0)%3]);
    figure(x+2.2,.45,1.05,'rgb(58,96,74)');
    for(const [y,k] of [[2.42,1],[2.24,.6]])p.rect(x+w/2-.6*k,y,1.2*k,.05*k,'rgb(250,250,244)',null);
    // Offers pasted on the glass.
    p.rect(x+.2,.25,.5,.66,'rgb(232,226,206)',null);p.rect(x+.25,.62,.4,.2,'rgb(190,48,40)',null);
    glassy();
    alumFrame(p,x,0,w,h,'rgb(200,200,200)',3);
  }else{
    p.grad(x+.05,.05,w-.1,h-.1,[[0,'rgb(60,62,64)'],[1,'rgb(140,146,150)']],true,[1,0,.8]);
    p.rect(x+.5,1.2,1,.9,'rgb(230,230,226)',null);p.rect(x+1.8,1.2,.9,.9,'rgb(214,214,210)',null);
    for(let k=0;k<6;k++)p.rect(x+.6+(k%3)*.3,1.3+Math.floor(k/3)*.4,.24,.3,'rgb(150,160,170)',null);
    alumFrame(p,x,0,w,h,'rgb(30,30,30)',1);
  }
  p.rect(x+w*.5-.04,0,.08,h,'rgba(20,20,20,.25)',null);
}

function paintSheetC(p){
  p.c.save();p.m.save();
  // Paving: 40 cm limestone slabs, a little worn. Takes light spill at dusk.
  region(p,C.paving,4,4);
  {const r=rng(101);p.rect(0,0,4,4,'rgb(170,170,166)',[.3,.5,0]);
   for(let y=0;y<4;y+=.4)for(let x=(y*2.5%2)*.2;x<4;x+=.4){const v=r()*22-11;
     p.c.fillStyle=`rgb(${208+v|0},${206+v|0},${200+v|0})`;p.c.fillRect(x+.015,y+.015,.37,.37);}
   for(let k=0;k<30;k++){p.c.fillStyle=`rgba(90,84,70,${.03+r()*.05})`;p.c.beginPath();p.c.arc(r()*4,r()*4,.1+r()*.4,0,7);p.c.fill();}}
  // Lawn: neutral grass texture; the vertex colour makes it green or dry.
  region(p,C.lawn,4,4);
  {const r=rng(103);p.rect(0,0,4,4,'rgb(210,214,196)',[0,1,0]);
   for(let k=0;k<2600;k++){const v=150+r()*100|0;p.c.fillStyle=`rgba(${v},${v+8},${v-30},.55)`;p.c.fillRect(r()*4,r()*4,.03,.07);}
   for(let k=0;k<40;k++){p.c.fillStyle=`rgba(120,110,80,${.05+r()*.08})`;p.c.beginPath();p.c.arc(r()*4,r()*4,.1+r()*.35,0,7);p.c.fill();}}
  region(p,C.gravel,4,4);
  {const r=rng(107);p.rect(0,0,4,4,'rgb(200,198,192)',[0,.4,0]);
   for(let k=0;k<3000;k++){const v=150+r()*90|0;p.c.fillStyle=`rgb(${v},${v-2},${v-8})`;p.c.fillRect(r()*4,r()*4,.025+r()*.03,.025+r()*.03);}}
  // Rubble and weeds on an empty plot.
  region(p,C.rubble,4,4);
  {const r=rng(109);p.rect(0,0,4,4,'rgb(168,150,122)',[0,.6,0]);
   for(let k=0;k<160;k++){const v=150+r()*80|0;p.c.fillStyle=`rgb(${v},${v-4},${v-14})`;
     p.c.beginPath();const x=r()*4,y=r()*4,s=.04+r()*.14;p.c.moveTo(x,y);p.c.lineTo(x+s,y+s*.3);p.c.lineTo(x+s*.6,y+s);p.c.closePath();p.c.fill();}
   leaves(p,4,4,900,111,[[110,118,64],[136,128,70],[90,100,56]],[.02,.05]);
   for(let k=0;k<20;k++){p.c.fillStyle=`rgba(60,50,40,${.08+r()*.1})`;p.c.fillRect(r()*4,r()*4,.3+r()*.5,.04);}}
  // Citrus crown card: dark glossy leaves with oranges, cut out.
  region(p,C.citrus,2,2);
  p.c.clearRect(0,0,2,2);
  {const round=(x,y)=>((x-1)/1)**2+((y-1.05)/.95)**2<1;
   leaves(p,2,2,700,113,[[46,74,38],[62,92,44],[36,60,32]],[.03,.05],round);
   const r=rng(115);for(let k=0;k<26;k++){const x=.25+r()*1.5,y=.3+r()*1.4;if(round(x,y))dot(p,x,y,.045,'rgb(236,140,36)');}
   p.mask(0,0,2,2,[0,0,.3]);}
  // Vine canopy for pergolas, cut out.
  region(p,C.vine,2,2);
  p.c.clearRect(0,0,2,2);
  leaves(p,2,2,520,117,[[86,116,52],[104,128,58],[70,98,44]],[.05,.07]);
  {const r=rng(119);for(let k=0;k<10;k++)dot(p,r()*2,r()*2,.06,'rgb(70,40,70)');}
  // Washing on a line: 2 m by 1 m, cut out.
  region(p,C.washing,2,1);
  p.c.clearRect(0,0,2,1);
  p.rect(0,.93,2,.02,'rgb(60,60,60)',[0,0,0]);
  {const r=rng(121);let x=.05;
   const cols=['rgb(240,240,236)','rgb(120,150,190)','rgb(220,120,110)','rgb(236,220,170)','rgb(90,96,110)','rgb(250,250,250)','rgb(160,190,160)'];
   while(x<1.9){const w=.12+r()*.3,h=.25+r()*.5,c=cols[Math.floor(r()*cols.length)];
     p.rect(x,.95-h,w,h,c,[0,0,0]);p.shade(x,.95-h,w,.03,.15);p.rect(x+.02,.92,.02,.05,'rgb(200,60,60)',null);x+=w+.03+r()*.06;}}
  // String lights: warm bulbs on a dark wire, 2 m by 0.5 m.
  region(p,C.bulbs,2,.5);
  p.c.clearRect(0,0,2,.5);
  p.rect(0,.34,2,.02,'rgb(40,40,40)',[0,0,0]);
  for(let x=.1;x<2;x+=.25){p.rect(x-.006,.22,.012,.12,'rgb(40,40,40)',null);dot(p,x,.18,.055,'rgb(255,226,170)');}
  p.mask(0,0,2,.4,[1,0,.3]);
  region(p,C.glass,1,1);
  p.grad(0,0,1,1,[[0,'rgb(24,28,32)'],[.6,'rgb(44,52,60)'],[1,'rgb(90,104,116)']],true,[0,0,1]);
  region(p,C.tyre,1,1);
  p.rect(0,0,1,1,'rgb(30,30,32)',[0,0,0]);
  dot(p,.5,.5,.3,'rgb(150,152,156)');dot(p,.5,.5,.12,'rgb(70,72,76)');
  region(p,C.tail,1,1);
  p.rect(0,0,1,1,'rgb(150,26,24)',[.5,0,1]);p.rect(0,0,.3,1,'rgb(220,150,60)',[.3,0,1]);
  region(p,C.head,1,1);
  p.rect(0,0,1,1,'rgb(214,220,224)',[0,0,1]);
  region(p,C.plate,1,1);
  p.rect(0,0,1,1,'rgb(236,236,230)',[0,0,.4]);p.rect(0,0,.12,1,'rgb(40,70,150)',null);
  p.rect(.2,.3,.7,.4,'rgb(40,40,40)',null);
  region(p,C.dark,1,1);
  p.rect(0,0,1,1,'rgb(40,41,42)',[0,0,.3]);
  // Chalk menu board on an easel.
  region(p,C.menu,1,2);
  p.rect(0,0,1,2,'rgb(110,80,52)',[0,0,0]);p.rect(.08,.5,.84,1.4,'rgb(34,38,36)',null);
  {const r=rng(123);for(let y=.65;y<1.8;y+=.12)p.rect(.15,y,.3+r()*.45,.03,'rgba(230,230,220,.8)',null);}
  region(p,C.fridge,1,1);
  p.rect(0,0,1,1,'rgb(236,236,240)',[0,0,.5]);p.rect(.05,.6,.9,.32,'rgb(120,170,210)',[.8,0,1]);
  p.rect(0,.1,1,.12,'rgb(40,110,180)',null);
  region(p,C.cloth,1,1);
  for(let y=0;y<1;y+=.125)for(let x=0;x<1;x+=.125)p.rect(x,y,.125,.125,((x+y)*8|0)%2?'rgb(240,238,232)':'rgb(60,96,150)',[0,0,0]);
  region(p,C.bin,1,1);
  p.rect(0,0,1,1,'rgb(52,98,64)',[0,0,.3]);p.rect(0,.85,1,.15,'rgb(40,80,52)',null);p.rect(.1,.1,.08,.6,'rgb(70,120,84)',null);
  region(p,C.pot,1,1);
  p.grad(0,0,1,1,[[0,'rgb(150,78,50)'],[1,'rgb(186,104,66)']],false,[0,0,0]);p.rect(0,.85,1,.15,'rgb(170,92,58)',null);
  region(p,C.cane,1,1);
  p.c.clearRect(0,0,1,1);
  for(let x=0;x<1;x+=.03)p.rect(x,0,.024,1,`rgb(${190+((x*97)%1)*30|0},${168+((x*53)%1)*20|0},120)`,[0,0,0]);
  region(p,C.wood,1,1);
  p.rect(0,0,1,1,'rgb(126,98,70)',[0,0,0]);
  for(let y=.1;y<1;y+=.2)p.rect(0,y,1,.015,'rgb(100,76,52)',null);
  region(p,C.glowPanel,1,1);
  p.rect(0,0,1,1,'rgb(255,236,200)',[1,0,.5]);
  // Belfry: an arched opening with a bell, 2 m by 2 m.
  region(p,C.belfry,2,2);
  p.rect(0,0,2,2,PLASTER,TINT);
  p.c.fillStyle='rgb(40,38,36)';p.c.beginPath();p.c.moveTo(.45,.2);p.c.lineTo(.45,1.3);p.c.arc(1,1.3,.55,Math.PI,0,true);p.c.lineTo(1.55,.2);p.c.closePath();p.c.fill();
  p.mask(.45,.2,1.1,1.6,[0,0,0]);
  p.c.fillStyle='rgb(150,120,60)';p.c.beginPath();p.c.moveTo(.8,.7);p.c.quadraticCurveTo(.82,1.25,1,1.3);p.c.quadraticCurveTo(1.18,1.25,1.2,.7);p.c.closePath();p.c.fill();
  p.rect(.35,.12,1.3,.08,'rgb(226,222,212)',TINT);
  region(p,C.churchWin,2,2);
  p.rect(0,0,2,2,PLASTER,TINT);
  p.c.fillStyle='rgb(200,190,170)';p.c.beginPath();p.c.moveTo(.62,.35);p.c.lineTo(.62,1.3);p.c.arc(1,1.3,.38,Math.PI,0,true);p.c.lineTo(1.38,.35);p.c.closePath();p.c.fill();
  p.c.fillStyle='rgb(54,62,70)';p.c.beginPath();p.c.moveTo(.7,.42);p.c.lineTo(.7,1.3);p.c.arc(1,1.3,.3,Math.PI,0,true);p.c.lineTo(1.3,.42);p.c.closePath();p.c.fill();
  p.mask(.7,.42,.6,1.2,[.8,0,.8]);p.rect(.97,.42,.06,1.2,'rgb(200,190,170)',null);
  region(p,C.churchDoor,2,2);
  p.rect(0,0,2,2,PLASTER,TINT);
  p.c.fillStyle='rgb(206,198,182)';p.c.beginPath();p.c.moveTo(.4,0);p.c.lineTo(.4,1.3);p.c.arc(1,1.3,.6,Math.PI,0,true);p.c.lineTo(1.6,0);p.c.closePath();p.c.fill();
  p.c.fillStyle='rgb(92,58,36)';p.c.beginPath();p.c.moveTo(.5,0);p.c.lineTo(.5,1.3);p.c.arc(1,1.3,.5,Math.PI,0,true);p.c.lineTo(1.5,0);p.c.closePath();p.c.fill();
  p.mask(.5,0,1,1.8,[0,0,0]);p.rect(.98,0,.04,1.6,'rgb(60,38,24)',null);
  for(let y=.2;y<1.6;y+=.35)p.rect(.55,y,.9,.03,'rgb(70,44,28)',null);
  region(p,C.kerb,2,1);
  p.rect(0,0,2,1,'rgb(206,204,198)',[0,.5,0]);for(let x=0;x<2;x+=.5)p.shade(x,0,.012,1,.25);p.shade(0,.85,2,.15,.06,'255,255,255');
  // Scalloped awning, 2 m by 1 m: stripes with a cut-out valance.
  region(p,C.scallop,2,1);
  p.c.clearRect(0,0,2,1);
  for(let k=0;k<16;k++)p.rect(k*.125,.18,.125,.82,k%2?'rgb(240,238,232)':'rgb(236,234,230)',[0,k%2?0:1,0]);
  for(let k=0;k<8;k++){p.c.fillStyle=k%2?'rgb(240,238,232)':'rgb(236,234,230)';p.c.beginPath();p.c.arc(k*.25+.125,.18,.125,Math.PI,0,false);p.c.fill();}
  p.mask(0,0,2,1,[0,1,0]);p.shade(0,.95,2,.05,.15);
  // Weeds sprite, cut out.
  region(p,C.weeds,2,1);
  p.c.clearRect(0,0,2,1);
  {const r=rng(127);for(let k=0;k<160;k++){const x=r()*2,h=.15+r()*.7,v=r();p.c.strokeStyle=`rgb(${110+v*50|0},${116+v*40|0},${60+v*20|0})`;
     p.c.lineWidth=.012+r()*.015;p.c.beginPath();p.c.moveTo(x,0);p.c.quadraticCurveTo(x+(r()-.5)*.2,h*.6,x+(r()-.5)*.3,h);p.c.stroke();}
   for(let k=0;k<30;k++)dot(p,r()*2,.3+r()*.5,.02,'rgb(230,210,90)');}
  // Extra shop bays: café, bakery, mini-market, boutique (3.2 m by 3.1 m).
  for(const [name,kind] of [['shopCafe','cafe'],['shopBakery','bakery'],['shopMarket','market'],['shopGlass','glass']]){
    region(p,C[name],BAY_W,FLOOR);shopInterior(p,kind);
  }
  p.c.restore();p.m.restore();p.reset();
  // Signs, pixel space.
  const sign=([x0,y0,x1,y1],big,small,bg,fg,size=30)=>{
    const w=x1-x0,h=y1-y0;
    p.rect(x0,y0,w,h,bg,[.75,0,.2]);
    p.c.fillStyle=fg;p.c.textAlign='center';p.c.textBaseline='middle';
    p.c.font=`bold ${size}px Inter,sans-serif`;p.c.fillText(big,x0+w/2,y0+h*.4,w-20);
    p.c.font='15px Inter,sans-serif';p.c.fillText(small,x0+w/2,y0+h*.8,w-20);
    p.mask(x0,y0,w,h,[.75,0,.2]);
  };
  SIGN_TEXT2.forEach(([big,small,bg,fg],k)=>sign(C['more'+k],big,small,bg,fg));
  sign(C.signHotel,'ΘΑΛΑΣΣΑ','★ ★ ★  HOTEL','rgb(244,240,228)','rgb(26,58,96)',36);
  sign(C.signHotelB,'ΑΚΡΟΓΙΑΛΙ','★ ★ ★ ★  HOTEL','rgb(30,44,54)','rgb(238,226,196)',36);
  sign(C.signSuper,'SUPER MARKET','ΑΓΟΡΑ ΤΗΣ ΓΕΙΤΟΝΙΑΣ','rgb(196,40,36)','rgb(250,246,236)',36);
}

export function paintAtlases(){
  const A=sheet(),AM=sheet(),Bc=sheet(),BM=sheet();
  const pa=painter(A,AM);
  for(let k=0;k<16;k++){
    pa.c.save();pa.m.save();
    const x=(k&3)*256,y=(k>>2)*256;
    pa.c.beginPath();pa.c.rect(x,y,256,256);pa.c.clip();
    pa.m.beginPath();pa.m.rect(x,y,256,256);pa.m.clip();
    pa.frame(x,y+256,256/BAY_W,256/FLOOR);
    paintBay(pa,k);
    pa.c.restore();pa.m.restore();
  }
  weather(A,[[0,0,SIZE,SIZE]],.07,11);
  const pb=painter(Bc,BM);
  pb.rect(0,0,SIZE,SIZE,PLASTER,TINT);
  paintParts(pb);
  weather(Bc,['parapet','canvas','stripe','wide','roof','lamp','edge','white','ceiling','wall'].map(k=>B[k]).concat(STRIPS.map(s=>B['far_'+s])),.1,13);
  const Cc=sheet(),CM=sheet();
  const pc=painter(Cc,CM);
  pc.rect(0,0,SIZE,SIZE,PLASTER,TINT);
  paintSheetC(pc);
  weather(Cc,['paving','gravel','belfry','churchWin','churchDoor','kerb'].map(k=>C[k]),.1,17);
  return {A,AM,B:Bc,BM,C:Cc,CM};
}
