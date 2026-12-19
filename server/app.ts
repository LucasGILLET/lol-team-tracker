/**
 * API de l'application (une seule Netlify Function, routée ici).
 * Rôles : player < coach < admin. Chaque route déclare le rôle minimum requis.
 */
import { z } from "zod";
import { db, type Stmt } from "./db";
import { Budget, cachePrune, checkRiotId, playerStep, RiotError, weekGames, type Profile, type WeekLite } from "./riot";
import { proMeta } from "./meta";
import { enqueue, kickWorker, lockState, noteOrigin, queueAll, queueState, readStat, type QueueRow } from "./worker";
import { DISCORD_RE, discordLine, postDiscord } from "./discord";
import { ChampGoalZ, Creds, PoolZ, readPool, RoleZ, SeriesZ, type SeriesIn } from "./validation";
import { isAvailKey } from "../src/lib/slots";
import {
  atLeast, checkPassword, clearCookie, currentMember, hashPassword, sessionCookie,
  type Member, type Role,
} from "./auth";

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

async function body<T>(req: Request, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
  // Exiger du JSON bloque les envois de formulaires inter-sites (protection CSRF avec SameSite=Lax).
  if (!(req.headers.get("content-type") || "").includes("application/json")) throw new HttpError(415, "JSON attendu");
  let raw: unknown;
  try { raw = await req.json(); } catch { throw new HttpError(400, "JSON invalide"); }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const msg = r.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "corps"} : ${i.message}`).join(" ; ");
    throw new HttpError(400, "Données invalides — " + msg);
  }
  return r.data;
}

const randomToken = () => {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Buffer.from(b).toString("base64url");
};

// ------------------------------------------------------------------ helpers métier
function seriesStmts(s: SeriesIn, id: string, by: string): Stmt[] {
  const st: Stmt[] = [[
    `insert into series (id, kind, date, opp, fmt, patch, side, notes, comp, phase, goal, mvp, goal_ok, goal_note, updated_at, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$12,$13,$14,$15, now(), $11)
     on conflict (id) do update set kind=$2, date=$3, opp=$4, fmt=$5, patch=$6, side=$7, notes=$8, comp=$9, phase=$10,
       goal=$12, mvp=$13, goal_ok=$14, goal_note=$15, updated_at=now(), updated_by=$11`,
    [id, s.kind, s.date, s.opp, s.fmt, s.patch, s.side, s.notes, s.kind === "tournoi" ? s.comp : "", s.kind === "tournoi" ? s.phase : "", by, s.goal, s.mvp,
     s.goalOk, s.goalNote],
  ], ["delete from games where series_id = $1", [id]]];
  s.games.forEach((g, i) => st.push([
    `insert into games (series_id, idx, lcu_game_id, win, side, dur, patch, bo, bt, picks, epicks, events, mvp, draft, review)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14::jsonb,$15::jsonb)`,
    [id, i, g.lcuGameId ?? null, g.win, g.side, g.dur, g.patch, g.bo, g.bt, JSON.stringify(g.picks), JSON.stringify(g.epicks), JSON.stringify(g.events), g.mvp,
     g.draft && g.draft.s.some(Boolean) ? JSON.stringify(g.draft) : null,
     g.review && (g.review.vod || g.review.notes.length) ? JSON.stringify({ ...g.review, notes: [...g.review.notes].sort((a, b) => a.t - b.t) }) : null],
  ]));
  return st;
}

async function lcuConflicts(series: SeriesIn[], ownIds: (string | undefined)[]): Promise<string[]> {
  const ids = series.flatMap((s) => s.games.map((g) => g.lcuGameId).filter((x): x is number => !!x));
  if (new Set(ids).size !== ids.length) throw new HttpError(409, "La même partie apparaît deux fois dans l'import.");
  if (!ids.length) return [];
  const rows = await (await db()).query<{ lcu_game_id: string; series_id: string; opp: string; date: string }>(
    `select g.lcu_game_id::text, g.series_id, s.opp, s.date from games g join series s on s.id = g.series_id
     where g.lcu_game_id = any($1::bigint[])`, [ids]);
  const own = new Set(ownIds.filter(Boolean));
  return rows.filter((r) => !own.has(r.series_id)).map((r) => `${r.lcu_game_id} (déjà dans la série contre ${r.opp} du ${r.date})`);
}

/** Séries avec leurs games, telles que l'app les lit (toutes, ou une seule après un enregistrement). */
async function loadSeries(id?: string) {
  const q = (await db()).query;
  const series = await q<{ id: string; kind: string } & Record<string, string | number>>(
    `select id, kind, date, opp, fmt, patch, side, notes, comp, phase, goal, mvp, goal_ok as "goalOk", goal_note as "goalNote"
     from series ${id ? "where id = $1" : ""} order by date, updated_at`, id ? [id] : []);
  const games = await q<Record<string, unknown>>(
    `select series_id, lcu_game_id::text as lcu, win, side, dur, patch, bo, bt, picks, epicks, events, mvp, draft, review
     from games ${id ? "where series_id = $1" : ""} order by series_id, idx`, id ? [id] : []);
  const byS = new Map<string, unknown[]>();
  games.forEach((g) => {
    const ep = ((g.epicks as { champ?: string }[]) || []).map((e) => e.champ).filter(Boolean).join(", ");
    const list = byS.get(g.series_id as string) || [];
    list.push({ win: g.win, side: g.side, dur: g.dur, patch: g.patch, bo: g.bo, bt: g.bt, ep,
      picks: g.picks, epicks: g.epicks, lcuGameId: g.lcu ? Number(g.lcu) : null, events: g.events || [], mvp: g.mvp || "", draft: g.draft || null,
      ...(g.review ? { review: g.review } : {}) });
    byS.set(g.series_id as string, list);
  });
  return series.map((s) => ({ ...s, games: byS.get(s.id as string) || [] }));
}

async function loadState() {
  const q = (await db()).query;
  const [team] = await q<{ name: string; region: string; logo_v: number; has_logo: boolean; form_cfg: Record<string, number> | null }>(
    "select name, region, logo_v, logo <> '' as has_logo, form_cfg from team where id = 1");
  const players = await q<{ id: string; name: string; role: string; riot_id: string | null; active: boolean; pool: unknown[]; coach_pool: unknown[]; alts: string[]; icon: number | null }>(
    "select id, name, role, riot_id, active, pool, coach_pool, alts, icon from players order by sort, id");
  // Dispos : la semaine type (« 1-2030 ») et les dates précises (« 2026-12-01-2030 ») à partir de 14 jours en arrière.
  const av = await q<{ player_id: string; slot: string; status: number }>(
    `select player_id, slot, status from availability
     where slot not like '____-__-__-%' or slot >= to_char(now() - interval '14 days', 'YYYY-MM-DD')`);
  const shaped = await loadSeries();
  const avail: Record<string, Record<string, number>> = {};
  // Les anciennes clés (créneaux numérotés 0 à 2, d'autres horaires) ne sont pas envoyées ; elles sont effacées
  // à la prochaine modification des dispos du joueur.
  av.forEach((r) => { if (isAvailKey(r.slot)) (avail[r.player_id] ||= {})[r.slot] = r.status; });
  // Staff (coachs et admins sans joueur lié) et leurs dispos, même format que celles des joueurs.
  const staff = await q<{ id: string; name: string; role: string }>(
    `select id, name, role from members where role in ('coach', 'admin') and player_id is null order by created_at`);
  const sav = await q<{ member_id: string; slot: string; status: number }>(
    `select member_id, slot, status from staff_availability
     where slot not like '____-__-__-%' or slot >= to_char(now() - interval '14 days', 'YYYY-MM-DD')`);
  const staffAvail: Record<string, Record<string, number>> = {};
  // Un compte passé joueur (ou lié à un joueur) garde ses dispos de staff en base, mais elles ne sont plus envoyées.
  const isStaff = new Set(staff.map((m) => m.id));
  sav.forEach((r) => { if (isStaff.has(r.member_id) && isAvailKey(r.slot)) (staffAvail[r.member_id] ||= {})[r.slot] = r.status; });
  // Planifiés : à venir et des 30 derniers jours (pour relier un résultat à son créneau).
  const planned = await q<Record<string, string | number>>(
    `select id, kind, date, time, opp, opgg, fmt, comp, phase, notes, goal from planned
     where date >= to_char(now() - interval '30 days', 'YYYY-MM-DD') order by date, time`);
  // Objectifs : en cours, et ceux fermés depuis moins de 60 jours (historique récent).
  const objectives = await q<Record<string, string>>(
    `select id, target, text, status, to_char(created_at, 'YYYY-MM-DD') as "createdAt", coalesce(to_char(closed_at, 'YYYY-MM-DD'), '') as "closedAt"
     from objectives where status = 'active' or closed_at > now() - interval '60 days' order by created_at`);
  // Champions de la semaine : objectifs des deux dernières semaines (l'appli garde celui de la semaine en cours).
  const champGoals = await q<{ pid: string; week: string; start: string; champs: { c: string; n: number }[] }>(
    `select player_id as pid, week, start_ms::text as start, champs from champ_goals
     where start_ms > (extract(epoch from now()) * 1000)::bigint - 14 * 86400000 order by week`);
  return {
    team: team?.name || "Mon équipe",
    region: team?.region || "euw",
    // Version du logo (0 = pas de logo) ; l'image elle-même est servie par /api/logo.
    logo: team?.has_logo ? team.logo_v || 1 : 0,
    players: players.map((p) => ({
      id: p.id, name: p.name, role: p.role, riotId: p.riot_id || "", active: p.active, pool: readPool(p.pool), coachPool: readPool(p.coach_pool),
      alts: p.alts || [], ...(p.icon != null ? { icon: p.icon } : {}),
    })),
    avail,
    staff,
    staffAvail,
    scrims: shaped.filter((s) => s.kind === "scrim"),
    tournois: shaped.filter((s) => s.kind === "tournoi"),
    planned,
    objectives,
    champGoals: champGoals.map((g) => ({ ...g, start: Number(g.start) })),
    ...(team?.form_cfg ? { formCfg: team.form_cfg } : {}),
  };
}

const publicMember = (m: Member) => ({ id: m.id, name: m.name, email: m.email, role: m.role, playerId: m.player_id });

// ------------------------------------------------------------------ routes
type Ctx = { req: Request; p: Record<string, string>; me: Member };
type PubCtx = { req: Request; p: Record<string, string>; me: Member | null };
type Route = { method: string; re: RegExp; keys: string[]; role: Role | null; h: (c: Ctx) => Promise<Response> };
const routes: Route[] = [];
function route(method: string, path: string, role: Role | null, h: (c: Ctx) => Promise<Response>) {
  const keys: string[] = [];
  const re = new RegExp("^" + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
  routes.push({ method, re, keys, role, h });
}
const pub = (method: string, path: string, h: (c: PubCtx) => Promise<Response>) =>
  route(method, path, null, h as (c: Ctx) => Promise<Response>);

// --- session
pub("GET", "/api/session", async ({ me }) => {
  const [{ n }] = await (await db()).query<{ n: number }>("select count(*)::int as n from members");
  return json({ me: me ? publicMember(me) : null, setupNeeded: n === 0 });
});

pub("POST", "/api/setup", async ({ req }) => {
  const c = await body(req, Creds);
  const d = await db();
  const [{ n }] = await d.query<{ n: number }>("select count(*)::int as n from members");
  if (n > 0) throw new HttpError(409, "Le compte administrateur existe déjà.");
  const [m] = await d.query<Member>(
    "insert into members (email, name, password_hash, role) values ($1,$2,$3,'admin') returning id, email, name, role, player_id",
    [c.email, c.name, await hashPassword(c.password)]);
  return json({ me: publicMember(m) }, 201, { "set-cookie": await sessionCookie(m.id, 0, req) });
});

// Limite anti-robot : 8 échecs sur un même email, ou 30 depuis une même adresse IP, en 15 minutes.
const LOGIN_WINDOW = "15 minutes", MAX_PER_EMAIL = 8, MAX_PER_IP = 30;
const clientIp = (req: Request) =>
  (req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);

pub("POST", "/api/login", async ({ req }) => {
  const c = await body(req, z.object({ email: z.string().trim().toLowerCase().max(120), password: z.string().max(200) }));
  const d = await db();
  const ip = clientIp(req);
  await d.query(`delete from login_failures where at < now() - interval '${LOGIN_WINDOW}'`);
  const [{ e, i }] = await d.query<{ e: number; i: number }>(
    `select count(*) filter (where email = $1)::int as e, count(*) filter (where ip = $2 and $2 <> '')::int as i
     from login_failures where at > now() - interval '${LOGIN_WINDOW}'`, [c.email, ip]);
  if (e >= MAX_PER_EMAIL || i >= MAX_PER_IP) {
    throw new HttpError(429, "Trop d’essais ratés : réessaie dans 15 minutes (ou demande un lien de réinitialisation à un admin).");
  }
  const rows = await d.query<Member & { password_hash: string; session_version: number }>(
    "select id, email, name, role, player_id, password_hash, session_version from members where email = $1", [c.email]);
  const m = rows[0];
  if (!m || !(await checkPassword(c.password, m.password_hash))) {
    await d.query("insert into login_failures (email, ip) values ($1, $2)", [c.email, ip]);
    throw new HttpError(401, "Email ou mot de passe incorrect.");
  }
  await d.query("delete from login_failures where email = $1", [c.email]);
  return json({ me: publicMember(m) }, 200, { "set-cookie": await sessionCookie(m.id, m.session_version, req) });
});

pub("POST", "/api/logout", async () => json({ ok: true }, 200, { "set-cookie": clearCookie() }));

route("PUT", "/api/me/password", "player", async ({ req, me }) => {
  const c = await body(req, z.object({ current: z.string(), next: z.string().min(8, "8 caractères minimum").max(200) }));
  const d = await db();
  const [row] = await d.query<{ password_hash: string }>("select password_hash from members where id = $1", [me.id]);
  if (!(await checkPassword(c.current, row.password_hash))) throw new HttpError(400, "Mot de passe actuel incorrect.");
  // Nouvelle version de session : les autres appareils connectés sont déconnectés, celui-ci reste connecté.
  const [{ session_version: sv }] = await d.query<{ session_version: number }>(
    "update members set password_hash = $1, session_version = session_version + 1 where id = $2 returning session_version",
    [await hashPassword(c.next), me.id]);
  return json({ ok: true }, 200, { "set-cookie": await sessionCookie(me.id, sv, req) });
});

// --- invitations
pub("GET", "/api/invites/:token", async ({ p }) => {
  const rows = await (await db()).query<{ role: Role; player: string | null }>(
    `select i.role, pl.name as player from invites i left join players pl on pl.id = i.player_id
     where i.token = $1 and i.used_at is null and i.expires_at > now()`, [p.token]);
  if (!rows[0]) throw new HttpError(404, "Invitation invalide ou expirée.");
  return json(rows[0]);
});

pub("POST", "/api/invites/:token/accept", async ({ req, p }) => {
  const c = await body(req, Creds);
  const d = await db();
  const [inv] = await d.query<{ role: Role; player_id: string | null }>(
    "select role, player_id from invites where token = $1 and used_at is null and expires_at > now()", [p.token]);
  if (!inv) throw new HttpError(404, "Invitation invalide ou expirée.");
  const exists = await d.query("select 1 from members where email = $1", [c.email]);
  if (exists.length) throw new HttpError(409, "Un compte existe déjà avec cet email.");
  const hash = await hashPassword(c.password);
  await d.tx([
    ["update invites set used_at = now() where token = $1", [p.token]],
    ["insert into members (email, name, password_hash, role, player_id) values ($1,$2,$3,$4,$5)", [c.email, c.name, hash, inv.role, inv.player_id]],
  ]);
  const [m] = await d.query<Member>("select id, email, name, role, player_id from members where email = $1", [c.email]);
  return json({ me: publicMember(m) }, 201, { "set-cookie": await sessionCookie(m.id, 0, req) });
});

// --- réinitialisation du mot de passe (lien créé par un admin, valable 48 h, à usage unique)
route("POST", "/api/members/:id/reset", "admin", async ({ p, me }) => {
  const d = await db();
  const [m] = await d.query<{ id: string }>("select id from members where id = $1", [p.id]);
  if (!m) throw new HttpError(404, "Membre introuvable.");
  const token = randomToken();
  await d.tx([
    ["delete from password_resets where member_id = $1 and used_at is null", [p.id]],
    ["insert into password_resets (token, member_id, created_by, expires_at) values ($1,$2,$3, now() + interval '48 hours')", [token, p.id, me.id]],
  ]);
  return json({ token }, 201);
});

pub("GET", "/api/reset/:token", async ({ p }) => {
  const rows = await (await db()).query<{ name: string }>(
    `select m.name from password_resets r join members m on m.id = r.member_id
     where r.token = $1 and r.used_at is null and r.expires_at > now()`, [p.token]);
  if (!rows[0]) throw new HttpError(404, "Lien invalide ou expiré. Demande un nouveau lien à un admin.");
  return json(rows[0]);
});

pub("POST", "/api/reset/:token", async ({ req, p }) => {
  const c = await body(req, z.object({ password: z.string().min(8, "8 caractères minimum").max(200) }));
  const d = await db();
  const [r] = await d.query<{ member_id: string }>(
    "select member_id from password_resets where token = $1 and used_at is null and expires_at > now()", [p.token]);
  if (!r) throw new HttpError(404, "Lien invalide ou expiré. Demande un nouveau lien à un admin.");
  const hash = await hashPassword(c.password);
  await d.tx([
    ["update password_resets set used_at = now() where token = $1", [p.token]],
    // Les sessions ouvertes avant la réinitialisation sont invalidées.
    ["update members set password_hash = $1, session_version = session_version + 1 where id = $2", [hash, r.member_id]],
  ]);
  const [m] = await d.query<Member & { session_version: number }>(
    "select id, email, name, role, player_id, session_version from members where id = $1", [r.member_id]);
  return json({ me: publicMember(m) }, 200, { "set-cookie": await sessionCookie(m.id, m.session_version, req) });
});

// --- données de l'équipe
route("GET", "/api/state", "player", async () => json(await loadState()));

route("PUT", "/api/series", "coach", async ({ req, me }) => {
  const s = await body(req, SeriesZ);
  const id = s.id || crypto.randomUUID();
  const dup = await lcuConflicts([s], [id]);
  if (dup.length) throw new HttpError(409, "Parties déjà importées : " + dup.join(", "));
  await (await db()).tx(seriesStmts(s, id, me.id));
  // La série telle qu'enregistrée : l'app la remplace dans sa liste sans tout recharger.
  return json({ id, series: (await loadSeries(id))[0] });
});

route("DELETE", "/api/series/:id", "coach", async ({ p }) => {
  await (await db()).query("delete from series where id = $1", [p.id]);
  return json({ ok: true });
});

route("POST", "/api/import", "coach", async ({ req, me }) => {
  const { series } = await body(req, z.object({ series: z.array(SeriesZ).min(1).max(30) }));
  const dup = await lcuConflicts(series, []);
  if (dup.length) throw new HttpError(409, "Parties déjà importées : " + dup.join(", "));
  const ids = series.map(() => crypto.randomUUID());
  await (await db()).tx(series.flatMap((s, i) => seriesStmts(s, ids[i], me.id)));
  await postDiscord(series.map((s, i) => discordLine(s, ids[i], new URL(req.url).origin)));
  return json({ ids });
});

route("GET", "/api/team/discord", "admin", async () => {
  const [r] = await (await db()).query<{ h: string }>("select discord_webhook as h from team where id = 1");
  return json({ webhook: r?.h || "" });
});

route("PUT", "/api/team/discord", "admin", async ({ req }) => {
  const { webhook, test } = await body(req, z.object({
    webhook: z.string().trim().max(300).refine((v) => v === "" || DISCORD_RE.test(v), "Lien de webhook Discord attendu (https://discord.com/api/webhooks/…)."),
    test: z.boolean().default(false),
  }));
  if (test && webhook) {
    const err = await postDiscord(["✅ Le site de l’équipe est relié à ce salon : les scrims importés y seront résumés."], webhook);
    if (err) throw new HttpError(502, err);
  }
  await (await db()).query("update team set discord_webhook = $1 where id = 1", [webhook]);
  return json({ ok: true });
});

// --- espace coach : objectifs du moment et réglages de forme
route("PUT", "/api/objectives", "coach", async ({ req, me }) => {
  const c = await body(req, z.object({
    id: z.string().max(60).optional(),
    target: z.string().trim().min(1).max(40),
    text: z.string().trim().min(1, "objectif vide").max(300),
    status: z.enum(["active", "done", "dropped"]).default("active"),
  }));
  const d = await db();
  if (c.target !== "team" && !(await d.query("select 1 from players where id = $1", [c.target])).length) throw new HttpError(400, "Joueur inconnu.");
  const id = c.id || crypto.randomUUID();
  await d.query(
    `insert into objectives (id, target, text, status, created_by, closed_at) values ($1,$2,$3,$4,$5, case when $4 = 'active' then null else now() end)
     on conflict (id) do update set target = $2, text = $3, status = $4,
       closed_at = case when $4 = 'active' then null when objectives.status = 'active' then now() else objectives.closed_at end`,
    [id, c.target, c.text, c.status, me.id]);
  return json({ id });
});

route("DELETE", "/api/objectives/:id", "coach", async ({ p }) => {
  await (await db()).query("delete from objectives where id = $1", [p.id]);
  return json({ ok: true });
});

// Objectif « champions à jouer cette semaine » d'un joueur (staff seulement). Liste vide : objectif retiré.
route("PUT", "/api/champ-goals", "coach", async ({ req, me }) => {
  const c = await body(req, ChampGoalZ);
  const d = await db();
  if (!(await d.query("select 1 from players where id = $1", [c.pid])).length) throw new HttpError(400, "Joueur inconnu.");
  const seen = new Set<string>();
  const champs = c.champs.filter((x) => { const k = x.c.toLowerCase().replace(/[^a-z0-9]/g, ""); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  if (!champs.length) await d.query("delete from champ_goals where player_id = $1 and week = $2", [c.pid, c.week]);
  else await d.query(
    `insert into champ_goals (player_id, week, start_ms, champs, created_by) values ($1,$2,$3,$4::jsonb,$5)
     on conflict (player_id, week) do update set start_ms = $3, champs = $4::jsonb, updated_at = now()`,
    [c.pid, c.week, c.start, JSON.stringify(champs), me.id]);
  return json({ ok: true, champs });
});

/**
 * Parties de la semaine des joueurs qui ont un objectif champions en cours : classées ET normales, sur tous leurs comptes.
 * Lecture légère et à part (voir weekGames) : rien de tout ça ne va dans les profils ni les stats.
 * Chaque appel avance tant qu'il a du temps et du quota ; `pending` : appeler de nouveau (après `wait` s) pour la suite.
 * ?refresh=1 : relire chez Riot les listes lues il y a plus d'une minute (au lieu de 30).
 */
route("GET", "/api/champ-goals/progress", "player", async ({ req }) => {
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  const d = await db();
  const now = Date.now();
  const rows = await d.query<{ pid: string; start: string; riot_id: string | null; alts: string[] | null }>(
    `select g.player_id as pid, g.start_ms::text as start, p.riot_id, p.alts from champ_goals g join players p on p.id = g.player_id
     where p.active and g.start_ms <= $1 and g.start_ms + 7 * 86400000 > $1 and jsonb_array_length(g.champs) > 0`, [now]);
  const region = await teamRegion();
  let b = new Budget(process.env.RIOT_API_KEY ? now + 6000 : 0);
  const games: Record<string, (WeekLite & { acc: string })[]> = {};
  let pending = false, error: string | undefined, readAt = now;
  for (const r of rows) {
    const accts = r.riot_id ? [...new Set([r.riot_id, ...(r.alts || [])])] : [];
    const out = (games[r.pid] = [] as (WeekLite & { acc: string })[]);
    for (const acc of accts) {
      let w;
      try { w = await weekGames(acc, region, b, Number(r.start), refresh); }
      catch (e) {
        // Clé refusée ou Riot en panne : on continue avec ce qui est en base.
        error ||= e instanceof RiotError ? e.message : "Riot ne répond pas.";
        b = new Budget(0);
        w = await weekGames(acc, region, b, Number(r.start));
      }
      if (!w.fresh) pending = true;
      if (w.at) readAt = Math.min(readAt, w.at);
      out.push(...w.games.map((g) => ({ ...g, acc })));
    }
  }
  return json({ games, pending: pending && !error && !!process.env.RIOT_API_KEY, wait: b.wait, at: readAt, ...(error ? { error } : {}) });
});

route("PUT", "/api/team/form", "coach", async ({ req }) => {
  const n = (max: number) => z.number().int().min(0).max(max);
  const c = await body(req, z.object({ n: n(20).min(3), minGames: n(20), goodW: n(20), badW: n(20), goodLp: n(500), badLp: n(500), idleDays: n(60).min(1) }));
  if (c.goodW <= c.badW) throw new HttpError(400, "Le seuil « en forme » doit être au-dessus du seuil « en difficulté ».");
  if (c.goodW > c.n || c.minGames > c.n) throw new HttpError(400, "Les seuils ne peuvent pas dépasser le nombre de parties regardées.");
  await (await db()).query("update team set form_cfg = $1 where id = 1", [JSON.stringify(c)]);
  return json({ ok: true });
});

// --- notes : visibilité et droits vérifiés ici (une note privée ne quitte jamais le serveur pour un autre que son auteur)
type NoteRow = { id: string; author: string | null; body: string; vis: string; shared: string[]; links: Record<string, unknown>; tags: string[];
  status: string; created_at: string; updated_at: string; author_name: string | null; author_role: string | null };
const isStaff = (me: Member) => atLeast(me, "coach");
/** Peut lire : l'auteur ; le staff pour tout sauf le privé ; un joueur pour « équipe » et les notes partagées avec lui. */
const canRead = (me: Member, n: Pick<NoteRow, "author" | "vis" | "shared">) =>
  n.author === me.id || (n.vis !== "private" && (isStaff(me) || n.vis === "team" || (n.vis === "players" && !!me.player_id && n.shared.includes(me.player_id))));
/** Peut modifier : l'auteur ; le staff pour une note qui n'est pas privée. */
const canEdit = (me: Member, n: Pick<NoteRow, "author" | "vis">) => n.author === me.id || (n.vis !== "private" && isStaff(me));
const noteOut = (me: Member, n: NoteRow) => ({
  id: n.id, body: n.body, vis: n.vis, shared: n.shared, links: n.links, tags: n.tags, status: n.status,
  author: n.author, authorName: n.author_name || "Ancien membre", authorStaff: n.author_role === "coach" || n.author_role === "admin",
  createdAt: new Date(n.created_at).toISOString(), updatedAt: new Date(n.updated_at).toISOString(),
  mine: n.author === me.id, canEdit: canEdit(me, n),
});
const NOTE_SEL = `select n.*, m.name as author_name, m.role as author_role from notes n left join members m on m.id = n.author`;

route("GET", "/api/notes", "player", async ({ me }) => {
  const rows = await (await db()).query<NoteRow>(
    `${NOTE_SEL} where n.author = $1 or (n.vis <> 'private' and ($2 or n.vis = 'team' or (n.vis = 'players' and $3::text is not null and n.shared ? $3::text)))
     order by n.created_at desc limit 2000`, [me.id, isStaff(me), me.player_id]);
  return json({ notes: rows.map((n) => noteOut(me, n)) });
});

const NoteZ = z.object({
  id: z.string().max(60).optional(),
  body: z.string().trim().min(1, "La note est vide.").max(5000),
  vis: z.enum(["private", "staff", "team", "players"]),
  shared: z.array(z.string().max(40)).max(20).default([]),
  links: z.object({
    series: z.string().max(80).optional(),
    game: z.number().int().min(0).max(9).optional(),
    at: z.number().int().min(0).max(36000).optional(),
    planned: z.string().max(80).optional(),
    player: z.string().max(40).optional(),
  }).default({}),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  status: z.enum(["", "todo", "seen", "done"]).default(""),
});

route("PUT", "/api/notes", "player", async ({ req, me }) => {
  const c = await body(req, NoteZ);
  const d = await db();
  const players = new Set((await d.query<{ id: string }>("select id from players")).map((r) => r.id));
  const shared = c.vis === "players" ? [...new Set(c.shared)].filter((p) => players.has(p)) : [];
  if (c.vis === "players" && !shared.length) throw new HttpError(400, "Choisis au moins un joueur avec qui partager la note.");
  const links = { ...c.links };
  if (links.player && !players.has(links.player)) delete links.player;
  if (!links.series) { delete links.game; delete links.at; }
  const tags = [...new Set(c.tags.map((t) => t.toLowerCase()))];
  // L'état « à revoir en équipe » est un outil du staff.
  let status = isStaff(me) ? c.status : "";
  let id = c.id;
  if (id) {
    const [old] = await d.query<NoteRow>("select * from notes where id = $1", [id]);
    if (!old || !canRead(me, old)) throw new HttpError(404, "Note introuvable.");
    if (!canEdit(me, old)) throw new HttpError(403, "Tu ne peux pas modifier cette note.");
    // Une note du staff rendue privée par quelqu'un d'autre que son auteur disparaîtrait pour lui-même.
    if (old.author !== me.id && c.vis === "private") throw new HttpError(400, "Seul l'auteur peut rendre une note privée.");
    if (!isStaff(me)) status = old.status as typeof status;
    await d.query(`update notes set body = $2, vis = $3, shared = $4, links = $5, tags = $6, status = $7, updated_at = now() where id = $1`,
      [id, c.body, c.vis, JSON.stringify(shared), JSON.stringify(links), JSON.stringify(tags), status]);
  } else {
    id = crypto.randomUUID();
    await d.query(`insert into notes (id, author, body, vis, shared, links, tags, status) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, me.id, c.body, c.vis, JSON.stringify(shared), JSON.stringify(links), JSON.stringify(tags), status]);
  }
  const [n] = await d.query<NoteRow>(`${NOTE_SEL} where n.id = $1`, [id]);
  return json({ note: noteOut(me, n) });
});

