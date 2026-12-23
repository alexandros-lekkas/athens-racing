// Vegetation of the Attica coast for the procedural route: Aleppo pine,
// Mediterranean cypress, olive, date and fan palms, eucalyptus, tamarisk,
// oleander, bougainvillea, lentisk, phrygana cushions and dry grass.
//
// Everything is built at start-up from code: a canvas leaf atlas (1024 px),
// trunk and branch tubes, foliage as alpha-tested leaf-clump cards with
// normals bent away from the crown centre, and painted impostors for the far
// band. Instances are batched per route chunk (one BatchedMesh per chunk and
// band, so one draw call each with WEBGL_multi_draw). Each plant chooses its
// band on the GPU from its distance to the camera and cross-fades with a
// screen-space dither, so there is no popping. Wind sways the crowns from one
// time uniform; trunks are pinned.
//
// courseFlora(road, course) adds a single FloraLOD object to `road`. The
// renderer calls its update(camera) for every view it draws (it reports
// isLOD), which switches chunk bands and advances the wind clock. update()
// is exported for a lead who prefers to drive the wind clock explicitly.
import * as T from 'three';
import {floraAllowed,FLORA,baked,current} from './road-real.js';
import {baked as packBake,bakedSteps,fingerprint} from './bake.js';
import town from '../Content/Town.json' with {type:'json'};
import {groundAt} from './course-terrain.js';
import {reliefAt} from './course-relief.js';
import {stand9600} from './map-9600.js';
import {groupedShader,groupDraws} from './batch-groups.js';

// Band edges in metres from the camera: [fade in from, to, fade out from, to].
// Class 0 trees, 1 shrubs, 2 grass.
// A band fades in over the first half of its entry window and the band it
// replaces fades out over the second half, so the two always cover at least
// one full crown between them. The fade is alpha-to-coverage under MSAA, not
// a screen-door dither. Grass has no farther band: it thins out by 50 m.
const NONE=[1e6,1e6+1,1e6+2,1e6+3];
export const BANDS={
  near:[[-2,-1,70,82],[-2,-1,36,44],[-2,-1,10,50]],
  // A 12 m crown is about 70 pixels tall at 200 m on a 1080p screen, well
  // inside what its impostor holds, so the 300-triangle crowns stop there.
  mid:[[70,82,190,225],[36,44,95,120],NONE],
  // Bushes hand over to one card each, so a hillside of maquis does not go
  // bare ahead of the car.
  far:[[190,225,1150,1450],[95,120,800,1000],NONE],
  // Round 3: hinterland trees beyond the corridor (at least 150 m from the
  // road, so at least about 140 m from the camera) are impostors only.
  hinter:[[118,132,1150,1450],NONE,NONE],
  // Round 4: corridor trees more than MID_ONLY metres from the kerb draw
  // their middle-band crown from 56 to 132 m and then the hinterland
  // impostor, as the hinterland trees just beyond them do.
  omid:[[56,68,118,132],NONE,NONE],
};
export const HINTERLAND={from:150,to:720};
// Round 4: corridor trees farther than this from the kerb have no near
// band: a camera on the road is hardly ever within 70 m of them, and
// their middle band (BANDS.omid) fades in from 56 m.
export const MID_ONLY=62;
// Round 4: stretches from the Street View audit (docs/street/*.md, 'For the
// world lanes'), in the audit's stations (Tools/road-real.js baked). Trees
// of the surveyed kind are Tools/road-real.js floraAllowed; these steer the
// shrubs, the palms and the valley floor.
export const STRETCH={phrygana:[1340,3610],openSea:[5800,8250],palms:[4600,5520],valley:[9930,10550],scrubHill:[6200,6710]};
const CHUNK=150; // route stations (2 m) per batch
// Hinterland impostors: 2 triangles each, so big batches (2.7 km) cost
// nothing in culling and save draw calls.
export const HINTER_CHUNK=1350;
const SKIP=[300,735];          // hand-modelled slice with its run-in banks

// ---------------------------------------------------------------- random
function random(seed){
  seed=seed>>>0||1;
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function hash(x,z){
  const h=Math.sin(x*127.1+z*311.7)*43758.5453;
  return h-Math.floor(h);
}
function noise(x,z){
  const xi=Math.floor(x),zi=Math.floor(z),xf=x-xi,zf=z-zi;
  const u=xf*xf*(3-2*xf),v=zf*zf*(3-2*zf);
  const a=hash(xi,zi),b=hash(xi+1,zi),c=hash(xi,zi+1),d=hash(xi+1,zi+1);
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
}
const fbm=(x,z)=>noise(x,z)*.55+noise(x*2.13+17,z*2.13+9)*.3+noise(x*4.7+3,z*4.7+41)*.15;
const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};

// ---------------------------------------------------------------- atlas
// 8 x 8 cells of 128 px. Rect = [x, y, w, h] in cells. V runs down the
// canvas because the atlas is uploaded as raw rows (row 0 is v = 0).
const CELLS={
  pine:[0,0,2,2],pineDense:[2,0,2,2],cypress:[4,0,2,2],olive:[6,0,2,2],
  eucalyptus:[0,2,2,2],tamarisk:[2,2,2,2],broad:[4,2,2,2],cushion:[6,2,2,2],
  frond:[0,4,4,1],grass:[4,4,2,1],flower:[6,4,1,1],bract:[7,4,1,1],
  fan:[0,5,2,2],bark:[2,5,1,2],palmBark:[3,5,1,2],grassDense:[4,5,2,1],
  spiky:[4,6,2,1],skirt:[6,5,2,2],
  impPine:[0,7,1,1],impPine2:[1,7,1,1],impCypress:[2,7,1,1],impOlive:[3,7,1,1],
  impDate:[4,7,1,1],impFan:[5,7,1,1],impEucalyptus:[6,7,1,1],impTamarisk:[7,7,1,1],
};
const ATLAS=1024,CELL=128;
const UV={};
for(const [k,[x,y,w,h]] of Object.entries(CELLS)){
  const i=1.5/ATLAS; // half-texel inset against neighbour bleed
  UV[k]={u0:x*CELL/ATLAS+i,u1:(x+w)*CELL/ATLAS-i,vb:(y+h)*CELL/ATLAS-i,vt:y*CELL/ATLAS+i};
}

function paintAtlas(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=ATLAS;
  const g=canvas.getContext('2d',{willReadFrequently:true});
  const r=random(7031);
  const rr=(a,b)=>a+(b-a)*r();
  // Each painter starts with px(cell), which also clips drawing to that cell.
  g.save();
  const px=k=>{
    const [x,y,w,h]=CELLS[k];
    g.restore();g.save();g.beginPath();g.rect(x*CELL,y*CELL,w*CELL,h*CELL);g.clip();
    return [x*CELL,y*CELL,w*CELL,h*CELL];
  };
  const hsl=(h,s,l,a=1)=>`hsla(${h},${s}%,${l}%,${a})`;
  function leaf(x,y,len,wid,ang,col){
    g.save();g.translate(x,y);g.rotate(ang);g.fillStyle=col;
    g.beginPath();g.moveTo(0,0);
    g.quadraticCurveTo(len*.45,-wid,len,0);
    g.quadraticCurveTo(len*.45,wid,0,0);
    g.fill();g.restore();
  }
  function line(x,y,x2,y2,w,col){
    g.strokeStyle=col;g.lineWidth=w;g.lineCap='round';
    g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke();
  }
  // Aleppo pine: a branched twig fan whose every tip carries a brush of thin
  // needles, with sky between the brushes. A card is about 1.3 m wide, so a
  // needle of 20 px is 10 cm. Shaded brushes lie under lit ones, so a card
  // has depth of its own; olive green, as the pines of this coast are.
  function pine(k,dense){
    const [X,Y,W,H]=px(k),cx=X+W/2,cy=Y+H/2;
    const brush=(x,y,a,size,l)=>{
      const n=dense?20:9;
      for(let j=0;j<n;j++){
        const b=a+(r()+r()-1)*1.7,len=size*rr(.5,1.3),back=rr(0,size*.8);
        const x0=x-Math.cos(a)*back,y0=y-Math.sin(a)*back,sag=rr(-.12,.12);
        g.strokeStyle=hsl(rr(76,96),rr(20,30),l+rr(-5,5));g.lineWidth=rr(.9,1.3);g.lineCap='butt';
        g.beginPath();g.moveTo(x0,y0);
        g.quadraticCurveTo(x0+Math.cos(b+sag)*len*.5,y0+Math.sin(b+sag)*len*.5,x0+Math.cos(b)*len,y0+Math.sin(b)*len);g.stroke();
      }
    };
    if(dense){
      g.fillStyle=hsl(78,24,13);g.beginPath();g.arc(cx,cy,W*.31,0,7);g.fill();
      for(let j=0;j<5200;j++){
        const a=r()*Math.PI*2,d=Math.sqrt(r())*.3*W,x=cx+Math.cos(a)*d,y=cy+Math.sin(a)*d,t=tuft(x-X,y-Y,20);
        const b=-Math.PI/2+rr(-1.3,1.3),len=rr(5,10);
        line(x,y,x+Math.cos(b)*len,y+Math.sin(b)*len,rr(1,1.6),hsl(rr(68,86),rr(22,32),13+25*t+rr(-4,4)));
      }
    }
    const tips=[],arms=dense?9:7,rot=r()*6.28;
    for(let j=0;j<arms;j++){
      let a=rot+j/arms*Math.PI*2+rr(-.3,.3),x=cx,y=cy;
      const reach=W*rr(.3,.43),steps=6;
      for(let t=0;t<steps;t++){
        const nx=x+Math.cos(a)*reach/steps,ny=y+Math.sin(a)*reach/steps;
        line(x,y,nx,ny,2.2-t*.25,hsl(28,16,27));
        x=nx;y=ny;a+=rr(-.22,.22);
        if(t>0)for(const side of [-1,1])if(r()<.85){
          const b=a+side*rr(.55,1.1),len=reach*rr(.16,.38),ex=x+Math.cos(b)*len,ey=y+Math.sin(b)*len;
          if(Math.hypot(ex-cx,ey-cy)>W*.43)continue;
          line(x,y,ex,ey,1.2,hsl(28,16,29));tips.push([ex,ey,b,t/steps]);
        }
      }
      tips.push([x,y,a,1]);
    }
    for(const [x,y,a] of tips)if(r()<(dense?1:.3))brush(x+rr(-7,7),y+rr(-7,7),a+rr(-.6,.6),rr(22,30),rr(15,20));
    tips.sort((p,q)=>p[3]-q[3]);
    for(const [x,y,a,f] of tips)brush(x,y,a,rr(22,30),rr(24,30)+f*8);
  }
  pine('pine',false);pine('pineDense',true);
  // Garrigue: folded, pointed sprays of dry leaves as in the hand-made
  // slice (Art/coast.py _spray), rising from the bottom edge.
  {
    const [X,Y,W,H]=px('spiky');
    for(let j=0;j<70;j++){
      const x=X+rr(.05,.95)*W,len=H*rr(.45,.95),a=-Math.PI/2+rr(-.9,.9);
      const ex=x+Math.cos(a)*len,ey=Y+H+Math.sin(a)*len,w=rr(5,10);
      const nx=-Math.sin(a)*w,ny=Math.cos(a)*w;
      const tone=r();
      g.fillStyle=tone<.35?hsl(rr(30,38),rr(22,32),rr(30,42)):tone<.7?hsl(rr(62,75),rr(16,24),rr(32,44)):hsl(rr(80,95),rr(20,28),rr(20,30));
      g.beginPath();g.moveTo(x-nx*.3,Y+H);g.lineTo(x+(ex-x)*.4+nx,Y+H+(ey-Y-H)*.4+ny);
      g.lineTo(ex,ey);g.lineTo(x+(ex-x)*.45-nx,Y+H+(ey-Y-H)*.45-ny);g.closePath();g.fill();
      for(let k=0;k<6;k++){
        const f=rr(.3,.95),bx=x+(ex-x)*f,by=Y+H+(ey-Y-H)*f,b=a+rr(-1.1,1.1);
        line(bx,by,bx+Math.cos(b)*rr(6,14),by+Math.sin(b)*rr(6,14),rr(1.2,2.2),g.fillStyle);
      }
    }
  }
  // Cypress: dense flattened sprays of scale leaves in a flame.
  {
    const [X,Y,W,H]=px('cypress');
    // Round 3: a little lighter, with sunlit tips toward the rim, so a row
    // reads as dark green foliage and not as black columns.
    for(let j=0;j<2400;j++){
      const v=r(),half=.18+.32*Math.sin(Math.PI*Math.min(1,v*1.1)),u=(r()-.5)*2*half;
      const x=X+W/2+u*W,y=Y+H*(.04+.92*(1-v));
      const a=-Math.PI/2+rr(-1.1,1.1),rim=Math.abs(u)/half;
      line(x,y,x+Math.cos(a)*rr(4,9),y+Math.sin(a)*rr(4,9),rr(2,3.4),
        hsl(rr(88,116),rr(20,32),rr(15,27)+(rim>.7&&r()<.5?rr(5,12):0)));
    }
  }
  // Olive: narrow leaves, dark grey-green above and silver below.
  {
    const [X,Y,W,H]=px('olive'),cx=X+W/2,cy=Y+H/2;
    for(let s=0;s<34;s++){
      const a=r()*Math.PI*2,d=rr(.1,.44)*W;
      const sx=cx+Math.cos(a)*d*.25,sy=cy+Math.sin(a)*d*.25;
      const ex=cx+Math.cos(a)*d,ey=cy+Math.sin(a)*d;
      line(sx,sy,ex,ey,1.4,hsl(30,12,30));
      for(let t=0;t<9;t++){
        const f=.25+t/12,x=sx+(ex-sx)*f,y=sy+(ey-sy)*f;
        for(const side of [-1,1]){
          const silver=r()<.14; // the few leaves that show their underside
          leaf(x,y,rr(16,24),rr(2.4,3.4),a+side*rr(.5,.9),
            silver?hsl(rr(75,95),rr(8,14),rr(58,68)):hsl(rr(72,90),rr(14,22),rr(30,40)));
        }
      }
    }
  }
  // Eucalyptus (river red gum): a loose, rounded branch end of sickle
  // leaves that hang. Long hanging strands made shelves of weeping willow.
  // One green throughout:
  // blue and yellow leaves side by side read as printed cloth from a car.
  {
    const [X,Y,W,H]=px('eucalyptus');
    // Twigs spread from the middle like any branch end; only the leaves hang.
    const cx=X+W/2,cy=Y+H/2,tips=[];
    for(let k=0;k<13;k++){
      let x=cx,y=cy,a=k/13*Math.PI*2+rr(-.25,.25);const reach=W*rr(.24,.36);
      for(let t=0;t<6;t++){
        const nx=x+Math.cos(a)*reach/6,ny=y+Math.sin(a)*reach/6;
        line(x,y,nx,ny,1.9-t*.2,hsl(28,18,32));x=nx;y=ny;a+=rr(-.25,.25);
        tips.push([x,y,t]);
      }
    }
    tips.sort((p,q)=>p[2]-q[2]);
    for(const pass of [0,1])for(const [x,y,t] of tips){
      const hue=rr(74,90),l=pass?rr(30,40)+t:rr(17,24);
      for(let j=0;j<(pass?6:7);j++){
        const px_=x+rr(-9,9),py=y+rr(-9,9),size=rr(17,27);
        if(py+size>Y+H*.97||px_<X+W*.04||px_>X+W*.96||py<Y+H*.03)continue;
        leaf(px_,py,size,rr(2.4,3.5),Math.PI/2+rr(-1.15,1.15),hsl(hue+rr(-5,5),rr(15,23),l+rr(-3,6)));
      }
    }
  }
  // Tamarisk: fine drooping plumes, some with pink flower tips.
  {
    const [X,Y,W,H]=px('tamarisk');
    for(let s=0;s<60;s++){
      let x=X+rr(.1,.9)*W,y=Y+rr(.05,.45)*H,a=Math.PI/2+rr(-.7,.7);
      const pink=r()<.22;
      for(let t=0;t<26;t++){
        const nx=x+Math.cos(a)*5,ny=y+Math.sin(a)*5;
        line(x,y,nx,ny,1.2,hsl(rr(80,100),rr(12,20),rr(28,38)));
        for(let j=0;j<5;j++)line(nx,ny,nx+rr(-8,8),ny+rr(1,9),rr(1.2,2),
          pink&&t>16?hsl(rr(335,350),rr(30,45),rr(62,72)):hsl(rr(78,98),rr(14,24),rr(30,43)));
        x=nx;y=ny;a+=rr(-.25,.25);
        if(y>Y+H*.95||x<X+3||x>X+W-3)break;
      }
    }
  }
  // Leaves grow in tufts, lit on top and dark beneath: a pattern several times
  // larger than a leaf, so a bush keeps its texture once single leaves are
  // smaller than a pixel. 0 dark gap, 1 lit crown of a tuft `size` px across.
  function tuft(x,y,size){
    let best=9,top=0;const i0=Math.floor(x/size),j0=Math.floor(y/size);
    for(let j=j0-1;j<=j0+1;j++)for(let i=i0-1;i<=i0+1;i++){
      const cx=(i+.5+.7*(hash(i*3.1,j*7.7)-.5))*size,cy=(j+.5+.7*(hash(j*5.3,i*2.9)-.5))*size;
      const d=Math.hypot(x-cx,y-cy)/size;if(d<best){best=d;top=(cy-y)/size;}
    }
    return Math.max(0,Math.min(1,1.05-1.15*best+.55*top));
  }
  // Broad leaves: oleander, lentisk and bougainvillea foliage.
  {
    const [X,Y,W,H]=px('broad'),cx=X+W/2,cy=Y+H/2;
    // Round 4: lentisk, oleander and bougainvillea leaves were painted at
    // 20 to 34 % lightness and read as black cut-outs against the sea at
    // 2500. Leathery grey-green, with a quarter showing their paler
    // undersides, as lentisk does in the wind.
    // A closed, dark body behind the leaves: domes (see dome) wrap it round
    // their hull, and a sprig needs fewer cards to hide what is behind it.
    for(let j=0;j<900;j++){
      const a=r()*Math.PI*2,d=Math.sqrt(r())*(.3+.03*Math.sin(a*5))*W;
      leaf(cx+Math.cos(a)*d,cy+Math.sin(a)*d,rr(16,26),rr(5,8),r()*6.28,hsl(rr(84,104),rr(18,28),rr(17,25)));
    }
    for(let j=0;j<520;j++){
      const a=r()*Math.PI*2,d=Math.sqrt(r())*.42*W,pale=r()<.25;
      leaf(cx+Math.cos(a)*d,cy+Math.sin(a)*d,rr(18,30),rr(3,5),a+rr(-.8,.8),
        pale?hsl(rr(82,100),rr(8,14),rr(46,54)):hsl(rr(80,104),rr(18,30),rr(29,41)));
    }
    // Small leaves in the middle, where the domes of bushes are cut from: a
    // dome shows this patch about twice as large as a sprig does.
    for(let j=0;j<2300;j++){
      const a=r()*Math.PI*2,d=Math.sqrt(r())*.285*W,l=14+24*tuft(Math.cos(a)*d+W/2,Math.sin(a)*d+H/2,31)+rr(-4,4);
      leaf(cx+Math.cos(a)*d,cy+Math.sin(a)*d,rr(8,14),rr(1.8,3),r()*6.28,hsl(rr(78,102),rr(16,27),l));
    }
  }
  // Phrygana cushion: tiny dense leaves with a lobed edge.
  {
    const [X,Y,W,H]=px('cushion'),cx=X+W/2,cy=Y+H/2;
    // A closed body: domes are cut from the middle and must not show holes.
    g.fillStyle=hsl(74,13,29);g.beginPath();g.arc(cx,cy,W*.31,0,7);g.fill();
    for(let j=0;j<5200;j++){
      const a=r()*Math.PI*2,edge=.43+.05*Math.sin(a*7)+.03*Math.sin(a*13);
      const d=Math.sqrt(r())*edge*W;
      const x=cx+Math.cos(a)*d,y=cy+Math.sin(a)*d;
      const b=r()*Math.PI*2,len=rr(3,6);
      line(x,y,x+Math.cos(b)*len,y+Math.sin(b)*len,rr(1.6,2.6),
        hsl(rr(62,96),rr(12,22),(24+22*tuft(x-X,y-Y,17)+rr(-5,5))));
    }
  }
  // Date-palm frond: rachis along the cell, stiff leaflets both sides.
  {
    // Dense, stiff leaflets so the crown keeps its body at a distance.
    // Round 3: the leaflets run nearly the full cell height along the
    // whole frond. The frond geometry already narrows its wings toward the
    // tip; tapering the painted leaflets as well left only a few short
    // fragments on the last segment, which read as a dotted line against
    // the sky (survey 5, the palm beside the camera at 5046).
    const [X,Y,W,H]=px('frond'),cy=Y+H/2;
    for(let x=X+8;x<X+W-3;x+=2.1){
      const f=(x-X)/W,len=H*.47*(.86+.14*r())*Math.min(1,f*14,(1-f)*30+.35);
      for(const side of [-1,1]){
        const a=side*rr(.65,.95);
        line(x,cy,x+Math.cos(a)*len*.5,cy+Math.sin(a)*len,rr(2.4,3.4),
          hsl(rr(76,96),rr(18,30),rr(26,40)));
      }
    }
    line(X+2,cy,X+W-2,cy,5,hsl(48,28,46));
  }
  // Fan-palm leaf: radiating split segments from the petiole.
  function fanLeaf(k,dead){
    const [X,Y,W,H]=px(k),cx=X+W/2,cy=Y+H*.7;
    for(let a=-1.95;a<=1.95;a+=.075){
      const len=H*rr(.42,.48),ang=-Math.PI/2+a;
      const col=dead?hsl(rr(28,38),rr(25,35),rr(38,52)):hsl(rr(80,96),rr(22,32),rr(30,42));
      g.strokeStyle=col;g.lineWidth=dead?3:4.2;g.lineCap='round';
      g.beginPath();g.moveTo(cx,cy);
      const mx=cx+Math.cos(ang)*len*.7,my=cy+Math.sin(ang)*len*.7;
      g.lineTo(mx,my);
      g.lineTo(mx+Math.cos(ang+rr(-.25,.25))*len*.3,my+Math.sin(ang+.3)*len*.3);
      g.stroke();
    }
  }
  fanLeaf('fan',false);
  // Round 4: the dead-leaf skirt of the fan palm (survey 7 at 550 read it
  // as a solid brown beehive). Dead fan leaves hang folded from their
  // petioles: narrow bundles of split segments with ragged tips, straw to
  // grey-brown, with sky showing between the bundles.
  {
    const [X,Y,W,H]=px('skirt');
    const bundles=[[.16,.05],[.38,.0],[.6,.08],[.83,.02],[.27,.3],[.72,.33],[.5,.24]];
    for(const [bx,by] of bundles){
      const x0=X+bx*W+rr(-6,6),y0=Y+by*H+rr(0,8),n=10+Math.floor(r()*8);
      const tone=r(),reach=H*rr(.55,.9)-(y0-Y);
      for(let j=0;j<n;j++){
        const a=Math.PI/2+rr(-.2,.2)+(j/n-.5)*.5,len=reach*rr(.55,1);
        const ex=x0+Math.cos(a)*len,ey=y0+Math.sin(a)*len;
        const l=tone<.5?rr(48,62):rr(38,50);
        g.strokeStyle=hsl(rr(28,40),rr(16,30),l);g.lineWidth=rr(2.2,4.2);g.lineCap='round';
        g.beginPath();g.moveTo(x0+rr(-2,2),y0);
        g.quadraticCurveTo(x0+(ex-x0)*.5+rr(-5,5),y0+(ey-y0)*.45,ex,ey);g.stroke();
        // frayed tip: a split and a fibre or two
        if(r()<.6)line(ex,ey,ex+rr(-6,6),ey+rr(3,10),1.2,hsl(32,22,l+6));
      }
      // the petiole and the folded base of the blade
      line(x0,y0-2,x0+rr(-3,3),y0+H*.08,4,hsl(30,20,30));
    }
  }
  // Grass: dry golden blades from the bottom edge.
  // Each blade is a tapered sliver, about 2.5 px at the root and a point at
  // the tip; seed heads are thin wisps. The tuft is densest in the middle
  // and has no straight edge anywhere, so no band reads as a block.
  function grass(k,n){
    const [X,Y,W,H]=px(k);
    for(let j=0;j<n;j++){
      const c=(r()+r()+r())/3,x=X+(.05+.9*c)*W;
      const centre=1-Math.abs(c-.5)*1.4,len=H*rr(.35,.92)*centre;
      const lean=(c-.5)*1.1+rr(-.25,.25),w=rr(1.3,2.6);
      const tx=x+lean*len,ty=Y+H-len,mx=x+lean*len*.3,my=Y+H-len*.6;
      g.fillStyle=hsl(rr(36,50),rr(7,14),rr(28,46));
      g.beginPath();g.moveTo(x-w/2,Y+H);g.quadraticCurveTo(mx-w*.3,my,tx,ty);
      g.quadraticCurveTo(mx+w*.3,my,x+w/2,Y+H);g.closePath();g.fill();
      if(r()<.06){
        g.strokeStyle=hsl(42,18,56);g.lineWidth=1;
        for(let q=0;q<4;q++){g.beginPath();g.moveTo(tx,ty);g.lineTo(tx+rr(-5,5),ty+rr(2,8));g.stroke();}
      }
    }
  }
  grass('grass',170);grass('grassDense',300);
  // White blossoms; vertex colour tints them pink, white or red.
  function flowers(k,bract){
    const [X,Y,W,H]=px(k),cx=X+W/2,cy=Y+H/2;
    for(let j=0;j<(bract?60:34);j++){
      const a=r()*Math.PI*2,d=Math.sqrt(r())*.4*W,x=cx+Math.cos(a)*d,y=cy+Math.sin(a)*d;
      const s=bract?rr(4,7):rr(5,8);
      for(let p=0;p<(bract?3:5);p++){
        const b=p*Math.PI*2/(bract?3:5)+a;
        leaf(x,y,s,s*(bract?.6:.45),b,hsl(0,0,rr(86,99)));
      }
      g.fillStyle=hsl(45,40,80);g.fillRect(x-1,y-1,2,2);
    }
  }
  flowers('flower',false);flowers('bract',true);
  // Bark. Luminance doubles as a bump map in the shader. Both tile
  // vertically: every mark is drawn again one cell higher.
  const wrapped=(Y,H,draw)=>{draw();g.save();g.translate(0,-H);draw();g.restore();};
  {
    // Aleppo pine: long grey-brown plates, close in tone, parted by thin
    // rusty furrows. Nothing near black, or a trunk looks inked at 20 m.
    const [X,Y,W,H]=px('bark');
    g.fillStyle=hsl(32,13,37);g.fillRect(X,Y,W,H);
    for(let j=0;j<420;j++){
      const x=X+rr(-4,W),y=Y+rr(0,H),w=rr(4,11),h=rr(18,60),b=rr(-2,2);
      const fill=hsl(rr(27,42),rr(7,16),rr(33,47),.5);
      wrapped(Y,H,()=>{g.fillStyle=fill;g.beginPath();g.moveTo(x+w/2,y);g.quadraticCurveTo(x+w+b,y+h*.4,x+w*.6,y+h);
        g.quadraticCurveTo(x-b,y+h*.6,x+w/2,y);g.fill();});
    }
    for(let j=0;j<90;j++){
      const x=X+rr(0,W),y=Y+rr(0,H),h=rr(18,64),b=rr(-6,6),c=rr(-6,6),col=hsl(rr(20,29),rr(16,24),rr(23,29),rr(.4,.8)),w=rr(.9,2);
      wrapped(Y,H,()=>{g.strokeStyle=col;g.lineWidth=w;g.lineCap='round';g.beginPath();g.moveTo(x,y);g.bezierCurveTo(x+b,y+h*.3,x+c,y+h*.6,x+(b+c)/2,y+h);g.stroke();});
    }
    for(let j=0;j<900;j++){g.fillStyle=hsl(26,10,r()<.5?52:28,.25);g.fillRect(X+rr(0,W),Y+rr(0,H),rr(1,2),rr(1,4));}
  }
  {
    // Palm: the scars of cut fronds are shallow, overlapping crescents, no
    // two rows alike, over fibre. Low contrast: from a car a palm trunk is a
    // rough grey-brown column with a faint ringing.
    const [X,Y,W,H]=px('palmBark');
    g.fillStyle=hsl(32,13,40);g.fillRect(X,Y,W,H);
    for(let j=0;j<900;j++){
      const x=X+rr(0,W),y=Y+rr(0,H),h=rr(5,22),col=hsl(rr(26,38),rr(10,18),rr(32,49),.5),w=rr(.8,1.8),b=rr(-2,2);
      wrapped(Y,H,()=>line(x,y,x+b,y+h,w,col));
    }
    const rows=13;
    for(let q=0;q<rows;q++)for(let c=0;c<4;c++){
      const w=W/3.4*rr(.8,1.25),x=X+((c+(q%2)*.5+rr(-.16,.16))/4)*W,y=Y+(q+rr(-.22,.22))*H/rows,d=rr(4,9);
      const lip=hsl(rr(28,38),rr(12,18),rr(50,58),rr(.5,.8)),dark=hsl(rr(20,28),14,rr(22,28),rr(.5,.75)),lw=rr(1.8,3.4);
      for(const dx of [-W,0,W])wrapped(Y,H,()=>{
        for(const [oy,col,k] of [[5.5,'rgba(52,41,31,.26)',9],[2.8,dark,lw*1.2],[0,lip,lw]]){
          g.strokeStyle=col;g.lineWidth=k;g.lineCap='round';
          g.beginPath();g.moveTo(x+dx-w/2,y+oy);g.quadraticCurveTo(x+dx,y+oy+d,x+dx+w/2,y+oy);g.stroke();
        }
      });
    }
  }
  g.restore();g.save();
  return {canvas,g,px};
}

