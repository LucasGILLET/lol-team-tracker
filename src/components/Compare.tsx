/**
 * Comparer les joueurs (Stats > Équipe) : moyenne par game de chaque joueur, côte à côte,
 * pour un groupe de stats. Le meilleur de chaque ligne est mis en avant.
 * Attention : les postes n'ont pas les mêmes rôles (un support farme peu) ; à lire poste par poste.
 */
import { useState } from "react";
import { useApp } from "../lib/ctx";
import { playerColors } from "../lib/colors";
import { avgOf, fmtNum, METRICS, type Metric } from "../lib/gameMetrics";
import { plRows } from "../lib/stats";
import { RoleIcon } from "./icons";

const GROUPS: Metric["group"][] = ["Combat", "Farm et or", "Dégâts", "Vision"];
const KEY = "compare-group";

export function CompareCard() {
  const { S, roster } = useApp();
  const [grp, setGrp] = useState<Metric["group"]>(() => (localStorage.getItem(KEY) as Metric["group"]) || "Combat");
  const [vs, setVs] = useState(false);
  const colors = playerColors(S.players);
  const rows = Object.fromEntries(roster.map((p) => [p.id, plRows(S, p.id)]));
  const metrics = METRICS.filter((m) => m.group === grp && (!vs || m.opp));
  const pick = (g: Metric["group"]) => { setGrp(g); try { localStorage.setItem(KEY, g); } catch { /* stockage indisponible */ } };
  if (!roster.some((p) => rows[p.id].length)) return null;

  return (
    <div className="pp-card pcmp" style={{ marginBottom: 14 }}>
      <div className="tr-h">
        <h2>Comparer les joueurs</h2>
        <div className="seg" role="radiogroup" aria-label="Groupe de stats">
          {GROUPS.map((g) => <button key={g} type="button" role="radio" aria-checked={grp === g} className={grp === g ? "on" : ""} onClick={() => pick(g)}>{g}</button>)}
        </div>
        <label className="pcmp-vs"><input type="checkbox" checked={vs} onChange={(e) => setVs(e.target.checked)} /> Écart avec le vis-à-vis</label>
      </div>
      <div className="pcmp-w">
        <table>
          <thead>
            <tr>
              <th scope="col">Moyenne par game</th>
              {roster.map((p) => (
                <th key={p.id} scope="col"><span className="pcmp-p"><i style={{ background: colors[p.id] }} /><RoleIcon role={p.role} />{p.name}</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => {
              const val = roster.map((p) => {
                const a = avgOf(rows[p.id], m);
                if (!a) return null;
                if (!vs) return a.v;
                const o = avgOf(rows[p.id], { ...m, f: m.opp! });
                return o ? a.v - o.v : null;
              });
              const ok = val.filter((v): v is number => v != null);
              const best = ok.length > 1 ? (m.low ? Math.min(...ok) : Math.max(...ok)) : null;
              // Barre de fond : longueur relative au plus grand écart de la ligne (en valeur absolue).
              const top = Math.max(0, ...ok.map((v) => Math.abs(v)));
              const good = (v: number) => (vs ? (m.low ? v < 0 : v > 0) : v === best);
              return (
                <tr key={m.key}>
                  <th scope="row">{m.label}</th>
                  {val.map((v, i) => (
                    <td key={roster[i].id} className={[v != null && v === best && "best", v != null && vs && (good(v) ? "pos" : v !== 0 && "neg")].filter(Boolean).join(" ") || undefined}
                      style={v != null && top ? ({ "--w": (Math.abs(v) / top).toFixed(3) } as React.CSSProperties) : undefined}>
                      {v == null ? <span className="mut">—</span> : fmtNum(v, m.dec, vs || m.signed) + (m.unit || "")}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mut small" style={{ margin: "8px 0 0" }}>
        {vs ? "Écart moyen entre le joueur et son vis-à-vis (positif : mieux que lui, sauf pour les morts)." : "La barre compare les joueurs sur chaque ligne ; en vert : le meilleur."} Chaque poste a son rôle : un support farme peu, c’est normal.
      </p>
    </div>
  );
}
