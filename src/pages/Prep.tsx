/**
 * Préparation d'un scrim ou d'un match : nos joueurs face aux leurs, poste par poste (rang, forme, picks prioritaires
 * sur 3 mois, renforcés par la méta : games pro + nos scrims). Pensé pour tenir sur un écran 1080p sans défiler.
 * Les données soloQ viennent de l'API Riot, chargées par étapes (le serveur dit quand rappeler) et gardées sur l'appareil.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "../lib/ctx";
import { ContextNotes } from "../components/Notes";
import { api } from "../lib/api";
import { loadProfiles, type Progress } from "../lib/soloq";
import { champById, champByKey, useDD } from "../lib/dd";
import { fd, plural, res } from "../lib/format";
import {
  assignRoles, atRole, mergeProfiles, buildMeta, oneTrick, parsePlayers, priorities, rankLabel, rankValue, ROLE_LIST, ROLE_OF, solo,
  type MetaIndex, type Priority, type Profile, type ProMeta,
} from "../lib/prep";
import { Badge } from "../components/Champ";
import { poolOf, safeChamps } from "../lib/pool";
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
  const { S, roster, toast, can } = useApp();
  const plan = S.planned.find((p) => p.id === sub);
  const last = useMemo(loadLast, []);
  const fromLast = !plan && last;
  const [opp, setOpp] = useState(plan?.opp || (fromLast ? last.opp : ""));
  const [ours, setOurs] = useState(fromLast ? last.ours.join("\n") : roster.filter((p) => p.riotId).map((p) => p.riotId).join("\n"));
  const [theirs, setTheirs] = useState(plan?.opgg || (fromLast ? last.theirs.join("\n") : ""));
  const [data, setData] = useState<Saved | null>(fromLast ? last : null);
  const [busy, setBusy] = useState<Progress | null>(null);
  // Formulaire replié quand une préparation est affichée : « Poste par poste » tient alors sur l'écran.
  const [form, setForm] = useState(!data);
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
  const [planId, setPlanId] = useState(plan?.id || "");
  const pickPlan = (id: string) => {
    const p = S.planned.find((x) => x.id === id);
    if (!p) return;
    setPlanId(p.id);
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
      setForm(false);
      if (errors?.length) toast(errors[0], "err");
      else if (!complete) toast("Certains joueurs n'ont pas pu être chargés, relance pour compléter.", "err");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
    }
  };

  const sources = <Sources pro={pro} scrimGames={meta.scrimGames} onRefresh={can("coach") ? () => loadPro(true) : undefined} />;
  return (
    <div className="prep">
      {data && !form && !busy ? (
        <section className="card prep-sum">
          <h2>Préparer un adversaire</h2>
          <span className="mut">Préparation affichée : <b>{data.opp || "adversaire sans nom"}</b> · {plural(data.theirs.length, "joueur")} en face</span>
          <button type="button" onClick={() => setForm(true)}>Nouvelle préparation</button>
        </section>
      ) : (
        <section className="card">
          <div className="prep-hd">
            <h2>Préparer un adversaire</h2>
            {data && !busy && <button type="button" className="lnk" onClick={() => setForm(false)}>Replier</button>}
            {!data && sources}
          </div>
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
      )}
      {data && <Result data={data} roster={roster} meta={meta.index} busy={!!busy} onUpdate={() => void run(data)} onRoles={(roles) => {
        const n = { ...data, roles };
        setData(n);
        try { localStorage.setItem(LAST_KEY, JSON.stringify(n)); } catch { /* stockage plein */ }
      }} sources={sources} />}
      {planId && S.planned.some((p) => p.id === planId) && (
        <section className="card"><ContextNotes ctx={{ planned: planId }} title={`Notes pour ${S.planned.find((p) => p.id === planId)!.opp || "ce scrim"}`}
          hint="Aucune note pour ce scrim. Prépare ici ce que tu veux dire à l’équipe : plan de draft, points d’attention, rôles…" /></section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ résultat
interface Side { id: string; p?: Profile; role: string; name: string; prio: Priority[]; player?: Player }

function Result({ data, roster, meta, busy, onUpdate, onRoles, sources }: {
  data: Saved; roster: Player[]; meta: MetaIndex; busy: boolean; onUpdate: () => void; onRoles: (r: Record<string, string>) => void; sources: ReactNode;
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
  const past = data.opp ? [...S.scrims, ...S.tournois].filter((s) => s.opp.trim().toLowerCase() === data.opp.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const pw = past.reduce((t, s) => t + res(s).w, 0), pl = past.reduce((t, s) => t + res(s).l, 0);
  const at = new Date(data.at);

  return (
    <section className="card prep-pp">
      <div className="prep-hd">
        <h2>Poste par poste{data.opp ? <span className="mut"> · contre {data.opp}</span> : null}</h2>
        {past.length > 0 && (
          <span className="prep-past" title={past.map((s) => `${fd(s.date)} · ${res(s).w}-${res(s).l}`).join("\n")}>
            Historique : {plural(past.length, "série")}, {pw} game{pw > 1 ? "s" : ""} gagnée{pw > 1 ? "s" : ""}, {pl} perdue{pl > 1 ? "s" : ""}
          </span>
        )}
        <span className="mut prep-at">Données du {at.toLocaleDateString("fr-FR")} à {at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
        <button type="button" className="upb" disabled={busy} onClick={onUpdate} title="Relire chez Riot les dernières parties et le rang des 10 joueurs">{SYNC_IC}Mettre à jour</button>
        {sources}
      </div>
      <p className="mut prep-lg">Champions de chaque joueur à son poste, du plus important au moins important (survol : détail) · games · % de victoires · ★ maîtrise · <span className="prep-lgm" /> pick fort en méta pro</p>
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
  );
}

/**
 * Carte d'un joueur, compacte (trois lignes) pour que les 5 postes tiennent sur un écran 1080p :
 * nom, rang et poste · forme et volume de jeu · champions prioritaires (une ligne, les moins importants sont masqués).
 */
function Card({ s, other, mine, onRole }: { s?: Side; other?: Side; mine?: boolean; onRole: (s: Side, role: string) => void }) {
  if (!s) return <div className="prep-c empty mut">—</div>;
  const p = s.p;
  const nm = s.player?.name || s.name;
  if (!p) return <div className={`prep-c${mine ? " us" : ""}`}><b>{nm}</b><small className="mut">Pas encore chargé</small></div>;
  if (!p.found) return <div className={`prep-c${mine ? " us" : ""}`}><b>{nm}</b><small className="ko">Compte introuvable (vérifie le Riot ID)</small></div>;
  const r = solo(p), o = solo(other?.p);
  const higher = other?.p?.found && rankValue(r) > rankValue(o) + 150;
  const main = Object.entries(p.roles).sort((a, b) => b[1] - a[1])[0];
  const mainRole = main ? ROLE_OF[main[0]] || main[0] : "";
  const R = atRole(p, s.role);
  const ot = oneTrick(p, s.role);
  const comfort = safeChamps(poolOf(s.player));
  const days = p.lastAt ? Math.floor((Date.now() - p.lastAt) / 864e5) : -1;
  const offRole = R.byRole && mainRole && mainRole !== s.role;
  const vol = p.games > 0 ? [
    `${plural(p.total ?? p.games, "partie")} en 3 mois${(p.total ?? 0) > p.games ? ` (${p.games} analysées)` : ""}`,
    R.byRole ? `${s.role} : ${plural(R.games, "game")}${R.games ? `, ${Math.round((100 * R.wins) / R.games)} %` : ""}` : `${Math.round((100 * p.wins) / p.games)} % de victoires`,
    days > 7 ? `inactif depuis ${days} j` : "",
  ].filter(Boolean).join(" · ") : "";
  return (
    <div className={`prep-c${mine ? " us" : ""}`}>
      <div className="prep-n">
        <b title={(p.accounts || [p.riotId]).join(" + ")}>{nm}</b>
        <span className={`prep-rk${higher ? " up" : ""}`} title={r ? `${rankLabel(r)} · ${r.w + r.l} parties classées, ${Math.round((100 * r.w) / Math.max(1, r.w + r.l))} % de victoires` : undefined}>
          {rankLabel(r)}{r && <small className="mut"> · {r.w + r.l} parties, {Math.round((100 * r.w) / Math.max(1, r.w + r.l))} %</small>}
        </span>
        {(p.accounts?.length || 0) > 1 && <small className="mut prep-acc" title={p.accounts!.join(" + ")}>{p.accounts!.length} comptes</small>}
        {ot && <span className="prep-tag" title="Joue presque toujours le même champion">One-trick {champById(ot)}</span>}
        {offRole && <span className="prep-tag warn" title={`Joue surtout ${mainRole} en soloQ (${Math.round((100 * main[1]) / p.games)} % de ses parties) : seuls ses champions ${s.role} comptent ici.`}>Surtout {mainRole}</span>}
        <select className="prep-rs" aria-label={`Poste de ${nm}`} title="Changer le poste" value={s.role} onChange={(e) => onRole(s, e.target.value)}>
          {ROLE_LIST.map((r) => <option key={r} value={r}>{r}</option>)}
          <option value="Remplaçant">Remplaçant</option>
        </select>
      </div>
      {p.games > 0 ? (
        <>
          <div className="prep-f2">
            <span className="prep-form" aria-label={`Forme : ${p.form.slice(0, 10).filter(Boolean).length} victoires sur ${Math.min(10, p.form.length)}`}>
              {p.form.slice(0, 10).map((w, i) => <i key={i} className={w ? "w" : "l"} />)}
            </span>
            <small className="mut" title={vol}>{vol}</small>
          </div>
          <div className="prep-cl">
            {/* Champions du plus important au moins important (une seule ligne) ; contour bleu = pick fort en méta pro. */}
            <ol className="prep-ch">
              {s.prio.slice(0, 14).map((c) => {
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
            {comfort.length > 0 && (
              <div className="prep-pool" title={`Pool sûr (S et A) : ${comfort.join(", ")}`}><small className="mut">Pool sûr</small><span>{comfort.slice(0, 5).map((c) => <Badge key={c} c={c} />)}</span></div>
            )}
          </div>
        </>
      ) : <small className="mut">Aucune partie classée récente.</small>}
    </div>
  );
}

// ------------------------------------------------------------------ d'où viennent les stats
const SYNC_IC = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 0 1-13.1 5M4.5 12a7.5 7.5 0 0 1 13.1-5M17.8 3.5v3.7h-3.7M6.2 20.5v-3.7h3.7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Petit « ? » : sources des stats de la page (Riot, op.gg, Leaguepedia, nos scrims), ouvert au clic. */
function Sources({ pro, scrimGames, onRefresh }: { pro: ProMeta | null | "err"; scrimGames: number; onRefresh?: () => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Fermé par un clic ailleurs ou Échap.
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, []);
  return (
    <details ref={ref} className="prep-src">
      <summary aria-label="D’où viennent les stats ?" title="D’où viennent les stats ?">?</summary>
      <div className="prep-src-p" role="note">
        <b>D’où viennent les stats ?</b>
        <ul>
          <li><b>Joueurs adverses</b> : leurs Riot ID sont lus dans le lien multi op.gg collé (op.gg ne sert qu’à la liste des joueurs).</li>
          <li><b>Rang, forme, champions</b> : parties solo/duo des 3 derniers mois, lues via l’API Riot (jusqu’à 300 par joueur, ou 80 en analyse rapide). Pour nos joueurs, leurs comptes secondaires sont additionnés.</li>
          <li><b>★ Maîtrise</b> : points de maîtrise Riot, pour les champions qui se jouent au poste.</li>
          <li><b>Pool sûr</b> : champions S et A de nos pools (onglet Pools et bans).</li>
          <li>
            <b>Méta</b> (contour bleu, et ordre des champions) : picks et bans des games pro récentes des ligues majeures et secondaires, lus sur Leaguepedia
            {pro && pro !== "err" && pro.games ? ` (${plural(pro.games, "game")} du ${fd(pro.from)} au ${fd(pro.to)}, patchs ${pro.patches.slice(0, 4).join(", ")})` : pro === null ? " (chargement…)" : " (indisponible pour le moment)"},
            complétés par nos scrims et matchs des 60 derniers jours ({plural(scrimGames, "game")}).
          </li>
          <li><b>Historique</b> : nos scrims et matchs enregistrés contre cette équipe.</li>
        </ul>
        {onRefresh && <button type="button" className="upb" onClick={onRefresh} title="Relire les games pro sur Leaguepedia">{SYNC_IC}Relire la méta pro</button>}
      </div>
    </details>
  );
}
