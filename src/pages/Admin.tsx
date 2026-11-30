/** Administration : membres (rôle, joueur lié) et invitations. */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ROLE_LABEL, useApp } from "../lib/ctx";
import type { MemberRole } from "../lib/types";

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
    </>
  );
}
