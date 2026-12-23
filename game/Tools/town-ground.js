import * as T from 'three';
import terrain from '../Content/Terrain.json' with {type:'json'};
import {bakedSteps,fingerprint} from './bake.js';
import {groundAt} from './course-terrain.js';
import {PART,BAY_W,stoneUV} from './town-facades.js';
import {random,hash,lin,scale,WHITE,STEEL,WARM,NONE,add,mul,inside,segDist,signedArea,segmentsCross,norm2} from './town-kit.js';
import {car,scooter,bin,streetLamp,utilityPole,cable,pergola,citrus,PAINT,CAR_KINDS} from './town-props.js';

// The land between the buildings (round 2): every lot gets a finished
// edge to the street, the cut banks along the coast road become planted
// terraces with retaining walls and steps, the gaps between blocks become
// gardens divided by walls, and the side streets get kerbs, pavements,
// lamps, overhead cables and parked cars. Plants are returned as a list
// for plantFlora (Tools/course-flora.js).
//
// Plan cells of 1 m record what occupies the ground: buildings and their
// terraces, banks, streets with their pavements, and the parcel each free
// cell belongs to (the nearest building within reach).

const TOWN=[3900,5650];           // Varkiza, in route metres
const FREE=-9,OCC=-1,BANK=-2,STREET=-3,PLOT=-4;

// In town, forecourts run out over the fading edge of the terrain's
// pavement band to 3 m from the kerb.
const FRONT=3;
const REACH=b=>b.family==='villa'?18:b.family==='shop'?10:16;
// 1 m plan cells keyed as small integers (the route spans about 2.5 by 5.4 km).
const key=(x,z)=>(Math.floor(x)+8192)*16384+Math.floor(z)+8192;

