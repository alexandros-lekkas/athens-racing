import * as T from 'three';

// The racing line drawn on the road, build b: chevrons (feel lane,
// Settings › Driving › Racing line). Short arrow marks painted along the
// line from Tools/assists.js, pointing the way. Sparse and pale where the car
// can keep its speed (one every 16 m); where the car, at its current speed,
// has to be braking (a comfortable COMFORT m/s² down to what the line can
// carry further on), they turn a muted red and close up to 8 m and then 4 m,
// so a braking zone reads as a quickening rhythm. The marks are fixed to the
// road (every 2 m station is a possible mark), so nothing swims; they fade in
// and out instead of popping.
//
// One mesh, one draw call: at most SLOTS chevrons of 4 triangles, rebuilt in
// place each frame without allocating. Lit like the road's own paint (night
// headlamps and street lamps light it; no glow), drawn after the opaque road
// a few millimetres up with a polygon offset as the tyre marks are, below the
// chalk paint's height, half transparent, so the road's markings stay on top.
// Off: hidden and nothing computed; the line itself is built the first time
// the setting is on.

const SLOTS=64,VERTS=6;
const COMFORT=8;            // m/s², the braking the cue asks for
const LIFT=.004;            // m above the bed (paint is at 7 mm)
const WHITE=[.74,.73,.68],RED=[.5,.07,.045];
const SHOW={countdown:1,running:1,paused:1};
const GLOW={dusk:.003,night:.006};
const sstep=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};

