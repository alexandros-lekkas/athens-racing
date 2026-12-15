import {groundAt} from './course-terrain.js';
import {PART} from './town-facades.js';
import {lin,scale,WHITE,STEEL,WARM,NONE,add,mul} from './town-kit.js';

// A Byzantine parish church on one rectangular footprint: a nave under a
// tiled gable, a drum and tiled dome over the crossing, a semicircular
// apse to the east with a half dome, and a bell tower by the west door.
// OpenStreetMap tags are not baked into Content/Town.json, so the
// footprint is chosen by shape near the middle of Varkiza.

export function churchFits(b){
  if(b.o.length!==4||b.area<70||b.area>280)return false;
  const e=b.edges;
  if(!e.every((f,j)=>Math.abs(f.t[0]*e[(j+1)%4].t[0]+f.t[1]*e[(j+1)%4].t[1])<.15))return false;
  const L=Math.max(e[0].w,e[1].w),W=Math.min(e[0].w,e[1].w);
  return L/W>1.25&&L/W<2.6&&W>6.5&&b.high-b.low<2.2;
}

export function church(b,G,F,plants,road){
  const e=b.edges,long=e[0].w>=e[1].w?0:1;
  const A=e[long],S=e[(long+1)%4];
  const hl=(e[long].w+e[long+2].w)/4,hw=(e[(long+1)%4].w+e[(long+3)%4].w)/4;
  const c=b.o.reduce((a,p)=>[a[0]+p[0]/4,a[1]+p[1]/4],[0,0]);
  // East is Three -Z: the apse goes at the end of the long axis facing it.
  let ad=[A.t[0],A.t[1]];if(ad[1]>0)ad=[-ad[0],-ad[1]];
  const sd=[-ad[1],ad[0]];
  void S;
  const Yb=b.high+.35,H=6.2,R=hw*.45,ridge=Yb+H+R;
  const P=(u,v,y)=>[c[0]+ad[0]*u+sd[0]*v,y,c[1]+ad[1]*u+sd[1]*v];
  const plaster=lin(0xf1e6cf),stone=WHITE,tile=[1,.96,.93];
  const both=fn=>{fn(G,false);fn(F,true);};
  // Plinth down to the ground.
  const corners=[[-hl,-hw],[hl,-hw],[hl,hw],[-hl,hw]];
  for(let k=0;k<4;k++){
    const [u0,v0]=corners[k],[u1,v1]=corners[(k+1)%4];
    const g0=groundAt(P(u0,v0,0)[0],P(u0,v0,0)[2]),g1=groundAt(P(u1,v1,0)[0],P(u1,v1,0)[2]);
    both(B=>B.quad(P(u0,v0,Math.min(g0,g1)-.5),P(u1,v1,Math.min(g0,g1)-.5),P(u1,v1,Yb),P(u0,v0,Yb),PART.wall,stone));
  }
  // Walls: lower plaster band, then windowed bays; west front with the door.
  const bay=(B,a,b2,y0,y1,uv,glow=NONE)=>B.quad(a.concat(),b2,add(b2,[0,y1-y0,0]),add(a,[0,y1-y0,0]),uv,plaster,glow);
  const sideWall=(B,far,v)=>{
    const n=Math.max(2,Math.round(hl*2/3));
    for(let k=0;k<n;k++){
      const u0=-hl+2*hl*k/n,u1=-hl+2*hl*(k+1)/n;
      const a=v<0?P(u0,v,Yb):P(u1,v,Yb),bb=v<0?P(u1,v,Yb):P(u0,v,Yb);
      bay(B,a,bb,Yb,Yb+3,PART.white);
      bay(B,add(a,[0,3,0]),add(bb,[0,3,0]),Yb+3,Yb+H,far?PART.white:PART.churchWin,scale(WARM,.45));
    }
  };
  both((B,far)=>{sideWall(B,far,-hw);sideWall(B,far,hw);});
  // West front: door in the middle, plaster either side, round window above.
  both((B,far)=>{
    const u=-hl;
    B.quad(P(u,hw,Yb),P(u,1.5,Yb),P(u,1.5,Yb+H),P(u,hw,Yb+H),PART.white,plaster);
    B.quad(P(u,-1.5,Yb),P(u,-hw,Yb),P(u,-hw,Yb+H),P(u,-1.5,Yb+H),PART.white,plaster);
    B.quad(P(u,1.5,Yb),P(u,-1.5,Yb),P(u,-1.5,Yb+3.2),P(u,1.5,Yb+3.2),far?PART.white:PART.churchDoor,plaster);
    B.quad(P(u,1.5,Yb+3.2),P(u,-1.5,Yb+3.2),P(u,-1.5,Yb+H),P(u,1.5,Yb+H),far?PART.white:PART.churchWin,plaster,scale(WARM,.45));
    // East wall behind the apse.
    B.quad(P(hl,-hw,Yb),P(hl,hw,Yb),P(hl,hw,Yb+H),P(hl,-hw,Yb+H),PART.white,plaster);
    // Gables and the tiled roof.
    for(const u of [-hl,hl]){
      const uv=PART.white;
      B.tri(P(u,-hw,Yb+H),P(u,hw,Yb+H),P(u,0,ridge),[[uv[0],uv[1]],[uv[2],uv[1]],[(uv[0]+uv[2])/2,uv[3]]],plaster);
    }
    for(const s of [-1,1]){
      B.quad(P(-hl-.3,s*(hw+.35),Yb+H-.16),P(hl+.3,s*(hw+.35),Yb+H-.16),P(hl+.3,0,ridge+.05),P(-hl-.3,0,ridge+.05),PART.tiles,tile);
    }
  });
  // West entrance steps from the ground up to the door.
  {
    const f=P(-hl-1.2,0,0),gs=groundAt(f[0],f[2]);
    const n=Math.max(1,Math.min(8,Math.ceil((Yb-gs)/.17))),h=(Yb-gs)/n;
    for(let k=0;k<n;k++){
      const top=gs+h*(k+1),u=-hl-.32*(n-k)+.16;
      G.box(P(u,0,(top+gs-.25)/2),[ad[0],0,ad[1]],.16,(top-gs+.25)/2,1.6,{side:PART.kerb,top:PART.paving},[.95,.93,.9],{bottom:1});
    }
  }
  // Drum and dome over the crossing.
  const r=Math.min(hw*.55,2.7),y0=ridge-.4,dh=2.4;
  const ring=(rad,y,n=8,u=0)=>Array.from({length:n+1},(_,k)=>{const t=k/n*Math.PI*2;return P(u+Math.cos(t)*rad,Math.sin(t)*rad,y);});
  both((B,far)=>{
    const lo=ring(r,y0),hi=ring(r,y0+dh);
    for(let k=0;k<8;k++)B.quad(lo[k],lo[k+1],hi[k+1],hi[k],far?PART.white:PART.churchWin,plaster,scale(WARM,.4));
    // Cornice.
    const cl=ring(r+.18,y0+dh),ch=ring(r+.18,y0+dh+.18);
    for(let k=0;k<8;k++)B.quad(cl[k],cl[k+1],ch[k+1],ch[k],PART.edge,plaster);
    // Dome: three rings of tiles.
    const rows=far?2:3;
    for(let j=0;j<rows;j++){
      const a0=j/rows*Math.PI/2,a1=(j+1)/rows*Math.PI/2;
      const r0=(r+.15)*Math.cos(a0),r1=(r+.15)*Math.cos(a1),h0=y0+dh+.18+(r+.15)*Math.sin(a0)*.9,h1=y0+dh+.18+(r+.15)*Math.sin(a1)*.9;
      const A0=ring(r0,h0),A1=ring(Math.max(.01,r1),h1);
      for(let k=0;k<8;k++){
        if(j===rows-1){const uv=PART.tiles;B.tri(A0[k],A0[k+1],A1[k],[[uv[0],uv[1]],[uv[2],uv[1]],[(uv[0]+uv[2])/2,uv[3]]],tile);}
        else B.quad(A0[k],A0[k+1],A1[k+1],A1[k],PART.tiles,tile);
      }
    }
  });
  const top=y0+dh+.18+(r+.15)*.9;
  crossOn(G,P(0,0,top),ad);
  // Apse: half octagon with a half dome.
  const ar=Math.min(hw*.6,3.2),ah=H-1.2;
  both((B,far)=>{
    const lo=[],hi=[];
    for(let k=0;k<=4;k++){const t=-Math.PI/2+k/4*Math.PI;lo.push(P(hl+Math.cos(t)*ar,Math.sin(t)*ar,Yb));hi.push(P(hl+Math.cos(t)*ar,Math.sin(t)*ar,Yb+ah));}
    for(let k=0;k<4;k++){
      B.quad(lo[k],lo[k+1],hi[k+1],hi[k],k===1||k===2?(far?PART.white:PART.churchWin):PART.white,plaster,k===1||k===2?scale(WARM,.4):NONE);
      const g0=groundAt(lo[k][0],lo[k][2]),g1=groundAt(lo[k+1][0],lo[k+1][2]);
      B.quad(add(lo[k],[0,Math.min(g0,g1)-.5-Yb,0]),add(lo[k+1],[0,Math.min(g0,g1)-.5-Yb,0]),lo[k+1],lo[k],PART.wall,stone);
      const apex=P(hl,0,Yb+ah+ar*.55),uv=PART.tiles;
      B.tri(hi[k],hi[k+1],apex,[[uv[0],uv[1]],[uv[2],uv[1]],[(uv[0]+uv[2])/2,uv[3]]],tile);
    }
  });
  // Bell tower at the west front, on the side away from the road.
  const away=(()=>{const p=P(-hl,hw,0),q=P(-hl,-hw,0);return road(p[0],p[2],60).gap>road(q[0],q[2],60).gap?1:-1;})();
  const tc=[-hl-1.5,away*(hw-1.3)],ts=1.3,th=Yb+8.6;
  const tx=[ad[0],0,ad[1]];
  const tp=(u,v,y)=>P(tc[0]+u,tc[1]+v,y);
  const gmin=Math.min(...[[-ts,-ts],[ts,-ts],[ts,ts],[-ts,ts]].map(([u,v])=>{const p=tp(u,v,0);return groundAt(p[0],p[2]);}));
  both((B,far)=>{
    const sq=[[-ts,-ts],[ts,-ts],[ts,ts],[-ts,ts]];
    for(let k=0;k<4;k++){
      const [u0,v0]=sq[k],[u1,v1]=sq[(k+1)%4];
      B.quad(tp(u0,v0,gmin-.4),tp(u1,v1,gmin-.4),tp(u1,v1,th),tp(u0,v0,th),PART.white,plaster);
      B.quad(tp(u0,v0,th),tp(u1,v1,th),tp(u1,v1,th+2.6),tp(u0,v0,th+2.6),far?PART.white:PART.belfry,plaster);
      const apex=tp(0,0,th+3.9),uv=PART.tiles;
      B.tri(tp(u0*1.12,v0*1.12,th+2.75),tp(u1*1.12,v1*1.12,th+2.75),apex,[[uv[0],uv[1]],[uv[2],uv[1]],[(uv[0]+uv[2])/2,uv[3]]],tile);
    }
    B.box(tp(0,0,th+2.68),tx,ts+.15,.08,ts+.15,{side:PART.edge,top:PART.edge,bottom:PART.ceiling},plaster,{});
    B.box(tp(0,0,th),tx,ts+.08,.08,ts+.08,{side:PART.edge,top:PART.edge,bottom:PART.ceiling},plaster,{});
  });
  crossOn(G,tp(0,0,th+3.9),ad);
  // Cypresses either side of the forecourt.
  for(const s of [-1,1]){
    const p=P(-hl-4,s*(hw+1.2),0);
    plants.push({kind:'cypress',v:s+1,x:p[0],y:groundAt(p[0],p[2])-.1,z:p[2],s:.75,i:b.i});
  }
  b.floor=Yb;b.floors=2;
  return {roof:top+1.2};
}

function crossOn(B,o,ad){
  const x=[ad[0],0,ad[1]],z=[-ad[1],0,ad[0]];
  B.box(add(o,[0,.6,0]),z,.05,.6,.05,{side:PART.white},[.72,.62,.38],{});
  B.box(add(o,[0,.85,0]),z,.32,.05,.05,{side:PART.white},[.72,.62,.38],{});
  void x;
}

export {STEEL,mul};
