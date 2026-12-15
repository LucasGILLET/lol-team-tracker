/** Tests de l'espace coach : liste « À faire » et bilan des objectifs. */
import { describe, expect, it } from "vitest";
import {
  champGoalProgress, currentChampGoal, FORM_DEFAULT, goalStats, moodOf, plannedTodos, rosterTodos, seriesTodos, weekOf, type WeekLiteGame,
} from "../src/lib/coach";
import type { ChampGoal } from "../src/lib/types";
import { game, series, state } from "./fixtures";

const NOW = new Date("2026-12-10T12:00:00").getTime();

describe("seriesTodos", () => {
  it("demande le bilan, le MVP et la draft d'une série récente", () => {
    const s = series("a", "2026-12-08", [game({ mvp: "p0", draft: { s: ["Aatrox"] } }), game()], { goal: "Jouer drakes" });
    const [t] = seriesTodos(state([s]), NOW);
    expect(t.kind).toBe("series");
    expect(t.tags.map((x) => x.k)).toEqual(["bilan", "mvp", "draft"]);
    expect(t.tags[2].label).toBe("Draft · 1 game");
    expect(t.kind === "series" && t.game).toBe(1); // première game sans MVP
  });
  it("ne relance plus pour une série complète ou trop ancienne", () => {
    const done = series("a", "2026-12-08", [game({ mvp: "p0", draft: { s: ["Aatrox"] } })], { goal: "g", goalOk: "yes" });
    const old = series("b", "2026-10-01", [game()], { goal: "g" });
    expect(seriesTodos(state([done, old]), NOW)).toEqual([]);
  });
  it("ne demande plus de revue VOD", () => {
    const s = series("a", "2026-12-08", [game({ mvp: "p0", draft: { s: ["Aatrox"] } })]);
    expect(seriesTodos(state([s]), NOW)).toEqual([]);
  });
});

describe("plannedTodos et rosterTodos", () => {
  it("signale un scrim à venir sans objectif ni op.gg", () => {
    const S = state([]);
    S.planned = [
      { id: "x", kind: "scrim", date: "2026-12-12", time: "20:00", opp: "Alpha", opgg: "", fmt: 3, comp: "", phase: "", notes: "", goal: "" },
      { id: "y", kind: "scrim", date: "2026-12-01", time: "20:00", opp: "Passé", opgg: "", fmt: 3, comp: "", phase: "", notes: "", goal: "" },
    ];
    const t = plannedTodos(S, NOW);
    expect(t.length).toBe(1);
    expect(t[0].tags.map((x) => x.k)).toEqual(["objectif", "opgg"]);
  });
  it("liste les joueurs sans dispos et sans Riot ID", () => {
    const S = state([]);
    const r = rosterTodos(S, S.players);
    expect(r.noAvail.length).toBe(5);
    expect(r.noRiot.length).toBe(5);
  });
});

describe("goalStats", () => {
  it("compte atteint = 1 et en partie = 0,5", () => {
    const S = state([
      series("a", "2026-12-01", [game()], { goal: "g", goalOk: "yes" }),
      series("b", "2026-12-02", [game()], { goal: "g", goalOk: "partial" }),
      series("c", "2026-12-03", [game()], { goal: "g", goalOk: "no" }),
      series("d", "2026-12-04", [game()], { goal: "g" }),
    ]);
    const g = goalStats(S);
    expect(g.evaluated).toBe(3);
    expect(g.rate).toBe(50);
    expect(g.recent[0].id).toBe("d");
  });
});

describe("moodOf", () => {
  const W = (w: number, n = 10) => Array.from({ length: n }, (_, i) => i < w);
  it("suit les seuils par défaut", () => {
    expect(moodOf(W(7), null, 1, FORM_DEFAULT).k).toBe("ok");
    expect(moodOf(W(3), null, 1, FORM_DEFAULT).k).toBe("ko");
    expect(moodOf(W(5), null, 1, FORM_DEFAULT).k).toBe("");
    expect(moodOf(W(5), -80, 1, FORM_DEFAULT).k).toBe("ko");
    expect(moodOf(W(5), 70, 1, FORM_DEFAULT).k).toBe("ok");
    expect(moodOf(W(9), 70, 8, FORM_DEFAULT).label).toBe("Inactif depuis 8 j");
  });
  it("ne juge pas la série avec trop peu de parties", () => {
    expect(moodOf(W(0, 4), null, 1, FORM_DEFAULT).k).toBe("");
  });
  it("applique les réglages du coach", () => {
    const c = { ...FORM_DEFAULT, n: 5, minGames: 5, goodW: 4, badW: 1, goodLp: 0, badLp: 0 };
    expect(moodOf(W(4), null, 1, c).k).toBe("ok"); // 4 sur les 5 dernières
    expect(moodOf(W(5), -200, 1, c).k).toBe("ok"); // LP ignorés
  });
});

