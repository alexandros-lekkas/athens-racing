// What is redrawn beside the picture, now and then: a mirror, the dash's
// screens, the far shadow map, a side of the sky probe. Each is cheap by
// itself, but two or three in one frame make that frame late: a pause on a
// phone, an uneven picture on a fast screen. At most one goes a frame (the
// screens count on Low and Potato only): the one that has waited longest,
// counted in its own periods (1 is due, 0 not yet), so when there are more
// than the frames can take, all of them slow down alike.
export function frameTurn(waits){
 let turn='',most=1;
 for(const name in waits)if(waits[name]>=most&&(turn===''||waits[name]>most)){turn=name;most=waits[name];}
 return turn;
}
