/**
 * Carte de la game, rejouable : les 10 champions sur la minimap minute par minute (positions du client,
 * interpolées entre deux minutes pendant la lecture), les kills au moment où ils arrivent,
 * et le trajet d'un champion quand on le sélectionne.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/ctx";
import { chId, ddVer, useDD } from "../lib/dd";
import { fT } from "../lib/format";
import { MAP_H, MAP_W } from "../lib/position";
import type { Game, Pick, Side } from "../lib/types";

const BLUE = "var(--blue)", RED = "var(--red)";
const toXY = (x: number, y: number) => [(Math.min(MAP_W, Math.max(0, x)) / MAP_W) * 100, (1 - Math.min(MAP_H, Math.max(0, y)) / MAP_H) * 100];
const sq = (c: string) => `https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/champion/${chId(c)}.png`;

interface Unit { key: string; champ: string; name: string; ours: boolean; side: Side; pos: number[] }

/** Position (en % de la carte) d'une unité au temps t (minutes, décimal). */
function at(u: Unit, t: number): [number, number] | null {
  const n = Math.floor(u.pos.length / 2);
  if (!n) return null;
  const m = Math.max(0, Math.min(n - 1, Math.floor(t))), m2 = Math.min(n - 1, m + 1), f = Math.min(1, Math.max(0, t - m));
  const x = u.pos[m * 2] + (u.pos[m2 * 2] - u.pos[m * 2]) * f, y = u.pos[m * 2 + 1] + (u.pos[m2 * 2 + 1] - u.pos[m * 2 + 1]) * f;
  return toXY(x, y) as [number, number];
}

export function GameMap({ g, team, opp }: { g: Game; team: string; opp: string }) {
  const { S } = useApp();
  useDD();
  const us: Side = g.side || "Blue", them: Side = us === "Blue" ? "Red" : "Blue";
  const units = useMemo<Unit[]>(() => {
    const name = (p: Pick) => S.players.find((x) => x.id === p.pid)?.name || "";
    return [
      ...g.picks.filter((p) => p.pos?.length).map((p, i) => ({ key: "u" + i, champ: p.champ, name: name(p), ours: true, side: us, pos: p.pos! })),
      ...(g.epicks || []).filter((p) => p.pos?.length).map((p, i) => ({ key: "e" + i, champ: p.champ, name: opp, ours: false, side: them, pos: p.pos! })),
    ];
  }, [g, S.players, us, them, opp]);
  const end = Math.max(0, ...units.map((u) => Math.floor(u.pos.length / 2) - 1));
  const [t, setT] = useState(Math.min(3, end));
  const [play, setPlay] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const raf = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!play) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      const nx = tRef.current + dt * 1.25; // 1 minute de jeu ≈ 0,8 s
      if (nx >= end) { setT(end); setPlay(false); return; }
      tRef.current = nx;
      setT(nx);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [play, end]);

  if (!units.length || end < 1) return null;
  // Kills de la dernière minute (fondus selon leur ancienneté)
  const kills = (g.events || []).filter((e) => e.k === "kill" && e.x != null && e.y != null && e.t <= t * 60 && e.t > (t - 1) * 60);
  const selU = units.find((u) => u.key === sel);
  const trail = selU ? Array.from({ length: Math.floor(t) + 1 }, (_, m) => at(selU, m)).filter(Boolean).concat([at(selU, t)]) as [number, number][] : [];
  const ext = (s: Side) => (s === "Blue" ? BLUE : RED);

  return (
    <div className="flow gmap">
      <div className="flow-h">
        <b>Carte de la game</b>
        <span className="mut small">Positions minute par minute · touche un champion pour voir son trajet</span>
      </div>
      <div className="gmap-g">
        <svg viewBox="0 0 100 100" className="gmap-svg" role="img" aria-label={`Positions des champions à ${fT(Math.round(t * 60))}`}>
          <defs><clipPath id="gm-c"><circle r="3.1" /></clipPath></defs>
          <image href={`https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/map/map11.png`} width="100" height="100" preserveAspectRatio="none" opacity=".6" />
          {trail.length > 1 && <polyline points={trail.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ")} className="gmap-trail" style={{ stroke: ext(selU!.side) }} />}
          {kills.map((e, i) => {
            const [x, y] = toXY(e.x!, e.y!);
            const age = t - e.t / 60;
            return (
              <g key={i} transform={`translate(${x} ${y})`} opacity={Math.max(0.25, 1 - age)} className="gmap-kill">
                <title>{`${fT(e.t)} · ${e.a || "?"} tue ${e.b || "?"}`}</title>
                <circle r="2.2" style={{ fill: e.us ? (us === "Blue" ? BLUE : RED) : (them === "Blue" ? BLUE : RED) }} />
                <path d="M-1.1 -1.1 1.1 1.1M1.1 -1.1-1.1 1.1" />
              </g>
            );
          })}
          {units.map((u) => {
            const p = at(u, t);
            if (!p) return null;
            const on = sel === u.key;
            return (
              <g key={u.key} transform={`translate(${p[0]} ${p[1]})`} className={`gmap-u${on ? " on" : ""}${sel && !on ? " dim" : ""}`}
                onClick={() => setSel(on ? null : u.key)} role="button" aria-label={`${u.champ}${u.ours ? ` (${u.name})` : " (adversaire)"}`}>
                <title>{u.champ}{u.ours ? ` · ${u.name}` : ` · ${u.name}`}</title>
                <circle r="3.8" style={{ fill: ext(u.side) }} />
                <image href={sq(u.champ)} x="-3.1" y="-3.1" width="6.2" height="6.2" clipPath="url(#gm-c)" />
                {u.ours && <circle r="4.4" className="gmap-ours" />}
              </g>
            );
          })}
        </svg>
        <div className="gmap-c">
          <div className="gmap-bar">
            <button className="gmap-play" aria-label={play ? "Pause" : "Lecture"} onClick={() => { if (!play && t >= end) setT(0); setPlay(!play); }}>
              {play ? <svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z" /></svg> : <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>}
            </button>
            <input type="range" min={0} max={end} step={0.05} value={t} aria-label="Minute de jeu"
              onChange={(e) => { setPlay(false); setT(Number(e.target.value)); }} />
            <b className="gmap-t">{fT(Math.round(t * 60))}</b>
          </div>
          <div className="gmap-lg">
            <span><i style={{ background: us === "Blue" ? BLUE : RED }} />{team} <small>({us === "Blue" ? "bleu" : "rouge"}, cerclé de blanc)</small></span>
            <span><i style={{ background: them === "Blue" ? BLUE : RED }} />{opp}</span>
            <span><i className="k">✕</i>kill de la dernière minute</span>
          </div>
          {selU && (
            <p className="mut small" style={{ margin: 0 }}>Trajet de <b style={{ color: "var(--fg)" }}>{selU.champ}</b>{selU.ours ? ` (${selU.name})` : ""} depuis le début. <button className="lnk" onClick={() => setSel(null)}>Masquer</button></p>
          )}
        </div>
      </div>
    </div>
  );
}
