/**
 * Préparation d'un scrim ou d'un match : nos joueurs face aux leurs (rang, forme, champions sur 3 mois),
 * méta du moment (games pro + nos scrims), picks prioritaires, bans conseillés et champions disputés.
 * Les données soloQ viennent de l'API Riot, chargées par étapes (le serveur dit quand rappeler) et gardées sur l'appareil.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { api } from "../lib/api";
import { loadProfiles, type Progress } from "../lib/soloq";
import { SkLines } from "../components/Skeleton";
import { champById, champByKey, useDD } from "../lib/dd";
import { fd, plural, res } from "../lib/format";
import {
  assignRoles, atRole, mergeProfiles, buildMeta, contested, metaOf, oneTrick, parsePlayers, priorities, rankLabel, rankValue, ROLE_LIST, ROLE_OF, solo, suggestBans,
  type MetaIndex, type Priority, type Profile, type ProMeta,
} from "../lib/prep";
import { Badge } from "../components/Champ";
import { PrepPlayers } from "./prep/Players";
import { RoleIcon } from "../components/icons";
import type { Player } from "../lib/types";

const LAST_KEY = "prep-last";
const DEPTH_KEY = "prep-depth";
const PENDING_KEY = "prep-pending";
interface Saved {
  at: number; opp: string; ours: string[]; theirs: string[]; region?: string; profiles: Record<string, Profile>;
  /** Postes choisis à la main (Riot ID → poste), prioritaires sur l'effectif et sur le poste deviné. */
  roles?: Record<string, string>;
}
const loadLast = (): Saved | null => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || "null"); } catch { return null; } };

