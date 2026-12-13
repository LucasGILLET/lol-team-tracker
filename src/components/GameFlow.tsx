/**
 * Déroulé d'une game : kills par minute (nous au-dessus de l'axe, adversaire en dessous)
 * et objectifs pris par chaque équipe (dragons, larves, Héraut, Baron, tourelles, inhibiteurs).
 */
import { useEffect, useRef, useState } from "react";
import type { Game, GameEvent } from "../lib/types";
import { Figures } from "./Figures";

const BLUE = "var(--blue)", RED = "var(--red)";
const DRAKE: Record<string, [string, string]> = {
  FIRE: ["Infernal", "#f97316"], WATER: ["Océan", "#3b82f6"], AIR: ["Nuages", "var(--mut)"], EARTH: ["Montagne", "#b45309"],
  HEXTECH: ["Hextech", "#22d3ee"], CHEMTECH: ["Chimtech", "#84cc16"], ELDER: ["Ancestral", "var(--gold)"],
};
const LANE: Record<string, string> = { TOP: "Top", MID: "Mid", BOT: "Bot" };
const TIER: Record<string, string> = { OUTER: "T1", INNER: "T2", BASE: "T3", NEXUS: "Nexus" };
const OBJ_LABEL: Record<string, string> = { dragon: "Dragon", grubs: "Larves du Néant", herald: "Héraut", baron: "Baron Nashor", atakhan: "Atakhan", tower: "Tourelle", inhib: "Inhibiteur" };
const OBJ_ORDER = ["dragon", "grubs", "herald", "baron", "atakhan", "tower", "inhib"];

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t) % 60).padStart(2, "0")}`;

function objName(e: GameEvent) {
  if (e.k === "dragon") return `Dragon ${DRAKE[e.sub || ""]?.[0] || ""}`.trim();
  if (e.k === "tower") { const [l, t] = (e.sub || "").split("|"); return `Tourelle ${LANE[l] || l || ""} ${TIER[t] || ""}`.trim(); }
  if (e.k === "inhib") return `Inhibiteur ${LANE[e.sub || ""] || ""}`.trim();
  return OBJ_LABEL[e.k] || e.k;
}

/** Glyphe d'objectif dans une boîte 24×24. */
function Glyph({ k, sub }: { k: string; sub?: string }) {
  const fill = k === "dragon" ? DRAKE[sub || ""]?.[1] || "var(--fg)" : "var(--fg)";
  switch (k) {
    case "dragon": return <path style={{ fill }} d="M12 2c1 3.5 5 5.5 5 10.5A5 5 0 0 1 7 12.5c0-2.4 1.4-4 2.6-5.3.3 1.8 1.2 2.8 2.4 3.3C11.4 8 11.5 5 12 2z" />;
    case "baron": case "atakhan": return <path fill={k === "baron" ? "var(--lilac)" : "var(--red)"} fillRule="evenodd" d="M12 3C7 3 4 7.5 4 12c0 3 1.2 5.5 3 7l1.5-3 2 2.5L12 16l1.5 2.5 2-2.5L17 19c1.8-1.5 3-4 3-7 0-4.5-3-9-8-9zm-3 8.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z" />;
    case "herald": return <path fill="var(--lilac)" fillRule="evenodd" d="M12 5C6.5 5 3 12 3 12s3.5 7 9 7 9-7 9-7-3.5-7-9-7zm0 10.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z" />;
    case "grubs": return <g fill="var(--lilac)"><circle cx="7" cy="9" r="3.4" /><circle cx="17" cy="9" r="3.4" /><circle cx="12" cy="17" r="3.4" /></g>;
    case "tower": return <path style={{ fill }} d="M7 3h2.5v2H11V3h2v2h1.5V3H17v5l-1.6 1.6L16 21H8l.6-11.4L7 8z" />;
    case "inhib": return <path fill="var(--gold)" d="M12 2l6 4.5v11L12 22l-6-4.5v-11z" />;
    default: return <circle cx="12" cy="12" r="5" style={{ fill }} />;
  }
}

interface Tip { x: number; y: number; lines: { c?: string; t: string }[] }

export function GameFlow({ g, team, opp }: { g: Game; team: string; opp: string }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [hc, setHc] = useState<string | null>(null); // paquet d'objectifs survolé (écarté)
  // Largeur réelle du graphique : il est dessiné à la taille de l'écran, pour garder textes et icônes lisibles sur téléphone.
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(720);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const evs = g.events || [];
  if (!evs.length) return null;
  const ours = g.side === "Red" ? RED : BLUE, theirs = g.side === "Red" ? BLUE : RED;
  const dur = Math.max(g.dur || 0, ...evs.map((e) => e.t + 20));
  const N = Math.max(1, Math.ceil(dur / 60));
  const kills = evs.filter((e) => e.k === "kill");
  const usK = Array(N).fill(0), themK = Array(N).fill(0);
  kills.forEach((e) => { const m = Math.min(N - 1, Math.floor(e.t / 60)); (e.us ? usK : themK)[m]++; });
  const maxK = Math.max(1, ...usK, ...themK);
  // Pic d'action : fenêtre de 3 minutes avec le plus de kills (les deux équipes).
  let peak = { m: 0, n: 0 };
  for (let m = 0; m < N; m++) {
    const n = [0, 1, 2].reduce((t, d) => t + (usK[m + d] || 0) + (themK[m + d] || 0), 0);
    if (n > peak.n) peak = { m, n };
  }
  const objs = evs.filter((e) => e.k !== "kill").sort((a, b) => a.t - b.t);

  // Géométrie (viewBox)
  const W = Math.max(300, Math.min(cw || 720, 1100)), L = 26, R = 10, PW = W - L - R, bw = PW / N;
  const OBJ_US = 15, TOP = 36, AX = 104, BOT = 172, OBJ_THEM = 193, H = 226;
  const hy = (AX - TOP) / maxK;
  const x = (t: number) => L + (t / 60) * bw;
  const bar = (m: number, n: number, up: boolean) => {
    if (!n) return "";
    const w = Math.max(2, bw - 3), x0 = L + m * bw + (bw - w) / 2, h = n * hy, r = Math.min(3, w / 2, h);
    return up
      ? `M${x0},${AX} V${AX - h + r} Q${x0},${AX - h} ${x0 + r},${AX - h} H${x0 + w - r} Q${x0 + w},${AX - h} ${x0 + w},${AX - h + r} V${AX} Z`
      : `M${x0},${AX} V${AX + h - r} Q${x0},${AX + h} ${x0 + r},${AX + h} H${x0 + w - r} Q${x0 + w},${AX + h} ${x0 + w},${AX + h - r} V${AX} Z`;
  };
  // Marqueurs d'objectifs : placés à leur minute exacte ; ceux qui tombent au même moment
  // se superposent (léger décalage pour voir la pile) au lieu de s'étaler.
  // Objectifs proches dans le temps = un paquet : empilés (léger décalage) au repos,
  // écartés côte à côte quand on survole le paquet.
  type Mk = { e: GameEvent; cx: number; sx: number };
  const clusters = (list: GameEvent[]): Mk[][] => {
    const out: Mk[][] = [];
    let last = -99;
    list.forEach((e) => {
      const at = x(e.t);
      if (at - last < 12 && out.length) {
        const cl = out[out.length - 1];
        cl.push({ e, cx: Math.min(last + 5, W - R - 9), sx: 0 });
        last = last + 5;
      } else {
        out.push([{ e, cx: Math.min(at, W - R - 9), sx: 0 }]);
        last = at;
      }
    });
    // Positions écartées : 22 px entre icônes, centrées sur le paquet et gardées dans le graphique.
    out.forEach((cl) => {
      const n = cl.length, mid = (cl[0].cx + cl[n - 1].cx) / 2, step = 22;
      let start = mid - ((n - 1) * step) / 2;
      start = Math.max(L + 10, Math.min(start, W - R - 10 - (n - 1) * step));
      cl.forEach((m, k) => { m.sx = start + k * step; });
    });
    return out;
  };
  const usC = clusters(objs.filter((e) => e.us)), themC = clusters(objs.filter((e) => !e.us));
  const ticks = []; for (let m = 5; m < N; m += 5) ticks.push(m);
  const tot = (us: boolean) => kills.filter((e) => e.us === us).length;
  const show = (cx: number, cy: number, lines: Tip["lines"]) => setTip({ x: (cx / W) * 100, y: cy, lines });
  const present = OBJ_ORDER.filter((k) => objs.some((e) => e.k === k));

  return (
    <div className="flow">
      <div className="flow-h">
        <b>Déroulé de la partie</b>
        <span className="flow-k"><i style={{ background: ours }} />{tot(true)}<span className="mut">–</span>{tot(false)}<i style={{ background: theirs }} /> kills</span>
        {peak.n > 0 && <span className="flow-p">Pic d’action : {peak.m}–{Math.min(N, peak.m + 3)} min · {peak.n} kills</span>}
      </div>
      <div className="flow-c" ref={box} onMouseLeave={() => setTip(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Kills par minute : ${team} ${tot(true)}, ${opp} ${tot(false)}`}>
          {peak.n > 1 && <rect x={L + peak.m * bw} y={TOP - 6} width={Math.min(3, N - peak.m) * bw} height={BOT - TOP + 12} rx="6" className="flow-peak" />}
          {ticks.map((m) => (
            <g key={m}>
              <line x1={L + m * bw} x2={L + m * bw} y1={TOP} y2={BOT} className="flow-grid" />
              <text x={L + m * bw} y={H - 6} textAnchor="middle" className="flow-t">{m}</text>
            </g>
          ))}
          <text x={L} y={H - 6} textAnchor="middle" className="flow-t">0</text>
          <text x={L - 8} y={TOP + 4} textAnchor="end" className="flow-t">{maxK}</text>
          <text x={L - 8} y={BOT + 4} textAnchor="end" className="flow-t">{maxK}</text>
          {usK.map((n, m) => <path key={"u" + m} d={bar(m, n, true)} fill={ours} />)}
          {themK.map((n, m) => <path key={"t" + m} d={bar(m, n, false)} fill={theirs} />)}
          <line x1={L} x2={W - R} y1={AX} y2={AX} className="flow-axis" />
          {/* zones de survol par minute (plus larges que les barres) */}
          {usK.map((_, m) => {
            const list = kills.filter((e) => Math.min(N - 1, Math.floor(e.t / 60)) === m);
            return (
              <rect key={"h" + m} x={L + m * bw} y={TOP - 6} width={bw} height={BOT - TOP + 12} fill="transparent"
                onMouseEnter={() => show(L + (m + 0.5) * bw, AX, [
                  { t: `Minute ${m}–${m + 1} · ${usK[m]} / ${themK[m]} kills` },
                  ...list.map((e) => ({ c: e.us ? ours : theirs, t: `${mmss(e.t)} · ${e.a || "Exécution"} → ${e.b || "?"}` })),
                ])} />
            );
          })}
          {/* traits vers l'axe, à la minute exacte de chaque objectif */}
          {objs.map((e, i) => (
            <line key={"l" + i} x1={x(e.t)} x2={x(e.t)} y1={e.us ? OBJ_US + 9 : OBJ_THEM - 9} y2={e.us ? TOP - 4 : BOT + 4} stroke={e.us ? ours : theirs} strokeOpacity=".35" />
          ))}
          {[...usC.map((cl, k) => ({ cl, cy: OBJ_US, key: "u" + k })), ...themC.map((cl, k) => ({ cl, cy: OBJ_THEM, key: "t" + k }))].map(({ cl, cy, key }) => {
            const open = hc === key && cl.length > 1;
            const lo = Math.min(...cl.map((m) => (open ? m.sx : m.cx))) - 12, hi = Math.max(...cl.map((m) => (open ? m.sx : m.cx))) + 12;
            return (
              <g key={key} className={`flow-cl${open ? " open" : ""}`} onMouseEnter={() => setHc(key)} onMouseLeave={() => { setHc(null); setTip(null); }}>
                {/* zone de survol : couvre le paquet ouvert pour qu'il ne se referme pas en passant d'une icône à l'autre */}
                <rect x={lo} y={cy - 13} width={hi - lo} height={26} fill="transparent" />
                {cl.map((m, k) => {
                  const px = open ? m.sx : m.cx, col = m.e.us ? ours : theirs;
                  return (
                    <g key={k} className="flow-o" style={{ transform: `translate(${px}px, ${cy}px)` }}
                      onMouseEnter={() => show(px, cy, [{ c: col, t: `${mmss(m.e.t)} · ${objName(m.e)}` }, { t: m.e.us ? team : opp }])}>
                      <circle r="9.5" fill="var(--pn)" stroke={col} strokeWidth="1.6" />
                      <g transform="translate(-6.5 -6.5) scale(.54)"><Glyph k={m.e.k} sub={m.e.sub} /></g>
                    </g>
                  );
                })}
                {/* nombre d'objectifs dans le paquet, tant qu'il est replié */}
                {!open && cl.length > 1 && (
                  <g style={{ transform: `translate(${cl[cl.length - 1].cx + 8}px, ${cy - 8}px)` }} className="flow-n">
                    <circle r="6.5" /><text textAnchor="middle" y="3">{cl.length}</text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        {tip && (
          <div className="flow-tip" style={{ left: `${tip.x}%`, top: tip.y > 120 ? undefined : `${(tip.y / H) * 100}%`, bottom: tip.y > 120 ? `${100 - (tip.y / H) * 100}%` : undefined }}>
            {tip.lines.map((l, i) => <div key={i} className={i ? "" : "flow-tip-h"}>{l.c && <i style={{ background: l.c }} />}{l.t}</div>)}
          </div>
        )}
      </div>
      <div className="flow-lg">
        <span><i style={{ background: ours }} />{team} (en haut)</span>
        <span><i style={{ background: theirs }} />{opp} (en bas)</span>
        <span className="sep" />
        {present.map((k) => (
          <span key={k} className="flow-lgo">
            <svg viewBox="0 0 24 24" width="14" height="14"><Glyph k={k} sub={k === "dragon" ? objs.find((e) => e.k === "dragon")?.sub : undefined} /></svg>{OBJ_LABEL[k]}
          </span>
        ))}
      </div>
      <Figures caption="Kills par tranche de 5 minutes, puis objectifs dans l’ordre"
        head={["Moment", team, opp]}
        rows={[
          ...Array.from({ length: Math.ceil(N / 5) }, (_, i) => {
            const a = i * 5, b = Math.min(N, a + 5), n = (us: boolean) => kills.filter((e) => e.us === us && e.t >= a * 60 && e.t < b * 60).length;
            return [`${a}–${b} min`, `${n(true)} kills`, `${n(false)} kills`];
          }),
          ...objs.map((e) => [mmss(e.t), e.us ? objName(e) : "", e.us ? "" : objName(e)]),
        ]} />
    </div>
  );
}
