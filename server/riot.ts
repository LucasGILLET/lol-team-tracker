/**
 * API Riot (préparation des scrims) : profil récent d'un joueur à partir de son Riot ID.
 *
 * Contraintes :
 * - Riot limite le nombre de requêtes (clé personnelle : 20 par seconde, 100 toutes les 2 minutes) ;
 * - une fonction Netlify doit répondre en moins de 10 secondes.
 * Donc le travail se fait par étapes : chaque appel avance tant qu'il a du temps et du quota, garde tout en base
 * (table riot_cache), puis dit à la page s'il faut rappeler tout de suite ou attendre.
 * La clé (RIOT_API_KEY) reste sur le serveur.
 */
import { db } from "./db";

export class RiotError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Serveur de chaque région (classement, maîtrise) et grande région (comptes, parties). */
const PLATFORM: Record<string, string> = {
  euw: "euw1", eune: "eun1", na: "na1", kr: "kr", br: "br1", lan: "la1", las: "la2", oce: "oc1",
  tr: "tr1", ru: "ru", jp: "jp1", me: "me1", sg: "sg2", tw: "tw2", vn: "vn2",
};
const REGIONAL: Record<string, string> = {
  euw: "europe", eune: "europe", tr: "europe", ru: "europe", me: "europe",
  na: "americas", br: "americas", lan: "americas", las: "americas",
  kr: "asia", jp: "asia", oce: "sea", sg: "sea", tw: "sea", vn: "sea",
};
/** Les comptes Riot ne sont servis que par trois grandes régions (n'importe laquelle répond pour tout le monde). */
const ACCOUNT_HOST: Record<string, string> = { europe: "europe", americas: "americas", asia: "asia", sea: "asia" };

/** Période regardée : les parties classées solo/duo des 3 derniers mois. */
export const PERIOD_DAYS = 90;
/**
 * Parties analysées au plus par joueur :
 * - rapide : les 10 plus récentes puis un échantillon réparti sur toute la période ;
 * - complète : toutes les parties de la période (jusqu'à MAX_IDS).
 * L'échantillon rapide est inclus dans l'analyse complète : passer de l'une à l'autre ne relit rien.
 */
export const SAMPLE = 80;
export type Depth = "fast" | "full";
const RECENT = 10;
/** Liste des parties lue au plus (3 pages de 100). */
const MAX_IDS = 300;
const H = 3600;
const TTL = { account: 7 * 24 * H, league: 6 * H, mastery: 24 * H, ids: 3 * H, match: 100 * 24 * H, profile: 30 * 24 * H };