export function Prep({ sub }: { sub?: string }) {
  useDD();
  const { S, roster, toast, can, nav } = useApp();
  const plan = S.planned.find((p) => p.id === sub);
  const last = useMemo(loadLast, []);
  const fromLast = !plan && last;
  const [opp, setOpp] = useState(plan?.opp || (fromLast ? last.opp : ""));
  const [ours, setOurs] = useState(fromLast ? last.ours.join("\n") : roster.filter((p) => p.riotId).map((p) => p.riotId).join("\n"));
  const [theirs, setTheirs] = useState(plan?.opgg || (fromLast ? last.theirs.join("\n") : ""));
  const [data, setData] = useState<Saved | null>(fromLast ? last : null);
  const [busy, setBusy] = useState<Progress | null>(null);
  // Analyse rapide (80 parties par joueur) ou complète (toutes les parties des 3 mois), gardée sur l'appareil.
  const [depth, setDepthS] = useState<"fast" | "full">(() => (localStorage.getItem(DEPTH_KEY) === "fast" ? "fast" : "full"));
  const setDepth = (d: "fast" | "full") => { setDepthS(d); try { localStorage.setItem(DEPTH_KEY, d); } catch { /* stockage indisponible */ } };
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  // Méta pro (gardée 12 h par le serveur) : si elle ne répond pas, la page marche avec nos scrims seuls.
  const [pro, setPro] = useState<ProMeta | null | "err">(null);
  const loadPro = (fresh = false) => { setPro(null); api<ProMeta>("GET", `/api/prep/meta${fresh ? "?fresh=1" : ""}`).then(setPro, () => setPro("err")); };
  useEffect(() => { loadPro(); }, []);
  const meta = useMemo(() => buildMeta(pro === "err" ? null : pro, S), [pro, S]);

  // Une préparation lancée avant de fermer la page : on reprend le suivi (le serveur a continué à lire).
  useEffect(() => {
    let p: Saved | null = null;
    try { p = JSON.parse(localStorage.getItem(PENDING_KEY) || "null"); } catch { /* illisible */ }
    if (p && Date.now() - p.at < 86400e3) void run(p, false);
    else try { localStorage.removeItem(PENDING_KEY); } catch { /* stockage indisponible */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Préparation gardée sur l'appareil : ses profils sont relus en base (sans appel à Riot) pour afficher
  // le même rang et les mêmes parties que la page Stats, même si la préparation date de plusieurs jours.
  useEffect(() => {
    if (!data || localStorage.getItem(PENDING_KEY)) return;
    const d0 = data;
    const altsOf = (id: string) => roster.find((p) => p.riotId && p.riotId.toLowerCase() === id.toLowerCase())?.alts || [];
    const all = [...new Set([...d0.ours, ...d0.ours.flatMap(altsOf), ...d0.theirs])];
    loadProfiles(all, { depth, region: d0.region, once: true }).then((r) => {
      if (!Object.keys(r.profiles).length) return;
      setData((cur) => (cur && cur.at === d0.at ? { ...cur, profiles: { ...cur.profiles, ...r.profiles } } : cur));
    }).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upcoming = S.planned.filter((p) => p.date >= new Date().toISOString().slice(0, 10)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const pickPlan = (id: string) => {
    const p = S.planned.find((x) => x.id === id);
    if (!p) return;
    setOpp(p.opp);
    if (p.opgg) setTheirs(p.opgg);
  };

  /** `again` : « Mettre à jour » une préparation déjà faite (mêmes joueurs, relus chez Riot). */
  const run = async (again?: Saved, update = true) => {
    const a = again ? { ids: again.ours, region: again.region } : parsePlayers(ours);
    const b = again ? { ids: again.theirs, region: again.region } : parsePlayers(theirs);
    const since = again && update ? Date.now() : undefined;
    if (!a.ids.length || !b.ids.length) { toast("Il faut au moins un joueur de chaque côté.", "err"); return; }
    const bad = [...a.ids, ...b.ids].filter((x) => !x.includes("#"));
    if (bad.length) { toast(`Riot ID incomplet (il manque #TAG) : ${bad.join(", ")}`, "err"); return; }
    const region = b.region || a.region;
    // Nos joueurs : leurs comptes secondaires sont chargés aussi, puis additionnés au principal.
    const altsOf = (id: string) => roster.find((p) => p.riotId && p.riotId.toLowerCase() === id.toLowerCase())?.alts || [];
    const all = [...new Set([...a.ids, ...a.ids.flatMap(altsOf), ...b.ids])];
    stop.current = false;
    setBusy({ done: 0, total: all.length, wait: 0, eta: 0 });
    // Préparation en cours : reprise automatiquement si la page est fermée puis rouverte (le serveur continue).
    const pend: Saved = { at: Date.now(), opp: again ? again.opp : opp.trim(), ours: a.ids, theirs: b.ids, region, profiles: {}, roles: data?.roles };
    try { localStorage.setItem(PENDING_KEY, JSON.stringify(pend)); } catch { /* stockage plein */ }
    try {
      // Quota Riot presque atteint : loadProfiles attend ce que le serveur demande (compte à rebours affiché).
      const { profiles: got, complete, errors } = await loadProfiles(all, { depth, region, since, stop: () => stop.current, onProgress: setBusy });
      if (stop.current) return;
      const saved: Saved = { at: Date.now(), opp: again ? again.opp : opp.trim(), ours: a.ids, theirs: b.ids, region, profiles: got, roles: data?.roles };
      setData(saved);
      try { localStorage.setItem(LAST_KEY, JSON.stringify(saved)); } catch { /* stockage plein */ }
      try { localStorage.removeItem(PENDING_KEY); } catch { /* stockage indisponible */ }
      if (errors?.length) toast(errors[0], "err");
      else if (!complete) toast("Certains joueurs n'ont pas pu être chargés, relance pour compléter.", "err");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
    }
  };

  const tabs = (
    <div className="seg prep-tabs" role="tablist" aria-label="Prépa">
      <button type="button" role="tab" aria-selected={sub !== "joueurs"} className={sub !== "joueurs" ? "on" : ""} onClick={() => nav("prep")}>Préparer un scrim</button>
      <button type="button" role="tab" aria-selected={sub === "joueurs"} className={sub === "joueurs" ? "on" : ""} onClick={() => nav("prep", "joueurs")}>Nos joueurs</button>
    </div>
  );
  if (sub === "joueurs") return <div className="prep">{tabs}<PrepPlayers /></div>;

  return (
    <div className="prep">
      {tabs}
      <section className="card">
        <h2>Préparer un scrim</h2>
        <p className="mut prep-i">Colle le lien multi op.gg de l'équipe adverse (ou leurs Riot ID, un par ligne). Les parties solo/duo des 3 derniers mois de chaque joueur sont lues chez Riot. Une fois lues, elles sont gardées : les préparations suivantes ne prennent que quelques secondes.</p>
        {upcoming.length > 0 && (
          <label className="prep-pl">
            <span>Prochains scrims et matchs</span>
            <select value="" onChange={(e) => pickPlan(e.target.value)}>
              <option value="">Choisir pour remplir l'adversaire…</option>
              {upcoming.map((p) => <option key={p.id} value={p.id}>{fd(p.date)} · {p.opp || "Adversaire à définir"}{p.opgg ? "" : " (sans op.gg)"}</option>)}
            </select>
          </label>
        )}
        <div className="prep-f">
          <label>
            <span>Nous</span>
            <textarea rows={5} value={ours} onChange={(e) => setOurs(e.target.value)} placeholder={"Nom#TAG\nNom2#TAG"} spellCheck={false} />
          </label>
          <label>
            <span>Adversaires {opp && <b>· {opp}</b>}</span>
            <textarea rows={5} value={theirs} onChange={(e) => setTheirs(e.target.value)} placeholder="https://op.gg/fr/lol/multisearch/euw?summoners=…" spellCheck={false} />
          </label>
        </div>
        <div className="prep-go">
          <input aria-label="Nom de l'équipe adverse" placeholder="Nom de l'équipe adverse (facultatif)" value={opp} onChange={(e) => setOpp(e.target.value)} />
          <div className="seg prep-d" role="radiogroup" aria-label="Analyse">
            {([["full", "Complète", "Toutes les parties des 3 derniers mois (jusqu'à 300) : environ 2 à 6 min par nouveau joueur"],
              ["fast", "Rapide", "80 parties réparties sur les 3 mois : environ 2 min par nouveau joueur"]] as const).map(([k, l, t]) => (
              <button key={k} type="button" role="radio" aria-checked={depth === k} className={depth === k ? "on" : ""} title={t} disabled={!!busy} onClick={() => setDepth(k)}>{l}</button>
            ))}
          </div>
          {busy
            ? <button type="button" onClick={() => { stop.current = true; setBusy(null); }}>Arrêter</button>
            : <button type="button" className="pri" onClick={() => void run()}>Lancer la préparation</button>}
        </div>
        <p className="mut prep-dh">{depth === "full"
          ? "Analyse complète : toutes les parties des 3 mois (jusqu'à 300 par joueur). Environ 2 à 6 min par joueur jamais chargé, selon combien il joue."
          : "Analyse rapide : 80 parties par joueur, réparties sur les 3 mois. Environ 2 min par joueur jamais chargé."}</p>
        {busy && (
          <div className="prep-pg" role="status" aria-live="polite">
            <div className="prep-bar"><i style={{ width: `${Math.round((100 * busy.done) / busy.total)}%` }} /></div>
            <span className="mut">
              {Math.floor(busy.done)} / {busy.total} joueurs
              {busy.idle ? " · en attente du serveur, la lecture va démarrer" : busy.ahead ? ` · en file d'attente (${busy.ahead} compte${busy.ahead > 1 ? "s" : ""} avant)` : busy.eta >= 60 ? ` · environ ${Math.round(busy.eta / 60)} min restantes` : ""}
              {" · continue même si tu fermes l’appli"}
            </span>
          </div>
        )}
      </section>
      {data && <Result data={data} roster={roster} meta={meta.index} busy={!!busy} onUpdate={() => void run(data)} onRoles={(roles) => {
        const n = { ...data, roles };
        setData(n);
        try { localStorage.setItem(LAST_KEY, JSON.stringify(n)); } catch { /* stockage plein */ }
      }} />}
      <MetaCard pro={pro} index={meta.index} scrimGames={meta.scrimGames} onRefresh={can("coach") ? () => loadPro(true) : undefined} />
    </div>
  );
}

// ------------------------------------------------------------------ résultat
interface Side { id: string; p?: Profile; role: string; name: string; prio: Priority[]; player?: Player }

function Result({ data, roster, meta, busy, onUpdate, onRoles }: {
  data: Saved; roster: Player[]; meta: MetaIndex; busy: boolean; onUpdate: () => void; onRoles: (r: Record<string, string>) => void;
}) {
  const { S } = useApp();
  const byRiot = (id: string) => roster.find((p) => p.riotId && p.riotId.toLowerCase() === id.toLowerCase());
  const mk = (ids: string[], roles: string[]): Side[] => ids.map((id, i) => {
    const pl = byRiot(id);
    const p = mergeProfiles([data.profiles[id], ...(pl?.alts || []).map((x) => data.profiles[x])]);
    // Picks prioritaires au poste du joueur uniquement.
    return { id, p, role: roles[i], name: id.split("#")[0], prio: p ? priorities(p, champByKey, meta, champById, roles[i]) : [], player: byRiot(id) };
  });
  // Postes choisis à la main : le joueur qui avait ce poste prend l'ancien poste de l'autre.
  const pinned = (ids: string[], base: string[]) => {
    const out = [...base];
    ids.forEach((id, i) => {
      const want = data.roles?.[id];
      if (!want || out[i] === want) return;
      const j = out.indexOf(want);
      if (j >= 0) out[j] = out[i];
      out[i] = want;
    });
    return out;
  };
  const setRole = (side: Side[], x: Side, role: string) => {
    const o = { ...(data.roles || {}), [x.id]: role };
    const y = side.find((v) => v.role === role && v.id !== x.id);
    if (y) o[y.id] = x.role;
    onRoles(o);
  };
  // Nos postes : ceux de l'effectif ; les leurs : déduits de ce qu'ils jouent.
  const ourRoles = (() => {
    const known = data.ours.map((id) => byRiot(id)?.role);
    const guess = assignRoles(data.ours.map((id) => data.profiles[id]));
    return data.ours.map((_, i) => known[i] || guess[i]);
  })();
  const us = mk(data.ours, pinned(data.ours, ourRoles));
  const them = mk(data.theirs, pinned(data.theirs, assignRoles(data.theirs.map((id) => data.profiles[id]))));
  const rows = ROLE_LIST.map((r) => ({ r, a: us.find((x) => x.role === r), b: them.find((x) => x.role === r) }));
  const extra = [...us.filter((x) => !ROLE_LIST.includes(x.role)), ...them.filter((x) => !ROLE_LIST.includes(x.role))];
  const bans = suggestBans(them.filter((x) => ROLE_LIST.includes(x.role)));
  const comfortOf = (x: Side) => (x.player?.pool || []).filter((e) => e.tier === "confort").map((e) => e.champ);
  const fight = contested(
    us.filter((x) => ROLE_LIST.includes(x.role)).map((x) => ({ name: x.player?.name || x.name, prio: x.prio, comfort: comfortOf(x) })),
    them.filter((x) => ROLE_LIST.includes(x.role)), meta, champById);
  const past = data.opp ? [...S.scrims, ...S.tournois].filter((s) => s.opp.trim().toLowerCase() === data.opp.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const pw = past.reduce((t, s) => t + res(s).w, 0), pl = past.reduce((t, s) => t + res(s).l, 0);

  return (
    <>
      <section className="card">
        <h2>Bans conseillés{data.opp ? ` contre ${data.opp}` : ""}</h2>
        {bans.length ? (
          <ul className="prep-bans">
            {bans.map((b, i) => (
              <li key={b.c} title={b.why}>
                <span className="pb-rk">{i + 1}</span>
                <Badge c={champById(b.c)} />
                <b>{champById(b.c)}</b>
                <small className="mut">{b.who}</small>
                <span className="pb-ch">
                  {b.n ? <><i>{b.n} games</i><i className={b.w / b.n >= 0.55 ? "g" : b.w / b.n < 0.45 ? "r" : ""}>{Math.round((100 * b.w) / b.n)} %</i></> : <i>Maîtrise</i>}
                  {b.meta != null && b.meta >= 0.15 && <i className="m">Méta {Math.round(b.meta * 100)} %</i>}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="mut">Pas assez de parties récentes pour conseiller des bans.</p>}
        {fight.length > 0 && (
          <>
            <h3 className="prep-h3">Champions disputés</h3>
            <ul className="prep-cn">
              {fight.map((f) => (
                <li key={f.c}>
                  <Badge c={champById(f.c)} />
                  <div>
                    <b>{champById(f.c)}</b>
                    <small className="mut">
                      Nous : {f.us.who}{f.us.n ? ` (${f.us.n} games, ${Math.round((100 * f.us.w) / f.us.n)} %)` : f.us.pool ? " (pool confort)" : " (maîtrise)"}
                      {" · "}Eux : {f.them.who}{f.them.n ? ` (${f.them.n} games, ${Math.round((100 * f.them.w) / f.them.n)} %)` : " (maîtrise)"}
                    </small>
                  </div>
                  <span className={`prep-adv${f.advice === "À bannir" ? " a-ban" : f.advice === "À prendre en premier" ? " a-fp" : ""}`}>{f.advice}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {past.length > 0 && (
          <p className="prep-past">Historique contre {data.opp} : {plural(past.length, "série")}, {pw} game{pw > 1 ? "s" : ""} gagnée{pw > 1 ? "s" : ""} et {pl} perdue{pl > 1 ? "s" : ""} (dernière le {fd(past[0].date)}).</p>
        )}
        <p className="mut prep-at prep-up">
          <span>Données du {new Date(data.at).toLocaleDateString("fr-FR")} à {new Date(data.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.</span>
          <button type="button" className="upb" disabled={busy} onClick={onUpdate} title="Relire chez Riot les dernières parties et le rang des 10 joueurs">{SYNC_IC}Mettre à jour</button>
        </p>
      </section>

      <section className="card">
        <h2>Poste par poste</h2>
        <p className="mut prep-lg">Champions de chaque joueur à son poste, du plus important au moins important (survol : détail) · nombre de games · % de victoires · ★ maîtrise · <span className="prep-lgm" /> pick fort en méta pro</p>
        <div className="prep-rows">
          {rows.map(({ r, a, b }) => (
            <div className="prep-row" key={r}>
              <div className="prep-role"><RoleIcon role={r} /><span>{r}</span></div>
              <Card s={a} other={b} mine onRole={(x, r) => setRole(us, x, r)} />
              <Card s={b} other={a} onRole={(x, r) => setRole(them, x, r)} />
            </div>
          ))}
        </div>
        {extra.length > 0 && (
          <div className="prep-ex mut">Hors des 5 postes :{extra.map((x) => (
            <label key={x.id}>{x.player?.name || x.name}
              <select aria-label={`Poste de ${x.name}`} value="" onChange={(e) => setRole(us.includes(x) ? us : them, x, e.target.value)}>
                <option value="">Remplaçant</option>
                {ROLE_LIST.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          ))}</div>
        )}
      </section>
    </>
  );
}

function Card({ s, other, mine, onRole }: { s?: Side; other?: Side; mine?: boolean; onRole: (s: Side, role: string) => void }) {
  if (!s) return <div className="prep-c empty mut">—</div>;
  const p = s.p;
  if (!p) return <div className="prep-c"><b>{s.name}</b><small className="mut">Pas encore chargé</small></div>;
  if (!p.found) return <div className="prep-c"><b>{s.name}</b><small className="ko">Compte introuvable (vérifie le Riot ID)</small></div>;
  const r = solo(p), o = solo(other?.p);
  const higher = other?.p?.found && rankValue(r) > rankValue(o) + 150;
  const main = Object.entries(p.roles).sort((a, b) => b[1] - a[1])[0];
  const mainRole = main ? ROLE_OF[main[0]] || main[0] : "";
  const R = atRole(p, s.role);
  const ot = oneTrick(p, s.role);
  const comfort = (s.player?.pool || []).filter((x) => x.tier === "confort").map((x) => x.champ);
  const days = p.lastAt ? Math.floor((Date.now() - p.lastAt) / 864e5) : -1;
  return (
    <div className={`prep-c${mine ? " us" : ""}`}>
      <div className="prep-n">
        <b title={(p.accounts || [p.riotId]).join(" + ")}>{s.player?.name || s.name}</b>
        {(p.accounts?.length || 0) > 1 && <small className="mut" title={p.accounts!.join(" + ")}>{p.accounts!.length} comptes</small>}
        <select className="prep-rs" aria-label={`Poste de ${s.player?.name || s.name}`} title="Changer le poste" value={s.role} onChange={(e) => onRole(s, e.target.value)}>
          {ROLE_LIST.map((r) => <option key={r} value={r}>{r}</option>)}
          <option value="Remplaçant">Remplaçant</option>
        </select>
        {ot && <span className="prep-tag" title="Joue presque toujours le même champion">One-trick {champById(ot)}</span>}
      </div>
      <div className={`prep-rk${higher ? " up" : ""}`}>{rankLabel(r)}{r && <small className="mut"> · {r.w + r.l} parties, {Math.round((100 * r.w) / Math.max(1, r.w + r.l))} %</small>}</div>
      {p.games > 0 ? (
        <>
          <div className="prep-f2">
            <span className="prep-form" aria-label={`Forme : ${p.form.slice(0, 10).filter(Boolean).length} victoires sur ${Math.min(10, p.form.length)}`}>
              {p.form.slice(0, 10).map((w, i) => <i key={i} className={w ? "w" : "l"} />)}
            </span>
            <small className="mut">
              {plural(p.total ?? p.games, "partie")} en 3 mois{(p.total ?? 0) > p.games && ` (${p.games} analysées)`}
              {R.byRole
                ? ` · ${s.role} : ${plural(R.games, "game")}${R.games ? `, ${Math.round((100 * R.wins) / R.games)} % de victoires` : ""}`
                : ` · ${Math.round((100 * p.wins) / p.games)} % de victoires`}
              {days > 7 && ` · inactif depuis ${days} j`}
            </small>
            {R.byRole && mainRole && mainRole !== s.role && (
              <small className="prep-warn">Joue surtout {mainRole} en soloQ ({Math.round((100 * main[1]) / p.games)} %) : seuls ses champions {s.role} comptent ici.</small>
            )}
          </div>
          {/* Champions du plus important au moins important ; contour bleu = pick fort en méta pro. */}
          <ol className="prep-ch">
            {s.prio.map((c) => {
              const meta = (c.meta || 0) >= 0.25;
              const label = `${champById(c.c)} : ${c.why}${meta ? " (pick méta)" : ""}`;
              return (
                <li key={c.c} className={meta ? "meta" : ""} title={label} aria-label={label}>
                  <Badge c={champById(c.c)} />
                  <small>{c.n ? <>{c.n}<i> · {Math.round((100 * c.w) / c.n)}%</i></> : "★"}</small>
                </li>
              );
            })}
          </ol>
        </>
      ) : <small className="mut">Aucune partie classée récente.</small>}
      {comfort.length > 0 && (
        <div className="prep-pool"><small className="mut">Pool confort</small>{comfort.slice(0, 6).map((c) => <Badge key={c} c={c} />)}</div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ méta du moment
const SYNC_IC = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 0 1-13.1 5M4.5 12a7.5 7.5 0 0 1 13.1-5M17.8 3.5v3.7h-3.7M6.2 20.5v-3.7h3.7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function MetaCard({ pro, index, scrimGames, onRefresh }: { pro: ProMeta | null | "err"; index: MetaIndex; scrimGames: number; onRefresh?: () => void }) {
  const rows = [...index.values()];
  const top = rows.filter((r) => r.pro > 0).sort((a, b) => b.pro - a.pro).slice(0, 12);
  const ours = rows.filter((r) => r.scrim > 0).sort((a, b) => b.scrim - a.scrim).slice(0, 8);
  const p = (x: number) => `${Math.round(x * 100)} %`;
  return (
    <section className="card">
      <h2>Méta du moment</h2>
      <div className="prep-meta">
        <div>
          <h3 className="prep-h3">Games pro</h3>
          {pro === null ? <SkLines n={4} label="Chargement de la méta pro" /> : pro === "err" || !pro.games ? <p className="mut">Méta pro indisponible pour le moment.</p> : (
            <>
              <table className="prep-mt">
                <thead><tr><th scope="col">Champion</th><th scope="col" title="Pris ou banni">Présence</th><th scope="col">Pick</th><th scope="col">Ban</th><th scope="col">Victoires</th></tr></thead>
                <tbody>
                  {top.map((r) => (
                    <tr key={r.name}>
                      <th scope="row"><span className="prep-mc"><Badge c={r.name} />{r.name}{r.role && <small className="mut">{r.role}</small>}</span></th>
                      <td><b>{p(r.pro)}</b></td><td>{p(r.pick)}</td><td>{p(r.ban)}</td><td>{r.wr == null ? "—" : p(r.wr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mut prep-at prep-up">
                <span>{plural(pro.games, "game")} pro (ligues majeures et secondaires) du {fd(pro.from)} au {fd(pro.to)}, patchs {pro.patches.slice(0, 4).join(", ")}. Source : Leaguepedia.</span>
                {onRefresh && <button type="button" className="upb" onClick={onRefresh} title="Relire les games pro sur Leaguepedia">{SYNC_IC}Mettre à jour</button>}
              </p>
            </>
          )}
        </div>
        <div>
          <h3 className="prep-h3">Nos scrims et matchs (60 jours)</h3>
          {ours.length ? (
            <>
              <ul className="prep-ms">
                {ours.map((r) => (
                  <li key={r.name}><Badge c={r.name} /><span>{r.name}</span><b>{p(r.scrim)}</b>{metaOf(index, r.name)!.pro > 0 && <small className="mut">pro {p(r.pro)}</small>}</li>
                ))}
              </ul>
              <p className="mut prep-at">Pris ou banni (par nous ou l'adversaire) sur nos {plural(scrimGames, "game")}.</p>
            </>
          ) : <p className="mut">Pas encore de games ces 60 derniers jours.</p>}
        </div>
      </div>
    </section>
  );
}
