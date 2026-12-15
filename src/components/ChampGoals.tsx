/**
 * Objectif « champions à jouer cette semaine » : le coach choisit pour un joueur des champions et un nombre de games
 * à atteindre sur chacun (lundi → dimanche). Progression comptée sur toutes les parties classées et normales de tous
 * ses comptes Riot, lues à part (/api/champ-goals/progress) : ces parties ne servent qu'ici, jamais dans les stats.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useApp } from "../lib/ctx";
import { api } from "../lib/api";
import { canonChamp, norm, useDD } from "../lib/dd";
import { plural } from "../lib/format";
import { CHAMP_GOAL_N, champGoalProgress, currentChampGoal, weekOf, type ChampGoalRow, type WeekLiteGame } from "../lib/coach";
import type { ChampGoal, Player } from "../lib/types";
import { Badge } from "./Champ";
import { ChampInput } from "./ChampInput";
import { Modal } from "./Modal";
import { RoleIcon } from "./icons";
import { SkLines } from "./Skeleton";

// ------------------------------------------------------------------ parties de la semaine (partagées par toute la page)
interface Resp { games: Record<string, WeekLiteGame[]>; pending: boolean; wait: number; at: number; error?: string }
interface Store { data?: Resp; key: string; t: number; busy: boolean; err?: string }
let store: Store = { key: "", t: 0, busy: false };
const subs = new Set<() => void>();
const set = (p: Partial<Store>) => { store = { ...store, ...p }; subs.forEach((f) => f()); };
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
let running = false;

/** Lit les parties ; tant que le serveur n'a pas tout lu chez Riot (quota), on redemande la suite (8 fois au plus). */
async function fetchWeek(key: string, refresh: boolean) {
  if (running) return;
  running = true;
  set({ busy: true, err: undefined });
  try {
    for (let i = 0; i < 8; i++) {
      const r = await api<Resp>("GET", `/api/champ-goals/progress${refresh && i === 0 ? "?refresh=1" : ""}`);
      set({ data: r, key, t: Date.now(), err: r.error });
      if (!r.pending) break;
      await sleep(Math.min(30, Math.max(3, r.wait || 0)) * 1000);
    }
  } catch (e) {
    set({ err: (e as Error).message, key, t: Date.now() });
  } finally { running = false; set({ busy: false }); }
}

/** Parties de la semaine des joueurs qui ont un objectif (relues si les objectifs changent ou après 2 min). */
function useWeekGames() {
  const { S } = useApp();
  const st = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => store);
  const now = Date.now();
  const key = (S.champGoals || []).filter((g) => g.start <= now && now < g.start + 7 * 864e5 && g.champs.length)
    .map((g) => `${g.pid}:${g.start}`).sort().join(",");
  useEffect(() => {
    if (key && (store.key !== key || Date.now() - store.t > 120e3)) void fetchWeek(key, false);
  }, [key]);
  return { ...st, fresh: st.key === key, refresh: () => void fetchWeek(key, true) };
}

// ------------------------------------------------------------------ affichage de la progression
const QTXT = (r: ChampGoalRow) => Object.entries(r.byQ).map(([q, n]) => `${q} : ${n}`).join(" · ");

function GoalRow({ r }: { r: ChampGoalRow }) {
  const pct = Math.min(100, Math.round((100 * r.have) / r.n));
  const name = canonChamp(r.c);
  return (
    <li className={`cg-r${r.done ? " done" : ""}`} title={r.have ? `${name} : ${QTXT(r)}` : `${name} : pas encore joué cette semaine`}>
      <Badge c={name} />
      <span className="cg-nm"><b>{name}</b><small>{r.done ? "Atteint" : `encore ${plural(r.n - r.have, "game")}`}</small></span>
      <span className="cg-bar" role="progressbar" aria-valuemin={0} aria-valuemax={r.n} aria-valuenow={Math.min(r.have, r.n)} aria-label={`${name} : ${r.have} sur ${r.n}`}>
        <i style={{ width: pct + "%" }} />
      </span>
      <span className="cg-ct"><b>{r.have}</b>/{r.n}</span>
      <i className="cg-ok" aria-hidden="true">{r.done ? "✓" : ""}</i>
    </li>
  );
}

/** Progression d'un joueur (liste des champions). `games` absent : pas encore lu. */
function Progress({ goal, games }: { goal: ChampGoal; games?: WeekLiteGame[] }) {
  if (!games) return <SkLines n={goal.champs.length} label="Lecture des parties" />;
  const pr = champGoalProgress(goal, games);
  return <ul className="cg-l">{pr.rows.map((r) => <GoalRow key={r.c} r={r} />)}</ul>;
}

