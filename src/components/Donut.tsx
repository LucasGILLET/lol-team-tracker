/** Camembert (anneau) de répartition par joueur, avec légende chiffrée et détail au survol. */
import { useState } from "react";

/** Couleurs par joueur (ordre fixe du roster), validées pour le fond sombre de l'app. */
export const PLAYER_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#9085e9", "#e66767", "#0ca30c"];

export interface Slice { key: string; name: string; value: number; color: string }

export function DonutCard({ title, unit, data, fmt = (v) => String(v), note }: {
  title: string; unit: string; data: Slice[]; fmt?: (v: number) => string; note?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = data.reduce((t, d) => t + d.value, 0);
  const R = 70, r = 46, C = 90;
  let a0 = -Math.PI / 2;
  const arcs = data.filter((d) => d.value > 0).map((d) => {
    const a = (d.value / total) * Math.PI * 2;
    const a1 = a0 + a;
    const large = a > Math.PI ? 1 : 0;
    const p = (ang: number, rad: number) => `${(C + rad * Math.cos(ang)).toFixed(2)} ${(C + rad * Math.sin(ang)).toFixed(2)}`;
    // Une seule tranche à 100 % : un anneau complet (deux demi-arcs).
    const path = a >= Math.PI * 2 - 1e-6
      ? `M ${p(-Math.PI / 2, R)} A ${R} ${R} 0 1 1 ${p(Math.PI / 2, R)} A ${R} ${R} 0 1 1 ${p(-Math.PI / 2, R)} M ${p(-Math.PI / 2, r)} A ${r} ${r} 0 1 0 ${p(Math.PI / 2, r)} A ${r} ${r} 0 1 0 ${p(-Math.PI / 2, r)} Z`
      : `M ${p(a0, R)} A ${R} ${R} 0 ${large} 1 ${p(a1, R)} L ${p(a1, r)} A ${r} ${r} 0 ${large} 0 ${p(a0, r)} Z`;
    a0 = a1;
    return { d, path };
  });
  const cur = hover ? data.find((d) => d.key === hover) : undefined;
  const pct = (v: number) => (total ? Math.round((100 * v) / total) : 0);
  return (
    <div className="pp-card dn">
      <h2>{title}</h2>
      {total > 0 ? (
        <div className="dn-b">
          <svg viewBox="0 0 180 180" role="img" aria-label={`${title} : ${data.map((d) => `${d.name} ${pct(d.value)} %`).join(", ")}`} onMouseLeave={() => setHover(null)}>
            {arcs.map(({ d, path }) => (
              <path key={d.key} d={path} fill={d.color} stroke="var(--pn)" strokeWidth="2" fillRule="evenodd"
                className={hover && hover !== d.key ? "dim" : ""} onMouseEnter={() => setHover(d.key)} onClick={() => setHover(d.key)} />
            ))}
            <text x={C} y={C - 4} textAnchor="middle" className="dn-v">{cur ? `${pct(cur.value)} %` : fmt(total)}</text>
            <text x={C} y={C + 14} textAnchor="middle" className="dn-l">{cur ? cur.name : unit}</text>
          </svg>
          <ul className="dn-lg">
            {data.map((d) => (
              <li key={d.key} className={hover === d.key ? "on" : ""} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)}>
                <i style={{ background: d.color }} />
                <span className="dn-n">{d.name}</span>
                <b>{pct(d.value)} %</b>
                <span className="mut">{fmt(d.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="mut">Pas encore de données (disponible pour les parties importées ou saisies avec ce détail).</p>}
      {note && <p className="mut small" style={{ margin: "8px 0 0" }}>{note}</p>}
    </div>
  );
}
