// Touch control maths in plain node (no browser, no packages): the steering slider and wheel,
// pedal feathering, tilt in both landscape orientations, layout clamping, saved settings and the
// rotate prompt's decision. Tests/mobile.mjs drives the real controls in Chromium.
import assert from 'node:assert/strict';
import {dragOrigin,sliderSteer,sliderFull,wheelSteer,angleAt,wrap180,pedalLevel,pedalAt,pedalBoxes,tiltAngle,tiltSteer,screenAngle,smooth,
  unitFor,groupSizes,place,fractionFor,loadTouch,saveTouch,sanitize,TOUCH_KEY,SENS,SIZES} from '../Tools/touch-math.js';
import {orientState} from '../Tools/touch-orient.js';

const near=(a,b,e=1e-6,m='')=>assert.ok(Math.abs(a-b)<=e,`${m} ${a} vs ${b}`);
let checks=0;const check=(name,f)=>{f();checks++;console.log('ok',name);};

check('slider: dead zone, gentle centre, full lock at 70 px x size',()=>{
  const full=sliderFull(1,1);
  assert.equal(full,70);
  assert.equal(sliderFull(1.3,1),91);
  assert.equal(sliderSteer(0,full),0);
  assert.equal(sliderSteer(2,full),0,'2 px is inside the dead zone');
  assert.equal(sliderSteer(-2.7,full),0);
  // Far past full lock the centre follows, so easing back 30% of the travel starts to unwind.
  for(const way of [-1,1]){
    assert.equal(dragOrigin(100,100+way*1.3*full,full),100);
    const x=100+way*3*full,x0=dragOrigin(100,x,full);
    assert.ok(Math.abs(sliderSteer(x-x0,full))===1&&Math.abs(sliderSteer(x-way*.5*full-x0,full))<1);
  }
  const small=sliderSteer(7,full);
  assert.ok(small>0&&small<.06,'10% travel gives under 6% steer: '+small);
  near(sliderSteer(70,full),1);near(sliderSteer(140,full),1);near(sliderSteer(-70,full),-1);
  // Monotonic and odd.
  let last=0;
  for(let dx=0;dx<=80;dx+=.5){const s=sliderSteer(dx,full);assert.ok(s>=last-1e-12);near(sliderSteer(-dx,full),-s);last=s;}
  // Halfway is gentler than linear, so small corrections stay small.
  assert.ok(sliderSteer(35,full)<.4);
  // Sensitivity shortens the travel.
  assert.ok(sliderFull(1,SENS.at(-1))<sliderFull(1,1)&&sliderFull(1,SENS[0])>sliderFull(1,1));
});

check('wheel: angle around the hub, about 100 degrees to full lock',()=>{
  near(angleAt(0,-10,0,0),0);near(angleAt(10,0,0,0),90);near(angleAt(-10,0,0,0),-90);
  near(wrap180(350),-10);near(wrap180(-190),170);near(wrap180(180),180);
  assert.equal(wheelSteer(2),0);near(wheelSteer(100),1);near(wheelSteer(-150),-1);
  assert.ok(wheelSteer(30)>.25&&wheelSteer(30)<.3);
  near(wheelSteer(50,2),1,1e-9,'double sensitivity halves the turn');
});

check('pedals: .25 at the bottom edge, full by 70% of the height, rolling between them',()=>{
  const top=100,bottom=200;
  near(pedalLevel(200,top,bottom),.25);
  near(pedalLevel(130,top,bottom),1);
  near(pedalLevel(100,top,bottom),1);near(pedalLevel(60,top,bottom),1);
  near(pedalLevel(165,top,bottom),.25+.75*.35/.7);
  near(pedalLevel(230,top,bottom),.25,1e-9,'below the pedal it stays at the light end');
  let last=0;for(let y=210;y>=90;y--){const v=pedalLevel(y,top,bottom);assert.ok(v>=last);last=v;}
  const P=pedalBoxes(60),at=(x,y)=>pedalAt(x,y,{gas:P.gas,brake:P.brake},18);
  assert.equal(at(P.gas.x+P.gas.w/2,P.gas.y+P.gas.h/2),'gas');
  assert.equal(at(P.brake.x+P.brake.w/2,P.brake.y+P.brake.h/2),'brake');
  // A thumb rolling left from the gas reaches the brake through the gap.
  const y=P.brake.y+P.brake.h*.6,seen=[];
  for(let x=P.gas.x+P.gas.w/2;x>=P.brake.x;x-=2){const w=at(x,y);if(seen.at(-1)!==w)seen.push(w);}
  assert.deepEqual(seen,['gas','brake']);
  assert.equal(at(P.gas.x+P.gas.w+60,y),null,'sliding well off the group lets go');
  // Mirrored for left-handed play: whichever is left of the split.
  const m={gas:{...P.gas,x:0},brake:{...P.brake,x:P.gas.w+12}};
  assert.equal(pedalAt(5,y,m,18),'gas');assert.equal(pedalAt(m.brake.x+5,y,m,18),'brake');
});