/** Petit hachage stable : l'échantillon reste le même d'une préparation à l'autre (pas de parties à relire). */
function hash(x: string): number {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Parties à analyser : les plus récentes (forme du moment) puis un échantillon stable du reste, dans l'ordre d'origine. */
export function sampleIds(ids: string[], max = SAMPLE): string[] {
  if (ids.length <= max) return ids;
  const keep = new Set(ids.slice(0, RECENT));
  ids.slice(RECENT).sort((a, b) => hash(a) - hash(b)).slice(0, max - RECENT).forEach((x) => keep.add(x));
  return ids.filter((x) => keep.has(x));
}

// ------------------------------------------------------------------ cache en base
/** Entrée gardée et date de sa lecture chez Riot (ms). `since` : ignorée si lue avant (bouton « Mettre à jour »). */
export async function cacheEntry<T>(key: string, since?: number, stale = false): Promise<{ data: T; at: number } | undefined> {
  // `stale` : accepte une entrée expirée (mieux vaut des données d'il y a quelques heures que rien).
  const r = await (await db()).query<{ data: T; at: string | number }>(
    `select data, (extract(epoch from updated_at) * 1000)::bigint as at from riot_cache where key = $1${stale ? "" : " and expires_at > now()"}`, [key]);
  if (!r.length) return undefined;
  const at = Number(r[0].at);
  return since && at < since ? undefined : { data: r[0].data, at };
}
export async function cacheGet<T>(key: string, since?: number, stale = false): Promise<T | undefined> {
  return (await cacheEntry<T>(key, since, stale))?.data;
}
/** Plusieurs clés en une seule requête (la base en ligne répond en dizaines de ms par requête). */
export async function cacheGetMany<T>(keys: string[]): Promise<Map<string, T>> {
  if (!keys.length) return new Map();
  const r = await (await db()).query<{ key: string; data: T }>("select key, data from riot_cache where key = any($1) and expires_at > now()", [keys]);
  return new Map(r.map((x) => [x.key, x.data]));
}
export async function cachePut(key: string, data: unknown, ttl: number) {
  await (await db()).query(
    `insert into riot_cache (key, data, expires_at) values ($1, $2::jsonb, now() + ($3 || ' seconds')::interval)
     on conflict (key) do update set data = excluded.data, expires_at = excluded.expires_at, updated_at = now()`,
    [key, JSON.stringify(data), String(ttl)]);
}
export async function cachePrune() {
  // Les entrées expirées restent un mois : elles servent quand Riot n'est pas relu tout de suite.
  await (await db()).query("delete from riot_cache where expires_at < now() - interval '30 days'");
}

// ------------------------------------------------------------------ requêtes
/** Une étape de travail : s'arrête avant la limite de temps, ou quand le quota Riot est presque épuisé. */
export class Budget {
  wait = 0;
  calls = 0;
  constructor(private deadline: number) {}
  get ok() { return this.wait === 0 && Date.now() < this.deadline; }
}

/** Lit « 20:1,100:120 » et « 3:1,97:120 » : renvoie l'attente (s) si une fenêtre est presque pleine. */
function nearLimit(limit: string | null, count: string | null): number {
  if (!limit || !count) return 0;
  const used = new Map(count.split(",").map((x) => { const [n, w] = x.split(":").map(Number); return [w, n] as [number, number]; }));
  let wait = 0;
  for (const x of limit.split(",")) {
    const [max, win] = x.split(":").map(Number);
    if ((used.get(win) || 0) >= max - 1) wait = Math.max(wait, win);
  }
  return wait;
}

async function riot<T>(host: string, path: string, b: Budget): Promise<T | null> {
  const key = process.env.RIOT_API_KEY;
  if (!key) throw new RiotError(503, "Clé Riot absente : ajoute RIOT_API_KEY dans les réglages du serveur.");
  b.calls++;
  const res = await fetch(`https://${host}.api.riotgames.com${path}`, { headers: { "X-Riot-Token": key }, signal: AbortSignal.timeout(6000) });
  const w = Math.max(
    nearLimit(res.headers.get("x-app-rate-limit"), res.headers.get("x-app-rate-limit-count")),
    nearLimit(res.headers.get("x-method-rate-limit"), res.headers.get("x-method-rate-limit-count")));
  if (w) b.wait = Math.max(b.wait, Math.min(w, 120));
  if (res.status === 429) {
    b.wait = Math.max(b.wait, Math.min(Number(res.headers.get("retry-after")) || 10, 120));
    throw new RetryLater();
  }
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) throw new RiotError(502, "Clé Riot refusée ou expirée : vérifie RIOT_API_KEY.");
  if (!res.ok) throw new RiotError(502, `Riot a répondu ${res.status}.`);
  return (await res.json()) as T;
}
class RetryLater extends Error {}

