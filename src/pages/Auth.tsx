/** Écrans hors connexion : premier compte admin, connexion, acceptation d'une invitation. */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ROLE_LABEL } from "../lib/ctx";
import type { Me, MemberRole } from "../lib/types";

/** Écran « Nouveau mot de passe », ouvert depuis un lien de réinitialisation (?reset=…). */
export function ResetScreen({ token, onAuth }: { token: string; onAuth: (me: Me) => void }) {
  const [name, setName] = useState<string | null>(null);
  const [linkErr, setLinkErr] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ name: string }>("GET", `/api/reset/${encodeURIComponent(token)}`)
      .then((r) => setName(r.name)).catch((e) => setLinkErr((e as Error).message));
  }, [token]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) { setErr("Les deux mots de passe ne correspondent pas."); return; }
    setErr(""); setBusy(true);
    try {
      const r = await api<{ me: Me }>("POST", `/api/reset/${encodeURIComponent(token)}`, { password: pw });
      history.replaceState(null, "", "/");
      onAuth(r.me);
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand"><i /><span>Team Tracker LoL</span></div>
        <h1>Nouveau mot de passe</h1>
        {linkErr ? (
          <>
            <p className="err">{linkErr}</p>
            <button type="button" className="wide" onClick={() => { history.replaceState(null, "", "/"); location.reload(); }}>Aller à la connexion</button>
          </>
        ) : (
          <>
            <p className="mut">{name ? <>Compte de <b>{name}</b>. Choisis un nouveau mot de passe : tu seras connecté directement.</> : "Vérification du lien…"}</p>
            <label>Nouveau mot de passe
              <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="8 caractères minimum" />
            </label>
            <label>Confirmer
              <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={8} autoComplete="new-password" />
            </label>
            {err && <p className="err">{err}</p>}
            <button className="pri wide" disabled={busy || !name}>Enregistrer et me connecter</button>
          </>
        )}
      </form>
    </div>
  );
}

export function AuthScreen({ setupNeeded, onAuth }: { setupNeeded: boolean; onAuth: (me: Me) => void }) {
  const invite = new URLSearchParams(location.search).get("invite");
  const [info, setInfo] = useState<{ role: MemberRole; player: string | null } | null>(null);
  const [inviteErr, setInviteErr] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!invite) return;
    api<{ role: MemberRole; player: string | null }>("GET", `/api/invites/${encodeURIComponent(invite)}`)
      .then((r) => { setInfo(r); if (r.player) setName(r.player); })
      .catch((e) => setInviteErr((e as Error).message));
  }, [invite]);

  const mode: "invite" | "setup" | "login" = invite && !inviteErr ? "invite" : setupNeeded ? "setup" : "login";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const path = mode === "invite" ? `/api/invites/${encodeURIComponent(invite!)}/accept` : mode === "setup" ? "/api/setup" : "/api/login";
      const r = await api<{ me: Me }>("POST", path, mode === "login" ? { email, password } : { name, email, password });
      if (mode === "invite") history.replaceState(null, "", "/");
      onAuth(r.me);
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand"><i /><span>Team Tracker LoL</span></div>
        {mode === "setup" && <><h1>Créer le compte admin</h1><p className="mut">Premier lancement : ce compte gérera l’équipe et invitera les joueurs.</p></>}
        {mode === "login" && <><h1>Connexion</h1>{inviteErr && <p className="err">{inviteErr}</p>}</>}
        {mode === "invite" && (
          <>
            <h1>Rejoindre l’équipe</h1>
            <p className="mut">{info ? <>Invitation en tant que <b>{ROLE_LABEL[info.role]}</b>{info.player ? <> · joueur <b>{info.player}</b></> : null}.</> : "Vérification de l’invitation…"}</p>
          </>
        )}
        {mode !== "login" && (
          <label>Pseudo<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="nickname" /></label>
        )}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>Mot de passe
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "login" ? 1 : 8}
            autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder={mode === "login" ? "" : "8 caractères minimum"} />
        </label>
        {err && <p className="err">{err}</p>}
        <button className="pri wide" disabled={busy || (mode === "invite" && !info)}>
          {mode === "setup" ? "Créer le compte" : mode === "invite" ? "Créer mon compte" : "Se connecter"}
        </button>
        {mode === "login" && <p className="mut small">Pas de compte ? Demande un lien d’invitation à l’admin de l’équipe. Mot de passe oublié ? Demande-lui un lien de réinitialisation.</p>}
      </form>
    </div>
  );
}
