/** Objectifs de l'équipe, calculés depuis le déroulé des games (événements) et l'or minute par minute. */
import { goldLead } from "./gold";
import type { Game } from "./types";

export interface ObjRow {
  key: string;
  label: string;
  /** Games où l'info existe. */
  n: number;
  /** Games où nous l'avons eu. */
  us: number;
  /** Victoires quand nous l'avons eu / quand l'adversaire l'a eu. */
  wUs: number;
  wThem: number;
}

/** Qui a eu l'objectif : true = nous, false = l'adversaire, null = personne ou pas de déroulé. */
type Who = (g: Game) => boolean | null;

const first = (k: string): Who => (g) => {
  const e = (g.events || []).filter((x) => x.k === k).sort((a, b) => a.t - b.t)[0];
  return e ? e.us : null;
};
/** Larves : l'équipe qui en a pris le plus (égalité : personne). */
const grubs: Who = (g) => {
  const l = (g.events || []).filter((x) => x.k === "grubs");
  const us = l.filter((x) => x.us).length, them = l.length - us;
  return us === them ? null : us > them;
};

export const OBJECTIVES: { key: string; label: string; who: Who }[] = [
  { key: "fb", label: "Premier sang", who: first("kill") },
  { key: "fd", label: "Premier dragon", who: first("dragon") },
  { key: "grubs", label: "Plus de larves", who: grubs },
  { key: "herald", label: "Héraut", who: first("herald") },
  { key: "ft", label: "Première tourelle", who: first("tower") },
  { key: "fbaron", label: "Premier Baron", who: first("baron") },
];

export function objectiveRows(games: Game[]): ObjRow[] {
  const withEv = games.filter((g) => (g.events || []).length > 0);
  return OBJECTIVES.map(({ key, label, who }) => {
    const r: ObjRow = { key, label, n: 0, us: 0, wUs: 0, wThem: 0 };
    withEv.forEach((g) => {
      const w = who(g);
      if (w == null) return;
      r.n++;
      if (w) { r.us++; if (g.win) r.wUs++; } else if (g.win) r.wThem++;
    });
    return r;
  });
}

export interface LeadAt { m: number; n: number; avg: number; ahead: number; wAhead: number; behind: number; wBehind: number }

/** Écart d'or moyen de l'équipe à 10, 15 et 20 minutes, et le winrate selon qu'on mène ou pas à ce moment. */
export function leadAt(games: Game[], minutes = [10, 15, 20]): LeadAt[] {
  const leads = games.map((g) => ({ g, l: goldLead(g) })).filter((x) => x.l);
  return minutes.map((m) => {
    const r: LeadAt = { m, n: 0, avg: 0, ahead: 0, wAhead: 0, behind: 0, wBehind: 0 };
    let sum = 0;
    leads.forEach(({ g, l }) => {
      const p = l!.find((x) => x.m === m);
      if (!p) return;
      r.n++; sum += p.d;
      if (p.d > 0) { r.ahead++; if (g.win) r.wAhead++; } else if (p.d < 0) { r.behind++; if (g.win) r.wBehind++; }
    });
    r.avg = r.n ? sum / r.n : 0;
    return r;
  });
}
