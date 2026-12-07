/**
 * Import des parties exportées par scripts/scrim_export.py (summary_*.json),
 * avec en option les timers d'items de scripts/live_recorder.py (live_*.json).
 * On vérifie et on complète (adversaire, regroupement en séries) avant d'enregistrer.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { useApp } from "../lib/ctx";
import { champByKey, norm, useDD } from "../lib/dd";
import { fT, isoD } from "../lib/format";
import type { Game, GameEvent, Pick, Player, Series, Side } from "../lib/types";
import { Badge } from "../components/Champ";

interface SumPlayer {
  participantId: number; name: string; team: 100 | 200; win: boolean; championId: number; champion: string; role: string | null;
  kills: number; deaths: number; assists: number; cs?: number; goldEarned?: number; damage?: number;
  visionScore?: number | null; wardsPlaced?: number | null; wardsKilled?: number | null; controlWards?: number | null;
  spells?: (number | null)[]; roleBoundItem?: number | null; level?: number | null; goldFrames?: number[]; posFrames?: number[][];
  runes?: { keystone?: number | null; primary?: number | null; sub?: number | null; perks?: number[] } | null;
  goldDiffAt15?: number | null; goldDiffAt25?: number | null; soloKills?: number | null; soloDeaths?: number | null;
  finalItems?: { itemId: number }[]; build?: { time_ms: number; itemId: number }[];
}
interface SumEvent { t: number; type: string; team: number | null; killer?: number | null; victim?: number | null; assists?: (number | null)[]; sub?: string | null; lane?: string | null; tier?: string | null; x?: number | null; y?: number | null }
interface Summary { gameId: number; me?: string; date: number; durationSec: number; patch?: string; bans?: Record<string, number[]>; players: SumPlayer[]; events?: SumEvent[] }

/** Sorts d'invocateur et quête de rôle d'un joueur de l'export. */
function spellsQuest(p: SumPlayer): { sp?: number[]; rq?: number; ru?: import("../lib/types").Pick["ru"]; lv?: number } {
  const sp = (p.spells || []).filter((x): x is number => typeof x === "number" && x > 0).slice(0, 2);
  const r = p.runes;
  const ru = r && r.keystone ? { k: r.keystone, ...(r.primary ? { p: r.primary } : {}), ...(r.sub ? { s: r.sub } : {}), ...(r.perks?.length ? { l: r.perks.slice(0, 9) } : {}) } : undefined;
  return { ...(sp.length ? { sp } : {}), ...(p.roleBoundItem ? { rq: p.roleBoundItem } : {}), ...(ru ? { ru } : {}), ...(p.level ? { lv: p.level } : {}) };
}

const MONSTER: Record<string, string> = { dragon: "dragon", baron_nashor: "baron", riftherald: "herald", horde: "grubs", atakhan: "atakhan" };
/** Déroulé de l'export -> événements de l'app, du point de vue de notre équipe. */
/** Positions minute par minute, à plat (x0, y0, x1, y1…), limitées à 150 minutes. */
const posOf = (p: SumPlayer): { pos?: number[] } =>
  p.posFrames?.length ? { pos: p.posFrames.slice(0, 150).flatMap(([x, y]) => [Math.round(x || 0), Math.round(y || 0)]) } : {};

function toEvents(evs: SumEvent[] | undefined, us: number): GameEvent[] {
  return (evs || []).flatMap((e): GameEvent[] => {
    if (e.team !== 100 && e.team !== 200) return [];
    const base = { t: Math.max(0, Math.round(e.t)), us: e.team === us };
    if (e.type === "kill") {
      const as = (e.assists || []).map((x) => champByKey(x || 0)).filter(Boolean);
      const xy = e.x != null && e.y != null ? { x: Math.round(e.x), y: Math.round(e.y) } : {};
      return [{ ...base, k: "kill", a: champByKey(e.killer || 0) || undefined, b: champByKey(e.victim || 0) || undefined, ...(as.length ? { as } : {}), ...xy }];
    }
    if (MONSTER[e.type]) return [{ ...base, k: MONSTER[e.type], ...(e.sub ? { sub: e.sub.replace(/_DRAGON$/, "") } : {}) }];
    if (e.type === "tower") return [{ ...base, k: "tower", sub: `${(e.lane || "").replace(/_LANE$/, "")}|${(e.tier || "").replace(/_TURRET$/, "")}` }];
    if (e.type === "inhib") return [{ ...base, k: "inhib", sub: (e.lane || "").replace(/_LANE$/, "") }];
    return [];
  });
}
interface Live { recordedAt: string; players: { name: string; champion: string; skin?: number | null; purchases: { time: number; itemId: number }[] }[] }

