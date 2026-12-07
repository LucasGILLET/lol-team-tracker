/**
 * Détail d'un joueur sur une game : ses chiffres (KDA, or, dégâts, vision…) sur cette game,
 * comparés à ceux de son vis-à-vis sur la même game.
 */
import { useMemo } from "react";
import { Modal } from "./Modal";
import { useApp } from "../lib/ctx";
import { fmtNum, GROUPS, METRICS, type Metric } from "../lib/gameMetrics";
import type { PlRow } from "../lib/stats";
import type { Game, Series } from "../lib/types";

export function PlayerGameDetail({ s, g, gi, j, head, onClose }: {
  s: Series; g: Game; gi: number; j: number; head?: React.ReactNode; onClose: () => void;
}) {
  const { S, nav } = useApp();
  const p = g.picks[j];
  const pl = S.players.find((x) => x.id === p.pid);
  const row: PlRow = useMemo(() => ({
    s, g, gi, p, e: (g.epicks || [])[j] || null, tk: g.picks.reduce((t, x) => t + x.k, 0), win: g.win, min: (g.dur || 0) / 60,
  }), [s, g, gi, p, j]);
  const lines = METRICS.map((m) => {
    const v = m.f(row);
    return v == null || !isFinite(v) ? null : { m, v, o: m.opp ? m.opp(row) : null };
  }).filter(Boolean) as { m: Metric; v: number; o: number | null | undefined }[];

  /** Écart avec le vis-à-vis (égalité à 5 % près). Les écarts d'or sont déjà relatifs : comparés à zéro. */
  const delta = (m: Metric, v: number, a: number) => {
    const d = v - a;
    const better = m.low ? d < 0 : d > 0;
    const tiny = Math.abs(d) < (m.dec ? 0.5 * 10 ** -m.dec : 0.5) || (!m.signed && a !== 0 && Math.abs(d / a) < 0.05);
    return { txt: fmtNum(d, m.dec, true), cls: tiny ? "eq" : better ? "up" : "dn" };
  };

  return (
    <Modal className="pgd" label={`${pl?.name || "Joueur"} sur la game ${gi + 1}`} onClose={onClose}>
      <h2>{pl?.name || "Joueur"}{p.champ ? ` · ${p.champ}` : ""}</h2>
      <div className="gdm-s">
        Game {gi + 1} contre {s.opp} · {g.win ? "victoire" : "défaite"} · {p.k} / {p.d} / {p.a}
        {row.e?.champ ? <> · face à {row.e.champ}</> : null}
      </div>
      {head && <div className="pgd-hd">{head}</div>}
      <p className="mut small pgd-k">
        Face à son vis-à-vis : <i className="pgd-d up">▲</i> mieux · <i className="pgd-d dn">▼</i> moins bien · <i className="pgd-d eq">=</i> à égalité (à 5 % près)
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
                <thead><tr><th /><th>Game</th><th title="Vis-à-vis sur cette game">Vis-à-vis</th></tr></thead>
                <tbody>
                  {L.map(({ m, v, o }) => {
                    const ref = m.signed ? 0 : o != null && isFinite(o) ? o : null;
                    const dl = ref != null ? delta(m, v, ref) : null;
                    return (
                      <tr key={m.key}>
                        <th scope="row">{m.label}</th>
                        <td><b>{fmtNum(v, m.dec, m.signed)}{m.unit || ""}</b>{dl && <i className={`pgd-d ${dl.cls}`} title={`${dl.txt}${m.unit || ""} par rapport à son vis-à-vis`}>{dl.cls === "up" ? "▲" : dl.cls === "dn" ? "▼" : "="}</i>}</td>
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
    </Modal>
  );
}
