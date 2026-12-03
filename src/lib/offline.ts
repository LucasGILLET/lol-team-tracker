/**
 * Lecture hors ligne : la dernière version des données est gardée sur l'appareil (Cache Storage du navigateur),
 * pour ouvrir l'app sans connexion (en lecture seule). Effacée à la déconnexion.
 */
import type { Me, TeamState } from "./types";

const CACHE = "offline-v1";
const KEY = "/__offline/state";

export interface Snapshot { me: Me; S: TeamState; at: number }

export async function saveSnapshot(me: Me, S: TeamState): Promise<void> {
  if (!("caches" in window)) return;
  try {
    const c = await caches.open(CACHE);
    await c.put(KEY, new Response(JSON.stringify({ me, S, at: Date.now() } satisfies Snapshot), { headers: { "content-type": "application/json" } }));
  } catch { /* stockage plein ou refusé : tant pis pour le hors-ligne */ }
}

export async function loadSnapshot(): Promise<Snapshot | null> {
  if (!("caches" in window)) return null;
  try {
    const r = await (await caches.open(CACHE)).match(KEY);
    return r ? ((await r.json()) as Snapshot) : null;
  } catch { return null; }
}

export async function clearSnapshot(): Promise<void> {
  if ("caches" in window) { try { await caches.delete(CACHE); } catch { /* rien à effacer */ } }
}

/** Erreur réseau (pas de connexion), par opposition à une réponse d'erreur du serveur. */
export const isNetworkError = (e: unknown) => e instanceof TypeError;
