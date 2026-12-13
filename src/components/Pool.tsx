/**
 * Pool de champions d'un joueur (Stats > joueur) : confort, en apprentissage, à éviter,
 * avec ses résultats sur chaque champion. Le joueur gère le sien ; le coach gère celui de tous (glisser-déposer).
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { useApp } from "../lib/ctx";
import { canonChamp, champById } from "../lib/dd";
import { atRole, mergeProfiles, metaKey, type ChampStat, type Profile } from "../lib/prep";
import { loadProfiles, peekProfiles, progText, type Progress } from "../lib/soloq";
import { SkTiles } from "./Skeleton";
import { ApiError } from "../lib/api";
import { plRows } from "../lib/stats";
import type { PoolEntry, PoolTier } from "../lib/types";
import { Badge } from "./Champ";
import { ChampInput } from "./ChampInput";

const TIERS: { k: PoolTier; l: string; d: string }[] = [
  { k: "confort", l: "Confort", d: "Prêt à le jouer en match" },
  { k: "apprentissage", l: "En apprentissage", d: "À travailler en scrim" },
  { k: "eviter", l: "À éviter", d: "Pas en ce moment" },
];

export function PoolCard({ pid, solo: shared }: { pid: string; solo?: Solo }) {
  const { S, me, can, patchState, toast, reload } = useApp();
  const pl = S.players.find((p) => p.id === pid);
  const pool = pl?.pool || [];
  const edit = can("coach") || me.playerId === pid;
  const [champ, setChamp] = useState("");
  const [tier, setTier] = useState<PoolTier>("confort");
  const [busy, setBusy] = useState(false);
  // Après une mise à jour, l'icône d'invocateur a pu changer : les données de l'équipe sont relues.
  // La page du joueur partage sa lecture soloQ (rang, bouton « Mettre à jour » du haut) ; sinon on lit ici.
  const own = useSoloQ(shared || !pl?.riotId ? [] : [pl.riotId, ...(pl.alts || [])], S.region, () => void reload());
  const solo = shared || own;
  if (!pl || (!pool.length && !edit)) return null;
  // SoloQ du joueur à son poste (tous ses comptes), par champion.
  const R = solo.profile ? atRole(solo.profile, pl.role) : null;
  const soloOf = new Map<string, ChampStat>((R?.champs || []).map((c) => [metaKey(champById(c.c)), c]));

  // Résultats du joueur sur chaque champion (selon les filtres de la page).
  const st: Record<string, { n: number; w: number }> = {};
  plRows(S, pid).forEach((r) => { const o = (st[r.p.champ] ||= { n: 0, w: 0 }); o.n++; if (r.win) o.w++; });

  const save = async (next: PoolEntry[]) => {
    const prev = pool;
    patchState((s) => ({ ...s, players: s.players.map((p) => (p.id === pid ? { ...p, pool: next } : p)) }));
    setBusy(true);
    try { await api("PUT", `/api/players/${encodeURIComponent(pid)}/pool`, { pool: next }); }
    catch (e) {
      patchState((s) => ({ ...s, players: s.players.map((p) => (p.id === pid ? { ...p, pool: prev } : p)) }));
      toast((e as Error).message, "err");
    } finally { setBusy(false); }
  };
  const add = () => {
    const c = canonChamp(champ.trim());
    if (!c) return;
    void save([...pool.filter((x) => x.champ.toLowerCase() !== c.toLowerCase()), { champ: c, tier }]);
    setChamp("");
  };

  /** Dépose `champ` dans la catégorie `t`, avant `before` (sinon à la fin). */
  const drop = (champ: string, t: PoolTier, before?: string) => {
    const k = metaKey(champ);
    const cur = pool.find((y) => metaKey(y.champ) === k);
    if (cur && cur.tier === t && !before) return;
    const rest = pool.filter((y) => metaKey(y.champ) !== k);
    const item: PoolEntry = { ...(cur || {}), champ: cur?.champ || champ, tier: t };
    const at = before ? rest.findIndex((y) => y.champ === before) : -1;
    void save(at < 0 ? [...rest, item] : [...rest.slice(0, at), item, ...rest.slice(at)]);
  };
  const dnd = useDrag(edit && !busy, drop);
  const move = (x: PoolEntry, d: number) => {
    const i = TIERS.findIndex((t) => t.k === x.tier) + d;
    if (i >= 0 && i < TIERS.length) drop(x.champ, TIERS[i].k);
  };

  return (
    <div className="pp-card pool" style={{ marginBottom: 14 }}>
      <div className="pool-top">
        <h2>Pool de champions</h2>
        {edit && <span className="mut small">Fais glisser un champion d’une colonne à l’autre{dnd.touch ? " (appui long)" : ""}.</span>}
      </div>
      <div className="pool-c">
        {TIERS.map((t) => {
          const l = pool.filter((x) => x.tier === t.k);
          return (
            <div key={t.k} className={"pool-t " + t.k + (dnd.over === t.k ? " over" : "")} data-tier={t.k}>
              <div className="pool-h"><b>{t.l}<span className="pool-cnt">{l.length}</span></b><span className="mut small">{t.d}</span></div>
              <ul>
                {l.map((x) => {
                  const o = st[x.champ], q = soloOf.get(metaKey(x.champ));
                  const label = `${x.champ} (${t.l})`;
                  return (
                    <li key={x.champ} data-champ={x.champ} className={"pool-tile" + (dnd.dragging === x.champ ? " gone" : "") + (edit ? " mv" : "")}
                      tabIndex={edit ? 0 : undefined} aria-label={edit ? `${label}. Flèches gauche et droite pour changer de catégorie.` : label}
                      onKeyDown={edit ? (e) => { if (e.key === "ArrowRight") { e.preventDefault(); move(x, 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); move(x, -1); } else if (e.key === "Delete") void save(pool.filter((y) => y.champ !== x.champ)); } : undefined}
                      {...dnd.handlers(x.champ)}>
                      <Badge c={x.champ} />
                      <span className="pool-n"><b>{x.champ}</b>
                        <small><i>Scrim</i>{o ? <>{o.n} · <em className={o.w / o.n >= 0.5 ? "g" : "r"}>{Math.round((100 * o.w) / o.n)} %</em></> : <span className="mut">–</span>}</small>
                        {R && <small><i>SoloQ</i>{q ? <>{q.n} · <em className={q.w / q.n >= 0.5 ? "g" : "r"}>{Math.round((100 * q.w) / q.n)} %</em></> : <span className="mut">–</span>}</small>}
                      </span>
                      {edit && <button type="button" className="pool-x" disabled={busy} aria-label={`Retirer ${x.champ}`} title="Retirer du pool"
                        onPointerDown={(e) => e.stopPropagation()} onClick={() => void save(pool.filter((y) => y.champ !== x.champ))}>✕</button>}
                    </li>
                  );
                })}
                {!l.length && <li className="pool-empty mut small">{edit ? "Glisse un champion ici" : "—"}</li>}
              </ul>
            </div>
          );
        })}
      </div>
      <RealPool pl={pl} pool={pool} solo={solo} R={R} edit={edit} busy={busy} dnd={dnd}
        onSet={(champ, t) => void save([...pool.filter((y) => metaKey(y.champ) !== metaKey(champ)), { champ, tier: t }])} />
      {edit && (
        <form className="pool-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <ChampInput value={champ} onChange={setChamp} placeholder="Ajouter un champion" />
          <select aria-label="Catégorie" value={tier} onChange={(e) => setTier(e.target.value as PoolTier)}>
            {TIERS.map((u) => <option key={u.k} value={u.k}>{u.l}</option>)}
          </select>
          <button type="submit" className="pri" disabled={busy || !champ.trim()}>Ajouter</button>
        </form>
      )}
      {dnd.ghost}
    </div>
  );
}