// ------------------------------------------------------------------ compte et icône
type Acc = { puuid: string; name?: string } | { none: true };
/** Compte Riot d'un Riot ID (gardé 7 jours) : identifiant permanent et Riot ID officiel (majuscules exactes). */
export async function account(riotId: string, region: string, b: Budget): Promise<{ puuid: string; name: string } | null> {
  const id = splitRiotId(riotId);
  if (!id) return null;
  const accHost = ACCOUNT_HOST[REGIONAL[region] || "europe"];
  const aKey = `acc:${accHost}:${riotId.toLowerCase()}`;
  let acc = await cacheGet<Acc>(aKey);
  // Entrée gardée par une ancienne version (sans l'écriture officielle) : relue une fois.
  if (!acc || (!("none" in acc) && !acc.name && b.ok)) {
    const r = await riot<{ puuid: string; gameName?: string; tagLine?: string }>(accHost, `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(id[0])}/${encodeURIComponent(id[1])}`, b);
    acc = r ? { puuid: r.puuid, name: r.gameName && r.tagLine ? `${r.gameName}#${r.tagLine}` : riotId } : { none: true };
    await cachePut(aKey, acc, r ? TTL.account : 6 * H);
  }
  return "none" in acc ? null : { puuid: acc.puuid, name: acc.name || riotId };
}

/** Icône d'invocateur et niveau d'un compte (gardés 24 h). */
export async function summoner(puuid: string, region: string, b: Budget, since?: number): Promise<{ icon: number; level: number } | null> {
  const plat = PLATFORM[region] || "euw1";
  const k = `summ:${plat}:${puuid}`;
  const hit = await cacheGet<{ icon: number; level: number }>(k, since);
  if (hit) return hit;
  const r = await riot<{ profileIconId: number; summonerLevel: number }>(plat, `/lol/summoner/v4/summoners/by-puuid/${puuid}`, b);
  if (!r) return null;
  const v = { icon: r.profileIconId, level: r.summonerLevel };
  await cachePut(k, v, TTL.mastery);
  return v;
}

/** Vérifie un Riot ID : existe-t-il, avec quelle écriture officielle et quelle icône. */
export async function checkRiotId(riotId: string, region: string, b: Budget, since?: number) {
  try {
    const a = await account(riotId, region, b);
    if (!a) return { found: false as const };
    const s = await summoner(a.puuid, region, b, since).catch(() => null);
    return { found: true as const, riotId: a.name, icon: s?.icon ?? null, level: s?.level ?? null };
  } catch (e) {
    if (e instanceof RetryLater) throw new RiotError(429, "Trop de requêtes Riot, réessaie dans une minute.");
    throw e;
  }
}

// ------------------------------------------------------------------ historique des rangs
const Q_OF: Record<string, "solo" | "flex"> = { RANKED_SOLO_5x5: "solo", RANKED_FLEX_SR: "flex" };
/** Note le rang du jour (un par jour et par file), pour suivre les LP gagnés ou perdus sur la semaine. */
async function recordRanks(riotId: string, league: { queueType: string; tier: string; rank: string; leaguePoints: number; wins: number; losses: number }[]) {
  const d = await db();
  for (const l of league) {
    const q = Q_OF[l.queueType];
    if (!q) continue;
    await d.query(
      `insert into rank_history (riot_id, day, queue, tier, rank, lp, wins, losses) values ($1, current_date, $2, $3, $4, $5, $6, $7)
       on conflict (riot_id, day, queue) do update set tier = excluded.tier, rank = excluded.rank, lp = excluded.lp, wins = excluded.wins, losses = excluded.losses`,
      [riotId.toLowerCase(), q, l.tier, l.rank, l.leaguePoints, l.wins, l.losses]);
  }
}
/** Rang le plus ancien noté sur les 7 derniers jours (par file). */
async function ranksBefore(riotId: string): Promise<Rank[]> {
  const r = await (await db()).query<{ queue: "solo" | "flex"; tier: string; rank: string; lp: number; wins: number; losses: number }>(
    `select distinct on (queue) queue, tier, rank, lp, wins, losses from rank_history
     where riot_id = $1 and day >= current_date - 7 order by queue, day asc`, [riotId.toLowerCase()]);
  return r.map((x) => ({ queue: x.queue, tier: x.tier, rank: x.rank, lp: x.lp, w: x.wins, l: x.losses }));
}

