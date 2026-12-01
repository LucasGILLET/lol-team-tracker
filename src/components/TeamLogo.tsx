/** Logo de l'équipe : affichage (avec les initiales si aucun logo) et champ d'import dans le formulaire Équipe. */
import { useRef, useState } from "react";
import { api } from "../lib/api";
import { useApp } from "../lib/ctx";

export const teamInitials = (name: string) =>
  (name.match(/[A-Za-zÀ-ÿ0-9]+/g) || ["?"]).slice(0, 2).map((x) => x[0]).join("").toUpperCase();

export const logoUrl = (v?: number) => (v ? `/api/logo?v=${v}` : "");

/** Logo de l'équipe dans un conteneur (en-tête, bandeau de l'Aperçu) ; les initiales sinon. */
export function TeamLogo({ className, team, v }: { className: string; team: string; v?: number }) {
  const [broken, setBroken] = useState(0);
  const u = logoUrl(v);
  if (u && broken !== v) {
    return <i className={`${className} has-logo`} aria-hidden="true"><img src={u} alt="" decoding="async" onError={() => setBroken(v || 0)} /></i>;
  }
  return <i className={className} aria-hidden="true">{teamInitials(team)}</i>;
}

const SIZE = 256;

/** Réduit l'image en 256 x 256 (logo entier, fond transparent) et la renvoie en data URL WebP (PNG si WebP indisponible). */
async function toLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || SIZE, h = img.naturalHeight || SIZE;
    const k = Math.min(SIZE / w, SIZE / h);
    const cv = document.createElement("canvas");
    cv.width = SIZE; cv.height = SIZE;
    const ctx = cv.getContext("2d");
    if (!ctx) throw new Error("Navigateur incompatible");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (SIZE - w * k) / 2, (SIZE - h * k) / 2, w * k, h * k);
    const webp = cv.toDataURL("image/webp", 0.9);
    return webp.startsWith("data:image/webp") ? webp : cv.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Champ du formulaire Équipe : aperçu, import (enregistré tout de suite) et retrait. */
export function LogoField() {
  const { S, reload, toast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { toast("Choisis une image (PNG, JPEG, WebP ou SVG).", "err"); return; }
    if (f.size > 15 * 1024 * 1024) { toast("Image trop lourde (15 Mo maximum).", "err"); return; }
    setBusy(true);
    try {
      await api("PUT", "/api/team/logo", { data: await toLogo(f) });
      await reload();
      toast("Logo enregistré.");
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : "Image illisible.", "err");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const remove = async () => {
    if (!confirm("Retirer le logo de l’équipe ? Les initiales seront affichées à la place.")) return;
    setBusy(true);
    try { await api("DELETE", "/api/team/logo"); await reload(); toast("Logo retiré."); }
    catch (e) { toast((e as Error).message, "err"); } finally { setBusy(false); }
  };
  return (
    <div className="row lgf">
      <b>Logo</b>
      <TeamLogo className="lgf-p" team={S.team} v={S.logo} />
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <button disabled={busy} onClick={() => input.current?.click()}>{busy ? "Envoi…" : S.logo ? "Changer" : "Importer un logo"}</button>
      {S.logo ? <button className="del" disabled={busy} onClick={() => void remove()}>Retirer</button> : null}
      <span className="mut small">Image carrée de préférence ; elle est réduite à 256 px. Enregistré tout de suite.</span>
    </div>
  );
}