// ------------------------------------------------------------------ glisser-déposer
type Drag = ReturnType<typeof useDrag>;
interface DragSt { champ: string; x: number; y: number; id: number; touch: boolean; live: boolean; timer?: number }
/**
 * Glisser-déposer à la souris et au doigt (événements pointeur, pas le drag HTML qui ne marche pas au téléphone).
 * Au doigt, il faut un appui long pour attraper la tuile : un glissement rapide fait défiler la page.
 */
function useDrag(on: boolean, onDrop: (champ: string, tier: PoolTier, before?: string) => void) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState<PoolTier | null>(null);
  const st = useRef<DragSt | null>(null);
  const [touch] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
  const target = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const col = el?.closest<HTMLElement>("[data-tier]");
    const tile = el?.closest<HTMLElement>("[data-champ]");
    return { tier: (col?.dataset.tier as PoolTier | undefined) || null, before: col && tile && col.contains(tile) ? tile.dataset.champ : undefined };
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
  };
  const ghost = dragging && pos ? <div className="pool-ghost" style={{ left: pos.x, top: pos.y }}><Badge c={dragging} /><b>{dragging}</b></div> : null;
  return { dragging, over, ghost, handlers, touch };
}

// ------------------------------------------------------------------ pool réel (soloQ)
const DAY = 864e5;
const ago = (t?: number) => {
  if (!t) return "";
  const d = Math.floor((Date.now() - t) / DAY);
  return d <= 0 ? "aujourd'hui" : d === 1 ? "hier" : `il y a ${d} j`;
};
/** Il y a combien de temps, à la minute près (pour « lu chez Riot … »). */
const since = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : ago(t);
};
const soloLine = (c?: ChampStat) => c ? `${c.n} game${c.n > 1 ? "s" : ""} · ${Math.round((100 * c.w) / c.n)} %${c.last ? ` · ${ago(c.last)}` : ""}` : "pas joué en 3 mois";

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

