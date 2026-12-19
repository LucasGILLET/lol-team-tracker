/**
 * Pools de champions : niveaux de la tier list (S, A, B, C, à éviter), conversion des anciens niveaux,
 * repères « à revoir » et simulateur de bans de l'Espace coach (ce qui reste à chaque poste après des bans).
 * Fonctions pures, testées dans tests/pool.test.ts.
 */
import { bansOf } from "./draft";
import { metaKey } from "./prep";
import type { PoolEntry, PoolTier, Series, TeamState } from "./types";

/** Niveaux de la tier list, dans l'ordre (touches 1 à 5). */
export const TIERS: { k: PoolTier; mark: string; l: string; d: string }[] = [
  { k: "S", mark: "S", l: "Signature", d: "Pris en match officiel, même en blind" },
  { k: "A", mark: "A", l: "Confort", d: "Prêt en match" },
  { k: "B", mark: "B", l: "Jouable", d: "OK en scrim, à confirmer" },
  { k: "C", mark: "C", l: "Apprentissage", d: "À travailler en soloQ" },
  { k: "eviter", mark: "✕", l: "À éviter", d: "Pas en ce moment" },
];
export const TIER_KEYS = TIERS.map((t) => t.k);
export const tierInfo = (t: PoolTier) => TIERS.find((x) => x.k === t)!;

/** Anciens niveaux (avant la tier list) : confort devient A, en apprentissage devient C. */
const OLD: Record<string, PoolTier> = { confort: "A", apprentissage: "C", eviter: "eviter" };

/** Niveau lisible quelle que soit sa version (nouveau ou ancien), sinon null. */
export function normTier(t: unknown): PoolTier | null {
  if (typeof t !== "string") return null;
  if ((TIER_KEYS as string[]).includes(t)) return t as PoolTier;
  return OLD[t] || null;
}

/** Pool d'un joueur avec les niveaux à jour (les entrées illisibles sont ignorées). */
export function normPool(pool: unknown): PoolEntry[] {
  if (!Array.isArray(pool)) return [];
  const out: PoolEntry[] = [];
  for (const x of pool) {
    if (!x || typeof x !== "object") continue;
    const e = x as { champ?: unknown; tier?: unknown; note?: unknown };
    const tier = normTier(e.tier);
    if (typeof e.champ !== "string" || !e.champ || !tier) continue;
    out.push({ champ: e.champ, tier, ...(typeof e.note === "string" && e.note ? { note: e.note } : {}) });
  }
  return out;
}
export const poolOf = (p?: { pool?: unknown }) => normPool(p?.pool);

/** Champion « sûr » : S ou A (ce qui était « confort »), à prendre en match et en blind. */
export const isSafe = (t: PoolTier) => t === "S" || t === "A";
/** Champions sûrs d'un pool (S puis A, dans l'ordre de la tier list). */
export const safeChamps = (pool: PoolEntry[]) => [...pool.filter((e) => e.tier === "S"), ...pool.filter((e) => e.tier === "A")].map((e) => e.champ);

// ------------------------------------------------------------------ repères « à revoir »
export interface ChampFacts {
  /** Scrims et matchs : games, victoires. */
  sc?: { n: number; w: number };
  /** SoloQ au poste (3 mois) : games, victoires. */
  sq?: { n: number; w: number };
  /** Jours depuis la dernière game (scrim ou soloQ), si on le sait. */
  last?: number;
}
export interface PoolAlert { text: string; act: string; to: PoolTier }

/** Ce qui mérite d'être revu sur un champion du pool, avec le changement de niveau proposé. */
export function poolAlerts(tier: PoolTier, f: ChampFacts): PoolAlert[] {
  const out: PoolAlert[] = [];
  const pct = (x: { n: number; w: number }) => Math.round((100 * x.w) / x.n);
  if (isSafe(tier) && f.last != null && f.last > 21)
    out.push({ text: `En ${tier === "S" ? "signature" : "confort"}, mais pas joué depuis ${f.last} jours.`, act: "Passer en B", to: "B" });
  if (isSafe(tier) && f.sc && f.sc.n >= 3 && f.sc.w / f.sc.n < 0.4)
    out.push({ text: `${pct(f.sc)} % sur ${f.sc.n} games de scrim.`, act: "Passer en B", to: "B" });
  if ((tier === "B" || tier === "C") && f.sq && f.sq.n >= 10 && f.sq.w / f.sq.n >= 0.55)
    out.push({ text: `${f.sq.n} games à ${pct(f.sq)} % en soloQ : prêt à monter ?`, act: "Passer en A", to: "A" });
  if (tier === "eviter" && f.sq && f.sq.n >= 8 && f.sq.w / f.sq.n >= 0.55)
    out.push({ text: `À éviter, mais ${f.sq.n} games à ${pct(f.sq)} % en soloQ.`, act: "Passer en C", to: "C" });
  return out;
}

