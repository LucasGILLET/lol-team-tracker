/** Listes Scrims et Tournois / Ligue (séries dépliables), portées de la v60. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { byDate, fd, fmtOf, pct, res, spch } from "../lib/format";
import type { Series } from "../lib/types";
import { Boards } from "../components/Board";
import { Empty } from "../components/Empty";

export function EmptyScrims() {
  const { can, openDr } = useApp();
  return (
    <Empty icon="scrims" title="Aucun scrim pour l’instant"
      action={can("coach") && <button className="pri" onClick={() => openDr("scrim")}>Saisir un scrim</button>}>
      Chaque scrim saisi ou importé alimente les stats, la draft et la préparation des prochains adversaires.
    </Empty>
  );
}

const PatchTag = ({ s }: { s: Series }) => {
  const p = spch(s);
  return p.length ? <span className="fmt pch" title="Patch">Patch {p.join(" / ")}</span> : null;
};

const GOAL_OK: { k: "yes" | "partial" | "no"; l: string }[] = [{ k: "yes", l: "Atteint" }, { k: "partial", l: "En partie" }, { k: "no", l: "Pas atteint" }];

/** Objectif du scrim et son bilan : le coach coche atteint / en partie / pas atteint et ajoute une note. */
function GoalReview({ s }: { s: Series }) {
  const { can, saveSeries } = useApp();
  const [note, setNote] = useState(s.goalNote || "");
  const [busy, setBusy] = useState(false);
  const ok = s.goalOk || "";
  const save = async (o: Partial<Series>) => {
    setBusy(true);
    try { await saveSeries({ ...s, ...o }); } finally { setBusy(false); }
  };
  const cur = GOAL_OK.find((x) => x.k === ok);
  return (
    <div className={`sgoal${ok ? " gk-" + ok : ""}`}>
      <b>Objectif</b><span>{s.goal}</span>
      {can("coach") ? (
        <>
          <span className="gk" role="radiogroup" aria-label="Bilan de l’objectif">
            {GOAL_OK.map((x) => (
              <button key={x.k} type="button" role="radio" aria-checked={ok === x.k} disabled={busy} className={ok === x.k ? "on " + x.k : ""}
                onClick={() => void save({ goalOk: ok === x.k ? "" : x.k })}>{x.l}</button>
            ))}
          </span>
          {ok && (
            <input className="gk-n" placeholder="Note sur l’objectif (ce qui a marché, ce qui manque…)" value={note} maxLength={500}
              onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (s.goalNote || "")) void save({ goalNote: note.trim() }); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          )}
        </>
      ) : (
        <>
          {cur && <span className={"gk-b " + cur.k}>{cur.l}</span>}
          {s.goalNote && <span className="gk-t mut">{s.goalNote}</span>}
        </>
      )}
    </div>
  );
}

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
        <span className="gp">{s.games.map((g, i) => <i key={i} className={g.win ? "fw" : "fl"}>{g.win ? "V" : "D"}</i>)}</span>
        {can("coach") && <button onClick={(e) => { e.preventDefault(); openDr(tournoi ? "tournoi" : "scrim", s.id); }}>Modifier</button>}
      </summary>
      {s.goal ? <GoalReview s={s} /> : null}
      {s.notes ? <p className="mut">{s.notes}</p> : null}
      <div className="lz">{(open || seen) && <Boards s={s} initial={game} />}</div>
    </details>
  );
}

/** Cible « idSérie:indexGame » transmise dans l'adresse (/scrims/…). */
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
      {list.length > 0 && list.length < 4 && can("coach") && <button type="button" className="add-more" onClick={() => openDr("scrim")}>+ Saisir le prochain scrim</button>}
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
        <Empty icon="tournois" title="Aucun match officiel pour l’instant"
          action={can("coach") && <button className="pri" onClick={() => openDr("tournoi")}>Saisir un match</button>}>
          Les matchs de tournoi et de ligue sont suivis à part des scrims, avec leur propre bilan par compétition.
        </Empty>
      )}
    </>
  );
}
