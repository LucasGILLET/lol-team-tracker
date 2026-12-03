/**
 * Placement sur la carte (Faille de l'invocateur) à partir des positions minute par minute.
 * Coordonnées du jeu : x de 0 à ~14 870 (gauche → droite), y de 0 à ~14 980 (bas → haut) ;
 * base bleue en bas à gauche, base rouge en haut à droite, rivière sur l'antidiagonale.
 * Les games côté rouge sont retournées par symétrie le long de la rivière (u, v) → (1 − v, 1 − u) :
 * notre base est toujours en bas à gauche, et la voie du haut reste en haut.
 */
import type { Game, Pick, Series, Side } from "./types";

export const MAP_W = 14870, MAP_H = 14980;
export const EARLY_END = 14; // minutes

export type Zone = "top" | "mid" | "bot" | "river" | "ourJg" | "theirJg" | "base" | "theirBase";
export const ZONES: { k: Zone; label: string; color: string }[] = [
  { k: "top", label: "Top", color: "#3987e5" },
  { k: "mid", label: "Mid", color: "#d55181" },
  { k: "bot", label: "Bot", color: "#c98500" },
  { k: "river", label: "Rivière", color: "#2dd4bf" },
  { k: "ourJg", label: "Sa jungle", color: "#199e70" },
  { k: "theirJg", label: "Jungle ennemie", color: "#d95926" },
  { k: "base", label: "Sa base", color: "#8b94b0" },
  { k: "theirBase", label: "Base ennemie", color: "#ee5a68" },
];

/** Coordonnées normalisées (0–1) vues de notre côté. */
export function norm2(x: number, y: number, side: Side): [number, number] {
  const u = Math.min(1, Math.max(0, x / MAP_W)), v = Math.min(1, Math.max(0, y / MAP_H));
  return side === "Red" ? [1 - v, 1 - u] : [u, v];
}

/** Zone d'un point (coordonnées normalisées, vues de notre côté). */
export function zoneOf(u: number, v: number): Zone {
  if (Math.hypot(u, v) < 0.17) return "base";
  if (Math.hypot(1 - u, 1 - v) < 0.17) return "theirBase";
  if ((u < 0.15 && v > 0.25) || (v > 0.85 && u < 0.75)) return "top";
  if ((v < 0.15 && u > 0.25) || (u > 0.85 && v < 0.75)) return "bot";
  if (Math.abs(u - v) < 0.085) return "mid";
  if (Math.abs(u + v - 1) < 0.075) return "river";
  return u + v < 1 ? "ourJg" : "theirJg";
}

/** Points (minute, u, v) d'un joueur dans une game ; la minute 0 (tout le monde en base) est ignorée. */
export function pointsOf(p: Pick | undefined, side: Side): { m: number; u: number; v: number }[] {
  const a = p?.pos || [];
  const out: { m: number; u: number; v: number }[] = [];
  for (let m = 1; m * 2 + 1 < a.length; m++) {
    const [u, v] = norm2(a[m * 2], a[m * 2 + 1], side);
    out.push({ m, u, v });
  }
  return out;
}

export interface PlacementAgg {
  games: number;
  minutes: number;
  zones: Record<Zone, number>; // part du temps (0–1)
  pts: { u: number; v: number }[];
  kills: { u: number; v: number; z: Zone }[]; // kills auxquels il participe
  deaths: { u: number; v: number; z: Zone }[];
  /** Proximité avec chaque coéquipier : part des minutes à moins de NEAR unités (hors base). */
  near: Record<string, { n: number; t: number }>;
}
export const NEAR = 2200;

const emptyZones = (): Record<Zone, number> => ({ top: 0, mid: 0, bot: 0, river: 0, ourJg: 0, theirJg: 0, base: 0, theirBase: 0 });

/**
 * Agrège le placement d'un joueur (ou de son vis-à-vis) sur plusieurs games.
 * `who` : "us" = notre joueur `pid`, "opp" = l'adversaire de la même ligne.
 */
export function placement(games: { s: Series; g: Game }[], pid: string, who: "us" | "opp", period: "early" | "all"): PlacementAgg {
  const agg: PlacementAgg = { games: 0, minutes: 0, zones: emptyZones(), pts: [], kills: [], deaths: [], near: {} };
  for (const { s, g } of games) {
    const j = g.picks.findIndex((p) => p.pid === pid);
    if (j < 0) continue;
    const us = (g.side || s.side || "Blue") as Side;
    const side: Side = who === "us" ? us : us === "Blue" ? "Red" : "Blue";
    const me = who === "us" ? g.picks[j] : (g.epicks || [])[j];
    const pts = pointsOf(me, side).filter((p) => period === "all" || p.m <= EARLY_END);
    if (!pts.length) continue;
    agg.games++;
    pts.forEach((p) => { agg.zones[zoneOf(p.u, p.v)]++; agg.minutes++; agg.pts.push({ u: p.u, v: p.v }); });

    // Proximité avec les coéquipiers (même équipe que le joueur regardé)
    const team = who === "us" ? g.picks : g.epicks || [];
    const raw = me?.pos || [];
    team.forEach((mate, k) => {
      // clé = notre joueur de cette ligne (pour l'adversaire : celui qu'il affronte), pour nommer les lignes
      const key = g.picks[k]?.pid;
      if (k === j || !key || !mate.pos?.length) return;
      const o = (agg.near[key] ||= { n: 0, t: 0 });
      pts.forEach(({ m, u, v }) => {
        if (zoneOf(u, v) === "base") return;
        const mx = mate.pos![m * 2], my = mate.pos![m * 2 + 1];
        if (mx == null || my == null) return;
        o.t++;
        if (Math.hypot(raw[m * 2] - mx, raw[m * 2 + 1] - my) < NEAR) o.n++;
      });
    });

    // Kills et morts positionnés
    const c = me?.champ;
    const mine = who === "us";
    (g.events || []).forEach((e) => {
      if (e.k !== "kill" || e.x == null || e.y == null || !c) return;
      if (period === "early" && e.t > EARLY_END * 60) return;
      const [u, v] = norm2(e.x, e.y, side);
      const z = zoneOf(u, v);
      const ourKill = e.us === mine; // le kill revient à l'équipe du joueur regardé
      if (ourKill && (e.a === c || (e.as || []).includes(c))) agg.kills.push({ u, v, z });
      if (!ourKill && e.b === c) agg.deaths.push({ u, v, z });
    });
  }
  if (agg.minutes) (Object.keys(agg.zones) as Zone[]).forEach((z) => { agg.zones[z] /= agg.minutes; });
  return agg;
}

/** Nombre d'éléments par zone (kills, morts). */
export const byZone = (list: { z: Zone }[]) => {
  const out = emptyZones();
  list.forEach((x) => { out[x.z]++; });
  return out;
};
