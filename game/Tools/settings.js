// Player settings: stored in localStorage and applied to the running game.
// Every hook is optional so the menu still works when a lane has not landed yet.
import {applyAccess,applyHands,access} from './access.js';
const KEY = 'vouliagmeni.settings.v1';

// localStorage, or null when the browser denies it (site data blocked throws
// SecurityError on access). Every user copes with a missing store.
export function safeStorage(scope = globalThis) {
  try { const s = scope.localStorage; s?.length; return s ?? null; } catch { return null; }
}

// ---- Time-trial rules, in one place ---------------------------------------------
// Medal times in seconds for the full course, wall penalties included. They come
// from the handling lane's scripted keyboard and pad drivers in
// docs/reviews/driving-2.md, re-run on 13 December at 60 fps with the penalty
// below (lap + 0.5 s × hard hits): good 5:06.3 + 23 = 5:17.8, good with
// handbrake 5:19.3 + 33 = 5:35.8, trail-braker 5:20.2 + 37 = 5:38.7, stick
// 5:40.9 + 36 = 5:58.9, average 5:38.8 + 43 = 6:00.3, tapper 5:43.4 + 38 =
// 6:02.4, drifter 5:52.7 + 35 = 6:10.2, never-brake 5:59.6 + 50 = 6:24.6,
// nervous 9:22 + 114 = 10:19. Author beats every scripted driver; gold needs
// the good driver's line; silver is a tidy average run.
export const TIERS = [
  {id:'author', name:'Author', time:315},
  {id:'gold', name:'Gold', time:335},
  {id:'silver', name:'Silver', time:365},
  {id:'bronze', name:'Bronze', time:420},
];
// A hard wall hit (one that trips the handling lane's engine cut, drive.wallTime)
// costs `penalty` seconds. A light graze costs nothing. A run with more than
// `perMinute` hard hits per minute of driving is not counted: honest scripted
// drivers make 4.5 to 16.1 per minute (16.1 is the panicky beginner, a 15:25
// lap), a run with the throttle held and no steering makes about 70 at any
// frame rate from 20 to 144 fps. `floor` spares short runs.
export const RULES = {penalty:.5, perMinute:30, floor:20};

