// Rivals lane: a solo race against AI Z4s. Off by default: the URL hash
// #race (or #race=easy|medium|hard, &field=3..7, &catchup) turns it on.
// Every car is an ordinary Drive. The player and the AI cars advance in
// lockstep at the contact module's fixed step, with the car-to-car solve
// after each step (car-contact.js recipe). The AI cars are drawn by the
// instanced fleet (rival-cars.js). A race never reaches the leaderboard,
// best time, ghost or run history: play.js passes it to the trial
// as practice, and this module relabels the results.
import {Drive} from './browser-drive.js';
import {courseDrive, racingLine, AIDriver, LEVELS} from './ai-driver.js';
import {STEP, WAIVE, contactStep, currentStep, contactPair, resetPair, solveField} from './car-contact.js';
import {rivalCars} from './rival-cars.js';
import {GRID, Z4_PAINTS} from './z4-paints.js';

const LENGTH = 4.33, HALF = .93, ROW = 8, LANE = 3.25;

export function raceOptions(hash){
  const params = new URLSearchParams(hash.slice(1));
  if (!params.has('race')) return null;
  const level = Object.hasOwn(LEVELS, params.get('race')) ? params.get('race') : 'medium';
  const field = Math.max(3, Math.min(7, Number(params.get('field')) || 5));
  return {level, field, catchup: params.has('catchup') && LEVELS[level].rubber};
}

