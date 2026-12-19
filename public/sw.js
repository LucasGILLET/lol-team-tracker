/*
 * Service worker de l'application (PWA).
 * - Pages : réseau d'abord (toujours la dernière version en ligne), sinon la page gardée en cache
 *   pour que l'app s'ouvre même sans connexion.
 * - Fichiers de l'app (/assets/…, noms avec empreinte, donc immuables) : servis depuis le cache.
 * - Icônes et manifeste : cache, rafraîchi en arrière-plan.
 * - Images Data Dragon (champions, items, sorts, runes) et icônes d'objectifs CommunityDragon : gardées sur l'appareil.
 * - Les données de l'équipe (/api/…) ne sont JAMAIS mises en cache : elles sont privées et doivent rester à jour.
 * Augmenter les numéros de version pour tout vider.
 */
const IMG = "ddragon-img-v1";
const APP = "app-v2";
const SHELL = "/";
const MAX_IMG = 1200;
const MAX_ASSETS = 60;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const c = await caches.open(APP);
    try {
      await c.addAll(["/manifest.webmanifest", "/favicon.svg", "/icons/icon-192.png"]);
      await keepShell(c, await fetch(SHELL));
    } catch { /* hors ligne à l'installation : rempli plus tard */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if ((k.startsWith("ddragon-img-") && k !== IMG) || (k.startsWith("app-") && k !== APP)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Images Data Dragon et icônes CommunityDragon (fichiers figés par version)
  if ((url.hostname === "ddragon.leagueoflegends.com" && url.pathname.includes("/img/"))
    || (url.hostname === "raw.communitydragon.org" && url.pathname.includes("/game/assets/ux/minimap/icons/"))) {
    event.respondWith(ddragon(event, url));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Données privées et fichiers du serveur de développement : jamais en cache
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/@") || url.pathname.startsWith("/src/") || url.pathname.startsWith("/node_modules/")) return;

  // Pages (/, /planning, /stats/…) : réseau d'abord, sinon l'app gardée en cache
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) { const copy = res.clone(); event.waitUntil(caches.open(APP).then((c) => keepShell(c, copy))); }
        return res;
      } catch {
        return (await caches.match(SHELL)) || Response.error();
      }
    })());
    return;
  }

  // Fichiers de l'app avec empreinte : cache d'abord
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      const c = await caches.open(APP);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) event.waitUntil(c.put(req, res.clone()).then(() => trimAssets(c)));
      return res;
    })());
    return;
  }

  // Icônes, manifeste, favicon : cache, puis mise à jour en arrière-plan
  if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest" || url.pathname === "/favicon.svg" || url.pathname === "/apple-touch-icon.png") {
    event.respondWith((async () => {
      const c = await caches.open(APP);
      const hit = await c.match(req);
      const fresh = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || fresh;
    })());
  }
});

/**
 * Garde la page de l'app et les fichiers qu'elle charge (/assets/…) : sans eux, l'app ne s'ouvrirait pas hors ligne
 * (à la première visite, ces fichiers sont téléchargés avant que le service worker ne soit actif).
 */
async function keepShell(cache, res) {
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(SHELL, res);
  const urls = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))];
  for (const u of urls) {
    if (await cache.match(u)) continue;
    try { const r = await fetch(u); if (r.ok) await cache.put(u, r); } catch { /* réessayé à la prochaine ouverture */ }
  }
}

async function ddragon(event, url) {
  const cache = await caches.open(IMG);
  const hit = await cache.match(url.href);
  if (hit) return hit;
  try {
    // Requête CORS (Data Dragon et CommunityDragon l'autorisent) : réponse lisible, donc stockable sans gonfler le quota.
    const res = await fetch(url.href, { mode: "cors", credentials: "omit" });
    if (res.ok) event.waitUntil(cache.put(url.href, res.clone()).then(() => trim(cache, MAX_IMG)));
    return res;
  } catch {
    return fetch(event.request);
  }
}

async function trim(cache, max) {
  const keys = await cache.keys();
  if (keys.length <= max) return;
  for (const k of keys.slice(0, keys.length - max)) await cache.delete(k);
}

// Les anciennes versions des fichiers de l'app s'accumulent à chaque déploiement : on garde les plus récents.
async function trimAssets(cache) {
  const keys = (await cache.keys()).filter((k) => new URL(k.url).pathname.startsWith("/assets/"));
  if (keys.length <= MAX_ASSETS) return;
  for (const k of keys.slice(0, keys.length - MAX_ASSETS)) await cache.delete(k);
}
