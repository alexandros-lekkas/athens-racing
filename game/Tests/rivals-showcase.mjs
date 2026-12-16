// Showcase captures for the rivals lane (race against AI Z4s): stills at
// 1280x720 on High and one short video of the start and the first seconds of
// racing, recorded from the game's canvas with MediaRecorder (so the video
// starts at the countdown, not at page load). Run on Georgie's PC:
//   node Tests/rivals-showcase.mjs   → .scratch/showcase/*.jpg, race.webm
import {chromium} from 'playwright';
import {mkdirSync, writeFileSync} from 'node:fs';
const out = '.scratch/showcase'; mkdirSync(out, {recursive: true});
const url = 'file://' + process.cwd() + '/dist/index.html#debug&race=medium&field=7&quality=high';
const b = await chromium.launch({args: process.platform === 'win32' ? ['--ignore-gpu-blocklist', '--use-angle=gl'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']});
const errors = [];
const until = (p, state, s = 120) => p.waitForFunction(x => document.body.dataset.trial === x, state, {timeout: s * 1000, polling: 100});
async function open(){
  const p = await b.newPage({viewport: {width: 1280, height: 720}});
  p.setDefaultTimeout(240000);
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => document.body.dataset.ready === '1', null, {polling: 500});
  await p.waitForTimeout(4000);
  return p;
}
const shot = (p, name) => p.screenshot({path: `${out}/${name}.jpg`, quality: 88}).then(() => console.log('shot', name));
try {
  // 1. The start and the first seconds: video plus the grid and pack stills.
  let p = await open();
  await p.evaluate(() => {
    const canvas = window.__debug.renderer.domElement, chunks = [];
    const rec = new MediaRecorder(canvas.captureStream(30), {mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 3_000_000});
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    window.__showcase = {rec, chunks};
  });
  await p.keyboard.press('Enter');
  await p.evaluate(() => window.__showcase.rec.start(500));
  const t0 = Date.now();
  await until(p, 'countdown');
  await p.waitForFunction(() => document.querySelector('#trial-lights:not(.off)'), null, {timeout: 120000, polling: 100});
  await p.waitForTimeout(1600);
  await shot(p, 'race-1');
  await until(p, 'running');
  await p.keyboard.press('c');           // chase camera: the pack ahead
  await p.keyboard.down('w');
  await p.waitForTimeout(5000);
  await shot(p, 'race-2');
  const left = Math.max(1000, 17000 - (Date.now() - t0));
  await p.waitForTimeout(left);
  await p.keyboard.up('w');
  const video = await p.evaluate(() => new Promise(resolve => {
    const {rec, chunks} = window.__showcase;
    rec.onstop = async () => {
      const blob = new Blob(chunks, {type: 'video/webm'}), bytes = new Uint8Array(await blob.arrayBuffer());
      let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      resolve(btoa(s));
    };
    rec.stop();
  }));
  writeFileSync(`${out}/race.webm`, Buffer.from(video, 'base64'));
  console.log('video bytes', Buffer.from(video, 'base64').length, 'seconds', ((Date.now() - t0) / 1000).toFixed(1));
  // 2. The finishing order: the player put just short of the line.
  await p.evaluate(() => { const d = window.__debug.drive; d.s = window.course.finish - 40; d.offset = d.laneAt(d.s); d.relativeYaw = 0; d.speed = d.wheelSpeed = 25; });
  await p.keyboard.down('w');
  await until(p, 'finished', 60);
  await p.keyboard.up('w');
  await p.waitForTimeout(3500);
  await shot(p, 'race-3');
  await p.close();
  // 3. The field at night: lamps and glows.
  p = await open();
  await p.keyboard.press('Enter');
  await until(p, 'running');
  await p.keyboard.press('c');
  for (let i = 0; i < 4 && await p.evaluate(() => window.__debug.scene.userData.daylight) !== 'night'; i++) { await p.keyboard.press('l'); await p.waitForTimeout(600); }
  await p.keyboard.down('w');
  await p.waitForTimeout(3500);
  await p.keyboard.up('w');
  await shot(p, 'rivals-night-1');
  await p.close();
} finally { await b.close(); }
if (errors.length) { console.log('PAGE ERRORS\n' + errors.join('\n')); process.exitCode = 1; }
console.log('showcase done');
