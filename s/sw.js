// /s/ isolation worker (PILOT-001-R2). The legacy root worker (/sw.js, scope "/") also controls /s/ pages: it stores every
// navigated page under the cache key "/" and, offline, answers ANY navigation with that copy. Registering this worker
// with the narrower scope /s/ makes the browser route /s/ pages here instead. It has no fetch handler, so every /s/
// request goes straight to the network: nothing under /s/ is cached by a service worker and no legacy copy is served.
// It does not touch the legacy worker or its cache, so the live root site keeps working exactly as before.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
