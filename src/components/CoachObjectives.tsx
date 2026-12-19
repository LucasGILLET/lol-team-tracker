/**
 * Objectifs du moment : ce que le coach demande de travailler, à l'équipe et à chaque joueur.
 * Le coach les fixe, les marque atteints ou les abandonne ; tout le monde les voit (profil du joueur).
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { useApp } from "../lib/ctx";
import { api } from "../lib/api";
import { fd, isoD, plural } from "../lib/format";
import { currentChampGoal } from "../lib/coach";
import type { Objective, Player } from "../lib/types";
import { ChampGoalLine, PlayerChampGoal } from "./ChampGoals";
import { RoleIcon } from "./icons";
import { NavIcon } from "./MobileNav";

const byTarget = (list: Objective[], t: string) => list.filter((o) => o.target === t);

/** Enregistrement (création, modification, changement d'état) avec mise à jour immédiate de l'écran. */
function useObjActions() {
  const { patchState, toast } = useApp();
  const put = async (o: Omit<Objective, "id" | "createdAt" | "closedAt"> & Partial<Objective>) => {
    try {
      const r = await api<{ id: string }>("PUT", "/api/objectives", { id: o.id, target: o.target, text: o.text, status: o.status });
      const today = isoD(new Date());
      patchState((s) => {
        const cur = s.objectives || [];
        const old = cur.find((x) => x.id === r.id);
        const n: Objective = { id: r.id, target: o.target, text: o.text, status: o.status, createdAt: old?.createdAt || today,
          closedAt: o.status === "active" ? "" : old && old.status !== "active" ? old.closedAt : today };
        return { ...s, objectives: old ? cur.map((x) => (x.id === r.id ? n : x)) : [...cur, n] };
      });
      return true;
    } catch (e) { toast((e as Error).message, "err"); return false; }
  };
  const del = async (o: Objective) => {
    try {
      await api("DELETE", `/api/objectives/${encodeURIComponent(o.id)}`);
      patchState((s) => ({ ...s, objectives: (s.objectives || []).filter((x) => x.id !== o.id) }));
    } catch (e) { toast((e as Error).message, "err"); }
  };
  return { put, del };
}

// ------------------------------------------------------------------ onglet Coach › Objectifs
export function ObjectivesBoard({ after }: { after?: ReactNode }) {
  const { S, roster } = useApp();
  const all = S.objectives || [];
  const active = all.filter((o) => o.status === "active");
  const closed = all.filter((o) => o.status !== "active").sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const nameOf = (t: string) => (t === "team" ? "Équipe" : S.players.find((p) => p.id === t)?.name || "Ancien joueur");
  return (
    <>
      <p className="mut oj-i">Ce que tu demandes de travailler en ce moment, à l’équipe et à chaque joueur. Chaque joueur voit les siens et ceux de l’équipe sur son profil.</p>
      <Panel target="team" title="Équipe" icon={<NavIcon tab="home" />} list={byTarget(active, "team")} wide />
      {/* Les joueurs côte à côte, une colonne chacun (dans l'ordre des postes), pour comparer d'un coup d'œil. */}
      <div className="oj-grid" style={{ "--n": Math.min(6, Math.max(1, roster.length)) } as CSSProperties}>
        {roster.map((p) => <Panel key={p.id} target={p.id} title={p.name} icon={<RoleIcon role={p.role} />} list={byTarget(active, p.id)} player={p} />)}
      </div>
      {closed.length > 0 && (
        <section className="card oj-hist">
          <h2>Historique <small className="mut">60 derniers jours</small></h2>
          <ul>{closed.map((o) => <Closed key={o.id} o={o} who={nameOf(o.target)} />)}</ul>
        </section>
      )}
      {after}
    </>
  );
}

function Panel({ target, title, icon, list, wide, player }: { target: string; title: string; icon: ReactNode; list: Objective[]; wide?: boolean; player?: Player }) {
  const { put } = useObjActions();
  const [txt, setTxt] = useState("");
  const add = async () => { const t = txt.trim(); if (t && (await put({ target, text: t, status: "active" }))) setTxt(""); };
  return (
    <section className={`card oj-p${wide ? " wide" : ""}`}>
      <div className="oj-ph"><span className="oj-ic">{icon}</span><h3>{title}</h3><span className="mut small">{list.length ? plural(list.length, "objectif") : "Aucun objectif"}</span></div>
      {list.length > 0 && <ul className="oj-list">{list.map((o) => <Item key={o.id} o={o} />)}</ul>}
      <form className="oj-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input value={txt} onChange={(e) => setTxt(e.target.value)} maxLength={300}
          placeholder={target === "team" ? "Ex. : jouer autour des drakes, mieux préparer les drafts" : "Ex. : moins mourir avant 10 min"}
          title={target === "team" ? undefined : "Ex. : moins mourir avant 10 min"}
          aria-label={`Nouvel objectif pour ${title}`} />
        {wide ? <button type="submit" disabled={!txt.trim()}>Ajouter</button>
          : <button type="submit" className="oj-plus" disabled={!txt.trim()} title="Ajouter" aria-label={`Ajouter l’objectif pour ${title}`}>+</button>}
      </form>
      {player && <ChampGoalLine player={player} />}
    </section>
  );
}

