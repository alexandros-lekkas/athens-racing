// The leaderboard in the game: the name field and the list on the results,
// and the Leaderboard screen. The API is Tools/leaderboard/worker.js, served
// beside the page at /play/api/scores. Without it (a file URL, a local server,
// offline, the board busy at the first call) nothing appears and nothing is
// reported: the local result stands on its own.
// A run with a `category` (Tools/modes.js boardRules: a stage, the reverse
// course, the day's challenge, drift points) posts to that category's board;
// without one, the full course's board exactly as before.
import {cleanName} from './leaderboard/worker.js';
import {GHOST_ID} from './ghost-link.js';
import {boardRules} from './modes.js';

// The scoring rules this client posts under; bump when the timing changes.
export const RULES_VERSION='r1';
const NAME_KEY='vouliagmeni.name.v1';
const ROWS=8;

const api=()=>/^https?:$/.test(location.protocol)?location.origin+'/play/api/scores':null;
async function call(url,options={},ms=5000){
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),ms);
  try{
    const res=await fetch(url,{...options,signal:control.signal,credentials:'same-origin'});
    let data=null;try{data=await res.json();}catch{}
    return {status:res.status,data};
  }catch{return {status:0,data:null};}
  finally{clearTimeout(timer);}
}
// Equal times share a rank (1, 2, 2, 4), as the server counts them.
// Category rows carry `value` (ms or points) where the full course's carry `ms`.
const valueOf=r=>r.value??r.ms;
const ranked=top=>{let rank=0;return top.map((r,i)=>({...r,rank:i&&valueOf(r)===valueOf(top[i-1])?rank:(rank=i+1)}));};
// The list after a post: the first `limit` rows with the player's own marked. A row outside them follows
// after a gap with the server's place, unless its value belongs among them: then it stands in order,
// so the list can never show a better time under a worse one.
export function placed(top,own,limit,kind='time'){
  const key=own.name.toLocaleLowerCase('en'),mine=r=>r.name.toLocaleLowerCase('en')===key&&r.device===own.device;
  const beats=(a,b)=>kind==='points'?valueOf(a)>valueOf(b):valueOf(a)<valueOf(b);
  let all=top;
  const last=top[Math.min(limit,top.length)-1];
  if(!top.slice(0,limit).some(mine)&&last&&beats(own,last)){
    all=top.filter(r=>!mine(r));
    const at=all.findIndex(r=>beats(own,r));
    all.splice(at<0?all.length:at,0,own);
  }
  const rows=ranked(all).slice(0,limit).map(r=>({...r,me:mine(r)}));
  if(!rows.some(r=>r.me))rows.push({gap:true},{...own,me:true});
  return rows;
}
const validTop=d=>d&&Array.isArray(d.top)&&d.top.every(r=>r&&typeof r.name==='string'&&Number.isFinite(valueOf(r)));
// Points with thin-space thousands (12 480), no decimals.
export const formatPoints=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,'\u2009');
const kindOf=category=>category?boardRules(category)?.kind??'time':'time';
const query=(category,value)=>category?'?category='+encodeURIComponent(category)+(value==null?'':'&value='+value):value==null?'':'?ms='+value;