// ---------------------------------------------------------------- geometry
const V3=T.Vector3,CARD_STEPS=48;
class Shape{
  constructor(cls){this.cls=cls;this.p=[];this.n=[];this.uv=[];this.c=[];this.w=[];this.idx=[];}
  vert(p,n,u,v,c,w){
    this.p.push(p.x,p.y,p.z);this.n.push(n.x,n.y,n.z);this.uv.push(u,v);
    this.c.push(c[0],c[1],c[2]);// The weight's low digits carry the card's place in the band fade
    // (CARD_STEPS), so whole leaf clusters come and go in turn.
    this.w.push(this.cls*2+(Math.floor(Math.min(.95,Math.max(0,w))*CARD_STEPS)+(this.card??0)*.94)/CARD_STEPS);
    return this.p.length/3-1;
  }
  tri(a,b,c){this.idx.push(a,b,c);}
  get triangles(){return this.idx.length/3;}
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    g.setAttribute('sway',new T.Float32BufferAttribute(this.w,1));
    g.setIndex(this.idx);
    g.computeBoundingBox();g.computeBoundingSphere();
    return g;
  }
}
// A leaf card. `right` and `up` are half extents. Normals lean away from the
// crown centre by `bend` so the crown shades as one volume.
function card(s,centre,right,up,R,col,crown,bend=.75,sway=0,swayTop=sway){
  s.card=hash(centre.x*7.3+centre.y*3.1,centre.z*5.7+right.x*9.1);
  const n0=new V3().crossVectors(right,up).normalize();
  const out=new V3().subVectors(centre,crown);
  if(n0.dot(out)<0)n0.negate();
  const corners=[[-1,-1,R.u0,R.vb],[1,-1,R.u1,R.vb],[1,1,R.u1,R.vt],[-1,1,R.u0,R.vt]];
  const ids=corners.map(([a,b,u,v])=>{
    const p=centre.clone().addScaledVector(right,a).addScaledVector(up,b);
    const radial=p.clone().sub(crown);
    if(radial.lengthSq()<1e-6)radial.copy(n0);
    radial.normalize();
    const n=n0.clone().multiplyScalar(1-bend).addScaledVector(radial,bend).normalize();
    return s.vert(p,n,u,v,col,b>0?swayTop:sway);
  });
  s.tri(ids[0],ids[1],ids[2]);s.tri(ids[0],ids[2],ids[3]);
  s.card=0;
}
// Two or three crossed cards through one point: a leaf clump.
function clump(s,r,centre,size,R,col,crown,bend,sway,cards=2,flat=0){
  const out=new V3().subVectors(centre,crown).normalize();
  const yaw=r()*Math.PI;
  for(let k=0;k<cards;k++){
    const a=yaw+k*Math.PI/cards;
    const tilt=(k===0?flat:0)+(r()-.5)*.6;
    const right=new V3(Math.cos(a),0,Math.sin(a)).multiplyScalar(size*(.5+.12*r()));
    const up=new V3(-Math.sin(a)*Math.sin(tilt),Math.cos(tilt),Math.cos(a)*Math.sin(tilt))
      .multiplyScalar(size*(.42+.12*r()));
    // Lean the card a little along the outward direction.
    up.addScaledVector(out,size*.12);
    card(s,centre,right,up,R,col,crown,bend,sway,sway*1.25);
  }
}
// The body of a rounded bush: a closed leafy hull wrapped in the opaque middle
// of a leaf cell. It hides the far side of the bush and whatever grows behind
// it, so a bush needs a few sprigs for its outline and not dozens of crossed
// cards. The rim sits below the ground so a slope never shows under it.
function dome(s,r,R,H,sides,rows,cell,col,crown,sink=.3){
  const uc=(cell.u0+cell.u1)/2,vc=(cell.vb+cell.vt)/2,ku=cell.u1-cell.u0,kv=cell.vt-cell.vb;
  const ph=r()*6.28,lump=[r()*6.28,r()*6.28],rings=[];
  for(let k=0;k<rows;k++){
    const t=k/rows,e=t*Math.PI/2,ring=[];
    for(let q=0;q<=sides;q++){
      const a=ph+(q%sides)/sides*Math.PI*2;
      const w=1+.1*Math.sin(a*2+lump[0])+.07*Math.sin(a*3+lump[1]);
      const rad=R*w*(k?Math.cos(e):.94);
      const p=new V3(Math.cos(a)*rad,k?H*Math.sin(e):-sink,Math.sin(a)*rad);
      const n=p.clone().sub(crown).normalize();
      const o=.47*(1-t);
      ring.push(s.vert(p,n,uc+Math.cos(a)*o*ku,vc+Math.sin(a)*o*kv,shade(col,.5+.5*Math.pow(t,.7)),.02*t));
    }
    rings.push(ring);
  }
  const top=s.vert(new V3((r()-.5)*R*.3,H,(r()-.5)*R*.3),new V3(0,1,0),uc,vc,col,.03);
  for(let k=0;k+1<rows;k++)for(let q=0;q<sides;q++){
    s.tri(rings[k][q],rings[k+1][q],rings[k+1][q+1]);s.tri(rings[k][q],rings[k+1][q+1],rings[k][q+1]);
  }
  for(let q=0;q<sides;q++)s.tri(rings[rows-1][q],top,rings[rows-1][q+1]);
}
// One layer of a pine's roof: a flat closed cushion of needles, bright on top
// and dark beneath. It gives the crown its body, so the cards around it only
// have to break the outline, and no sky shows through the middle.
function canopy(s,r,c,rx,ry,rz,sides,cell,top,sway){
  const uc=(cell.u0+cell.u1)/2,vc=(cell.vb+cell.vt)/2,ku=cell.u1-cell.u0,kv=cell.vt-cell.vb;
  const ph=r()*6.28,l=r()*6.28,rings=[],at=[[.62,-.42,.4],[1,.05,.62],[.66,.78,1]];
  for(const [f,h,k] of at){
    const ring=[];
    for(let q=0;q<=sides;q++){
      const a=ph+(q%sides)/sides*Math.PI*2,w=f*(1+.13*Math.sin(a*2+l)+.09*Math.sin(a*3+l*2));
      const o=new V3(Math.cos(a)*rx*w,ry*(h+.1*Math.sin(a*3+l)),Math.sin(a)*rz*w);
      const n=new V3(o.x/rx*.8,h*1.1+.15,o.z/rz*.8).normalize();
      ring.push(s.vert(o.add(c),n,uc+Math.cos(a)*(h<0?.26:h<.5?.43:.22)*ku,vc+Math.sin(a)*(h<0?.26:h<.5?.43:.22)*kv,shade(top,k),sway));
    }
    rings.push(ring);
  }
  const cap=s.vert(new V3(0,ry,0).add(c),new V3(0,1,0),uc,vc,shade(top,1.06),sway);
  const foot=s.vert(new V3(0,-ry*.3,0).add(c),new V3(0,-1,0),uc,vc,shade(top,.32),sway);
  for(let k=0;k<2;k++)for(let q=0;q<sides;q++){
    s.tri(rings[k][q],rings[k+1][q],rings[k+1][q+1]);s.tri(rings[k][q],rings[k+1][q+1],rings[k][q+1]);
  }
  for(let q=0;q<sides;q++){s.tri(rings[2][q],cap,rings[2][q+1]);s.tri(rings[0][q+1],foot,rings[0][q]);}
}
// The dome's far version: a skirt and a flat cap. Its normals make it round.
function mound(s,r,R,H,sides,cell,col){
  const uc=(cell.u0+cell.u1)/2,vc=(cell.vb+cell.vt)/2,ku=cell.u1-cell.u0,kv=cell.vt-cell.vb;
  const ph=r()*6.28,rings=[[],[]];
  for(let k=0;k<2;k++)for(let q=0;q<=sides;q++){
    const a=ph+(q%sides)/sides*Math.PI*2+k*.3,w=1+.16*Math.sin((q%sides)*2.4+ph);
    const p=new V3(Math.cos(a)*R*w*(k?.62:.96),k?H*(.86+.14*Math.sin((q%sides)*1.9+ph)):-.22,Math.sin(a)*R*w*(k?.62:.96));
    rings[k].push(s.vert(p,new V3(p.x,p.y+R*.35,p.z).normalize(),uc+Math.cos(a)*(k?.2:.47)*ku,vc+Math.sin(a)*(k?.2:.47)*kv,shade(col,k?.98:.5),.02*k));
  }
  for(let q=0;q<sides;q++){s.tri(rings[0][q],rings[1][q],rings[1][q+1]);s.tri(rings[0][q],rings[1][q+1],rings[0][q+1]);}
  for(let q=1;q+1<sides;q++)s.tri(rings[1][0],rings[1][q+1],rings[1][q]);
}
// Generalised cylinder along a polyline with per-point radius. Each segment
// has its own vertices so bark repeats every `tile` metres.
// `flare` {k, h, lobes} swells the base into root buttresses over h metres
// and darkens the bark toward the ground, where it sits in shade and dust.
function tube(s,path,radii,sides,R,col,swayAt,tile=2,cap=false,flare=null){
  // Keep the first woody tube, before branches and crown cards are added.
  if(s.cls===0&&!s.trunk)s.trunk={path,radii};
  // Every tube that starts at the root is a stem (a tamarisk has several).
  if(s.cls===0&&path[0].y<.2)(s.stems??=[]).push(s.trunk.path===path?s.trunk:{path,radii});
  const frames=[];
  let normal=new V3(1,0,0);
  for(let i=0;i<path.length;i++){
    const t=new V3().subVectors(path[Math.min(i+1,path.length-1)],path[Math.max(i-1,0)]).normalize();
    normal.sub(t.clone().multiplyScalar(normal.dot(t)));
    if(normal.lengthSq()<1e-6)normal=new V3(0,0,1).cross(t);
    normal.normalize();
    frames.push({t,n:normal.clone(),b:new V3().crossVectors(t,normal)});
  }
  let along=0;
  for(let i=0;i+1<path.length;i++){
    const len=path[i].distanceTo(path[i+1]);
    let v0=along/tile;v0-=Math.floor(v0);
    let v1=v0+len/tile;
    if(v1>1){v0=Math.max(0,1-len/tile);v1=1;}
    along+=len;
    const rings=[i,i+1].map((k,j)=>{
      const ids=[];
      for(let q=0;q<=sides;q++){
        const a=q/sides*Math.PI*2,f=frames[k];
        const n=f.n.clone().multiplyScalar(Math.cos(a)).addScaledVector(f.b,Math.sin(a));
        let rad=radii[k],shade=.82+.18*Math.max(0,n.y)+.1*Math.cos(a+1);
        // Patchy colour: lichen-grey and rust-brown blotches along the bark.
        const blot=hash(path[k].x*3.1+q*.37,path[k].y*1.7+path[k].z*2.3);
        const tint=[1+.12*(blot-.5),1+.06*(blot-.5),1-.1*(blot-.5)];
        if(flare){
          const up=path[k].y-path[0].y,f=Math.max(0,1-up/flare.h);
          rad*=1+flare.k*f*f*Math.pow(.5+.5*Math.cos(flare.lobes*a+flare.phase),2);
          shade*=.72+.28*smooth(0,flare.h*1.6,up);
        }
        const p=path[k].clone().addScaledVector(n,rad);
        ids.push(s.vert(p,n,R.u0+(R.u1-R.u0)*q/sides,R.vb+(R.vt-R.vb)*(j?v1:v0),
          col.map((c,m)=>c*shade*tint[m]),swayAt(path[k])));
      }
      return ids;
    });
    for(let q=0;q<sides;q++){
      const a=rings[0][q],b=rings[0][q+1],c=rings[1][q+1],d=rings[1][q];
      s.tri(a,b,c);s.tri(a,c,d);
    }
  }
  if(cap){
    const k=path.length-1,f=frames[k];
    const tip=path[k].clone().addScaledVector(f.t,radii[k]*1.2);
    const centre=s.vert(tip,f.t,R.u0,R.vt,col,swayAt(tip));
    const ring=[];
    for(let q=0;q<sides;q++){
      const a=q/sides*Math.PI*2;
      const n=f.n.clone().multiplyScalar(Math.cos(a)).addScaledVector(f.b,Math.sin(a));
      ring.push(s.vert(path[k].clone().addScaledVector(n,radii[k]),n,R.u0+(R.u1-R.u0)*q/sides,R.vb,col,swayAt(path[k])));
    }
    for(let q=0;q<sides;q++)s.tri(ring[q],ring[(q+1)%sides],centre);
  }
}
// A bent path from `a` heading along `dir`, curling by `curl` toward `bendTo`.
function limb(r,a,dir,len,steps,wobble,curl=new V3()){
  const pts=[a.clone()],d=dir.clone().normalize(),p=a.clone();
  for(let i=1;i<=steps;i++){
    d.addScaledVector(curl,1/steps).add(new V3((r()-.5)*wobble,(r()-.5)*wobble*.5,(r()-.5)*wobble)).normalize();
    p.addScaledVector(d,len/steps);pts.push(p.clone());
  }
  return pts;
}
const shade=(base,k)=>[base[0]*k,base[1]*k,base[2]*k];
const BARK=[1,.95,.9],GREEN=[1,1,1];

