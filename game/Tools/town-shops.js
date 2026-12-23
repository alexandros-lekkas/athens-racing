import {groundAt} from './course-terrain.js';
import {PART,SIGN,MORE,FLOOR,stoneUV} from './town-facades.js';
import {lotWalls} from './town-ground.js';
import {random,hash,lin,scale,WHITE,STEEL,WARM,NONE,SIGNLIGHT,add,mul,inside} from './town-kit.js';
import {person,tableSet,parasol,menuBoard,fridge,potPlant,stringLights,pergola,scooter,PAINT} from './town-props.js';

// Seafront commerce with no two neighbours alike: each shop gets a trade,
// a sign, a canopy type and colour different from the shops either side,
// and pavement life to match (tables and chairs, parasols, menu boards,
// ice-cream fridges, pots, string lights, scooters).

// Trade -> sign (sheet B `sign*` or sheet C `more*`), shop bay, furniture.
const TRADES={
  taverna:{sign:'sign'+SIGN.taverna,bay:'shopCafe',tables:'cloth',lights:true},
  cafe:{sign:'sign'+SIGN.cafe,bay:'shopCafe',tables:'plain',lights:false},
  fish:{sign:'sign'+SIGN.fish,bay:'shopCafe',tables:'cloth',lights:true},
  pharmacy:{sign:'sign'+SIGN.pharmacy,bay:'shopGlass',tables:null},
  market:{sign:'sign'+SIGN.market,bay:'shopMarket',tables:null,fridge:true},
  bar:{sign:'sign'+SIGN.bar,bay:'shopCafe',tables:'plain',lights:true},
  ouzeri:{sign:'more'+MORE.ouzeri,bay:'shopCafe',tables:'cloth',lights:true},
  grill:{sign:'more'+MORE.grill,bay:'shopCafe',tables:'plain',lights:false},
  bakery:{sign:'more'+MORE.bakery,bay:'shopBakery',tables:null},
  gelato:{sign:'more'+MORE.gelato,bay:'shopMarket',tables:'plain',fridge:true},
  cafeteria:{sign:'more'+MORE.cafe,bay:'shopCafe',tables:'plain',lights:true},
  pizza:{sign:'more'+MORE.pizza,bay:'shopCafe',tables:'plain'},
  hair:{sign:'more'+MORE.hair,bay:'shopGlass',tables:null},
  estate:{sign:'more'+MORE.estate,bay:'shopGlass',tables:null},
  cocktail:{sign:'more'+MORE.cocktail,bay:'shopCafe',tables:'plain',lights:true},
  patisserie:{sign:'more'+MORE.patisserie,bay:'shopBakery',tables:'plain'},
  rental:{sign:'more'+MORE.rental,bay:'shopGlass',tables:null,scooters:true},
  creperie:{sign:'more'+MORE.creperie,bay:'shopCafe',tables:'plain'},
  kiosk:{sign:'sign'+SIGN.kiosk,bay:null,tables:null,fridge:true},
  super:{sign:'signSuper',bay:'shopMarket',tables:null},
};
const STREET=['taverna','cafe','market','pharmacy','ouzeri','grill','bakery','gelato','cafeteria','pizza','hair','estate',
  'cocktail','patisserie','rental','creperie','taverna','cafe','fish','bar'];
const BEACH=['bar','fish','cafe','cocktail','taverna','cafeteria'];
const CANOPIES=['slope','scallop','flat','pergola','parasols','slope','scallop','flat'];
// Canvas colours: forest green, cream, burgundy, navy, ochre, terracotta,
// olive, slate, sand and white; striped ones use the stripe tile.
const COLOURS=[0x3f5a48,0xe6ddc8,0x6a3a36,0x34435a,0xc39a52,0xa65a3e,0x6f7550,0x5b6168,0xcfbf98,0xf2efe6].map(lin);

const FASCIA=[0xf1eee6,0x2b2a28,0xe3dccb,0xffffff,0x3a4148,0x6b513a].map(lin);

