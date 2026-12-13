/**
 * Espace coach : ce qui reste à faire après les scrims et avant les prochains (calculé à partir des données),
 * et le suivi des objectifs d'entraînement.
 */
import { hasAvailSoon } from "./avail";
import { isoD, SLOTS } from "./format";
import type { Player, Series, TeamState } from "./types";

const DAY = 864e5;
/** Séries jouées depuis moins de 30 jours : au-delà, on ne relance plus le coach. */
export const TODO_DAYS = 30;
/** Revue VOD demandée seulement sur les games récentes (après, la VOD n'est plus utile). */
export const REVIEW_DAYS = 14;

export type TodoTag = { k: "bilan" | "mvp" | "revue" | "objectif" | "opgg"; label: string };

/** Une série jouée à compléter (bilan, MVP, revue), ou un événement planifié à préparer. */
export type Todo =
  | { kind: "series"; s: Series; tags: TodoTag[]; game: number }
  | { kind: "planned"; id: string; opp: string; date: string; time: string; tags: TodoTag[] };

const daysAgo = (date: string, now: number) => Math.floor((now - new Date(date + "T00:00:00").getTime()) / DAY);

export function seriesTodos(S: TeamState, now = Date.now()): Todo[] {
  const out: Todo[] = [];
  const played = [...S.scrims, ...S.tournois].filter((s) => s.games.length && daysAgo(s.date, now) <= TODO_DAYS)
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const s of played) {
    const tags: TodoTag[] = [];
    if (s.goal?.trim() && !s.goalOk) tags.push({ k: "bilan", label: "Bilan de l’objectif" });
    const noMvp = s.games.map((g, i) => (g.mvp ? -1 : i)).filter((i) => i >= 0);
    if (noMvp.length) tags.push({ k: "mvp", label: noMvp.length === s.games.length && s.games.length > 1 ? "MVP de chaque game" : `MVP · ${noMvp.length} game${noMvp.length > 1 ? "s" : ""}` });
    const recent = daysAgo(s.date, now) <= REVIEW_DAYS;
    const noRev = recent ? s.games.filter((g) => !g.review?.vod && !g.review?.notes?.length).length : 0;
    if (noRev) tags.push({ k: "revue", label: `Revue VOD · ${noRev} game${noRev > 1 ? "s" : ""}` });
    if (tags.length) out.push({ kind: "series", s, tags, game: noMvp[0] ?? 0 });
  }
  return out;
}

/** Scrims et matchs des 14 prochains jours sans objectif (scrims) ou sans op.gg adverse. */
export function plannedTodos(S: TeamState, now = Date.now()): Todo[] {
  const today = isoD(new Date(now)), end = isoD(new Date(now + 14 * DAY));
  return S.planned.filter((p) => p.date >= today && p.date <= end).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .flatMap((p) => {
      const tags: TodoTag[] = [];
      if (p.kind === "scrim" && !p.goal?.trim()) tags.push({ k: "objectif", label: "Objectif à fixer" });
      if (!p.opgg?.trim()) tags.push({ k: "opgg", label: "op.gg adverse" });
      return tags.length ? [{ kind: "planned" as const, id: p.id, opp: p.opp, date: p.date, time: p.time, tags }] : [];
    });
}

/** Joueurs actifs sans dispos sur les 7 prochains jours, et sans compte Riot. */
export function rosterTodos(S: TeamState, roster: Player[]) {
  return {
    noAvail: roster.filter((p) => !hasAvailSoon(S, p.id, SLOTS.length, 7)),
    noRiot: roster.filter((p) => !p.riotId),
  };
}

/** Bilan des derniers objectifs évalués : atteint = 1, en partie = 0,5. */
export function goalStats(S: TeamState, n = 10) {
  const withGoal = [...S.scrims, ...S.tournois].filter((s) => s.goal?.trim()).sort((a, b) => b.date.localeCompare(a.date));
  const done = withGoal.filter((s) => s.goalOk).slice(0, n);
  const yes = done.filter((s) => s.goalOk === "yes").length, partial = done.filter((s) => s.goalOk === "partial").length;
  return {
    recent: withGoal.slice(0, 6),
    evaluated: done.length,
    yes, partial, no: done.length - yes - partial,
    rate: done.length ? Math.round((100 * (yes + partial / 2)) / done.length) : null,
  };
}
