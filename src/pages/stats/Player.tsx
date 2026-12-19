/** Stats > joueur : profil détaillé (chiffres clés, évolution, pool, phases, placement, champions, radar, historique). */
import { PlayerIcon, PlayerRank } from "../../components/RiotId";
import { useState } from "react";
import { useApp } from "../../lib/ctx";
import { Empty } from "../../components/Empty";
import { fd, fD, fmtOf, fT, gdc, gpch, nf, plural } from "../../lib/format";
import { chId } from "../../lib/dd";
import { plBest, plRows, RD_AX, rdMean, type PlRow } from "../../lib/stats";
import { PpImg } from "../../components/Champ";
import { RoleIcon, UiIcon } from "../../components/icons";
import { Modal as Popup } from "../../components/Modal";
import { Carousel } from "../../components/Carousel";
import { PoolTabs, SYNC_IC, useSoloQ, useTick, type Solo } from "../../components/Pool";
import { progText } from "../../lib/soloq";
import { PlayerObjectives } from "../../components/CoachObjectives";
import { ContextNotes } from "../../components/Notes";
import { css, PhaseCard, rc, WrBar } from "./common";

// ------------------------------------------------------------------ profil joueur
type Avg = { v: number; n: number; t: number } | null;

/** Popup de détail d'un chiffre clé (gold diff, or, solo kills, vision). */
function Modal({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: string; sub: string; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <Popup label={title} onClose={onClose}>
      <h2>{title}</h2><div className="gdm-s">{sub}</div>
      <div className="gdm-g">{children}</div>
    </Popup>
  );
}