route("DELETE", "/api/notes/:id", "player", async ({ p, me }) => {
  const d = await db();
  const [old] = await d.query<NoteRow>("select * from notes where id = $1", [p.id]);
  if (!old || !canRead(me, old)) throw new HttpError(404, "Note introuvable.");
  if (!canEdit(me, old)) throw new HttpError(403, "Tu ne peux pas supprimer cette note.");
  await d.query("delete from notes where id = $1", [p.id]);
  return json({ ok: true });
});

// --- préparation d'un scrim : profil récent des joueurs (API Riot), par étapes
route("POST", "/api/prep/step", "player", async ({ req }) => {
  const c = await body(req, z.object({
    players: z.array(z.string().trim().min(3).max(40)).min(1).max(10),
    region: z.enum(["euw", "eune", "na", "kr", "br", "lan", "las", "oce", "tr", "ru", "jp", "me", "sg", "tw", "vn"]).optional(),
    depth: z.enum(["fast", "full"]).optional(),
    /** Bouton « Mettre à jour » : relire chez Riot ce qui a été lu avant ce moment (ms). */
    since: z.number().int().positive().optional(),
    /** Seulement ce qui est déjà en base (les lectures chez Riot se font en arrière-plan). */
    cached: z.boolean().optional(),
  }));
  const region = c.region || (await (await db()).query<{ region: string }>("select region from team where id = 1"))[0]?.region || "euw";
  if (Math.random() < 0.05) await cachePrune();
  const b = new Budget(c.cached ? 0 : Date.now() + 6000);
  const profiles: Record<string, Profile> = {};
  let have = 0, need = 0;
  try {
    for (const id of [...new Set(c.players)]) {
      const since = updateSince(c.since);
      const r = await playerStep(id, region, b, c.depth || "fast", since);
      if (r.done) profiles[id] = r.profile;
      else { have += r.have; need += r.need; }
    }
    // Mise à jour demandée : l'icône des joueurs de l'équipe concernés est relue aussi.
    if (c.since && b.ok) await refreshIcons(region, Object.keys(profiles), updateSince(c.since));
  } catch (e) {
    if (e instanceof RiotError) throw new HttpError(e.status, e.message);
    throw e;
  }
  return json({ profiles, wait: b.wait, have, need });
});