const percent = v => Math.round(v * 100) + '%';
export const SETTINGS = [
  {id:'quality', label:'Graphics', values:['auto','potato','low','medium','high'],
    names:{auto:'Recommended', potato:'Potato', low:'Low', medium:'Medium', high:'High'}},
  // Performance lane (owner, 13 December): the render height, the window size unchanged.
  {id:'resolution', label:'Resolution', values:['auto','360','480','540','720','900','1080','1440','native'],
    names:{auto:'Auto', 360:'360p', 480:'480p', 540:'540p', 720:'720p', 900:'900p', 1080:'1080p', 1440:'1440p', native:'Native'},
    about:'How many pixels are drawn; the picture is scaled to the window. Auto keeps about 1080p. Native is sharpest and slowest.'},
  {id:'volume', label:'Volume', values:[0,.1,.2,.3,.4,.5,.6,.7,.8,.9,1], format:percent, clamp:true},
  // Kept for M, which mutes; Volume already covers it in the list.
  {id:'mute', label:'Sound', values:[false,true], format:v => v ? 'Off' : 'On', hidden:true},
  {id:'padReady',hidden:true,values:[false,true]},
  {id:'pedals',label:'Gas & brake',page:'controls',values:['triggers','stick'],names:{triggers:'Triggers',stick:'Left stick'}},
  {id:'padLabels',label:'Button labels',page:'controls',values:['auto','switch','xbox','ps'],
    names:{auto:'Auto',switch:'Switch',xbox:'Xbox',ps:'PlayStation'}},
  // Feel lane: automatic (the default) or manual sequential, the selector held in M
  // (paddles Q E, bumpers; held on the limiter in Sport, as the real car).
  {id:'gearbox', label:'Gearbox', page:'driving', values:['auto','manual'], names:{auto:'Automatic',manual:'Manual'}},
  // Feel lane assists (Tools/driving-aids.js). Automatic braking keeps a run off the board.
  // Hidden (feel lane wrap-up): the drawn line never appeared on screen in the game,
  // though the setting, mesh, geometry and heights all check out. See the lane report.
  {id:'line', label:'Racing line', page:'driving', hidden:true, values:['off','on'], names:{off:'Off',on:'On'},
    about:'The line through each bend drawn on the road, red where to brake. Runs post with a mark.'},
  {id:'autobrake', label:'Auto brake', page:'driving', values:[false,true], format:v=>v?'On':'Off',
    about:'Brakes for you before each bend. Runs with it are not posted.'},
  {id:'steerhelp', label:'Steering help', page:'driving', values:[false,true], format:v=>v?'On':'Off',
    about:'Keyboard steering holds the bend you choose without turning too far. Runs post with a mark.'},
  // ABS off locks the front wheels under a hard pedal (Tools/rear-drive.js car.absOff): slower, so it posts untagged.
  {id:'abs', label:'ABS', page:'driving', values:[true,false], format:v=>v?'On':'Off',
    about:'Off: a hard pedal locks the front wheels and the car stops steering until you ease off.'},
  {id:'stability', label:'DSC', page:'driving', values:[1,.5,0], names:{1:'On',0.5:'Traction',0:'Off'}},
  {id:'light', label:'Time of day', values:['sunrise','day','golden','dusk','night'], names:{sunrise:'Sunrise', day:'Day', golden:'Golden hour', dusk:'Dusk', night:'Night'}},
  // Weather lane (Tools/weather.js). Rain and Storm are wet: lower grip, kept off the dry leaderboard.
  {id:'weather', label:'Weather', values:['clear','overcast','rain','storm'], names:{clear:'Clear', overcast:'Overcast', rain:'Rain', storm:'Storm'}},
  // Contact lane. Hidden like Camera and Speed (the owner trimmed the list); `#damage=` in the URL wins.
  {id:'damage', label:'Damage', page:'driving', values:['full','cosmetic','off'], names:{full:'Full',cosmetic:'Cosmetic',off:'Off'},
    about:'Off keeps the collisions with no visible or mechanical damage. Cosmetic shows it only.'},
  // Effects lane (Tools/chase-camera.js shake, Tools/effects.js padRumble). Hidden for the same reason.
  {id:'shake', label:'Motion', page:'access', values:[1,.5,0], names:{1:'Full',0.5:'Reduced',0:'Minimal'},
    about:'Road shake, kerb rumble, the knock of a hit and the widening view at speed; below Full, menus and the HUD stop animating too.'},
  // Feel lane accessibility (Tools/access.js).
  {id:'palette', label:'HUD colours', page:'access', values:['standard','cb'], names:{standard:'Standard',cb:'Colour-blind'},
    about:'Ahead, behind and best sector in blue, orange and magenta, which stay distinct for red-green colour blindness.'},
  {id:'hud', label:'HUD size', page:'access', values:[.8,.9,1,1.15,1.3], format:percent, clamp:true},
  {id:'contrast', label:'High contrast', page:'access', values:[false,true], format:v=>v?'On':'Off'},
  {id:'throttle', label:'Throttle', page:'access', values:['hold','toggle'], names:{hold:'Hold',toggle:'Toggle'},
    about:'Toggle: tap the accelerator to keep it down, tap again or brake to let go.'},
  {id:'hands', label:'One-handed', page:'access', values:['off','left','right'], names:{off:'Off',left:'Left hand',right:'Right hand'},
    about:'Every driving key under one hand: WASD and the keys round it, or the arrows and the keys round them. Changes the key bindings.'},
  // Feel lane: a strength, not a switch (Tools/rumble.js). Old saves of 1 and 0 still read.
  {id:'vibration', label:'Vibration', page:'controls', values:[0,.25,.5,.75,1], format:percent, clamp:true,
    about:'Kerbs, hits and rail scrapes in the body; wheelspin, the limiter and gear changes in the hands; ABS and wheelspin in the triggers where the pad has trigger motors.'},
];
// Settings › Driving, Controls and Accessibility (feel lane): rows with a `page`
// live on that page; the main page keeps the everyday rows and links to these.
export const PAGES = [
  {id:'driving', label:'Driving', icon:'stability'},
  {id:'controls', label:'Controls', icon:'controls'},
  {id:'access', label:'Accessibility', icon:'access'},
];
export const DEFAULTS = {padReady:false, pedals:'triggers', padLabels:'auto', quality:'auto', resolution:'auto', volume:1, mute:false, stability:.5, light:'golden', gearbox:'auto', line:'off', autobrake:false, steerhelp:false, abs:true, weather:'clear', damage:'full', shake:1, vibration:1, palette:'standard', hud:1, contrast:false, throttle:'hold', hands:'off'};

export function formatSetting(row, value) {
  return row.format ? row.format(value) : row.names?.[value] ?? String(value);
}

