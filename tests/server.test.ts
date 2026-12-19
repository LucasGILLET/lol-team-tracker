/**
 * Tests de l'API sur une base PGlite en mémoire (jamais la vraie base : voir vitest.config.ts et server/db.ts).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handle } from "../server/app";
import { db } from "../server/db";
import { game, series } from "./fixtures";

const BASE = "http://localhost";
let cookie = "";

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await handle(new Request(BASE + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }));
  const set = res.headers.get("set-cookie");
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  return { status: res.status, data, set };
}

beforeAll(async () => {
  const r = await call("POST", "/api/setup", { name: "Admin", email: "admin@test.local", password: "motdepasse-test" });
  expect(r.status).toBe(201);
  cookie = r.set!.split(";")[0];
});

/** Crée un compte (joueur ou coach) par invitation et renvoie son cookie de session. */
async function member(role: "player" | "coach", email: string, playerId?: string) {
  const inv = await call("POST", "/api/invites", { role, playerId: playerId ?? null });
  const r = await call("POST", `/api/invites/${inv.data.token}/accept`, { name: email.split("@")[0], email, password: "motdepasse-test" });
  expect(r.status).toBeLessThan(300);
  const l = await call("POST", "/api/login", { email, password: "motdepasse-test" });
  return l.set!.split(";")[0];
}
async function as<T>(c: string, f: () => Promise<T>) { const saved = cookie; cookie = c; try { return await f(); } finally { cookie = saved; } }

describe("accès", () => {
  it("refuse les données sans connexion", async () => {
    const saved = cookie; cookie = "";
    expect((await call("GET", "/api/state")).status).toBe(401);
    cookie = saved;
  });
  it("donne les données une fois connecté", async () => {
    const r = await call("GET", "/api/state");
    expect(r.status).toBe(200);
    expect(r.data.players).toHaveLength(5);
  });
});

describe("connexion", () => {
  it("bloque après trop d'essais ratés sur un email", async () => {
    const saved = cookie; cookie = "";
    for (let i = 0; i < 8; i++) {
      const r = await call("POST", "/api/login", { email: "admin@test.local", password: "mauvais" });
      expect(r.status).toBe(401);
    }
    const blocked = await call("POST", "/api/login", { email: "admin@test.local", password: "motdepasse-test" });
    expect(blocked.status).toBe(429);
    cookie = saved;
  });
  it("ne bloque pas un autre email", async () => {
    const r = await call("POST", "/api/login", { email: "autre@test.local", password: "x" });
    expect(r.status).toBe(401);
  });
});

describe("séries et sauvegarde", () => {
  it("enregistre une série puis la retrouve", async () => {
    const s = series("", "2026-12-01", [game({ lcuGameId: 111 }), game({ win: false, lcuGameId: 222 })]);
    const r = await call("PUT", "/api/series", { ...s, id: undefined });
    expect(r.status).toBe(200);
    const st = await call("GET", "/api/state");
    expect(st.data.scrims).toHaveLength(1);
    expect(st.data.scrims[0].games[1].win).toBe(false);
  });
  it("refuse d'importer deux fois la même partie", async () => {
    const s = series("", "2026-12-02", [game({ lcuGameId: 111 })]);
    const r = await call("POST", "/api/import", { series: [{ ...s, id: undefined }] });
    expect(r.status).toBe(409);
  });
  it("sauvegarde puis reprend toutes les données", async () => {
    const b = await call("GET", "/api/backup");
    expect(b.status).toBe(200);
    expect(b.data.tables.games).toHaveLength(2);
    // On supprime la série, puis on reprend la sauvegarde.
    const id = (await call("GET", "/api/state")).data.scrims[0].id;
    await call("DELETE", `/api/series/${id}`);
    expect((await call("GET", "/api/state")).data.scrims).toHaveLength(0);
    const r = await call("POST", "/api/backup/restore", b.data);
    expect(r.status).toBe(200);
    const st = await call("GET", "/api/state");
    expect(st.data.scrims).toHaveLength(1);
    expect(st.data.scrims[0].games).toHaveLength(2);
    // Une nouvelle game s'enregistre encore après la reprise (compteur des identifiants remis à jour).
    const again = await call("PUT", "/api/series", { ...series("", "2026-12-03", [game()]), id: undefined });
    expect(again.status).toBe(200);
  });
  it("refuse un fichier qui n'est pas une sauvegarde", async () => {
    const r = await call("POST", "/api/backup/restore", { app: "autre", tables: {} });
    expect(r.status).toBe(400);
  });
});

