/** Stats > Équipe : chiffres clés, joueurs, comparaison, objectifs, répartition, draft, adversaires, champions, bans. */
import { useState } from "react";
import { useApp } from "../../lib/ctx";
import { kindWord, type Kind } from "../../lib/filters";
import { byDate, nf, plural, res, spl } from "../../lib/format";
import { ROLES, type Game, type Pick, type TeamState } from "../../lib/types";
import { OppAvatar, PpImg } from "../../components/Champ";
import { DonutCard } from "../../components/Donut";
import { Figures } from "../../components/Figures";
import { playerColors } from "../../lib/colors";
import { RoleIcon, UiIcon } from "../../components/icons";
import { MultiOpgg } from "../../components/MultiOpgg";
import { Carousel } from "../../components/Carousel";
import { DraftStats } from "../../components/DraftStats";
import { ObjectivesCard } from "../../components/Objectives";
import { CompareCard } from "../../components/Compare";
import { OpponentDetail } from "../../components/Opponent";
import { css, Kp, PhaseCard, rc } from "./common";

export function TeamStats({ kind }: { kind: Kind }) {
  const { S, roster, nav } = useApp();
  const [opp, setOpp] = useState<string | null>(null);
  const games = S.scrims.flatMap((s) => s.games.map((g) => ({ ...g, opp: s.opp })));
  const gw = games.filter((g) => g.win).length;
  const sw = S.scrims.filter((s) => res(s).win).length;
  type Q = { n: number; w: number; k: number; d: number; a: number; kr: number };
  const pl: Record<string, Q> = {};
  const op: Record<string, { s: number; sw: number; g: number; gw: number }> = {};
  S.scrims.forEach((s) => {
    const o = (op[s.opp] ||= { s: 0, sw: 0, g: 0, gw: 0 });
    o.s++; if (res(s).win) o.sw++;
    s.games.forEach((g) => {
      o.g++; if (g.win) o.gw++;
      g.picks.forEach((p) => {
        const q = (pl[p.pid] ||= { n: 0, w: 0, k: 0, d: 0, a: 0, kr: 0 });
        q.n++; q.kr += (p.k + p.a) / Math.max(1, p.d); if (g.win) q.w++; q.k += p.k; q.d += p.d; q.a += p.a;
      });
    });
  });
  const avg = (x: Q) => (x.n ? `${(x.k / x.n).toFixed(1)}/${(x.d / x.n).toFixed(1)}/${(x.a / x.n).toFixed(1)}` : "—");
  const wrS = Math.round((100 * sw) / S.scrims.length), wrG = Math.round((100 * gw) / Math.max(1, games.length));
  const opL = Object.entries(op).sort((a, b) => b[1].g - a[1].g || b[1].s - a[1].s);
  return (
    <>
      <div className="team-bar"><h2>Équipe</h2><MultiOpgg /></div>
      <Carousel className="pp-kpis" size="s" label="Chiffres clés">
        <Kp c="var(--ac)" l={kindWord(kind)} v={S.scrims.length} sm={`${sw}V – ${S.scrims.length - sw}D`} />
        <Kp c={rc(wrS)} l={`Winrate ${kindWord(kind).toLowerCase()}`} v={wrS + "%"} bar={wrS} />
        <Kp c="#a78bfa" l="Games" v={games.length} sm={`${gw}V – ${games.length - gw}D`} />
        <Kp c={rc(wrG)} l="Winrate games" v={wrG + "%"} bar={wrG} />
      </Carousel>
      <div className="pp-card" style={{ marginBottom: 14 }}>
        <h2>Joueur</h2>
        <Carousel className="tk-grid" size="m" label="Joueurs">
          {roster.map((p) => {
            const q = pl[p.id] || { n: 0, w: 0, k: 0, d: 0, a: 0, kr: 0 };
            // Pas de winrate par joueur : en équipe, tous les joueurs ont le même.
            const c = q.n ? "var(--ac)" : "var(--mut)";
            return (
              <div key={p.id} className="tk-p" style={css({ "--c": c })}>
                <div className="tk-ph"><span className="ri"><RoleIcon role={p.role} /></span>
                  <b title={`Voir les stats de ${p.name}`} onClick={() => nav("stats", p.id)}>{p.name}</b></div>
                <div className="tk-kda"><UiIcon name="kill" />{q.n ? (q.kr / q.n).toFixed(2) : "—"}<small>KDA moy.</small></div>
                <div className="tk-sub">{avg(q)} · {plural(q.n, "game")}</div>              </div>
            );
          })}
        </Carousel>
      </div>
      <CompareCard />
      <ObjectivesCard games={S.scrims.flatMap((s) => s.games)} />
      <ShareCharts />
      <PhaseCard />
      <DraftStats />
      <div className="pp-card" style={{ marginBottom: 14 }}>
        <h2>Adversaire</h2>
        {opp && <OpponentDetail name={opp} onClose={() => setOpp(null)} />}
        <div className="pp-list">
          {opL.map(([k, o]) => {
            const v = o.g ? Math.round((100 * o.gw) / o.g) : 0;
            return (
              <button type="button" className="pp-row op-row" key={k} onClick={() => setOpp(k)} aria-label={`Voir la fiche de ${k}`}>
                <OppAvatar n={k} />
                <div className="pp-name"><b>{k}</b><span>{plural(o.s, kind === "tournoi" ? "match" : kind === "all" ? "série" : "scrim")} · {o.sw}V–{o.s - o.sw}D · games {o.gw}V–{o.g - o.gw}D</span></div>
                <div className="pp-wr"><b className={v >= 50 ? "g" : "r"}>{v}%</b><div className="pp-bar wrb" style={css({ "--c": rc(v) })}><i style={{ width: v + "%" }} /></div></div>
              </button>
            );
          })}
        </div>
      </div>
      <ChampByRole S={S} />
      <Extra S={S} games={games} />
    </>
  );
}

