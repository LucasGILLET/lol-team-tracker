/** Aperçu : bandeau d'équipe, planning en bref, derniers résultats. Onglet Planning : la semaine complète. */
import { useEffect, useState } from "react";
import { useApp } from "../lib/ctx";
import { CoachNotesCard } from "../components/Notes";
import { byDate, DAYS, fd, isoD, plural, res, shD } from "../lib/format";
import { chId } from "../lib/dd";
import type { Planned } from "../lib/types";
import { Badge } from "../components/Champ";
import { RoleIcon } from "../components/icons";
import { MultiOpgg } from "../components/MultiOpgg";
import { Carousel } from "../components/Carousel";
import { bestSlot, dowOf, hasAvailSoon, mondayOf, slotCount, staffAt } from "../lib/avail";
import { ALL_SLOTS, hasSlot } from "../lib/slots";
import { TeamLogo } from "../components/TeamLogo";
import { EmptyScrims } from "./SeriesList";
import { ChampsNow, SoloWeek } from "../components/HomeBoard";

const AVN = ["unk", "ok", "may", "ko"];
const AVT = ["non renseigné", "dispo", "peut-être", "indispo"];

function Kt({ c, l, v, sm }: { c: string; l: string; v: string; sm: string }) {
  return <div className="pp-k" style={{ "--c": c } as React.CSSProperties}><span>{l}</span><b>{v}</b><small>{sm}</small></div>;
}

