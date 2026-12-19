/**
 * Pool de champions d'un joueur en tier list (Stats > joueur, et Espace coach > Pools et bans) :
 * rangées S (signature), A (confort), B (jouable), C (apprentissage), à éviter ; l'ordre dans une rangée compte.
 * Chaque tuile porte ses repères (dernière game, méta pro, à revoir) et un chiffre (scrim ou soloQ).
 * Rangée « À classer » : champions jouables au poste, absents du pool (ceux déjà joués et la méta pro en premier).
 * Panneau latéral : chiffres du champion, alertes, note. Le joueur gère le sien ; le coach gère celui de tous
 * (glisser-déposer, touches 1 à 5 pour le niveau, flèches pour l'ordre, Suppr pour retirer).
 */
import "../styles/pools.css";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/ctx";
import { canonChamp, champById, champByKey } from "../lib/dd";
import { atRole, buildMeta, mergeProfiles, metaKey, metaOf, ROLE_LIST, type ChampStat, type MetaIndex, type Profile, type ProMeta } from "../lib/prep";
import { loadProfiles, peekProfiles, progText, type Progress } from "../lib/soloq";
import { plRows } from "../lib/stats";
import { playableAt } from "../lib/champRoles";
import { comparePools, placeIn, poolAlerts, poolOf, shiftIn, TIERS, tierInfo, type ChampFacts, type CmpRow } from "../lib/pool";
import type { PoolEntry, PoolTier } from "../lib/types";
import { SkTiles } from "./Skeleton";
import { Badge } from "./Champ";
import { ChampInput } from "./ChampInput";

const DAY = 864e5;
const NUM_KEY = "pool-num";
type Num = "scrim" | "solo" | "none";
const MAX = 60;

// ------------------------------------------------------------------ méta pro (partagée par les écrans du pool)
let metaP: Promise<ProMeta | null> | null = null;
let metaV: ProMeta | null | undefined;
/** Méta pro (Leaguepedia, gardée 12 h par le serveur), lue une fois par session ; null si indisponible. */
export function useProMeta(): ProMeta | null | undefined {
  const [m, setM] = useState(metaV);
  useEffect(() => {
    metaP ||= api<ProMeta>("GET", "/api/prep/meta").catch(() => null).then((x) => (metaV = x));
    let on = true;
    void metaP.then((x) => { if (on) setM(x); });
    return () => { on = false; };
  }, []);
  return m;
}

/** Repère de récence : moins de 7 jours, 7 à 21 jours, plus de 21 jours. */
const dotOf = (d?: number) => (d == null ? "" : d < 7 ? "d0" : d <= 21 ? "d1" : "d2");
const agoD = (d: number) => (d <= 0 ? "aujourd’hui" : d === 1 ? "hier" : `il y a ${d} j`);
const pct = (x: { n: number; w: number }) => Math.round((100 * x.w) / x.n);
const kPts = (p: number) => (p >= 1e6 ? `${(p / 1e6).toFixed(1).replace(".", ",")} M` : `${Math.round(p / 1000)} k`);

interface Facts extends ChampFacts { mastery?: number; meta?: number }
interface Cand { champ: string; why: string }

/**
 * `coach` : la tier list voulue par le coach pour ce joueur (même éditeur, réservé au staff) au lieu du pool du joueur.
 * `nav` : de quoi passer d'une vue à l'autre, affiché à côté du titre.
 */
