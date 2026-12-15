// Service worker for athensracing.com (served at /sw.js, scope /; Tools/leaderboard/package.py).
// A second visit starts from disk and solo play works offline, and a release is never hidden:
//  - pages (/, /play, /play/embed): network first; the saved copy only when the network fails;
//  - /play/static/*: content-hashed and immutable, so cache first. A 404 or 5xx is retried a
//    few times (new files can take a moment to reach every Cloudflare location after a release)
//    and never cached. Files no saved page refers to any more are deleted;
//  - /play/api/* (leaderboard, rooms, telemetry) and other origins are not touched.
const PAGES='athens-pages-v1',STATIC='athens-static-v1';
const PAGE_PATHS=['/','/play','/play/embed'];
const STATIC_RE=/\/play\/static\/[\w-]+-[a-f0-9]{24}\.(?:bin|js)/g;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

self.addEventListener('install',event=>{
 // Save the current game page and its files now (they are usually in the HTTP cache already).
 event.waitUntil((async()=>{
  try{
   const res=await fetch('/play',{cache:'no-cache'});
   if(res.ok){await savePage('/play',res);}
  }catch{}
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('athens-')&&name!==PAGES&&name!==STATIC)await caches.delete(name);
  await self.clients.claim();
 })());
});

self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/play/api/'))return;
 if(req.mode==='navigate'&&PAGE_PATHS.includes(url.pathname))event.respondWith(page(req,url.pathname));
 else if(url.pathname.startsWith('/play/static/'))event.respondWith(staticFile(req));
 else if(['/manifest.webmanifest','/favicon.svg','/play/cover.jpg'].includes(url.pathname)||url.pathname.startsWith('/icons/'))event.respondWith(fresh(req,event));
});

async function page(req,path){
 try{
  const res=await fetch(req);
  if(res.ok&&res.type==='basic'&&!res.redirected){const copy=res.clone();savePage(path,copy).catch(()=>{});}
  return res;
 }catch(error){
  const saved=await (await caches.open(PAGES)).match(path);
  if(saved)return saved;
  throw error;
 }
}
// Keep the page, fetch every static file it names, then drop static files no saved page names.
async function savePage(path,res){
 const html=await res.clone().text();
 await (await caches.open(PAGES)).put(path,res);
 const files=[...new Set(html.match(STATIC_RE)??[])];
 const store=await caches.open(STATIC);
 for(const file of files)if(!await store.match(file)){try{await staticFile(new Request(file));}catch{}}
 await prune();
}
async function prune(){
 const pages=await caches.open(PAGES),store=await caches.open(STATIC),wanted=new Set();
 for(const key of await pages.keys()){
  if(new URL(key.url).pathname==='/')continue;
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
   const res=await fetch(path);
   if(res.ok){await store.put(path,res.clone());return res;}
   last=res;
   if(res.status!==404&&res.status<500)return res;
  }catch(error){last=error;}
 }
 if(last instanceof Response)return last;
 throw last;
}
// Small public files: the saved copy at once, refreshed in the background.
async function fresh(req,event){
 const store=await caches.open(PAGES),hit=await store.match(req);
 const update=fetch(req).then(res=>{if(res.ok)return store.put(req,res.clone()).then(()=>res);return res;});
 if(hit){event.waitUntil(update.catch(()=>{}));return hit;}
 return update;
}