export function racingLineView(scene,host){
  const n3=SLOTS*VERTS;
  const pos=new T.BufferAttribute(new Float32Array(n3*3),3).setUsage(T.DynamicDrawUsage);
  const nor=new T.BufferAttribute(new Float32Array(n3*3),3).setUsage(T.DynamicDrawUsage);
  const col=new T.BufferAttribute(new Float32Array(n3*4),4).setUsage(T.DynamicDrawUsage);
  // x: across the stroke (0 outer edge, 1 inner), y: along (0 at the back end).
  const str=new T.BufferAttribute(new Float32Array(n3*2),2).setUsage(T.DynamicDrawUsage);
  // Vertices per chevron: 0 tip, 1 notch, 2/3 back left outer/inner,
  // 4/5 back right outer/inner. Wound counter-clockwise seen from above.
  const index=new Uint16Array(SLOTS*12);
  for(let c=0;c<SLOTS;c++){
    const v=c*VERTS;
    index.set([v,v+2,v+3, v,v+3,v+1, v,v+1,v+5, v,v+5,v+4],c*12);
  }
  const geo=new T.BufferGeometry();
  geo.setIndex(new T.BufferAttribute(index,1));
  geo.setAttribute('position',pos);
  geo.setAttribute('normal',nor);
  geo.setAttribute('color',col);
  geo.setAttribute('stroke',str);
  geo.setDrawRange(0,0);
  const ATTRS=[pos,nor,col,str];

  const glow={value:0};
  const mat=new T.MeshStandardMaterial({
    name:'Racing line paint',vertexColors:true,roughness:.7,metalness:0,
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4,
  });
  mat.customProgramCacheKey=()=>'racing-line-b-1';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.lineGlow=glow;
    shader.vertexShader='attribute vec2 stroke;\nvarying vec2 vStroke;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvStroke=stroke;');
    shader.fragmentShader='varying vec2 vStroke;\nuniform float lineGlow;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      // Coverage of the stroke and the back ends, so far marks thin out
      // instead of shimmering.
      vec2 lineFw=max(fwidth(vStroke),vec2(1e-5));
      float lineAcross=clamp(min(vStroke.x,1.-vStroke.x)/lineFw.x+.5,0.,1.)*clamp(1./lineFw.x,.2,1.);
      diffuseColor.a*=lineAcross*clamp(vStroke.y/lineFw.y+.5,0.,1.);`)
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*lineGlow;');
  };
  const mesh=new T.Mesh(geo,mat);
  mesh.name='Racing line';
  mesh.frustumCulled=false;
  mesh.matrixAutoUpdate=false;
  mesh.renderOrder=1;
  mesh.receiveShadow=true;
  mesh.castShadow=false;
  mesh.userData.mirror=false;
  mesh.visible=false;
  scene.add(mesh);

  let line=null,env=null,brakeW=null,q=null,from=0;
  let master=0,reach=120,fresh=-1,lastS=-1e9;
  const lo={},fr={};
  function build(){
    line=host.aids.line;
    const n=line.n,step=line.step;
    from=line.from;const speed=line.speed;
    // What the car must be doing at each station to make every later point
    // of the line braking at COMFORT: the line's speed with a gentler
    // backward pass. brakeW: 1 where that envelope is falling (a braking
    // zone), 0 through the corner and on the way out.
    env=new Float32Array(n);brakeW=new Float32Array(n);q=new Float32Array(n);
    env[n-1]=speed[n-1];
    for(let i=n-2;i>=0;i--)env[i]=Math.min(speed[i],Math.sqrt(env[i+1]*env[i+1]+2*COMFORT*step));
    for(let i=0;i<n-1;i++)brakeW[i]=sstep(1,4,(env[i]*env[i]-env[i+1]*env[i+1])/(2*step));
  }

  // station(): the frame and the line's offset at station ss; put(): vertex
  // i at `c` m across the line there, with its stroke coordinates.
  let X=0,Y=0,H=0,TX=1,TY=0;
  function station(ss,lift){
    line.at(ss,lo);host.world.frame(ss,fr);
    X=fr.x;Y=fr.y;H=fr.z+lift;TX=fr.tx;TY=fr.ty;
    return lo.offset;
  }
  function put(i,u,c,sx,sy){
    const p=pos.array,k=i*3,o=u+c;
    p[k]=X-TY*o;p[k+1]=H;p[k+2]=Y+TX*o;
    str.array[i*2]=sx;str.array[i*2+1]=sy;
  }

  function hide(){
    if(mesh.visible){mesh.visible=false;geo.setDrawRange(0,0);}
    master=0;fresh=-1;
  }

  return {
    update(p,dt,state){
      const setting=host.settings.line;
      if(!setting||setting==='off'||!SHOW[state])return hide();
      if(!line){build();fresh=-1;}
      const v=Math.abs(p.speed||0),s0=p.s;
      if(s0<lastS-20)fresh=-1;     // a restart: every mark is new
      lastS=s0;
      const snap=!(dt>0);
      master=snap?1:master+(1-master)*(1-Math.exp(-dt*4));
      const potato=host.quality?.tier==='potato';
      const want=Math.max(100,Math.min(230,80+3.3*v))*(potato?.75:1);
      reach=snap?want:reach+(want-reach)*(1-Math.exp(-dt*1.5));
      glow.value=GLOW[scene.userData.daylight]??0;
      const up=snap?1:1-Math.exp(-dt/.12),down=snap?1:1-Math.exp(-dt/.45);

      const n=line.n;
      let k0=Math.ceil((s0-3-from)/line.step);if(k0&1)k0++;
      k0=Math.max(0,k0);
      const k1=Math.min(n-2,Math.floor((s0+reach-from)/line.step));
      const cA=col.array,nA=nor.array;
      let slot=0;
      for(let k=k0;k<=k1&&slot<SLOTS;k+=2){
        // How much faster than the envelope the car would be here if it held
        // its speed, in a braking zone only.
        const ex=Math.max(0,v-env[k])*brakeW[k];
        if(k>fresh)q[k]=ex;else q[k]+=(ex-q[k])*(ex>q[k]?up:down);
        const e=q[k];
        const red=sstep(.3,3,e),l1=sstep(.5,3,e),l2=sstep(4,9,e);
        const w=k%8===0?1:k%4===0?l1:l2;
        if(w<.01)continue;
        const s=from+k*line.step,d=s-s0;
        const a=w*master*(.42+.3*red)*sstep(-3,1.5,d)*(1-sstep(.62*reach,reach,d));
        if(a<.004)continue;
        // Far marks stretch along the road so they keep a pixel or two of
        // height; never longer than 60% of the gap to the next mark.
        const gap=16/(1+l1+2*l2),dd=Math.max(0,d);
        const L=Math.max(2.2,Math.min(2.4+.04*Math.max(0,d-25),.6*gap));
        const W=.5+.12*red,tw=Math.min(.19+.0015*dd,.8*W),notch=Math.min(tw*L/W,.7*L);
        const lift=LIFT+.00012*dd;
        const b=slot*VERTS;
        // Back, notch, tip (in this order so the tip's frame sets the normal).
        let u=station(s-L,lift);const hb=H;
        put(b+2,u,-W,0,0);put(b+3,u,-W+tw,1,0);put(b+4,u,W,0,0);put(b+5,u,W-tw,1,0);
        u=station(s-notch,lift);put(b+1,u,0,1,(L-notch)/L);
        u=station(s,lift);put(b,u,0,0,1);
        // Up, tilted by the grade between back and tip.
        const g=(H-hb)/L,nl=1/Math.sqrt(1+g*g),nx=-g*TX*nl,nz=-g*TY*nl;
        for(let j=0;j<VERTS;j++){
          const i=b+j;
          nA[i*3]=nx;nA[i*3+1]=nl;nA[i*3+2]=nz;
          cA[i*4]=WHITE[0]+(RED[0]-WHITE[0])*red;cA[i*4+1]=WHITE[1]+(RED[1]-WHITE[1])*red;
          cA[i*4+2]=WHITE[2]+(RED[2]-WHITE[2])*red;cA[i*4+3]=a;
        }
        slot++;
      }
      if(k1>fresh)fresh=k1;
      geo.setDrawRange(0,slot*12);
      mesh.visible=slot>0;
      if(!slot)return;
      for(let i=0;i<ATTRS.length;i++){
        const attr=ATTRS[i];
        attr.clearUpdateRanges();attr.addUpdateRange(0,slot*VERTS*attr.itemSize);attr.needsUpdate=true;
      }
    },
  };
}