export function PoolCard({ pid, solo: shared, coach, nav }: { pid: string; solo?: Solo; coach?: boolean; nav?: ReactNode }) {
  const { S, me, can, patchState, toast, reload } = useApp();
  const pl = S.players.find((p) => p.id === pid);
  const pool = useMemo(() => poolOf(coach ? { pool: pl?.coachPool } : pl), [pl, coach]);
  const field = coach ? "coachPool" : "pool";
  const edit = coach ? can("coach") : can("coach") || me.playerId === pid;
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [num, setNumS] = useState<Num>(() => (localStorage.getItem(NUM_KEY) as Num) || "scrim");
  const setNum = (n: Num) => { setNumS(n); try { localStorage.setItem(NUM_KEY, n); } catch { /* stockage indisponible */ } };
  // Après une mise à jour, l'icône d'invocateur a pu changer : les données de l'équipe sont relues.
  // La page du joueur partage sa lecture soloQ ; sinon (Espace coach) on lit ici.
  const own = useSoloQ(shared || !pl?.riotId ? [] : [pl.riotId, ...(pl.alts || [])], S.region, () => void reload());
  const solo = shared || own;
  const pro = useProMeta();
  const meta = useMemo<MetaIndex>(() => buildMeta(pro || null, S).index, [pro, S]);
  const box = useRef<HTMLDivElement>(null);

  // SoloQ du joueur à son poste (tous ses comptes), par champion ; scrims et matchs (selon les filtres de la page).
  const R = solo.profile ? atRole(solo.profile, pl?.role) : null;
  const soloOf = useMemo(() => new Map<string, ChampStat>((R?.champs || []).map((c) => [metaKey(champById(c.c)), c])), [R]);
  const scrim = useMemo(() => {
    const m = new Map<string, { n: number; w: number; last: string }>();
    plRows(S, pid).forEach((r) => {
      const k = metaKey(r.p.champ), o = m.get(k) || { n: 0, w: 0, last: "" };
      o.n++; if (r.win) o.w++; if (r.s.date > o.last) o.last = r.s.date;
      m.set(k, o);
    });
    return m;
  }, [S, pid]);
  const mastery = useMemo(() => new Map((solo.profile?.mastery || []).map((x) => [metaKey(champByKey(x.id)), x])), [solo.profile]);
  const soloReady = solo.state === "done" && !!R;

  const factsOf = (champ: string): Facts => {
    const k = metaKey(champ), sc = scrim.get(k), sq = soloOf.get(k), ms = mastery.get(k);
    const days = [sc?.last ? Math.floor((Date.now() - new Date(sc.last + "T12:00:00").getTime()) / DAY) : null,
      sq?.last ? Math.floor((Date.now() - sq.last) / DAY) : null].filter((x): x is number => x != null);
    // La récence ne compte que si la soloQ est lue (sinon un champion joué en soloQ paraîtrait abandonné).
    const last = days.length ? Math.max(0, Math.min(...days)) : soloReady ? 99 : undefined;
    return { sc, sq: sq ? { n: sq.n, w: sq.w } : undefined, last, mastery: ms?.pts, meta: metaOf(meta, champ)?.pro };
  };

  // À classer : tous les champions jouables au poste du joueur et absents du pool. D'abord ceux qu'il joue déjà
  // (soloQ au poste, maîtrise) et la méta pro du poste, avec leurs chiffres ; puis les autres, par ordre alphabétique.
  const cands = useMemo<Cand[]>(() => {
    const inPool = new Set(pool.map((e) => metaKey(e.champ)));
    const out: Cand[] = [];
    const add = (champ: string, why: string) => { const k = metaKey(champ); if (!champ || inPool.has(k) || out.some((x) => metaKey(x.champ) === k)) return; out.push({ champ, why }); };
    (R?.champs || []).filter((c) => c.n >= 3).slice(0, 10).forEach((c) => add(champById(c.c), `${c.n} games · ${pct(c)} %`));
    (solo.profile?.mastery || []).slice(0, 6).filter((x) => x.pts >= 50000).slice(0, 3).forEach((x) => add(champByKey(x.id), `${kPts(x.pts)} pts de maîtrise`));
    const role = pl?.role || "";
    const ri = ROLE_LIST.indexOf(role);
    if (ri >= 0) [...meta.values()].filter((m) => m.pro >= 0.25 && m.roles[ri] >= 0.3).sort((a, b) => b.pro - a.pro).slice(0, 3)
      .forEach((m) => add(m.name, `méta pro · ${Math.round(m.pro * 100)} %`));
    playableAt(role).forEach((c) => add(canonChamp(c) || c, `jouable ${role}`));
    return out;
  }, [pool, R, solo.profile, meta, pl?.role]);

  const save = async (next: PoolEntry[]) => {
    if (next.length > MAX) { toast(`${MAX} champions au plus dans un pool.`, "err"); return; }
    const prev = pl?.[field];
    patchState((s) => ({ ...s, players: s.players.map((p) => (p.id === pid ? { ...p, [field]: next } : p)) }));
    setBusy(true);
    try { await api("PUT", `/api/players/${encodeURIComponent(pid)}/${coach ? "coach-pool" : "pool"}`, { pool: next.map((e) => ({ champ: e.champ, tier: e.tier, note: e.note || "" })) }); }
    catch (e) {
      patchState((s) => ({ ...s, players: s.players.map((p) => (p.id === pid ? { ...p, [field]: prev } : p)) }));
      toast((e as Error).message, "err");
    } finally { setBusy(false); }
  };
  const setTier = (champ: string, t: PoolTier, before?: string) => {
    const cur = pool.find((y) => metaKey(y.champ) === metaKey(champ));
    if (cur && cur.tier === t && !before) return;
    void save(placeIn(pool, champ, t, before));
    setSel(cur?.champ || champ);
  };
  const remove = (champ: string) => { void save(pool.filter((y) => y.champ !== champ)); if (sel === champ) setSel(null); };
  const setNote = (champ: string, note: string) => void save(pool.map((y) => (y.champ === champ ? { ...y, note: note.trim() } : y)));
  const dnd = useDrag(edit && !busy, (c, t, before) => setTier(c, t, before));

  // Sélection par défaut : le premier champion de la rangée la plus haute.
  const ordered = TIERS.flatMap((t) => pool.filter((e) => e.tier === t.k));
  const cur = sel ?? ordered[0]?.champ ?? null;
  const curE = cur ? pool.find((e) => e.champ === cur) : undefined;
  const curC = !curE && cur ? cands.find((c) => c.champ === cur) : undefined;

  const onKey = (e: React.KeyboardEvent) => {
    if (!edit || !cur || (e.target as HTMLElement).closest("input, textarea, select")) return;
    refocus.current = true;
    const i = Number(e.key);
    if (i >= 1 && i <= 5) { e.preventDefault(); setTier(cur, TIERS[i - 1].k); return; }
    if (!curE) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const next = shiftIn(pool, curE.champ, e.key === "ArrowLeft" ? -1 : 1);
      if (next !== pool) void save(next);
    } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(curE.champ); }
  };
  // Après un changement au clavier, le focus reste sur la tuile choisie (elle a pu changer de rangée).
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || !cur || !box.current) return;
    refocus.current = false;
    if ((document.activeElement as HTMLElement | null)?.closest("input, textarea, select, button")) return;
    box.current.querySelector<HTMLElement>(`[data-champ="${CSS.escape(cur)}"]`)?.focus({ preventScroll: true });
  });
  if (!pl || (!pool.length && !edit)) return null;

  const stat = (f: Facts) => {
    if (num === "none") return null;
    const x = num === "scrim" ? f.sc : f.sq;
    if (!x || !x.n) return <span className="pt-st mut">–</span>;
    return <span className="pt-st">{x.n} · <em className={x.w / x.n >= 0.5 ? "g" : "r"}>{pct(x)} %</em></span>;
  };

  const tile = (e: PoolEntry) => {
    const f = factsOf(e.champ), al = poolAlerts(e.tier, f);
    const label = `${e.champ}, ${tierInfo(e.tier).l}${al.length ? `. À revoir : ${al[0].text}` : ""}`;
    return (
      <li key={e.champ} data-champ={e.champ} tabIndex={0} aria-label={label} title={label}
        className={"pt-tile" + (cur === e.champ ? " sel" : "") + (dnd.dragging === e.champ ? " gone" : "") + (edit ? " mv" : "")}
        onClick={() => setSel(e.champ)} onFocus={() => setSel(e.champ)} {...dnd.handlers(e.champ)}>
        {f.last != null && <i className={"pt-dot " + dotOf(f.last)} title={f.last >= 99 ? "Pas joué en 3 mois" : `Dernière game ${agoD(f.last)}`} />}
        {(f.meta || 0) >= 0.3 && <i className="pt-meta" title={`Pick méta pro (${Math.round((f.meta || 0) * 100)} % de présence)`}>◆</i>}
        {al.length > 0 && <i className="pt-warn" title={al[0].text}>!</i>}
        <Badge c={e.champ} />
        <span className="pt-nm">{e.champ}</span>
        {stat(f)}
      </li>
    );
  };

  return (
    <div className="ptl" ref={box} onKeyDown={onKey}>
      <section className="pp-card pt-main">
        <div className="pt-top">
          <h2>{coach ? "Tier list voulue par le coach" : "Pool de champions"}</h2>
          {nav}
          <span className="mut small">{coach ? `Ce que le coach veut voir dans le pool de ${pl.name}` : "Une rangée par niveau · le premier de la rangée est le plus sûr"}</span>
          {coach && edit && !pool.length && poolOf(pl).length > 0 && (
            <button type="button" disabled={busy} onClick={() => void save(poolOf(pl))} title="Copier la tier list actuelle du joueur pour la retoucher">Partir de celle du joueur</button>
          )}
          <span className="pt-sp" />
          <span className="mut small">Chiffres :</span>
          <span className="pt-seg" role="group" aria-label="Chiffres sous les champions">
            {([["scrim", "Scrim"], ["solo", "SoloQ"], ["none", "Aucun"]] as [Num, string][]).map(([k, l]) => (
              <button key={k} type="button" className={num === k ? "on" : ""} aria-pressed={num === k} onClick={() => setNum(k)}>{l}</button>
            ))}
          </span>
          {edit && <AddForm busy={busy} onAdd={(c, t) => setTier(c, t)} />}
        </div>
        <div className="pt-rows">
          {TIERS.map((t) => {
            const l = pool.filter((x) => x.tier === t.k);
            return (
              <div key={t.k} className={`pt-row t-${t.k}` + (dnd.over === t.k ? " over" : "")} data-tier={t.k}>
                <div className="pt-lab"><b>{t.mark}</b><span>{t.l} <i>{l.length}</i></span><small>{t.d}</small></div>
                <ul className="pt-tiles">
                  {l.map(tile)}
                  {!l.length && <li className="pt-empty">{edit ? (dnd.touch ? "Appui long sur un champion puis glisse-le ici" : "Glisse un champion ici") : "—"}</li>}
                </ul>
              </div>
            );
          })}
        </div>
        <ToSort pl={pl} solo={solo} R={R} cands={cands} edit={edit} cur={cur} dnd={dnd} onSel={setSel} />
        <div className="pt-legend">
          <span><i className="pt-dot d0" />joué il y a moins de 7 j</span>
          <span><i className="pt-dot d1" />7 à 21 j</span>
          <span><i className="pt-dot d2" />plus de 21 j</span>
          <span><b className="pt-meta-k">◆</b> pick méta pro</span>
          <span><b className="pt-warn-k">!</b> à revoir (voir le panneau)</span>
          {edit && <span>Touches <kbd>1</kbd>…<kbd>5</kbd> pour le niveau</span>}
        </div>
      </section>
      <aside className="pp-card pt-insp" aria-live="polite">
        {curE ? <Inspector key={curE.champ} e={curE} f={factsOf(curE.champ)} who={`${pl.name} · ${pl.role}`} edit={edit} busy={busy}
          onTier={(t) => setTier(curE.champ, t)} onNote={(n) => setNote(curE.champ, n)} onRemove={() => remove(curE.champ)} />
          : curC ? <Inspector key={curC.champ} c={curC} f={factsOf(curC.champ)} who={`${pl.name} · ${pl.role}`} edit={edit} busy={busy} onTier={(t) => setTier(curC.champ, t)} />
          : <p className="mut">{pool.length ? "Clique un champion pour voir ses chiffres et changer son niveau." : edit ? "Ajoute un champion, ou glisse-en un depuis « À classer »." : "Pool vide."}</p>}
      </aside>
      {dnd.ghost}
    </div>
  );
}

