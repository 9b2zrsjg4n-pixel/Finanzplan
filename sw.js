const CACHE = "finanzen-b22ee1b5b4";
const ASSETS = ["./", "index.html", "app.css", "app.js", "xlsx.mini.min.js", "manifest.webmanifest", "icons/finanzen-180.png", "icons/finanzen-192.png", "icons/finanzen-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Zuerst Internet (immer neueste Version), ohne Internet aus dem Speicher.
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(req, { cache: "no-cache", signal: ctrl.signal }); clearTimeout(t);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      return (await cache.match(req, { ignoreSearch: true })) || (req.mode === "navigate" ? await cache.match("index.html") : Response.error());
    }
  })());
});
