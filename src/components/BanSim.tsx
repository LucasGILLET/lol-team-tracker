/**
 * Espace coach › Pools et bans : simulateur de bans. Nous en haut, l'adversaire de la dernière préparation en bas,
 * poste par poste. On bannit au fil de la draft d'un clic, sans se soucier du camp ni de l'ordre : tous les bans (et, en
 * fearless, les champions déjà joués) forment une seule liste, à gauche sur grand écran. Un double-clic met un champion en avant.
 * Deux vues pour notre équipe : « Pool champ » (tier list S, A, B, C de chaque joueur) ou « Historique soloQ » (mêmes
 * données que « Préparer un adversaire »). L'adversaire n'a pas de pool : il est toujours vu par son historique soloQ.
 */
import "../styles/pools.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { canonChamp, champById, champByKey, useDD } from "../lib/dd";
import { fd, plural } from "../lib/format";
import { buildMeta, loadPrepLast, mergeProfiles, metaKey, prepSides, priorities, rankLabel, ROLE_LIST, solo, type PrepSide, type Profile } from "../lib/prep";
import { loadProfiles } from "../lib/soloq";
import { afterBans, habitualBans, metaBans, oppBans, type RoleLeft } from "../lib/pool";
import type { PoolEntry } from "../lib/types";
import { Badge } from "./Champ";
import { ChampInput } from "./ChampInput";
import { RoleIcon } from "./icons";
import { Modal } from "./Modal";
import { PoolCard, useProMeta } from "./Pool";

const MAX_BANS = 5; // bans en un clic : les 5 premiers de chaque liste
const MODE_KEY = "bansim-mode";
type Mode = "pool" | "soloq";
const BANS_KEY = "bansim-bans", PICKS_KEY = "bansim-picks";
/** Liste gardée sur l'appareil (stockage du navigateur) : on la retrouve en changeant d'onglet ou en rechargeant. */
const readList = (k: string): string[] => {
  try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
};
const same = (a: string, b: string) => metaKey(a) === metaKey(b);
const has = (l: string[], c: string) => l.some((x) => same(x, c));

