/**
 * Lectures Riot en arrière-plan : les comptes demandés (table riot_queue) sont lus par le serveur,
 * à la vitesse permise par la clé Riot, même quand plus personne n'a l'appli ouverte.
 *
 * - En ligne : une fonction Netlify « background » (jusqu'à 15 minutes) fait le travail, puis se relance
 *   s'il en reste ; une fonction planifiée la relance aussi régulièrement, au cas où.
 * - En local : le travail tourne dans le serveur de développement.
 * Un seul travailleur à la fois (verrou en base), pour ne pas dépasser le quota Riot.
 */
import { db } from "./db";
import { Budget, cacheGet, cachePut, playerStep, type Depth } from "./riot";

const LOCK = "lock:riot-worker";
const LEASE = 90; // s : un travailleur arrêté net libère le verrou après ce délai
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export interface QueueRow {
  riot_id: string; region: string; depth: Depth; since: string | null; done_at: string | null; have: number; need: number; err: string | null;
  requested_at?: string; started_at?: string | null; prio?: number; ahead?: number;
}

/**
 * Ajoute des comptes à lire (ou relire, avec `since`). Une demande « complète » l'emporte sur une « rapide ».
 * `prio` : 1 pour une demande faite dans l'appli (passe avant la mise à jour quotidienne, 0).
 * Un compte déjà en attente garde sa place dans la file (redemander ne le renvoie pas au bout).
 */
export async function enqueue(ids: string[], region: string, depth: Depth, since?: number, prio = 1) {
  const d = await db();
  for (const id of [...new Set(ids.map((x) => x.trim().toLowerCase()))]) {
    await d.query(
      `insert into riot_queue (riot_id, region, depth, since, requested_at, done_at, have, need, err, prio, started_at)
       values ($1, $2, $3, $4, now(), null, 0, 0, null, $5, null)
       on conflict (riot_id, region) do update set
         depth = case when riot_queue.done_at is null and riot_queue.depth = 'full' then 'full' else excluded.depth end,
         since = greatest(coalesce(riot_queue.since, 0), coalesce(excluded.since, 0)),
         requested_at = case when riot_queue.done_at is null then riot_queue.requested_at else now() end,
         prio = greatest(case when riot_queue.done_at is null then riot_queue.prio else 0 end, excluded.prio),
         started_at = case when riot_queue.done_at is null then riot_queue.started_at else null end,
         done_at = null, err = null`,
      [id, region, depth, since ?? null, prio]);
  }
}

/** Ordre de la file : demandes de l'appli d'abord, puis les plus anciennes. */
const ORDER_BY = "order by prio desc, requested_at";

/** État des comptes demandés (absents : jamais demandés). */
export async function queueState(ids: string[], region: string): Promise<QueueRow[]> {
  if (!ids.length) return [];
  // `ahead` : comptes en attente qui passeront avant celui-ci.
  return (await db()).query<QueueRow>(
    `select q.riot_id, q.region, q.depth, q.since, q.done_at, q.have, q.need, q.err,
       (select count(*)::int from riot_queue o where o.done_at is null and o.riot_id <> q.riot_id
          and (o.prio > q.prio or (o.prio = q.prio and o.requested_at < q.requested_at))) as ahead
     from riot_queue q where q.region = $1 and q.riot_id = any($2)`,
    [region, ids.map((x) => x.trim().toLowerCase())]);
}

/** Toute la file (page Admin) : en attente d'abord, puis les dernières terminées. */
export async function queueAll(): Promise<QueueRow[]> {
  return (await db()).query<QueueRow>(
    `select riot_id, region, depth, since, done_at, have, need, err, requested_at, started_at, prio from riot_queue
     order by (done_at is null) desc,
       case when done_at is null then prio end desc nulls last,
       case when done_at is null then requested_at end asc,
       done_at desc
     limit 60`);
}

// --- journal du travailleur (page Admin) : gardé dans riot_cache, sous des clés « stat: »
export interface WorkerLog { at: number; ok: boolean; msg: string }
const LOG_TTL = 30 * 86400;
export const logStat = (k: "kick" | "run" | "daily" | "riot", v: WorkerLog) => cachePut(`stat:${k}`, v, LOG_TTL).catch(() => undefined);
export const readStat = (k: "kick" | "run" | "daily" | "riot") => cacheGet<WorkerLog>(`stat:${k}`, undefined, true);
export async function lockState(): Promise<{ held: boolean; until?: string }> {
  const [r] = await (await db()).query<{ until: string }>("select expires_at as until from riot_cache where key = $1 and expires_at > now()", [LOCK]);
  return r ? { held: true, until: r.until } : { held: false };
}

export async function pendingCount(): Promise<number> {
  const [r] = await (await db()).query<{ n: number }>("select count(*)::int as n from riot_queue where done_at is null");
  return r?.n || 0;
}

/** Prend (ou prolonge) le verrou du travailleur ; faux si un autre travailleur l'a. */
async function lock(owner: string): Promise<boolean> {
  const r = await (await db()).query<{ key: string }>(
    `insert into riot_cache (key, data, expires_at) values ($1, $2::jsonb, now() + ($3 || ' seconds')::interval)
     on conflict (key) do update set data = excluded.data, expires_at = excluded.expires_at
       where riot_cache.expires_at < now() or riot_cache.data = excluded.data
     returning key`,
    [LOCK, JSON.stringify(owner), String(LEASE)]);
  return r.length > 0;
}
async function unlock(owner: string) {
  await (await db()).query("delete from riot_cache where key = $1 and data = $2::jsonb", [LOCK, JSON.stringify(owner)]);
}