/** Par phase de jeu (moyenne sur les scrims) : part de l'or gagné et participation aux kills. */function ShareCharts() {
  const { S, roster } = useApp();
  // Moyenne par game de chaque joueur (sur les games où la donnée existe).
  const colors = playerColors(S.players);
  const avgBy = (f: (p: Pick) => number | null | undefined) => roster.map((pl) => {
    const v = S.scrims.flatMap((s) => s.games.flatMap((g) => g.picks.filter((x) => x.pid === pl.id).map(f))).filter((x): x is number => x != null);
    return { key: pl.id, name: pl.name, color: colors[pl.id], value: v.length ? v.reduce((a, c) => a + c, 0) / v.length : 0 };
  });
  const k = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace(".", ",")} k` : nf(Math.round(v)));
  const d1 = (v: number) => v.toFixed(1).replace(".", ",");
  return (
    <Carousel className="dn-g" label="Répartition par joueur">
      <DonutCard title="Part des dégâts" unit="dégâts / game (équipe)" data={avgBy((x) => x.dmg)} fmt={k} note="Moyenne par game de chaque joueur." />
      <DonutCard title="Pinks achetées" unit="pinks / game (équipe)" data={avgBy((x) => x.cw)} fmt={d1} note="Moyenne par game de chaque joueur." />
      <DonutCard title="Solo kills" unit="solo kills / game (équipe)" data={avgBy((x) => x.sk)} fmt={d1} note="Moyenne par game. Kills obtenus sans aucune assistance." />
      <DonutCard title="Solo morts" unit="solo morts / game (équipe)" data={avgBy((x) => x.sd)} fmt={d1} note="Moyenne par game. Morts face à un adversaire seul, sans assistance." />
    </Carousel>
  );
}

function ChampByRole({ S }: { S: TeamState }) {
  const M: Record<string, Record<string, { n: number; w: number; kr: number }>> = {};
  ROLES.forEach((r) => { M[r] = {}; });
  S.scrims.forEach((s) => s.games.forEach((g) => g.picks.forEach((p) => {
    const r = S.players.find((x) => x.id === p.pid)?.role;
    if (!p.champ || !r || !M[r]) return;
    const o = (M[r][p.champ] ||= { n: 0, w: 0, kr: 0 });
    o.n++; if (g.win) o.w++; o.kr += (p.k + p.a) / Math.max(1, p.d);
  })));
  return (
    <div className="pp-card" style={{ marginBottom: 14 }}>
      <h2>Champion</h2>
      <div className="pp-cols">
        {ROLES.map((r) => {
          const L = Object.entries(M[r]).sort((a, b) => b[1].n - a[1].n || b[1].w - a[1].w);
          const tot = L.reduce((t, [, o]) => t + o.n, 0);
          return (
            <div className="pp-col" key={r}>
              <div className="pp-colh"><RoleIcon role={r} /><b>{r}</b><span>{plural(tot, "game")}</span></div>
              {L.length ? L.map(([c, o]) => {
                const v = Math.round((100 * o.w) / o.n), cl = rc(v);
                return (
                  <div className="pp-crow" key={c}>
                    <PpImg c={c} w={44} h={44} />
                    <div className="pp-name">
                      <b>{c}</b><span>{plural(o.n, "game")} · {o.w}V–{o.n - o.w}D</span><span>KDA {(o.kr / o.n).toFixed(2)}</span>
                      <div className="pp-cwr"><div className="pp-bar wrb" style={css({ "--c": cl })}><i style={{ width: v + "%" }} /></div><b style={{ color: cl }}>{v}%</b></div>
                    </div>
                  </div>
                );
              }) : <div className="mut" style={{ padding: "8px 4px" }}>Aucun pick.</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Extra({ S, games }: { S: TeamState; games: (Game & { opp: string })[] }) {
  const cnt = (a: string[]) => {
    const m: Record<string, number> = {};
    a.forEach((c) => { m[c] = (m[c] || 0) + 1; });
    return Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, 8);
  };
  const List = ({ a }: { a: [string, number][] }) => {
    const mx = a.length ? a[0][1] : 1;
    return a.length ? (
      <div className="pp-list">
        {a.map(([c, n]) => (
          <div className="pp-row" key={c}>
            <PpImg c={c} w={44} h={44} />
            <div className="pp-name"><b>{c}</b></div>
            <div className="pp-wr"><b>{n}×</b><div className="pp-bar" style={css({ "--c": "var(--ac)" })}><i style={{ width: (100 * n) / mx + "%" }} /></div></div>
          </div>
        ))}
      </div>
    ) : <div className="mut">Aucune donnée.</div>;
  };
  const gsS = [...S.scrims].sort(byDate).flatMap((s) => s.games.map((g) => ({ s, g })));
  const gs = gsS.map((x) => x.g);
  let chart: JSX.Element | null = null;
  if (gs.length > 1) {
    const W = 640, H = 170, L = 40, R = 14, T = 12, B = 22, N = gs.length;
    const yy = (r: number) => T + (1 - r) * (H - T - B), xx = (i: number) => L + (i * (W - L - R)) / (N - 1);
    let w = 0;
    const pts = gs.map((g, i) => { if (g.win) w++; return { x: xx(i), y: yy(w / (i + 1)), win: g.win, r: w / (i + 1) }; });
    const last = Math.round(100 * pts[N - 1].r);
    const line = pts.map((q) => q.x.toFixed(1) + "," + q.y.toFixed(1)).join(" ");
    const area = `M${pts[0].x.toFixed(1)},${yy(0)} L${line.replace(/ /g, " L")} L${pts[N - 1].x.toFixed(1)},${yy(0)} Z`;
    chart = (
      <div className="pp-card" style={{ marginBottom: 14 }}>
        <div className="tk-ch"><h2>Évolution du winrate (cumulé)</h2><b style={{ color: rc(last) }}>{last}%</b></div>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}>
          <defs><linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4f83ff" stopOpacity=".32" /><stop offset="1" stopColor="#4f83ff" stopOpacity="0" /></linearGradient></defs>
          {([[1, "100 %"], [0.5, "50 %"], [0, "0 %"]] as const).map(([r, l]) => (
            <g key={l}>
              <line x1={L} x2={W - R} y1={yy(r)} y2={yy(r)} stroke="var(--bd)" strokeDasharray={r === 0.5 ? "4 4" : undefined} />
              <text x={L - 8} y={yy(r) + 4} textAnchor="end" fill="var(--mut)" fontSize="11">{l}</text>
            </g>
          ))}
          <path d={area} fill="url(#wg)" />
          <polyline fill="none" stroke="var(--ac)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={line} />
          {N <= 40 && pts.map((q, i) => <circle key={i} cx={q.x.toFixed(1)} cy={q.y.toFixed(1)} r="3.2" fill={q.win ? "var(--ok)" : "var(--ko)"} stroke="var(--pn)" strokeWidth="1.5" />)}
        </svg>
        <div className="mut" style={{ fontSize: 12, marginTop: 6 }}>Une game par point, dans l’ordre des dates. Vert : victoire, rouge : défaite.</div>
        <Figures head={["Game", "Date", "Adversaire", "Résultat", "Winrate cumulé"]}
          rows={gsS.map(({ s, g }, i) => [i + 1, s.date, s.opp, g.win ? "Victoire" : "Défaite", `${Math.round(100 * pts[i].r)} %`]).reverse()} />
      </div>
    );
  }
  return (
    <>
      {chart}
      <div className="pp-card" style={{ marginBottom: 14 }}><h2>Bans adverses</h2><List a={cnt(games.flatMap((g) => spl(g.bt)))} /></div>
    </>
  );
}