describe("revue, bilan d'objectif et pool", () => {
  it("garde les notes de revue et le bilan de l'objectif", async () => {
    const g = { ...game({ lcuGameId: 555 }), review: { vod: "https://youtu.be/x?t=60", notes: [{ t: 600, txt: "b" }, { t: 120, txt: "a" }] } };
    const r = await call("PUT", "/api/series", { ...series("", "2026-12-04", [g], { goal: "drakes", goalOk: "partial", goalNote: "ok" } as never), id: undefined });
    expect(r.status).toBe(200);
    const s = (await call("GET", "/api/state")).data.scrims.find((x: { date: string }) => x.date === "2026-12-04");
    expect(s).toMatchObject({ goalOk: "partial", goalNote: "ok" });
    expect(s.games[0].review.notes.map((n: { t: number }) => n.t)).toEqual([120, 600]);
  });
  it("refuse un lien de VOD qui n'est pas en https", async () => {
    const g = { ...game(), review: { vod: "javascript:alert(1)", notes: [] } };
    expect((await call("PUT", "/api/series", { ...series("", "2026-12-05", [g]), id: undefined })).status).toBe(400);
  });
  it("enregistre le pool d'un joueur (sans doublon)", async () => {
    const pid = (await call("GET", "/api/state")).data.players[0].id;
    const r = await call("PUT", `/api/players/${pid}/pool`, { pool: [{ champ: "Ahri", tier: "confort" }, { champ: "ahri", tier: "eviter" }] });
    expect(r.status).toBe(200);
    const pl = (await call("GET", "/api/state")).data.players[0];
    // Ancien niveau envoyé : converti (confort → A) et enregistré sous sa nouvelle forme.
    expect(pl.pool).toEqual([{ champ: "Ahri", tier: "A", note: "" }]);
  });
  it("enregistre la tier list dans l'ordre et convertit les anciens niveaux restés en base", async () => {
    const pid = (await call("GET", "/api/state")).data.players[1].id;
    const pool = [{ champ: "Vi", tier: "S" }, { champ: "Sejuani", tier: "A" }, { champ: "Gragas", tier: "B", note: "flex top" }, { champ: "Nidalee", tier: "C" }];
    expect((await call("PUT", `/api/players/${pid}/pool`, { pool })).status).toBe(200);
    expect((await call("GET", "/api/state")).data.players[1].pool.map((e: { champ: string }) => e.champ)).toEqual(["Vi", "Sejuani", "Gragas", "Nidalee"]);
    expect((await call("PUT", `/api/players/${pid}/pool`, { pool: [{ champ: "Vi", tier: "Z" }] })).status).toBe(400);
    // Données d'avant la tier list, écrites directement en base.
    await (await db()).query("update players set pool = $2::jsonb where id = $1",
      [pid, JSON.stringify([{ champ: "Vi", tier: "confort", note: "" }, { champ: "Lee Sin", tier: "apprentissage", note: "" }, { champ: "Shaco", tier: "eviter", note: "" }])]);
    expect((await call("GET", "/api/state")).data.players[1].pool).toEqual([
      { champ: "Vi", tier: "A", note: "" }, { champ: "Lee Sin", tier: "C", note: "" }, { champ: "Shaco", tier: "eviter", note: "" }]);
  });
});

describe("tier list voulue par le coach", () => {
  it("le coach (ou l'admin) l'enregistre, le joueur la lit sans pouvoir la modifier", async () => {
    const st = (await call("GET", "/api/state")).data;
    const pid = st.players[2].id;
    const mine = await member("player", "joueur-tl@test.local", pid);
    const coach = await member("coach", "coach-tl@test.local");
    const pool = [{ champ: "Ahri", tier: "S" }, { champ: "ahri", tier: "B" }, { champ: "Azir", tier: "A", note: "à bosser" }];
    expect((await as(coach, () => call("PUT", `/api/players/${pid}/coach-pool`, { pool }))).status).toBe(200);
    const pl = (await as(mine, () => call("GET", "/api/state"))).data.players.find((x: { id: string }) => x.id === pid);
    expect(pl.coachPool).toEqual([{ champ: "Ahri", tier: "S", note: "" }, { champ: "Azir", tier: "A", note: "à bosser" }]);
    // Son propre pool n'est pas touché.
    expect(pl.pool).toEqual(st.players[2].pool);
    expect((await as(mine, () => call("PUT", `/api/players/${pid}/coach-pool`, { pool: [] }))).status).toBe(403);
    // L'admin peut la modifier aussi.
    expect((await call("PUT", `/api/players/${pid}/coach-pool`, { pool: [{ champ: "Ahri", tier: "S" }] })).status).toBe(200);
    expect((await as(coach, () => call("PUT", `/api/players/${pid}/coach-pool`, { pool: [{ champ: "Ahri", tier: "Z" }] }))).status).toBe(400);
    expect((await as(coach, () => call("PUT", "/api/players/inconnu/coach-pool", { pool: [] }))).status).toBe(404);
  });
});

describe("espace coach", () => {
  it("enregistre, ferme et sauvegarde les objectifs du moment", async () => {
    const pid = (await call("GET", "/api/state")).data.players[0].id;
    const t = await call("PUT", "/api/objectives", { target: "team", text: "Mieux jouer les drakes" });
    expect(t.status).toBe(200);
    expect((await call("PUT", "/api/objectives", { target: pid, text: "Moins mourir avant 10 min" })).status).toBe(200);
    expect((await call("PUT", "/api/objectives", { target: "inconnu", text: "x" })).status).toBe(400);
    let st = (await call("GET", "/api/state")).data;
    expect(st.objectives.map((o: { target: string }) => o.target).sort()).toEqual([pid, "team"].sort());
    // Atteint : gardé dans l'historique récent, avec sa date de fin.
    await call("PUT", "/api/objectives", { id: t.data.id, target: "team", text: "Mieux jouer les drakes", status: "done" });
    st = (await call("GET", "/api/state")).data;
    const done = st.objectives.find((o: { id: string }) => o.id === t.data.id);
    expect(done.status).toBe("done");
    expect(done.closedAt).not.toBe("");
    const b = await call("GET", "/api/backup");
    expect(b.data.tables.objectives).toHaveLength(2);
    await call("DELETE", `/api/objectives/${t.data.id}`);
    expect((await call("POST", "/api/backup/restore", b.data)).status).toBe(200);
    expect((await call("GET", "/api/state")).data.objectives).toHaveLength(2);
  });
  it("garde les réglages de forme et refuse des seuils incohérents", async () => {
    const cfg = { n: 10, minGames: 5, goodW: 6, badW: 3, goodLp: 50, badLp: 80, idleDays: 5 };
    expect((await call("PUT", "/api/team/form", cfg)).status).toBe(200);
    expect((await call("GET", "/api/state")).data.formCfg).toEqual(cfg);
    expect((await call("PUT", "/api/team/form", { ...cfg, goodW: 3, badW: 3 })).status).toBe(400);
    expect((await call("PUT", "/api/team/form", { ...cfg, goodW: 12 })).status).toBe(400);
  });
});

