/** Préparation d'un scrim : lecture des liens multi op.gg, postes, méta, picks prioritaires, bans conseillés et champions disputés. */
import { bansOf } from "./draft";
import type { TeamState } from "./types";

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
  form: boolean[];
  lastAt: number;
  /** Parties solo/duo jouées sur les 3 derniers mois (les stats portent sur `games` d'entre elles). */
  total?: number;
  /** Champions joués à chaque poste (TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY). */
  roleChamps?: Record<string, ChampStat[]>;
  /** Comptes additionnés dans ce profil (le principal d'abord), s'il y en a plusieurs. */
  accounts?: string[];
  /** Date de lecture des parties chez Riot (ms). */
  at?: number;
  /** Parties classées des 7 derniers jours (q : 420 solo/duo, 440 flex), de la plus récente à la plus ancienne. */
  week?: WeekGame[];
  /** Rang noté il y a environ une semaine (le plus ancien des 7 derniers jours). */
  rankBefore?: Rank[];
}
export interface WeekGame { at: number; q: number; c: string; r: string; w: boolean; k: number; d: number; a: number; acc?: string }

/** Additionne des stats de champions (même champion sur plusieurs comptes). */
function sumChamps(lists: ChampStat[][]): ChampStat[] {
  const m = new Map<string, ChampStat>();
  for (const c of lists.flat()) {
    const o = m.get(c.c);
    if (!o) { m.set(c.c, { ...c }); continue; }
    o.n += c.n; o.w += c.w; o.k += c.k; o.d += c.d; o.a += c.a; o.last = Math.max(o.last || 0, c.last || 0);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || b.w - a.w);
}

/**
 * Profil d'un joueur sur tous ses comptes (principal + secondaires) : parties, champions et maîtrise additionnés,
 * meilleur rang de chaque file, forme du compte joué le plus récemment.
 */
export function mergeProfiles(list: (Profile | undefined)[]): Profile | undefined {
  const main = list[0];
  const ok = list.filter((p): p is Profile => !!p && p.found);
  if (!main || ok.length < 2 || !main.found) return main && main.found ? main : ok[0] || main;
  const roles: Record<string, number> = {};
  ok.forEach((p) => Object.entries(p.roles).forEach(([r, n]) => { roles[r] = (roles[r] || 0) + n; }));
  const roleKeys = [...new Set(ok.flatMap((p) => Object.keys(p.roleChamps || {})))];
  const ranks = (["solo", "flex"] as const).map((q) => ok.map((p) => p.ranks.find((r) => r.queue === q)).filter((r): r is Rank => !!r)
    .sort((a, b) => rankValue(b) - rankValue(a))[0]).filter((r): r is Rank => !!r);
  const mast = new Map<number, Profile["mastery"][number]>();
  ok.flatMap((p) => p.mastery).forEach((m) => {
    const o = mast.get(m.id);
    if (!o) mast.set(m.id, { ...m });
    else { o.pts += m.pts; o.lvl = Math.max(o.lvl, m.lvl); o.last = Math.max(o.last, m.last); }
  });
  const latest = [...ok].sort((a, b) => b.lastAt - a.lastAt)[0];
  return {
    riotId: main.riotId, found: true, ranks,
    games: ok.reduce((t, p) => t + p.games, 0), wins: ok.reduce((t, p) => t + p.wins, 0),
    total: ok.reduce((t, p) => t + (p.total ?? p.games), 0),
    roles, champs: sumChamps(ok.map((p) => p.champs)),
    roleChamps: Object.fromEntries(roleKeys.map((r) => [r, sumChamps(ok.map((p) => p.roleChamps?.[r] || []))])),
    mastery: [...mast.values()].sort((a, b) => b.pts - a.pts),
    form: latest.form, lastAt: latest.lastAt,
    accounts: ok.map((p) => p.riotId),
    at: Math.min(...ok.map((p) => p.at || Date.now())),
    week: ok.flatMap((p) => (p.week || []).map((g) => ({ ...g, acc: p.riotId }))).sort((a, b) => b.at - a.at),
    rankBefore: main.rankBefore,
  };
}

export const ROLE_OF: Record<string, string> = { TOP: "Top", JUNGLE: "Jungle", MIDDLE: "Mid", BOTTOM: "ADC", UTILITY: "Support" };
export const ROLE_LIST = ["Top", "Jungle", "Mid", "ADC", "Support"];
/** Poste de l'app → poste Riot (Support → UTILITY). */
export const ROLE_KEY: Record<string, string> = Object.fromEntries(Object.entries(ROLE_OF).map(([k, v]) => [v, k]));

