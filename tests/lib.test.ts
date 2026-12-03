/** Tests des calculs de l'application (stats, draft, placement, or). */
import { describe, expect, it } from "vitest";
import { PLAYER_COLORS, playerColors } from "../src/lib/colors";
import { emptyDraft, fearlessBefore, ORDER, ourSide, prefill, stepsOf, toPlace } from "../src/lib/draft";
import { fD, fT, nf, res } from "../src/lib/format";
import { avgOf, fmtNum, METRICS } from "../src/lib/gameMetrics";
import { goldLead } from "../src/lib/gold";
import { goldIncomeShares, goldShareByPhase, kpByPhase } from "../src/lib/phases";
import { norm2, placement, zoneOf } from "../src/lib/position";
import { plRows } from "../src/lib/stats";
import { game, PIDS, pick, series, state } from "./fixtures";

describe("format", () => {
  it("formate les nombres, écarts et durées", () => {
    expect(nf(12345)).toBe("12 345"); // espace fine insécable
    expect(fD(1500)).toBe("+1 500");
    expect(fD(-20)).toBe("−20");
    expect(fD(0)).toBe("0");
    expect(fT(605)).toBe("10:05");
  });
  it("calcule le score d'une série", () => {
    const s = series("s", "2026-12-01", [game({ win: true }), game({ win: false }), game({ win: true })]);
    expect(res(s)).toMatchObject({ w: 2, l: 1, win: true });
  });
  it("fmtNum : virgule, espaces, signe", () => {
    expect(fmtNum(1234.5, 1)).toBe("1 234,5");
    expect(fmtNum(-3, 0, true)).toBe("−3");
    expect(fmtNum(3, 0, true)).toBe("+3");
  });
});

describe("draft", () => {
  it("suit l'ordre officiel : 10 bans et 10 picks, 5 par côté", () => {
    expect(ORDER).toHaveLength(20);
    expect(stepsOf("B", "pick")).toEqual([6, 9, 10, 17, 18]);
    expect(stepsOf("R", "pick")).toEqual([7, 8, 11, 16, 19]);
    expect(stepsOf("B", "ban")).toHaveLength(5);
  });
  it("préremplit nos bans et ceux de l'adversaire selon le côté", () => {
    const s = series("s", "2026-12-01", [game({ side: "Red" })]);
    const g = s.games[0];
    expect(ourSide(g, s)).toBe("R");
    const d = prefill(g, s);
    expect(d.s[stepsOf("R", "ban")[0]]).toBe("Aatrox");
    expect(d.s[stepsOf("B", "ban")[1]]).toBe("Lux");
  });
  it("liste les champions à placer et applique le fearless", () => {
    const s = series("s", "2026-12-01", [game(), game()]);
    const d = emptyDraft();
    d.s[6] = "Gwen";
    expect(toPlace(s.games[0], d).us).not.toContain("Gwen");
    expect(fearlessBefore(s, 1).has("Wukong")).toBe(true);
    expect(fearlessBefore(s, 0).size).toBe(0);
  });
});

describe("or", () => {
  it("calcule l'écart d'or minute par minute", () => {
    const l = goldLead(game({}, 500))!;
    expect(l).toHaveLength(21);
    expect(l[0].d).toBe(0);
    expect(l[20].d).toBe(20 * 500);
  });
  it("renvoie null si l'or adverse manque", () => {
    const g = game();
    g.epicks = g.epicks.map((p) => ({ ...p, gf: undefined }));
    expect(goldLead(g)).toBeNull();
  });
  it("répartit l'or de l'équipe : 20 % chacun à égalité", () => {
    const sh = goldShareByPhase(game());
    expect(sh.p0[0]).toBeCloseTo(0.2);
    const inc = goldIncomeShares(game());
    expect(inc[0].shares.reduce((t, s) => t + s.v, 0)).toBeCloseTo(1);
  });
  it("participation aux kills par phase (avec assistances)", () => {
    const g = game({ events: [
      { t: 120, k: "kill", us: true, a: "Wukong", b: "Briar", as: ["Gwen"] },
      { t: 300, k: "kill", us: true, a: "Jhin", b: "Ezreal", as: ["Rakan"] },
    ] });
    const kp = kpByPhase(g);
    expect(kp.p1[0]).toBeCloseTo(0.5);
    expect(kp.p0[0]).toBeCloseTo(0.5);
    expect(kp.p2[0]).toBe(0);
  });
});

describe("placement", () => {
  it("retourne la carte pour le côté rouge (notre base toujours en bas à gauche)", () => {
    expect(norm2(14000, 14000, "Red")[0]).toBeLessThan(0.1);
    expect(zoneOf(0.05, 0.05)).toBe("base");
    expect(zoneOf(0.05, 0.6)).toBe("top");
    expect(zoneOf(0.6, 0.05)).toBe("bot");
    expect(zoneOf(0.5, 0.5)).toBe("mid");
  });
  it("agrège les zones et la proximité d'un joueur", () => {
    // Le jungler (p1) passe toute la game au mid, à côté du mid (p2).
    const g = game();
    const mid = Array.from({ length: 10 }, () => [7400, 7500]).flat();
    g.picks[1] = { ...g.picks[1], pos: mid };
    g.picks[2] = { ...g.picks[2], pos: mid };
    const s = series("s", "2026-12-01", [g]);
    const a = placement([{ s, g }], "p1", "us", "all");
    expect(a.games).toBe(1);
    expect(a.zones.mid).toBe(1);
    expect(a.near.p2.n / a.near.p2.t).toBe(1);
  });
});

