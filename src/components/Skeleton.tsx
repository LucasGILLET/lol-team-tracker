/**
 * Contours gris animés affichés pendant un chargement, à la place d'une page vide ou d'un « Chargement… ».
 * On voit tout de suite la forme de ce qui arrive. Le texte pour les lecteurs d'écran reste là (role="status").
 */
import type { CSSProperties } from "react";

/** Un bloc gris : `w` / `h` en px ou en %, `r` = arrondi. */
export function Sk({ w = "100%", h = 14, r = 8, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) {
  return <span className="sk" style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

/** Quelques lignes de texte. */
export function SkLines({ n = 3, label = "Chargement" }: { n?: number; label?: string }) {
  return (
    <div className="sk-lines" role="status" aria-label={label}>
      {Array.from({ length: n }, (_, i) => <Sk key={i} w={i === n - 1 ? "55%" : i % 2 ? "85%" : "100%"} />)}
    </div>
  );
}

/** Rangée de vignettes (pool de champions, icônes). */
export function SkTiles({ n = 6, size = 52, label = "Chargement" }: { n?: number; size?: number; label?: string }) {
  return (
    <div className="sk-tiles" role="status" aria-label={label}>
      {Array.from({ length: n }, (_, i) => <Sk key={i} w={size} h={size} r={12} />)}
    </div>
  );
}

/** Page en cours de chargement : titre, rangée de chiffres clés, grande carte. */
export function SkPage() {
  return (
    <div className="sk-page" role="status" aria-label="Chargement de la page">
      <Sk w={180} h={26} />
      <div className="sk-kpis">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="sk-card"><Sk w="45%" h={10} /><Sk w="60%" h={30} /><Sk w="35%" h={10} /></div>
        ))}
      </div>
      <div className="sk-card sk-big">
        <Sk w={150} h={16} />
        {Array.from({ length: 5 }, (_, i) => <Sk key={i} h={12} w={i % 2 ? "92%" : "100%"} />)}
      </div>
    </div>
  );
}
