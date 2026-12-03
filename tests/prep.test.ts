import { describe, expect, it } from "vitest";
import { assignRoles, oneTrick, parsePlayers, priorities, rankLabel, rankValue, suggestBans, type Profile } from "../src/lib/prep";

const prof = (o: Partial<Profile>): Profile => ({
  riotId: "A#1", found: true, ranks: [], games: 0, wins: 0, roles: {}, champs: [], mastery: [], form: [], lastAt: 0, ...o,
});

describe("parsePlayers", () => {
  it("lit un lien multi op.gg", () => {
    const r = parsePlayers("https://op.gg/fr/lol/multisearch/euw?summoners=Foo%23EUW,Bar%20Baz%231234");
    expect(r).toEqual({ ids: ["Foo#EUW", "Bar Baz#1234"], region: "euw" });
  });
  it("lit une liste collée, avec Nom-TAG et doublons", () => {
    expect(parsePlayers("Foo #EUW\nBar-1234\nFoo#EUW").ids).toEqual(["Foo#EUW", "Bar#1234"]);
  });
});

describe("rangs", () => {
  it("affiche et compare", () => {
    const d2 = { queue: "solo" as const, tier: "DIAMOND", rank: "II", lp: 40, w: 1, l: 1 };
    const m = { queue: "solo" as const, tier: "MASTER", rank: "I", lp: 10, w: 1, l: 1 };
    expect(rankLabel(d2)).toBe("Diamant II · 40 LP");
    expect(rankLabel(m)).toBe("Maître · 10 LP");
    expect(rankValue(m)).toBeGreaterThan(rankValue(d2));
    expect(rankLabel()).toBe("Non classé");
  });
});

describe("assignRoles", () => {
  it("donne à chacun le poste qu'il joue, même dans le désordre", () => {
    const ps = [
      prof({ roles: { UTILITY: 10 } }), prof({ roles: { TOP: 8, MIDDLE: 2 } }), prof({ roles: { JUNGLE: 9 } }),
      prof({ roles: { BOTTOM: 7 } }), prof({ roles: { MIDDLE: 6, TOP: 4 } }), prof({ roles: { TOP: 3 } }),
    ];
    expect(assignRoles(ps)).toEqual(["Support", "Top", "Jungle", "ADC", "Mid", "Remplaçant"]);
  });
});

describe("picks et bans", () => {
  const p = prof({
    games: 10, wins: 7,
    champs: [{ c: "Ahri", n: 7, w: 6, k: 0, d: 0, a: 0 }, { c: "Zed", n: 2, w: 0, k: 0, d: 0, a: 0 }, { c: "Lux", n: 1, w: 1, k: 0, d: 0, a: 0 }],
    mastery: [{ id: 7, pts: 1_200_000, lvl: 50, last: 0 }, { id: 103, pts: 300_000, lvl: 30, last: 0 }],
  });
  const names: Record<number, string> = { 7: "LeBlanc", 103: "Ahri" };
  it("classe les picks prioritaires", () => {
    const pr = priorities(p, (k) => names[k]);
    expect(pr[0].c).toBe("Ahri");
    expect(pr[0].why).toContain("300 k pts de maîtrise");
    expect(pr.map((x) => x.c)).toContain("LeBlanc");
    expect(pr.map((x) => x.c)).not.toContain("Lux");
    expect(oneTrick(p)).toBe("Ahri");
  });
  it("garde le meilleur joueur par champion dans les bans", () => {
    const b = suggestBans([{ name: "a", prio: priorities(p, (k) => names[k]) }, { name: "b", prio: [{ c: "Ahri", n: 1, w: 0, why: "", score: 0.1 }] }]);
    expect(b.filter((x) => x.c === "Ahri")).toHaveLength(1);
    expect(b[0].who).toBe("a");
  });
});

import { buildMeta, contested } from "../src/lib/prep";
import { buildMeta as buildProMeta } from "../server/meta";
import { sampleIds } from "../server/riot";

describe("méta", () => {
  const row = (p1: string, p2: string, b1: string, b2: string, w = "1") =>
    ({ Patch: "26.23", "DateTime UTC": "2026-12-01 18:00:00", Team1Picks: p1, Team2Picks: p2, Team1Bans: b1, Team2Bans: b2, Winner: w });
  const pro = buildProMeta([
    row("Gnar,Vi,Ahri,Jinx,Lulu", "Jax,Lee Sin,Syndra,Ezreal,Nautilus", "Yunara,Azir,Rumble", "Zed,Sylas,Kalista"),
    row("Jax,Vi,Azir,Yunara,Rell", "Gnar,Nidalee,Ahri,Varus,Lulu", "Rumble,Zed,Sylas", "Jinx,Kalista,Vi", "2"),
    row("Ekko,Quinn,Sion,Lux,Pyke", "Ahri,Qiyana,Hwei,Caitlyn,Leona", "None,None,None,None,None", "None,None,None,None,None"),
  ]);
  it("compte picks, bans et postes des games pro avec draft", () => {
    expect(pro.games).toBe(2);
    expect(pro.champs.Vi).toEqual({ p: 2, b: 1, w: 1, r: [0, 2, 0, 0, 0] });
    expect(pro.champs.Yunara).toMatchObject({ p: 1, b: 1, r: [0, 0, 0, 1, 0] });
    expect(pro.champs.Lux).toBeUndefined();
  });
  it("mêle la méta pro et nos scrims", () => {
    const S = { scrims: [], tournois: [] };
    const { index } = buildMeta(pro, S);
    expect(index.get("vi")).toMatchObject({ pro: 1, pick: 1, role: "Jungle" });
    expect(index.get("yunara")!.role).toBe("ADC");
  });
  it("trouve les champions disputés", () => {
    const { index } = buildMeta(pro, { scrims: [], tournois: [] });
    const c = contested(
      [{ name: "Notre ADC", prio: [{ c: "Yunara", n: 20, w: 12, why: "", score: 1 }], comfort: ["Ahri"] }],
      [{ name: "Leur ADC", prio: [{ c: "Yunara", n: 30, w: 20, why: "", score: 2 }, { c: "Ezreal", n: 5, w: 2, why: "", score: 0.5 }] },
        { name: "Leur mid", prio: [{ c: "Ahri", n: 10, w: 5, why: "", score: 0.6 }] }],
      index);
    expect(c.map((x) => x.c)).toEqual(["Yunara", "Ahri"]);
    expect(c[0]).toMatchObject({ advice: "À bannir", us: { who: "Notre ADC" }, them: { who: "Leur ADC" } });
  });
});

