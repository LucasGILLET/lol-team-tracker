/** Stats : équipe (KPI, joueurs, adversaires, champions par rôle, bans) et profil détaillé de chaque joueur. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSwipe } from "../lib/swipe";
import { tabKeys } from "../lib/tabkeys";
import { Ctx, useApp } from "../lib/ctx";
import { applyFilter, isFiltered, kindWord, NO_FILTER, ofKind, PERIODS, type Kind, type StatsFilter } from "../lib/filters";
import { spch, plural } from "../lib/format";
import { RoleIcon } from "../components/icons";
import { TeamStats } from "./stats/Team";
import { Empty } from "../components/Empty";
import { PlayerStats } from "./stats/Player";

const FILTER_KEY = "stats-filter";
const loadFilter = (): StatsFilter => {
  try { return { ...NO_FILTER, ...JSON.parse(localStorage.getItem(FILTER_KEY) || "{}") }; } catch { return NO_FILTER; }
};

export function Stats({ sub }: { sub?: string }) {
  const app = useApp();
  const { S, roster, nav } = app;
  const [f, setF] = useState<StatsFilter>(loadFilter);
  const set = (o: Partial<StatsFilter>) => {
    const n = { ...f, ...o };
    setF(n);
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(n)); } catch { /* stockage indisponible */ }
  };
  const F = useMemo(() => applyFilter(S, f), [S, f]);
  const statTab = sub && roster.some((p) => p.id === sub) ? sub : "team";
  // Au téléphone : glisser sur le côté passe à l'onglet voisin (Équipe, puis chaque joueur).
  const tabs = ["team", ...roster.map((p) => p.id)];
  const [dir, setDir] = useState(0);
  const swipe = useSwipe((d) => {
    const i = tabs.indexOf(statTab) + d;
    if (i < 0 || i >= tabs.length) return;
    setDir(d);
    nav("stats", tabs[i] === "team" ? undefined : tabs[i]);
  });
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [statTab]);
  if (!S.scrims.length && !S.tournois.length) return <Empty icon="stats" title="Pas encore de stats">Enregistre ton premier scrim pour voir les stats de l’équipe et de chaque joueur.</Empty>;
  const base = ofKind(S, f.kind);
  const patches = [...new Set(base.flatMap(spch))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const opps = [...new Set(base.map((x) => x.opp).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const nG = F.scrims.reduce((t, x) => t + x.games.length, 0);
  return (
    <div className="stats-sw" {...swipe}>
      <div className="stabs" ref={bar} role="tablist" aria-label="Stats" onKeyDown={tabKeys}>
        <button role="tab" aria-selected={statTab === "team"} tabIndex={statTab === "team" ? 0 : -1} className={statTab === "team" ? "on" : ""} onClick={() => nav("stats")}>Équipe</button>
        {roster.map((p) => (
          <button key={p.id} role="tab" aria-selected={statTab === p.id} tabIndex={statTab === p.id ? 0 : -1} className={statTab === p.id ? "on" : ""} onClick={() => nav("stats", p.id)}><RoleIcon role={p.role} />{p.name}</button>
        ))}
      </div>
      <div className="sf" role="group" aria-label="Filtrer les stats">
        <div className="seg" role="radiogroup" aria-label="Type de séries">
          {([["scrim", "Scrims"], ["tournoi", "Tournois"], ["all", "Tout"]] as [Kind, string][]).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={f.kind === k} className={f.kind === k ? "on" : ""}
              onClick={() => set({ kind: k, patch: "", opp: "" })}>{l}</button>
          ))}
        </div>
        <select aria-label="Période" value={f.days} onChange={(e) => set({ days: Number(e.target.value) })}>
          {PERIODS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
        </select>
        <select aria-label="Patch" value={f.patch} onChange={(e) => set({ patch: e.target.value })}>
          <option value="">Tous les patchs</option>
          {patches.map((p) => <option key={p} value={p}>Patch {p}</option>)}
        </select>
        <select aria-label="Adversaire" value={f.opp} onChange={(e) => set({ opp: e.target.value })}>
          <option value="">Tous les adversaires</option>
          {opps.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <span className="sf-n mut" aria-live="polite">{plural(F.scrims.length, kindWord(f.kind).toLowerCase().replace(/s$/, ""))} · {plural(nG, "game")}</span>
        {isFiltered(f) && <button type="button" className="lnk" onClick={() => set({ days: 0, patch: "", opp: "" })}>Retirer les filtres</button>}
      </div>
      {!F.scrims.length ? (
        <Empty small icon="stats" title="Rien sur cette période" action={<button type="button" className="pri" onClick={() => set({ days: 0, patch: "", opp: "" })}>Retirer les filtres</button>}>
          Aucune série ne correspond à ces filtres. Élargis la période, le patch ou l’adversaire.
        </Empty>
      ) : (
        <Ctx.Provider value={{ ...app, S: F }}>
          <div key={statTab} className={dir ? `sw-in sw-${dir > 0 ? "r" : "l"}` : undefined}>
            {statTab === "team" ? <TeamStats kind={f.kind} /> : <PlayerStats pid={statTab} />}
          </div>
        </Ctx.Provider>
      )}
    </div>
  );
}
