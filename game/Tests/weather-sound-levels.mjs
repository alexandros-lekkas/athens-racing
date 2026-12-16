// Weather lane: offline render of the real car sound (engine loops, world
// sound and Tools/weather-sound.js) for each weather, to check the mix
// without listening. Prints RMS and peak (dBFS) of the engine, the tyres,
// the speed wind, the place bed (sea) and each weather voice on its own,
// then the main output, and the near and far thunder.
//
// Usage (from game/): node Tests/weather-sound-levels.mjs [--out FILE.json]
// Needs a browser that decodes the AAC engine loops: the installed Chrome
// (CHROME, or the default Windows path) is used when present.
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';
import {soundJs} from '../Tools/sound-pack.mjs';
import {PRESETS} from '../Tools/weather.js';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : process.argv[i + 1]; };
const chrome = process.env.CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch(fs.existsSync(chrome)
  ? {executablePath: chrome, headless: true, args: ['--headless=new', '--no-sandbox']}
  : {executablePath: process.env.CHROMIUM, args: ['--no-sandbox']});
const root = path.resolve(import.meta.dirname, '..');
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('page error', e.message));
  page.on('console', e => console.log('page:', e.text()));
  await page.route('http://levels.test/**', route => {
    const file = path.join(root, new URL(route.request().url()).pathname);
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({status: 404});
    route.fulfill({body: fs.readFileSync(file), contentType: file.endsWith('.js') ? 'text/javascript' : 'text/html'});
  });
  await page.route('http://levels.test/', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><title>levels</title>'}));
  await page.goto('http://levels.test/');
  await page.addScriptTag({content: soundJs(path.join(root, 'Content/engine'))});
  // weather.js pulls in three.js, so its presets come from here.
  const result = await page.evaluate(async PRESETS => {
    const {Motor} = await import('/Tools/motor.js');
    const rate = 48000, fps = 30;
    const TAPS = ['engine', 'tyres', 'wind', 'place', 'wx'];
    const db = x => x > 0 ? +(20*Math.log10(x)).toFixed(1) : -Infinity;
    // One offline render: Motor driven at 30 frames a second by suspend().
    async function render({weather, v, gas, inside, shore = 40, puddle = 0, solo = null, strike = null}) {
      // From the thunder's arrival, or after two seconds of settling.
      const start = strike ? strike.time + strike.distance/343 : 2, seconds = strike ? start + 8 : 10;
      const ctx = new OfflineAudioContext({numberOfChannels: 2 + TAPS.length, length: rate*seconds, sampleRate: rate});
      ctx.destination.channelInterpretation = 'discrete';
      const m = new Motor();
      m.ctx = ctx;
      // Offline contexts report 'suspended' at each suspend(); thunder waits for 'running'.
      Object.defineProperty(ctx, 'state', {get: () => 'running'});
      m.build();
      await m.ready;
      const taps = ctx.createChannelMerger(2 + TAPS.length);
      taps.channelInterpretation = 'speakers';
      taps.connect(ctx.destination);
      const tap = (node, k) => node.connect(taps, 0, 2 + TAPS.indexOf(k));
      tap(m.buses.exhaust, 'engine'); tap(m.buses.intake, 'engine'); tap(m.buses.tyres, 'tyres');
      tap(m.buses.wind, 'wind'); tap(m.buses.place, 'place');
      const update = m.weather.update.bind(m.weather);
      let tapped = false;
      m.weather.update = (cockpit, pose) => {
        update(cockpit, pose);
        if (m.weather.built && !tapped) { tapped = true; tap(m.weather.bus, 'wx'); }
        if (solo && m.weather.built) for (const [name, slot] of Object.entries(m.weather.slots))
          if (!solo.includes(name) && !name.endsWith('Hz') && !name.endsWith('Pan')) m.target[slot] = 0;
      };
      const state = {name: weather, preset: PRESETS[weather], time: 0, flash: 0, strike: null};
      const dt = 1/fps;
      const step = () => {
        state.time += dt;
        if (strike && state.time >= strike.time && !state.strike) state.strike = strike;
        const pose = {s: 2000, speed: v, surface: [0, 0, 0, 0], puddle, wheelSpeed: v,
          environment: {shoreDistance: shore, town: 0, pines: .3, daylight: true, paused: false, seaSide: 1,
            throttle: gas, cockpit: inside, weather: state}};
        m.update(v, gas, dt, 0, inside, pose);
      };
      for (let t = dt; t < seconds; t += dt) ctx.suspend(t).then(() => { step(); ctx.resume(); });
      step();
      const out = await ctx.startRendering();
      const from = Math.round(start*rate);
      const stat = (chs, a = from, b = out.length) => {
        let sum = 0, peak = 0;
        for (const c of chs) {
          const d = out.getChannelData(c);
          for (let i = a; i < b; i++) { sum += d[i]*d[i]; peak = Math.max(peak, Math.abs(d[i])); }
        }
        return {rms: db(Math.sqrt(sum/(chs.length*(b - a)))), peak: db(peak)};
      };
      // The loudest second of the weather bus (1 s windows, 0.1 s apart).
      const wx = out.getChannelData(2 + TAPS.indexOf('wx'));
      let second = 0;
      for (let a = from; a + rate <= out.length; a += rate/10) {
        let sum = 0;
        for (let i = a; i < a + rate; i++) sum += wx[i]*wx[i];
        second = Math.max(second, Math.sqrt(sum/rate));
      }
      return {main: stat([0, 1]), ...Object.fromEntries(TAPS.map((k, i) => [k, stat([2 + i]).rms])),
        wxPeak: stat([2 + TAPS.indexOf('wx')]).peak, wxSecond: db(second)};
    }
    const states = {
      idle: {v: 0, gas: 0, inside: false}, 'idle in': {v: 0, gas: 0, inside: true}, cruise: {v: 25, gas: .35, inside: false},
      cockpit: {v: 25, gas: .35, inside: true}, fast: {v: 50, gas: .85, inside: false},
    };
    const voices = {rain: ['wash', 'splat', 'splatStorm', 'body', 'dash', 'glass'], hiss: ['hiss'], gusts: ['wind'], surf: ['surf'], puddle: ['spray']};
    const rows = [];
    for (const [label, s] of Object.entries(states))
      for (const weather of ['clear', 'overcast', 'rain', 'storm']) {
        console.log('render', label, weather, (performance.now()/1000).toFixed(1) + ' s');
        const row = {state: label, weather, ...await render({...s, weather})};
        for (const [voice, solo] of Object.entries(voices))
          row[voice] = weather === 'clear' ? -Infinity : (await render({...s, weather, solo, puddle: voice === 'puddle' ? 1 : 0})).wx;
        rows.push(row);
      }
    const thunder = [];
    for (const distance of [900, 2500, 5000])
      for (const inside of [false, true]) {
        const strike = {time: 1, distance, seed: .37};
        const alone = await render({weather: 'storm', v: 0, gas: 0, inside, solo: [], strike});
        const mix = await render({weather: 'storm', v: 25, gas: .35, inside, strike});
        thunder.push({distance, inside, delay: +(distance/343).toFixed(2), alone: alone.wx, alonePeak: alone.wxPeak, second: alone.wxSecond, mixPeak: mix.main.peak, mixRms: mix.main.rms});
      }
    return {rows, thunder};
  }, PRESETS);
  const fmt = x => (x === -Infinity || x == null ? '-' : x.toFixed(1)).padStart(7);
  console.log('dBFS RMS (pre-master taps; main = limited output)');
  console.log(['state', 'weather', 'main', 'peak', 'engine', 'tyres', 'wind', 'place', 'wthr', 'rain', 'hiss', 'gusts', 'surf', 'puddle'].map((s, i) => i < 2 ? s.padEnd(9) : s.padStart(7)).join(''));
  for (const r of result.rows)
    console.log(r.state.padEnd(9) + r.weather.padEnd(9) + [r.main.rms, r.main.peak, r.engine, r.tyres, r.wind, r.place, r.wx, r.rain, r.hiss, r.gusts, r.surf, r.puddle].map(fmt).join(''));
  console.log('thunder: solo weather-bus RMS from the arrival; full mix at 90 km/h');
  for (const t of result.thunder)
    console.log(`  ${String(t.distance).padStart(5)} m ${t.inside ? 'cockpit' : 'chase  '} delay ${t.delay}s  loudest second ${fmt(t.second)}  solo ${fmt(t.alone)} peak ${fmt(t.alonePeak)}  mix rms ${fmt(t.mixRms)} peak ${fmt(t.mixPeak)}`);
  if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(result, null, 1));
  // The mix rules (hill-climb.md, climb 3): Storm rain outside stays 3 dB
  // under the idling engine, the wet hiss at least 1 dB over the dry tyres
  // at 90 km/h, and a strike 900 m away is heard (loudest second -30 dBFS).
  const row = (state, weather) => result.rows.find(r => r.state === state && r.weather === weather);
  const failures = [];
  if (row('idle', 'storm').rain > row('idle', 'storm').engine - 3) failures.push('Storm rain outside over the idling engine minus 3 dB');
  if (row('cruise', 'rain').hiss < row('cruise', 'clear').tyres + 1) failures.push('wet hiss under the dry tyres plus 1 dB');
  if (!(result.thunder.find(t => t.distance === 900 && !t.inside).second >= -30)) failures.push('900 m thunder quieter than -30 dBFS');
  for (const f of failures) console.log('FAIL ' + f);
  if (failures.length) process.exitCode = 1;
  else console.log('PASS mix rules');
} finally {
  await browser.close();
}