// Each builder returns {near, mid} Shapes plus the side-view box used for
// the far impostor. Unit scale is metres.
const PALM_RADIUS={date:[4.844328718564647,4.798745674374712,4.571020951392776],fan:[3.7452177404087434,3.6636109509435415]};
function pinRadius(near,mid,R,y){
  let ext=0;
  for(let i=0;i<near.p.length;i+=3)ext=Math.max(ext,Math.abs(near.p[i]),Math.abs(near.p[i+2]));
  if(ext>R*.999){
    const k=R*.999/ext;
    if(near.trunk)near.trunk.widthScale=k;
    for(const s of [near,mid])for(let i=0;i<s.p.length;i+=3){s.p[i]*=k;s.p[i+2]*=k;}
  }
  const id=near.vert(new V3(R,y,0),new V3(0,1,0),UV.palmBark.u0,UV.palmBark.vb,[1,1,1],0);
  near.tri(id,id,id);
}
const SPECIES={
  pine:{cls:0,variants:5,imp:['impPine','impPine2'],build(r,v){
    const near=new Shape(0),mid=new Shape(0);
    const H=10+r()*5,lean=.08+r()*.24,crownBase=H*(.4+.14*r());
    const top=new V3(Math.sin(lean)*crownBase*.9,crownBase,(r()-.5)*1.2);
    // Rings bunched at the foot so the root flare is round, not stepped.
    const fs=[0,.025,.06,.12,.22,.36,.5,.64,.78,.9,1];
    const trunk=fs.map(f=>new V3(top.x*Math.pow(f,1.25)+Math.sin(f*3+v)*.25*f,top.y*f,top.z*f*f));
    const rb=.3+r()*.1,radii=fs.map(f=>rb*(1-.5*f));
    const flare={k:1.1,h:1.1,lobes:5,phase:r()*6};
    const sway=p=>Math.max(0,(p.y-crownBase*.8)/H)*.18;
    tube(near,trunk,radii,10,UV.bark,BARK,()=>0,2.2,false,flare);
    const ms=[0,2,5,10];
    tube(mid,ms.map(i=>trunk[i]),ms.map(i=>radii[i]),5,UV.bark,BARK,()=>0,4,false,{...flare,k:.5});
    // The leader carries on into the crown, so the trunk has no cut end.
    {
      const lead=limb(r,trunk[10],new V3(lean*.6+(r()-.5)*.5,1,(r()-.5)*.5),1.9,2,.3);
      tube(near,lead,[radii[10],radii[10]*.6,.02],7,UV.bark,BARK,sway,2.2);
      tube(mid,[lead[0],lead[2]],[radii[10],.02],4,UV.bark,BARK,sway,4);
    }
    // Limbs fan out and up from several heights to irregular, layered pads:
    // a broad, uneven roof with lower side tiers, open between them.
    const pads=[],n=4+Math.floor(r()*3);
    for(let k=0;k<n;k++){
      const az=k/n*Math.PI*2+r()*.9+v,el=.3+r()*.55;
      const tier=k%3;
      const len=(2.6+r()*2.4)*(tier===0?1.15:1);
      const start=trunk[6+Math.min(4,tier+Math.floor(r()*2))].clone();
      const dir=new V3(Math.cos(az)*Math.cos(el),Math.sin(el),Math.sin(az)*Math.cos(el));
      const path=limb(r,start,dir,len,3,.35,new V3(0,.3,0));
      tube(near,path,[.15,.115,.08,.045],6,UV.bark,BARK,sway,2);
      tube(mid,[path[0],path[3]],[.15,.03],3,UV.bark,BARK,sway,4);
      const end=path[path.length-1];
      const pad={c:end.clone().add(new V3(0,.4+r()*.4,0)),rx:2.2+r()*1.5,ry:.75+r()*.4,rz:2.1+r()*1.4};
      // Layers of one roof, not balls at every height.
      pad.c.y+=(top.y+1.5-pad.c.y)*.25;
      pads.push(pad);
      // Thin twigs from the limb end into the pad, seen through the gaps.
      for(let t=0;t<2;t++){
        const tw=limb(r,end,new V3(r()-.5,.6,r()-.5),1.2+r()*.8,1,.2);
        tube(near,tw,[.045,.008],3,UV.bark,BARK,sway,2);
      }
    }
    pads.push({c:top.clone().add(new V3(r()-.5,1.4+r()*.6,r()-.5)),rx:2.6+r(),ry:1+r()*.3,rz:2.3+r()});
    if(r()<.7)pads.push({c:top.clone().add(new V3(r()*2.4-1.2,2.3+r()*.6,r()*2.4-1.2)),rx:1.8+r(),ry:.8,rz:1.7+r()});
    const crown=pads.reduce((a,p)=>a.add(p.c),new V3()).multiplyScalar(1/pads.length);
    crown.y-=.8;
    // Lit sun-facing tops, a dark core and dark undersides: the vertex
    // colour carries the occlusion, the bent normals carry the direction.
    const tone=(p,up,inner,under)=>{
      const depth=Math.min(1,p.distanceTo(crown)/(4.2));
      const h=Math.min(1,Math.max(0,(p.y-crownBase)/(H-crownBase)));
      const k=(.56+.42*depth*inner)*(.84+.26*h)*(under?.62:1)*(1+.2*Math.max(0,up));
      return [k*(.94+r()*.1),k,k*(.88+r()*.1)];
    };
    for(const pad of pads){
      const area=pad.rx*pad.rz,count=Math.round(9+area*1.9);
      const swayAt=y=>.08+.18*Math.min(1,Math.max(0,(y-crownBase)/(H-crownBase+1)));
      const lit=tone(pad.c,1,1,false),g=.95+r()*.14;
      canopy(near,r,pad.c,pad.rx*.74,pad.ry*.8,pad.rz*.74,8,UV.pineDense,shade(lit,g),swayAt(pad.c.y));
      canopy(mid,r,pad.c,pad.rx*.84,pad.ry*.88,pad.rz*.84,5,UV.pineDense,shade(lit,g),swayAt(pad.c.y)*.8);
      for(let j=0;j<count;j++){
        // Points on the shell of the pad, most on top, some beneath, a few inside.
        const under=r()<.16;
        const a=r()*Math.PI*2,e=under?Math.PI/2+.2+r()*.5:Math.acos(1-(.35+.75*r()));
        const inner=.88+r()*.16;
        const p=new V3(Math.cos(a)*Math.sin(e)*pad.rx*inner,Math.cos(e)*pad.ry*inner*(under?.7:1),
          Math.sin(a)*Math.sin(e)*pad.rz*inner).add(pad.c);
        clump(near,r,p,1.2+r()*.45,under?UV.pineDense:UV.pine,tone(p,Math.cos(e),1,under),
          crown,.9,swayAt(p.y),2,under?-1.2:1.1);
      }
      // Middle band: fewer, larger clumps on the same shell.
      for(let j=0;j<4;j++){
        const under=false,a=j/4*Math.PI*2+r()*.6,e=under?Math.PI/2+.5:Math.acos(1-(.5+.5*r()));
        const p=new V3(Math.cos(a)*Math.sin(e)*pad.rx*.82,Math.cos(e)*pad.ry*.8,Math.sin(a)*Math.sin(e)*pad.rz*.82).add(pad.c);
        clump(mid,r,p,2.1+r()*.4,under?UV.pineDense:UV.pine,tone(p,Math.cos(e),1,under),crown,.9,swayAt(p.y)*.8,2,under?-1.2:1.1);
      }
    }
    return {near,mid};
  }},
  // Mediterranean cypress. Round 3: five variants that differ in height,
  // girth, taper, a blunt or pointed top, a leader that bends off-centre
  // and a lumpy outline, so a row by a wall is not five copies.
  cypress:{cls:0,variants:5,imp:['impCypress'],build(r,v){
    const near=new Shape(0),mid=new Shape(0);
    const form=[
      {H:[10,13],R:[.62,.75],taper:1.35,bend:.15,lumps:.08},   // classic narrow column
      {H:[12,15],R:[.68,.82],taper:1.15,bend:.45,lumps:.1},    // tall, leader leaning
      {H:[9,12],R:[.95,1.2],taper:2.1,bend:.25,lumps:.16},     // old and broad, blunt top
      {H:[6,8],R:[.5,.62],taper:1.5,bend:.1,lumps:.06},        // young
      {H:[8,11],R:[.78,.95],taper:1.7,bend:.6,lumps:.13},      // medium, crooked tip
    ][v%5];
    const H=form.H[0]+r()*(form.H[1]-form.H[0]),R=form.R[0]+r()*(form.R[1]-form.R[0]);
    const ph=r()*6.28,ph2=r()*6.28,bendDir=r()*6.28;
    const profile=t=>(t<.28?.72+.28*t/.28:Math.max(.06,1-Math.pow((t-.28)/.72,form.taper)))
      *(1+form.lumps*Math.sin(t*9+ph)+form.lumps*.6*Math.sin(t*17+ph2));
    // The axis bends toward the top.
    const axis=t=>new V3(Math.cos(bendDir)*form.bend*t*t*t,0,Math.sin(bendDir)*form.bend*t*t*t);
    tube(near,[new V3(0,0,0),new V3(0,1.2,0),new V3(0,H*.8,0).add(axis(.8))],[.17*R/.8,.15*R/.8,.05],5,UV.bark,BARK,()=>0,2);
    tube(mid,[new V3(0,0,0),new V3(0,1.2,0)],[.17*R/.8,.15*R/.8],4,UV.bark,BARK,()=>0,2);
    const crown=new V3(0,H*.42,0);
    // Dark core columns, then a spiral of sprays on the surface.
    for(const a of [0,Math.PI/3,Math.PI*2/3]){
      const right=new V3(Math.cos(a)*R*.85,0,Math.sin(a)*R*.85),up=new V3(0,H*.45,0).add(axis(1).multiplyScalar(.5));
      card(near,new V3(0,H*.5+.3,0).add(axis(.5)),right,up,UV.cypress,[.42,.45,.42],crown,.3,0,.12);
      if(a<2)card(mid,new V3(0,H*.5+.3,0).add(axis(.5)),right.clone().multiplyScalar(1.15),up,UV.cypress,[.62,.65,.6],crown,.5,0,.1);
    }
    const N=Math.round(70+H*4);
    for(let k=0;k<N;k++){
      const t=Math.pow((k+.5)/N,.92),h=.9+t*(H-.9),rad=R*profile(t);
      const a=k*2.399+r()*.4;
      const p=new V3(Math.cos(a)*rad*.78,h,Math.sin(a)*rad*.78).add(axis(t));
      const size=(.55+.5*Math.min(1,profile(t)))*(1+r()*.3);
      const right=new V3(-Math.sin(a),0,Math.cos(a)).multiplyScalar(size*.55);
      const up=new V3(Math.cos(a)*.15,1,Math.sin(a)*.15).multiplyScalar(size*.75);
      const k2=.55+.45*Math.min(1,rad/R)*(.8+.2*t)+r()*.1;
      const centre=new V3(0,h,0).add(axis(t));
      card(near,p,right,up,UV.cypress,[k2*.95,k2,k2*.95],centre,.7,.02+.12*t,.03+.13*t);
      if(k%6===0)card(mid,p,right.clone().multiplyScalar(1.6),up.clone().multiplyScalar(1.3),
        UV.cypress,[k2,k2,k2],centre,.7,.1*t);
    }
    return {near,mid};
  }},
  olive:{cls:0,variants:4,imp:['impOlive'],build(r){
    const near=new Shape(0),mid=new Shape(0);
    const H=4.2+r()*2.2,split=1+r()*.7,W=2.4+r()*1.2;
    const base=[new V3(0,0,0),new V3(.05,.16,.02),new V3(.15,.5,.05),new V3(-.1,split,.12)];
    const rb=.28+r()*.12,oflare={k:.7,h:.6,lobes:3,phase:r()*6};
    // Olive bark is grey and twisted: the same atlas cell, paler and cooler.
    tube(near,base,[rb*1.3,rb*1.15,rb,rb*.85],9,UV.bark,[.9,.88,.84],()=>0,1.5,false,oflare);
    tube(mid,[base[0],base[2],base[3]],[rb*1.3,rb,rb*.85],5,UV.bark,[.9,.88,.84],()=>0,1.5,false,{...oflare,k:.4});
    tube(near,[base[3],base[3].clone().add(new V3(-.12,H*.16,.1)),base[3].clone().add(new V3(.05,H*.36,.02))],[rb*.85,rb*.5,.02],7,UV.bark,[.9,.88,.84],()=>0,1.5);
    const lumps=[],n=3+Math.floor(r()*3);
    for(let k=0;k<n;k++){
      const az=k/n*Math.PI*2+r(),el=.5+r()*.5;
      const path=limb(r,base[2],new V3(Math.cos(az)*Math.cos(el),Math.sin(el),Math.sin(az)*Math.cos(el)),
        (H-split)*.55+r(),4,.9);
      tube(near,path,path.map((p,i)=>rb*.72*(1-i/4)+.02),6,UV.bark,[.9,.88,.84],p=>.02,1.5);
      const end=path[path.length-1];
      lumps.push({c:end.clone().add(new V3(0,.5,0)),r:1+r()*.7});
      // The middle band keeps the limb that carries each lump.
      const lm=end.clone();lm.x*=W/2.6;lm.z*=W/2.6;
      const l0=path[0].clone();
      tube(mid,[l0,lm],[rb*.6,.02],3,UV.bark,[.9,.88,.84],()=>0,3);
    }
    lumps.push({c:new V3(0,H-1.1,0),r:1.3+r()*.5});
    tube(mid,[base[3],new V3(0,H-1.4,0)],[rb*.7,.07],3,UV.bark,[.9,.88,.84],()=>0,3);
    const crown=new V3(0,(split+H)/2+.2,0);
    for(const l of lumps){
      const count=Math.round(10+l.r*9);
      for(let j=0;j<count;j++){
        const d=new V3(r()-.5,r()-.35,r()-.5).normalize();
        const p=l.c.clone().addScaledVector(d,l.r*(.65+r()*.4));
        p.x*=W/2.6;p.z*=W/2.6;
        const depth=Math.min(1,p.distanceTo(crown)/(W*.9));
        const k=.45+.55*depth+.1*d.y;
        clump(near,r,p,1.05+r()*.45,UV.olive,[k,k,k*.98],crown,.88,.06+.08*Math.max(0,d.y)+.04);
      }
      const c=l.c.clone();c.x*=W/2.6;c.z*=W/2.6;
      for(const a of [0,Math.PI/2])
        card(mid,c,new V3(Math.cos(a)*l.r*1.4,0,Math.sin(a)*l.r*1.4),new V3(0,l.r*1.1,0),UV.olive,[.82,.82,.8],crown,.8,.06,.1);
      card(mid,c.clone().add(new V3(0,l.r*.4,0)),new V3(l.r*1.3,0,0),new V3(0,0,l.r*1.3),UV.olive,[.9,.9,.88],crown,.7,.1);
    }
    return {near,mid};
  }},
  // Placement (floraPlan) reads each variant's crown radius, so the palms
  // keep the radius of the earlier builders exactly: the crown is built to
  // fit inside it, and a zero-area marker vertex pins the bounding box.
  // Changing these numbers moves every plant planted after the first palm.
  // Date palms: stout Canary-island type (variants 0 and 2) and a slender
  // true date palm (variant 1). 28 to 37 arching fronds with V-folded
  // leaflet wings, a few dead fronds hanging below, fruit stalks on the
  // Canary type, and a diamond-patterned trunk that swells at the base and
  // under the crown.
  date:{cls:0,variants:3,imp:['impDate'],build(r,v){
    const near=new Shape(0),mid=new Shape(0);
    const canary=v!==1;
    const H=canary?6+r()*3.5:8+r()*3,rt=canary?.36+r()*.08:.24+r()*.05,curve=(r()-.5)*(canary?.35:.9);
    const trunk=[],radii=[];
    for(let i=0;i<=8;i++){
      const f=i/8;
      trunk.push(new V3(curve*Math.sin(f*2.2),H*f,0));
      radii.push(rt*(1+.6*Math.exp(-f*16)+(canary?.06*Math.sin(f*Math.PI):0)+Math.max(0,f-.82)*1.2));
    }
    tube(near,trunk,radii,9,UV.palmBark,[.95,.9,.85],()=>0,canary?1.1:1.4);
    tube(mid,[0,2,5,8].map(i=>trunk[i]),[0,2,5,8].map(i=>radii[i]),6,UV.palmBark,[.95,.9,.85],()=>0,3);
    const top=trunk[8].clone(),crown=top.clone().add(new V3(0,.4,0));
    // Leaf-base knob under the crown, wider on the Canary type.
    const knob=[top.clone().add(new V3(0,-.9,0)),top.clone().add(new V3(0,-.1,0)),top.clone().add(new V3(0,.55,0))];
    tube(near,knob,[rt*1.2,rt*(canary?1.75:1.45),rt*.8],8,UV.palmBark,[.9,.82,.7],()=>0,1.2);
    tube(mid,knob,[rt*1.2,rt*(canary?1.75:1.45),rt*.8],5,UV.palmBark,[.9,.82,.7],()=>0,1.2);
    // One frond: rachis from the crown out along heading a, rising at
    // elevation el and drooping under its own weight; two leaflet wings
    // folded up into a V. age 0 = young and upright, 1 = old and drooping.
    function frond(s,a,el,L,segs,widthK,col,sway,droopK=1){
      const dir=new V3(Math.cos(a),0,Math.sin(a)),side=new V3(-Math.sin(a),0,Math.cos(a));
      const droop=(.5+r()*.3)*droopK;
      const start=top.clone().addScaledVector(dir,rt*.9).add(new V3(0,.25,0));
      const pts=[];
      for(let i=0;i<=segs;i++){
        const t=i/segs;
        pts.push(start.clone().addScaledVector(dir,L*t*Math.cos(el)).add(new V3(0,L*t*Math.sin(el)-droop*L*t*t*(1-Math.sin(el)*.45),0)));
      }
      const fold=canary?.42:.55;
      for(const sgn of [-1,1]){
        const wing=side.clone().multiplyScalar(sgn*Math.cos(fold)).add(new V3(0,Math.sin(fold),0));
        const ids=[];
        for(let i=0;i<=segs;i++){
          // Round 3 (lead's survey 5): the wings keep a sixth of their width
          // at the tip; tapered to nothing they went sub-pixel and drew a
          // dotted streak where a frond hangs near the camera.
          const t=i/segs,w=widthK*Math.max(.17,Math.sin(Math.PI*Math.min(1,t*.92+.08)))*(t<.12?t/.12*.7+.3:1);
          const u=UV.frond.u0+(UV.frond.u1-UV.frond.u0)*t;
          const vm=(UV.frond.vb+UV.frond.vt)/2,ve=sgn<0?UV.frond.vt:UV.frond.vb;
          // tangent of the rachis bends the normal along with the frond
          const tan=pts[Math.min(segs,i+1)].clone().sub(pts[Math.max(0,i-1)]).normalize();
          const nUp=new V3().crossVectors(side,tan).multiplyScalar(-1);
          if(nUp.y<0)nUp.negate();
          nUp.addScaledVector(new V3(0,1,0),.6).normalize();
          const lit=.6+.4*t;
          const c=[col[0]*lit,col[1]*lit,col[2]*lit];
          ids.push([s.vert(pts[i],nUp,u,vm,c,sway*(.15+.85*t)),
            s.vert(pts[i].clone().addScaledVector(wing,w),nUp,u,ve,c,sway*(.18+.95*t))]);
        }
        for(let i=0;i<segs;i++){
          const [a0,b0]=ids[i],[a1,b1]=ids[i+1];
          s.tri(a0,b0,b1);s.tri(a0,b1,a1);
        }
      }
    }
    const N=28+Math.floor(r()*10);
    const Lbase=canary?4.0:3.4;
    for(let k=0;k<N;k++){
      const age=k/(N-1);
      const a=k*2.399+r()*.2,el=1.2-1.75*age+r()*.15;
      const L=(Lbase+r()*.8)*(.72+.28*Math.min(1,age*1.6));
      const green=[1+.12*age,1+.02*age,.95-.1*age];
      const sag=.8+.9*age*age;
      frond(near,a,el,L,6,canary?.7:.58,green,.38,sag);
      if(k%2===0)frond(mid,a,el,L,3,(canary?.7:.58)*1.3,green,.38,sag);
    }
    // Dead fronds hanging down against the trunk.
    const dead=canary?4+Math.floor(r()*4):7+Math.floor(r()*4);
    for(let k=0;k<dead;k++){
      const a=k*2.399+1.3+r()*.4,el=-1.05-r()*.35,L=(Lbase-.8)*(.7+.3*r());
      frond(near,a,el,L,3,.42,[1.45,1.0,.6],.03,.3);
      if(k%3===0)frond(mid,a,el,L,2,.55,[1.45,1.0,.6],.03,.3);
    }
    // Fruit stalks: orange stalks arching out and down with bunches of dates.
    if(canary&&r()<.85){
      const n=3+Math.floor(r()*3);
      for(let k=0;k<n;k++){
        const a=k*2.1+r(),dir=new V3(Math.cos(a),0,Math.sin(a));
        const p0=top.clone().addScaledVector(dir,rt*1.1).add(new V3(0,-.2,0));
        const stalk=[p0,p0.clone().addScaledVector(dir,.45).add(new V3(0,.05,0)),p0.clone().addScaledVector(dir,.85).add(new V3(0,-.35,0)),p0.clone().addScaledVector(dir,1.05).add(new V3(0,-.9,0))];
        tube(near,stalk,[.035,.03,.025,.02],3,UV.palmBark,[1.9,1.15,.35],p=>.05,2);
        clump(near,r,stalk[3].clone().add(new V3(0,-.15,0)),.75,UV.flower,[1.15,.55,.12],crown,.5,.06,2);
      }
    }
    pinRadius(near,mid,PALM_RADIUS.date[v],H*.5);
    return {near,mid};
  }},
  // Fan palm (Washingtonia type): tall slim trunk swelling at the base, a
  // crown of 26 to 33 folded fan leaves on petioles, the youngest upright
  // and the oldest drooping, a skirt of dead leaves, and long flower stalks
  // arching out of the crown on some.
  fan:{cls:0,variants:2,imp:['impFan'],build(r,v){
    const near=new Shape(0),mid=new Shape(0);
    const H=11+r()*5,rt=.24+r()*.05;
    const trunk=[0,.04,.12,.3,.55,.8,1].map(f=>new V3((r()-.5)*.15*f,H*f,(r()-.5)*.15*f));
    const radii=trunk.map(p=>{const f=p.y/H;return rt*(1+.7*Math.exp(-f*28)+.08*(1-f));});
    tube(near,trunk,radii,8,UV.palmBark,[.85,.8,.72],()=>0,1.6);
    tube(mid,[trunk[0],trunk[2],trunk[6]],[radii[0],radii[2],radii[6]],5,UV.palmBark,[.85,.8,.72],()=>0,4);
    const top=trunk[6].clone(),crown=top.clone().add(new V3(0,.9,0));
    // Skirt of dead leaves: two loose tiers of hanging bundles of uneven
    // length, flaring out toward the bottom, with gaps between them.
    // Round 4: fewer and narrower cards than the old 22 overlapping ones,
    // which closed into a solid brown cone (survey 7, station 550).
    const longSkirt=v===0;
    for(const [tier,count,drop,len] of [[0,9,.05,1.5],[1,8,.85,longSkirt?1.8:1.0]]){
      for(let k=0;k<count;k++){
        const a=(k+tier*.5)/count*Math.PI*2+(r()-.5)*.5,out=new V3(Math.cos(a),0,Math.sin(a));
        const l=len*(.7+.55*r());
        const c=top.clone().addScaledVector(out,rt*1.5+.2+tier*.1+l*.12).add(new V3(0,-drop-l*.5,0));
        const right=new V3(-Math.sin(a),0,Math.cos(a)).multiplyScalar(.36+.14*r());
        const up=new V3(0,l*.5,0).addScaledVector(out,-.24*l);
        const k2=.8+.18*r();
        card(near,c,right,up,UV.skirt,[.92*k2,.84*k2,.74*k2],crown,.6,.02);
        if(k%3===tier)card(mid,c,right.clone().multiplyScalar(1.4),up,UV.skirt,[.86,.8,.7],crown,.6,.02);
      }
    }
    // Fan leaves on petioles.
    const N=26+Math.floor(r()*8);
    for(let k=0;k<N;k++){
      const age=k/(N-1);
      const a=k*2.399+r()*.25,el=1.2-1.75*age+r()*.15;
      const dir=new V3(Math.cos(a)*Math.cos(el),Math.sin(el),Math.sin(a)*Math.cos(el));
      const flat=new V3(-Math.sin(a),0,Math.cos(a));
      const pet=.9+.5*r();
      const base=top.clone().add(new V3(0,.35,0));
      const tip=base.clone().addScaledVector(dir,pet);
      // petiole: a thin strip seen from the side
      {
        const w=flat.clone().multiplyScalar(.04),n=new V3(0,1,0);
        const ids=[base.clone().sub(w),base.clone().add(w),tip.clone().add(w),tip.clone().sub(w)].map((p,j)=>
          near.vert(p,n,j<2?UV.palmBark.u0:UV.palmBark.u1,j%3?UV.palmBark.vb:UV.palmBark.vt,[.8,.72,.55],j<2?.02:.15));
        near.tri(ids[0],ids[1],ids[2]);near.tri(ids[0],ids[2],ids[3]);
      }
      // blade: two folded halves, each in an inner and an outer row so
      // the tips droop
      const lit=.62+.38*Math.max(0,dir.y)+.1*(1-age);
      const tint=[lit*(1+.1*age),lit,lit*(.95-.08*age)];
      const fan=(s,size,rows,sw)=>{
        const up=dir.clone();
        for(const fold of [-1,1]){
          const side=flat.clone().multiplyScalar(fold).add(new V3(0,.35,0)).normalize();
          const ids=[];
          for(let j=0;j<=rows;j++){
            const t=j/rows;
            // a point along the leaf's axis, sagging toward the tip
            const axis=tip.clone().addScaledVector(up,size*1.25*t).add(new V3(0,-size*.55*t*t*(.4+age),0));
            const across=side.clone().multiplyScalar(size*.78*Math.sin(Math.PI*.5*Math.min(1,.35+t)));
            const u=t;
            const n=new V3().crossVectors(across,up).normalize();
            if(n.y<0)n.negate();
            ids.push([
              s.vert(axis,n,UV.fan.u0+(UV.fan.u1-UV.fan.u0)*.5,UV.fan.vb+(UV.fan.vt-UV.fan.vb)*(.3+.7*u),tint,sw*(.2+.8*t)),
              s.vert(axis.clone().add(across),n,fold<0?UV.fan.u0:UV.fan.u1,UV.fan.vb+(UV.fan.vt-UV.fan.vb)*(.3+.7*u),tint,sw*(.25+t))]);
          }
          for(let j=0;j<rows;j++){
            const [a0,b0]=ids[j],[a1,b1]=ids[j+1];
            s.tri(a0,b0,b1);s.tri(a0,b1,a1);
          }
        }
      };
      fan(near,1.45+.2*r(),2,.3);
      if(k%2===0)fan(mid,1.8,1,.3);
    }
    // Flower stalks arching out of the crown.
    if(r()<.7){
      for(let k=0;k<3;k++){
        const a=k*2.3+r(),dir=new V3(Math.cos(a),0,Math.sin(a));
        const p0=top.clone().addScaledVector(dir,rt).add(new V3(0,.2,0));
        const path=[p0];
        for(let j=1;j<=4;j++){const t=j/4;path.push(p0.clone().addScaledVector(dir,2.6*t).add(new V3(0,.6*t-2.2*t*t,0)));}
        tube(near,path,[.03,.028,.024,.02,.015],3,UV.palmBark,[1.3,1.05,.7],p=>.08,3);
        card(near,path[4].clone().add(new V3(0,-.3,0)),dir.clone().multiplyScalar(.25),new V3(0,.4,0),UV.bract,[1.05,.9,.65],crown,.4,.08);
      }
    }
    pinRadius(near,mid,PALM_RADIUS.fan[v],H*.5);
    return {near,mid};
  }},
  // River red gum. Round 3: a forked trunk, two or three limbs, arching
  // branchlets that droop at their ends, and the foliage as many smaller
  // hanging sprays under them, so the crown is an open but full canopy with
  // curtains of leaves, not pom-poms on sticks. The middle band keeps the
  // limbs and branchlets that carry its sprays (survey 4, station 5050).
  eucalyptus:{cls:0,variants:3,imp:['impEucalyptus'],build(r,v){
    const near=new Shape(0),mid=new Shape(0);
    const H=13+r()*5,fork=H*(.34+r()*.12),lean=(r()-.3)*.3;
    const trunk=limb(r,new V3(),new V3(lean,1,0),fork,4,.08);
    const pale=[1.9,1.8,1.6];
    tube(near,trunk,trunk.map((p,i)=>.34-.035*i),8,UV.bark,pale,()=>0,2.5,false,{k:.6,h:.8,lobes:4,phase:1});
    tube(mid,[trunk[0],trunk[2],trunk[4]],[.34,.27,.2],5,UV.bark,pale,()=>0,5);
    const sprays=[],sway=p=>Math.max(0,(p.y-fork)/H)*.12;
    const limbs=3+(v===1?1:0);
    for(let k=0;k<limbs;k++){
      const az=k/limbs*Math.PI*2+r()*.8,spread=.45+r()*.4;
      const path=limb(r,trunk[4],new V3(Math.cos(az)*spread,1,Math.sin(az)*spread),(H-fork)*(.7+.2*r()),4,.45);
      tube(near,path,[.19,.15,.11,.07,.025],6,UV.bark,pale,sway,2.5);
      tube(mid,[path[0],path[2],path[4]],[.18,.11,.03],3,UV.bark,pale,sway,5);
      for(const j of [1,2,3,4])for(let b=0;b<(j===4?3:2);b++){
        const a2=az+(r()-.5)*2.8;
        const br=limb(r,path[j],new V3(Math.cos(a2),.6-.4*r(),Math.sin(a2)),1.8+r()*1.8,3,.35,new V3(0,-.9,0));
        tube(near,br,[.07,.05,.03,.02],3,UV.bark,pale,sway,2);
        if(b===0)tube(mid,[br[0],br[3]],[.06,.03],3,UV.bark,pale,sway,4);
        for(let q=1;q<=3;q++)sprays.push({p:br[q].clone(),mid:b===0});
      }
    }
    const crown=new V3(trunk[4].x,(fork+H)/2+.5,trunk[4].z);
    for(const s of sprays){
      const h=Math.min(1,Math.max(0,(s.p.y-fork)/(H-fork)));
      const out=Math.min(1,s.p.distanceTo(crown)/4.5);
      const tone=(.58+.42*out)*(.85+.25*h);
      for(let j=0;j<3;j++){
        const size=1.45+r()*.6;
        const c=s.p.clone().add(new V3((r()-.5)*1.3,(r()-.42)*1.5,(r()-.5)*1.3));
        clump(near,r,c,size,UV.eucalyptus,[tone,tone,tone*.97],crown,.82,.1+.08*h,j===2?1:2,.15);
      }
      if(s.mid)clump(mid,r,s.p.clone().add(new V3(0,(r()-.45)*1.2,0)),2.2,UV.eucalyptus,[tone,tone,tone],crown,.8,.1+.06*h,2,.15);
    }
    return {near,mid};
  }},
  tamarisk:{cls:0,variants:3,imp:['impTamarisk'],build(r){
    const near=new Shape(0),mid=new Shape(0);
    const H=3.6+r()*2.4;
    const crown=new V3(0,H*.62,0);
    const stems=3+Math.floor(r()*2);
    for(let k=0;k<stems;k++){
      const az=k/stems*Math.PI*2+r();
      const path=limb(r,new V3(),new V3(Math.cos(az)*.45,1,Math.sin(az)*.45),H*.62,4,.5);
      tube(near,path,path.map((p,i)=>.16-.025*i),5,UV.bark,[.7,.62,.58],()=>0,1.5);
      tube(mid,[path[0],path[4]],[.15,.06],k<2?4:3,UV.bark,[.7,.62,.58],()=>0,3);
      const end=path[4];
      for(let j=0;j<12;j++){
        const p=end.clone().add(new V3((r()-.5)*2.6,(r()-.2)*1.4,(r()-.5)*2.6));
        const k2=.42+.58*Math.min(1,p.distanceTo(crown)/2.2);
        clump(near,r,p,1.5+r()*.4,UV.tamarisk,[k2,k2,k2],crown,.85,.1,2,.25);
      }
      card(mid,end.clone().add(new V3(0,.2,0)),new V3(Math.cos(az)*1.7,0,Math.sin(az)*1.7),new V3(0,1.3,0),UV.tamarisk,[.8,.8,.8],crown,.75,.1,.15);
    }
    card(mid,crown.clone().add(new V3(0,.45,0)),new V3(2,0,0),new V3(0,0,2),UV.tamarisk,[.9,.9,.9],crown,.6,.12);
    return {near,mid};
  }},
  // Shrubs ----------------------------------------------------------------
  oleander:{cls:1,variants:3,build(r,v){
    const near=new Shape(1),mid=new Shape(1);
    const H=2+r()*1.4,W=1+r()*.6,crown=new V3(0,H*.55,0);
    const bloom=[[1.12,.52,.72],[1.05,1.03,1],[1.02,.3,.42]][v%3];
    for(let k=0;k<5;k++){
      const a=k*1.3+r(),top=new V3(Math.cos(a)*W*.45,H*.55,Math.sin(a)*W*.45);
      tube(near,[new V3(Math.cos(a)*.08,0,Math.sin(a)*.08),top],[.035,.025],3,UV.bark,[.6,.62,.5],()=>0,1);
      // Round 3: the middle band keeps two stems, so the bush stands on them.
      if(k<2)tube(mid,[new V3(Math.cos(a)*.08,0,Math.sin(a)*.08),top],[.045,.03],3,UV.bark,[.6,.62,.5],()=>0,1);
    }
    const N=24;
    for(let j=0;j<N;j++){
      const d=new V3(r()-.5,r()*.9-.25,r()-.5).normalize();
      const p=crown.clone().add(new V3(d.x*W,d.y*H*.48,d.z*W));
      const k=.64+.36*Math.max(0,d.y*.6+.5);
      clump(near,r,p,.9+r()*.4,UV.broad,[k,k,k],crown,.8,.05+.06*Math.max(0,d.y));
      if(d.y>-.1&&j%2===0){
        const q=crown.clone().add(new V3(d.x*W*1.05,d.y*H*.5,d.z*W*1.05));
        clump(near,r,q,.6,UV.flower,bloom,crown,.7,.08,1);
      }
      if(j%5===0)clump(mid,r,p,1.3,UV.broad,[k,k,k],crown,.8,.05);
      if(j%8===1)clump(mid,r,p.clone().multiplyScalar(1.02),.9,UV.flower,bloom,crown,.7,.06,1);
    }
    return {near,mid};
  }},
  bougainvillea:{cls:1,variants:2,build(r,v){
    const near=new Shape(1),mid=new Shape(1);
    const H=1.8+r()*.9,W=1.3+r()*.6,crown=new V3(0,H*.45,0);
    const bract=[[.95,.22,.6],[.75,.2,.62]][v%2];
    for(let j=0;j<30;j++){
      const d=new V3(r()-.5,r()*.9-.2,r()-.5).normalize();
      const p=crown.clone().add(new V3(d.x*W,d.y*H*.5,d.z*W));
      const k=.64+.36*Math.max(0,d.y*.6+.5);
      if(j%2===0)clump(near,r,p,.9,UV.broad,[k,k,k],crown,.8,.05);
      clump(near,r,p.clone().multiplyScalar(1.03),.8,UV.bract,shade(bract,.8+.2*k),crown,.7,.06,j%2?2:1);
      if(j%5===0)clump(mid,r,p,1.3,UV.bract,shade(bract,.9),crown,.75,.05);
      if(j%7===0)clump(mid,r,p,1.2,UV.broad,[k,k,k],crown,.8,.05,1);
    }
    return {near,mid};
  }},
  // The rounded bush of the Attic maquis: a leafy body with sprigs breaking
  // its outline. Deep green mastic, yellow-olive, and grey-green wild olive.
  lentisk:{cls:1,variants:3,far:'cushion',build(r,v){
    const near=new Shape(1),mid=new Shape(1);
    const W=.95+r()*.6,H=.95+r()*.7,crown=new V3(0,H*.1,0);
    const hue=[[.84,.96,.7],[1.14,1.08,.62],[.98,1.02,.92]][v%3];
    dome(near,r,W*.88,H*.86,8,3,UV.broad,shade(hue,.98),crown);
    dome(mid,r,W*.95,H*.92,6,2,UV.broad,shade(hue,.98),crown);
    const N=9;
    for(let j=0;j<N;j++){
      const top=j>=6,a=j*2.399+r()*.5,e=top?.95+r()*.45:.18+r()*.45;
      const p=new V3(Math.cos(a)*Math.cos(e)*W*.86,H*.86*Math.sin(e),Math.sin(a)*Math.cos(e)*W*.86);
      const k=.72+.3*Math.sin(e)+r()*.08,size=(top?.8:.9)+r()*.3;
      clump(near,r,p,size,UV.broad,shade(hue,k),crown,.88,.03,top||j%2?1:2,top?.5:0);
      if(j%3===0)clump(mid,r,p,1.15,UV.broad,shade(hue,k),crown,.88,.03,1);
    }
    return {near,mid};
  }},
  cushion:{cls:1,variants:4,build(r,v){
    const near=new Shape(1),mid=new Shape(1);
    const R=.32+r()*.38,crown=new V3(0,R*.1,0);
    const tint=[[1,1,.95],[.92,1,.88],[1.02,1.0,.8],[1.04,1.0,.9]][v%4];
    dome(near,r,R*.86,R*.8,6,2,UV.cushion,shade(tint,.95),crown,.12);
    const N=5;
    for(let j=0;j<N;j++){
      const a=j/N*Math.PI*2+r()*.5,e=j<2?1.2:.35+r()*.5;
      const p=new V3(Math.cos(a)*R*.55*Math.cos(e),R*.6*Math.sin(e),Math.sin(a)*R*.55*Math.cos(e));
      const right=new V3(-Math.sin(a),0,Math.cos(a)).multiplyScalar(R*.55);
      const up=new V3(Math.cos(a)*.4,1,Math.sin(a)*.4).normalize().multiplyScalar(R*.5);
      card(near,p,right,up,UV.cushion,shade(tint,.75+.3*Math.sin(e)),crown,.85,.01,.03);
    }
    dome(mid,r,R*.95,R*.9,5,1,UV.cushion,shade(tint,.92),crown,.12);
    return {near,mid};
  }},
  // A mat of phrygana: a handful of low cushions grown into each other over
  // three or four metres, grey-green, olive and straw, as they cover the open
  // hillsides. One plant fills the ground that a dozen single shrubs only dot.
  // Planted flat on the slope (fits, opts.mat).
  thicket:{cls:1,variants:4,far:'cushion',build(r,v){
    const near=new Shape(1),mid=new Shape(1),n=4,spin=r()*6.28;
    for(let k=0;k<n;k++){
      const leafy=(k+v)%3===0,d=k?1+r()*.65:.15,a=spin+k*2.094+r()*.6;
      const R=(k?.68:.85)+r()*.4,H=R*(leafy?.85:.62)+r()*.12;
      const hue=leafy?[[.92,1,.74],[1.2,1.12,.68]][(k+v)%2]:[[1,1,.9],[.84,.92,.74],[1.1,.97,.74],[.94,.97,.9]][(k*3+v)%4];
      const cell=leafy?UV.broad:UV.cushion,at=new V3(Math.cos(a)*d*1.15,0,Math.sin(a)*d*.95);
      const put=(s,sides,rows,k1)=>{
        const from=s.p.length;dome(s,r,R*k1,H*k1,sides,rows,cell,hue,new V3(0,-R*.3,0),.22);
        for(let i=from;i<s.p.length;i+=3){s.p[i]+=at.x;s.p[i+2]+=at.z;}
      };
      put(near,7,2,.92);
      if(k<2){const from=mid.p.length;mound(mid,r,R*1.25,H*1.08,5,cell,hue);for(let i=from;i<mid.p.length;i+=3){mid.p[i]+=at.x;mid.p[i+2]+=at.z;}}
      // A sprig or two breaks each outline.
      const q=at.clone().add(new V3((r()-.5)*R*.4,H*.72,(r()-.5)*R*.4));
      if(k<2)clump(mid,r,q,R*2.1,cell,shade(hue,.95),at.clone().add(new V3(0,-.3,0)),.8,.03,1);
      clump(near,r,q,R*1.75,leafy?UV.broad:k%2?UV.cushion:UV.spiky,shade(hue,.95),at.clone().add(new V3(0,-.3,0)),.8,.03,2);
    }
    return {near,mid};
  }},
  // Dry spiny garrigue (kermes oak, heather, sage) in the slice's style.
  garrigue:{cls:1,variants:4,build(r,v){
    const near=new Shape(1),mid=new Shape(1);
    const R=.45+r()*.55,H=R*(.8+r()*.5),crown=new V3(0,-.2,0);
    const tint=[[1,1,1],[1.05,.95,.85],[.85,.95,.8],[1.1,1.05,.9]][v%4];
    const N=Math.round(9+R*10);
    for(let j=0;j<N;j++){
      const a=j*2.39996+r()*.5,out=new V3(Math.cos(a),0,Math.sin(a));
      const lean=.25+r()*.7;
      const up=out.clone().multiplyScalar(Math.sin(lean)).add(new V3(0,Math.cos(lean),0)).multiplyScalar(H*(.4+r()*.25));
      const right=new V3(-Math.sin(a),0,Math.cos(a)).multiplyScalar(R*(.35+r()*.25));
      const base=out.clone().multiplyScalar(R*r()*.35);
      const k=.7+.3*r();
      card(near,base.clone().add(up),right,up,UV.spiky,shade(tint,k),crown,.65,0,.04);
      if(j%4===0)card(mid,base.clone().add(up),right.clone().multiplyScalar(1.5),up,UV.spiky,shade(tint,k),crown,.65,0,.03);
    }
    return {near,mid};
  }},
  // Giant reed (Arundo) of the valley floor's channel (round 4): a bed of
  // tall, narrow blade cards from the dense-grass cell, green-grey with
  // pale tops, leaning out a little. Middle band: two wide cards.
  reed:{cls:1,variants:3,build(r,v){
    const near=new Shape(1),mid=new Shape(1);
    const H=1.5+r()*.8,W=.7+r()*.35,crown=new V3(0,-.4,0);
    const tint=[[.74,.92,.6],[.8,.95,.66],[.86,.94,.7]][v%3];
    const n=6;
    for(let k=0;k<n;k++){
      const a=k*Math.PI/n+r()*.35,lean=(r()-.5)*.3;
      const right=new V3(Math.cos(a),0,Math.sin(a)).multiplyScalar(W*(.38+.12*r()));
      const up=new V3(Math.sin(a)*lean,1,-Math.cos(a)*lean).normalize().multiplyScalar(H*(.4+.1*r()));
      const off=new V3((r()-.5)*.3,0,(r()-.5)*.3);
      card(near,off.clone().add(up),right,up,UV.grassDense,shade(tint,.85+.2*r()),crown,.55,0,.09);
    }
    for(const a of [0,Math.PI/2])
      card(mid,new V3(0,H*.45,0),new V3(Math.cos(a)*W*.55,0,Math.sin(a)*W*.55),new V3(0,H*.45,0),UV.grassDense,tint,crown,.55,0,.07);
    return {near,mid};
  }},
  grass:{cls:2,variants:3,build(r,v){
    const near=new Shape(2),mid=new Shape(2);
    // Three low tufts apart from each other, each two crossed fans of blades
    // that stand up from one foot; straw, bleached straw and grey-green.
    const tint=[[1,1,.94],[1.04,1.02,.96],[.94,.98,.84]][v%3];
    for(let k=0;k<3;k++){
      const a=k*2.4+r()*.8,d=k?.3+r()*.5:0,W=.1+r()*.07,h=.2+r()*.22,at=new V3(Math.cos(a)*d,0,Math.sin(a)*d),yaw=r()*3.14;
      const hue=shade(k===2?[.9*tint[0],.96*tint[1],.84*tint[2]]:tint,.9+.3*r());
      for(let q=0;q<2;q++){
        const right=new V3(Math.cos(yaw+q*1.57),0,Math.sin(yaw+q*1.57)).multiplyScalar(W);
        const up=new V3(right.z*.3,h/2,-right.x*.3);
        card(near,at.clone().add(up).add(new V3(0,-.03,0)),right,up,UV.grass,hue,at.clone().add(new V3(0,-1.2,0)),1,0,.07);
      }
    }
    return {near,mid};
  }},
};

