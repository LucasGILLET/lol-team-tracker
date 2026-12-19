import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "./lib/api";
import { clearSnapshot, isNetworkError, loadSnapshot, saveSnapshot, type Snapshot } from "./lib/offline";
import { Ctx, roleAtLeast, type AppCtx, type DrTab } from "./lib/ctx";
import { CHAMPS, loadDD, loadItems, splash } from "./lib/dd";
import { byDate } from "./lib/format";
import { plBest, splashOf } from "./lib/stats";
import type { Me, MemberRole, Series, Tab, TeamState } from "./lib/types";
import { Drawer } from "./components/Drawer";
import { Loader } from "./components/Loader";
import { linkClick, NavIcon, pathOf, TabBar, UserMenu } from "./components/MobileNav";
import { logoUrl, TeamLogo } from "./components/TeamLogo";
import { AuthScreen, ResetScreen } from "./pages/Auth";
import { Home, PlanningPage } from "./pages/Home";
import { Scrims, Tournois } from "./pages/SeriesList";
import { SkPage } from "./components/Skeleton";
import { clearPad, NoteHost, NotesPage } from "./components/Notes";
import { openNote, resetNotes, type NoteDraft } from "./lib/notes";
// Pages chargées à la demande : l'ouverture de l'app ne télécharge que l'essentiel.
const Stats = lazy(() => import("./pages/Stats").then((m) => ({ default: m.Stats })));
const ImportPage = lazy(() => import("./pages/Import").then((m) => ({ default: m.ImportPage })));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const Coach = lazy(() => import("./pages/Coach").then((m) => ({ default: m.Coach })));


interface Session { me: Me | null; setupNeeded: boolean }

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [err, setErr] = useState("");
  const [offline, setOffline] = useState<Snapshot | null>(null);
  useEffect(() => {
    void loadDD().then(loadItems);
    api<Session>("GET", "/api/session").then(setSession).catch(async (e) => {
      // Pas de connexion : on ouvre la dernière version gardée sur l'appareil, en lecture seule.
      const snap = isNetworkError(e) ? await loadSnapshot() : null;
      if (snap) setOffline(snap); else setErr((e as Error).message);
    });
  }, []);
  useEffect(() => {
    if (!offline) return;
    const back = () => location.reload();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [offline]);
  if (offline) return <Shell me={{ ...offline.me, role: "player" }} offlineAt={offline.at} initial={offline.S} onLogout={() => location.reload()} />;
  if (err) return <div className="auth"><div className="auth-card"><h1>Serveur injoignable</h1><p className="err">{err}</p></div></div>;
  if (!session) return <Loader label="Connexion" />;
  const resetToken = new URLSearchParams(location.search).get("reset");
  if (resetToken) return <ResetScreen token={resetToken} onAuth={(me) => setSession({ me, setupNeeded: false })} />;
  if (!session.me) return <AuthScreen setupNeeded={session.setupNeeded} onAuth={(me) => setSession({ me, setupNeeded: false })} />;
  // Déconnexion : les notes gardées en mémoire et le brouillon de note sont oubliés (un autre compte ne doit pas les voir).
  return <Shell me={session.me} onLogout={() => { void clearSnapshot(); resetNotes(); clearPad(); setSession({ me: null, setupNeeded: false }); }} />;
}

/** Remplace (ou ajoute) une série dans l'état, à sa place dans l'ordre des dates. */
function withSeries(st: TeamState, s: Series): TeamState {
  const drop = (l: Series[]) => l.filter((x) => x.id !== s.id);
  const put = (l: Series[]) => [...drop(l), s].sort(byDate);
  return s.kind === "tournoi" ? { ...st, scrims: drop(st.scrims), tournois: put(st.tournois) } : { ...st, scrims: put(st.scrims), tournois: drop(st.tournois) };
}

