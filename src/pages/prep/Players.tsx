/**
 * Prépa › Nos joueurs (coach et admin) : pour chaque joueur, sa semaine en partie classée (games, winrate, LP,
 * champions, postes), sa tier list (et celle voulue par le coach), l'évolution de ses stats en scrim et son placement sur la carte.
 */
import { useEffect, useMemo, useState } from "react";
import { useApp } from "../../lib/ctx";
import { champById } from "../../lib/dd";
import { plRows } from "../../lib/stats";
import { plural } from "../../lib/format";
import { loadProfiles, progText, type Progress } from "../../lib/soloq";
import { SkLines } from "../../components/Skeleton";
import { Empty } from "../../components/Empty";
import { mergeProfiles, rankLabel, rankValue, ROLE_OF, type Profile, type Rank } from "../../lib/prep";
import { RoleIcon } from "../../components/icons";
import { Badge } from "../../components/Champ";
import { TrendCard } from "../../components/Trend";
import { PlacementCard } from "../../components/Placement";
import { ChampWeekBoard } from "../../components/ChampGoals";
import { PoolTabs } from "../../components/Pool";

const Q_NAME: Record<number, string> = { 420: "Solo/Duo", 440: "Flex" };

export function PrepPlayers({ initial }: { initial?: string }) {
  const { roster } = useApp();
  const [pid, setPid] = useState(initial && roster.some((p) => p.id === initial) ? initial : roster[0]?.id || "");
  const pl = roster.find((p) => p.id === pid) || roster[0];
  if (!pl) return <section className="card mut">Aucun joueur actif dans l'effectif.</section>;
  return (
    <>
      <ChampWeekBoard />
      <div className="stabs" role="tablist" aria-label="Joueur">
        {roster.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === pl.id} className={p.id === pl.id ? "on" : ""} onClick={() => setPid(p.id)}><RoleIcon role={p.role} />{p.name}</button>
        ))}
      </div>
      <div key={pl.id}>
        <WeekCard ids={pl.riotId ? [pl.riotId, ...(pl.alts || [])] : []} name={pl.name} />
        <PoolTabs pid={pl.id} />
        <PlayerScrims pid={pl.id} />
      </div>
    </>
  );
}

function PlayerScrims({ pid }: { pid: string }) {
  const { S, openDr } = useApp();
  const rows = useMemo(() => plRows(S, pid), [S, pid]);
  return (
    <>
      {rows.length ? <TrendCard rows={rows} /> : <Empty small icon="scrims" title="Pas encore de game en scrim" action={<button type="button" className="pri" onClick={() => openDr("scrim")}>Saisir un scrim</button>}>L’évolution de ses stats et sa carte de placement apparaissent dès sa première game.</Empty>}
      <PlacementCard pid={pid} />
    </>
  );
}

/** Écart de LP entre le rang d'il y a 7 jours (historique gardé par le serveur) et le rang actuel. */
function lpDelta(now?: Rank, before?: Rank): number | null {
  if (!now || !before) return null;
  return rankValue(now) - rankValue(before);
}

