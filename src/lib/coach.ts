/**
 * Espace coach : ce qui reste à faire après les scrims et avant les prochains (calculé à partir des données),
 * et le suivi des objectifs d'entraînement.
 */
import { hasAvailSoon } from "./avail";
import { chId, norm } from "./dd";
import { isoD } from "./format";
import type { ChampGoal, FormCfg, Player, Series, TeamState } from "./types";

const DAY = 864e5;
/** Séries jouées depuis moins de 30 jours : au-delà, on ne relance plus le coach. */
export const TODO_DAYS = 30;
export type TodoTag = { k: "bilan" | "mvp" | "draft" | "objectif" | "opgg"; label: string };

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
    const noDraft = s.games.filter((g) => !g.draft?.s?.some(Boolean)).length;
    if (noDraft) tags.push({ k: "draft", label: noDraft === s.games.length && s.games.length > 1 ? "Draft de chaque game" : `Draft · ${noDraft} game${noDraft > 1 ? "s" : ""}` });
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
    noAvail: roster.filter((p) => !hasAvailSoon(S, p.id, 7)),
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

// ------------------------------------------------------------------ forme des joueurs (parties classées)
export const FORM_DEFAULT: FormCfg = { n: 10, minGames: 6, goodW: 7, badW: 3, goodLp: 60, badLp: 60, idleDays: 7 };
export const formCfgOf = (S: TeamState): FormCfg => ({ ...FORM_DEFAULT, ...(S.formCfg || {}) });

export type Mood = { k: "ok" | "ko" | "may" | ""; label: string; why: string };

/**
 * Forme d'un joueur selon les réglages du coach. `form` : résultats des dernières parties (la plus récente d'abord),
 * `lp` : LP gagnés (ou perdus) en 7 jours, `idle` : jours depuis la dernière partie.
 * Inactif passe avant tout ; en difficulté avant en forme (on préfère signaler un souci).
 */
export function moodOf(form: boolean[], lp: number | null, idle: number | null, c: FormCfg): Mood {
  const f = form.slice(0, c.n), w = f.filter(Boolean).length, enough = f.length >= Math.max(1, c.minGames);
  const serie = `${w} victoire${w > 1 ? "s" : ""} sur ${f.length}`;
  const lpTxt = lp == null ? "" : `${lp > 0 ? "+" : lp < 0 ? "−" : ""}${Math.abs(lp)} LP en 7 jours`;
  if (idle != null && idle >= c.idleDays) return { k: "may", label: `Inactif depuis ${idle} j`, why: `Aucune partie classée depuis ${idle} jours (seuil : ${c.idleDays}).` };
  if (enough && w <= c.badW) return { k: "ko", label: "En difficulté", why: `${serie} (seuil : ${c.badW} ou moins).` };
  if (c.badLp > 0 && lp != null && lp <= -c.badLp) return { k: "ko", label: "En difficulté", why: `${lpTxt} (seuil : −${c.badLp}).` };
  if (enough && w >= c.goodW) return { k: "ok", label: "En forme", why: `${serie} (seuil : ${c.goodW} ou plus).` };
  if (c.goodLp > 0 && lp != null && lp >= c.goodLp) return { k: "ok", label: "En forme", why: `${lpTxt} (seuil : +${c.goodLp}).` };
  return { k: "", label: "", why: enough ? serie : `Moins de ${c.minGames} parties récentes : pas assez pour juger.` };
}

// ------------------------------------------------------------------ champions à jouer cette semaine
/** Games à atteindre par champion, par défaut. */
export const CHAMP_GOAL_N = 5;
/**
 * Files comptées : parties classées (solo/duo, flex) et normales sur la Faille de l'invocateur (draft, blind,
 * partie rapide, Swiftplay) et Clash. Pas d'ARAM, d'Arena, de modes temporaires (URF, Un pour tous…), de parties
 * contre l'IA ni de parties personnalisées : ce n'est pas du travail de champion en conditions réelles.
 */
export const GOAL_QUEUES: Record<number, string> = {
  420: "Solo/Duo", 440: "Flex", 400: "Normale (draft)", 430: "Normale (blind)", 490: "Partie rapide", 480: "Swiftplay", 700: "Clash",
};
/** Partie de la semaine lue pour l'objectif (champion : nom Riot, ex. « MonkeyKing »). `acc` : compte Riot. */
export interface WeekLiteGame { id: string; at: number; q: number; c: string; acc?: string }

const WEEK_MS = 7 * DAY;
/** Semaine (lundi → dimanche) qui contient `d`, à l'heure de l'appareil : lundi AAAA-MM-JJ et lundi 0 h (ms). */
export function weekOf(d = new Date()): { week: string; start: number; end: number } {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  // Fin : lundi suivant 0 h (calculé par date, pas + 7 jours, à cause des changements d'heure).
  const end = new Date(m.getFullYear(), m.getMonth(), m.getDate() + 7).getTime();
  return { week: isoD(m), start: m.getTime(), end };
}
/** Objectif champions en cours d'un joueur (semaine qui contient `now`). */
export function currentChampGoal(S: TeamState, pid: string, now = Date.now()): ChampGoal | undefined {
  return (S.champGoals || []).find((g) => g.pid === pid && g.champs.length && g.start <= now && now < g.start + WEEK_MS);
}

/** Même champion, que le nom soit celui de l'appli (« Wukong ») ou celui de Riot (« MonkeyKing »). */
const champKey = (c: string) => norm(chId(c));

export interface ChampGoalRow { c: string; n: number; have: number; done: boolean; byQ: Record<string, number> }
/**
 * Progression de l'objectif : games jouées sur chaque champion dans la semaine de l'objectif, tous comptes confondus,
 * seulement dans les files retenues (GOAL_QUEUES). Une partie vue sur deux comptes n'est comptée qu'une fois.
 */
export function champGoalProgress(goal: ChampGoal, games: WeekLiteGame[]) {
  const end = goal.start + WEEK_MS;
  const seen = new Set<string>();
  const kept = games.filter((g) => {
    if (seen.has(g.id) || !GOAL_QUEUES[g.q] || g.at < goal.start || g.at >= end || !g.c) return false;
    seen.add(g.id);
    return true;
  });
  const rows: ChampGoalRow[] = goal.champs.map(({ c, n }) => {
    const k = champKey(c);
    const mine = kept.filter((g) => champKey(g.c) === k);
    const byQ: Record<string, number> = {};
    mine.forEach((g) => { byQ[GOAL_QUEUES[g.q]] = (byQ[GOAL_QUEUES[g.q]] || 0) + 1; });
    return { c, n, have: mine.length, done: mine.length >= n, byQ };
  });
  const done = rows.filter((r) => r.done).length;
  return { rows, done, total: rows.length, all: rows.length > 0 && done === rows.length };
}
