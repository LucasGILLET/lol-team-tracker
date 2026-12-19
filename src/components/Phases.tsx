/** Répartition dans l'équipe : tableau par phase (part de l'or + participation aux kills). */
import { PHASES } from "../lib/phases";

export interface PhaseRow { key: string; name: string; color: string; gold: (number | null)[]; kp: (number | null)[] }

const pctTxt = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)} %`);

/** Tableau par phase : part de l'or et participation aux kills, cellules teintées selon la valeur. */
export function PhaseTable({ rows, note }: { rows: PhaseRow[]; note?: string }) {
  const hasKp = rows.some((r) => r.kp.some((v) => v != null));
  const cell = (v: number | null, max: number) => (
    <td className="ph-c" style={{ "--a": v == null ? 0 : Math.min(1, v / max) } as React.CSSProperties}>{pctTxt(v)}</td>
  );
  return (
    <div className="scroll">
      <table className="ph-t">
        <thead>
          <tr><th rowSpan={2}>Joueur</th><th colSpan={3} className="c">Part de l’or gagné</th>{hasKp && <th colSpan={3} className="c">Participation aux kills</th>}</tr>
          <tr>{PHASES.map((p) => <th key={"g" + p.key} className="c" title={p.hint}>{p.label}</th>)}{hasKp && PHASES.map((p) => <th key={"k" + p.key} className="c" title={p.hint}>{p.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td><i className="ph-dot" style={{ background: r.color }} />{r.name}</td>
              {r.gold.map((v, k) => <Fragment key={"g" + k}>{cell(v, 0.4)}</Fragment>)}
              {hasKp && r.kp.map((v, k) => <Fragment key={"k" + k}>{cell(v, 1)}</Fragment>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mut small" style={{ margin: "6px 0 0" }}>
        Early 0–14 min · Mid 14–25 min · Late 25 min et plus. {note || ""}
      </p>
    </div>
  );
}

function Fragment({ children }: { children: React.ReactNode }) { return <>{children}</>; }

