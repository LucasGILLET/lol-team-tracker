/**
 * Profils soloQ (parties classées) chez Riot. Les lectures sont faites par le serveur en arrière-plan :
 * on les demande, puis on suit l'avancement. L'appli peut être fermée entre-temps, le travail continue ;
 * à la réouverture, ce qui est lu est déjà en base. Utilisé par la préparation des scrims et le pool réel.
 */
import { api } from "./api";
import type { Profile } from "./prep";

export type Depth = "fast" | "full";
/**
 * Avancement : `ahead` = comptes d'autres joueurs à lire avant (file d'attente du serveur),
 * `idle` = le serveur n'a pas encore commencé (relancé automatiquement, au pire dans les 10 min).
 */
export interface Progress { done: number; total: number; wait: number; eta: number; ahead?: number; idle?: boolean }

interface QState { id: string; done: boolean; have: number; need: number; err?: string; ahead?: number }
interface QResp { state: QState[]; running?: boolean }

/** Texte d'avancement : file d'attente, démarrage, ou temps restant. */
export function progText(p: Progress): string {
  if (p.idle) return "En attente du serveur, la lecture va démarrer";
  if (p.ahead) return `En file d'attente : ${p.ahead} compte${p.ahead > 1 ? "s" : ""} à lire avant`;
  return `Lecture des parties chez Riot${p.eta >= 60 ? ` · environ ${Math.round(p.eta / 60)} min restantes` : ""}`;
}

/** Message clair pour une erreur de lecture Riot gardée par le serveur. */
export const riotErr = (e: string, inAdmin = false) => (/clé riot|401|403/i.test(e)
  ? `Riot refuse la clé : elle a sans doute expiré. ${inAdmin ? "Remplace RIOT_API_KEY dans Netlify puis redéploie." : "Un admin doit la remplacer (voir Admin › Lectures Riot)."}` : e);
interface Step { profiles: Record<string, Profile>; wait: number; have: number; need: number }

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// Derniers profils reçus, gardés sur l'appareil : la page d'un joueur s'affiche tout de suite, puis se met à jour.
const LS = "soloq-cache";
const LS_MAX = 24;
type Store = Record<string, { t: number; p: Profile }>;
const ckey = (id: string, region: string | undefined, depth: Depth) => `${depth}|${region || ""}|${id.trim().toLowerCase()}`;
const readStore = (): Store => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch { return {}; } };
function remember(profiles: Record<string, Profile>, region: string | undefined, depth: Depth) {
  const st = readStore();
  for (const [id, p] of Object.entries(profiles)) st[ckey(id, region, depth)] = { t: Date.now(), p };
  const keep = Object.entries(st).sort((a, b) => b[1].t - a[1].t).slice(0, LS_MAX);
  try { localStorage.setItem(LS, JSON.stringify(Object.fromEntries(keep))); } catch { /* stockage plein */ }
}
/** Profils gardés sur l'appareil (aucune requête) : tous ou rien. */
export function peekProfiles(ids: string[], region: string | undefined, depth: Depth): Record<string, Profile> | null {
  if (!ids.length) return null;
  const st = readStore(), out: Record<string, Profile> = {};
  for (const id of ids) { const e = st[ckey(id, region, depth)]; if (!e) return null; out[id] = e.p; }
  return out;
}
// Lectures « base seulement » en cours : deux parties de la page qui demandent le même joueur partagent la requête.
const inflight = new Map<string, Promise<{ profiles: Record<string, Profile>; complete: boolean; eta: number; pending?: boolean }>>();

/** Profils déjà en base (aucune lecture chez Riot). */
async function cached(ids: string[], region: string | undefined, depth: Depth): Promise<Record<string, Profile>> {
  const got: Record<string, Profile> = {};
  for (let i = 0; i < ids.length; i += 10) {
    const r = await api<Step>("POST", "/api/prep/step", { players: ids.slice(i, i + 10), region, depth, cached: true });
    Object.assign(got, r.profiles);
  }
  return got;
}

/** Données lues chez Riot depuis moins longtemps que ça : considérées à jour par « Mettre à jour ». */
const FRESH_MS = 2 * 60e3;

