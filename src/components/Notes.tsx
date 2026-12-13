/**
 * Notes : fenêtre de saisie (ouverte de partout), fil des notes avec filtres, notes d'un contexte
 * (une game, un scrim planifié, un joueur) et résumés (tableau de bord du coach, Aperçu d'un joueur).
 * Qui voit quoi est décidé par le serveur ; ici on n'affiche que ce qu'il a envoyé.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "../lib/ctx";
import { fd, isoD } from "../lib/format";
import {
  clock, deleteNote, hay, matches, OLD_LABEL, oldNotes, openNote, saveNote, seriesOf, setNoteOpener, STATUS_LABEL, TAG_IDEAS, useNotes, VIS_LABEL,
  type Note, type NoteCtx, type NoteDraft, type NoteInit, type NoteLinks, type NoteStatus, type NoteVis, type OldNote,
} from "../lib/notes";
import { parseTime, vodAt } from "./Review";
import { NavIcon } from "./MobileNav";
import { Empty } from "./Empty";
import { Sk } from "./Skeleton";

const VIS_HINT: Record<NoteVis, string> = {
  private: "Toi seul",
  staff: "Les coachs et les admins",
  team: "Toute l’équipe",
  players: "Les joueurs choisis (et le staff)",
};
const VIS_IC: Record<NoteVis, string> = { private: "🔒", staff: "★", team: "👥", players: "👤" };

/** Date courte : « aujourd’hui », « hier », sinon la date. */
const when = (iso: string) => {
  const d = isoD(new Date(iso)), t = isoD(new Date()), y = isoD(new Date(Date.now() - 864e5));
  const h = new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return d === t ? `aujourd’hui ${h}` : d === y ? `hier ${h}` : fd(d);
};

// ------------------------------------------------------------------ bloc-notes (saisie)
/**
 * Bloc-notes flottant : ouvert par `openNote()`, il reste ouvert quand on change de page (monté une fois dans l'appli).
 * On écrit, c'est tout : la note s'enregistre seule quelques instants après la frappe, et en fermant.
 * Les réglages (qui la voit, liens, étiquettes, suivi) sont repliés sous le texte.
 * Le brouillon est aussi gardé sur l'appareil : rien n'est perdu si la page se recharge ou si le réseau coupe.
 */
const PAD_KEY = "note-pad";
type Pad = NoteDraft & { min?: boolean };
type SaveState = "" | "saving" | "saved" | "err";
const readPad = (): Pad | null => { try { return JSON.parse(localStorage.getItem(PAD_KEY) || "null"); } catch { return null; } };
const writePad = (p: Pad | null) => { try { if (p) localStorage.setItem(PAD_KEY, JSON.stringify(p)); else localStorage.removeItem(PAD_KEY); } catch { /* stockage indisponible */ } };
/** Oublie le brouillon gardé sur l'appareil (déconnexion). */
export const clearPad = () => writePad(null);

