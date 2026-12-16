// Starting tiers by device: phones Low (Potato with 2 GB or less), tablets at most Medium, computers uncapped.
import assert from 'node:assert/strict';
import {deviceClass,capStartTier} from '../Tools/device-class.js';
const iphone={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',maxTouchPoints:5};
const xapp={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Twitter for iPhone/10.70',maxTouchPoints:5};
// An iPhone 8 (2 GB) on its last iOS: Safari reports no deviceMemory.
const iphone8={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',maxTouchPoints:5};
const ipad={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',maxTouchPoints:5};
const mac={userAgent:ipad.userAgent,maxTouchPoints:0};
const android={userAgent:'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',maxTouchPoints:5,deviceMemory:8};
const cheap={...android,deviceMemory:2};
const tab={userAgent:'Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',maxTouchPoints:5};
const hints={userAgent:'Mozilla/5.0 (Linux; Android 10; K) Chrome/133 Safari/537.36',userAgentData:{mobile:true}};
// Chromium on a Mac with a touch monitor: Mac user agent and touch points, but userAgentData says not mobile.
const touchMac={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',maxTouchPoints:10,userAgentData:{mobile:false,platform:'macOS'}};
const touchLaptop={userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/133 Safari/537.36',maxTouchPoints:10};
for(const [nav,kind] of [[iphone,'phone'],[xapp,'phone'],[ipad,'tablet'],[mac,'desktop'],[android,'phone'],[tab,'tablet'],[hints,'phone'],[touchLaptop,'desktop'],[touchMac,'desktop']])
 assert.equal(deviceClass(nav),kind,nav.userAgent);
assert.deepEqual(capStartTier(['high','Apple GPU'],iphone),['low','mobile device']);
assert.deepEqual(capStartTier(['low','mobile device'],iphone8),['potato','phone with 2 GB or less'],'a 2 GB iPhone starts on Potato without deviceMemory');
assert.deepEqual(capStartTier(['low','mobile device'],xapp),['low','mobile device'],'a current iPhone in an in-app browser stays on Low');
assert.deepEqual(capStartTier(['high','Apple GPU'],ipad),['medium','tablet']);
assert.deepEqual(capStartTier(['low','integrated GPU'],ipad),['low','integrated GPU'],'never raised');
assert.deepEqual(capStartTier(['high','Apple M4'],mac),['high','Apple M4']);
assert.deepEqual(capStartTier(['low','integrated GPU'],cheap),['potato','phone with 2 GB or less']);
assert.deepEqual(capStartTier(['medium','x'],android),['low','mobile device']);
assert.deepEqual(capStartTier(['high','x'],touchLaptop),['high','x']);
assert.deepEqual(capStartTier(['high','Apple M3'],touchMac),['high','Apple M3'],'a touch-screen Mac is not capped as a tablet');
console.log('device classes and starting tiers: ok');
