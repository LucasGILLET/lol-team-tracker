export const ROLES = ["Top", "Jungle", "Mid", "ADC", "Support"] as const;
export type Side = "Blue" | "Red";

export interface Player {
  id: string;
  name: string;
  role: string;
  riotId: string;
  active: boolean;
  /** Pool de champions en tier list (S, A, B, C, à éviter) ; l'ordre dans un niveau compte. */
  pool?: PoolEntry[];
  /** Tier list voulue par le coach pour ce joueur (même format que `pool`). */
  coachPool?: PoolEntry[];
  /** Comptes secondaires (Riot ID), additionnés dans la préparation et le pool réel. */
  alts?: string[];
  /** Icône d'invocateur (lue chez Riot à l'enregistrement de l'équipe). */
  icon?: number;
}

/**
 * Niveau d'un champion du pool : S signature, A confort, B jouable, C apprentissage, à éviter.
 * Les anciens niveaux (« confort », « apprentissage ») sont convertis à la lecture (lib/pool.ts, server/validation.ts).
 */
export type PoolTier = "S" | "A" | "B" | "C" | "eviter";
export interface PoolEntry { champ: string; tier: PoolTier; note?: string }

export interface Pick {
  pid: string;
  champ: string;
  k: number;
  d: number;
  a: number;
  cs: number;
  g: number;
  gd15?: number | null;
  gd25?: number | null;
  sk?: number | null;
  sd?: number | null;
  dmg?: number | null;
  /** Score de vision, wards posées, wards détruites, pinks (balises de contrôle) achetées. */
  vs?: number | null;
  wp?: number | null;
  wk?: number | null;
  cw?: number | null;
  /** Sorts d'invocateur (identifiants numériques Riot). */
  sp?: number[];
  /** Emplacement de la quête de rôle (item « Quête… » en cours ou « Récompense… » obtenue). */
  rq?: number | null;
  /** Runes : k = clé de voûte, p = arbre principal, s = arbre secondaire, l = les 6 runes. */
  ru?: { k?: number; p?: number; s?: number; l?: number[] };
  /** Skin joué (numéro du skin du champion, 0 = skin de base), lu par l'enregistrement en direct. */
  skin?: number | null;
  /** Niveau du champion en fin de partie. */
  lv?: number | null;
  /** Or total du joueur à chaque minute (répartition de l'or au fil de la game). */
  gf?: number[];
  /** Position sur la carte à chaque minute, à plat : x0, y0, x1, y1… (stats de placement). */
  pos?: number[];
  items?: number[];
  build?: { t: number; id: number }[];
}

/**
 * Événement du déroulé d'une partie. `us` : à l'avantage de notre équipe.
 * k = kill | dragon | baron | herald | grubs | atakhan | tower | inhib.
 * Kill : a = tueur, b = victime (champions). Dragon : sub = élément. Tourelle : sub = "VOIE|NIVEAU". Inhibiteur : sub = voie.
 */
export interface GameEvent { t: number; k: string; us: boolean; a?: string; b?: string; sub?: string; /** Kill : champions ayant l'assistance. */ as?: string[]; /** Kill : position sur la carte. */ x?: number; y?: number }

export interface Game {
  win: boolean;
  side: Side;
  dur: number;
  patch?: string;
  bo: string;
  bt: string;
  ep?: string;
  picks: Pick[];
  epicks: Pick[];
  lcuGameId?: number | null;
  events?: GameEvent[];
  /** MVP désigné par le coach : pid d'un de nos joueurs, ou « e:pid » pour son vis-à-vis. */
  mvp?: string;
  /** Draft dans l'ordre officiel (voir lib/draft.ts). */
  draft?: Draft | null;
  /** Revue : lien de la VOD et notes horodatées (en secondes depuis le début de la game). */
  review?: Review | null;
}

export interface Review { vod: string; notes: { t: number; txt: string }[] }