function WeekCard({ ids, name }: { ids: string[]; name: string }) {
  const { S, toast } = useApp();
  const [p, setP] = useState<Profile | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<Progress | null>(null);
  const key = ids.join("|");
  const load = async (update: boolean) => {
    if (update) setBusy(true);
    try {
      const r = await loadProfiles(ids, { depth: "full", region: S.region, onProgress: setProg, ...(update ? { since: Date.now() } : { once: true }) });
      setP(mergeProfiles(ids.map((id) => r.profiles[id])) || null);
      if (r.errors?.length) toast(r.errors[0], "err");
    } catch (e) {
      setP((o) => o ?? null);
      if (update) toast((e as Error).message, "err");
    } finally { setBusy(false); setProg(null); }
  };
  useEffect(() => { if (ids.length) void load(false); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ids.length) return <section className="card mut">{name} n'a pas de Riot ID : ajoute-le dans l'effectif pour suivre ses parties classées.</section>;
  const week = [...(p?.week || [])].sort((a, b) => b.at - a.at);
  const w = week.filter((g) => g.w).length;
  const champs = Object.values(week.reduce<Record<string, { c: string; n: number; w: number }>>((m, g) => {
    const o = (m[g.c] ||= { c: g.c, n: 0, w: 0 }); o.n++; if (g.w) o.w++; return m;
  }, {})).sort((a, b) => b.n - a.n);
  const roles = Object.entries(week.reduce<Record<string, number>>((m, g) => { const r = ROLE_OF[g.r] || "?"; m[r] = (m[r] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const queues = (["solo", "flex"] as const).map((q) => {
    const now = p?.ranks.find((r) => r.queue === q), before = p?.rankBefore?.find((r) => r.queue === q);
    return { q, now, d: lpDelta(now, before), n: week.filter((g) => g.q === (q === "solo" ? 420 : 440)).length };
  }).filter((x) => x.now || x.n);

  return (
    <section className="card pw">
      <div className="pw-h">
        <h2>Cette semaine en classée</h2>
        <button type="button" className="upb" disabled={busy} onClick={() => void load(true)}>{busy ? "Lecture chez Riot…" : "Mettre à jour"}</button>
      </div>
      {busy && prog && <p className="mut small" role="status">{progText(prog)} · continue même si tu fermes l’appli</p>}
      {p === undefined ? <SkLines n={4} />
        : !p ? <p className="mut">Parties pas encore lues chez Riot : clique sur « Mettre à jour » (ça continue même si tu fermes l’appli).</p>
        : (
          <>
            <div className="pw-k">
              <div><b>{week.length}</b><small>{week.length > 1 ? "games" : "game"}</small></div>
              <div><b className={week.length ? (w / week.length >= 0.5 ? "g" : "r") : ""}>{week.length ? `${Math.round((100 * w) / week.length)} %` : "–"}</b><small>{w}V {week.length - w}D</small></div>
              {queues.map((x) => (
                <div key={x.q}>
                  <b className={x.d == null ? "" : x.d >= 0 ? "g" : "r"}>{x.d == null ? "–" : `${x.d > 0 ? "+" : ""}${x.d} LP`}</b>
                  <small>{x.q === "solo" ? "Solo/Duo" : "Flex"} · {x.now ? rankLabel(x.now) : "Non classé"}{x.n ? ` · ${plural(x.n, "game")}` : ""}</small>
                </div>
              ))}
            </div>
            {!week.length ? <p className="mut">Aucune partie classée ces 7 derniers jours.</p> : (
              <>
                <div className="pw-row">
                  <h3 className="prep-h3">Champions</h3>
                  <ul className="pw-ch">
                    {champs.map((c) => <li key={c.c} title={`${champById(c.c)} : ${c.w}V ${c.n - c.w}D`}><Badge c={champById(c.c)} /><span>{c.n}</span><small className={c.w / c.n >= 0.5 ? "g" : "r"}>{c.w}V {c.n - c.w}D</small></li>)}
                  </ul>
                </div>
                <div className="pw-row">
                  <h3 className="prep-h3">Postes</h3>
                  <ul className="pw-ro">
                    {roles.map(([r, n]) => <li key={r}><RoleIcon role={r} /><span>{n}</span></li>)}
                  </ul>
                </div>
                <details className="pw-g">
                  <summary>Voir les {plural(week.length, "game")}</summary>
                  <ul>
                    {week.map((g) => (
                      <li key={g.at + g.c} className={g.w ? "w" : "l"}>
                        <Badge c={champById(g.c)} />
                        <span>{g.w ? "V" : "D"}</span>
                        <span>{g.k}/{g.d}/{g.a}</span>
                        <small className="mut">{Q_NAME[g.q] || "Classée"}{g.acc && ids.length > 1 ? ` · ${g.acc.split("#")[0]}` : ""}</small>
                        <small className="mut">{new Date(g.at).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</small>
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </>
        )}
    </section>
  );
}
