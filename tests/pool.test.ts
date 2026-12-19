import { describe, expect, it } from "vitest";
import {
  afterBans, banPlan, banTargets, comparePools, habitualBans, metaBans, mostBannedSafe, normPool, normTier, oppBans, placeIn, poolAlerts, safeChamps, shiftIn,
} from "../src/lib/pool";
import { readPool } from "../server/validation";
import type { PoolEntry } from "../src/lib/types";
import { game, series, state } from "./fixtures";

const P = (champ: string, tier: PoolEntry["tier"]): PoolEntry => ({ champ, tier });

describe("conversion des anciens niveaux", () => {
  it("confort devient A, apprentissage devient C, à éviter reste", () => {
    expect(normTier("confort")).toBe("A");
    expect(normTier("apprentissage")).toBe("C");
    expect(normTier("eviter")).toBe("eviter");
    expect(normTier("S")).toBe("S");
    expect(normTier("Z")).toBeNull();
    expect(normTier(undefined)).toBeNull();
  });
  it("convertit un pool mélangé et ignore ce qui est illisible (client)", () => {
    const old = [{ champ: "Ahri", tier: "confort", note: "blind" }, { champ: "Zed", tier: "apprentissage" }, { champ: "Lux", tier: "B" }, { champ: "", tier: "A" }, { champ: "Yasuo", tier: "nul" }, null];
    expect(normPool(old)).toEqual([{ champ: "Ahri", tier: "A", note: "blind" }, { champ: "Zed", tier: "C" }, { champ: "Lux", tier: "B" }]);
    expect(normPool("pas une liste")).toEqual([]);
  });
  it("convertit à la lecture en base (serveur)", () => {
    expect(readPool([{ champ: "Ahri", tier: "confort" }, { champ: "Zed", tier: "apprentissage", note: "x" }, { champ: "Lux", tier: "S" }, { champ: "Bad", tier: "?" }]))
      .toEqual([{ champ: "Ahri", tier: "A", note: "" }, { champ: "Zed", tier: "C", note: "x" }, { champ: "Lux", tier: "S", note: "" }]);
    expect(readPool(null)).toEqual([]);
  });
  it("les champions sûrs sont S puis A (l'ancien confort)", () => {
    expect(safeChamps(normPool([{ champ: "A1", tier: "confort" }, { champ: "S1", tier: "S" }, { champ: "B1", tier: "B" }]))).toEqual(["S1", "A1"]);
  });
});

describe("ordre dans la tier list", () => {
  const pool = [P("Ahri", "S"), P("Orianna", "A"), P("Syndra", "A"), P("Zed", "eviter")];
  it("place un champion avant un autre de la même rangée", () => {
    expect(placeIn(pool, "Syndra", "A", "Orianna").map((e) => e.champ)).toEqual(["Ahri", "Syndra", "Orianna", "Zed"]);
  });
  it("ajoute en fin de rangée et garde la note", () => {
    const r = placeIn([...pool.slice(0, 3), { champ: "Zed", tier: "eviter", note: "non" }], "Zed", "A");
    expect(r.map((e) => e.champ)).toEqual(["Ahri", "Orianna", "Syndra", "Zed"]);
    expect(r[3]).toEqual({ champ: "Zed", tier: "A", note: "non" });
    expect(placeIn(pool, "Lux", "B").at(-1)).toEqual({ champ: "Lux", tier: "B" });
  });
  it("décale dans la rangée sans sortir de la rangée", () => {
    expect(shiftIn(pool, "Syndra", -1).map((e) => e.champ)).toEqual(["Ahri", "Syndra", "Orianna", "Zed"]);
    expect(shiftIn(pool, "Orianna", -1)).toBe(pool);
  });
});

describe("repères à revoir", () => {
  it("signale un S/A abandonné ou perdant, et un B très bon en soloQ", () => {
    expect(poolAlerts("S", { last: 30 })[0].to).toBe("B");
    expect(poolAlerts("A", { sc: { n: 5, w: 1 }, last: 2 })[0].text).toMatch(/20 %/);
    expect(poolAlerts("B", { sq: { n: 12, w: 8 } })[0].to).toBe("A");
    expect(poolAlerts("A", { sc: { n: 5, w: 3 }, last: 2 })).toEqual([]);
  });
});

const TEAM = [
  { id: "top", name: "Brann", role: "Top", pool: [P("Aatrox", "S"), P("K'Sante", "A"), P("Gragas", "B")] },
  { id: "jgl", name: "Kaze", role: "Jungle", pool: [P("Vi", "S"), P("Sejuani", "A"), P("Maokai", "A"), P("Gragas", "B"), P("Shaco", "eviter")] },
  { id: "mid", name: "Ilyo", role: "Mid", pool: [{ champ: "Orianna", tier: "confort" }, { champ: "Ahri", tier: "confort" }, { champ: "Syndra", tier: "confort" }, { champ: "Hwei", tier: "apprentissage" }] },
];

