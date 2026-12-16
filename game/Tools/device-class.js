// Phones, tablets and computers, from what the browser reports. iPadOS Safari presents itself as
// a Mac, so a Mac user agent with a multi-touch screen is an iPad, unless the browser says it is
// not mobile (Chromium on a Mac; iPad browsers do not report userAgentData).
export function deviceClass(nav=globalThis.navigator){
 const ua=nav?.userAgent??'',touch=(nav?.maxTouchPoints??0)>1;
 if(nav?.userAgentData?.mobile||/iPhone|iPod|Android.*Mobile/i.test(ua))return 'phone';
 if(/iPad|Tablet|Silk|Kindle/i.test(ua)||/Macintosh/.test(ua)&&touch&&nav?.userAgentData?.mobile!==false||/Android/i.test(ua))return 'tablet';
 return 'desktop';
}
// The most a device starts on before the warm-up and the low frame rate offer have measured it.
// Phones start on Low, or Potato with 2 GB of memory or less; tablets at most on Medium: their
// browsers stop a tab that holds too much (iOS Safari reloads it), and they rarely run High's
// shadows and full vegetation smoothly. A tier the player chooses is never capped.
const ORDER=['potato','low','medium','high','ultra'];
export function capStartTier([tier,why],nav=globalThis.navigator){
 const kind=deviceClass(nav);
 const cap=kind==='phone'?(nav?.deviceMemory>0&&nav.deviceMemory<=2?['potato','phone with 2 GB or less']:['low','mobile device']):
  kind==='tablet'?['medium','tablet']:null;
 return cap&&ORDER.indexOf(tier)>ORDER.indexOf(cap[0])||cap?.[0]==='potato'?cap:[tier,why];
}
