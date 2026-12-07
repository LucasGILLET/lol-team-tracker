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
import { Budget, playerStep, type Depth } from "./riot";

const LOCK = "lock:riot-worker";
const LEASE = 90; // s : un travailleur arrêté net libère le verrou après ce délai
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export interface QueueRow { riot_id: string; region: string; depth: Depth; since: string | null; done_at: string | null; have: number; need: number; err: string | null }

/** Ajoute des comptes à lire (ou relire, avec `since`). Une demande « complète » l'emporte sur une « rapide ». */
export async function enqueue(ids: string[], region: string, depth: Depth, since?: number) {
  const d = await db();
  for (const id of [...new Set(ids.map((x) => x.trim().toLowerCase()))]) {
    await d.query(
      `insert into riot_queue (riot_id, region, depth, since, requested_at, done_at, have, need, err)
       values ($1, $2, $3, $4, now(), null, 0, 0, null)
       on conflict (riot_id, region) do update set
         depth = case when riot_queue.done_at is null and riot_queue.depth = 'full' then 'full' else excluded.depth end,
         since = greatest(coalesce(riot_queue.since, 0), coalesce(excluded.since, 0)),
         requested_at = now(), done_at = null, err = null`,
      [id, region, depth, since ?? null]);
  }
}

/** État des comptes demandés (absents : jamais demandés). */
export async function queueState(ids: string[], region: string): Promise<QueueRow[]> {
  if (!ids.length) return [];
  return (await db()).query<QueueRow>(
    "select riot_id, region, depth, since, done_at, have, need, err from riot_queue where region = $1 and riot_id = any($2)",
    [region, ids.map((x) => x.trim().toLowerCase())]);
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
  try {
    while (Date.now() < deadline - 3000) {
      if (!(await lock(owner))) break;
      const rows = await d.query<QueueRow>(
        "select riot_id, region, depth, since, done_at, have, need, err from riot_queue where done_at is null order by requested_at limit 10");
      if (!rows.length) break;
      // Une étape d'au plus 20 s (et jamais au-delà de la fin prévue), puis on reprend la main pour le verrou.
      const b = new Budget(Math.min(Date.now() + 20000, deadline - 3000));
      for (const q of rows) {
        if (!b.ok) break;
        try {
          const r = await playerStep(q.riot_id, q.region, b, q.depth, q.since ? Number(q.since) : undefined);
          if (r.done) await d.query("update riot_queue set done_at = now(), have = need, err = null where riot_id = $1 and region = $2", [q.riot_id, q.region]);
          else await d.query("update riot_queue set have = $3, need = $4 where riot_id = $1 and region = $2", [q.riot_id, q.region, r.have, r.need]);
        } catch (e) {
          // Erreur durable (clé refusée…) : on note et on passe, pour ne pas bloquer les autres comptes.
          await d.query("update riot_queue set done_at = now(), err = $3 where riot_id = $1 and region = $2", [q.riot_id, q.region, (e as Error).message.slice(0, 200)]);
        }
      }
      // Quota Riot atteint : on attend ce que Riot demande (sans dépasser la fin prévue).
      if (b.wait) await sleep(Math.min(b.wait * 1000, Math.max(0, deadline - 3000 - Date.now())));
    }
  } finally {
    await unlock(owner);
  }
  return pendingCount();
}

/**
 * Relance le travail en arrière-plan. En ligne : appelle la fonction Netlify « background »
 * (elle répond tout de suite et continue seule) ; en local : tourne dans ce serveur.
 */
export async function kickWorker() {
  if (!process.env.RIOT_API_KEY) return;
  // Un travailleur tourne déjà (verrou valide) : rien à faire.
  const held = await (await db()).query("select 1 from riot_cache where key = $1 and expires_at > now()", [LOCK]);
  if (held.length) return;
  if (process.env.NETLIFY && process.env.URL) {
    try {
      await fetch(`${process.env.URL}/.netlify/functions/riot-worker-background`, {
        method: "POST", headers: { "x-worker-key": await workerKey() }, signal: AbortSignal.timeout(4000),
      });
    } catch { /* la fonction planifiée prendra le relais */ }
    return;
  }
  if (process.env.VITEST) return; // tests : runWorker est appelé directement
  const G = globalThis as unknown as { __ltt_worker?: Promise<unknown> };
  if (G.__ltt_worker) return;
  G.__ltt_worker = (async () => {
    try { while ((await runWorker(Date.now() + 10 * 60e3)) > 0) await sleep(2000); }
    catch (e) { console.error("Lectures Riot en arrière-plan :", e); }
    finally { G.__ltt_worker = undefined; }
  })();
}

/** Clé partagée entre l'API et la fonction « background » (dérivée du secret de session). */
export async function workerKey(): Promise<string> {
  const t = `riot-worker:${process.env.SESSION_SECRET || "local"}`;
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))).toString("hex");
}