// ------------------------------------------------------------------ pool du joueur, tier list du coach, comparaison
type PView = "mine" | "coach" | "cmp";
const VIEW_KEY = "pool-view";

/**
 * Pool d'un joueur avec, si le coach en a fait une (ou pour le staff), la tier list voulue par le coach
 * et la comparaison des deux : ce que le joueur doit travailler et ce qu'il peut laisser de côté.
 */
export function PoolTabs({ pid, solo }: { pid: string; solo?: Solo }) {
  const { S, can } = useApp();
  const pl = S.players.find((p) => p.id === pid);
  const [v, setV] = useState<PView>(() => (localStorage.getItem(VIEW_KEY) as PView) || "mine");
  const pick = (x: PView) => { setV(x); try { localStorage.setItem(VIEW_KEY, x); } catch { /* stockage indisponible */ } };
  const hasC = !!pl?.coachPool?.length;
  if (!pl) return null;
  // Pas de tier list du coach et pas le droit d'en faire : seulement le pool du joueur.
  if (!hasC && !can("coach")) return <PoolCard pid={pid} solo={solo} />;
  const nav = (
    <span className="pt-seg pt-views" role="group" aria-label="Vue du pool">
      {([["mine", "Pool du joueur"], ["coach", "Voulue par le coach"], ["cmp", "Comparer"]] as [PView, string][]).map(([k, l]) => (
        <button key={k} type="button" className={v === k ? "on" : ""} aria-pressed={v === k} onClick={() => pick(k)}>{l}</button>
      ))}
    </span>
  );
  if (v === "cmp") return <PoolCompare pid={pid} nav={nav} onEdit={can("coach") ? () => pick("coach") : undefined} />;
  return <PoolCard key={v} pid={pid} solo={solo} coach={v === "coach"} nav={nav} />;
}

