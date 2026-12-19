/** Panneau latéral « Saisir des données » : scrim, tournoi, disponibilités, équipe, compte. */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useApp, type DrTab } from "../lib/ctx";
import { DAYS, fT, fmtOf, isoD, pT } from "../lib/format";
import { canonChamp } from "../lib/dd";
import { ROLES, type Game, type Pick, type Planned, type Player, type Series, type Side } from "../lib/types";
import { RiotIdInput } from "./RiotId";
import { ChampInput } from "./ChampInput";
import { EventsEditor, fromExtras, PlayerExtrasEditor, toExtras, type Extras } from "./GameExtras";
import { RoleIcon } from "./icons";
import { LogoField } from "./TeamLogo";
import { useInstall } from "../lib/install";
import { availAt, availOf, dayKey, mondayOf, slotsOn, tplKey, weekDates } from "../lib/avail";
import { ALL_SLOTS, hasSlot } from "../lib/slots";

const ST = ["—", "✓", "~", "✗"];

export function Drawer({ open, tab, editId, onTab, onClose }: {
  open: boolean; tab: DrTab; editId: string | null; onTab: (t: DrTab) => void; onClose: () => void;
}) {
  const { can } = useApp();
  const T: [DrTab, string][] = can("coach")
    ? [["planifier", "Planifier"], ["scrim", "Résultat scrim"], ["tournoi", "Résultat tournoi"], ["dispos", "Disponibilités"], ["equipe", "Équipe"], ["compte", "Mon compte"]]
    : [["dispos", "Disponibilités"], ["compte", "Mon compte"]];
  const cur = T.some(([k]) => k === tab) ? tab : T[0][0];
  return (
    <>
      <div id="ov" onClick={onClose} />
      <aside id="dr" aria-hidden={!open}>
        <div className="dh"><b>Saisir des données</b><button onClick={onClose}>Fermer</button></div>
        <div id="drt">{T.map(([k, v]) => <button key={k} className={k === cur ? "on" : ""} onClick={() => onTab(k)}>{v}</button>)}</div>
        <div id="drb">
          {open && (cur === "scrim" || cur === "tournoi") && <SeriesForm key={cur + (editId || "new")} tournoi={cur === "tournoi"} editId={editId} onDone={onClose} />}
          {open && cur === "planifier" && <PlanForm key={editId || "new"} editId={editId} />}
          {open && cur === "dispos" && <DisposForm />}
          {open && cur === "equipe" && <TeamForm />}
          {open && cur === "compte" && <AccountForm />}
        </div>
      </aside>
    </>
  );
}

// ------------------------------------------------------------------ scrim / tournoi
type PF = Record<"champ" | "k" | "d" | "a" | "cs" | "g" | "gd15" | "gd25" | "sk" | "sd" | "dmg" | "vs" | "wp" | "wk" | "cw", string>;
interface FG { key: number; win: boolean; side: Side; dur: string; bo: string; bt: string; rows: Record<string, { p: PF; e: PF }>; lcuGameId?: number | null; keep: Record<string, Pick | undefined>; events?: Game["events"];
  /** Niveau, sorts, runes, items, quête… éditables à la main (remplis par l'import). */
  ext: Record<string, { p: Extras; e: Extras }>;
  /** MVP de la game désigné par le coach. */
  mvp: string;
  /** Draft (éditée depuis la fiche de la game, conservée ici). */
  draft?: Game["draft"]; review?: Game["review"] }

const emptyPF = (): PF => ({ champ: "", k: "0", d: "0", a: "0", cs: "0", g: "0", gd15: "", gd25: "", sk: "", sd: "", dmg: "", vs: "", wp: "", wk: "", cw: "" });
const toPF = (p?: Pick): PF => p ? {
  champ: p.champ || "", k: String(p.k ?? 0), d: String(p.d ?? 0), a: String(p.a ?? 0), cs: String(p.cs || 0), g: String(p.g || 0),
  gd15: p.gd15 == null ? "" : String(p.gd15), gd25: p.gd25 == null ? "" : String(p.gd25), sk: p.sk == null ? "" : String(p.sk),
  sd: p.sd == null ? "" : String(p.sd), dmg: p.dmg == null ? "" : String(p.dmg),
  vs: p.vs == null ? "" : String(p.vs), wp: p.wp == null ? "" : String(p.wp), wk: p.wk == null ? "" : String(p.wk), cw: p.cw == null ? "" : String(p.cw),
} : emptyPF();
let gameKey = 1;