export function PlayerStats({ pid }: { pid: string }) {
  const { S, nav, reload } = useApp();
  const pl0 = S.players.find((x) => x.id === pid);
  // Une seule lecture soloQ pour toute la page : rang, pool réel et bouton « Mettre à jour ».
  const solo = useSoloQ(pl0?.riotId ? [pl0.riotId, ...(pl0.alts || [])] : [], S.region, () => void reload());
  const [modal, setModal] = useState<null | "gdm" | "gom" | "skm" | "vsm">(null);
  // Historique : les 10 dernières games d'abord.
  const [histN, setHistN] = useState(10);
  const close = () => setModal(null);
  const pl = S.players.find((x) => x.id === pid)!;
  // Lien op.gg à partir du Riot ID « Nom#TAG » et de la région de l'équipe.
  const [rn, rt] = (pl.riotId || "").split("#");
  const opgg = rn && rt ? `https://op.gg/lol/summoners/${S.region || "euw"}/${encodeURIComponent(rn.trim())}-${encodeURIComponent(rt.trim())}` : null;
  const R = plRows(S, pid);
  const [tab, setTab] = useState<PTab>(() => (sessionStorage.getItem(TAB_KEY) as PTab) || "apercu");
  const pickTab = (t: PTab) => { setTab(t); try { sessionStorage.setItem(TAB_KEY, t); } catch { /* stockage indisponible */ } };
  if (!R.length) {
    return (
      <div className="pp-hero"><div className="pp-id"><h1>{pl.name}</h1><span className="pp-role"><RoleIcon role={pl.role} />{pl.role}</span>
          {pl.riotId && <PlayerRank profile={solo.profile} />}
        </div>
        {pl.riotId && <UpdateBtn solo={solo} />}
        <NoGames pid={pl.id} name={pl.name} riot={!!pl.riotId} /></div>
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
        <div className="pp-av"><PlayerIcon icon={pl.icon} cls="pp-img pp-pi" fallback={<PpImg c={main && main[0]} w={96} h={96} />} /></div>
        <div className="pp-id">
          <h1>{pl.name}</h1><span className="pp-role"><RoleIcon role={pl.role} />{pl.role}</span>
          {pl.riotId && <PlayerRank profile={solo.profile} />}
          {opgg && <a className="pp-og" href={opgg} target="_blank" rel="noopener noreferrer" title={`Profil op.gg de ${pl.riotId}`}>op.gg ↗</a>}
          <div className="pp-sub">
            {best ? <>Meilleur champion : <b>{best}</b></> : "Aucun champion saisi"}
            {(() => {
              const r = solo.profile?.found ? solo.profile.ranks.find((x) => x.queue === "solo") || solo.profile.ranks.find((x) => x.queue === "flex") : undefined;
              return r && r.w + r.l > 0 ? <span className="pp-season"> · Saison {r.queue === "flex" ? "flex" : "soloQ"} : {r.w}V {r.l}D · <b className={r.w >= r.l ? "g" : "r"}>{Math.round((100 * r.w) / (r.w + r.l))} %</b></span> : null;
            })()}
          </div>
          <div className="pp-form" title="Forme récente (de la plus ancienne à la plus récente)">{form.map((x, i) => <i key={i} className={x.win ? "w" : ""} />)}</div>
        </div>
        {pl.riotId && <UpdateBtn solo={solo} />}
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
      <div className="pp-tabs" role="tablist" aria-label="Sections du profil">
        {PTABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : undefined} onClick={() => pickTab(k)}>
            {l}{k === "historique" ? <small> {R.length}</small> : null}
          </button>
        ))}
      </div>
      {tab === "apercu" && <>
      <PlayerObjectives pid={pl.id} />
      <ContextNotes card ctx={{ player: pl.id }} title={`Notes sur ${pl.name}`} hint="Aucune note sur ce joueur." />
      <Carousel className="pp-kpis" size="s" label="Chiffres clés">
        <div className="pp-k" style={css({ "--c": "var(--ac)" })}><span>KDA moyen</span><b><UiIcon name="kill" />{kdaAll}</b><small>{f1(K / n)} / {f1(D / n)} / {f1(A / n)}</small></div>
        <div className="pp-k" style={css({ "--c": "var(--lilac)" })}><span>Participation aux kills</span><b>{kpN == null ? "—" : kpN + "%"}</b>{kpN == null ? null : <div className="pp-bar"><i style={{ width: kpN + "%" }} /></div>}</div>
        <div className="pp-k" style={css({ "--c": "var(--may)" })}><span>CS / min</span><b><UiIcon name="minion" />{cspm == null ? "—" : f1(cspm)}</b><small>{csAvg == null ? "Durée ou CS non saisis" : csAvg + " CS en moyenne"}</small></div>
        <div className="pp-k clk" title="Voir le gold % et le gold par minute" style={css({ "--c": "var(--gold)" })} {...clk("gom")}>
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
        {nBox("var(--orange)", "Dégâts %", "dmg", dsh, (o) => f1(o.v) + "%", (o) => `de l’équipe · ${onG(o)}`, (o) => o.v)}
        {nBox("var(--orange)", "Dégâts / min", "dmg", dpm, (o) => nf(Math.round(o.v)), (o) => `par minute · ${onG(o)}`)}
        <div className="pp-k clk" title="Voir wards posées, détruites et pinks" style={css({ "--c": "var(--teal)" })} {...clk("vsm")}>
          <span>Score de vision<em className="ghint">wards ›</em></span><b>{vsA ? <><UiIcon name="eye" />{Math.round(vsA.v)}</> : "—"}</b>
          <small>{vsA ? `${vpm ? vpm.v.toFixed(2) + " / min · " : ""}${onG(vsA)}` : "Non saisi"}</small>
        </div>
      </Carousel>
      <Modal open={modal === "gdm"} onClose={close} title="Gold diff" sub={`${pl.name} · écart d’or moyen face au vis-à-vis`}>
        {mBox("À 15 min", g15)}{mBox("À 25 min", g25)}
      </Modal>
      <Modal open={modal === "gom"} onClose={close} title="Or" sub={`${pl.name} · part d’or de l’équipe et or par minute`}>
        {big("Gold %", "var(--gold)", "gold", gpc, (o) => f1(o.v) + "%", (o) => `de l’équipe · ${onG(o)}`)}
        {big("Gold / min", "var(--gold)", "gold", gpm, (o) => nf(Math.round(o.v)), (o) => `par minute · ${onG(o)}`)}
      </Modal>
      <Modal open={modal === "skm"} onClose={close} title="Solo kills / deaths" sub={`${pl.name} · moyenne par game`}>
        {big("Solo kills", "var(--ok)", "kill", sk, (o) => f1(o.v), (o) => `moy. par game · ${o.t} au total`)}
        {big("Solo deaths", "var(--ko)", "death", sdv, (o) => f1(o.v), (o) => `moy. par game · ${o.t} au total`)}
      </Modal>
      <Modal open={modal === "vsm"} onClose={close} title="Vision" sub={`${pl.name} · moyenne par game`}>
        {big("Pinks achetées", "var(--pink)", "eye", cwA, (o) => o.v.toFixed(1), (o) => `${o.t} au total · ${onG(o)}`)}
        {gapBox("Écart de pinks vs vis-à-vis", cdA, 1)}
        {big("Wards posées", "var(--teal)", "eye", wpA, (o) => o.v.toFixed(1), (o) => `${o.t} au total · ${onG(o)}`)}
        {big("Wards détruites", "var(--gold)", "eye", wkA, (o) => o.v.toFixed(1), (o) => `${o.t} au total · ${onG(o)}`)}
      </Modal>
      <PhaseCard only={pid} />
      <div className="pp-card"><Radar pid={pid} name={pl.name} all={R} /></div>
      </>}
      {tab === "champions" && <>
      <PoolTabs pid={pid} solo={pl.riotId ? solo : undefined} />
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
      </>}
      {tab === "historique" && <section className="pp-card pp-hist">
        <div className="pp-hh"><h2>Historique</h2><span className="mut small">{plural(R.length, "game")}</span></div>
        {R.slice(0, histN).map((x, i) => {
          const gdv = x.e && x.p.g > 0 && x.e.g > 0 ? x.p.g - x.e.g : null, k = x.p;
          const patch = gpch(x.s, x.g);
          return (
            <div className="pp-g clk" key={i} role="link" tabIndex={0} title="Voir cette game"
              onClick={() => { nav(x.s.kind === "tournoi" ? "tournois" : "scrims", `${x.s.id}:${x.gi}`); window.scrollTo(0, 0); }}
              onKeyDown={(e) => { if (e.key === "Enter") nav(x.s.kind === "tournoi" ? "tournois" : "scrims", `${x.s.id}:${x.gi}`); }}>
              <i className={`pp-st ${x.win ? "w" : ""}`} />
              <PpImg c={k.champ} w={56} h={56} />
              <div className="pp-name">
                <b><span className="pp-opp">{x.s.opp}</span><span className={`rs ${x.win ? "fw" : "fl"}`}>{x.win ? "VICTOIRE" : "DÉFAITE"}</span></b>
                <span>{k.champ ? k.champ + " · " : ""}G{x.gi + 1} · {fd(x.s.date)}{x.g.dur ? " · " + fT(x.g.dur) : ""}{patch ? " · Patch " + patch : ""}</span>
              </div>
              <div className="pp-kda"><b><em>{k.k}</em> / <em className="d">{k.d}</em> / <em>{k.a}</em></b><span>KDA {((k.k + k.a) / Math.max(1, k.d)).toFixed(2)}</span></div>
              <div className="pp-cs"><b>{k.cs ? k.cs + " CS" : "—"}</b><span>{k.cs && x.min ? f1(k.cs / x.min) + "/min" : ""}</span></div>
              <div className="pp-gdc"><GdTag v={gdv} /><span>Gold diff</span></div>
              <div className="pp-vs">{x.e && x.e.champ ? <><span className="pp-vsb">VS</span><PpImg c={x.e.champ} w={48} h={48} /></> : null}</div>
            </div>
          );
        })}
        {R.length > histN && <button type="button" className="pp-more" onClick={() => setHistN(histN + 10)}>Voir plus ({R.length - histN} autres)</button>}
        {histN > 10 && <button type="button" className="lnk pp-less" onClick={() => setHistN(10)}>Réduire</button>}
      </section>}
    </>
  );
}

