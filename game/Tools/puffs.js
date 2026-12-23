// Small particle bursts for contact (contact lane): dust off a bank or a
// kerb, leaves from a tree that is hit, glass from a shelter or a lamp,
// concrete chips off a wall, sparks off steel, steam and smoke from a
// crushed nose. Two draw calls (blended, additive), fixed pools, nothing
// allocated per frame; the effects lane's tyre smoke and rail sparks are
// separate (Tools/effects.js).
import * as T from 'three';
import {outputOnly} from './high-output.js';
import {night} from './night-light.js';

// Kinds: colour, alpha, size (m) start and end, life (s), gravity (m/s²,
// negative rises), drag (1/s), additive.
export const PUFF={
  spray: {color:[.72,.91,1],alpha:.68,size:[.18,.64],life:1.1,gravity:9.81,drag:1.2,ground:true},
  dust:  {color:[.56,.49,.40],alpha:.24,size:[.2,1.1],life:1.8,gravity:-.15,drag:2.2},
  chips: {color:[.62,.60,.56],alpha:1,  size:[.05,.05],life:2.5,gravity:9.81,drag:.3,ground:true},
  leaves:{color:[.30,.42,.18],alpha:1,  size:[.09,.09],life:4,  gravity:1.6,drag:1.4,ground:true,flutter:true},
  glass: {color:[.80,.92,.95],alpha:.9, size:[.04,.04],life:3,  gravity:9.81,drag:.2,ground:true},
  steam: {color:[.92,.93,.94],alpha:.17,size:[.1,.78],life:1.6,gravity:-1.2,drag:1.5},
  smoke: {color:[.16,.16,.17],alpha:.14,size:[.13,.85],life:2.6,gravity:-1,drag:1.2},
  sparks:{color:[1,.62,.22],  alpha:.76,size:[.026,.01],life:.31,gravity:9.81,drag:.6,add:true,ground:true},
  fluid: {color:[.05,.05,.05],alpha:.9, size:[.04,.04],life:1.2,gravity:9.81,drag:.2,ground:true},
};
const KINDS=Object.keys(PUFF);
const vertex=`
attribute vec4 tint;attribute float size;varying vec4 vTint;uniform float scale;
void main(){vTint=tint;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
 gl_PointSize=clamp(size*scale/max(.1,-mv.z),1.,256.);}`;
const fragment=`
varying vec4 vTint;uniform vec3 light;
void main(){vec2 d=gl_PointCoord-.5;float r=dot(d,d)*4.;if(r>1.)discard;
 #ifdef GLOWS
 gl_FragColor=vec4(vTint.rgb,vTint.a*(1.-r*r));
 #else
 // Dust, steam and water are lit by the hour's sun and sky; colours are display values.
 gl_FragColor=vec4(pow(vTint.rgb,vec3(2.2))*light,vTint.a*(1.-r*r));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 #endif
}`;