describe("chiffres d'un joueur sur une game", () => {
  it("compare à la moyenne de ses autres games", () => {
    const S = state([series("a", "2026-12-01", [game(), game()]), series("b", "2026-12-02", [game()])]);
    S.scrims[1].games[0].picks[0] = pick("p0", "Gwen", { k: 10, d: 0, a: 5 });
    const rows = plRows(S, "p0");
    expect(rows).toHaveLength(3);
    const kills = METRICS.find((m) => m.key === "k")!;
    const others = rows.filter((r) => r.s.id !== "b");
    expect(avgOf(others, kills)!.v).toBe(2);
    expect(kills.f(rows[0])).toBe(10); // la série la plus récente vient en premier
    const kp = METRICS.find((m) => m.key === "kp")!;
    expect(kp.f(rows[1])).toBeCloseTo(60); // (2 + 4) / 10 kills de l'équipe
  });
  it("calcule les valeurs du vis-à-vis de son côté", () => {
    const S = state([series("a", "2026-12-01", [game()])]);
    const r = plRows(S, PIDS[3])[0];
    const gpc = METRICS.find((m) => m.key === "gpc")!;
    expect(gpc.f(r)).toBeCloseTo(20);
    expect(gpc.opp!(r)).toBeCloseTo(20);
  });
});

describe("couleurs des joueurs", () => {
  it("suivent le poste, pas l'ordre du roster", () => {
    const pl = state([]).players;
    const a = playerColors(pl), b = playerColors([...pl].reverse());
    expect(a).toEqual(b);
    expect(a.p3).toBe(PLAYER_COLORS[3]); // ADC
  });
  it("donnent une autre couleur au remplaçant du même poste", () => {
    const pl = [...state([]).players, { id: "sub", name: "Remplaçant", role: "Mid", riotId: "", active: true }];
    const c = playerColors(pl);
    expect(c.p2).toBe(PLAYER_COLORS[2]);
    expect(c.sub).toBe(PLAYER_COLORS[5]);
  });
});

describe("filtres des stats", () => {
  it("filtrent par type, période, patch et adversaire", async () => {
    const { applyFilter, NO_FILTER } = await import("../src/lib/filters");
    const S = state(
      [series("a", "2026-11-01", [game()], { opp: "A", patch: "16.22" }), series("b", "2026-11-28", [game()], { opp: "B" })],
      [series("t", "2026-11-29", [game()], { kind: "tournoi", opp: "A" } as never)],
    );
    const today = new Date(2026, 11, 3);
    expect(applyFilter(S, NO_FILTER, today).scrims.map((s) => s.id)).toEqual(["a", "b"]);
    expect(applyFilter(S, { ...NO_FILTER, kind: "all", opp: "A" }, today).scrims.map((s) => s.id)).toEqual(["a", "t"]);
    expect(applyFilter(S, { ...NO_FILTER, days: 14 }, today).scrims.map((s) => s.id)).toEqual(["b"]);
    expect(applyFilter(S, { ...NO_FILTER, patch: "16.22" }, today).scrims.map((s) => s.id)).toEqual(["a"]);
    expect(applyFilter(S, { ...NO_FILTER, kind: "tournoi" }, today).tournois).toEqual([]);
  });
});

describe("objectifs", () => {
  it("compte qui prend les premiers objectifs et le winrate qui va avec", async () => {
    const { objectiveRows, leadAt } = await import("../src/lib/objectives");
    const g1 = game({ win: true, events: [
      { t: 100, k: "kill", us: true }, { t: 400, k: "dragon", us: false }, { t: 500, k: "dragon", us: true },
      { t: 300, k: "grubs", us: true }, { t: 310, k: "grubs", us: true }, { t: 320, k: "grubs", us: false },
    ] }, 300);
    const g2 = game({ win: false, events: [{ t: 90, k: "kill", us: false }] }, -200);
    const rows = Object.fromEntries(objectiveRows([g1, g2, game()]).map((r) => [r.key, r]));
    expect(rows.fb).toMatchObject({ n: 2, us: 1, wUs: 1, wThem: 0 });
    expect(rows.fd).toMatchObject({ n: 1, us: 0, wThem: 1 });
    expect(rows.grubs).toMatchObject({ n: 1, us: 1 });
    const l15 = leadAt([g1, g2]).find((l) => l.m === 15)!;
    expect(l15).toMatchObject({ n: 2, ahead: 1, wAhead: 1, behind: 1, wBehind: 0 });
    expect(l15.avg).toBe((15 * 300 - 15 * 200) / 2);
  });
});