/** Liens d'une nouvelle note d'après la page ouverte : une game (/scrims/<série>:<game>), un joueur (/stats/<joueur>), un scrim prévu (/coach/<id>). */
function noteInit(tab: Tab, sub: string | undefined, S: TeamState): Partial<NoteDraft> | undefined {
  if (!sub) return undefined;
  if (tab === "scrims" || tab === "tournois") {
    const k = sub.lastIndexOf(":");
    const id = k > 0 ? sub.slice(0, k) : sub;
    return [...S.scrims, ...S.tournois].some((s) => s.id === id) ? { links: { series: id, game: k > 0 ? Number(sub.slice(k + 1)) || 0 : 0 } } : undefined;
  }
  if (tab === "stats" && S.players.some((p) => p.id === sub)) return { links: { player: sub } };
  if (tab === "coach" && S.planned.some((p) => p.id === sub)) return { links: { planned: sub } };
  return undefined;
}

const TAB_LIST: Tab[] = ["home", "planning", "scrims", "tournois", "stats", "notes", "coach", "import", "admin"];

/** Page courante d'après l'adresse : /planning, /stats/<joueur>, /scrims/<série>:<game>… (l'Aperçu est à la racine /). */
const parsePath = (): { tab: Tab; sub?: string } => {
  const [, t0, sub0] = location.pathname.split("/");
  // Anciennes adresses de la Prépa (/prep, /prep/joueurs, /prep/<événement>) : devenue l'espace Coach.
  const t = t0 === "prep" ? "coach" : t0;
  const sub = t0 === "prep" && !sub0 ? "preparer" : sub0;
  const tab = (TAB_LIST.includes(t as Tab) ? t : "home") as Tab;
  if (t0 === "prep") history.replaceState(null, "", pathOf("coach", sub));
  return { tab, sub: sub ? decodeURIComponent(sub) : undefined };
};

