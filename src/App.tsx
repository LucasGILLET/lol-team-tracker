import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "./lib/api";
import { Ctx, roleAtLeast, ROLE_LABEL, type AppCtx, type DrTab } from "./lib/ctx";
import { loadDD, loadItems, splash } from "./lib/dd";
import { byDate } from "./lib/format";
import { plBest, splashOf } from "./lib/stats";
import type { Me, MemberRole, Series, Tab, TeamState } from "./lib/types";
import { Drawer } from "./components/Drawer";
import { AuthScreen, ResetScreen } from "./pages/Auth";
import { Home } from "./pages/Home";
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
  if (!session) return <div className="auth"><p className="mut">Chargement…</p></div>;
  const resetToken = new URLSearchParams(location.search).get("reset");
  if (resetToken) return <ResetScreen token={resetToken} onAuth={(me) => setSession({ me, setupNeeded: false })} />;
  if (!session.me) return <AuthScreen setupNeeded={session.setupNeeded} onAuth={(me) => setSession({ me, setupNeeded: false })} />;
  return <Shell me={session.me} onLogout={() => setSession({ me: null, setupNeeded: false })} />;
}

const parseHash = (): { tab: Tab; sub?: string } => {
  const [, t, sub] = location.hash.split("/");
  const tab = (["home", "scrims", "tournois", "stats", "import", "admin"].includes(t) ? t : "home") as Tab;
  return { tab, sub: sub ? decodeURIComponent(sub) : undefined };
};

function Shell({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [S, setS] = useState<TeamState | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [route, setRoute] = useState(parseHash);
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
    const f = () => setRoute(parseHash());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(null), toastMsg.kind === "err" ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const nav = useCallback((tab: Tab, sub?: string) => {
    location.hash = "#/" + tab + (sub ? "/" + encodeURIComponent(sub) : "");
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

  // Fonds d'ambiance de la v60 (onglet Scrims et pages joueur).
  const { tab, sub } = route;
  useEffect(() => {
    const b = document.body;
    const onPl = !!S && tab === "stats" && !!sub && S.players.some((p) => p.id === sub);
    b.classList.toggle("tb-scrim", tab === "scrims");
    b.classList.toggle("tb-pl", onPl);
    let u = "none";
    if (S && tab === "scrims") { const L = [...S.scrims].sort((a, c) => byDate(c, a))[0]; const sp = L ? splashOf(S, L) : ""; if (sp) u = `url('${sp}')`; }
    if (S && onPl) { const c = plBest(S, sub!); if (c) u = `url('${splash(c)}')`; }
    b.style.setProperty("--pgsp", u);
  }, [S, tab, sub]);
  useEffect(() => {
    document.body.classList.toggle("dro", dr.open);
    if (!dr.open) return;
    // Échap ferme le panneau de saisie (sauf si une suggestion de champion est ouverte).
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ddl")) setDr((d) => ({ ...d, open: false, editId: null })); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [dr.open]);

  if (loadErr) return <div className="auth"><div className="auth-card"><h1>Erreur</h1><p className="err">{loadErr}</p><button onClick={() => void reload()}>Réessayer</button></div></div>;
  if (!S || !ctx) return <div className="auth"><p className="mut">Chargement des données…</p></div>;

  const TABS: [Tab, string][] = [["home", "Aperçu"], ["scrims", "Scrims"], ["tournois", "Tournois"], ["stats", "Stats"]];
  if (can("coach")) TABS.push(["import", "Importer"]);
  if (can("admin")) TABS.push(["admin", "Admin"]);
  const cur: Tab = TABS.some(([k]) => k === tab) ? tab : "home";

  return (
    <Ctx.Provider value={ctx}>
      <header className="top">
        <div className="brand"><i aria-hidden="true">{(S.team.match(/[A-Za-zÀ-ÿ0-9]+/g) || ["?"]).slice(0, 2).map((x) => x[0]).join("").toUpperCase()}</i><span>{S.team}</span></div>
        <nav id="nav">
          {TABS.map(([k, v]) => <button key={k} className={k === cur ? "on" : ""} onClick={() => { nav(k); window.scrollTo(0, 0); }}>{v}</button>)}
        </nav>
        {can("coach")
          ? <button className="pri" onClick={() => ctx.openDr()}>+ Saisir</button>
          : <button className="pri" onClick={() => ctx.openDr("dispos")}>Mes dispos</button>}
        <button className="who" title="Mon compte" onClick={() => ctx.openDr("compte")}>{me.name}<small>{ROLE_LABEL[me.role]}</small></button>
      </header>
      <main id="app">
        <div className="page" key={cur + (sub || "")}>
          {cur === "home" && <Home />}
          {cur === "scrims" && <Scrims focus={sub} />}
          {cur === "tournois" && <Tournois focus={sub} />}
          {cur === "stats" && <Stats sub={sub} />}
          {cur === "import" && <ImportPage />}
          {cur === "admin" && <Admin />}
        </div>
      </main>
      <Drawer open={dr.open} tab={dr.tab} editId={dr.editId} onTab={(t) => setDr({ ...dr, tab: t, editId: null })}
        onClose={() => setDr({ ...dr, open: false, editId: null })} />
      {toastMsg && <div key={toastMsg.id} className={`toast ${toastMsg.kind}`} role="status">{toastMsg.msg}</div>}
    </Ctx.Provider>
  );
}