/**
 * « Mettre à jour » : relire ce qui a été lu avant ce moment. L'heure envoyée par l'appareil peut être en avance
 * sur celle du serveur (horloge du téléphone) : avant, la demande était alors ignorée et rien n'était relu.
 * On prend la plus ancienne des deux heures.
 */
const updateSince = (t?: number) => (t ? Math.min(t, Date.now()) : undefined);

// --- lectures Riot en arrière-plan : demandées ici, faites par le serveur même l'appli fermée
const RegionZ = z.enum(["euw", "eune", "na", "kr", "br", "lan", "las", "oce", "tr", "ru", "jp", "me", "sg", "tw", "vn"]);
const teamRegion = async () => (await (await db()).query<{ region: string }>("select region from team where id = 1"))[0]?.region || "euw";
const queueView = (rows: QueueRow[]) => rows.map((r) => ({ id: r.riot_id, done: !!r.done_at, have: r.have, need: r.need, err: r.err || undefined, ahead: r.done_at ? undefined : r.ahead }));

route("POST", "/api/riot/queue", "player", async ({ req }) => {
  const c = await body(req, z.object({
    players: z.array(z.string().trim().min(3).max(40)).min(1).max(15),
    region: RegionZ.optional(),
    depth: z.enum(["fast", "full"]).default("full"),
    since: z.number().int().positive().optional(),
  }));
  if (!process.env.RIOT_API_KEY) throw new HttpError(503, "Clé Riot absente : ajoute RIOT_API_KEY dans les réglages du serveur.");
  const region = c.region || await teamRegion();
  const since = updateSince(c.since);
  await enqueue(c.players, region, c.depth, since);
  // Mise à jour demandée : l'icône des joueurs de l'équipe concernés est relue tout de suite.
  if (since) await refreshIcons(region, c.players, since);
  await kickWorker();
  return json({ state: queueView(await queueState(c.players, region)), running: (await lockState()).held });
});

