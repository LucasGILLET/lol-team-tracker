/** Schémas de validation des données reçues par l'API (zod). */
import { z } from "zod";

export const RoleZ = z.enum(["player", "coach", "admin"]);
export const num = z.number().finite();
export const opt = num.nullable().optional();
export const PickZ = z.object({
  pid: z.string().max(40),
  champ: z.string().max(40).default(""),
  k: num.default(0), d: num.default(0), a: num.default(0),
  cs: num.default(0), g: num.default(0),
  gd15: opt, gd25: opt, sk: opt, sd: opt, dmg: opt,
  vs: opt, wp: opt, wk: opt, cw: opt,
  sp: z.array(z.number().int().min(0).max(99999)).max(2).optional(),
  rq: z.number().int().min(0).max(999999).nullable().optional(),
  /** Skin joué (numéro du skin du champion, 0 = skin de base), lu par l'enregistrement en direct. */
  skin: z.number().int().min(0).max(9999).nullable().optional(),
  ru: z.object({
    k: z.number().int().min(0).max(99999).optional(),
    p: z.number().int().min(0).max(99999).optional(),
    s: z.number().int().min(0).max(99999).optional(),
    l: z.array(z.number().int().min(0).max(99999)).max(9).optional(),
  }).optional(),
  lv: z.number().int().min(0).max(30).nullable().optional(),
  gf: z.array(z.number().int().min(0).max(200000)).max(150).optional(),
  pos: z.array(z.number().int().min(-1000).max(17000)).max(300).optional(),
  items: z.array(z.number().int()).max(8).optional(),
  build: z.array(z.object({ t: num, id: z.number().int() })).max(80).optional(),
});
export const GameZ = z.object({
  win: z.boolean(),
  side: z.enum(["Blue", "Red"]).default("Blue"),
  dur: z.number().int().min(0).max(4 * 3600).default(0),
  patch: z.string().max(12).default(""),
  bo: z.string().max(400).default(""),
  bt: z.string().max(400).default(""),
  picks: z.array(PickZ).max(10),
  epicks: z.array(PickZ).max(10).default([]),
  lcuGameId: z.number().int().positive().nullable().optional(),
  mvp: z.string().max(60).default(""),
  events: z.array(z.object({
    t: z.number().int().min(0).max(4 * 3600),
    k: z.string().max(12),
    us: z.boolean(),
    a: z.string().max(40).optional(),
    b: z.string().max(40).optional(),
    sub: z.string().max(40).optional(),
    as: z.array(z.string().max(40)).max(5).optional(),
    x: z.number().int().min(-1000).max(17000).optional(),
    y: z.number().int().min(-1000).max(17000).optional(),
  })).max(500).default([]),
  review: z.object({
    vod: z.string().trim().max(300).refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "lien https:// attendu").default(""),
    notes: z.array(z.object({ t: z.number().int().min(0).max(4 * 3600), txt: z.string().trim().min(1).max(500) })).max(60).default([]),
  }).nullable().optional(),
  draft: z.object({
    s: z.array(z.string().max(40)).length(20),
    url: z.string().trim().max(300).refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "lien https:// attendu").optional(),
  }).nullable().optional(),
});
export const SeriesZ = z.object({
  id: z.string().max(60).optional(),
  kind: z.enum(["scrim", "tournoi"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date AAAA-MM-JJ attendue"),
  opp: z.string().trim().min(1, "adversaire requis").max(80),
  fmt: z.number().int().refine((v) => [1, 3, 5].includes(v), "format 1, 3 ou 5").default(3),
  patch: z.string().max(12).default(""),
  side: z.enum(["Blue", "Red"]).default("Blue"),
  notes: z.string().max(2000).default(""),
  comp: z.string().max(80).default(""),
  phase: z.string().max(80).default(""),
  goal: z.string().max(300).default(""),
  goalOk: z.enum(["", "yes", "partial", "no"]).default(""),
  goalNote: z.string().trim().max(500).default(""),
  mvp: z.string().max(60).default(""),
  games: z.array(GameZ).min(1).max(7),
});
export type SeriesIn = z.infer<typeof SeriesZ>;
export const Creds = z.object({
  name: z.string().trim().min(1).max(40),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8, "8 caractères minimum").max(200),
});

/** Objectif « champions à jouer cette semaine » (espace coach). Liste vide : objectif retiré. */
export const ChampGoalZ = z.object({
  pid: z.string().trim().min(1).max(40),
  /** Lundi de la semaine (AAAA-MM-JJ). */
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date AAAA-MM-JJ attendue")
    .refine((w) => new Date(w + "T00:00:00Z").getUTCDay() === 1, "la semaine commence un lundi"),
  /** Lundi 0 h chez le coach (ms) : la semaine compte à partir de ce moment, pendant 7 jours. */
  start: z.number().int().positive(),
  champs: z.array(z.object({
    c: z.string().trim().min(1).max(40),
    n: z.number().int().min(1, "au moins 1 game").max(30, "30 games au plus").default(5),
  })).max(8, "8 champions au plus"),
}).refine((g) => Math.abs(g.start - Date.parse(g.week + "T00:00:00Z")) <= 15 * 3600e3, { message: "début de semaine incohérent", path: ["start"] });
export type ChampGoalIn = z.infer<typeof ChampGoalZ>;

/**
 * Niveau d'un champion du pool (tier list) : S, A, B, C ou « eviter ».
 * Les anciens niveaux sont acceptés et convertis : confort → A, apprentissage → C (on écrit toujours les nouveaux).
 */
export const POOL_TIERS = ["S", "A", "B", "C", "eviter"] as const;
const OLD_TIERS: Record<string, (typeof POOL_TIERS)[number]> = { confort: "A", apprentissage: "C" };
export const PoolTierZ = z.preprocess((v) => (typeof v === "string" && OLD_TIERS[v]) || v, z.enum(POOL_TIERS));
export const PoolEntryZ = z.object({
  champ: z.string().trim().min(1).max(40),
  tier: PoolTierZ,
  note: z.string().trim().max(300).default(""),
});
export const PoolZ = z.array(PoolEntryZ).max(60);
export type PoolEntryIn = z.infer<typeof PoolEntryZ>;

/** Pool lu en base : niveaux convertis, entrées illisibles ignorées (jamais d'erreur à la lecture). */
export function readPool(raw: unknown): PoolEntryIn[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => { const r = PoolEntryZ.safeParse(x); return r.success ? [r.data] : []; });
}
