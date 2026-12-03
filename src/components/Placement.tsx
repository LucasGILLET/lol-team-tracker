/** Placement d'un joueur (ou de son vis-à-vis) : carte de chaleur, temps par zone, proximité, kills et morts par zone. */
import { useMemo, useState } from "react";
import { useApp } from "../lib/ctx";
import { ddVer } from "../lib/dd";
import { byZone, EARLY_END, placement, ZONES } from "../lib/position";
import { RoleIcon } from "./icons";

export function PlacementCard({ pid }: { pid: string }) {
  const { S } = useApp();
  const [who, setWho] = useState<"us" | "opp">("us");
  const [period, setPeriod] = useState<"early" | "all">("early");
  const games = useMemo(() => [...S.scrims, ...S.tournois].flatMap((s) => s.games.map((g) => ({ s, g }))), [S]);
  const a = useMemo(() => placement(games, pid, who, period), [games, pid, who, period]);
  const has = useMemo(() => games.some(({ g }) => g.picks.some((p) => p.pid === pid && p.pos?.length)), [games, pid]);
  if (!has) return null;

  const pl = S.players.find((p) => p.id === pid);
  const role = pl?.role || "";
  const kz = byZone(a.kills), dz = byZone(a.deaths);
  const near = Object.entries(a.near).map(([k, o]) => {
    const p = S.players.find((x) => x.id === k);
    return { k, role: p?.role || "", name: who === "us" ? p?.name || "?" : `Adversaire ${p?.role || ""}`.trim(), v: o.t ? o.n / o.t : 0, t: o.t };
  }).filter((x) => x.t > 0).sort((x, y) => y.v - x.v);
  const pc = (v: number) => `${Math.round(v * 100)} %`;
  const zonesShown = ZONES.filter((z) => a.zones[z.k] >= 0.005);
  const killZones = ZONES.filter((z) => kz[z.k] || dz[z.k]);

  return (
    <div className="pp-card plc" style={{ marginBottom: 14 }}>
      <div className="plc-h">
        <h2>Placement</h2>
        <div className="plc-t" role="group" aria-label="Joueur affiché">
          <button className={who === "us" ? "on" : ""} aria-pressed={who === "us"} onClick={() => setWho("us")}>{pl?.name || "Joueur"}</button>
          <button className={who === "opp" ? "on" : ""} aria-pressed={who === "opp"} onClick={() => setWho("opp")}>Son vis-à-vis</button>
        </div>
        <div className="plc-t" role="group" aria-label="Période">
          <button className={period === "early" ? "on" : ""} aria-pressed={period === "early"} onClick={() => setPeriod("early")}>Early (0–{EARLY_END} min)</button>
          <button className={period === "all" ? "on" : ""} aria-pressed={period === "all"} onClick={() => setPeriod("all")}>Toute la game</button>
        </div>
      </div>
      <p className="mut small" style={{ margin: "0 0 12px" }}>
        {who === "us" ? `${pl?.name || "Le joueur"} (${role})` : `Les ${role ? `${role.toLowerCase()}s` : "joueurs"} adverses face à ${pl?.name || "lui"}`} · {a.games} game{a.games > 1 ? "s" : ""}, une position par minute · carte vue de son côté (sa base en bas à gauche).
      </p>
      {!a.minutes ? <p className="mut">Pas de positions pour ce choix.</p> : (
        <div className="plc-g">
          <figure className="plc-map">
            <svg viewBox="0 0 100 100" role="img" aria-label={`Carte de chaleur des positions${who === "opp" ? " du vis-à-vis" : ""}`}>
              <image href={`https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/map/map11.png`} x="0" y="0" width="100" height="100" preserveAspectRatio="none" opacity=".55" />
              {a.pts.map((p, i) => <circle key={i} cx={p.u * 100} cy={(1 - p.v) * 100} r="3.2" className="plc-dot" />)}
              {a.kills.map((p, i) => <circle key={"k" + i} cx={p.u * 100} cy={(1 - p.v) * 100} r="1.6" className="plc-kill" />)}
              {a.deaths.map((p, i) => (
                <g key={"d" + i} transform={`translate(${p.u * 100} ${(1 - p.v) * 100})`} className="plc-death"><path d="M-1.4 -1.4 1.4 1.4M1.4 -1.4-1.4 1.4" /></g>
              ))}
            </svg>
            <figcaption className="plc-lg"><span><i className="d" />présence</span><span><i className="k" />kill (ou assist)</span><span><i className="x">✕</i>mort</span></figcaption>
          </figure>
          <div className="plc-s">
            <h3>Temps passé par zone</h3>
            <div className="plc-zones">
              {zonesShown.map((z) => (
                <div key={z.k} className="plc-z">
                  <span><i style={{ background: z.color }} />{z.label}</span>
                  <span className="plc-bar"><i style={{ width: pc(a.zones[z.k]), background: z.color }} /></span>
                  <b>{pc(a.zones[z.k])}</b>
                </div>
              ))}
            </div>
            {near.length > 0 && (
              <>
                <h3>Proximité <span className="mut">(à moins de ~2 200 unités, hors base)</span></h3>
                <div className="plc-zones">
                  {near.map((n) => (
                    <div key={n.k} className="plc-z">
                      <span><span className="ri"><RoleIcon role={n.role} /></span>{n.name}</span>
                      <span className="plc-bar"><i style={{ width: pc(n.v) }} /></span>
                      <b>{pc(n.v)}</b>
                    </div>
                  ))}
                </div>
              </>
            )}
            {killZones.length > 0 && (
              <>
                <h3>Kills et morts par zone</h3>
                <div className="plc-kz">
                  {killZones.map((z) => (
                    <span key={z.k}><i style={{ background: z.color }} />{z.label}<b className="g">{kz[z.k]}</b><b className="r">{dz[z.k]}</b></span>
                  ))}
                </div>
                <p className="mut small" style={{ margin: "4px 0 0" }}>Vert : kills auxquels il participe · rouge : ses morts.{role === "Jungle" && period === "early" ? " En early, les kills par lane donnent une bonne idée de ses ganks." : ""}</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
