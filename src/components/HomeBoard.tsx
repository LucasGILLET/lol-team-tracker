/**
 * Aperçu › tableau de bord : la semaine des joueurs en partie classée (rang, LP gagnés ou perdus, games, winrate)
 * et les champions du moment en scrim. Lecture en base seulement (rien n'est demandé à Riot depuis l'Aperçu).
 */
import { useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/ctx";
import { loadProfiles, peekProfiles } from "../lib/soloq";
import { mergeProfiles, rankLabel, rankValue, type Profile, type Rank } from "../lib/prep";
import { byDate, plural } from "../lib/format";
import { RoleIcon } from "./icons";
import { Badge } from "./Champ";
import { Sk } from "./Skeleton";

const WEEK = 7 * 864e5;

/** Comptes Riot de chaque joueur (principal puis secondaires). */
function accountsOf(roster: { id: string; riotId?: string; alts?: string[] }[]) {
  return roster.map((p) => ({ id: p.id, ids: p.riotId ? [p.riotId, ...(p.alts || [])] : [] }));
}

export function SoloWeek() {
  const { S, roster, nav, can, openDr } = useApp();
  const accts = useMemo(() => accountsOf(roster), [roster]);
  const all = useMemo(() => [...new Set(accts.flatMap((a) => a.ids))], [accts]);
  // Affichage immédiat avec ce qui est gardé sur l'appareil, puis relu en base.
  const [got, setGot] = useState<Record<string, Profile> | null>(() => {
    return peekProfiles(all, S.region, "full");
  });
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!all.length) return;
    let live = true;
    (async () => {
      const out: Record<string, Profile> = {};
      // Le serveur lit au plus 10 comptes à la fois.
      for (let i = 0; i < all.length; i += 10) {
        const r = await loadProfiles(all.slice(i, i + 10), { depth: "full", region: S.region, once: true });
        Object.assign(out, r.profiles);
      }
      if (live) setGot(out);
    })().catch(() => { if (live) setOff(true); });
    return () => { live = false; };
  }, [all, S.region]);

  if (!all.length || (off && !got)) return null;

  const rows = roster.map((pl) => {
    const a = accts.find((x) => x.id === pl.id)!;
    const p = got ? mergeProfiles(a.ids.map((id) => got[id])) : undefined;
    // Rang et LP du compte principal (le rang d'il y a 7 jours n'est gardé que pour lui) ; games de tous les comptes.
    const main = got?.[a.ids[0]]?.found ? got[a.ids[0]] : p;
    const now: Rank | undefined = main?.ranks.find((r) => r.queue === "solo") || main?.ranks.find((r) => r.queue === "flex");
    const before = main?.rankBefore?.find((r) => r.queue === now?.queue);
    const lp = now && before ? rankValue(now) - rankValue(before) : null;
    const wk = (p?.week || []).filter((g) => g.at > Date.now() - WEEK);
    const w = wk.filter((g) => g.w).length;
    return { pl, p, now, lp, n: wk.length, w, has: a.ids.length > 0 };
  });
  const tot = rows.reduce((t, r) => t + r.n, 0);

  return (
    <section className="card hb-card">
      <div className="hb-h">
        <h2>SoloQ cette semaine</h2>
        <span className="mut small">{got ? `${tot} partie${tot > 1 ? "s" : ""} classée${tot > 1 ? "s" : ""}` : ""}</span>
      </div>
      <ul className="hb-solo">
        {rows.map(({ pl, p, now, lp, n, w, has }) => (
          <li key={pl.id}>
            <button type="button" onClick={() => { nav("stats", pl.id); window.scrollTo(0, 0); }} title={`Voir les stats de ${pl.name}`}>
              <span className="hb-who"><RoleIcon role={pl.role} /><b>{pl.name}</b></span>
              {!got ? <><Sk w={90} h={12} /><Sk w={50} h={12} /><Sk w={70} h={12} /></>
                : !has ? <span className="mut small hb-span">{can("coach") ? <>Pas de compte Riot · <span className="lnk-t" role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); openDr("equipe"); }}>l’ajouter</span></> : "Pas de compte Riot"}</span>
                : !p ? <span className="mut small hb-span">Pas encore lu</span>
                : <>
                    <span className={`hb-rank${now ? ` t-${now.tier.toLowerCase()}` : ""}`}>{now ? rankLabel(now) : "Non classé"}</span>
                    <span className={`hb-lp ${lp == null ? "" : lp > 0 ? "up" : lp < 0 ? "dn" : ""}`}>
                      {lp == null ? "—" : `${lp > 0 ? "+" : lp < 0 ? "−" : ""}${Math.abs(lp)} LP`}
                    </span>
                    <span className="hb-n">
                      {n ? <>{plural(n, "game")} · <b className={w / n >= 0.5 ? "g" : "r"}>{Math.round((100 * w) / n)} %</b></> : <span className="mut">aucune game</span>}
                    </span>
                  </>}
            </button>
          </li>
        ))}
      </ul>
      <p className="mut small hb-foot">Sur 7 jours, parties solo et flex. Les LP comparent le rang d’aujourd’hui à celui d’il y a 7 jours.</p>
    </section>
  );
}

/** Champions les plus joués sur les 20 dernières games de scrim, avec leur winrate. */
export function ChampsNow() {
  const { S } = useApp();
  const top = useMemo(() => {
    const G = [...S.scrims].sort(byDate).flatMap((s) => s.games).slice(-20);
    const agg: Record<string, { n: number; w: number }> = {};
    G.forEach((g) => g.picks.forEach((p) => {
      if (p.champ) { const c = (agg[p.champ] ||= { n: 0, w: 0 }); c.n++; if (g.win) c.w++; }
    }));
    return { n: G.length, list: Object.entries(agg).sort((a, b) => b[1].n - a[1].n || b[1].w - a[1].w).slice(0, 8) };
  }, [S.scrims]);
  if (!top.list.length) return null;
  return (
    <section className="card hb-card">
      <div className="hb-h">
        <h2>Champions du moment</h2>
        <span className="mut small">{top.n > 1 ? `${top.n} dernières games` : "Dernière game"} de scrim</span>
      </div>
      <ul className="hb-ch">
        {top.list.map(([c, v]) => (
          <li key={c}>
            <Badge c={c} />
            <span className="hb-chn"><b>{c}</b><small className="mut">{plural(v.n, "game")}</small></span>
            <span className={`hb-wr ${v.w / v.n >= 0.5 ? "g" : "r"}`}>{Math.round((100 * v.w) / v.n)} %</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
