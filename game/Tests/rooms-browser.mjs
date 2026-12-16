// Run against a locally packaged /play Worker with two independent browsers.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.argv[2]||'http://127.0.0.1:9647';
const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-background-timer-throttling']});
const errors=[];
async function load(url){
  const page=await browser.newPage({viewport:{width:960,height:540}});
  page.setDefaultTimeout(180000);
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200));});
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  page.on('websocket',s=>s.on('framereceived',e=>{if(e.payload!=='pong')console.log('signal',JSON.parse(e.payload).type);}));
  await page.addInitScript(()=>{
    window.poseSizes=[];
    const send=RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send=function(data){
      if(this.label==='poses')window.poseSizes.push(data.byteLength);
      return send.call(this,data);
    };
  });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]',{state:'attached'});
  return page;
}
async function capture(p,name){
  if(process.env.PROOF)await p.screenshot({path:process.env.PROOF+'/'+name+'.jpg',quality:88});
}
try{
  if(process.env.BEFORE){
    const before=await load('file://'+process.env.BEFORE+'#low');
    await capture(before,'before');await before.close();
  }
  const host=await load(base+'/play#norender&debug');
  await host.waitForSelector('body[data-trial=running]',{state:'attached'});
  await host.keyboard.press('Escape');
  await host.click('#trial-online-pause');
  await host.fill('#peer-name','Alex');
  await host.click('#peer-public');
  await host.click('#peer-host');
  await host.waitForSelector('#peer-copy:enabled');
  const code=await host.textContent('#peer-key');
  console.log('created',code);
  const guest=await load(base+'/play?room='+code+'#'+(process.env.PROOF?'low':'norender')+'&debug');
  assert.equal(await guest.inputValue('#peer-code'),code);
  if(process.env.PROOF){await guest.evaluate(()=>document.getElementById('peer-close').click());await capture(guest,'after');await guest.click('#trial-online');}
  await guest.fill('#peer-name','Niki');
  await guest.click('#peer-find');
  await guest.waitForSelector('#peer-list button');
  await guest.click('#peer-join');
  await guest.waitForSelector('#peer-action:visible');
  await guest.click('#peer-action');
  await host.waitForSelector('#peer-action:enabled');
  const colors=p=>p.locator('#peer-drivers div:not(.state)').evaluateAll(rows=>rows.map(r=>r.style.getPropertyValue('--paint')));
  const paints=await colors(host);
  assert.equal(new Set(paints).size,2);
  assert.deepEqual(await colors(guest),paints);
  console.log('both ready',paints);
  await capture(guest,'lobby');
  await host.click('#peer-action');
  for(const p of [host,guest])await p.waitForSelector('body[data-trial=running]',{state:'attached'});
  console.log('racing');
  await host.keyboard.down('w');
  await guest.waitForFunction(()=>/Alex\s+\+([1-9]\d+) m/.test(document.querySelector('#peer-gap').textContent));
  await host.keyboard.up('w');
  console.log(await guest.textContent('#peer-gap'));
  for(const p of [host,guest]){
    const sizes=await p.evaluate(()=>window.poseSizes);
    assert.ok(sizes.length&&sizes.every(n=>n===29));
    console.log("29-byte updates",sizes.length);
  }
  await capture(guest,'race');
  await host.keyboard.press('Escape');
  await host.click('#trial-online-pause');
  // End race asks once more (End for all) before ending it for everyone.
  await host.click('#peer-action');await host.click('#peer-action');
  await guest.waitForSelector('#peer-action:visible');
  await host.click('#peer-leave');
  await guest.waitForFunction(()=>document.querySelector('#peer-drivers').textContent.includes('Host'));
  await guest.click('#peer-leave');
  // The host's room options live in this browser: Public survives a reload; corrupt data falls back.
  const panel=async()=>{await host.reload();await host.waitForSelector('body[data-ready="1"]',{state:'attached'});
    await host.evaluate(()=>window.__debug.game.rooms.open());return host.textContent('#peer-public .lab');};
  assert.equal(JSON.parse(await host.evaluate(()=>localStorage.getItem('athens.rooms.v1'))).listed,true);
  assert.equal(await panel(),'Public','the Public choice survives a reload');
  await host.evaluate(()=>localStorage.setItem('athens.rooms.v1','{bad'));
  assert.equal(await panel(),'Private','corrupt stored options fall back to the default');
  assert.deepEqual(errors,[]);
  console.log('PASS race, reset, transfer, leave, room options kept in the browser');
}finally{await browser.close();}
