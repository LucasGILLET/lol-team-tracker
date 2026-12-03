/**
 * Chiffres d'un joueur sur une game (les mêmes que la page Stats du joueur, mais pour une seule game),
 * avec la moyenne de ses autres games pour comparer.
 */
import type { PlRow } from "./stats";

export interface Metric {
  key: string;
  label: string;
  group: "Combat" | "Farm et or" | "Dégâts" | "Vision";
  /** Valeur sur une game (null : non disponible). */
  f: (x: PlRow) => number | null | undefined;
  /** Nombre de décimales à l'affichage. */
  dec: number;
  unit?: string;
  /** Plus c'est bas, mieux c'est (morts…). */
  low?: boolean;
  /** Valeur signée (écart d'or…). */
  signed?: boolean;
  /** Valeur du vis-à-vis sur la même game, si elle a un sens. */
  opp?: (x: PlRow) => number | null | undefined;
}

/** Somme sur l'équipe du joueur `x.p` (la nôtre, ou l'adverse pour le vis-à-vis). */
const teamSum = (x: PlRow, f: (p: PlRow["p"]) => number | null | undefined) =>
  (x.g.picks.includes(x.p) ? x.g.picks : x.g.epicks || []).reduce((t, p) => t + (f(p) || 0), 0);
const perMin = (v: number | null | undefined, x: PlRow) => (v != null && v > 0 && x.min > 0 ? v / x.min : null);
const asOpp = (f: (x: PlRow) => number | null | undefined) => (x: PlRow) => {
  if (!x.e) return null;
  const tk = (x.g.epicks || []).reduce((t, p) => t + p.k, 0);
  return f({ ...x, p: x.e, e: x.p, tk });
};

export const METRICS: Metric[] = [
  { key: "kda", label: "KDA", group: "Combat", dec: 2, f: (x) => (x.p.k + x.p.a) / Math.max(1, x.p.d) },
  { key: "k", label: "Kills", group: "Combat", dec: 0, f: (x) => x.p.k },
  { key: "d", label: "Morts", group: "Combat", dec: 0, low: true, f: (x) => x.p.d },
  { key: "a", label: "Assists", group: "Combat", dec: 0, f: (x) => x.p.a },
  { key: "kp", label: "Participation aux kills", group: "Combat", dec: 0, unit: " %", f: (x) => (x.tk > 0 ? (100 * (x.p.k + x.p.a)) / x.tk : null) },
  { key: "sk", label: "Solo kills", group: "Combat", dec: 0, f: (x) => x.p.sk },
  { key: "sd", label: "Solo morts", group: "Combat", dec: 0, low: true, f: (x) => x.p.sd },
  { key: "cs", label: "CS", group: "Farm et or", dec: 0, f: (x) => (x.p.cs > 0 ? x.p.cs : null) },
  { key: "cspm", label: "CS / min", group: "Farm et or", dec: 1, f: (x) => perMin(x.p.cs, x) },
  { key: "g", label: "Or", group: "Farm et or", dec: 0, f: (x) => (x.p.g > 0 ? x.p.g : null) },
  { key: "gpm", label: "Or / min", group: "Farm et or", dec: 0, f: (x) => perMin(x.p.g, x) },
  { key: "gpc", label: "Part de l’or de l’équipe", group: "Farm et or", dec: 1, unit: " %", f: (x) => (x.p.g > 0 && teamSum(x, (p) => p.g) > 0 ? (100 * x.p.g) / teamSum(x, (p) => p.g) : null) },
  { key: "gd", label: "Écart d’or (fin)", group: "Farm et or", dec: 0, signed: true, f: (x) => (x.e && x.p.g > 0 && x.e.g > 0 ? x.p.g - x.e.g : null) },
  { key: "gd15", label: "Écart d’or à 15 min", group: "Farm et or", dec: 0, signed: true, f: (x) => x.p.gd15 },
  { key: "gd25", label: "Écart d’or à 25 min", group: "Farm et or", dec: 0, signed: true, f: (x) => x.p.gd25 },
  { key: "dmg", label: "Dégâts aux champions", group: "Dégâts", dec: 0, f: (x) => x.p.dmg },
  { key: "dpm", label: "Dégâts / min", group: "Dégâts", dec: 0, f: (x) => perMin(x.p.dmg, x) },
  { key: "dsh", label: "Part des dégâts de l’équipe", group: "Dégâts", dec: 1, unit: " %", f: (x) => (x.p.dmg != null && teamSum(x, (p) => p.dmg) > 0 ? (100 * x.p.dmg) / teamSum(x, (p) => p.dmg) : null) },
  { key: "vs", label: "Score de vision", group: "Vision", dec: 0, f: (x) => x.p.vs },
  { key: "vpm", label: "Vision / min", group: "Vision", dec: 2, f: (x) => perMin(x.p.vs, x) },
  { key: "wp", label: "Wards posées", group: "Vision", dec: 0, f: (x) => x.p.wp },
  { key: "wk", label: "Wards détruites", group: "Vision", dec: 0, f: (x) => x.p.wk },
  { key: "cw", label: "Pinks achetées", group: "Vision", dec: 0, f: (x) => x.p.cw },
];
// Le vis-à-vis : mêmes calculs, de son côté (sauf les écarts d'or, déjà relatifs).
METRICS.forEach((m) => { if (!m.signed) m.opp = asOpp(m.f); });

export const GROUPS: Metric["group"][] = ["Combat", "Farm et or", "Dégâts", "Vision"];

/** Moyenne d'une métrique sur une liste de games (null s'il n'y a aucune valeur). */
export function avgOf(rows: PlRow[], m: Metric): { v: number; n: number } | null {
  const a = rows.map(m.f).filter((v): v is number => v != null && isFinite(v));
  return a.length ? { v: a.reduce((t, v) => t + v, 0) / a.length, n: a.length } : null;
}

/** Nombre au format français (espace pour les milliers, virgule décimale), avec signe si demandé. */
export function fmtNum(v: number, dec: number, signed = false): string {
  const r = Number(v.toFixed(dec));
  const abs = Math.abs(r).toFixed(dec).split(".");
  abs[0] = abs[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const s = abs.join(",");
  return (r < 0 ? "−" : signed && r > 0 ? "+" : "") + s;
}
