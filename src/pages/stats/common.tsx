/** Éléments communs aux stats équipe et joueur. */
import { useApp } from "../../lib/ctx";
import { playerColors } from "../../lib/colors";
import { PhaseTable, type PhaseRow } from "../../components/Phases";
import { avgPhases, goldShareByPhase, kpByPhase } from "../../lib/phases";

export const css = (o: Record<string, string | number>) => o as React.CSSProperties;
export const rc = (v: number) => (v >= 50 ? "var(--ok)" : "var(--ko)");
export function Kp({ c, l, v, sm, bar }: { c: string; l: string; v: string | number; sm?: string | null; bar?: number | null }) {
  return (
    <div className="pp-k" style={css({ "--c": c })}>
      <span>{l}</span><b>{v}</b>{sm ? <small>{sm}</small> : null}
      {bar == null ? null : <div className="pp-bar wrb"><i style={{ width: bar + "%" }} /></div>}
    </div>
  );
}

export function WrBar({ w, n }: { w: number; n: number }) {
  const v = n ? Math.round((100 * w) / n) : 0;
  return (
    <div className="pp-wr">
      <b className={v >= 50 ? "g" : "r"}>{v}%</b>
      <div className="pp-bar wrb" style={css({ "--c": rc(v) })}><i style={{ width: v + "%" }} /></div>
    </div>
  );
}
export function PhaseCard({ only }: { only?: string }) {
  const { S, roster } = useApp();
  const games = S.scrims.flatMap((s) => s.games);
  const per = games.map((g) => ({ gold: goldShareByPhase(g), kp: kpByPhase(g) }));
  if (!per.some((x) => Object.keys(x.gold).length || Object.keys(x.kp).length)) return null;
  const list = only ? roster.filter((p) => p.id === only) : roster;
  const colors = playerColors(S.players);
  const rows: PhaseRow[] = list.map((pl) => ({
    key: pl.id, name: pl.name, color: colors[pl.id],
    gold: avgPhases(per.map((x) => x.gold[pl.id]).filter(Boolean) as (number | null)[][]),
    kp: avgPhases(per.map((x) => x.kp[pl.id]).filter(Boolean) as (number | null)[][]),
  }));
  return (
    <div className="pp-card" style={{ marginBottom: 14 }}>
      <h2>Par phase de jeu</h2>
      <PhaseTable rows={rows} note="Moyennes sur les games filtrées où la donnée existe. Part de l’or : sur l’or gagné par l’équipe pendant la phase (20 % = part égale)." />
    </div>
  );
}

/** Répartition par joueur (camemberts) : dégâts, pinks, solo kills, solo morts. */
