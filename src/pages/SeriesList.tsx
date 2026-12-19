/** Listes Scrims et Tournois / Ligue (une ligne par série) et page dédiée à chaque série. */
import { useState } from "react";
import { useApp } from "../lib/ctx";
import { byDate, fd, fmtOf, pct, res, spch } from "../lib/format";
import type { Series, TeamState } from "../lib/types";
import { Boards } from "../components/Board";
import { Empty } from "../components/Empty";
import { Badge } from "../components/Champ";
import { linkClick, pathOf } from "../components/MobileNav";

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

/** Adresse d'une série (et de l'une de ses games) : /scrims/<id>, /tournois/<id>:<game>. */
const tabOf = (s: Series) => (s.kind === "tournoi" ? "tournois" : "scrims") as "tournois" | "scrims";

/** Ligne compacte d'une série dans la liste : un lien vers sa page. */
function SeriesRow({ s, tournoi }: { s: Series; tournoi?: boolean }) {
  const { S, can, openDr, nav } = useApp();
  const r = res(s);
  const last = s.games[s.games.length - 1];
  const mvp = mvpName(S, s);
  // Le MVP est entouré en doré sur sa vignette de champion ; son nom n'apparaît que s'il n'a pas de vignette.
  const mvpShown = !!mvp && !!last?.picks.some((p) => p.champ && p.pid === s.mvp);
  const tab = tabOf(s);
  return (
    <div className={`sc2${tournoi ? " t" : ""}${r.win ? " sw" : r.draw ? "" : " sl"}`}>
      <a className="sc-row" href={pathOf(tab, s.id)} title={`Voir le ${tournoi ? "match" : "scrim"} contre ${s.opp}`}
        onClick={linkClick(() => { nav(tab, s.id); window.scrollTo(0, 0); })}>
        <span className="mut">{fd(s.date)}</span>
        {tournoi && s.comp ? <span className="cmp">{s.comp}</span> : null}
        {tournoi && s.phase ? <span className="mut">{s.phase}</span> : null}
        <b>{s.opp}</b>
        <span className="fmt">BO{fmtOf(s)}</span>
        <PatchTag s={s} />
        <span className={r.win ? "W" : r.draw ? "" : "L"}>{r.w}–{r.l}</span>
        <span className="gp">{s.games.map((g, i) => <i key={i} className={g.win ? "fw" : "fl"}>{g.win ? "V" : "D"}</i>)}</span>
        <span className="sc-sp" />
        {last?.picks.some((p) => p.champ) && (
          <span className="sc-ch" title="Nos champions sur la dernière game">{last.picks.map((p, i) => (p.champ ? <span key={i} className={p.pid === s.mvp ? "sc-mv" : undefined} title={p.pid === s.mvp ? `MVP du coach : ${mvp}` : undefined}><Badge c={p.champ} /></span> : null))}</span>
        )}
        {mvp && !mvpShown && <span className="sc-mvp" title="MVP du coach">{mvp}</span>}
        <span className="sc-chev" aria-hidden="true">›</span>
      </a>
      {can("coach") && <button type="button" className="sc-ed" onClick={() => openDr(tournoi ? "tournoi" : "scrim", s.id)}>Modifier</button>}
    </div>
  );
}

const mvpName = (S: TeamState, s: Series) => (s.mvp && !s.mvp.startsWith("e:") ? S.players.find((p) => p.id === s.mvp)?.name || "" : "");

/** Cible « idSérie:indexGame » transmise dans l'adresse (/scrims/…). */
const parseFocus = (focus?: string) => {
  if (!focus) return null;
  const k = focus.lastIndexOf(":");
  return k > 0 ? { id: focus.slice(0, k), game: Number(focus.slice(k + 1)) || 0 } : { id: focus, game: 0 };
};