route("GET", "/api/riot/queue", "player", async ({ req }) => {
  const url = new URL(req.url);
  const ids = (url.searchParams.get("ids") || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 15);
  const region = RegionZ.safeParse(url.searchParams.get("region")).data || await teamRegion();
  const state = await queueState(ids, region);
  // Rien n'avance depuis un moment (travailleur arrêté) : on le relance.
  if (state.some((r) => !r.done_at)) await kickWorker();
  return json({ state: queueView(state), running: (await lockState()).held });
});

// État des lectures Riot (page Admin) : clé, travailleur, file d'attente et dernières erreurs.
route("GET", "/api/riot/status", "coach", async () => {
  const [kick, run, daily, riot, lock, queue] = await Promise.all([readStat("kick"), readStat("run"), readStat("daily"), readStat("riot"), lockState(), queueAll()]);
  return json({
    key: !!process.env.RIOT_API_KEY, running: lock.held, kick, run, daily, riot,
    queue: queue.map((r) => ({ id: r.riot_id, depth: r.depth, prio: r.prio || 0, done: !!r.done_at, doneAt: r.done_at, requestedAt: r.requested_at, startedAt: r.started_at, have: r.have, need: r.need, err: r.err || undefined })),
  });
});

// Relancer le travail tout de suite ; `retry` : redemander aussi les comptes en erreur.
route("POST", "/api/riot/kick", "coach", async ({ req }) => {
  const c = await body(req, z.object({ retry: z.boolean().optional() }));
  if (!process.env.RIOT_API_KEY) throw new HttpError(503, "Clé Riot absente : ajoute RIOT_API_KEY dans les réglages du serveur.");
  if (c.retry) {
    const bad = (await queueAll()).filter((r) => r.err);
    for (const r of bad) await enqueue([r.riot_id], r.region, r.depth, r.since ? Number(r.since) : undefined);
  }
  await kickWorker();
  return json({ ok: true });
});