export function puffs(scene,{limit=480,sparks=160}={}){
  const pools=[],light={value:new T.Vector3(1,1,1)};
  let sun=null,fill=null;
  // Irradiance on a small loose particle over pi: the sun from its height, the
  // open sky, and a little of the car's own lamps after dark.
  function shine(){
    if(!sun||!fill)for(const o of scene.children??[]){
      if(o.isDirectionalLight&&o.castShadow&&o.intensity>0)sun??=o;
      if(o.isHemisphereLight)fill??=o;
    }
    if(!sun||!fill)return;
    const up=sun.position.y-sun.target.position.y,d=sun.position.distanceTo(sun.target.position)||1;
    const s=sun.intensity*(.35+.65*Math.max(0,up/d))*.3183,k=fill.intensity*.55,lamps=.035*Math.min(1,night[0].w/3600);
    light.value.set(sun.color.r*s+fill.color.r*k+lamps,sun.color.g*s+fill.color.g*k+lamps*.93,sun.color.b*s+fill.color.b*k+lamps*.82);
  }
  for(const add of [false,true]){
    const n=add?sparks:limit;
    const g=new T.BufferGeometry();
    const pos=new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage);
    const tint=new T.BufferAttribute(new Float32Array(n*4),4).setUsage(T.DynamicDrawUsage);
    const size=new T.BufferAttribute(new Float32Array(n),1).setUsage(T.DynamicDrawUsage);
    g.setAttribute('position',pos);g.setAttribute('tint',tint);g.setAttribute('size',size);g.setDrawRange(0,0);
    const mat=new T.ShaderMaterial({uniforms:{scale:{value:500},light,night:{value:outputOnly}},defines:add?{GLOWS:''}:{},vertexShader:vertex,fragmentShader:fragment,
      transparent:true,depthWrite:false,blending:add?T.AdditiveBlending:T.NormalBlending});
    const points=new T.Points(g,mat);
    points.name=add?'Contact sparks':'Contact puffs';points.frustumCulled=false;points.renderOrder=4;points.userData.cull=false;
    points.onBeforeRender=(r,s,camera)=>{
      if(!add)shine();
      const h=r.getDrawingBufferSize?.(_size).y||540;
      mat.uniforms.scale.value=camera.isPerspectiveCamera?h/(2*Math.tan(camera.fov*Math.PI/360)):h;
    };
    scene.add(points);
    pools.push({n,points,pos,tint,size,next:0,
      p:new Float32Array(n*3),v:new Float32Array(n*3),age:new Float32Array(n).fill(9),life:new Float32Array(n),
      kind:new Uint8Array(n),floor:new Float32Array(n),shade:new Float32Array(n)});
  }
  const _size=new T.Vector2();
  // A burst of `count` particles of `kind` at (x, y, z) (three.js world),
  // with velocity (vx, vy, vz) plus `spread` m/s random, on a ground at `floor`.
  function burst(kind,count,x,y,z,vx=0,vy=0,vz=0,spread=1,floor=y-.5){
    const K=PUFF[kind],k=KINDS.indexOf(kind),P=pools[K.add?1:0];
    for(let c=0;c<count;c++){
      const i=P.next;P.next=(P.next+1)%P.n;
      P.p[i*3]=x+(Math.random()-.5)*.2;P.p[i*3+1]=y+(Math.random()-.5)*.1;P.p[i*3+2]=z+(Math.random()-.5)*.2;
      P.v[i*3]=vx+(Math.random()-.5)*2*spread;P.v[i*3+1]=vy+Math.random()*spread;P.v[i*3+2]=vz+(Math.random()-.5)*2*spread;
      P.age[i]=0;P.life[i]=K.life*(.6+.8*Math.random());P.kind[i]=k;P.floor[i]=floor;P.shade[i]=.75+.5*Math.random();
    }
  }
  function update(dt){
    if(!(dt>0))return;
    const h=Math.min(dt,.05);
    for(const P of pools){
      let m=0;
      const A=P.pos.array,C=P.tint.array,S=P.size.array;
      for(let i=0;i<P.n;i++){
        if(P.age[i]>=P.life[i])continue;
        P.age[i]+=h;
        const K=PUFF[KINDS[P.kind[i]]],t=P.age[i]/P.life[i];
        if(t>=1)continue;
        const j=i*3,drag=Math.exp(-K.drag*h);
        P.v[j]*=drag;P.v[j+2]*=drag;P.v[j+1]=P.v[j+1]*drag-K.gravity*h;
        if(K.flutter){P.v[j]+=Math.sin(P.age[i]*7+i)*.12;P.v[j+2]+=Math.cos(P.age[i]*6+i)*.12;}
        P.p[j]+=P.v[j]*h;P.p[j+1]+=P.v[j+1]*h;P.p[j+2]+=P.v[j+2]*h;
        if(K.ground&&P.p[j+1]<P.floor[i]+.02){P.p[j+1]=P.floor[i]+.02;P.v[j+1]*=-.2;P.v[j]*=.5;P.v[j+2]*=.5;
          // Debris on the ground lies there until its life ends (leaves, chips and glass for a while).
          if(Math.abs(P.v[j+1])<.3){P.v[j]=P.v[j+1]=P.v[j+2]=0;}}
        const o=m*3,q=m*4,sh=P.shade[i];
        A[o]=P.p[j];A[o+1]=P.p[j+1];A[o+2]=P.p[j+2];
        const fade=K.ground?Math.min(1,(1-t)*4):(1-t)*(1-t)*Math.min(1,P.age[i]/.08);
        C[q]=Math.min(1,K.color[0]*sh);C[q+1]=Math.min(1,K.color[1]*sh);C[q+2]=Math.min(1,K.color[2]*sh);C[q+3]=K.alpha*fade;
        S[m]=K.size[0]+(K.size[1]-K.size[0])*Math.sqrt(t);
        m++;
      }
      P.points.geometry.setDrawRange(0,m);
      P.points.visible=m>0;
      if(m){P.pos.needsUpdate=P.tint.needsUpdate=P.size.needsUpdate=true;
        P.pos.clearUpdateRanges();P.pos.addUpdateRange(0,m*3);P.tint.clearUpdateRanges();P.tint.addUpdateRange(0,m*4);
        P.size.clearUpdateRanges();P.size.addUpdateRange(0,m);}
    }
  }
  function reset(){for(const P of pools){P.age.fill(9);P.points.geometry.setDrawRange(0,0);P.points.visible=false;}}
  function warm(renderer,camera){for(const P of pools){P.points.visible=true;renderer.compile(P.points,camera);P.points.visible=false;}}
  return {burst,update,reset,warm,get live(){return pools.reduce((a,P)=>a+P.points.geometry.drawRange.count,0);}};
}
