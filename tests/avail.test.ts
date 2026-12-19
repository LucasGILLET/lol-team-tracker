/** Tests des disponibilités : créneaux selon le jour, clés, semaine type, meilleur créneau, anciennes clés ignorées. */
import { describe, expect, it } from "vitest";
import { availAt, bestSlot, dayKey, dowOf, hasAvailSoon, mondayOf, slotCount, slotsOn, tplKey, weekDates } from "../src/lib/avail";
import { isoD } from "../src/lib/format";
import { ALL_SLOTS, hasSlot, isAvailKey, slotsFor } from "../src/lib/slots";
import { PIDS, state } from "./fixtures";

// Lundi 14 décembre 2026 → dimanche 20 décembre 2026
const MON = "2026-12-14", FRI = "2026-12-18", SAT = "2026-12-19", SUN = "2026-12-20";
const at = (d: string) => new Date(d + "T12:00:00");

describe("créneaux", () => {
  it("deux créneaux du soir en semaine, plus 15h le week-end", () => {
    for (let di = 0; di < 5; di++) expect(slotsFor(di).map((s) => s.id)).toEqual(["2030", "2100"]);
    for (const di of [5, 6]) expect(slotsFor(di).map((s) => s.id)).toEqual(["1500", "2030", "2100"]);
    expect(ALL_SLOTS.map((s) => s.label)).toEqual(["15h–18h", "20h30–23h", "21h–23h30"]);
    expect(hasSlot(2, "1500")).toBe(false);
    expect(hasSlot(6, "1500")).toBe(true);
    expect(dowOf(MON)).toBe(0);
    expect(dowOf(SUN)).toBe(6);
    expect(slotsOn(FRI)).toHaveLength(2);
    expect(slotsOn(SAT)).toHaveLength(3);
  });

  it("valide les clés selon le jour, refuse les anciennes clés numérotées", () => {
    expect(isAvailKey(tplKey(1, "2030"))).toBe(true);
    expect(isAvailKey(tplKey(5, "1500"))).toBe(true);
    expect(isAvailKey(tplKey(1, "1500"))).toBe(false); // pas de 15h en semaine
    expect(isAvailKey(dayKey(SAT, "1500"))).toBe(true);
    expect(isAvailKey(dayKey(MON, "1500"))).toBe(false);
    expect(isAvailKey(dayKey(MON, "2100"))).toBe(true);
    // Anciennes clés : index 0 à 2
    for (const k of ["1-2", "0-0", "6-1", "2026-12-14-0", "2026-12-19-2"]) expect(isAvailKey(k)).toBe(false);
    // Créneau inconnu, date impossible, jour hors semaine
    for (const k of ["1-1800", "2026-02-30-2030", "7-2030", "", "x-2030"]) expect(isAvailKey(k)).toBe(false);
  });
});

describe("dispos", () => {
  it("le réglage d'une date l'emporte sur la semaine type", () => {
    const S = state([]);
    S.avail = { p0: { [tplKey(0, "2030")]: 1, [dayKey(MON, "2030")]: 3 } };
    expect(availAt(S, "p0", MON, "2030")).toEqual({ v: 3, own: true });
    expect(availAt(S, "p0", "2026-12-21", "2030")).toEqual({ v: 1, own: false }); // lundi suivant : semaine type
    expect(availAt(S, "p0", MON, "2100")).toEqual({ v: 0, own: false });
  });

  it("ignore les anciennes clés sans planter", () => {
    const S = state([]);
    // Données d'avant : créneaux 0/1/2 (18h, 20h, 22h), semaine type et dates précises
    S.avail = { p0: { "0-0": 1, "0-1": 1, "5-2": 2, [`${MON}-1`]: 1, [`${SAT}-0`]: 1 } };
    for (const d of [MON, SAT]) for (const s of slotsOn(d)) expect(availAt(S, "p0", d, s.id).v).toBe(0);
    expect(hasAvailSoon(S, "p0", 7, at(MON))).toBe(false);
    expect(bestSlot(S, S.players, 14, new Set(), at(MON))).toBeNull();
  });

  it("ne compte pas 15h en semaine, même si une clé traîne", () => {
    const S = state([]);
    S.avail = { p0: { [tplKey(0, "1500")]: 1 } };
    expect(hasAvailSoon(S, "p0", 5, at(MON))).toBe(false);
    S.avail.p0[tplKey(5, "1500")] = 1;
    expect(hasAvailSoon(S, "p0", 7, at(MON))).toBe(true);
  });

  it("compte qui est dispo sur un créneau", () => {
    const S = state([]);
    S.avail = { p0: { [tplKey(0, "2100")]: 1 }, p1: { [tplKey(0, "2100")]: 2 }, p2: { [tplKey(0, "2100")]: 3 } };
    const c = slotCount(S, S.players, MON, "2100");
    expect(c.v).toEqual([1, 2, 3, 0, 0]);
    expect([c.ok, c.may, c.sc]).toEqual([1, 1, 1.5]);
  });

  it("propose le meilleur créneau, le plus tôt en cas d'égalité, hors jours de match", () => {
    const S = state([]);
    // Tout le monde dès 21h le mardi ; trois joueurs dès 20h30 ; le samedi 15h, tout le monde aussi.
    S.avail = Object.fromEntries(PIDS.map((p, i) => [p, {
      [tplKey(1, "2100")]: 1, ...(i < 3 ? { [tplKey(1, "2030")]: 1 } : {}), [tplKey(5, "1500")]: 1,
    }]));
    const b = bestSlot(S, S.players, 14, new Set(), at(MON))!;
    expect([b.date, b.slot.id, b.c.ok]).toEqual(["2026-12-15", "2100", 5]);
    // Mardi pris par un match : le samedi 15h
    const b2 = bestSlot(S, S.players, 7, new Set(["2026-12-15"]), at(MON))!;
    expect([b2.date, b2.slot.id]).toEqual([SAT, "1500"]);
  });
});

describe("semaine du planning", () => {
  it("commence le lundi de la semaine en cours, même un samedi ou un dimanche", () => {
    expect(isoD(mondayOf(new Date(2026, 11, 19, 15)))).toBe("2026-12-14");
    expect(isoD(mondayOf(new Date(2026, 11, 20, 23)))).toBe("2026-12-14");
    expect(isoD(mondayOf(new Date(2026, 11, 14, 0)))).toBe("2026-12-14");
    expect(weekDates(mondayOf(new Date(2026, 11, 19), 1))).toEqual(
      ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
  });
});
