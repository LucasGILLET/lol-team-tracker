/** Filtres de la page Stats : type de série, période, patch et adversaire. */
import { spch } from "./format";
import type { Series, TeamState } from "./types";

export type Kind = "scrim" | "tournoi" | "all";
export interface StatsFilter { kind: Kind; days: number; patch: string; opp: string }

export const NO_FILTER: StatsFilter = { kind: "scrim", days: 0, patch: "", opp: "" };
export const PERIODS: [number, string][] = [[0, "Depuis le début"], [14, "2 dernières semaines"], [30, "30 derniers jours"], [90, "3 derniers mois"]];

/** Séries du type choisi (avant les autres filtres) : sert aussi à remplir les listes de patchs et d'adversaires. */
export const ofKind = (S: TeamState, kind: Kind): Series[] =>
  kind === "scrim" ? S.scrims : kind === "tournoi" ? S.tournois : [...S.scrims, ...S.tournois];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Données filtrées, avec la même forme que l'état complet : toutes les séries retenues
 * sont mises dans `scrims` (et `tournois` vidé), pour que chaque carte de la page les lise de la même façon.
 */
export function applyFilter(S: TeamState, f: StatsFilter, today = new Date()): TeamState {
  const from = f.days ? iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - f.days)) : "";
  const keep = ofKind(S, f.kind).filter((s) =>
    (!from || s.date >= from) && (!f.patch || spch(s).includes(f.patch)) && (!f.opp || s.opp === f.opp));
  return { ...S, scrims: keep, tournois: [] };
}

export const isFiltered = (f: StatsFilter) => f.days > 0 || !!f.patch || !!f.opp;

/** Mot pour les chiffres clés selon le type choisi. */
export const kindWord = (k: Kind) => (k === "scrim" ? "Scrims" : k === "tournoi" ? "Matchs" : "Séries");
