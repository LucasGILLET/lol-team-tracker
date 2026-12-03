/**
 * Navigation au clavier dans une rangée d'onglets (role="tablist") :
 * flèches gauche / droite, Début / Fin. L'onglet atteint est sélectionné.
 */
export function tabKeys(e: React.KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const i = tabs.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || !tabs.length) return;
  e.preventDefault();
  const n = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[n].focus();
  tabs[n].click();
}
