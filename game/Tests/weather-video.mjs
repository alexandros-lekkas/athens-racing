// Weather lane showcase: short videos of the weather in real driving (the
// B-key benchmark autopilot), High graphics, 1280x720, on the real GPU.
// Usage (from game/, after npm run build, on Georgie's PC):
//   node Tests/weather-video.mjs [--out DIR] [--clips weather-cycle,rain-night,...]
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? fallback : process.argv[i + 1];
};
const out = arg('out', '.scratch/weather/showcase');
const page = arg('page', 'dist/index.html');
fs.mkdirSync(out, {recursive: true});
const wait = ms => new Promise(r => setTimeout(r, ms));
const windows = process.platform === 'win32';
const browser = await chromium.launch(windows ? {
  executablePath: process.env.CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--headless=new', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
} : {executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']});

// Each clip: time of day, camera (0 chase, 1 cockpit), station, and a script of [seconds, weather or action].
const CLIPS = {
  'weather-cycle': {light: 'day', mode: 0, at: 3400, steps: [[0, 'clear'], [3.5, 'overcast'], [7, 'rain'], [10.5, 'storm'], [14, null]]},
  'rain-night': {light: 'night', mode: 0, at: 3400, steps: [[0, 'rain'], [15, null]]},
  'rain-cockpit': {light: 'dusk', mode: 1, at: 3400, steps: [[0, 'rain'], [13, null]]},
  'storm-lightning': {light: 'dusk', mode: 0, at: 7000, steps: [[0, 'storm'], [1.5, 'strike'], [7.5, 'strike'], [14, null]]},
  'sunrise': {light: 'sunrise', mode: 0, at: 3400, steps: [[0, 'clear'], [8, 'overcast'], [16, null]]},
};
const names = arg('clips', Object.keys(CLIPS).join(',')).split(',');
try {
  const ctx = await browser.newContext({viewport: {width: 1280, height: 720}});
  const p = await ctx.newPage();
  p.setDefaultTimeout(240000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + path.resolve(page).replace(/\\/g, '/') + '#debug&quality=high&resolution=720');
  await p.waitForFunction(() => document.body.dataset.ready === '1' && window.__debug?.game && window.benchmark, null, {polling: 250});
  await p.addStyleTag({content: '#stats,#bench{display:none!important}'});
  for (const name of names) {
    const clip = CLIPS[name];
    if (!clip) continue;
    await p.evaluate(({light, mode, at, first}) => {
      window.benchmark();
      window.game.mode(mode);
      const d = __debug.drive;
      d.s = at; d.offset = d.laneAt(at);
      __debug.game.light(light);
      __debug.game.weather(first);
      __debug.scene.environment = null;
    }, {light: clip.light, mode: clip.mode, at: clip.at, first: clip.steps[0][1]});
    await p.waitForFunction(() => __debug.drive.speed > 14, null, {polling: 200});
    await wait(1500);
    const file = `${out}/${name}.webm`;
    await p.screencast.start({path: file, size: {width: 1280, height: 720}});
    const start = Date.now();
    for (const [t, step] of clip.steps.slice(1)) {
      const delay = t*1000 - (Date.now() - start);
      if (delay > 0) await wait(delay);
      if (step === 'strike') await p.evaluate(() => { const s = __debug.weather.state; s.next = s.time; });
      else if (step) await p.evaluate(w => __debug.game.weather(w), step);
    }
    await p.screencast.stop();
    console.log('video', file, (fs.statSync(file).size/1e6).toFixed(1) + ' MB');
  }
  if (errors.length) console.log('page errors', JSON.stringify(errors.slice(0, 8)));
  await ctx.close();
} finally {
  await browser.close();
}