// ---------------------------------------------------------------- impostors
// Billboard quads for the far band. The normal attribute carries the quad's
// local (x, y) in -1..1 so the shader can shade a camera-facing card as a
// rounded volume.
function billboard(box,R,cls=0,col=[1,1,1]){
  const s=new Shape(cls);
  const w=Math.max(Math.abs(box.min.x),Math.abs(box.max.x),Math.abs(box.min.z),Math.abs(box.max.z));
  const y0=Math.min(0,box.min.y),y1=box.max.y;
  const k=[[-1,0,R.u0,R.vb],[1,0,R.u1,R.vb],[1,1,R.u1,R.vt],[-1,1,R.u0,R.vt]].map(([a,b,u,v])=>
    s.vert(new V3(a*w,y0+b*(y1-y0),0),new V3(a,b*2-1,0),u,v,col,0));
  s.tri(k[0],k[1],k[2]);s.tri(k[0],k[2],k[3]);
  return s;
}
// Paint a side view of a near shape into an impostor cell by drawing every
// triangle with an affine texture map from the leaf atlas.
function paintImpostor(atlas,source,shape,cell){
  const {g,px}=atlas,[X,Y,W,H]=px(cell);
  let w=0,y0=0,y1=0;
  for(let i=0;i<shape.p.length;i+=3){
    w=Math.max(w,Math.abs(shape.p[i]),Math.abs(shape.p[i+2]));
    y0=Math.min(y0,shape.p[i+1]);y1=Math.max(y1,shape.p[i+1]);
  }
  const sx=x=>X+1+(x/w*.5+.5)*(W-2),sy=y=>Y+H-1-(y-y0)/(y1-y0)*(H-2);
  const tris=[];
  for(let i=0;i<shape.idx.length;i+=3){
    const ids=[shape.idx[i],shape.idx[i+1],shape.idx[i+2]];
    tris.push({ids,z:ids.reduce((a,j)=>a+shape.p[j*3+2],0)});
  }
  tris.sort((a,b)=>a.z-b.z);
  for(const {ids} of tris){
    const d=ids.map(j=>[sx(shape.p[j*3]),sy(shape.p[j*3+1])]);
    const s=ids.map(j=>[shape.uv[j*2]*ATLAS,shape.uv[j*2+1]*ATLAS]);
    const area=(d[1][0]-d[0][0])*(d[2][1]-d[0][1])-(d[2][0]-d[0][0])*(d[1][1]-d[0][1]);
    const sarea=(s[1][0]-s[0][0])*(s[2][1]-s[0][1])-(s[2][0]-s[0][0])*(s[1][1]-s[0][1]);
    if(Math.abs(area)<.02||Math.abs(sarea)<1e-6)continue;
    // Skip cards seen edge-on: they smear into streaks.
    {
      const P=ids.map(j=>new V3(shape.p[j*3],shape.p[j*3+1],shape.p[j*3+2]));
      const full=new V3().crossVectors(P[1].clone().sub(P[0]),P[2].clone().sub(P[0])).length();
      const scale=((W-2)/(2*w))*((H-2)/(y1-y0));
      if(Math.abs(area)<.25*full*scale)continue;
    }
    // Affine map from source pixels to destination pixels.
    const [[x0,y0s],[x1,y1s],[x2,y2s]]=s,[[u0,v0],[u1,v1],[u2,v2]]=d;
    const det=(x1-x0)*(y2s-y0s)-(x2-x0)*(y1s-y0s);
    const a=((u1-u0)*(y2s-y0s)-(u2-u0)*(y1s-y0s))/det;
    const c=((u2-u0)*(x1-x0)-(u1-u0)*(x2-x0))/det;
    const b=((v1-v0)*(y2s-y0s)-(v2-v0)*(y1s-y0s))/det;
    const dd=((v2-v0)*(x1-x0)-(v1-v0)*(x2-x0))/det;
    const e=u0-a*x0-c*y0s,f=v0-b*x0-dd*y0s;
    const col=ids.reduce((acc,j)=>acc+shape.c[j*3+1],0)/3;
    const bucket=Math.max(0,Math.min(source.length-1,Math.round(col*(source.length-1)/1.3)));
    g.save();
    g.beginPath();g.moveTo(...d[0]);g.lineTo(...d[1]);g.lineTo(...d[2]);g.closePath();g.clip();
    g.setTransform(a,b,c,dd,e,f);
    const mx=Math.min(x0,x1,x2),my=Math.min(y0s,y1s,y2s),Mx=Math.max(x0,x1,x2),My=Math.max(y0s,y1s,y2s);
    g.drawImage(source[bucket],mx,my,Math.max(1,Mx-mx),Math.max(1,My-my),mx,my,Math.max(1,Mx-mx),Math.max(1,My-my));
    g.restore();
  }
}

// Each variant keeps the seed it had when the library was first laid out
// (one sequence through the species in this order), so adding variants to
// one species (round 3: cypress 3 to 5) leaves every other plant, the palms
// in particular, exactly as it was. New variants get seeds of their own.
const SEED_ORDER=[['pine',5],['cypress',3],['olive',4],['date',3],['fan',2],['eucalyptus',3],
  ['tamarisk',3],['oleander',3],['bougainvillea',2],['lentisk',3],['cushion',4],['garrigue',4],['grass',3]];
function variantSeed(name,v){
  let seed=4401;
  for(const [n,count] of SEED_ORDER)for(let k=0;k<count;k++){
    seed+=977;
    if(n===name&&k===v)return seed;
  }
  let h=7;for(const c of name)h=Math.imul(h,31)+c.charCodeAt(0)>>>0;
  return (h%90001)*13+v*977+500009;
}
// The middle band may not reach outside the near band's crown: its larger
// cards would otherwise stick out past the radius and height that
// placement, culling and the far impostor use (survey 5). Squeeze it
// toward the trunk axis and down, about the base.
function fitInside(shape,box){
  const R=Math.max(box.max.x,-box.min.x,box.max.z,-box.min.z),H=box.max.y,B=Math.min(box.min.y,0);
  let ext=0,top=0,low=0;
  for(let i=0;i<shape.p.length;i+=3){
    ext=Math.max(ext,Math.abs(shape.p[i]),Math.abs(shape.p[i+2]));
    top=Math.max(top,shape.p[i+1]);low=Math.min(low,shape.p[i+1]);
  }
  const kx=ext>R?R/ext:1,ky=top>H?H/top:1,kb=low<B?B/low:1;
  if(kx===1&&ky===1&&kb===1)return;
  for(let i=0;i<shape.p.length;i+=3){
    shape.p[i]*=kx;shape.p[i+2]*=kx;
    shape.p[i+1]*=shape.p[i+1]>0?ky:kb;
  }
}
// Zero-area triangles draw nothing at rest, but the wind moves their
// vertices by different amounts, and then each opens into a long hair-thin
// sliver of leaf texture. The date-palm fronds taper to nothing at the tip
// (67 to 87 such triangles per variant, up to 3.9 m long in the middle
// band): that was the dotted line swaying across the sky beside the palm
// at 5046 (survey 5). Drop them; the vertices stay (the palms' radius
// marker included).
function dropDegenerate(shape){
  const p=shape.p,keep=[];
  for(let t=0;t<shape.idx.length;t+=3){
    const a=shape.idx[t]*3,b=shape.idx[t+1]*3,c=shape.idx[t+2]*3;
    const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2],vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
    const area=Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx);
    if(area>2e-7)keep.push(shape.idx[t],shape.idx[t+1],shape.idx[t+2]);
  }
  shape.idx=keep;
}
// Build every species variant once. Cached because tests call this often.
let library=null;
export function floraLibrary(){
  if(library)return library;
  library={};
  for(const [name,sp] of Object.entries(SPECIES)){
    library[name]=[];
    let bush=null;   // one shared card for every variant of a bush: one draw
    for(let v=0;v<sp.variants;v++){
      const {near,mid}=sp.build(random(variantSeed(name,v)),v);
      const box=new T.Box3();
      for(let i=0;i<near.p.length;i+=3)box.expandByPoint(new V3(near.p[i],near.p[i+1],near.p[i+2]));
      fitInside(mid,box);
      dropDegenerate(near);dropDegenerate(mid);
      const far=sp.imp?billboard(box,UV[sp.imp[v%sp.imp.length]])
        :sp.far?bush??=billboard(box,UV[sp.far],1,[.56,.62,.46]):null;
      library[name].push({near,mid,far,box,cls:sp.cls,
        radius:Math.max(box.max.x,-box.min.x,box.max.z,-box.min.z),height:box.max.y});
    }
  }
  return library;
}

// Foliage held up by nothing. Vertices joined by a triangle belong together;
// parts closer than `reach` metres touch. Every part must chain down to the
// ground (a vertex below 0.6 m) through bark or other foliage. Round 3: the
// middle band of the eucalyptus had its crown clusters but not the limbs
// that carry them, so from 80 m the crown floated 4 m above the fork
// (survey 4, station 5050).
export function floraSupport(shape,reach=1.2){
  // Sample points: the vertices, then each triangle's centroid (cards that
  // cross through each other's middles touch there).
  const nv=shape.p.length/3,nt=shape.idx.length/3,n=nv+nt;
  const P=new Float32Array(n*3);P.set(shape.p);
  for(let t=0;t<nt;t++)for(let k=0;k<3;k++)
    P[(nv+t)*3+k]=(shape.p[shape.idx[t*3]*3+k]+shape.p[shape.idx[t*3+1]*3+k]+shape.p[shape.idx[t*3+2]*3+k])/3;
  shape={p:P,idx:shape.idx};
  const parent=new Int32Array(n).map((_,i)=>i);
  const find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;};
  const join=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[a]=b;};
  for(let t=0;t<nt;t++){const a=shape.idx[t*3];join(a,shape.idx[t*3+1]);join(a,shape.idx[t*3+2]);join(a,nv+t);}
  const cell=new Map(),key=(x,y,z)=>`${Math.floor(x/reach)},${Math.floor(y/reach)},${Math.floor(z/reach)}`;
  for(let i=0;i<n;i++){const k=key(shape.p[i*3],shape.p[i*3+1],shape.p[i*3+2]);if(!cell.has(k))cell.set(k,[]);cell.get(k).push(i);}
  const r2=reach*reach;
  for(const [k,list] of cell){
    const [a,b,c]=k.split(',').map(Number);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
      const other=cell.get(`${a+dx},${b+dy},${c+dz}`);if(!other)continue;
      for(const i of list){
        const ri=find(i);
        for(const j of other){
          if(find(j)===ri)continue;
          const ex=shape.p[i*3]-shape.p[j*3],ey=shape.p[i*3+1]-shape.p[j*3+1],ez=shape.p[i*3+2]-shape.p[j*3+2];
          if(ex*ex+ey*ey+ez*ez<r2)join(i,j);
        }
      }
    }
  }
  const grounded=new Set();
  for(let i=0;i<nv;i++)if(shape.p[i*3+1]<.6)grounded.add(find(i));
  let floating=0,lowest=null;
  for(let t=0;t<shape.idx.length;t+=3){
    const i=shape.idx[t];
    if(t>0&&shape.idx[t]===shape.idx[t+1])continue;   // marker triangles
    if(grounded.has(find(i)))continue;
    floating++;
    const y=Math.min(shape.p[i*3+1],shape.p[shape.idx[t+1]*3+1],shape.p[shape.idx[t+2]*3+1]);
    lowest=lowest===null?y:Math.min(lowest,y);
  }
  return {floating,cards:shape.idx.length/3,lowest};
}

export function floraAtlas(){return buildTexture();}
function buildTexture(){
  if(typeof document==='undefined')return null;
  const {base}=packBake('flora-atlas',()=>({base:paintBase()}),{once:true});
  const tex=new T.DataTexture(base,ATLAS,ATLAS,T.RGBAFormat);
  tex.colorSpace=T.SRGBColorSpace;
  tex.mipmaps=coverageMips(base);
  tex.generateMipmaps=false;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.anisotropy=4;tex.needsUpdate=true;
  return tex;
}

function paintBase(){
  const atlas=paintAtlas(),lib=floraLibrary();
  // Darkened copies of the leaf cells stand in for interior shading.
  const source=[.55,.68,.8,.92,1.05,1.18].map(k=>{
    const c=document.createElement('canvas');c.width=c.height=ATLAS;
    const x=c.getContext('2d',{willReadFrequently:true});x.filter=`brightness(${k})`;x.drawImage(atlas.canvas,0,0);
    return c;
  });
  for(const [name,sp] of Object.entries(SPECIES))
    (sp.imp??[]).forEach((cell,j)=>paintImpostor(atlas,source,lib[name][j].near,cell));
  // Fill every transparent texel with the colour of the leaves nearest to
  // it, so filtering and mip levels never pull in a dark background.
  // Round 4: this was a canvas blur, which leaves black wherever the blurred
  // alpha rounds to zero (more than about 30 px from a leaf) and coarsely
  // quantised colour where it is small; the coverage-preserving mips then
  // raised that dark fringe into view as a dark halo round distant crowns.
  const {g}=atlas;
  const base=new Uint8Array(g.getImageData(0,0,ATLAS,ATLAS).data.buffer.slice(0));
  bleed(base);
  return base;
}

// Pull-push fill of the colour of transparent texels (alpha untouched):
// average the coloured texels into ever coarser levels, weighted by alpha,
// then hand each empty texel the colour of the first level above it that
// has any.
function bleed(rgba){
  const levels=[];
  let size=ATLAS,c=new Float32Array(size*size*4);
  for(let i=0;i<size*size;i++){
    const a=rgba[i*4+3]/255,w=a>0?Math.max(a,.02):0;
    c[i*4]=rgba[i*4]*w;c[i*4+1]=rgba[i*4+1]*w;c[i*4+2]=rgba[i*4+2]*w;c[i*4+3]=w;
  }
  levels.push(c);
  while(size>1){
    const half=size/2,o=new Float32Array(half*half*4);
    for(let j=0;j<half;j++)for(let i=0;i<half;i++){
      const a=((2*j)*size+2*i)*4,b=a+4,d=a+size*4,e=d+4,t=(j*half+i)*4;
      for(let q=0;q<4;q++)o[t+q]=c[a+q]+c[b+q]+c[d+q]+c[e+q];
    }
    levels.push(o);c=o;size=half;
  }
  // Push: normalise from the top down, filling empty texels from above.
  for(let k=levels.length-1;k>=0;k--){
    const L=levels[k],n=ATLAS>>k,P=levels[k+1],pn=n>>1;
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const t=(j*n+i)*4;
      if(L[t+3]>1e-6){const w=L[t+3];L[t]/=w;L[t+1]/=w;L[t+2]/=w;L[t+3]=1;}
      else if(P){const p=((j>>1)*pn+(i>>1))*4;L[t]=P[p];L[t+1]=P[p+1];L[t+2]=P[p+2];L[t+3]=1;}
    }
  }
  const L=levels[0];
  for(let i=0;i<ATLAS*ATLAS;i++)if(rgba[i*4+3]===0){
    rgba[i*4]=Math.round(L[i*4]);rgba[i*4+1]=Math.round(L[i*4+1]);rgba[i*4+2]=Math.round(L[i*4+2]);
  }
}