// ------------------------------------------------------------------ données d'un joueur
export interface Rank { queue: "solo" | "flex"; tier: string; rank: string; lp: number; w: number; l: number }
export interface ChampStat { c: string; n: number; w: number; k: number; d: number; a: number; /** Dernière partie sur ce champion (ms). */ last?: number }
export interface Profile {
  riotId: string;
  found: boolean;
  ranks: Rank[];
  games: number;
  wins: number;
  roles: Record<string, number>;
  champs: ChampStat[];
  mastery: { id: number; pts: number; lvl: number; last: number }[];
  /** Résultats des dernières parties, de la plus récente à la plus ancienne. */
  form: boolean[];
  /** Date de la dernière partie classée (ms). */
  lastAt: number;
  /** Parties classées solo/duo jouées sur la période (les stats portent sur `games` d'entre elles). */
  total: number;
  /** Champions joués à chaque poste (TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY). */
  roleChamps: Record<string, ChampStat[]>;
  /** Date de lecture de la liste des parties chez Riot (ms). */
  at?: number;
  /** Parties classées des 7 derniers jours, de la plus récente à la plus ancienne. */
  week?: { at: number; q: number; c: string; r: string; w: boolean; k: number; d: number; a: number }[];
  /** Rang noté il y a environ une semaine (le plus ancien des 7 derniers jours), pour l'évolution des LP. */
  rankBefore?: Rank[];
}

interface Part { p: string; c: string; r: string; w: boolean; k: number; d: number; a: number }
interface MatchLite { at: number; q: number; parts: Part[] }

/** Une partie lue chez Riot, réduite à ce qui sert (une requête). */
async function readMatch(reg: string, mid: string, b: Budget): Promise<MatchLite | undefined> {
  const r = await riot<{ info: { gameCreation: number; queueId: number; participants: {
    puuid: string; championName: string; teamPosition: string; win: boolean; kills: number; deaths: number; assists: number }[] } }>(reg, `/lol/match/v5/matches/${mid}`, b);
  if (!r) return undefined;
  return { at: r.info.gameCreation, q: r.info.queueId, parts: r.info.participants.map((x) => ({
    p: x.puuid, c: x.championName, r: x.teamPosition || "", w: x.win, k: x.kills, d: x.deaths, a: x.assists })) };
}

/** « Nom#TAG » → [nom, tag] (le tag est obligatoire). */
export function splitRiotId(id: string): [string, string] | null {
  const i = id.lastIndexOf("#");
  if (i <= 0 || i === id.length - 1) return null;
  return [id.slice(0, i).trim(), id.slice(i + 1).trim()];
}

/**
 * Avance le profil d'un joueur. Renvoie le profil s'il est complet, sinon l'avancement (et l'attente demandée par Riot).
 */
/** `since` (ms) : relit chez Riot le classement, la maîtrise et la liste des parties lus avant cette date. */
interface LeagueEntry { queueType: string; tier: string; rank: string; leaguePoints: number; wins: number; losses: number }
const QUEUE_OF: Record<string, "solo" | "flex"> = { RANKED_SOLO_5x5: "solo", RANKED_FLEX_SR: "flex" };
const ranksOf = (league: LeagueEntry[]) => league.filter((l) => QUEUE_OF[l.queueType])
  .map((l) => ({ queue: QUEUE_OF[l.queueType], tier: l.tier, rank: l.rank, lp: l.leaguePoints, w: l.wins, l: l.losses }));

