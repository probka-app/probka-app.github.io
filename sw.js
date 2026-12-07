// D-01 / audit A-L4: the old root service worker (cache "yuvi-v1") is retired. Browsers that still have it fetch this file
// on their next visit; this version deletes the old caches, unregisters itself and reloads open pages. The new site (/s/)
// registers no service worker of its own, so afterwards no worker is active. It caches nothing and answers no requests.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("yuvi-")) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url).catch(() => {});
})()));
