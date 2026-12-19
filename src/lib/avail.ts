/**
 * Disponibilités : une « semaine type » (clés « jour-créneau », ex. « 1-2030 » = mardi 20h30)
 * et des réglages propres à une date (clés « AAAA-MM-JJ-créneau ») qui la remplacent pour ce jour-là.
 * Les créneaux dépendent du jour (voir slots.ts) et sont désignés par leur identifiant, jamais par leur position.
 * Statuts : 0 non renseigné, 1 dispo, 2 peut-être, 3 indispo.
 * Les anciennes clés (créneaux numérotés 0 à 2) ne correspondent à aucun créneau actuel : elles ne sont jamais lues.
 */
import { isoD } from "./format";
import { slotsFor, type Slot } from "./slots";
import type { Player, TeamState } from "./types";

export const tplKey = (di: number, sid: string) => `${di}-${sid}`;
export const dayKey = (date: string, sid: string) => `${date}-${sid}`;
/** Jour de la semaine (0 = lundi) d'une date AAAA-MM-JJ. */
export const dowOf = (date: string) => (new Date(date + "T00:00:00").getDay() + 6) % 7;
/** Créneaux proposés à une date AAAA-MM-JJ. */
export const slotsOn = (date: string) => slotsFor(dowOf(date));

/** Dispos enregistrées d'un joueur (id de joueur) ou d'un membre du staff (id de compte). */
export const availOf = (S: TeamState, id: string): Record<string, number> => S.avail[id] || S.staffAvail?.[id] || {};

/** Statut effectif d'un joueur (ou d'un membre du staff) pour une date et un créneau, et sa provenance. */
export function availAt(S: TeamState, pid: string, date: string, sid: string): { v: number; own: boolean } {
  const a = availOf(S, pid);
  const d = a[dayKey(date, sid)];
  if (d) return { v: d, own: true };
  return { v: a[tplKey(dowOf(date), sid)] || 0, own: false };
}

/** Lundi de la semaine qui contient `d`, décalé de `off` semaines. */
export function mondayOf(d: Date, off = 0): Date {
  const m = new Date(d); m.setHours(0, 0, 0, 0);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7) + 7 * off);
  return m;
}

/** Les 7 dates (AAAA-MM-JJ) d'une semaine commençant le lundi `mon`. */
export const weekDates = (mon: Date) => [...Array(7)].map((_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return isoD(x); });

/** Les `days` dates à partir de `from` (aujourd'hui par défaut). */
function nextDates(days: number, from = new Date()): string[] {
  const t = new Date(from); t.setHours(0, 0, 0, 0);
  return [...Array(days)].map((_, i) => { const x = new Date(t); x.setDate(x.getDate() + i); return isoD(x); });
}

/** Le joueur a-t-il au moins une dispo renseignée sur les `days` prochains jours (semaine type comprise) ? */
export function hasAvailSoon(S: TeamState, pid: string, days = 7, from = new Date()): boolean {
  return nextDates(days, from).some((k) => slotsOn(k).some((s) => availAt(S, pid, k, s.id).v));
}

/** Statut de chaque membre du staff sur un créneau (à part : il ne compte pas dans les dispos des joueurs). */
export const staffAt = (S: TeamState, date: string, sid: string) =>
  (S.staff || []).map((m) => ({ m, v: availAt(S, m.id, date, sid).v }));

/** Qui est dispo sur un créneau à une date : statut de chaque joueur, nombre de dispos, de peut-être, et score (peut-être = ½). */
export function slotCount(S: TeamState, roster: Player[], date: string, sid: string) {
  const v = roster.map((p) => availAt(S, p.id, date, sid).v);
  const ok = v.filter((x) => x === 1).length, may = v.filter((x) => x === 2).length;
  return { v, ok, may, sc: ok + may * 0.5 };
}

/**
 * Meilleur créneau des `days` prochains jours pour un scrim : le plus de dispos (peut-être = ½), le plus tôt en cas d'égalité.
 * Les jours de `skip` (jours de match) sont écartés. null si personne n'a rien renseigné.
 */
export function bestSlot(S: TeamState, roster: Player[], days = 14, skip: Set<string> = new Set(), from = new Date()) {
  let best: { date: string; slot: Slot; c: ReturnType<typeof slotCount> } | null = null;
  for (const date of nextDates(days, from)) {
    if (skip.has(date)) continue;
    for (const slot of slotsOn(date)) {
      const c = slotCount(S, roster, date, slot.id);
      if (c.sc > 0 && (!best || c.sc > best.c.sc + 1e-9)) best = { date, slot, c };
    }
  }
  return best;
}
