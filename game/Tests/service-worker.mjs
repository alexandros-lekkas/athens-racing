// The service worker (Tools/site/sw.js) in plain node, against a fake origin and Cache Storage:
//  1. install saves /play and every file it names;
//  2. a release whose new file 404s, arrives corrupt or arrives partial (206) is not adopted: the
//     previous page and all its files stay, and nothing broken is cached;
//  3. once every file is there, the release is adopted and the old build's files are deleted;
//  4. offline, a navigation gets the saved page; two saves at once keep both pages whole;
//  5. pages are fetched past the HTTP cache, and a retried static file skips it too.
//   node Tests/service-worker.mjs [path to sw.js]   (no browser; Tests/offline.mjs runs it in Chromium)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';

const source=fs.readFileSync(process.argv[2]||'Tools/site/sw.js','utf8');
const ORIGIN='https://athensracing.test';
const pathOf=key=>new URL(typeof key==='string'?key:key.url,ORIGIN).pathname;

// Responses from our own origin are 'basic' in a browser; node's are 'default'.
class Basic extends Response{
 get type(){return 'basic';}
 clone(){const c=super.clone();Object.setPrototypeOf(c,Basic.prototype);return c;}
}
// Cache Storage: whole bodies stored by path, as the browser does.
class FakeCache{
 entries=new Map();
 async match(key){const e=this.entries.get(pathOf(key));return e&&new Basic(e.body,{status:e.status,headers:e.headers});}
 async put(key,res){this.entries.set(pathOf(key),{body:await res.arrayBuffer(),status:res.status,headers:[...res.headers]});}
 async delete(key){return this.entries.delete(pathOf(key));}
 async keys(){return [...this.entries.keys()].map(p=>new Request(ORIGIN+p));}
}
const stores=new Map();
const caches={async open(name){if(!stores.has(name))stores.set(name,new FakeCache());return stores.get(name);},
 async keys(){return [...stores.keys()];},async delete(name){return stores.delete(name);}};
const cached=(name,path)=>stores.get(name)?.entries.get(path);
const text=(name,path)=>new TextDecoder().decode(cached(name,path).body);

// The origin: path -> {status, body}; offline makes every fetch reject.
const server=new Map(),log=[];
let offline=false;
async function fetchFake(input,init={}){
 const path=pathOf(input);
 log.push({path,cache:init.cache??'default'});
 await new Promise(r=>setImmediate(r));
 if(offline)throw new TypeError('Failed to fetch');
 const e=server.get(path);
 if(!e)return new Basic('not found',{status:404});
 return new Basic(e.body,{status:e.status??200});
}
const file=(name,body,ext='js')=>{const hash=createHash('sha256').update(body).digest('hex').slice(0,24),path=`/play/static/${name}-${hash}.${ext}`;return {path,body};};
const html=(tag,...files)=>`<!doctype html><title>${tag}</title>`+files.map(f=>`<script src="${f.path}"></script>`).join('');

// The worker's global scope; relative URLs resolve against the origin, as in a browser.
class OriginRequest extends Request{constructor(url,init){super(new URL(url,ORIGIN),init);}}
const handlers={};
const self={location:{origin:ORIGIN},addEventListener:(type,f)=>(handlers[type]=f),skipWaiting:async()=>{},clients:{claim:async()=>{}}};
vm.runInContext(source,vm.createContext({self,caches,fetch:fetchFake,Request:OriginRequest,Response,URL,TextDecoder,crypto:globalThis.crypto,
 setTimeout:f=>setTimeout(f,0),console}));
async function dispatch(type,request){
 const waits=[];let reply;
 handlers[type]({request,waitUntil:p=>waits.push(p),respondWith:p=>(reply=p)});
 const res=await reply;
 // Settle everything the event extended, then anything a save left running on its own.
 for(let i=0;i<waits.length;i++)await waits[i];
 for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,5));
 return res;
}
const navigate=path=>dispatch('fetch',{method:'GET',mode:'navigate',url:ORIGIN+path});

let checks=0;const check=async(name,f)=>{await f();checks++;console.log('ok',name);};

const app1=file('app','app one'),model=file('model','road and car','bin'),course1=file('course','course one');
server.set('/play',{body:html('v1',app1,model,course1)});
for(const f of [app1,model,course1])server.set(f.path,{body:f.body});