// Give every shop and kiosk its identity, walking the route in order so
// that neighbours differ in trade, canopy and colour.
export function assignShops(list){
  const shops=list.filter(b=>b.family==='shop'||b.family==='kiosk').sort((a,b)=>a.s-b.s);
  const recent={trade:[],canopy:[],col:[]};
  const pick=(rnd,pool,key,avoid)=>{
    for(let k=0;k<20;k++){const v=rnd.pick(pool);if(!recent[key].slice(-avoid).includes(v))return v;}
    return pool.find(v=>!recent[key].slice(-avoid).includes(v))??pool[0];
  };
  for(const b of shops){
    const rnd=random(hash(b.index,b.s,31));
    const trade=b.landmark==='super'?'super':b.family==='kiosk'?'kiosk':pick(rnd,b.beach?BEACH:STREET,'trade',3);
    const canopy=b.family==='kiosk'?'kiosk':trade==='super'?'flat':pick(rnd,CANOPIES,'canopy',2);
    const col=pick(rnd,COLOURS,'col',2);
    const tex=rnd()<.3?'stripe':rnd()<.3?'wide':'canvas';
    recent.trade.push(trade);recent.canopy.push(canopy);recent.col.push(col);
    b.shop={trade,canopy,col,tex,fascia:FASCIA[hash(b.index,61)%FASCIA.length],...TRADES[trade]};
    if(b.shop.bay)b.shopBay=PART[b.shop.bay];
  }
  return shops.length;
}

// Where the street falls away in front of a café its tables stand on a level
// terrace: stone face, white coping, three or four steps down to the pavement.
// Returns, per edge number, how far out the terrace reaches.
function terraces(b,G,far,edges,shopEdges,at){
  const deck=new Map(),top=b.entrance-.1;
  if(!b.town||b.family!=='shop'||b.beach||b.pavilion||!b.shop.tables)return {deck,top};
  for(const e of edges){
    if(!shopEdges.has(e.j)||e.w<2.2||e.party)continue;
    const d=Math.min(4.4,e.gap-5);
    if(d<2.6)continue;
    // The longest stretch of the front where the pavement lies below the terrace.
    const N=Math.max(4,Math.round(e.w/.8)),low=k=>[.05,.3,.6,.85,1].every(v=>{const p=at(e,e.w*k/N,v*d,0);return groundAt(p[0],p[2])<top-.1;});
    let best=null;
    for(let k=0;k<=N;k++)if(low(k)){const a=k;while(k<N&&low(k+1))k++;if(!best||k-a>best[1]-best[0])best=[a,k];}
    if(!best||(best[1]-best[0])*e.w/N<2.2)continue;
    let lo=Infinity;
    for(let k=best[0];k<=best[1];k++){const p=at(e,e.w*k/N,d,0);lo=Math.min(lo,groundAt(p[0],p[2]));}
    if(top-lo<.4||top-lo>2.6)continue;
    deck.set(e.j,{d,a:e.w*best[0]/N,z:e.w*best[1]/N});
  }
  const drop=(p,q)=>{
    // One face of the terrace, from under the ground to the coping.
    const w=Math.hypot(q[0]-p[0],q[2]-p[2]);if(w<.05)return;
    const g=Math.min(groundAt(p[0],p[2]),groundAt(q[0],q[2])),H=top-g+.3,lo=top-H;
    const c=[[p[0],lo,p[2]],[q[0],lo,q[2]],[q[0],top,q[2]],[p[0],top,p[2]]];
    G.quad(c[0],c[1],c[2],c[3],stoneUV(w,H),WHITE);far.quad(c[0],c[1],c[2],c[3],PART.far_stone,WHITE);
    const n=[-(q[2]-p[2])/w,0,(q[0]-p[0])/w];
    G.quad(add([p[0],top+.02,p[2]],mul(n,.06)),add([q[0],top+.02,q[2]],mul(n,.06)),add([q[0],top+.02,q[2]],mul(n,-.24)),add([p[0],top+.02,p[2]],mul(n,-.24)),PART.edge,WHITE);
    if(top-g>=.4)lotWalls.push([p[0],p[2],q[0],q[2],top-g,-.24,.06]);
  };
  for(const e of edges){
    const it=deck.get(e.j);if(!it)continue;
    const {d,a:u0,z:u1}=it;
    const next=edges[(edges.indexOf(e)+1)%edges.length],prev=edges[(edges.indexOf(e)+edges.length-1)%edges.length];
    const A=at(e,u0,0,top),B=at(e,u1,0,top),C=at(e,u1,d,top),D=at(e,u0,d,top);
    for(const M of [G,far])M.quad(D,C,B,A,PART.floor,[.9,.87,.8]);
    drop(D,C);
    const joins=(a,b)=>deck.has(a.j)&&deck.has(b.j)&&deck.get(a.j).z>a.w-.01&&deck.get(b.j).a<.01;
    if(joins(e,next)){
      const N=at(next,0,deck.get(next.j).d,top);
      for(const M of [G,far])M.quad(C,N,B,B,PART.floor,[.9,.87,.8]);
      drop(C,N);
    }else drop(C,B);
    if(!joins(prev,e))drop(A,D);
    // Steps at the end by the lower ground, clear of the tables.
    const g0=at(e,u0+1.2,d+.5,0),g1=at(e,u1-1.2,d+.5,0),a=groundAt(g0[0],g0[2]),c=groundAt(g1[0],g1[2]);
    if(u1-u0<5)continue;
    const u=a>c?u0+1.2:u1-1.2,n=Math.min(6,Math.max(1,Math.ceil((top-Math.max(a,c))/.17)-1));
    for(let k=0;k<n;k++){const h=.09,y=top-(k+1)*(top-Math.max(a,c))/(n+1);
      G.box(at(e,u,d+.16+k*.32,y-h-.2),[e.t[0],0,e.t[1]],.95,h+.2,.16,{side:PART.edge,top:PART.floor},[.93,.91,.86],{back:1,bottom:1});}
  }
  return {deck,top};
}