describe("disponibilités", () => {
  it("enregistre les nouveaux créneaux et refuse les autres", async () => {
    const pid = (await call("GET", "/api/state")).data.players[0].id;
    expect((await call("PUT", "/api/avail", { playerId: pid, slot: "1-2030", status: 1 })).status).toBe(200);
    expect((await call("PUT", "/api/avail", { playerId: pid, slot: "2026-12-19-1500", status: 2 })).status).toBe(200);
    // 15h en semaine, ancien créneau numéroté, créneau inconnu
    for (const slot of ["1-1500", "2026-12-14-1500", "1-2", "2026-12-14-0", "1-1800"]) {
      expect((await call("PUT", "/api/avail", { playerId: pid, slot, status: 1 })).status).toBe(400);
    }
    const av = (await call("GET", "/api/state")).data.avail[pid];
    expect(av).toMatchObject({ "1-2030": 1, "2026-12-19-1500": 2 });
  });
  it("ignore les anciennes clés en base, puis les efface à la modification suivante", async () => {
    const pid = (await call("GET", "/api/state")).data.players[1].id;
    const d = await db();
    const old = ["0-0", "3-2", "2099-01-05-1"];
    for (const k of old) await d.query("insert into availability (player_id, slot, status) values ($1,$2,1)", [pid, k]);
    const r = await call("GET", "/api/state");
    expect(r.status).toBe(200);
    expect(r.data.avail[pid]).toBeUndefined();
    expect((await call("PUT", "/api/avail", { playerId: pid, slot: "0-2100", status: 1 })).status).toBe(200);
    const rows = await d.query<{ slot: string }>("select slot from availability where player_id = $1", [pid]);
    expect(rows.map((x) => x.slot)).toEqual(["0-2100"]);
  });
  it("garde les dispos du staff à part, chacun ne modifiant que les siennes", async () => {
    const st0 = (await call("GET", "/api/state")).data;
    const admin = st0.staff.find((m: { name: string }) => m.name === "Admin");
    expect(admin).toBeTruthy();
    const pid = st0.players[2].id;
    const coachC = await member("coach", "coach-dispos@test.local");
    const playerC = await member("player", "joueur-dispos@test.local", pid);
    const st = (await call("GET", "/api/state")).data;
    const coach = st.staff.find((m: { name: string }) => m.name === "coach-dispos");
    expect(coach).toMatchObject({ role: "coach" });
    // Un compte lié à un joueur n'est pas du staff.
    expect(st.staff.some((m: { name: string }) => m.name === "joueur-dispos")).toBe(false);
    // Le coach renseigne les siennes ; l'admin aussi celles du coach (même règle que pour les joueurs).
    expect((await as(coachC, () => call("PUT", "/api/avail", { memberId: coach.id, slot: "1-2030", status: 1 }))).status).toBe(200);
    expect((await call("PUT", "/api/avail", { memberId: coach.id, slot: "2026-12-19-1500", status: 3 })).status).toBe(200);
    // Un joueur ne touche pas à celles du staff
    expect((await as(playerC, () => call("PUT", "/api/avail", { memberId: coach.id, slot: "1-2030", status: 3 }))).status).toBe(403);
    // Validation : créneau inconnu, ni joueur ni membre, les deux à la fois, id invalide, membre inconnu, compte lié à un joueur
    expect((await call("PUT", "/api/avail", { memberId: coach.id, slot: "1-1500", status: 1 })).status).toBe(400);
    expect((await call("PUT", "/api/avail", { slot: "1-2030", status: 1 })).status).toBe(400);
    expect((await call("PUT", "/api/avail", { playerId: pid, memberId: coach.id, slot: "1-2030", status: 1 })).status).toBe(400);
    expect((await call("PUT", "/api/avail", { memberId: "pas-un-uuid", slot: "1-2030", status: 1 })).status).toBe(400);
    expect((await call("PUT", "/api/avail", { memberId: "00000000-0000-4000-8000-000000000000", slot: "1-2030", status: 1 })).status).toBe(404);
    const linked = (await call("GET", "/api/members")).data.members.find((m: { name: string }) => m.name === "joueur-dispos");
    expect((await call("PUT", "/api/avail", { memberId: linked.id, slot: "1-2030", status: 1 })).status).toBe(400);
    const st2 = (await call("GET", "/api/state")).data;
    expect(st2.staffAvail[coach.id]).toEqual({ "1-2030": 1, "2026-12-19-1500": 3 });
    // Les dispos du staff ne se mélangent pas à celles des joueurs.
    expect(st2.avail[coach.id]).toBeUndefined();
    // Statut 0 : la case est vidée
    expect((await as(coachC, () => call("PUT", "/api/avail", { memberId: coach.id, slot: "1-2030", status: 0 }))).status).toBe(200);
    expect((await call("GET", "/api/state")).data.staffAvail[coach.id]).toEqual({ "2026-12-19-1500": 3 });
  });
});

