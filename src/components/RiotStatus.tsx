/**
 * Admin › Lectures Riot : ce que fait le serveur en arrière-plan, en clair.
 * Clé Riot, travail en cours ou en pause, file d'attente (qui attend, qui est lu, qui est en erreur),
 * dernière mise à jour quotidienne ; boutons pour relancer tout de suite ou réessayer les erreurs.
 */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useApp } from "../lib/ctx";
import { riotErr } from "../lib/soloq";

interface Log { at: number; ok: boolean; msg: string }
interface Row { id: string; depth: string; prio: number; done: boolean; doneAt?: string; requestedAt?: string; startedAt?: string; have: number; need: number; err?: string }
interface Status { key: boolean; running: boolean; kick?: Log; run?: Log; daily?: Log; riot?: Log; queue: Row[] }

const ago = (t?: number | string) => {
  if (!t) return "";
  const m = Math.floor((Date.now() - new Date(t).getTime()) / 60000);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : `il y a ${Math.floor(m / 1440)} j`;
};

export function RiotStatusCard() {
  const { S, toast } = useApp();
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Status>("GET", "/api/riot/status").then(setSt).catch((e) => toast((e as Error).message, "err"));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Tant qu'il y a des comptes en attente, l'état se rafraîchit tout seul.
  const pending = st?.queue.filter((r) => !r.done) || [];
  useEffect(() => {
    if (!pending.length) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [pending.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const kick = async (retry: boolean) => {
    setBusy(true);
    try {
      await api("POST", "/api/riot/kick", { retry });
      toast(retry ? "Comptes en erreur redemandés." : "Lecture relancée.");
      await load();
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };

  // Nom du joueur de l'équipe pour un Riot ID (compte principal ou secondaire).
  const who = (id: string) => {
    const p = S.players.find((x) => [x.riotId, ...(x.alts || [])].some((r) => r && r.toLowerCase() === id));
    const main = p?.riotId?.toLowerCase() === id;
    return p ? `${p.name}${main ? "" : " (secondaire)"}` : null;
  };

  if (!st) return null;
  const errs = st.queue.filter((r) => r.err);
  const keyBad = !!st.riot && !st.riot.ok && /clé riot|401|403/i.test(st.riot.msg);
  const lines: { ok: boolean | null; t: string; d: string }[] = [
    {
      ok: st.key && !keyBad,
      t: "Clé Riot",
      d: !st.key ? "Absente : ajoute RIOT_API_KEY dans les variables d’environnement de Netlify, puis redéploie."
        : keyBad ? `${riotErr(st.riot!.msg, true)} (${ago(st.riot!.at)})`
        : st.riot ? `${st.riot.ok ? "Riot répond normalement" : riotErr(st.riot.msg, true)} · ${ago(st.riot.at)}` : "Présente (aucune lecture pour l’instant).",
    },
    {
      ok: st.running ? true : pending.length ? null : true,
      t: "Travail en arrière-plan",
      d: st.running ? `En cours : ${pending.length} compte${pending.length > 1 ? "s" : ""} en attente.`
        : pending.length ? `${pending.length} compte${pending.length > 1 ? "s" : ""} en attente, travail pas encore démarré : relancé toutes les 10 min, ou tout de suite avec « Relancer maintenant ».`
        : "Rien à lire pour l’instant.",
    },
    ...(st.run ? [{ ok: st.run.ok, t: "Dernière lecture", d: `${st.run.msg} · ${ago(st.run.at)}` }] : []),
    ...(st.kick && !st.kick.ok ? [{ ok: false, t: "Dernier lancement", d: `${st.kick.msg} · ${ago(st.kick.at)}` }] : []),
    { ok: st.daily ? Date.now() - st.daily.at < 30 * 3600e3 : null, t: "Mise à jour quotidienne", d: st.daily ? `${st.daily.msg} · ${ago(st.daily.at)}` : "Pas encore faite (chaque jour vers 6-7 h, en ligne seulement)." },
  ];

  return (
    <div className="card riot-st">
      <div className="rs-h">
        <h2>Lectures Riot</h2>
        <button type="button" disabled={busy} onClick={() => void load()}>Actualiser</button>
        <button type="button" className="pri" disabled={busy || !st.key} onClick={() => void kick(false)}>Relancer maintenant</button>
        {errs.length > 0 && <button type="button" disabled={busy || !st.key} onClick={() => void kick(true)}>{errs.length > 1 ? `Réessayer les ${errs.length} erreurs` : "Réessayer l’erreur"}</button>}
      </div>
      <p className="mut small">Les parties, le rang et l’icône des joueurs sont lus chez Riot par le serveur, même appli fermée. Les demandes faites dans l’appli passent avant la mise à jour quotidienne.</p>
      <ul className="rs-l">
        {lines.map((l) => (
          <li key={l.t}><i className={l.ok == null ? "w" : l.ok ? "g" : "r"} aria-hidden="true" /><b>{l.t}</b><span>{l.d}</span></li>
        ))}
      </ul>
      {st.queue.length > 0 && (
        <div className="rs-w">
          <table className="rs-t">
            <thead><tr><th>Compte</th><th>État</th><th>Demande</th></tr></thead>
            <tbody>
              {st.queue.map((r, i) => {
                const pos = pending.indexOf(r);
                const state = r.err ? <span className="r">Erreur : {riotErr(r.err, true)}</span>
                  : r.done ? <span className="g">Lu {ago(r.doneAt)}</span>
                  : r.startedAt || r.have ? <span className="b">En cours{r.need ? ` · ${Math.round((100 * r.have) / r.need)} %` : ""}</span>
                  : <span className="mut">En attente · n° {pos + 1} dans la file</span>;
                const name = who(r.id);
                return (
                  <tr key={r.id + i}>
                    <td><b>{name || r.id}</b>{name && <small className="mut"> {r.id}</small>}</td>
                    <td>{state}</td>
                    <td className="mut">{r.prio ? "Appli" : "Quotidienne"}{r.depth === "fast" ? " · rapide" : ""} · {ago(r.requestedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
