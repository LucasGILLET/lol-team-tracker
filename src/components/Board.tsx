/** Tableaux de match (une game, ou résumé du BO), portés de la v60. */
import { Fragment, useCallback, useState } from "react";
import { tabKeys } from "../lib/tabkeys";
import { useApp } from "../lib/ctx";
import { fD, fT, gdc, gpch, res, spl } from "../lib/format";
import { boData } from "../lib/stats";
import { itemIcon, runeIcon, spellIcon, useItemNames, useRunes, useSpells } from "../lib/dd";
import type { Game, Pick, Series, Side } from "../lib/types";
import { Badge, Portrait } from "./Champ";
import { RoleIcon, Tkd } from "./icons";
import { GameFlow } from "./GameFlow";
import { RunePage } from "./RunePage";
import { DraftView } from "./Draft";
import { GameMap } from "./GameMap";
import { GameReview } from "./Review";
import { ContextNotes, useCtxCount } from "./Notes";
import { GoldLeadChart } from "./GoldLead";
import { goldLead } from "../lib/gold";
import { PlayerGameDetail } from "./PlayerGame";
import { GoldShareChart, PhaseTable, type PhaseRow } from "./Phases";
import { colorOf, playerColors } from "../lib/colors";
import { goldShareByPhase, kpByPhase } from "../lib/phases";

const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
const NOPICK: Pick = { pid: "", champ: "", k: 0, d: 0, a: 0, cs: 0, g: 0 };

export function PlayerLink({ pid, name, className = "plk" }: { pid: string; name: string; className?: string }) {
  const { nav } = useApp();
  const go = () => { nav("stats", pid); window.scrollTo(0, 0); };
  return (
    <b className={className} role="link" tabIndex={0} title={`Voir les stats de ${name}`} onClick={go}
      onKeyDown={(e) => { if (e.key === "Enter") go(); }}>{name}</b>
  );
}

const TRINKETS = new Set([3340, 3363, 3364, 3330]);

// Emplacement de quête de rôle : 1200-1204 et 1222 = quête en cours, sinon récompense obtenue
// (12xx « Récompense… », ou bottes / balise placées dans l'emplacement de rôle).
const QUEST_PENDING = new Set([1200, 1201, 1202, 1203, 1204, 1222]);

