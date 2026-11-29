import type { Game, Series } from "./types";

export const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
export const SLOTS = ["18h–20h", "20h–22h", "22h–00h"];
export const RL: Record<string, string> = { Top: "Top", Jungle: "Jgl", Mid: "Mid", ADC: "Adc", Support: "Sup" };

/** Milliers séparés par une espace fine insécable, comme dans la v60. */
export const nf = (n: number) => String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export const fD = (d: number) => (d === 0 ? "0" : (d > 0 ? "+" : "−") + nf(d));
export const gdc = (d: number) => (d > 0 ? "pos" : d < 0 ? "neg" : "nul");
export const fT = (t: number) => Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
export const pT = (v: string) => {
  v = String(v || "").trim();
  if (!v) return 0;
  const a = v.split(":").map((x) => parseInt(x, 10) || 0);
  return a.length >= 3 ? a[0] * 3600 + a[1] * 60 + a[2] : a.length === 2 ? a[0] * 60 + a[1] : a[0] * 60;
};
export const fd = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d || "";
};
export const pct = (w: number, n: number) => (n ? Math.round((100 * w) / n) + "%" : "—");
export const spl = (s?: string) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);
export const fmtOf = (s: Series) => s.fmt || (s.games.length > 3 ? 5 : 3);
export const gpch = (s: Series, g: Game) => (g.patch || s.patch || "").trim();
export const spch = (s: Series) => [...new Set(s.games.map((g) => gpch(s, g)).filter(Boolean))];
export const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
export const res = (s: Series) => {
  const w = s.games.filter((g) => g.win).length;
  const l = s.games.length - w;
  return { w, l, win: w > l, draw: w === l };
};
export const isoD = (d: Date) =>
  d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const shD = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
export const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;
export const hue = (s: string) => {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};