function SeriesForm({ tournoi, editId, onDone }: { tournoi: boolean; editId: string | null; onDone: () => void }) {
  const { S, roster, saveSeries, patchState, toast, nav } = useApp();
  const coll = tournoi ? S.tournois : S.scrims;
  const es = editId ? coll.find((x) => x.id === editId) : undefined;
  const players: Player[] = [...roster];
  es?.games.forEach((g) => g.picks.forEach((p) => {
    const pl = S.players.find((x) => x.id === p.pid);
    if (pl && !players.some((x) => x.id === pl.id)) players.push(pl);
  }));
  const [date, setDate] = useState(es?.date || isoD(new Date()));
  const [opp, setOpp] = useState(es?.opp || "");
  const [comp, setComp] = useState(es?.comp || "");
  const [phase, setPhase] = useState(es?.phase || "");
  const [fmt, setFmt] = useState(String(es ? fmtOf(es) : 3));
  const [patch, setPatch] = useState(es?.patch || es?.games.find((g) => g.patch)?.patch || "");
  const [side, setSide] = useState<Side>(es?.side || "Blue");
  const [notes, setNotes] = useState(es?.notes || "");
  const [goal, setGoal] = useState(es?.goal || "");
  const [mvp, setMvp] = useState(es?.mvp || "");
  // Objectif repris du créneau planifié (même jour, même adversaire) si on ne l'a pas saisi.
  const plannedGoal = S.planned.find((p) => p.date === date && p.opp.trim().toLowerCase() === opp.trim().toLowerCase())?.goal || "";
  const fromGame = (g?: Game, idx = 0): FG => {
    const rows: FG["rows"] = {};
    const keep: FG["keep"] = {};
    const ext: FG["ext"] = {};
    players.forEach((pl) => {
      const j = g ? g.picks.findIndex((x) => x.pid === pl.id) : -1;
      const pk = j >= 0 ? g!.picks[j] : undefined, ek = j >= 0 ? (g!.epicks || [])[j] : undefined;
      rows[pl.id] = { p: toPF(pk), e: toPF(ek) };
      ext[pl.id] = { p: toExtras(pk), e: toExtras(ek) };
      if (j >= 0) { keep[pl.id] = pk; keep["e:" + pl.id] = ek; }
    });
    const s0 = es?.side || side;
    return {
      key: gameKey++, win: g ? g.win : true, side: g?.side || (idx % 2 ? (s0 === "Blue" ? "Red" : "Blue") : s0),
      dur: g?.dur ? fT(g.dur) : "", bo: g?.bo || "", bt: g?.bt || "", rows, lcuGameId: g?.lcuGameId ?? null, keep, events: g?.events, ext, mvp: g?.mvp || "", draft: g?.draft, review: g?.review,
    };
  };
  const [games, setGames] = useState<FG[]>(() => (es ? es.games.map((g, i) => fromGame(g, i)) : [fromGame(undefined, 0)]));
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Set<string>>(new Set());
  const toggleDetail = (k: string) => setDetail((d) => { const n = new Set(d); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const setExt = (i: number, pid: string, who: "p" | "e", v: Extras) =>
    upd(i, (g) => ({ ...g, ext: { ...g.ext, [pid]: { ...g.ext[pid], [who]: v } } }));
  const opps = [...new Set(coll.map((s) => s.opp))];
  const comps = [...new Set(S.tournois.map((s) => s.comp).filter(Boolean))];
  const phases = [...new Set(S.tournois.map((s) => s.phase).filter(Boolean))];

  const upd = (i: number, f: (g: FG) => FG) => setGames((gs) => gs.map((g, k) => (k === i ? f(g) : g)));
  const setCell = (i: number, pid: string, who: "p" | "e", field: keyof PF, v: string) =>
    upd(i, (g) => ({ ...g, rows: { ...g.rows, [pid]: { ...g.rows[pid], [who]: { ...g.rows[pid][who], [field]: v } } } }));
  const mv = (i: number, d: number) => setGames((gs) => {
    const j = i + d;
    if (j < 0 || j >= gs.length) return gs;
    const n = [...gs]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });

  const save = async () => {
    if (!opp.trim()) { alert("Indique l’adversaire."); return; }
    const num = (v: string) => +v || 0;
    const nv = (v: string) => (v.trim() === "" ? null : +v);
    const toPick = (pid: string, f: PF, extra?: Pick, x?: Extras): Pick => ({
      pid, champ: f.champ.trim() ? canonChamp(f.champ) : "", k: num(f.k), d: num(f.d), a: num(f.a), cs: num(f.cs), g: num(f.g),
      gd15: nv(f.gd15), gd25: nv(f.gd25), sk: nv(f.sk), sd: nv(f.sd), dmg: nv(f.dmg),
      vs: nv(f.vs), wp: nv(f.wp), wk: nv(f.wk), cw: nv(f.cw),
      ...(extra?.build ? { build: extra.build } : {}), ...(extra?.gf ? { gf: extra.gf } : {}), ...(extra?.pos ? { pos: extra.pos } : {}),
      // Skin : gardé tant que le champion n'a pas été changé à la main.
      ...(extra?.skin && extra.champ && canonChamp(f.champ) === extra.champ ? { skin: extra.skin } : {}),
      ...(x ? fromExtras(x) : {}),
    });
    const isEmpty = (f: PF) => !f.champ.trim() && ["k", "d", "a", "cs", "g"].every((k) => !+f[k as keyof PF]);
    const out: Game[] = games.map((g) => {
      const picks: Pick[] = [], epicks: Pick[] = [];
      players.forEach((pl) => {
        const r = g.rows[pl.id];
        if (!r || (isEmpty(r.p) && isEmpty(r.e))) return;
        const x = g.ext[pl.id];
        picks.push(toPick(pl.id, r.p, g.keep[pl.id], x?.p));
        const e = toPick(pl.id, r.e);
        const ek = g.keep["e:" + pl.id];
        epicks.push({ pid: e.pid, champ: e.champ, k: e.k, d: e.d, a: e.a, cs: e.cs, g: e.g, vs: e.vs,
          ...(x ? fromExtras(x.e) : {}), ...(x?.e.cw.trim() ? { cw: +x.e.cw || 0 } : {}),
          // Or minute par minute et positions du vis-à-vis (venus de l'import) : gardés tels quels.
          ...(ek?.gf ? { gf: ek.gf } : {}), ...(ek?.pos ? { pos: ek.pos } : {}),
          ...(ek?.skin && ek.champ && e.champ === ek.champ ? { skin: ek.skin } : {}) });
      });
      return { win: g.win, side: g.side, dur: pT(g.dur), patch: patch.trim(), bo: g.bo, bt: g.bt, picks, epicks, lcuGameId: g.lcuGameId ?? null, events: g.events || [], mvp: g.mvp, draft: g.draft ?? null, review: g.review ?? null };
    });
    const s: Series = {
      id: es?.id || "", kind: tournoi ? "tournoi" : "scrim", date, opp: opp.trim(), fmt: +fmt, patch: patch.trim(), side,
      notes: notes.trim(), comp: tournoi ? comp.trim() : "", phase: tournoi ? phase.trim() : "", goal: (goal.trim() || plannedGoal).slice(0, 300), mvp, games: out,
      goalOk: es?.goalOk || "", goalNote: es?.goalNote || "",
    };
    setBusy(true);
    try {
      await saveSeries(s);
      toast(tournoi ? "Match enregistré." : "Scrim enregistré.");
      // Nouvelle série : retour à la liste ; série modifiée : on reste où l'on est (sa page ou la liste).
      if (!es) nav(tournoi ? "tournois" : "scrims");
      onDone();
    } catch { /* message déjà affiché */ } finally { setBusy(false); }
  };

  const del = async () => {
    if (!es || !confirm(tournoi ? "Supprimer ce match ?" : "Supprimer ce scrim ?")) return;
    try {
      await api("DELETE", `/api/series/${encodeURIComponent(es.id)}`);
      patchState((st) => ({ ...st, scrims: st.scrims.filter((x) => x.id !== es.id), tournois: st.tournois.filter((x) => x.id !== es.id) }));
      toast("Supprimé.");
      onDone();
    } catch (e) { toast((e as Error).message, "err"); }
  };

  const numIn = (i: number, pid: string, who: "p" | "e", f: keyof PF, cls = "n", extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <td><input className={cls} type="number" value={games[i].rows[pid][who][f]} onChange={(e) => setCell(i, pid, who, f, e.target.value)} {...extra} /></td>
  );

  return (
    <>
      {es && <p className="mut" style={{ marginTop: 0 }}>Modification {tournoi ? "du match" : "du scrim"} contre <b>{es.opp}</b> du {es.date.split("-").reverse().join("/")}.</p>}
      <div className="row">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <input list="opps" placeholder="Adversaire" value={opp} onChange={(e) => setOpp(e.target.value)} />
        <datalist id="opps">{opps.map((o) => <option key={o} value={o} />)}</datalist>
        {tournoi && <>
          <input list="comps" placeholder="Tournoi / ligue (ex. Division 2)" value={comp} onChange={(e) => setComp(e.target.value)} />
          <datalist id="comps">{comps.map((o) => <option key={o} value={o} />)}</datalist>
          <input list="phases" placeholder="Phase (ex. Journée 3, Quart de finale)" value={phase} onChange={(e) => setPhase(e.target.value)} />
          <datalist id="phases">{phases.map((o) => <option key={o} value={o} />)}</datalist>
        </>}
        <select value={fmt} onChange={(e) => setFmt(e.target.value)}>
          <option value="1">BO1</option><option value="3">BO3</option><option value="5">BO5</option>
        </select>
        <input placeholder="Patch (ex. 15.24)" autoComplete="off" style={{ width: 150 }} title="Patch du BO : appliqué à toutes les games" value={patch} onChange={(e) => setPatch(e.target.value)} />
        <select value={side} onChange={(e) => setSide(e.target.value as Side)}>
          <option value="Blue">Blue side (game 1)</option><option value="Red">Red side (game 1)</option>
        </select>
      </div>
      {games.map((g, i) => (
        <div className="game" key={g.key}>
          <div className="row">
            <b className="gn">Game {i + 1}</b>
            <button type="button" title="Monter" onClick={() => mv(i, -1)}>↑</button>
            <button type="button" title="Descendre" onClick={() => mv(i, 1)}>↓</button>
            <select value={g.win ? "1" : "0"} onChange={(e) => upd(i, (x) => ({ ...x, win: e.target.value === "1" }))}><option value="1">Victoire</option><option value="0">Défaite</option></select>
            <select value={g.side} onChange={(e) => upd(i, (x) => ({ ...x, side: e.target.value as Side }))}><option value="Blue">Blue side</option><option value="Red">Red side</option></select>
            <input placeholder="Durée (ex. 32:15)" style={{ width: 150 }} value={g.dur} onChange={(e) => upd(i, (x) => ({ ...x, dur: e.target.value }))} />
            {g.lcuGameId ? <span className="fmt" title="Partie importée depuis le client">Import #{g.lcuGameId}</span> : null}
            <select value={g.mvp} onChange={(e) => upd(i, (x) => ({ ...x, mvp: e.target.value }))} title="MVP de la game désigné par le coach">
              <option value="">★ MVP coach : —</option>
              {players.map((pl) => <option key={pl.id} value={pl.id}>★ {pl.name}</option>)}
              {players.map((pl) => <option key={"e" + pl.id} value={"e:" + pl.id}>★ Adversaire face à {pl.name}</option>)}
            </select>
            <button type="button" className="del" onClick={() => { if (games.length < 2) { alert("Garde au moins une game."); return; } setGames(games.filter((_, k) => k !== i)); }}>Supprimer cette game</button>
          </div>
          <div className="scroll">
            <table className="pk">
              <tbody>
                <tr><th>Notre équipe</th><th>Champion</th><th>K</th><th>D</th><th>A</th><th>CS</th><th>Or</th><th>GD@15</th><th>GD@25</th><th>Solo K</th><th>Solo D</th><th>Dégâts</th><th>Vision</th><th>Wards</th><th>W. détr.</th><th>Pinks</th><th className="vs" /><th>Champion adverse</th><th>K</th><th>D</th><th>A</th><th>CS</th><th>Or</th><th>Vision</th></tr>
                {players.map((pl) => (
                  <tr key={pl.id}>
                    <td>
                      {pl.name} <span className="mut"><RoleIcon role={pl.role} /></span>
                      <button type="button" className={`xd-b${detail.has(g.key + ":" + pl.id) ? " on" : ""}`} title="Niveau, sorts, runes, items, quête de rôle"
                        onClick={() => toggleDetail(g.key + ":" + pl.id)}>Détails</button>
                    </td>
                    <td><ChampInput value={g.rows[pl.id].p.champ} onChange={(v) => setCell(i, pl.id, "p", "champ", v)} /></td>
                    {numIn(i, pl.id, "p", "k", "n", { min: 0 })}{numIn(i, pl.id, "p", "d", "n", { min: 0 })}{numIn(i, pl.id, "p", "a", "n", { min: 0 })}
                    {numIn(i, pl.id, "p", "cs", "n cs", { min: 0, title: "CS" })}{numIn(i, pl.id, "p", "g", "n g", { min: 0, step: 100, title: "Gold total" })}
                    {numIn(i, pl.id, "p", "gd15", "n x gd", { step: 50, placeholder: "±", title: "Gold diff à 15 min (laisser vide si inconnu)" })}
                    {numIn(i, pl.id, "p", "gd25", "n x gd", { step: 50, placeholder: "±", title: "Gold diff à 25 min (laisser vide si inconnu)" })}
                    {numIn(i, pl.id, "p", "sk", "n x", { min: 0, placeholder: "–", title: "Solo kills" })}
                    {numIn(i, pl.id, "p", "sd", "n x", { min: 0, placeholder: "–", title: "Solo deaths" })}
                    {numIn(i, pl.id, "p", "dmg", "n g x", { min: 0, step: 100, placeholder: "–", title: "Dégâts aux champions" })}
                    {numIn(i, pl.id, "p", "vs", "n x", { min: 0, placeholder: "–", title: "Score de vision" })}
                    {numIn(i, pl.id, "p", "wp", "n x", { min: 0, placeholder: "–", title: "Wards posées" })}
                    {numIn(i, pl.id, "p", "wk", "n x", { min: 0, placeholder: "–", title: "Wards détruites" })}
                    {numIn(i, pl.id, "p", "cw", "n x", { min: 0, placeholder: "–", title: "Pinks (balises de contrôle) achetées" })}
                    <td className="vs">VS</td>
                    <td><ChampInput value={g.rows[pl.id].e.champ} onChange={(v) => setCell(i, pl.id, "e", "champ", v)} /></td>
                    {numIn(i, pl.id, "e", "k", "n", { min: 0 })}{numIn(i, pl.id, "e", "d", "n", { min: 0 })}{numIn(i, pl.id, "e", "a", "n", { min: 0 })}
                    {numIn(i, pl.id, "e", "cs", "n cs", { min: 0, title: "CS" })}{numIn(i, pl.id, "e", "g", "n g", { min: 0, step: 100, title: "Gold total" })}
                    {numIn(i, pl.id, "e", "vs", "n x", { min: 0, placeholder: "–", title: "Score de vision adverse" })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {players.filter((pl) => detail.has(g.key + ":" + pl.id)).map((pl) => (
            <div className="xd" key={pl.id}>
              <PlayerExtrasEditor label={pl.name} champ={g.rows[pl.id].p.champ} value={g.ext[pl.id].p} onChange={(v) => setExt(i, pl.id, "p", v)} />
              <PlayerExtrasEditor label="Adversaire" enemy champ={g.rows[pl.id].e.champ} value={g.ext[pl.id].e} onChange={(v) => setExt(i, pl.id, "e", v)} />
              <button type="button" className="xd-x" onClick={() => toggleDetail(g.key + ":" + pl.id)}>Fermer</button>
            </div>
          ))}
          <div className="row" style={{ marginTop: 8 }}>
            <ChampInput multi className="bo" value={g.bo} onChange={(v) => upd(i, (x) => ({ ...x, bo: v }))} placeholder="Nos bans (séparés par des virgules)" style={{ flex: 1, minWidth: 220 }} />
            <ChampInput multi className="bt" value={g.bt} onChange={(v) => upd(i, (x) => ({ ...x, bt: v }))} placeholder="Bans adverses" style={{ flex: 1, minWidth: 220 }} />
          </div>
          <details className="ev-w">
            <summary>Déroulé de la partie : kills et objectifs ({(g.events || []).length})</summary>
            <EventsEditor events={g.events || []} onChange={(ev) => upd(i, (x) => ({ ...x, events: ev }))}
              champsUs={players.map((pl) => g.rows[pl.id].p.champ).filter(Boolean).map(canonChamp)}
              champsThem={players.map((pl) => g.rows[pl.id].e.champ).filter(Boolean).map(canonChamp)} />
          </details>
        </div>
      ))}
      <div className="row"><button onClick={() => setGames([...games, fromGame(undefined, games.length)])}>+ Ajouter une game</button></div>
      <div className="row">
        <input placeholder={plannedGoal ? `Objectif : ${plannedGoal} (repris du planning)` : "Objectif du scrim (ex. strong side top)"} style={{ flex: 1 }} maxLength={300}
          value={goal} onChange={(e) => setGoal(e.target.value)} />
      </div>
      <div className="row">
        <select value={mvp} onChange={(e) => setMvp(e.target.value)} title="MVP du BO désigné par le coach">
          <option value="">★ MVP du BO (coach) : —</option>
          {players.map((pl) => <option key={pl.id} value={pl.id}>★ {pl.name}</option>)}
          {players.map((pl) => <option key={"e" + pl.id} value={"e:" + pl.id}>★ Adversaire face à {pl.name}</option>)}
        </select>
        <input placeholder="Notes (optionnel)" style={{ flex: 1 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="sbar">
        <button className="pri wide" disabled={busy} onClick={save}>{es ? "Enregistrer les modifications" : tournoi ? "Enregistrer le match" : "Enregistrer le scrim"}</button>
        {es && <button className="del" onClick={del}>{tournoi ? "Supprimer ce match" : "Supprimer ce scrim"}</button>}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ planification (coach)
function PlanForm({ editId }: { editId: string | null }) {
  const { S, reload, toast } = useApp();
  const existing = editId && !editId.startsWith("new:") ? S.planned.find((p) => p.id === editId) : undefined;
  const presetKind = editId?.startsWith("new:") ? (editId.slice(4) as Planned["kind"]) : "scrim";
  const blank = (): Planned => ({ id: "", kind: presetKind, date: isoD(new Date()), time: "20:00", opp: "", opgg: "", fmt: 3, comp: "", phase: "", notes: "", goal: "" });
  const [f, setF] = useState<Planned>(existing ? { ...existing } : blank());
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Planned>(k: K, v: Planned[K]) => setF((x) => ({ ...x, [k]: v }));
  const today = isoD(new Date());
  const upcoming = S.planned.filter((p) => p.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const opps = [...new Set([...S.scrims, ...S.tournois, ...S.planned].map((s) => s.opp))];
  const comps = [...new Set([...S.tournois, ...S.planned].map((s) => s.comp).filter(Boolean))];

  const save = async () => {
    if (!f.opp.trim()) { alert("Indique l’adversaire."); return; }
    if (f.opgg && !/^https:\/\//.test(f.opgg.trim())) { alert("Le lien doit commencer par https://"); return; }
    setBusy(true);
    try {
      await api("PUT", "/api/planned", { ...f, id: f.id || undefined, opp: f.opp.trim(), opgg: f.opgg.trim() });
      await reload();
      toast(f.id ? "Modifié." : f.kind === "tournoi" ? "Match planifié." : "Scrim planifié.");
      setF(blank());
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  const del = async (p: Planned) => {
    if (!confirm(`Supprimer ${p.kind === "tournoi" ? "le match" : "le scrim"} contre ${p.opp} du ${p.date.split("-").reverse().join("/")} ?`)) return;
    try {
      await api("DELETE", `/api/planned/${encodeURIComponent(p.id)}`);
      await reload();
      if (f.id === p.id) setF(blank());
      toast("Supprimé.");
    } catch (e) { toast((e as Error).message, "err"); }
  };

  return (
    <>
      <p className="mut" style={{ marginTop: 0 }}>Prévois un scrim ou un match : il apparaît dans le planning de l’Aperçu pour toute l’équipe. Le résultat se saisit (ou s’importe) après la partie.</p>
      <h2 style={{ marginTop: 0 }}>{f.id ? `Modifier : ${f.opp}` : "Nouveau"}</h2>
      <div className="row">
        <select value={f.kind} onChange={(e) => { const k = e.target.value as Planned["kind"]; set("kind", k); }}>
          <option value="scrim">Scrim</option><option value="tournoi">Match de tournoi / ligue</option>
        </select>
        <input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
        <input type="time" value={f.time} onChange={(e) => set("time", e.target.value)} title="Heure de début" />
        <select value={String(f.fmt)} onChange={(e) => set("fmt", +e.target.value)}>
          <option value="1">BO1</option><option value="3">BO3</option><option value="5">BO5</option>
        </select>
      </div>
      <div className="row">
        <input list="plan-opps" placeholder="Équipe adverse *" value={f.opp} onChange={(e) => set("opp", e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <datalist id="plan-opps">{opps.map((o) => <option key={o} value={o} />)}</datalist>
        <input placeholder="Lien op.gg de l’équipe adverse (https://…)" value={f.opgg} onChange={(e) => set("opgg", e.target.value)} style={{ flex: 2, minWidth: 260 }} />
      </div>
      {f.kind === "tournoi" && (
        <div className="row">
          <input list="plan-comps" placeholder="Compétition (ex. Division 2)" value={f.comp} onChange={(e) => set("comp", e.target.value)} />
          <datalist id="plan-comps">{comps.map((o) => <option key={o} value={o} />)}</datalist>
          <input placeholder="Phase (ex. Journée 3)" value={f.phase} onChange={(e) => set("phase", e.target.value)} />
        </div>
      )}
      <div className="row"><input placeholder="Objectif du scrim (ex. strong side top, jouer autour des drakes…)" value={f.goal} onChange={(e) => set("goal", e.target.value)} style={{ flex: 1 }} maxLength={300} /></div>
      <div className="row"><input placeholder="Notes (ex. side imposé, contact Discord…)" value={f.notes} onChange={(e) => set("notes", e.target.value)} style={{ flex: 1 }} /></div>
      <div className="row">
        <button className="pri" disabled={busy} onClick={save}>{f.id ? "Enregistrer les modifications" : f.kind === "tournoi" ? "Planifier le match" : "Planifier le scrim"}</button>
        {f.id && <button onClick={() => setF(blank())}>Annuler</button>}
      </div>

      <h2>À venir</h2>
      {upcoming.length ? (
        <div className="plan-list">
          {upcoming.map((p) => (
            <div key={p.id} className={`plan-it ${p.kind === "tournoi" ? "m" : "s"}`}>
              <div className="plan-d"><b>{p.date.split("-").reverse().slice(0, 2).join("/")}</b><span>{p.time || "—"}</span></div>
              <div className="plan-n">
                <b>{p.opp}</b>
                <span className="mut">{[p.kind === "tournoi" ? "Match" : "Scrim", "BO" + p.fmt, p.comp, p.phase].filter(Boolean).join(" · ")}{p.notes ? ` · ${p.notes}` : ""}</span>
                {p.goal && <span className="plan-goal">Objectif : {p.goal}</span>}
              </div>
              {p.opgg && <a className="plan-og" href={p.opgg} target="_blank" rel="noopener noreferrer">op.gg ↗</a>}
              <button onClick={() => setF({ ...p })}>Modifier</button>
              <button className="del" onClick={() => del(p)}>Supprimer</button>
            </div>
          ))}
        </div>
      ) : <p className="mut">Rien de prévu pour l’instant.</p>}
    </>
  );
}

// ------------------------------------------------------------------ disponibilités
function DisposForm() {
  const { S, roster, me, can, patchState, toast } = useApp();
  const mine = roster.find((p) => p.id === me.playerId);
  const staff = can("coach");
  // Membres du staff (coachs, admins sans joueur lié) : leurs dispos sont enregistrées sur leur compte.
  const staffList = S.staff || [];
  const meStaff = staffList.find((m) => m.id === me.id);
  const [pick, setCurP] = useState(mine?.id || meStaff?.id || roster[0]?.id || "");
  // Semaine affichée : 0 = semaine en cours ; null = la semaine type (valeurs par défaut de toutes les semaines)
  const [wk, setWk] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);
  // Un joueur ne voit et ne modifie ici que ses propres dispos (celles des autres sont dans le Planning).
  const curP = staff ? pick : mine?.id || "";
  const isSt = staffList.some((m) => m.id === curP);
  const a = availOf(S, curP);
  const mon = mondayOf(new Date(), wk || 0);
  const dates = weekDates(mon);
  const today = isoD(new Date());

  const set = (k: string, v: number) => patchState((s) => isSt
    ? { ...s, staffAvail: { ...s.staffAvail, [curP]: { ...(s.staffAvail?.[curP] || {}), [k]: v } } }
    : { ...s, avail: { ...s.avail, [curP]: { ...(s.avail[curP] || {}), [k]: v } } });
  const put = async (k: string, v: number, prev: number) => {
    set(k, v);
    try { await api("PUT", "/api/avail", { ...(isSt ? { memberId: curP } : { playerId: curP }), slot: k, status: v }); }
    catch (e) {
      toast((e as Error).message, "err");
      set(k, prev);
    }
  };
  // Semaine type : vide → dispo → peut-être → indispo → vide.
  // Semaine précise : on part de la valeur affichée (celle de la semaine type si le jour n'a pas de réglage)
  // et on passe à la suivante ; après « indispo », le réglage du jour est retiré (retour à la semaine type).
  const cyc = (di: number, sid: string) => {
    if (wk == null) { const k = tplKey(di, sid); void put(k, ((a[k] || 0) + 1) % 4, a[k] || 0); return; }
    const k = dayKey(dates[di], sid);
    const cur = a[k] || 0;
    if (cur) { void put(k, cur === 3 ? 0 : cur + 1, cur); return; }
    const eff = availAt(S, curP, dates[di], sid).v;
    void put(k, eff === 0 ? 1 : (eff % 3) + 1, 0);
  };
  const own = wk == null ? 0 : dates.reduce((n, d) => n + slotsOn(d).filter((s) => a[dayKey(d, s.id)]).length, 0);
  const reset = async () => {
    if (!confirm("Remettre cette semaine comme la semaine type ? Les réglages de cette semaine seront retirés.")) return;
    setBusy(true);
    for (const d of dates) for (const s of slotsOn(d)) {
      const k = dayKey(d, s.id);
      if (a[k]) await put(k, 0, a[k]);
    }
    setBusy(false);
  };

  if (!roster.length && !staffList.length) return <p className="mut">Aucun joueur dans l’équipe.</p>;
  if (!staff && !mine) {
    return <p className="mut">Ton compte n’est lié à aucun joueur du roster : demande à un admin de le faire (Admin → Membres → Joueur lié) pour renseigner tes dispos.</p>;
  }
  const end = new Date(mon); end.setDate(end.getDate() + 6);
  const fmtD = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return (
    <>
      {staff ? (
        <div className="row">
          <b>{isSt ? "Staff" : "Joueur"}</b>
          <select value={curP} onChange={(e) => setCurP(e.target.value)}>
            <optgroup label="Joueurs">
              {roster.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role}){p.id === me.playerId ? " — moi" : ""}</option>)}
            </optgroup>
            {staffList.length > 0 && (
              <optgroup label="Staff (hors du compte des joueurs)">
                {staffList.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.role === "admin" ? "admin" : "coach"}){m.id === me.id ? " — moi" : ""}</option>)}
              </optgroup>
            )}
          </select>
        </div>
      ) : (
        <div className="row"><b>Mes disponibilités</b><span className="mut">· {mine!.name} ({mine!.role})</span></div>
      )}
      <div className="avw">
        <div className="avw-m" role="tablist" aria-label="Semaine à modifier">
          <button role="tab" aria-selected={wk != null} className={wk != null ? "on" : ""} onClick={() => setWk(0)}>Par semaine</button>
          <button role="tab" aria-selected={wk == null} className={wk == null ? "on" : ""} onClick={() => setWk(null)}>Semaine type</button>
        </div>
        {wk != null && (
          <div className="avw-n">
            <button aria-label="Semaine précédente" disabled={wk <= 0} onClick={() => setWk(wk - 1)}>‹</button>
            <b>{wk === 0 ? "Cette semaine" : wk === 1 ? "Semaine prochaine" : `Dans ${wk} semaines`}</b>
            <span className="mut">{fmtD(mon)} – {fmtD(end)}</span>
            <button aria-label="Semaine suivante" disabled={wk >= 8} onClick={() => setWk(wk + 1)}>›</button>
          </div>
        )}
      </div>
      <p className="mut">
        {wk == null
          ? "La semaine type s’applique à toutes les semaines, sauf aux jours que tu as réglés à part. Clique : ✓ dispo, ~ peut-être, ✗ indispo, puis vide."
          : "Clique sur un créneau : ✓ dispo, ~ peut-être, ✗ indispo, puis retour à la semaine type. Les cases pâles viennent de la semaine type."}
        {" "}Remplis les deux créneaux du soir : dispo dès 20h30, dès 21h, ou les deux. Le 15h–18h n’existe que le week-end.
      </p>
      <div className="scroll">
        <table className="avt">
          <tbody>
            <tr><th />{DAYS.map((d, di) => (
              <th key={d} className={`c${wk != null && dates[di] === today ? " td" : ""}`}>{d}{wk != null && <small>{Number(dates[di].slice(8))}/{dates[di].slice(5, 7)}</small>}</th>
            ))}</tr>
            {ALL_SLOTS.map((s) => (
              <tr key={s.id}>
                <th>{s.label}</th>
                {DAYS.map((d, di) => {
                  // Créneau absent ce jour-là (15h–18h en semaine) : case grisée.
                  if (!hasSlot(di, s.id)) return <td key={d} className="na" title={`Pas de créneau ${s.label} ce jour-là`} />;
                  const r = wk == null ? { v: a[tplKey(di, s.id)] || 0, own: true } : availAt(S, curP, dates[di], s.id);
                  const past = wk != null && dates[di] < today;
                  return (
                    <td key={d}>
                      <button className={`cell s${r.v}${r.own ? "" : " inh"}`} disabled={past}
                        title={past ? "Jour passé" : r.own ? undefined : "Valeur de la semaine type"} onClick={() => cyc(di, s.id)}>{ST[r.v]}</button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {wk != null && own > 0 && (
        <div className="row"><button disabled={busy} onClick={() => void reset()}>Remettre comme la semaine type</button><span className="mut small">{own} créneau{own > 1 ? "x" : ""} réglé{own > 1 ? "s" : ""} pour cette semaine</span></div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ équipe (coach)
function TeamForm() {
  const { S, reload, toast } = useApp();
  const [name, setName] = useState(S.team);
  const [region, setRegion] = useState(S.region || "euw");
  const [pls, setPls] = useState(S.players.filter((p) => p.active).map((p) => ({ ...p })));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setName(S.team); }, [S.team]);
  const set = (i: number, k: "name" | "role" | "riotId", v: string) => setPls(pls.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const setAlts = (i: number, alts: string[]) => setPls(pls.map((p, j) => (j === i ? { ...p, alts } : p)));
  const save = async () => {
    setBusy(true);
    try {
      await api("PUT", "/api/team", { name, region, players: pls.map((p) => ({ id: p.id || undefined, name: p.name, role: p.role, riotId: p.riotId, alts: (p.alts || []).map((a) => a.trim()).filter(Boolean), active: true })) });
      await reload();
      toast("Équipe enregistrée.");
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="row"><b>Nom de l’équipe</b><input value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="row">
        <b>Région</b>
        <select value={region} onChange={(e) => setRegion(e.target.value)} title="Région utilisée pour les liens op.gg des joueurs">
          {[["euw", "EUW"], ["eune", "EUNE"], ["na", "NA"], ["kr", "KR"], ["br", "BR"], ["lan", "LAN"], ["las", "LAS"], ["oce", "OCE"], ["tr", "TR"], ["ru", "RU"], ["jp", "JP"], ["me", "ME"], ["sg", "SG"], ["tw", "TW"], ["vn", "VN"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <span className="mut small">Pour les liens op.gg des profils joueurs.</span>
      </div>
      <LogoField />
      <h2>Joueurs</h2>
      <p className="mut">Le Riot ID (ex. <code>Pseudo#EUW</code>) sert à reconnaître automatiquement chaque joueur lors de l’import des parties. Il est vérifié chez Riot. Les comptes secondaires sont additionnés dans la préparation des scrims et le pool réel.</p>
      {pls.map((p, i) => (
        <div className="row tm-pl" key={p.id || i}>
          <input value={p.name} placeholder="Pseudo" onChange={(e) => set(i, "name", e.target.value)} />
          <select value={p.role} onChange={(e) => set(i, "role", e.target.value)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
          <RiotIdInput value={p.riotId} label={`Riot ID de ${p.name}`} onChange={(v) => set(i, "riotId", v)} />
          <div className="tm-alts">
            {(p.alts || []).map((a, k) => (
              <span className="tm-alt" key={k}>
                <RiotIdInput value={a} placeholder="Compte secondaire (Nom#TAG)" label={`Compte secondaire ${k + 1} de ${p.name}`}
                  onChange={(v) => setAlts(i, (p.alts || []).map((x, m) => (m === k ? v : x)))} />
                <button type="button" className="lnk" aria-label={`Retirer ce compte secondaire de ${p.name}`}
                  onClick={() => setAlts(i, (p.alts || []).filter((_, m) => m !== k))}>✕</button>
              </span>
            ))}
            {(p.alts || []).length < 5 && (
              <button type="button" className="lnk" onClick={() => setAlts(i, [...(p.alts || []), ""])}>+ Compte secondaire</button>
            )}
          </div>
          <button className="del" title="Retirer de l’équipe (l’historique est conservé)" onClick={() => {
            if (pls.length < 2) { alert("Garde au moins un joueur."); return; }
            if (confirm(`Retirer ${p.name} de l’équipe ? Son historique reste dans les stats.`)) setPls(pls.filter((_, j) => j !== i));
          }}>Retirer</button>
        </div>
      ))}
      <div className="row"><button onClick={() => setPls([...pls, { id: "", name: "Nouveau joueur", role: "Top", riotId: "", active: true }])}>+ Ajouter un joueur</button></div>
      <div className="sbar"><button className="pri wide" disabled={busy} onClick={save}>Enregistrer l’équipe</button></div>
    </>
  );
}

// ------------------------------------------------------------------ compte
function AccountForm() {
  const { me, logout, toast } = useApp();
  const [cur, setCur] = useState("");
  const [nx, setNx] = useState("");
  const change = async () => {
    try {
      await api("PUT", "/api/me/password", { current: cur, next: nx });
      setCur(""); setNx("");
      toast("Mot de passe modifié.");
    } catch (e) { toast((e as Error).message, "err"); }
  };
  return (
    <>
      <p>Connecté en tant que <b>{me.name}</b> ({me.email}).</p>
      <h2>Changer de mot de passe</h2>
      <div className="row">
        <input type="password" placeholder="Mot de passe actuel" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <input type="password" placeholder="Nouveau (8 caractères min.)" autoComplete="new-password" value={nx} onChange={(e) => setNx(e.target.value)} />
        <button className="pri" disabled={!cur || nx.length < 8} onClick={change}>Modifier</button>
      </div>
      <InstallSection />
      <h2>Session</h2>
      <button className="del" onClick={logout}>Se déconnecter</button>
    </>
  );
}

/** Installer l'app sur l'appareil (écran d'accueil / bureau). */
function InstallSection() {
  const { toast } = useApp();
  const ins = useInstall();
  return (
    <>
      <h2>Application</h2>
      {ins.installed ? (
        <p className="mut">L’app est installée sur cet appareil.</p>
      ) : ins.canPrompt ? (
        <div className="row">
          <button className="pri" onClick={async () => { if (await ins.install()) toast("Application installée."); }}>Installer l’application</button>
          <span className="mut small">Elle s’ouvrira comme une vraie app, depuis l’écran d’accueil ou le bureau.</span>
        </div>
      ) : ins.ios ? (
        <p className="mut">Sur iPhone : touche le bouton <b>Partager</b> de Safari, puis <b>Sur l’écran d’accueil</b>.</p>
      ) : (
        <p className="mut">Ton navigateur propose l’installation dans son menu (« Installer l’application » ou « Ajouter à l’écran d’accueil »).</p>
      )}
    </>
  );
}
