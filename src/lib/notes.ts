/**
 * Notes du coach et des joueurs : chargées à part (/api/notes, filtrées par le serveur selon qui demande),
 * gardées en mémoire pour toute l'appli et mises à jour après chaque enregistrement.
 * Les notes déjà présentes ailleurs (revue VOD, notes d'un scrim, bilan d'objectif) sont ajoutées au fil en lecture.
 */
import { useEffect, useState } from "react";
import { api } from "./api";
import type { Series, TeamState } from "./types";

export type NoteVis = "private" | "staff" | "team" | "players";
export type NoteStatus = "" | "todo" | "seen" | "done";
export interface NoteLinks {
  series?: string;
  /** Index de la game dans la série. */
  game?: number;
  /** Moment de la game, en secondes. */
  at?: number;
  planned?: string;
  player?: string;
}
export interface Note {
  id: string;
  body: string;
  vis: NoteVis;
  shared: string[];
  links: NoteLinks;
  tags: string[];
  status: NoteStatus;
  author: string | null;
  authorName: string;
  authorStaff: boolean;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
  canEdit: boolean;
}
export type NoteDraft = Pick<Note, "body" | "vis" | "shared" | "links" | "tags" | "status"> & { id?: string };

/** Note venant d'ailleurs (lecture seule) : revue VOD, notes d'un scrim, bilan d'objectif. */
export interface OldNote {
  id: string;
  src: "revue" | "scrim" | "bilan";
  body: string;
  links: NoteLinks;
  /** AAAA-MM-JJ (date de la série). */
  date: string;
}

export const VIS_LABEL: Record<NoteVis, string> = { private: "Privée", staff: "Staff", team: "Équipe", players: "Joueurs choisis" };
export const STATUS_LABEL: Record<Exclude<NoteStatus, "">, string> = { todo: "À revoir en équipe", seen: "Vu en équipe", done: "Traité" };
export const OLD_LABEL: Record<OldNote["src"], string> = { revue: "Revue VOD", scrim: "Notes du scrim", bilan: "Bilan d’objectif" };
export const TAG_IDEAS = ["draft", "macro", "lane", "teamfight", "vision", "objectifs", "mental", "communication"];

// ------------------------------------------------------------------ chargement partagé
let cache: Note[] | null = null;
let loading: Promise<void> | null = null;
let failed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function load(force = false) {
  if (loading || (cache && !force)) return loading;
  loading = api<{ notes: Note[] }>("GET", "/api/notes")
    .then((r) => { cache = r.notes; failed = false; })
    .catch(() => { failed = true; cache = cache || []; })
    .finally(() => { loading = null; emit(); });
  return loading;
}

/** Toutes les notes que je peux lire (les plus récentes d'abord). `null` pendant le premier chargement. */
export function useNotes(): { notes: Note[] | null; failed: boolean; reload: () => void } {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    void load();
    return () => { subs.delete(f); };
  }, []);
  return { notes: cache, failed, reload: () => void load(true) };
}

export async function saveNote(d: NoteDraft): Promise<Note> {
  const r = await api<{ note: Note }>("PUT", "/api/notes", d);
  const list = cache || [];
  cache = list.some((n) => n.id === r.note.id) ? list.map((n) => (n.id === r.note.id ? r.note : n)) : [r.note, ...list];
  emit();
  return r.note;
}

export async function deleteNote(id: string) {
  await api("DELETE", `/api/notes/${encodeURIComponent(id)}`);
  cache = (cache || []).filter((n) => n.id !== id);
  emit();
}

/** Oublie les notes gardées en mémoire (déconnexion, changement de compte). */
export function resetNotes() { cache = null; emit(); }

// ------------------------------------------------------------------ bloc-notes (ouvert de n'importe où)
/** `reuse` : si une note est déjà ouverte, la ramener plutôt que d'en commencer une autre (bouton « Note » de l'en-tête). */
export type NoteInit = Partial<NoteDraft> & { reuse?: boolean };
type Opener = (init?: NoteInit) => void;
let opener: Opener | null = null;
export const setNoteOpener = (f: Opener | null) => { opener = f; };
/** Ouvre le bloc-notes : nouvelle note (liens pré-remplis selon la page) ou note existante (`id`). */
export const openNote: Opener = (init) => opener?.(init);

// ------------------------------------------------------------------ notes existantes ailleurs
export function oldNotes(S: TeamState): OldNote[] {
  const out: OldNote[] = [];
  for (const s of [...S.scrims, ...S.tournois]) {
    if (s.notes?.trim()) out.push({ id: `scrim:${s.id}`, src: "scrim", body: s.notes.trim(), links: { series: s.id }, date: s.date });
    if (s.goal && s.goalNote?.trim()) out.push({ id: `bilan:${s.id}`, src: "bilan", body: `${s.goal} — ${s.goalNote.trim()}`, links: { series: s.id }, date: s.date });
    s.games.forEach((g, gi) => (g.review?.notes || []).forEach((n, k) =>
      out.push({ id: `revue:${s.id}:${gi}:${k}`, src: "revue", body: n.txt, links: { series: s.id, game: gi, at: n.t }, date: s.date })));
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (a.links.game ?? 0) - (b.links.game ?? 0) || (a.links.at ?? 0) - (b.links.at ?? 0));
}

// ------------------------------------------------------------------ filtres
export interface NoteCtx { series?: string; game?: number; planned?: string; player?: string }
/** Notes liées à un contexte (une game, une série, un scrim planifié, un joueur). */
export function matches(l: NoteLinks, c: NoteCtx): boolean {
  if (c.series && l.series !== c.series) return false;
  if (c.series && c.game != null && l.game != null && l.game !== c.game) return false;
  if (c.planned && l.planned !== c.planned) return false;
  if (c.player && l.player !== c.player) return false;
  return !!(c.series || c.planned || c.player);
}

/** Série liée à une note (scrim ou match). */
export const seriesOf = (S: TeamState, id?: string): Series | undefined => (id ? [...S.scrims, ...S.tournois].find((s) => s.id === id) : undefined);

/** « 12:30 » */
export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Texte recherché : la note, ses étiquettes, son auteur. */
export const hay = (n: { body: string; tags?: string[]; authorName?: string }) =>
  [n.body, ...(n.tags || []), n.authorName || ""].join(" ").toLowerCase();