// Méta pro (picks et bans des games pro récentes), gardée 12 h.
// Lisible par tous (repères « méta pro » du pool) ; seule la relecture forcée est réservée au staff.
route("GET", "/api/prep/meta", "player", async ({ req, me }) => {
  // ?fresh=1 : relire Leaguepedia tout de suite (coach et admin).
  const fresh = new URL(req.url).searchParams.get("fresh") === "1" && me.role !== "player";
  try { return json(await proMeta(fresh)); }
  catch (e) { throw new HttpError(502, `Méta pro indisponible : ${(e as Error).message}`); }
});

// --- export en un clic : le script d'export local envoie ses parties avec un ticket temporaire
const sha256 = async (t: string) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))).toString("hex");

route("POST", "/api/export/ticket", "coach", async ({ me }) => {
  const d = await db();
  await d.query("delete from export_tickets where expires_at < now()");
  const t = randomToken();
  await d.query("insert into export_tickets (hash, member_id, expires_at) values ($1, $2, now() + interval '20 minutes')", [await sha256(t), me.id]);
  return json({ ticket: t });
});

// Appelé par le script (pas de session) : authentifié par le ticket.
pub("POST", "/api/export/upload", async ({ req }) => {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!t) throw new HttpError(401, "Ticket manquant.");
  const d = await db();
  const [tk] = await d.query<{ member_id: string }>(
    `select t.member_id from export_tickets t join members m on m.id = t.member_id
     where t.hash = $1 and t.expires_at > now() and m.role in ('coach', 'admin')`, [await sha256(t)]);
  if (!tk) throw new HttpError(401, "Ticket invalide ou expiré : relance l’export depuis la page Importer.");
  if (Number(req.headers.get("content-length") || 0) > 2_000_000) throw new HttpError(413, "Partie trop lourde.");
  const c = await body(req, z.object({
    summary: z.object({ gameId: z.number().int().positive(), players: z.array(z.unknown()).min(1).max(12) }).passthrough().optional(),
    // Timers d'items enregistrés pendant la partie (live_recorder.py).
    live: z.object({ recordedAt: z.string().max(40), players: z.array(z.unknown()).min(1).max(12) }).passthrough().optional(),
  }).refine((x) => !!x.summary !== !!x.live, "summary ou live attendu"));
  // Clé de la boîte : l'identifiant de la partie, ou (enregistrement live) l'heure de début en négatif.
  let key: number;
  if (c.summary) key = c.summary.gameId;
  else {
    const at = Date.parse(c.live!.recordedAt);
    if (!Number.isFinite(at)) throw new HttpError(400, "Date d’enregistrement illisible.");
    key = -Math.floor(at / 1000);
  }
  await d.query(
    `insert into export_inbox (game_id, member_id, data) values ($1, $2, $3::jsonb)
     on conflict (game_id) do update set data = excluded.data, member_id = excluded.member_id, created_at = now()`,
    [key, tk.member_id, JSON.stringify(c.summary || c.live)]);
  return json({ ok: true });
});

