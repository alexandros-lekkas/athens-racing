// Feel lane: Settings › Driving › Gearbox. Automatic is the car's own D. Manual
// sequential holds the selector in M every step: the paddles (Q E, bumpers)
// shift, the lever does nothing, and in Sport the engine is held on the
// limiter rather than shifted up (Tools/z4.js, as the real car's M mode).
export function holdManual(drive,controls){
  if(controls)controls.gearLever=false;
  const P=drive.pt;
  if(P&&P.selector!=='M'){P.selector='M';P.manual=0;}
}
