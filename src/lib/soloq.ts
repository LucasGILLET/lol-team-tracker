/**
 * Profils soloQ (parties classées) chez Riot. Les lectures sont faites par le serveur en arrière-plan :
 * on les demande, puis on suit l'avancement. L'appli peut être fermée entre-temps, le travail continue ;
 * à la réouverture, ce qui est lu est déjà en base. Utilisé par la préparation des scrims et le pool réel.
 */
import { api } from "./api";
import type { Profile } from "./prep";

export type Depth = "fast" | "full";
export interface Progress { done: number; total: number; wait: number; eta: number }

interface QState { id: string; done: boolean; have: number; need: number; err?: string }
interface Step { profiles: Record<string, Profile>; wait: number; have: number; need: number }

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Profils déjà en base (aucune lecture chez Riot). */
async function cached(ids: string[], region: string | undefined, depth: Depth): Promise<Record<string, Profile>> {
  const got: Record<string, Profile> = {};
  for (let i = 0; i < ids.length; i += 10) {
    const r = await api<Step>("POST", "/api/prep/step", { players: ids.slice(i, i + 10), region, depth, cached: true });
    Object.assign(got, r.profiles);
  }
  return got;
}

/**
 * Charge les profils de `ids`.
 * - `once` : seulement ce qui est déjà en base ; `pending` dit si le serveur est encore en train de lire.
 * - sinon : demande la lecture au serveur (`since` : relire ce qui a été lu avant ce moment), puis suit
 *   l'avancement jusqu'au bout. `stop()` arrête le suivi (pas le travail du serveur, qui continue).
 */
export async function loadProfiles(ids: string[], opts: {
  depth: Depth; region?: string; once?: boolean; stop?: () => boolean; onProgress?: (p: Progress) => void;
  since?: number;
}): Promise<{ profiles: Record<string, Profile>; complete: boolean; eta: number; pending?: boolean }> {
  const all = [...new Set(ids)];
  const key = (x: string) => x.trim().toLowerCase();
  const qs = () => `/api/riot/queue?ids=${encodeURIComponent(all.join(","))}${opts.region ? `&region=${opts.region}` : ""}`;

  if (opts.once && !opts.since) {
    const got = await cached(all, opts.region, opts.depth);
    const complete = all.every((x) => got[x]);
    if (complete) return { profiles: got, complete, eta: 0 };
    const { state } = await api<{ state: QState[] }>("GET", qs());
    const pending = state.some((s) => !s.done);
    const need = state.reduce((t, s) => t + Math.max(0, s.need - s.have), 0);
    return { profiles: got, complete, eta: need * 1.2, pending };
  }

  let { state } = await api<{ state: QState[] }>("POST", "/api/riot/queue", { players: all, region: opts.region, depth: opts.depth, since: opts.since });
  let eta = 0;
  for (let round = 0; round < 2000 && !opts.stop?.(); round++) {
    const by = new Map(state.map((s) => [s.id, s]));
    const rows = all.map((x) => by.get(key(x)));
    const doneN = rows.filter((s) => s?.done).length;
    const part = rows.reduce((t, s) => t + (s && !s.done && s.need ? s.have / s.need : 0), 0);
    // Temps restant : une requête par partie, et la clé Riot en permet 100 toutes les 2 minutes.
    eta = rows.reduce((t, s) => t + (s && !s.done ? Math.max(0, (s.need || 150) - s.have) : 0), 0) * 1.2;
    opts.onProgress?.({ done: doneN + part, total: all.length, wait: 0, eta });
    if (rows.every((s) => s?.done)) break;
    await sleep(3000);
    if (opts.stop?.()) break;
    ({ state } = await api<{ state: QState[] }>("GET", qs()));
  }
  const got = await cached(all, opts.region, opts.depth);
  const errs = state.filter((s) => s.err).map((s) => s.err!);
  if (errs.length && !Object.keys(got).length) throw new Error(errs[0]);
  return { profiles: got, complete: all.every((x) => got[x]), eta };
}
