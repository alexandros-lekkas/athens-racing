// Service worker for athensracing.com (served at /sw.js, scope /; Tools/leaderboard/package.py).
// A second visit starts from disk and solo play works offline, and a release is never hidden:
//  - / opens the game: straight on to /play, online or not (the Worker does the same);
//  - pages (/play, /play/embed): network first; the saved copy only when the network fails;
//  - /play/static/*: content-hashed and immutable, so cache first. Only a whole 200 whose bytes
//    match the hash in its name is cached. A 404 or 5xx is retried a few times (new files can take
//    a moment to reach every Cloudflare location after a release) and never cached;
//  - a page is saved whole or not at all: every file it names is cached first, then the page, then
//    files no saved page names are deleted. If a file cannot be fetched, the previous page and all
//    its files stay as they were, so the last good build always works offline;
//  - /play/api/* (leaderboard, rooms, telemetry) and other origins are not touched.
const PAGES='athens-pages-v1',STATIC='athens-static-v1';
const PAGE_PATHS=['/play','/play/embed'];
const STATIC_RE=/\/play\/static\/[\w-]+-[a-f0-9]{24}\.(?:bin|js|webp)/g;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

self.addEventListener('install',event=>{
 // Save the current game page and its files now (they are usually in the HTTP cache already).
 event.waitUntil((async()=>{
  try{
   const res=await fetch('/play',{cache:'no-cache'});
   if(whole(res))await savePage('/play',res);
  }catch{}
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('athens-')&&name!==PAGES&&name!==STATIC)await caches.delete(name);
  // The front page of earlier releases, whose Play button only led to /play.
  await (await caches.open(PAGES)).delete('/');
  await self.clients.claim();
 })());
});

self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/play/api/'))return;
 if(req.mode==='navigate'&&url.pathname==='/')event.respondWith(Response.redirect(url.origin+'/play'+url.search,302));
 else if(req.mode==='navigate'&&PAGE_PATHS.includes(url.pathname))event.respondWith(page(event,url.pathname));
 else if(url.pathname.startsWith('/play/static/'))event.respondWith(staticFile(req));
 else if(['/manifest.webmanifest','/favicon.svg','/play/cover.jpg'].includes(url.pathname)||url.pathname.startsWith('/icons/'))event.respondWith(fresh(req,event));
});

async function page(event,path){
 try{
  // Past the HTTP cache: a stored copy of the page would hide a release and be saved as if new.
  const res=await fetch(event.request,{cache:'no-cache'});
  // Tied to the event, so the worker is not stopped halfway through a save.
  if(whole(res))event.waitUntil(savePage(path,res.clone()).catch(()=>{}));
  return res;
 }catch(error){
  const saved=await (await caches.open(PAGES)).match(path);
  if(saved)return saved;
  throw error;
 }
}
// A whole, same-origin 200: never a partial (206), an error, or a redirect.
const whole=res=>res.status===200&&res.type==='basic'&&!res.redirected;
// One save at a time (install and navigations), so two saves never prune each other's files.
let saving=Promise.resolve();
function savePage(path,res){
 const run=saving.then(()=>adopt(path,res));
 saving=run.catch(()=>{});
 return run;
}
// Every static file the page names is cached and checked before the page itself is stored; on any
// miss nothing is stored or deleted. Resolves to whether the page was adopted.
async function adopt(path,res){
 const html=await res.clone().text();
 const files=[...new Set(html.match(STATIC_RE)??[])];
 const store=await caches.open(STATIC);
 for(const file of files)if(!await store.match(file)){
  try{await staticFile(new Request(file));}catch{}
  if(!await store.match(file))return false;
 }
 await (await caches.open(PAGES)).put(path,res);
 await prune();
 return true;
}
async function prune(){
 const pages=await caches.open(PAGES),store=await caches.open(STATIC),wanted=new Set();
 for(const key of await pages.keys()){
  const html=await (await pages.match(key)).text();
  for(const f of html.match(STATIC_RE)??[])wanted.add(f);
 }
 if(!wanted.size)return;
 for(const key of await store.keys())if(!wanted.has(new URL(key.url).pathname))await store.delete(key);
}
async function staticFile(req){
 const store=await caches.open(STATIC),path=new URL(req.url).pathname;
 const hit=await store.match(path);
 if(hit)return hit;
 let last;
 for(let attempt=0;attempt<4;attempt++){
  if(attempt)await sleep(800*attempt);
  try{
   // A retry skips the HTTP cache, which may hold the very 404 being retried.
   const res=await fetch(path,{cache:attempt?'no-store':'default'});
   if(whole(res)){
    if(await intact(path,res.clone())){await store.put(path,res.clone());return res;}
    last=new Response(null,{status:502,statusText:'Corrupt download'});continue;
   }
   last=res;
   if(res.status!==404&&res.status<500)return res;
  }catch(error){last=error;}
 }
 if(last instanceof Response)return last;
 throw last;
}
// The name carries the first 24 hex digits of the file's SHA-256 (Tools/leaderboard/package.py).
async function intact(path,res){
 const want=path.match(/-([a-f0-9]{24})\.(?:bin|js|webp)$/)?.[1];
 if(!want)return true;
 const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',await res.arrayBuffer()));
 return Array.from(sum.subarray(0,12),b=>b.toString(16).padStart(2,'0')).join('')===want;
}
// Small public files: the saved copy at once, refreshed in the background.
async function fresh(req,event){
 const store=await caches.open(PAGES),hit=await store.match(req);
 const update=fetch(req).then(res=>{if(res.ok)return store.put(req,res.clone()).then(()=>res);return res;});
 if(hit){event.waitUntil(update.catch(()=>{}));return hit;}
 return update;
}