export async function playerStep(riotId: string, region: string, b: Budget, depth: Depth = "fast", since?: number):
  Promise<{ done: true; profile: Profile } | { done: false; have: number; need: number }> {
  const plat = PLATFORM[region] || "euw1", reg = REGIONAL[region] || "europe", accHost = ACCOUNT_HOST[reg];
  const id = splitRiotId(riotId);
  // Lecture « base seulement » (pas de temps pour Riot) : on se contente de ce qui est déjà lu.
  const offline = !b.ok && !since;
  const empty = (found: boolean): Profile => ({ riotId, found, ranks: [], games: 0, wins: 0, roles: {}, champs: [], mastery: [], form: [], lastAt: 0, total: 0, roleChamps: {} });
  if (!id) return { done: true, profile: empty(false) };
  // Avant de connaître la liste des parties : estimation (une partie = une requête).
  const need = 4 + (depth === "full" ? 150 : SAMPLE);
  // Profil déjà calculé (refait à chaque lecture chez Riot) : une seule lecture en base au lieu de centaines.
  const pKey = `prof:${depth}:${reg}:${riotId.toLowerCase()}`;
  if (offline) {
    const snap = await cacheGet<{ profile?: Profile; puuid?: string }>(pKey, undefined, true);
    if (snap?.profile && snap.puuid) {
      // Le rang vient toujours du dernier classement lu (il peut être plus récent que le profil, ex. analyse rapide
      // gardée d'avant une mise à jour faite depuis la page Stats) : même rang partout dans l'appli.
      const lg = await cacheGet<LeagueEntry[]>(`league:${plat}:${snap.puuid}`, undefined, true);
      return { done: true, profile: {
        ...snap.profile,
        ...(lg ? { ranks: ranksOf(lg) } : {}),
        rankBefore: await ranksBefore(riotId),
        week: (snap.profile.week || []).filter((g) => g.at > Date.now() - 7 * 864e5),
      } };
    }
  }
  try {
    // 1. Compte (Riot ID → identifiant permanent)
    const aKey = `acc:${accHost}:${riotId.toLowerCase()}`;
    if (!(await cacheGet(aKey)) && !b.ok) return { done: false, have: 0, need };
    const acc = await account(riotId, region, b);
    if (!acc) return { done: true, profile: empty(false) };
    const puuid = acc.puuid;

    // 2. Classement, maîtrise, liste des parties classées
    const lKey = `league:${plat}:${puuid}`, mKey = `mast:${plat}:${puuid}`, iKey = `rk90:${reg}:${puuid}`;
    let league = await cacheGet<LeagueEntry[]>(lKey, since);
    if (!league && b.ok) {
      league = (await riot<typeof league>(plat, `/lol/league/v4/entries/by-puuid/${puuid}`, b)) || [];
      await cachePut(lKey, league, TTL.league);
      await recordRanks(riotId, league);
    }
    let mast = await cacheGet<{ championId: number; championPoints: number; championLevel: number; lastPlayTime: number }[]>(mKey, since);
    if (!mast && b.ok) { mast = (await riot<typeof mast>(plat, `/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuid}/top?count=10`, b)) || []; await cachePut(mKey, mast, TTL.mastery); }
    const idsHit = await cacheEntry<string[]>(iKey, since);
    let ids = idsHit?.data, idsAt = idsHit?.at;
    if (!ids && b.ok) {
      // Liste des parties solo/duo des 3 derniers mois, par pages de 100.
      const since = Math.floor(Date.now() / 1000) - PERIOD_DAYS * 86400;
      const all: string[] = [];
      for (let start = 0; start < MAX_IDS; start += 100) {
        if (!b.ok) break;
        const page = (await riot<string[]>(reg, `/lol/match/v5/matches/by-puuid/${puuid}/ids?type=ranked&startTime=${since}&start=${start}&count=100`, b)) || [];
        all.push(...page);
        if (page.length < 100) { ids = all; break; }
      }
      if (!ids && all.length >= MAX_IDS) ids = all;
      if (ids) { await cachePut(iKey, ids, TTL.ids); idsAt = Date.now(); }
    }
    // Lecture sans Riot (données en base seulement) : on se contente des dernières lues, même anciennes.
    if (offline) {
      league ||= await cacheGet<NonNullable<typeof league>>(lKey, undefined, true);
      mast ||= await cacheGet<NonNullable<typeof mast>>(mKey, undefined, true);
      if (!ids) { const old = await cacheEntry<string[]>(iKey, undefined, true); if (old) { ids = old.data; idsAt = old.at; } }
    }
    if (!league || !mast || !ids) return { done: false, have: [acc, league, mast, ids].filter(Boolean).length, need };

    // 3. Parties (gardées pour les 10 joueurs : un coéquipier les réutilise)
    const pick = depth === "full" ? ids : sampleIds(ids);
    const matches: MatchLite[] = [];
    let missing = 0;
    const known = await cacheGetMany<MatchLite>(pick.map((mid) => `m:${mid}`));
    for (const mid of pick) {
      let m = known.get(`m:${mid}`);
      if (!m && b.ok) {
        m = await readMatch(reg, mid, b);
        if (m) await cachePut(`m:${mid}`, m, TTL.match);
      }
      if (m) matches.push(m); else missing++;
    }
    // Quelques parties pas encore lues (le serveur est en train de les lire) : en lecture « base seulement »,
    // le profil est fait avec les autres, sauf s'il en manque trop.
    if (missing && !b.ok && !(offline && missing * 2 < pick.length)) return { done: false, have: 4 + pick.length - missing, need: 4 + pick.length };

    // 4. Profil
    const mine = matches.map((m) => ({ at: m.at, q: m.q, x: m.parts.find((p) => p.p === puuid) })).filter((m) => m.x).sort((a, c) => c.at - a.at) as { at: number; q: number; x: Part }[];
    const roles: Record<string, number> = {};
    const champs = new Map<string, ChampStat>();
    const byRole = new Map<string, Map<string, ChampStat>>();
    const add = (m: Map<string, ChampStat>, x: Part, at: number) => {
      const c = m.get(x.c) || { c: x.c, n: 0, w: 0, k: 0, d: 0, a: 0, last: 0 };
      c.n++; if (x.w) c.w++; c.k += x.k; c.d += x.d; c.a += x.a;
      c.last = Math.max(c.last || 0, at);
      m.set(x.c, c);
    };
    for (const { x, at } of mine) {
      add(champs, x, at);
      if (!x.r) continue;
      roles[x.r] = (roles[x.r] || 0) + 1;
      if (!byRole.has(x.r)) byRole.set(x.r, new Map());
      add(byRole.get(x.r)!, x, at);
    }
    const sorted = (m: Map<string, ChampStat>) => [...m.values()].sort((a, c) => c.n - a.n || c.w - a.w);
    const profile: Profile = {
      riotId, found: true,
      ranks: ranksOf(league),
      games: mine.length, wins: mine.filter((m) => m.x.w).length, roles,
      champs: sorted(champs),
      roleChamps: Object.fromEntries([...byRole].map(([r, m]) => [r, sorted(m)])),
      mastery: mast.map((m) => ({ id: m.championId, pts: m.championPoints, lvl: m.championLevel, last: m.lastPlayTime })),
      form: mine.map((m) => m.x.w),
      lastAt: mine[0]?.at || 0,
      total: ids.length, at: idsAt,
      week: mine.filter((m) => m.at > Date.now() - 7 * 864e5).map((m) => ({ at: m.at, q: m.q, c: m.x.c, r: m.x.r, w: m.x.w, k: m.x.k, d: m.x.d, a: m.x.a })),
      rankBefore: await ranksBefore(riotId),
    };
    await cachePut(pKey, { profile, puuid }, TTL.profile);
    return { done: true, profile };
  } catch (e) {
    if (e instanceof RetryLater) return { done: false, have: 0, need };
    throw e;
  }
}

