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
// Safari reports no deviceMemory; every 2 GB iPhone (6s to 8) stops at iOS 16 at the latest, so
// an iPhone on iOS 16 or older starts on Potato too. Newer iPhones have 3 GB or more. (The
// warm-up only ever lowers a tier, so capping every iPhone at Potato would keep them all there.)
const ORDER=['potato','low','medium','high','ultra'];
function smallPhone(nav){
 if(nav?.deviceMemory>0)return nav.deviceMemory<=2;
 const ios=+(nav?.userAgent?.match(/iPhone OS (\d+)_/)?.[1]??0);
 return ios>0&&ios<=16;
}
export function capStartTier([tier,why],nav=globalThis.navigator){
 const kind=deviceClass(nav);
 const cap=kind==='phone'?(smallPhone(nav)?['potato','phone with 2 GB or less']:['low','mobile device']):
  kind==='tablet'?['medium','tablet']:null;
 return cap&&ORDER.indexOf(tier)>ORDER.indexOf(cap[0])||cap?.[0]==='potato'?cap:[tier,why];
}
