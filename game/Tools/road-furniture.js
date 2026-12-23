import * as T from 'three';
import town from '../Content/Town.json' with {type:'json'};
import {frameAt,location,chunked,box,lettering,smooth,lerp,CHUNK} from './road-kit.js';
import {streetClaims} from './course-street.js';

// Roadside furniture, merged into the per-chunk trim, paint and sign
// batches: kilometre posts, chevron boards on tight bends, delineator posts,
// speed-limit and bend-warning signs, cat's eyes on the centre line and bus
// lay-bys at mapped stops.
//
// Content/ carries no sign inventory (Tools/full-course.py bakes only bus
// stops from map.json furniture). Speed limits follow the built-up ranges
// the road already uses for kerb height; warning signs follow curvature.

// Signed curvature (1/m) over ±L m, positive when the route bends right.
export function curvature(frames,s,L=15){
 const a=frameAt(frames,s-L),b=frameAt(frames,s+L);
 return -Math.asin(Math.max(-1,Math.min(1,a.rx*b.ry-a.ry*b.rx)))/(2*L);
}

// Lay-bys where a mapped stop stands 3–12 m beyond the asphalt: room for
// a 2.8 m bay with tapers.
export const BAY={width:2.8,length:22,taper:14};
export function findBays(course,frames,{avoid}){
 const end=(frames.length-1)*2,bays=[];
 for(const [s,u] of town.stops){
  const f=frameAt(frames,s),side=Math.sign(u),gap=Math.abs(u)-f.w;
  if(gap<3||gap>12)continue;
  const k0=s-BAY.length/2-BAY.taper,k1=s+BAY.length/2+BAY.taper;
  if(k0<40||k1>end-60||avoid(k0-4,k1+4,side))continue;
  if(bays.some(b=>b.side===side&&k0<b.k1+10&&k1>b.k0-10))continue;
  bays.push({side,s,k0,k1,e0:k0+2,e1:k1-2});
 }
 return bays;
}
const bayDepth=(b,s)=>BAY.width*smooth(Math.min(s-b.k0,b.k1-s)/BAY.taper);