function PoolCompare({ pid, nav, onEdit }: { pid: string; nav: ReactNode; onEdit?: () => void }) {
  const { S, me } = useApp();
  const pl = S.players.find((p) => p.id === pid)!;
  const want = poolOf({ pool: pl.coachPool });
  const { work, drop } = useMemo(() => comparePools(poolOf(pl), want), [pl, want]); // eslint-disable-line react-hooks/exhaustive-deps
  const you = me.playerId === pid ? "Toi" : pl.name;
  const chip = (t?: PoolTier) => <span className={`pc-t${t ? ` t-${t}` : " none"}`}>{t ? tierInfo(t).mark : "—"}</span>;
  const col = (title: string, hint: string, cls: string, rows: CmpRow[], empty: string) => (
    <div className={`pc-col ${cls}`}>
      <h3>{title} <i>{rows.length}</i></h3>
      <small className="mut">{hint}</small>
      {rows.length ? (
        <ul>
          {rows.map((r) => (
            <li key={r.champ} title={r.note ? `Note du coach : ${r.note}` : undefined}>
              <Badge c={r.champ} />
              <b>{r.champ}</b>
              <span className="pc-ts" aria-label={`${you} : ${r.me ? tierInfo(r.me).l : "absent"} · coach : ${r.want ? tierInfo(r.want).l : "pas dans sa liste"}`}>
                {chip(r.me)}<span aria-hidden="true">→</span>{chip(r.want)}
              </span>
              {r.note && <small className="pc-n">{r.note}</small>}
            </li>
          ))}
        </ul>
      ) : <p className="mut small">{empty}</p>}
    </div>
  );
  return (
    <section className="pp-card pc">
      <div className="pt-top">
        <h2>Comparer avec le coach</h2>
        {nav}
        <span className="mut small">{you === "Toi" ? "Ta tier list" : `La tier list de ${pl.name}`} (à gauche de la flèche) face à celle voulue par le coach (à droite)</span>
      </div>
      {!want.length ? (
        <p className="mut">Le coach n’a pas encore fait de tier list pour {pl.name}.{onEdit && <> <button type="button" className="lnk" onClick={onEdit}>La créer</button></>}</p>
      ) : (
        <div className="pc-cols">
          {col("À travailler", "Absent de la tier list ou rangé plus bas que ce que veut le coach", "work", work, "Rien : tout est au niveau voulu.")}
          {col("À laisser de côté", "À éviter pour le coach, ou sûr (S, A) mais absent de sa liste", "drop", drop, "Rien à laisser de côté.")}
        </div>
      )}
    </section>
  );
}