/**
 * Charge les profils de `ids`.
 * - `once` : seulement ce qui est déjà en base ; `pending` dit si le serveur est encore en train de lire.
 * - sinon : demande la lecture au serveur (`since` : relire ce qui a été lu avant ce moment), puis suit
 *   l'avancement jusqu'au bout. `stop()` arrête le suivi (pas le travail du serveur, qui continue).
 */
export async function loadProfiles(ids: string[], opts: {
  depth: Depth; region?: string; once?: boolean; stop?: () => boolean; onProgress?: (p: Progress) => void;
  since?: number;
}): Promise<{ profiles: Record<string, Profile>; complete: boolean; eta: number; pending?: boolean; errors?: string[] }> {
  const all = [...new Set(ids)];
  const key = (x: string) => x.trim().toLowerCase();
  const qs = () => `/api/riot/queue?ids=${encodeURIComponent(all.join(","))}${opts.region ? `&region=${opts.region}` : ""}`;

  if (opts.once && !opts.since) {
    const k = `${opts.depth}|${opts.region || ""}|${all.map(key).sort().join(",")}`;
    let pr = inflight.get(k);
    if (!pr) {
      pr = onceRead(all, opts.region, opts.depth, qs).finally(() => setTimeout(() => inflight.delete(k), 2000));
      inflight.set(k, pr);
    }
    return pr;
  }

  // « Mettre à jour » : ce qui a été lu chez Riot il y a moins de 2 minutes compte comme à jour (pas de relecture
  // de tout le compte, ni d'attente dans la file, quand on vient de charger les mêmes données sur une autre page).
  const since = opts.since ? Math.min(opts.since, Date.now() - FRESH_MS) : undefined;
  let r: QResp = await api<QResp>("POST", "/api/riot/queue", { players: all, region: opts.region, depth: opts.depth, since });
  let { state } = r;
  let eta = 0;
  for (let round = 0; round < 2000 && !opts.stop?.(); round++) {
    const by = new Map(state.map((s) => [s.id, s]));
    const rows = all.map((x) => by.get(key(x)));
    const doneN = rows.filter((s) => s?.done).length;
    const part = rows.reduce((t, s) => t + (s && !s.done && s.need ? s.have / s.need : 0), 0);
    // Temps restant : une requête par partie, et la clé Riot en permet 100 toutes les 2 minutes.
    eta = rows.reduce((t, s) => t + (s && !s.done ? Math.max(0, (s.need || 150) - s.have) : 0), 0) * 1.2;
    const waiting = rows.filter((s) => s && !s.done);
    const ahead = waiting.length ? Math.min(...waiting.map((s) => s!.ahead || 0)) : 0;
    const idle = waiting.length > 0 && !r.running && waiting.every((s) => !s!.have);
    opts.onProgress?.({ done: doneN + part, total: all.length, wait: 0, eta, ahead, idle });
    if (rows.every((s) => s?.done)) break;
    await sleep(3000);
    if (opts.stop?.()) break;
    r = await api<QResp>("GET", qs());
    ({ state } = r);
  }
  const got = await cached(all, opts.region, opts.depth);
  remember(got, opts.region, opts.depth);
  const errs = [...new Set(state.filter((s) => s.err).map((s) => riotErr(s.err!)))];
  if (errs.length && !Object.keys(got).length) throw new Error(errs[0]);
  // Des profils (anciens) existent mais la relecture a échoué : on le dit, au lieu de faire comme si c'était à jour.
  return { profiles: got, complete: all.every((x) => got[x]), eta, errors: errs.length ? errs : undefined };
}

/** Lecture « base seulement » ; `pending` dit si le serveur est encore en train de lire chez Riot. */
async function onceRead(all: string[], region: string | undefined, depth: Depth, qs: () => string) {
  const got = await cached(all, region, depth);
  remember(got, region, depth);
  const complete = all.every((x) => got[x]);
  if (complete) return { profiles: got, complete, eta: 0 };
  const { state } = await api<{ state: QState[] }>("GET", qs());
  const pending = state.some((s) => !s.done);
  const need = state.reduce((t, s) => t + Math.max(0, s.need - s.have), 0);
  return { profiles: got, complete, eta: need * 1.2, pending };
}