export function roadFurniture(road,course,frames,{parts,lines,signs,surfaces,mouths,bays,runs,slice,urban,start,finish}){
 const end=(frames.length-1)*2;
 // Audited signs (Content/street) win over the guessed ones; audited rails count as rails.
 const street=streetClaims(course);
 const inSlice=s=>slice&&s>slice[0]-14&&s<slice[1]+16;
 const nearMouth=(s,side,pad=6)=>mouths.some(m=>(side==null||m.side===side)&&s>m.k0-pad&&s<m.k1+pad)||
  bays.some(b=>(side==null||b.side===side)&&s>b.k0-pad&&s<b.k1+pad);
 const nearGate=(s,pad=60)=>Math.abs(s-start)<pad||Math.abs(s-finish)<pad||s>end-70;
 const railed=(s,side)=>side===1&&runs.some(([lo,hi])=>s>lo-1&&s<hi+1)||street.near('guard_rail',s,1,side);
 const white=[.86,.86,.82],black=[.02,.02,.022],yellow=[.86,.62,.04],red=[.62,.035,.03];
 const grey=[.42,.44,.47],amber=[.95,.42,.05],chalk=[.65,.63,.55],busYellow=[.78,.62,.12];
 const count={km:0,chevrons:0,delineators:0,speed:0,warning:0,catseyes:0,bays:bays.length};
 // Contact lane: where each post stands and its vertex and index ranges in
 // the chunk batches, so Tools/colliders.js can make it solid and
 // Tools/debris.js can knock it down. {kind,s,u,ranges:[[batch,v0,v1,i0,i1]]}.
 const items=[];
 count.items=items;
 function mark(kind,s,u){
  const bs=[parts.at(s),signs.at(s)],start=bs.map(b=>[b.xyz.length/3,b.indices.length]);
  return ()=>items.push({kind,s,u,chunk:Math.max(0,Math.floor(s/2/CHUNK)),
   ranges:bs.map((b,j)=>[j?'signs':'parts',start[j][0],b.xyz.length/3,start[j][1],b.indices.length]).filter(r=>r[2]>r[1])});
 }
 // A plate facing approaching traffic: x across the road (right), y up.
 function facing(s,u,h){
  const f=frameAt(frames,s);
  return (x,y,o=0)=>location(f,u+x,h+y,-o);
 }
 function post(s,u,height,col=grey,size=.07){
  const f=frameAt(frames,s);
  box(parts.at(s).quad,f,u,height/2-.2,0,size,height+.4,size,col);
 }
 function plate(q,P,pts,col,o){
  for(let j=1;j+1<pts.length;j++)q(P(...pts[0],o),P(...pts[j],o),P(...pts[j+1],o),P(...pts[j+1],o),col);
 }
 const ngon=(n,r,phase=0)=>Array.from({length:n},(_,k)=>{const a=phase+k*2*Math.PI/n;return [r*Math.cos(a),r*Math.sin(a)];});

 // Kilometre posts on the right verge: white stem, yellow head, black numerals.
 for(let k=1;k*1000<end-20;k++){
  const s=k*1000;
  if(nearMouth(s,1,4))continue;
  const f=frameAt(frames,s),u=railed(s,1)||inSlice(s)?f.w+1.15:f.w+.9;
  const q=parts.at(s).quad,done=mark('kmpost',s,u);
  box(q,f,u,.35,0,.2,1.1,.14,white);
  box(q,f,u,.98,0,.22,.36,.16,yellow);
  const P=facing(s,u,.98);
  lettering(signs.at(s).quad,String(k),(x,y)=>P(x,y-.1,.085),{height:.2,weight:.035,color:black,spacing:1.25});
  done();
  count.km++;
 }

 // Chevron boards on bends tighter than 120 m radius, on the outside.
 const tight=[];
 for(let s=40;s<end-40;s+=2){
  const c=curvature(frames,s);
  if(Math.abs(c)<1/120||urban(s)||inSlice(s)){continue;}
  const last=tight.at(-1);
  if(last&&s-last.to<=4&&Math.sign(c)===last.dir){last.to=s;last.peak=Math.max(last.peak,Math.abs(c));}
  else tight.push({from:s,to:s,dir:Math.sign(c),peak:Math.abs(c)});
 }
 const bends=tight.filter(b=>b.to-b.from>=12);
 for(const b of bends){
  const side=-b.dir,spacing=Math.max(7,Math.min(14,1/b.peak/6));
  for(let s=b.from-4;s<=b.to+4;s+=spacing){
   if(nearMouth(s,side,3)||nearGate(s,25)||street.covers('sign_warning',s))continue;
   const f=frameAt(frames,s);
   const u=side*(railed(s,side)?f.w+.62:f.w+1.05);
   const h=railed(s,side)?1.18:1.25,done=mark('chevron',s,u);
   post(s,u,h+.36,grey,.06);
   const P=facing(s,u,h),sq=signs.at(s).quad;
   // Black board, white chevron: the boards on this road (Street View audit).
   plate(sq,P,[[-.3,-.36],[.3,-.36],[.3,.36],[-.3,.36]],black,.05);
   // Arrow points towards the inside of the bend.
   const d=b.dir;
   for(const [y0,y1] of [[.22,0],[0,-.22]]){
    const x0=-.12*d,x1=.12*d;
    sq(P(x0-.06*d,y0,.06),P(x0+.06*d,y0,.06),P(x1+.06*d,y1,.06),P(x1-.06*d,y1,.06),white);
   }
   done();
   count.chevrons++;
  }
  // Bend warning 90 m ahead of the bend, on the right.
  const w=b.from-90;
  if(w>60&&!inSlice(w)&&!nearMouth(w,1,4)&&!nearGate(w,30)&&!street.covers('sign_warning',w)){
   const f=frameAt(frames,w),u=railed(w,1)?f.w+1.1:f.w+1.2,done=mark('sign',w,u);
   post(w,u,2.55);
   const P=facing(w,u,2.1),sq=signs.at(w).quad;
   const outer=ngon(3,.52,Math.PI/2),inner=ngon(3,.38,Math.PI/2);
   plate(sq,P,outer.map(([x,y])=>[x,y-.1]),red,.05);
   plate(sq,P,inner.map(([x,y])=>[x,y-.1]),white,.055);
   // Bend symbol: a stem and a hooked head turning with the road.
   const pts=[[0,-.32],[0,-.08],[.12*b.dir,.06]];
   for(let j=0;j+1<pts.length;j++){
    const [ax,ay]=pts[j],[bx,by]=pts[j+1],l=Math.hypot(bx-ax,by-ay),nx=-(by-ay)/l*.03,ny=(bx-ax)/l*.03;
    sq(P(ax+nx,ay+ny,.06),P(bx+nx,by+ny,.06),P(bx-nx,by-ny,.06),P(ax-nx,ay-ny,.06),black);
   }
   const tip=[.12*b.dir,.06];
   sq(P(tip[0]+.07*b.dir,tip[1]+.08,.06),P(tip[0]-.09*b.dir,tip[1]+.03,.06),P(tip[0]+.03*b.dir,tip[1]-.1,.06),
      P(tip[0]+.03*b.dir,tip[1]-.1,.06),black);
   done();
   count.warning++;
  }
 }

 // Speed limits: 50 in the built-up ranges, 70 outside, posted where the
 // range changes and repeated every 1.5 km. The slice carries its own 50.
 const limits=[];
 let zone=urban(start+80);
 limits.push([start+80,zone?50:70]);
 let lastSign=start+80;
 for(let s=start+82;s<finish;s+=2){
  const z=urban(s);
  if(z!==zone){zone=z;limits.push([inSlice(s)?slice[1]+24:s+12,z?50:70]);lastSign=s;}
  else if(s-lastSign>1500){limits.push([s,z?50:70]);lastSign=s;}
 }
 for(const [s0,v] of limits){
  let s=s0;
  while(nearMouth(s,1,5)||inSlice(s))s+=8;
  if(street.covers('sign_speed',s))continue;
  const f=frameAt(frames,s),u=railed(s,1)?f.w+1.1:f.w+1.2,done=mark('sign',s,u);
  post(s,u,2.6);
  const P=facing(s,u,2.15),sq=signs.at(s).quad;
  plate(sq,P,ngon(24,.42),red,.05);
  plate(sq,P,ngon(24,.32),white,.055);
  lettering(sq,String(v),(x,y)=>P(x,y-.15,.06),{height:.3,weight:.055,color:black,spacing:1.3});
  done();
  count.speed++;
 }

 // Delineator posts every 50 m where there is no rail: red-orange reflector
 // on the right, white pair on the left (traffic keeping right).
 for(let s=50;s<end-60;s+=50){
  if(inSlice(s)||nearGate(s,35))continue;
  for(const side of [-1,1]){
   if(railed(s,side)||nearMouth(s,side)||urban(s))continue;
   const f=frameAt(frames,s),u=side*(f.w+1.0),q=parts.at(s).quad,done=mark('delineator',s,u);
   box(q,f,u,.4,0,.12,1.2,.1,white);
   box(q,f,u,.86,0,.125,.22,.105,black);
   if(side>0)box(q,f,u,.86,-.06,.05,.16,.02,amber);
   else for(const y of [.8,.92])box(q,f,u,y,-.06,.04,.04,.02,white);
   done();
   count.delineators++;
  }
 }

 // Cat's eyes: low studs every 12 m between the centre lines.
 for(let s=6;s<end-6;s+=12){
  if(inSlice(s))continue;
  const f=frameAt(frames,s);
  if(f.div>.29)continue;
  const q=parts.at(s).quad;
  // A pale body as wide as the gap joined the two lines and read as a nick.
  box(q,f,0,.012,0,.07,.024,.11,[.16,.158,.15]);
  box(q,f,0,.014,-.057,.05,.014,.006,white);
  box(q,f,0,.014,.057,.05,.014,.006,amber);
  count.catseyes++;
 }

 // Bus lay-bys: a 2.8 m bay with tapered ends, its own kerb at the back
 // and a yellow dashed line along the bay mouth.
 for(const b of bays){
  const {side}=b;
  const P=(s,u,h=0)=>{const f=frameAt(frames,s);return location(f,side*(f.w+u),h);};
  const q=surfaces.at(b.k0),pq=parts.at(b.k0).quad,ln=lines.at(b.k0);
  for(let s=b.k0;s<b.k1-1e-6;s+=2){
   const t=Math.min(s+2,b.k1),da=bayDepth(b,s),db=bayDepth(b,t);
   q.flat(P(s,-.02,.004),P(t,-.02,.004),P(t,db,.004),P(s,da,.004),(k=>[.142*k,.136*k,.126*k])(.95+.1*(s*7%5)/5));
   // Back kerb.
   const kh=.12;
   pq(P(s,da,0),P(s,da,kh),P(t,db,kh),P(t,db,0),[.36,.338,.285]);
   pq(P(s,da,kh),P(s,da+.3,kh),P(t,db+.3,kh),P(t,db,kh),[.36,.338,.285]);
   pq(P(s,da+.3,kh),P(s,da+.3,-.3),P(t,db+.3,-.3),P(t,db,kh),[.36,.338,.285]);
   // Yellow dashes along the bay mouth.
   if(Math.floor(s/2)%2===0)ln.flat(P(s,-.18,.009),P(t,-.18,.009),P(t,-.06,.009),P(s,-.06,.009),busYellow);
  }
  // Painted box at the stop.
  for(const [s0,s1,u0,u1] of [[b.s-6,b.s+6,BAY.width-.3,BAY.width-.18],[b.s-6,b.s-5.88,.2,BAY.width-.18],
                              [b.s+5.88,b.s+6,.2,BAY.width-.18]])
   ln.flat(P(s0,u0,.009),P(s1,u0,.009),P(s1,u1,.009),P(s0,u1,.009),busYellow);
 }
 return count;
}
export {bayDepth};