function AddForm({ busy, onAdd }: { busy: boolean; onAdd: (c: string, t: PoolTier) => void }) {
  const [champ, setChamp] = useState("");
  const [tier, setTier] = useState<PoolTier>("B");
  const add = () => { const c = canonChamp(champ.trim()); if (!c) return; onAdd(c, tier); setChamp(""); };
  return (
    <form className="pt-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <ChampInput value={champ} onChange={setChamp} placeholder="Ajouter un champion" />
      <select aria-label="Niveau" value={tier} onChange={(e) => setTier(e.target.value as PoolTier)}>
        {TIERS.map((u) => <option key={u.k} value={u.k}>{u.mark === "✕" ? u.l : `${u.mark} · ${u.l}`}</option>)}
      </select>
      <button type="submit" className="pri" disabled={busy || !champ.trim()}>Ajouter</button>
    </form>
  );
}

/** Panneau latéral : niveau, alertes, chiffres et note du champion choisi (ou d'un champion « à classer »). */
function Inspector({ e, c, f, who, edit, busy, onTier, onNote, onRemove }: {
  e?: PoolEntry; c?: Cand; f: Facts; who: string; edit: boolean; busy: boolean;
  onTier: (t: PoolTier) => void; onNote?: (n: string) => void; onRemove?: () => void;
}) {
  const champ = e?.champ || c!.champ;
  const [note, setNote] = useState(e?.note || "");
  const al = e ? poolAlerts(e.tier, f) : [];
  const m = f.meta || 0;
  return (
    <>
      <div className="pt-ih">
        <Badge c={champ} />
        <div>
          <h3>{champ}</h3>
          <span className="mut small">{who}{m ? <> · {m >= 0.3 && <b className="pt-meta-k">◆ méta pro </b>}{Math.round(m * 100)} % de présence pro</> : ""}</span>
        </div>
      </div>
      {!e && <p className="pt-cand mut small">Pas dans le pool ({c!.why}). {edit ? "Choisis un niveau pour l’ajouter." : ""}</p>}
      {edit ? (
        <div className="pt-tiers" role="group" aria-label="Niveau">
          {TIERS.map((t, i) => (
            <button key={t.k} type="button" className={`t-${t.k}` + (e?.tier === t.k ? " on" : "")} aria-pressed={e?.tier === t.k} disabled={busy}
              title={`${t.l} · touche ${i + 1}`} onClick={() => onTier(t.k)}><b>{t.mark}</b><span>{t.l}</span></button>
          ))}
        </div>
      ) : e && <p className={`pt-is t-${e.tier}`}><b>{tierInfo(e.tier).mark}</b> {tierInfo(e.tier).l} · <span className="mut">{tierInfo(e.tier).d}</span></p>}
      {edit && <p className="pt-kb">Raccourcis : <kbd>1</kbd>…<kbd>5</kbd> pour le niveau{e && <>, <kbd>←</kbd> <kbd>→</kbd> pour l’ordre dans la rangée, <kbd>Suppr</kbd> pour retirer</>}.</p>}
      {al.map((a) => (
        <div key={a.text} className="pt-alert"><span>{a.text}</span>{edit && <button type="button" className="lnk" disabled={busy} onClick={() => onTier(a.to)}>{a.act}</button>}</div>
      ))}
      <div className="pt-kpis">
        <div><small>Scrims et matchs</small><b>{f.sc?.n || 0}</b><span>game{(f.sc?.n || 0) > 1 ? "s" : ""}{f.sc?.n ? <> · <em className={f.sc.w / f.sc.n >= 0.5 ? "g" : "r"}>{pct(f.sc)} %</em></> : ""}</span></div>
        <div><small>SoloQ au poste (3 mois)</small><b>{f.sq?.n ?? "–"}</b>{f.sq?.n ? <span>games · <em className={f.sq.w / f.sq.n >= 0.5 ? "g" : "r"}>{pct(f.sq)} %</em></span> : null}</div>
        <div><small>Dernière game</small><b>{f.last == null ? "–" : f.last >= 99 ? "+ de 3 mois" : agoD(f.last)}</b></div>
        <div><small>Maîtrise Riot</small><b>{f.mastery ? kPts(f.mastery) : "–"}</b>{f.mastery ? <span>pts</span> : null}</div>
      </div>
      {e && (edit ? (
        <label className="pt-note">
          <span>Note (visible par le staff et le joueur)</span>
          <textarea value={note} maxLength={300} placeholder="Ex. : à prendre contre les lanes à distance, pas en blind"
            onChange={(x) => setNote(x.target.value)} onBlur={() => { if (note.trim() !== (e.note || "")) onNote?.(note); }} />
        </label>
      ) : e.note ? <p className="pt-note-r"><span className="mut small">Note</span>{e.note}</p> : null)}
      {e && edit && <div className="pt-rm"><button type="button" className="lnk ko" disabled={busy} onClick={onRemove}>Retirer du pool</button></div>}
    </>
  );
}

