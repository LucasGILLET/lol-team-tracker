/**
 * Fiche d'un adversaire (Stats > Équipe > Adversaire) : historique des séries contre lui,
 * notre winrate, ses champions les plus joués, ses bans et les nôtres.
 */
import { useApp } from "../lib/ctx";
import { bansOf } from "../lib/draft";
import { byDate, fd, fmtOf, plural, res, spch } from "../lib/format";
import { Badge, OppAvatar } from "./Champ";
import { Modal } from "./Modal";

type Cnt = Map<string, { n: number; w: number }>;
const bump = (m: Cnt, k: string, win: boolean) => { const o = m.get(k) || { n: 0, w: 0 }; o.n++; if (win) o.w++; m.set(k, o); };
const top = (m: Cnt, k = 8) => [...m.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, k);
const pct = (w: number, n: number) => (n ? Math.round((100 * w) / n) : 0);

function Champs({ m, label, empty }: { m: Cnt; label: string; empty: string }) {
  const l = top(m);
  return (
    <div className="op-c">
      <h3>{label}</h3>
      {l.length ? (
        <ul>
          {l.map(([c, o]) => (
            <li key={c}>
              <Badge c={c} /><b>{c}</b>
              <span className="mut">{o.n}×</span>
              <span className={pct(o.w, o.n) >= 50 ? "g" : "r"} title="Notre winrate sur ces games">{pct(o.w, o.n)} %</span>
            </li>
          ))}
        </ul>
      ) : <p className="mut small">{empty}</p>}
    </div>
  );
}

export function OpponentDetail({ name, onClose }: { name: string; onClose: () => void }) {
  const { S, nav } = useApp();
  const list = [...S.scrims, ...S.tournois].filter((s) => s.opp === name).sort((a, b) => byDate(b, a));
  const games = list.flatMap((s) => s.games.map((g) => ({ s, g })));
  const sw = list.filter((s) => res(s).win).length, gw = games.filter((x) => x.g.win).length;
  const picks: Cnt = new Map(), theirBans: Cnt = new Map(), ourBans: Cnt = new Map();
  games.forEach(({ s, g }) => {
    (g.epicks || []).forEach((p) => p.champ && bump(picks, p.champ, g.win));
    const b = bansOf(g, s);
    b.theirs.forEach((c) => bump(theirBans, c, g.win));
    b.ours.forEach((c) => bump(ourBans, c, g.win));
  });
  const blue = games.filter((x) => (x.g.side || x.s.side) !== "Red"), red = games.filter((x) => (x.g.side || x.s.side) === "Red");
  const open = (id: string, kind: string) => { onClose(); nav(kind === "tournoi" ? "tournois" : "scrims", `${id}:0`); window.scrollTo(0, 0); };

  return (
    <Modal label={`Adversaire ${name}`} onClose={onClose} className="op">
      <div className="op-h">
        <OppAvatar n={name} />
        <div><h2>{name}</h2><span className="mut small">{plural(list.length, "série")} · {plural(games.length, "game")}</span></div>
      </div>
      <div className="op-k">
        <div><span className="mut">Séries</span><b className={sw * 2 >= list.length ? "g" : "r"}>{sw}V – {list.length - sw}D</b></div>
        <div><span className="mut">Winrate games</span><b className={pct(gw, games.length) >= 50 ? "g" : "r"}>{pct(gw, games.length)} %</b><small className="mut">{gw}V – {games.length - gw}D</small></div>
        <div><span className="mut">Côté bleu</span><b>{blue.length ? pct(blue.filter((x) => x.g.win).length, blue.length) + " %" : "—"}</b><small className="mut">{plural(blue.length, "game")}</small></div>
        <div><span className="mut">Côté rouge</span><b>{red.length ? pct(red.filter((x) => x.g.win).length, red.length) + " %" : "—"}</b><small className="mut">{plural(red.length, "game")}</small></div>
      </div>
      <h3>Historique</h3>
      <div className="op-hist">
        {list.map((s) => {
          const r = res(s);
          return (
            <button key={s.id} type="button" className="op-s" onClick={() => open(s.id, s.kind)}>
              <span>{fd(s.date)}</span>
              <span className="mut">{s.kind === "tournoi" ? "Tournoi" : "Scrim"} · BO{fmtOf(s)}{spch(s).length ? ` · patch ${spch(s).join(", ")}` : ""}</span>
              <b className={r.win ? "g" : r.draw ? "" : "r"}>{r.w}–{r.l}</b>
              <span className="op-g">{s.games.map((g, i) => <i key={i} className={g.win ? "w" : "l"}>{g.win ? "V" : "D"}</i>)}</span>
              {s.goal && <span className="op-goal mut small">Objectif : {s.goal}</span>}
            </button>
          );
        })}
      </div>
      <div className="op-cols">
        <Champs m={picks} label="Leurs champions" empty="Pas de picks adverses connus." />
        <Champs m={theirBans} label="Leurs bans" empty="Pas de bans connus." />
        <Champs m={ourBans} label="Nos bans contre eux" empty="Pas de bans connus." />
      </div>
      <p className="mut small" style={{ margin: "10px 0 0" }}>À droite de chaque champion : notre winrate sur les games où il apparaît. Selon les filtres de la page.</p>
    </Modal>
  );
}