export function Home() {
  const { S, roster, nav, can } = useApp();
  const G = [...S.scrims].sort(byDate).flatMap((s) => s.games.map((g) => ({ ...g, s })));
  const w = G.filter((g) => g.win).length;
  const agg: Record<string, { n: number; w: number }> = {};
  G.forEach((g) => g.picks.forEach((p) => {
    if (p.champ) { const c = (agg[p.champ] ||= { n: 0, w: 0 }); c.n++; if (g.win) c.w++; }
  }));
  const sw = S.scrims.filter((s) => res(s).win).length;
  const top = Object.entries(agg).sort((x, y) => y[1].n - x[1].n).slice(0, 6);
  const latest = [...S.scrims].sort((x, y) => byDate(y, x))[0];
  const tw = S.tournois.filter((x) => res(x).win).length;
  const wrG = G.length ? Math.round((100 * w) / G.length) : null;
  const C = 2 * Math.PI * 40;
  const mc = top[0];

  return (
    <>
      <section className="hero2">
        {mc && <img className="h2-bg" src={`https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${chId(mc[0])}_0.jpg`}
          onError={(e) => e.currentTarget.remove()} decoding="async" alt="" />}
        <div className="h2-id">
          <TeamLogo className="h2-crest" team={S.team} v={S.logo} />
          <div className="h2-tx">
            <h1>{S.team}</h1>
            <div className="h2-ro">
              {roster.map((p) => (
                <button key={p.id} className="pp-role plb" title={`Voir les stats de ${p.name}`} onClick={() => { nav("stats", p.id); window.scrollTo(0, 0); }}>
                  <RoleIcon role={p.role} />{p.name}
                </button>
              ))}
            </div>
            <div className="h2-mog"><MultiOpgg /></div>
            <div className="h2-fm">
              <small>Forme récente</small>
              <div className="form">
                {G.length ? G.slice(-10).map((g, i) => <i key={i} className={g.win ? "fw" : "fl"} title={g.s.opp}>{g.win ? "V" : "D"}</i>)
                  : <span className="mut">Aucune game enregistrée</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="pp-rec">
          <div className="pp-ring">
            <svg width="96" height="96" viewBox="0 0 96 96">
              <circle cx="48" cy="48" r="40" fill="none" stroke="var(--pn2)" strokeWidth="9" />
              {wrG != null && <circle cx="48" cy="48" r="40" fill="none" stroke={wrG >= 50 ? "var(--ok)" : "var(--ko)"} strokeWidth="9"
                strokeLinecap="round" strokeDasharray={`${((C * w) / G.length).toFixed(1)} ${C.toFixed(1)}`} />}
            </svg>
            <b>{wrG == null ? "—" : wrG + "%"}</b>
          </div>
          <span>{G.length ? `${w}V – ${G.length - w}D · ${plural(G.length, "game")}` : "Aucune game"}</span>
        </div>
        <div className="h2-ks">
          <Kt c="var(--ac)" l="Scrims" v={`${sw}–${S.scrims.length - sw}`} sm={S.scrims.length ? plural(S.scrims.length, "scrim") + " joué" + (S.scrims.length > 1 ? "s" : "") : "Aucun scrim"} />
          <Kt c="var(--may)" l="Tournois" v={S.tournois.length ? `${tw}–${S.tournois.length - tw}` : "—"} sm={S.tournois.length ? plural(S.tournois.length, "match") : "Aucun match"} />
        </div>
      </section>
      <section className="pz"><Poster compact /></section>
      {!can("coach") && <CoachNotesCard />}
      <div className="hb-row">
        <SoloWeek />
        <ChampsNow />
      </div>
      {latest ? <Recent /> : <><div style={{ height: 16 }} /><EmptyScrims /></>}
    </>
  );
}

/** Derniers résultats (scrims et tournois) en une ligne chacun ; le détail est sur la page Scrims / Tournois. */
function Recent() {
  const { S, nav } = useApp();
  const list = [...S.scrims, ...S.tournois].sort((a, b) => byDate(b, a)).slice(0, 4);
  const name = (pid?: string) => (pid && !pid.startsWith("e:") ? S.players.find((p) => p.id === pid)?.name : "");
  return (
    <section className="lr">
      <h2>Derniers résultats</h2>
      <Carousel className="lr-l" label="Derniers résultats">
      {list.map((s) => {
        const r = res(s);
        const t = s.kind === "tournoi";
        const last = s.games[s.games.length - 1];
        const mvp = name(s.mvp);
        // Comme dans la liste des scrims : le MVP est entouré en doré sur sa vignette, son nom n'apparaît que sans vignette.
        const mvpShown = !!mvp && !!last?.picks.some((p) => p.champ && p.pid === s.mvp);
        return (
          <button key={s.id} className={`lr-r ${r.win ? "w" : r.draw ? "" : "l"}`} title="Voir le détail" onClick={() => { nav(t ? "tournois" : "scrims", s.id); window.scrollTo(0, 0); }}>
            <span className="lr-d">{fd(s.date)}</span>
            <em className={t ? "m" : "s"}>{t ? "MATCH" : "SCRIM"}</em>
            <b className="lr-o">{s.opp}</b>
            <span className="lr-sc">{r.w}–{r.l}</span>
            <span className="gp">{s.games.map((g, i) => <i key={i} className={g.win ? "fw" : "fl"}>{g.win ? "V" : "D"}</i>)}</span>
            <span className="lr-ch">{last?.picks.map((p, i) => (p.champ ? <span key={i} className={p.pid === s.mvp ? "lr-mv" : undefined} title={p.pid === s.mvp ? `MVP du coach : ${mvp}` : undefined}><Badge c={p.champ} /></span> : null))}</span>
            {mvp && !mvpShown ? <span className="lr-mvp" title="MVP du coach">{mvp}</span> : null}
            <span className="lr-go" aria-hidden="true">›</span>
          </button>
        );
      })}
      </Carousel>
    </section>
  );
}

/** Onglet Planning : semaine complète avec les dispos de chacun. */
export function PlanningPage() {
  return <section className="pz pz-page"><Poster /></section>;
}

/** Planning. En version courte (Aperçu) : les prochains événements et la liste de la semaine, sans la grille des dispos. */
function Poster({ compact }: { compact?: boolean }) {
  const { S, roster, me, can, nav, openDr } = useApp();
  const [wkOff, setWk] = useState(0);
  // Téléphone : le détail des dispos d'un créneau s'affiche au toucher.
  const [openSlot, setOpenSlot] = useState("");
  const [, tick] = useState(0);
  useEffect(() => {
    // Rafraîchit « aujourd'hui » quand on revient sur l'onglet un autre jour.
    const f = () => { if (!document.hidden) tick((x) => x + 1); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const n = roster.length;
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const tk = isoD(t0);
  // La semaine affichée commence toujours le lundi (semaine en cours, ou `wkOff` semaines plus tard) ;
  // les jours déjà passés de la semaine en cours restent affichés, atténués.
  const start = mondayOf(t0, wkOff);
  const end = new Date(start); end.setDate(end.getDate() + 6);
  const plan = S.planned || [];
  const mday = new Set([...S.tournois.map((x) => x.date), ...plan.filter((p) => p.kind === "tournoi").map((p) => p.date)]);
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const di = (d.getDay() + 6) % 7, key = isoD(d);
    const planned = plan.filter((p) => p.date === key).sort((a, b) => a.time.localeCompare(b.time));
    // Résultats du jour qui ne correspondent à aucun créneau planifié.
    const played = [...S.tournois, ...S.scrims].filter((x) => x.date === key && !planned.some((p) => p.opp.toLowerCase() === x.opp.toLowerCase()));
    return { d, di, key, today: key === tk, past: key < tk, planned, played, matches: planned.filter((p) => p.kind === "tournoi"),
      // Une colonne par créneau existant ; null quand le créneau n'est pas proposé ce jour-là (15h en semaine).
      slots: ALL_SLOTS.map((s) => (hasSlot(di, s.id) ? slotCount(S, roster, key, s.id) : null)) };
  });
  const resultOf = (p: Planned) => [...S.tournois, ...S.scrims].find((x) => x.date === p.date && x.opp.toLowerCase() === p.opp.toLowerCase());
  let bestSc = 0;
  // Meilleur créneau (★) : parmi les jours à venir seulement.
  days.forEach((x) => { if (!x.matches.length && !x.past) x.slots.forEach((c) => { if (c && c.sc > bestSc) bestSc = c.sc; }); });
  let topDone = false;
  const up = (k: Planned["kind"]) => plan.filter((p) => p.kind === k && p.date >= tk && !resultOf(p))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const nm = up("tournoi"), ns = up("scrim");
  const rel = (k: string) => {
    const x = Math.round((+new Date(k + "T00:00:00") - +t0) / 864e5);
    return x <= 0 ? "Aujourd’hui" : x === 1 ? "Demain" : `Dans ${x} jours`;
  };
  // Créneau conseillé pour un scrim sur 14 jours, hors jours de match (calculé sur les joueurs seulement).
  const sug = bestSlot(S, roster, 14, mday, t0);
  // Staff (coachs) : affiché à part, ne compte ni dans le x/5 ni dans le créneau conseillé.
  const staff = S.staff || [];
  const stLbl = (x: { m: { name: string }; v: number }) => (staff.length > 1 ? x.m.name : "Coach") + " " + ["?", "dispo", "peut-être", "indispo"][x.v];
  const stTitle = (l: { m: { name: string }; v: number }[]) => l.map((x) => `${x.m.name} (staff) : ${AVT[x.v]}`).join("\n");
  const sugSt = sug ? staffAt(S, sug.date, sug.slot.id) : [];
  const hasAv = roster.some((p) => hasAvailSoon(S, p.id, 14));
  const style = (c: string) => ({ "--c": c } as React.CSSProperties);
  const evC = (lbl: string, col: string, e: Planned, sub: string) => (
    <div className="pz-c" style={style(col)}>
      <span>{lbl}</span><b>vs {e.opp}</b><small>{sub}</small>
      <em>{rel(e.date)} · {fd(e.date)}{e.time ? ` · ${e.time.replace(":", "h")}` : ""}</em>
      {e.goal && <small className="pz-goal">Objectif : {e.goal}</small>}
      {e.opgg && <a className="pz-og" href={e.opgg} target="_blank" rel="noopener noreferrer">op.gg de l’adversaire ↗</a>}
      {can("coach") && <button type="button" className="pz-prep" onClick={() => { nav("coach", e.id); window.scrollTo(0, 0); }}>Préparer ce {e.kind === "tournoi" ? "match" : "scrim"}</button>}
    </div>
  );
  const none = (lbl: string, sub: string, btn: JSX.Element | null) => (
    <div className="pz-c" style={style("var(--mut)")}><span>{lbl}</span><b>Aucun planifié</b><small>{sub}</small>{btn}</div>
  );
  const go = (t: "tournois" | "scrims", id?: string) => { nav(t, id); window.scrollTo(0, 0); };
  const cards = (
    <Carousel className="pz-hero" auto label="Événements">
      {nm ? evC("Prochain match", "var(--may)", nm, [nm.comp, nm.phase, "BO" + nm.fmt].filter(Boolean).join(" · "))
        : none("Prochain match", "Tournois et ligue", can("coach") ? <button className="lnk" onClick={() => openDr("planifier", "new:tournoi")}>+ Planifier un match</button> : null)}
      {ns ? evC("Prochain scrim", "var(--ac)", ns, "BO" + ns.fmt + (ns.notes ? ` · ${ns.notes}` : ""))
        : none("Prochain scrim", "Pas de scrim à venir", can("coach") ? <button className="lnk" onClick={() => openDr("planifier", "new:scrim")}>+ Planifier un scrim</button> : null)}
      {sug ? (
        <div className="pz-c" style={style(sug.c.ok === n ? "var(--ok)" : "var(--may)")}>
          <span>Créneau conseillé</span><b>{DAYS[dowOf(sug.date)]} {sug.slot.label}</b>
          <small>{sug.c.ok}/{n} dispos{sug.c.may ? ` · ${sug.c.may} peut-être` : ""}</small>
          {sugSt.length > 0 && <small className="pz-co-s" title={stTitle(sugSt)}>{sugSt.map((x) => <span key={x.m.id} className={AVN[x.v]}>{stLbl(x)}</span>)}</small>}
          <em>{rel(sug.date)} · {fd(sug.date)}</em>
        </div>
      ) : (
        <div className="pz-c" style={style("var(--mut)")}>
          <span>Créneau conseillé</span><b>—</b><small>Renseigne les dispos</small>
          <button className="lnk" onClick={() => openDr("dispos")}>Modifier les dispos</button>
        </div>
      )}
    </Carousel>
  );

  if (compact) {
    // Le prochain événement, scrim ou match, quel qu'il soit
    const ne = [nm, ns].filter((x): x is Planned => !!x).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    // Le reste de la semaine, sans répéter la carte
    const next = days.flatMap((x) => x.planned.filter((p) => !resultOf(p) && p.date >= tk && p !== ne).map((p) => ({ p, x })));
    const toPlanning = () => { nav("planning"); window.scrollTo(0, 0); };
    // Rappel des dispos : les miennes si mon compte est lié à un joueur, sinon (coach) celles qui manquent dans l'équipe
    // « Sans dispos » = rien de renseigné pour les 7 prochains jours (semaine type comprise)
    const empty = (pid: string) => !hasAvailSoon(S, pid, 7);
    // Membre du staff : ses propres dispos (sur son compte) en plus de celles qui manquent aux joueurs.
    const mine = me.playerId && roster.some((p) => p.id === me.playerId) ? me.playerId
      : staff.some((m) => m.id === me.id) ? me.id : null;
    const missing = (mine && mine === me.playerId) || !can("coach") ? [] : roster.filter((p) => empty(p.id));
    const meEmpty = !!mine && empty(mine);
    const remind = meEmpty || (can("coach") && missing.length > 0);
    return (
      <>
        <div className="pz-top">
          <div>
            <h2 className="pz-t">Planning</h2>
            <div className="pz-r">Cette semaine · {shD(start)} – {shD(end)}</div>
          </div>
          <div className="pz-nav"><button onClick={toPlanning}>Voir le planning complet ›</button></div>
        </div>
        <div className="pz-one">
          {ne ? evC(ne.kind === "tournoi" ? "Prochain match" : "Prochain scrim", ne.kind === "tournoi" ? "var(--may)" : "var(--ac)", ne,
            ne.kind === "tournoi" ? [ne.comp, ne.phase, "BO" + ne.fmt].filter(Boolean).join(" · ") : "BO" + ne.fmt + (ne.notes ? ` · ${ne.notes}` : ""))
            : none("Prochain événement", "Aucun scrim ni match à venir", can("coach") ? <button className="lnk" onClick={() => openDr("planifier", "new:scrim")}>+ Planifier</button> : null)}
          {remind && (
            <div className="pz-c pz-rem" style={style("var(--ko)")}>
              <span>Rappel</span>
              <b>{meEmpty ? "Tu n’as pas rempli tes dispos" : `${plural(missing.length, "joueur")} sans dispos`}</b>
              <small>{meEmpty
                ? (missing.length ? `Toi, et ${plural(missing.length, "joueur")} : ${missing.map((p) => p.name).join(", ")}` : "Indique quand tu peux jouer pour qu’on trouve les créneaux.")
                : missing.map((p) => p.name).join(", ")}</small>
              <button className="lnk" onClick={() => openDr("dispos")}>{meEmpty ? "Remplir mes dispos" : "Modifier les dispos"}</button>
            </div>
          )}
        </div>
        {next.length > 0 && (
          <div className="pz-up">
            <small>Aussi cette semaine</small>
            {next.map(({ p, x }) => (
              <button key={p.id} className={`pz-ev pz-pl ${p.kind === "tournoi" ? "m" : "s"}`} title="Voir le planning" onClick={toPlanning}>
                <span className="pz-ud">{DAYS[x.di]} {x.d.getDate()}/{String(x.d.getMonth() + 1).padStart(2, "0")}</span>
                <em>{p.kind === "tournoi" ? "MATCH" : "SCRIM"}</em>
                {p.time && <span className="pz-h">{p.time.replace(":", "h")}</span>}
                <b>{p.opp}</b><span>BO{p.fmt}</span>
              </button>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="pz-top">
        <div>
          <h2 className="pz-t">Planning</h2>
          <div className="pz-r">{wkOff === 0 ? "Cette semaine · " : wkOff === 1 ? "Semaine prochaine · " : "Semaine du "}{shD(start)} – {shD(end)}</div>
        </div>
        <div className="pz-nav">
          <button aria-label="Semaine précédente" disabled={!wkOff} onClick={() => setWk(Math.max(0, wkOff - 1))}>‹</button>
          <button disabled={!wkOff} onClick={() => setWk(0)}>Aujourd’hui</button>
          <button aria-label="Semaine suivante" onClick={() => setWk(wkOff + 1)}>›</button>
          <button onClick={() => openDr("dispos")}>Modifier les dispos</button>
        </div>
      </div>
      {cards}
      {!hasAv && <p className="pz-hint">Renseigne les disponibilités de chacun avec « Modifier les dispos » pour voir les créneaux d’entraînement.</p>}
      <div className={`pz-g${staff.length ? " has-co" : ""}`}>
        <div className="pz-row pz-hd"><span>Jour</span><span style={{ textAlign: "left" }}>Programme</span>{ALL_SLOTS.map((s) => <span key={s.id}>{s.label}</span>)}</div>
        {days.map((x) => (
          <div key={x.key} className={`pz-row${x.today ? " today" : ""}${x.past ? " past" : ""}${x.matches.length ? " match" : ""}`}>
            <div className="pz-day">
              <b>{DAYS[x.di]}</b>
              <span>{x.d.getDate()}/{String(x.d.getMonth() + 1).padStart(2, "0")}{x.today && <i className="pz-live" title="Aujourd’hui" />}</span>
            </div>
            <div className="pz-ev-w">
              {x.planned.map((p) => {
                const r = resultOf(p), rr = r ? res(r) : null;
                const edit = () => openDr("planifier", p.id);
                return (
                  <div key={p.id} className={`pz-ev pz-pl ${p.kind === "tournoi" ? "m" : "s"}`}
                    title={[p.kind === "tournoi" ? "Match" : "Scrim", "BO" + p.fmt, p.comp, p.phase, p.goal ? "Objectif : " + p.goal : "", p.notes].filter(Boolean).join(" · ")}>
                    <em>{p.kind === "tournoi" ? "MATCH" : "SCRIM"}</em>
                    {p.time && <span className="pz-h">{p.time.replace(":", "h")}</span>}
                    <b>{p.opp}</b>
                    {rr ? (
                      <button className={`pz-res ${rr.win ? "w" : rr.draw ? "" : "l"}`} title="Voir le résultat" onClick={() => go(r!.kind === "tournoi" ? "tournois" : "scrims", r!.id)}>{rr.w}–{rr.l}</button>
                    ) : <span>BO{p.fmt}</span>}
                    {p.goal && <span className="pz-gl">🎯 {p.goal}</span>}
                    {p.opgg && <a className="pz-og" href={p.opgg} target="_blank" rel="noopener noreferrer" title="op.gg de l’équipe adverse">op.gg ↗</a>}
                    {!rr && can("coach") && <button className="pz-ed" title="Préparer" aria-label={`Préparer ${p.opp}`} onClick={() => { nav("coach", p.id); window.scrollTo(0, 0); }}>⚔</button>}
                    {can("coach") && <button className="pz-ed" title="Modifier" aria-label={`Modifier ${p.opp}`} onClick={edit}>✎</button>}
                  </div>
                );
              })}
              {x.played.map((m) => {
                const rr = res(m);
                return (
                  <button key={m.id} className={`pz-ev ${m.kind === "tournoi" ? "m" : "s"}`} title="Voir le résultat" onClick={() => go(m.kind === "tournoi" ? "tournois" : "scrims", m.id)}>
                    <em>{m.kind === "tournoi" ? "MATCH" : "SCRIM"}</em><b>{m.opp}</b><span className={rr.win ? "W" : rr.draw ? "" : "L"}>{rr.w}–{rr.l}</span>
                  </button>
                );
              })}
            </div>
            {x.slots.map((c, si) => {
              const s = ALL_SLOTS[si];
              if (!c) return <div key={s.id} className="pz-s off" data-l={s.short} title={`Pas de créneau ${s.label} en semaine`} aria-hidden="true" />;
              const isTop = !topDone && !x.matches.length && !x.past && bestSc > 0 && c.sc === bestSc;
              if (isTop) topDone = true;
              const id = `${x.key}-${s.id}`;
              const cls = `pz-s${n && c.ok === n ? " full" : n && c.ok + c.may === n ? " near" : ""}${isTop ? " top" : ""}${openSlot === id ? " open" : ""}`;
              const st = staffAt(S, x.key, s.id);
              return (
                <div key={s.id} className={cls} data-l={s.short}
                  title={`${c.ok}/${n} dispos${c.may ? `, ${c.may} peut-être` : ""}${st.length ? "\n" + stTitle(st) : ""}`}
                  onClick={() => setOpenSlot(openSlot === id ? "" : id)}>
                  <span className="pz-p">
                    {roster.map((p, j) => <i key={p.id} className={AVN[c.v[j]]} title={`${p.name} : ${AVT[c.v[j]]}`}><RoleIcon role={p.role} /></i>)}
                    {st.map((y) => <i key={y.m.id} className={`pz-co ${AVN[y.v]}`} title={`${y.m.name} (staff) : ${AVT[y.v]}`}>{staff.length > 1 ? y.m.name.slice(0, 1).toUpperCase() : "C"}</i>)}
                  </span>
                  <b>{c.ok}/{n}</b>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="pz-lg">
        <span><i className="ok" />dispo</span><span><i className="may" />peut-être</span><span><i className="ko" />indispo</span><span><i className="unk" />non renseigné</span>
        {staff.length > 0 && <span><i className="pz-co-lg">C</i>{staff.length > 1 ? "staff (initiale)" : "coach"}, hors du compte des joueurs</span>}
        <span style={{ color: "var(--may)" }}>★ meilleur créneau</span>
      </div>
    </>
  );
}
