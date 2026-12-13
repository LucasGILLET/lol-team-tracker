/** Palettes de couleurs au choix (gardé sur l'appareil). Les valeurs sont dans styles/themes.css. */
export const THEMES = [
  { id: "douce", label: "Douce", sw: ["#15181f", "#7f9fe3", "#63b597"] },
  { id: "classique", label: "Classique", sw: ["#0e111a", "#4f83ff", "#2fbf8a"] },
  { id: "crepuscule", label: "Crépuscule", sw: ["#17131b", "#e3956f", "#c07fae"] },
  { id: "foret", label: "Forêt", sw: ["#0f1513", "#4fb79c", "#d9b65e"] },
  { id: "clair", label: "Clair", sw: ["#eef1f6", "#3d67d6", "#1d936a"] },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

const KEY = "theme";
export const DEFAULT_THEME: ThemeId = "douce";

export function currentTheme(): ThemeId {
  const t = localStorage.getItem(KEY);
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
