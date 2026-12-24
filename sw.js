// Opens with the last data it saw when signal is bad. Network first, but a stalled request gives way to the saved copy after 4 s; ESPN and other sites are never touched. Bump CACHE on every release.
const CACHE='mr-v14',SHELL=['./','index.html','app.css','app.js','fonts/archivo.woff2','manifest.webmanifest','icons/icon-192.png'];
// files the page asks for as app.js?v=N are saved by that exact name too: the browser may serve them from memory without asking here
self.addEventListener('install',e=>{e.waitUntil((async()=>{const c=await caches.open(CACHE),add=u=>c.add(new Request(u,{cache:'reload'})).catch(()=>{});await Promise.all(SHELL.map(add));
  const p=await c.match('index.html');if(p)await Promise.all([...(await p.text()).matchAll(/(?:href|src)="([^":]+\?v=[^"]+)"/g)].map(m=>add(m[1])))})());self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil((async()=>{const now=await caches.open(CACHE);
  for(const k of(await caches.keys()).filter(x=>x.startsWith('mr-')&&x!==CACHE)){const old=await caches.open(k);for(const q of await old.keys())if(/\/data\/[^/]+\.json$/.test(q.url)&&!(await now.match(q))){const r=await old.match(q);if(r)await now.put(q,r).catch(()=>{})}await caches.delete(k)}
  await self.clients.claim()})()));
let slowAt=0; // once the page itself stalls, its files stop waiting too
self.addEventListener('fetch',e=>{const q=e.request,u=new URL(q.url);if(q.method!=='GET'||u.origin!==location.origin)return;
  const exact=()=>caches.match(q),any=()=>exact().then(m=>m||caches.match(q,{ignoreSearch:true}));
  const net=fetch(q).then(r=>{if(r.ok){const c=r.clone();caches.open(CACHE).then(x=>x.put(q,c)).catch(()=>{})}return r});
  const late=new Promise(ok=>setTimeout(ok,Date.now()-slowAt<15000?500:4000)).then(()=>q.mode!=='navigate'&&u.searchParams.has('v')?exact():any()).then(m=>{if(m&&q.mode==='navigate')slowAt=Date.now();return m||net});
  e.respondWith(Promise.race([net,late]).catch(()=>any().then(m=>m||caches.match('index.html'))))});
