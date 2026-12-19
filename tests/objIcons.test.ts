import { describe, expect, it } from "vitest";
import { CDRAGON_ICONS, drakeKey, objIcon, objKind } from "../src/lib/objIcons";

describe("icônes des objectifs", () => {
  it("reconnaît les types d'événements du déroulé", () => {
    for (const k of ["kill", "dragon", "baron", "herald", "grubs", "atakhan", "tower", "inhib"]) expect(objKind(k)).toBe(k);
    expect(objKind("inconnu")).toBeNull();
  });

  it("donne l'icône du dragon selon son élément, quel que soit le nom utilisé", () => {
    expect(objIcon("dragon", "FIRE")).toMatchObject({ src: CDRAGON_ICONS + "dragon_infernal.png", label: "Dragon Infernal" });
    expect(objIcon("dragon", "WATER").src).toBe(CDRAGON_ICONS + "dragon_ocean.png");
    expect(objIcon("dragon", "AIR").src).toBe(CDRAGON_ICONS + "dragon_cloud.png");
    expect(objIcon("dragon", "EARTH").src).toBe(CDRAGON_ICONS + "dragon_mountain.png");
    expect(objIcon("dragon", "HEXTECH").src).toBe(CDRAGON_ICONS + "dragon_hextech.png");
    expect(objIcon("dragon", "CHEMTECH").src).toBe(CDRAGON_ICONS + "dragon_chemtech.png");
    expect(objIcon("dragon", "ELDER_DRAGON").label).toBe("Dragon Ancestral");
    expect(drakeKey("infernal")).toBe("FIRE");
    expect(drakeKey("chimique")).toBe("CHEMTECH");
    expect(drakeKey("ancien")).toBe("ELDER");
    expect(drakeKey("??")).toBe("");
  });

  it("retombe sur le dragon générique sans élément connu", () => {
    expect(objIcon("dragon")).toMatchObject({ src: CDRAGON_ICONS + "dragon.png", label: "Dragon" });
  });

  it("donne les autres objectifs, et pas d'image officielle pour un kill", () => {
    expect(objIcon("baron").src).toBe(CDRAGON_ICONS + "baron.png");
    expect(objIcon("herald").src).toBe(CDRAGON_ICONS + "riftherald.png");
    expect(objIcon("grubs").src).toBe(CDRAGON_ICONS + "grub.png");
    expect(objIcon("tower", "MID|NEXUS")).toMatchObject({ src: CDRAGON_ICONS + "tower.png", label: "Tourelle" });
    expect(objIcon("inhib", "BOT").src).toBe(CDRAGON_ICONS + "inhibitor.png");
    expect(objIcon("kill").src).toBeNull();
  });
});