// Signed distance to a polygon (negative inside), with the edges
// precomputed once per polygon since the plan calls it a million times.
const distCache=new WeakMap();
function polygonDistance(x,z,poly){
  let E=distCache.get(poly);
  if(!E){
    const n=poly.length;E=new Float64Array(n*5);
    for(let j=0;j<n;j++){
      const a=poly[j],b=poly[(j+1)%n],dx=b[0]-a[0],dz=b[1]-a[1];
      E.set([a[0],a[1],dx,dz,dx*dx+dz*dz||1],j*5);
    }
    distCache.set(poly,E);
  }
  let best=Infinity,c=false;
  for(let j=0;j<E.length;j+=5){
    const ax=E[j],az=E[j+1],dx=E[j+2],dz=E[j+3];
    let t=((x-ax)*dx+(z-az)*dz)/E[j+4];
    t=t<0?0:t>1?1:t;
    const px=ax+dx*t-x,pz=az+dz*t-z,d=px*px+pz*pz;
    if(d<best)best=d;
    const bz=az+dz;
    if((az>z)!==(bz>z)&&x<dx*(z-az)/dz+ax)c=!c;
  }
  best=Math.sqrt(best);
  return c?-best:best;
}
function bbox(poly,m=0){
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(const [x,z] of poly){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
  return [x0-m,x1+m,z0-m,z1+m];
}
// Highest ground near a point, so drapes never dip under the terrain.
function groundMax(x,z,r=1){
  let g=groundAt(x,z);
  for(const [a,b] of [[r,0],[-r,0],[0,r],[0,-r]])g=Math.max(g,groundAt(x+a,z+b));
  return g;
}

// ------------------------------------------------------------------ plan

// Street and car-park faces baked into the terrain (palette 10 and 2).
function streetFaces(){
  const v=terrain.vertices,out=[];
  for(const f of terrain.batches)for(let j=0;j<f.length;j+=3){
    const a=f[j],b=f[j+1],c=f[j+2],pa=v[a*5+3];
    if((pa===10||pa===2)&&v[b*5+3]===pa&&v[c*5+3]===pa)out.push([a,b,c,pa]);
  }
  return out;
}
const vx=id=>[terrain.vertices[id*5]/100,terrain.vertices[id*5+1]/100,terrain.vertices[id*5+2]/100];

// Run a step generator to its end in one go.
function drain(steps){for(;;){const r=steps.next();if(r.done)return r.value;}}
export function planGround(list,road,course){return drain(planGroundSteps(list,road,course));}
// The buildings a stored plan was laid for: another list lays its own.
const listPrint=list=>fingerprint(list.map(b=>[b.o,b.lot??[],b.gap,REACH(b),b.family==='kiosk'||b.beach?1:0]));
// planGround in steps for the load's 8 ms slices (course-town.js buildTownSteps).
export function* planGroundSteps(list,road,course){
  const cells=new Map();
  const get=(x,z)=>cells.get(key(x,z))??FREE;
  const set=(x,z,v)=>cells.set(key(x,z),v);
  const P=course.points;
  const inTown=i=>i*2>=TOWN[0]&&i*2<TOWN[1];
  // The cells and the streets among them, shipped by the pack (Tools/bake.js) or laid here.
  const [ids,codes,kept]=yield* bakedSteps('town-cells '+listPrint(list),laid);
  if(!cells.size)for(let k=0;k<ids.length;k++)cells.set(ids[k],codes[k]);
  const near=[];
  for(let k=0;k<kept.length;k+=4)near.push([vx(kept[k]),vx(kept[k+1]),vx(kept[k+2]),kept[k+3]]);
  function* laid(){
  // Buildings and their level terraces.
  let n=0;
  for(const b of list){
    if(++n%16===0)yield;
    for(const poly of [b.o,b.lot??b.o]){
      const [x0,x1,z0,z1]=bbox(poly,1);
      for(let x=Math.floor(x0);x<=x1;x++)for(let z=Math.floor(z0);z<=z1;z++)
        if(polygonDistance(x+.5,z+.5,poly)<.7)set(x+.5,z+.5,OCC);
    }
  }
  // Streets and car parks, with a 2 m pavement band around them.
  const faces=streetFaces(),kept=[];
  for(const [a,b,c,pa] of faces){
    if(++n%256===0)yield;
    const A=vx(a),B=vx(b),C=vx(c);
    const cx=(A[0]+B[0]+C[0])/3,cz=(A[2]+B[2]+C[2])/3;
    const r=road(cx,cz,120);
    if(r.gap>130)continue;
    kept.push(a,b,c,pa);
    const tri=[[A[0],A[2]],[B[0],B[2]],[C[0],C[2]]];
    const [x0,x1,z0,z1]=bbox(tri,2.2);
    for(let x=Math.floor(x0);x<=x1;x++)for(let z=Math.floor(z0);z<=z1;z++){
      const d=polygonDistance(x+.5,z+.5,tri);
      if(d<2.2&&get(x+.5,z+.5)!==OCC)set(x+.5,z+.5,STREET);
    }
  }
  return [Int32Array.from(cells.keys()),Int8Array.from(cells.values()),Int32Array.from(kept)];
  }
  // Footprints by 40 m cell, for exact inside tests.
  const feet=new Map(),fk=(x,z)=>Math.floor(x/40)*100000+Math.floor(z/40);
  for(const b of list){
    const [x0,x1,z0,z1]=bbox(b.o,1);
    for(let x=Math.floor(x0/40);x<=x1/40;x++)for(let z=Math.floor(z0/40);z<=z1/40;z++){
      const k=x*100000+z;if(!feet.has(k))feet.set(k,[]);feet.get(k).push(b.o);
    }
  }
  const inFootprint=(x,z,except)=>(feet.get(fk(x,z))??[]).some(o=>o!==except&&polygonDistance(x,z,o)<.25);
  // Coarse 10 m cells within 45 m of a building.
  const nearBuild=new Set();
  for(const b of list){
    const [x0,x1,z0,z1]=bbox(b.o,45);
    for(let x=Math.floor(x0/10);x<=x1/10;x++)for(let z=Math.floor(z0/10);z<=z1/10;z++)nearBuild.add(x*100000+z);
  }
  return {cells,get,set,inTown,streets:near,P,inFootprint,
    nearBuildings:(x,z)=>nearBuild.has(Math.floor(x/10)*100000+Math.floor(z/10))};
}

// --------------------------------------------------------------- banks

// Retaining terraces on the cut banks between the coast road's pavement
// and the lots above it: tiers of stone or rendered walls with planted
// platforms, broken by flights of public steps.
export function banks(plan,road,course,cellAt,plants,report){
  const {P,get,set,inTown}=plan;
  const edge=P.map(p=>Math.max(3.5,p[3]*3.25+p[4])+.48);
  const STEP=2;   // stations between cross-sections (4 m)
  const out={stretches:0,walls:0,stairs:0,samples:[]};
  const rnd=random(4417);
  for(const side of [-1,1]){
    let run=[];
    // A tier may step back at most 1.3 m per section. Where a lot cut into the
    // bank the walls used to swing in behind it as a fan of thin slabs; the
    // slope above the last wall is left to the hillside and its shrubs.
    const flush=()=>{
      for(const step of [1,-1])for(let q=step>0?1:run.length-2;q>=0&&q<run.length;q+=step)
        run[q].end=Math.min(run[q].end,run[q-step].end+1.3);
      let part=[];
      const build=()=>{if(part.length>=2)buildBank(part,side,plan,cellAt,plants,out);part=[];};
      for(const s of run){
        s.prof.length=Math.max(1,Math.min(s.prof.length,Math.floor(s.end-s.d0+1.01)));
        s.top=Math.max(...s.prof);
        if(s.top-s.base<1.1||s.end-s.d0<3){build();continue;}
        part.push(s);
        if(s.cut&&rnd()<.8){
          const d=s.end+rnd.range(1.5,7),[x,z]=s.pt(d);
          if(get(x,z)===FREE)plants.push({kind:rnd.pick(['lentisk','garrigue','oleander','grass','lentisk']),v:s.i,x,y:groundAt(x,z)-.08,z,s:rnd.range(.7,1.2),i:s.i,yaw:rnd()*6.3});
        }
      }
      build();run=[];
    };
    for(let i=Math.round(TOWN[0]/2)-20;i<Math.round(TOWN[1]/2)+20;i+=STEP){
      const a=P[i-1],b=P[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const r=[-(b[1]-a[1])/l*side,(b[0]-a[0])/l*side];   // outward from the road
      const d0=edge[i]+5.7;
      const pt=d=>[P[i][0]+r[0]*d,P[i][1]+r[1]*d];
      const base=groundAt(...pt(d0));
      if(base<.5||!inTown(i)&&!nearBuildings(i,side)){flush();continue;}
      // Walk out until a lot, a street or the top of the bank.
      const prof=[];let end=d0;
      // Below the white apartments at 3900 to 4010 the real slope is a pine
      // wood over one low wall, not tiers of masonry to the hilltop.
      const wood=side<0&&i*2<4010;
      for(let d=d0;d<=d0+(wood?4:15);d+=1){
        const [x,z]=pt(d),c=get(x,z);
        if(c===OCC||c===STREET)break;
        const g=groundAt(x,z);
        if(g<.4)break;
        prof.push(g);end=d;
        if(d>d0+4&&g-base>1&&groundAt(...pt(d+4))-g<.35&&groundAt(...pt(d+8))-g<.7)break;
      }
      const top=Math.max(...prof);
      if(top-base<1.1||end-d0<3){flush();continue;}
      run.push({i,r,d0,end,base,top,prof,pt,ground:base,cut:get(...pt(end+2))===FREE});
    }
    flush();
  }
  pineWood(plan,road,edge,plants,report);
  report.banks=out;
  // Mark the bank in the plan so parcels stop at its top.
  for(const s of out.samples){
    for(let d=s.d0-.5;d<=s.end+.5;d+=.7)for(const u of [-2.2,-1.1,0,1.1,2.2]){
      const t=[-s.r[1],s.r[0]];
      const x=P[s.i][0]+s.r[0]*d+t[0]*u,z=P[s.i][1]+s.r[1]*d+t[1]*u;
      if(get(x,z)===FREE)set(x,z,BANK);
    }
  }
  // Each section's pt() can reach the whole town plan (a million cells): only Node tools keep them.
  if(typeof window!=='undefined')out.samples.length=0;
  function nearBuildings(i,side){return plan.nearRoad?.has(i*2+side)??false;}
}

// Pines and maquis on the slope over the low wall, 3890 to 4010 inland.
function pineWood(plan,road,edge,plants,report){
  const {P,get}=plan,rnd=random(3950);
  let n=0;
  for(let i=1945;i<2005;i++){
    const a=P[i-1],b=P[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]),r=[(b[1]-a[1])/l,-(b[0]-a[0])/l];
    for(let k=0;k<2;k++){
      const d=edge[i]+rnd.range(11,34),x=P[i][0]+r[0]*d,z=P[i][1]+r[1]*d;
      const tree=rnd()<.34&&n<26;
      if(![[0,0],[2.6,0],[-2.6,0],[0,2.6],[0,-2.6]].every(([u,v])=>get(x+u,z+v)===FREE))continue;
      if(tree)n++;
      plants.push({kind:tree?'pine':rnd.pick(['lentisk','garrigue','oleander','lentisk']),v:i+k,x,y:groundAt(x,z)-.12,z,
        s:tree?rnd.range(.6,.95):rnd.range(.8,1.4),i,yaw:rnd()*6.3});
    }
  }
  report.pineWood=n;
}

function buildBank(run,side,plan,cellAt,plants,out){
  const rnd=random(hash(run[0].i,side,77));
  out.stretches++;
  // Tier count for the stretch; levels split each section's rise evenly.
  const rise=Math.max(...run.map(s=>s.top-s.base));
  const n=Math.max(1,Math.min(6,Math.ceil(rise/rnd.range(1.9,2.5))));
  const stone=rnd()<.55,wallUV=stone?PART.wall:PART.parapet;
  const wallCol=stone?WHITE:lin(rnd.pick([0xf4efe2,0xece6d6,0xf7f4ec,0xe6dfcc]));
  for(const s of run){
    s.levels=[];
    for(let k=0;k<=n;k++)s.levels.push(s.base+(s.top+.12-s.base)*k/n+(k?.06:0));
    // Wall k stands where the ground first rises above the level below it.
    s.walls=[];
    for(let k=1;k<=n;k++){
      let w=s.prof.length-1;
      for(let j=0;j<s.prof.length;j++)if(s.prof[j]>s.levels[k-1]-.06+(k===1?.12:0)){w=j;break;}
      s.walls.push(s.d0+Math.max(0,w-.6));
    }
  }
  // Smooth walls along the road, never moving one uphill of its raw place.
  for(let k=0;k<n;k++){
    const raw=run.map(s=>s.walls[k]);
    run.forEach((s,j)=>{
      let sum=0,c=0;
      for(let q=Math.max(0,j-2);q<=Math.min(run.length-1,j+2);q++){sum+=raw[q];c++;}
      s.walls[k]=Math.min(raw[j],sum/c);
    });
  }
  for(const s of run){
    for(let k=0;k<n;k++){
      s.walls[k]=Math.max(s.walls[k],k?s.walls[k-1]+.7:s.d0);
      s.walls[k]=Math.min(s.walls[k],s.end-.2*(n-k));
    }
    // Each platform stands clear of the ground it covers.
    for(let k=0;k<n;k++){
      const a=s.walls[k]+.3,b=k+1<n?s.walls[k+1]:s.end;
      let g=-Infinity;
      for(let d=a;d<=b+.01;d+=.25)g=Math.max(g,groundAt(...s.pt(d)));
      s.levels[k+1]=Math.max(s.levels[k+1],g+.08);
      for(let q=k+2;q<=n;q++)s.levels[q]=Math.max(s.levels[q],s.levels[q-1]+.05);
    }
    out.samples.push(s);
  }
  // Public steps every 40 to 70 m where the bank is tall.
  const stairs=new Set();
  let next=rnd.range(2,5);
  for(let j=1;j+1<run.length;j++){
    if(j>=next&&run[j].top-run[j].base>1.8){stairs.add(j);next=j+rnd.range(9,15);}
  }
  const at=(s,d,y)=>[s.pt(d)[0],y,s.pt(d)[1]];
  const plantKinds=['oleander','bougainvillea','lentisk','oleander','grass','garrigue','bougainvillea'];
  for(let j=0;j+1<run.length;j++){
    const s=run[j],t=run[j+1];
    const cell=cellAt(s.pt(s.d0)[0],s.pt(s.d0)[1]);
    const G=cell.detail,F=cell.far;
    // Make walls face the road whichever side we are on.
    const face=(B,a0,a1,b0,b1,uv,col)=>side>0?B.quad(a0,b0,b1,a1,uv,col):B.quad(b0,a0,a1,b1,uv,col);
    // Stone walls at true scale (survey 7: the ashlar read 3x too large at
    // 4150). The atlas 'wall' cell holds 5.5 courses in its upper 88% and
    // was stretched over a whole 4 m by 2.5 m section. Tile it in pieces of
    // at most 2 m by 1.55 m: courses about 28 cm, blocks 0.3 to 0.8 m.
    // Near detail only; the far copy keeps one quad.
    const ashlar=(B,a0,a1,b0,b1,uv,col)=>{
      if(!stone)return face(B,a0,a1,b0,b1,uv,col);
      const L=Math.hypot(b0[0]-a0[0],b0[2]-a0[2]),H=Math.max(a1[1]-a0[1],b1[1]-b0[1]);
      const nu=Math.max(1,Math.ceil(L/2-.05)),nv=Math.max(1,Math.ceil(H/1.55-.05));
      const mix3=(p,q,f)=>p.map((x,i)=>x+(q[i]-x)*f);
      const pt=(u,v)=>mix3(mix3(a0,b0,u),mix3(a1,b1,u),v);
      const [u0,v0,u1,v1]=PART.wall,fu=Math.min(1,L/nu/2),fv=Math.min(1,H/nv/1.55);
      const piece=[u0,v1-(v1-v0)*.88*fv,u0+(u1-u0)*fu,v1];
      for(let i=0;i<nu;i++)for(let j=0;j<nv;j++)
        face(B,pt(i/nu,j/nv),pt(i/nu,(j+1)/nv),pt((i+1)/nu,j/nv),pt((i+1)/nu,(j+1)/nv),piece,col);
    };
    // The foot of the bank is solid, steps and all.
    {const a=s.pt(s.walls[0]),b=t.pt(t.walls[0]);lotWalls.push([a[0],a[1],b[0],b[1],Math.max(s.levels[1]-s.base,t.levels[1]-t.base)+.3]);}
    if(stairs.has(j)){
      stair(G,F,s,t,n,at,face,wallUV,wallCol,plants,side);
      out.stairs++;
      continue;
    }
    for(let k=0;k<n;k++){
      const ws=s.walls[k],wt=t.walls[k];
      const lo=k?s.levels[k]:s.base-.4,lot=k?t.levels[k]:t.base-.4;
      const hs=s.levels[k+1],ht=t.levels[k+1];
      const len=Math.hypot(...[0,2].map(q=>at(s,ws,0)[q]-at(t,wt,0)[q]));
      const tile=[wallUV[0],wallUV[1],wallUV[0]+(wallUV[2]-wallUV[0])*Math.min(1,len/(stone?1.2:2)),wallUV[3]];
      // Wall face from the level below (or below the pavement) to this tier,
      // with a 30 cm coping lip above the platform.
      ashlar(G,at(s,ws,lo-.1),at(s,ws,hs+.3),at(t,wt,lot-.1),at(t,wt,ht+.3),tile,wallCol);
      face(F,at(s,ws,lo-.1),at(s,ws,hs+.3),at(t,wt,lot-.1),at(t,wt,ht+.3),tile,wallCol);
      G.quad(...(side>0?[at(s,ws-.04,hs+.3),at(t,wt-.04,ht+.3),at(t,wt+.3,ht+.3),at(s,ws+.3,hs+.3)]:
        [at(t,wt-.04,ht+.3),at(s,ws-.04,hs+.3),at(s,ws+.3,hs+.3),at(t,wt+.3,ht+.3)]),PART.edge,[.95,.94,.92]);
      // Platform to the next wall (or the top of the bank).
      const es=k+1<n?s.walls[k+1]:s.end,et=k+1<n?t.walls[k+1]:t.end;
      if(es-ws>.5||et-wt>.5){
        const dry=rnd.pick(DRY);
        for(const B of [G,F]){
          const uv=PART.rubble;
          const q=[at(s,ws+.3,hs),at(t,wt+.3,ht),at(t,et,ht),at(s,es,hs)];
          if(side>0)B.quad(q[0],q[1],q[2],q[3],uv,dry);else B.quad(q[1],q[0],q[3],q[2],uv,dry);
        }
        // Planting: shrubs along the wall top, a tree on wide platforms.
        if(j%2===0){
          const d=ws+.9+rnd()*.6,p=s.pt(d);
          plants.push({kind:rnd.pick(plantKinds),v:j+k,x:p[0],y:hs,z:p[1],s:rnd.range(.6,1),i:s.i,yaw:rnd()*6.3});
          if((es-ws)>3.2&&rnd()<.35){
            const q=s.pt((ws+es)/2+.5);
            plants.push({kind:rnd.pick(['olive','cypress','olive','date']),v:j,x:q[0],y:hs-.1,z:q[1],s:rnd.range(.6,.85),i:s.i,yaw:rnd()*6.3});
          }
        }
      }
      // Tops of the bank: an end face down to the ground where it stops.
      if(k===n-1){
        const gs=groundAt(...s.pt(s.end+.2)),gt=groundAt(...t.pt(t.end+.2));
        if(hs-gs>.1||ht-gt>.1)face(G,at(s,s.end,Math.min(gs,hs)-.2),at(s,s.end,hs),at(t,t.end,Math.min(gt,ht)-.2),at(t,t.end,ht),tile,wallCol);
      }
    }
    // Close the open ends of the stretch and both sides of each stair.
    for(const [u,ends] of [[s,j===0||stairs.has(j-1)],[t,j+2===run.length||stairs.has(j+1)]])
      if(ends)cheek(G,u,n,at,wallUV,wallCol);
  }
}

// Vertical end of a bank: the profile of its tiers at one cross-section.
function cheek(B,s,n,at,uv,col){
  {const a=s.pt(s.walls[0]),b=s.pt(s.end);lotWalls.push([a[0],a[1],b[0],b[1],s.levels[1]-s.base+.3]);}
  for(let k=0;k<n;k++){
    const a=s.walls[k],b=k+1<n?s.walls[k+1]:s.end,h=s.levels[k+1];
    const ga=groundAt(...s.pt(a)),gb=groundAt(...s.pt(b));
    const l0=Math.min(ga,h)-.2,l1=Math.min(gb,h)-.2;
    if(uv!==PART.wall){B.quad(at(s,a,l0),at(s,b,l1),at(s,b,h+.3),at(s,a,h+.3),uv,col);continue;}
    const m=Math.max(1,Math.ceil((b-a)/BAY_W));
    for(let q=0;q<m;q++){
      const f0=q/m,f1=(q+1)/m,y0=l0+(l1-l0)*f0,y1=l0+(l1-l0)*f1;
      B.quad(at(s,a+(b-a)*f0,y0),at(s,a+(b-a)*f1,y1),at(s,a+(b-a)*f1,h+.3),at(s,a+(b-a)*f0,h+.3),stoneUV((b-a)/m,h+.3-Math.min(y0,y1)),col);
    }
  }
}

// A flight of public steps through every tier, between two cheek walls.
function stair(G,F,s,t,n,at,face,uv,col,plants,side){
  const lerp=(d,f)=>{const p=s.pt(d),q=t.pt(d+(t.d0-s.d0));return [p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f];};
  const d0=s.walls[0]-.1,d1=s.end,y0=s.base,y1=s.levels[n];
  const runLen=Math.max(1,d1-d0),steps=Math.max(4,Math.round((y1-y0)/.17));
  const tread=runLen/steps;
  // Each riser sits at least on the ground under it.
  let y=y0;
  const pave=PART.paving,riser=PART.kerb;
  for(let k=0;k<steps;k++){
    const da=d0+k*tread,db=da+tread;
    const g=Math.max(groundAt(...lerp(da,.25)),groundAt(...lerp(da,.75)),groundAt(...lerp(db,.5)));
    const ny=Math.max(y+(y1-y)/(steps-k),g+.05);
    const P=(d,f,h)=>{const p=lerp(d,f);return [p[0],h,p[1]];};
    const corner=(f0,f1,d,h)=>[P(d,f0,h),P(d,f1,h)];
    const [a,b]=corner(.08,.92,da,y),[c,d]=corner(.08,.92,da,ny),[e,f]=corner(.08,.92,db,ny);
    if(side>0){G.quad(a,b,d,c,riser,WHITE);G.quad(c,d,f,e,pave,[.92,.9,.86]);}
    else{G.quad(b,a,c,d,riser,WHITE);G.quad(d,c,e,f,pave,[.92,.9,.86]);}
    y=ny;
  }
  F.quad(...(()=>{const P=(d,f,h)=>{const p=lerp(d,f);return [p[0],h,p[1]];};
    return side>0?[P(d0,.08,y0),P(d0,.92,y0),P(d1,.92,y1),P(d1,.08,y1)]:[P(d0,.92,y0),P(d0,.08,y0),P(d1,.08,y1),P(d1,.92,y1)];})(),pave,[.92,.9,.86]);
  // Handrail posts at the bottom, a pot at the top.
  const top=lerp(d1-.3,.15);
  plants.push({kind:'oleander',v:s.i,x:top[0],y:y1,z:top[1],s:.55,i:s.i});
}

// ------------------------------------------------------------- parcels

// Parcel of one building: the free ground it is nearest to, out to a
// reach that depends on its family, bounded by the road's pavement, the
// side-street pavements, banks and the neighbours' parcels.
function seaward(plan,i,x,z){
  const P=plan.P,a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)];
  return (x-P[i][0])*-(b[1]-a[1])+(z-P[i][1])*(b[0]-a[0])>0;
}
export function ownership(plan,list,road){return drain(ownershipSteps(plan,list,road));}
// ownership in steps for the load's 8 ms slices.
export function* ownershipSteps(plan,list,road){
  const [ids,owners]=yield* bakedSteps('town-lots '+listPrint(list),()=>lotCells(plan,list,road));
  for(let k=0;k<ids.length;k++)plan.cells.set(ids[k],owners[k]);
}
function* lotCells(plan,list,road){
  const {inTown}=plan,ids=[],owners=[];
  const best=new Map(),dist=new Map();
  for(let k=0;k<list.length;k++){
    const b=list[k];
    if(k%8===7)yield;
    if(b.family==='kiosk'||b.beach)continue;
    const R=REACH(b);
    const [x0,x1,z0,z1]=bbox(b.o,R);
    for(let x=Math.floor(x0);x<=x1;x++)for(let z=Math.floor(z0);z<=z1;z++){
      const X=x+.5,Z=z+.5,id=key(X,Z),c=plan.cells.get(id)??FREE;
      if(c!==FREE&&c<0)continue;
      const d=polygonDistance(X,Z,b.o);
      if(d<=0||d>R)continue;
      const prev=dist.get(id);
      if(prev!==undefined&&prev<=d)continue;
      dist.set(id,d);best.set(id,k);
    }
  }
  const coarse=new Map();
  let n=0;
  for(const [id,k] of best){
    if(++n%2048===0)yield;
    const X=Math.floor(id/16384)-8192+.5,Z=id%16384-8192+.5;
    // Only lots that come near the road need the kerb distance.
    if(list[k].gap<REACH(list[k])+9){
      const r=road(X,Z,40);
      if(r.gap<(inTown(r.i)?FRONT:2.4))continue;
    }
    const gk=Math.floor(X/2)*100000+Math.floor(Z/2);
    let gc=coarse.get(gk);
    if(!gc){const s={};gc=[groundAt(Math.floor(X/2)*2+1,Math.floor(Z/2)*2+1,s),s.code];coarse.set(gk,gc);}
    // Beaches lie seaward of the road; sand inland is just bare lot.
    if(gc[0]<.5||gc[1]===3&&seaward(plan,road(X,Z,40).i,X,Z))continue;
    ids.push(id);owners.push(k);
  }
  return [Int32Array.from(ids),Int16Array.from(owners)];
}