describe("notes", () => {
  const bodies = async () => ((await call("GET", "/api/notes")).data.notes as { body: string }[]).map((n) => n.body).sort();

  it("ne montre à chacun que ce qu'il a le droit de voir", async () => {
    const st = (await call("GET", "/api/state")).data;
    const [p0, p1] = st.players.map((p: { id: string }) => p.id);
    const admin = cookie;
    const j0 = await member("player", "j0@test.local", p0);
    const j1 = await member("player", "j1@test.local", p1);
    const coach = await member("coach", "coach@test.local");
    expect((await call("PUT", "/api/notes", { body: "privée admin", vis: "private" })).status).toBe(200);
    expect((await call("PUT", "/api/notes", { body: "staff", vis: "staff", status: "todo", tags: ["Draft", "draft"] })).status).toBe(200);
    expect((await call("PUT", "/api/notes", { body: "équipe", vis: "team", links: { series: "x", game: 1, at: 750 } })).status).toBe(200);
    expect((await call("PUT", "/api/notes", { body: "pour j0", vis: "players", shared: [p0] })).status).toBe(200);
    expect((await call("PUT", "/api/notes", { body: "vide", vis: "players", shared: [] })).status).toBe(400);
    await as(j1, async () => { expect((await call("PUT", "/api/notes", { body: "privée j1", vis: "private", status: "todo" })).status).toBe(200); });

    expect(await bodies()).toEqual(["pour j0", "privée admin", "staff", "équipe"].sort());
    expect(await as(coach, bodies)).toEqual(["pour j0", "staff", "équipe"].sort());
    expect(await as(j0, bodies)).toEqual(["pour j0", "équipe"].sort());
    expect(await as(j1, bodies)).toEqual(["privée j1", "équipe"].sort());
    // État réservé au staff, étiquettes dédoublonnées.
    const all = (await call("GET", "/api/notes")).data.notes as { body: string; status: string; tags: string[]; id: string; links: Record<string, number> }[];
    expect(all.find((n) => n.body === "staff")!.tags).toEqual(["draft"]);
    expect(all.find((n) => n.body === "équipe")!.links).toEqual({ series: "x", game: 1, at: 750 });
    const mineJ1 = (await as(j1, () => call("GET", "/api/notes"))).data.notes.find((n: { body: string }) => n.body === "privée j1");
    expect(mineJ1.status).toBe("");

    // Droits : le coach modifie une note d'équipe de l'admin, pas sa note privée (invisible : 404) ; un joueur ne modifie pas la note d'équipe.
    const team = all.find((n) => n.body === "équipe")!;
    const priv = all.find((n) => n.body === "privée admin")!;
    await as(coach, async () => {
      expect((await call("PUT", "/api/notes", { id: team.id, body: "équipe (coach)", vis: "team" })).status).toBe(200);
      expect((await call("PUT", "/api/notes", { id: team.id, body: "équipe (coach)", vis: "private" })).status).toBe(400);
      expect((await call("DELETE", `/api/notes/${priv.id}`)).status).toBe(404);
    });
    await as(j0, async () => {
      expect((await call("PUT", "/api/notes", { id: team.id, body: "piraté", vis: "team" })).status).toBe(403);
      expect((await call("DELETE", `/api/notes/${team.id}`)).status).toBe(403);
    });

    // Sauvegarde : sans les notes privées ; la reprise les garde.
    cookie = admin;
    const b = await call("GET", "/api/backup");
    expect((b.data.tables.notes as { body: string }[]).map((n) => n.body).sort()).toEqual(["pour j0", "staff", "équipe (coach)"].sort());
    await call("DELETE", `/api/notes/${team.id}`);
    expect((await call("POST", "/api/backup/restore", b.data)).status).toBe(200);
    expect(await bodies()).toEqual(["pour j0", "privée admin", "staff", "équipe (coach)"].sort());
    expect(await as(j1, bodies)).toEqual(["privée j1", "équipe (coach)"].sort());
  });
});

describe("discord", () => {
  it("refuse un lien qui n'est pas un webhook Discord", async () => {
    expect((await call("PUT", "/api/team/discord", { webhook: "https://exemple.com/x" })).status).toBe(400);
  });
  it("poste un résumé après un import", async () => {
    const hook = "https://discord.com/api/webhooks/123/abc-DEF";
    expect((await call("PUT", "/api/team/discord", { webhook: hook })).status).toBe(200);
    const sent: { url: string; body: { content: string } }[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(String(init.body)) }); return new Response(null, { status: 204 }); });
    try {
      const s = series("", "2026-12-06", [game({ lcuGameId: 777 }), game({ win: false, lcuGameId: 778 })], { opp: "Les **Tests**" });
      expect((await call("POST", "/api/import", { series: [{ ...s, id: undefined }] })).status).toBe(200);
    } finally { vi.stubGlobal("fetch", real); }
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(hook);
    expect(sent[0].body.content).toContain("Scrim contre Les Tests** — 1–1 (V D) · 06/12/2026");
    await call("PUT", "/api/team/discord", { webhook: "" });
  });
});

