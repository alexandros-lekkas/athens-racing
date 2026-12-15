// Wall time includes the browser and presentation. Callback and GPU work
// can overlap. Neither can be derived by subtracting the other from wall.
// Reject implausible sustained means, including old rows from segmented timers.
export function validTiming(t) {
 if(!t)return t;
 const rejected=t.rejected||(t.gpu>0&&(!(t.wall>0)||t.gpu>1.25*t.wall||t.passMs>t.gpu)?'invalid':'');
 return rejected?{...t,rejected,gpu:null,pass:null,passMs:null}:t;
}
export function diagnose(t) {
 t=validTiming(t);
 if(t?.rejected)return 'GPU timing '+t.rejected;
 if(!(t?.wall>0))return 'unknown';
 if(t.wall<=18)return '60 fps budget met';
 if(!(t.gpu>0))return 'GPU timing unavailable';
 const graphics=t.gpu>=.75*t.wall,callback=t.callback>=.75*t.wall;
 if(graphics&&callback)return 'mixed';
 if(graphics)return 'GPU pressure';
 if(callback)return 'long callback';
 return 'unattributed';
}