/** Champions et nombre de games d'un joueur à un poste (tous postes si le poste est inconnu). */
export function atRole(p: Profile, role?: string): { champs: ChampStat[]; games: number; wins: number; byRole: boolean } {
  const key = role ? ROLE_KEY[role] : undefined;
  if (!key || !p.roleChamps) return { champs: p.champs, games: p.games, wins: p.wins, byRole: false };
  const champs = p.roleChamps[key] || [];
  return { champs, games: champs.reduce((t, c) => t + c.n, 0), wins: champs.reduce((t, c) => t + c.w, 0), byRole: true };
}

/**
 * Riot ID d'un lien multi op.gg (…/multisearch/euw?summoners=Nom%23TAG,Nom2%23TAG2),
 * ou d'une liste collée (une par ligne ou séparées par des virgules).
 */
export function parsePlayers(text: string): { ids: string[]; region?: string } {
  const t = text.trim();
  let list = t;
  let region: string | undefined;
  const url = t.match(/https?:\/\/\S+/)?.[0];
  if (url) {
    try {
      const u = new URL(url);
      list = u.searchParams.get("summoners") || u.searchParams.get("names") || "";
      region = u.pathname.match(/multisearch\/([a-z]+)/i)?.[1]?.toLowerCase();
    } catch { /* lien illisible : on lit le texte tel quel */ }
  }
  const ids = list.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
    if (x.includes("#")) return x.replace(/\s*#\s*/, "#");
    const i = x.lastIndexOf("-"); // certains sites écrivent Nom-TAG
    return i > 0 ? `${x.slice(0, i)}#${x.slice(i + 1)}` : x;
  });
  return { ids: [...new Set(ids)].slice(0, 10), region };
}

/** Rang lisible : « Diamant II · 40 LP ». */
const TIERS: Record<string, string> = {
  IRON: "Fer", BRONZE: "Bronze", SILVER: "Argent", GOLD: "Or", PLATINUM: "Platine", EMERALD: "Émeraude",
  DIAMOND: "Diamant", MASTER: "Maître", GRANDMASTER: "Grand Maître", CHALLENGER: "Challenger",
};
export function rankLabel(r?: Rank): string {
  if (!r) return "Non classé";
  const high = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(r.tier);
  return `${TIERS[r.tier] || r.tier}${high ? "" : " " + r.rank} · ${r.lp} LP`;
}
/** Valeur d'un rang pour comparer deux joueurs. */
export function rankValue(r?: Rank): number {
  if (!r) return -1;
  const t = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"].indexOf(r.tier);
  const d = ["IV", "III", "II", "I"].indexOf(r.rank);
  return t * 400 + (t >= 7 ? 0 : Math.max(0, d) * 100) + r.lp;
}
export const solo = (p?: Profile) => p?.ranks.find((r) => r.queue === "solo") || p?.ranks.find((r) => r.queue === "flex");

/**
 * Poste de chaque adversaire : la répartition qui colle le mieux à ce qu'ils jouent en ranked
 * (les 120 possibilités sont essayées). Un joueur sans parties garde l'ordre du lien.
 */
export function assignRoles(profiles: (Profile | undefined)[]): string[] {
  const n = Math.min(profiles.length, 5);
  const share = profiles.slice(0, n).map((p) => {
    const tot = p ? Object.values(p.roles).reduce((a, b) => a + b, 0) : 0;
    return ROLE_LIST.map((r) => {
      const k = Object.keys(ROLE_OF).find((x) => ROLE_OF[x] === r)!;
      return tot ? (p!.roles[k] || 0) / tot : 0;
    });
  });
  let best: number[] = [0, 1, 2, 3, 4].slice(0, n), bestScore = -1;
  const perm = (arr: number[], used: Set<number>) => {
    if (arr.length === n) {
      const sc = arr.reduce((t, r, i) => t + share[i][r] + (r === i ? 0.001 : 0), 0);
      if (sc > bestScore) { bestScore = sc; best = [...arr]; }
      return;
    }
    for (let r = 0; r < 5; r++) if (!used.has(r)) { used.add(r); arr.push(r); perm(arr, used); arr.pop(); used.delete(r); }
  };
  perm([], new Set());
  return [...best.map((r) => ROLE_LIST[r]), ...profiles.slice(5).map(() => "Remplaçant")];
}

