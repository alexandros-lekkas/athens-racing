import * as T from 'three';

// Only the player's private geometry is cut. Each end and corner can be
// released once per repair, so there are at most six objects to simulate.
export function looseParts(scene,shell,wheels,parts,drive){
  const bodies=[],originals=new Map(),projection={},frame={};
  const axle=new T.Vector3(),up=new T.Vector3(0,1,0);
  let detached=0;
  function bumper(end){
    const group=new T.Group(),pivot=new T.Vector3(end>0?1.92:-2.03,.34,0);
    group.name=end>0?'Loose front bumper':'Loose rear bumper';
    for(const {g,mesh,p0,n,lamp} of parts){
      if(lamp)continue;
      const idx=g.index?.array,keep=[],cut=[];
      for(let i=0;i<(idx?.length??n);i+=3){
        const a=idx?idx[i]:i,b=idx?idx[i+1]:i+1,c=idx?idx[i+2]:i+2;
        const x=end*(p0[3*a]+p0[3*b]+p0[3*c])/3;
        const y=(p0[3*a+1]+p0[3*b+1]+p0[3*c+1])/3;
        (x>(end>0?1.73:1.86)&&y<.54?cut:keep).push(a,b,c);
      }
      if(!cut.length)continue;
      if(!originals.has(g))originals.set(g,g.index);
      const piece=g.clone();piece.setIndex(cut);
      const skin=new T.Mesh(piece,mesh.material);
      skin.position.copy(pivot).negate();skin.castShadow=true;group.add(skin);
      g.dispose();g.setIndex(keep);
    }
    group.position.copy(shell.localToWorld(pivot));shell.getWorldQuaternion(group.quaternion);
    return group;
  }
  function release(i,p){
    const tyre=i<4,side=i%2?1:-1,end=i===4?1:-1;
    let obj;
    if(tyre){
      const w=wheels[i];
      obj=w.clone();obj.name='Loose '+w.name;
      w.getWorldPosition(obj.position);w.getWorldQuaternion(obj.quaternion);
      w.visible=false;
    }else obj=bumper(end);
    const forward=p.speed*(tyre?.8:.52)+(tyre?1:3*end);
    const v=new T.Vector3(forward,tyre?2.1:1.65,tyre?side*4:side*1.4).applyAxisAngle(up,-p.yaw);
    bodies.push({obj,v,tyre,s:p.s,age:0,spin:tyre?-forward/.335:6*end,rest:false});
    scene.add(obj);
  }
  function update(dt,p){
    const bits=drive.damage.loose;
    for(let i=0;i<6;i++)if(bits&~detached&(1<<i))release(i,p);
    detached=bits;
    for(const b of bodies){
      const {obj,v,tyre}=b,x=obj.position,w=drive.world;
      for(let left=Math.min(.25,dt);left>0;){
        const h=Math.min(left,1/90);left-=h;b.age+=h;
        // A second pass can knock a settled part away again.
        const dx=x.x-p.x,dz=x.z-p.y,c=Math.cos(p.yaw),s=Math.sin(p.yaw);
        const along=dx*c+dz*s,across=dz*c-dx*s;
        if(b.age>.55&&Math.abs(along)<2.36&&Math.abs(across)<1.17&&Math.abs(x.y-p.z)<1.1&&Math.abs(p.speed)>1.5){
          const kick=Math.sign(across||1)*4;
          v.set(c*p.speed*.85-s*kick,1.55,s*p.speed*.85+c*kick);
          b.age=0;b.spin=8;b.rest=false;
        }
        if(b.rest)break;
        v.y-=9.81*h;x.addScaledVector(v,h);
        const q=w.project(x.x,x.z,b.s,projection),f=w.frame(q.s,frame);
        b.s=q.s;
        const k=q.u>0?1:0,sign=k?1:-1;
        // Project the long axis of the tumbling fascia onto both
        // contact planes. A point test put half of it through the rail.
        axle.set(0,0,1).applyQuaternion(obj.quaternion);
        const radius=tyre?.335:.24+.87*Math.abs(axle.z*f.tx-axle.x*f.ty);
        const over=Math.abs(q.u)+radius-w.limit[k][f.i];
        if(over>0&&w.limitKind[k][f.i]){
          const nx=-f.ty*sign,nz=f.tx*sign,dot=Math.max(0,nx*v.x+nz*v.z);
          x.x-=nx*over;x.z-=nz*over;v.x-=1.32*dot*nx;v.z-=1.32*dot*nz;
        }
        const floor=f.z+(tyre?.335:.21+.87*Math.abs(axle.y));
        if(x.y<=floor){
          x.y=floor;v.y=v.y< -1?-v.y*(tyre?.48:.24):0;
          const speed=Math.hypot(v.x,v.z),drag=Math.max(0,1-h*(tyre?2.35:6.8)/Math.max(.001,speed));
          v.x*=drag;v.z*=drag;
          if(tyre){
            b.spin=(v.z*axle.x-v.x*axle.z)/.335;
          }else b.spin*=Math.exp(-h*6);
          b.rest=speed<.08&&!v.y;
        }
        obj.rotateZ(b.spin*h);
        if(!tyre)obj.rotateX(b.spin*.38*h);
      }
    }
  }
  function restore(){
    for(const {obj,tyre} of bodies){
      scene.remove(obj);
      if(!tyre)for(const m of obj.children)m.geometry.dispose();
    }
    for(const [g,index] of originals){g.dispose();g.setIndex(index);}
    for(let i=0;i<4;i++)if(detached&(1<<i))wheels[i].visible=true;
    originals.clear();bodies.length=detached=0;
  }
  return {update,restore,bodies};
}