/** Rangée « À classer » et état de la lecture soloQ (remplace l'ancienne grille du pool réel). */
function ToSort({ pl, solo, R, cands, edit, cur, dnd, onSel }: {
  pl: { name: string; role: string; riotId: string }; solo: Solo; R: ReturnType<typeof atRole> | null; cands: Cand[];
  edit: boolean; cur: string | null; dnd: Drag; onSel: (c: string) => void;
}) {
  useTick();
  let status: React.ReactNode = null;
  if (!pl.riotId) status = <span className="mut small">Sans Riot ID, seule la méta pro du poste est proposée ici.</span>;
  else if (solo.state === "off") status = null;
  else if (solo.state === "idle" || (solo.state === "loading" && !solo.prog)) status = <SkTiles n={6} size={44} label="Lecture des parties" />;
  else if (solo.state === "err") status = <span className="mut small">SoloQ indisponible : {solo.msg}</span>;
  else if (solo.state !== "done" || !R || !solo.profile) {
    const p = solo.prog;
    status = solo.state === "loading" && p ? (
      <span className="pt-pg" role="status" aria-live="polite">
        <span className="prep-bar"><i style={{ width: `${Math.round((100 * p.done) / Math.max(1, p.total))}%` }} /></span>
        <span className="mut small">{progText(p)} · continue même si tu fermes l’appli <button type="button" className="lnk" onClick={solo.stop}>Arrêter</button></span>
      </span>
    ) : (
      <span className="mut small">
        Ses parties soloQ ne sont pas encore lues{solo.eta && solo.eta >= 60 ? ` (environ ${Math.round(solo.eta / 60)} min la première fois)` : ""}.{" "}
        <button type="button" className="pri pt-go" onClick={solo.run}>Lire ses parties soloQ</button>
      </span>
    );
  } else {
    const acc = solo.profile.accounts?.length || 1;
    status = (
      <span className="pt-up mut small">
        SoloQ : {R.games} games {pl.role}{R.games ? ` · ${Math.round((100 * R.wins) / R.games)} %` : ""}{acc > 1 ? ` · ${acc} comptes additionnés` : ""}
        {solo.profile.at ? ` · lu chez Riot ${sinceT(solo.profile.at)}` : ""}
        <button type="button" className="pt-upb" onClick={solo.update} title="Relire chez Riot les dernières parties, le rang et l’icône">{SYNC_IC}Mettre à jour</button>
      </span>
    );
  }
  return (
    <div className="pt-res">
      <h3>À classer <small>· champions jouables au poste et absents du pool, ceux que le joueur joue déjà en premier.{edit ? " Glisse-les dans une rangée." : ""}</small></h3>
      {status}
      {cands.length > 0 ? (
        <ul className="pt-tiles">
          {cands.map((c) => (
            <li key={c.champ} data-champ={c.champ} tabIndex={0} title={`${c.champ} : ${c.why}`} aria-label={`${c.champ}, pas dans le pool : ${c.why}`}
              className={"pt-tile cand" + (cur === c.champ ? " sel" : "") + (dnd.dragging === c.champ ? " gone" : "") + (edit ? " mv" : "")}
              onClick={() => onSel(c.champ)} onFocus={() => onSel(c.champ)} {...dnd.handlers(c.champ)}>
              <Badge c={c.champ} />
              <span className="pt-nm">{c.champ}</span>
              <span className="pt-why">{c.why}</span>
            </li>
          ))}
        </ul>
      ) : solo.state === "done" && <p className="mut small">Rien à proposer.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ glisser-déposer
type Drag = ReturnType<typeof useDrag>;
interface DragSt { champ: string; x: number; y: number; id: number; touch: boolean; live: boolean; timer?: number }
/**
 * Glisser-déposer à la souris et au doigt (événements pointeur, pas le drag HTML qui ne marche pas au téléphone).
 * Au doigt, il faut un appui long pour attraper la tuile : un glissement rapide fait défiler la page.
 * On dépose dans une rangée ([data-tier]), avant la tuile survolée ([data-champ]) ou à la fin.
 */
function useDrag(on: boolean, onDrop: (champ: string, tier: PoolTier, before?: string) => void) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState<PoolTier | null>(null);
  const st = useRef<DragSt | null>(null);
  const [touch] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
  const target = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const row = el?.closest<HTMLElement>("[data-tier]");
    const tile = el?.closest<HTMLElement>("[data-champ]");
    return { tier: (row?.dataset.tier as PoolTier | undefined) || null, before: row && tile && row.contains(tile) ? tile.dataset.champ : undefined };
  };
  const drop = useRef(onDrop);
  drop.current = onDrop;
  // Une fois le pointeur posé sur une tuile, on le suit sur toute la page (même s'il en sort vite).
  const move = (e: PointerEvent) => {
    const s = st.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.live) {
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) <= 6) return;
      if (s.touch) { end(); return; } // glissement rapide au doigt : on laisse défiler la page
      start(s);
    }
    setPos({ x: e.clientX, y: e.clientY });
    setOver(target(e.clientX, e.clientY).tier);
  };
  const up = (e: PointerEvent) => {
    const s = st.current;
    if (!s || s.id !== e.pointerId) return;
    if (s.live) {
      const t = target(e.clientX, e.clientY);
      if (t.tier) drop.current(s.champ, t.tier, t.before === s.champ ? undefined : t.before);
    }
    end();
  };
  // Pendant un glissement au doigt, la page ne doit pas défiler.
  const block = (e: TouchEvent) => { if (st.current?.live) e.preventDefault(); };
  const end = () => {
    const s = st.current;
    if (s?.timer) clearTimeout(s.timer);
    st.current = null;
    setDragging(null); setPos(null); setOver(null);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("touchmove", block);
  };
  const start = (s: DragSt) => {
    s.live = true;
    setDragging(s.champ); setPos({ x: s.x, y: s.y });
    if (s.touch) navigator.vibrate?.(15);
  };
  useEffect(() => () => end(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const handlers = (champ: string) => !on ? {} : {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || st.current) return;
      const s: DragSt = { champ, x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== "mouse", live: false };
      st.current = s;
      if (s.touch) e.currentTarget.releasePointerCapture?.(e.pointerId); // le doigt est « capturé » par défaut sur la tuile
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", end);
      if (s.touch) {
        window.addEventListener("touchmove", block, { passive: false });
        s.timer = window.setTimeout(() => { if (st.current === s) start(s); }, 280);
      }
    },
    onContextMenu: (e: React.MouseEvent) => { if (st.current) e.preventDefault(); },
    // Sans ça, partir de l'image du champion lance le glisser natif du navigateur (copie de l'image), qui annule le nôtre.
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
  };
  const ghost = dragging && pos ? <div className="pt-ghost" style={{ left: pos.x, top: pos.y }}><Badge c={dragging} /><b>{dragging}</b></div> : null;
  return { dragging, over, ghost, handlers, touch };
}