// Gravity in the screen plane for a phone turned `turn` degrees clockwise from upright portrait
// and leaned back `lean` degrees, as deviceorientation reports it (beta in [-90,90] here).
function pose(turn,lean){
  const t=turn*Math.PI/180,l=lean*Math.PI/180;
  const gx=Math.sin(t)*Math.cos(l),gy=-Math.cos(t)*Math.cos(l);
  const beta=Math.asin(-gy)*180/Math.PI,gamma=Math.asin(Math.max(-1,Math.min(1,gx/Math.cos(beta*Math.PI/180))))*180/Math.PI;
  return {beta,gamma};
}
check('tilt: level in both landscapes, clockwise steers right, flat phones ignored',()=>{
  near(screenAngle(90),90);near(screenAngle(undefined,-90),270);near(screenAngle(undefined,undefined),0);near(screenAngle(-90),270);
  for(const lean of [0,30,50]){
    // Landscape with the top to the left (screen angle 90) is a 90 degree anticlockwise turn.
    for(const [angle,turn] of [[90,-90],[270,90]]){
      const level=pose(turn,lean),right=pose(turn+12,lean),left=pose(turn-12,lean);
      near(tiltAngle(level.beta,level.gamma,angle),0,1e-6,`level, screen ${angle}, lean ${lean}`);
      near(tiltAngle(right.beta,right.gamma,angle),12,1e-6,'clockwise');
      near(tiltAngle(left.beta,left.gamma,angle),-12,1e-6,'anticlockwise');
      assert.ok(tiltSteer(tiltAngle(right.beta,right.gamma,angle))>0,'clockwise is steer right');
      assert.ok(tiltSteer(tiltAngle(left.beta,left.gamma,angle))<0);
    }
  }
  // iOS can report the same pose past vertical as beta +-180 with gamma mirrored.
  const p=pose(-80,40);
  near(tiltAngle(180-p.beta,-p.gamma,90),tiltAngle(p.beta,p.gamma,90),1e-6,'flipped Euler angles');
  // Portrait upright reads level at screen angle 0.
  near(tiltAngle(90,0,0),0);
  // Flat on a table (or nearly): no reading, so steering holds and decays.
  assert.equal(tiltAngle(0,0,90),null);assert.equal(tiltAngle(8,-10,90),null);assert.equal(tiltAngle(null,0,90),null);
  assert.ok(tiltAngle(0,-40,90)!=null);
  // About 30 degrees is full lock; a small dead zone.
  assert.equal(tiltSteer(1),0);near(tiltSteer(30),1);near(tiltSteer(-45),-1);near(tiltSteer(15,2),1);
  // Low-pass: a step reaches most of the way in a tenth of a second; no reading decays slowly.
  let v=0;for(let i=0;i<6;i++)v=smooth(v,1,1/60);assert.ok(v>.8&&v<1);
  // A 10 degree turn arrives within 50 ms; a still hand's shake is cut to a third.
  const turn=tiltSteer(10);let n=0;for(v=0;v<.9*turn;n++)v=smooth(v,turn,1/60);assert.ok(n<=3,`${n} frames to turn`);
  let hi=-1,lo=1;v=tiltSteer(5);for(let i=0;i<300;i++){v=smooth(v,tiltSteer(5+.6*Math.sin(i/60*54)),1/60);if(i>60){hi=Math.max(hi,v);lo=Math.min(lo,v);}}
  assert.ok(hi-lo<.45*(tiltSteer(5.6)-tiltSteer(4.4)),'shake is smoothed');
  const held=smooth(.5,null,1/60);assert.ok(held<.5&&held>.48);
});