// ------------------------------------------------------------------ parties de la semaine (objectif « champions à jouer »)
/**
 * Partie de la semaine réduite à ce qu'il faut pour compter : identifiant, date (ms), file, champion (nom Riot).
 * Lecture À PART de playerStep : la liste lue ici n'a pas de filtre « classée » (parties normales comprises),
 * elle n'est jamais mêlée aux profils (stats, historique, forme, tendances), qui ne lisent que la liste `type=ranked`.
 */
export interface WeekLite { id: string; at: number; q: number; c: string }
interface WeekList { at: number; games: WeekLite[] }
/** Liste de la semaine relue chez Riot au plus toutes les 30 min (1 min avec « Mettre à jour »). */
const WEEK_FRESH = 30 * 60e3, WEEK_FORCED = 60e3;
/** Files classées : leurs parties sont aussi gardées en m:<id>, réutilisables par les profils (et inversement). */
const RANKED_Q = new Set([420, 440]);

/**
 * Parties d'un compte depuis `start` (ms, lundi 0 h de la semaine de l'objectif), toutes files confondues.
 * Gardées en base sous wk:<région>:<riot id>:<début> ; à chaque relecture, une requête pour la liste puis une par
 * partie nouvelle, sauf celles déjà gardées en m:<id> (parties classées lues pour les profils).
 * `fresh` : faux si la liste n'a pas pu être relue (budget ou quota Riot épuisé) ; elle reste utilisable.
 */