route("GET", "/api/export/inbox", "coach", async () => {
  const d = await db();
  await d.query("delete from export_inbox where created_at < now() - interval '7 days'");
  const rows = await d.query<{ k: string; data: unknown }>("select game_id::text as k, data from export_inbox order by game_id");
  return json({ items: rows.map((r) => r.data), keys: rows.map((r) => Number(r.k)) });
});

route("DELETE", "/api/export/inbox", "coach", async ({ req }) => {
  const { ids } = await body(req, z.object({ ids: z.array(z.number().int()).max(100) }));
  if (ids.length) await (await db()).query("delete from export_inbox where game_id = any($1::bigint[])", [ids]);
  return json({ ok: true });
});

// --- scrims / matchs planifiés
route("PUT", "/api/planned", "coach", async ({ req }) => {
  const c = await body(req, z.object({
    id: z.string().max(60).optional(),
    kind: z.enum(["scrim", "tournoi"]),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date AAAA-MM-JJ attendue"),
    time: z.string().regex(/^(\d{2}:\d{2})?$/, "heure HH:MM attendue").default(""),
    opp: z.string().trim().min(1, "adversaire requis").max(80),
    opgg: z.string().trim().max(500).refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "lien https:// attendu").default(""),
    fmt: z.number().int().refine((v) => [1, 3, 5].includes(v), "format 1, 3 ou 5").default(3),
    comp: z.string().max(80).default(""),
    phase: z.string().max(80).default(""),
    notes: z.string().max(1000).default(""),
    goal: z.string().max(300).default(""),
  }));
  const id = c.id || crypto.randomUUID();
  await (await db()).query(
    `insert into planned (id, kind, date, time, opp, opgg, fmt, comp, phase, notes, goal, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now())
     on conflict (id) do update set kind=$2, date=$3, time=$4, opp=$5, opgg=$6, fmt=$7, comp=$8, phase=$9, notes=$10, goal=$11, updated_at=now()`,
    [id, c.kind, c.date, c.time, c.opp, c.opgg, c.fmt, c.kind === "tournoi" ? c.comp : "", c.kind === "tournoi" ? c.phase : "", c.notes, c.goal]);
  return json({ id });
});

route("DELETE", "/api/planned/:id", "coach", async ({ p }) => {
  await (await db()).query("delete from planned where id = $1", [p.id]);
  return json({ ok: true });
});

route("PUT", "/api/avail", "player", async ({ req, me }) => {
  const c = await body(req, z.object({
    // Un joueur du roster (playerId) ou un membre du staff (memberId), l'un ou l'autre
    playerId: z.string().max(40).optional(),
    memberId: z.string().uuid().optional(),
    // « jour-créneau » pour la semaine type, « AAAA-MM-JJ-créneau » pour une date précise ; créneau proposé ce jour-là
    slot: z.string().max(20).refine(isAvailKey, "Créneau inconnu pour ce jour."),
    status: z.number().int().min(0).max(3),
  }).refine((x) => (x.playerId == null) !== (x.memberId == null), "Indique un joueur ou un membre du staff."));
  const d = await db();
  if (c.memberId) {
    // Même règle que pour les joueurs : chacun les siennes, le staff celles de tous.
    if (!atLeast(me, "coach") && me.id !== c.memberId) throw new HttpError(403, "Tu ne peux modifier que tes propres disponibilités.");
    const [m] = await d.query<{ ok: boolean }>(
      "select role in ('coach', 'admin') and player_id is null as ok from members where id = $1", [c.memberId]);
    if (!m) throw new HttpError(404, "Membre introuvable.");
    if (!m.ok) throw new HttpError(400, "Ce compte est lié à un joueur : ses dispos sont celles du joueur.");
    if (c.status === 0) await d.query("delete from staff_availability where member_id = $1 and slot = $2", [c.memberId, c.slot]);
    else await d.query(
      `insert into staff_availability (member_id, slot, status) values ($1,$2,$3)
       on conflict (member_id, slot) do update set status = $3`, [c.memberId, c.slot, c.status]);
    return json({ ok: true });
  }
  const pid = c.playerId!;
  if (!atLeast(me, "coach") && me.player_id !== pid) {
    throw new HttpError(403, "Tu ne peux modifier que tes propres disponibilités.");
  }
  // Anciennes clés du joueur (créneaux d'avant, plus proposés) : effacées, elles ne correspondent à aucun horaire actuel.
  const stale = (await d.query<{ slot: string }>("select slot from availability where player_id = $1", [pid]))
    .map((r) => r.slot).filter((k) => !isAvailKey(k));
  if (stale.length) await d.query("delete from availability where player_id = $1 and slot in (select jsonb_array_elements_text($2::jsonb))", [pid, JSON.stringify(stale)]);
  if (c.status === 0) await d.query("delete from availability where player_id = $1 and slot = $2", [pid, c.slot]);
  else await d.query(
    `insert into availability (player_id, slot, status) values ($1,$2,$3)
     on conflict (player_id, slot) do update set status = $3`, [pid, c.slot, c.status]);
  return json({ ok: true });
});

route("PUT", "/api/team", "coach", async ({ req }) => {
  const c = await body(req, z.object({
    name: z.string().trim().min(1).max(60),
    region: z.enum(["euw", "eune", "na", "kr", "br", "lan", "las", "oce", "tr", "ru", "jp", "me", "sg", "tw", "vn"]).default("euw"),
    players: z.array(z.object({
      id: z.string().max(40).optional(),
      name: z.string().trim().min(1).max(40),
      role: z.enum(["Top", "Jungle", "Mid", "ADC", "Support"]),
      riotId: z.string().trim().max(60).default(""),
      /** Comptes secondaires (Riot ID), additionnés dans la préparation et le pool réel. */
      alts: z.array(z.string().trim().min(3).max(60)).max(5).default([]),
      active: z.boolean().default(true),
    })).min(1).max(20),
  }));
  const st: Stmt[] = [["update team set name = $1, region = $2 where id = 1", [c.name, c.region]]];
  const kept: string[] = [];
  c.players.forEach((p, i) => {
    const id = p.id || "p" + randomToken().slice(0, 8);
    kept.push(id);
    st.push([
      `insert into players (id, name, role, riot_id, sort, active, alts) values ($1,$2,$3,$4,$5,$6,$7::jsonb)
       on conflict (id) do update set name=$2, role=$3, riot_id=$4, sort=$5, active=$6, alts=$7::jsonb`,
      [id, p.name, p.role, p.riotId || null, i, p.active, JSON.stringify([...new Set(p.alts.filter((a) => a.toLowerCase() !== p.riotId.toLowerCase()))])]]);
  });
  // Un joueur retiré de la liste est désactivé (jamais supprimé : son historique reste).
  st.push(["update players set active = false where not (id = any($1::text[]))", [kept]]);
  await (await db()).tx(st);
  await refreshIcons(c.region);
  return json({ ok: true });
});

/**
 * Icône d'invocateur de chaque joueur (si la clé Riot est là) : au mieux, sans bloquer l'enregistrement.
 * `only` : seulement les joueurs de ces Riot ID ; `since` : relire les icônes lues avant ce moment.
 */
async function refreshIcons(region: string, only?: string[], since?: number) {
  if (!process.env.RIOT_API_KEY) return;
  const d = await db();
  const want = only && new Set(only.map((x) => x.toLowerCase()));
  const pls = (await d.query<{ id: string; riot_id: string | null }>("select id, riot_id from players where active and riot_id is not null"))
    .filter((p) => !want || want.has(p.riot_id!.toLowerCase()));
  const b = new Budget(Date.now() + 5000);
  for (const p of pls) {
    if (!b.ok) break;
    try {
      const r = await checkRiotId(p.riot_id!, region, b, since);
      await d.query("update players set icon = $2 where id = $1", [p.id, r.found ? r.icon : null]);
    } catch { /* Riot indisponible : on garde l'ancienne icône */ }
  }
}

