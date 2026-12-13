/** Tests de l'espace coach : liste « À faire » et bilan des objectifs. */
import { describe, expect, it } from "vitest";
import { FORM_DEFAULT, goalStats, moodOf, plannedTodos, rosterTodos, seriesTodos } from "../src/lib/coach";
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
