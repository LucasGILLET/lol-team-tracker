/**
 * Créneaux de disponibilité, partagés par l'appli et le serveur (aucune dépendance).
 * Chaque créneau a un identifiant stable (son heure de début, « 2030 ») : les dispos enregistrées ne dépendent
 * pas de sa position dans la liste, on peut en ajouter, en retirer ou les réordonner sans les fausser.
 * En semaine : deux créneaux du soir qui se chevauchent, pour savoir qui est dispo dès 20h30, dès 21h, ou les deux.
 * Le week-end : les mêmes, plus l'après-midi.
 */
export interface Slot {
  id: string;
  /** Horaires complets (« 20h30–23h ») */
  label: string;
  /** Heure de début, pour les cases étroites */
  short: string;
}

/** Tous les créneaux, dans l'ordre de la journée (colonnes et lignes des grilles). */
export const ALL_SLOTS: readonly Slot[] = [
  { id: "1500", label: "15h–18h", short: "15h" },
  { id: "2030", label: "20h30–23h", short: "20h30" },
  { id: "2100", label: "21h–23h30", short: "21h" },
];
const WEEKEND_ONLY = new Set(["1500"]);
const WEEKDAY = ALL_SLOTS.filter((s) => !WEEKEND_ONLY.has(s.id));

/** Créneaux proposés un jour de la semaine (0 = lundi … 6 = dimanche). */
export const slotsFor = (di: number): readonly Slot[] => (di >= 5 ? ALL_SLOTS : WEEKDAY);

/** Le créneau `sid` est-il proposé ce jour de la semaine ? */
export const hasSlot = (di: number, sid: string) => slotsFor(di).some((s) => s.id === sid);

export const slotById = (sid: string) => ALL_SLOTS.find((s) => s.id === sid);

/**
 * Clé de dispo valide : « jour-créneau » (semaine type, ex. « 1-2030 ») ou « AAAA-MM-JJ-créneau » (date précise),
 * avec un créneau proposé ce jour-là. Les anciennes clés à créneau numéroté (« 1-2 », « 2026-12-01-0 ») ne le sont plus :
 * elles correspondaient à d'autres horaires (18h, 20h, 22h) et sont ignorées.
 */
export function isAvailKey(k: string): boolean {
  const m = /^(?:([0-6])|(\d{4}-\d{2}-\d{2}))-(\d{4})$/.exec(k);
  if (!m) return false;
  let di: number;
  if (m[1] != null) di = Number(m[1]);
  else {
    const t = new Date(m[2] + "T00:00:00Z");
    if (isNaN(+t) || t.toISOString().slice(0, 10) !== m[2]) return false;
    di = (t.getUTCDay() + 6) % 7;
  }
  return hasSlot(di, m[3]);
}