describe("préparation (API Riot)", () => {
  it("construit le profil d'un joueur, avec les données gardées en base", async () => {
    process.env.RIOT_API_KEY = "test";
    const calls: string[] = [];
    const part = (puuid: string, c: string, win: boolean) => ({ puuid, championName: c, teamPosition: "MIDDLE", win, kills: 5, deaths: 2, assists: 3 });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url); calls.push(u.hostname.split(".")[0] + u.pathname);
      const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200, headers: { "x-app-rate-limit": "20:1,100:120", "x-app-rate-limit-count": "1:1,1:120" } });
      if (u.pathname.includes("/accounts/by-riot-id/Inconnu")) return new Response("{}", { status: 404 });
      if (u.pathname.includes("/accounts/by-riot-id/")) return ok({ puuid: "PU1" });
      if (u.pathname.includes("/league/v4/")) return ok([{ queueType: "RANKED_SOLO_5x5", tier: "DIAMOND", rank: "II", leaguePoints: 40, wins: 60, losses: 50 }]);
      if (u.pathname.includes("/champion-mastery/")) return ok([{ championId: 103, championPoints: 250000, championLevel: 30, lastPlayTime: 1 }]);
      if (u.pathname.endsWith("/ids")) return ok(["EUW1_1", "EUW1_2", "EUW1_3"]);
      const n = Number(u.pathname.split("_")[1]);
      return ok({ info: { gameCreation: n * 1000, queueId: 420, participants: [part("PU1", n === 3 ? "Ahri" : "Syndra", n !== 2), part("X", "Zed", n === 2)] } });
    });
    try {
      const r = await call("POST", "/api/prep/step", { players: ["Joueur#EUW", "Inconnu#EUW", "sansTag"] });
      expect(r.status).toBe(200);
      const p = r.data.profiles["Joueur#EUW"];
      expect(p).toMatchObject({ found: true, games: 3, wins: 2, roles: { MIDDLE: 3 }, total: 3 });
      expect(p.roleChamps.MIDDLE.map((c: { c: string }) => c.c)).toEqual(["Syndra", "Ahri"]);
      expect(p.ranks[0]).toMatchObject({ queue: "solo", tier: "DIAMOND" });
      expect(p.champs[0]).toMatchObject({ c: "Syndra", n: 2, w: 1 });
      expect(p.form).toEqual([true, false, true]);
      expect(r.data.profiles["Inconnu#EUW"].found).toBe(false);
      expect(r.data.profiles["sansTag"].found).toBe(false);
      const n = calls.length;
      await call("POST", "/api/prep/step", { players: ["Joueur#EUW"] });
      expect(calls.length).toBe(n); // tout vient de la base
      // « Mettre à jour » : classement, maîtrise et liste des parties relus ; les parties déjà lues restent en base.
      await new Promise((ok) => setTimeout(ok, 5));
      const up = await call("POST", "/api/prep/step", { players: ["Joueur#EUW"], since: Date.now() });
      const again = calls.slice(n);
      expect(again.some((c) => c.includes("/league/"))).toBe(true);
      expect(again.some((c) => c.endsWith("/ids"))).toBe(true);
      expect(again.some((c) => /\/matches\/EUW1_\d$/.test(c))).toBe(false);
      expect(up.data.profiles["Joueur#EUW"].at).toBeGreaterThan(Date.now() - 60000);
    } finally { vi.stubGlobal("fetch", real); }
  });
  it("analyse rapide puis complète sans relire les parties déjà lues", async () => {
    process.env.RIOT_API_KEY = "test";
    let matchCalls = 0;
    const real = globalThis.fetch;
    const ids = Array.from({ length: 90 }, (_, i) => `EUW1_${5000 - i}`);
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
      if (u.pathname.includes("/accounts/by-riot-id/")) return ok({ puuid: "PU9" });
      if (u.pathname.includes("/league/v4/") || u.pathname.includes("/champion-mastery/")) return ok([]);
      if (u.pathname.endsWith("/ids")) return ok(u.searchParams.get("start") === "0" ? ids : []);
      matchCalls++;
      const n = Number(u.pathname.split("_")[1]);
      return ok({ info: { gameCreation: n * 1000, queueId: 420, participants: [{ puuid: "PU9", championName: "Lulu", teamPosition: "UTILITY", win: n % 2 === 0, kills: 0, deaths: 0, assists: 0 }] } });
    });
    try {
      const fast = await call("POST", "/api/prep/step", { players: ["Gros#EUW"], depth: "fast" });
      expect(fast.data.profiles["Gros#EUW"]).toMatchObject({ games: 80, total: 90 });
      expect(matchCalls).toBe(80);
      const full = await call("POST", "/api/prep/step", { players: ["Gros#EUW"], depth: "full" });
      expect(full.data.profiles["Gros#EUW"]).toMatchObject({ games: 90, total: 90 });
      expect(matchCalls).toBe(90);
    } finally { vi.stubGlobal("fetch", real); }
  });
  it("lit en arrière-plan les comptes demandés, puis les sert depuis la base", async () => {
    process.env.RIOT_API_KEY = "test";
    const real = globalThis.fetch;
    let idsQuery = "";
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
      if (u.pathname.includes("/accounts/by-riot-id/")) return ok({ puuid: "PUQ" });
      if (u.pathname.includes("/league/v4/")) return ok([{ queueType: "RANKED_SOLO_5x5", tier: "GOLD", rank: "I", leaguePoints: 50, wins: 10, losses: 8 }]);
      if (u.pathname.includes("/champion-mastery/")) return ok([]);
      if (u.pathname.endsWith("/ids")) { idsQuery = u.search; return ok(["EUW1_7001", "EUW1_7002"]); }
      const n = Number(u.pathname.split("_")[1]);
      return ok({ info: { gameCreation: Date.now() - (n - 7000) * 3600e3, queueId: n === 7001 ? 420 : 440,
        participants: [{ puuid: "PUQ", championName: "Nami", teamPosition: "UTILITY", win: true, kills: 1, deaths: 1, assists: 9 }] } });
    });
    try {
      const { runWorker } = await import("../server/worker");
      // Avant la lecture : rien en base.
      const before = await call("POST", "/api/prep/step", { players: ["Fond#EUW"], cached: true });
      expect(before.data.profiles["Fond#EUW"]).toBeUndefined();
      const q = await call("POST", "/api/riot/queue", { players: ["Fond#EUW"] });
      expect(q.data.state[0]).toMatchObject({ id: "fond#euw", done: false });
      expect(await runWorker(Date.now() + 20000)).toBe(0);
      const st = await call("GET", "/api/riot/queue?ids=Fond%23EUW");
      expect(st.data.state[0].done).toBe(true);
      // Toutes les parties classées (solo et flex), la semaine et le rang du jour.
      expect(idsQuery).toContain("type=ranked");
      const p = (await call("POST", "/api/prep/step", { players: ["Fond#EUW"], cached: true })).data.profiles["Fond#EUW"];
      expect(p).toMatchObject({ found: true, games: 2 });
      expect(p.week.map((g: { q: number }) => g.q).sort()).toEqual([420, 440]);
      expect(p.rankBefore[0]).toMatchObject({ queue: "solo", tier: "GOLD", lp: 50 });
    } finally { vi.stubGlobal("fetch", real); }
  });
  it("« Mettre à jour » relit chez Riot même si l'horloge de l'appareil est en avance", async () => {
    process.env.RIOT_API_KEY = "test";
    const real = globalThis.fetch;
    let league = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
      if (u.pathname.includes("/accounts/by-riot-id/")) return ok({ puuid: "PUH" });
      if (u.pathname.includes("/league/v4/")) { league++; return ok([]); }
      if (u.pathname.includes("/champion-mastery/")) return ok([]);
      if (u.pathname.endsWith("/ids")) return ok(["EUW1_7101"]);
      if (u.pathname.includes("/summoner/")) return ok({ profileIconId: 1, summonerLevel: 1 });
      return ok({ info: { gameCreation: Date.now(), queueId: 420, participants: [{ puuid: "PUH", championName: "Nami", teamPosition: "UTILITY", win: true, kills: 1, deaths: 1, assists: 9 }] } });
    });
    try {
      const { runWorker } = await import("../server/worker");
      await call("POST", "/api/riot/queue", { players: ["Horloge#EUW"] });
      await runWorker(Date.now() + 20000);
      const at1 = (await call("POST", "/api/prep/step", { players: ["Horloge#EUW"], cached: true, depth: "full" })).data.profiles["Horloge#EUW"].at;
      expect(league).toBe(1);
      await new Promise((ok) => setTimeout(ok, 20));
      // Téléphone en avance de 2 minutes : la mise à jour doit quand même avoir lieu.
      await call("POST", "/api/riot/queue", { players: ["Horloge#EUW"], since: Date.now() + 120000 });
      await runWorker(Date.now() + 20000);
      expect(league).toBe(2);
      const at2 = (await call("POST", "/api/prep/step", { players: ["Horloge#EUW"], cached: true, depth: "full" })).data.profiles["Horloge#EUW"].at;
      expect(at2).toBeGreaterThan(at1);
    } finally { vi.stubGlobal("fetch", real); }
  });
  it("fait passer les demandes de l'appli avant la mise à jour quotidienne, sans renvoyer un compte au bout", async () => {
    process.env.RIOT_API_KEY = "test";
    const { enqueue } = await import("../server/worker");
    await enqueue(["Jour1#EUW", "Jour2#EUW"], "euw", "full", Date.now(), 0);
    const q = await call("POST", "/api/riot/queue", { players: ["Clic#EUW"] });
    expect(q.data.state[0]).toMatchObject({ id: "clic#euw", ahead: 0 });
    // Redemander un compte déjà en attente garde sa place (il attendait depuis plus longtemps) et prend la priorité de l'appli.
    await call("POST", "/api/riot/queue", { players: ["Jour2#EUW"] });
    const st = await call("GET", "/api/riot/queue?ids=Jour1%23EUW,Jour2%23EUW,Clic%23EUW");
    const ahead = Object.fromEntries(st.data.state.map((r: { id: string; ahead: number }) => [r.id, r.ahead]));
    expect(ahead["jour2#euw"]).toBe(0);
    expect(ahead["clic#euw"]).toBe(1);
    expect(ahead["jour1#euw"]).toBe(2);
    // Page Admin : état lisible, avec la file dans l'ordre de lecture.
    const s = await call("GET", "/api/riot/status");
    expect(s.status).toBe(200);
    expect(s.data.key).toBe(true);
    expect(s.data.queue.filter((r: { done: boolean }) => !r.done).map((r: { id: string }) => r.id).slice(0, 3)).toEqual(["jour2#euw", "clic#euw", "jour1#euw"]);
    const { db } = await import("../server/db");
    await (await db()).query("delete from riot_queue where riot_id = any($1)", [["jour1#euw", "jour2#euw", "clic#euw"]]);
  });
  it("s'arrête et demande d'attendre quand Riot limite", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 429, headers: { "retry-after": "7" } }));
    try {
      const r = await call("POST", "/api/prep/step", { players: ["Autre#EUW"] });
      expect(r.status).toBe(200);
      expect(r.data.wait).toBe(7);
      expect(r.data.profiles).toEqual({});
    } finally { vi.stubGlobal("fetch", real); }
  });
});