// Desktop (rem-scaled like the rest of the trial UI) and phone layers.
export const boardCss=`
/* ---- Leaderboard: the name plate, then the timing tower, under the results' actions (the car keeps the right) ---- */
#trial #trial-post{position:absolute;left:6rem;top:calc(var(--action-top) + 7.4rem);display:flex;gap:.9rem;align-items:center}
#trial #trial-post .item{--h:4.9rem;height:var(--h);background:var(--slab);clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);transition:transform var(--snap) var(--over)}
#trial #trial-name-box{width:25rem;padding:0 2.2rem 0 2.6rem;cursor:text}
#trial #trial-name{all:unset;width:100%;font:italic 800 2.5rem/1 var(--display);color:#fff;text-transform:none;letter-spacing:.01em}
#trial #trial-name::placeholder{color:#8e9aa8;opacity:1}
#trial #trial-name-box:focus-within{background:var(--ink);box-shadow:inset 0 -.3rem var(--accent)}
#trial #trial-name-box.bad{box-shadow:inset 0 -.3rem var(--behind)}
#trial #trial-send{gap:.9rem;padding:0 2.4rem;font:600 2.1rem/1 var(--display);letter-spacing:.03em;color:var(--soft)}
#trial #trial-send .ic{font-size:1.9rem;color:#95a1af}
#trial #trial-send:focus{background:var(--accent);color:#fff;transform:translateY(-.45rem)}
#trial #trial-send:focus .ic{color:#fff}
#trial #trial-send[aria-disabled=true]{color:var(--mute);pointer-events:none}
#trial .board{margin:0;padding:0;list-style:none;font:italic 800 2.3rem/1 var(--display);text-transform:none}
#trial .board li{--h:2.9rem;display:grid;grid-template-columns:4.2rem minmax(0,1fr) auto 2.6rem;align-items:center;gap:1rem;height:var(--h);margin-bottom:.3rem;padding-right:1.2rem;background:var(--plate);color:var(--soft)}
#trial .board li b{height:100%;display:grid;place-items:center;background:var(--ink3);color:#fff;font-weight:900}
#trial .board li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#trial .board li em{font-style:italic;color:#fff;letter-spacing:.01em}
#trial .board li em .aid{display:inline-grid;vertical-align:-.15em;margin-right:.5rem;font-size:.85em;color:var(--mute)}
#trial .board li i{display:grid;place-items:center;color:#7d8996;font-size:1.7rem}
#trial .board li.me{background:#eef3f8;color:var(--ink)}
#trial .board li.me em{color:var(--ink)}
#trial .board li.me b{background:#fff;color:var(--ink)}
#trial .board li.me i{color:#55606c}
#trial .board li.gap{height:.9rem;background:none}
#trial .board li.ghosted{grid-template-columns:4.2rem minmax(0,1fr) auto 2.6rem 3.4rem;padding-right:0}
#trial .board li .race{height:100%;display:grid;place-items:center;padding:0;border:0;background:var(--ink3);color:#c9d3de;font-size:1.8rem;cursor:pointer}
#trial .board li .race:focus{background:var(--accent);color:#fff;outline:none}
#trial #trial-board{position:absolute;left:6rem;top:calc(var(--action-top) + 7.4rem);width:44rem;animation:trial-rise .24s var(--out) both}
#trial #trial-board-list{position:absolute;left:6rem;top:13.5rem;width:58rem;font-size:2.4rem}
#trial #trial-board-list li{--h:2.75rem;margin-bottom:.15rem}
/* ---- Countdown card: what drives the car, until a run has been finished once ---- */
#trial #trial-help.intro{left:6rem;top:50%;bottom:auto;transform:translateY(-50%);height:auto;padding:2.2rem 2.8rem;grid-template-columns:max-content max-content;gap:1.1rem 1.4rem;clip-path:none;box-shadow:inset .5rem 0 #fff;transition:opacity .6s var(--out)}
#trial #trial-help.intro span{margin:0;color:#dfe5ec}
#trial #trial-help.intro em{font-style:normal;color:var(--mute);margin-left:.6rem;text-transform:none}
/* ---- Recover hint: one line at the foot while the car is off the road, stuck or turned round ---- */
#trial #trial-rescue{--h:4.6rem;position:absolute;left:50%;bottom:3rem;translate:-50% 0;height:var(--h);padding:0 calc(var(--h)*var(--k) + 2rem);display:flex;align-items:center;gap:1rem;
 background:var(--plate);clip-path:polygon(calc(var(--h)*var(--k)) 0,100% 0,calc(100% - var(--h)*var(--k)) 100%,0 100%);border:0;color:#eef2f6;font:600 2.1rem/1 var(--display);letter-spacing:.03em;text-transform:uppercase;pointer-events:none;animation:trial-rise .2s var(--out) both}
body[data-camera=chase] #trial #trial-rescue{left:calc(50% - 5rem)}
body[data-trial=paused] #trial #trial-rescue{display:none}
#trial #trial-rescue em{font-style:normal;color:var(--mute);text-transform:none}
#trial #trial-rescue kbd{height:2.6rem;min-width:2.6rem;padding:0 .8rem;display:grid;place-items:center;background:#fff;color:var(--ink);font:800 2.3rem/1 var(--display);clip-path:polygon(0 0,100% 0,100% calc(100% - .7rem),calc(100% - .7rem) 100%,0 100%)}
#trial[data-input=pad] #trial-rescue .kb,#trial:not([data-input=pad]) #trial-rescue .gp{display:none}
`;
export const boardTouchCss=`
.screen #trial-post{position:static;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--t-s2);max-width:340px;width:100%}
.screen #trial-post .item{min-height:48px;background:#141e2bee}
.screen #trial-name-box{display:flex;align-items:center;justify-content:flex-start;width:auto;padding:0 14px;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);cursor:text}
.screen #trial-name{display:block;width:100%;min-width:0;font:italic 800 20px/1 var(--display);color:#fff;text-transform:none;user-select:text;-webkit-user-select:text}
.screen #trial-name-box:focus-within{box-shadow:inset 0 -3px var(--accent)}
.screen #trial-name-box.bad{box-shadow:inset 0 -3px var(--behind)}
.screen #trial-send{padding:0 16px;font-size:19px}
.screen #trial-send[aria-disabled=true]{color:var(--mute)}
.screen #trial-send .ic{display:none}
.screen .board{display:block;width:100%;max-width:420px}
.screen .board li{display:grid;align-items:center}
.screen .board li b{display:grid;height:100%}
.screen .board li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.screen .board li i{display:grid;place-items:center}
.screen .board li i svg{width:14px;height:14px}
.screen .board li .race{display:grid;place-items:center;height:100%}
.screen .board li .race svg{width:20px;height:20px}
.screen #trial-board,.screen #trial-board-list{position:static;width:100%}
#trial-results:has(#trial-name:focus) #trial-verdict{display:none}
/* The title's grid with Leaderboard in it: Credits takes the odd row; without Runs, two columns. */
#trial-menu .tower:not(:has(#trial-runs-open[hidden])):has(#trial-board-open:not([hidden])) #trial-credits-open{grid-column:1/-1}
#trial-menu .tower:has(#trial-runs-open[hidden]):has(#trial-board-open:not([hidden])){grid-template-columns:repeat(2,minmax(0,1fr))}
#trial-rescue{display:none}
#trial-rescue.tp{display:flex;position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 21vh);translate:-50% 0;align-items:center;gap:8px;min-height:44px;padding:0 18px;border:1px solid #ffffff4d;border-radius:22px;background:#0a0d12cc;color:#fff;
 font:italic 700 18px/1 var(--display);letter-spacing:.02em;text-transform:uppercase;pointer-events:auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
#trial-rescue.tp :is(.kb,.gp){display:none}
#trial-rescue.tp svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
#trial-rescue.tp em{font-style:normal;color:var(--mute);text-transform:none}
`;