// Mip chain that keeps each cell's cut-out coverage. A plain box filter
// averages sparse blades or needles toward alpha 0.3, so distant plants thin
// out; boosting alpha by mip level instead (round 1) turned sparse cells such
// as grass into solid cards. Here every level of every cell is rescaled so
// the share of texels at or above the 0.5 cut equals that of the full-size
// cell (Castano, "Computing alpha mipmaps", 2010).
function coverageMips(base){
  const levels=[{data:base,width:ATLAS,height:ATLAS}];
  const coverage={};
  for(const [k,[x,y,w,h]] of Object.entries(CELLS)){
    let n=0,c=0;
    for(let j=y*CELL;j<(y+h)*CELL;j++)for(let i=x*CELL;i<(x+w)*CELL;i++){n++;if(base[(j*ATLAS+i)*4+3]>=128)c++;}
    coverage[k]=c/n;
  }
  let prev=base,size=ATLAS;
  while(size>1){
    const half=size/2,out=new Uint8Array(half*half*4);
    for(let j=0;j<half;j++)for(let i=0;i<half;i++){
      const a=((2*j)*size+2*i)*4,b=a+4,c=a+size*4,d=c+4,o=(j*half+i)*4;
      // Colour weighted by alpha (round 4): an edge texel takes the colour
      // of the leaves in it, not of the background beside them.
      const wa=prev[a+3],wb=prev[b+3],wc=prev[c+3],wd=prev[d+3],w=wa+wb+wc+wd;
      for(let q=0;q<3;q++)out[o+q]=w>0?Math.round((prev[a+q]*wa+prev[b+q]*wb+prev[c+q]*wc+prev[d+q]*wd)/w)
        :(prev[a+q]+prev[b+q]+prev[c+q]+prev[d+q]+2)>>2;
      out[o+3]=(wa+wb+wc+wd+2)>>2;
    }
    const level=levels.length,cell=CELL>>level;
    if(cell>=1)for(const [k,[x,y,w,h]] of Object.entries(CELLS)){
      const x0=x*cell,x1=(x+w)*cell,y0=y*cell,y1=(y+h)*cell,alphas=[];
      for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++)alphas.push(out[(j*half+i)*4+3]);
      alphas.sort((p,q)=>q-p);
      const rank=Math.min(alphas.length-1,Math.floor(coverage[k]*alphas.length));
      if(coverage[k]<=0||coverage[k]>=1)continue;
      const scale=Math.min(4,Math.max(.5,127.5/Math.max(1,alphas[rank])));
      for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){
        const o=(j*half+i)*4+3;out[o]=Math.min(255,Math.round(out[o]*scale));
      }
    }
    levels.push({data:out,width:half,height:half});
    prev=out;size=half;
  }
  return levels;
}

// ---------------------------------------------------------------- shading
export const wind={time:{value:0},external:false};
// Whether the target being drawn is multisampled. The canvas has MSAA, so
// band fades and leaf edges go through alpha-to-coverage; the mirrors and
// the sky probe draw into single-sample targets, where alpha-to-coverage
// does nothing, so they get their own program with a static fine threshold
// (round 3; before, those passes drew every fading instance opaque).
// compileAsync can switch targets without calling onBeforeRender. Read
// the current target when Three chooses the key, just as when compiling,
// so a prior mirror never queues a single-sample canvas program.
let drawRenderer;
function multisampled(renderer){
  if(!renderer)return true;
  const rt=renderer.getRenderTarget();
  return rt?rt.samples>0:renderer.getContext().getContextAttributes?.()?.antialias!==false;
}
export function update(seconds){wind.external=true;wind.time.value=seconds;}

const IS_BARK='bool floraIsBark(vec2 uv){return uv.x>.25&&uv.x<.5&&uv.y>.625&&uv.y<.875;}';
const FLORA_VERTEX=`
uniform float floraTime;
uniform vec4 floraBand[3];
attribute float sway;
varying float vFade;
varying float vTree;
varying float vShrub;
varying float vCard;
${IS_BARK}
`;
function projectVertex(billboard){
  return `
  vec4 mvPosition=vec4(transformed,1.);
  vec3 floraOrigin=modelMatrix[3].xyz;
  float floraScale=length(modelMatrix[1].xyz);
  #ifdef USE_BATCHING
    mvPosition=batchingMatrix*mvPosition;
    floraOrigin=(modelMatrix*batchingMatrix[3]).xyz;
    floraScale*=length(batchingMatrix[1].xyz);
  #endif
  float floraClass=floor(sway*.5+.001);
  float floraWeight=sway-floraClass*2.;
  vCard=fract(floraWeight*${CARD_STEPS}.);
  vec4 band=floraClass<.5?floraBand[0]:floraClass<1.5?floraBand[1]:floraBand[2];
  vTree=floraClass<.5?1.:0.;
  vShrub=floraClass>.5&&floraClass<1.5?1.:0.;
  float floraDistance=length(floraOrigin-cameraPosition);
  // In over the first half of the entry window, out over the second half of
  // the exit window: neighbouring bands never both stand half transparent.
  vFade=smoothstep(band.x,mix(band.x,band.y,.5),floraDistance)*(1.-smoothstep(mix(band.z,band.w,.5),band.w,floraDistance));
  mvPosition=modelMatrix*mvPosition;
  ${billboard?`
  vec3 toCam=cameraPosition-floraOrigin;
  // Sine of the camera's elevation seen from the tree. Round 4: from the
  // air a vertical card is seen edge-on and its normal pointed sideways,
  // so hinterland trees read as near-black specks (survey 7, aerial 4500).
  // The card now leans back toward a raised camera (by up to about 60
  // degrees, about its foot, so the trunk stays put) and its normal turns
  // up toward the sky, as the top of a real crown does.
  float floraElev=clamp(toCam.y/max(length(toCam),1e-3),0.,1.);
  toCam.y=0.;
  toCam=dot(toCam,toCam)>1e-4?normalize(toCam):vec3(0.,0.,1.);
  vec3 side=vec3(toCam.z,0.,-toCam.x);
  float floraLean=asin(floraElev)*.68;
  vec3 floraUp=vec3(0.,cos(floraLean),0.)-toCam*sin(floraLean);
  mvPosition=vec4(floraOrigin+(side*position.x+floraUp*position.y)*floraScale,1.);
  vec3 floraN=normalize(side*normal.x*.85+vec3(0.,1.,0.)*(.2+.55*normal.y+1.2*floraElev)+toCam*.75);
  vNormal=normalize((viewMatrix*vec4(floraN,0.)).xyz);
  #ifdef USE_COLOR
  vColor.rgb*=1.+.28*floraElev;
  #endif
  `:`
  float floraPhase=dot(floraOrigin.xz,vec2(.071,.053));
  float gust=sin(floraTime*.83+floraPhase)*.55+sin(floraTime*1.71+floraPhase*1.7)*.25+.4;
  vec2 flutter=vec2(sin(floraTime*4.3+dot(transformed,vec3(2.1,1.7,2.9))),
                    cos(floraTime*5.1+dot(transformed,vec3(1.9,2.3,1.3))))*.22;
  mvPosition.xz+=floraWeight*floraScale*(vec2(.78,.62)*gust+flutter);
  `}
  mvPosition=viewMatrix*mvPosition;
  gl_Position=projectionMatrix*mvPosition;
  if(vFade<.004)gl_Position=vec4(0.,0.,-2.,1.);
  `;
}
// Bark is the only part of the atlas in this rectangle (cells bark and
// palmBark); everything else is a leaf, frond, flower or impostor.
const FLORA_FRAGMENT=`
varying float vFade;
varying float vTree;
varying float vShrub;
varying float vCard;
${IS_BARK}
// The date-palm frond cell (CELLS.frond).
bool floraIsFrond(vec2 uv){return uv.x<.5&&uv.y>.5&&uv.y<.625;}
// Interleaved gradient noise: a fallback threshold where there is no
// multisampling (mirrors and probes), static per pixel.
float floraIGN(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
`;
// quality.js scales these vectors in place, including on tier switches.
// Deferred bank batches share the materials but miss the chunk scaling pass.
const liveBands=new WeakMap();
export function floraMaterial(map,band,billboardMode){
  const m=new T.MeshStandardMaterial({name:'Flora '+(billboardMode?'far':'leaf'),map,vertexColors:true,
    roughness:.86,metalness:0,side:T.DoubleSide,alphaTest:.5,alphaToCoverage:true});
  m.envMapIntensity=.6;
  m.onBeforeCompile=(s,renderer)=>{
    s.uniforms.floraTime=wind.time;
    s.uniforms.floraBand={value:band.map(b=>new T.Vector4(...b))};
    liveBands.set(m,s.uniforms.floraBand.value);
    // Multisampled target: fade by coverage. Elsewhere use a fine static
    // threshold so a far band never vanishes outright.
    const msaa=multisampled(renderer);
    s.vertexShader=FLORA_VERTEX+s.vertexShader.replace('#include <project_vertex>',projectVertex(billboardMode))
      // Leaves take no hard shadow from the leaves just in front of them:
      // the lookup moves toward the sun by about a crown's radius. A shadow
      // map draws the edge of every card across the next one, which split
      // crowns into light and dark boards; the bent normals and the painted
      // depth shade the crown instead. Trees and walls farther up the ray
      // still shade it.
      .replace('#include <shadowmap_vertex>',`#include <shadowmap_vertex>
      #if defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS>0
      if(!floraIsBark(uv)){
        float floraClear=vTree>.5?3.2:vShrub>.5?.7:.25;
        #pragma unroll_loop_start
        for(int i=0;i<NUM_DIR_LIGHT_SHADOWS;i++){
          vDirectionalShadowCoord[i].z-=floraClear*length(vec3(directionalShadowMatrix[i][0].z,directionalShadowMatrix[i][1].z,directionalShadowMatrix[i][2].z));
        }
        #pragma unroll_loop_end
      }
      #endif`);
    // At a multisampled silhouette the pixel centre can be outside the
    // triangle. Extrapolating UVs there picks up neighbouring atlas cells
    // as detached dots around fan palms. Sample inside the covered area.
    if(msaa){
      for(const stage of ['vertex','fragment']){
        const chunk='uv_pars_'+stage;
        s[stage+'Shader']=s[stage+'Shader'].replace('#include <'+chunk+'>',
          T.ShaderChunk[chunk].replace('varying vec2 vMapUv;', 'centroid varying vec2 vMapUv;'));
      }
    }
    s.fragmentShader=FLORA_FRAGMENT+s.fragmentShader
      .replace('#include <alphatest_fragment>',`
        // The atlas keeps cut-out coverage in every mip level (see
        // buildTexture), so the edge is sharpened to one pixel by its own
        // screen-space gradient and handed to alpha-to-coverage.
        {
          float a=diffuseColor.a,keep=1.;
          #ifdef USE_MAP
          bool floraWood=floraIsBark(vMapUv);
          // Bands change over leaf by leaf: each card has its own moment in
          // the fade and wears away from its thin edges inward (the atlas
          // alpha is graded once a card is small). Lowering the alpha of the
          // whole crown drew a mesh of dots against the sky. A billboard is
          // one card, so clusters of its texels take turns instead.
          if(!floraWood){
            float turn=${billboardMode?`floraIGN(floor(vMapUv*${(ATLAS/5).toFixed(1)}))`:'vCard'};
            keep=smoothstep(turn*.7,turn*.7+.3,vFade);
          }
          #endif
          // The ramp is about half a pixel and capped, so soft needle
          // tips never become faint see-through haloes (they show the sky);
          // the contour is that of the 0.5 cut, anti-aliased.
          #ifdef USE_MAP
          // The closed bodies of bushes and pine layers (cards carry a place
          // of their own in the fade, bodies none) would end in a smooth
          // edge like a stone. Toward the outline and the foot only the lit
          // leaf tufts are left standing.
          if(!floraWood&&${billboardMode?'false':'(vCard<.012||vCard>.97)'}){
            float tufts=clamp((sqrt(dot(diffuseColor.rgb/max(vColor.rgb,vec3(.05)),vec3(.3,.59,.11)))-.15)*5.,0.,1.);
            float rim=1.-abs(dot(finiteUnit(vNormal),finiteUnit(vViewPosition)))/.65;
            if(rim>0.)a=min(a,.5+(tufts-rim*1.05)*1.2);
          }
          #endif
          a=clamp((a-mix(1.1,.5,keep))/clamp(fwidth(a)*.4,1e-3,.16)+.5,0.,1.);
          #ifdef USE_MAP
          {
            // Round 3: a card turned edge-on to the view samples the atlas
            // at a grazing angle and breaks into a dotted streak (survey 5:
            // a date frond arching over the camera at 5046 drew a dotted
            // line across the sky: its fronds arch over the camera seen from
            // below, 1 to 3 m away). Fade cards out as they turn edge-on,
            // using the true face normal from screen-space derivatives.
            vec3 floraFace=cross(dFdx(vViewPosition),dFdy(vViewPosition));
            float floraFacing=abs(dot(finiteUnit(floraFace),finiteUnit(vViewPosition)));
            // Under alpha-to-coverage a lowered alpha still draws scattered
            // samples (dots), so nearly edge-on cards are cut outright.
            if(!floraIsBark(vMapUv)){
              // Round 4: a frond wing is a long, narrow strip, and nearly
              // edge-on its leaflets close up into one bare stick across the
              // sky (survey 7 at 5050, also 4600). Frond wings fade out
              // earlier; the other wing of the V still shows the frond.
              bool floraFrond=floraIsFrond(vMapUv);
              float floraCut=floraFrond?.34:.16;
              a*=floraFacing<floraCut?0.:smoothstep(floraCut,floraCut+.12,floraFacing);
              // A leaf card right at the lens fills the view with one
              // magnified blur; a palm frond hanging beside the chase camera
              // became a long pale band across the frame (survey 7 at 5050,
              // and 4600). Cards closer than a couple of metres, fronds closer
              // than about 4 m, fade out; nothing grows that near the driver.
              float floraNear=length(vViewPosition);
              a*=floraFrond?smoothstep(2.6,4.2,floraNear):smoothstep(1.,2.,floraNear);
            }
          }
          #endif
          #ifdef USE_MAP
          if(floraWood)a*=vFade;
          #endif
          #ifdef ALPHA_TO_COVERAGE
          ${msaa?'':'if(a<floraIGN(gl_FragCoord.xy))discard;a=1.;'}
          #endif
          if(a<.004)discard;
          diffuseColor.a=a;
        }`)
      .replace('#include <normal_fragment_begin>',`
        #include <normal_fragment_begin>
        normal=finiteUnit(vNormal);nonPerturbedNormal=normal;
        bool floraBark=false;
        #ifdef USE_MAP
        floraBark=floraIsBark(vMapUv);
        {
          // Bump from the bark's own luminance: plates light, fissures dark.
          // Faded out once a texel is smaller than a pixel, to avoid sparkle.
          float h=dot(sampledDiffuseColor.rgb,vec3(.3,.59,.11));
          float texel=length(fwidth(vMapUv))*${ATLAS}.;
          vec2 dh=vec2(dFdx(h),dFdy(h))*1.1*(1.-smoothstep(.6,2.,texel));
          vec3 p=-vViewPosition,dpx=dFdx(p),dpy=dFdy(p);
          vec3 r1=cross(dpy,normal),r2=cross(normal,dpx);
          float det=dot(dpx,r1);
          vec3 bumped=abs(det)*normal-sign(det)*(dh.x*r1+dh.y*r2);
          #if NUM_DIR_LIGHTS>0
          // A leaf card stands for leaves at every angle, so light creeps
          // round a crown and does not stop where its hull turns away.
          if(!floraBark)normal=finiteUnit(normal+directionalLights[0].direction*.3);
          #endif
          if(floraBark)normal=dot(bumped,bumped)>1e-12?finiteUnit(bumped):normal;
        }
        #endif`)
      // Leaves are matte as a mass: the stock grazing Fresnel turned every
      // card seen edge-on under the sun cream white.
      .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
        material.specularColor=vec3(.02);material.specularF90=.12;`)
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        // Sunlit leaves are deep, slightly yellow green, not chalk: a crown
        // turned to the sun as one surface takes more light than its leaves
        // at every angle would. The sun's share only, so shade is unchanged.
        if(!floraBark&&!floraIsFrond(vMapUv))reflectedLight.directDiffuse*=mix(vec3(.72,.77,.60),vec3(.47,.56,.33),step(.5,vTree));
        #if NUM_DIR_LIGHTS>0
        if(!floraBark&&vTree+vShrub>.5){
          // Light through the leaves: strongest looking toward the sun and
          // on the outer, brighter leaves; warm yellow-green. Round 4: on
          // shrubs as well (the kerb shrubs at 2500 were black against the
          // sea), and interior leaves pass some light too.
          vec3 Ls=directionalLights[0].direction;
          vec3 Vd=finiteUnit(vViewPosition);
          float back=pow(clamp(dot(-Vd,Ls),0.,1.),3.);
          float through=clamp(-dot(normal,Ls),0.,1.);
          float outer=clamp(dot(vColor.rgb,vec3(.333))*1.5-.45,0.,1.);
          // Silver-grey leaves (olive) are thick and pass little light.
          float green=.25+.75*clamp((diffuseColor.g-diffuseColor.b)*6.,0.,1.);
          // Palm fronds are leathery: a third of the glow.
          float floraThin=floraIsFrond(vMapUv)?.35:1.;
          reflectedLight.directDiffuse+=directionalLights[0].color*diffuseColor.rgb*vec3(1.,1.,.55)
            *(back*.2+through*.05)*(.3+.7*outer*outer)*green*floraThin;
        }
        // No black leaves: the dark side of a crown still sees the sky and
        // light bounced from the ground and the leaves around it.
        // Each leaf gets at least most of what a sideways-facing leaf takes
        // from the sky fill (Tools/daylight.js), so it scales with the
        // light state and is dark at night.
        #if NUM_HEMI_LIGHTS>0
        if(!floraBark){
          vec3 floraSide=(hemisphereLights[0].skyColor+hemisphereLights[0].groundColor)*.5;
          reflectedLight.indirectDiffuse=max(reflectedLight.indirectDiffuse,diffuseColor.rgb*floraSide*RECIPROCAL_PI*1.25);
        }
        #endif
        #endif`);
    // One instanced draw per plant model (Tools/batch-groups.js).
    groupedShader(s,renderer);
  };
  m.customProgramCacheKey=()=>'flora14'+(billboardMode?'b':'')+band.flat().join()+(multisampled(drawRenderer)?'':'-1x');
  return m;
}
export function depthMaterial(map){
  const m=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map,alphaTest:.5,side:T.DoubleSide});
  m.onBeforeCompile=(s,renderer)=>{
    s.uniforms.floraTime=wind.time;
    s.uniforms.floraBand={value:[0,1,2].map(()=>new T.Vector4(-2,-1,1e6,1e6+1))};
    s.vertexShader=FLORA_VERTEX+s.vertexShader.replace('#include <project_vertex>',projectVertex(false));
    groupedShader(s,renderer);
  };
  m.customProgramCacheKey=()=>'flora-depth';
  return m;
}

// ---------------------------------------------------------------- placement
function polygonDistance(x,z,poly){
  let inside=false,best=Infinity;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [xi,zi]=poly[i],[xj,zj]=poly[j];
    if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)inside=!inside;
    const dx=xj-xi,dz=zj-zi,t=Math.max(0,Math.min(1,((x-xi)*dx+(z-zi)*dz)/(dx*dx+dz*dz||1)));
    best=Math.min(best,Math.hypot(x-xi-dx*t,z-zi-dz*t));
  }
  return inside?-best:best;
}

// The roadside model shared by placement and the tests.
export function floraSite(course){
  const {points}=course;
  const edge=points.map(p=>Math.max(3.5,p[3]*3.25+p[4])+.48);
  const grid=new Map(),key=(x,z)=>Math.floor(x/32)*65536+Math.floor(z/32);
  points.forEach(([x,z],i)=>{const k=key(x,z);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);});
  // Distance beyond the kerb to the nearest part of the road, and its station.
  // By default only the 3 x 3 neighbouring 32 m cells are searched, so
  // points beyond about 50 m may come back as {gap: Infinity, i: -1}.
  // Round 4: with `wide` the search grows ring by ring until no nearer
  // station can exist (to about 190 m). The corridor planting asked the
  // narrow search, so every candidate past about 70 m from the kerb was
  // refused and a bare band ran from there to the hinterland at 150 m.
  const maxEdge=Math.max(...edge);
  function road(x,z,wide=false){
    let best=Infinity,at=-1;
    const cx=Math.floor(x/32),cz=Math.floor(z/32);
    for(let ring=0;ring<=(wide?6:1);ring++){
      if(at>=0&&(ring-1)*32>best+maxEdge)break;
      for(let a=-ring;a<=ring;a++)for(let b=-ring;b<=ring;b++){
        if(Math.max(Math.abs(a),Math.abs(b))!==ring)continue;
        const cell=grid.get((cx+a)*65536+cz+b);
        if(cell)for(const j of cell){
          const p=points[j],d=Math.hypot(x-p[0],z-p[1])-edge[j];
          if(d<best){best=d;at=j;}
        }
      }
    }
    return {gap:best,i:at};
  }
  const houses=new Map();
  for(const b of town.buildings){
    const poly=b[4],xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]);
    const box=[Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)];
    const item={poly,box,i:b[0],d:b[1]};
    for(let a=box[0]-32;a<=box[1]+32;a+=32)for(let c=box[2]-32;c<=box[3]+32;c+=32){
      const k=key(a,c);if(!houses.has(k))houses.set(k,new Set());houses.get(k).add(item);
    }
  }
  function building(x,z){
    let best=Infinity;
    for(const h of houses.get(key(x,z))??[]){
      const [l,r,f,b]=h.box;
      if(x<l-12||x>r+12||z<f-12||z>b+12)continue;
      best=Math.min(best,polygonDistance(x,z,h.poly));
    }
    return best;
  }
  return {edge,road,building,houses:town.buildings};
}

