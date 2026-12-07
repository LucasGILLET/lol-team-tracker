/** Draft d'une game : affichage (picks numérotés dans l'ordre, bans sans ordre) et saisie par le coach. */
import { useMemo, useRef, useState } from "react";
import { Modal } from "./Modal";
import { useApp } from "../lib/ctx";
import { CHAMPS, norm } from "../lib/dd";
import { emptyDraft, fearlessBefore, ORDER, ourSide, prefill, stepsOf, toPlace, type DSide } from "../lib/draft";
import type { Draft, Series } from "../lib/types";
import { Badge } from "./Champ";

const sideName = (d: DSide, us: DSide, team: string, opp: string) => (d === us ? team : opp);

/** Une colonne de la draft (un côté) : bans puis picks, chaque case avec son numéro d'étape. */
function Column({ side, d, us, team, opp, cur, onPick }: {
  side: DSide; d: Draft; us: DSide; team: string; opp: string; cur?: number; onPick?: (i: number) => void;
}) {
  const bans = stepsOf(side, "ban"), picks = stepsOf(side, "pick");
  const Slot = ({ i, big }: { i: number; big?: boolean }) => {
    const c = d.s[i];
    const cls = `dr-slot${big ? " pk" : " bn"}${c ? "" : " dr-e"}${cur === i ? " cur" : ""}${onPick ? " edit" : ""}`;
    const inner = (
      <>
        {big && <span className="dr-n">{i + 1}</span>}
        <span className="dr-ic">{c ? <Badge c={c} /> : null}</span>
        {big && <span className="dr-c">{c || (onPick ? "Choisir…" : "—")}</span>}
      </>
    );
    return onPick
      ? <button type="button" className={cls} onClick={() => onPick(i)} aria-label={`${big ? `Étape ${i + 1} : pick` : "Ban"} ${side === "B" ? "bleu" : "rouge"}${c ? `, ${c}` : ""}`} aria-pressed={cur === i}>{inner}</button>
      : <div className={cls} title={c ? (big ? `${i + 1}. Pick : ${c}` : `Ban : ${c}`) : undefined}>{inner}</div>;
  };
  return (
    <div className={`dr-col ${side === "B" ? "b" : "r"}${side === us ? " us" : ""}`}>
      <div className="dr-h"><i />{sideName(side, us, team, opp)}<small>{side === "B" ? "Bleu" : "Rouge"}</small></div>
      <div className="dr-bans">
        {bans.slice(0, 3).map((i) => <Slot key={i} i={i} />)}
        <span className="dr-sep" aria-hidden="true" />
        {bans.slice(3).map((i) => <Slot key={i} i={i} />)}
      </div>
      <div className="dr-picks">{picks.map((i) => <Slot key={i} i={i} big />)}</div>
    </div>
  );
}

/** Affichage de la draft dans la fiche d'une game. */
export function DraftView({ s, gi, team }: { s: Series; gi: number; team: string }) {
  const { can } = useApp();
  const g = s.games[gi];
  const [edit, setEdit] = useState(false);
  const us = ourSide(g, s);
  const d = g.draft;
  if (!d && !can("coach")) return null;
  return (
    <div className="flow drf">
      <div className="flow-h">
        <b>Draft</b>
        {d?.url ? <a className="mut small" href={d.url} target="_blank" rel="noopener noreferrer">Voir sur le site de draft ↗</a> : null}
        {can("coach") && <button className="lnk" onClick={() => setEdit(true)}>{d ? "Modifier la draft" : "+ Saisir la draft"}</button>}
      </div>
      {d ? (
        <div className="dr-board">
          <Column side="B" d={d} us={us} team={team} opp={s.opp} />
          <Column side="R" d={d} us={us} team={team} opp={s.opp} />
        </div>
      ) : (
        <p className="mut small" style={{ margin: 0 }}>Pas encore de draft pour cette game : l’ordre des bans et des picks (first pick, blind / counter…).</p>
      )}
      {edit && <DraftEditor s={s} gi={gi} team={team} onClose={() => setEdit(false)} />}
    </div>
  );
}

