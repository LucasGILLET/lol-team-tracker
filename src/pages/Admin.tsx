/** Administration : membres (rôle, joueur lié) et invitations. */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ROLE_LABEL, useApp } from "../lib/ctx";
import type { MemberRole } from "../lib/types";
import { RiotStatusCard } from "../components/RiotStatus";

interface MemberRow { id: string; name: string; email: string; role: MemberRole; playerId: string | null; createdAt: string }
interface InviteRow { token: string; role: MemberRole; playerId: string | null; expiresAt: string }

const link = (t: string) => `${location.origin}/?invite=${t}`;

export function Admin() {
  const { S, roster, me, toast } = useApp();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [role, setRole] = useState<MemberRole>("player");
  const [pid, setPid] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await api<{ members: MemberRow[]; invites: InviteRow[] }>("GET", "/api/members");
      setMembers(r.members); setInvites(r.invites);
    } catch (e) { toast((e as Error).message, "err"); }
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (id: string, body: object) => {
    try { await api("PATCH", `/api/members/${id}`, body); await load(); toast("Membre mis à jour."); }
    catch (e) { toast((e as Error).message, "err"); }
  };
  const remove = async (m: MemberRow) => {
    if (!confirm(`Supprimer le compte de ${m.name} ? Il ne pourra plus se connecter.`)) return;
    try { await api("DELETE", `/api/members/${m.id}`); await load(); toast("Compte supprimé."); }
    catch (e) { toast((e as Error).message, "err"); }
  };
  const invite = async () => {
    try {
      const r = await api<{ token: string }>("POST", "/api/invites", { role, playerId: pid || null });
      setFresh(r.token);
      try { await navigator.clipboard.writeText(link(r.token)); toast("Lien d’invitation copié."); } catch { /* copie manuelle */ }
      await load();
    } catch (e) { toast((e as Error).message, "err"); }
  };
  const revoke = async (t: string) => {
    try { await api("DELETE", `/api/invites/${t}`); if (fresh === t) setFresh(null); await load(); }
    catch (e) { toast((e as Error).message, "err"); }
  };
  const [resetLink, setResetLink] = useState<{ name: string; url: string } | null>(null);
  const resetPw = async (m: MemberRow) => {
    if (!confirm(`Créer un lien de réinitialisation du mot de passe pour ${m.name} ? Son mot de passe actuel restera valable jusqu’à ce qu’il utilise le lien.`)) return;
    try {
      const r = await api<{ token: string }>("POST", `/api/members/${m.id}/reset`);
      const url = `${location.origin}/?reset=${r.token}`;
      setResetLink({ name: m.name, url });
      try { await navigator.clipboard.writeText(url); toast("Lien de réinitialisation copié."); } catch { /* copie manuelle */ }
    } catch (e) { toast((e as Error).message, "err"); }
  };
  const pname = (id: string | null) => S.players.find((p) => p.id === id)?.name || "—";
  const copy = async (t: string) => {
    try { await navigator.clipboard.writeText(link(t)); toast("Lien copié."); } catch { prompt("Copie ce lien :", link(t)); }
  };

  return (
    <>
      <div className="bar2"><h1>Administration</h1></div>
      <div className="card">
        <h2>Inviter quelqu’un</h2>
        <p className="mut">Le lien est valable 7 jours et ne sert qu’une fois. La personne choisit son pseudo, son email et son mot de passe.</p>
        <div className="row">
          <select value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
            <option value="player">Joueur</option><option value="coach">Coach</option><option value="admin">Admin</option>
          </select>
          <select value={pid} onChange={(e) => setPid(e.target.value)} title="Joueur du roster lié à ce compte">
            <option value="">Aucun joueur lié</option>
            {roster.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role})</option>)}
          </select>
          <button className="pri" onClick={invite}>Créer le lien</button>
        </div>
        {fresh && <div className="row"><input readOnly value={link(fresh)} style={{ flex: 1 }} onFocus={(e) => e.target.select()} /><button onClick={() => copy(fresh)}>Copier</button></div>}
        {invites.length > 0 && (
          <div className="scroll">
            <table>
              <thead><tr><th>Invitation</th><th>Rôle</th><th>Joueur</th><th>Expire le</th><th /></tr></thead>
              <tbody>
                {invites.map((i) => (
                  <tr key={i.token}>
                    <td className="mut">…{i.token.slice(-6)}</td><td>{ROLE_LABEL[i.role]}</td><td>{pname(i.playerId)}</td>
                    <td>{new Date(i.expiresAt).toLocaleDateString("fr-FR")}</td>
                    <td><button onClick={() => copy(i.token)}>Copier</button> <button className="del" onClick={() => revoke(i.token)}>Révoquer</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card">
        <h2>Membres</h2>
        <div className="scroll">
          <table className="mtable">
            <thead><tr><th>Nom</th><th>Email</th><th>Rôle</th><th>Joueur lié</th><th /></tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td><b>{m.name}</b>{m.id === me.id ? <span className="mut"> (toi)</span> : null}</td>
                  <td className="mut">{m.email}</td>
                  <td>
                    <select value={m.role} onChange={(e) => patch(m.id, { role: e.target.value })}>
                      <option value="player">Joueur</option><option value="coach">Coach</option><option value="admin">Admin</option>
                    </select>
                  </td>
                  <td>
                    <select value={m.playerId || ""} onChange={(e) => patch(m.id, { playerId: e.target.value || null })}>
                      <option value="">—</option>
                      {S.players.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? "" : " (ancien)"}</option>)}
                    </select>
                  </td>
                  <td className="mact">
                    <button onClick={() => resetPw(m)} title="Créer un lien pour choisir un nouveau mot de passe">Réinitialiser le mot de passe</button>
                    {m.id !== me.id && <button className="del" onClick={() => remove(m)}>Supprimer</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {resetLink && (
          <div className="refill">
            <div>
              <b>Lien de réinitialisation pour {resetLink.name}</b>
              <span className="mut small">Valable 48 h, utilisable une seule fois. Envoie-le-lui en privé : il choisira un nouveau mot de passe et ses autres sessions seront déconnectées.</span>
              <input readOnly value={resetLink.url} onFocus={(e) => e.target.select()} style={{ marginTop: 6 }} />
            </div>
            <button onClick={async () => { try { await navigator.clipboard.writeText(resetLink.url); toast("Lien copié."); } catch { prompt("Copie ce lien :", resetLink.url); } }}>Copier</button>
            <button onClick={() => setResetLink(null)}>Fermer</button>
          </div>
        )}
        <p className="mut small">Joueur : consulte tout et modifie ses dispos · Coach : saisit et importe les scrims, gère le roster · Admin : gère les comptes.</p>
      </div>
      <RiotStatusCard />
      <DiscordCard />
      <BackupCard />
    </>
  );
}

/** Webhook Discord : un résumé de chaque import est posté dans un salon de l'équipe. */
function DiscordCard() {
  const { toast } = useApp();
  const [hook, setHook] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ webhook: string }>("GET", "/api/team/discord").then((r) => { setHook(r.webhook); setSaved(r.webhook); }).catch(() => setSaved(""));
  }, []);
  const save = async (test: boolean) => {
    setBusy(true);
    try {
      await api("PUT", "/api/team/discord", { webhook: hook.trim(), test });
      setSaved(hook.trim());
      toast(!hook.trim() ? "Discord retiré." : test ? "Message de test envoyé sur Discord." : "Webhook enregistré.");
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  if (saved == null) return null;
  return (
    <div className="card">
      <h2>Discord</h2>
      <p className="mut">
        Après chaque import, un résumé (adversaire, score, lien vers la série) est posté dans un salon Discord.
        Dans Discord : paramètres du salon › Intégrations › Webhooks › Nouveau webhook › Copier l’URL, puis colle-la ici.
      </p>
      <div className="bk-row">
        <input type="url" placeholder="https://discord.com/api/webhooks/…" value={hook} onChange={(e) => setHook(e.target.value)} style={{ flex: 1, minWidth: 220 }} autoComplete="off" />
        <button className="pri" disabled={busy || hook.trim() === saved} onClick={() => void save(!!hook.trim())}>{hook.trim() ? "Enregistrer et tester" : "Retirer"}</button>
      </div>
      <p className="mut small">{saved ? "Relié : les prochains imports seront postés." : "Pas encore relié."} Ce lien permet d’écrire dans le salon : ne le partage pas.</p>
    </div>
  );
}

/** Sauvegarde complète des données de l'équipe (sans les comptes) : téléchargement, et reprise qui remplace tout. */
function BackupCard() {
  const { S, reload, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ name: string; data: Backup } | null>(null);
  const [typed, setTyped] = useState("");
  const download = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/backup", { credentials: "same-origin" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `sauvegarde-${S.team.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      localStorage.setItem("last-backup", String(Date.now()));
      toast("Sauvegarde téléchargée.");
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const d = JSON.parse(await f.text()) as Backup;
      if (d.app !== "lol-team-tracker" || !d.tables) throw new Error("Ce fichier n’est pas une sauvegarde de cette application.");
      setPending({ name: f.name, data: d }); setTyped("");
    } catch (e) { toast(e instanceof SyntaxError ? "Fichier illisible." : (e as Error).message, "err"); }
  };
  const restore = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const r = await api<{ series: number; games: number }>("POST", "/api/backup/restore", pending.data);
      await reload();
      toast(`Sauvegarde reprise : ${r.series} séries, ${r.games} games.`);
      setPending(null);
    } catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  const last = Number(localStorage.getItem("last-backup") || 0);
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  const t = pending?.data.tables;
  return (
    <div className="card">
      <h2>Sauvegarde</h2>
      <p className="mut">
        Télécharge toutes les données de l’équipe (roster, scrims, tournois, games, planning, dispos, logo) dans un fichier.
        Les comptes et les mots de passe n’en font pas partie. À faire de temps en temps, et avant toute grosse manipulation.
      </p>
      <div className="bk-row">
        <button className="pri" disabled={busy} onClick={() => void download()}>Télécharger une sauvegarde</button>
        <span className="mut small">{days == null ? "Aucune sauvegarde téléchargée depuis ce navigateur." : days === 0 ? "Dernière sauvegarde : aujourd’hui." : `Dernière sauvegarde : il y a ${days} jour${days > 1 ? "s" : ""}.`}</span>
      </div>
      <details className="bk-r">
        <summary>Reprendre une sauvegarde</summary>
        <p className="mut small">Remplace <b>toutes</b> les données actuelles (scrims, tournois, planning, dispos) par celles du fichier. Les comptes ne changent pas. Télécharge d’abord une sauvegarde de l’état actuel.</p>
        <label className="bk-f">
          <input type="file" accept=".json,application/json" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {pending && t && (
          <div className="refill">
            <div>
              <b>{pending.name}</b>
              <span className="mut small">
                Sauvegarde du {new Date(pending.data.createdAt).toLocaleString("fr-FR")} · {t.series.length} séries, {t.games.length} games, {t.planned.length} créneaux planifiés.
                Écris <b>REMPLACER</b> pour confirmer.
              </span>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="REMPLACER" aria-label="Confirmation" style={{ marginTop: 6 }} />
            </div>
            <button className="pri danger" disabled={busy || typed.trim() !== "REMPLACER"} onClick={() => void restore()}>Remplacer les données</button>
            <button onClick={() => setPending(null)}>Annuler</button>
          </div>
        )}
      </details>
    </div>
  );
}

interface Backup {
  app: string; version: number; createdAt: string;
  team: { name: string };
  tables: { players: unknown[]; series: unknown[]; games: unknown[]; planned: unknown[]; availability: unknown[] };
}
