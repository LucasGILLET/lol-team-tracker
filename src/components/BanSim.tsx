/**
 * Espace coach › Pools et bans : simulateur de bans. On pose les 5 bans adverses (à la main ou en un clic : bans habituels
 * contre nous, bans d'un adversaire planifié, bans de la méta pro), plus autant de champions qu'on veut en fearless
 * (déjà joués dans la série), et on voit à chaque poste ce qui reste en S, A, B et C.
 * Un clic sur un champion le bannit ; un double-clic le met en avant (l'inverse : le pick qu'on veut garder).
 * Chaque poste ouvre l'éditeur du pool du joueur (même tier list que sur son profil).
 */
import "../styles/pools.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { canonChamp } from "../lib/dd";
import { fd } from "../lib/format";
import { metaKey, ROLE_LIST } from "../lib/prep";
import { afterBans, habitualBans, metaBans, oppBans, type RoleLeft } from "../lib/pool";
import type { PoolEntry } from "../lib/types";
import { Badge } from "./Champ";
import { ChampInput } from "./ChampInput";
import { RoleIcon } from "./icons";
import { Modal } from "./Modal";
import { PoolCard, useProMeta } from "./Pool";

const MAX_BANS = 5;

export function BanSim() {
  const { S, roster } = useApp();
  const pro = useProMeta();
  // Nos titulaires, dans l'ordre des postes.
  const players = useMemo(() => roster.filter((p) => ROLE_LIST.includes(p.role))
    .sort((a, b) => ROLE_LIST.indexOf(a.role) - ROLE_LIST.indexOf(b.role)), [roster]);
  const hab = useMemo(() => habitualBans(S), [S]);
  const today = new Date().toISOString().slice(0, 10);
  const opps = useMemo(() => {
    const seen = new Set<string>();
    return S.planned.filter((p) => p.date >= today && p.opp.trim()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
      .filter((p) => { const k = p.opp.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 3).map((p) => ({ p, bans: oppBans(S, p.opp) }));
  }, [S, today]);
  const presets: { k: string; l: string; bans: string[]; why: string }[] = [
    { k: "habit", l: "Bans habituels contre nous", bans: hab.list.slice(0, MAX_BANS).map((x) => x.c),
      why: hab.games ? `Les plus bannis contre nous (${hab.games} games avec bans saisis)` : "Aucun ban adverse saisi pour l’instant (drafts ou import)" },
    ...opps.map(({ p, bans }) => ({ k: "opp:" + p.id, l: `Bans de ${p.opp}`, bans: bans.list.slice(0, MAX_BANS).map((x) => x.c),
      why: bans.games ? `Leurs bans contre nous sur ${bans.games} game${bans.games > 1 ? "s" : ""} · ${p.kind === "tournoi" ? "match" : "scrim"} du ${fd(p.date)}` : `Pas encore de game contre ${p.opp} avec des bans saisis` })),
    { k: "meta", l: "Top 5 bans méta pro", bans: metaBans(pro).map((x) => x.c),
      why: pro ? `Les plus bannis en pro (${pro.games} games récentes)` : pro === null ? "Méta pro indisponible" : "Lecture de la méta pro…" },
  ];
  const [preset, setPreset] = useState<string | null>(null);
  const [bans, setBans] = useState<string[] | null>(null);
  // Au départ : aucun ban ; les boutons en un clic les posent.
  const cur = bans ?? [];
  const curPreset = bans ? preset : null;
  const isBanned = (c: string) => cur.some((b) => metaKey(b) === metaKey(c));
  // Pas de limite : au-delà des 5 bans, ce sont les champions déjà joués (fearless).
  // Mises à jour à partir de la liste la plus récente (plusieurs clics rapides s'additionnent).
  const same = (a: string, b: string) => metaKey(a) === metaKey(b);
  const toggle = (c: string) => {
    setPreset(null);
    setBans((l) => { const x = l ?? []; return x.some((b) => same(b, c)) ? x.filter((b) => !same(b, c)) : [...x, c]; });
    setPicks((l) => l.filter((x) => !same(x, c)));
  };
  // Champions mis en avant (l'inverse d'un ban), au double-clic.
  const [picks, setPicks] = useState<string[]>([]);
  const isPicked = (c: string) => picks.some((x) => same(x, c));
  const togglePick = (c: string) => {
    if (isBanned(c)) { setPreset(null); setBans((l) => (l ?? []).filter((b) => !same(b, c))); }
    setPicks((l) => (l.some((x) => same(x, c)) ? l.filter((x) => !same(x, c)) : [...l, c]));
  };
  const [add, setAdd] = useState("");
  const [edit, setEdit] = useState<string | null>(null);

  const left = useMemo(() => afterBans(players, cur), [players, cur]);
  const editP = players.find((p) => p.id === edit) || S.players.find((p) => p.id === edit);

  if (!players.length) return <section className="card"><p className="mut">Aucun joueur actif avec un poste : renseigne l’équipe pour simuler des bans.</p></section>;

  return (
    <div className="bs">
      <div className="bs-main">
        <section className="pp-card">
          <div className="bs-bans">
            <h2>Simulateur de bans</h2>
            <div className="bs-slots" aria-label="Bans adverses">
              <b>Bans adverses</b>
              {Array.from({ length: MAX_BANS }, (_, i) => {
                const c = cur[i];
                return c ? (
                  <button key={i} type="button" className="bs-sl on" title={`${c} (cliquer pour le retirer)`} aria-label={`Retirer le ban ${c}`} onClick={() => toggle(c)}><Badge c={c} /></button>
                ) : <span key={i} className="bs-sl" aria-hidden="true" />;
              })}
              {cur.length > MAX_BANS && <b className="bs-fl">Fearless</b>}
              {cur.slice(MAX_BANS).map((c) => (
                <button key={c} type="button" className="bs-sl on" title={`${c} (cliquer pour le retirer)`} aria-label={`Retirer ${c}`} onClick={() => toggle(c)}><Badge c={c} /></button>
              ))}
            </div>
            <form className="bs-add" onSubmit={(e) => { e.preventDefault(); const c = canonChamp(add.trim()); if (c && !isBanned(c)) toggle(c); setAdd(""); }}>
              <ChampInput value={add} onChange={setAdd} placeholder="Bannir un champion" />
              <button type="submit" disabled={!add.trim()}>Bannir</button>
            </form>
          </div>
          <div className="bs-quick" role="group" aria-label="Bans en un clic">
            {presets.map((p) => (
              <button key={p.k} type="button" className={curPreset === p.k ? "on" : ""} disabled={!p.bans.length} title={p.why}
                onClick={() => { setPreset(p.k); setBans(p.bans); }}>{p.l}</button>
            ))}
            <button type="button" disabled={!cur.length && !picks.length} onClick={() => { setPreset(null); setBans([]); setPicks([]); }}>Vider</button>
          </div>
          <div className="bs-roles">
            {left.map((r) => <RoleCard key={r.pid} r={r} isBanned={isBanned} isPicked={isPicked} onBan={toggle} onPick={togglePick} onEdit={() => setEdit(r.pid)} />)}
          </div>
          <div className="bs-legend">
            <span>S : signature · A : confort · B : jouable · C : apprentissage. La jauge compte les S et A encore disponibles. Clic : bannir · double-clic : mettre en avant.</span>
          </div>
        </section>
      </div>
      {editP && (
        <Modal className="ptm" label={`Pool de ${editP.name}`} onClose={() => setEdit(null)}>
          <h2 className="ptm-h">Pool de {editP.name} <small className="mut">· {editP.role} · même éditeur que sur son profil</small></h2>
          <PoolCard pid={editP.id} />
        </Modal>
      )}
    </div>
  );
}

function RoleCard({ r, isBanned, isPicked, onBan, onPick, onEdit }: {
  r: RoleLeft; isBanned: (c: string) => boolean; isPicked: (c: string) => boolean; onBan: (c: string) => void; onPick: (c: string) => void; onEdit: () => void;
}) {
  // Le clic simple attend un instant : s'il devient un double-clic, on met en avant au lieu de bannir.
  // Une attente par champion : un double-clic sur l'un n'annule pas le clic simple fait juste avant sur un autre.
  const timers = useRef(new Map<string, number>());
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const wait = (c: string, fn?: () => void) => {
    window.clearTimeout(timers.current.get(c));
    timers.current.delete(c);
    if (fn) timers.current.set(c, window.setTimeout(() => { timers.current.delete(c); fn(); }, 230));
  };
  const ch = (e: PoolEntry) => {
    const out = isBanned(e.champ), pk = isPicked(e.champ);
    const label = `${e.champ} (${e.tier})${out ? ", banni" : pk ? ", mis en avant" : ""} : clic pour ${out ? "le rendre" : "le bannir"}, double-clic pour ${pk ? "ne plus le mettre en avant" : "le mettre en avant"}`;
    return (
      <button key={e.champ} type="button" className={"bs-ch" + (out ? " out" : "") + (pk ? " pk" : "")} title={label} aria-label={label} aria-pressed={out}
        onClick={(ev) => { if (ev.detail <= 1) wait(e.champ, () => onBan(e.champ)); }}
        onDoubleClick={() => { wait(e.champ); onPick(e.champ); }}>
        <Badge c={e.champ} />
        <span>{e.champ}</span>
      </button>
    );
  };
  // Une section par niveau ; les cartes partagent les mêmes lignes (subgrid), donc S, A, B et C sont alignés d'un poste à l'autre.
  const grp = (t: "S" | "A" | "B" | "C", list: PoolEntry[]) => (
    <div className="bs-grp"><small>{t}</small>
      <div className="bs-cg">{list.length ? list.map(ch) : <span className="mut small">—</span>}</div>
    </div>
  );
  const st = r.safe.length ? r.status : "danger";
  return (
    <div className={`bs-rc ${st}`}>
      <div className="bs-rh">
        <b><RoleIcon role={r.role} />{r.role}</b>
        <span className="mut">{r.name}</span>
      </div>
      <div className="bs-meter" aria-label={`${r.safeLeft.length} champions sûrs restants`}>
        {Array.from({ length: 5 }, (_, i) => <i key={i} className={i < r.safeLeft.length ? "f" : ""} />)}
      </div>
      {grp("S", r.safe.filter((e) => e.tier === "S"))}
      {grp("A", r.safe.filter((e) => e.tier === "A"))}
      {grp("B", r.b)}
      {grp("C", r.c)}
      <button type="button" className="bs-edit" onClick={onEdit}>Modifier le pool</button>
    </div>
  );
}