const view=(W,H,i=[0,0,0,0])=>({W,H,top:i[0],right:i[1],bottom:i[2],left:i[3]});
const inside=(b,v,m=12)=>b.x>=v.left+m-1e-6&&b.y>=v.top+m-1e-6&&b.x+b.w<=v.W-v.right-m+1e-6&&b.y+b.h<=v.H-v.bottom-m+1e-6;
const overlap=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
check('layout: defaults in the corners, inside the safe area, no overlaps, left-handed mirror',()=>{
  const settings={pos:{},left:false};
  for(const v of [view(844,390,[0,47,21,47]),view(667,375),view(568,320),view(390,844,[47,0,34,0]),view(1180,820,[24,0,20,0]),view(390,220)]){
    for(const size of SIZES){
      const u=unitFor(v.W,v.H,size),sizes=groupSizes(u,v),b=place(v,settings,sizes);
      for(const g of ['steer','pedals','utility'])assert.ok(inside(b[g],v)||sizes[g][0]>v.W-v.left-v.right-24||sizes[g][1]>v.H-v.top-v.bottom-24,`${g} ${v.W}x${v.H} ${size}`);
      if(size===1&&v.H>=320)assert.ok(!overlap(b.steer,b.pedals),`steer and pedals apart at ${v.W}x${v.H}`);
      assert.ok(b.steer.x<b.pedals.x,'steering on the left');
      const m=place(v,{...settings,left:true},sizes);
      assert.ok(m.steer.x>m.pedals.x,'left-handed: pedals on the left');
      near(m.steer.x-v.left,(v.W-v.right)-(b.steer.x+b.steer.w),1e-6,'mirror');
    }
  }
  // Saved fractions far outside are clamped; a dragged box round-trips through its fraction.
  const v=view(667,375),u=unitFor(667,375,1),sizes=groupSizes(u,v);
  const s=sanitize({pos:{steer:[-3,9],pedals:[.4,.3]}});
  assert.deepEqual(s.pos.steer,[0,1]);
  const b=place(v,s,sizes);assert.ok(inside(b.steer,v)&&inside(b.pedals,v));
  for(const left of [false,true]){
    const f=fractionFor(v,{left},sizes.pedals,200,90);
    const again=place(v,{left,pos:{pedals:f}},sizes).pedals;
    near(again.x,200,.02);near(again.y,90,.02);
  }
  // A narrow portrait screen shrinks the steering zone rather than covering the pedals.
  const p=view(390,844),ps=groupSizes(unitFor(390,844,1.3),p);
  assert.ok(ps.steer[0]+ps.pedals[0]<=390-24);
});

check('saved settings: storage null, broken JSON, unknown values, round trip',()=>{
  const d=loadTouch(null);
  assert.deepEqual(d,{mode:'slider',sens:1,size:1,left:false,pos:{}});
  assert.equal(saveTouch(d,null),false);
  const mem=new Map(),store={getItem:k=>mem.has(k)?mem.get(k):null,setItem:(k,v)=>mem.set(k,String(v))};
  mem.set(TOUCH_KEY,'{oops');assert.deepEqual(loadTouch(store),d);
  mem.set(TOUCH_KEY,JSON.stringify({mode:'joystick',sens:9,size:'big',left:'yes',pos:{steer:[.5],pedals:['a',1],utility:[.2,.3]}}));
  assert.deepEqual(loadTouch(store),{...d,pos:{utility:[.2,.3]}});
  const mine={mode:'tilt',sens:1.2,size:1.15,left:true,pos:{steer:[.1,.9]}};
  assert.equal(saveTouch(mine,store),true);
  assert.deepEqual(loadTouch(store),mine);
  const throwing={getItem(){throw new Error('denied');},setItem(){throw new Error('full');}};
  assert.deepEqual(loadTouch(throwing),d);assert.equal(saveTouch(mine,throwing),false);
});

check('rotate prompt and small viewports',()=>{
  const base={screenShort:390,devicePortrait:true,embed:false,fullscreen:false,canFullscreen:false,dismissed:false};
  assert.deepEqual(orientState({...base,W:390,H:844}),{kind:'portrait',rotate:true,full:false});
  assert.equal(orientState({...base,W:844,H:390,devicePortrait:false}),null);
  assert.equal(orientState({...base,W:390,H:844,devicePortrait:false}).rotate,true,'an upright viewport always gains from turning');
  assert.equal(orientState({...base,W:667,H:375,devicePortrait:false}),null);
  assert.equal(orientState({...base,W:568,H:320,devicePortrait:false}),null);
  assert.equal(orientState({...base,W:820,H:1180,screenShort:820}),null,'tablets never see it');
  assert.equal(orientState({...base,W:390,H:844,dismissed:true}),null);
  assert.equal(orientState({...base,W:390,H:844,dismissed:new Set(['portrait'])}),null);
  assert.equal(orientState({...base,W:390,H:220,dismissed:new Set(['portrait'])}).kind,'small','dismissing upright play keeps the small-screen prompt');
  // The X card: 390x220 inside a phone held upright. Rotating helps; the embed can open /play.
  assert.deepEqual(orientState({...base,W:390,H:220,embed:true}),{kind:'small',rotate:true,full:true});
  assert.deepEqual(orientState({...base,W:220,H:390,embed:true}),{kind:'portrait',rotate:true,full:true});
  assert.deepEqual(orientState({...base,W:390,H:220,devicePortrait:false,canFullscreen:true}),{kind:'small',rotate:false,full:true});
  assert.deepEqual(orientState({...base,W:390,H:220,embed:true,fullscreen:true}),{kind:'small',rotate:true,full:false});
  // A small window on a tablet: no rotate glyph, still a way out.
  assert.deepEqual(orientState({...base,W:400,H:250,screenShort:820,canFullscreen:true}),{kind:'small',rotate:false,full:true});
});

console.log(`PASS touch-controls (${checks} groups)`);
