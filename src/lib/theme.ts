/** Palettes de couleurs au choix (gardé sur l'appareil). Les valeurs sont dans styles/themes.css. */
export const THEMES = [
  { id: "classique", label: "Classique", sw: ["#0e111a", "#4f83ff", "#5eb68d", "#da6e71"] },
  { id: "hextech", label: "Hextech", sw: ["#06131a", "#4ec3bd", "#6ebb8b", "#da6f6e"] },
  { id: "amethyste", label: "Améthyste", sw: ["#120f1a", "#b191ea", "#61bd97", "#df727d"] },
  { id: "braise", label: "Braise", sw: ["#16100d", "#eb9d5a", "#76ba84", "#dc6c73"] },
  { id: "clair", label: "Clair", sw: ["#f1f3f8", "#366bd3", "#0e774e", "#bb4347"] },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

const KEY = "theme";
export const DEFAULT_THEME: ThemeId = "classique";
/** Anciennes palettes, remplacées : chacun retrouve la plus proche. */
const RENAMED: Record<string, ThemeId> = { douce: "classique", foret: "hextech", crepuscule: "braise" };

export function currentTheme(): ThemeId {
  const t = localStorage.getItem(KEY) || "";
  if (RENAMED[t]) return RENAMED[t];
  return THEMES.some((x) => x.id === t) ? (t as ThemeId) : DEFAULT_THEME;
}

/** Applique une palette tout de suite, et la garde pour les prochaines visites. */
export function setTheme(id: ThemeId) {
  localStorage.setItem(KEY, id);
  document.documentElement.dataset.theme = id;
  // Couleur de la barre du navigateur / de l'appli installée.
  const bg = THEMES.find((x) => x.id === id)!.sw[0];
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
}