/** Draft d'une game : les 20 étapes (bans et picks) dans l'ordre officiel, côté bleu / rouge. */
export interface Draft {
  /** Champion choisi à chaque étape ("" si non renseigné). */
  s: string[];
  /** Lien de la draft (drafter.lol…), facultatif. */
  url?: string;
}

export interface Series {
  id: string;
  kind: "scrim" | "tournoi";
  date: string;
  opp: string;
  fmt: number;
  patch: string;
  side: Side;
  notes: string;
  comp: string;
  phase: string;
  /** Objectif d'entraînement du scrim (ex. « strong side top »). */
  goal?: string;
  /** MVP du BO désigné par le coach (même codage que Game.mvp). */
  mvp?: string;
  /** Bilan de l'objectif : atteint, en partie, non (vide : pas encore fait). */
  goalOk?: "" | "yes" | "partial" | "no";
  goalNote?: string;
  games: Game[];
}

/** Scrim ou match planifié (avant d'être joué). */
export interface Planned {
  id: string;
  kind: "scrim" | "tournoi";
  date: string;
  time: string;
  opp: string;
  opgg: string;
  fmt: number;
  comp: string;
  phase: string;
  notes: string;
  /** Objectif d'entraînement (ex. « strong side top »). */
  goal: string;
}

/** Objectif du moment fixé par le coach, pour l'équipe ou un joueur. */
export interface Objective {
  id: string;
  /** « team » pour l'équipe, sinon l'id du joueur. */
  target: string;
  text: string;
  status: "active" | "done" | "dropped";
  /** AAAA-MM-JJ */
  createdAt: string;
  closedAt: string;
}

/**
 * Objectif « champions à jouer cette semaine » fixé par le coach à un joueur : pour chaque champion, le nombre de games
 * à atteindre du lundi au dimanche (parties classées et normales, tous ses comptes Riot).
 */
export interface ChampGoal {
  pid: string;
  /** Lundi de la semaine (AAAA-MM-JJ). */
  week: string;
  /** Lundi 0 h (ms) : la semaine compte à partir de là, pendant 7 jours. */
  start: number;
  champs: { c: string; n: number }[];
}

/** Ce que le coach considère comme « en forme », « en difficulté » ou « inactif » (parties classées). */
export interface FormCfg {
  /** Nombre de dernières parties regardées. */
  n: number;
  /** En dessous, pas assez de parties pour juger la série. */
  minGames: number;
  /** En forme à partir de ce nombre de victoires sur les n parties. */
  goodW: number;
  /** En difficulté à ce nombre de victoires ou moins. */
  badW: number;
  /** En forme si au moins ce nombre de LP gagnés en 7 jours (0 : ne compte pas). */
  goodLp: number;
  /** En difficulté si au moins ce nombre de LP perdus en 7 jours (0 : ne compte pas). */
  badLp: number;
  /** Inactif après ce nombre de jours sans partie classée. */
  idleDays: number;
}

export interface TeamState {
  team: string;
  /** Région op.gg (euw, na, kr…). */
  region?: string;
  /** Version du logo de l'équipe (0 = pas de logo) ; image servie par /api/logo?v=… */
  logo?: number;
  players: Player[];
  avail: Record<string, Record<string, number>>;
  /** Staff (coachs et admins sans joueur lié) : leurs dispos sont à part, hors du compte des joueurs. */
  staff?: StaffMember[];
  /** Dispos du staff par id de compte, même format que `avail`. */
  staffAvail?: Record<string, Record<string, number>>;
  scrims: Series[];
  tournois: Series[];
  planned: Planned[];
  objectives?: Objective[];
  champGoals?: ChampGoal[];
  formCfg?: FormCfg;
}

export type MemberRole = "player" | "coach" | "admin";

export interface StaffMember {
  /** Id du compte */
  id: string;
  name: string;
  role: MemberRole;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  role: MemberRole;
  playerId: string | null;
}

export type Tab = "home" | "planning" | "scrims" | "tournois" | "stats" | "notes" | "coach" | "import" | "admin";
