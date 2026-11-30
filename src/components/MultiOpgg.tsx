/** Bouton « Multi op.gg » : un lien op.gg avec tous les joueurs du roster (à envoyer aux adversaires avant un scrim). */
import { useApp } from "../lib/ctx";

export function multiOpggUrl(players: { riotId: string }[], region = "euw"): string | null {
  const ids = players.map((p) => p.riotId.trim()).filter((r) => r.includes("#"));
  if (!ids.length) return null;
  return `https://op.gg/lol/multisearch/${region}?summoners=${encodeURIComponent(ids.join(","))}`;
}

export function MultiOpgg() {
  const { S, roster, can, toast, openDr } = useApp();
  const url = multiOpggUrl(roster, S.region || "euw");
  if (!url) {
    return can("coach")
      ? <button type="button" className="mog mog-0" onClick={() => openDr("equipe")} title="Renseigne les Riot ID des joueurs pour créer le multi op.gg">+ Multi op.gg</button>
      : null;
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast("Lien multi op.gg copié."); }
    catch { prompt("Copie ce lien :", url); }
  };
  return (
    <span className="mog">
      <a href={url} target="_blank" rel="noopener noreferrer" title="Ouvrir le multi op.gg de l’équipe">Multi op.gg ↗</a>
      <button type="button" onClick={copy} title="Copier le lien pour l’envoyer aux adversaires">Copier</button>
    </span>
  );
}
