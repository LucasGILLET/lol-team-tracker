/**
 * Réglages communs à tous les graphiques (même épaisseur de courbe, même taille de point partout).
 * Les couleurs, la grille, les axes, l'info-bulle et la légende sont dans app.css (classes flow-*).
 */
export const CH = {
  /** Courbe principale */ line: 2,
  /** Courbe mise en avant (survol d'une légende) */ lineHi: 3,
  /** Courbe secondaire (valeurs brutes derrière une moyenne) */ thin: 1.5,
  /** Point (au moins 8 px de diamètre) */ dot: 4,
  /** Point quand il y en a beaucoup */ dotSm: 2.5,
  /** Point survolé */ dotHi: 5.5,
  /** Liseré autour d'un point, couleur du fond */ ring: 2,
} as const;