export function loadSettings(storage = safeStorage()) {
  const settings = {...DEFAULTS};
  try {
    const saved = JSON.parse(storage?.getItem(KEY));
    // Ultra was removed (owner, 16 December): a saved Ultra is High.
    if (saved?.quality === 'ultra') saved.quality = 'high';
    for (const row of SETTINGS)
      if (saved && row.values.includes(saved[row.id])) settings[row.id] = saved[row.id];
  } catch {}
  return settings;
}

export function saveSettings(settings, storage = safeStorage()) {
  try { storage?.setItem(KEY, JSON.stringify(settings)); return true; } catch { return false; }
}

// Step a setting left (-1) or right (+1). Lists wrap unless they are a scale.
export function stepSetting(settings, id, direction) {
  const row = SETTINGS.find(r => r.id === id);
  const i = row.values.indexOf(settings[id]), n = row.values.length;
  const j = row.clamp ? Math.max(0, Math.min(n - 1, i + direction)) : (i + direction + n) % n;
  settings[id] = row.values[j];
  return j !== i;
}

// The performance lane exposes window.quality. Accept a plain property with a
// setter, an object with a tier and set(), or a function.
export function readQuality(scope = globalThis) {
  const q = scope.quality;
  if (typeof q === 'string') return q;
  if (typeof q === 'function') { try { return q(); } catch { return null; } }
  if (q && typeof q === 'object') return q.tier ?? q.name ?? q.current ?? null;
  return null;
}

export function writeQuality(tier, scope = globalThis) {
  const q = scope.quality;
  if (q == null) return false;
  // Auto hands the choice back to the start-up guess (Tools/quality.js reset()).
  if (tier === 'auto') {
    if (typeof q !== 'object' || typeof q.reset !== 'function') return false;
    try { q.reset(); return true; } catch { return false; }
  }
  try {
    if (typeof q === 'function') q(tier);
    else if (typeof q === 'object' && typeof q.set === 'function') q.set(tier);
    else scope.quality = tier;
    return true;
  } catch { return false; }
}


// Master level of the synthesiser in Tools/motor.js. Use a volume setter when
// the sound lane provides one; until then scale its master gain directly and
// keep motor.mute() and motor.start() from restoring the full level.
const FULL = .78;
export function applyVolume(motor, volume) {
  if (!motor) return;
  if (typeof motor.setVolume === 'function') { motor.setVolume(volume); return; }
  if (!motor.rescale) {
    const {mute, start} = motor;
    motor.rescale = () => {
      const c = motor.ctx, g = motor.master?.gain;
      if (!c || !g) return;
      g.cancelScheduledValues(c.currentTime);
      g.setTargetAtTime(motor.muted ? 0 : FULL * motor.level, c.currentTime, .02);
    };
    motor.mute = function(value) { mute.call(this, value); motor.rescale(); };
    motor.start = function() { const result = start.call(this); motor.rescale(); return result; };
  }
  motor.level = volume;
  motor.rescale();
}

export function applySettings(settings, game, only) {
  const want = id => !only || only === id;
  // Auto at start-up leaves the tier alone (a #quality= override stands);
  // choosing Auto in the menu returns to the automatic tier.
  if (want('quality') && (settings.quality !== 'auto' || only === 'quality')) writeQuality(settings.quality);
  if (want('resolution') && (only || !new URLSearchParams(globalThis.location?.hash.slice(1)).has('resolution')) && typeof globalThis.quality?.setResolution === 'function') globalThis.quality.setResolution(settings.resolution);
  if (want('mute')) game.mute ? game.mute(settings.mute) : game.motor?.mute?.(settings.mute);
  if (want('volume')) applyVolume(game.motor, settings.volume);
  if (want('stability') && game.drive) game.drive.stability = settings.stability;
  if (want('abs') && game.drive) game.drive.absOff = settings.abs === false;
  if (game.drive && 'mode' in game.drive && game.drive.mode !== 'sport') game.drive.mode = 'sport';
  if (want('volume') && game.ambience?.setVolume) game.ambience.setVolume(settings.volume);
  if (want('light') && game.light) game.light(settings.light);
  if (want('weather') && game.weather) game.weather(settings.weather);
  if (want('shake') && game.follow) game.follow.shake = settings.shake;
  if (['shake','palette','hud','contrast'].some(want)) applyAccess(settings);
  if (only === 'hands') applyHands(settings.hands);
  if (want('throttle')) access.throttle = settings.throttle;
  if (want('vibration') && game.rumble) game.rumble.level = settings.vibration;
  const hash = new URLSearchParams(globalThis.location?.hash?.slice(1) ?? '');
  if (want('damage') && game.drive && !hash.has('damage')) game.drive.damageSetting = settings.damage;
}
