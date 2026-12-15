/**
 * Espace coach › Pools et bans : « Et s'ils bannissent… ». On pose jusqu'à 5 bans adverses (à la main ou en un clic :
 * bans habituels contre nous, bans d'un adversaire planifié, bans de la méta pro) et on voit, à chaque poste,
 * ce qui reste en S/A (blind sûr) et en B, les postes qui deviennent fragiles et les cibles de ban probables.
 * Chaque poste ouvre l'éditeur du pool du joueur (même tier list que sur son profil).
 */
import "../styles/pools.css";
import { useMemo, useState } from "react";
import { useApp } from "../lib/ctx";
import { canonChamp } from "../lib/dd";
import { fd } from "../lib/format";
import { metaKey, ROLE_LIST } from "../lib/prep";
import { afterBans, banPlan, banTargets, habitualBans, metaBans, mostBannedSafe, oppBans, type RoleLeft } from "../lib/pool";
import type { PoolEntry } from "../lib/types";
import { Badge } from "./Champ";
import { ChampInput } from "./ChampInput";
import { RoleIcon } from "./icons";
import { Modal } from "./Modal";
import { PoolCard, useProMeta } from "./Pool";

const MAX_BANS = 5;

export function BanSim() {
  const { S, roster, nav } = useApp();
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
  // Au départ : les bans habituels contre nous, s'il y en a.
  const cur = bans ?? (presets[0].bans.length ? presets[0].bans : []);
  const curPreset = bans ? preset : presets[0].bans.length ? "habit" : null;
  const isBanned = (c: string) => cur.some((b) => metaKey(b) === metaKey(c));
  const toggle = (c: string) => {
    setPreset(null);
    if (isBanned(c)) setBans(cur.filter((b) => metaKey(b) !== metaKey(c)));
    else if (cur.length < MAX_BANS) setBans([...cur, c]);
  };
  const [add, setAdd] = useState("");
  const [edit, setEdit] = useState<string | null>(null);

  const left = useMemo(() => afterBans(players, cur), [players, cur]);
  const targets = useMemo(() => banTargets(players), [players]);
  const plan = useMemo(() => banPlan(left), [left]);
  const most = useMemo(() => mostBannedSafe(players, hab), [players, hab]);
  const editP = players.find((p) => p.id === edit) || S.players.find((p) => p.id === edit);

  if (!players.length) return <section className="card"><p className="mut">Aucun joueur actif avec un poste : renseigne l’équipe pour simuler des bans.</p></section>;

  return (
    <div className="bs">
      <div className="bs-main">
        <section className="pp-card">
          <div className="bs-bans">
            <h2>Et s’ils bannissent… <small>· clique un champion ci-dessous pour le bannir ou le rendre</small></h2>
            <div className="bs-slots" aria-label="Bans adverses">
              <b>Bans adverses</b>
              {Array.from({ length: MAX_BANS }, (_, i) => {
                const c = cur[i];
                return c ? (
                  <button key={i} type="button" className="bs-sl on" title={`${c} (cliquer pour le retirer)`} aria-label={`Retirer le ban ${c}`} onClick={() => toggle(c)}><Badge c={c} /></button>
                ) : <span key={i} className="bs-sl" aria-hidden="true" />;
              })}
            </div>
            <form className="bs-add" onSubmit={(e) => { e.preventDefault(); const c = canonChamp(add.trim()); if (c && !isBanned(c)) toggle(c); setAdd(""); }}>
              <ChampInput value={add} onChange={setAdd} placeholder="Bannir un champion" />
              <button type="submit" disabled={!add.trim() || cur.length >= MAX_BANS}>Bannir</button>
            </form>
          </div>
          <div className="bs-quick" role="group" aria-label="Bans en un clic">
            {presets.map((p) => (
              <button key={p.k} type="button" className={curPreset === p.k ? "on" : ""} disabled={!p.bans.length} title={p.why}
                onClick={() => { setPreset(p.k); setBans(p.bans); }}>{p.l}</button>
            ))}
            <button type="button" disabled={!cur.length} onClick={() => { setPreset(null); setBans([]); }}>Vider</button>
          </div>
          <div className="bs-roles">
            {left.map((r) => <RoleCard key={r.pid} r={r} isBanned={isBanned} onBan={toggle} onEdit={() => setEdit(r.pid)} />)}
          </div>
          <div className="bs-legend">
            <span><i className="bs-k safe" /> S/A : sûr en blind (contour vert)</span>
            <span><b className="bs-star">★</b> S, signature : attire les bans</span>
            <span><i className="bs-k" /> B : jouable, à confirmer</span>
            <span>Les rangées C et « à éviter » ne comptent pas en draft.</span>
          </div>
        </section>
      </div>
      <div className="bs-side">
        <section className="pp-card bs-risk">
          <h3>Cibles de ban probables <small>· combien de bans pour vider un poste</small></h3>
          <ul>
            {targets.map((t) => (
              <li key={t.pid}>
                <span className={"bs-n" + (t.n <= 2 ? " ko" : "")}>{t.n}</span>
                <span><b>{t.name}</b> ({t.role}) : {t.n ? <>{t.n} ban{t.n > 1 ? "s" : ""} suffi{t.n > 1 ? "sent" : "t"} pour lui retirer tout champion sûr</> : "aucun champion en S ou A"}</span>
                <span className="bs-ics">{t.safe.slice(0, 5).map((c) => <span key={c} title={c}><Badge c={c} /></span>)}</span>
              </li>
            ))}
          </ul>
          {most ? (
            <p className="mut small">Les adversaires bannissent déjà <b>{most.c}</b> dans {most.n} game{most.n > 1 ? "s" : ""} sur {most.games} : c’est un champion sûr de {most.player.name}.
              {targets[0] && targets[0].n <= 2 ? ` Piste : faire monter un champion de B en A pour ${targets[0].name} après quelques scrims.` : ""}</p>
          ) : targets[0] && targets[0].n <= 2 ? (
            <p className="mut small">Piste : faire monter un champion de B en A pour {targets[0].name} après quelques scrims.</p>
          ) : null}
        </section>
        <section className="pp-card">
          <h3>Ce que ça donne <small>· avec {cur.length ? `ces ${cur.length} ban${cur.length > 1 ? "s" : ""}` : "aucun ban"}</small></h3>
          <ul className="bs-plan">
            {plan.length ? plan.map((x) => <li key={x.text} className={x.level}>{x.text}</li>) : <li className="mut">Remplis les pools (S, A, B) pour voir ce qui reste après les bans.</li>}
          </ul>
        </section>
        <section className="pp-card">
          <h3>Nos bans à nous <small>· leurs champions face à nos trous</small></h3>
          <p className="mut small">« Préparer un adversaire » lit l’op.gg de l’équipe en face : ses picks prioritaires, les bans conseillés et les champions disputés avec notre pool sûr.</p>
          <button type="button" onClick={() => { nav("coach", opps[0] ? opps[0].p.id : "preparer"); window.scrollTo(0, 0); }}>
            {opps[0] ? `Préparer ${opps[0].p.opp}` : "Préparer un adversaire"}
          </button>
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

function RoleCard({ r, isBanned, onBan, onEdit }: { r: RoleLeft; isBanned: (c: string) => boolean; onBan: (c: string) => void; onEdit: () => void }) {
  const ch = (e: PoolEntry, safe: boolean) => {
    const out = isBanned(e.champ);
    const label = `${e.champ} (${e.tier === "S" ? "S, signature" : e.tier})${out ? " : banni, cliquer pour le rendre" : " : cliquer pour le bannir"}`;
    return (
      <button key={e.champ} type="button" className={"bs-ch" + (safe ? " safe" : "") + (out ? " out" : "")} title={label} aria-label={label} aria-pressed={out} onClick={() => onBan(e.champ)}>
        {e.tier === "S" && <i className="bs-star" aria-hidden="true">★</i>}
        <Badge c={e.champ} />
        <span>{e.champ}</span>
      </button>
    );
  };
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
      <div className="bs-rst"><span><b>{r.safeLeft.length}</b> sûr{r.safeLeft.length > 1 ? "s" : ""} (S/A)</span><span><b>{r.bLeft.length}</b> en B</span></div>
      <div className="bs-grp"><small>S / A · blind sûr</small>
        <div className="bs-cg">{r.safe.length ? r.safe.map((e) => ch(e, true)) : <span className="mut small">Rien en S ou A</span>}</div>
      </div>
      <div className="bs-grp"><small>B · jouable</small>
        <div className="bs-cg">{r.b.length ? r.b.map((e) => ch(e, false)) : <span className="mut small">—</span>}</div>
      </div>
      <button type="button" className="bs-edit" onClick={onEdit}>Modifier le pool</button>
    </div>
  );
}
