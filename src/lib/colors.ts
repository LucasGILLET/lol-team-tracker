/** Couleurs des joueurs : fixées par le poste, pour qu'un joueur garde la même couleur partout. */
import { ROLES, type Player } from "./types";

/** Validées pour le fond sombre de l'app (Top, Jungle, Mid, ADC, Support, puis remplaçants). */
export const PLAYER_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#9085e9", "#e66767", "#0ca30c"];

/**
 * Couleur de chaque joueur : le titulaire de chaque poste prend la couleur du poste,
 * les autres (remplaçants, anciens joueurs) prennent les couleurs suivantes.
 * Ne dépend pas de l'ordre du roster : réordonner les joueurs ne change rien.
 */
export function playerColors(players: Player[]): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<number>();
  // Actifs d'abord, pour que le titulaire garde la couleur du poste.
  const list = [...players.filter((p) => p.active), ...players.filter((p) => !p.active)];
  for (const p of list) {
    const r = (ROLES as readonly string[]).indexOf(p.role);
    if (r >= 0 && !used.has(r)) { out[p.id] = PLAYER_COLORS[r]; used.add(r); }
  }
  let next = ROLES.length;
  for (const p of list) {
    if (out[p.id]) continue;
    out[p.id] = PLAYER_COLORS[next % PLAYER_COLORS.length];
    next++;
  }
  return out;
}

/** Couleur d'un joueur, avec une couleur de secours pour un identifiant inconnu. */
export const colorOf = (colors: Record<string, string>, pid: string, fallbackIndex = 0) =>
  colors[pid] || PLAYER_COLORS[fallbackIndex % PLAYER_COLORS.length];