// Dry ground from bare earth to straw, in patches a few metres wide.
const DRY=[[.7,.64,.56],[.95,.92,.86],[1,.97,.88],[.78,.8,.62]];
const dryTone=(x,z)=>{
  const n=Math.sin(x*.71+Math.sin(z*.37)*1.9)+Math.sin(z*.63-x*.29),f=(n+2)/4*2.99,k=Math.floor(f),t=f-k;
  return DRY[k].map((c,m)=>c+(DRY[k+1][m]-c)*t);
};
export function parcel(b,k,plan,road,G,F,plants,props,rnd){
  const {get}=plan;
  // Ours: owned cells, and the building's own terrace ring.
  const mine=b.lot??b.o;
  const own=(x,z)=>get(x,z)===k||(get(x,z)===OCC&&polygonDistance(x,z,mine)<1.5);
  const R=REACH(b);
  // Long sides are split so each piece reaches as far as its own ground allows.
  const edges=[];
  for(const e of b.edges){
    const m=Math.max(1,Math.round(e.w/4.5));
    for(let q=0;q<m;q++){
      const u0=e.w*q/m,u1=e.w*(q+1)/m;
      edges.push({...e,p:[e.p[0]+e.t[0]*u0,e.p[1]+e.t[1]*u0],q:[e.p[0]+e.t[0]*u1,e.p[1]+e.t[1]*u1],w:u1-u0,src:e.j});
    }
  }
  // Depth of free ground in front of each edge.
  const depth=edges.map(e=>{
    if(e.w<.8)return null;
    let d=0;
    // Sample the middle of the piece; corners are settled by the ring check.
    const us=[e.w*.25,e.w*.5,e.w*.75];
    for(let v=.75;v<=R;v+=.75){
      if(!us.every(u=>own(e.p[0]+e.t[0]*u+e.n[0]*v,e.p[1]+e.t[1]*u+e.n[1]*v)))break;
      d=v;
    }
    return d;
  });
  for(let j=0;j<depth.length;j++)if(depth[j]==null){
    const a=depth[(j+depth.length-1)%depth.length],c=depth[(j+1)%depth.length];
    depth[j]=Math.min(a??0,c??0);
  }
  // Depths in 1.5 m steps so neighbouring pieces line up into long walls.
  const D=depth.map(d=>Math.max(.35,d<1.5?d:Math.floor(d/1.5)*1.5));
  const why=parcel.why??={};const fail=r=>{why[r]=(why[r]??0)+1;return null;};
  if(Math.max(...depth)<1.5)return fail('shallow');
  const n=edges.length;
  // Corner points where neighbouring offset lines meet; on a failure the
  // edges next to the offending corner give way and the ring is rebuilt.
  const corners=()=>{
    const ring=[];
    for(let j=0;j<n;j++){
      const e0=edges[(j+n-1)%n],e1=edges[j],d0=D[(j+n-1)%n],d1=D[j];
      const p=e1.p,det=e0.n[0]*e1.n[1]-e0.n[1]*e1.n[0];
      let q;
      if(Math.abs(det)<.26){
        const m=norm2([e0.n[0]+e1.n[0],e0.n[1]+e1.n[1]]),d=Math.min(d0,d1);
        q=[p[0]+m[0]*d,p[1]+m[1]*d];
      }else{
        const c0=d0+e0.p[0]*e0.n[0]+e0.p[1]*e0.n[1],c1=d1+e1.p[0]*e1.n[0]+e1.p[1]*e1.n[1];
        q=[(c0*e1.n[1]-c1*e0.n[1])/det,(e0.n[0]*c1-e1.n[0]*c0)/det];
        const l=Math.hypot(q[0]-p[0],q[1]-p[1]),cap=2.2*Math.max(d0,d1)+.3;
        if(l>cap){q=[p[0]+(q[0]-p[0])*cap/l,p[1]+(q[1]-p[1])*cap/l];}
      }
      ring.push(q);
    }
    return ring;
  };
  // A corner is fine when it is clear of the road and of other lots.
  const clear=p=>{
    const r=road(p[0],p[1],40);
    if(r.gap<(plan.inTown(r.i)?FRONT-.4:1.8))return false;
    const c2=get(p[0],p[1]);
    if(plan.inFootprint(p[0],p[1],b.o))return false;
    return !(c2===OCC&&polygonDistance(p[0],p[1],mine)>.8)&&!(c2>=0&&c2!==k&&polygonDistance(p[0],p[1],mine)>1.5);
  };
  // Returns [kind, index] of what to relax, or null when valid.
  const check=ring=>{
    for(let j=0;j<n;j++)for(let m=j+2;m<n;m++){
      if(j===0&&m===n-1)continue;
      if(segmentsCross(ring[j],ring[(j+1)%n],ring[m],ring[(m+1)%n])){why.cross=(why.cross??0)+1;return ['edge',D[j]>D[m]?j:m];}
    }
    for(let j=0;j<n;j++){
      const e=edges[j],a=ring[j],c=ring[(j+1)%n];
      if((c[0]-a[0])*e.t[0]+(c[1]-a[1])*e.t[1]<=.05){why.fold=(why.fold??0)+1;return ['edge',j];}
      if(!clear([(a[0]+c[0])/2,(a[1]+c[1])/2])){why.mid=(why.mid??0)+1;return ['edge',j];}
    }
    return null;
  };
  let ring=null;
  for(let attempt=0;attempt<10;attempt++){
    const r=corners();
    // Pull blocked corners back toward the building corner.
    for(let j=0;j<n;j++){
      const p=edges[j].p;
      if(clear(r[j]))continue;
      let lo=0,hi=1;
      for(let it=0;it<6;it++){const f=(lo+hi)/2;if(clear([p[0]+(r[j][0]-p[0])*f,p[1]+(r[j][1]-p[1])*f]))lo=f;else hi=f;}
      const f=Math.max(lo,.08);
      r[j]=[p[0]+(r[j][0]-p[0])*f,p[1]+(r[j][1]-p[1])*f];
    }
    const bad=check(r);
    if(!bad){ring=r;break;}
    D[bad[1]]=Math.max(.35,D[bad[1]]*.6);
  }
  if(!ring||Math.max(...D)<1.2)return fail('gave up');
  b.parcel=ring;b.parcelDepth=D;
  // Ground cover per strip: front strips paved or gravel, the rest garden.
  const villa=b.family==='villa',shop=b.family==='shop';
  const bySide=b.edges.map(e=>{
    if(shop&&e.road>.3)return 'paving';
    if(e.road>.45&&!villa)return rnd()<.7?'paving':'gravel';
    if(villa)return rnd()<.88?'lawn':'gravel';
    return rnd()<.75?'lawn':rnd()<.6?'gravel':'paving';
  });
  const cover=edges.map(e=>bySide[e.src]);
  b.cover=cover;
  const green=lin(rnd.pick([0x9ca672,0xa2aa76,0x96a06a,0xa8ae7c])),dryC=lin(rnd.pick([0xd8c79a,0xcdbf8f,0xd6c89f]));
  const tone={paving:[[.96,.96,.96],[.94,.94,.94]],gravel:[[.9,.9,.9],[.86,.86,.85]],lawn:[green,dryC],dry:[DRY[1],DRY[1]]};
  const lift=.07+(k%3)*.012;
  const st=parcel.stats??={};let t0=G.triangles;const lap=name=>{st[name]=(st[name]??0)+G.triangles-t0;t0=G.triangles;};
  const ys=new Map();
  const Y=(x,z)=>{const id=Math.round(x*20)+','+Math.round(z*20);if(!ys.has(id))ys.set(id,groundMax(x,z,.9)+lift);return ys.get(id);};
  const nv=Math.max(1,Math.ceil(Math.max(...D)/(b.gap>60?9:5)));
  for(let j=0;j<n;j++){
    const e=edges[j],a=e.p,bq=e.q,c=ring[(j+1)%n],d=ring[j];
    let nu=Math.max(1,Math.ceil(Math.max(e.w,Math.hypot(c[0]-d[0],c[1]-d[1]))/(b.gap>60?12:7)));
    // Narrow strips (blocked sides) are one quad deep.
    let nvj=D[j]<1.5?1:Math.min(nv,Math.max(1,Math.ceil(D[j]/4)));
    // Nobody paves a slope: past about 1 in 4 a forecourt is a planted bank.
    const mid=v=>groundAt((a[0]+bq[0])/2*(1-v)+(c[0]+d[0])/2*v,(a[1]+bq[1])/2*(1-v)+(c[1]+d[1])/2*v);
    const steep=Math.abs(mid(0)-mid(1))>.26*D[j]||Math.abs(groundAt(...a)-groundAt(...bq))>.2*e.w;
    if(b.landmark==='hotel'&&e.road>.3)continue;
    // Attica's banks are dry earth, stones and scrub, never a green carpet.
    if(D[j]>1.5&&steep)cover[j]='dry';
    const bank=cover[j]==='dry',uv=PART[bank?'rubble':cover[j]],[c0,c1]=tone[cover[j]];
    if(bank&&b.gap<45){nu=Math.ceil(nu*2);nvj=Math.max(nvj,Math.ceil(D[j]/2.6));}
    const pt=(u,v)=>{
      const x0=a[0]+(bq[0]-a[0])*u,z0=a[1]+(bq[1]-a[1])*u,x1=d[0]+(c[0]-d[0])*u,z1=d[1]+(c[1]-d[1])*u;
      return [x0+(x1-x0)*v,z0+(z1-z0)*v];
    };
    const spill=shop&&cover[j]==='paving'&&e.road>.3;
    for(let iu=0;iu<nu;iu++)for(let iv=0;iv<nvj;iv++){
      const P4=[[iu/nu,iv/nvj],[(iu+1)/nu,iv/nvj],[(iu+1)/nu,(iv+1)/nvj],[iu/nu,(iv+1)/nvj]].map(([u,v])=>{
        const [x,z]=pt(u,v);return [[x,Y(x,z),z],v];
      });
      const cols=P4.map(([[x,,z],v])=>{if(bank)return dryTone(x,z);const f=Math.pow(v,.8);return c0.map((q,m)=>q+(c1[m]-q)*f);});
      const glows=P4.map(([,v])=>spill?scale(WARM,.55*(1-v)):NONE);
      const w=Math.min(1,e.w/nu/4),h=Math.min(1,D[j]/nvj/4);
      const tile=[uv[0],uv[1],uv[0]+(uv[2]-uv[0])*w,uv[1]+(uv[3]-uv[1])*h];
      G.quad4(P4[0][0],P4[1][0],P4[2][0],P4[3][0],tile,cols,glows);
    }
    // Far level: one quad per strip.
    const f=[a,bq,c,d].map(([x,z])=>[x,Y(x,z),z]);
    F.quad4(f[0],f[1],f[2],f[3],uv,[c0,c0,c1,c1]);
  }
  lap('drape');
  // Boundary wall, gates and a path to the door.
  let style=b.modern?'tall':rnd.pick(villa?['hedge','stone','rendered','railing','hedge','tall']:['rendered','railing','railing','hedge','stone']);
  if(b.gap>45&&style==='stone')style='rendered';
  const plaster=style==='tall'?[1,1,.99]:b.plaster??[.96,.95,.92];
  const gateEdge=(()=>{let best=-1,score=-1;for(let j=0;j<n;j++){
    const p=ring[j],q=ring[(j+1)%n],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const s=edges[j].road*2+(edges[j].street??0)+Math.min(1,w/8);
    if(w>3.4&&D[j]>1.2&&s>score&&!(shop&&edges[j].road>.3)){score=s;best=j;}}return best;})();
  const gates=[];
  // Walls along runs of nearly straight ring edges; the gate edge alone.
  const dir=j=>{const p=ring[j],q=ring[(j+1)%n],l=Math.hypot(q[0]-p[0],q[1]-p[1])||1;return [(q[0]-p[0])/l,(q[1]-p[1])/l];};
  let start=0;
  for(let j=0;j<n;j++){const a=dir((j+n-1)%n),c=dir(j);if(a[0]*c[0]+a[1]*c[1]<.997||j===gateEdge||(j+n-1)%n===gateEdge){start=j;break;}}
  for(let q0=0;q0<n;){
    const j0=(start+q0)%n;
    let q1=q0+1;
    if(j0!==gateEdge)while(q1<n){
      const j=(start+q1)%n,a=dir((j+n-1)%n),c=dir(j);
      if(j===gateEdge||a[0]*c[0]+a[1]*c[1]<.997)break;
      q1++;
    }
    const p=ring[j0],q=ring[(start+q1)%n],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    q0=q1;
    if(w<.3)continue;
    // Shop forecourts stay open to the pavement.
    if((shop||b.landmark==='hotel')&&edges[j0].road>.3)continue;
    let gate=null;
    if(j0===gateEdge){const g0=rnd.range(.6,Math.max(.7,w-(villa?4.2:1.8)));gate=[g0,g0+(villa&&w>6?3:1.2)];gates.push([j0,(gate[0]+gate[1])/2,gate[1]-gate[0]]);}
    wallRun(G,F,p,q,w,style,plaster,gate,b.gap<=45);
  }
  lap('walls');
  // Path from the gate to the building.
  for(const [j,u,gw] of gates){
    const p=ring[j],q=ring[(j+1)%n],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const g=[p[0]+(q[0]-p[0])*u/w,p[1]+(q[1]-p[1])*u/w];
    const e=edges[j],dist=D[j];
    const half=Math.min(gw/2,1.6),t=[e.t[0],e.t[1]];
    const steps=Math.max(1,Math.ceil(dist/2.5));
    for(let s=0;s<steps;s++){
      const v0=s/steps*dist,v1=(s+1)/steps*dist;
      const c=[[-half,v0],[half,v0],[half,v1],[-half,v1]].map(([a,v])=>{
        const x=g[0]+t[0]*a-e.n[0]*v,z=g[1]+t[1]*a-e.n[1]*v;return [x,Y(x,z)+.025,z];});
      G.quad(c[1],c[0],c[3],c[2],PART.paving,[.9,.88,.84]);
    }
    // A car on the drive of a villa or a pilotis block.
    if(gw>2.5&&dist>5.2&&rnd()<.75&&b.gap<60){
      const v=dist/2,x=g[0]-e.n[0]*v,z=g[1]-e.n[1]*v;
      car(G,[x,Y(x,z)-lift+.02,z],[-e.n[0],0,-e.n[1]],rnd.pick(CAR_KINDS),rnd.pick(PAINT));
      props.cars++;
    }
  }
  lap('path+car');
  // Planting: trees and shrubs in the garden strips, shrubs along walls.
  for(let j=0;j<n;j++){
    const wild=cover[j]==='dry';
    if(cover[j]!=='lawn'&&!wild||D[j]<1.6)continue;
    if(b.landmark==='hotel'&&edges[j].road>.3)continue;   // trees hid the front and its sign
    const e=edges[j],count=wild?Math.min(12,Math.max(2,Math.round(e.w*D[j]/11))):Math.min(4,Math.max(1,Math.round(e.w*D[j]/20)));
    for(let m=0;m<count;m++){
      const u=rnd.range(.1,.9),v=rnd.range(.35,.92)*D[j];
      const x=e.p[0]+e.t[0]*u*e.w+e.n[0]*v,z=e.p[1]+e.t[1]*u*e.w+e.n[1]*v;
      if(!own(x,z))continue;
      const roll=rnd();
      let kind,s;
      if(wild&&roll>.1){kind=rnd.pick(['garrigue','lentisk','grass','garrigue','grass','lentisk','oleander']);s=rnd.range(.55,1.15);}
      else if(D[j]>4&&roll<.14){kind='olive';s=rnd.range(.55,.85);}
      else if(D[j]>2.4&&roll<.36&&b.gap<60){citrus(G,[x,Y(x,z)-lift-.05,z],rnd.range(.85,1.15),rnd()*3);props.citrus=(props.citrus??0)+1;continue;}
      else if(roll<.44&&D[j]>3){kind=rnd()<.4?'date':'fan';s=rnd.range(.55,.8);}
      else if(roll<.56&&v>D[j]*.6){kind='cypress';s=rnd.range(.55,.8);}
      else if(roll<.59&&D[j]>8){kind='pine';s=rnd.range(.5,.7);}
      else{kind=rnd.pick(['oleander','bougainvillea','lentisk','oleander','lentisk']);s=rnd.range(.6,1);}
      plants.push({kind,v:m+j,x,y:Y(x,z)-lift,z,s,i:b.i,yaw:rnd()*6.3});
    }
    // Shrubs and grass along the boundary wall.
    const p=ring[j],q=ring[(j+1)%n],w=Math.hypot(q[0]-p[0],q[1]-p[1]);
    for(let u=1.2;u<w-1;u+=rnd.range(4,7)){
      const x=p[0]+(q[0]-p[0])*u/w-e.n[0]*.8,z=p[1]+(q[1]-p[1])*u/w-e.n[1]*.8;
      if(!own(x,z))continue;
      plants.push({kind:rnd.pick(['lentisk','oleander','grass','bougainvillea','garrigue','grass']),v:j,x,y:Y(x,z)-lift,z,s:rnd.range(.6,1),i:b.i,yaw:rnd()*6.3});
    }
    // A vine pergola on a wide garden strip of a villa.
    if(villa&&D[j]>4.2&&e.w>5&&rnd()<.3){
      const u=e.w/2,v=Math.min(D[j]-1.6,2.6),x=e.p[0]+e.t[0]*u+e.n[0]*v,z=e.p[1]+e.t[1]*u+e.n[1]*v;
      pergola(G,[x,Y(x,z)-lift,z],[e.t[0],0,e.t[1]],Math.min(2.4,e.w/2-.6),1.5,2.5,'vine');
      props.pergolas++;
    }
  }
  lap('plants+pergola');
  return ring;
}