/** Déplace un champion dans un niveau, avant `before` (sinon à la fin de la rangée), en gardant sa note. */
export function placeIn(pool: PoolEntry[], champ: string, tier: PoolTier, before?: string): PoolEntry[] {
  const k = metaKey(champ);
  const cur = pool.find((y) => metaKey(y.champ) === k);
  const rest = pool.filter((y) => metaKey(y.champ) !== k);
  const item: PoolEntry = { ...(cur || {}), champ: cur?.champ || champ, tier };
  const at = before ? rest.findIndex((y) => metaKey(y.champ) === metaKey(before) && y.tier === tier) : -1;
  if (at >= 0) return [...rest.slice(0, at), item, ...rest.slice(at)];
  // Fin de la rangée : juste après le dernier champion du même niveau (l'ordre des autres rangées ne bouge pas).
  let last = -1;
  rest.forEach((y, i) => { if (y.tier === tier) last = i; });
  return last < 0 ? [...rest, item] : [...rest.slice(0, last + 1), item, ...rest.slice(last + 1)];
}

/** Décale un champion d'un cran dans sa rangée (d = -1 vers la gauche, +1 vers la droite). */
export function shiftIn(pool: PoolEntry[], champ: string, d: -1 | 1): PoolEntry[] {
  const i = pool.findIndex((y) => y.champ === champ);
  if (i < 0) return pool;
  const row = pool.map((y, j) => ({ y, j })).filter((x) => x.y.tier === pool[i].tier);
  const at = row.findIndex((x) => x.j === i), to = row[at + d];
  if (!to) return pool;
  const next = [...pool];
  [next[i], next[to.j]] = [next[to.j], next[i]];
  return next;
}

// ------------------------------------------------------------------ simulateur de bans
export interface PoolPlayer { id: string; name: string; role: string; pool?: unknown }
export interface RoleLeft {
  pid: string; name: string; role: string;
  /** Champions sûrs (S puis A), jouables (B) et en apprentissage (C), bannis ou non. */
  safe: PoolEntry[]; b: PoolEntry[]; c: PoolEntry[];
  /** Ce qui reste une fois les bans posés. */
  safeLeft: PoolEntry[]; bLeft: PoolEntry[];
  /** ok : au moins 3 sûrs restants ; warn : 2 ; danger : 1 ou aucun. */
  status: "ok" | "warn" | "danger";
}

/** Pour chaque joueur : ce qui reste en S/A (blind sûr) et en B après les bans. */
export function afterBans(players: PoolPlayer[], bans: string[]): RoleLeft[] {
  const out = new Set(bans.map(metaKey));
  const free = (e: PoolEntry) => !out.has(metaKey(e.champ));
  return players.map((p) => {
    const pool = poolOf(p);
    const safe = [...pool.filter((e) => e.tier === "S"), ...pool.filter((e) => e.tier === "A")];
    const b = pool.filter((e) => e.tier === "B");
    const c = pool.filter((e) => e.tier === "C");
    const safeLeft = safe.filter(free), bLeft = b.filter(free);
    const status = safeLeft.length <= 1 ? "danger" : safeLeft.length === 2 ? "warn" : "ok";
    return { pid: p.id, name: p.name, role: p.role, safe, b, c, safeLeft, bLeft, status };
  });
}

export interface BanTarget {
  pid: string; name: string; role: string;
  /** Nombre de bans qui suffisent à lui retirer tout champion sûr (S/A). */
  n: number;
  safe: string[];
  /** Champions en S (signature) : ceux qui attirent les bans. */
  sig: string[];
}

/** Cibles de ban probables : les joueurs dont le pool sûr est le plus court d'abord (puis ceux qui ont le plus de S). */
export function banTargets(players: PoolPlayer[]): BanTarget[] {
  return players.map((p) => {
    const pool = poolOf(p);
    const safe = safeChamps(pool);
    return { pid: p.id, name: p.name, role: p.role, n: safe.length, safe, sig: pool.filter((e) => e.tier === "S").map((e) => e.champ) };
  }).sort((a, b) => a.n - b.n || b.sig.length - a.sig.length); // à égalité, les signatures attirent les bans
}

/** Ce que les bans laissent à faire en draft (phrases courtes, du plus grave au plus léger). */
export function banPlan(left: RoleLeft[]): { level: "ko" | "may" | "ok"; text: string }[] {
  const out: { level: "ko" | "may" | "ok"; text: string }[] = [];
  for (const r of left) {
    if (!r.safe.length) continue;
    if (!r.safeLeft.length) out.push({ level: "ko", text: `${r.role} (${r.name}) : plus aucun champion sûr. À garder pour la fin de draft${r.bLeft.length ? ` (en B : ${r.bLeft.map((e) => e.champ).join(", ")})` : ", et rien en B"}.` });
    else if (r.status !== "ok") out.push({ level: "may", text: `${r.role} (${r.name}) : ${r.safeLeft.length} sûr${r.safeLeft.length > 1 ? "s" : ""} restant${r.safeLeft.length > 1 ? "s" : ""} (${r.safeLeft.map((e) => e.champ).join(", ")}).` });
  }
  // Champions jouables par deux joueurs à deux postes différents : de quoi cacher un poste.
  const by = new Map<string, { c: string; roles: Set<string> }>();
  for (const r of left) for (const e of [...r.safeLeft, ...r.bLeft]) {
    const k = metaKey(e.champ), x = by.get(k) || { c: e.champ, roles: new Set<string>() };
    x.roles.add(r.role); by.set(k, x);
  }
  const flex = [...by.values()].filter((x) => x.roles.size > 1);
  if (flex.length) out.push({ level: "ok", text: `Flex pour cacher un poste : ${flex.map((x) => `${x.c} (${[...x.roles].join(" / ")})`).join(", ")}.` });
  if (!out.some((x) => x.level !== "ok") && left.some((r) => r.safe.length))
    out.unshift({ level: "ok", text: "Chaque poste garde au moins 3 champions sûrs : draft confortable." });
  return out;
}

