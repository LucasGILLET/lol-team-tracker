/**
 * Objectifs de l'équipe (page Stats) : qui prend le premier sang, le premier dragon, les larves…
 * et ce que ça change au winrate ; écart d'or moyen à 10, 15 et 25 minutes.
 */
import { fD, nf, plural } from "../lib/format";
import { leadAt, objectiveRows } from "../lib/objectives";
import type { Game } from "../lib/types";
import type { ObjKind } from "../lib/objIcons";
import { Figures } from "./Figures";
import { ObjIcon } from "./icons";

/** Icône de chaque ligne (Premier sang = kill, Première tourelle = tourelle…). */
const ICON: Record<string, ObjKind> = { fb: "kill", fd: "dragon", grubs: "grubs", herald: "herald", ft: "tower", fbaron: "baron" };
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);
const k = (v: number) => (Math.abs(v) >= 1000 ? `${v < 0 ? "−" : "+"}${(Math.abs(v) / 1000).toFixed(1).replace(".", ",")} k` : fD(Math.round(v)));

function Wr({ w, n }: { w: number; n: number }) {
  const v = pct(w, n);
  if (v == null) return <span className="mut">—</span>;
  return <span><b className={v >= 50 ? "g" : "r"}>{v} %</b> <small className="mut">({w}/{n})</small></span>;
}

export function ObjectivesCard({ games }: { games: Game[] }) {
  const rows = objectiveRows(games).filter((r) => r.n > 0);
  const leads = leadAt(games).filter((l) => l.n > 0);
  if (!rows.length && !leads.length) return null;
  const nEv = games.filter((g) => (g.events || []).length).length;
  return (
    <div className="pp-card ob" style={{ marginBottom: 14 }}>
      <h2>Objectifs</h2>
      {leads.length > 0 && (
        <div className="ob-gl">
          {leads.map((l) => (
            <div key={l.m} className="ob-t">
              <span className="mut">Écart d’or à {l.m} min</span>
              <b className={l.avg >= 0 ? "g" : "r"}>{k(l.avg)}</b>
              <small className="mut">
                En tête : <Wr w={l.wAhead} n={l.ahead} /> · derrière : <Wr w={l.wBehind} n={l.behind} />
              </small>
            </div>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <div className="ob-l" role="table" aria-label="Objectifs et winrate">
          <div className="ob-r ob-h" role="row">
            <span role="columnheader">Objectif</span>
            <span role="columnheader">Pris par nous</span>
            <span role="columnheader">Winrate si nous</span>
            <span role="columnheader">Winrate si eux</span>
          </div>
          {rows.map((r) => {
            const v = pct(r.us, r.n)!;
            return (
              <div key={r.key} className="ob-r" role="row">
                <b role="cell" className="ob-n">{ICON[r.key] && <ObjIcon kind={ICON[r.key]} size={18} title="" color={ICON[r.key] === "kill" ? "var(--mut)" : undefined} />}{r.label}</b>
                <span role="cell" className="ob-p">
                  <span className="pp-bar wrb" style={{ "--c": v >= 50 ? "var(--ok)" : "var(--ko)" } as React.CSSProperties}><i style={{ width: v + "%" }} /></span>
                  <b>{v} %</b><small className="mut">{r.us}/{r.n}</small>
                </span>
                <span role="cell"><Wr w={r.wUs} n={r.us} /></span>
                <span role="cell"><Wr w={r.wThem} n={r.n - r.us} /></span>
              </div>
            );
          })}
        </div>
      )}
      <p className="mut small" style={{ margin: "10px 0 0" }}>
        Sur {plural(nEv, "game")} avec le déroulé{leads.length ? ` · écart d’or sur ${plural(leads[0].n, "game")} avec l’or minute par minute des deux équipes` : ""}.
        Entre parenthèses : victoires / games.
      </p>
      <Figures head={["Objectif", "Pris par nous", "Victoires si nous", "Victoires si eux"]}
        rows={[
          ...rows.map((r) => [r.label, `${r.us}/${r.n}`, `${r.wUs}/${r.us}`, `${r.wThem}/${r.n - r.us}`]),
          ...leads.map((l) => [`Or à ${l.m} min (moy. ${nf(Math.round(Math.abs(l.avg)))}${l.avg < 0 ? " de retard" : " d’avance"})`, `${l.ahead}/${l.n} en tête`, `${l.wAhead}/${l.ahead}`, `${l.wBehind}/${l.behind} (derrière)`]),
        ]} />
    </div>
  );
}
