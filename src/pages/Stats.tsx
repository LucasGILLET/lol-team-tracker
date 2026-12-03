/** Stats : équipe (KPI, joueurs, adversaires, champions par rôle, bans) et profil détaillé de chaque joueur. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { byDate, fd, fD, fmtOf, fT, gdc, gpch, nf, plural, res, spl } from "../lib/format";
import { chId } from "../lib/dd";
import { plBest, plRows, RD_AX, rdMean, type PlRow } from "../lib/stats";
import { ROLES, type Game, type Pick, type TeamState } from "../lib/types";
import { OppAvatar, PpImg } from "../components/Champ";
import { DonutCard, PLAYER_COLORS } from "../components/Donut";
import { colorOf, PhaseTable, type PhaseRow } from "../components/Phases";
import { avgPhases, goldShareByPhase, kpByPhase } from "../lib/phases";
import { RoleIcon, UiIcon } from "../components/icons";
import { MultiOpgg } from "../components/MultiOpgg";
import { Carousel } from "../components/Carousel";
import { DraftStats } from "../components/DraftStats";
import { PlacementCard } from "../components/Placement";

const css = (o: Record<string, string | number>) => o as React.CSSProperties;
const rc = (v: number) => (v >= 50 ? "var(--ok)" : "var(--ko)");

export function Stats({ sub }: { sub?: string }) {
  const { S, roster, nav } = useApp();
  const statTab = sub && roster.some((p) => p.id === sub) ? sub : "team";
  if (!S.scrims.length) return <div className="card mut">Enregistre ton premier scrim pour voir les stats.</div>;
  return (
    <>
      <div className="stabs">
        <button className={statTab === "team" ? "on" : ""} onClick={() => nav("stats")}>Équipe</button>
        {roster.map((p) => (
          <button key={p.id} className={statTab === p.id ? "on" : ""} onClick={() => nav("stats", p.id)}><RoleIcon role={p.role} />{p.name}</button>
        ))}
      </div>
      {statTab === "team" ? <TeamStats /> : <PlayerStats key={statTab} pid={statTab} />}
    </>
  );
}

function Kp({ c, l, v, sm, bar }: { c: string; l: string; v: string | number; sm?: string | null; bar?: number | null }) {
  return (
    <div className="pp-k" style={css({ "--c": c })}>
      <span>{l}</span><b>{v}</b>{sm ? <small>{sm}</small> : null}
      {bar == null ? null : <div className="pp-bar wrb"><i style={{ width: bar + "%" }} /></div>}
    </div>
  );
}

function WrBar({ w, n }: { w: number; n: number }) {
  const v = n ? Math.round((100 * w) / n) : 0;
  return (
    <div className="pp-wr">
      <b className={v >= 50 ? "g" : "r"}>{v}%</b>
      <div className="pp-bar wrb" style={css({ "--c": rc(v) })}><i style={{ width: v + "%" }} /></div>
    </div>
  );
}

function TeamStats() {
  const { S, roster, nav } = useApp();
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
        <Kp c="var(--ac)" l="Scrims" v={S.scrims.length} sm={`${sw}V – ${S.scrims.length - sw}D`} />
        <Kp c={rc(wrS)} l="Winrate scrims" v={wrS + "%"} bar={wrS} />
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
      <ShareCharts />
      <PhaseCard />
      <DraftStats />
      <div className="pp-card" style={{ marginBottom: 14 }}>
        <h2>Adversaire</h2>
        <div className="pp-list">
          {opL.map(([k, o]) => {
            const v = o.g ? Math.round((100 * o.gw) / o.g) : 0;
            return (
              <div className="pp-row" key={k}>
                <OppAvatar n={k} />
                <div className="pp-name"><b>{k}</b><span>{plural(o.s, "scrim")} · {o.sw}V–{o.s - o.sw}D · games {o.gw}V–{o.g - o.gw}D</span></div>
                <div className="pp-wr"><b className={v >= 50 ? "g" : "r"}>{v}%</b><div className="pp-bar wrb" style={css({ "--c": rc(v) })}><i style={{ width: v + "%" }} /></div></div>
              </div>
            );
          })}
        </div>
      </div>
      <ChampByRole S={S} />
      <Extra S={S} games={games} />
    </>
  );
}

/** Vision par joueur : moyennes par game sur les scrims où la donnée existe (import depuis le client). */
function VisionCard() {
  const { S, roster, nav } = useApp();
  type V = { n: number; vs: number; min: number; wp: number; wpn: number; wk: number; wkn: number; cw: number; cwn: number; dv: number; dn: number };
  const m: Record<string, V> = {};
  S.scrims.forEach((s) => s.games.forEach((g) => g.picks.forEach((p, j) => {
    if (p.vs == null) return;
    const o = (m[p.pid] ||= { n: 0, vs: 0, min: 0, wp: 0, wpn: 0, wk: 0, wkn: 0, cw: 0, cwn: 0, dv: 0, dn: 0 });
    o.n++; o.vs += p.vs; o.min += (g.dur || 0) / 60;
    if (p.wp != null) { o.wp += p.wp; o.wpn++; }
    if (p.wk != null) { o.wk += p.wk; o.wkn++; }
    if (p.cw != null) { o.cw += p.cw; o.cwn++; }
    const e = (g.epicks || [])[j];
    if (e && e.vs != null) { o.dv += p.vs - e.vs; o.dn++; }
  })));
  if (!Object.keys(m).length) return null;
  const f = (t: number, n: number, d = 1) => (n ? (t / n).toFixed(d) : "—");
  return (
    <div className="pp-card" style={{ marginBottom: 14 }}>
      <h2><UiIcon name="eye" />Vision</h2>
      <div className="scroll">
        <table className="vis">
          <thead>
            <tr><th>Joueur</th><th className="c">Score moy.</th><th className="c">Vision / min</th><th className="c">Wards posées</th><th className="c">Wards détruites</th><th className="c">Pinks</th><th className="c">Écart vs vis-à-vis</th></tr>
          </thead>
          <tbody>
            {roster.map((p) => {
              const o = m[p.id];
              const dv = o && o.dn ? Math.round(o.dv / o.dn) : null;
              return (
                <tr key={p.id}>
                  <td><span className="ri vri"><RoleIcon role={p.role} /></span><b className="plk" role="link" tabIndex={0} onClick={() => nav("stats", p.id)}>{p.name}</b></td>
                  <td className="c"><b>{o ? f(o.vs, o.n, 0) : "—"}</b></td>
                  <td className="c">{o && o.min ? (o.vs / o.min).toFixed(2) : "—"}</td>
                  <td className="c">{o ? f(o.wp, o.wpn) : "—"}</td>
                  <td className="c">{o ? f(o.wk, o.wkn) : "—"}</td>
                  <td className="c">{o ? f(o.cw, o.cwn) : "—"}</td>
                  <td className="c">{dv == null ? "—" : <span className={`pp-gd ${gdc(dv)}`}>{fD(dv)}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mut" style={{ fontSize: 12, marginTop: 8 }}>Moyennes par game. Disponible pour les parties importées depuis le client (ou saisies avec la vision).</div>
    </div>
  );
}

/** Par phase de jeu (moyenne sur les scrims) : part de l'or gagné et participation aux kills. */
function PhaseCard({ only }: { only?: string }) {
  const { S, roster } = useApp();
  const games = S.scrims.flatMap((s) => s.games);
  const per = games.map((g) => ({ gold: goldShareByPhase(g), kp: kpByPhase(g) }));
  if (!per.some((x) => Object.keys(x.gold).length || Object.keys(x.kp).length)) return null;
  const list = only ? roster.filter((p) => p.id === only) : roster;
  const ids = roster.map((p) => p.id);
  const rows: PhaseRow[] = list.map((pl) => ({
    key: pl.id, name: pl.name, color: colorOf(ids, pl.id, 0),
    gold: avgPhases(per.map((x) => x.gold[pl.id]).filter(Boolean) as (number | null)[][]),
    kp: avgPhases(per.map((x) => x.kp[pl.id]).filter(Boolean) as (number | null)[][]),
  }));
  return (
    <div className="pp-card" style={{ marginBottom: 14 }}>
      <h2>Par phase de jeu</h2>
      <PhaseTable rows={rows} note="Moyennes sur les scrims où la donnée existe. Part de l’or : sur l’or gagné par l’équipe pendant la phase (20 % = part égale)." />
    </div>
  );
}

/** Répartition par joueur (camemberts) : dégâts, pinks, solo kills, solo morts. */
function ShareCharts() {
  const { S, roster } = useApp();
  // Moyenne par game de chaque joueur (sur les games où la donnée existe).
  const avgBy = (f: (p: Pick) => number | null | undefined) => roster.map((pl, i) => {
    const v = S.scrims.flatMap((s) => s.games.flatMap((g) => g.picks.filter((x) => x.pid === pl.id).map(f))).filter((x): x is number => x != null);
    return { key: pl.id, name: pl.name, color: PLAYER_COLORS[i % PLAYER_COLORS.length], value: v.length ? v.reduce((a, c) => a + c, 0) / v.length : 0 };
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
  const gs = [...S.scrims].sort(byDate).flatMap((s) => s.games);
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

// ------------------------------------------------------------------ profil joueur
type Avg = { v: number; n: number; t: number } | null;

function Modal({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: string; sub: string; children: React.ReactNode }) {
  const x = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const last = document.activeElement as HTMLElement | null;
    x.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("keydown", k); if (last?.isConnected) last.focus({ preventScroll: true }); };
  }, [open, onClose]);
  return (
    <div className={`gdm${open ? " on" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gdm-c" role="dialog" aria-modal="true" aria-label={title}>
        <button ref={x} className="gdm-x" onClick={onClose} aria-label="Fermer">✕</button>
        <h2>{title}</h2><div className="gdm-s">{sub}</div>
        <div className="gdm-g">{children}</div>
      </div>
    </div>
  );
}

function PlayerStats({ pid }: { pid: string }) {
  const { S, nav } = useApp();
  const [modal, setModal] = useState<null | "gdm" | "gom" | "skm" | "vsm">(null);
  const close = () => setModal(null);
  const pl = S.players.find((x) => x.id === pid)!;
  // Lien op.gg à partir du Riot ID « Nom#TAG » et de la région de l'équipe.
  const [rn, rt] = (pl.riotId || "").split("#");
  const opgg = rn && rt ? `https://op.gg/lol/summoners/${S.region || "euw"}/${encodeURIComponent(rn.trim())}-${encodeURIComponent(rt.trim())}` : null;
  const R = plRows(S, pid);
  if (!R.length) {
    return (
      <div className="pp-hero"><div className="pp-id"><h1>{pl.name}</h1><span className="pp-role"><RoleIcon role={pl.role} />{pl.role}</span>
        <div className="pp-sub">Aucune game enregistrée pour ce joueur.</div></div></div>
    );
  }
  const sum = (a: PlRow[], f: (x: PlRow) => number) => a.reduce((t, x) => t + f(x), 0);
  const n = R.length, w = R.filter((x) => x.win).length;
  const K = sum(R, (x) => x.p.k), D = sum(R, (x) => x.p.d), A = sum(R, (x) => x.p.a);
  const f1 = (v: number) => v.toFixed(1);
  const kdaAll = (sum(R, (x) => (x.p.k + x.p.a) / Math.max(1, x.p.d)) / n).toFixed(2);
  const kpR = R.filter((x) => x.tk > 0), kpN = kpR.length ? Math.round((100 * sum(kpR, (x) => (x.p.k + x.p.a) / x.tk)) / kpR.length) : null;
  const csR = R.filter((x) => x.p.cs > 0 && x.min > 0), cspm = csR.length ? sum(csR, (x) => x.p.cs) / sum(csR, (x) => x.min) : null;
  const csP = R.filter((x) => x.p.cs > 0), csAvg = csP.length ? Math.round(sum(csP, (x) => x.p.cs) / csP.length) : null;
  const gR = R.filter((x) => x.p.g > 0), gAvg = gR.length ? Math.round(sum(gR, (x) => x.p.g) / gR.length) : null;
  const gdR = R.filter((x) => x.e && x.p.g > 0 && x.e.g > 0), gdAvg = gdR.length ? Math.round(sum(gdR, (x) => x.p.g - x.e!.g) / gdR.length) : null;
  type O = { n: number; w: number; k: number; d: number; a: number; cs: number; mn: number; gd: number; gn: number; kr: number };
  const grp = (get: (x: PlRow) => string | undefined) => {
    const m: Record<string, O> = {};
    R.forEach((x) => {
      const c = get(x); if (!c) return;
      const o = (m[c] ||= { n: 0, w: 0, k: 0, d: 0, a: 0, cs: 0, mn: 0, gd: 0, gn: 0, kr: 0 });
      o.n++; o.kr += (x.p.k + x.p.a) / Math.max(1, x.p.d); if (x.win) o.w++; o.k += x.p.k; o.d += x.p.d; o.a += x.p.a;
      if (x.p.cs > 0 && x.min > 0) { o.cs += x.p.cs; o.mn += x.min; }
      if (x.e && x.p.g > 0 && x.e.g > 0) { o.gd += x.p.g - x.e.g; o.gn++; }
    });
    return Object.entries(m).sort((a, b) => b[1].n - a[1].n || b[1].w - a[1].w);
  };
  const poolE = grp((x) => x.p.champ), main = poolE[0];
  const wr = Math.round((100 * w) / n), C = 2 * Math.PI * 40, form = R.slice(0, 10).reverse();
  const best = plBest(S, pid) || (main ? main[0] : "");
  const avgBy = (f: (x: PlRow) => number | null | undefined): Avg => {
    const a = R.map(f).filter((v): v is number => v != null && isFinite(v));
    const t = a.reduce((u, v) => u + v, 0);
    return a.length ? { v: t / a.length, n: a.length, t } : null;
  };
  const g15 = avgBy((x) => x.p.gd15), g25 = avgBy((x) => x.p.gd25), sk = avgBy((x) => x.p.sk), sdv = avgBy((x) => x.p.sd);
  const tdm = (x: PlRow) => x.g.picks.reduce((u, q) => u + (q.dmg || 0), 0);
  const dsh = avgBy((x) => (x.p.dmg != null && tdm(x) > 0 ? (100 * x.p.dmg) / tdm(x) : null));
  const dpm = avgBy((x) => (x.p.dmg != null && x.min > 0 ? x.p.dmg / x.min : null));
  const tgd = (x: PlRow) => x.g.picks.reduce((u, q) => u + (q.g || 0), 0);
  const gpc = avgBy((x) => (x.p.g > 0 && tgd(x) > 0 ? (100 * x.p.g) / tgd(x) : null));
  const gpm = avgBy((x) => (x.p.g > 0 && x.min > 0 ? x.p.g / x.min : null));
  const vsA = avgBy((x) => x.p.vs), vpm = avgBy((x) => (x.p.vs != null && x.min > 0 ? x.p.vs / x.min : null));
  const wpA = avgBy((x) => x.p.wp), wkA = avgBy((x) => x.p.wk), cwA = avgBy((x) => x.p.cw);
  const vdA = avgBy((x) => (x.p.vs != null && x.e && x.e.vs != null ? x.p.vs - x.e.vs : null));
  const cdA = avgBy((x) => (x.p.cw != null && x.e && x.e.cw != null ? x.p.cw - x.e.cw : null));
  /** Encadré d'écart moyen face au vis-à-vis (vert si en avance, rouge sinon). */
  const gapBox = (l: string, o: Avg, dec: number) => {
    const v = o ? Number(o.v.toFixed(dec)) : 0;
    const txt = !o ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(dec).replace(".", ",");
    return (
      <div className="pp-k" style={css({ "--c": !o ? "var(--mut)" : v >= 0 ? "var(--ok)" : "var(--ko)" })}>
        <span>{l}</span><b>{o ? <span className={`pp-gd ${gdc(v)}`} style={{ fontSize: 40 }}>{txt}</span> : "—"}</b>
        <small>{o ? `par game · ${onG(o)}` : "Non saisi"}</small>
      </div>
    );
  };
  const onG = (o: NonNullable<Avg>) => `sur ${plural(o.n, "game")}`;
  const GdTag = ({ v, size }: { v: number | null; size?: number }) => v == null ? <span className="mut">—</span> : (
    <span className={`pp-gd ${gdc(v)}`} style={size ? { fontSize: size } : undefined}>{fD(v)}<UiIcon name="gold" cls="g" /></span>
  );
  const mBox = (l: string, o: Avg) => (
    <div className="pp-k" style={css({ "--c": !o ? "var(--mut)" : o.v >= 0 ? "var(--ok)" : "var(--ko)" })}>
      <span>{l}</span><b>{o ? <GdTag v={Math.round(o.v)} size={40} /> : "—"}</b><small>{o ? onG(o) : "Non saisi"}</small>
    </div>
  );
  const big = (l: string, c: string, ic: string, o: Avg, fmt: (o: NonNullable<Avg>) => string, sm: (o: NonNullable<Avg>) => string) => (
    <div className="pp-k" style={css({ "--c": c })}>
      <span>{l}</span><b>{o ? <span style={{ fontSize: 40 }}><UiIcon name={ic} />{fmt(o)}</span> : "—"}</b><small>{o ? sm(o) : "Non saisi"}</small>
    </div>
  );
  const nBox = (c: string, l: string, ic: string, o: Avg, fmt: (o: NonNullable<Avg>) => string, sm: (o: NonNullable<Avg>) => string, bar?: (o: NonNullable<Avg>) => number) => (
    <div className="pp-k" style={css({ "--c": c })}>
      <span>{l}</span><b>{o ? <><UiIcon name={ic} />{fmt(o)}</> : "—"}</b><small>{o ? sm(o) : "Non saisi"}</small>
      {o && bar ? <div className="pp-bar"><i style={{ width: Math.min(100, bar(o)) + "%" }} /></div> : null}
    </div>
  );
  const clk = (id: "gdm" | "gom" | "skm" | "vsm") => ({
    role: "button", tabIndex: 0, onClick: () => setModal(id),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") setModal(id); },
  });

  return (
    <>
      <div className="pp-hero">
        {best && <img className="pp-bg" src={`https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${chId(best)}_0.jpg`} onError={(e) => e.currentTarget.remove()} decoding="async" alt="" />}
        <div className="pp-av"><PpImg c={main && main[0]} w={96} h={96} /></div>
        <div className="pp-id">
          <h1>{pl.name}</h1><span className="pp-role"><RoleIcon role={pl.role} />{pl.role}</span>
          {opgg && <a className="pp-og" href={opgg} target="_blank" rel="noopener noreferrer" title={`Profil op.gg de ${pl.riotId}`}>op.gg ↗</a>}
          <div className="pp-sub">
            {best ? <>Meilleur champion : <b>{best}</b></> : "Aucun champion saisi"}
          </div>
          <div className="pp-form" title="Forme récente (de la plus ancienne à la plus récente)">{form.map((x, i) => <i key={i} className={x.win ? "w" : ""} />)}</div>
        </div>
        <div className="pp-rec">
          <div className="pp-ring">
            <svg width="96" height="96" viewBox="0 0 96 96">
              <circle cx="48" cy="48" r="40" fill="none" stroke="var(--pn2)" strokeWidth="9" />
              <circle cx="48" cy="48" r="40" fill="none" stroke={rc(wr)} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${((C * w) / n).toFixed(1)} ${C.toFixed(1)}`} />
            </svg>
            <b>{wr}%</b>
          </div>
          <span>{w}V – {n - w}D · {plural(n, "game")}</span>
        </div>
      </div>
      <Carousel className="pp-kpis" size="s" label="Chiffres clés">
        <div className="pp-k" style={css({ "--c": "var(--ac)" })}><span>KDA moyen</span><b><UiIcon name="kill" />{kdaAll}</b><small>{f1(K / n)} / {f1(D / n)} / {f1(A / n)}</small></div>
        <div className="pp-k" style={css({ "--c": "#a78bfa" })}><span>Participation aux kills</span><b>{kpN == null ? "—" : kpN + "%"}</b>{kpN == null ? null : <div className="pp-bar"><i style={{ width: kpN + "%" }} /></div>}</div>
        <div className="pp-k" style={css({ "--c": "var(--may)" })}><span>CS / min</span><b><UiIcon name="minion" />{cspm == null ? "—" : f1(cspm)}</b><small>{csAvg == null ? "Durée ou CS non saisis" : csAvg + " CS en moyenne"}</small></div>
        <div className="pp-k clk" title="Voir le gold % et le gold par minute" style={css({ "--c": "#f0b44c" })} {...clk("gom")}>
          <span>Or moyen<em className="ghint">% / par min ›</em></span><b><UiIcon name="gold" />{gAvg == null ? "—" : nf(gAvg)}</b>
        </div>
        <div className="pp-k clk" title="Voir le détail à 15 et 25 min" style={css({ "--c": gdAvg == null ? "var(--mut)" : gdAvg >= 0 ? "var(--ok)" : "var(--ko)" })} {...clk("gdm")}>
          <span>Gold diff<em className="ghint">15 / 25 min ›</em></span><b>{gdAvg == null ? "—" : <GdTag v={gdAvg} size={28} />}</b>
          <small>{gdR.length ? "sur " + plural(gdR.length, "game") : "Or non saisi"}</small>
        </div>
        <div className="pp-k clk" title="Voir solo kills et solo deaths" style={css({ "--c": "var(--ac)" })} {...clk("skm")}>
          <span>Solo kills<em className="ghint">kills / deaths ›</em></span><b>{sk ? <><UiIcon name="kill" />{f1(sk.v)}</> : "—"}</b>
          <small>{sk ? `moy. par game · ${sk.t} au total` : "Non saisi"}</small>
        </div>
        {nBox("#e8743c", "Dégâts %", "dmg", dsh, (o) => f1(o.v) + "%", (o) => `de l’équipe · ${onG(o)}`, (o) => o.v)}
        {nBox("#e8743c", "Dégâts / min", "dmg", dpm, (o) => nf(Math.round(o.v)), (o) => `par minute · ${onG(o)}`)}
        <div className="pp-k clk" title="Voir wards posées, détruites et pinks" style={css({ "--c": "#2dd4bf" })} {...clk("vsm")}>
          <span>Score de vision<em className="ghint">wards ›</em></span><b>{vsA ? <><UiIcon name="eye" />{Math.round(vsA.v)}</> : "—"}</b>
          <small>{vsA ? `${vpm ? vpm.v.toFixed(2) + " / min · " : ""}${onG(vsA)}` : "Non saisi"}</small>
        </div>
      </Carousel>
      <Modal open={modal === "gdm"} onClose={close} title="Gold diff" sub={`${pl.name} · écart d’or moyen face au vis-à-vis`}>
        {mBox("À 15 min", g15)}{mBox("À 25 min", g25)}
      </Modal>
      <Modal open={modal === "gom"} onClose={close} title="Or" sub={`${pl.name} · part d’or de l’équipe et or par minute`}>
        {big("Gold %", "#f0b44c", "gold", gpc, (o) => f1(o.v) + "%", (o) => `de l’équipe · ${onG(o)}`)}
        {big("Gold / min", "#f0b44c", "gold", gpm, (o) => nf(Math.round(o.v)), (o) => `par minute · ${onG(o)}`)}
      </Modal>
      <Modal open={modal === "skm"} onClose={close} title="Solo kills / deaths" sub={`${pl.name} · moyenne par game`}>
        {big("Solo kills", "var(--ok)", "kill", sk, (o) => f1(o.v), (o) => `moy. par game · ${o.t} au total`)}
        {big("Solo deaths", "var(--ko)", "death", sdv, (o) => f1(o.v), (o) => `moy. par game · ${o.t} au total`)}
      </Modal>
      <Modal open={modal === "vsm"} onClose={close} title="Vision" sub={`${pl.name} · moyenne par game`}>
        {big("Pinks achetées", "#e879f9", "eye", cwA, (o) => o.v.toFixed(1), (o) => `${o.t} au total · ${onG(o)}`)}
        {gapBox("Écart de pinks vs vis-à-vis", cdA, 1)}
        {big("Wards posées", "#2dd4bf", "eye", wpA, (o) => o.v.toFixed(1), (o) => `${o.t} au total · ${onG(o)}`)}
        {big("Wards détruites", "#f0b44c", "eye", wkA, (o) => o.v.toFixed(1), (o) => `${o.t} au total · ${onG(o)}`)}
      </Modal>
      <PhaseCard only={pid} />
      <PlacementCard pid={pid} />
      <Carousel className="pp-two" label="Champions et profil">
        <div className="pp-card">
          <h2>Champions joués</h2>
          <div className="pp-list">
            {poolE.length ? poolE.map(([c, o]) => (
              <div className="pp-row" key={c}>
                <PpImg c={c} w={52} h={52} />
                <div className="pp-name"><b>{c}</b><span>{plural(o.n, "game")} · {o.w}V–{o.n - o.w}D · KDA moy. {(o.kr / o.n).toFixed(2)}{o.mn ? ` · ${f1(o.cs / o.mn)} cs/min` : ""}</span></div>
                <WrBar w={o.w} n={o.n} />
              </div>
            )) : <div className="mut">Aucun champion saisi.</div>}
          </div>
        </div>
        <div className="pp-card"><Radar pid={pid} name={pl.name} all={R} /></div>
      </Carousel>
      <div className="pp-card">
        <h2>Historique</h2>
        {R.map((x, i) => {
          const gdv = x.e && x.p.g > 0 && x.e.g > 0 ? x.p.g - x.e.g : null, k = x.p;
          const patch = gpch(x.s, x.g);
          return (
            <div className="pp-g clk" key={i} role="link" tabIndex={0} title="Voir cette game"
              onClick={() => { nav(x.s.kind === "tournoi" ? "tournois" : "scrims", `${x.s.id}:${x.gi}`); window.scrollTo(0, 0); }}
              onKeyDown={(e) => { if (e.key === "Enter") nav(x.s.kind === "tournoi" ? "tournois" : "scrims", `${x.s.id}:${x.gi}`); }}>
              <i className={`pp-st ${x.win ? "w" : ""}`} />
              <PpImg c={k.champ} w={56} h={56} />
              <div className="pp-name">
                <b>{x.s.opp} <span className={`rs ${x.win ? "fw" : "fl"}`}>{x.win ? "WIN" : "LOSS"}</span></b>
                <span>{k.champ ? k.champ + " · " : ""}G{x.gi + 1} · {fd(x.s.date)}{x.g.dur ? " · " + fT(x.g.dur) : ""}{patch ? " · Patch " + patch : ""}</span>
              </div>
              <div className="pp-kda"><b><em>{k.k}</em> / <em className="d">{k.d}</em> / <em>{k.a}</em></b><span>KDA {((k.k + k.a) / Math.max(1, k.d)).toFixed(2)}</span></div>
              <div className="pp-cs"><b>{k.cs ? k.cs + " CS" : "—"}</b><span>{k.cs && x.min ? f1(k.cs / x.min) + "/min" : ""}</span></div>
              <div className="pp-gdc"><GdTag v={gdv} /><span>Gold diff</span></div>
              <div className="pp-vs">{x.e && x.e.champ ? <><span className="pp-vsb">VS</span><PpImg c={x.e.champ} w={48} h={48} /></> : null}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Radar({ name, all }: { pid: string; name: string; all: PlRow[] }) {
  const [opp, setOpp] = useState("");
  const [sid, setSid] = useState("");
  const opps = [...new Set(all.map((x) => x.s.opp))];
  const o = opps.includes(opp) ? opp : "";
  const sc = [...new Map(all.filter((x) => !o || x.s.opp === o).map((x) => [x.s.id, x.s])).values()];
  const si = sc.some((s) => s.id === sid) ? sid : "";
  const rows = all.filter((x) => (!o || x.s.opp === o) && (!si || x.s.id === si));
  const w = rows.filter((x) => x.win).length;
  const sel = RD_AX.map((a) => rdMean(rows, a)), base = RD_AX.map((a) => rdMean(all, a));
  const N = RD_AX.length, cx = 230, cy = 185, Rr = 120;
  const nr = (v: number | null, a: (typeof RD_AX)[number]) => (v == null ? 0 : Math.max(0, Math.min(1, (v - a.a) / (a.b - a.a))));
  const P = (i: number, r: number) => { const t = -Math.PI / 2 + (i * 2 * Math.PI) / N; return [cx + Rr * r * Math.cos(t), cy + Rr * r * Math.sin(t)]; };
  const poly = (vals: (number | null)[]) => vals.map((v, i) => P(i, nr(v, RD_AX[i])).map((x) => x.toFixed(1)).join(",")).join(" ");
  const cur = sc.find((s) => s.id === si);
  const lab = si && cur ? `Scrim du ${fd(cur.date)} contre ${o || cur.opp}` : o ? `Contre ${o}` : "Toutes les games";
  return (
    <>
      <h2>Performances</h2>
      <div className="rd-bar">
        <select aria-label="Adversaire" value={o} onChange={(e) => { setOpp(e.target.value); setSid(""); }}>
          <option value="">Tous les adversaires</option>
          {opps.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <select aria-label="Scrim" value={si} onChange={(e) => setSid(e.target.value)}>
          <option value="">Tous les scrims</option>
          {sc.map((s) => <option key={s.id} value={s.id}>{fd(s.date)} · {s.opp} · BO{fmtOf(s)}</option>)}
        </select>
      </div>
      <div className="rd-lg"><span><i />{name} · {lab}</span><span><i className="b" />Sa moyenne (toutes ses games)</span></div>
      <div className="mut" style={{ fontSize: 12.5, marginBottom: 2 }}>{plural(rows.length, "game")} · {w}V – {rows.length - w}D</div>
      <svg viewBox="0 0 460 375" style={{ width: "100%", maxWidth: 460, margin: "0 auto", display: "block" }} role="img" aria-label={`Radar des performances de ${name}`}>
        {[0.25, 0.5, 0.75, 1].map((t) => (
          <polygon key={t} points={RD_AX.map((_, i) => P(i, t).map((x) => x.toFixed(1)).join(",")).join(" ")} fill={t === 1 ? "rgba(255,255,255,.025)" : "none"} stroke="rgba(255,255,255,.11)" />
        ))}
        {RD_AX.map((a, i) => {
          const [x, y] = P(i, 1), [lx, ly] = P(i, 1.2);
          return (
            <g key={a.l}>
              <line x1={cx} y1={cy} x2={x.toFixed(1)} y2={y.toFixed(1)} stroke="rgba(255,255,255,.08)" />
              <text x={lx.toFixed(1)} y={(ly + 4).toFixed(1)} textAnchor={lx > cx + 6 ? "start" : lx < cx - 6 ? "end" : "middle"} fontSize="12" fill={sel[i] == null ? "#5d6580" : "#8b94b0"}>{a.l}</text>
            </g>
          );
        })}
        <polygon points={poly(base)} fill="rgba(170,180,255,.07)" stroke="#aab4ff" strokeWidth="1.6" strokeDasharray="5 4" />
        <polygon points={poly(sel)} fill="rgba(245,197,66,.28)" stroke="#f5c542" strokeWidth="2" strokeLinejoin="round" />
        {sel.map((v, i) => {
          if (v == null) return null;
          const [x, y] = P(i, nr(v, RD_AX[i]));
          return <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="3.2" fill="#f5c542"><title>{RD_AX[i].l} : {RD_AX[i].t(v)}</title></circle>;
        })}
      </svg>
    </>
  );
}