// Sign, canopy and pavement life on every shop edge.
export function shopFront(b,G,far,edges,shopEdges,plants,props){
  const {family}=b,shop=b.shop,rnd=random(hash(b.index,7,b.s));
  const at=(e,u,v,y)=>[e.p[0]+e.t[0]*u+e.n[0]*v,y,e.p[1]+e.t[1]*u+e.n[1]*v];
  const foot=b.entrance-.2;
  const lotted=p=>b.lot&&inside(p,b.lot)&&!inside(p,b.o);
  const groundY=(x,z)=>lotted([x,z])?b.floor+.03:Math.max(groundAt(x,z)+.08,
    Math.max(groundAt(x+.4,z),groundAt(x-.4,z),groundAt(x,z+.4),groundAt(x,z-.4))+.08);
  let first=true;b.tables=0;
  const {deck,top}=terraces(b,G,far,edges,shopEdges,at);
  // Height of whatever stands `v` out from the wall of edge `e`.
  const stand=(e,v,p)=>{
    const t=deck.get(e.j),u=(p[0]-e.p[0])*e.t[0]+(p[2]-e.p[1])*e.t[1];
    return t&&v<t.d-.1&&u>=t.a&&u<=t.z?top+.01:groundY(p[0],p[2]);
  };
  // The ground under a table and its chairs differs by more than a hand's height.
  const steep=(e,v,p)=>{
    if(stand(e,v,p)===top+.01||lotted([p[0],p[2]]))return false;
    const h=[[0,0],[.8,0],[-.8,0],[0,.8],[0,-.8]].map(([l,w])=>groundAt(p[0]+e.t[0]*l+e.n[0]*w,p[2]+e.t[1]*l+e.n[1]*w));
    return Math.max(...h)-Math.min(...h)>.3;
  };
  for(const e of edges){
    if(!(shopEdges.has(e.j)||family==='kiosk'&&e.road>-.2)||e.w<2.2)continue;
    // The slope covers this side of the shop: no sign or awning sticking out of it.
    if([.2,.5,.8].every(f=>{const p=at(e,f*e.w,.3,0);return groundAt(p[0],p[2])>b.entrance+1.2;}))continue;
    const x=[e.t[0],0,e.t[1]],n=[e.n[0],0,e.n[1]];
    // Sign: the supermarket's is wide; others fit the frontage.
    const big=shop.trade==='super';
    const main=b.town&&family==='shop'&&e.w>5&&!b.beach&&!b.pavilion;
    const sw=Math.min(e.w-.4,big?7.5:main?5.4:4.2),sh=big?.5:main?.4:.32,y=foot+(family==='kiosk'?2.25:FLOOR-(main?.56:.62));
    // A box fascia in the shop's colour runs the whole front, the lit sign on it.
    if(main)for(const B of [G,far])B.box(at(e,e.w/2,.11,y),x,e.w/2-.06,.44,.11,{side:PART.white},shop.fascia,{back:1});
    for(const B of [G,far])B.face(at(e,e.w/2,main?.235:.07,y),n,x,sw/2,sh,PART[shop.sign],WHITE,SIGNLIGHT);
    // Light spill for the lighting lane: a warm source at the shop window.
    (shopFront.spill??=[]).push({x:+at(e,e.w/2,.3,0)[0].toFixed(2),y:+(foot+1.4).toFixed(2),z:+at(e,e.w/2,.3,0)[2].toFixed(2),
      nx:+e.n[0].toFixed(3),nz:+e.n[1].toFixed(3),width:+Math.min(e.w,12).toFixed(1),colour:[1,.62,.32],trade:shop.trade});
    const out=Math.min(family==='kiosk'?1:b.beach?2:2.6,e.gap-1.4);
    if(out<.8)continue;
    const head=foot+(family==='kiosk'?2.6:FLOOR-1),col=shop.col;
    let front=null;   // where string lights hang: [a, b]
    switch(shop.canopy){
      case 'kiosk':
        for(const B of [G,far])B.quad(at(e,.1,out,head-.1),at(e,e.w-.1,out,head-.1),at(e,e.w-.1,0,head),at(e,.1,0,head),PART.white,[.94,.93,.9]);
        break;
      case 'slope':case 'scallop':{
        const drop=.45,uv=PART[shop.tex];
        for(const B of [G,far])B.quad(at(e,.1,out,head-drop),at(e,e.w-.1,out,head-drop),at(e,e.w-.1,0,head),at(e,.1,0,head),uv,col);
        const val=shop.canopy==='scallop'?PART.scallop:uv,vh=shop.canopy==='scallop'?.42:.3;
        for(const B of [G,far])B.quad(at(e,.1,out,head-drop-vh),at(e,e.w-.1,out,head-drop-vh),at(e,e.w-.1,out,head-drop),at(e,.1,out,head-drop),
          shop.canopy==='scallop'?val:[val[0],val[1],val[2],val[1]+(val[3]-val[1])*.3],scale(col,.9));
        for(const u of [.3,e.w-.3])G.box(at(e,u,out-.05,foot+(head-drop-foot)/2),x,.04,(head-drop-foot)/2,.04,{side:PART.white},STEEL,{top:1,bottom:1});
        front=[at(e,.3,out-.05,head-drop-vh-.02),at(e,e.w-.3,out-.05,head-drop-vh-.02)];
        break;}
      case 'flat':{
        // Rigid canopy with a fascia and downlights.
        const fascia=rnd.pick([[.95,.95,.94],[.5,.52,.54],[.62,.5,.38],col]);
        for(const B of [G,far])B.box(at(e,e.w/2,out/2,head+.05),x,e.w/2-.05,.14,out/2,{side:PART.white,top:PART.roof,bottom:PART.ceiling},fascia,{back:1});
        for(let k=0;k<Math.max(1,Math.floor(e.w/2.4));k++)
          G.face(at(e,(k+.5)*e.w/Math.max(1,Math.floor(e.w/2.4)),out*.55,head-.1),[0,-1,0],x,.18,.18,PART.glowPanel,WHITE,WARM);
        break;}
      case 'pergola':{
        const d=Math.min(out+.6,e.gap-1.5,3.4);
        if(d>1.2){
          const m=at(e,e.w/2,d/2,0),c=[m[0],stand(e,d,m),m[2]];
          pergola(G,c,x,e.w/2-.1,d/2,Math.max(2.5,head-c[1]),'cane',[.8,.72,.62]);
          front=[at(e,.2,d-.1,c[1]+2.12),at(e,e.w-.2,d-.1,c[1]+2.12)];
        }
        break;}
      case 'parasols':break;
    }
    // Pavement life in front: tables under the canopy or parasols.
    const reach=Math.min(5,e.gap-1.8);
    const most=b.town?8:6;
    if(shop.tables&&reach>1.6&&b.tables<most){
      const n=Math.max(1,Math.min(3,Math.floor((e.w-.8)/1.9)));
      const rows=reach>3.4&&b.town?2:1;
      for(let r=0;r<rows;r++)for(let k=0;k<n;k++){
        if(rnd()<.2||b.tables>=most)continue;
        b.tables++;
        const u=.9+(e.w-1.8)*(n>1?k/(n-1):.5),v=1.1+r*1.75;
        const p=at(e,u,v,0);p[1]=stand(e,v+.5,p);
        const chairs=rnd()<.5?2:rnd()<.5?3:4,wood=PART[rnd()<.5?'wood':'dark'],shade=shop.canopy==='parasols'&&k%2===0&&rnd.pick([col,[.93,.9,.82],[.9,.86,.74]]);
        // On a bank the chairs would hang in the air: nobody sets a table there.
        if(steep(e,v+.5,p))continue;
        tableSet(G,p,x,chairs,shop.tables==='cloth',wood);
        props.tables++;
        // Somebody at two tables in five, usually a couple.
        const who=hash(b.index,e.j,k,r,9)%10;
        if(who<(b.town?6:4)&&b.gap<60){
          person(G,add(p,mul(x,-.6)),x,who+b.index*3+k,'sit');
          if(who<3||who===5)person(G,add(p,mul(x,.6)),mul(x,-1),who+b.index*5+k+11,'sit');
          props.people=(props.people??0)+(who<3||who===5?2:1);
        }
        if(shade)parasol(G,p,x,1.25,shade);
      }
    }
    if(first){
      first=false;
      // Menu board by the door, pots either side, a fridge or scooters.
      if(shop.tables&&reach>1){const p=at(e,.35,.7,0);p[1]=stand(e,.7,p);menuBoard(G,p,x);}
      if(shop.fridge&&reach>1){const p=at(e,e.w-.8,.6,0);p[1]=stand(e,.6,p);fridge(G,p,x);props.fridges++;}
      if(reach>.9&&family!=='kiosk')for(const u of [.25,e.w-.25]){
        if(shop.fridge&&u>1)continue;
        const p=at(e,u,.35,0);p[1]=stand(e,.35,p);
        potPlant(G,plants,p,b.i,rnd.pick(['oleander','bougainvillea','lentisk']),rnd.range(.35,.5));props.pots++;
      }
      if((shop.scooters||rnd()<.12)&&reach>2.2){
        for(let k=0;k<(shop.scooters?3:1);k++){
          const v=(deck.get(e.j)?.d??reach-1.4)+.8,p=at(e,1+k*.9,v,0);p[1]=groundY(p[0],p[2]);
          scooter(G,p,n,rnd.pick(PAINT));props.scooters++;
        }
      }
    }
    // String lights along the canopy edge of tavernas and bars.
    if(front&&shop.lights&&rnd()<.85){stringLights(G,front[0],front[1],.18);props.stringLights++;}
  }
}

