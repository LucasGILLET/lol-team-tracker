/**
 * Détail d'un joueur sur une game : ses chiffres (KDA, or, dégâts, vision…) sur cette game,
 * comparés à sa moyenne sur ses autres games et à son vis-à-vis.
 */
import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../lib/ctx";
import { avgOf, fmtNum, GROUPS, METRICS, type Metric } from "../lib/gameMetrics";
import { plRows, type PlRow } from "../lib/stats";
import type { Game, Series } from "../lib/types";

export function PlayerGameDetail({ s, g, gi, j, head, onClose }: {
  s: Series; g: Game; gi: number; j: number; head?: React.ReactNode; onClose: () => void;
}) {
  const { S, nav } = useApp();
  const x = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const last = document.activeElement as HTMLElement | null;
    x.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    const ov = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = ov; if (last?.isConnected) last.focus({ preventScroll: true }); };
  }, [onClose]);
  const p = g.picks[j];
  const pl = S.players.find((x) => x.id === p.pid);
  const row: PlRow = useMemo(() => ({
    s, g, gi, p, e: (g.epicks || [])[j] || null, tk: g.picks.reduce((t, x) => t + x.k, 0), win: g.win, min: (g.dur || 0) / 60,
  }), [s, g, gi, p, j]);
  // Ses autres games (scrims, comme la page Stats), sans celle-ci.
  const others = useMemo(() => plRows(S, p.pid).filter((x) => x.g !== g), [S, p.pid, g]);

  const lines = METRICS.map((m) => {
    const v = m.f(row);
    return v == null || !isFinite(v) ? null : { m, v, avg: avgOf(others, m), o: m.opp ? m.opp(row) : null };
  }).filter(Boolean) as { m: Metric; v: number; avg: { v: number; n: number } | null; o: number | null | undefined }[];
  const nAvg = others.length;

  /** Écart à la moyenne, en pourcentage pour les valeurs positives, sinon en valeur absolue. */
  const delta = (m: Metric, v: number, a: number) => {
    const d = v - a;
    const better = m.low ? d < 0 : d > 0;
    const tiny = Math.abs(d) < (m.dec ? 0.5 * 10 ** -m.dec : 0.5) || (!m.signed && a !== 0 && Math.abs(d / a) < 0.05);
    return { txt: fmtNum(d, m.dec, true), cls: tiny ? "eq" : better ? "up" : "dn" };
  };

  // Rendu dans <body> : un parent de la ligne (filtre, flou…) piégerait sinon la popup dans la page.
  return createPortal(
    <div className="gdm on" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="gdm-c pgd" role="dialog" aria-modal="true" aria-label={`${pl?.name || "Joueur"} sur la game ${gi + 1}`}>
      <button ref={x} className="gdm-x" onClick={onClose} aria-label="Fermer">✕</button>
      <h2>{pl?.name || "Joueur"}{p.champ ? ` · ${p.champ}` : ""}</h2>
      <div className="gdm-s">
        Game {gi + 1} contre {s.opp} · {g.win ? "victoire" : "défaite"} · {p.k} / {p.d} / {p.a}
        {row.e?.champ ? <> · face à {row.e.champ}</> : null}
      </div>
      {head && <div className="pgd-hd">{head}</div>}
      <p className="mut small pgd-k">
        {nAvg ? <>Moyenne : ses {nAvg} autre{nAvg > 1 ? "s" : ""} game{nAvg > 1 ? "s" : ""} de scrim. </> : "Pas encore d’autre game pour comparer. "}
        <i className="pgd-d up">▲</i> mieux que d’habitude · <i className="pgd-d dn">▼</i> moins bien · <i className="pgd-d eq">=</i> dans sa moyenne (à 5 % près)
      </p>
      {!lines.length && <p className="mut">Pas de chiffres détaillés pour cette game (saisie manuelle).</p>}
      <div className="pgd-g">
        {GROUPS.map((gr) => {
          const L = lines.filter((l) => l.m.group === gr);
          if (!L.length) return null;
          return (
            <div key={gr} className="pgd-c">
              <h4>{gr}</h4>
              <table>
                <thead><tr><th /><th>Game</th><th>Moy.</th><th title="Vis-à-vis sur cette game">Vis-à-vis</th></tr></thead>
                <tbody>
                  {L.map(({ m, v, avg, o }) => {
                    const dl = avg ? delta(m, v, avg.v) : null;
                    return (
                      <tr key={m.key}>
                        <th scope="row">{m.label}</th>
                        <td><b>{fmtNum(v, m.dec, m.signed)}{m.unit || ""}</b>{dl && <i className={`pgd-d ${dl.cls}`} title={`${dl.txt}${m.unit || ""} par rapport à sa moyenne`}>{dl.cls === "up" ? "▲" : dl.cls === "dn" ? "▼" : "="}</i>}</td>
                        <td className="mut">{avg ? fmtNum(avg.v, m.dec ? m.dec : !m.signed && Math.abs(avg.v) < 20 ? 1 : 0, m.signed) + (m.unit || "") : "—"}</td>
                        <td className="mut">{o != null && isFinite(o) ? fmtNum(o, m.dec) + (m.unit || "") : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      {pl && <button type="button" className="lnk pgd-all" onClick={() => { onClose(); nav("stats", pl.id); }}>Toutes ses stats ›</button>}
    </div>
    </div>,
    document.body,
  );
}