function Item({ o }: { o: Objective }) {
  const { put } = useObjActions();
  const [edit, setEdit] = useState<string | null>(null);
  const save = async () => { const t = (edit || "").trim(); if (!t || t === o.text || (await put({ ...o, text: t }))) setEdit(null); };
  return (
    <li className="oj-it">
      {edit != null ? (
        <form className="oj-ed" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input autoFocus value={edit} maxLength={300} onChange={(e) => setEdit(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setEdit(null); }} aria-label="Modifier l’objectif" />
          <button type="submit" className="pri">OK</button>
        </form>
      ) : (
        <>
          <button type="button" className="oj-t" title="Modifier" onClick={() => setEdit(o.text)}><b>{o.text}</b><small className="mut">depuis le {fd(o.createdAt)}</small></button>
          <span className="oj-a">
            <button type="button" className="oj-ok" title="Atteint" aria-label={`Marquer « ${o.text} » comme atteint`} onClick={() => void put({ ...o, status: "done" })}>✓</button>
            <button type="button" className="oj-x" title="Abandonner" aria-label={`Abandonner « ${o.text} »`} onClick={() => void put({ ...o, status: "dropped" })}>✕</button>
          </span>
        </>
      )}
    </li>
  );
}

function Closed({ o, who }: { o: Objective; who: string }) {
  const { put, del } = useObjActions();
  return (
    <li className={`oj-c ${o.status}`}>
      <i aria-hidden="true">{o.status === "done" ? "✓" : "✕"}</i>
      <span><b>{o.text}</b><small className="mut">{who} · {o.status === "done" ? "atteint" : "abandonné"} le {fd(o.closedAt)}</small></span>
      <button type="button" className="lnk" onClick={() => void put({ ...o, status: "active" })}>Remettre en cours</button>
      <button type="button" className="lnk oj-del" onClick={() => void del(o)} aria-label={`Supprimer « ${o.text} »`}>Supprimer</button>
    </li>
  );
}

// ------------------------------------------------------------------ résumé (tableau de bord)
export function ObjectivesMini({ onManage }: { onManage: () => void }) {
  const { S, roster } = useApp();
  const active = (S.objectives || []).filter((o) => o.status === "active");
  const groups = [{ id: "team", name: "Équipe", role: "" }, ...roster.map((p) => ({ id: p.id, name: p.name, role: p.role }))]
    .map((g) => ({ ...g, list: byTarget(active, g.id) }));
  const none = groups.filter((g) => !g.list.length && g.id !== "team");
  return (
    <section className="card co-card">
      <div className="co-h"><h2>Objectifs du moment</h2><button type="button" className="lnk" onClick={onManage}>Gérer ›</button></div>
      {!active.length ? (
        <div className="co-empty">
          <p className="mut">Aucun objectif en cours. Fixe ce que l’équipe et chaque joueur doivent travailler en ce moment : ils le verront sur leur profil.</p>
          <button type="button" className="pri" onClick={onManage}>Fixer des objectifs</button>
        </div>
      ) : (
        <>
          <ul className="oj-mini">
            {groups.filter((g) => g.list.length).map((g) => (
              <li key={g.id}>
                <span className="oj-who">{g.role ? <RoleIcon role={g.role} /> : <NavIcon tab="home" />}<b>{g.name}</b></span>
                <ul>{g.list.map((o) => <li key={o.id}>{o.text}</li>)}</ul>
              </li>
            ))}
          </ul>
          {none.length > 0 && <p className="mut small oj-none">Sans objectif : {none.map((g) => g.name).join(", ")}</p>}
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ profil d'un joueur (lecture)
export function PlayerObjectives({ pid }: { pid: string }) {
  const { S } = useApp();
  const active = (S.objectives || []).filter((o) => o.status === "active");
  const mine = byTarget(active, pid), team = byTarget(active, "team");
  const champs = currentChampGoal(S, pid);
  if (!mine.length && !team.length && !champs) return null;
  return (
    <section className="pp-card oj-pl">
      <h2>Objectifs du moment</h2>
      <div className="oj-pl-g">
        {champs && <PlayerChampGoal goal={champs} />}
        {mine.length > 0 && <div><span className="oj-k">Personnels</span><ul>{mine.map((o) => <li key={o.id}>{o.text}</li>)}</ul></div>}
        {team.length > 0 && <div><span className="oj-k">Équipe</span><ul>{team.map((o) => <li key={o.id}>{o.text}</li>)}</ul></div>}
      </div>
    </section>
  );
}
