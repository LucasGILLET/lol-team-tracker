/** Graphiques de répartition dans l'équipe : or au fil de la partie, et tableau par phase (or + participation aux kills). */
import { useEffect, useRef, useState } from "react";
import { goldIncomeShares, PHASES } from "../lib/phases";
import type { Game } from "../lib/types";
import { PLAYER_COLORS } from "./Donut";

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

/** Aires empilées à 100 % : part de chaque joueur dans l'or gagné par l'équipe, par tranche de 2 minutes. */
export function GoldShareChart({ g, names }: { g: Game; names: Record<string, { name: string; color: string }> }) {
  const data = goldIncomeShares(g);
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(720);
  const [hi, setHi] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (data.length < 2) return null;
  const pids = data[0].shares.map((s) => s.pid);
  const W = Math.max(300, Math.min(cw || 720, 1100)), H = 170, L = 30, R = 10, T = 8, B = 22;
  const maxM = data[data.length - 1].m + 1;
  const x = (m: number) => L + (m / maxM) * (W - L - R);
  const y = (v: number) => T + (1 - v) * (H - T - B);
  // bandes empilées : bas = somme des joueurs précédents
  const bands = pids.map((pid, k) => {
    const top = data.map((d) => ({ m: d.m, v: d.shares.slice(0, k + 1).reduce((a, s) => a + s.v, 0) }));
    const bot = data.map((d) => ({ m: d.m, v: d.shares.slice(0, k).reduce((a, s) => a + s.v, 0) }));
    const pts = [...top.map((p) => `${x(p.m).toFixed(1)},${y(p.v).toFixed(1)}`), ...bot.reverse().map((p) => `${x(p.m).toFixed(1)},${y(p.v).toFixed(1)}`)];
    return { pid, pts: pts.join(" ") };
  });
  const cur = hi != null ? data[hi] : null;
  return (
    <div className="gs" ref={box} onMouseLeave={() => setHi(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Part de chaque joueur dans l’or gagné par l’équipe, au fil de la partie">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="flow-grid" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="flow-t">{Math.round(v * 100)}</text>
          </g>
        ))}
        {bands.map((b) => <polygon key={b.pid} points={b.pts} fill={names[b.pid]?.color || "#888"} stroke="var(--pn)" strokeWidth="1" opacity={cur ? 0.85 : 1} />)}
        {[...Array(Math.floor(maxM / 5))].map((_, i) => (i + 1) * 5).map((m) => <text key={m} x={x(m)} y={H - 6} textAnchor="middle" className="flow-t">{m}</text>)}
        {cur && <line x1={x(cur.m)} x2={x(cur.m)} y1={T} y2={H - B} stroke="#fff" strokeOpacity=".7" />}
        {data.map((d, i) => (
          <rect key={i} x={x(d.m) - (W - L - R) / data.length / 2} y={T} width={(W - L - R) / data.length} height={H - T - B} fill="transparent" onMouseEnter={() => setHi(i)} />
        ))}
      </svg>
      {cur && (
        <div className="flow-tip" style={{ left: `${(x(cur.m) / W) * 100}%`, top: 0 }}>
          <div className="flow-tip-h">Minutes {cur.m - 1}–{cur.m + 1} · or gagné</div>
          {[...cur.shares].sort((a, b) => b.v - a.v).map((s) => (
            <div key={s.pid}><i style={{ background: names[s.pid]?.color }} />{names[s.pid]?.name || "?"} · {Math.round(s.v * 100)} %</div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Couleur fixe d'un joueur (même ordre que le roster, comme les camemberts). */
export const colorOf = (rosterIds: string[], pid: string, fallbackIndex: number) => {
  const i = rosterIds.indexOf(pid);
  return PLAYER_COLORS[(i >= 0 ? i : fallbackIndex) % PLAYER_COLORS.length];
};