// Hotel: a large lit sign along the road-facing roof parapet and a flat
// entrance canopy.
export function hotelDressing(b,G,far,roofY){
  const e=b.edges.filter(f=>f.w>8).sort((a,c)=>c.road-a.road)[0];
  if(!e)return false;
  const at=(u,v,y)=>[e.p[0]+e.t[0]*u+e.n[0]*v,y,e.p[1]+e.t[1]*u+e.n[1]*v];
  const x=[e.t[0],0,e.t[1]],n=[e.n[0],0,e.n[1]],w=Math.min(e.w-1,8);
  const sign=b.s%200<100?PART.signHotel:PART.signHotelB;
  for(const B of [G,far])B.face(at(e.w/2,.15,roofY+1.45),n,x,w/2,w/8,sign,WHITE,SIGNLIGHT);
  // Two posts holding the sign.
  for(const u of [e.w/2-w/2+.4,e.w/2+w/2-.4])G.box(at(u,.05,roofY+.6),x,.06,.6,.06,{side:PART.white},STEEL,{bottom:1});
  const out=Math.min(3,e.gap-1.6);
  if(out>1.2){
    const y=b.entrance-.2+2.9;
    for(const B of [G,far])B.box(at(e.w/2,out/2,y),x,2.6,.16,out/2,{side:PART.white,top:PART.roof,bottom:PART.ceiling},[.94,.93,.9],{back:1});
    for(const s of [-1,1])G.face(at(e.w/2+s*1.2,out*.5,y-.17),[0,-1,0],x,.2,.2,PART.glowPanel,WHITE,WARM);
  }
  return true;
}

export {NONE,add,mul};
