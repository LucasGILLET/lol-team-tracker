/**
 * Icônes des objectifs de la Faille (dragons, Baron, Héraut, larves, Atakhan, tourelles, inhibiteurs, Nexus).
 * Ce sont les icônes officielles de la minimap du jeu, servies par CommunityDragon
 * (autorisé pour les projets de fans par la politique « Legal Jibber Jabber » de Riot).
 * Le chemin est figé sur un patch : les noms de fichiers changent parfois d'un patch à l'autre.
 * Si une image ne charge pas, le composant <ObjIcon> affiche un dessin SVG à la place (voir icons.tsx).
 */

export const CDRAGON_ICONS = "https://raw.communitydragon.org/16.24/game/assets/ux/minimap/icons/";

export type ObjKind = "kill" | "dragon" | "baron" | "herald" | "grubs" | "atakhan" | "tower" | "inhib" | "nexus";

/** Dragons par élément : fichier de la minimap, nom en français, teinte du dessin de secours. */
export const DRAKES: Record<string, { file: string; label: string; color: string }> = {
  FIRE: { file: "dragon_infernal", label: "Infernal", color: "#f97316" },
  WATER: { file: "dragon_ocean", label: "Océan", color: "#3b82f6" },
  AIR: { file: "dragon_cloud", label: "Nuages", color: "var(--mut)" },
  EARTH: { file: "dragon_mountain", label: "Montagne", color: "#b45309" },
  HEXTECH: { file: "dragon_hextech", label: "Hextech", color: "#22d3ee" },
  CHEMTECH: { file: "dragon_chemtech", label: "Chimtech", color: "#84cc16" },
  ELDER: { file: "dragon_elder", label: "Ancestral", color: "var(--gold)" },
};

/** Autres noms acceptés pour l'élément d'un dragon (Riot, CommunityDragon, français). */
const DRAKE_ALIAS: Record<string, string> = {
  INFERNAL: "FIRE", OCEAN: "WATER", "OCÉAN": "WATER", CLOUD: "AIR", NUAGE: "AIR", NUAGES: "AIR", MOUNTAIN: "EARTH", MONTAGNE: "EARTH",
  CHIMTECH: "CHEMTECH", CHIMIQUE: "CHEMTECH", ANCESTRAL: "ELDER", ANCIEN: "ELDER",
};

/** Élément d'un dragon ramené à la forme de Riot (FIRE, WATER…), ou "" si inconnu. */
export function drakeKey(sub?: string): string {
  const s = (sub || "").trim().toUpperCase().replace(/_DRAGON$/, "");
  if (DRAKES[s]) return s;
  return DRAKE_ALIAS[s] || "";
}

const BASE: Record<ObjKind, { file: string | null; label: string; color: string }> = {
  kill: { file: null, label: "Kill", color: "var(--fg)" },
  dragon: { file: "dragon", label: "Dragon", color: "var(--fg)" },
  baron: { file: "baron", label: "Baron Nashor", color: "var(--lilac)" },
  herald: { file: "riftherald", label: "Héraut", color: "var(--lilac)" },
  grubs: { file: "grub", label: "Larves du Néant", color: "var(--lilac)" },
  atakhan: { file: "atakhan_r", label: "Atakhan", color: "var(--red)" },
  tower: { file: "tower", label: "Tourelle", color: "var(--fg)" },
  inhib: { file: "inhibitor", label: "Inhibiteur", color: "var(--gold)" },
  nexus: { file: "nexus", label: "Nexus", color: "var(--fg)" },
};

/** Type d'événement du déroulé (GameEvent.k) reconnu, ou null. */
export function objKind(k: string): ObjKind | null {
  return k in BASE ? (k as ObjKind) : null;
}

export interface ObjIconInfo {
  kind: ObjKind;
  /** Image officielle, ou null s'il n'y en a pas (kill : dessin seulement). */
  src: string | null;
  /** Texte alternatif / infobulle, en français. */
  label: string;
  /** Teinte du dessin de secours. */
  color: string;
}

/** Icône d'un objectif : type d'événement (+ élément pour un dragon) → image officielle, libellé, teinte. */
export function objIcon(kind: ObjKind, sub?: string): ObjIconInfo {
  const b = BASE[kind];
  if (kind === "dragon") {
    const d = DRAKES[drakeKey(sub)];
    if (d) return { kind, src: CDRAGON_ICONS + d.file + ".png", label: `Dragon ${d.label}`, color: d.color };
  }
  return { kind, src: b.file ? CDRAGON_ICONS + b.file + ".png" : null, label: b.label, color: b.color };
}