describe("comptes Riot des joueurs", () => {
  it("vérifie un Riot ID, garde les comptes secondaires et l'icône", async () => {
    process.env.RIOT_API_KEY = "test";
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
      if (u.pathname.includes("/by-riot-id/Absent")) return new Response("{}", { status: 404 });
      if (u.pathname.includes("/by-riot-id/")) return ok({ puuid: "PZ-" + u.pathname.split("/")[5], gameName: "ORG Laycas", tagLine: "EUW" });
      if (u.pathname.includes("/summoner/v4/")) return ok({ profileIconId: 4567, summonerLevel: 321 });
      return new Response("{}", { status: 404 });
    });
    try {
      const c = await call("GET", "/api/riot/check?id=" + encodeURIComponent("org laycas#euw"));
      expect(c.data).toEqual({ found: true, riotId: "ORG Laycas#EUW", icon: 4567, level: 321 });
      expect((await call("GET", "/api/riot/check?id=" + encodeURIComponent("Absent#EUW"))).data).toEqual({ found: false });
      expect((await call("GET", "/api/riot/check?id=sansTag")).status).toBe(400);

      const st = (await call("GET", "/api/state")).data;
      const players = st.players.filter((p: { active: boolean }) => p.active).map((p: { id: string; name: string; role: string }, i: number) => ({
        id: p.id, name: p.name, role: p.role, riotId: i === 4 ? "ORG Laycas#EUW" : "", alts: i === 4 ? ["Laycas Smurf#EUW", "ORG Laycas#EUW"] : [],
      }));
      expect((await call("PUT", "/api/team", { name: st.team, region: "euw", players })).status).toBe(200);
      const sup = (await call("GET", "/api/state")).data.players.find((p: { riotId: string }) => p.riotId === "ORG Laycas#EUW");
      // Le compte principal n'est pas répété dans les secondaires ; l'icône vient de Riot.
      expect(sup).toMatchObject({ alts: ["Laycas Smurf#EUW"], icon: 4567 });
    } finally { vi.stubGlobal("fetch", real); }
  });
  it("garde le skin joué d'un pick", async () => {
    const g = game({ lcuGameId: 4242 });
    g.picks[0] = { ...g.picks[0], skin: 7 };
    const s = series("", "2026-12-03", [g]);
    const r = await call("PUT", "/api/series", { ...s, id: undefined });
    expect(r.status).toBe(200);
    expect(r.data.series.games[0].picks[0].skin).toBe(7);
  });
});

