/**
 * Chargement des profils soloQ chez Riot (via le serveur), par étapes : le serveur avance tant qu'il a du temps
 * et du quota, puis dit s'il faut attendre. Utilisé par la préparation des scrims et le pool réel.
 */
import { api } from "./api";
import type { Profile } from "./prep";

export type Depth = "fast" | "full";
export interface Progress { done: number; total: number; wait: number; eta: number }

interface Step { profiles: Record<string, Profile>; wait: number; have: number; need: number }

/**
 * Charge les profils de `ids`. `once` : une seule étape (rien ne sera attendu) ; sinon jusqu'au bout,
 * en respectant les attentes demandées par Riot. `stop()` renvoie vrai pour arrêter.
 */
export async function loadProfiles(ids: string[], opts: {
  depth: Depth; region?: string; once?: boolean; stop?: () => boolean; onProgress?: (p: Progress) => void;
  /** Bouton « Mettre à jour » : relire chez Riot ce qui a été lu avant ce moment (ms). */
  since?: number;
}): Promise<{ profiles: Record<string, Profile>; complete: boolean; eta: number }> {
  const all = [...new Set(ids)];
  const got: Record<string, Profile> = {};
  let eta = 0;
  for (let round = 0; round < 500 && !opts.stop?.(); round++) {
    const rest = all.filter((x) => !got[x]);
    if (!rest.length) break;
    const r = await api<Step>("POST", "/api/prep/step", { players: rest.slice(0, 10), region: opts.region, depth: opts.depth, since: opts.since });
    Object.assign(got, r.profiles);
    const done = Math.min(all.length, Object.keys(got).length + (r.need ? r.have / r.need : 0));
    // Temps restant : une requête par partie, et la clé Riot en permet 100 toutes les 2 minutes.
    eta = Math.max(0, r.need - r.have) * 1.2;
    opts.onProgress?.({ done, total: all.length, wait: r.wait, eta });
    if (opts.once) break;
    for (let s = r.wait; s > 0 && !opts.stop?.(); s--) {
      opts.onProgress?.({ done, total: all.length, wait: s, eta: Math.max(eta - (r.wait - s), s) });
      await new Promise((ok) => setTimeout(ok, 1000));
    }
  }
  return { profiles: got, complete: all.every((x) => got[x]), eta };
}
