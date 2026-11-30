/*
 * Cache des images Data Dragon (champions, items, sorts, runes).
 * Riot n'envoie pas de durée de cache : sans ce service worker, le navigateur redemande
 * souvent les images. Ici, une image vue une fois est servie depuis l'appareil, sans réseau.
 * Augmenter la version de CACHE pour tout vider (par exemple si Riot change une illustration).
 */
const CACHE = "ddragon-img-v1";
const MAX_ENTRIES = 1200;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("ddragon-img-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname !== "ddragon.leagueoflegends.com" || !url.pathname.includes("/img/")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(url.href);
    if (hit) return hit;
    try {
      // Requête CORS (Data Dragon l'autorise) : réponse lisible, donc stockable sans gonfler le quota.
      const res = await fetch(url.href, { mode: "cors", credentials: "omit" });
      if (res.ok) event.waitUntil(cache.put(url.href, res.clone()).then(() => trim(cache)));
      return res;
    } catch {
      return fetch(req);
    }
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) await cache.delete(k);
}
