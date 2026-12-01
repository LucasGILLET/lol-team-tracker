import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "./lib/api";
import { Ctx, roleAtLeast, ROLE_LABEL, type AppCtx, type DrTab } from "./lib/ctx";
import { CHAMPS, loadDD, loadItems, splash } from "./lib/dd";
import { byDate } from "./lib/format";
import { plBest, splashOf } from "./lib/stats";
import type { Me, MemberRole, Series, Tab, TeamState } from "./lib/types";
import { Drawer } from "./components/Drawer";
import { Loader } from "./components/Loader";
import { TabBar, UserMenu } from "./components/MobileNav";
import { logoUrl, TeamLogo } from "./components/TeamLogo";
import { AuthScreen, ResetScreen } from "./pages/Auth";
import { Home, PlanningPage } from "./pages/Home";
import { Scrims, Tournois } from "./pages/SeriesList";
import { Stats } from "./pages/Stats";
import { ImportPage } from "./pages/Import";
import { Admin } from "./pages/Admin";

interface Session { me: Me | null; setupNeeded: boolean }

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    void loadDD().then(loadItems);
    api<Session>("GET", "/api/session").then(setSession).catch((e) => setErr((e as Error).message));
  }, []);
  if (err) return <div className="auth"><div className="auth-card"><h1>Serveur injoignable</h1><p className="err">{err}</p></div></div>;
  if (!session) return <Loader label="Connexion" />;
  const resetToken = new URLSearchParams(location.search).get("reset");
  if (resetToken) return <ResetScreen token={resetToken} onAuth={(me) => setSession({ me, setupNeeded: false })} />;
  if (!session.me) return <AuthScreen setupNeeded={session.setupNeeded} onAuth={(me) => setSession({ me, setupNeeded: false })} />;
  return <Shell me={session.me} onLogout={() => setSession({ me: null, setupNeeded: false })} />;
}

const TAB_LIST: Tab[] = ["home", "planning", "scrims", "tournois", "stats", "import", "admin"];

/** Page courante d'après l'adresse : /planning, /stats/<joueur>, /scrims/<série>:<game>… (l'Aperçu est à la racine /). */
const parsePath = (): { tab: Tab; sub?: string } => {
  const [, t, sub] = location.pathname.split("/");
  const tab = (TAB_LIST.includes(t as Tab) ? t : "home") as Tab;
  return { tab, sub: sub ? decodeURIComponent(sub) : undefined };
};
const pathOf = (tab: Tab, sub?: string) => (tab === "home" ? "/" : "/" + tab + (sub ? "/" + encodeURIComponent(sub) : ""));

function Shell({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [S, setS] = useState<TeamState | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [route, setRoute] = useState(parsePath);
  const [dr, setDr] = useState<{ open: boolean; tab: DrTab; editId: string | null }>({ open: false, tab: "scrim", editId: null });
  const [toastMsg, setToast] = useState<{ msg: string; kind: "ok" | "err"; id: number } | null>(null);

  const can = useCallback((r: MemberRole) => roleAtLeast(me.role, r), [me.role]);
  const toast = useCallback((msg: string, kind: "ok" | "err" = "ok") => setToast({ msg, kind, id: Date.now() }), []);
  const reload = useCallback(async () => {
    try { setS(await api<TeamState>("GET", "/api/state")); setLoadErr(""); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) onLogout();
      else setLoadErr((e as Error).message);
    }
  }, [onLogout]);

  useEffect(() => { void reload(); }, [reload]);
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
        await api("PUT", "/api/series", { ...s, id: s.id || undefined });
        await reload();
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
    if (tab === "scrims") { const L = latest(S.scrims); sp = L ? splashOf(S, L) : ""; }
    else if (tab === "tournois") { const L = latest(S.tournois); sp = L ? splashOf(S, L) : ""; }
    else if (onPl) c = plBest(S, sub!);
    else if (tab === "home") c = top[0] || "";
    else if (tab === "stats") c = top[1] || top[0] || "";
    else if (tab === "planning") c = top[2] || pickOf(CHAMPS, 41);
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
  if (can("coach")) TABS.push(["import", "Importer"]);
  if (can("admin")) TABS.push(["admin", "Admin"]);
  const cur: Tab = TABS.some(([k]) => k === tab) ? tab : "home";

  return (
    <Ctx.Provider value={ctx}>
      <header className="top">
        <div className="brand"><TeamLogo className="" team={S.team} v={S.logo} /><span>{S.team}</span></div>
        <nav id="nav">
          {TABS.map(([k, v]) => <button key={k} className={k === cur ? "on" : ""} onClick={() => { nav(k); window.scrollTo(0, 0); }}>{v}</button>)}
        </nav>
        {can("coach")
          ? <button className="pri" onClick={() => ctx.openDr()}>+ Saisir</button>
          : <button className="pri" onClick={() => ctx.openDr("dispos")}>Mes dispos</button>}
        <button className="who" title="Mon compte" onClick={() => ctx.openDr("compte")}>{me.name}<small>{ROLE_LABEL[me.role]}</small></button>
        <UserMenu extra={TABS.slice(5)} cur={cur} />
      </header>
      <main id="app">
        <div className="page" key={cur + (sub || "")}>
          {cur === "home" && <Home />}
          {cur === "planning" && <PlanningPage />}
          {cur === "scrims" && <Scrims focus={sub} />}
          {cur === "tournois" && <Tournois focus={sub} />}
          {cur === "stats" && <Stats sub={sub} />}
          {cur === "import" && <ImportPage />}
          {cur === "admin" && <Admin />}
        </div>
      </main>
      <TabBar tabs={TABS.slice(0, 5)} cur={cur} />
      <Drawer open={dr.open} tab={dr.tab} editId={dr.editId} onTab={(t) => setDr({ ...dr, tab: t, editId: null })}
        onClose={() => setDr({ ...dr, open: false, editId: null })} />
      {toastMsg && <div key={toastMsg.id} className={`toast ${toastMsg.kind}`} role="status">{toastMsg.msg}</div>}
    </Ctx.Provider>
  );
}
