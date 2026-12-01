/**
 * Stats de draft (Stats > Équipe) : côté, bans (les nôtres et ceux contre nous), rôle du premier pick
 * et du dernier pick (counter). Les bans viennent de la draft saisie, sinon de l'import.
 */
import { useApp } from "../lib/ctx";
import { ourSide, stepsOf } from "../lib/draft";
import { RoleIcon } from "./icons";
import { Badge } from "./Champ";
import { Carousel } from "./Carousel";
import type { Game, Series } from "../lib/types";

const pct = (w: number, n: number) => (n ? Math.round((100 * w) / n) : 0);
const list = (x: string) => x.split(",").map((c) => c.trim()).filter(Boolean);
const top = (m: Map<string, { n: number; w: number }>, k = 6) => [...m.entries()].sort((a, b) => b[1].n - a[1].n || b[1].w - a[1].w).slice(0, k);
const bump = (m: Map<string, { n: number; w: number }>, key: string, win: boolean) => { const o = m.get(key) || { n: 0, w: 0 }; o.n++; if (win) o.w++; m.set(key, o); };

export function DraftStats() {
  const { S } = useApp();
  const all: { s: Series; g: Game }[] = [...S.scrims, ...S.tournois].flatMap((s) => s.games.map((g) => ({ s, g })));
  if (!all.length) return null;

  const side = { B: { n: 0, w: 0 }, R: { n: 0, w: 0 } };
  const ourBans = new Map<string, { n: number; w: number }>(), theirBans = new Map<string, { n: number; w: number }>();
  const firstRole = new Map<string, { n: number; w: number }>(), lastRole = new Map<string, { n: number; w: number }>();
  const firstChamp = new Map<string, { n: number; w: number }>();
  let drafts = 0, bansKnown = 0;
  const roleOf = (g: Game, champ: string) => {
    const p = g.picks.find((x) => x.champ === champ);
    return p ? S.players.find((pl) => pl.id === p.pid)?.role || "" : "";
  };

  for (const { s, g } of all) {
    const us = ourSide(g, s), them = us === "B" ? "R" : "B";
    side[us].n++; if (g.win) side[us].w++;
    const d = g.draft && g.draft.s.some(Boolean) ? g.draft : null;
    // Bans : la draft si elle est saisie, sinon ceux de l'import
    const ob = d ? stepsOf(us, "ban").map((i) => d.s[i]).filter(Boolean) : list(g.bo || "");
    const tb = d ? stepsOf(them, "ban").map((i) => d.s[i]).filter(Boolean) : list(g.bt || "");
    if (ob.length || tb.length) bansKnown++;
    ob.forEach((c) => bump(ourBans, c, g.win));
    tb.forEach((c) => bump(theirBans, c, g.win));
    if (!d) continue;
    drafts++;
    const picks = stepsOf(us, "pick").map((i) => d.s[i]);
    const first = picks.find(Boolean), last = [...picks].reverse().find(Boolean);
    if (first) { bump(firstChamp, first, g.win); const r = roleOf(g, first); if (r) bump(firstRole, r, g.win); }
    if (last && last !== first) { const r = roleOf(g, last); if (r) bump(lastRole, r, g.win); }
  }

  const Champs = ({ m, empty, note }: { m: Map<string, { n: number; w: number }>; empty: string; note?: string }) => (
    top(m).length ? (
      <div className="ds-l">
        {top(m).map(([c, o]) => (
          <div key={c} className="ds-r"><Badge c={c} /><b>{c}</b><span>{o.n}×</span>{note ? <em className={pct(o.w, o.n) >= 50 ? "g" : "r"}>{pct(o.w, o.n)} %</em> : null}</div>
        ))}
      </div>
    ) : <p className="mut small">{empty}</p>
  );
  const Roles = ({ m, n }: { m: Map<string, { n: number; w: number }>; n: number }) => (
    m.size ? (
      <div className="ds-l">
        {[...m.entries()].sort((a, b) => b[1].n - a[1].n).map(([r, o]) => (
          <div key={r} className="ds-r ds-role">
            <span className="ri"><RoleIcon role={r} /></span><b>{r}</b>
            <span className="ds-bar"><i style={{ width: `${pct(o.n, n)}%` }} /></span>
            <span>{pct(o.n, n)} %</span><em className={pct(o.w, o.n) >= 50 ? "g" : "r"} title="Winrate quand ce rôle est pické à ce moment">{pct(o.w, o.n)} % V</em>
          </div>
        ))}
      </div>
    ) : <p className="mut small">Saisis la draft d’au moins une game pour voir cette stat.</p>
  );
  const sideRow = (k: "B" | "R", label: string) => (
    <div className={`ds-side ${k === "B" ? "b" : "r"}`}>
      <span>{label}</span>
      <b>{side[k].n ? `${pct(side[k].w, side[k].n)} %` : "—"}</b>
      <small>{side[k].w}V – {side[k].n - side[k].w}D · {side[k].n} game{side[k].n > 1 ? "s" : ""}</small>
    </div>
  );
  const fpTotal = [...firstRole.values()].reduce((a, o) => a + o.n, 0), lpTotal = [...lastRole.values()].reduce((a, o) => a + o.n, 0);

  return (
    <div className="pp-card ds" style={{ marginBottom: 14 }}>
      <h2>Draft</h2>
      <p className="mut small" style={{ margin: "-4px 0 10px" }}>
        {drafts ? `${drafts} game${drafts > 1 ? "s" : ""} avec la draft saisie` : "Aucune draft saisie pour l’instant"} · bans connus sur {bansKnown} game{bansKnown > 1 ? "s" : ""} · scrims et tournois.
      </p>
      <Carousel className="ds-g" label="Stats de draft">
        <div className="ds-c">
          <h3>Côté</h3>
          {sideRow("B", "Bleu · premier pick")}
          {sideRow("R", "Rouge · dernier pick")}
        </div>
        <div className="ds-c">
          <h3>Bans contre nous</h3>
          <Champs m={theirBans} empty="Aucun ban connu." />
        </div>
        <div className="ds-c">
          <h3>Nos bans</h3>
          <Champs m={ourBans} empty="Aucun ban connu." />
        </div>
        <div className="ds-c">
          <h3>Notre premier pick</h3>
          <Roles m={firstRole} n={fpTotal} />
          {firstChamp.size > 0 && <><small className="ds-sub">Champions</small><Champs m={firstChamp} empty="" note="wr" /></>}
        </div>
        <div className="ds-c">
          <h3>Notre dernier pick <span className="mut">(counter)</span></h3>
          <Roles m={lastRole} n={lpTotal} />
        </div>
      </Carousel>
      <p className="mut small" style={{ margin: "8px 0 0" }}>
        Premier pick = notre 1er choix de la draft ; dernier pick = notre 5e choix, souvent gardé pour contrer. Le pourcentage en couleur est le winrate.
      </p>
    </div>
  );
}