// `paint` is the player's BMW paint id (Tools/profile.js look): no AI car shares it.
export function installRace({course, drive, scene, exterior, quality, T, hud, paint = 'black-sapphire'}){
  const options = raceOptions(location.hash);
  if (!options) return null;
  // Potato keeps the field to four. The field is fixed for the page: the
  // contact solve needs the same cars in the same order every step.
  const n = Math.min(options.field, quality.tier === 'potato' ? 4 : 7);
  const line = racingLine(course, drive);
  const ai = [], rivals = [], entries = [], fields = [];
  // The fastest cars line up at the front, the player at the back.
  for (let i = 0; i < n; i++) {
    const d = courseDrive(Drive, course);
    rivals.push(d);
    ai.push(new AIDriver(d, line, {level: options.level, seed: 11 + i * 7, skill: 1 - .035 * i / Math.max(1, n - 1)}));
  }
  const cars = [drive, ...rivals];
  for (let i = 0; i < cars.length; i++) entries.push({id: i, s: 0, offset: 0, speed: 0, length: LENGTH, half: HALF, player: i === 0});
  for (let i = 0; i < n; i++) fields.push(entries.filter((_, j) => j !== i + 1));
  const pairs = [];
  for (let i = 0; i < cars.length * cars.length; i++) pairs.push(contactPair());
  const fleet = rivalCars({scene, exterior, quality, T});
  // Real Z4 (G29) metallics (Tools/z4-paints.js); each car is named by its paint on the board.
  // The player's own paint leaves the grid; Alpine White (solid, unlike every
  // grid metallic) takes its place.
  const own = Z4_PAINTS.find(p => p.id === paint) ?? Z4_PAINTS[0];
  const grid = GRID.some(p => p.id === own.id) ? [...GRID.filter(p => p.id !== own.id), Z4_PAINTS.find(p => p.id === 'alpine-white')] : GRID;
  const paints = grid.slice(0, n).map(p => p.id);
  const held = {throttle: 0, brake: 1, steer: 0, keySteer: 0, handbrake: false};
  const finish = new Float64Array(cars.length), lastS = new Float64Array(cars.length), lastClock = new Float64Array(cars.length);
  let acc = 0, live = false, done = false;

  // The grid: two staggered columns behind the line, fastest in front.
  const rows = Math.ceil(n / 2);
  function slot(k){
    const s = course.start - 4 - ROW * (k >> 1) - (k & 1 ? ROW / 2 : 0);
    return {s, offset: drive.laneAt(s) - (k & 1 ? LANE : 0)};
  }
  drive.startS = course.start - 4 - ROW * rows - ROW / 2;
  drive.startOffset = drive.laneAt(drive.startS);
  drive.reset(); // onto the race grid now: the title already placed it on the solo grid

  function place(d, {s, offset}){
    d.resetMotion();
    d.s = s; d.offset = offset; d.relativeYaw = 0;
    d.remainder = d.clock = d.contacts = d.timedTows = 0;
    d.timing = false; d.finished = false;
  }
  function reset(){
    for (let i = 0; i < n; i++) { place(rivals[i], slot(i)); ai[i].reset(); ai[i].pace = 1; }
    for (const P of pairs) resetPair(P);
    finish.fill(NaN); acc = 0; live = false; done = false;
    for (let i = 0; i < cars.length; i++) { lastS[i] = cars[i].s; lastClock[i] = 0; }
    plate.textContent = '';
    board?.remove(); board = null;
  }
  function sync(){
    for (let i = 0; i < cars.length; i++) {
      const d = cars[i], e = entries[i];
      // A player past the line brakes to rest in the road: the AI no longer see it.
      e.s = i === 0 && Number.isFinite(finish[0]) ? NaN : d.s; e.offset = d.offset; e.speed = d.speed;
    }
  }
  // Catch-up: a car far ahead of the player eases off, one far behind
  // presses on. Never on Hard (LEVELS.hard.rubber is false).
  function catchup(i){
    if (!options.catchup) return;
    const gap = rivals[i].s - drive.s;
    ai[i].pace = 1 - Math.max(-.04, Math.min(.06, gap / 2500));
  }
  function stamp(i){
    const d = cars[i];
    if (Number.isFinite(finish[i]) || !d.timing) return;
    if (d.s >= course.finish && lastS[i] < course.finish)
      finish[i] = lastClock[i] + (d.clock - lastClock[i]) * (course.finish - lastS[i]) / Math.max(1e-6, d.s - lastS[i]);
    lastS[i] = d.s; lastClock[i] = d.clock;
  }

  // One frame of the field. `controls` is the player's: an object or a
  // function (remaining, step) like Drive.tick takes.
  function tick(dt, state, controls){
    // From green to the end the AI race on, past the player's own finish.
    if (state === 'running' && !live) { live = true; for (const d of cars) d.timing = true; }
    const running = live;
    acc = Math.min(acc + Math.min(.25, dt), .1);
    sync();
    const fn = typeof controls === 'function';
    while (acc + 1e-12 >= STEP) {
      acc -= STEP;
      contactStep();
      drive.tick(STEP, fn ? controls(acc, STEP) : controls);
      // One road for all: the player's weather and the player's puddles.
      for (const d of rivals) { d.weather = drive.weather; d.puddles = drive.puddles ?? drive.puddleCache?.zones; }
      for (let i = 0; i < n; i++) {
        if (running) { catchup(i); rivals[i].tick(STEP, ai[i].control(STEP, fields[i])); }
        else rivals[i].tick(STEP, held);
      }
      // The player past the line leaves the contact solve (finished cars are skipped).
      const over = Number.isFinite(finish[0]), was = drive.finished;
      if (over) drive.finished = true;
      solveField(cars, pairs);
      drive.finished = was;
      // A barrier episode that starts within WAIVE steps of a car's shove is the shove's, not a wall hit (contact.js, browser-drive.js).
      const now = currentStep();
      for (const d of cars) d.carShoveFresh = d.carShoveStep > 0 && now - d.carShoveStep <= WAIVE;
      sync();
      for (let i = 0; i < cars.length; i++) stamp(i);
    }
  }

  // HUD: place and the gaps to the cars either side, in seconds.
  const plate = document.createElement('div');
  plate.id = 'race-place';
  hud.append(plate);
  const style = document.createElement('style');
  style.textContent = `#race-board{display:grid;gap:.35rem;margin:1.5rem 0;max-width:46rem;font:700 2.3rem/1 var(--t-ui);letter-spacing:var(--t-tls);text-transform:uppercase}
#race-board div{display:flex;align-items:center;gap:1.2rem;padding:.55rem 1.2rem;background:var(--t-tile);border-radius:.36rem;box-shadow:var(--t-tb)}
#race-board div.me{box-shadow:inset 0 0 0 1px var(--t-red)}
#race-board i{width:2.2rem;height:1.3rem;background:var(--paint);border-radius:.2rem}
#race-board span,#race-board em{font:var(--t-numw) 1em/1 var(--t-num);font-variant-numeric:tabular-nums;letter-spacing:0;text-transform:none}
#race-board em{margin-left:auto;color:var(--t-segfg);font-size:2rem}
html[data-touch] #race-board{font-size:16px;max-width:none}html[data-touch] #race-board em{font-size:14px}`;
  document.head.append(style);
  // Keep the adjacent intervals on fixed rows. The arrows indicate whether
  // the displayed car is ahead or behind, in place of a second rank scale.
  const tower = document.createElement('div');
  const interval = y => `<span><i>P0</i><svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M1 8l5-5 5 5" transform="rotate(${y} 6 6)" stroke="currentColor" fill="none" stroke-width="2"/></svg>0.0</span>`;
  tower.innerHTML = `<b>0<small>/${cars.length}</small></b>${interval(0)}${interval(180)}`;
  const position = tower.firstChild.firstChild;
  const [front, rear] = tower.querySelectorAll('span');
  function intervalRow(row, rank, gap){
    if(row.hidden !== (gap == null))row.hidden = gap == null;
    if(gap == null)return;
    const label = row.firstChild.firstChild, time = row.childNodes[2], value = Math.abs(gap).toFixed(1);
    if(label.data !== 'P' + rank)label.data = 'P' + rank;
    if(time.data !== value)time.data = value;
  }
  let board = null, hudAt = 0;
  const order = () => {
    return [...cars.keys()].sort((a, b) => {
      const fa = finish[a], fb = finish[b];
      if (Number.isFinite(fa) || Number.isFinite(fb)) return (Number.isFinite(fa) ? fa : Infinity) - (Number.isFinite(fb) ? fb : Infinity);
      return cars[b].s - cars[a].s;
    });
  };
  function frame(t, state){
    // Draw the field.
    for (let i = 0; i < fleet.cars.length; i++) {
      const c = fleet.cars[i];
      if (i >= n) { c.visible = false; continue; }
      const d = rivals[i], f = d.at(d.s), chord = d.axleChord(d.s);
      c.visible = true;
      // Between two physics steps, like the player's car (Tools/play.js).
      const yaw = f.yaw + d.relativeYaw, cos = Math.cos(yaw), sin = Math.sin(yaw);
      c.x = f.x - Math.sin(f.yaw) * d.offset + acc * (d.speed * cos - d.lateral * sin);
      c.y = f.y + Math.cos(f.yaw) * d.offset + acc * (d.speed * sin + d.lateral * cos);
      c.z = chord.z + d.heave + acc * d.speed * Math.sin(chord.pitch); c.yaw = yaw + acc * d.yawRate;
      c.pitch = chord.pitch + d.roadPitch; c.roll = 0; c.bodyPitch = d.bodyPitch; c.bodyRoll = d.bodyRoll;
      c.steer = d.wheels[0].steer; c.spin = d.wheels[2].roll;
      c.brake = !live || (d.speed > 1 && d.accel < -2);
      c.paint = paints[i]; c.lights = true;
    }
    if (t - hudAt < 250) return;
    hudAt = t;
    if (done) { if (board) fill(); return; }
    if (state !== 'running') return;
    const o = order(), me = o.indexOf(0), v = Math.max(8, drive.speed);
    const ahead = me > 0 ? (cars[o[me - 1]].s - drive.s) / v : null, behind = me < o.length - 1 ? (drive.s - cars[o[me + 1]].s) / v : null;
    if(!plate.firstChild)plate.append(tower);
    if(position.data !== String(me+1))position.data = String(me+1);
    intervalRow(front, me, ahead);
    intervalRow(rear, me+2, behind);
  }
  // Results: the finishing order under the trial's own results.
  function results(screen){
    done = true;
    plate.textContent = '';
    const o = order(), me = o.indexOf(0);
    board = document.createElement('div');
    board.id = 'race-board';
    fill();
    screen.querySelector('.bar')?.after(board);
    const tag = screen.querySelector('#trial-verdict .tag');
    if (tag) tag.textContent = 'P' + (me + 1) + ' of ' + o.length;
  }
  // The order, refreshed while the AI still running finish.
  function fill(){
    const o = order(), winner = finish[o[0]];
    const html = o.map((i, k) => {
      const t = finish[i];
      const right = Number.isFinite(t) ? (k === 0 ? fmt(t) : '+' + (t - winner).toFixed(1)) : Math.round(course.finish - cars[i].s) + ' m';
      return `<div class="${i === 0 ? 'me' : ''}" style="--paint:${i === 0 ? own.hex : grid[i - 1].hex}"><span>${k + 1}</span><i></i>${i === 0 ? 'You' : grid[i - 1].name}<em>${right}</em></div>`;
    }).join('');
    if (board.innerHTML !== html) board.innerHTML = html;
  }
  const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0');

  reset();
  // While the finish replay plays the field keeps racing; the player's car is held.
  const idle = dt => { if (live) tick(dt, 'finished', held); };
  return {active: true, options, tick, idle, frame, reset, results, fleet, cars, ai, get ahead(){ return acc; }, get finished(){ return done; },
    hide(){ fleet.hide(); plate.textContent = ''; }};
}
