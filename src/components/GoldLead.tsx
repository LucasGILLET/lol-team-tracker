/**
 * Évolution de l'or dans la game, comme l'écran de fin de partie du jeu :
 * écart d'or entre les deux équipes minute par minute (au-dessus de zéro : nous menons).
 */
import { useEffect, useId, useRef, useState } from "react";
import { fT } from "../lib/format";
import type { Game, Pick } from "../lib/types";

const BLUE = "#3d6df2", RED = "#e5484d";
const k = (v: number) => (Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1).replace(".", ",")} k` : String(Math.round(Math.abs(v))));
const signed = (v: number) => (Math.round(v) === 0 ? "0" : (v > 0 ? "+" : "−") + k(v));

/** Or total de chaque équipe à chaque minute ; null si l'or minute par minute manque pour un joueur. */
export function goldLead(g: Game): { m: number; us: number; them: number; d: number }[] | null {
  const E = g.epicks || [];
  const ok = (l: Pick[]) => l.length > 0 && l.every((p) => p.gf && p.gf.length > 1);
  if (!ok(g.picks) || !ok(E)) return null;
  const len = Math.min(...[...g.picks, ...E].map((p) => p.gf!.length));
  const out = [];
  for (let m = 0; m < len; m++) {
    const us = g.picks.reduce((t, p) => t + (p.gf![m] || 0), 0), them = E.reduce((t, p) => t + (p.gf![m] || 0), 0);
    out.push({ m, us, them, d: us - them });
  }
  return out;
}

export function GoldLeadChart({ g, team, opp }: { g: Game; team: string; opp: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(720);
  const [hi, setHi] = useState<number | null>(null);
  const id = "gl" + useId().replace(/[^a-zA-Z0-9]/g, "");
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const data = goldLead(g);
  if (!data || data.length < 3) return null;

  const ours = g.side === "Red" ? RED : BLUE, theirs = g.side === "Red" ? BLUE : RED;
  const narrow = cw < 520;
  const W = Math.max(300, Math.min(cw || 720, 1100)), H = narrow ? 210 : 250, L = narrow ? 40 : 46, R = 12, T = 12, B = 22;
  const maxAbs = Math.max(1000, ...data.map((d) => Math.abs(d.d)));
  const step = maxAbs > 8000 ? 4000 : maxAbs > 4000 ? 2000 : 1000;
  const top = Math.ceil(maxAbs / step) * step;
  const last = data[data.length - 1].m;
  const x = (m: number) => L + (m / Math.max(1, last)) * (W - L - R);
  const y = (v: number) => T + ((top - v) / (2 * top)) * (H - T - B);
  const line = data.map((d) => `${x(d.m).toFixed(1)},${y(d.d).toFixed(1)}`).join(" ");
  const area = `${x(0).toFixed(1)},${y(0).toFixed(1)} ${line} ${x(last).toFixed(1)},${y(0).toFixed(1)}`;
  const ticks: number[] = [];
  for (let v = -top; v <= top; v += step) ticks.push(v);

  const best = data.reduce((a, b) => (b.d > a.d ? b : a)), worst = data.reduce((a, b) => (b.d < a.d ? b : a));
  const at15 = data.find((d) => d.m === 15);
  const end = data[data.length - 1];
  const cur = hi != null ? data[hi] : null;
  const who = (v: number) => (v > 0 ? team : v < 0 ? opp : "égalité");

  return (
    <div className="flow gl">
      <div className="flow-h">
        <b>Évolution de l’or</b>
        <span className="mut small">Écart d’or entre les deux équipes, minute par minute</span>
      </div>
      <div className="gl-k">
        <span>Plus grosse avance <b className="up">{best.d > 0 ? signed(best.d) : "—"}</b>{best.d > 0 && <small>{best.m} min</small>}</span>
        <span>Plus gros retard <b className="dn">{worst.d < 0 ? signed(worst.d) : "—"}</b>{worst.d < 0 && <small>{worst.m} min</small>}</span>
        {at15 && <span>À 15 min <b className={at15.d >= 0 ? "up" : "dn"}>{signed(at15.d)}</b></span>}
        <span>Fin de game <b className={end.d >= 0 ? "up" : "dn"}>{signed(end.d)}</b></span>
      </div>
      <div className="gs" ref={box} onMouseLeave={() => setHi(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Écart d’or au fil de la partie : ${signed(end.d)} en fin de game pour ${team}`}>
          <defs>
            <clipPath id={`${id}-a`}><rect x={0} y={0} width={W} height={y(0)} /></clipPath>
            <clipPath id={`${id}-b`}><rect x={0} y={y(0)} width={W} height={H - y(0)} /></clipPath>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? "gl-0" : "flow-grid"} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" className="flow-t">{v === 0 ? "0" : signed(v)}</text>
            </g>
          ))}
          {[...Array(Math.floor(last / 5))].map((_, i) => (i + 1) * 5).map((m) => <text key={m} x={x(m)} y={H - 5} textAnchor="middle" className="flow-t">{m}</text>)}
          <polygon points={area} fill={ours} opacity=".28" clipPath={`url(#${id}-a)`} />
          <polygon points={area} fill={theirs} opacity=".28" clipPath={`url(#${id}-b)`} />
          <polyline points={line} fill="none" stroke={ours} strokeWidth="2" strokeLinejoin="round" clipPath={`url(#${id}-a)`} />
          <polyline points={line} fill="none" stroke={theirs} strokeWidth="2" strokeLinejoin="round" clipPath={`url(#${id}-b)`} />
          <text x={L + 8} y={T + 12} className="gl-lab" fill={ours}>{team} devant</text>
          <text x={L + 8} y={H - B - 6} className="gl-lab" fill={theirs}>{opp} devant</text>
          {cur && (
            <>
              <line x1={x(cur.m)} x2={x(cur.m)} y1={T} y2={H - B} className="gs-x" />
              <circle cx={x(cur.m)} cy={y(cur.d)} r="4.5" fill={cur.d >= 0 ? ours : theirs} stroke="var(--pn)" strokeWidth="2" />
            </>
          )}
          {data.map((d, i) => (
            <rect key={i} x={x(d.m) - (W - L - R) / Math.max(1, last) / 2} y={T} width={(W - L - R) / Math.max(1, last)} height={H - T - B}
              fill="transparent" onMouseEnter={() => setHi(i)} onClick={() => setHi(i)} />
          ))}
        </svg>
        {cur && (
          <div className="flow-tip" style={{ left: `${Math.min(82, Math.max(18, (x(cur.m) / W) * 100))}%`, top: 0 }}>
            <div className="flow-tip-h">{fT(cur.m * 60)} · {cur.d === 0 ? "égalité" : `${signed(cur.d).replace("−", "+")} pour ${who(cur.d)}`}</div>
            <div><i style={{ background: ours }} />{team} · {k(cur.us)} or</div>
            <div><i style={{ background: theirs }} />{opp} · {k(cur.them)} or</div>
          </div>
        )}
      </div>
    </div>
  );
}