// Vérifie un Riot ID chez Riot (fiche joueur) : existe-t-il, écriture officielle, icône.
route("GET", "/api/riot/check", "player", async ({ req }) => {
  const url = new URL(req.url);
  const id = (url.searchParams.get("id") || "").trim();
  if (id.length < 3 || id.length > 60 || !id.includes("#")) throw new HttpError(400, "Riot ID attendu : Nom#TAG");
  const region = (await (await db()).query<{ region: string }>("select region from team where id = 1"))[0]?.region || "euw";
  try { return json(await checkRiotId(id, region, new Budget(Date.now() + 6000))); }
  catch (e) { if (e instanceof RiotError) throw new HttpError(e.status, e.message); throw e; }
});

// Pool de champions d'un joueur : le joueur lui-même, ou un coach.
route("PUT", "/api/players/:id/pool", "player", async ({ req, me, p }) => {
  const c = await body(req, z.object({
    // Niveaux S, A, B, C, eviter (les anciens « confort » et « apprentissage » sont convertis) ; l'ordre compte.
    pool: PoolZ,
  }));
  if (!atLeast(me, "coach") && me.player_id !== p.id) throw new HttpError(403, "Tu ne peux modifier que ton propre pool.");
  const seen = new Set<string>();
  const pool = c.pool.filter((x) => { const k = x.champ.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const r = await (await db()).query("update players set pool = $2::jsonb where id = $1 returning id", [p.id, JSON.stringify(pool)]);
  if (!r.length) throw new HttpError(404, "Joueur introuvable.");
  return json({ ok: true, pool });
});

// Tier list voulue par le coach pour un joueur : seul le staff la modifie, tout le monde la lit (dans /api/state).
route("PUT", "/api/players/:id/coach-pool", "coach", async ({ req, p }) => {
  const c = await body(req, z.object({ pool: PoolZ }));
  const seen = new Set<string>();
  const pool = c.pool.filter((x) => { const k = x.champ.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const r = await (await db()).query("update players set coach_pool = $2::jsonb where id = $1 returning id", [p.id, JSON.stringify(pool)]);
  if (!r.length) throw new HttpError(404, "Joueur introuvable.");
  return json({ ok: true, pool });
});

// --- logo de l'équipe
const LOGO_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
route("GET", "/api/logo", "player", async () => {
  const [t] = await (await db()).query<{ logo: string }>("select logo from team where id = 1");
  const m = LOGO_RE.exec(t?.logo || "");
  if (!m) return json({ error: "Pas de logo" }, 404);
  // L'adresse contient ?v=<version> : l'image peut rester en cache, elle change d'adresse quand on la remplace.
  return new Response(Buffer.from(m[2], "base64"), {
    headers: { "content-type": m[1], "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
});
route("PUT", "/api/team/logo", "coach", async ({ req }) => {
  const c = await body(req, z.object({
    // 256 x 256 px recompressé dans le navigateur : quelques dizaines de Ko ; 400 000 caractères laissent de la marge.
    data: z.string().max(400_000, "image trop lourde").regex(LOGO_RE, "image PNG, JPEG ou WebP attendue"),
  }));
  await (await db()).query("update team set logo = $1, logo_v = logo_v + 1 where id = 1", [c.data]);
  return json({ ok: true });
});
route("DELETE", "/api/team/logo", "coach", async () => {
  await (await db()).query("update team set logo = '', logo_v = logo_v + 1 where id = 1");
  return json({ ok: true });
});

// --- administration des membres
route("GET", "/api/members", "admin", async () => {
  const q = (await db()).query;
  const members = await q<Member & { created_at: string }>(
    "select id, email, name, role, player_id, created_at from members order by created_at");
  const invites = await q<{ token: string; role: Role; player_id: string | null; expires_at: string }>(
    "select token, role, player_id, expires_at from invites where used_at is null and expires_at > now() order by created_at desc");
  return json({
    members: members.map((m) => ({ ...publicMember(m), createdAt: m.created_at })),
    invites: invites.map((i) => ({ token: i.token, role: i.role, playerId: i.player_id, expiresAt: i.expires_at })),
  });
});

async function assertNotLastAdmin(targetId: string) {
  const [{ n }] = await (await db()).query<{ n: number }>(
    "select count(*)::int as n from members where role = 'admin' and id <> $1", [targetId]);
  if (n === 0) throw new HttpError(400, "Il doit rester au moins un administrateur.");
}

route("PATCH", "/api/members/:id", "admin", async ({ req, p }) => {
  const c = await body(req, z.object({ role: RoleZ.optional(), playerId: z.string().max(40).nullable().optional() }));
  const d = await db();
  const [m] = await d.query<Member>("select id, role from members where id = $1", [p.id]);
  if (!m) throw new HttpError(404, "Membre introuvable.");
  if (c.role && c.role !== "admin" && m.role === "admin") await assertNotLastAdmin(p.id);
  if (c.role) await d.query("update members set role = $1 where id = $2", [c.role, p.id]);
  if (c.playerId !== undefined) await d.query("update members set player_id = $1 where id = $2", [c.playerId, p.id]);
  return json({ ok: true });
});

route("DELETE", "/api/members/:id", "admin", async ({ p, me }) => {
  if (p.id === me.id) throw new HttpError(400, "Tu ne peux pas supprimer ton propre compte.");
  const d = await db();
  const [m] = await d.query<Member>("select role from members where id = $1", [p.id]);
  if (m?.role === "admin") await assertNotLastAdmin(p.id);
  await d.query("delete from members where id = $1", [p.id]);
  return json({ ok: true });
});

route("POST", "/api/invites", "admin", async ({ req, me }) => {
  const c = await body(req, z.object({ role: RoleZ, playerId: z.string().max(40).nullable().optional() }));
  const token = randomToken();
  await (await db()).query(
    "insert into invites (token, role, player_id, created_by, expires_at) values ($1,$2,$3,$4, now() + interval '7 days')",
    [token, c.role, c.playerId ?? null, me.id]);
  return json({ token }, 201);
});

route("DELETE", "/api/invites/:token", "admin", async ({ p }) => {
  await (await db()).query("delete from invites where token = $1 and used_at is null", [p.token]);
  return json({ ok: true });
});

// --- sauvegarde complète (admin) : toutes les données de l'équipe, sans les comptes ni les mots de passe
const BACKUP_TABLES = ["players", "series", "games", "planned", "availability", "staff_availability", "objectives", "champ_goals"] as const;
route("GET", "/api/backup", "admin", async () => {
  const d = await db();
  const [team] = await d.query("select name, region, logo, logo_v, form_cfg from team where id = 1");
  const tables: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) tables[t] = await d.query(`select * from ${t}`);
  // Notes : sans les notes privées (elles restent à leur auteur, même pour un admin).
  tables.notes = await d.query("select * from notes where vis <> 'private'");
  const date = new Date().toISOString().slice(0, 10);
  return json({ app: "lol-team-tracker", version: 1, createdAt: new Date().toISOString(), team, tables }, 200, {
    "content-disposition": `attachment; filename="sauvegarde-equipe-${date}.json"`,
  });
});

route("POST", "/api/backup/restore", "admin", async ({ req }) => {
  const c = await body(req, z.object({
    app: z.literal("lol-team-tracker"),
    version: z.literal(1),
    team: z.object({ name: z.string().max(60), region: z.string().max(8).optional(), logo: z.string().max(400_000).optional(), logo_v: z.number().int().optional() }).passthrough(),
    tables: z.object({
      players: z.array(z.record(z.unknown())).min(1).max(50),
      series: z.array(z.record(z.unknown())).max(5000),
      games: z.array(z.record(z.unknown())).max(20000),
      planned: z.array(z.record(z.unknown())).max(5000),
      availability: z.array(z.record(z.unknown())).max(50000),
      // Absent des sauvegardes faites avant les dispos du staff.
      staff_availability: z.array(z.record(z.unknown())).max(50000).optional(),
      // Absent des sauvegardes faites avant l'espace coach.
      objectives: z.array(z.record(z.unknown())).max(5000).default([]),
      champ_goals: z.array(z.record(z.unknown())).max(5000).default([]),
      notes: z.array(z.record(z.unknown())).max(20000).optional(),
    }),
  }));
  const t = c.tables;
  const j = (x: unknown) => JSON.stringify(x);
  // Les joueurs sont mis à jour (pas supprimés : les comptes y sont rattachés) ; le reste est remplacé.
  const st: Stmt[] = [
    ["update team set name = $1, region = coalesce($2, region), logo = coalesce($3, logo), logo_v = coalesce($4, logo_v) + 1, form_cfg = coalesce($5::jsonb, form_cfg) where id = 1",
      [c.team.name, c.team.region ?? null, c.team.logo ?? null, c.team.logo_v ?? null, c.team.form_cfg ? JSON.stringify(c.team.form_cfg) : null]],
    ["delete from availability", []],
    // Une sauvegarde d'avant les dispos du staff n'y touche pas.
    ...(t.staff_availability ? [["delete from staff_availability", []] as Stmt] : []),
    ["delete from games", []],
    ["delete from series", []],
    ["delete from planned", []],
    ["delete from objectives", []],
    ["delete from champ_goals", []],
    // Les notes privées ne sont pas dans la sauvegarde : elles sont gardées. Une sauvegarde d'avant les notes n'y touche pas.
    ...(t.notes ? [["delete from notes where vis <> 'private'", []] as Stmt] : []),
    // Pools (du joueur et voulu par le coach) : repris s'ils sont dans la sauvegarde, sinon ceux du site sont gardés.
    [`insert into players (id, name, role, riot_id, sort, active, pool, coach_pool)
      select id, name, role, riot_id, sort, active, coalesce(pool, '[]'::jsonb), coalesce(coach_pool, '[]'::jsonb) from jsonb_populate_recordset(null::players, $1::jsonb)
      on conflict (id) do update set name = excluded.name, role = excluded.role, riot_id = excluded.riot_id, sort = excluded.sort, active = excluded.active,
        pool = case when $2 then excluded.pool else players.pool end, coach_pool = case when $3 then excluded.coach_pool else players.coach_pool end`,
      [j(t.players), t.players.some((x) => "pool" in x), t.players.some((x) => "coach_pool" in x)]],
    ["insert into series select * from jsonb_populate_recordset(null::series, $1::jsonb)", [j(t.series.map((r) => ({ ...r, updated_by: null })))]],
    ["insert into games select * from jsonb_populate_recordset(null::games, $1::jsonb)", [j(t.games)]],
    ["select setval(pg_get_serial_sequence('games', 'id'), greatest((select max(id) from games), 1))", []],
    ["insert into planned select * from jsonb_populate_recordset(null::planned, $1::jsonb)", [j(t.planned)]],
    ["insert into objectives select * from jsonb_populate_recordset(null::objectives, $1::jsonb) o where o.target = 'team' or exists (select 1 from players p where p.id = o.target)",
      [j(t.objectives.map((r) => ({ ...r, created_by: null })))]],
    ["insert into champ_goals select * from jsonb_populate_recordset(null::champ_goals, $1::jsonb) g where exists (select 1 from players p where p.id = g.player_id)",
      [j(t.champ_goals.map((r) => ({ ...r, created_by: null })))]],
    // Auteur qui n'existe plus sur ce site : la note reste, sans auteur.
    ...(t.notes ? [[`insert into notes (id, author, body, vis, shared, links, tags, status, created_at, updated_at)
      select x.id, case when exists (select 1 from members m where m.id = x.author) then x.author end, x.body, x.vis, x.shared, x.links, x.tags, x.status, x.created_at, x.updated_at
      from jsonb_populate_recordset(null::notes, $1::jsonb) x where x.vis <> 'private' on conflict (id) do nothing`, [j(t.notes)]] as Stmt] : []),
    [`insert into availability select a.* from jsonb_populate_recordset(null::availability, $1::jsonb) a
      where exists (select 1 from players p where p.id = a.player_id)`, [j(t.availability.filter((r) => isAvailKey(String(r.slot))))]],
    // Les comptes ne sont pas dans la sauvegarde : seules les dispos des comptes qui existent sur ce site sont reprises.
    ...(t.staff_availability ? [[`insert into staff_availability select a.* from jsonb_populate_recordset(null::staff_availability, $1::jsonb) a
      where exists (select 1 from members m where m.id = a.member_id)`, [j(t.staff_availability.filter((r) => isAvailKey(String(r.slot))))]] as Stmt] : []),
  ];
  await (await db()).tx(st);
  return json({ series: t.series.length, games: t.games.length });
});

// --- reprise des données d'une sauvegarde de la v60 (export JSON du navigateur)
route("POST", "/api/legacy-import", "admin", async ({ req, me }) => {
  const c = await body(req, z.object({
    team: z.string().max(60).optional(),
    players: z.array(z.object({ id: z.string().max(40), name: z.string().max(40), role: z.string().max(20) })).max(20),
    avail: z.record(z.record(z.number().int().min(0).max(3))).default({}),
    scrims: z.array(SeriesZ.omit({ kind: true }).passthrough()).default([]),
    tournois: z.array(SeriesZ.omit({ kind: true }).passthrough()).default([]),
  }));
  const roles = ["Top", "Jungle", "Mid", "ADC", "Support"];
  const st: Stmt[] = [];
  if (c.team) st.push(["update team set name = $1 where id = 1", [c.team]]);
  c.players.forEach((p, i) => st.push([
    `insert into players (id, name, role, sort) values ($1,$2,$3,$4)
     on conflict (id) do update set name = $2, role = $3`,
    [p.id, p.name, roles.includes(p.role) ? p.role : "Top", i]]));
  for (const [pid, slots] of Object.entries(c.avail)) {
    if (!c.players.some((p) => p.id === pid)) continue;
    for (const [slot, status] of Object.entries(slots)) {
      // Les dispos de la v60 suivent les anciens créneaux numérotés : elles ne correspondent plus et sont ignorées.
      if (!/^[0-6]-\d{4}$/.test(slot) || !isAvailKey(slot) || !status) continue;
      st.push([`insert into availability (player_id, slot, status) values ($1,$2,$3)
        on conflict (player_id, slot) do update set status = $3`, [pid, slot, status]]);
    }
  }
  const all: SeriesIn[] = [
    ...c.scrims.map((s) => ({ ...(s as Omit<SeriesIn, "kind">), kind: "scrim" as const })),
    ...c.tournois.map((s) => ({ ...(s as Omit<SeriesIn, "kind">), kind: "tournoi" as const })),
  ];
  all.forEach((s) => st.push(...seriesStmts(s, s.id || crypto.randomUUID(), me.id)));
  await (await db()).tx(st);
  return json({ players: c.players.length, series: all.length });
});

// ------------------------------------------------------------------ point d'entrée
export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  noteOrigin(url.origin);
  const path = url.pathname.replace(/\/+$/, "");
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(path));
    if (!r) throw new HttpError(404, "Route inconnue");
    const m = path.match(r.re)!;
    const p: Record<string, string> = {};
    r.keys.forEach((k, i) => { p[k] = decodeURIComponent(m[i + 1]); });
    const me = await currentMember(req);
    if (r.role) {
      if (!me) throw new HttpError(401, "Connexion requise.");
      if (!atLeast(me, r.role)) throw new HttpError(403, "Action réservée au rôle " + r.role + ".");
    }
    return await r.h({ req, p, me: me as Member });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if ((e as { code?: string }).code === "23505") return json({ error: "Cet élément existe déjà." }, 409);
    console.error(e);
    return json({ error: "Erreur serveur" }, 500);
  }
}
