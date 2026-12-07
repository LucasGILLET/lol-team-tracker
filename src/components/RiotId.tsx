/**
 * Riot ID d'un joueur : saisie vérifiée chez Riot (le compte existe-t-il ?), écriture officielle corrigée,
 * et icône d'invocateur.
 */
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../lib/api";
import { ddVer } from "../lib/dd";
import { loadProfiles } from "../lib/soloq";
import { mergeProfiles, rankLabel, type Rank } from "../lib/prep";

export const iconUrl = (id: number) => `https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/profileicon/${id}.png`;

/** Icône d'invocateur d'un joueur (sinon `fallback`, ou rien). */
export function PlayerIcon({ icon, cls = "picon", fallback = null }: { icon?: number | null; cls?: string; fallback?: React.ReactNode }) {
  const [bad, setBad] = useState(false);
  if (icon == null || bad) return <>{fallback}</>;
  return <img className={cls} src={iconUrl(icon)} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />;
}

type Check = { state: "idle" | "busy" | "ok" | "ko" | "off"; icon?: number | null; msg?: string };

export function RiotIdInput({ value, onChange, placeholder = "Riot ID (Nom#TAG)", label }: {
  value: string; onChange: (v: string) => void; placeholder?: string; label?: string;
}) {
  const [c, setC] = useState<Check>({ state: "idle" });
  const last = useRef("");
  const check = async (v: string) => {
    const id = v.trim();
    if (!id || id === last.current) return;
    last.current = id;
    if (!id.includes("#")) { setC({ state: "ko", msg: "Il manque le #TAG (ex. Pseudo#EUW)" }); return; }
    setC({ state: "busy" });
    try {
      const r = await api<{ found: boolean; riotId?: string; icon?: number | null; level?: number | null }>("GET", `/api/riot/check?id=${encodeURIComponent(id)}`);
      if (last.current !== id) return;
      if (!r.found) { setC({ state: "ko", msg: "Compte introuvable chez Riot : vérifie l'orthographe et le #TAG" }); return; }
      // Écriture officielle (majuscules, accents) : on corrige le champ.
      if (r.riotId && r.riotId !== id) { last.current = r.riotId; onChange(r.riotId); }
      setC({ state: "ok", icon: r.icon, msg: `Compte trouvé${r.level ? ` · niveau ${r.level}` : ""}` });
    } catch (e) {
      // Pas de clé Riot sur le serveur : on ne vérifie pas, sans gêner la saisie.
      setC(e instanceof ApiError && e.status === 503 ? { state: "off" } : { state: "ko", msg: (e as Error).message });
    }
  };
  // Vérifie aussi la valeur déjà enregistrée à l'ouverture du formulaire.
  useEffect(() => { if (value) void check(value); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className={`rid ${c.state}`}>
      {c.state === "ok" && c.icon != null ? <PlayerIcon icon={c.icon} cls="rid-ic" /> : null}
      <input value={value} placeholder={placeholder} aria-label={label || placeholder} spellCheck={false}
        aria-invalid={c.state === "ko" || undefined}
        onChange={(e) => { onChange(e.target.value); if (c.state !== "idle") setC({ state: "idle" }); }}
        onBlur={(e) => void check(e.target.value)} />
      {c.state === "busy" && <span className="rid-s mut" aria-live="polite">…</span>}
      {c.state === "ok" && <span className="rid-s ok" title={c.msg} aria-label={c.msg}>✓</span>}
      {c.state === "ko" && <span className="rid-s ko" role="alert" title={c.msg}>✗ {c.msg}</span>}
    </span>
  );
}

/** Rang classé actuel d'un joueur (tous ses comptes : le meilleur), lu dans les données déjà en base. */
export function PlayerRank({ ids, region }: { ids: string[]; region?: string }) {
  const [rk, setRk] = useState<{ solo?: Rank; flex?: Rank } | null>(null);
  const key = ids.join("|");
  useEffect(() => {
    if (!ids.length) return;
    let on = true;
    loadProfiles(ids, { depth: "full", region, once: true })
      .then((r) => {
        const p = mergeProfiles(ids.map((id) => r.profiles[id]));
        if (on && p?.found) setRk({ solo: p.ranks.find((x) => x.queue === "solo"), flex: p.ranks.find((x) => x.queue === "flex") });
      })
      .catch(() => undefined);
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rk || (!rk.solo && !rk.flex)) return null;
  const r = rk.solo || rk.flex!;
  return (
    <span className={`pp-rank t-${r.tier.toLowerCase()}`} title={[rk.solo && `Solo/Duo : ${rankLabel(rk.solo)} (${rk.solo.w}V ${rk.solo.l}D)`, rk.flex && `Flex : ${rankLabel(rk.flex)} (${rk.flex.w}V ${rk.flex.l}D)`].filter(Boolean).join("\n")}>
      {rankLabel(r)}{!rk.solo && <small> Flex</small>}
    </span>
  );
}
