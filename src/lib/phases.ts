/**
 * Répartition dans l'équipe au fil de la partie :
 * - part de l'or gagné par chaque joueur (à partir de l'or total minute par minute) ;
 * - participation aux kills (kills + assistances) par phase de jeu.
 */
import { norm } from "./dd";
import type { Game } from "./types";

export const PHASES = [
  { key: "early", label: "Early", hint: "0–14 min", from: 0, to: 14 },
  { key: "mid", label: "Mid", hint: "14–25 min", from: 14, to: 25 },
  { key: "late", label: "Late", hint: "25 min +", from: 25, to: 999 },
] as const;

/** Part (0–1) de l'or gagné par chaque joueur pendant chaque phase ; null si la phase n'a pas été jouée. */
export function goldShareByPhase(g: Game): Record<string, (number | null)[]> {
  const ps = g.picks.filter((p) => p.gf && p.gf.length > 1);
  const out: Record<string, (number | null)[]> = {};
  if (!ps.length) return out;
  const len = Math.min(...ps.map((p) => p.gf!.length));
  PHASES.forEach((ph, k) => {
    const a = ph.from, b = Math.min(ph.to, len - 1);
    const inc = ps.map((p) => (b > a ? Math.max(0, p.gf![b] - p.gf![a]) : 0));
    const tot = inc.reduce((x, y) => x + y, 0);
    ps.forEach((p, i) => { (out[p.pid] ||= [null, null, null])[k] = b > a && tot > 0 ? inc[i] / tot : null; });
  });
  return out;
}

/** Participation aux kills (0–1) de chaque joueur par phase ; null s'il n'y a eu aucun kill de l'équipe dans la phase. */
export function kpByPhase(g: Game): Record<string, (number | null)[]> {
  const kills = (g.events || []).filter((e) => e.k === "kill" && e.us);
  const out: Record<string, (number | null)[]> = {};
  if (!kills.length || !kills.some((e) => e.as)) return out; // sans les assistances, la participation n'a pas de sens
  g.picks.forEach((p) => {
    const c = norm(p.champ || "");
    out[p.pid] = PHASES.map((ph) => {
      const inPh = kills.filter((e) => e.t >= ph.from * 60 && e.t < ph.to * 60);
      if (!inPh.length || !c) return null;
      const inv = inPh.filter((e) => norm(e.a || "") === c || (e.as || []).some((x) => norm(x) === c)).length;
      return inv / inPh.length;
    });
  });
  return out;
}

/** Moyenne, phase par phase, sur plusieurs games (les phases non jouées sont ignorées). */
export function avgPhases(list: (number | null)[][]): (number | null)[] {
  return PHASES.map((_, k) => {
    const v = list.map((x) => x[k]).filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  });
}

/** Part du revenu d'or par fenêtre de 2 minutes, pour le graphique minute par minute. */
export function goldIncomeShares(g: Game, step = 2): { m: number; shares: { pid: string; v: number }[] }[] {
  const ps = g.picks.filter((p) => p.gf && p.gf.length > step);
  if (!ps.length) return [];
  const len = Math.min(...ps.map((p) => p.gf!.length));
  const out: { m: number; shares: { pid: string; v: number }[] }[] = [];
  for (let m = 0; m + step < len; m += step) {
    const inc = ps.map((p) => Math.max(0, p.gf![m + step] - p.gf![m]));
    const tot = inc.reduce((a, b) => a + b, 0) || 1;
    out.push({ m: m + step / 2, shares: ps.map((p, i) => ({ pid: p.pid, v: inc[i] / tot })) });
  }
  return out;
}