// Where plant j of a grid cell stands: the first anywhere in the cell, the
// others beside it, so bushes grow in groups and not one per square.
export function knotted(X,Z,cx,cz,j,salt){
  const x=X+(hash(cx+salt*3.7,cz+salt)-.5)*6,z=Z+(hash(cz+salt*5.1,cx+salt)-.5)*6;
  if(!j)return [x,z];
  const a=6.283*hash(cx+j*7.1+salt,cz-j*3.3),d=1+1.5*hash(cz+j*2.7,cx+j+salt);
  return [x+Math.cos(a)*d,z+Math.sin(a)*d];
}
// Multiplier that pulls dry grass toward the soil it grows from: ochre
// earth, paler limestone dust, and greyer where the ground is stony. The
// terrain shader's own palette is procedural on the GPU, so this follows the
// same large-scale idea (low-frequency patches) rather than sampling it.
function soilTint(x,z,keep=.6){
  const code={};groundAt(x,z,code);
  const n=fbm(x/45+3,z/45-7),m=fbm(x/9,z/9);
  let soil=[1+.05*n,.95+.04*n,.86+.04*m];        // ochre earth
  if(n<.42)soil=[.98,.95,.86];                     // limestone dust
  if(code.code===3)soil=[1.06,1.0,.86];            // sand
  if(code.code===7||code.code===8)soil=[.86,.92,.72];  // watered verge
  const k=.82+.22*m;
  return soil.map(c=>(keep+(1-keep)*c)*k);
}
const KIOSKS=[185,2200,2420,2580,2730];
// Deterministic plant list: {kind, v, x, y, z, s, yaw, lean, tilt, tint, i}.
// Shipped in whole steps (Tools/bake.js quantize): 5 mm positions, 0.09 degree angles, 0.2% scales.
// Rows run along the route, so positions travel as differences. 3.1 MB of gzip becomes 1.5 MB.
const PLAN_STEPS={x:[.005,'delta'],z:[.005,'delta'],y:[.005,'delta'],s:.002,sy:.002,yaw:.0015,lean:.0005,tilt:.0015,tint:.001,r:.005,gn:.001};
export function floraPlan(course){return packBake('flora-plan',()=>planFlora(course),{float32:true,quantize:PLAN_STEPS,once:true});}
// Rails, fences and walls from the audited street (course-street.js places
// them): offsets from the centreline, keyed by point index times side.
function roadsideBarriers(course,site,kinds){
  const out=new Map(),n=course.points.length;
  for(const f of course.street??[])for(const it of f.items??[]){
    if(!kinds.test(it.type)||it.side!=='left'&&it.side!=='right')continue;
    const sg=it.side==='right'?1:-1,m=it.type==='guard_rail'?-.05:.3;
    for(let i=Math.max(0,Math.floor(it.s/2)-1);i<=Math.min(n-1,Math.ceil((it.s+(+it.length||0))/2)+1);i++){
      const k=i*sg;if(!out.has(k))out.set(k,[]);
      out.get(k).push(Math.max(Math.abs(+it.u||0),site.edge[i]+m));
    }
  }
  return out;
}
// Shrubs that other lanes plant (dressing, hills, town, street) are checked
// here, where all of them pass: one whose crown would grow through a guard
// rail is left out, and one whose crown hangs over the asphalt steps back
// until it ends behind the kerb (the scrub at 2310 covered the car's corner).
let rails=null;
const KERB=.35;
function clearOfRails(plants){
  if(!rails)return plants;
  const {site,points,barriers}=rails;
  const ok=p=>{
    const item=floraLibrary()[p.kind]?.[p.v%floraLibrary()[p.kind].length];
    if(!item||item.cls!==1)return true;
    const {gap,i}=site.road(p.x,p.z),rad=item.radius*p.s;
    if(i<0||gap>rad+4||gap<-.6)return true;
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
    let u=((x,z)=>(-(b[1]-a[1])*x+(b[0]-a[0])*z)/l)(p.x-points[i][0],p.z-points[i][1]);
    // Plants on a bank or terrace well above the rail do not meet it.
    if(p.y>points[i][2]+1.1)return true;
    const over=rad*.92+KERB-gap;
    if(over>.05){
      // Out to 1.6 m further, onto the ground there; the rest it gives up in size.
      const d=Math.min(over,1.6),k=d*Math.sign(u)/l,x=p.x-(b[1]-a[1])*k,z=p.z+(b[0]-a[0])*k,y0=groundAt(p.x,p.z),y=groundAt(x,z);
      if(y>0&&y0>0&&Math.abs(y-y0)<.8&&site.building(x,z)>.2){p.x=x;p.z=z;p.y+=Math.min(0,y-y0);u+=d*Math.sign(u);if(over>d){const f=Math.max(.6,1-(over-d)/rad);p.s*=f;if(p.sy!=null)p.sy*=f;}}
      else{const f=Math.max(.6,1-over/rad);p.s*=f;if(p.sy!=null)p.sy*=f;}
    }
    return !(barriers.get(u<0?-i:i)??[]).some(r=>Math.abs(Math.abs(u)-r)<item.radius*p.s*.92);
  };
  const kept=plants.filter(ok);
  return kept.length===plants.length?plants:kept;
}
function planFlora(course){
  const {points,shore}=course;
  const lib=floraLibrary();
  const site=floraSite(course);
  const r=random(90210);
  const plants=[];
  const trunks=new Map(),tkey=(x,z)=>Math.floor(x/8)*65536+Math.floor(z/8);
  const stopsAt=town.stops.map(([s,u])=>Math.round(s/2));
  function crowded(x,z,rad,factor){
    for(let a=-8;a<=8;a+=8)for(let b=-8;b<=8;b+=8)
      for(const t of trunks.get(tkey(x+a,z+b))??[])
        if(Math.hypot(t[0]-x,t[1]-z)<(t[2]+rad)*factor)return true;
    return false;
  }
  function frame(i){
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
    return {rx:-(b[1]-a[1])/l,rz:(b[0]-a[0])/l};
  }
  // Ground with surface code and slope, or null where nothing may grow.
  function ground(x,z){
    const surface={};
    const y=groundAt(x,z,surface);
    if(y<=-1)return null;
    // Slope at two scales so small rock faces are not missed, and the
    // curvature: positive in gullies and hollows, where water collects.
    const e=groundAt(x+1.5,z),w=groundAt(x-1.5,z),n=groundAt(x,z+1.5),sth=groundAt(x,z-1.5);
    const gx=(e-w)/3,gz=(n-sth)/3;
    const E=groundAt(x+4,z),W=groundAt(x-4,z),N=groundAt(x,z+4),S=groundAt(x,z-4);
    const wide=Math.hypot((E-W)/8,(N-S)/8);
    const near=[e,w,n,sth].map(h=>Math.abs(h-y)/1.5);
    const slope=Math.max(Math.hypot(gx,gz),wide,...near);
    const gully=(E+W+N+S-4*y)/16;
    return {y,code:surface.code,slope,gx,gz,gully};
  }
  // A shrub keeps its whole crown behind the roadside barriers.
  const barriers=roadsideBarriers(course,site,/^(guard_rail|fence|wall|median_fence)$/);
  function fouled(u,i,rad){
    const sg=u<0?-1:1,d=Math.abs(u);
    for(const b of barriers.get(i*sg)??[])if(d<b+rad+.15)return true;
    // Elsewhere course-road.js runs its own rail along the seaward kerb.
    return sg>0&&d<site.edge[i]+.25+rad;
  }
  // Every rule a plant must pass. Returns the base height or null.
  function fits(kind,v,x,z,s,opts={}){
    const item=lib[kind][v],rad=item.radius*s,cls=item.cls;
    const {gap,i}=site.road(x,z,true);
    if(i<0||(i>=SKIP[0]&&i<=SKIP[1]))return null;
    const trunkGap=cls===0?Math.max(2.2,rad*.45):cls===1?Math.max(.9,rad+.3):opts.mat?rad*.9:.5;
    if(gap<trunkGap)return null;
    const g=ground(x,z);
    if(!g)return null;
    if(g.y<(cls===2?.25:.45))return null;
    if(g.code===10||g.code===2||g.code===4||g.code===0)return null;
    if(g.code===1&&!opts.walk)return null;
    if(g.code===3&&!opts.sand)return null;
    if(g.slope>(cls===0?.78:cls===1?.95:.7))return null;
    // Waterline on the sea side.
    const {rx,rz}=frame(i),u=(x-points[i][0])*rx+(z-points[i][1])*rz;
    if(u>0&&u+rad*.5>shore[i])return null;
    if(cls===1&&fouled(u,i,rad))return null;
    const house=site.building(x,z);
    if(house<(cls===0?1.2+rad*.25:cls===1?.35:.2))return null;
    // Kiosks and bus stops sit just off the kerb.
    for(const k of KIOSKS)if(Math.abs(k-i)<5&&gap<8)return null;
    for(const k of stopsAt)if(Math.abs(k-i)<4&&gap<5)return null;
    // Sink the base to the lowest ground under the trunk so nothing floats.
    const foot=cls===0?.45*s:cls===1?rad*.6:.25;
    let y=g.y,top=g.y;
    for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const h=groundAt(x+a*foot,z+b*foot);
      if(h>-1){y=Math.min(y,h);top=Math.max(top,h);}
    }
    // A mat lies on the slope: it needs even ground, not level ground.
    if(opts.mat){
      const reach=rad*.6;
      for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const h=groundAt(x+a*reach,z+b*reach);
        if(Math.abs(h-g.y-(g.gx*a+g.gz*b)*reach)>(cls===2?.12:.38))return null;
      }
      // The first metres beside the open road have verge plants of their own
      // (verges() in Tools/course-dressing.js).
      if(cls===2&&gap<3.6&&(i*2>=1346&&i*2<3960||i*2>=5550))return null;
      return {y:g.y-(cls===2?.02:.08),g,i,gap,u};
    }
    // Skip kerbs, walls and terrace steps.
    if(top-y>(cls===0?.9:cls===1?.45:.25))return null;
    return {y:y-(cls===0?.12+g.slope*.25:.06),g,i,gap,u};
  }
  // Cypresses already planted, so a neighbour within 6 m never repeats a variant.
  const cypresses=new Map();
  function add(kind,v,x,z,s,opts={}){
    v=v%lib[kind].length;
    if(kind==='cypress'){
      const near=new Set();
      for(let a=-8;a<=8;a+=8)for(let b=-8;b<=8;b+=8)
        for(const c of cypresses.get(tkey(x+a,z+b))??[]){
          const d=Math.hypot(c[0]-x,c[1]-z);
          if(d<1.7)return false;           // columns never grow into each other
          if(d<6)near.add(c[2]);
        }
      for(let k=0;k<5&&near.has(v);k++)v=(v+1)%lib.cypress.length;
      if(near.has(v))return false;   // every form already stands within 6 m
    }
    const item=lib[kind][v],rad=item.radius*s;
    if(item.cls===0&&crowded(x,z,rad,opts.spacing??.55))return false;
    if(item.cls===1&&crowded(x,z,rad*.6,.7))return false;
    const ok=fits(kind,v,x,z,s,opts);
    if(!ok)return false;
    // Trees of the kind the Street View survey found here (Tools/road-real.js).
    if(!floraAllowed(kind,2*ok.i,ok.u,ok.gap,hash(x*.71+3,z*1.37-5)))return false;
    // Round 4: the valley floor right of the road is eucalyptus, tamarisk
    // and reeds over meadow all the way to 10550 (floraAllowed stops at
    // 10440).
    if((kind==='pine'||kind==='cypress')&&ok.u>0&&ok.gap<130){
      const b=baked(2*ok.i);
      if(b>=STRETCH.valley[0]&&b<STRETCH.valley[1])return false;
    }
    // ...and inland from 6200 to 6710 "a rounded scrubby hill fills the view
    // ahead" (docs/street/5500-8250.md), "a bare rocky scrub hill": a few
    // pines over the whole hill, not only the first 60 m floraAllowed covers.
    if(kind==='pine'&&ok.u<0){
      const b=baked(2*ok.i);
      if(b>=STRETCH.scrubHill[0]&&b<STRETCH.scrubHill[1]&&hash(x*.37-2,z*.53+7)>.05)return false;
    }
    // Round 4: low lentisk wherever the plant stands in the phrygana stretch
    // or on the open sea side (see STRETCH), whichever loop planted it.
    if(kind==='lentisk'){
      const b=baked(2*ok.i);
      if(b>=STRETCH.phrygana[0]&&b<STRETCH.phrygana[1])s=Math.min(s,.75);
      else if(ok.u>0&&ok.gap<70&&b>=STRETCH.openSea[0]&&b<STRETCH.openSea[1])s=Math.min(s,.95);
    }
    const yaw=opts.yaw??r()*Math.PI*2;
    // Lean downhill or seaward a little.
    const lean=opts.lean??(opts.mat?Math.atan(Math.hypot(ok.g.gx,ok.g.gz)):item.cls===0&&kind!=='cypress'&&kind!=='fan'?Math.min(.12,ok.g.slope*.15+r()*.05):0);
    const tilt=opts.tilt??Math.atan2(-ok.g.gz,-ok.g.gx);
    // Greener where water gathers, drier and yellower on exposed ground
    // (the hills lane's relief field, Tools/course-relief.js).
    const rel=reliefAt(x,z,course);
    const dry=smooth(0,.8,ok.g.slope)*.1+.08*smooth(.45,.85,rel.exposure)-.08*rel.wetness;
    const j=r()*.12-.06;
    const tint=opts.tint??[1+j+dry*.6,1+j+dry*.3+.03*rel.wetness,1+j-dry];
    plants.push({kind,v,x,y:ok.y,z,s,sy:s*(opts.stretch??(.92+r()*.16)),yaw,lean,tilt,tint,i:ok.i,cls:item.cls,r:item.radius*s,
      gn:[ok.g.gx,ok.g.gz],...(opts.midOnly&&ok.gap>MID_ONLY?{midOnly:true}:{})});
    if(item.cls<2){
      const k=tkey(x,z);if(!trunks.has(k))trunks.set(k,[]);
      trunks.get(k).push([x,z,item.cls===0?rad*.5:rad*.6]);
    }
    if(kind==='cypress'){const k=tkey(x,z);if(!cypresses.has(k))cypresses.set(k,[]);cypresses.get(k).push([x,z,v]);}
    return true;
  }
  const zone=s=>({
    town:s>=3964&&s<5545, beach:s<1208,
    cove:(s>=2233&&s<3298)||(s>=9903&&s<10796),
  });
  function palmFront(s,u,i){
    const b=baked(s);
    return b>=STRETCH.palms[0]&&b<STRETCH.palms[1]&&u>-4&&u<site.edge[i]+45;
  }
  // 1. Mapped trees from OpenStreetMap keep their positions.
  for(const [i,x,z,conifer] of town.trees){
    const s=2*i,zn=zone(s),h=hash(x,z),{rx,rz}=frame(i);
    const u=(x-points[i][0])*rx+(z-points[i][1])*rz,sea=u>0?shore[i]-u:99;
    let kind;
    if(conifer)kind=h<.75?'pine':'cypress';
    // Round 4 (docs/street/2750-5500.md): palms "start at about 4330
    // (Alkionides) and dominate from 4600". On the seafront the mapped
    // broadleaf trees are mostly date and fan palms.
    else if(palmFront(s,u,i)&&h<.8)kind=h<.58?'date':'fan';
    else if(sea<22)kind=h<.45?'tamarisk':zn.town&&s>=FLORA.palmsFrom?'date':h<.75?'pine':'eucalyptus';
    else if(zn.town)kind=h<.3?'olive':h<.5?'pine':h<.62?'cypress':h<.8?'date':'eucalyptus';
    else kind=h<.55?'pine':h<.75?'olive':h<.88?'eucalyptus':'cypress';
    const palm=kind==='date'||kind==='fan';
    add(kind,Math.floor(hash(z,x)*5),x,z,.8+.35*r(),{sand:kind==='tamarisk'||palm,walk:palm});
  }
  // 2. Palms in a line along the Varkiza seafront, date and fan mixed.
  for(let i=Math.round(FLORA.palmsFrom/2);i<Math.round(5520/2);i+=6){
    const {rx,rz}=frame(i),[x,z]=points[i];
    for(let u=site.edge[i]+2.5;u<Math.min(site.edge[i]+16,shore[i]-3);u+=1.5){
      const X=x+rx*u,Z=z+rz*u,g=ground(X,Z);
      if(!g)continue;
      if(g.code===1||g.code===3||u>site.edge[i]+9){
        const k=Math.round((i-1995)/6)%5;
        if(add(k===2?'fan':'date',i,X,Z,.85+.25*r(),{walk:true,sand:true,spacing:.3}))break;
      }
    }
  }
  // A few palms at the Vouliagmeni beach front.
  for(let i=150;i<300;i+=9){
    const {rx,rz}=frame(i),[x,z]=points[i],u=site.edge[i]+4+r()*5;
    if(u<shore[i]-4)add(r()<.7?'date':'fan',i,x+rx*u,z+rz*u,.8+.3*r(),{walk:true,sand:true,spacing:.35});
  }
  // 3. Cypress rows by walls and gates, gardens with oleander and
  //    bougainvillea against the walls.
  for(const [i,d,,,poly] of town.buildings){
    if(d>140)continue;
    const h=hash(poly[0][0],poly[0][1]);
    let best=0,bj=0;
    for(let j=0;j<poly.length;j++){
      const [ax,az]=poly[j],[bx,bz]=poly[(j+1)%poly.length];
      const len=Math.hypot(bx-ax,bz-az);
      if(len>best){best=len;bj=j;}
    }
    const [ax,az]=poly[bj],[bx,bz]=poly[(bj+1)%poly.length];
    const dx=(bx-ax)/best,dz=(bz-az)/best;
    // Outward normal: OSM outlines are counter-clockwise in this plane.
    const nx=dz,nz=-dx;
    if(h<.35){
      // A row along the wall, planted over the years: uneven pitch, a
      // little in and out of line, each tree its own height, girth, lean
      // and green, and no two neighbours the same variant.
      const off=3.2+h*4;
      let t=.8+hash(i,3)*1.4,v=Math.floor(hash(i,7)*5),k=0;
      while(t<best-.6&&k<8){
        v=(v+1+Math.floor(r()*4))%5;
        const girth=.78+.3*r(),tall=.82+.42*r(),side=(r()-.5)*.7;
        const g=(r()-.5)*.16,y=(r()-.5)*.1;
        add('cypress',v,ax+dx*t+nx*(off+side),az+dz*t+nz*(off+side),girth,{spacing:1.25,
          stretch:tall/girth,lean:r()*.045,tilt:r()*Math.PI*2,tint:[1+g+y,1+g+y*.4,1+g-y*1.4]});
        t+=2.3+r()*1.7;k++;
      }
    }else if(h<.55){
      add('olive',i,ax+dx*best/2+nx*5,az+dz*best/2+nz*5,.8+.3*r());
    }
    if(h>.3&&h<.75){
      const t=best*(.2+.6*hash(i,d));
      add(h<.45?'bougainvillea':'oleander',i,ax+dx*t+nx*1.8,az+dz*t+nz*1.8,.9+.3*r());
    }
    if(h>.6){
      for(let k=0;k<3;k++){
        const t=best*(k+.5)/3;
        add('oleander',i+k,ax+dx*t+nx*2.4,az+dz*t+nz*2.4,.8+.3*r());
      }
    }
  }
  // 4. Olive terraces: short rows along the contour on inland hillsides
  //    (the plains are left to the dressing lane's groves).
  for(let i=0;i<points.length;i+=5){
    const [x,z]=points[i],{rx,rz}=frame(i),s=2*i;
    if(zone(s).town||(i>=SKIP[0]-40&&i<=SKIP[1]+40))continue;
    if(fbm(x/160+40,z/160-12)<.62)continue;
    for(let row=0;row<8;row++){
      const u=-(site.edge[i]+8+row*(6+r()*1.5));
      const X=x+rx*u+(r()-.5)*1.6,Z=z+rz*u+(r()-.5)*1.6;
      if(fbm(X/60,Z/60)<.4||r()<.25)continue;
      const g=ground(X,Z);
      if(!g||g.slope<.1||g.slope>.6)continue;
      add('olive',Math.floor(r()*4),X,Z,.7+.4*r(),{spacing:.4});
    }
  }
  valley();
  // 5. Pine stands, scattered trees and the understorey. One candidate per
  //    6 m world cell inside the roadside corridor; the trunk spacing test
  //    makes it a Poisson-disc set. Density follows stand and gully fields,
  //    so plants gather in clumps and hollows with bare ground between.
  const seen=new Set();
  for(let i=0;i<points.length;i+=2){
    const [x,z]=points[i],{rx,rz}=frame(i),s=2*i,zn=zone(s);
    if(i>=SKIP[0]&&i<=SKIP[1])continue;
    for(let u=-150;u<=150;u+=4){
      const X0=x+rx*u,Z0=z+rz*u,cx=Math.floor(X0/6),cz=Math.floor(Z0/6),k=cx*100003+cz;
      if(seen.has(k))continue;
      seen.add(k);
      const X=(cx+hash(cx,cz))*6,Z=(cz+hash(cz+7,cx-3))*6;
      const gap=Math.abs(u)-site.edge[i];
      if(gap<1)continue;
      const sea=u>0?shore[i]-u:99;
      const g=ground(X,Z);
      if(!g)continue;
      // Round 3: the hills lane's relief field (Tools/course-relief.js)
      // steers density, size and mix, so the corridor and the far maquis
      // beyond it read as one landscape: denser and taller in wet gullies,
      // thinner and lower on exposed ridges, bare on steep rock, and
      // maquis wherever the relief's cover field has it.
      const rel=reliefAt(X,Z,course);
      const wet=smooth(.12,.65,rel.wetness),expo=smooth(.5,.9,rel.exposure),cover=rel.cover;
      const steep=smooth(.55,.85,g.slope);
      const hollow=Math.max(smooth(.02,.25,g.gully),wet),ridge=Math.max(smooth(.05,.3,-g.gully),expo);
      const stand=stand9600(s,u,smooth(.47,.58,fbm(X/140,Z/140)+.2*hollow-.14*ridge+.14*(cover-.35)),X,Z); // docs/map/9600-10988.md
      const roll=hash(X*1.3,Z*.7);
      const far=smooth(60,150,Math.abs(u)); // thin out toward the corridor edge
      let tree=null;
      if(zn.town){
        if(roll<.06*(1-far))tree=palmFront(s,u,i)&&roll<.045?(roll<.03?'date':'fan')
          :roll<.025?'pine':roll<.04?'olive':roll<.05?'cypress':'eucalyptus';
      }else if(sea<26&&(zn.beach||zn.cove)){
        if(roll<.2)tree=roll<.09?'tamarisk':roll<.13?'eucalyptus':'pine';
      }else{
        const p=(.005+.72*stand+.12*hollow)*(1-.65*far)*(1-.45*expo)*(1-.85*steep);
        if(roll<p)tree=roll<p*.92?'pine':'cypress';
        else if(roll<p+.008*(1-steep))tree='olive';
      }
      const palm=tree==='date'||tree==='fan';
      if(tree)add(tree,Math.floor(hash(cx,cz+5)*5),X,Z,(.7+.45*hash(cz,cx))*(1+.16*wet-.2*expo),{sand:tree==='tamarisk'||palm,walk:palm,spacing:palm?.35:undefined,midOnly:gap>MID_ONLY});
      // Understorey, maquis and phrygana: up to three shrubs per cell,
      // gathered in patches, under stands and in hollows. Maquis (lentisk)
      // follows the relief's cover; phrygana cushions take the exposed
      // ground. Toward the corridor edge the shrubs get fewer and larger,
      // like the far maquis clumps they hand over to (from about 120 m).
      const patch=smooth(.4,.62,fbm(X/38+9,Z/38));
      const edge=smooth(95,150,Math.abs(u));
      // Round 4, the Street View audit (docs/street/*.md): 1340 to 3610 is
      // open phrygana, knee-high grey-green cushions and spiny scrub on
      // bare limestone, with hardly any lentisk; from 5800 to 8250 the sea
      // side is open low scrub with the sea in view over it.
      const bs=baked(s),phry=bs>=STRETCH.phrygana[0]&&bs<STRETCH.phrygana[1];
      const openSea=u>0&&bs>=STRETCH.openSea[0]&&bs<STRETCH.openSea[1]&&gap<70;
      const scrub=(zn.town?.12*(1-far):(.05+.42*patch+.3*stand+.25*hollow+.4*cover)*(1-.4*far)*(1-.35*ridge)*(1-.7*steep)*(1-.45*edge))*(phry?.72:1);
      const maquis=Math.min(.85,Math.max(.04,.06+.35*stand+.5*smooth(.35,.8,cover)-.2*expo))*(phry?.12:openSea?.5:1);
      // Low mats close the ground in drifts between the bushes and the rock.
      const mats=zn.town?0:(.16+.75*patch+.4*cover+.15*hollow)*(1-.55*stand)*(1-.35*ridge)*(1-.6*steep)*(1-.3*edge);
      // They gather in knots with bare stony ground between.
      const knot=smooth(.4,.58,fbm(X/10+31,Z/10-12));
      for(let j=0;j<2;j++){
        const h=hash(X*1.7+j*9.3,Z*.6+j*4.1);
        if(h>mats*(.25+1.15*knot))continue;
        const [sx,sz]=knotted(X,Z,cx,cz,j,3);
        add('thicket',Math.floor(hash(sx,sz)*4),sx,sz,(.55+1.05*hash(sz,sx)**2)*(openSea?.85:1),{mat:true});
      }
      for(let j=0;j<3;j++){
        const h=hash(X+j*13.1,Z-j*7.7);
        if(h>scrub*(1-.45*Math.min(1,mats))*(zn.town?1:.35+.95*knot))continue;
        const [sx,sz]=zn.town?[X+(hash(cx+j,cz)-.5)*5.5,Z+(hash(cz,cx+j)-.5)*5.5]:knotted(X,Z,cx,cz,j,0);
        let kind;
        if(zn.town)kind=h<.05?'oleander':h<.07?'bougainvillea':'lentisk';
        else kind=h<scrub*maquis?'lentisk':h<scrub*(maquis+(1-maquis)*(.55-.3*expo))?'garrigue':'cushion';
        const big=kind==='lentisk'?1+.7*edge*cover+.2*wet:1;
        const cap=phry?(kind==='lentisk'?.75:1.05):openSea&&kind==='lentisk'?.95:1.9;
        add(kind,Math.floor(hash(sx,sz)*4),sx,sz,Math.min(cap,(zn.town?.6+.7*hash(sz,sx):.45+1.05*hash(sz,sx)**2)*big*(1-.15*expo)),{});
      }
      // Dry grass in open ground near the road, in drifts.
      if(gap<36&&!zn.town){
        const grass=.35*smooth(.35,.6,fbm(X/25-4,Z/25+8))*(1-stand*.6);
        for(let j=0;j<4;j++){
          const h=hash(X-j*3.3,Z+j*5.1);
          if(h>grass)continue;
          const gx=X+(hash(cx-j,cz+1)-.5)*6,gz=Z+(hash(cz-j,cx+2)-.5)*6;
          if(gap<22&&hash(gx,gz)<.4){add('cushion',Math.floor(hash(gz,gx)*4),gx,gz,.45+.6*hash(gx+3,gz)**2,{});continue;}
          add('grass',Math.floor(hash(gz,gx)*3),gx,gz,.7+.7*h,{mat:true,tint:soilTint(gx,gz,.35+.4*h)});
        }
      }
    }
  }
  // Roadside oleanders in groups through Varkiza.
  for(let i=Math.round(3964/2);i<Math.round(5545/2);i+=2+Math.floor(r()*3)){
    if(Math.sin(i*.09)+Math.sin(i*.031)<.8)continue;
    const {rx,rz}=frame(i),[x,z]=points[i];
    const u=-(site.edge[i]+1.6+r()*1.8);
    add(r()<.15?'bougainvillea':'oleander',Math.floor(r()*3),x+rx*u,z+rz*u,.65+.45*r(),{});
  }
  hinterland(plants);
  return plants;

  // The green valley floor right of the road at 9930-10440
  // (docs/street/8250-10988.md): "meadow, reeds and big eucalyptus trees".
  // Eucalyptus in loose groups, tamarisks along the dry channel, meadow
  // grass in broad drifts.
  // Round 4: to 10550 as the document has it ("9930-10550, ground: ... a
  // green valley floor of meadow and reeds with tall eucalyptus trees, a
  // dry channel"), with reed beds along the low, wet line of the channel
  // and a fuller, greener meadow.
  function valley(){
    const [a,b]=STRETCH.valley.map(current);
    for(let i=Math.round(a/2);i<Math.round(b/2);i+=3){
      const {rx,rz}=frame(i),[x,z]=points[i];
      for(let u=site.edge[i]+5;u<site.edge[i]+120&&u<shore[i]-12;u+=7){
        const X=x+rx*u+(r()-.5)*5,Z=z+rz*u+(r()-.5)*5;
        const grove=fbm(X/70+3,Z/70-8),roll=r(),wet=reliefAt(X,Z,course).wetness;
        if(grove>.52&&roll<.42)add('eucalyptus',Math.floor(r()*3),X,Z,1+.35*r(),{spacing:.5,sand:true});
        else if(grove<.4&&roll<.12)add('tamarisk',Math.floor(r()*3),X,Z,.8+.3*r(),{sand:true});
        // Reeds where the channel runs: low and wet, in beds.
        const reeds=smooth(.3,.6,wet+.25*(.45-grove))*smooth(.45,.6,fbm(X/30-11,Z/30+4));
        for(let j=0;j<3;j++){
          if(r()>reeds)continue;
          add('reed',Math.floor(r()*3),X+(r()-.5)*6,Z+(r()-.5)*6,.85+.4*r(),{sand:true});
        }
        for(let j=0;j<4;j++){
          const gx=X+(r()-.5)*6,gz=Z+(r()-.5)*6,k=r()*.08;
          if(r()<.85)add('grass',Math.floor(r()*3),gx,gz,1+.6*r(),{mat:true,tint:[.76+k,1.1+k,.64+k]});
        }
      }
    }
  }

  // Round 4: the hills seen from 1340 to 3610 are "nearly treeless"
  // phrygana (docs/street/0-2750.md, 2750-5500.md): the hinterland there
  // keeps about a twelfth of its trees, as does the scrub hill inland of
  // 6200-6710.
  function phryHills(s){const b=baked(s);return b>=STRETCH.phrygana[0]&&b<STRETCH.phrygana[1];}
  // 6. Hinterland (round 3, survey 4 item 10): stands, groves and single
  //    trees beyond the corridor on the plains and gentle hills, as far
  //    impostors only, so the middle distance is not bare. Density follows
  //    the same stand field and relief as the corridor, about a third as
  //    dense, thinning with distance; none on steep rock, sand, streets,
  //    lots or near buildings.
  function hinterland(out){
    // 6 m cells within 156 m of any station (slice included) are corridor.
    const corridor=new Set();
    for(let i=0;i<points.length;i+=2){
      const [x,z]=points[i],{rx,rz}=frame(i);
      for(let u=-156;u<=156;u+=4)corridor.add(Math.floor((x+rx*u)/6)*100003+Math.floor((z+rz*u)/6));
    }
    const inCorridor=(X,Z)=>{
      const cx=Math.floor(X/6),cz=Math.floor(Z/6);
      for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)if(corridor.has((cx+a)*100003+cz+b))return true;
      return false;
    };
    // Exact distance to the nearest station (route ends and tight bends
    // escape the corridor's normal sampling).
    const sg=new Map(),sk=(x,z)=>Math.floor(x/40)*65536+Math.floor(z/40);
    points.forEach(([x,z],i)=>{const k=sk(x,z);if(!sg.has(k))sg.set(k,[]);sg.get(k).push(i);});
    const routeDistance=(X,Z)=>{
      let best=Infinity;
      for(let a=-5;a<=5;a++)for(let b=-5;b<=5;b++)for(const j of sg.get(sk(X,Z)+a*65536+b)??[])
        best=Math.min(best,Math.hypot(X-points[j][0],Z-points[j][1]));
      return best;
    };
    const done=new Set(),near=new Map(),nkey=(x,z)=>Math.floor(x/12)*65536+Math.floor(z/12);
    const sp=lib.pine.length;
    for(let i=0;i<points.length;i+=3){
      if(i>=SKIP[0]-90&&i<=SKIP[1]+90)continue;
      const [x,z]=points[i],{rx,rz}=frame(i),zn=zone(2*i);
      for(const side of [-1,1])for(let d=HINTERLAND.from;d<=HINTERLAND.to;d+=5){
        const step=d<400?9:13;
        const X0=x+rx*d*side,Z0=z+rz*d*side,cx=Math.floor(X0/step),cz=Math.floor(Z0/step);
        const key=step*1e10+cx*100003+cz;
        if(done.has(key))continue;
        done.add(key);
        const X=(cx+hash(cx*1.7,cz))*step,Z=(cz+hash(cz,cx*1.3+5))*step;
        if(inCorridor(X,Z))continue;
        const g=ground(X,Z);
        if(!g||g.y<2||g.slope>.55)continue;
        if(g.code===10||g.code===2||g.code===4||g.code===0||g.code===1||g.code===3||g.code===5)continue;
        if(site.building(X,Z)<6)continue;
        const rel=reliefAt(X,Z,course);
        const wet=smooth(.12,.65,rel.wetness),expo=smooth(.5,.9,rel.exposure),steep=smooth(.4,.55,g.slope);
        const stand=stand9600(2*i,side*d,smooth(.47,.58,fbm(X/140,Z/140)+.2*wet-.14*expo+.14*(rel.cover-.35)),X,Z); // docs/map/9600-10988.md
        // Start from the corridor's own density at its outer edge (per
        // square metre: its 6 m cells at 35 % since round 4), so there is no step at
        // 150 m, then thin to a third by the far edge.
        const bs=baked(2*i),bare=phryHills(2*i)||side<0&&bs>=STRETCH.scrubHill[0]&&bs<STRETCH.scrubHill[1];
        const thin=(1-.68*smooth(170,HINTERLAND.to,d))*(bare?.08:1);
        const town=zn.town?.4:1;
        const flat=1-smooth(.06,.2,g.slope);
        const roll=hash(X*.93,Z*1.21);
        const pPine=Math.min(.9,(.005+.72*stand+.12*wet)*.35*(1-.45*expo)*(1-.85*steep)*thin*town*step*step/36);
        const pOlive=.05*flat*smooth(.5,.62,fbm(X/90-31,Z/90+17))*thin*(step/9)**2;
        let kind=null;
        if(roll<pPine)kind=roll<pPine*.9?'pine':'cypress';
        else if(roll<pPine+pOlive)kind='olive';
        if(!kind)continue;
        const v=Math.floor(hash(cz-3,cx+11)*(kind==='pine'?sp:lib[kind].length));
        const item=lib[kind][v],sc=(.72+.4*hash(cx,cz-9))*(1+.15*wet-.2*expo),rad=item.radius*sc;
        // Keep trunks apart (12 m grid of earlier hinterland trees).
        let clash=false;
        for(let a=-12;a<=12&&!clash;a+=12)for(let b=-12;b<=12&&!clash;b+=12)
          for(const t of near.get(nkey(X+a,Z+b))??[])if(Math.hypot(t[0]-X,t[1]-Z)<(t[2]+rad)*.5){clash=true;break;}
        if(clash||routeDistance(X,Z)<HINTERLAND.from)continue;
        // Base at the lowest ground under the trunk.
        let y=g.y;
        for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){const h=groundAt(X+a*.45*sc,Z+b*.45*sc);if(h>-1)y=Math.min(y,h);}
        const j=hash(X,Z*.7)*.14-.07,dry=.08*expo-.06*wet;
        out.push({kind,v,x:X,y:y-.15-g.slope*.25,z:Z,s:sc,sy:sc*(.9+.2*hash(Z,X)),yaw:hash(X+1,Z)*6.283,lean:0,tilt:0,
          tint:[1+j+dry*.6,1+j+dry*.3,1+j-dry],i,cls:0,r:rad,gn:[g.gx,g.gz],hinter:true});
        const k=nkey(X,Z);if(!near.has(k))near.set(k,[]);near.get(k).push([X,Z,rad*.5]);
      }
    }
  }
}