// hooks: root (the #trial section), store (localStorage or null), touch,
// icon(name) -> svg, formatTime(seconds), sound(name), refresh() re-reads the
// focusable items of the visible screen, menus(available) shows the
// Leaderboard entries.
// race(id) races a row's uploaded ghost; ghost(ms) names this run's ghost for the post (Tools/theatre.js).
export function scoreboard({root,store,touch,icon,formatTime,sound,refresh,menus,race,ghost}){
  const get=id=>root.querySelector('#trial-'+id);
  const post=get('post'),box=get('name-box'),input=get('name'),send=get('send'),list=get('board'),screenList=get('board-list');
  const label=send.querySelector('span');
  let run=null,token=0,probed=null,sending=false;
  try{input.value=store?.getItem(NAME_KEY)??'';}catch{}
  const DEVICE={keyboard:'keyboard',pad:'controls',touch:'phone'};
  // Feel lane: a run driven with an assist that may post (line, steering help, manual) carries a mark.
  const AIDS={line:'racing line',steer:'steering help',manual:'manual gearbox'};
  // Only known tags, and the label is set as text afterwards (fill), never as markup.
  const aids=r=>typeof r.assists==='string'?r.assists.split(',').filter(a=>Object.hasOwn(AIDS,a)).map(a=>AIDS[a]):[];
  const aid=r=>aids(r).length?`<i class="aid" role="img">${icon('assist')}</i>`:'';
  const shown=(r,kind)=>kind==='points'?formatPoints(valueOf(r)):formatTime(valueOf(r)/1000);
  // A row whose run was uploaded offers its ghost to race (only full-course rows carry one).
  const raceable=r=>!!race&&typeof r.ghost==='string'&&GHOST_ID.test(r.ghost);
  const rowHtml=(r,rank,me,kind)=>`<li class="${me?'me':''}${raceable(r)?' ghosted':''}"><b>${rank??'—'}</b><span></span><em>${aid(r)}${shown(r,kind)}</em><i>${icon(DEVICE[r.device]??'keyboard')}</i>${
    raceable(r)?`<button class="item race" data-ghost="${r.ghost}">${icon('ghost')}</button>`:''}</li>`;
  // Names go in as text, never as markup.
  function fill(el,rows,kind='time'){
    el.innerHTML=rows.map(r=>r.gap?'<li class="gap"></li>':rowHtml(r,r.rank,r.me,kind)).join('');
    const named=rows.filter(r=>!r.gap);
    [...el.querySelectorAll('li:not(.gap)')].forEach((li,i)=>{
      li.querySelector('span').textContent=named[i].name;
      li.querySelector('.aid')?.setAttribute('aria-label','Assisted: '+aids(named[i]).join(', '));
      li.querySelector('.race')?.setAttribute('aria-label','Race '+named[i].name+' '+formatTime(named[i].ms/1000));
    });
  }
  function hide(){
    token++;run=null;sending=false;
    post.hidden=true;list.hidden=true;
    box.hidden=send.hidden=true;
    invalid(false);
  }
  function invalid(bad){
    box.classList.toggle('bad',bad);
    input.setAttribute('aria-invalid',String(bad));
    if(bad)setSend('Invalid',false);
  }
  function setSend(text,disabled){
    label.textContent=text;
    send.setAttribute('aria-disabled',String(!!disabled));
  }
  // A completed run that counts: {ms, sectors:[3 ms], device}, or for a
  // category {category, value (or ms), detail?, device}.
  async function offer(next){
    hide();
    const url=api();
    if(!url)return;
    const mine=++token;
    const {status,data}=await call(url+query(next.category,next.category?next.value??next.ms:next.ms));
    if(mine!==token||status!==200||!validTop(data))return;
    run=next;
    post.hidden=false;box.hidden=send.hidden=false;
    setSend('Post',false);
    if(!data.open)setSend('Busy',true);
    refresh();
  }
  async function submit(){
    if(!run||sending||send.getAttribute('aria-disabled')==='true')return;
    const name=cleanName(input.value);
    invalid(!name);
    if(!name){input.focus({preventScroll:true});return;}
    sending=true;setSend('…',true);
    const mine=token;
    const {category}=run,value=run.value??run.ms;
    // Only a full-course run has a tape to share (Tools/theatre.js ghostFor).
    const ghostId=category?null:ghost?.(run.ms);
    const body=category?{category,name,value,...run.detail!=null&&{detail:run.detail},device:run.device,build:RULES_VERSION}
      :{name,ms:run.ms,sectors:run.sectors,device:run.device,build:RULES_VERSION,...(ghostId?{ghost:ghostId}:{}),...(run.assists?{assists:run.assists}:{})};
    const {status,data}=await call(api(),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    if(mine!==token)return;
    sending=false;
    if(status===200&&validTop(data)){
      try{store?.setItem(NAME_KEY,name);}catch{}
      const had=root.contains(document.activeElement)&&post.contains(document.activeElement);
      box.hidden=send.hidden=true;post.hidden=true;
      const own={name,...category?{value:data.value}:{ms:data.ms},device:run.device,assists:run.assists,rank:data.rank};
      fill(list,placed(data.top,own,touch?6:ROWS,kindOf(category)),kindOf(category));
      list.hidden=false;
      sound?.('select');
      refresh(had);
      return;
    }
    if(status===400&&data?.error==='name'){invalid(true);input.focus({preventScroll:true});return;}
    // Busy (rate limit or the day's budget): say so quietly and keep the result.
    if(status===429||status===503){setSend('Busy',true);return;}
    hide();refresh();
  }
  // Is the board there at all? Asked once, when a menu first opens.
  function probe(){
    if(probed)return probed;
    const url=api();
    probed=url?call(url).then(({status,data})=>status===200&&validTop(data)?data:null):Promise.resolve(null);
    probed.then(data=>menus(!!data));
    return probed;
  }
  // The Leaderboard screen: the full course's board, or a category's.
  let screenToken=0;
  async function openScreen(category){
    let saved='';try{saved=(store?.getItem(NAME_KEY)??'').toLocaleLowerCase('en');}catch{}
    const mine=++screenToken,kind=kindOf(category);
    const draw=(data,message='No times yet')=>{
      if(mine!==screenToken)return;
      if(data?.top.length)fill(screenList,ranked(data.top).map(r=>({...r,me:!!saved&&r.name.toLocaleLowerCase('en')===saved})),kind);
      else screenList.innerHTML='<li class="status">'+message+'</li>';
      refresh();
    };
    draw(null,'Loading…');
    const cached=category?null:await probed;
    if(mine!==screenToken)return;
    if(cached)draw(cached);
    const url=api();
    if(!url)return draw(null,'Unavailable');
    const {status,data}=await call(url+query(category));
    if(status===200&&validTop(data))draw(data);
    else if(!cached)draw(null,'Unavailable');
  }
  input.addEventListener('input',()=>{if(input.getAttribute('aria-invalid')==='true'){invalid(false);setSend('Post',false);}});
  input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();}});
  send.addEventListener('click',submit);
  for(const el of [list,screenList])el.addEventListener('click',e=>{const b=e.target.closest?.('[data-ghost]');if(b)race?.(b.dataset.ghost);});
  box.addEventListener('click',()=>input.focus());
  hide();
  return {offer,submit,hide,probe,openScreen,input,get open(){return !post.hidden;}};
}