describe("export en un clic", () => {
  it("accepte une partie avec un ticket valide, la refuse sinon", async () => {
    const t = await call("POST", "/api/export/ticket");
    const summary = { gameId: 999, players: [{ name: "A" }] };
    const bad = await call("POST", "/api/export/upload", { summary }, { authorization: "Bearer faux" });
    expect(bad.status).toBe(401);
    const saved = cookie; cookie = "";
    const ok = await call("POST", "/api/export/upload", { summary }, { authorization: "Bearer " + t.data.ticket });
    cookie = saved;
    expect(ok.status).toBe(200);
    const inbox = await call("GET", "/api/export/inbox");
    expect(inbox.data.items.map((x: { gameId: number }) => x.gameId)).toEqual([999]);
  });
  it("accepte aussi un enregistrement live (timers d'items) et le retire de la boîte", async () => {
    const t = await call("POST", "/api/export/ticket");
    const saved = cookie; cookie = "";
    const live = { recordedAt: "2026-12-03T20:00:00", players: [{ name: "A", champion: "Ahri", purchases: [] }] };
    const ok = await call("POST", "/api/export/upload", { live }, { authorization: "Bearer " + t.data.ticket });
    const both = await call("POST", "/api/export/upload", { live, summary: { gameId: 1, players: [{}] } }, { authorization: "Bearer " + t.data.ticket });
    cookie = saved;
    expect(ok.status).toBe(200);
    expect(both.status).toBe(400);
    const inbox = await call("GET", "/api/export/inbox");
    const k = inbox.data.keys.find((x: number) => x < 0);
    expect(inbox.data.items[inbox.data.keys.indexOf(k)].recordedAt).toBe(live.recordedAt);
    await call("DELETE", "/api/export/inbox", { ids: inbox.data.keys });
    expect((await call("GET", "/api/export/inbox")).data.items).toHaveLength(0);
  });
});

