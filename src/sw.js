const name='sidequest-shell-1';
const files=['/style.css','/app.js','/icon.svg','/icon-192.png','/icon-512.png','/manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(name).then(cache=>cache.addAll(files))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('sidequest-shell-')&&key!==name).map(key=>caches.delete(key))))));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method==='GET'&&url.origin===location.origin&&files.includes(url.pathname)) event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)));
 if(event.request.mode==='navigate'&&url.origin===location.origin&&url.pathname==='/') event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width"><title>SideQuest sin conexión</title><body style="background:#10121C;color:white;font:1.2rem system-ui;padding:2rem"><h1>SideQuest</h1><p>Recupera la conexión para continuar tu partida.</p><a style="color:#43D9ED" href="/">Reintentar</a></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})));
});