function Shell({ me, onLogout, offlineAt, initial }: { me: Me; onLogout: () => void; offlineAt?: number; initial?: TeamState }) {
  const [S, setS] = useState<TeamState | null>(initial || null);
  const [loadErr, setLoadErr] = useState("");
  const [route, setRoute] = useState(parsePath);
  const [dr, setDr] = useState<{ open: boolean; tab: DrTab; editId: string | null }>({ open: false, tab: "scrim", editId: null });
  const [toastMsg, setToast] = useState<{ msg: string; kind: "ok" | "err"; id: number } | null>(null);

  const can = useCallback((r: MemberRole) => roleAtLeast(me.role, r), [me.role]);
  const toast = useCallback((msg: string, kind: "ok" | "err" = "ok") => setToast({ msg, kind, id: Date.now() }), []);
  const reload = useCallback(async () => {
    if (offlineAt) return;
    try {
      setS(await api<TeamState>("GET", "/api/state")); setLoadErr("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onLogout();
      else setLoadErr((e as Error).message);
    }
  }, [onLogout, offlineAt]);

  useEffect(() => { void reload(); }, [reload]);
  // Copie pour la lecture hors ligne, à jour après chaque changement (enregistrement, dispos…).
  useEffect(() => {
    if (!S || offlineAt) return;
    const t = window.setTimeout(() => void saveSnapshot(me, S), 1500);
    return () => window.clearTimeout(t);
  }, [S, me, offlineAt]);
  useEffect(() => {
    // Pages chargées à la demande : téléchargées en arrière-plan une fois l'app ouverte (navigation plus rapide, et dispo hors ligne).
    if (offlineAt) return;
    const t = window.setTimeout(() => { void import("./pages/Stats"); if (roleAtLeast(me.role, "coach")) void import("./pages/Import"); if (me.role === "admin") void import("./pages/Admin"); }, 4000);
    return () => window.clearTimeout(t);
  }, [offlineAt, me.role]);
  useEffect(() => {
    // Boutons Précédent / Suivant du navigateur
    const f = () => setRoute(parsePath());
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(null), toastMsg.kind === "err" ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const nav = useCallback((tab: Tab, sub?: string) => {
    const url = pathOf(tab, sub);
    if (url !== location.pathname) history.pushState(null, "", url);
    setRoute({ tab, sub });
  }, []);

  const ctx: AppCtx | null = useMemo(() => !S ? null : ({
    S, me, can, reload, toast, nav,
    roster: S.players.filter((p) => p.active),
    patchState: (f) => setS((s) => (s ? f(s) : s)),
    openDr: (t, editId) => setDr((d) => ({ open: true, tab: t || d.tab, editId: editId || null })),
    saveSeries: async (s: Series) => {
      try {
        const r = await api<{ id: string; series?: Series }>("PUT", "/api/series", { ...s, id: s.id || undefined });
        // La série enregistrée remplace l'ancienne dans la liste : pas besoin de tout recharger.
        if (r.series) setS((st) => (st ? withSeries(st, r.series!) : st));
        else await reload();
      } catch (e) { toast((e as Error).message, "err"); throw e; }
    },
    logout: async () => { try { await api("POST", "/api/logout"); } finally { onLogout(); } },
  }), [S, me, can, reload, toast, nav, onLogout]);

  // Fonds d'ambiance de la v60 sur toutes les pages : motif hextech + illustration d'un champion.
  const { tab, sub } = route;
  useEffect(() => {
    const b = document.body;
    const onPl = !!S && tab === "stats" && !!sub && S.players.some((p) => p.id === sub);
    b.classList.add("tb-scrim");
    b.classList.toggle("tb-pl", onPl);
    if (!S) return;
    // Champion le plus joué par l'équipe (scrims puis tournois)
    const count: Record<string, number> = {};
    [...S.scrims, ...S.tournois].forEach((s) => s.games.forEach((g) => g.picks.forEach((p) => { if (p.champ) count[p.champ] = (count[p.champ] || 0) + 1; })));
    const top = Object.entries(count).sort((x, y) => y[1] - x[1]).map(([c]) => c);
    // Sinon un champion au hasard, stable sur la journée (pas de changement à chaque clic)
    const day = Math.floor(Date.now() / 864e5);
    const pickOf = (list: string[], salt: number) => (list.length ? list[(day + salt) % list.length] : CHAMPS[(day + salt) % CHAMPS.length]);
    const latest = (list: typeof S.scrims) => [...list].sort((x, c) => byDate(c, x))[0];
    let c = "";
    let sp = "";
    // Page d'une série : son illustration ; liste : celle de la dernière série.
    const sid = sub && sub.lastIndexOf(":") > 0 ? sub.slice(0, sub.lastIndexOf(":")) : sub;
    const one = (tab === "scrims" || tab === "tournois") && sid ? [...S.scrims, ...S.tournois].find((x) => x.id === sid) : undefined;
    if (one) sp = splashOf(S, one);
    else if (tab === "scrims") { const L = latest(S.scrims); sp = L ? splashOf(S, L) : ""; }
    else if (tab === "tournois") { const L = latest(S.tournois); sp = L ? splashOf(S, L) : ""; }
    else if (onPl) c = plBest(S, sub!);
    else if (tab === "home") c = top[0] || "";
    else if (tab === "stats") c = top[1] || top[0] || "";
    else if (tab === "planning") c = top[2] || pickOf(CHAMPS, 41);
    else if (tab === "coach") c = pickOf(CHAMPS, 13);
    else if (tab === "import") c = pickOf(CHAMPS, 7);
    else if (tab === "admin") c = pickOf(CHAMPS, 23);
    if (!sp) sp = splash(c || pickOf(top.slice(0, 8), tab.length));
    b.style.setProperty("--pgsp", `url('${sp}')`);
  }, [S, tab, sub]);
  // Icône de l'onglet : le logo de l'équipe s'il y en a un, sinon l'icône de l'app.
  const logoV = S?.logo;
  useEffect(() => {
    const el = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!el) return;
    const base = el.dataset.base || el.getAttribute("href") || "/favicon.svg";
    el.dataset.base = base;
    el.href = logoV ? logoUrl(logoV) : base;
    el.type = logoV ? "" : "image/svg+xml";
  }, [logoV]);
  // Écrans de connexion : pas d'illustration de fond (la classe est retirée quand on quitte l'app).
  useEffect(() => () => { document.body.classList.remove("tb-scrim", "tb-pl"); }, []);
  // Les notes ont leur propre page pour tout le monde ; les anciens liens « coach/notes… » y mènent.
  useEffect(() => { if (tab === "coach" && sub && (sub === "notes" || sub.startsWith("notes:"))) nav("notes", sub.split(":")[1]); }, [tab, sub, nav]);
  useEffect(() => {
    document.body.classList.toggle("dro", dr.open);
    if (!dr.open) return;
    // Échap ferme le panneau de saisie (sauf si une suggestion de champion est ouverte).
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ddl")) setDr((d) => ({ ...d, open: false, editId: null })); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [dr.open]);

  if (loadErr) return <div className="auth"><div className="auth-card"><h1>Erreur</h1><p className="err">{loadErr}</p><button onClick={() => void reload()}>Réessayer</button></div></div>;
  if (!S || !ctx) return <Loader label="Chargement des données" />;

  const TABS: [Tab, string][] = [["home", "Aperçu"], ["planning", "Planning"], ["scrims", "Scrims"], ["tournois", "Tournois"], ["stats", "Stats"]];
  TABS.push(["notes", "Notes"]);
  if (can("coach")) TABS.push(["coach", "Coach"], ["import", "Importer"]);
  if (can("admin")) TABS.push(["admin", "Admin"]);
  const cur: Tab = TABS.some(([k]) => k === tab) ? tab : "home";

  return (
    <Ctx.Provider value={ctx}>
      <header className="top">
        <div className="brand"><TeamLogo className="" team={S.team} v={S.logo} /><span>{S.team}</span></div>
        <nav id="nav">
          {TABS.filter(([k]) => k !== "import" && k !== "admin").map(([k, v]) => <a key={k} href={pathOf(k)} className={"nl" + (k === cur ? " on" : "")} aria-current={k === cur ? "page" : undefined} onClick={linkClick(() => { nav(k); window.scrollTo(0, 0); })}><NavIcon tab={k} />{v}</a>)}
        </nav>
        {can("coach")
          ? <button className="pri" onClick={() => ctx.openDr()}>+ Saisir</button>
          : <button className="pri" onClick={() => ctx.openDr("dispos")}>Mes dispos</button>}
        {!offlineAt && <button type="button" className="nt-quick" onClick={() => openNote({ ...noteInit(cur, sub, S), reuse: true })} title="Nouvelle note (liée à la page ouverte)" aria-label="Nouvelle note"><NavIcon tab="notes" /><span>Note</span></button>}
        <UserMenu extra={TABS.slice(5)} cur={cur} mobileOnly={["coach", "notes"]} />
      </header>
      {offlineAt && (
        <div className="offl" role="status">
          Hors ligne : données du {new Date(offlineAt).toLocaleDateString("fr-FR")} à {new Date(offlineAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}, en lecture seule.
          <button type="button" className="lnk" onClick={() => location.reload()}>Réessayer</button>
        </div>
      )}
      <main id="app">
        <Suspense fallback={<SkPage />}>
        <div className="page" key={cur + (sub || "")}>
          {cur === "home" && <Home />}
          {cur === "planning" && <PlanningPage />}
          {cur === "scrims" && <Scrims focus={sub} />}
          {cur === "tournois" && <Tournois focus={sub} />}
          {cur === "stats" && <Stats sub={sub} />}
          {cur === "coach" && <Coach sub={sub} />}
          {cur === "notes" && <NotesPage initial={sub} />}
          {cur === "import" && <ImportPage />}
          {cur === "admin" && <Admin />}
        </div>
        </Suspense>
      </main>
      <TabBar tabs={TABS.slice(0, 5)} cur={cur} />
      <NoteHost />
      <Drawer open={dr.open} tab={dr.tab} editId={dr.editId} onTab={(t) => setDr({ ...dr, tab: t, editId: null })}
        onClose={() => setDr({ ...dr, open: false, editId: null })} />
      {toastMsg && <div key={toastMsg.id} className={`toast ${toastMsg.kind}`} role="status">{toastMsg.msg}</div>}
    </Ctx.Provider>
  );
}