// Every wall, gate, terrace face and bank foot drawn on the lots, [x0, z0, x1, z1, height, from, to]
// (Tools/colliders.js makes them solid). from, to: how far it is drawn to either side of that
// line, along its left normal (-dz, dx); a bare face has none.
export const lotWalls=[];
// A boundary wall along p..q following the ground, with an optional gate.
function wallRun(G,F,p,q,w,style,plaster,gate,coping){
  const w0=w;
  // Long panels, split where the ground changes by more than 0.6 m.
  const cut=[0];
  {let last=0,g0=groundAt(p[0],p[1]);
   const steps=Math.max(1,Math.ceil(w/2));
   for(let k=1;k<steps;k++){
     const u=w*k/steps,g=groundAt(p[0]+(q[0]-p[0])*u/w,p[1]+(q[1]-p[1])*u/w);
     if(Math.abs(g-g0)>.6||u-last>(style==='stone'?2.4:9)){cut.push(u);last=u;g0=g;}
   }}
  cut.push(w);
  const pts=[];
  for(let k=0;k+1<cut.length;k++){
    let a=cut[k],b=cut[k+1];
    if(gate&&b>gate[0]&&a<gate[1]){
      if(a<gate[0])pts.push([a,gate[0]]);
      if(b>gate[1])pts.push([gate[1],b]);
      continue;
    }
    pts.push([a,b]);
  }
  const P=u=>[p[0]+(q[0]-p[0])*u/w,p[1]+(q[1]-p[1])*u/w];
  const h={hedge:.45,stone:1.05,rendered:1.2,railing:.65,tall:1.75}[style];
  const uv=style==='stone'?PART.wall:PART.parapet,col=style==='stone'?WHITE:plaster;
  for(const [a,b] of pts){
    if(b-a<.15)continue;
    const A=P(a),Bp=P(b),ga=groundAt(...A),gb=groundAt(...Bp);
    const top=Math.max(ga,gb)+h,bottom=Math.min(ga,gb)-.3;
    const tile=style==='stone'?stoneUV(b-a,top-bottom):[uv[0],uv[1],uv[0]+(uv[2]-uv[0])*Math.min(1,(b-a)/2),uv[3]];
    const c=[[A[0],bottom,A[1]],[Bp[0],bottom,Bp[1]],[Bp[0],top,Bp[1]],[A[0],top,A[1]]];
    G.quad(c[0],c[1],c[2],c[3],tile,col);
    if(coping)F.quad(c[0],c[1],c[2],c[3],tile,col);
    lotWalls.push([A[0],A[1],Bp[0],Bp[1],h+(style==='railing'?.9:style==='hedge'?1:0),...style==='hedge'&&h<1.4?[-.45,0]:coping&&h<1.5?[-.12,.1]:[]]);
    const nx=-(Bp[1]-A[1])/(b-a),nz=(Bp[0]-A[0])/(b-a);
    if(style!=='hedge'&&coping)G.quad([A[0]+nx*.1,top,A[1]+nz*.1],[Bp[0]+nx*.1,top,Bp[1]+nz*.1],[Bp[0]-nx*.12,top,Bp[1]-nz*.12],[A[0]-nx*.12,top,A[1]-nz*.12],PART.edge,[.95,.94,.92]);
    // Bougainvillea over the tall white walls, on about a third of the panels.
    if(style==='tall'&&b-a>2.4&&hash(A[0],A[1],9)%3===0){
      const w=Math.min(3.4,(b-a)*.6),u=a+.3,f=[p[0]+(q[0]-p[0])*u/w0,p[1]+(q[1]-p[1])*u/w0],t=[(q[0]-p[0])/w0,(q[1]-p[1])/w0];
      const L=[f[0]+nx*.14,f[1]+nz*.14],R=[f[0]+t[0]*w+nx*.14,f[1]+t[1]*w+nz*.14];
      G.quad([L[0],top-1,L[1]],[R[0],top-1,R[1]],[R[0],top+.55,R[1]],[L[0],top+.55,L[1]],PART.flowers,WHITE);
    }
    if(style==='railing')G.quad([A[0],top,A[1]],[Bp[0],top,Bp[1]],[Bp[0],top+.9,Bp[1]],[A[0],top+.9,A[1]],PART.rail,WHITE);
    if(style==='hedge'){
      const o=-.45;
      G.quad([A[0]+nx*o,top,A[1]+nz*o],[Bp[0]+nx*o,top,Bp[1]+nz*o],[Bp[0]+nx*o,top+1,Bp[1]+nz*o],[A[0]+nx*o,top+1,A[1]+nz*o],PART.hedge,WHITE);
      G.quad([A[0]+nx*o,top+1,A[1]+nz*o],[Bp[0]+nx*o,top+1,Bp[1]+nz*o],[Bp[0]-nx*.05,top+.95,Bp[1]-nz*.05],[A[0]-nx*.05,top+.95,A[1]-nz*.05],PART.hedge,[.9,.95,.85]);
    }
  }
  if(gate){
    const A=P(gate[0]),Bp=P(gate[1]),g=Math.min(groundAt(...A),groundAt(...Bp));
    for(const [x,z] of [A,Bp])G.box([x,g+.8,z],[(Bp[0]-A[0])/(gate[1]-gate[0]),0,(Bp[1]-A[1])/(gate[1]-gate[0])],.2,.8+.15,.2,{side:style==='stone'?PART.wall:PART.parapet,top:PART.edge},col,{bottom:1});
    lotWalls.push([A[0],A[1],Bp[0],Bp[1],1.5]);   // the gate is drawn shut
    G.quad([A[0],g+.05,A[1]],[Bp[0],g+.05,Bp[1]],[Bp[0],g+1.55,Bp[1]],[A[0],g+1.55,A[1]],PART.gate,WHITE);
  }
}