describe("simulateur de bans", () => {
  it("calcule ce qui reste en S/A et en B après les bans (anciens niveaux compris)", () => {
    const r = afterBans(TEAM as never, ["Aatrox", "ksante", "Vi"]);
    expect(r[0].safeLeft).toEqual([]);
    expect(r[0].bLeft.map((e) => e.champ)).toEqual(["Gragas"]);
    expect(r[0].status).toBe("danger");
    expect(r[1].safeLeft.map((e) => e.champ)).toEqual(["Sejuani", "Maokai"]);
    expect(r[1].status).toBe("warn");
    expect(r[2].safe.map((e) => e.champ)).toEqual(["Orianna", "Ahri", "Syndra"]);
    expect(r[2].status).toBe("ok");
  });
  it("donne les cibles de ban : le pool sûr le plus court d'abord", () => {
    const t = banTargets(TEAM as never);
    expect(t.map((x) => [x.name, x.n])).toEqual([["Brann", 2], ["Kaze", 3], ["Ilyo", 3]]);
    expect(t[0].sig).toEqual(["Aatrox"]);
  });
  it("résume la draft : poste vidé, poste fragile, flex", () => {
    const plan = banPlan(afterBans(TEAM as never, ["Aatrox", "K'Sante", "Vi"]));
    expect(plan[0]).toMatchObject({ level: "ko" });
    expect(plan[0].text).toMatch(/^Top \(Brann\) : plus aucun champion sûr.*Gragas/);
    expect(plan.some((x) => x.level === "may" && x.text.startsWith("Jungle"))).toBe(true);
    expect(plan.some((x) => x.text.includes("Gragas (Top / Jungle)"))).toBe(true);
    expect(banPlan(afterBans(TEAM.slice(2) as never, []))[0].text).toMatch(/confortable/);
  });
});

describe("bans types", () => {
  const S = state([
    series("a", "2026-12-01", [game({ bt: "Aatrox, Vi, Ahri" }), game({ bt: "Aatrox, Lux" })], { opp: "Nova" }),
    series("b", "2026-12-02", [game({ bt: "Vi" })], { opp: "Autre" }),
  ]);
  it("compte les bans adverses contre nous", () => {
    const h = habitualBans(S, 90, new Date("2026-12-10"));
    expect(h.games).toBe(3);
    expect(h.list.slice(0, 2)).toEqual([{ c: "Aatrox", n: 2 }, { c: "Vi", n: 2 }]);
  });
  it("filtre par adversaire", () => {
    expect(oppBans(S, " nova ").list.map((x) => x.c)).toEqual(["Aatrox", "Ahri", "Lux", "Vi"]);
    expect(oppBans(S, "Inconnu").games).toBe(0);
  });
  it("lit la méta pro et retrouve le champion sûr le plus banni", () => {
    expect(metaBans({ games: 10, champs: { Azir: { b: 7 }, Vi: { b: 2 }, Lux: { b: 0 } } }).map((x) => x.c)).toEqual(["Azir", "Vi"]);
    expect(metaBans(null)).toEqual([]);
    const m = mostBannedSafe(TEAM as never, habitualBans(S, 90, new Date("2026-12-10")));
    expect(m).toMatchObject({ c: "Aatrox", n: 2, games: 3 });
    expect(m?.player.name).toBe("Brann");
  });
});

describe("comparePools", () => {
  it("range chaque champion : à travailler, au niveau, à laisser de côté", () => {
    const e = (champ: string, tier: PoolEntry["tier"], note = "") => ({ champ, tier, note });
    const mine = [e("Ahri", "B"), e("Azir", "S"), e("Zed", "A"), e("Yone", "C"), e("Lux", "S")];
    const want = [e("Ahri", "S", "à jouer en blind"), e("Azir", "A"), e("Orianna", "B"), e("Yone", "eviter"), e("Lux", "S")];
    const r = comparePools(mine, want);
    expect(r.work.map((x) => [x.champ, x.me, x.want])).toEqual([["Ahri", "B", "S"], ["Orianna", undefined, "B"]]);
    expect(r.work[0].note).toBe("à jouer en blind");
    expect(r.ok.map((x) => x.champ)).toEqual(["Lux", "Azir"]); // rangés selon la tier list du coach
    expect(r.drop.map((x) => x.champ)).toEqual(["Yone", "Zed"]);
  });
});