/** Fenêtre de saisie : on choisit une case, puis un champion ; la case suivante de l'ordre officiel est sélectionnée. */
function DraftEditor({ s, gi, team, onClose }: { s: Series; gi: number; team: string; onClose: () => void }) {
  const { saveSeries, toast } = useApp();
  const g = s.games[gi];
  const us = ourSide(g, s);
  const [d, setD] = useState<Draft>(() => (g.draft ? { s: [...g.draft.s], url: g.draft.url || "" } : { ...prefill(g, s), url: "" }));
  const firstEmpty = (x: Draft, from = 0) => { for (let k = 0; k < 20; k++) { const i = (from + k) % 20; if (!x.s[i]) return i; } return -1; };
  const [cur, setCur] = useState(() => Math.max(0, firstEmpty(d)));
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const fearless = useMemo(() => fearlessBefore(s, gi), [s, gi]);
  const place = toPlace(g, d);
  const used = new Set(d.s.filter(Boolean));
  const step = ORDER[cur];
  // Un champion joué dans la game ne peut pas avoir été banni.
  const inGame = useMemo(() => new Set([...g.picks, ...(g.epicks || [])].map((p) => p.champ).filter(Boolean)), [g]);
  const noBan = (c: string) => step?.t === "ban" && inGame.has(c);


  const choose = (c: string) => {
    if (cur < 0 || noBan(c)) return;
    const next = { ...d, s: d.s.map((x, i) => (i === cur ? c : x)) };
    setD(next);
    setQ("");
    const nx = firstEmpty(next, cur + 1);
    if (nx >= 0) setCur(nx);
    search.current?.focus();
  };
  const clear = () => setD({ ...d, s: d.s.map((x, i) => (i === cur ? "" : x)) });
  const save = async (draft: Draft | null) => {
    setBusy(true);
    try {
      await saveSeries({ ...s, games: s.games.map((x, k) => (k === gi ? { ...x, draft } : x)) });
      toast(draft ? "Draft enregistrée." : "Draft supprimée.");
      onClose();
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };

  const nq = norm(q);
  // Nom exact d'abord, puis les noms qui commencent par la recherche (« Vi » → Vi avant Anivia)
  const rank = (c: string) => { const n = norm(c); return n === nq ? 0 : n.startsWith(nq) ? 1 : 2; };
  const list = nq ? CHAMPS.filter((c) => norm(c).includes(nq)).sort((a, b) => rank(a) - rank(b)) : CHAMPS;
  const Chip = ({ c }: { c: string }) => (
    <button type="button" className="dr-chip" onClick={() => choose(c)} title={c}><Badge c={c} /><span>{c}</span></button>
  );

  return (
    <Modal className="dre" label={`Draft de la game ${gi + 1}`} onClose={onClose}>
        <h2>Draft · Game {gi + 1}</h2>
        <div className="gdm-s">{team} vs {s.opp} · {us === "B" ? "nous sommes côté bleu (premier pick)" : "nous sommes côté rouge"}</div>

        <div className="dr-board">
          <Column side="B" d={d} us={us} team={team} opp={s.opp} cur={cur} onPick={setCur} />
          <Column side="R" d={d} us={us} team={team} opp={s.opp} cur={cur} onPick={setCur} />
        </div>

        <div className="dre-step">
          {step ? (
            <span>{step.t === "ban"
              ? <><b className={step.side === "B" ? "b" : "r"}>Ban {step.side === "B" ? "bleu" : "rouge"}</b> ({sideName(step.side, us, team, s.opp)}) · les champions joués dans la game ne peuvent pas être bannis</>
              : <>Étape {cur + 1} / 20 : <b className={step.side === "B" ? "b" : "r"}>Pick {step.side === "B" ? "bleu" : "rouge"} {step.n}</b> ({sideName(step.side, us, team, s.opp)})</>}</span>
          ) : null}
          {d.s[cur] ? <button type="button" className="lnk" onClick={clear}>Vider cette case</button> : null}
        </div>

        {step?.t !== "ban" && (place.us.length > 0 || place.them.length > 0) && (
          <div className="dre-place">
            <small>Champions de la game à placer</small>
            <div>
              {place.us.map((c) => <Chip key={"u" + c} c={c} />)}
              {place.them.length > 0 && place.us.length > 0 && <span className="dr-sep" aria-hidden="true" />}
              {place.them.map((c) => <Chip key={"t" + c} c={c} />)}
            </div>
          </div>
        )}

        <input ref={search} className="dre-q" placeholder="Rechercher un champion…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && list.length) { const c = list.find((x) => !used.has(x) && !noBan(x)); if (c) choose(c); } }} />
        <div className="dre-grid" role="listbox" aria-label="Champions">
          {list.map((c) => {
            const taken = used.has(c), fl = fearless.has(c), nb = noBan(c);
            return (
              <button type="button" key={c} role="option" aria-selected={d.s[cur] === c} className={`dre-ch${taken || nb ? " taken" : ""}${fl ? " fl" : ""}`} disabled={taken || nb}
                title={taken ? `${c} : déjà dans la draft` : nb ? `${c} : joué dans cette game, il ne peut pas être banni` : fl ? `${c} : déjà joué dans la série (fearless)` : c} onClick={() => choose(c)}>
                <Badge c={c} /><span>{c}</span>
              </button>
            );
          })}
          {!list.length && <p className="mut small">Aucun champion ne correspond.</p>}
        </div>
        {fearless.size > 0 && <p className="mut small" style={{ margin: "6px 0 0" }}>Les champions barrés ont déjà été joués dans une game précédente de la série (fearless).</p>}

        <div className="row dre-url">
          <b>Lien</b>
          <input placeholder="Lien de la draft (drafter.lol…), facultatif" value={d.url || ""} onChange={(e) => setD({ ...d, url: e.target.value })} />
        </div>
        <div className="sbar">
          <button className="pri wide" disabled={busy} onClick={() => void save({ s: d.s, url: (d.url || "").trim() })}>Enregistrer la draft</button>
          {g.draft ? <button className="del" disabled={busy} onClick={() => { if (confirm("Supprimer la draft de cette game ?")) void save(null); }}>Supprimer</button> : null}
          <button disabled={busy} onClick={() => setD({ ...emptyDraft(), url: d.url })}>Tout vider</button>
        </div>
    </Modal>
  );
}