// ---------------------------------------------------------------- batching
function matrixOf(p,out=new T.Matrix4()){
  const q=new T.Quaternion().setFromEuler(new T.Euler(0,p.yaw,0));
  if(p.lean){
    const axis=new V3(Math.sin(p.tilt),0,-Math.cos(p.tilt));
    q.premultiply(new T.Quaternion().setFromAxisAngle(axis,p.lean));
  }
  return out.compose(new V3(p.x,p.y,p.z),q,new V3(p.s,p.sy,p.s));
}

// Cross the woody centreline at bumper height. Use the same yaw, lean
// and nonuniform scaling as the drawn instance, without its leafy crown.
export function trunkContact(p){return trunkContacts(p)?.[0]??null;}
export function trunkContacts(p){
  const near=floraLibrary()[p.kind]?.[p.v]?.near;
  if(!near?.trunk)return null;
  const m=matrixOf(p),height=p.y+.46;
  return (near.stems??[near.trunk]).map(({path,radii,widthScale:k=1})=>{
    const a=path[0].clone().applyMatrix4(m),b=new V3();
    for(let i=1;i<path.length;i++){
      b.copy(path[i]).applyMatrix4(m);
      if(b.y>=height||i===path.length-1){
        const t=Math.min(1,Math.max(0,(height-a.y)/Math.max(.001,b.y-a.y)));
        a.lerp(b,t);
        return {x:p.x+(a.x-p.x)*k,z:p.z+(a.z-p.z)*k,r:p.s*k*(radii[i-1]*(1-t)+radii[i]*t)};
      }
      a.copy(b);
    }
  });
}

class FloraLOD extends T.Object3D{
  constructor(chunks){
    super();
    this.name='Flora';
    this.isLOD=true;           // ask the renderer for update(camera) per view
    this.autoUpdate=true;
    this.chunks=chunks;
    this.userData.ownShading=true;
    // Placeholder so scene walkers that expect a geometry find an empty one.
    this.geometry=new T.BufferGeometry();
    this.geometry.setAttribute('position',new T.Float32BufferAttribute([],3));
    this.counts={calls:0,triangles:0,shadowCalls:0,shadowTriangles:0};
    this.eye=new V3(0,1e9,0);
    this.warming=true;         // first view uploads every batch (see warm)
  }
  update(camera){
    if(!wind.external)wind.time.value=performance.now()/1000;
    this.counts.calls=this.counts.triangles=this.counts.shadowCalls=this.counts.shadowTriangles=0;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if(!this.settled){
      // Everything else is built by the first frame: clear trunks out of it.
      let root=this;while(root.parent&&!root.parent.isScene)root=root.parent;
      settleFlora(root);
    }
    if(this.warming){
      // Every batch joins this one view with no instances drawn, so its
      // program, shared geometry, matrices and colours reach the GPU now
      // rather than the first time it comes into range at speed.
      for(const k of this.chunks){k.mesh.visible=true;k.mesh.frustumCulled=false;k.mesh.userData.warm=true;}
      this.warming=false;this.warmed=true;
      return;
    }
    if(this.warmed){
      for(const k of this.chunks){k.mesh.frustumCulled=true;k.mesh.userData.warm=false;}
      this.warmed=false;
    }
    // Near chunks out of their band stay in the scene within SHADOW.far,
    // drawing nothing in this view, so the sun's cascades can take their
    // plants (see SHADOW and bandCulling).
    const c=this.eye;
    for(const k of this.chunks){
      const b=k.box;
      const near2=distanceXZ2(b,c.x,c.z),bands=liveBands.get(k.mesh.material);
      // The first shrub can enter the middle band before the first tree.
      // Before compilation keep the full range of possible tier distances.
      const lo=bands?Math.min(bands[0].x,bands[1].x,bands[2].x)-5:-1;
      const hi=bands?bands[0].w+5:k.band[1];
      let shown=near2<hi*hi;
      if(shown&&lo>=0){
        const fx=Math.max(Math.abs(c.x-b.min.x),Math.abs(c.x-b.max.x));
        const fz=Math.max(Math.abs(c.z-b.min.z),Math.abs(c.z-b.max.z));
        const fy=Math.max(Math.abs(c.y-b.min.y),Math.abs(c.y-b.max.y));
        shown=fx*fx+fy*fy+fz*fz>lo*lo;
      }
      k.shadowOnly=!shown&&k.kind==='near'&&k.mesh.castShadow&&near2<SHADOW.far*SHADOW.far;
      k.mesh.visible=shown||k.shadowOnly;
    }
  }
}

// Compile every vegetation program and upload every batch, so nothing
// compiles or uploads when the car first reaches a plant. Round 3: one
// call covers every band material (near, middle, far, hinterland), the
// shadow depth material, the contact patches, the multisampled canvas and
// the single-sample targets of the mirrors and the sky probe, the probe's
// capture with and without an environment map, and every light state in
// the scene's light cycle (Tools/daylight.js). It also settles the plants
// against the layers built after them (settleFlora).
//
// play.js does not need to call it: the first frame that draws vegetation
// schedules it to run straight after that frame, before it is presented.
// The performance lane may call it earlier (after the lights and the light
// cycle exist, before the menu); later calls return at once. Returns
// {ms, batches, programs, states}.
const warmedScenes=new WeakSet();
export function warmFlora(renderer,scene,camera,{force=false}={}){
  const lods=[];
  scene.traverse(o=>{if(o instanceof FloraLOD)lods.push(o);});
  if(!lods.length||(!force&&warmedScenes.has(scene)))return null;
  warmedScenes.add(scene);
  const t0=performance.now(),before=renderer.info.programs?.length??0;
  for(const l of lods){
    if(l.settled)continue;
    let root=l;while(root.parent&&!root.parent.isScene)root=root.parent;
    settleFlora(root);
  }
  const cycle=scene.userData.lightCycle,startState=cycle?.state?.name;
  const env0=scene.environment,prevTarget=renderer.getRenderTarget();
  // A stand-in environment the size of play.js's probe (256 px cube), so
  // the cube-UV program defines match it when there is no probe yet.
  let standIn=null;
  const env=env0??(standIn=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType})).texture;
  const small=new T.WebGLRenderTarget(4,4);
  // Draws that happen in play: the canvas with the environment; mirrors
  // and rolling probe faces with it; full probe captures without it.
  const passes=[[null,env],[small,env],[small,null]];
  if(!cycle)passes.push([null,null]);
  const states=cycle?cycle.order:[null];
  for(const name of states){
    if(name)cycle(name);
    for(const [target,e] of passes){
      scene.environment=e;
      renderer.setRenderTarget(target);
      drawRenderer=renderer;
      renderer.compile(scene,camera);
    }
  }
  if(cycle&&startState)cycle(startState);
  scene.environment=env0;
  // Upload: one draw of every batch with no instances, with a shadow pass
  // for the depth material, into the small target.
  for(const l of lods)l.warming=true;
  const shadows=renderer.shadowMap.needsUpdate;
  renderer.shadowMap.needsUpdate=true;
  renderer.setRenderTarget(small);
  renderer.render(scene,camera);
  renderer.shadowMap.needsUpdate=shadows;
  renderer.setRenderTarget(prevTarget);
  small.dispose();standIn?.dispose();
  const result={ms:Math.round(performance.now()-t0),batches:lods.reduce((n,l)=>n+l.chunks.length,0),
    programs:(renderer.info.programs?.length??0)-before,states:states.length};
  if(typeof window!=='undefined')window.__floraWarm=result;
  return result;
}
// Round 2 name, kept for callers.
export function warm(renderer,scene,camera){return warmFlora(renderer,scene,camera,{force:true})?.batches??0;}

// Wrap a batch's per-object culling so it also drops instances beyond the
// band's far edge. Shadow cameras keep their own frustum.
// Also tally this batch's share of renderer.info for the budget tests.
// Shadow casters are drawn with their middle-band geometry (about a fifth
// of the triangles). Round 4: until now only plants within 60 m of the
// viewer cast, into both sun cascades. The far cascade (Tools/daylight.js)
// covers about 200 m ahead, so at a low sun the shrubs' shadows across the
// road stopped in one hard line (survey 6 and 7, station 6550). Now each
// cascade takes the plants over its own window: within its half-width
// times the diagonal plus `margin` metres of the window's centre on the
// ground. The far cascade (half-width over `wide` metres) takes only plants
// with a crown radius of at least `minRadius` metres; cushions and grass
// throw nothing it could resolve. Near-band chunks stay in the scene up to
// `far` metres from the viewer for the shadow pass alone and draw nothing
// in the main view there.
export const SHADOW={margin:25,wide:45,minRadius:.95,far:300};
// Round 3 name, kept for callers: the radius of the near cascade's reach.
export const SHADOW_REACH=60;
function distanceXZ2(box,x,z){
  const dx=Math.max(box.min.x-x,0,x-box.max.x),dz=Math.max(box.min.z-z,0,z-box.max.z);
  return dx*dx+dz*dz;
}

// Keep Three's exact transformed spheres across views. Trunk bounds are
// for distance tests only. The frustum must include the entire sphere,
// even when a crown at the edge of a mirror extends past the trunk box.
const plantMatrix=new T.Matrix4(),plantSphere=new T.Sphere(),corner=new V3();
function trackBounds(mesh){
  const bounds={trunks:new T.Box3(),crowns:new T.Box3(),spheres:new Float64Array(4*mesh.maxInstanceCount)};
  function record(i){
    // Pooling can append to a batch. Read back the Float32 transform
    // actually used by Three, including any bank lifts or later impacts.
    if(4*i>=bounds.spheres.length){
      const larger=new Float64Array(4*mesh.maxInstanceCount);
      larger.set(bounds.spheres);bounds.spheres=larger;
    }
    mesh.getMatrixAt(i,plantMatrix);
    bounds.trunks.expandByPoint(corner.setFromMatrixPosition(plantMatrix));
    mesh.getBoundingSphereAt(mesh._instanceInfo[i].geometryIndex,plantSphere).applyMatrix4(plantMatrix);
    const {center,radius}=plantSphere;
    center.toArray(bounds.spheres,4*i);bounds.spheres[4*i+3]=radius;
    bounds.crowns.expandByPoint(corner.copy(center).addScalar(-radius));
    bounds.crowns.expandByPoint(corner.copy(center).addScalar(radius));
  }
  for(let i=0;i<mesh._instanceInfo.length;i++)record(i);
  // A moved plant only expands the boxes. This keeps them conservative
  // without rescanning the batch every frame while a tree falls.
  const write=mesh.setMatrixAt;
  mesh.setMatrixAt=function(i,m){
    write.call(this,i,m);
    if(this._instanceInfo[i]?.active)record(i);
    return this;
  };
  return bounds;
}

// The plants a pass can draw, as plain lists for the culling loop below:
// instance ids in order, each one's geometry and fade class, and for every
// 16 of them (neighbours were planted together) the box of their trunks on
// the ground and of their crowns. Rebuilt when a plant changes.
const RUN=16;
function plantList(mesh,spheres){
  const list={stale:true,n:0,ids:new Int32Array(0),geo:new Int32Array(0),kind:new Uint8Array(0),runs:new Float64Array(0)};
  for(const name of ['addInstance','deleteInstance','setVisibleAt','setGeometryIdAt','setInstanceCount','optimize','setMatrixAt']){
    const f=mesh[name];
    if(f)mesh[name]=function(...args){list.stale=true;return f.apply(this,args);};
  }
  list.refresh=()=>{
    list.stale=false;
    const inst=mesh._instanceInfo,info=mesh._geometryInfo,sway=mesh.geometry.attributes.sway;
    if(list.ids.length<inst.length){list.ids=new Int32Array(inst.length);list.geo=new Int32Array(inst.length);list.kind=new Uint8Array(inst.length);list.runs=new Float64Array(10*Math.ceil(inst.length/RUN));}
    let n=0;
    for(let i=0;i<inst.length;i++){
      if(!inst[i].visible||!inst[i].active)continue;
      const g=inst[i].geometryIndex;
      list.ids[n]=i;list.geo[n]=g;list.kind[n++]=Math.floor(sway.getX(info[g].vertexStart)*.5+.001);
    }
    list.n=n;
    const m=mesh._matricesTexture.image.data,S=spheres(),R=list.runs;
    for(let a=0,o=0;a<n;a+=RUN,o+=10){
      for(let k=0;k<5;k++){R[o+2*k]=Infinity;R[o+2*k+1]=-Infinity;}
      for(let p=a;p<Math.min(n,a+RUN);p++){
        const i=list.ids[p],r=S[4*i+3];
        for(let k=0;k<5;k++){
          const c=k<2?m[16*i+(k?14:12)]:S[4*i+k-2],e=k<2?0:r;
          if(c-e<R[o+2*k])R[o+2*k]=c-e;
          if(c+e>R[o+2*k+1])R[o+2*k+1]=c+e;
        }
      }
    }
  };
  return list;
}

const clip=new T.Matrix4(),frustum=new T.Frustum(),planes=new Float64Array(24),ring=new Float64Array(16);
function bandCulling(mesh,reach,lod,proxyOf,big,chunk){
  const base=mesh.onBeforeRender.bind(mesh);
  const fullReach=BANDS[chunk.kind][0][3];
  const bounds=reach?trackBounds(mesh):null;
  const plants=reach?plantList(mesh,()=>bounds.spheres):null;
  let calls=0,triangles=0;
  mesh.onAfterRender=renderer=>{
    const r=renderer.info.render;
    lod.counts.calls+=r.calls-calls;lod.counts.triangles+=r.triangles-triangles;
  };
  mesh.onAfterShadow=renderer=>{
    const r=renderer.info.render;
    lod.counts.shadowCalls+=r.calls-calls;lod.counts.shadowTriangles+=r.triangles-triangles;
  };
  mesh.onBeforeRender=(renderer,scene,camera,geometry,material,group)=>{
    lod.renderer=renderer;
    drawRenderer=renderer;
    if(!lod.autoWarm&&scene?.isScene){
      // Compile every remaining variant and upload every batch right after
      // the first frame, before it is shown (see warmFlora).
      lod.autoWarm=true;
      queueMicrotask(()=>warmFlora(renderer,scene,camera));
    }
    calls=renderer.info.render.calls;triangles=renderer.info.render.triangles;
    const shadow=camera.isOrthographicCamera;
    if(mesh.userData.warm||(!shadow&&chunk.shadowOnly)){
      mesh._multiDrawCount=0;mesh._visibilityChanged=true;return;
    }
    // Far cards already reuse a single static list in Three.
    if(!reach||(!shadow&&!camera.isPerspectiveCamera))return base(renderer,scene,camera,geometry,material,group);

    mesh._multiDrawCount=0;
    const w=camera.matrixWorld.elements,bands=liveBands.get(mesh.material);
    let cx=w[12],cz=w[14],wide=false,r2;
    clip.copy(camera.projectionMatrix);
    if(shadow){
      const half=(camera.right-camera.left)/(2*camera.zoom);
      wide=half>SHADOW.wide;
      // Where the light's axis meets the ground near the viewer.
      const dl=Math.hypot(w[8],w[9],w[10])||1,dy=-w[9]/dl;
      const t=dy<-1e-3?(lod.eye.y-2-w[13])/dy:0;
      cx-=w[8]/dl*t;cz-=w[10]/dl*t;
      const R=half*1.42+SHADOW.margin;
      r2=R*R;
    }else{
      const n=camera.near,f=Math.min(camera.far,reach),e=clip.elements;
      e[10]=-(f+n)/(f-n);e[14]=-2*f*n/(f-n);
      const R=(bands?bands[0].w:fullReach)+.1; // trees have the longest reach
      r2=R*R;
    }
    if(distanceXZ2(bounds.trunks,cx,cz)>r2)return;
    frustum.setFromProjectionMatrix(clip.multiply(camera.matrixWorldInverse).multiply(mesh.matrixWorld),renderer.coordinateSystem);
    if(!frustum.intersectsBox(bounds.crowns))return;

    // Unsorted BatchedMesh list, in instance order. Reject by the live
    // fade or cascade window before doing any per-plant frustum work.
    const m=mesh._matricesTexture.image.data,ind=mesh._indirectTexture.image.data;
    const starts=mesh._multiDrawStarts,counts=mesh._multiDrawCounts,S=bounds.spheres;
    const bytes=geometry.index.array.BYTES_PER_ELEMENT,info=mesh._geometryInfo;
    if(plants.stale)plants.refresh();
    const {n:total,ids,geo,kind,runs}=plants,wy=w[13];
    for(let k=0;k<6;k++){
      const {normal,constant}=frustum.planes[k];
      planes[4*k]=normal.x;planes[4*k+1]=normal.y;planes[4*k+2]=normal.z;planes[4*k+3]=constant;
    }
    // Squared inner and outer edge of each class's band, a little wide.
    if(!shadow&&bands)for(let k=0;k<bands.length;k++){
      const lo=bands[k].x-.1,hi=bands[k].w+.1;
      ring[2*k]=lo>0?lo*lo:-1;ring[2*k+1]=hi*hi;
    }
    let kept=0,changed=false;
    runs:for(let a=0,o=0;a<total;a+=RUN,o+=10){
     const ex=Math.max(runs[o]-cx,0,cx-runs[o+1]),ez=Math.max(runs[o+2]-cz,0,cz-runs[o+3]);
     if(ex*ex+ez*ez>r2)continue;
     for(let k=0;k<24;k+=4){
      const nx=planes[k],ny=planes[k+1],nz=planes[k+2];
      if(nx*runs[nx>0?o+5:o+4]+ny*runs[ny>0?o+7:o+6]+nz*runs[nz>0?o+9:o+8]+planes[k+3]<-1e-6)continue runs;
     }
     plants:for(let p=a,end=Math.min(total,a+RUN);p<end;p++){
      const i=ids[p],gi=geo[p],j=i*16,dx=m[j+12]-cx,dz=m[j+14]-cz;
      if(shadow){
        if(proxyOf[gi]<0||(wide&&!big[gi])||dx*dx+dz*dz>r2)continue;
      }else{
        const dy=m[j+13]-wy,d2=dx*dx+dy*dy+dz*dz;
        if(d2>r2)continue;
        if(bands&&(d2>ring[2*kind[p]+1]||d2<ring[2*kind[p]]))continue;
      }
      const x=S[4*i],y=S[4*i+1],z=S[4*i+2],r=S[4*i+3];
      for(let k=0;k<24;k+=4)if(planes[k]*x+planes[k+1]*y+planes[k+2]*z+planes[k+3]< -r)continue plants;
      const g=info[shadow?proxyOf[gi]:gi];
      if(ind[kept]!==i){ind[kept]=i;changed=true;}
      starts[kept]=g.start*bytes;counts[kept]=g.count;kept++;
     }
    }
    mesh._multiDrawCount=kept;
    // Re-send the instance list only when it changed (most passes repeat it).
    if(changed||mesh._indirectTexture.version===0)mesh._indirectTexture.needsUpdate=true;
    mesh._visibilityChanged=false;
  };
}

