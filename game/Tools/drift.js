// Drift scoring (lane "modes"): points for holding the car sideways on a
// stage, fast and close to the edge, in chains that bank when the car
// straightens and are lost on contact or a spin. Pure: Tools/trial.js feeds it
// the drive every timed frame and draws the numbers.
//
// A drift is the body slipping more than ANGLE.min off its direction of
// travel above SPEED.min. While drifting it earns, per second,
//   angle (degrees, counted up to ANGLE.max) × speed (km/h) / 10 × proximity
// where proximity rises from 1 to PROXIMITY.most as the outside of the car
// comes within PROXIMITY.reach metres of the road's edge. Drifts less than
// LINK seconds apart join one chain; each joined drift adds STEP to the
// chain's multiplier (up to MOST). A chain banks (points × multiplier) LINK
// seconds after the last drift ends; a new contact, a spin past ANGLE.spin
// or the car stopping loses it.
export const ANGLE={min:12,max:55,spin:110};
export const SPEED={min:11};                 // m/s, about 40 km/h
export const PROXIMITY={reach:1.6,most:1.5};
export const LINK=1.4,STEP=.5,MOST=5;
const DEG=180/Math.PI;

export class DriftScore{
  constructor(){this.reset();}
  reset(){
    this.score=0;           // banked points
    this.chain=0;           // points in the open chain, before its multiplier
    this.multiplier=1;
    this.drifting=false;
    this.since=Infinity;    // seconds since the last drift ended
    this.best=0;            // the biggest single chain banked (points × multiplier)
    this.chains=0;          // chains banked
    this.lost=0;            // chains lost
    this.angle=0;           // the current slip angle in degrees, for the HUD
    this.contacts=null;
    this.event=null;        // 'bank' | 'lost' | null, for one frame
  }
  // dt seconds; drive the Drive (speed and lateral m/s in the car's frame,
  // offset, s, contacts); halfWidth(s) the road's half width at s.
  update(dt,drive,halfWidth){
    this.event=null;
    if(!(dt>0))return this;
    const speed=Math.abs(drive.speed??0),lateral=drive.lateral??0;
    const angle=speed>1?Math.atan2(Math.abs(lateral),drive.speed)*DEG:0;
    this.angle=angle;
    const contacts=drive.contacts??0;
    const hit=this.contacts!=null&&contacts>this.contacts;
    this.contacts=contacts;
    if(this.chain>0&&(hit||angle>ANGLE.spin||speed<2)){this.lose();return this;}
    const drifting=speed>=SPEED.min&&angle>=ANGLE.min&&angle<=ANGLE.spin;
    if(drifting){
      if(!this.drifting&&this.chain>0&&this.since<=LINK)this.multiplier=Math.min(MOST,this.multiplier+STEP);
      const edge=Number.isFinite(halfWidth?.(drive.s))?halfWidth(drive.s)-Math.abs(drive.offset??0)-.95:Infinity;
      const near=Math.max(0,Math.min(1,1-edge/PROXIMITY.reach));
      const proximity=1+(PROXIMITY.most-1)*near;
      this.chain+=Math.min(angle,ANGLE.max)*speed*3.6/10*proximity*dt;
      this.since=0;
    }else{
      this.since+=dt;
      if(this.chain>0&&this.since>LINK)this.bank();
    }
    this.drifting=drifting;
    return this;
  }
  get pending(){return Math.round(this.chain*this.multiplier);}
  bank(){
    const points=this.pending;
    this.score+=points;this.best=Math.max(this.best,points);this.chains++;
    this.chain=0;this.multiplier=1;this.event='bank';
  }
  lose(){
    this.chain=0;this.multiplier=1;this.lost++;this.drifting=false;this.since=Infinity;this.event='lost';
  }
  // At the line an open chain still banks.
  finish(){
    if(this.chain>0)this.bank();
    return Math.round(this.score);
  }
}

// Points with thin-space thousands: 12 480.
export const formatPoints=n=>Math.round(n).toLocaleString('en-US').replace(/,/g,' ');