const dayTxt = (t: number) => new Date(t).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const weekTxt = () => { const w = weekOf(); return `du ${dayTxt(w.start)} au ${dayTxt(w.end - 864e5)}`; };

// ------------------------------------------------------------------ Espace coach › Suivi des joueurs
export function ChampWeekBoard() {
  const { S, roster } = useApp();
  const wk = useWeekGames();
  const [edit, setEdit] = useState<Player | null>(null);
  const withGoal = roster.map((p) => ({ p, g: currentChampGoal(S, p.id) })).filter((x): x is { p: Player; g: ChampGoal } => !!x.g);
  const without = roster.filter((p) => !withGoal.some((x) => x.p.id === p.id));
  return (
    <section className="card co-card cg">
      <div className="co-h">
        <h2>Champions de la semaine</h2>
        <span className="mut small">{weekTxt()}</span>
        {withGoal.length > 0 && <button type="button" className="upb" disabled={wk.busy} onClick={wk.refresh}>{wk.busy ? "Lecture chez Riot…" : "Mettre à jour"}</button>}
      </div>
      {!withGoal.length ? (
        <p className="mut cg-i">Aucun objectif cette semaine. Choisis les champions qu’un joueur doit jouer et combien de games : ses parties classées et normales comptent, sur tous ses comptes.</p>
      ) : (
        <div className="cg-grid">
          {withGoal.map(({ p, g }) => {
            const games = wk.fresh ? wk.data?.games[p.id] : undefined;
            const pr = games && champGoalProgress(g, games);
            return (
              <div key={p.id} className={`cg-p${pr?.all ? " all" : ""}`}>
                <div className="cg-ph">
                  <RoleIcon role={p.role} /><b>{p.name}</b>
                  {pr && <span className={`cg-s${pr.all ? " ok" : ""}`}>{pr.all ? "Tout atteint" : `${pr.done}/${pr.total} atteint${pr.done > 1 ? "s" : ""}`}</span>}
                  <button type="button" className="lnk" onClick={() => setEdit(p)}>Modifier</button>
                </div>
                {!p.riotId ? <p className="mut small">Pas de compte Riot : ajoute-le dans l’effectif pour compter ses parties.</p>
                  : <Progress goal={g} games={games ?? (wk.err && !wk.busy ? [] : undefined)} />}
              </div>
            );
          })}
        </div>
      )}
      {without.length > 0 && (
        <div className="cg-add">
          <span className="mut small">{withGoal.length ? "Fixer aussi pour" : "Fixer pour"}</span>
          {without.map((p) => <button key={p.id} type="button" onClick={() => setEdit(p)}><RoleIcon role={p.role} />{p.name}</button>)}
        </div>
      )}
      {wk.err && <p className="small cg-err" role="alert">{wk.err}</p>}
      {wk.busy && wk.data?.pending && <p className="mut small" role="status">Lecture des parties chez Riot, ça peut prendre une minute…</p>}
      <p className="mut small co-foot">
        Compte les parties classées (solo/duo, flex) et normales (draft, blind, partie rapide, Swiftplay, Clash) de tous les comptes du joueur,
        du lundi au dimanche. Pas d’ARAM, d’Arena ni de parties contre l’IA. Ces parties ne servent qu’à cet objectif : elles n’entrent pas dans les stats.
      </p>
      {edit && <ChampGoalEditor player={edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

// ------------------------------------------------------------------ Espace coach › Objectifs (ligne dans le panneau d'un joueur)
export function ChampGoalLine({ player }: { player: Player }) {
  const { S } = useApp();
  const [edit, setEdit] = useState(false);
  const g = currentChampGoal(S, player.id);
  return (
    <div className="cg-line">
      <span className="oj-k">Champions de la semaine</span>
      {g ? (
        <ul>{g.champs.map((c) => <li key={c.c} title={`${canonChamp(c.c)} : ${plural(c.n, "game")}`}><Badge c={canonChamp(c.c)} /><small>×{c.n}</small></li>)}</ul>
      ) : <span className="mut small">Aucun</span>}
      <button type="button" className="lnk" onClick={() => setEdit(true)}>{g ? "Modifier" : "Fixer"}</button>
      {edit && <ChampGoalEditor player={player} onClose={() => setEdit(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ profil d'un joueur (lecture)
export function PlayerChampGoal({ goal }: { goal: ChampGoal }) {
  const wk = useWeekGames();
  const games = wk.fresh ? wk.data?.games[goal.pid] : undefined;
  const pr = games && champGoalProgress(goal, games);
  return (
    <div className="cg-pl">
      <span className="oj-k">Champions de la semaine{pr ? ` · ${pr.all ? "tout atteint" : `${pr.done}/${pr.total} atteint${pr.done > 1 ? "s" : ""}`}` : ""}</span>
      <Progress goal={goal} games={games ?? (wk.err && !wk.busy ? [] : undefined)} />
      <small className="mut">Parties classées et normales, tous comptes · semaine {weekTxt()}</small>
    </div>
  );
}

// ------------------------------------------------------------------ édition (staff)
type Row = { k: number; c: string; n: number };
let rowK = 0;
const row = (x: { c: string; n: number }): Row => ({ k: ++rowK, c: x.c, n: x.n });

export function ChampGoalEditor({ player, onClose }: { player: Player; onClose: () => void }) {
  const { S, patchState, toast } = useApp();
  const dd = useDD();
  const wk = weekOf();
  const cur = (S.champGoals || []).find((g) => g.pid === player.id && g.week === wk.week);
  const prev = (S.champGoals || []).filter((g) => g.pid === player.id && g.week < wk.week && g.champs.length).sort((a, b) => b.week.localeCompare(a.week))[0];
  const [list, setList] = useState<Row[]>(() => (cur?.champs || [{ c: "", n: CHAMP_GOAL_N }]).map(row));
  const [busy, setBusy] = useState(false);
  const known = (c: string) => dd.names.find((x) => norm(x) === norm(c));
  const filled = list.filter((x) => x.c.trim());
  const unknown = filled.find((x) => !known(x.c));
  const keys = filled.map((x) => norm(x.c));
  const err = unknown ? `Champion inconnu : « ${unknown.c} ».` : new Set(keys).size !== keys.length ? "Un champion est en double."
    : filled.some((x) => !(x.n >= 1 && x.n <= 30)) ? "Entre 1 et 30 games par champion." : "";
  const upd = (k: number, p: Partial<Row>) => setList(list.map((x) => (x.k === k ? { ...x, ...p } : x)));

  const save = async (champs: { c: string; n: number }[]) => {
    setBusy(true);
    try {
      const r = await api<{ champs: { c: string; n: number }[] }>("PUT", "/api/champ-goals", { pid: player.id, week: wk.week, start: wk.start, champs });
      patchState((s) => {
        const rest = (s.champGoals || []).filter((g) => !(g.pid === player.id && g.week === wk.week));
        return { ...s, champGoals: r.champs.length ? [...rest, { pid: player.id, week: wk.week, start: wk.start, champs: r.champs }] : rest };
      });
      toast(r.champs.length ? "Objectif enregistré" : "Objectif retiré", "ok");
      onClose();
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };

  return (
    <Modal label={`Champions de la semaine pour ${player.name}`} onClose={onClose}>
      <form className="co-fs cg-ed" onSubmit={(e) => { e.preventDefault(); if (!err && filled.length) void save(filled.map((x) => ({ c: known(x.c)!, n: x.n }))); }}>
        <h2>Champions de la semaine · {player.name}</h2>
        <p className="mut small">Semaine {weekTxt()} : chaque partie classée ou normale sur ces champions compte, sur tous ses comptes Riot.</p>
        <ul className="cg-ed-l">
          {list.map((x) => (
            <li key={x.k}>
              <ChampInput value={x.c} onChange={(v) => upd(x.k, { c: v })} placeholder="Champion" />
              <label><input type="number" inputMode="numeric" min={1} max={30} value={x.n} aria-label="Games à jouer"
                onChange={(e) => upd(x.k, { n: Math.round(Number(e.target.value) || 0) })} /><span className="mut small">games</span></label>
              <button type="button" className="oj-x" aria-label="Retirer ce champion" title="Retirer" onClick={() => setList(list.filter((y) => y.k !== x.k))}>✕</button>
            </li>
          ))}
        </ul>
        <div className="cg-ed-more">
          {list.length < 8 && <button type="button" className="lnk" onClick={() => setList([...list, row({ c: "", n: CHAMP_GOAL_N })])}>+ Ajouter un champion</button>}
          {!cur && prev && <button type="button" className="lnk" onClick={() => setList(prev.champs.map(row))}>Reprendre la semaine dernière</button>}
        </div>
        {err && <p className="co-fs-err" role="alert">{err}</p>}
        <div className="co-fs-a">
          {cur ? <button type="button" className="lnk oj-del" disabled={busy} onClick={() => void save([])}>Retirer l’objectif</button> : null}
          <span />
          <button type="button" onClick={onClose}>Annuler</button>
          <button type="submit" className="pri" disabled={!!err || !filled.length || busy}>Enregistrer</button>
        </div>
      </form>
    </Modal>
  );
}