// Soft dark contact patch on the ground under each tree: ambient occlusion
// where the crown hides the sky, so trunks sit in the ground beyond the
// shadow map's reach. One instanced draw for every tree in a FloraLOD,
// faded out by 90 m. Each quad lies in the ground plane under its tree.
const BLOB_VERTEX=`
attribute float blobStrength;
varying vec2 vBlob;varying float vBlobK;
void main(){
  vBlob=position.xz;
  vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
  vec3 o=(modelMatrix*instanceMatrix[3]).xyz;
  vBlobK=blobStrength*(1.-smoothstep(60.,90.,distance(o,cameraPosition)));
  gl_Position=projectionMatrix*viewMatrix*w;
  if(vBlobK<.003)gl_Position=vec4(0.,0.,-2.,1.);
}`;
const BLOB_FRAGMENT=`
varying vec2 vBlob;varying float vBlobK;
void main(){
  float r=length(vBlob);
  float k=vBlobK*(1.-smoothstep(.15,1.,r));
  gl_FragColor=vec4(vec3(1.-k),1.);
}`;
function contactBlobs(plants){
  const trees=plants.filter(p=>lib0()[p.kind][p.v].cls===0&&!p.hinter&&!p.midOnly);
  if(!trees.length)return null;
  const g=new T.PlaneGeometry(2,2,1,1).rotateX(-Math.PI/2);
  const mat=new T.ShaderMaterial({name:'Flora contact',vertexShader:BLOB_VERTEX,fragmentShader:BLOB_FRAGMENT,
    transparent:true,depthWrite:false,blending:T.MultiplyBlending,premultipliedAlpha:true,toneMapped:false,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4,fog:false});
  const mesh=new T.InstancedMesh(g,mat,trees.length);
  const strength=new Float32Array(trees.length);
  const m=new T.Matrix4(),q=new T.Quaternion(),up=new V3(0,1,0),n=new V3();
  trees.forEach((p,k)=>{
    instances(p).push([mesh,k,'blob']);
    const [gx,gz]=p.gn??[0,0];
    n.set(-gx,1,-gz).normalize();
    q.setFromUnitVectors(up,n);
    const rad=Math.max(1.2,p.r*.6);
    const gy=groundAt(p.x,p.z);
    m.compose(new V3(p.x,(gy>-1?gy:p.y+.12)+.06,p.z),q,new V3(rad,1,rad));
    mesh.setMatrixAt(k,m);
    strength[k]=p.kind==='cypress'||p.kind==='date'||p.kind==='fan'?.3:.42;
  });
  g.setAttribute('blobStrength',new T.InstancedBufferAttribute(strength,1));
  mesh.name='Flora contact';
  mesh.frustumCulled=false;
  mesh.castShadow=mesh.receiveShadow=false;
  mesh.userData.ownShading=true;
  mesh.renderOrder=-1;
  return mesh;
}
const lib0=()=>floraLibrary();

// Per-band triangle counts per instance, for budgets.
export function floraTriangles(p){
  const item=floraLibrary()[p.kind][p.v];
  return {near:item.near.triangles,mid:item.mid.triangles,far:item.far?item.far.triangles:0};
}

// The batch instances drawing a plant, kept off the enumerable fields so a
// plant list still serialises.
function instances(p){
  if(!p.refs)Object.defineProperty(p,'refs',{value:[],enumerable:false,writable:true});
  return p.refs;
}
// Shared materials and per-band geometry, built once per page. Each band's
// species variants live in one template BatchedMesh; every route chunk's
// batch reuses its geometry buffers, so the GPU holds one copy per band and
// a chunk coming into view uploads only its small matrix and colour tables.
let shared=null;
function sharedAssets(){
  if(shared)return shared;
  const lib=floraLibrary(),map=buildTexture();
  const mats={near:floraMaterial(map,BANDS.near,false),mid:floraMaterial(map,BANDS.mid,false),far:floraMaterial(map,BANDS.far,true),
    hinter:floraMaterial(map,BANDS.hinter,true),omid:floraMaterial(map,BANDS.omid,false)};
  const geos={near:new Map(),mid:new Map(),far:new Map()};
  const list=[],built=new Map();
  const geometry=s=>{if(!built.has(s))built.set(s,s.geometry());return built.get(s);};
  for(const band of ['near','mid','far'])
    for(const [kind,items] of Object.entries(lib))items.forEach((item,v)=>{
      const s=item[band];
      if(s&&s.triangles)list.push([band,kind+v,geometry(s)]);
    });
  let verts=0,index=0;
  for(const [,,g] of list){verts+=g.attributes.position.count;index+=g.index.count;}
  // All bands in one buffer, so a near plant can cast its shadow with its
  // middle-band geometry under the same instance matrix.
  const template=new T.BatchedMesh(1,verts,index,mats.near);
  const placed=new Map();
  for(const [band,id,g] of list){
    if(!placed.has(g))placed.set(g,template.addGeometry(g));
    geos[band].set(id,placed.get(g));
  }
  const shadowProxy=new Int32Array(template._geometryCount).fill(-1);
  // Low mats and cushions cast none: the ground beside them is as dark as
  // their shadow, and they would double the triangles of the near cascade.
  for(const [id,g] of geos.near)if(geos.mid.has(id)&&!/^(thicket|cushion)/.test(id))shadowProxy[g]=geos.mid.get(id);
  // Near geometries big enough to cast into the far cascade.
  const shadowBig=new Uint8Array(template._geometryCount);
  for(const [kind,items] of Object.entries(lib))items.forEach((item,v)=>{
    const g=geos.near.get(kind+v);
    if(g!==undefined)shadowBig[g]=item.radius>=SHADOW.minRadius?1:0;
  });
  const templates={near:template,mid:template,omid:template,far:template,hinter:template};
  shared={lib,map,geos,templates,shadowProxy,shadowBig,mats,depth:depthMaterial(map)};
  return shared;
}
// A batch for `count` instances that draws from a band template's buffers.
function sharedBatch(template,count,material){
  const mesh=new T.BatchedMesh(count,1,1,material);
  mesh.geometry.dispose();
  mesh.geometry=template.geometry;
  mesh._geometryInfo=template._geometryInfo;
  mesh._geometryCount=template._geometryCount;
  mesh._geometryInitialized=true;
  mesh._maxVertexCount=template._maxVertexCount;mesh._maxIndexCount=template._maxIndexCount;
  mesh._nextVertexStart=template._nextVertexStart;mesh._nextIndexStart=template._nextIndexStart;
  return mesh;
}

// Species and variant counts, for other lanes that plant with plantFlora
// (Tools/start-camera.js reads the trunk sizes).
export function floraKinds(){
  return Object.fromEntries(Object.entries(floraLibrary()).map(([k,l])=>[k,{
    variants:l.length,cls:['tree','shrub','grass'][l[0].cls],
    height:l.map(x=>+x.height.toFixed(2)),radius:l.map(x=>+x.radius.toFixed(2))}]));
}

// Batch any list of plants with the same materials, bands, wind and LOD as
// the route vegetation, and add them to `group` as one FloraLOD.
// Each plant: {kind, x, y, z} and optionally v (variant), s (scale),
// sy (height scale), yaw, lean, tilt (lean direction), tint [r,g,b],
// i (route station index, groups plants into route chunks).
// Plants without i are grouped on a 300 m world grid. Placement clearance
// is the caller's job; floraSite(course) gives road and building distances.
export function plantFlora(group,plants,name='Flora'){
  plants=clearOfRails(plants);
  const lod=new FloraLOD([]);
  lod.name=name;
  lod.plants=plants;
  addBatches(lod,plants);
  const blobs=contactBlobs(plants);
  if(blobs)lod.add(blobs);
  group.add(lod);
  return lod;
}

function addBatches(lod,plants){
  const {lib,geos,templates,shadowProxy,shadowBig,mats,depth}=sharedAssets();
  const groups=new Map();
  for(const p of plants){
    p.v=(p.v??0)%lib[p.kind].length;p.s??=1;p.sy??=p.s;p.yaw??=0;p.lean??=0;p.tilt??=0;
    p.tint??=[1,1,1];p.r??=lib[p.kind][p.v].radius*p.s;
    // Hinterland trees (p.hinter) have only the far impostor, in a band of
    // their own that starts nearer.
    // Trees far out in the corridor (p.midOnly) start at the middle band.
    for(const band of p.hinter?['hinter']:p.midOnly?['omid','hinter']:['near','mid','far']){
      const id=p.kind+p.v,far=band==='far'||band==='hinter';
      if(!geos[far?'far':band==='omid'?'mid':band].has(id))continue;
      const cell=p.i!=null?Math.floor(p.i/(far?HINTER_CHUNK:CHUNK))
        :'g'+Math.floor(p.x/(far?900:300))+','+Math.floor(p.z/(far?900:300));
      const key=band+':'+cell;
      if(!groups.has(key))groups.set(key,{band,items:[]});
      groups.get(key).items.push({p,id});
    }
  }
  const existing=new Map(lod.chunks.map(c=>[c.key,c])),m=new T.Matrix4(),col=new T.Color();
  const reach={near:BANDS.near[0][3]+20,mid:BANDS.mid[0][3]+20,omid:BANDS.omid[0][3]+20,far:BANDS.far[0][3]+30,hinter:BANDS.hinter[0][3]+30};
  for(const [key,{band,items}] of groups){
    const far=band==='far'||band==='hinter';
    const prior=existing.get(key);
    const mesh=prior?.mesh??sharedBatch(templates[band],items.length,mats[band]);
    if(prior)mesh.setInstanceCount(mesh.instanceCount+items.length);
    mesh.name=lod.name+' '+key;
    const box=prior?.box??new T.Box3();
    for(const {p,id} of items){
      const k=mesh.addInstance(geos[far?'far':band==='omid'?'mid':band].get(id));
      instances(p).push([mesh,k]);
      mesh.setMatrixAt(k,matrixOf(p,m));
      mesh.setColorAt(k,col.setRGB(...p.tint));
      const h=lib[p.kind][p.v].height*p.sy,rad=p.r;
      box.expandByPoint(new V3(p.x-rad,p.y,p.z-rad)).expandByPoint(new V3(p.x+rad,p.y+h,p.z+rad));
    }
    mesh.computeBoundingBox();mesh.computeBoundingSphere();
    if(prior)continue;
    mesh.sortObjects=false;
    mesh.perObjectFrustumCulled=!far;
    mesh.castShadow=band==='near';
    mesh.receiveShadow=true;
    mesh.customDepthMaterial=depth;
    mesh.userData.ownShading=true;
    const lo=band==='near'?-1:Math.min(...BANDS[band].map(b=>b[0]))-5;
    const hi=Math.max(...BANDS[band].map(b=>b[3]<1e5?b[3]:0))+5;
    const chunk={key,mesh,box,band:[lo,hi],kind:band,shadowOnly:false};
    mesh.userData.chunk=chunk;
    bandCulling(mesh,far?0:reach[band],lod,shadowProxy,shadowBig,chunk);
    groupDraws(mesh);
    lod.chunks.push(chunk);
    lod.add(mesh);
  }
}

// The course, gardens, dressing and slice build independently. Once all
// placements are final, append their instances to matching course batches
// before quality.js indexes the meshes. Keep each source's plant list for
// camera and relief queries, and mutate refs in place for existing colliders.
// Street planting has its own route-wide batches and opts out of contacts.
function poolCourseBatches(road,lods){
  const course=lods.find(l=>l.parent===road&&l.name==='Flora');
  if(!course)return;
  const layers=lods.filter(l=>l.parent===road&&l.getObjectByName('Flora contact'));
  if(layers.length<2||!layers.includes(course))return;
  const extra=[];
  for(const layer of layers){
    const contact=layer.getObjectByName('Flora contact');
    layer.remove(contact);
    for(const p of layer.plants){
      const refs=p.refs;
      for(let j=refs.length-1;j>=0;j--){
        const mesh=refs[j][0];
        if(mesh===contact||(layer!==course&&mesh.parent===layer))refs.splice(j,1);
      }
      if(layer!==course)extra.push(p);
    }
    if(layer!==course){
      for(const chunk of layer.chunks)layer.remove(chunk.mesh);
      layer.chunks.length=0;
    }
  }
  addBatches(course,extra);
  course.add(contactBlobs([...course.plants,...extra]));
}

// ---------------------------------------------------------------- settling
// The dressing (houses, walls, parked cars, boats, tanks, olive groves), the
// hills lane's outcrops and the props are built after the vegetation and do
// not see it, so a trunk can end up inside a wall or a rock with only its
// crown showing. Round 3: before the first frame, hide every plant whose
// trunk stands inside one of them. Runs once per FloraLOD, on its first
// update or from warmFlora(); the lead may also call it right after
// courseDressing(). Returns {checked, hidden, reasons}.
export function floraObstacles(road,plants=null){return drain(floraObstacleSteps(road,plants));}
// Run a step generator to its end in one go (tests, and callers outside the load).
function drain(steps){for(;;){const r=steps.next();if(r.done)return r.value;}}
// floraObstacles in steps: it yields about every few milliseconds of work so
// the load (Tools/play.js runSliced) keeps each task under its 8 ms budget.
export function* floraObstacleSteps(road,plants=null){
  // 8 m tiles with a plant in or near them: solid geometry elsewhere is skipped.
  let near=null;
  if(plants){
    near=new Set();
    for(const p of plants)for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)
      near.add((Math.floor((p.x+a*2)/8))*65536+Math.floor((p.z+b*2)/8));
  }
  const L=road.userData?.dressing,R=road.userData?.relief;
  // Round things: [x, z, radius, top or Infinity, kind].
  const round=new Map(),key=(x,z)=>Math.floor(x/16)*65536+Math.floor(z/16);
  // Filed in every 16 m cell within its radius plus a trunk's reach (round
  // 4: a thin pole just across a cell edge from a trunk was missed).
  const put=(x,z,rad,top,kind)=>{
    for(let a=Math.floor((x-rad-1)/16);a<=Math.floor((x+rad+1)/16);a++)
      for(let b=Math.floor((z-rad-1)/16);b<=Math.floor((z+rad+1)/16);b++){
        const k=a*65536+b;if(!round.has(k))round.set(k,[]);round.get(k).push([x,z,rad,top,kind]);
      }
  };
  for(const it of L?.items??[]){
    const [kind,x,z,rad]=it;
    if(kind==='carpark'||kind==='seawall'||kind==='wall')continue;   // pads and walls: see the raster below
    put(x,z,rad,Infinity,kind);
  }
  for(const o of L?.olives??[])put(o[0],o[2],1.1*o[3],Infinity,'olive grove');
  for(const o of R?.outcrops??[])put(o.x,o.z,.55*Math.max(o.L,o.D),o.top,'outcrop');
  // Solid dressing and town meshes (walls, houses, sheds, retaining and
  // sea walls, lot plinths), rasterised at 1 m: the lowest and highest
  // point of the triangles over each cell, so balconies and awnings
  // overhead do not count, but anything rising from the ground does.
  const lowest=new Map(),tall=new Map(),tk=(i,k)=>i*131072+k;
  const solids=[];
  road.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh&&!o.isBatchedMesh&&/^Dressing props|^Riviera buildings/.test(o.name))solids.push(o);});
  let work=0;
  for(const o of solids){
    const pa=o.geometry.attributes.position;if(!pa)continue;
    o.updateWorldMatrix(true,false);
    const e=o.matrixWorld.elements,p=pa.array,st=pa.itemSize,idx=o.geometry.index?.array,n=idx?idx.length:pa.count;
    // Each triangle is sampled at about 0.6 m, not filled by its bounding
    // box: a diagonal facade's box would cover the pavement in front of it.
    const v=new Float64Array(9);
    const mark=(x,y,z)=>{
      const c=tk(Math.floor(x),Math.floor(z)),h=tall.get(c),l=lowest.get(c);
      if(h===undefined||y>h)tall.set(c,y);
      if(l===undefined||y<l)lowest.set(c,y);
    };
    for(let t=0;t<n;t+=3){
      if(++work>=4096){work=0;yield;}
      for(let q=0;q<3;q++){
        const j=(idx?idx[t+q]:t+q)*st,px=p[j],py=p[j+1],pz=p[j+2];
        v[q*3]=e[0]*px+e[4]*py+e[8]*pz+e[12];v[q*3+1]=e[1]*px+e[5]*py+e[9]*pz+e[13];v[q*3+2]=e[2]*px+e[6]*py+e[10]*pz+e[14];
      }
      const span=Math.max(Math.abs(v[0]-v[3]),Math.abs(v[0]-v[6]),Math.abs(v[3]-v[6]),Math.abs(v[2]-v[5]),Math.abs(v[2]-v[8]),Math.abs(v[5]-v[8]),
        Math.abs(v[1]-v[4]),Math.abs(v[1]-v[7]),Math.abs(v[4]-v[7]));
      if(span>60)continue;
      if(near){
        let hit=false;
        const x0=Math.floor(Math.min(v[0],v[3],v[6])/8),x1=Math.floor(Math.max(v[0],v[3],v[6])/8);
        const z0=Math.floor(Math.min(v[2],v[5],v[8])/8),z1=Math.floor(Math.max(v[2],v[5],v[8])/8);
        for(let a=x0;a<=x1&&!hit;a++)for(let b=z0;b<=z1;b++)if(near.has(a*65536+b)){hit=true;break;}
        if(!hit)continue;
      }
      const m=Math.max(1,Math.ceil(span/.6));
      work+=(m+1)*(m+2)/8;
      for(let a=0;a<=m;a++)for(let b=0;a+b<=m;b++){
        const u=a/m,w=b/m,o=1-u-w;
        mark(v[0]*o+v[3]*u+v[6]*w,v[1]*o+v[4]*u+v[7]*w,v[2]*o+v[5]*u+v[8]*w);
      }
    }
  }
  yield;
  // Ground overlays draped over the terrain after the plants: dressing
  // paving, fields, yards, side roads and pads, and the road's junction
  // mouths and lay-bys. The dressing attribute's z is the pattern
  // (Tools/course-dressing.js): 1 paving, 4 furrowed field, 6 asphalt,
  // 7 gravel and dirt, 0 plain.
  const flats=new Map(),fk=(x,z)=>Math.floor(x/4)*65536+Math.floor(z/4);
  const overlays=[];
  road.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh&&/^Dressing ground|^Course mouths and lay-bys/.test(o.name))overlays.push(o);});
  for(const o of overlays){
    const pa=o.geometry.attributes.position;if(!pa)continue;
    const dr=o.geometry.attributes.dressing,mouth=/^Course/.test(o.name);
    o.updateWorldMatrix(true,false);
    const e=o.matrixWorld.elements,p=pa.array,st=pa.itemSize,idx=o.geometry.index?.array,n=idx?idx.length:pa.count;
    for(let t=0;t<n;t+=3){
      if(++work>=4096){work=0;yield;}
      const tri=new Float64Array(9);
      for(let q=0;q<3;q++){
        const j=(idx?idx[t+q]:t+q),k=j*st,px=p[k],py=p[k+1],pz=p[k+2];
        tri[q*3]=e[0]*px+e[4]*py+e[8]*pz+e[12];tri[q*3+1]=e[1]*px+e[5]*py+e[9]*pz+e[13];tri[q*3+2]=e[2]*px+e[6]*py+e[10]*pz+e[14];
      }
      const pat=mouth?6:dr?Math.round(dr.getZ(idx?idx[t]:t)):0;
      const x0=Math.min(tri[0],tri[3],tri[6]),x1=Math.max(tri[0],tri[3],tri[6]),z0=Math.min(tri[2],tri[5],tri[8]),z1=Math.max(tri[2],tri[5],tri[8]);
      if(x1-x0>200||z1-z0>200)continue;
      for(let a=Math.floor(x0/4);a<=Math.floor(x1/4);a++)for(let b=Math.floor(z0/4);b<=Math.floor(z1/4);b++){
        const k=a*65536+b;if(!flats.has(k))flats.set(k,[]);flats.get(k).push([tri,pat]);
      }
    }
  }
  const overlayAt=(x,z)=>{
    for(const [t,pat] of flats.get(fk(x,z))??[]){
      const bx=t[3]-t[0],bz=t[5]-t[2],cx=t[6]-t[0],cz=t[8]-t[2],det=bx*cz-bz*cx;
      if(Math.abs(det)<1e-9)continue;
      const u=x-t[0],w=z-t[2],r=(u*cz-w*cx)/det,q=(w*bx-u*bz)/det;
      if(r>=-1e-6&&q>=-1e-6&&r+q<=1+1e-6)return [pat,t[1]+(t[4]-t[1])*r+(t[7]-t[1])*q];
    }
    return null;
  };
  // The reason a plant cannot stand where it is, or null.
  return p=>{
    const over=overlayAt(p.x,p.z);
    if(over){
      // Street trees and palms stand in paving, olives in fields (groves),
      // dry grass on fallow ground and dirt; nothing on asphalt.
      const [pat,top]=over;
      const ok=pat===1?p.cls===0:pat===4||pat===0?p.kind==='olive':pat===7?p.kind==='olive'||p.cls===2:false;
      if(!ok)return pat===1?'paving':pat===4||pat===0?'field':pat===7?'dirt pad, yard, track or fallow':'asphalt';
      if(top-p.y>(p.cls===0?.9:.5))return 'sunk under an overlay';
    }
    const trunk=p.cls===0?Math.max(.3,.32*p.s):p.cls===1?.25:.1;
    for(const [x,z,rad,top,kind] of round.get(key(p.x,p.z))??[]){
      if(Math.hypot(p.x-x,p.z-z)>=rad+trunk)continue;
      if(kind==='olive grove'&&p.cls!==0)continue;   // shrubs and grass under a grove olive
      if(top<p.y+.3)continue;                         // a low slab the trunk stands on
      return kind;
    }
    let solid=false;
    for(let i=Math.floor(p.x-trunk);i<=Math.floor(p.x+trunk);i++)
      for(let k=Math.floor(p.z-trunk);k<=Math.floor(p.z+trunk);k++){
        const c=tk(i,k),h=tall.get(c);
        if(h!==undefined&&h>p.y+(p.cls===2?.35:.6)&&lowest.get(c)<p.y+1.2)solid=true;
      }
    if(!solid)return null;
    // A low flat plinth, terrace or lot fill under the whole crown
    // footprint: stand the plant on it instead of hiding it.
    let lo=Infinity,hi=-Infinity;
    for(let i=Math.floor(p.x-1.5);i<=Math.floor(p.x+1.5);i++)
      for(let k=Math.floor(p.z-1.5);k<=Math.floor(p.z+1.5);k++){
        const h=tall.get(tk(i,k));
        if(h===undefined){lo=-Infinity;continue;}
        lo=Math.min(lo,h);hi=Math.max(hi,h);
      }
    if(hi-lo<.35&&hi-p.y<2.6)return {lift:hi};
    return 'wall or building';
  };
}
export function settleFlora(road){return drain(settleFloraSteps(road));}
// settleFlora in steps for the load (Tools/play.js runSliced).
export function* settleFloraSteps(road){
  const lods=[];
  road.traverse(o=>{if(o instanceof FloraLOD&&!o.settled)lods.push(o);});
  const result={checked:0,hidden:0,reasons:{},ms:0};
  if(!lods.length)return result;
  const t0=performance.now();
  poolCourseBatches(road,lods);
  yield;
  // Which plants to hide or lift is worked out at pack time (Tools/bake.js).
  const plants=lods.flatMap(l=>l.plants??[]),zero=new T.Matrix4().makeScale(0,0,0);
  // They are used only for exactly these plants, to the centimetre.
  const print=fingerprint(plants.map(p=>[Math.round(p.x*100),Math.round(p.y*100),Math.round(p.z*100),p.cls]));
  const {moved}=yield* bakedSteps('flora-settle-'+plants.length,function*(){
    const blocked=yield* floraObstacleSteps(road,plants),moved=[];
    for(let i=0;i<plants.length;i++){
      if(i%2048===2047)yield;
      const why=blocked(plants[i]);
      if(why)moved.push(why.lift===undefined?{i,why}:{i,why:'',lift:why.lift});
    }
    return {print,moved};
  },{use:v=>v.print===print});
  const verdicts=new Map(moved.map(m=>[plants[m.i],m]));
  for(const lod of lods){
    lod.settled=true;
    for(const p of lod.plants??[]){
      if(++result.checked%2048===0)yield;
      const verdict=verdicts.get(p);
      if(!verdict)continue;
      const {why,lift}=verdict;
      if(lift!==undefined){
        // Raise every band (and the contact patch) onto the plinth.
        const dy=lift-p.y+.04;p.y+=dy;p.lifted=+dy.toFixed(2);
        result.lifted=(result.lifted||0)+1;
        const m=matrixOf(p),b=new T.Matrix4();
        for(const [mesh,k,blob] of p.refs??[]){
          if(blob){mesh.getMatrixAt(k,b);b.elements[13]+=dy;mesh.setMatrixAt(k,b);mesh.instanceMatrix.needsUpdate=true;}
          else mesh.setMatrixAt(k,m);
        }
        continue;
      }
      p.hidden=why;result.hidden++;result.reasons[why]=(result.reasons[why]||0)+1;
      for(const [mesh,k,blob] of p.refs??[]){
        if(blob){mesh.setMatrixAt(k,zero);mesh.instanceMatrix.needsUpdate=true;}
        else mesh.setVisibleAt(k,false);
      }
    }
  }
  result.ms=Math.round(performance.now()-t0);
  if(typeof window!=='undefined')window.__floraSettled=result;
  return result;
}

export function courseFlora(road,course){
  const site=floraSite(course);
  rails={site,points:course.points,barriers:roadsideBarriers(course,site,/^guard_rail$/)};
  const lod=plantFlora(road,floraPlan(course));
  if(typeof window!=='undefined')window.__flora=lod;
  return lod;
}