/** Sorts d'invocateur (en colonne) et runes (clé de voûte + arbre secondaire), comme sur op.gg. */
export function Loadout({ p, title }: { p: Pick; title: string }) {
  const spells = useSpells();
  const runes = useRunes();
  const [open, setOpen] = useState(false);
  if (!p.sp?.length && !p.ru?.k) return null;
  const hide = (e: React.SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.visibility = "hidden"; };
  const ks = p.ru?.k ? runes[p.ru.k] : undefined, sub = p.ru?.s ? runes[p.ru.s] : undefined, prim = p.ru?.p ? runes[p.ru.p] : undefined;
  const runeTip = [
    ks ? `Clé de voûte : ${ks.name}` : "",
    (p.ru?.l || []).slice(1).map((id) => runes[id]?.name).filter(Boolean).join(", "),
    [prim?.name, sub?.name].filter(Boolean).join(" + "),
  ].filter(Boolean).join(" · ");
  return (
    <span className="lo">
      <span className="lo-c">
        {(p.sp || []).slice(0, 2).map((s, i) => spells[s]
          ? <img key={i} className="lo-i" src={spellIcon(spells[s].id)} alt={spells[s].name} title={spells[s].name} loading="lazy" decoding="async" onError={hide} />
          : <span key={i} className="lo-i" title={`Sort ${s}`} />)}
      </span>
      {p.ru?.k ? (
        <button type="button" className="lo-c lo-btn" title={`${runeTip} · cliquer pour voir la page complète`} aria-label="Voir la page de runes" onClick={() => setOpen(true)}>
          {ks ? <img className="lo-i ks" src={runeIcon(ks.icon)} alt={ks.name} loading="lazy" decoding="async" onError={hide} /> : <span className="lo-i ks" />}
          {sub ? <img className="lo-i st" src={runeIcon(sub.icon)} alt={sub.name} loading="lazy" decoding="async" onError={hide} /> : <span className="lo-i st" />}
        </button>
      ) : null}
      {open && <RunePage p={p} title={title} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** Items de fin de game, puis la balise (trinket) et la quête de rôle regroupées. */
export function Build({ p }: { p: Pick }) {
  const names = useItemNames();
  const items = p.items || [];
  if (!items.length && !p.rq) return null;
  const main = items.filter((i) => !TRINKETS.has(i)), tk = items.filter((i) => TRINKETS.has(i));
  const hide = (e: React.SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.visibility = "hidden"; };
  const Ic = ({ id, cls = "", title }: { id: number; cls?: string; title?: string }) => (
    <img className={"itm " + cls} src={itemIcon(id)} alt={names[id] || ""} title={title || names[id] || `Item ${id}`} loading="lazy" decoding="async" onError={hide} />
  );
  const done = p.rq ? !QUEST_PENDING.has(p.rq) : false;
  return (
    <span className="its">
      {main.slice(0, 6).map((id, i) => <Ic key={i} id={id} />)}
      {/* Toujours 6 emplacements : les vides restent visibles, comme en jeu */}
      {Array.from({ length: Math.max(0, 6 - main.length) }, (_, i) => <span key={"e" + i} className="itm slot0" aria-hidden="true" />)}
      {(tk.length > 0 || !!p.rq) && (
        <span className="its-g tkq">
          {tk.map((id, i) => <Ic key={"t" + i} id={id} cls="tk" />)}
          {p.rq ? (
            <span className={`rq ${done ? "ok" : "wip"}`}>
              <Ic id={p.rq} cls="rqi" title={`Quête de rôle ${done ? "terminée" : "en cours"} : ${names[p.rq] || p.rq}`} />
            </span>
          ) : null}
        </span>
      )}
    </span>
  );
}

/** Menu de choix du MVP par le coach (nos joueurs, puis les vis-à-vis adverses). */
function MvpSelect({ value, opts, onChange, label }: { value: string; opts: { v: string; l: string }[]; onChange: (v: string) => void; label: string }) {
  return (
    <label className="mvpsel" title={label}>
      <span>★ MVP coach</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {opts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
    </label>
  );
}

function Half({ name, pid, p, t, rev, sd, dur, cmvp }: { name: string; pid?: string; p: Pick; t: number; rev?: boolean; sd: Side; dur: number; cmvp?: boolean }) {
  const kp = t ? Math.round((100 * (p.k + p.a)) / t) + "%" : "—";
  const sub = [kp + " KP", p.cs ? `${p.cs} CS${dur ? ` (${(p.cs / (dur / 60)).toFixed(1)}/min)` : ""}` : ""].filter(Boolean).join(" · ");
  const parts = [
    <Portrait key="pt" c={p.champ} lv={p.lv} skin={p.skin} />,
    <Loadout key="lo" p={p} title={`${name} · ${p.champ || "?"}`} />,
    <div key="nm" className="nm">{rev || !pid ? <b>{name}</b> : <PlayerLink pid={pid} name={name} />}<span>{cmvp ? <i className="cmvp-b" title="MVP désigné par le coach">★ MVP</i> : null}{p.champ || "—"}</span></div>,
    <div key="kd" className="kd"><b>{p.k} / {p.d} / {p.a}</b><span>{sub}</span></div>,
  ];
  // Mise en page enrichie (grille explicite) dès qu'on a des items, des sorts ou des runes.
  const hasB = !!(p.items?.length || p.sp?.length || p.rq || p.ru?.k);
  return (
    <div className={`hf${rev ? " r" : ""} s${sd === "Red" ? "R" : "B"}${hasB ? " wb" : ""}${cmvp ? " cmvp" : ""}`}>
      {rev ? parts.reverse() : parts}
      {hasB && <Build p={p} />}
    </div>
  );
}

/** Qui prend l'or et qui participe aux kills, phase par phase (Early / Mid / Late). */
function TeamShare({ g }: { g: Game }) {
  const { S } = useApp();
  const gold = goldShareByPhase(g), kp = kpByPhase(g);
  if (!Object.keys(gold).length && !Object.keys(kp).length) return null;
  const colors = playerColors(S.players);
  const info: Record<string, { name: string; color: string }> = {};
  g.picks.forEach((p, i) => { info[p.pid] = { name: S.players.find((x) => x.id === p.pid)?.name || "?", color: colorOf(colors, p.pid, i) }; });
  const rows: PhaseRow[] = g.picks.map((p) => ({ key: p.pid, name: `${info[p.pid].name}${p.champ ? ` · ${p.champ}` : ""}`, color: info[p.pid].color, gold: gold[p.pid] || [null, null, null], kp: kp[p.pid] || [null, null, null] }));
  return (
    <div className="flow ts">
      <div className="flow-h"><b>Répartition dans l’équipe</b><span className="mut small">Qui prend les ressources et qui participe aux kills, phase par phase</span></div>
      {Object.keys(gold).length > 0 && (
        <GoldShareChart g={g} names={info} />
      )}
      <PhaseTable rows={rows} />
    </div>
  );
}

const Bans = ({ list }: { list: string[] }) => <>{list.map((x, i) => <span key={i} className="ban" title={x}><Badge c={x} /></span>)}</>;

/** Sections sous le tableau d'une game (draft, déroulé, carte, répartition), regroupées en onglets. */
const SEC_KEY = "game-section";
function GameSections({ s, i }: { s: Series; i: number }) {
  const { S, can } = useApp();
  const g = s.games[i];
  const nNotes = useCtxCount({ series: s.id, game: i });
  const secs = [
    { k: "draft", l: "Draft", ok: !!g.draft || can("coach"), el: <DraftView s={s} gi={i} team={S.team} /> },
    { k: "flow", l: "Déroulé", ok: !!g.events?.length, el: <GameFlow g={g} team={S.team} opp={s.opp} /> },
    { k: "gold", l: "Or", ok: !!goldLead(g), el: <GoldLeadChart g={g} team={S.team} opp={s.opp} /> },
    { k: "map", l: "Carte", ok: [...g.picks, ...(g.epicks || [])].some((p) => p.pos?.length), el: <GameMap g={g} team={S.team} opp={s.opp} /> },
    { k: "review", l: g.review?.notes?.length ? `Revue (${g.review.notes.length})` : "Revue", ok: !!g.review?.vod || !!g.review?.notes?.length || can("coach"), el: <GameReview s={s} gi={i} /> },
    { k: "notes", l: nNotes ? `Notes (${nNotes})` : "Notes", ok: true, el: <div className="flow"><ContextNotes ctx={{ series: s.id, game: i }} title={`Notes sur la game ${i + 1}`} hint="Aucune note sur cette game. Ajoute un point à revoir, avec le moment de la game si tu l’as." /></div> },
    { k: "share", l: "Répartition", ok: Object.keys(goldShareByPhase(g)).length > 0 || Object.keys(kpByPhase(g)).length > 0, el: <TeamShare g={g} /> },
  ].filter((x) => x.ok);
  const [cur, setCur] = useState(() => localStorage.getItem(SEC_KEY) || "flow");
  if (!secs.length) return null;
  const sec = secs.find((x) => x.k === cur) || secs.find((x) => x.k === "flow") || secs[0];
  const pick = (k: string) => { setCur(k); try { localStorage.setItem(SEC_KEY, k); } catch { /* stockage indisponible */ } };
  return (
    <div className="gsec">
      {secs.length > 1 && (
        <div className="gsec-t" role="tablist" aria-label="Détails de la game" onKeyDown={tabKeys}>
          {secs.map((x) => (
            <button key={x.k} role="tab" aria-selected={x.k === sec.k} tabIndex={x.k === sec.k ? 0 : -1} className={x.k === sec.k ? "on" : ""} onClick={() => pick(x.k)}>{x.l}</button>
          ))}
        </div>
      )}
      <div role="tabpanel" aria-label={sec.l}>{sec.el}</div>
    </div>
  );
}

export function GameBoard({ s, i }: { s: Series; i: number }) {
  const { S, can, saveSeries } = useApp();
  const g = s.games[i];
  const side: Side = g.side || s.side || "Blue";
  const os: Side = side === "Blue" ? "Red" : "Blue";
  const E = g.epicks || [];
  const tk = sum(g.picks, (p) => p.k), ek = sum(E, (p) => p.k);
  const td = sum(g.picks, (p) => p.d), ed = sum(E, (p) => p.d);
  const ta = sum(g.picks, (p) => p.a), ea = sum(E, (p) => p.a);
  const gdif = g.picks.map((p, j) => (p.g || 0) - ((E[j] || NOPICK).g || 0));
  const gt = gdif.reduce((a, b) => a + b, 0);
  const hasG = g.picks.some((p, j) => p.g || (E[j] || NOPICK).g);
  const pl = (p: Pick) => S.players.find((x) => x.id === p.pid) || { role: "", name: "?", id: "" };
  const ob = spl(g.bo), eb = spl(g.bt);
  const patch = gpch(s, g);
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <div className="gm">
      <div className="gh">
        <b>Game {i + 1}</b>
        <span className={`rs ${g.win ? "fw" : "fl"}`}>{g.win ? "VICTOIRE" : "DÉFAITE"}</span>
        {g.dur ? <span className="mut">Durée {fT(g.dur)}</span> : null}
        {patch ? <span className="fmt pch" title="Patch">Patch {patch}</span> : null}
        {can("coach") ? (
          <MvpSelect label="MVP de la game désigné par le coach" value={g.mvp || ""}
            opts={[...g.picks.map((p) => ({ v: p.pid, l: `${pl(p).name}${p.champ ? ` (${p.champ})` : ""}` })),
              ...E.map((e) => ({ v: "e:" + e.pid, l: `Adversaire${e.champ ? ` (${e.champ})` : ""}` }))]}
            onChange={(v) => { void saveSeries({ ...s, games: s.games.map((x, k) => (k === i ? { ...x, mvp: v } : x)) }); }} />
        ) : null}
      </div>
      <div className="tm">
        <div className="mu mh">
          <div className="th"><b>{S.team}</b><Tkd k={tk} d={td} a={ta} side={side} /></div>
          <span className="vsx">VS{hasG && <small className={`gd ${gdc(gt)}`} title="Écart d’or total">{fD(gt)}</small>}</span>
          <div className="th"><Tkd k={ek} d={ed} a={ea} side={os} /><b>{s.opp}</b></div>
        </div>
        {g.picks.map((p, j) => {
          const P = pl(p);
          const e = E[j] || NOPICK;
          const isOpen = open === j;
          // Un clic sur la ligne ouvre le détail du joueur sur la game (popup) ; sur téléphone la ligne reste réduite (portrait + KDA).
          const toggle = (ev: React.MouseEvent) => {
            if ((ev.target as HTMLElement).closest("a, button, select, label, input")) return;
            setOpen(isOpen ? null : j);
          };
          return (
            <Fragment key={j}>
            <div className="mu tap" onClick={toggle}>
              <Half name={P.name} pid={P.id} p={p} t={tk} sd={side} dur={g.dur} cmvp={!!g.mvp && g.mvp === p.pid} />
              <div className="rc">
                <span className="ri"><RoleIcon role={P.role} /></span>
                {(p.g || e.g) ? <small className={`gd ${gdc(gdif[j])}`}>{fD(gdif[j])}</small> : null}
                <button type="button" className="mu-more" aria-haspopup="dialog" aria-label={`Détail de ${P.name} sur la game`} title="Détail de la game" onClick={() => setOpen(isOpen ? null : j)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </div>
              <Half name="Adversaire" p={e} t={ek} rev sd={os} dur={g.dur} cmvp={!!g.mvp && g.mvp === "e:" + p.pid} />
            </div>
            {isOpen && (
              <PlayerGameDetail s={s} g={g} gi={i} j={j} onClose={close}
                head={<div className={`hf pgd-hf s${side === "Red" ? "R" : "B"}`}><Portrait c={p.champ} lv={p.lv} skin={p.skin} /><Loadout p={p} title={`${P.name} · ${p.champ || "?"}`} /><Build p={p} /></div>} />
            )}
            </Fragment>
          );
        })}
        {(ob.length > 0 || eb.length > 0) && (
          <div className="mu mb">
            <div className={`bl s${side === "Red" ? "R" : "B"}`}><Bans list={ob} /></div>
            <span className="vsx">BANS</span>
            <div className={`bl r s${os === "Red" ? "R" : "B"}`}><Bans list={eb} /></div>
          </div>
        )}
      </div>
      <GameSections s={s} i={i} />
    </div>
  );
}

export function BoardAll({ s }: { s: Series }) {
  const { S, can, saveSeries } = useApp();
  const G = s.games;
  const r = res(s);
  const { D, bk, bs } = boData(S, s);
  const TK = sum(G, (g) => sum(g.picks, (x) => x.k)), TD = sum(G, (g) => sum(g.picks, (x) => x.d)), TA = sum(G, (g) => sum(g.picks, (x) => x.a));
  const EK = sum(G, (g) => sum(g.epicks || [], (x) => x.k)), ED = sum(G, (g) => sum(g.epicks || [], (x) => x.d)), EA = sum(G, (g) => sum(g.epicks || [], (x) => x.a));
  const gt = sum(G, (g) => g.picks.reduce((u, p, j) => u + ((p.g || 0) - (((g.epicks || [])[j] || NOPICK).g || 0)), 0));
  const hasG = G.some((g) => g.picks.some((p, j) => p.g || ((g.epicks || [])[j] || NOPICK).g));
  const half = (rev: boolean, nameEl: JSX.Element, A: ReturnType<typeof boData>["D"][number]["A"], L: ReturnType<typeof boData>["D"][number]["L"], key: "p" | "e", best: number, coach = false) => {
    const parts = [
      <div key="cs" className="cstrip">{L.map((x) => <span key={x.gi} title={`Game ${x.gi + 1} · ${x[key].champ || "—"}`}><Portrait c={x[key].champ} skin={x[key].skin} /></span>)}</div>,
      <div key="nm" className="nm">{nameEl}<span>{coach ? <i className="cmvp-b" title="MVP du BO désigné par le coach">★ MVP coach</i> : null}{best ? <i className="mvp" title="MVP calculé (KP, écart d’or, CS/min, KDA)">MVP</i> : null}<em className="ng">{L.length} game{L.length > 1 ? "s" : ""}</em></span></div>,
      <div key="kd" className="kd"><b>{A.k} / {A.d} / {A.a}</b><span>{["KDA " + A.kda.toFixed(2), A.kp != null ? A.kp + "% KP" : "", A.cspm ? A.cspm.toFixed(1) + " CS/min" : ""].filter(Boolean).join(" · ")}</span></div>,
    ];
    return (
      <div className={`hf sm${rev ? " r" : ""}${best ? " best" : ""}${coach ? " cmvp" : ""}`} title={best ? `Meilleur joueur du BO (score ${Math.round(100 * best)}/100)` : undefined}>
        {rev ? parts.reverse() : parts}
      </div>
    );
  };
  return (
    <div className="gm">
      <div className="gh">
        <b>Résumé du BO</b><span className={`rs ${r.win ? "fw" : r.draw ? "" : "fl"}`}>{r.w}–{r.l}</span><span className="mut">{G.length} games</span>
        {can("coach") ? (
          <MvpSelect label="MVP du BO désigné par le coach" value={s.mvp || ""}
            opts={[...D.map((d) => ({ v: d.pl.id, l: d.pl.name })), ...D.map((d) => ({ v: "e:" + d.pl.id, l: `Adversaire face à ${d.pl.name}` }))]}
            onChange={(v) => { void saveSeries({ ...s, mvp: v }); }} />
        ) : null}
      </div>
      <div className="tm">
        <div className="mu mh">
          <div className="th"><b>{S.team}</b><Tkd k={TK} d={TD} a={TA} side="Blue" /></div>
          <span className="vsx">VS{hasG && <small className={`gd ${gdc(gt)}`} title="Écart d’or total sur le BO">{fD(gt)}</small>}</span>
          <div className="th"><Tkd k={EK} d={ED} a={EA} side="Red" /><b>{s.opp}</b></div>
        </div>
        {D.map((d, i) => (
          <div className="mu" key={d.pl.id}>
            {half(false, <PlayerLink pid={d.pl.id} name={d.pl.name} />, d.A, d.L, "p", bk === "p" + i ? bs : 0, !!s.mvp && s.mvp === d.pl.id)}
            <div className="rc">
              <span className="ri"><RoleIcon role={d.pl.role} /></span>
              {d.gl.length ? <small className={`gd ${gdc(d.gd)}`} title="Écart d’or cumulé sur le BO">{fD(d.gd)}</small> : null}
            </div>
            {half(true, <b>Adversaire</b>, d.B, d.L, "e", bk === "e" + i ? bs : 0, !!s.mvp && s.mvp === "e:" + d.pl.id)}
          </div>
        ))}
      </div>
      <p className="mut" style={{ fontSize: 12.5, margin: "6px 4px 0" }}>
        Totaux cumulés sur toutes les games du BO. Chaque joueur est comparé à son vis-à-vis (même ligne). Le cadre doré désigne le meilleur joueur du BO calculé (KP, écart d’or, CS/min et KDA) ; « ★ MVP coach » est le choix du coach.
      </p>
    </div>
  );
}

/** Onglets Game 1 / Game 2 / … / Résumé d'une série. */
export function Boards({ s, initial }: { s: Series; initial?: number }) {
  const [cur, setCur] = useState<number | "all">(initial ?? 0);
  const n = s.games.length;
  const c = cur === "all" ? (n > 1 ? "all" : 0) : Math.min(cur, n - 1);
  return (
    <>
      <div className="gtabs" role="tablist" aria-label="Games de la série" onKeyDown={tabKeys}>
        {s.games.map((g, i) => (
          <button key={i} role="tab" aria-selected={c === i} tabIndex={c === i ? 0 : -1} className={c === i ? "on" : ""} onClick={() => setCur(i)}><i className={g.win ? "fw" : "fl"} />Game {i + 1}</button>
        ))}
        {n > 1 && <button role="tab" aria-selected={c === "all"} tabIndex={c === "all" ? 0 : -1} className={c === "all" ? "on" : ""} onClick={() => setCur("all")}>Résumé</button>}
      </div>
      <div className="gbody">{c === "all" ? <BoardAll s={s} /> : <GameBoard s={s} i={c} />}</div>
    </>
  );
}
