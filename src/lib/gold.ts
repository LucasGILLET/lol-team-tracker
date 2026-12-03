/** Écart d'or entre les deux équipes, minute par minute (à partir de l'or total de chaque joueur). */
import type { Game, Pick } from "./types";

/** Or total de chaque équipe à chaque minute ; null si l'or minute par minute manque pour un joueur. */
export function goldLead(g: Game): { m: number; us: number; them: number; d: number }[] | null {
  const E = g.epicks || [];
  const ok = (l: Pick[]) => l.length > 0 && l.every((p) => p.gf && p.gf.length > 1);
  if (!ok(g.picks) || !ok(E)) return null;
  const len = Math.min(...[...g.picks, ...E].map((p) => p.gf!.length));
  const out = [];
  for (let m = 0; m < len; m++) {
    const us = g.picks.reduce((t, p) => t + (p.gf![m] || 0), 0), them = E.reduce((t, p) => t + (p.gf![m] || 0), 0);
    out.push({ m, us, them, d: us - them });
  }
  return out;
}
