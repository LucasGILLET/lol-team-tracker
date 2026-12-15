import { describe, expect, it } from "vitest";
import { playableAt } from "../src/lib/champRoles";
import { CHAMPS } from "../src/lib/dd";

describe("champions jouables par poste", () => {
  it("n'utilise que des noms de la liste des champions", () => {
    for (const r of ["Top", "Jungle", "Mid", "ADC", "Support"]) {
      expect(playableAt(r).filter((c) => !CHAMPS.includes(c))).toEqual([]);
      expect(playableAt(r).length).toBeGreaterThan(25);
    }
  });
  it("un poste inconnu ne propose rien", () => expect(playableAt("")).toEqual([]));
});
