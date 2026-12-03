/** Données d'exemple pour les tests : une équipe de 5 joueurs et des games simples. */
import type { Game, Pick, Series, TeamState } from "../src/lib/types";

export const PIDS = ["p0", "p1", "p2", "p3", "p4"];
const ROLES = ["Top", "Jungle", "Mid", "ADC", "Support"];

export function pick(pid: string, champ: string, o: Partial<Pick> = {}): Pick {
  return { pid, champ, k: 2, d: 2, a: 4, cs: 200, g: 10000, ...o };
}

/** Une game : nos 5 joueurs contre 5 adversaires, or par minute linéaire (nous gagnons `lead` d'or par minute en plus). */
export function game(o: Partial<Game> = {}, lead = 0): Game {
  const gf = (base: number) => Array.from({ length: 21 }, (_, m) => 500 + m * base);
  return {
    win: true, side: "Blue", dur: 20 * 60, bo: "Aatrox, Ahri", bt: "Zed, Lux",
    picks: PIDS.map((pid, i) => pick(pid, ["Gwen", "Wukong", "Orianna", "Jhin", "Rakan"][i], { gf: gf(400 + lead / 5) })),
    epicks: PIDS.map((pid, i) => pick(pid, ["Dr. Mundo", "Briar", "Ahri", "Ezreal", "Taric"][i], { gf: gf(400) })),
    events: [],
    ...o,
  };
}

export function series(id: string, date: string, games: Game[], o: Partial<Series> = {}): Series {
  return { id, kind: "scrim", date, opp: "Test", fmt: 3, patch: "16.23", side: "Blue", notes: "", comp: "", phase: "", games, ...o } as Series;
}

export function state(scrims: Series[], tournois: Series[] = []): TeamState {
  return {
    team: "Équipe test", region: "euw", logo: 0,
    players: PIDS.map((id, i) => ({ id, name: "Joueur " + (i + 1), role: ROLES[i], riotId: "", active: true })),
    avail: {}, scrims, tournois, planned: [],
  } as unknown as TeamState;
}