// --------------------------------------------------------------- streets

// Kerbs and pavements along the free edges of the side streets near
// buildings, street lamps, wooden poles with overhead cables, bins and
// cars parked half on the kerb in the narrow streets.
export function streets(plan,road,cellAt,plants,props,report){
  const {streets:faces,get}=plan;
  const count=new Map(),third=new Map();
  const id=(a,b)=>a[0].toFixed(2)+','+a[2].toFixed(2)+'|'+b[0].toFixed(2)+','+b[2].toFixed(2);
  for(const [A,B,C] of faces)for(const [p,q,r] of [[A,B,C],[B,C,A],[C,A,B]]){
    const k1=id(p,q),k2=id(q,p);
    const k=k1<k2?k1:k2;
    count.set(k,(count.get(k)??0)+1);third.set(k,[p,q,r]);
  }
  const rnd=random(4242);
  const lamps=[],poles=[],cars=[],bins=[];
  const far=(list,p,r)=>list.every(q=>Math.hypot(q[0]-p[0],q[2]-p[2])>r);
  // Free street edges near buildings, with the outward normal.
  const free=[];
  for(const [k,n] of count){
    if(n!==1)continue;
    const [A,B,C]=third.get(k);
    const l=Math.hypot(B[0]-A[0],B[2]-A[2]);
    if(l<.2)continue;
    let nx=-(B[2]-A[2])/l,nz=(B[0]-A[0])/l;
    const mx=(A[0]+B[0])/2,mz=(A[2]+B[2])/2;
    if((C[0]-mx)*nx+(C[2]-mz)*nz>0){nx=-nx;nz=-nz;}   // outward, away from the street
    const rr=road(mx,mz,40);
    if(rr.i*2<3500||rr.i*2>6000)continue;
    if(Math.min(rr.gap,road(A[0],A[2],40).gap,road(B[0],B[2],40).gap)<7)continue;
    if(!plan.nearBuildings(mx+nx*4,mz+nz*4))continue;
    free.push({A,B,l,nx,nz});
  }
  // Chain them end to end and merge nearly straight neighbours into runs.
  const ends=new Map(),pk=p=>p[0].toFixed(2)+','+p[2].toFixed(2);
  for(const e of free)for(const p of [e.A,e.B]){const k=pk(p);if(!ends.has(k))ends.set(k,[]);ends.get(k).push(e);}
  const used=new Set(),runs=[];
  for(const e0 of free){
    if(used.has(e0))continue;
    let e=e0,from=e0.A,run=null;
    while(e){
      used.add(e);
      const to=pk(e.A)===pk(from)?e.B:e.A;
      if(run&&run.l+e.l<14&&run.nx*e.nx+run.nz*e.nz>.985){
        run.B=to;run.l=Math.hypot(run.B[0]-run.A[0],run.B[2]-run.A[2]);
      }else{run={A:from,B:to,l:e.l,nx:e.nx,nz:e.nz};runs.push(run);}
      from=to;
      e=(ends.get(pk(to))??[]).find(f=>!used.has(f));
    }
  }
  let kerb=0;
  for(const {A,B,l,nx,nz} of runs){
    const mx=(A[0]+B[0])/2,mz=(A[2]+B[2])/2,r=road(mx,mz,40);
    // Pavement as wide as the lots beside it allow (1.7 m down to 0.8 m).
    let W=0,outA,outB;
    for(const w of [1.7,1.3,.8]){
      const a=[A[0]+nx*w,A[2]+nz*w],b=[B[0]+nx*w,B[2]+nz*w],m=[mx+nx*w,mz+nz*w];
      const s={};groundAt(a[0],a[1],s);const oa=s.code;groundAt(b[0],b[1],s);
      if(oa===10||s.code===10||oa===2||s.code===2)continue;
      if([a,b,m].some(([x,z])=>get(x,z)===OCC||plan.inFootprint(x,z,null)))continue;
      W=w;outA=a;outB=b;break;
    }
    if(!W)continue;
    const cell=cellAt(mx,mz),G=cell.detail,F=cell.far;
    const ga=groundAt(A[0],A[2]),gb=groundAt(B[0],B[2]);
    const ka=Math.max(ga,groundAt(...outA))+.15,kb=Math.max(gb,groundAt(...outB))+.15;
    // Kerb face toward the street and the pavement top.
    const kuv=[PART.kerb[0],PART.kerb[1],PART.kerb[0]+(PART.kerb[2]-PART.kerb[0])*Math.min(1,l/2),PART.kerb[1]+(PART.kerb[3]-PART.kerb[1])*.3];
    G.quad([A[0],ga-.05,A[2]],[B[0],gb-.05,B[2]],[B[0],kb,B[2]],[A[0],ka,A[2]],kuv,WHITE);
    const pv=PART.paving,tile=[pv[0],pv[1],pv[0]+(pv[2]-pv[0])*Math.min(1,l/4),pv[1]+(pv[3]-pv[1])*W/4];
    for(const Bd of [G,F])Bd.quad([A[0],ka,A[2]],[B[0],kb,B[2]],[outB[0],kb,outB[1]],[outA[0],ka,outA[1]],tile,[.88,.86,.82]);
    kerb+=l;
    const mid=[mx+nx*.45,(ka+kb)/2,mz+nz*.45];
    // Lamps every ~30 m, poles every ~36 m, bins now and then.
    if(far(lamps,mid,34)){lamps.push(mid);streetLamp(G,mid,[-nx,0,-nz]);}
    else if(far(poles,mid,36)&&far(lamps,mid,8)){
      const tops=utilityPole(G,[mid[0],mid[1]-.15,mid[2]],[B[0]-A[0],0,B[2]-A[2]].map(v=>v/l));
      poles.push([...mid,tops]);
    }else if(rnd()<.06&&far(bins,mid,40)&&far(lamps,mid,3)&&far(poles,mid,3)){
      bins.push(mid);bin(G,[mx+nx*1,(ka+kb)/2,mz+nz*1],[(B[0]-A[0])/l,0,(B[2]-A[2])/l]);
    }
    // Narrow streets: cars half on the kerb (the dressing lane parks the wide ones).
    if(l>4.4&&rnd()<.35){
      let width=0;
      for(let d=1;d<14;d++){const q={};groundAt(mx-nx*d,mz-nz*d,q);if(q.code!==10)break;width=d;}
      const t=[(B[0]-A[0])/l,0,(B[2]-A[2])/l];
      if(width<6&&width>=3&&r.gap>12){
        const p=[mx-nx*.35,0,mz-nz*.35];p[1]=groundAt(p[0],p[2]);
        if(far(cars,p,5.4)){cars.push(p);car(G,p,t,rnd.pick(CAR_KINDS),rnd.pick(PAINT));props.cars++;}
      }else if(width>=3&&rnd()<.15){
        const p=[mx+nx*.8,(ka+kb)/2,mz+nz*.8];
        if(far(cars,p,3)){cars.push(p);scooter(G,p,t,rnd.pick(PAINT));props.scooters++;}
      }
    }
  }
  // Overhead cables between neighbouring poles.
  const wired=new Set();
  for(let a=0;a<poles.length;a++){
    const near=poles.map((p,b)=>[b,Math.hypot(p[0]-poles[a][0],p[2]-poles[a][2])]).filter(([b,d])=>b!==a&&d<48).sort((x,y)=>x[1]-y[1]).slice(0,2);
    for(const [b] of near){
      const k=a<b?a+','+b:b+','+a;
      if(wired.has(k))continue;
      wired.add(k);
      const cell=cellAt(poles[a][0],poles[a][2]);
      for(let w=0;w<3;w++)cable(cell.detail,poles[a][3][w],poles[b][3][w],.45+.1*w,4);
    }
  }
  report.streets={kerb:Math.round(kerb),lamps:lamps.length,poles:poles.length,spans:wired.size,cars:cars.length,bins:bins.length};
  return {lamps};
}