const TIER_L: Record<PoolTier, string> = { confort: "confort", apprentissage: "en apprentissage", eviter: "à éviter" };

function RealPool({ pl, pool, solo, R, edit, busy, dnd, onSet }: {
  pl: { name: string; role: string; riotId: string }; pool: PoolEntry[]; solo: Solo; R: ReturnType<typeof atRole> | null;
  edit: boolean; busy: boolean; dnd: Drag; onSet: (champ: string, t: PoolTier) => void;
}) {
  useTick();
  if (!pl.riotId || solo.state === "off") return null;
  const head = <h3 className="pool-rh">Pool réel en soloQ <span className="mut small">· 3 derniers mois, au poste {pl.role}</span></h3>;
  if (solo.state === "idle" || (solo.state === "loading" && !solo.prog)) return <div className="pool-r">{head}<SkTiles n={8} label="Lecture des parties" /></div>;
  if (solo.state === "err") return <div className="pool-r">{head}<p className="mut small">SoloQ indisponible : {solo.msg}</p></div>;
  if (solo.state !== "done" || !R || !solo.profile) {
    const p = solo.prog;
    return (
      <div className="pool-r">
        {head}
        {solo.state === "loading" && p ? (
          <div className="prep-pg" role="status" aria-live="polite">
            <div className="prep-bar"><i style={{ width: `${Math.round((100 * p.done) / Math.max(1, p.total))}%` }} /></div>
            <span className="mut small">
              {progText(p)} · continue même si tu fermes l’appli
              {" "}<button type="button" className="lnk" onClick={solo.stop}>Arrêter</button>
            </span>
          </div>
        ) : (
          <p className="mut small">
            Ses parties soloQ ne sont pas encore lues{solo.eta && solo.eta >= 60 ? ` (environ ${Math.round(solo.eta / 60)} min la première fois, quelques secondes ensuite)` : ""}.{" "}
            <button type="button" className="pri pool-go" onClick={solo.run}>Lire ses parties soloQ</button>
          </p>
        )}
      </div>
    );
  }
  const tierOf = new Map(pool.map((x) => [metaKey(x.champ), x.tier]));
  const rows = R.champs.map((c) => ({ c, name: champById(c.c), wr: c.w / c.n, tier: tierOf.get(metaKey(champById(c.c))) }));
  // Conseils : le pool déclaré face à ce qu'il joue (et gagne) vraiment.
  const tips: { champ: string; text: string; to?: PoolTier; act?: string }[] = [];
  for (const r of rows) {
    if (!r.tier && r.c.n >= 8 && r.wr >= 0.55) tips.push({ champ: r.name, text: `${r.c.n} games à ${Math.round(r.wr * 100)} % en soloQ, absent du pool`, to: "confort", act: "Ajouter en confort" });
    else if (r.tier === "apprentissage" && r.c.n >= 10 && r.wr >= 0.55) tips.push({ champ: r.name, text: `en apprentissage, mais ${r.c.n} games à ${Math.round(r.wr * 100)} %`, to: "confort", act: "Passer en confort" });
    else if (r.tier === "confort" && r.c.n >= 8 && r.wr < 0.42) tips.push({ champ: r.name, text: `en confort, mais ${Math.round(r.wr * 100)} % sur ${r.c.n} games`, to: "apprentissage", act: "Passer en apprentissage" });
    else if (r.tier === "eviter" && r.c.n >= 8 && r.wr >= 0.55) tips.push({ champ: r.name, text: `à éviter, mais ${r.c.n} games à ${Math.round(r.wr * 100)} %`, to: "apprentissage", act: "Passer en apprentissage" });
  }
  // Champions confort qu'il ne joue plus.
  const played = new Map(rows.map((r) => [metaKey(r.name), r.c]));
  const stale = pool.filter((x) => x.tier === "confort").map((x) => ({ x, c: played.get(metaKey(x.champ)) }))
    .filter(({ c }) => !c || !c.last || Date.now() - c.last > 21 * DAY);
  const accounts = solo.profile.accounts?.length || 1;
  return (
    <div className="pool-r">
      {head}
      <p className="mut small pool-up">
        <span>
          {R.games} games {pl.role}{R.games ? ` · ${Math.round((100 * R.wins) / R.games)} % de victoires` : ""}
          {accounts > 1 ? ` · ${accounts} comptes additionnés` : ""}
          {solo.profile.at ? ` · lu chez Riot ${since(solo.profile.at)}` : ""}
        </span>
        <button type="button" className="pool-upb" onClick={solo.update} title="Relire chez Riot les dernières parties, le rang et l’icône">{SYNC_IC}Mettre à jour</button>
      </p>
      {rows.length ? (
        <ol className="prep-ch pool-rc">
          {rows.slice(0, 24).map((r) => {
            const label = `${r.name} : ${soloLine(r.c)}${r.tier ? ` · ${TIER_L[r.tier]} dans le pool` : " · pas dans le pool"}`;
            return (
              <li key={r.c.c} className={(r.tier ? "t-" + r.tier : "") + (edit ? " mv" : "")} title={label} aria-label={label} {...dnd.handlers(r.name)}>
                <Badge c={r.name} />
                <small>{r.c.n}<i> · {Math.round(r.wr * 100)}%</i></small>
              </li>
            );
          })}
        </ol>
      ) : <p className="mut small">Aucune game {pl.role} sur les 3 derniers mois.</p>}
      {(stale.length > 0 || tips.length > 0) && (
        <ul className="pool-tips">
          {stale.map(({ x, c }) => (
            <li key={"s" + x.champ} className="warn"><Badge c={x.champ} /><span><b>{x.champ}</b> (confort) : {c?.last ? `pas joué en soloQ depuis ${Math.floor((Date.now() - c.last) / DAY)} jours` : "pas joué en soloQ depuis 3 mois"}</span></li>
          ))}
          {tips.slice(0, 6).map((t) => (
            <li key={"t" + t.champ}><Badge c={t.champ} /><span><b>{t.champ}</b> : {t.text}</span>
              {edit && t.to && <button type="button" className="lnk" disabled={busy} onClick={() => onSet(t.champ, t.to!)}>{t.act}</button>}
            </li>
          ))}
        </ul>
      )}
      <p className="mut small pool-lg">Contour : <span className="pool-k confort" /> confort · <span className="pool-k apprentissage" /> apprentissage · <span className="pool-k eviter" /> à éviter · sans contour : pas dans le pool.{edit ? " Glisse un champion dans une colonne du pool pour l’y ajouter." : ""}</p>
    </div>
  );
}
