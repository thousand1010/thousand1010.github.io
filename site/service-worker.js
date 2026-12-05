const CACHE = 'hl-roi-v5-5';
const FILES = ['./','./index.html','./styles.css','./boot.js','./app.js','./coin-picker.js','./api.js','./calculator.js',
  './vendor/decimal.mjs','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=> {
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=> {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('hl-roi-') && k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=> {
  if(event.request.method!=='GET' || new URL(event.request.url).origin!==self.location.origin) return;
  // Cache only the application shell. Market requests never enter this cache.
  const known = FILES.some(path=>new URL(path,self.registration.scope).href===event.request.url);
  if(!known && event.request.mode!=='navigate')return;
  event.respondWith(fetch(event.request).then(response=> {
    if(response.ok && known) {const copy=response.clone();event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,copy)));}
    return response;
  }).catch(async()=> (await caches.match(event.request)) ?? (event.request.mode==='navigate' ? caches.match('./index.html') : Response.error())));
});