export function BanSim() {
  useDD();
  const { S, roster, nav } = useApp();
  const pro = useProMeta();
  // Nos titulaires, dans l'ordre des postes.
  const players = useMemo(() => roster.filter((p) => ROLE_LIST.includes(p.role))
    .sort((a, b) => ROLE_LIST.indexOf(a.role) - ROLE_LIST.indexOf(b.role)), [roster]);
  const [mode, setModeS] = useState<Mode>(() => (localStorage.getItem(MODE_KEY) === "soloq" ? "soloq" : "pool"));
  const setMode = (m: Mode) => { setModeS(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* stockage indisponible */ } };

  // L'adversaire : la dernière préparation faite sur cet appareil (page « Préparer un adversaire »).
  const prep = useMemo(loadPrepLast, []);
  const meta = useMemo(() => buildMeta(pro ?? null, S).index, [pro, S]);
  const sides = useMemo(() => (prep ? prepSides(prep, roster, meta, champByKey, champById) : null), [prep, roster, meta]);
  const them = ROLE_LIST.map((r) => sides?.them.find((x) => x.role === r));

  // Notre historique soloQ : relu en base (sans appel à Riot), comptes secondaires compris.
  const [ourProf, setOurProf] = useState<Record<string, Profile> | null>(null);
  useEffect(() => {
    if (mode !== "soloq" || ourProf) return;
    const ids = [...new Set(players.flatMap((p) => (p.riotId ? [p.riotId, ...(p.alts || [])] : [])))];
    if (!ids.length) { setOurProf({}); return; }
    const depth = localStorage.getItem("prep-depth") === "fast" ? "fast" : "full";
    loadProfiles(ids, { depth, region: S.region, once: true }).then((r) => setOurProf(r.profiles), () => setOurProf({}));
  }, [mode, ourProf, players, S.region]);
  const us: (PrepSide | undefined)[] = players.map((pl) => {
    const p = ourProf && pl.riotId ? mergeProfiles([ourProf[pl.riotId], ...(pl.alts || []).map((x) => ourProf[x])]) : undefined;
    if (p) return { id: pl.riotId, p, role: pl.role, name: pl.name, prio: priorities(p, champByKey, meta, champById, pl.role), player: pl };
    return sides?.us.find((x) => x.player?.id === pl.id);
  });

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

  // Tous les bans ensemble, quel que soit le camp : en fearless il y en a vite plus de 10. Gardés sur l'appareil jusqu'à « Vider ».
  const [bans, setBans] = useState<string[]>(() => readList(BANS_KEY));
  const isBanned = (c: string) => has(bans, c);
  const [picks, setPicks] = useState<string[]>(() => readList(PICKS_KEY));
  useEffect(() => { try { localStorage.setItem(BANS_KEY, JSON.stringify(bans)); } catch { /* stockage indisponible */ } }, [bans]);
  useEffect(() => { try { localStorage.setItem(PICKS_KEY, JSON.stringify(picks)); } catch { /* stockage indisponible */ } }, [picks]);
  const isPicked = (c: string) => has(picks, c);
  // Mises à jour à partir de la liste la plus récente (plusieurs clics rapides s'additionnent).
  const ban = (c: string) => {
    setBans((l) => (has(l, c) ? l.filter((x) => !same(x, c)) : [...l, c]));
    setPicks((l) => l.filter((x) => !same(x, c)));
  };
  const unban = (c: string) => setBans((l) => l.filter((x) => !same(x, c)));
  const togglePick = (c: string) => {
    unban(c);
    setPicks((l) => (has(l, c) ? l.filter((x) => !same(x, c)) : [...l, c]));
  };
  const [add, setAdd] = useState("");
  const [edit, setEdit] = useState<string | null>(null);

  const left = useMemo(() => afterBans(players, bans), [players, bans]);
  const editP = players.find((p) => p.id === edit) || S.players.find((p) => p.id === edit);

  if (!players.length) return <section className="card"><p className="mut">Aucun joueur actif avec un poste : renseigne l’équipe pour simuler des bans.</p></section>;

  const addBan = () => { const c = canonChamp(add.trim()); if (c && !isBanned(c)) ban(c); setAdd(""); };
  const at = prep ? new Date(prep.at) : null;
  const help = `${mode === "pool" ? "S : signature · A : confort · B : jouable · C : apprentissage. La jauge compte les S et A encore disponibles." : "Champions du plus joué au moins joué à leur poste (games · % de victoires, ★ : maîtrise). La jauge compte leurs 5 premiers encore disponibles."} Adversaire : nombre de games sur chaque champion à son poste ; sa jauge compte ses 5 premiers champions encore disponibles. Clic : bannir ou rendre · double-clic : mettre en avant. Survol d’un champion : son nom et ses chiffres.`;
  return (
    <div className="bs">
      <BanList list={bans} onRemove={unban} onClear={() => { setBans([]); setPicks([]); }} />
      <section className="pp-card">
        <div className="bs-top">
          <h2>Simulateur de bans</h2>
          <span className="bs-help" tabIndex={0} role="note" aria-label={help} title={help}>?</span>
          <div className="seg bs-mode" role="radiogroup" aria-label="Notre équipe vue par">
            {([["pool", "Pool champ", "Tier list S, A, B, C de chaque joueur"], ["soloq", "Historique soloQ", "Champions joués en soloQ ces 3 derniers mois, comme dans « Préparer un adversaire »"]] as const).map(([k, l, t]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? "on" : ""} title={t} onClick={() => setMode(k)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="bs-bans">
          <form className="bs-add" onSubmit={(e) => { e.preventDefault(); addBan(); }}>
            <ChampInput value={add} onChange={setAdd} placeholder="Bannir un champion" />
            <button type="submit" disabled={!add.trim()}>Bannir</button>
          </form>
          <div className="bs-quick" role="group" aria-label="Bans en un clic (ajoutés à la liste)">
          {presets.map((p) => (
            <button key={p.k} type="button" disabled={!p.bans.length || p.bans.every(isBanned)} title={`${p.why} · ajoutés aux bans`}
              onClick={() => setBans((l) => [...l, ...p.bans.filter((x) => !has(l, x))])}>+ {p.l}</button>
          ))}
          </div>
        </div>

        <div className="bs-band">
          <h3>Nous <small>· {mode === "pool" ? "pools de champions" : "historique soloQ (3 mois)"} · clic : bannir</small></h3>
          {mode === "pool" ? (
            <div className="bs-roles">
              {left.map((r) => <RoleCard key={r.pid} r={r} isBanned={isBanned} isPicked={isPicked} onBan={ban} onPick={togglePick} onEdit={() => setEdit(r.pid)} />)}
            </div>
          ) : (
            <div className="bs-roles solo">
              {players.map((pl, i) => <SoloCard key={pl.id} role={pl.role} name={pl.name} s={us[i]} loading={!ourProf && !us[i]} empty={pl.riotId ? "Parties pas encore lues chez Riot" : "Pas de Riot ID dans l’effectif"} isBanned={isBanned} isPicked={isPicked} onBan={ban} onPick={togglePick} />)}
            </div>
          )}
        </div>

        <div className="bs-band them">
          <h3>
            {prep ? <>Adversaire{prep.opp ? ` : ${prep.opp}` : ""} <small>· historique soloQ · données du {at!.toLocaleDateString("fr-FR")} · clic : bannir</small></>
              : <>Adversaire</>}
            <button type="button" className="lnk" onClick={() => { nav("coach", "preparer"); window.scrollTo(0, 0); }}>{prep ? "Changer d’adversaire" : "Préparer un adversaire"}</button>
          </h3>
          {prep ? (
            <div className="bs-roles solo">
              {ROLE_LIST.map((r, i) => <SoloCard key={r} role={r} name={them[i] ? them[i]!.player?.name || them[i]!.name : "—"} s={them[i]} games isBanned={isBanned} isPicked={isPicked} onBan={ban} onPick={togglePick} />)}
            </div>
          ) : <p className="mut">Aucune préparation sur cet appareil : lance-en une dans « Préparer un adversaire », ses joueurs apparaîtront ici.</p>}
        </div>

      </section>
      {editP && (
        <Modal className="ptm" label={`Pool de ${editP.name}`} onClose={() => setEdit(null)}>
          <h2 className="ptm-h">Pool de {editP.name} <small className="mut">· {editP.role} · même éditeur que sur son profil</small></h2>
          <PoolCard pid={editP.id} />
        </Modal>
      )}
    </div>
  );
}

/**
 * Tous les bans, quel que soit le camp, rangés par ordre alphabétique pour se lire d'un coup d'œil.
 * Dans la marge gauche quand l'écran est assez large, sinon au-dessus du simulateur.
 */
function BanList({ list, onRemove, onClear }: { list: string[]; onRemove: (c: string) => void; onClear: () => void }) {
  const sorted = [...list].sort((a, b) => a.localeCompare(b, "fr"));
  return (
    <aside className="bs-bl" aria-label="Champions bannis">
      <div className="bs-bl-in">
        <div className="bs-bl-h">
          <b>Bans</b><span className="mut">{list.length || ""}</span>
          <button type="button" className="lnk" disabled={!list.length} onClick={onClear}>Vider</button>
        </div>
        {sorted.length ? (
          <div className="bs-bl-g">
            {sorted.map((c) => (
              <button key={c} type="button" className="bs-bc" title={`${c} : cliquer pour le rendre`} aria-label={`Rendre ${c}`} onClick={() => onRemove(c)}>
                <Badge c={c} /><span>{c}</span>
              </button>
            ))}
          </div>
        ) : <p className="mut small">Aucun ban. Clique un champion pour le bannir : on peut en poser autant qu’on veut (fearless).</p>}
      </div>
    </aside>
  );
}

/**
 * Un champion : le clic simple attend un instant, s'il devient un double-clic on met en avant au lieu de bannir.
 * Une attente par case : un double-clic sur l'une n'annule pas le clic simple fait juste avant sur une autre.
 */
function ChTile({ c, info, sub, out, pk, onBan, onPick }: { c: string; info: string; sub?: string; out: boolean; pk: boolean; onBan: () => void; onPick: () => void }) {
  const t = useRef(0);
  useEffect(() => () => window.clearTimeout(t.current), []);
  const label = `${c}${info ? ` (${info})` : ""}${out ? ", banni" : pk ? ", mis en avant" : ""} : clic pour ${out ? "le rendre" : "le bannir"}, double-clic pour ${pk ? "ne plus le mettre en avant" : "le mettre en avant"}`;
  return (
    <button type="button" className={"bs-ch" + (out ? " out" : "") + (pk ? " pk" : "")} title={label} aria-label={label} aria-pressed={out}
      onClick={(ev) => { window.clearTimeout(t.current); if (ev.detail <= 1) t.current = window.setTimeout(onBan, 230); }}
      onDoubleClick={() => { window.clearTimeout(t.current); onPick(); }}>
      <Badge c={c} />
      <span>{sub ?? c}</span>
    </button>
  );
}

interface TileProps { isBanned: (c: string) => boolean; isPicked: (c: string) => boolean; onBan: (c: string) => void; onPick: (c: string) => void }

function RoleCard({ r, isBanned, isPicked, onBan, onPick, onEdit }: TileProps & { r: RoleLeft; onEdit: () => void }) {
  const ch = (e: PoolEntry) => (
    <ChTile key={e.champ} c={e.champ} info={e.tier} out={isBanned(e.champ)} pk={isPicked(e.champ)} onBan={() => onBan(e.champ)} onPick={() => onPick(e.champ)} />
  );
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
        <button type="button" className="bs-edit" onClick={onEdit} title={`Modifier le pool de ${r.name}`}>{r.name} <i aria-hidden="true">✎</i></button>
      </div>
      <div className="bs-meter" aria-label={`${r.safeLeft.length} champions sûrs restants`}>
        {Array.from({ length: 5 }, (_, i) => <i key={i} className={i < r.safeLeft.length ? "f" : ""} />)}
      </div>
      {grp("S", r.safe.filter((e) => e.tier === "S"))}
      {grp("A", r.safe.filter((e) => e.tier === "A"))}
      {grp("B", r.b)}
      {grp("C", r.c)}
    </div>
  );
}

/** Un joueur vu par son historique soloQ : rang, puis ses champions à son poste, du plus important au moins important. */
/** `games` : sous chaque champion, seulement le nombre de games (pas le % de victoires). */
function SoloCard({ role, name, s, loading, empty = "Pas de joueur à ce poste", games, isBanned, isPicked, onBan, onPick }: TileProps & { role: string; name: string; s?: PrepSide; loading?: boolean; empty?: string; games?: boolean }) {
  const p = s?.p;
  const list = (s?.prio || []).slice(0, 8).map((c) => ({ ...c, nm: champById(c.c) }));
  const freeTop = list.slice(0, 5).filter((c) => !isBanned(c.nm)).length;
  const st = !list.length ? "" : freeTop >= 3 ? "ok" : freeTop === 2 ? "warn" : "danger";
  const r = solo(p);
  return (
    <div className={`bs-sc ${st}`}>
      <div className="bs-rh">
        <b><RoleIcon role={role} />{role}</b>
        <span className="mut" title={s?.id}>{name}</span>
      </div>
      <small className="mut bs-rk">{p?.found ? `${rankLabel(r)}${r ? ` · ${plural(r.w + r.l, "partie")}` : ""}` : loading ? "Lecture…" : !s ? empty : !p ? "Pas encore chargé" : "Compte introuvable"}</small>
      {list.length > 0 && (
        <div className="bs-meter" aria-label={`${freeTop} de ses 5 premiers champions encore disponibles`}>
          {Array.from({ length: 5 }, (_, i) => <i key={i} className={i < freeTop ? "f" : ""} />)}
        </div>
      )}
      <div className="bs-cg">
        {list.length ? list.map((c) => (
          <ChTile key={c.c} c={c.nm} info={c.why} sub={c.n ? (games ? String(c.n) : `${c.n} · ${Math.round((100 * c.w) / c.n)}%`) : "★"}
            out={isBanned(c.nm)} pk={isPicked(c.nm)} onBan={() => onBan(c.nm)} onPick={() => onPick(c.nm)} />
        )) : p?.found ? <span className="mut small">Aucune partie à ce poste</span> : null}
      </div>
    </div>
  );
}