/**
 * Lit les comptes en attente jusqu'à `deadline` (ms). Renvoie le nombre de comptes encore en attente.
 * Ne fait rien si un autre travailleur tourne déjà.
 */
export async function runWorker(deadline: number): Promise<number> {
  if (!process.env.RIOT_API_KEY) return 0;
  const owner = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (!(await lock(owner))) return pendingCount();
  const d = await db();
  const t0 = Date.now();
  let done = 0, errs = 0;
  try {
    while (Date.now() < deadline - 3000) {
      if (!(await lock(owner))) break;
      const rows = await d.query<QueueRow>(
        `select riot_id, region, depth, since, done_at, have, need, err from riot_queue where done_at is null ${ORDER_BY} limit 10`);
      if (!rows.length) break;
      // Une étape d'au plus 20 s (et jamais au-delà de la fin prévue), puis on reprend la main pour le verrou.
      const b = new Budget(Math.min(Date.now() + 20000, deadline - 3000));
      for (const q of rows) {
        if (!b.ok) break;
        try {
          await d.query("update riot_queue set started_at = coalesce(started_at, now()) where riot_id = $1 and region = $2", [q.riot_id, q.region]);
          const r = await playerStep(q.riot_id, q.region, b, q.depth, q.since ? Number(q.since) : undefined);
          if (r.done) { done++; await d.query("update riot_queue set done_at = now(), have = need, err = null where riot_id = $1 and region = $2", [q.riot_id, q.region]); }
          else await d.query("update riot_queue set have = $3, need = $4 where riot_id = $1 and region = $2", [q.riot_id, q.region, r.have, r.need]);
        } catch (e) {
          // Erreur durable (clé refusée…) : on note et on passe, pour ne pas bloquer les autres comptes.
          const msg = (e as Error).message.slice(0, 200);
          errs++;
          await d.query("update riot_queue set done_at = now(), err = $3 where riot_id = $1 and region = $2", [q.riot_id, q.region, msg]);
          await logStat("riot", { at: Date.now(), ok: false, msg });
        }
      }
      // Quota Riot atteint : on attend ce que Riot demande (sans dépasser la fin prévue).
      if (b.wait) await sleep(Math.min(b.wait * 1000, Math.max(0, deadline - 3000 - Date.now())));
    }
  } finally {
    await unlock(owner);
  }
  const left = await pendingCount();
  if (done || errs) {
    await logStat("run", { at: Date.now(), ok: !errs, msg: `${done} compte${done > 1 ? "s" : ""} lu${done > 1 ? "s" : ""}${errs ? `, ${errs} en erreur` : ""} en ${Math.round((Date.now() - t0) / 1000)} s · ${left} en attente` });
    if (done) await logStat("riot", { at: Date.now(), ok: true, msg: "Riot répond normalement." });
  }
  return left;
}

/**
 * Relance le travail en arrière-plan. En ligne : appelle la fonction Netlify « background »
 * (elle répond tout de suite et continue seule) ; en local : tourne dans ce serveur.
 */
export async function kickWorker(force = false) {
  if (!process.env.RIOT_API_KEY) return;
  // Un travailleur tourne déjà (verrou valide) : rien à faire.
  if (!force && (await lockState()).held) return;
  if (process.env.VITEST) return; // tests : runWorker est appelé directement
  if (onNetlify()) {
    const base = await siteUrl();
    if (!base) { await logStat("kick", { at: Date.now(), ok: false, msg: "Adresse du site inconnue : impossible de lancer le travail en arrière-plan." }); return; }
    try {
      const r = await fetch(`${base}/.netlify/functions/riot-worker-background`, {
        method: "POST", headers: { "x-worker-key": await workerKey() }, signal: AbortSignal.timeout(4000),
      });
      await logStat("kick", { at: Date.now(), ok: r.status === 202, msg: r.status === 202 ? "Travail en arrière-plan lancé." : `La fonction d'arrière-plan a répondu ${r.status}.` });
    } catch (e) {
      // la fonction planifiée prendra le relais
      await logStat("kick", { at: Date.now(), ok: false, msg: "Fonction d'arrière-plan injoignable : " + (e as Error).message });
    }
    return;
  }
  const G = globalThis as unknown as { __ltt_worker?: Promise<unknown> };
  if (G.__ltt_worker) return;
  G.__ltt_worker = (async () => {
    try { while ((await runWorker(Date.now() + 10 * 60e3)) > 0) await sleep(2000); }
    catch (e) { console.error("Lectures Riot en arrière-plan :", e); }
    finally { G.__ltt_worker = undefined; }
  })();
}

/** Tourne sur Netlify (et pas dans le serveur de développement) ? */
const onNetlify = () => !!(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY_FUNCTIONS_TOKEN
  || (globalThis as { Netlify?: unknown }).Netlify);

/** Adresse publique du site : variable de Netlify, sinon la dernière vue par l'API (gardée en base). */
let origin = "";
export function noteOrigin(o: string) {
  if (!o || o === origin || /localhost|127\.0\.0\.1/.test(o)) return;
  origin = o;
  void cachePut("site:origin", o, 365 * 86400).catch(() => undefined);
}
async function siteUrl(): Promise<string> {
  const env = process.env.URL || (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } }).Netlify?.env?.get?.("URL");
  return env || origin || (await cacheGet<string>("site:origin", undefined, true)) || "";
}

/** Clé partagée entre l'API et la fonction « background » (dérivée du secret de session). */
export async function workerKey(): Promise<string> {
  const t = `riot-worker:${process.env.SESSION_SECRET || "local"}`;
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))).toString("hex");
}