export async function weekGames(riotId: string, region: string, b: Budget, start: number, force = false):
  Promise<{ games: WeekLite[]; at: number; fresh: boolean }> {
  const reg = REGIONAL[region] || "europe";
  const startSec = Math.floor(start / 1000);
  const key = `wk:${reg}:${riotId.toLowerCase()}:${startSec}`;
  const hit = await cacheGet<WeekList>(key, undefined, true);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age < (force ? WEEK_FORCED : WEEK_FRESH)) return { ...hit, fresh: true };
  const old = { games: hit?.games || [], at: hit?.at || 0, fresh: false };
  if (!b.ok || !splitRiotId(riotId)) return splitRiotId(riotId) ? old : { games: [], at: Date.now(), fresh: true };
  // Gardée jusqu'à la fin de la semaine, et un peu après.
  const ttl = Math.max(H, Math.ceil((start + 9 * 864e5 - Date.now()) / 1000));
  const games = new Map(old.games.map((g) => [g.id, g]));
  try {
    const acc = await account(riotId, region, b);
    if (!acc) { await cachePut(key, { at: Date.now(), games: [] }, ttl); return { games: [], at: Date.now(), fresh: true }; }
    const ids = await riot<string[]>(reg, `/lol/match/v5/matches/by-puuid/${acc.puuid}/ids?startTime=${startSec}&start=0&count=100`, b);
    if (!ids) return old;
    const todo = ids.filter((id) => !games.has(id));
    const known = await cacheGetMany<MatchLite>(todo.map((mid) => `m:${mid}`));
    let complete = true;
    for (const mid of todo) {
      let m = known.get(`m:${mid}`);
      if (!m) {
        if (!b.ok) { complete = false; break; }
        m = await readMatch(reg, mid, b);
        if (!m) continue;
        if (RANKED_Q.has(m.q)) await cachePut(`m:${mid}`, m, TTL.match);
      }
      games.set(mid, { id: mid, at: m.at, q: m.q, c: m.parts.find((x) => x.p === acc.puuid)?.c || "" });
    }
    const list = [...games.values()].sort((x, y) => y.at - x.at);
    // Pas tout lu : la liste est gardée (rien à relire), mais redemandée au prochain appel.
    const at = complete ? Date.now() : old.at;
    await cachePut(key, { at, games: list }, ttl);
    return { games: list, at, fresh: complete };
  } catch (e) {
    if (!(e instanceof RetryLater)) throw e;
    // Quota Riot atteint : ce qui a été lu est gardé, le reste sera lu au prochain appel.
    const list = [...games.values()].sort((x, y) => y.at - x.at);
    if (list.length > old.games.length) await cachePut(key, { at: old.at, games: list }, ttl);
    return { ...old, games: list };
  }
}