/** « Mettre à jour » (comme sur op.gg) : relit chez Riot ses dernières parties, son rang et son icône. */
type PTab = "apercu" | "champions" | "historique";
const PTABS: [PTab, string][] = [["apercu", "Aperçu"], ["champions", "Champions"], ["historique", "Historique"]];
const TAB_KEY = "player-tab";

function UpdateBtn({ solo }: { solo: Solo }) {
  useTick();
  const busy = solo.state === "loading" && solo.updating;
  const at = solo.profile?.at;
  const ago = at ? Math.floor((Date.now() - at) / 60000) : null;
  const when = ago == null ? "" : ago < 1 ? "à l'instant" : ago < 60 ? `il y a ${ago} min` : ago < 1440 ? `il y a ${Math.floor(ago / 60)} h` : `il y a ${Math.floor(ago / 1440)} j`;
  if (solo.state === "off") return null;
  return (
    <div className="pp-upd">
      <button type="button" className={"pri pp-updb" + (busy ? " on" : "")} disabled={busy} onClick={solo.update}
        title="Relire chez Riot ses dernières parties, son rang et son icône (continue même si tu fermes l’appli)">
        {SYNC_IC}{busy ? "Mise à jour…" : "Mettre à jour"}
      </button>
      {busy && solo.prog ? <small>{progText(solo.prog)}</small> : solo.warn ? <small className="pp-warn" role="alert">{solo.warn}</small> : when && <small>Lu chez Riot {when}</small>}
    </div>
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
          <polygon key={t} points={RD_AX.map((_, i) => P(i, t).map((x) => x.toFixed(1)).join(",")).join(" ")} style={{ fill: t === 1 ? "color-mix(in srgb, var(--ink) 2.5%, transparent)" : "none", stroke: "color-mix(in srgb, var(--ink) 11%, transparent)" }} />
        ))}
        {RD_AX.map((a, i) => {
          const [x, y] = P(i, 1), [lx, ly] = P(i, 1.2);
          return (
            <g key={a.l}>
              <line x1={cx} y1={cy} x2={x.toFixed(1)} y2={y.toFixed(1)} style={{ stroke: "color-mix(in srgb, var(--ink) 8%, transparent)" }} />
              <text x={lx.toFixed(1)} y={(ly + 4).toFixed(1)} textAnchor={lx > cx + 6 ? "start" : lx < cx - 6 ? "end" : "middle"} fontSize="12" style={{ fill: "var(--mut)", opacity: sel[i] == null ? 0.6 : 1 }}>{a.l}</text>
            </g>
          );
        })}
        <polygon points={poly(base)} style={{ fill: "color-mix(in srgb, var(--lilac) 7%, transparent)", stroke: "var(--lilac)" }} strokeWidth="1.6" strokeDasharray="5 4" />
        <polygon points={poly(sel)} style={{ fill: "color-mix(in srgb, var(--gold) 28%, transparent)", stroke: "var(--gold)" }} strokeWidth="2" strokeLinejoin="round" />
        {sel.map((v, i) => {
          if (v == null) return null;
          const [x, y] = P(i, nr(v, RD_AX[i]));
          return <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="3.2" style={{ fill: "var(--gold)" }}><title>{RD_AX[i].l} : {RD_AX[i].t(v)}</title></circle>;
        })}
      </svg>
    </>
  );
}

/** Joueur sans game en scrim : ce qu'il faut faire pour remplir sa page. */
function NoGames({ name, riot }: { pid: string; name: string; riot: boolean }) {
  const { can, openDr } = useApp();
  return (
    <div className="pp-empty">
      <Empty small icon="stats" title={`Pas encore de game pour ${name}`}
        action={can("coach") && <>
          <button type="button" className="pri" onClick={() => openDr("scrim")}>Saisir un scrim</button>
          {!riot && <button type="button" onClick={() => openDr("equipe")}>Ajouter son Riot ID</button>}
        </>}>
        Ses stats, ses champions et ses graphiques apparaissent dès sa première game en scrim ou en match officiel.
        {!riot && " Avec son Riot ID, on voit aussi son rang et son pool en soloQ."}
      </Empty>
    </div>
  );
}
