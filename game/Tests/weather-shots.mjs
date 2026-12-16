// Weather lane: stills and frame cost for each weather, time of day, view and tier.
// Drives the B-key benchmark autopilot (Tools/lap.js), jumps to a few stations
// and saves JPEGs, then measures frame time, GPU time, draw calls and
// triangles per weather against Clear.
//
// Usage (from game/, after npm run build):
//   node Tests/weather-shots.mjs [--out DIR] [--gpu] [--shots] [--perf]
//     [--tiers potato,low,high] [--weathers clear,overcast,rain,storm]
//     [--lights day,dusk,night] [--views chase,cockpit] [--at 3400,900] [--seconds 8]
// --gpu launches the installed Chrome on the real GPU, uncapped (Georgie's PC);
// without it Playwright's Chromium renders in software, so its timings mean little.
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? fallback : process.argv[i + 1];
};
const flag = name => process.argv.includes('--' + name);
const list = (name, fallback) => arg(name, fallback).split(',').filter(Boolean);
const out = arg('out', '.scratch/weather/shots');
const page = arg('page', 'dist/index.html');
const tiers = list('tiers', 'high');
const weathers = list('weathers', 'clear,overcast,rain,storm');
const lights = list('lights', 'day,dusk,night');
const views = list('views', 'chase,cockpit');
const stations = list('at', '3400').map(Number);
const seconds = Number(arg('seconds', '8'));
const size = arg('size', '1280x720').split('x').map(Number);
const doShots = flag('shots') || !flag('perf');
const doPerf = flag('perf');
fs.mkdirSync(out, {recursive: true});

const gpu = flag('gpu');
const chrome = process.env.CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch(gpu ? {
  executablePath: chrome, headless: true,
  // ANGLE's default Direct3D 11 backend on Windows compiles shaders serially (5-23 s frames while warming); GL does not.
  args: ['--headless=new', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit',
    '--enable-webgl-draft-extensions', '--enable-privileged-webgl-extensions', '--no-sandbox'],
} : {executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']});

const results = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
try {
  for (const tier of tiers) {
    const ctx = await browser.newContext({viewport: {width: size[0], height: size[1]}});
    const p = await ctx.newPage();
    p.setDefaultTimeout(240000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    const url = 'file://' + path.resolve(page).replace(/\\/g, '/') + `#debug&stats&quality=${tier}&resolution=${size[1]}`;
    await p.goto(url);
    await p.waitForFunction(() => document.body.dataset.ready === '1' && window.__debug?.game && window.benchmark, null, {polling: 250});
    await p.addStyleTag({content: '#stats,#bench,#trial{display:none!important}'});
    const info = await p.evaluate(() => ({gpu: window.quality?.gpu ?? '', tier: window.quality?.tier,
      canvas: [window.__debug.renderer.domElement.width, window.__debug.renderer.domElement.height],
      missed: window.__debug.scene.userData.lightCycle?.missed ?? []}));
    console.log(JSON.stringify({tier, ...info}));
    // Start the benchmark drive and wait out its warm-up hold.
    const drive = async (s, mode) => {
      await p.evaluate(([s, mode]) => {
        window.benchmark();
        window.game.mode(mode);
        const d = window.__debug.drive;
        if (s) { d.s = s; d.offset = d.laneAt(s); }
        window.__debug.scene.environment = null;
      }, [s, mode]);
      await p.waitForFunction(() => window.__debug.drive.speed > 12, null, {polling: 200});
    };
    const set = (light, weather) => p.evaluate(([l, w]) => {
      const g = window.__debug.game;
      g.light(l);
      g.weather?.(w);
      window.__debug.scene.environment = null;
    }, [light, weather]);

    if (doShots) for (const s of stations) for (const view of views) {
      for (const light of lights) for (const weather of weathers) {
        await drive(s, view === 'cockpit' ? 1 : 0);
        await set(light, weather);
        await wait(2500);
        const file = `${out}/${tier}-${s}-${light}-${weather}-${view}.jpg`;
        await p.screenshot({path: file, type: 'jpeg', quality: 82});
        const rain = await p.evaluate(() => { const r = window.__debug.scene.getObjectByName('Rain'); return r ? [r.visible, r.geometry.instanceCount] : null; });
        console.log('shot', file, 'rain', JSON.stringify(rain));
        // --probe: the rain's state, then the rain drawn forty times stronger.
        if (flag('probe') && (weather === 'rain' || weather === 'storm')) {
          const state = await p.evaluate(() => {
            const r = window.__debug.scene.getObjectByName('Rain'), u = r.material.uniforms;
            const info = window.__debug.renderer.info;
            const pick = k => u[k].value?.toArray ? u[k].value.toArray().map(v => +v.toFixed(3)) : u[k].value;
            u.strength.value = 40;
            return {visible: r.visible, count: r.geometry.instanceCount, max: r.geometry._maxInstanceCount, uniforms: ['drift','relative','shutter','pixels','sky','strength'].map(k => [k, pick(k)]),
              programs: info.programs?.length, layers: r.layers.mask, parent: r.parent?.type, order: r.renderOrder};
          });
          console.log('probe', JSON.stringify(state));
          await wait(200);
          await p.screenshot({path: file.replace('.jpg', '-probe.jpg'), type: 'jpeg', quality: 82});
        }
        // A lightning flash held on, to judge how it lights the deck and land.
        if (flag('flash') && weather === 'storm') {
          await p.evaluate(() => { const w = window.__debug.weather; w.state.strike = {time: w.state.time, distance: 1200, seed: .37, brightness: 1}; w.state.hold = 1; });
          await wait(300);
          await p.screenshot({path: file.replace('.jpg', '-flash.jpg'), type: 'jpeg', quality: 82});
          await p.evaluate(() => { window.__debug.weather.state.hold = null; });
        }
      }
    }

    if (doPerf) for (const light of lights.slice(0, 1)) for (const weather of weathers) for (const view of views) {
      await drive(stations[0], view === 'cockpit' ? 1 : 0);
      await set(light, weather);
      await wait(2000);
      const timed = await p.evaluate(() => { window.perf.mark(); return window.perf.gpu.start(0); });
      const samples = [];
      const end = Date.now() + seconds*1000;
      while (Date.now() < end) {
        samples.push(await p.evaluate(() => {
          const l = window.perf.last;
          const sum = k => Object.values(l).reduce((a, b) => a + b[k], 0);
          return {calls: sum('calls'), triangles: sum('triangles'), main: l.main.calls, mainTriangles: l.main.triangles};
        }));
        await wait(250);
      }
      const run = await p.evaluate(() => window.perf.run);
      const gpuTime = timed ? await p.evaluate(() => { const s = window.perf.gpu.summary(); window.perf.gpu.stop?.(); return s; }) : null;
      const mean = k => Math.round(samples.reduce((a, b) => a + b[k], 0)/samples.length);
      const row = {tier, light, weather, view, frameMs: +(run.total/Math.max(1, run.frames)).toFixed(2), worstMs: +run.worst.toFixed(1),
        frames: run.frames, gpuMs: gpuTime?.total?.mean ?? null, gpuP99: gpuTime?.total?.p99 ?? null,
        calls: mean('calls'), triangles: mean('triangles'), mainCalls: mean('main'), mainTriangles: mean('mainTriangles')};
      results.push(row);
      console.log(JSON.stringify(row));
    }
    if (errors.length) console.log('page errors', JSON.stringify(errors.slice(0, 8)));
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (results.length) fs.writeFileSync(`${out}/perf.json`, JSON.stringify(results, null, 1));
