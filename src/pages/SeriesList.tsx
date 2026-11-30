/** Listes Scrims et Tournois / Ligue (séries dépliables), portées de la v60. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { byDate, fd, fmtOf, pct, res, spch } from "../lib/format";
import type { Series } from "../lib/types";
import { Boards } from "../components/Board";

export function EmptyScrims() {
  const { can, openDr } = useApp();
  return (
    <div className="pn empty">Aucun scrim enregistré pour l’instant.
      {can("coach") && <button className="pri" onClick={() => openDr("scrim")}>Saisir un scrim</button>}
    </div>
  );
}

const PatchTag = ({ s }: { s: Series }) => {
  const p = spch(s);
  return p.length ? <span className="fmt pch" title="Patch">Patch {p.join(" / ")}</span> : null;
};

function SeriesItem({ s, open, onToggle, tournoi, game }: { s: Series; open: boolean; onToggle: (o: boolean) => void; tournoi?: boolean; game?: number }) {
  const { can, openDr } = useApp();
  const r = res(s);
  const [seen, setSeen] = useState(open);
  const ref = useRef<HTMLDetailsElement>(null);
  // Arrivée depuis l'historique d'un joueur : on fait défiler jusqu'à la série ciblée.
  useEffect(() => {
    if (game == null || !ref.current) return;
    const el = ref.current;
    const t = setTimeout(() => { window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" }); el.classList.add("focus"); }, 80);
    return () => clearTimeout(t);
  }, [game]);
  return (
    <details ref={ref} className={`sc2${tournoi ? " t" : r.win ? " sw" : r.draw ? "" : " sl"}`} open={open}
      onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o) setSeen(true); onToggle(o); }}>
      <summary>
        <span className="mut">{fd(s.date)}</span>
        {tournoi && s.comp ? <span className="cmp">{s.comp}</span> : null}
        {tournoi && s.phase ? <span className="mut">{s.phase}</span> : null}
        <b>{s.opp}</b>
        <span className="fmt">BO{fmtOf(s)}</span>
        <PatchTag s={s} />
        <span className={r.win ? "W" : r.draw ? "" : "L"}>{r.w}–{r.l}</span>
        <span className="gp">{s.games.map((g, i) => <i key={i} className={g.win ? "fw" : "fl"}>{g.win ? "W" : "L"}</i>)}</span>
        {can("coach") && <button onClick={(e) => { e.preventDefault(); openDr(tournoi ? "tournoi" : "scrim", s.id); }}>Modifier</button>}
      </summary>
      {s.goal ? <p className="sgoal"><b>Objectif</b>{s.goal}</p> : null}
      {s.notes ? <p className="mut">{s.notes}</p> : null}
      <div className="lz">{(open || seen) && <Boards s={s} initial={game} />}</div>
    </details>
  );
}

/** Cible « idSérie:indexGame » transmise dans l'adresse (#/scrims/…). */
const parseFocus = (focus?: string) => {
  if (!focus) return null;
  const k = focus.lastIndexOf(":");
  return k > 0 ? { id: focus.slice(0, k), game: Number(focus.slice(k + 1)) || 0 } : { id: focus, game: 0 };
};

function useOpenIds(focusId?: string) {
  const [ids, setIds] = useState<Set<string> | null>(focusId ? new Set([focusId]) : null);
  // Aucune série ouverte par défaut (sauf celle ciblée depuis l'historique d'un joueur).
  const isOpen = (s: Series, _i: number) => (ids ? ids.has(s.id) : false);
  const toggle = (list: Series[], s: Series, o: boolean) => {
    const base = ids || new Set<string>();
    const n = new Set(base);
    if (o) n.add(s.id); else n.delete(s.id);
    setIds(n);
  };
  return { isOpen, toggle };
}

export function Scrims({ focus }: { focus?: string }) {
  const { S, can, openDr } = useApp();
  const [filt, setFilt] = useState("");
  const fo = parseFocus(focus);
  const { isOpen, toggle } = useOpenIds(fo?.id);
  const opps = [...new Set(S.scrims.map((s) => s.opp))].sort();
  const f = opps.includes(filt) ? filt : "";
  const list = S.scrims.filter((s) => !f || s.opp === f).sort((a, b) => byDate(b, a));
  return (
    <>
      <div className="bar2">
        <h1>Scrims</h1>
        <select value={f} onChange={(e) => setFilt(e.target.value)}>
          <option value="">Tous les adversaires</option>
          {opps.map((o) => <option key={o}>{o}</option>)}
        </select>
        {can("coach") && <button className="pri" onClick={() => openDr("scrim")}>+ Saisir un scrim</button>}
      </div>
      {list.length ? list.map((s, i) => <SeriesItem key={s.id} s={s} open={isOpen(s, i)} onToggle={(o) => toggle(list, s, o)} game={fo?.id === s.id ? fo.game : undefined} />) : <EmptyScrims />}
    </>
  );
}

export function Tournois({ focus }: { focus?: string }) {
  const { S, can, openDr } = useApp();
  const [filtC, setFiltC] = useState("");
  const fo = parseFocus(focus);
  const { isOpen, toggle } = useOpenIds(fo?.id);
  const T = S.tournois;
  const cn = (s: Series) => s.comp || "Sans compétition";
  const comps = [...new Set(T.map(cn))].sort();
  const fc = comps.includes(filtC) ? filtC : "";
  const list = T.filter((s) => !fc || cn(s) === fc).sort((a, b) => byDate(b, a));
  return (
    <>
      <div className="bar2">
        <h1>Tournois / Ligue</h1>
        <select value={fc} onChange={(e) => setFiltC(e.target.value)}>
          <option value="">Toutes les compétitions</option>
          {comps.map((o) => <option key={o}>{o}</option>)}
        </select>
        {can("coach") && <button className="pri" onClick={() => openDr("tournoi")}>+ Saisir un match</button>}
      </div>
      {T.length > 0 && (
        <div className="pp-kpis" style={{ marginBottom: 16 }}>
          {comps.map((c) => {
            const L = T.filter((s) => cn(s) === c);
            const w = L.filter((s) => res(s).win).length, l = L.filter((s) => !res(s).win && !res(s).draw).length;
            const gw = L.reduce((t, s) => t + res(s).w, 0), gl = L.reduce((t, s) => t + res(s).l, 0);
            const on = fc === c;
            const toggleC = () => setFiltC(on ? "" : c);
            return (
              <div key={c} className="pp-k clk" role="button" tabIndex={0} title="Filtrer sur cette compétition" onClick={toggleC}
                onKeyDown={(e) => { if (e.key === "Enter") toggleC(); }}
                style={{ "--c": w >= l ? "var(--ok)" : "var(--ko)", ...(on ? { borderColor: "var(--c)" } : {}) } as React.CSSProperties}>
                <span>{c}</span><b>{w}–{l}</b>
                <small>{L.length} match{L.length > 1 ? "s" : ""} · {gw}V–{gl}D en games · {pct(gw, gw + gl)}</small>
              </div>
            );
          })}
        </div>
      )}
      {list.length ? list.map((s, i) => <SeriesItem key={s.id} s={s} tournoi open={isOpen(s, i)} onToggle={(o) => toggle(list, s, o)} game={fo?.id === s.id ? fo.game : undefined} />) : (
        <div className="pn empty">Aucun match de tournoi ou de ligue enregistré pour l’instant.
          {can("coach") && <button className="pri" onClick={() => openDr("tournoi")}>Saisir un match</button>}
        </div>
      )}
    </>
  );
}
