/**
 * Méta pro : picks et bans des games pro récentes (ligues majeures et secondaires), lus sur Leaguepedia
 * (API publique, sans clé) et gardés 12 h en base.
 */
import { cacheGet, cachePut } from "./riot";

export interface MetaChamp {
  /** Games où le champion a été pris, banni, et gagné quand il était pris. */
  p: number; b: number; w: number;
  /** Picks par poste, dans l'ordre Top, Jungle, Mid, ADC, Support. */
  r: number[];
}
export interface ProMeta { games: number; patches: string[]; from: string; to: string; champs: Record<string, MetaChamp> }

const KEY = "meta:pro";
const TTL = 12 * 3600;
const URL_ = "https://lol.fandom.com/api.php";

interface Row { Patch: string; "DateTime UTC": string; Team1Picks: string; Team2Picks: string; Team1Bans: string; Team2Bans: string; Winner: string }

async function page(since: string, offset: number): Promise<Row[]> {
  const q = new URLSearchParams({
    action: "cargoquery", format: "json",
    tables: "ScoreboardGames=SG,Tournaments=T",
    join_on: "SG.OverviewPage=T.OverviewPage",
    fields: "SG.Patch,SG.DateTime_UTC,SG.Team1Picks,SG.Team2Picks,SG.Team1Bans,SG.Team2Bans,SG.Winner",
    where: `SG.DateTime_UTC > '${since}' AND (T.TournamentLevel = 'Primary' OR T.TournamentLevel = 'Secondary')`,
    order_by: "SG.DateTime_UTC DESC",
    limit: "500", offset: String(offset),
  });
  const res = await fetch(`${URL_}?${q}`, { headers: { "user-agent": "lol-team-tracker/1.0" }, signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error(`Leaguepedia a répondu ${res.status}`);
  const j = (await res.json()) as { cargoquery?: { title: Row }[]; error?: { info: string } };
  if (!j.cargoquery) throw new Error(j.error?.info || "Réponse Leaguepedia illisible");
  return j.cargoquery.map((x) => x.title);
}

const list = (x: string) => (x || "").split(",").map((c) => c.trim()).filter((c) => c && c !== "None");

/** Compte les picks et bans d'une liste de games (exporté pour les tests). */
export function buildMeta(rows: Row[]): ProMeta {
  // Les games sans draft (exhibitions, bans non saisis) ne disent rien de la méta.
  const ok = rows.filter((r) => list(r.Team1Bans).length + list(r.Team2Bans).length >= 6 && list(r.Team1Picks).length === 5 && list(r.Team2Picks).length === 5);
  const champs: Record<string, MetaChamp> = {};
  const at = (c: string) => (champs[c] ||= { p: 0, b: 0, w: 0, r: [0, 0, 0, 0, 0] });
  for (const g of ok) {
    for (const side of [1, 2] as const) {
      // Leaguepedia donne les picks dans l'ordre des postes.
      list(g[`Team${side}Picks`]).forEach((c, i) => { const m = at(c); m.p++; m.r[i]++; if (g.Winner === String(side)) m.w++; });
      new Set(list(g[`Team${side}Bans`])).forEach((c) => { at(c).b++; });
    }
  }
  const dates = ok.map((g) => g["DateTime UTC"]).sort();
  return {
    games: ok.length,
    patches: [...new Set(ok.map((g) => g.Patch).filter(Boolean))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })),
    from: dates[0]?.slice(0, 10) || "", to: dates[dates.length - 1]?.slice(0, 10) || "",
    champs,
  };
}

/** `fresh` : relire Leaguepedia sans attendre la fin des 12 h. */
export async function proMeta(fresh = false): Promise<ProMeta> {
  const hit = fresh ? undefined : await cacheGet<ProMeta>(KEY);
  if (hit) return hit;
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const rows = (await Promise.all([page(since, 0), page(since, 500)])).flat();
  const m = buildMeta(rows);
  await cachePut(KEY, m, m.games >= 50 ? TTL : 3600);
  return m;
}