/** Page dédiée à une série (scrim ou match de tournoi) : en-tête, objectif et bilan, notes, puis le détail des games. */
function SeriesPage({ id, game, tournoi }: { id: string; game: number; tournoi?: boolean }) {
  const { S, can, openDr, nav } = useApp();
  const listTab = tournoi ? "tournois" : "scrims";
  const back = (
    <a className="sp-back" href={pathOf(listTab)} onClick={linkClick(() => { nav(listTab); window.scrollTo(0, 0); })}>
      ‹ {tournoi ? "Tournois / Ligue" : "Scrims"}
    </a>
  );
  const s = [...S.scrims, ...S.tournois].find((x) => x.id === id);
  if (!s) {
    return (
      <>
        {back}
        <Empty icon={listTab} title={tournoi ? "Match introuvable" : "Scrim introuvable"}
          action={<button type="button" className="pri" onClick={() => nav(listTab)}>Voir la liste</button>}>
          Il a peut-être été supprimé.
        </Empty>
      </>
    );
  }
  const t = s.kind === "tournoi";
  const tab = tabOf(s);
  const r = res(s);
  const mvp = mvpName(S, s);
  const p = spch(s);
  // Précédent / suivant dans l'ordre des dates, parmi les séries du même type.
  const all = [...(t ? S.tournois : S.scrims)].sort(byDate);
  const k = all.findIndex((x) => x.id === s.id);
  const prev = k > 0 ? all[k - 1] : undefined, next = k >= 0 && k < all.length - 1 ? all[k + 1] : undefined;
  const step = (x: Series | undefined, dir: "p" | "n") => x ? (
    <a className={`sp-nav ${dir}`} href={pathOf(tab, x.id)} title={`${dir === "p" ? "Précédent" : "Suivant"} : ${x.opp}, le ${fd(x.date)}`}
      onClick={linkClick(() => { nav(tab, x.id); window.scrollTo(0, 0); })}>
      {dir === "p" && "‹ "}<small>{dir === "p" ? "Précédent" : "Suivant"}</small><b>{x.opp}</b>{dir === "n" && " ›"}
    </a>
  ) : null;
  return (
    <>
      <div className="sp-top">
        {back}
        <span className="sc-sp" />
        {step(prev, "p")}
        {step(next, "n")}
      </div>
      <header className={`sp-hd${r.win ? " sw" : r.draw ? "" : " sl"}`}>
        <div className="sp-ti">
          <span className="sp-meta">
            <em className={t ? "m" : "s"}>{t ? "Match officiel" : "Scrim"}</em>
            {t && s.comp ? <span className="cmp">{s.comp}</span> : null}
            {t && s.phase ? <span className="mut">{s.phase}</span> : null}
            <span className="mut">{fd(s.date)}</span>
          </span>
          <h1>{s.opp}</h1>
          <span className="sp-meta">
            <span className="fmt">BO{fmtOf(s)}</span>
            {p.length ? <span className="fmt pch" title="Patch">Patch {p.join(" / ")}</span> : null}
            {mvp && <span className="sp-mvp" title="MVP du coach"><small>MVP</small>{mvp}</span>}
          </span>
        </div>
        <div className="sp-sc">
          <b className={r.win ? "W" : r.draw ? "" : "L"}>{r.w}–{r.l}</b>
          <span className="gp">{s.games.map((g, i) => <i key={i} className={g.win ? "fw" : "fl"}>{g.win ? "V" : "D"}</i>)}</span>
          <small className="mut">{r.win ? "Victoire" : r.draw ? "Égalité" : "Défaite"}</small>
        </div>
        {can("coach") && <button type="button" className="sp-ed" onClick={() => openDr(t ? "tournoi" : "scrim", s.id)}>Modifier</button>}
      </header>
      {s.goal ? <GoalReview s={s} /> : null}
      {s.notes ? <div className="sp-notes"><b>Notes</b><p>{s.notes}</p></div> : null}
      {s.games.length ? <div className="sp-games"><Boards s={s} initial={game} /></div>
        : <Empty small icon={listTab} title="Aucune game saisie">{can("coach") ? "Ajoute les games avec « Modifier »." : "Les games n’ont pas encore été saisies."}</Empty>}
    </>
  );
}