describe("champions de la semaine", () => {
  const mon = new Date("2026-12-14T00:00:00").getTime();
  const at = (d: string) => new Date(d).getTime();
  const goal: ChampGoal = { pid: "p0", week: "2026-12-14", start: mon, champs: [{ c: "Ahri", n: 3 }, { c: "Wukong", n: 2 }, { c: "Kai'Sa", n: 5 }] };
  let id = 0;
  const g = (c: string, d: string, q = 420, acc = "Main#EUW"): WeekLiteGame => ({ id: "EUW1_" + ++id, at: at(d), q, c, acc });

  it("trouve la semaine du lundi au dimanche (heure de l'appareil)", () => {
    expect(weekOf(new Date("2026-12-16T15:00:00"))).toMatchObject({ week: "2026-12-14", start: mon });
    expect(weekOf(new Date("2026-12-14T00:00:00")).week).toBe("2026-12-14");
    expect(weekOf(new Date("2026-12-20T23:59:00")).week).toBe("2026-12-14");
    expect(weekOf(new Date("2026-12-21T00:00:00")).week).toBe("2026-12-21");
    expect(weekOf(new Date("2026-12-16T15:00:00")).end).toBe(at("2026-12-21T00:00:00"));
  });

  it("ne garde que l'objectif de la semaine en cours", () => {
    const S = state([]);
    S.champGoals = [{ ...goal, week: "2026-12-07", start: at("2026-12-07T00:00:00") }, goal, { ...goal, pid: "p1", champs: [] }];
    expect(currentChampGoal(S, "p0", at("2026-12-16T12:00:00"))?.week).toBe("2026-12-14");
    expect(currentChampGoal(S, "p0", at("2026-12-10T12:00:00"))?.week).toBe("2026-12-07");
    expect(currentChampGoal(S, "p0", at("2026-12-22T12:00:00"))).toBeUndefined();
    expect(currentChampGoal(S, "p1", at("2026-12-16T12:00:00"))).toBeUndefined(); // liste vide = pas d'objectif
  });

  it("compte seulement les parties de la semaine", () => {
    const p = champGoalProgress(goal, [
      g("Ahri", "2026-12-13T23:59:00"), // dimanche d'avant
      g("Ahri", "2026-12-14T00:00:00"),
      g("Ahri", "2026-12-20T23:59:00"),
      g("Ahri", "2026-12-21T00:00:00"), // lundi d'après
    ]);
    expect(p.rows[0]).toMatchObject({ c: "Ahri", n: 3, have: 2, done: false });
  });

  it("additionne tous les comptes, sans compter deux fois la même partie", () => {
    const a = g("Ahri", "2026-12-15T20:00:00");
    const p = champGoalProgress(goal, [
      a, { ...a, acc: "Smurf#EUW" },
      g("Ahri", "2026-12-15T21:00:00", 420, "Smurf#EUW"),
      g("Ahri", "2026-12-16T21:00:00", 440, "Autre#EUW"),
    ]);
    expect(p.rows[0]).toMatchObject({ have: 3, done: true });
    expect(p.done).toBe(1);
  });

  it("compte classées et normales, pas l'ARAM ni les modes spéciaux", () => {
    const p = champGoalProgress(goal, [
      g("Ahri", "2026-12-15T10:00:00", 420), g("Ahri", "2026-12-15T11:00:00", 440), g("Ahri", "2026-12-15T12:00:00", 400),
      g("Ahri", "2026-12-15T13:00:00", 430), g("Ahri", "2026-12-15T14:00:00", 490), g("Ahri", "2026-12-15T15:00:00", 480),
      g("Ahri", "2026-12-15T16:00:00", 450), // ARAM
      g("Ahri", "2026-12-15T17:00:00", 1700), // Arena
      g("Ahri", "2026-12-15T18:00:00", 900), // URF
      g("Ahri", "2026-12-15T19:00:00", 870), // contre l'IA
      g("Ahri", "2026-12-15T20:00:00", 0), // personnalisée
    ]);
    expect(p.rows[0].have).toBe(6);
    expect(p.rows[0].byQ).toEqual({ "Solo/Duo": 1, Flex: 1, "Normale (draft)": 1, "Normale (blind)": 1, "Partie rapide": 1, Swiftplay: 1 });
  });

  it("reconnaît les noms Riot des champions (MonkeyKing = Wukong, Kaisa = Kai'Sa)", () => {
    const p = champGoalProgress(goal, [
      g("MonkeyKing", "2026-12-15T10:00:00"), g("MonkeyKing", "2026-12-15T11:00:00", 400),
      ...Array.from({ length: 5 }, (_, i) => g("Kaisa", `2026-12-1${5 + (i % 2)}T1${i}:00:00`, 430)),
      g("Ahri", "2026-12-15T12:00:00"), g("Ahri", "2026-12-15T13:00:00"), g("Ahri", "2026-12-15T14:00:00"),
    ]);
    expect(p.rows.map((r) => [r.c, r.have, r.done])).toEqual([["Ahri", 3, true], ["Wukong", 2, true], ["Kai'Sa", 5, true]]);
    expect(p.all).toBe(true);
  });
});
