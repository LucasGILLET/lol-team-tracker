/**
 * Évolution d'un joueur dans le temps : une stat au choix, game après game (de la plus ancienne à la plus récente),
 * avec la moyenne glissante sur 5 games pour voir la tendance sans le bruit d'une seule partie.
 */
import { useEffect, useRef, useState } from "react";
import { fd } from "../lib/format";
import { fmtNum, METRICS } from "../lib/gameMetrics";
import type { PlRow } from "../lib/stats";
import { Figures } from "./Figures";
import { CH } from "../lib/chart";

const WIN = 5;
const KEY = "trend-metric";

export function TrendCard({ rows }: { rows: PlRow[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(720);
  const [hi, setHi] = useState<number | null>(null);
  const [key, setKey] = useState(() => localStorage.getItem(KEY) || "kda");
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const chrono = [...rows].reverse();
  const usable = METRICS.filter((m) => chrono.filter((r) => m.f(r) != null).length >= 3);
  if (!usable.length) return null;
  const m = usable.find((x) => x.key === key) || usable[0];
  const pts = chrono.map((r) => ({ r, v: m.f(r) })).filter((x): x is { r: PlRow; v: number } => x.v != null && Number.isFinite(x.v));
  const roll = pts.map((_, i) => {
    const w = pts.slice(Math.max(0, i - WIN + 1), i + 1);
    return w.reduce((t, x) => t + x.v, 0) / w.length;
  });
  const avg = pts.reduce((t, x) => t + x.v, 0) / pts.length;
  const pick = (k: string) => { setKey(k); setHi(null); try { localStorage.setItem(KEY, k); } catch { /* stockage indisponible */ } };

  const W = Math.max(300, Math.min(cw || 720, 1100)), H = cw < 520 ? 190 : 220, L = 46, R = 12, T = 12, B = 22;
  let lo = Math.min(...pts.map((p) => p.v)), up = Math.max(...pts.map((p) => p.v));
  if (m.signed) { const a = Math.max(Math.abs(lo), Math.abs(up), 1); lo = -a; up = a; }
  else { lo = Math.min(0, lo); if (up === lo) up = lo + 1; }
  const pad = (up - lo) * 0.08; up += pad; if (m.signed || lo < 0) lo -= pad;
  const N = pts.length;
  const x = (i: number) => L + (N === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (N - 1));
  const y = (v: number) => T + ((up - v) / (up - lo)) * (H - T - B);
  const fmt = (v: number) => fmtNum(v, m.dec, m.signed) + (m.unit || "");
  // Graduations rondes (1, 2 ou 5 × une puissance de 10), environ 3 ou 4 lignes.
  const raw = (up - lo) / 4, p10 = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 5, 10].map((k) => k * p10).find((s) => s >= raw) || raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= up + 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  const cur = hi != null ? pts[hi] : null;
  const last = roll[roll.length - 1], before = roll.length >= 2 * WIN ? roll[roll.length - 1 - WIN] : null;
  const better = before == null ? null : m.low ? last < before : last > before;

  return (
    <div className="pp-card tr" style={{ marginBottom: 14 }}>
      <div className="tr-h">
        <h2>Évolution</h2>
        <select aria-label="Stat à suivre" value={m.key} onChange={(e) => pick(e.target.value)}>
          {(["Combat", "Farm et or", "Dégâts", "Vision"] as const).map((g) => (
            <optgroup key={g} label={g}>{usable.filter((u) => u.group === g).map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</optgroup>
          ))}
        </select>
        {better != null && (
          <span className={`tr-t ${better ? "g" : "r"}`}>
            {better ? "En progrès" : "En baisse"} sur les {WIN} dernières games ({fmt(last)} contre {fmt(before!)} avant)
          </span>
        )}
      </div>
      <div className="gs" ref={box} onMouseLeave={() => setHi(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${m.label} game après game : moyenne ${fmt(avg)}, ${N} games`}>
          {ticks.map((v, i) => (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="flow-grid" />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" className="flow-t">{fmtNum(v, step < 1 ? (step < 0.1 ? 2 : 1) : 0, m.signed)}</text>
            </g>
          ))}
          {m.signed && <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="gl-0" />}
          <line x1={L} x2={W - R} y1={y(avg)} y2={y(avg)} className="gs-eq" />
          <polyline points={pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--mut)" strokeOpacity=".45" strokeWidth={CH.thin} strokeLinejoin="round" />
          {N > 2 && <polyline points={roll.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--ac)" strokeWidth={CH.line} strokeLinejoin="round" strokeLinecap="round" />}
          {pts.map((p, i) => (
            <circle key={i} cx={x(i)} cy={y(p.v)} r={hi === i ? CH.dotHi : N > 40 ? CH.dotSm : CH.dot} fill={p.r.win ? "var(--ok)" : "var(--ko)"} stroke="var(--pn)" strokeWidth={CH.ring} />
          ))}
          {cur && <line x1={x(hi!)} x2={x(hi!)} y1={T} y2={H - B} className="gs-x" />}
          {pts.map((_, i) => {
            const w = N === 1 ? W - L - R : (W - L - R) / (N - 1);
            return <rect key={"h" + i} x={x(i) - w / 2} y={T} width={w} height={H - T - B} fill="transparent" onMouseEnter={() => setHi(i)} onClick={() => setHi(i)} />;
          })}
        </svg>
        {cur && (
          <div className="flow-tip" style={{ left: `${Math.min(80, Math.max(20, (x(hi!) / W) * 100))}%`, top: 0 }}>
            <div className="flow-tip-h">{fd(cur.r.s.date)} · {cur.r.s.opp} · G{cur.r.gi + 1}</div>
            <div><i style={{ background: cur.r.win ? "var(--ok)" : "var(--ko)" }} />{cur.r.p.champ} · {cur.r.win ? "victoire" : "défaite"}</div>
            <div>{m.label} : <b style={{ color: "var(--fg)" }}>{fmt(cur.v)}</b></div>
            <div><i style={{ background: "var(--ac)" }} />Moyenne sur {Math.min(WIN, hi! + 1)} games : {fmt(roll[hi!])}</div>
          </div>
        )}
      </div>
      <div className="flow-lg">
        <span><i style={{ background: "var(--ac)" }} />Moyenne glissante ({WIN} games)</span>
        <span><i style={{ background: "var(--ok)" }} />Victoire</span>
        <span><i style={{ background: "var(--ko)" }} />Défaite</span>
        <span className="mut small">Pointillés : sa moyenne ({fmt(avg)})</span>
      </div>
      <Figures head={["Date", "Adversaire", "Champion", "Résultat", m.label, `Moy. ${WIN} games`]}
        rows={pts.map((p, i) => [fd(p.r.s.date) + ` · G${p.r.gi + 1}`, p.r.s.opp, p.r.p.champ, p.r.win ? "V" : "D", fmt(p.v), fmt(roll[i])]).reverse()} />
    </div>
  );
}