describe("champions de la semaine", () => {
  it("enregistre l'objectif (staff seulement) et refuse une semaine incohérente", async () => {
    const { weekOf } = await import("../src/lib/coach");
    const wk = weekOf();
    const pid = (await call("GET", "/api/state")).data.players[1].id;
    const goal = { pid, week: wk.week, start: wk.start, champs: [{ c: "Ahri", n: 3 }, { c: "ahri", n: 9 }, { c: "Wukong" }] };
    const r = await call("PUT", "/api/champ-goals", goal);
    expect(r.status).toBe(200);
    // Doublon retiré, 5 games par défaut.
    expect(r.data.champs).toEqual([{ c: "Ahri", n: 3 }, { c: "Wukong", n: 5 }]);
    expect((await call("GET", "/api/state")).data.champGoals).toEqual([{ pid, week: wk.week, start: wk.start, champs: r.data.champs }]);
    const tue = new Date(wk.start + 864e5);
    const tueIso = `${tue.getFullYear()}-${String(tue.getMonth() + 1).padStart(2, "0")}-${String(tue.getDate()).padStart(2, "0")}`;
    expect((await call("PUT", "/api/champ-goals", { ...goal, week: tueIso })).status).toBe(400);
    expect((await call("PUT", "/api/champ-goals", { ...goal, start: wk.start + 3 * 864e5 })).status).toBe(400);
    expect((await call("PUT", "/api/champ-goals", { ...goal, pid: "inconnu" })).status).toBe(400);
    expect((await call("PUT", "/api/champ-goals", { ...goal, champs: [{ c: "Ahri", n: 0 }] })).status).toBe(400);
    // Un joueur ne peut pas le modifier.
    const inv = await call("POST", "/api/invites", { role: "player", playerId: pid });
    await call("POST", `/api/invites/${inv.data.token}/accept`, { name: "cg", email: "cg@test.local", password: "motdepasse-test" });
    const saved = cookie;
    cookie = (await call("POST", "/api/login", { email: "cg@test.local", password: "motdepasse-test" })).set!.split(";")[0];
    try {
      expect((await call("PUT", "/api/champ-goals", goal)).status).toBe(403);
      expect((await call("GET", "/api/champ-goals/progress")).status).toBe(200); // lecture : tout le monde
    } finally { cookie = saved; }
    expect((await call("PUT", "/api/champ-goals", { ...goal, champs: [] })).status).toBe(200);
    expect((await call("GET", "/api/state")).data.champGoals).toEqual([]);
  });

  it("lit à part les parties classées et normales de la semaine, sur tous les comptes, sans toucher aux profils", async () => {
    process.env.RIOT_API_KEY = "test";
    const { weekOf, champGoalProgress } = await import("../src/lib/coach");
    const { cacheGet, cachePut } = await import("../server/riot");
    const { db } = await import("../server/db");
    const wk = weekOf();
    const pid = (await call("GET", "/api/state")).data.players[2].id;
    await (await db()).query("update players set riot_id = 'CgMain#EUW', alts = '[\"CgAlt#EUW\"]'::jsonb where id = $1", [pid]);
    const t = (h: number) => Math.min(Date.now() - 1000, wk.start + h * 3600e3);
    // Partie classée déjà lue pour les profils : réutilisée, pas relue chez Riot.
    await cachePut("m:EUW1_9001", { at: t(1), q: 420, parts: [{ p: "PM", c: "Ahri", r: "MIDDLE", w: true, k: 1, d: 1, a: 1 }] }, 3600);
    const M: Record<string, [string, number, string]> = {
      EUW1_9002: ["PM", 400, "Ahri"], EUW1_9003: ["PM", 450, "Ahri"], EUW1_9004: ["PA", 490, "Ahri"], EUW1_9005: ["PA", 440, "MonkeyKing"],
    };
    const calls: string[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url); calls.push(u.pathname + u.search);
      const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
      if (u.pathname.includes("/by-riot-id/CgMain")) return ok({ puuid: "PM" });
      if (u.pathname.includes("/by-riot-id/CgAlt")) return ok({ puuid: "PA" });
      if (u.pathname.endsWith("/by-puuid/PM/ids")) return ok(["EUW1_9001", "EUW1_9002", "EUW1_9003"]);
      if (u.pathname.endsWith("/by-puuid/PA/ids")) return ok(["EUW1_9004", "EUW1_9005"]);
      const id = u.pathname.split("/").pop()!;
      const [p, q, c] = M[id];
      return ok({ info: { gameCreation: t(2), queueId: q, participants: [{ puuid: p, championName: c, teamPosition: "", win: true, kills: 0, deaths: 0, assists: 0 }] } });
    });
    try {
      // Pas d'objectif : aucune lecture chez Riot.
      expect((await call("GET", "/api/champ-goals/progress")).data.games).toEqual({});
      expect(calls).toEqual([]);
      await call("PUT", "/api/champ-goals", { pid, week: wk.week, start: wk.start, champs: [{ c: "Ahri", n: 3 }, { c: "Wukong", n: 2 }] });
      const r = await call("GET", "/api/champ-goals/progress");
      expect(r.status).toBe(200);
      expect(r.data.pending).toBe(false);
      const ids = calls.filter((c) => c.includes("/ids?"));
      expect(ids).toHaveLength(2);
      // Sans filtre « classée », depuis le lundi de la semaine.
      ids.forEach((c) => { expect(c).not.toContain("type="); expect(c).toContain(`startTime=${Math.floor(wk.start / 1000)}`); });
      expect(calls.some((c) => c.endsWith("/EUW1_9001"))).toBe(false);
      const games = r.data.games[pid];
      expect(games.map((g: { id: string }) => g.id).sort()).toEqual(["EUW1_9001", "EUW1_9002", "EUW1_9003", "EUW1_9004", "EUW1_9005"]);
      expect(games.find((g: { id: string }) => g.id === "EUW1_9004").acc).toBe("CgAlt#EUW");
      const goal = (await call("GET", "/api/state")).data.champGoals[0];
      const p = champGoalProgress(goal, games);
      expect(p.rows.map((x) => x.have)).toEqual([3, 1]); // Ahri : classée + normale + partie rapide (pas l'ARAM) ; Wukong : flex
      // Seules les parties classées sont gardées comme parties complètes (réutilisables par les profils).
      expect(await cacheGet("m:EUW1_9005")).toBeTruthy();
      expect(await cacheGet("m:EUW1_9002")).toBeUndefined();
      expect(await cacheGet("m:EUW1_9003")).toBeUndefined();
      // Rien n'est ajouté aux listes des profils (parties classées).
      const prof = await (await db()).query("select key from riot_cache where key in ('rk90:europe:PM', 'rk90:europe:PA') or key like 'prof:%cg%'");
      expect(prof).toEqual([]);
      // Deuxième lecture : tout vient de la base.
      const n = calls.length;
      await call("GET", "/api/champ-goals/progress");
      expect(calls.length).toBe(n);
      // « Mettre à jour » : seule la liste est relue, pas les parties déjà comptées.
      await (await db()).query("update riot_cache set data = jsonb_set(data, '{at}', to_jsonb((extract(epoch from now()) * 1000)::bigint - 120000)) where key like 'wk:%'");
      await call("GET", "/api/champ-goals/progress?refresh=1");
      expect(calls.slice(n).every((c) => c.includes("/ids?"))).toBe(true);
      expect(calls.length).toBe(n + 2);
    } finally {
      vi.stubGlobal("fetch", real);
      await call("PUT", "/api/champ-goals", { pid, week: wk.week, start: wk.start, champs: [] });
      await (await db()).query("update players set riot_id = null, alts = '[]'::jsonb where id = $1", [pid]);
    }
  });
});
