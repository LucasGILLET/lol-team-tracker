/**
 * Draft compétitive : les 20 étapes dans l'ordre officiel (le côté bleu a le premier pick).
 *  Phase de bans 1 : B R B R B R
 *  Phase de picks 1 : B | R R | B B | R
 *  Phase de bans 2 : R B R B
 *  Phase de picks 2 : R | B B | R
 */
import type { Draft, Game, Series, Side } from "./types";

export type DSide = "B" | "R";
export interface DStep { side: DSide; t: "ban" | "pick"; /** n-ième ban / pick de ce côté (1 à 5) */ n: number; phase: 1 | 2 }

const SEQ: [DSide, "ban" | "pick", 1 | 2][] = [
  ["B", "ban", 1], ["R", "ban", 1], ["B", "ban", 1], ["R", "ban", 1], ["B", "ban", 1], ["R", "ban", 1],
  ["B", "pick", 1], ["R", "pick", 1], ["R", "pick", 1], ["B", "pick", 1], ["B", "pick", 1], ["R", "pick", 1],
  ["R", "ban", 2], ["B", "ban", 2], ["R", "ban", 2], ["B", "ban", 2],
  ["R", "pick", 2], ["B", "pick", 2], ["B", "pick", 2], ["R", "pick", 2],
];
export const ORDER: DStep[] = (() => {
  const c: Record<string, number> = {};
  return SEQ.map(([side, t, phase]) => { const k = side + t; c[k] = (c[k] || 0) + 1; return { side, t, n: c[k], phase }; });
})();

export const emptyDraft = (): Draft => ({ s: Array(20).fill("") });

/** Index des étapes d'un côté et d'un type, dans l'ordre (ex. les 5 picks du côté bleu). */
export const stepsOf = (side: DSide, t: "ban" | "pick") => ORDER.map((o, i) => (o.side === side && o.t === t ? i : -1)).filter((i) => i >= 0);

/** Notre côté dans la draft (B ou R) d'après le côté de la game. */
export const ourSide = (g: Game, s: Series): DSide => ((g.side || s.side || "Blue") as Side) === "Red" ? "R" : "B";

/**
 * Brouillon prérempli à partir de ce que l'import connaît déjà : les bans de chaque côté (dans l'ordre fourni),
 * les picks restant à placer (on ne connaît pas leur ordre).
 */
export function prefill(g: Game, s: Series): Draft {
  const d = emptyDraft();
  const us = ourSide(g, s), them: DSide = us === "B" ? "R" : "B";
  const list = (x: string) => x.split(",").map((c) => c.trim()).filter(Boolean);
  stepsOf(us, "ban").forEach((i, k) => { d.s[i] = list(g.bo || "")[k] || ""; });
  stepsOf(them, "ban").forEach((i, k) => { d.s[i] = list(g.bt || "")[k] || ""; });
  return d;
}

/** Champions de la game pas encore placés dans la draft (aide à la saisie). */
export function toPlace(g: Game, d: Draft): { us: string[]; them: string[] } {
  const used = new Set(d.s.filter(Boolean));
  return {
    us: g.picks.map((p) => p.champ).filter((c) => c && !used.has(c)),
    them: (g.epicks || []).map((p) => p.champ).filter((c) => c && !used.has(c)),
  };
}

/** Fearless : champions déjà joués (par les deux équipes) dans les games précédentes de la série. */
export function fearlessBefore(s: Series, gi: number): Set<string> {
  const out = new Set<string>();
  s.games.slice(0, gi).forEach((g) => { g.picks.forEach((p) => p.champ && out.add(p.champ)); (g.epicks || []).forEach((p) => p.champ && out.add(p.champ)); });
  return out;
}

const champList = (x: string) => x.split(",").map((c) => c.trim()).filter(Boolean);

/** Bans des deux équipes sur une game : la draft si elle est saisie, sinon ceux de l'import. */
export function bansOf(g: Game, s: Series): { ours: string[]; theirs: string[] } {
  const us = ourSide(g, s), them = us === "B" ? "R" : "B";
  const d = g.draft && g.draft.s.some(Boolean) ? g.draft : null;
  return {
    ours: d ? stepsOf(us, "ban").map((i) => d.s[i]).filter(Boolean) : champList(g.bo || ""),
    theirs: d ? stepsOf(them, "ban").map((i) => d.s[i]).filter(Boolean) : champList(g.bt || ""),
  };
}