export function NoteHost() {
  const { can } = useApp();
  const { notes } = useNotes();
  const staff = can("coach");
  const [pad, setPadS] = useState<Pad | null>(readPad);
  const [st, setSt] = useState<SaveState>(() => (readPad()?.id ? "saved" : ""));
  const [err, setErr] = useState("");
  const [opts, setOpts] = useState(false);
  const [savedAt, setSavedAt] = useState<string>("");
  const dirty = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const padRef = useRef(pad);
  padRef.current = pad;
  const area = useRef<HTMLTextAreaElement>(null);
  const { toast } = useApp();

  const setPad = (f: (p: Pad) => Pad, edit = true) => setPadS((p) => {
    if (!p) return p;
    const n = f(p);
    if (edit) dirty.current = true;
    writePad(n);
    return n;
  });

  /** Enregistre le brouillon (une seule requête à la fois ; la première crée la note). */
  const flush = () => {
    chain.current = chain.current.then(async () => {
      const p = padRef.current;
      if (!p || !dirty.current) return;
      if (!p.body.trim()) return;
      if (p.vis === "players" && !p.shared.length) { setErr("Choisis au moins un joueur pour partager la note."); setSt("err"); return; }
      dirty.current = false;
      setSt("saving");
      try {
        const n = await saveNote({ ...p, body: p.body.trim() });
        setErr(""); setSt("saved"); setSavedAt(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
        // La note vient d'être créée : on garde son id (sans toucher au texte tapé entre-temps).
        if (!p.id) {
          if (padRef.current) padRef.current = { ...padRef.current, id: n.id }; // tout de suite : le prochain enregistrement modifie, il ne recrée pas
          setPadS((cur) => { if (!cur) return cur; const x = { ...cur, id: n.id }; writePad(x); return x; });
        }
      } catch (e) {
        dirty.current = true;
        setErr((e as Error).message); setSt("err");
      }
    });
    return chain.current;
  };

  // Enregistrement automatique, un court instant après la dernière modification.
  useEffect(() => {
    if (!pad || !dirty.current) return;
    const t = window.setTimeout(() => void flush(), 800);
    return () => window.clearTimeout(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // Page fermée ou cachée : on enregistre tout de suite.
  useEffect(() => {
    const f = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (init?: NoteInit) => {
    const old = init?.id ? notes?.find((n) => n.id === init.id) : undefined;
    const p: Pad = old
      ? { id: old.id, body: old.body, vis: old.vis, shared: old.shared, links: old.links, tags: old.tags, status: old.status }
      : { body: init?.body || "", vis: init?.vis || (staff ? "staff" : "private"), shared: init?.shared || [], links: init?.links || {}, tags: init?.tags || [], status: init?.status || "" };
    dirty.current = false;
    setErr(""); setSt(old ? "saved" : ""); setSavedAt(""); setOpts(false);
    writePad(p); setPadS(p);
    window.setTimeout(() => area.current?.focus(), 30);
  };

  // `openNote()` : ouvre (ou ramène) le bloc-notes. Une autre note demandée : la note en cours est d'abord enregistrée.
  useEffect(() => {
    setNoteOpener((init) => {
      const cur = padRef.current;
      if (cur && init?.reuse && (cur.body.trim() || cur.id)) {
        // Bouton « Note » avec une note déjà ouverte : on la ramène simplement.
        setPad((p) => ({ ...p, min: false }), false);
        window.setTimeout(() => area.current?.focus(), 30);
        return;
      }
      if (cur && init?.id && cur.id === init.id) { setPad((p) => ({ ...p, min: false }), false); return; }
      void flush().then(() => start(init));
    });
    return () => setNoteOpener(null);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const close = async () => {
    await flush();
    const p = padRef.current;
    // Une note vidée puis fermée est supprimée (pas de note blanche dans la liste).
    if (p?.id && !p.body.trim()) { try { await deleteNote(p.id); } catch { /* déjà supprimée */ } }
    writePad(null); setPadS(null);
  };
  const remove = async () => {
    const p = padRef.current;
    dirty.current = false;
    if (p?.id) { try { await deleteNote(p.id); toast("Note supprimée", "ok"); } catch (e) { toast((e as Error).message, "err"); return; } }
    writePad(null); setPadS(null);
  };

  if (!pad) return null;
  const status = st === "saving" ? "Enregistrement…" : st === "err" ? "Pas enregistrée" : st === "saved" ? (savedAt ? `Enregistrée à ${savedAt}` : "Enregistrée") : pad.body.trim() ? "…" : "Écris, c’est enregistré tout seul";
  if (pad.min) return (
    <button type="button" className="np-pill" onClick={() => { setPad((p) => ({ ...p, min: false }), false); window.setTimeout(() => area.current?.focus(), 30); }}
      title="Rouvrir la note">
      <NavIcon tab="notes" /><span>{pad.body.trim().split("\n")[0].slice(0, 40) || "Note"}</span><i className={`np-dot ${st}`} aria-hidden="true" />
    </button>
  );
  return (
    <section className="np" role="dialog" aria-label="Note" onKeyDown={(e) => { if (e.key === "Escape" && !document.querySelector(".ddl")) { e.stopPropagation(); setPad((p) => ({ ...p, min: true }), false); } }}>
      <header className="np-h">
        <b>{pad.id ? "Note" : "Nouvelle note"}</b>
        <span className={`np-st ${st}`} role="status">{status}</span>
        <span className="np-sp" />
        <button type="button" className="np-b" title="Nouvelle note" aria-label="Nouvelle note" onClick={() => void flush().then(() => start())}>+</button>
        <button type="button" className="np-b" title="Réduire (Échap)" aria-label="Réduire" onClick={() => setPad((p) => ({ ...p, min: true }), false)}>–</button>
        <button type="button" className="np-b" title="Fermer (la note est gardée)" aria-label="Fermer" onClick={() => void close()}>✕</button>
      </header>
      <textarea ref={area} className="np-t" value={pad.body} maxLength={5000} aria-label="Texte de la note" autoFocus
        placeholder={staff ? "Écris ce que tu veux…" : "Écris ce que tu veux : un matchup, un rappel, une question pour le coach…"}
        onChange={(e) => { const v = e.target.value; setPad((p) => ({ ...p, body: v })); }} onBlur={() => void flush()} />
      {err && <p className="np-err" role="alert">{err} {st === "err" && <button type="button" className="lnk" onClick={() => { dirty.current = true; void flush(); }}>Réessayer</button>}</p>}
      <NoteOptions pad={pad} open={opts} onToggle={() => setOpts(!opts)} set={setPad} onDelete={() => void remove()} />
    </section>
  );
}

/** Réglages de la note, repliés par défaut : une ligne de résumé, un clic pour tout voir. */
function NoteOptions({ pad, open, onToggle, set, onDelete }: { pad: Pad; open: boolean; onToggle: () => void; set: (f: (p: Pad) => Pad) => void; onDelete: () => void }) {
  const { S, roster, can } = useApp();
  const { notes } = useNotes();
  const staff = can("coach");
  const old = pad.id ? notes?.find((n) => n.id === pad.id) : undefined;
  const notAuthor = !!old && !old.mine;
  const [tagIn, setTagIn] = useState("");
  const [at, setAt] = useState(pad.links.at != null ? clock(pad.links.at) : "");
  const [ask, setAsk] = useState(false);
  const series = useMemo(() => [...S.scrims, ...S.tournois].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80), [S]);
  const s = seriesOf(S, pad.links.series);
  const planned = useMemo(() => [...S.planned].sort((a, b) => b.date.localeCompare(a.date)), [S]);
  const usedTags = useMemo(() => [...new Set([...TAG_IDEAS, ...(notes || []).flatMap((n) => n.tags), ...pad.tags])], [notes, pad.tags]);
  const p = pad.links.planned ? S.planned.find((x) => x.id === pad.links.planned) : undefined;
  const pl = pad.links.player ? S.players.find((x) => x.id === pad.links.player) : undefined;

  const setL = (k: keyof NoteLinks, v: string | number | undefined) => set((x) => {
    const links: NoteLinks = { ...x.links, [k]: v === "" || v == null ? undefined : v };
    if (k === "series") { links.game = v ? 0 : undefined; links.at = undefined; setAt(""); }
    (Object.keys(links) as (keyof NoteLinks)[]).forEach((key) => links[key] === undefined && delete links[key]);
    return { ...x, links };
  });
  const setTags = (tags: string[]) => set((x) => ({ ...x, tags }));
  const addTag = (t: string) => { const v = t.trim().toLowerCase().slice(0, 30); if (v && !pad.tags.includes(v) && pad.tags.length < 10) setTags([...pad.tags, v]); setTagIn(""); };

  // Résumé : qui la voit, ce à quoi elle est liée (un ✕ retire un lien sans ouvrir les réglages).
  const chip = (k: keyof NoteLinks, label: string) => (
    <span key={k} className="np-c">{label}<button type="button" aria-label={`Retirer : ${label}`} title="Retirer" onClick={(e) => { e.stopPropagation(); setL(k, undefined); }}>✕</button></span>
  );
  return (
    <div className={`np-o${open ? " open" : ""}`}>
      <div className="np-sum">
        <button type="button" className="np-tg" aria-expanded={open} onClick={onToggle}><span aria-hidden="true">{open ? "▾" : "▸"}</span> {open ? "Réglages" : "Réglages"}</button>
        <span className={`nt-vis-c v-${pad.vis}`} title={VIS_HINT[pad.vis]}>{VIS_IC[pad.vis]} {VIS_LABEL[pad.vis]}</span>
        {s && chip("series", `${s.opp}${s.games.length > 1 && pad.links.game != null ? ` · G${pad.links.game + 1}` : ""}${pad.links.at != null ? ` · ${clock(pad.links.at)}` : ""}`)}
        {p && chip("planned", `Prévu : ${p.opp || "à définir"}`)}
        {pl && chip("player", pl.name)}
        {pad.status && <span className={`nt-st-c s-${pad.status}`}>{STATUS_LABEL[pad.status]}</span>}
        {pad.tags.map((t) => <span key={t} className="nt-tag">#{t}</span>)}
      </div>
      {open && (
        <div className="np-ob">
          <fieldset className="nt-f">
            <legend>Qui la voit</legend>
            <div className="seg nt-vis" role="radiogroup">
              {(["private", "staff", "team", "players"] as NoteVis[]).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={pad.vis === v} className={pad.vis === v ? "on" : ""}
                  disabled={v === "private" && notAuthor} title={v === "private" && notAuthor ? "Seul l’auteur peut rendre une note privée" : VIS_HINT[v]}
                  onClick={() => set((x) => ({ ...x, vis: v }))}>{VIS_IC[v]} {VIS_LABEL[v]}</button>
              ))}
            </div>
            <small className="mut">{VIS_HINT[pad.vis]}</small>
            {pad.vis === "players" && (
              <div className="nt-chips">
                {roster.map((r) => (
                  <button key={r.id} type="button" aria-pressed={pad.shared.includes(r.id)} className={pad.shared.includes(r.id) ? "on" : ""}
                    onClick={() => set((x) => ({ ...x, shared: x.shared.includes(r.id) ? x.shared.filter((y) => y !== r.id) : [...x.shared, r.id] }))}>{r.name}</button>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset className="nt-f">
            <legend>Liée à</legend>
            <div className="nt-links">
              <label><span>Scrim ou match joué</span>
                <select value={pad.links.series || ""} onChange={(e) => setL("series", e.target.value)}>
                  <option value="">Aucun</option>
                  {series.map((x) => <option key={x.id} value={x.id}>{fd(x.date)} · {x.kind === "tournoi" ? "Match" : "Scrim"} vs {x.opp}</option>)}
                </select>
              </label>
              {s && s.games.length > 0 && (
                <>
                  <label className="nt-sm"><span>Game</span>
                    <select value={pad.links.game ?? 0} onChange={(e) => setL("game", Number(e.target.value))}>
                      {s.games.map((_, i) => <option key={i} value={i}>Game {i + 1}</option>)}
                    </select>
                  </label>
                  <label className="nt-sm"><span>Moment</span>
                    <input value={at} placeholder="12:30" inputMode="numeric" maxLength={8} aria-invalid={!!at.trim() && parseTime(at) == null}
                      onChange={(e) => { const v = e.target.value; setAt(v); const sec = v.trim() ? parseTime(v) : undefined; if (sec !== null) setL("at", sec); }} />
                  </label>
                </>
              )}
              <label><span>Scrim ou match planifié</span>
                <select value={pad.links.planned || ""} onChange={(e) => setL("planned", e.target.value)}>
                  <option value="">Aucun</option>
                  {planned.map((x) => <option key={x.id} value={x.id}>{fd(x.date)} · {x.opp || "Adversaire à définir"}</option>)}
                </select>
              </label>
              <label><span>Joueur</span>
                <select value={pad.links.player || ""} onChange={(e) => setL("player", e.target.value)}>
                  <option value="">Aucun</option>
                  {roster.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
            </div>
          </fieldset>
          <fieldset className="nt-f">
            <legend>Étiquettes</legend>
            <div className="nt-chips">
              {usedTags.map((t) => (
                <button key={t} type="button" aria-pressed={pad.tags.includes(t)} className={pad.tags.includes(t) ? "on" : ""}
                  onClick={() => setTags(pad.tags.includes(t) ? pad.tags.filter((x) => x !== t) : pad.tags.length < 10 ? [...pad.tags, t] : pad.tags)}>#{t}</button>
              ))}
              <input className="nt-tag-in" value={tagIn} maxLength={30} placeholder="+ autre" aria-label="Nouvelle étiquette"
                onChange={(e) => setTagIn(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagIn); } }} onBlur={() => tagIn && addTag(tagIn)} />
            </div>
          </fieldset>
          {staff && (
            <fieldset className="nt-f">
              <legend>Suivi</legend>
              <div className="seg nt-st" role="radiogroup">
                {(["", "todo", "seen", "done"] as NoteStatus[]).map((v) => (
                  <button key={v || "none"} type="button" role="radio" aria-checked={pad.status === v} className={pad.status === v ? "on" : ""} onClick={() => set((x) => ({ ...x, status: v }))}>
                    {v ? STATUS_LABEL[v] : "Aucun"}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {(!old || old.canEdit) && (pad.id || pad.body.trim()) && (
            <div className="np-del">
              {ask
                ? <>Supprimer cette note ? <button type="button" className="danger" onClick={onDelete}>Oui, supprimer</button><button type="button" onClick={() => setAsk(false)}>Non</button></>
                : <button type="button" className="lnk" onClick={() => setAsk(true)}>Supprimer la note</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ une note
function LinkChips({ l }: { l: NoteLinks }) {
  const { S, can, nav } = useApp();
  const s = seriesOf(S, l.series);
  const p = l.planned ? S.planned.find((x) => x.id === l.planned) : undefined;
  const pl = l.player ? S.players.find((x) => x.id === l.player) : undefined;
  const go = (f: () => void) => () => { f(); window.scrollTo(0, 0); };
  const vod = s && l.game != null ? s.games[l.game]?.review?.vod : "";
  return (
    <>
      {s && (
        <button type="button" className="nt-l" onClick={go(() => nav(s.kind === "tournoi" ? "tournois" : "scrims", `${s.id}:${l.game ?? 0}`))}>
          {s.kind === "tournoi" ? "Match" : "Scrim"} vs {s.opp} · {fd(s.date)}{l.game != null && s.games.length > 1 ? ` · G${l.game + 1}` : ""}{l.at != null ? ` · ${clock(l.at)}` : ""}
        </button>
      )}
      {vod && l.at != null && <a className="nt-l vod" href={vodAt(vod, l.at)} target="_blank" rel="noreferrer">▶ VOD {clock(l.at)}</a>}
      {p && <button type="button" className="nt-l" onClick={go(() => (can("coach") ? nav("coach", p.id) : nav("planning")))}>Prévu : {p.opp || "à définir"} · {fd(p.date)}</button>}
      {pl && <button type="button" className="nt-l" onClick={go(() => nav("stats", pl.id))}>{pl.name}</button>}
    </>
  );
}

export function NoteCard({ n, hide }: { n: Note; hide?: NoteCtx }) {
  const { S, can, toast } = useApp();
  const shown: NoteLinks = { ...n.links };
  if (hide?.series) { delete shown.series; } if (hide?.planned) delete shown.planned; if (hide?.player) delete shown.player;
  const sharedNames = n.vis === "players" ? n.shared.map((id) => S.players.find((p) => p.id === id)?.name).filter(Boolean).join(", ") : "";
  const setStatus = async (st: NoteStatus) => {
    try { await saveNote({ id: n.id, body: n.body, vis: n.vis, shared: n.shared, links: n.links, tags: n.tags, status: st }); }
    catch (e) { toast((e as Error).message, "err"); }
  };
  const atOnly = hide?.series && n.links.at != null;
  return (
    <article className={`nt-c v-${n.vis}${n.status ? " s-" + n.status : ""}${n.canEdit ? " clk" : ""}`}
      {...(n.canEdit ? {
        // Un clic sur la note l'ouvre dans le bloc-notes (sauf sur ses boutons et liens).
        tabIndex: 0, title: "Ouvrir la note",
        onClick: (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("button, a")) openNote({ id: n.id }); },
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" && e.target === e.currentTarget) openNote({ id: n.id }); },
      } : {})}>
      <header>
        <b>{n.mine ? "Moi" : n.authorName}</b>
        <span className="mut">{when(n.createdAt)}</span>
        <span className={`nt-vis-c v-${n.vis}`} title={VIS_HINT[n.vis]}>{VIS_IC[n.vis]} {n.vis === "players" ? sharedNames || VIS_LABEL.players : VIS_LABEL[n.vis]}</span>
        {n.status && <span className={`nt-st-c s-${n.status}`}>{STATUS_LABEL[n.status]}</span>}
        <span className="nt-sp" />
        {can("coach") && n.canEdit && n.status === "todo" && <button type="button" className="lnk" onClick={() => void setStatus("seen")}>✓ Vu en équipe</button>}
      </header>
      <p>{atOnly && <b className="nt-at">{clock(n.links.at!)} </b>}{n.body}</p>
      {(Object.keys(shown).length > 0 || n.tags.length > 0) && (
        <footer>
          {!atOnly && <LinkChips l={shown} />}
          {n.tags.map((t) => <span key={t} className="nt-tag">#{t}</span>)}
        </footer>
      )}
    </article>
  );
}

function OldCard({ o, hide }: { o: OldNote; hide?: NoteCtx }) {
  return (
    <article className="nt-c old">
      <header><span className="nt-src">{OLD_LABEL[o.src]}</span><span className="mut">{fd(o.date)}</span></header>
      <p>{o.links.at != null && <b className="nt-at">{clock(o.links.at)} </b>}{o.body}</p>
      {!hide?.series && <footer><LinkChips l={{ ...o.links, at: undefined }} /></footer>}
    </article>
  );
}

// ------------------------------------------------------------------ fil complet (page Notes)
type View = "all" | "todo" | "mine" | "others";

export function NotesPage({ initial }: { initial?: string }) {
  const { S, roster, can, me } = useApp();
  const staff = can("coach");
  const { notes, failed, reload } = useNotes();
  const [view, setView] = useState<View>(initial === "todo" && staff ? "todo" : "all");
  const [q, setQ] = useState("");
  const [pid, setPid] = useState("");
  const [tag, setTag] = useState("");
  const [old, setOld] = useState(true);
  const [max, setMax] = useState(30);
  const olds = useMemo(() => oldNotes(S), [S]);
  const tagsAll = useMemo(() => [...new Set((notes || []).flatMap((n) => n.tags))].sort(), [notes]);

  const items = useMemo(() => {
    if (!notes) return [];
    const qq = q.trim().toLowerCase();
    const keep = (n: Note) => {
      if (view === "todo" && n.status !== "todo") return false;
      if (view === "mine" && !n.mine) return false;
      if (view === "others" && n.mine) return false;
      if (pid && n.links.player !== pid && !n.shared.includes(pid)) return false;
      if (tag && !n.tags.includes(tag)) return false;
      return !qq || hay(n).includes(qq);
    };
    const list: ({ k: "n"; n: Note; d: string } | { k: "o"; o: OldNote; d: string })[] = notes.filter(keep).map((n) => ({ k: "n", n, d: n.createdAt }));
    if (old && view === "all" && !tag) {
      olds.filter((o) => !pid && (!qq || o.body.toLowerCase().includes(qq))).forEach((o) => list.push({ k: "o", o, d: o.date + "T23:59:59" }));
    }
    list.sort((a, b) => (view === "todo" ? a.d.localeCompare(b.d) : b.d.localeCompare(a.d)));
    return list;
  }, [notes, olds, view, q, pid, tag, old]);
  const nTodo = (notes || []).filter((n) => n.status === "todo").length;

  const views: [View, string][] = [["all", "Tout"], ...(staff ? [["todo", `À revoir en équipe${nTodo ? ` (${nTodo})` : ""}`]] as [View, string][] : []), ["mine", "Mes notes"], ["others", staff ? "Des autres" : "Partagées avec moi"]];
  return (
    <div className="nt-page">
      <div className="nt-top">
        <div>
          {!staff && <h1>Notes</h1>}
          <p className="mut">{staff
            ? "Tes notes et celles partagées avec le staff : pendant une game, avant un scrim, sur un joueur… Marque « à revoir en équipe » ce que tu veux aborder à la prochaine séance."
            : `Tes notes personnelles et celles que le staff partage avec ${me.playerId ? "toi" : "l’équipe"}.`}</p>
        </div>
        <button type="button" className="pri" onClick={() => openNote()}>+ Nouvelle note</button>
      </div>
      <div className="nt-filters">
        <div className="seg" role="tablist" aria-label="Notes affichées">
          {views.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={() => { setView(k); setMax(30); }}>{l}</button>)}
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" aria-label="Rechercher dans les notes" />
        <select value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Joueur">
          <option value="">Tous les joueurs</option>
          {roster.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {tagsAll.length > 0 && (
          <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Étiquette">
            <option value="">Toutes les étiquettes</option>
            {tagsAll.map((t) => <option key={t} value={t}>#{t}</option>)}
          </select>
        )}
        {view === "all" && olds.length > 0 && (
          <label className="nt-old"><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} /> Revues VOD et bilans</label>
        )}
      </div>
      {!notes ? <div className="nt-list"><Sk h={90} /><Sk h={90} /><Sk h={90} /></div>
        : failed && !notes.length ? <p className="err">Les notes n’ont pas pu être chargées. <button type="button" className="lnk" onClick={reload}>Réessayer</button></p>
        : !items.length ? (
          <Empty small icon="coach" title={view === "todo" ? "Rien à revoir en équipe" : q || pid || tag ? "Aucune note trouvée" : "Aucune note pour l’instant"}
            action={view === "todo" || q || pid || tag ? undefined : <button type="button" className="pri" onClick={() => openNote()}>Écrire une note</button>}>
            {view === "todo" ? "Dans une note, choisis « À revoir en équipe » : elle s’ajoutera à l’ordre du jour de la prochaine séance." : q || pid || tag ? "Change les filtres pour en voir plus." : "Une note peut être liée à une game (et à un moment), à un scrim prévu ou à un joueur."}
          </Empty>
        ) : (
          <>
            {view === "todo" && <p className="mut nt-agenda">Ordre du jour de la prochaine séance, des plus anciennes aux plus récentes. « ✓ Vu en équipe » une fois le point abordé.</p>}
            <div className="nt-list">
              {items.slice(0, max).map((x) => (x.k === "n" ? <NoteCard key={x.n.id} n={x.n} /> : <OldCard key={x.o.id} o={x.o} />))}
            </div>
            {items.length > max && <button type="button" className="lnk nt-more" onClick={() => setMax(max + 30)}>Voir plus ({items.length - max})</button>}
          </>
        )}
    </div>
  );
}

// ------------------------------------------------------------------ notes d'un contexte
/** Notes liées à une game, un scrim prévu ou un joueur, avec un bouton pour en ajouter une (liens pré-remplis). */
export function ContextNotes({ ctx, title = "Notes", hint, card, withOld }: { ctx: NoteCtx; title?: string; hint?: string; card?: boolean; withOld?: boolean }) {
  const { S } = useApp();
  const { notes } = useNotes();
  const list = (notes || []).filter((n) => matches(n.links, ctx));
  const olds = withOld ? oldNotes(S).filter((o) => matches(o.links, ctx)) : [];
  const init: NoteLinks = { series: ctx.series, game: ctx.game, planned: ctx.planned, player: ctx.player };
  const inner = (
    <>
      <div className="nt-ch">
        <b>{title}{list.length ? <small className="mut"> · {list.length}</small> : null}</b>
        <button type="button" className="lnk" onClick={() => openNote({ links: init })}>+ Note</button>
      </div>
      {!notes ? <Sk h={40} /> : !list.length && !olds.length ? <p className="mut small nt-none">{hint || "Aucune note."}</p> : (
        <div className="nt-list sm">
          {list.map((n) => <NoteCard key={n.id} n={n} hide={ctx} />)}
          {olds.map((o) => <OldCard key={o.id} o={o} hide={ctx} />)}
        </div>
      )}
    </>
  );
  return card ? <section className="pp-card nt-ctx">{inner}</section> : <div className="nt-ctx">{inner}</div>;
}

/** Nombre de notes liées à une game (onglet « Notes » sous la game). */
export function useCtxCount(ctx: NoteCtx) {
  const { notes } = useNotes();
  return (notes || []).filter((n) => matches(n.links, ctx)).length;
}

// ------------------------------------------------------------------ résumés
/** Tableau de bord du coach : l'ordre du jour « à revoir en équipe ». */
export function TeamReviewCard({ onOpen }: { onOpen: (sub: string) => void }) {
  const { notes } = useNotes();
  const todo = (notes || []).filter((n) => n.status === "todo").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <section className="card co-card">
      <div className="co-h"><h2>À revoir en équipe</h2>{todo.length > 0 && <span className="co-cnt">{todo.length}</span>}</div>
      {!notes ? <Sk h={40} /> : !todo.length ? (
        <div className="co-empty">
          <p className="mut">Rien à l’ordre du jour. Pendant une game ou après un scrim, écris une note et marque-la « à revoir en équipe ».</p>
          <span className="nt-btns"><button type="button" className="pri" onClick={() => openNote({ status: "todo" })}>+ Note à revoir</button><button type="button" onClick={() => onOpen("notes")}>Toutes les notes</button></span>
        </div>
      ) : (
        <>
          <ul className="nt-mini">
            {todo.slice(0, 4).map((n) => (
              <li key={n.id}><button type="button" onClick={() => openNote({ id: n.id })}><span>{n.body}</span><small className="mut">{n.authorName} · {when(n.createdAt)}</small></button></li>
            ))}
          </ul>
          <div className="co-act"><button type="button" className="pri" onClick={() => onOpen("notes:todo")}>Ouvrir l’ordre du jour</button><button type="button" onClick={() => openNote({ status: "todo" })}>+ Note</button></div>
        </>
      )}
    </section>
  );
}

/** Aperçu d'un joueur : les dernières notes que le staff lui a partagées (ou à toute l'équipe). */
export function CoachNotesCard({ children }: { children?: ReactNode }) {
  const { nav } = useApp();
  const { notes } = useNotes();
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const list = (notes || []).filter((n) => !n.mine && n.authorStaff && n.createdAt >= since).slice(0, 4);
  if (!list.length) return null;
  return (
    <section className="card nt-home">
      <div className="co-h"><h2>Notes du coach</h2><button type="button" className="lnk" onClick={() => { nav("notes"); window.scrollTo(0, 0); }}>Toutes les notes ›</button></div>
      <div className="nt-list sm">{list.map((n) => <NoteCard key={n.id} n={n} />)}</div>
      {children}
    </section>
  );
}
