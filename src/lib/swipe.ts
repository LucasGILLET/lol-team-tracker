/**
 * Glissement horizontal au doigt (téléphone) : appelle `go(+1)` vers la gauche, `go(-1)` vers la droite.
 * Ignoré quand le geste part d'une zone qui défile en largeur, d'un champ, d'un graphique ou d'un élément `data-noswipe`.
 */
import { useRef } from "react";

const MIN_X = 60; // px parcourus
const MAX_MS = 700; // geste rapide, pas une lecture

function blocked(el: Element | null, stop: Element): boolean {
  for (let e = el; e && e !== stop; e = e.parentElement) {
    if (e.matches("input, select, textarea, svg, canvas, [data-noswipe]")) return true;
    const ox = getComputedStyle(e).overflowX;
    if ((ox === "auto" || ox === "scroll") && e.scrollWidth > e.clientWidth + 1) return true;
  }
  return false;
}

export function useSwipe(go: (dir: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onTouchStart(e: React.TouchEvent) {
      const t = e.touches[0];
      start.current = e.touches.length === 1 && !blocked(e.target as Element, e.currentTarget) ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
    },
    onTouchEnd(e: React.TouchEvent) {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (Math.abs(dx) < MIN_X || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - s.t > MAX_MS) return;
      // Pas pendant une sélection de texte.
      if (String(window.getSelection() || "").length) return;
      go(dx < 0 ? 1 : -1);
    },
    onTouchCancel() { start.current = null; },
  };
}