await check('install saves the game page and every file it names',async()=>{
 const waits=[];handlers.install({waitUntil:p=>waits.push(p)});await Promise.all(waits);
 assert.match(text('athens-pages-v1','/play'),/v1/);
 for(const f of [app1,model,course1])assert.ok(cached('athens-static-v1',f.path),f.path);
});

const app2=file('app','app two');
const v1Intact=()=>{
 assert.match(text('athens-pages-v1','/play'),/v1/,'the saved page is still the previous build');
 for(const f of [app1,model,course1])assert.ok(cached('athens-static-v1',f.path),'kept '+f.path);
 assert.equal(cached('athens-static-v1',app2.path),undefined,'nothing broken cached');
};
server.set('/play',{body:html('v2',app2,model,course1)});

await check('a release whose new file 404s is served but not saved; the previous build stays whole',async()=>{
 const res=await navigate('/play');
 assert.match(await res.text(),/v2/,'online, the new page is served');
 v1Intact();
 assert.ok(log.filter(l=>l.path===app2.path).length>=4,'the missing file was retried');
});
await check('a corrupt download (bytes that do not match the hash) is not cached or adopted',async()=>{
 server.set(app2.path,{body:'app two, cut off'});
 await navigate('/play');
 v1Intact();
});
await check('a partial (206) download is not cached or adopted',async()=>{
 server.set(app2.path,{body:app2.body,status:206});
 await navigate('/play');
 v1Intact();
});
await check('once every file is there, the release is adopted and the old files deleted',async()=>{
 server.set(app2.path,{body:app2.body});
 await navigate('/play');
 assert.match(text('athens-pages-v1','/play'),/v2/);
 for(const f of [app2,model,course1])assert.ok(cached('athens-static-v1',f.path),'cached '+f.path);
 assert.equal(cached('athens-static-v1',app1.path),undefined,'the old build file is deleted');
});
await check('offline, a navigation gets the saved page',async()=>{
 offline=true;
 const res=await navigate('/play');
 offline=false;
 assert.match(await res.text(),/v2/);
});
await check('two saves at once keep both saved pages whole',async()=>{
 const app3=file('app','app three'),embed=file('embed','embed one');
 for(const f of [app3,embed])server.set(f.path,{body:f.body});
 server.set('/play',{body:html('v3',app3,model,course1)});
 server.set('/play/embed',{body:html('e1',embed,model)});
 await Promise.all([navigate('/play'),navigate('/play/embed')]);
 assert.match(text('athens-pages-v1','/play'),/v3/);
 assert.match(text('athens-pages-v1','/play/embed'),/e1/);
 for(const f of [app3,embed,model,course1])assert.ok(cached('athens-static-v1',f.path),'cached '+f.path);
 assert.equal(cached('athens-static-v1',app2.path),undefined);
});
await check('pages revalidate past the HTTP cache; a retried static file skips it',async()=>{
 const pages=log.filter(l=>l.path==='/play'),retries=log.filter(l=>l.path===app2.path);
 assert.ok(pages.length>=6&&pages.every(l=>l.cache==='no-cache'),'page fetches: '+[...new Set(pages.map(l=>l.cache))]);
 assert.equal(retries[0].cache,'default','a first try may use a cached copy of an immutable file');
 assert.ok(retries.slice(1,4).every(l=>l.cache==='no-store'),'retries: '+retries.slice(0,4).map(l=>l.cache));
});
await check('/ goes straight to the game with its query, offline too, and the old front page is dropped',async()=>{
 await (await caches.open('athens-pages-v1')).put('/',new Basic('old front page'));
 const waits=[];handlers.activate({waitUntil:p=>waits.push(p)});await Promise.all(waits);
 assert.equal(cached('athens-pages-v1','/'),undefined);
 assert.ok(cached('athens-pages-v1','/play'),'the saved game stays');
 offline=true;const res=await navigate('/?room=ABCD');offline=false;
 assert.equal(res.status,302);assert.equal(res.headers.get('location'),ORIGIN+'/play?room=ABCD');
});
console.log(`service worker: ${checks} checks ok`);
