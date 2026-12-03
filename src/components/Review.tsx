/**
 * Revue d'une game : lien de la VOD et notes horodatées (« 12:30 — mauvais reset avant le drake »).
 * Le coach écrit, tout le monde lit. Un clic sur l'heure d'une note ouvre la VOD à ce moment
 * (YouTube et Twitch), en partant de l'instant du lien collé (le début de la game).
 */
import { useState } from "react";
import { useApp } from "../lib/ctx";
import { fT } from "../lib/format";
import type { Review, Series } from "../lib/types";

/** « 12:30 », « 12m30 », « 750 » → secondes ; null si illisible. */
export function parseTime(v: string): number | null {
  const s = v.trim().toLowerCase().replace(/\s/g, "");
  let m = s.match(/^(\d{1,3})[:mh'](\d{1,2})s?$/);
  if (m && +m[2] < 60) return +m[1] * 60 + +m[2];
  m = s.match(/^(\d{1,3})m?$/);
  if (m) return +m[1] * (s.endsWith("m") || +m[1] < 100 ? 60 : 1);
  return null;
}

/** Secondes indiquées dans un lien (?t=90, ?t=1m30s, ?t=1h2m3s). */
function startOf(u: URL): number {
  const t = u.searchParams.get("t") || u.searchParams.get("start") || "";
  if (/^\d+s?$/.test(t)) return parseInt(t, 10);
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0;
}

/** Lien de la VOD à `sec` secondes de game (si le site est reconnu), sinon le lien tel quel. */
export function vodAt(vod: string, sec: number): string {
  try {
    const u = new URL(vod);
    const at = startOf(u) + sec;
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) { u.searchParams.delete("start"); u.searchParams.set("t", at + "s"); return u.toString(); }
    if (/(^|\.)twitch\.tv$/.test(u.hostname)) {
      u.searchParams.set("t", `${Math.floor(at / 3600)}h${Math.floor((at % 3600) / 60)}m${at % 60}s`);
      return u.toString();
    }
    return vod;
  } catch { return vod; }
}

export function GameReview({ s, gi }: { s: Series; gi: number }) {
  const { can, saveSeries, toast } = useApp();
  const g = s.games[gi];
  const rv: Review = { vod: g.review?.vod || "", notes: g.review?.notes || [] };
  const edit = can("coach");
  const [vod, setVod] = useState(rv.vod);
  const [t, setT] = useState("");
  const [txt, setTxt] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (next: Review) => {
    setBusy(true);
    try { await saveSeries({ ...s, games: s.games.map((x, k) => (k === gi ? { ...x, review: next } : x)) }); }
    finally { setBusy(false); }
  };
  const add = async () => {
    const sec = parseTime(t);
    if (sec == null) { toast("Heure illisible : écris par exemple 12:30.", "err"); return; }
    if (!txt.trim()) return;
    await save({ ...rv, notes: [...rv.notes, { t: sec, txt: txt.trim().slice(0, 500) }].sort((a, b) => a.t - b.t) });
    setT(""); setTxt("");
  };
  const saveVod = async () => {
    const v = vod.trim();
    if (v && !/^https:\/\/\S+$/.test(v)) { toast("Le lien doit commencer par https://", "err"); return; }
    if (v !== rv.vod) await save({ ...rv, vod: v });
  };

  return (
    <div className="flow rv">
      <div className="flow-h">
        <b>Revue de la game</b>
        <span className="mut small">{edit ? "Notes horodatées pour la revue vidéo" : "Notes du coach"}</span>
      </div>
      {edit ? (
        <div className="rv-vod">
          <input type="url" placeholder="Lien de la VOD (YouTube, Twitch…) au moment où la game commence" value={vod}
            onChange={(e) => setVod(e.target.value)} onBlur={() => void saveVod()} onKeyDown={(e) => { if (e.key === "Enter") void saveVod(); }} maxLength={300} />
          {rv.vod && <a href={rv.vod} target="_blank" rel="noopener noreferrer" className="rv-open">Ouvrir ↗</a>}
        </div>
      ) : rv.vod ? (
        <p><a href={rv.vod} target="_blank" rel="noopener noreferrer">Voir la VOD ↗</a></p>
      ) : null}
      {rv.notes.length > 0 ? (
        <ul className="rv-l">
          {rv.notes.map((n, i) => (
            <li key={i}>
              {rv.vod ? <a className="rv-t" href={vodAt(rv.vod, n.t)} target="_blank" rel="noopener noreferrer" title="Ouvrir la VOD à ce moment">{fT(n.t)}</a>
                : <span className="rv-t">{fT(n.t)}</span>}
              <span className="rv-x">{n.txt}</span>
              {edit && <button type="button" className="lnk" disabled={busy} aria-label={`Supprimer la note de ${fT(n.t)}`}
                onClick={() => void save({ ...rv, notes: rv.notes.filter((_, k) => k !== i) })}>✕</button>}
            </li>
          ))}
        </ul>
      ) : <p className="mut small">{edit ? "Aucune note pour l’instant." : "Pas encore de notes sur cette game."}</p>}
      {edit && (
        <form className="rv-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input aria-label="Moment de la game" placeholder="12:30" value={t} onChange={(e) => setT(e.target.value)} inputMode="numeric" style={{ width: 72 }} />
          <input aria-label="Note" placeholder="Ce qu’il faut revoir à ce moment…" value={txt} onChange={(e) => setTxt(e.target.value)} maxLength={500} style={{ flex: 1 }} />
          <button type="submit" className="pri" disabled={busy || !t.trim() || !txt.trim()}>Ajouter</button>
        </form>
      )}
    </div>
  );
}