// ------------------------------------------------------------------ lecture soloQ
/** Il y a combien de temps, à la minute près (pour « lu chez Riot … »). */
const sinceT = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : agoD(Math.floor((Date.now() - t) / DAY));
};

export interface Solo { state: "idle" | "loading" | "partial" | "done" | "err" | "off"; profile?: Profile; prog?: Progress; eta?: number; msg?: string; updating?: boolean; warn?: string; run: () => void; stop: () => void; update: () => void }

/**
 * Profil soloQ d'un joueur (tous ses comptes). Une première étape est faite tout de suite :
 * si tout est déjà gardé en base, c'est immédiat ; sinon la suite se lance à la demande (elle peut prendre des minutes).
 */
export function useSoloQ(ids: string[], region?: string, onUpdated?: () => void): Solo {
  // Dernier profil gardé sur l'appareil : affiché tout de suite, puis remplacé par celui du serveur.
  const peek = () => {
    const p = peekProfiles(ids, region, "full");
    const profile = p ? mergeProfiles(ids.map((id) => p[id])) : undefined;
    return profile ? { state: "done" as const, profile } : { state: "idle" as const };
  };
  const [st, setSt] = useState<Omit<Solo, "run" | "stop" | "update">>(peek);
  const stopped = useRef(false);
  const key = ids.join("|");
  const go = async (once: boolean, since?: number) => {
    stopped.current = false;
    // Simple vérification en base alors qu'un profil est déjà affiché : pas d'état « chargement ».
    setSt((x) => (once && x.profile ? x : { ...x, state: "loading", prog: undefined, updating: !!since }));
    try {
      const r = await loadProfiles(ids, { depth: "full", region, once, since, stop: () => stopped.current, onProgress: (prog) => setSt((x) => ({ ...x, prog })) });
      if (stopped.current) return;
      const profile = mergeProfiles(ids.map((id) => r.profiles[id]));
      setSt((x) => ({ state: r.complete ? "done" : x.profile && once ? x.state : "partial", profile: r.complete ? profile : once ? x.profile : undefined, eta: r.eta,
        warn: r.errors?.[0] || (once ? x.warn : undefined) }));
      // Le serveur est déjà en train de lire ses parties (demandé plus tôt) : on suit l'avancement.
      if (once && r.pending) void go(false);
      if (since && r.complete) onUpdated?.();
    } catch (e) {
      setSt((x) => (e instanceof ApiError && e.status === 503 ? { state: "off" } : once && x.profile ? x : { state: "err", msg: (e as Error).message, profile: x.profile }));
    }
  };
  useEffect(() => {
    if (!ids.length) return;
    setSt(peek());
    void go(true);
    return () => { stopped.current = true; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, run: () => void go(false), update: () => void go(false, Date.now()), stop: () => { stopped.current = true; setSt((x) => ({ ...x, state: "partial" })); } };
}

/** Rafraîchit l'affichage régulièrement (« lu il y a 3 min » qui avance tout seul). */
export function useTick(ms = 30000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
}

export const SYNC_IC = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 0 1-13.1 5M4.5 12a7.5 7.5 0 0 1 13.1-5M17.8 3.5v3.7h-3.7M6.2 20.5v-3.7h3.7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