// ------------------------------------------------------------ empty plots

// A few vacant lots in town: rubble, weeds and a broken block wall.
export function emptyPlots(plan,road,course,cellAt,plants,report){
  const {P,get,set}=plan,rnd=random(919);
  const found=[];
  for(let i=Math.round(TOWN[0]/2);i<Math.round(TOWN[1]/2)&&found.length<7;i+=9){
    for(const side of [-1,1]){
      const a=P[i-1],b=P[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const r=[-(b[1]-a[1])/l*side,(b[0]-a[0])/l*side],t=[(b[0]-a[0])/l,(b[1]-a[1])/l];
      const edge=Math.max(3.5,P[i][3]*3.25+P[i][4])+.48;
      for(const d of [edge+9,edge+16,edge+24]){
        const c=[P[i][0]+r[0]*(d+7),P[i][1]+r[1]*(d+7)];
        let ok=true,lo=Infinity,hi=-Infinity;
        for(let u=-7;u<=7&&ok;u+=1.5)for(let v=-6;v<=6&&ok;v+=1.5){
          const x=c[0]+t[0]*u+r[0]*v,z=c[1]+t[1]*u+r[1]*v,q=get(x,z),s={};
          const g=groundAt(x,z,s);
          if(q!==FREE||g<.6||s.code===10||s.code===2||s.code===3||road(x,z,40).gap<6.5)ok=false;
          lo=Math.min(lo,g);hi=Math.max(hi,g);
        }
        if(!ok||hi-lo>2.2||found.some(f=>Math.hypot(f[0]-c[0],f[1]-c[1])<120))continue;
        found.push(c);
        const cell=cellAt(c[0],c[1]),G=cell.detail,F=cell.far;
        const Y=(u,v)=>{const x=c[0]+t[0]*u+r[0]*v,z=c[1]+t[1]*u+r[1]*v;return [x,groundMax(x,z,.8)+.06,z];};
        for(let u=-7;u<7;u+=3.5)for(let v=-6;v<6;v+=4){
          const q=[Y(u,v),Y(u+3.5,v),Y(u+3.5,v+4),Y(u,v+4)];
          G.quad(q[0],q[1],q[2],q[3],PART.rubble,WHITE);
        }
        F.quad(Y(-7,-6),Y(7,-6),Y(7,6),Y(-7,6),PART.rubble,WHITE);
        // Weeds as crossed cards, and a broken block wall on two sides.
        for(let k=0;k<9;k++){
          const p=Y(rnd.range(-6,6),rnd.range(-5,5)),a=rnd()*3,w=rnd.range(.8,1.6);
          const dx=Math.cos(a)*w,dz=Math.sin(a)*w;
          G.quad([p[0]-dx,p[1]-.05,p[2]-dz],[p[0]+dx,p[1]-.05,p[2]+dz],[p[0]+dx,p[1]+.7,p[2]+dz],[p[0]-dx,p[1]+.7,p[2]-dz],PART.weeds,WHITE);
          plants.push({kind:rnd.pick(['garrigue','grass','cushion','grass']),v:k,x:p[0],y:p[1]-.06,z:p[2],s:rnd.range(.8,1.3),i});
        }
        for(const [u0,v0,u1,v1] of [[-7,6,7,6],[7,-6,7,6]]){
          for(let s=0;s<4;s++){
            const f0=s/4,f1=(s+1)/4,h=rnd.range(.3,1.6);
            const A=Y(u0+(u1-u0)*f0,v0+(v1-v0)*f0),B=Y(u0+(u1-u0)*f1,v0+(v1-v0)*f1);
            G.quad([A[0],A[1]-.3,A[2]],[B[0],B[1]-.3,B[2]],[B[0],B[1]+h,B[2]],[A[0],A[1]+h*rnd.range(.6,1),A[2]],PART.parapet,[.78,.77,.74]);
          }
        }
        if(rnd()<.6)plants.push({kind:'olive',v:i,x:Y(4,-3)[0],y:Y(4,-3)[1]-.1,z:Y(4,-3)[2],s:.7,i});
        for(let u=-7;u<=7;u+=1)for(let v=-6;v<=6;v+=1){const x=c[0]+t[0]*u+r[0]*v,z=c[1]+t[1]*u+r[1]*v;set(x,z,PLOT);}
        break;
      }
    }
  }
  report.emptyPlots=found.length;
}

// ------------------------------------------------------- between blocks

// Ground left between the parcels in town: dry grass, scrub and earth
// on a 5 m lattice draped on the terrain, with shrubs and a few trees.
export function wildGround(plan,road,list,cellAt,plants,report){
  const {get,inTown}=plan,S=5,rnd=random(5150);
  const near=new Map();
  for(const b of list)if(b.town||b.s>3700&&b.s<5900){
    const [x0,x1,z0,z1]=bbox(b.o,26);
    for(let x=Math.floor(x0/S);x<=x1/S;x++)for(let z=Math.floor(z0/S);z<=z1/S;z++)near.set(x+','+z,true);
  }
  const ys=new Map(),Y=(i,j)=>{const k=i+','+j;if(!ys.has(k))ys.set(k,groundMax(i*S,j*S,1.2)+.05);return ys.get(k);};
  const noise=(x,z)=>Math.sin(x*.043+Math.sin(z*.031)*2)+Math.sin(z*.057-x*.021);
  let quads=0;
  for(const k of near.keys()){
    const [i,j]=k.split(',').map(Number);
    const pts=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]];
    let ok=true;
    for(const [a,b] of pts.concat([[i+.5,j+.5]])){
      const x=a*S,z=b*S,c=get(x,z);
      if(c!==FREE){ok=false;break;}
      const s={},g=groundAt(x,z,s);
      if(g<.6||s.code===10||s.code===2||s.code===1||s.code===0){ok=false;break;}
      const r=road(x,z,30);
      if(r.gap<7||!inTown(r.i)&&r.gap<40&&false){ok=false;break;}
      if(s.code===3&&seaward(plan,r.i,x,z)){ok=false;break;}
    }
    if(!ok)continue;
    const cx=(i+.5)*S,cz=(j+.5)*S,cell=cellAt(cx,cz);
    const n=noise(cx,cz),bare=n>-.2,dry=n<-.9?[.5,.54,.36]:[.64,.59,.4];
    const cols=pts.map(([a,b])=>{if(bare)return dryTone(a*S,b*S);const m=noise(a*S,b*S)*.04;return dry.map(v=>v+m);});
    const V=pts.map(([a,b])=>[a*S,Y(a,b),b*S]);
    cell.detail.quad4(V[0],V[1],V[2],V[3],bare?PART.rubble:PART.lawn,cols);
    cell.far.quad4(V[0],V[1],V[2],V[3],bare?PART.rubble:PART.lawn,cols);
    quads++;
    // Scrub and the odd tree.
    const r=rnd();
    const x=cx+rnd.range(-2,2),z=cz+rnd.range(-2,2),g=groundAt(x,z);
    const ri=road(x,z,60).i;
    if(r<.32)plants.push({kind:rnd.pick(['garrigue','lentisk','grass','cushion','garrigue','grass']),v:quads,x,y:g-.05,z,s:rnd.range(.7,1.2),i:ri,yaw:rnd()*6.3});
    else if(r<.37)plants.push({kind:rnd.pick(['olive','cypress','olive','cypress','eucalyptus']),v:quads,x,y:g-.15,z,s:rnd.range(.55,.85),i:ri,yaw:rnd()*6.3});
  }
  report.wildQuads=quads;
}

export {FREE,OCC,BANK,STREET,PLOT,polygonDistance};
