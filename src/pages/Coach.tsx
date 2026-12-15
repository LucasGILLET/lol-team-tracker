/**
 * Espace coach (coach et admin) : tableau de bord (prochain rendez-vous, ce qui reste à faire, objectifs du moment,
 * joueurs à suivre), objectifs de l'équipe et des joueurs, préparation d'un adversaire, pools et bans (simulateur
 * « Et s'ils bannissent… ») et suivi des joueurs.
 * Adresses : /coach (tableau de bord), /coach/objectifs, /coach/preparer, /coach/<événement planifié>, /coach/pools,
 * /coach/joueurs[:<joueur>].
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "../lib/ctx";
import { fd, isoD, plural } from "../lib/format";
import { FORM_DEFAULT, formCfgOf, goalStats, moodOf, plannedTodos, rosterTodos, seriesTodos, TODO_DAYS, type Mood, type Todo } from "../lib/coach";
import { api } from "../lib/api";
import { ObjectivesBoard, ObjectivesMini } from "../components/CoachObjectives";
import { NotesPage, TeamReviewCard } from "../components/Notes";
import { Modal } from "../components/Modal";
import { BanSim } from "../components/BanSim";
import { loadProfiles, peekProfiles } from "../lib/soloq";
import { mergeProfiles, rankLabel, rankValue, type Profile, type Rank } from "../lib/prep";
import { NavIcon } from "../components/MobileNav";
import { RoleIcon } from "../components/icons";
import { Empty } from "../components/Empty";
import { Sk } from "../components/Skeleton";
import { Prep } from "./Prep";
import { PrepPlayers } from "./prep/Players";
import type { FormCfg, Planned, Series } from "../lib/types";

type View = "board" | "notes" | "goals" | "prep" | "pools" | "players";
const viewOf = (sub?: string): View => (!sub ? "board" : sub === "objectifs" ? "goals" : sub === "pools" ? "pools" : sub === "notes" || sub.startsWith("notes:") ? "notes" : sub.startsWith("joueurs") ? "players" : "prep");

export function Coach({ sub }: { sub?: string }) {
  const { S, roster, me, nav } = useApp();
  const view = viewOf(sub);
  const todos = useMemo(() => [...plannedTodos(S), ...seriesTodos(S)], [S]);
  const rt = useMemo(() => rosterTodos(S, roster), [S, roster]);
  const nTodo = todos.length + (rt.noAvail.length ? 1 : 0) + (rt.noRiot.length ? 1 : 0);
  const first = me.name.split(/\s+/)[0];
  const tabs: [View, string, string | undefined, ReactNode?][] = [
    ["board", "Tableau de bord", undefined, nTodo ? <i className="co-n" aria-label={`${nTodo} à faire`}>{nTodo}</i> : null],
    ["notes", "Notes", "notes"],
    ["goals", "Objectifs", "objectifs"],
    ["prep", "Préparer un adversaire", "preparer"],
    ["pools", "Pools et bans", "pools"],
    ["players", "Suivi des joueurs", "joueurs"],
  ];
  return (
    <div className="coach">
      <header className="co-hero">
        <span className="co-crest" aria-hidden="true"><NavIcon tab="coach" /></span>
        <div className="co-hi">
          <span className="co-eye">Espace coach <em>{me.role === "admin" ? "Admin" : "Staff"}</em></span>
          <h1>Bonjour {first}</h1>
          <p>Prépare les prochains adversaires, suis tes joueurs et garde la main sur ce qui reste à faire après chaque scrim.</p>
        </div>
      </header>
      <nav className="pp-tabs co-tabs" role="tablist" aria-label="Espace coach">
        {tabs.map(([k, l, s, badge]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? "on" : ""}
            onClick={() => { nav("coach", s); window.scrollTo(0, 0); }}>{l}{badge}</button>
        ))}
      </nav>
      {view === "board" && <Board todos={todos} rt={rt} />}
      {view === "goals" && <ObjectivesBoard after={<GoalsCard />} />}
      {view === "notes" && <NotesPage initial={sub?.split(":")[1]} />}
      {view === "prep" && <Prep sub={sub === "preparer" ? undefined : sub} />}
      {view === "pools" && <BanSim />}
      {view === "players" && <PrepPlayers initial={sub?.split(":")[1]} />}
    </div>
  );
}

// ------------------------------------------------------------------ tableau de bord
function Board({ todos, rt }: { todos: Todo[]; rt: ReturnType<typeof rosterTodos> }) {
  const { nav } = useApp();
  return (
    <div className="co-grid">
      <div className="co-col">
        <NextCard />
        <TeamReviewCard onOpen={(s) => { nav("coach", s); window.scrollTo(0, 0); }} />
        <TodoCard todos={todos} rt={rt} />
      </div>
      <div className="co-col">
        <PlayersCard />
        <ObjectivesMini onManage={() => { nav("coach", "objectifs"); window.scrollTo(0, 0); }} />
      </div>
    </div>
  );
}

const longD = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const inDays = (d: string) => {
  const n = Math.round((new Date(d + "T00:00:00").getTime() - new Date(isoD(new Date()) + "T00:00:00").getTime()) / 864e5);
  return n <= 0 ? "Aujourd’hui" : n === 1 ? "Demain" : `Dans ${n} jours`;
};

function NextCard() {
  const { S, nav, openDr } = useApp();
  const today = isoD(new Date());
  const up = S.planned.filter((p) => p.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const [n, ...rest] = up;
  if (!n) return (
    <section className="card co-card">
      <h2>Prochain rendez-vous</h2>
      <Empty small icon="planning" title="Rien de planifié" action={<button type="button" className="pri" onClick={() => openDr("planifier", "new:scrim")}>Planifier un scrim</button>}>
        Planifie le prochain scrim pour le préparer ici : l’adversaire, son op.gg et l’objectif de la séance.
      </Empty>
    </section>
  );
  const kind = n.kind === "tournoi" ? "Match" : "Scrim";
  return (
    <section className="card co-card co-next">
      <div className="co-h"><h2>Prochain rendez-vous</h2><span className="co-when">{inDays(n.date)}</span></div>
      <div className="co-nx">
        <div>
          <span className="co-k">{kind}{n.kind === "tournoi" && n.comp ? ` · ${n.comp}` : ""} · BO{n.fmt}</span>
          <b className="co-opp">{n.opp || "Adversaire à définir"}</b>
          <span className="mut">{longD(n.date)}{n.time ? ` · ${n.time}` : ""}</span>
        </div>
        <ul className="co-chk">
          <Check ok={!!n.opgg?.trim()} label={n.opgg?.trim() ? "op.gg adverse ajouté" : "op.gg adverse manquant"} />
          {n.kind === "scrim" && <Check ok={!!n.goal?.trim()} label={n.goal?.trim() ? <>Objectif : <b>{n.goal}</b></> : "Pas encore d’objectif"} />}
        </ul>
      </div>
      <div className="co-act">
        <button type="button" className="pri" onClick={() => { nav("coach", n.id); window.scrollTo(0, 0); }}>Préparer cet adversaire</button>
        <button type="button" onClick={() => openDr("planifier", n.id)}>Modifier</button>
      </div>
      {rest.length > 0 && (
        <ul className="co-later">
          {rest.slice(0, 3).map((p) => <Later key={p.id} p={p} />)}
        </ul>
      )}
    </section>
  );
}

function Check({ ok, label }: { ok: boolean; label: ReactNode }) {
  return <li className={ok ? "ok" : "todo"}><i aria-hidden="true">{ok ? "✓" : "!"}</i><span>{label}</span></li>;
}

function Later({ p }: { p: Planned }) {
  const { nav } = useApp();
  return (
    <li>
      <span className="mut">{longD(p.date)}{p.time ? ` · ${p.time}` : ""}</span>
      <b>{p.opp || "Adversaire à définir"}</b>
      <small className="mut">{p.kind === "tournoi" ? "Match" : "Scrim"}</small>
      <button type="button" className="lnk" onClick={() => { nav("coach", p.id); window.scrollTo(0, 0); }}>Préparer</button>
    </li>
  );
}

// ------------------------------------------------------------------ à faire
function TodoCard({ todos, rt }: { todos: Todo[]; rt: ReturnType<typeof rosterTodos> }) {
  const { nav, openDr } = useApp();
  const [all, setAll] = useState(false);
  const openSeries = (s: Series, g: number) => { nav(s.kind === "tournoi" ? "tournois" : "scrims", `${s.id}:${g}`); window.scrollTo(0, 0); };
  const rows: { key: string; what: ReactNode; sub: ReactNode; tags: { k: string; label: string }[]; go: () => void }[] = [];
  if (rt.noAvail.length) rows.push({ key: "dispos", what: `${plural(rt.noAvail.length, "joueur")} sans dispos`, sub: rt.noAvail.map((p) => p.name).join(", "), tags: [{ k: "dispos", label: "7 prochains jours" }], go: () => openDr("dispos") });
  if (rt.noRiot.length) rows.push({ key: "riot", what: `${plural(rt.noRiot.length, "joueur")} sans compte Riot`, sub: rt.noRiot.map((p) => p.name).join(", "), tags: [{ k: "riot", label: "SoloQ non suivie" }], go: () => openDr("equipe") });
  for (const t of todos) {
    if (t.kind === "planned") rows.push({ key: "p" + t.id, what: <>{t.opp || "Adversaire à définir"} <small className="mut">· à venir</small></>, sub: `${longD(t.date)}${t.time ? ` · ${t.time}` : ""}`, tags: t.tags, go: () => openDr("planifier", t.id) });
    else rows.push({ key: "s" + t.s.id, what: <>{t.s.opp} <small className="mut">· {t.s.kind === "tournoi" ? "match" : "scrim"} joué</small></>, sub: fd(t.s.date), tags: t.tags, go: () => openSeries(t.s, t.game) });
  }
  const shown = all ? rows : rows.slice(0, 6);
  return (
    <section className="card co-card">
      <div className="co-h"><h2>À faire</h2>{rows.length > 0 && <span className="co-cnt">{rows.length}</span>}</div>
      {!rows.length ? (
        <div className="co-done"><i aria-hidden="true">✓</i><div><b>Tout est à jour</b><span className="mut">Bilans, MVP, drafts et dispos sont faits. Rien ne t’attend.</span></div></div>
      ) : (
        <>
          <ul className="co-todo">
            {shown.map((r) => (
              <li key={r.key}>
                <button type="button" onClick={r.go}>
                  <span className="co-tw"><b>{r.what}</b><small className="mut">{r.sub}</small></span>
                  <span className="co-tags">{r.tags.map((x) => <i key={x.k} className={`co-tag t-${x.k}`}>{x.label}</i>)}</span>
                  <span className="co-go" aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
          {rows.length > 6 && <button type="button" className="lnk co-more" onClick={() => setAll(!all)}>{all ? "Voir moins" : `Voir les ${rows.length - 6} autres`}</button>}
          <p className="mut co-foot">Scrims et matchs des {TODO_DAYS} derniers jours et événements des 2 prochaines semaines.</p>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ objectifs
const G_IC: Record<string, string> = { yes: "✓", partial: "≈", no: "✗", "": "○" };
const G_TXT: Record<string, string> = { yes: "Atteint", partial: "En partie", no: "Pas atteint", "": "Bilan à faire" };

/** Objectif de la séance fixé sur chaque scrim, et son bilan (onglet Objectifs, sous les objectifs du moment). */
function GoalsCard() {
  const { S, nav } = useApp();
  const g = useMemo(() => goalStats(S), [S]);
  return (
    <section className="card co-card co-sgoals">
      <div className="co-h"><h2>Objectifs de séance</h2><span className="mut small">fixés sur chaque scrim</span></div>
      {!g.recent.length ? (
        <p className="mut">Aucun scrim avec objectif pour l’instant. Ajoute-en un en planifiant un scrim (ex. « jouer autour des drakes »), puis fais-en le bilan après la séance.</p>
      ) : (
        <>
          {g.rate != null && (
            <div className="co-rate">
              <b>{g.rate} %</b>
              <div>
                <span>atteints sur {g.evaluated > 1 ? `les ${g.evaluated} derniers bilans` : "le dernier bilan"}</span>
                <div className="co-bar" role="img" aria-label={`${g.yes} atteints, ${g.partial} en partie, ${g.no} pas atteints`}>
                  {g.yes > 0 && <i className="y" style={{ flex: g.yes }} />}{g.partial > 0 && <i className="p" style={{ flex: g.partial }} />}{g.no > 0 && <i className="n" style={{ flex: g.no }} />}
                </div>
                <small className="mut">{g.yes} atteint{g.yes > 1 ? "s" : ""} · {g.partial} en partie · {g.no} pas atteint{g.no > 1 ? "s" : ""}</small>
              </div>
            </div>
          )}
          <ul className="co-goals">
            {g.recent.map((s) => {
              const k = s.goalOk || "";
              return (
                <li key={s.id}>
                  <button type="button" onClick={() => { nav(s.kind === "tournoi" ? "tournois" : "scrims", s.id); window.scrollTo(0, 0); }}>
                    <i className={`sc-goal g-${k || "todo"}`} title={G_TXT[k]}>{G_IC[k]}</i>
                    <span><b>{s.goal}</b><small className="mut">{s.opp} · {fd(s.date)}{k ? "" : " · bilan à faire"}</small></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ joueurs à suivre
const WEEK = 7 * 864e5;

function PlayersCard() {
  const { S, roster, nav } = useApp();
  const cfg = formCfgOf(S);
  const [setup, setSetup] = useState(false);
  const accts = useMemo(() => roster.map((p) => ({ id: p.id, ids: p.riotId ? [p.riotId, ...(p.alts || [])] : [] })), [roster]);
  const all = useMemo(() => [...new Set(accts.flatMap((a) => a.ids))], [accts]);
  // Lecture en base seulement (rien n'est demandé à Riot) : affichage immédiat avec ce qui est gardé sur l'appareil.
  const [got, setGot] = useState<Record<string, Profile> | null>(() => peekProfiles(all, S.region, "full"));
  useEffect(() => {
    if (!all.length) return;
    let live = true;
    (async () => {
      const out: Record<string, Profile> = {};
      for (let i = 0; i < all.length; i += 10) Object.assign(out, (await loadProfiles(all.slice(i, i + 10), { depth: "full", region: S.region, once: true })).profiles);
      if (live) setGot(out);
    })().catch(() => { if (live) setGot((g) => g || {}); });
    return () => { live = false; };
  }, [all, S.region]);

  const rows = roster.map((pl) => {
    const a = accts.find((x) => x.id === pl.id)!;
    const p = got ? mergeProfiles(a.ids.map((id) => got[id])) : undefined;
    const main = got?.[a.ids[0]]?.found ? got[a.ids[0]] : p;
    const now: Rank | undefined = main?.ranks.find((r) => r.queue === "solo") || main?.ranks.find((r) => r.queue === "flex");
    const before = main?.rankBefore?.find((r) => r.queue === now?.queue);
    const lp = now && before ? rankValue(now) - rankValue(before) : null;
    const form = (p?.form || []).slice(0, cfg.n);
    const idle = p?.lastAt ? Math.floor((Date.now() - p.lastAt) / 864e5) : null;
    const wk = (p?.week || []).filter((x) => x.at > Date.now() - WEEK).length;
    const mood: Mood = p && a.ids.length ? moodOf(form, lp, idle, cfg) : { k: "", label: "", why: "" };
    return { pl, p, has: a.ids.length > 0, now, lp, form, wk, mood };
  });
  // Les joueurs à surveiller d'abord.
  const ord = { ko: 0, may: 1, ok: 2, "": 3 };
  rows.sort((x, y) => ord[x.mood.k] - ord[y.mood.k]);

  return (
    <section className="card co-card">
      <div className="co-h">
        <h2>Joueurs à suivre</h2>
        <span className="mut small">SoloQ · {cfg.n} dernières parties</span>
        <button type="button" className="lnk co-set" onClick={() => setSetup(true)} title="Choisir ce qui compte comme « en forme », « en difficulté » ou « inactif »">Réglages</button>
      </div>
      <ul className="co-pl">
        {rows.map(({ pl, p, has, now, lp, form, wk, mood }) => (
          <li key={pl.id}>
            <button type="button" onClick={() => { nav("coach", "joueurs:" + pl.id); window.scrollTo(0, 0); }} title={`Suivi de ${pl.name}`}>
              <span className="co-who"><RoleIcon role={pl.role} /><b>{pl.name}</b></span>
              {!got && has ? <><Sk w={80} h={12} /><Sk w={90} h={10} /></> : !has || !p ? <span className="mut small co-span">{has ? "Pas encore lu" : "Pas de compte Riot"}</span> : (
                <>
                  <span className="co-rk">
                    <span className={now ? `t-${now.tier.toLowerCase()}` : "mut"}>{now ? rankLabel(now) : "Non classé"}</span>
                    {lp != null && <small className={lp > 0 ? "up" : lp < 0 ? "dn" : "mut"}>{lp > 0 ? "+" : lp < 0 ? "−" : ""}{Math.abs(lp)} LP</small>}
                  </span>
                  <span className="co-form" aria-label={`${form.filter(Boolean).length} victoires sur ${form.length}`} title={`${plural(wk, "partie")} cette semaine`}>
                    {form.map((x, i) => <i key={i} className={x ? "w" : "l"} />)}
                  </span>
                </>
              )}
              {mood.label && has ? <i className={`co-mood m-${mood.k}`} title={mood.why}>{mood.label}</i> : <span />}
            </button>
          </li>
        ))}
      </ul>
      {setup && <FormSetup cur={cfg} onClose={() => setSetup(false)} />}
    </section>
  );
}

// ------------------------------------------------------------------ réglages « en forme »
function FormSetup({ cur, onClose }: { cur: FormCfg; onClose: () => void }) {
  const { patchState, toast } = useApp();
  const [c, setC] = useState<FormCfg>(cur);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof FormCfg) => (e: { target: { value: string } }) => setC({ ...c, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) });
  const err = c.goodW <= c.badW ? "« En forme » doit demander plus de victoires que « en difficulté »."
    : c.goodW > c.n || c.minGames > c.n ? `Les seuils ne peuvent pas dépasser ${c.n} parties.` : c.n < 3 || c.n > 20 ? "Regarde entre 3 et 20 parties." : c.idleDays < 1 ? "Au moins 1 jour pour l’inactivité." : "";
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (err) return;
    setBusy(true);
    try {
      await api("PUT", "/api/team/form", c);
      patchState((s) => ({ ...s, formCfg: c }));
      toast("Réglages enregistrés", "ok");
      onClose();
    } catch (x) { toast((x as Error).message, "err"); } finally { setBusy(false); }
  };
  const num = (k: keyof FormCfg, max: number, label: string) => <input type="number" inputMode="numeric" min={0} max={max} value={c[k]} onChange={set(k)} aria-label={label} />;
  return (
    <Modal label="Réglages de la forme" onClose={onClose}>
      <form className="co-fs" onSubmit={save}>
        <h2>Ce que tu considères comme…</h2>
        <p className="mut small">Calculé sur les parties classées (solo/duo et flex) des joueurs et leurs LP des 7 derniers jours. Mets 0 LP pour ne pas tenir compte des LP.</p>
        <div className="co-fs-r"><span>Parties regardées</span><span>les {num("n", 20, "Nombre de parties regardées")} dernières, à juger à partir de {num("minGames", 20, "Parties minimum pour juger")} parties</span></div>
        <fieldset className="co-fs-g f-ok">
          <legend><i className="co-mood m-ok">En forme</i></legend>
          <div className="co-fs-r"><span>Victoires</span><span>{num("goodW", 20, "Victoires pour être en forme")} ou plus sur {c.n}</span></div>
          <div className="co-fs-r"><span>ou LP sur 7 jours</span><span>+{num("goodLp", 500, "LP gagnés pour être en forme")} ou plus</span></div>
        </fieldset>
        <fieldset className="co-fs-g f-ko">
          <legend><i className="co-mood m-ko">En difficulté</i></legend>
          <div className="co-fs-r"><span>Victoires</span><span>{num("badW", 20, "Victoires maximum en difficulté")} ou moins sur {c.n}</span></div>
          <div className="co-fs-r"><span>ou LP sur 7 jours</span><span>−{num("badLp", 500, "LP perdus pour être en difficulté")} ou plus</span></div>
        </fieldset>
        <fieldset className="co-fs-g f-may">
          <legend><i className="co-mood m-may">Inactif</i></legend>
          <div className="co-fs-r"><span>Sans partie classée depuis</span><span>{num("idleDays", 60, "Jours sans partie avant inactif")} jours</span></div>
        </fieldset>
        {err && <p className="co-fs-err" role="alert">{err}</p>}
        <div className="co-fs-a">
          <button type="button" className="lnk" onClick={() => setC(FORM_DEFAULT)}>Valeurs par défaut</button>
          <span />
          <button type="button" onClick={onClose}>Annuler</button>
          <button type="submit" className="pri" disabled={!!err || busy}>Enregistrer</button>
        </div>
      </form>
    </Modal>
  );
}
