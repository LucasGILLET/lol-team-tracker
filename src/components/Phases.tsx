/** Graphiques de répartition dans l'équipe : or au fil de la partie, et tableau par phase (or + participation aux kills). */
import { Figures } from "./Figures";
import { useEffect, useRef, useState } from "react";
import { goldIncomeShares, PHASES } from "../lib/phases";
import type { Game } from "../lib/types";
import { CH } from "../lib/chart";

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

/**
 * Part de chaque joueur dans l'or gagné par l'équipe, par tranche de 2 minutes :
 * une courbe par joueur sur le même graphique, avec la ligne des 20 % (part égale).
 */
export function GoldShareChart({ g, names }: { g: Game; names: Record<string, { name: string; color: string }> }) {
  const data = goldIncomeShares(g);
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(720);
  const [hi, setHi] = useState<number | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (data.length < 2) return null;
  const pids = data[0].shares.map((s) => s.pid);
  const W = Math.max(300, Math.min(cw || 720, 1100)), H = cw < 520 ? 200 : 230, L = 34, R = 12, T = 10, B = 22;
  const maxM = data[data.length - 1].m + 1;
  const top = Math.min(1, Math.ceil(Math.max(0.3, ...data.flatMap((d) => d.shares.map((s) => s.v))) * 10) / 10);
  const x = (m: number) => L + (m / maxM) * (W - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const ticks = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].filter((v) => v <= top + 1e-9);
  const cur = hi != null ? data[hi] : null;
  const order = focus ? [...pids.filter((p) => p !== focus), focus] : pids; // la courbe mise en avant passe devant
  return (
    <div className="gs" ref={box} onMouseLeave={() => setHi(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Part de chaque joueur dans l’or gagné par l’équipe, au fil de la partie">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0.2 ? "gs-eq" : "flow-grid"} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="flow-t">{Math.round(v * 100)}</text>
          </g>
        ))}
        {[...Array(Math.floor(maxM / 5))].map((_, i) => (i + 1) * 5).map((m) => <text key={m} x={x(m)} y={H - 5} textAnchor="middle" className="flow-t">{m}</text>)}
        {cur && <line x1={x(cur.m)} x2={x(cur.m)} y1={T} y2={H - B} className="gs-x" />}
        {order.map((pid) => {
          const pts = data.map((d) => `${x(d.m).toFixed(1)},${y(d.shares.find((s) => s.pid === pid)?.v || 0).toFixed(1)}`).join(" ");
          return (
            <polyline key={pid} points={pts} fill="none" stroke={names[pid]?.color || "#888"} strokeWidth={focus === pid ? CH.lineHi : CH.line}
              strokeLinejoin="round" strokeLinecap="round" opacity={focus && focus !== pid ? 0.25 : 1} />
          );
        })}
        {cur && order.map((pid) => {
          const v = cur.shares.find((s) => s.pid === pid)?.v || 0;
          return <circle key={pid} cx={x(cur.m)} cy={y(v)} r="4" fill={names[pid]?.color || "#888"} stroke="var(--pn)" strokeWidth="2" opacity={focus && focus !== pid ? 0.25 : 1} />;
        })}
        {data.map((d, i) => (
          <rect key={i} x={x(d.m) - (W - L - R) / data.length / 2} y={T} width={(W - L - R) / data.length} height={H - T - B} fill="transparent"
            onMouseEnter={() => setHi(i)} onClick={() => setHi(i)} />
        ))}
      </svg>
      {cur && (
        <div className="flow-tip" style={{ left: `${Math.min(80, Math.max(20, (x(cur.m) / W) * 100))}%`, top: 0 }}>
          <div className="flow-tip-h">Minutes {cur.m - 1}–{cur.m + 1} · part de l’or gagné</div>
          {[...cur.shares].sort((a, b) => b.v - a.v).map((s) => (
            <div key={s.pid}><i style={{ background: names[s.pid]?.color }} />{names[s.pid]?.name || "?"} · {Math.round(s.v * 100)} %</div>
          ))}
        </div>
      )}
      <div className="flow-lg">
        {pids.map((pid) => (
          <button key={pid} type="button" className={`gs-lg${focus === pid ? " on" : ""}`} aria-pressed={focus === pid}
            onClick={() => setFocus(focus === pid ? null : pid)}>
            <i style={{ background: names[pid]?.color }} />{names[pid]?.name || "?"}
          </button>
        ))}
        <span className="mut small">Pointillés : 20 % (part égale) · touche un nom pour isoler sa courbe</span>
      </div>
      <Figures caption="Part de l’or gagné par l’équipe, par tranche de 2 minutes"
        head={["Minutes", ...pids.map((pid) => names[pid]?.name || "?")]}
        rows={data.map((d) => [`${Math.max(0, d.m - 1)}–${d.m + 1}`, ...pids.map((pid) => `${Math.round((d.shares.find((s) => s.pid === pid)?.v || 0) * 100)} %`)])} />
    </div>
  );
}
