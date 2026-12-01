/**
 * Disponibilités : une « semaine type » (clés « jour-créneau », ex. « 1-2 » = mardi 22h)
 * et des réglages propres à une date (clés « AAAA-MM-JJ-créneau ») qui la remplacent pour ce jour-là.
 * Statuts : 0 non renseigné, 1 dispo, 2 peut-être, 3 indispo.
 */
import { isoD } from "./format";
import type { TeamState } from "./types";

export const tplKey = (di: number, si: number) => `${di}-${si}`;
export const dayKey = (date: string, si: number) => `${date}-${si}`;
/** Jour de la semaine (0 = lundi) d'une date AAAA-MM-JJ. */
export const dowOf = (date: string) => (new Date(date + "T00:00:00").getDay() + 6) % 7;

/** Statut effectif d'un joueur pour une date et un créneau, et sa provenance. */
export function availAt(S: TeamState, pid: string, date: string, si: number): { v: number; own: boolean } {
  const a = S.avail[pid] || {};
  const d = a[dayKey(date, si)];
  if (d) return { v: d, own: true };
  return { v: a[tplKey(dowOf(date), si)] || 0, own: false };
}

/** Lundi de la semaine qui contient `d`, décalé de `off` semaines. */
export function mondayOf(d: Date, off = 0): Date {
  const m = new Date(d); m.setHours(0, 0, 0, 0);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7) + 7 * off);
  return m;
}

/** Les 7 dates (AAAA-MM-JJ) d'une semaine commençant le lundi `mon`. */
export const weekDates = (mon: Date) => [...Array(7)].map((_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return isoD(x); });

/** Le joueur a-t-il au moins une dispo renseignée sur les `days` prochains jours (semaine type comprise) ? */
export function hasAvailSoon(S: TeamState, pid: string, slots: number, days = 7): boolean {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  for (let i = 0; i < days; i++) {
    const x = new Date(t); x.setDate(x.getDate() + i);
    const k = isoD(x);
    for (let si = 0; si < slots; si++) if (availAt(S, pid, k, si).v) return true;
  }
  return false;
}
