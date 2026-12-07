// Offline shell for this embedded tool only. OpenAlex requests are never intercepted.
const prefix = "paper-atlas-shell:" + self.registration.scope + ":";
const name = prefix + "20261207T052345325656Z";
const urls = ["index.html", "data/example.json", "app.js", "style.css", "network.js", "graph-engine.js", "pages-api.js", "reference/cobo.svg", "lib/d3.v7.min.js"].map(path => new URL(path, self.registration.scope).href);
const allowed = new Set(urls);
const shell = new URL("index.html", self.registration.scope).href;
self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(urls.map(url => new Request(url, {cache: "reload"})))));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  url.search = "";
  const key = req.mode === "navigate" && url.href === self.registration.scope ? shell : url.href;
  if (!allowed.has(key)) return;
  event.respondWith(caches.open(name).then(async cache => await cache.match(key) || fetch(req)));
});