// ------------------------------------------------------------------ bans types
export interface BanCount { c: string; n: number }
const games = (S: Pick<TeamState, "scrims" | "tournois">, keep: (s: Series) => boolean) =>
  [...S.scrims, ...S.tournois].filter(keep).flatMap((s) => s.games.map((g) => ({ g, s })));

/** Bans posés contre nous (par l'adversaire), les plus fréquents d'abord. */
export function bansAgainst(S: Pick<TeamState, "scrims" | "tournois">, keep: (s: Series) => boolean = () => true): { games: number; list: BanCount[] } {
  const m = new Map<string, BanCount>();
  let n = 0;
  for (const { g, s } of games(S, keep)) {
    const t = bansOf(g, s).theirs;
    if (!t.length) continue;
    n++;
    new Set(t).forEach((c) => { const k = metaKey(c), x = m.get(k) || { c, n: 0 }; x.n++; m.set(k, x); });
  }
  return { games: n, list: [...m.values()].sort((a, b) => b.n - a.n || a.c.localeCompare(b.c)) };
}

/** Bans habituels contre nous sur les `days` derniers jours (tous si rien sur la période). */
export function habitualBans(S: Pick<TeamState, "scrims" | "tournois">, days = 90, today = new Date()) {
  const since = new Date(today.getTime() - days * 864e5).toISOString().slice(0, 10);
  const recent = bansAgainst(S, (s) => s.date >= since);
  return recent.games ? recent : bansAgainst(S);
}

/** Bans d'un adversaire contre nous (nos séries contre lui). */
export const oppBans = (S: Pick<TeamState, "scrims" | "tournois">, opp: string) =>
  bansAgainst(S, (s) => s.opp.trim().toLowerCase() === opp.trim().toLowerCase());

/** Les champions les plus bannis en pro (méta lue sur Leaguepedia). */
export function metaBans(pro: { games: number; champs: Record<string, { b: number }> } | null | undefined, k = 5): BanCount[] {
  if (!pro?.games) return [];
  return Object.entries(pro.champs).map(([c, m]) => ({ c, n: m.b })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, k);
}

/** Le champion sûr de l'équipe le plus banni contre nous, et à qui il appartient (pour la phrase des cibles). */
export function mostBannedSafe(players: PoolPlayer[], hab: { games: number; list: BanCount[] }) {
  for (const x of hab.list) {
    const p = players.find((pl) => poolOf(pl).some((e) => isSafe(e.tier) && metaKey(e.champ) === metaKey(x.c)));
    if (p) return { c: x.c, n: x.n, games: hab.games, player: p };
  }
  return null;
}

// ------------------------------------------------------------------ tier list voulue par le coach
const RANK: Record<PoolTier, number> = { S: 0, A: 1, B: 2, C: 3, eviter: 4 };

export interface CmpRow { champ: string; me?: PoolTier; want?: PoolTier; note?: string }

/** Tier list du joueur face à celle du coach. */
export function comparePools(mine: PoolEntry[], want: PoolEntry[]): { work: CmpRow[]; ok: CmpRow[]; drop: CmpRow[] } {
  const m = new Map(mine.map((e) => [metaKey(e.champ), e]));
  const w = new Map(want.map((e) => [metaKey(e.champ), e]));
  const work: CmpRow[] = [], ok: CmpRow[] = [], drop: CmpRow[] = [];
  want.forEach((e) => {
    const a = m.get(metaKey(e.champ));
    const row = { champ: e.champ, me: a?.tier, want: e.tier, note: e.note || undefined };
    if (e.tier === "eviter") { if (a && a.tier !== "eviter") drop.push(row); return; }
    // À travailler : absent de son pool, ou rangé plus bas (ou « à éviter ») que ce que veut le coach.
    if (!a || RANK[a.tier] > RANK[e.tier]) work.push(row); else ok.push(row);
  });
  // Ses champions sûrs (S, A) que le coach n'a pas mis dans sa liste.
  mine.filter((e) => (e.tier === "S" || e.tier === "A") && !w.has(metaKey(e.champ))).forEach((e) => drop.push({ champ: e.champ, me: e.tier }));
  const by = (x: CmpRow, y: CmpRow) => RANK[x.want ?? "eviter"] - RANK[y.want ?? "eviter"];
  return { work: work.sort(by), ok: ok.sort(by), drop };
}
