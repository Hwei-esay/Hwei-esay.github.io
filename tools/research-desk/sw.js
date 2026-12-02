"use strict";

importScripts("./briefs.js");

const scope = new URL("./", self.location.href);
const cachePrefix = "hwei-research-desk:";
const cacheName = cachePrefix + "4";
const resources = [
  "./", "./index.html", "./desk.css", "./journal.css", "./desk.js", "./articles.js",
  "./campus-lines.svg", "./weyl-cone.svg", "./briefs.js", "./guide.html", "./editorial-guide.md",
  "./figures/mn-drift-data.svg", ...deskBriefs.flatMap((item) => [item.markdown, item.cover].filter(Boolean))
].map((path) => new URL(path, scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(resources);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !resources.includes(request.url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (!response.ok) return (await cache.match(request)) ?? response;
      try { await cache.put(request, response.clone()); } catch { /* Cache quota can be exhausted. */ }
      return response;
    } catch {
      return (await cache.match(request)) ?? Response.error();
    }
  })());
});