const ROLE_ORDER = ["TOP", "JGL", "MID", "ADC", "SUP"];
const ROLE_MAP: Record<string, string> = { TOP: "Top", JGL: "Jungle", MID: "Mid", ADC: "ADC", SUP: "Support" };
const byRole = (a: SumPlayer, b: SumPlayer) => (ROLE_ORDER.indexOf(a.role || "") + 1 || 9) - (ROLE_ORDER.indexOf(b.role || "") + 1 || 9) || a.participantId - b.participantId;
const isSummary = (x: unknown): x is Summary => !!x && typeof x === "object" && "gameId" in x && Array.isArray((x as Summary).players);
const isLive = (x: unknown): x is Live => !!x && typeof x === "object" && "recordedAt" in x && Array.isArray((x as Live).players);

interface Group { kind: "scrim" | "tournoi"; opp: string; fmt: string; comp: string; phase: string; notes: string }

export function ImportPage() {
  useDD();
  const { S, roster, reload, toast, nav, can } = useApp();
  const [games, setGames] = useState<Summary[]>([]);
  const [lives, setLives] = useState<Live[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [groupOf, setGroupOf] = useState<Record<number, number>>({});
  const [groups, setGroups] = useState<Group[]>([]);
  const [side, setSide] = useState<Record<number, 100 | 200>>({});
  const [map, setMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [refresh, setRefresh] = useState<Summary[]>([]);

  const known = useMemo(() => new Set([...S.scrims, ...S.tournois].flatMap((s) => s.games.map((g) => g.lcuGameId).filter(Boolean))), [S]);

  const autoPid = (name: string, role: string | null): string => {
    const n = norm(name), base = norm(name.split("#")[0]);
    // Riot ID principal ou compte secondaire du joueur.
    const byRiot = roster.find((p) => [p.riotId, ...(p.alts || [])].some((id) => id && (norm(id) === n || norm(id.split("#")[0]) === base)));
    if (byRiot) return byRiot.id;
    const byName = roster.find((p) => norm(p.name) === base);
    if (byName) return byName.id;
    const r = role ? ROLE_MAP[role] : "";
    return roster.find((p) => p.role === r)?.id || "";
  };
  const ourTeamAuto = (g: Summary): 100 | 200 => {
    const riot = new Set(roster.flatMap((p) => [p.riotId, ...(p.alts || [])].filter(Boolean).flatMap((id) => [norm(id), norm(id.split("#")[0])])));
    const cnt = { 100: 0, 200: 0 };
    g.players.forEach((p) => { if (riot.has(norm(p.name)) || riot.has(norm(p.name.split("#")[0]))) cnt[p.team]++; });
    if (cnt[100] !== cnt[200]) return cnt[100] > cnt[200] ? 100 : 200;
    const me = g.me && g.players.find((p) => norm(p.name) === norm(g.me!));
    return me ? me.team : 100;
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const list: { name: string; j: unknown }[] = [], bad: string[] = [];
    for (const f of Array.from(files)) {
      try { list.push({ name: f.name, j: JSON.parse(await f.text()) }); } catch { bad.push(`${f.name} : JSON illisible`); }
    }
    addParsed(list, bad);
  };

  /** Ajoute des exports déjà lus (fichiers déposés, ou parties envoyées par le script en un clic). */
  const addParsed = (items: { name: string; j: unknown }[], bad: string[] = [], fromScript = false) => {
    const newG: Summary[] = [], newL: Live[] = [], sk: string[] = [...bad], again: Summary[] = [];
    for (const { name, j } of items) {
      if (isSummary(j)) {
        const dup = games.some((g) => g.gameId === j.gameId) || newG.some((g) => g.gameId === j.gameId);
        // Export en un clic : une partie déjà dans la liste est ignorée sans message ; une partie déjà importée
        // est proposée à « Compléter » (données ajoutées depuis), comme avec les fichiers déposés.
        if (fromScript && dup) continue;
        if (known.has(j.gameId)) { if (!refresh.some((g) => g.gameId === j.gameId) && !again.some((g) => g.gameId === j.gameId)) again.push(j); }
        else if (dup) sk.push(`${name} : en double`);
        else newG.push(j);
      } else if (isLive(j)) { if (![...lives, ...newL].some((l) => l.recordedAt === j.recordedAt)) newL.push(j); }
      else sk.push(`${name} : format non reconnu (attendu : summary_*.json ou live_*.json)`);
    }
    const all = [...games, ...newG].sort((a, b) => a.date - b.date);
    // Regroupement automatique : une série par jour.
    const days = [...new Set(all.map((g) => isoD(new Date(g.date))))];
    const gOf: Record<number, number> = {};
    all.forEach((g) => { gOf[g.gameId] = groupOf[g.gameId] ?? days.indexOf(isoD(new Date(g.date))); });
    const nGroups = Math.max(groups.length, days.length);
    const grp = [...groups];
    while (grp.length < nGroups) grp.push({ kind: "scrim", opp: "", fmt: "", comp: "", phase: "", notes: "" });
    const sd = { ...side };
    newG.forEach((g) => { sd[g.gameId] = ourTeamAuto(g); });
    const mp = { ...map };
    newG.forEach((g) => g.players.filter((p) => p.team === sd[g.gameId]).forEach((p) => { if (!(p.name in mp)) mp[p.name] = autoPid(p.name, p.role); }));
    setRefresh([...refresh, ...again]);
    setGames(all); setLives([...lives, ...newL]); setSkipped(sk); setGroupOf(gOf); setGroups(grp); setSide(sd); setMap(mp);
    return newG.length;
  };

  // --- Export en un clic : le bouton ouvre le script local (lien lolteam://) avec un ticket temporaire,
  // puis on récupère ici les parties qu'il envoie au site.
  const [wait, setWait] = useState<{ until: number; got: number; fresh: number } | null>(null);
  const addRef = useRef(addParsed);
  addRef.current = addParsed;
  const startExport = async () => {
    try {
      const { ticket } = await api<{ ticket: string }>("POST", "/api/export/ticket");
      setWait({ until: Date.now() + 10 * 60e3, got: 0, fresh: 0 });
      // Adresse du site en clair (sans %xx) : Windows passe le lien tel quel au script.
      window.location.href = `lolteam://export?site=${location.origin}&t=${ticket}`;
    } catch (e) { toast((e as Error).message, "err"); }
  };
  const polling = useRef(false);
  const pollInbox = async (manual = false) => {
    if (polling.current) return; // une seule lecture à la fois (sinon une partie pourrait arriver deux fois)
    polling.current = true;
    try {
      const { items, keys } = await api<{ items: unknown[]; keys: number[] }>("GET", "/api/export/inbox");
      if (items.length) {
        const fresh = addRef.current(items.map((j) => ({ name: isLive(j) ? "enregistrement live" : `partie ${(j as Summary).gameId}`, j })), [], true);
        await api("DELETE", "/api/export/inbox", { ids: keys });
        const nGames = items.filter((j) => !isLive(j)).length;
        setWait((w) => (w ? { ...w, got: w.got + nGames, fresh: w.fresh + fresh } : w));
        if (fresh) toast(`${fresh} partie${fresh > 1 ? "s" : ""} reçue${fresh > 1 ? "s" : ""} de l’export : vérifie-les ci-dessous puis enregistre.`);
      } else if (manual) toast("Aucune partie reçue pour l’instant.");
    } catch { /* réseau : on réessaie au prochain tour */ } finally { polling.current = false; }
  };
  useEffect(() => {
    void pollInbox(); // parties envoyées pendant que la page était fermée
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!wait) return;
    const id = window.setInterval(() => {
      if (Date.now() > wait.until) { setWait(null); return; }
      if (!document.hidden) void pollInbox();
    }, 3000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wait?.until]);

  const ourNames = [...new Set(games.flatMap((g) => g.players.filter((p) => p.team === side[g.gameId]).map((p) => p.name)))];
  const champ = (p: SumPlayer) => champByKey(p.championId) || p.champion;
  const usedGroups = groups.map((_, i) => games.filter((g) => groupOf[g.gameId] === i)).map((l, i) => ({ i, list: l })).filter((x) => x.list.length);

  const livePlayer = (g: Summary, p: SumPlayer) => {
    const live = lives.find((l) => Math.abs(+new Date(l.recordedAt) - g.date) < 3 * 3600e3 && l.players.some((x) => norm(x.name) === norm(p.name)));
    return live?.players.find((x) => norm(x.name) === norm(p.name));
  };
  /** Skin joué, si l'enregistrement en direct de la partie l'a vu (0 = skin de base : rien à garder). */
  const liveSkin = (g: Summary, p: SumPlayer) => {
    const s = livePlayer(g, p)?.skin;
    return typeof s === "number" && s > 0 ? { skin: s } : {};
  };
  const liveBuild = (g: Summary, p: SumPlayer) => {
    const lp = livePlayer(g, p);
    if (lp) return lp.purchases.map((x) => ({ t: Math.round(x.time), id: x.itemId }));
    return p.build?.length ? p.build.map((b) => ({ t: Math.round(b.time_ms / 1000), id: b.itemId })) : undefined;
  };

  const buildGame = (g: Summary): Game => {
    const us = side[g.gameId] || 100, them = us === 100 ? 200 : 100;
    const ours = g.players.filter((p) => p.team === us).sort(byRole);
    const theirs = g.players.filter((p) => p.team === them).sort(byRole);
    const picks: Pick[] = [], epicks: Pick[] = [];
    ours.forEach((p, j) => {
      const pid = map[p.name] || autoPid(p.name, p.role);
      if (!pid) return;
      const e = theirs.find((x) => x.role && x.role === p.role) || theirs[j];
      const build = liveBuild(g, p);
      picks.push({
        pid, champ: champ(p), k: p.kills, d: p.deaths, a: p.assists, cs: p.cs || 0, g: p.goldEarned || 0,
        gd15: p.goldDiffAt15 ?? null, gd25: p.goldDiffAt25 ?? null, sk: p.soloKills ?? null, sd: p.soloDeaths ?? null, dmg: p.damage ?? null,
        vs: p.visionScore ?? null, wp: p.wardsPlaced ?? null, wk: p.wardsKilled ?? null, cw: p.controlWards ?? null,
        ...spellsQuest(p),
        items: (p.finalItems || []).map((i) => i.itemId).slice(0, 8), ...(build ? { build } : {}),
        ...(p.goldFrames?.length ? { gf: p.goldFrames.slice(0, 150) } : {}),
        ...posOf(p), ...liveSkin(g, p),
      });
      epicks.push(e ? {
        pid, champ: champ(e), k: e.kills, d: e.deaths, a: e.assists, cs: e.cs || 0, g: e.goldEarned || 0, vs: e.visionScore ?? null, cw: e.controlWards ?? null,
        dmg: e.damage ?? null, wp: e.wardsPlaced ?? null, wk: e.wardsKilled ?? null, sk: e.soloKills ?? null, sd: e.soloDeaths ?? null,
        items: (e.finalItems || []).map((i) => i.itemId).slice(0, 8), ...spellsQuest(e), ...posOf(e),
        ...(e.goldFrames?.length ? { gf: e.goldFrames.slice(0, 150) } : {}), ...liveSkin(g, e),
      }
        : { pid, champ: "", k: 0, d: 0, a: 0, cs: 0, g: 0 });
    });
    const bans = (t: number) => (g.bans?.[String(t)] || []).map((id) => champByKey(id)).filter(Boolean).join(", ");
    return {
      win: !!ours[0]?.win, side: (us === 100 ? "Blue" : "Red") as Side, dur: g.durationSec || 0, patch: g.patch || "",
      bo: bans(us), bt: bans(them), picks, epicks, lcuGameId: g.gameId, events: toEvents(g.events, us),
    };
  };

  const submit = async () => {
    const series: Omit<Series, "id">[] = [];
    for (const { i, list } of usedGroups) {
      const gr = groups[i];
      if (!gr.opp.trim()) { toast(`Série ${i + 1} : indique l’adversaire.`, "err"); return; }
      const gs = list.map(buildGame);
      if (gs.some((x) => !x.picks.length)) { toast(`Série ${i + 1} : associe les joueurs à ton équipe.`, "err"); return; }
      const fmt = +gr.fmt || (list.length === 1 && gr.kind === "tournoi" ? 1 : list.length > 3 ? 5 : 3);
      series.push({
        kind: gr.kind, date: isoD(new Date(list[0].date)), opp: gr.opp.trim(), fmt, patch: gs[0].patch || "",
        side: gs[0].side, notes: gr.notes, comp: gr.comp, phase: gr.phase, games: gs,
        // Objectif repris du créneau planifié (même jour, même adversaire).
        goal: S.planned.find((p) => p.date === isoD(new Date(list[0].date)) && p.opp.trim().toLowerCase() === gr.opp.trim().toLowerCase())?.goal || "",
      });
    }
    setBusy(true);
    try {
      await api("POST", "/api/import", { series });
      await reload();
      toast(`${series.length} série(s) importée(s).`);
      setGames([]); setGroups([]); setGroupOf({});
      nav(series.every((s) => s.kind === "tournoi") ? "tournois" : "scrims");
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };

  /**
   * Parties déjà importées : on complète seulement les valeurs absentes (ex. vision ajoutée à l'export après coup),
   * sans jamais écraser ce qui a été saisi ou corrigé à la main. Les joueurs sont retrouvés par leur champion.
   */
  const fillKnown = async () => {
    const byId = new Map(refresh.map((g) => [g.gameId, g]));
    const FIELDS = ["gd15", "gd25", "sk", "sd", "dmg", "vs", "wp", "wk", "cw"] as const;
    const fromSum = (p: SumPlayer): Partial<Pick> => ({
      gd15: p.goldDiffAt15, gd25: p.goldDiffAt25, sk: p.soloKills, sd: p.soloDeaths, dmg: p.damage,
      vs: p.visionScore, wp: p.wardsPlaced, wk: p.wardsKilled, cw: p.controlWards,
    });
    const fill = (pk: Pick, inc: Partial<Pick>, keys: readonly (typeof FIELDS)[number][]) => {
      let n = 0;
      const out = { ...pk };
      keys.forEach((k) => { if (out[k] == null && inc[k] != null) { out[k] = inc[k]; n++; } });
      return { out, n };
    };
    let filled = 0;
    const touched: Series[] = [];
    for (const s of [...S.scrims, ...S.tournois]) {
      let changed = false;
      const games = s.games.map((g) => {
        const sm = g.lcuGameId ? byId.get(g.lcuGameId) : undefined;
        if (!sm) return g;
        const us = g.side === "Red" ? 200 : 100;
        const find = (c: string, team: number) => sm.players.find((p) => p.team === team && norm(champ(p)) === norm(c));
        // Build de fin de game : ajouté seulement s'il manque.
        const withItems = (pk: Pick, sp: SumPlayer, ours = false): Pick => {
          let out = pk;
          if (!pk.items?.length && sp.finalItems?.length) {
            filled++; changed = true;
            out = { ...out, items: sp.finalItems.map((i) => i.itemId).slice(0, 8) };
          }
          // Sorts d'invocateur et quête de rôle : ajoutés s'ils manquent.
          const sq = spellsQuest(sp);
          if (!out.sp?.length && sq.sp) { out = { ...out, sp: sq.sp }; filled++; changed = true; }
          if (out.rq == null && sq.rq) { out = { ...out, rq: sq.rq }; filled++; changed = true; }
          if (!out.ru?.k && sq.ru) { out = { ...out, ru: sq.ru }; filled++; changed = true; }
          if (out.lv == null && sq.lv) { out = { ...out, lv: sq.lv }; filled++; changed = true; }
          // or minute par minute, des deux équipes (courbe d'avance en or de la game)
          if (!out.gf?.length && sp.goldFrames?.length) { out = { ...out, gf: sp.goldFrames.slice(0, 150) }; filled++; changed = true; }
          // positions minute par minute (les deux équipes : placement, vis-à-vis, jungler adverse)
          if (!out.pos?.length && sp.posFrames?.length) { out = { ...out, ...posOf(sp) }; filled++; changed = true; }
          return out;
        };
        const picks = g.picks.map((pk) => {
          const sp = find(pk.champ, us);
          if (!sp) return pk;
          const r = fill(pk, fromSum(sp), FIELDS);
          filled += r.n; if (r.n) changed = true;
          return withItems(r.out, sp, true);
        });
        const epicks = (g.epicks || []).map((pk) => {
          const sp = find(pk.champ, us === 100 ? 200 : 100);
          if (!sp) return pk;
          // Vis-à-vis : tout sauf les écarts d'or (déjà relatifs à nous).
          const r = fill(pk, fromSum(sp), ["vs", "cw", "dmg", "wp", "wk", "sk", "sd"]);
          filled += r.n; if (r.n) changed = true;
          return withItems(r.out, sp);
        });
        // Déroulé (kills, objectifs) : ajouté seulement s'il n'y en a pas encore.
        let events = g.events;
        if (!events?.length && sm.events?.length) { events = toEvents(sm.events, us); filled += events.length; changed = true; }
        else if (events?.length && sm.events?.length) {
          // Assistances et position des kills : ajoutées aux kills existants, sans toucher au reste.
          const src = toEvents(sm.events, us).filter((e) => e.k === "kill");
          events = events.map((e) => {
            if (e.k !== "kill" || (e.as && e.x != null)) return e;
            const m = src.find((s) => s.t === e.t && s.a === e.a && s.b === e.b);
            if (!m) return e;
            const add = { ...(!e.as && m.as?.length ? { as: m.as } : {}), ...(e.x == null && m.x != null ? { x: m.x, y: m.y } : {}) };
            if (!Object.keys(add).length) return e;
            filled++; changed = true;
            return { ...e, ...add };
          });
        }
        return { ...g, picks, epicks, events };
      });
      if (changed) touched.push({ ...s, games });
    }
    if (!touched.length) { toast("Rien à compléter : ces parties ont déjà toutes leurs données."); setRefresh([]); return; }
    setBusy(true);
    try {
      for (const s of touched) await api("PUT", "/api/series", s);
      await reload();
      toast(`${filled} valeur(s) ajoutée(s) dans ${touched.length} série(s).`);
      setRefresh([]);
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };

  const setG = (i: number, k: keyof Group, v: string) => setGroups(groups.map((g, j) => (j === i ? { ...g, [k]: v } : g)));

  return (
    <>
      <div className="bar2"><h1>Importer des parties</h1></div>
      <div className="card">
        <h2><span className="step">1</span>Parties exportées</h2>
        <div className="xp1">
          <button className="pri" onClick={() => void startExport()}>Exporter depuis le client</button>
          <div className="mut small">
            {wait ? (
              <>
                <b className="xp1-w">{wait.got
                  ? `${wait.got} partie${wait.got > 1 ? "s" : ""} reçue${wait.got > 1 ? "s" : ""} · ${wait.fresh} nouvelle${wait.fresh > 1 ? "s" : ""}${wait.got > wait.fresh ? ` (${wait.got - wait.fresh} déjà importée${wait.got - wait.fresh > 1 ? "s" : ""})` : ""}`
                  : "En attente des parties…"}</b>{" "}
                Une fenêtre d’export s’ouvre sur ton PC (client LoL ouvert et connecté) ; les parties apparaissent ici toutes seules.
                Rien ne s’ouvre ? Lance une fois <code>scripts/Installer l’export en un clic.bat</code>, puis réessaie.{" "}
                <button className="lnk" onClick={() => void pollInbox(true)}>Vérifier maintenant</button> · <button className="lnk" onClick={() => setWait(null)}>Arrêter d’attendre</button>
              </>
            ) : (
              <>Exporte les parties perso récentes du client LoL de ce PC et les ajoute ici, sans fichier à déposer. Les parties déjà importées peuvent être complétées avec les données qui leur manquent.
                Première fois : double-clique sur <code>scripts/Installer l’export en un clic.bat</code> dans le dossier du projet.</>
            )}
          </div>
        </div>
        <p className="mut">Ou à la main : 
          lance <code>python scripts/scrim_export.py --all</code> avec le client LoL ouvert, puis dépose ici les fichiers <code>summary_*.json</code> du dossier <code>exports/</code>.
          Ajoute les <code>live_*.json</code> de <code>live_recorder.py</code> pour avoir les timers d’items.
        </p>
        <label className={`drop${drag ? " dg" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void onFiles(e.dataTransfer.files); }}>
          <input type="file" accept=".json,application/json" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg><b>Glisse les fichiers ici</b><span className="mut">ou clique pour les choisir</span>
        </label>
        {skipped.length > 0 && <ul className="mut small">{skipped.map((s) => <li key={s}>{s}</li>)}</ul>}
        {refresh.length > 0 && (
          <div className="refill">
            <div>
              <b>{refresh.length} partie(s) déjà importée(s)</b>
              <span className="mut small">On peut y ajouter les données qui manquent (vision, builds, sorts, runes, quêtes de rôle, déroulé des kills et objectifs…). Les valeurs existantes et tes corrections ne sont jamais écrasées.</span>
            </div>
            <button className="pri" disabled={busy} onClick={fillKnown}>Compléter</button>
            <button onClick={() => setRefresh([])}>Ignorer</button>
          </div>
        )}
        {lives.length > 0 && <p className="mut small">{lives.length} enregistrement(s) live chargé(s) : les timers d’items seront ajoutés aux joueurs reconnus.</p>}
      </div>

      {games.length > 0 && (
        <>
          <div className="card">
            <h2><span className="step">2</span>Joueurs de ton équipe</h2>
            <p className="mut">Associe chaque compte de la partie à un joueur du roster. Renseigne les Riot ID dans <b>Équipe</b> pour que ce soit automatique la prochaine fois.</p>
            <div className="imap">
              {ourNames.map((n) => (
                <div className="row" key={n}>
                  <span className="imn">{n}</span>
                  <span className="mut">→</span>
                  <select value={map[n] || ""} onChange={(e) => setMap({ ...map, [n]: e.target.value })}>
                    <option value="">— ignorer —</option>
                    {roster.map((p: Player) => <option key={p.id} value={p.id}>{p.name} ({p.role})</option>)}
                  </select>
                </div>
              ))}
            </div>
          </div>

          <h2 className="steph"><span className="step">3</span>Séries à créer</h2>
          {usedGroups.map(({ i, list }) => {
            const gr = groups[i];
            return (
              <div className="card" key={i}>
                <div className="row">
                  <b>Série {i + 1}</b>
                  <select value={gr.kind} onChange={(e) => setG(i, "kind", e.target.value)}><option value="scrim">Scrim</option><option value="tournoi">Tournoi / ligue</option></select>
                  <input placeholder="Adversaire *" value={gr.opp} onChange={(e) => setG(i, "opp", e.target.value)} list="imp-opps" />
                  <select value={gr.fmt} onChange={(e) => setG(i, "fmt", e.target.value)} title="Format">
                    <option value="">BO auto</option><option value="1">BO1</option><option value="3">BO3</option><option value="5">BO5</option>
                  </select>
                  {gr.kind === "tournoi" && <>
                    <input placeholder="Compétition" value={gr.comp} onChange={(e) => setG(i, "comp", e.target.value)} />
                    <input placeholder="Phase" value={gr.phase} onChange={(e) => setG(i, "phase", e.target.value)} />
                  </>}
                  <input placeholder="Notes" value={gr.notes} onChange={(e) => setG(i, "notes", e.target.value)} style={{ flex: 1 }} />
                </div>
                {list.map((g) => {
                  const us = side[g.gameId] || 100;
                  const ours = g.players.filter((p) => p.team === us).sort(byRole);
                  const theirs = g.players.filter((p) => p.team !== us).sort(byRole);
                  const win = !!ours[0]?.win;
                  return (
                    <div className="igame" key={g.gameId}>
                      <span className={`rs ${win ? "fw" : "fl"}`}>{win ? "VICTOIRE" : "DÉFAITE"}</span>
                      <span className="mut">{new Date(g.date).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · {fT(g.durationSec || 0)}{g.patch ? ` · ${g.patch}` : ""}</span>
                      <span className="icn">{ours.map((p) => <span key={p.participantId} title={`${p.name} · ${champ(p)}`}><Badge c={champ(p)} /></span>)}</span>
                      <span className="mut">vs</span>
                      <span className="icn">{theirs.map((p) => <span key={p.participantId} title={`${p.name} · ${champ(p)}`}><Badge c={champ(p)} /></span>)}</span>
                      <select value={us} onChange={(e) => {
                        const v = +e.target.value as 100 | 200;
                        setSide({ ...side, [g.gameId]: v });
                        const mp = { ...map };
                        g.players.filter((p) => p.team === v).forEach((p) => { if (!(p.name in mp)) mp[p.name] = autoPid(p.name, p.role); });
                        setMap(mp);
                      }} title="Côté de ton équipe">
                        <option value={100}>Nous : Blue</option><option value={200}>Nous : Red</option>
                      </select>
                      <select value={groupOf[g.gameId]} onChange={(e) => {
                        let v = +e.target.value;
                        if (v === -1) { v = groups.length; setGroups([...groups, { kind: "scrim", opp: "", fmt: "", comp: "", phase: "", notes: "" }]); }
                        setGroupOf({ ...groupOf, [g.gameId]: v });
                      }} title="Série">
                        {groups.map((_, k) => <option key={k} value={k}>Série {k + 1}</option>)}
                        <option value={-1}>+ Nouvelle série</option>
                      </select>
                      <button className="del" onClick={() => setGames(games.filter((x) => x.gameId !== g.gameId))}>Retirer</button>
                    </div>
                  );
                })}
              </div>
            );
          })}
          <datalist id="imp-opps">{[...new Set([...S.scrims, ...S.tournois].map((s) => s.opp))].map((o) => <option key={o} value={o} />)}</datalist>
          <div className="row"><button className="pri" disabled={busy} onClick={submit}>Importer {usedGroups.length} série(s) · {games.length} game(s)</button></div>
        </>
      )}

      {can("admin") && <LegacyImport />}
    </>
  );
}

/** Reprise d'une sauvegarde de l'ancienne version (bouton « Exporter (JSON) » de la v60). */
function LegacyImport() {
  const { reload, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d.players || !d.scrims) throw new Error("Ce n’est pas une sauvegarde de la v60.");
      if (!confirm(`Importer ${d.players.length} joueurs, ${d.scrims.length} scrims et ${(d.tournois || []).length} matchs de tournoi ? Les éléments de même identifiant seront remplacés.`)) return;
      setBusy(true);
      const r = await api<{ players: number; series: number }>("POST", "/api/legacy-import", d);
      await reload();
      toast(`Sauvegarde importée : ${r.players} joueurs, ${r.series} séries.`);
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ marginTop: 24 }}>
      <h2>Reprendre les données de l’ancienne version</h2>
      <p className="mut">Dans l’ancienne page (v60) : <b>+ Saisir → Équipe → Exporter (JSON)</b>, enregistre le texte dans un fichier <code>.json</code>, puis choisis-le ici. Réservé aux admins.</p>
      <label className="drop small-drop">
        <input type="file" accept=".json,application/json" hidden disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <b>{busy ? "Import en cours…" : "Choisir la sauvegarde"}</b>
      </label>
    </div>
  );
}