// ------------------------------------------------------------------ méta
export interface ProMeta { games: number; patches: string[]; from: string; to: string; champs: Record<string, { p: number; b: number; w: number; r: number[] }> }
export interface MetaRow {
  name: string;
  /** Méta pro : part des games où le champion est pris ou banni, pick, ban, winrate, poste principal. */
  pro: number; pick: number; ban: number; wr: number | null; role: string;
  /** Part de ses picks pro à chaque poste (ordre de ROLE_LIST). */
  roles: number[];
  /** Nos scrims : part des games où il est pris ou banni (par nous ou l'adversaire). */
  scrim: number;
  /** Score de méta de 0 à 1 (surtout la méta pro, complétée par nos scrims). */
  score: number;
}
export type MetaIndex = Map<string, MetaRow>;
export const metaKey = (c: string) => c.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Méta du moment : games pro récentes + nos scrims et matchs des `days` derniers jours. */
export function buildMeta(pro: ProMeta | null, S: Pick<TeamState, "scrims" | "tournois">, days = 60, today = new Date()): { index: MetaIndex; scrimGames: number } {
  const index: MetaIndex = new Map();
  const row = (name: string) => {
    const k = metaKey(name);
    let r = index.get(k);
    if (!r) { r = { name, pro: 0, pick: 0, ban: 0, wr: null, role: "", roles: [0, 0, 0, 0, 0], scrim: 0, score: 0 }; index.set(k, r); }
    return r;
  };
  if (pro && pro.games) {
    for (const [name, m] of Object.entries(pro.champs)) {
      const r = row(name);
      r.pick = m.p / pro.games; r.ban = m.b / pro.games; r.pro = Math.min(1, (m.p + m.b) / pro.games);
      r.wr = m.p >= 5 ? m.w / m.p : null;
      const top = m.r.indexOf(Math.max(...m.r));
      r.role = m.p ? ROLE_LIST[top] : "";
      r.roles = m.r.map((x) => (m.p ? x / m.p : 0));
    }
  }
  const since = new Date(today.getTime() - days * 864e5).toISOString().slice(0, 10);
  let n = 0;
  const seen = new Map<string, number>();
  for (const s of [...S.scrims, ...S.tournois]) {
    if (s.date < since) continue;
    for (const g of s.games) {
      n++;
      const b = bansOf(g, s);
      const all = new Set([...g.picks, ...(g.epicks || [])].map((p) => p.champ).concat(b.ours, b.theirs).filter(Boolean));
      all.forEach((c) => seen.set(c, (seen.get(c) || 0) + 1));
    }
  }
  if (n) seen.forEach((v, c) => { row(c).scrim = v / n; });
  const hasPro = !!pro?.games;
  index.forEach((r) => { r.score = hasPro ? Math.min(1, r.pro * 0.75 + r.scrim * 0.25 * (n >= 10 ? 1 : n / 10)) : r.scrim; });
  return { index, scrimGames: n };
}
export const metaOf = (m: MetaIndex | undefined, c: string) => m?.get(metaKey(c));

// ------------------------------------------------------------------ picks prioritaires
export interface Priority { c: string; n: number; w: number; why: string; score: number; meta?: number }

const pctS = (x: number) => `${Math.round(x * 100)} %`;

/**
 * Picks prioritaires d'un joueur sur les 3 derniers mois, à son poste uniquement
 * (un support qui joue aussi mid n'est jugé que sur ses champions support) :
 * - ce qu'il joue souvent à ce poste et gagne (winrate lissé : 3 victoires sur 3 ne valent pas 60 sur 100) ;
 * - ses champions de cœur (maîtrise), s'ils se jouent à ce poste ;
 * - le tout renforcé si le champion est fort dans la méta.
 * `name` donne le nom affiché d'un champion (Riot écrit MonkeyKing pour Wukong…).
 */