export function Scrims({ focus }: { focus?: string }) {
  const { S, can, openDr } = useApp();
  const [filt, setFilt] = useState("");
  const [rf, setRf] = useState<"" | "w" | "l">("");
  const fo = parseFocus(focus);
  // Patchs du plus récent au plus ancien (un BO joué sur deux patchs compte pour les deux).
  const cnt = new Map<string, number>();
  S.scrims.forEach((s) => spch(s).forEach((p) => cnt.set(p, (cnt.get(p) || 0) + 1)));
  const patches = [...cnt.keys()].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const f = patches.includes(filt) ? filt : "";
  if (fo) return <SeriesPage id={fo.id} game={fo.game} />;
  const list = S.scrims.filter((s) => (!f || spch(s).includes(f)) && (!rf || (rf === "w" ? res(s).win : !res(s).win && !res(s).draw))).sort((a, b) => byDate(b, a));
  return (
    <>
      <div className="bar2">
        <h1>Scrims</h1>
        {can("coach") && <button className="pri" onClick={() => openDr("scrim")}>+ Saisir un scrim</button>}
      </div>
      {S.scrims.length > 1 && (
        <div className="chips-bar">
          <Chips label="Résultat" value={rf} onChange={(v) => setRf(v as "" | "w" | "l")} options={[["", "Tous"], ["w", "Victoires"], ["l", "Défaites"]]} />
          {patches.length > 1 && <Chips label="Patch" value={f} onChange={setFilt} options={[["", "Tous"], ...patches.map((p) => [p, `${p} · ${cnt.get(p)}`] as [string, string])]} />}
        </div>
      )}
      {list.length ? list.map((s) => <SeriesRow key={s.id} s={s} />)
        : S.scrims.length ? <Empty small icon="scrims" title="Aucun scrim avec ces filtres" action={<button type="button" className="pri" onClick={() => { setFilt(""); setRf(""); }}>Voir tous les scrims</button>} />
        : <EmptyScrims />}
      {list.length > 0 && list.length < 4 && can("coach") && <button type="button" className="add-more" onClick={() => openDr("scrim")}>+ Saisir le prochain scrim</button>}
    </>
  );
}

export function Tournois({ focus }: { focus?: string }) {
  const { S, can, openDr } = useApp();
  const [filtC, setFiltC] = useState("");
  const fo = parseFocus(focus);
  if (fo) return <SeriesPage id={fo.id} game={fo.game} tournoi />;
  const T = S.tournois;
  const cn = (s: Series) => s.comp || "Sans compétition";
  const comps = [...new Set(T.map(cn))].sort();
  const fc = comps.includes(filtC) ? filtC : "";
  const list = T.filter((s) => !fc || cn(s) === fc).sort((a, b) => byDate(b, a));
  return (
    <>
      <div className="bar2">
        <h1>Tournois / Ligue</h1>
        {can("coach") && <button className="pri" onClick={() => openDr("tournoi")}>+ Saisir un match</button>}
      </div>
      {comps.length > 1 && <div className="chips-bar"><Chips label="Compétition" value={fc} onChange={setFiltC} options={[["", "Toutes"], ...comps.map((c) => [c, c] as [string, string])]} /></div>}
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
      {list.length ? list.map((s) => <SeriesRow key={s.id} s={s} tournoi />) : (
        <Empty icon="tournois" title="Aucun match officiel pour l’instant"
          action={can("coach") && <button className="pri" onClick={() => openDr("tournoi")}>Saisir un match</button>}>
          Les matchs de tournoi et de ligue sont suivis à part des scrims, avec leur propre bilan par compétition.
        </Empty>
      )}
    </>
  );
}

/** Filtre en étiquettes : un clic pour choisir, l'étiquette active est remplie. */
function Chips({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      <span className="chips-l">{label}</span>
      {options.map(([v, l]) => (
        <button key={v || "_all"} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : undefined} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}