describe("échantillon de parties", () => {
  it("garde les plus récentes et un échantillon stable du reste", () => {
    const ids = Array.from({ length: 250 }, (_, i) => `EUW1_${1000 - i}`);
    const s = sampleIds(ids, 80);
    expect(s).toHaveLength(80);
    expect(s.slice(0, 10)).toEqual(ids.slice(0, 10));
    // Deux nouvelles parties : l'échantillon change à peine (pas tout à relire)
    const s2 = sampleIds(["EUW1_1002", "EUW1_1001", ...ids], 80);
    expect(s2.filter((x) => !s.includes(x)).length).toBeLessThanOrEqual(4);
    expect(sampleIds(ids.slice(0, 50))).toHaveLength(50);
  });
});

describe("picks au poste du joueur", () => {
  const cs = (c: string, n: number, w: number) => ({ c, n, w, k: 0, d: 0, a: 0 });
  const sup = prof({
    games: 40, wins: 22, roles: { MIDDLE: 25, UTILITY: 15 },
    champs: [cs("Ahri", 20, 11), cs("Syndra", 5, 3), cs("Lulu", 10, 6), cs("Nautilus", 5, 2)],
    roleChamps: { MIDDLE: [cs("Ahri", 20, 11), cs("Syndra", 5, 3)], UTILITY: [cs("Lulu", 10, 6), cs("Nautilus", 5, 2)] },
    mastery: [{ id: 1, pts: 900000, lvl: 40, last: Date.now() }, { id: 2, pts: 500000, lvl: 30, last: Date.now() }, { id: 3, pts: 300000, lvl: 20, last: Date.now() }],
  });
  const names: Record<number, string> = { 1: "Yasuo", 2: "Thresh", 3: "Nautilus" };
  const pro = buildProMeta([
    { Patch: "26.23", "DateTime UTC": "2026-12-01", Team1Picks: "Gnar,Vi,Ahri,Jinx,Thresh", Team2Picks: "Jax,Lee Sin,Syndra,Ezreal,Lulu", Team1Bans: "A,B,C", Team2Bans: "D,E,F", Winner: "1" },
  ]);
  const { index } = buildMeta(pro, { scrims: [], tournois: [] });
  it("ne garde que les champions du poste (et la maîtrise qui s'y joue)", () => {
    const pr = priorities(sup, (k) => names[k], index, (c) => c, "Support");
    expect(pr.map((x) => x.c).sort()).toEqual(["Lulu", "Nautilus", "Thresh"]);
    expect(pr.find((x) => x.c === "Lulu")!.why).toContain("de ses games Support");
    expect(oneTrick(sup, "Support")).toBe("Lulu");
    expect(priorities(sup, (k) => names[k], index, (c) => c, "Mid").map((x) => x.c)).not.toContain("Lulu");
  });
});

import { mergeProfiles } from "../src/lib/prep";

describe("plusieurs comptes", () => {
  const cs = (c: string, n: number, w: number, last = 0) => ({ c, n, w, k: 0, d: 0, a: 0, last });
  it("additionne les parties et garde le meilleur rang", () => {
    const main = prof({ riotId: "Main#EUW", games: 10, wins: 6, total: 10, roles: { UTILITY: 10 }, lastAt: 100, form: [true],
      ranks: [{ queue: "solo", tier: "EMERALD", rank: "II", lp: 50, w: 1, l: 1 }],
      champs: [cs("Lulu", 6, 4, 90)], roleChamps: { UTILITY: [cs("Lulu", 6, 4, 90), cs("Nami", 4, 2, 50)] },
      mastery: [{ id: 117, pts: 100, lvl: 10, last: 1 }] });
    const alt = prof({ riotId: "Smurf#EUW", games: 5, wins: 4, total: 8, roles: { UTILITY: 5 }, lastAt: 200, form: [false, true],
      ranks: [{ queue: "solo", tier: "DIAMOND", rank: "IV", lp: 0, w: 1, l: 1 }],
      champs: [cs("Lulu", 5, 4, 200)], roleChamps: { UTILITY: [cs("Lulu", 5, 4, 200)] },
      mastery: [{ id: 117, pts: 50, lvl: 12, last: 9 }] });
    const m = mergeProfiles([main, alt])!;
    expect(m).toMatchObject({ riotId: "Main#EUW", games: 15, wins: 10, total: 18, roles: { UTILITY: 15 }, form: [false, true], lastAt: 200, accounts: ["Main#EUW", "Smurf#EUW"] });
    expect(m.ranks[0].tier).toBe("DIAMOND");
    expect(m.roleChamps!.UTILITY[0]).toMatchObject({ c: "Lulu", n: 11, w: 8, last: 200 });
    expect(m.mastery[0]).toMatchObject({ id: 117, pts: 150, lvl: 12 });
    expect(mergeProfiles([main, { ...alt, found: false }])).toBe(main);
  });
});