export function priorities(p: Profile, champByKey: (k: number) => string, meta?: MetaIndex, name: (c: string) => string = (c) => c, role?: string, max = 20): Priority[] {
  const out = new Map<string, Priority>();
  const R = atRole(p, role);
  const g = Math.max(1, R.games);
  const where = R.byRole ? `de ses games ${role}` : "de ses parties";
  const minN = g >= 10 ? 2 : 1;
  for (const c of R.champs) {
    if (c.n < minN) continue;
    const share = c.n / g;
    const wr = (c.w + 5) / (c.n + 10);
    const m = metaOf(meta, name(c.c));
    // La méta compte d'autant plus qu'il joue vraiment le champion (3 games ne suffisent pas à en faire un pick fort).
    // Peu de games à ce poste : la part d'un champion veut peu dire (1 game sur 1 = 100 %).
    const conf = Math.min(1, g / 15);
    const score = share * 3 * conf + (wr - 0.5) * 1.2 + (m?.score || 0) * 0.6 * Math.min(1, c.n / 8);
    const why = [`${c.n} game${c.n > 1 ? "s" : ""} (${pctS(share)} ${where})`, `${pctS(c.w / c.n)} de victoires`];
    if (m && m.pro >= 0.15) why.push(`méta pro ${pctS(m.pro)}`);
    out.set(metaKey(name(c.c)), { c: c.c, n: c.n, w: c.w, score, why: why.join(" · "), meta: m?.pro });
  }
  // Maîtrise : seulement les champions qui se jouent à son poste (joués à ce poste, ou pris à ce poste en pro).
  const ri = role ? ROLE_LIST.indexOf(role) : -1;
  const fits = (nm: string) => {
    if (!R.byRole || ri < 0) return true;
    const k = metaKey(nm);
    return R.champs.some((c) => metaKey(name(c.c)) === k) || (metaOf(meta, nm)?.roles[ri] || 0) >= 0.2;
  };
  p.mastery.map((ms) => ({ ms, nm: champByKey(ms.id) })).filter((x) => x.nm && fits(x.nm)).slice(0, 5).forEach(({ ms, nm }, i) => {
    const k = metaKey(nm);
    const pts = ms.pts >= 1e6 ? `${(ms.pts / 1e6).toFixed(1).replace(".", ",")} M` : `${Math.round(ms.pts / 1000)} k`;
    const cur = out.get(k);
    if (cur) { cur.score += Math.max(0.05, 0.3 - i * 0.06); cur.why += ` · ${pts} pts de maîtrise`; return; }
    const m = metaOf(meta, nm);
    const recent = Date.now() - ms.last < 90 * 864e5;
    out.set(k, { c: nm, n: 0, w: 0, score: Math.max(0.02, (recent ? 0.35 : 0.2) - i * 0.06) + (m?.score || 0) * 0.3,
      why: `${pts} pts de maîtrise${recent ? "" : " (pas joué depuis 3 mois)"}${m && m.pro >= 0.15 ? ` · méta pro ${pctS(m.pro)}` : ""}`, meta: m?.pro });
  });
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, max);
}

/** Un joueur « one-trick » : un seul champion sur la majorité de ses games (à son poste si on le connaît). */
export const oneTrick = (p: Profile, role?: string) => {
  const R = atRole(p, role);
  return R.games >= 10 && R.champs[0] && R.champs[0].n / R.games >= 0.5 ? R.champs[0].c : null;
};

/** Bans conseillés : les picks prioritaires les plus forts de l'équipe adverse. */
export function suggestBans(list: { name: string; prio: Priority[] }[], k = 5): { c: string; who: string; score: number; why: string; n: number; w: number; meta?: number }[] {
  const all = list.flatMap((x) => x.prio.map((p) => ({ c: p.c, who: x.name, score: p.score, why: p.why, n: p.n, w: p.w, meta: p.meta })));
  const best = new Map<string, (typeof all)[number]>();
  for (const x of all) { const key = metaKey(x.c), cur = best.get(key); if (!cur || x.score > cur.score) best.set(key, x); }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, k);
}

// ------------------------------------------------------------------ champions disputés
export interface ContestSide { who: string; n: number; w: number; score: number; /** Vient de notre pool sûr, S ou A (pas de ses games). */ pool?: boolean }
export interface Contested { c: string; us: ContestSide; them: ContestSide; meta: number; advice: string; score: number }

/**
 * Champions que les deux équipes veulent : dans les picks prioritaires des deux côtés
 * (ou dans notre pool sûr : S et A). Classés par méta et par l'envie des deux équipes.
 */
export function contested(
  us: { name: string; prio: Priority[]; comfort?: string[] }[],
  them: { name: string; prio: Priority[] }[],
  meta?: MetaIndex, name: (c: string) => string = (c) => c, k = 6,
): Contested[] {
  const best = (list: { name: string; prio: Priority[]; comfort?: string[] }[]) => {
    const m = new Map<string, ContestSide & { c: string }>();
    for (const x of list) {
      const all = [...x.prio.slice(0, 8).map((p) => ({ c: p.c, n: p.n, w: p.w, score: p.score, pool: false })),
        ...(x.comfort || []).map((c) => ({ c, n: 0, w: 0, score: 0.5, pool: true }))];
      for (const p of all) {
        if (p.n === 1) continue; // une seule game ne fait pas un champion « voulu »
        const key = metaKey(name(p.c)), cur = m.get(key);
        if (!cur || p.score > cur.score) m.set(key, { c: p.c, who: x.name, n: p.n, w: p.w, score: p.score, pool: p.pool });
      }
    }
    return m;
  };
  const a = best(us), b = best(them);
  const out: Contested[] = [];
  a.forEach((u, key) => {
    const t = b.get(key);
    if (!t) return;
    const m = metaOf(meta, name(u.c))?.score || 0;
    const advice = t.score > u.score * 1.4 ? "À bannir" : u.score > t.score * 1.4 ? "À prendre en premier" : "Premier pick ou ban";
    out.push({ c: u.c, us: u, them: t, meta: m, advice, score: Math.min(u.score, t.score) + m });
  });
  return out.sort((x, y) => y.score - x.score).slice(0, k);
}
