/**
 * Accès base de données.
 * - DATABASE_URL défini  -> Neon (driver HTTP serverless), en local comme sur Netlify.
 * - sinon (dev local)     -> PGlite : un Postgres embarqué stocké dans .data/pglite.
 */
import { SCHEMA_SQL as schemaSql } from "./schema";

export type Stmt = [text: string, params?: unknown[]];

interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  tx(stmts: Stmt[]): Promise<void>;
}

const G = globalThis as unknown as { __ltt_db?: Promise<Db> };

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  // Garde-fou : les tests automatiques ne doivent jamais toucher la vraie base.
  if (process.env.VITEST && url) throw new Error("Tests : DATABASE_URL doit être vide (base en mémoire uniquement).");
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    return {
      query: async (text, params = []) => (await sql(text, params)) as never,
      tx: async (stmts) => {
        await sql.transaction(stmts.map(([t, p]) => sql(t, p ?? [])));
      },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const path = await import("node:path");
  const fs = await import("node:fs");
  // PGLITE_DIR=memory : base jetable en mémoire (tests automatiques).
  const mem = process.env.PGLITE_DIR === "memory";
  const dir = path.resolve(process.cwd(), process.env.PGLITE_DIR && !mem ? process.env.PGLITE_DIR : ".data/pglite");
  if (!mem) fs.mkdirSync(path.dirname(dir), { recursive: true });
  const pg = mem ? new PGlite() : new PGlite(dir);
  await pg.waitReady;
  // Fermeture propre sur Ctrl+C : évite de laisser un verrou (postmaster.pid) qui bloque le redémarrage.
  const close = () => { void pg.close().catch(() => undefined).finally(() => process.exit(0)); };
  if (!mem) { process.once("SIGINT", close); process.once("SIGTERM", close); }
  return {
    query: async (text, params = []) => (await pg.query(text, params)).rows as never,
    tx: async (stmts) => {
      await pg.transaction(async (t) => {
        for (const [text, params] of stmts) await t.query(text, params ?? []);
      });
    },
  };
}

async function init(): Promise<Db> {
  const db = await connect();
  // Le schéma est idempotent : chaque instruction est exécutée une à une.
  for (const stmt of schemaSql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) {
    await db.query(stmt);
  }
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from players");
  if (!n) {
    const roles = ["Top", "Jungle", "Mid", "ADC", "Support"];
    await db.tx(roles.map((r, i) => ["insert into players (id, name, role, sort) values ($1, $2, $3, $4)", ["p" + i, "Joueur " + (i + 1), r, i]]));
  }
  return db;
}

export function db(): Promise<Db> {
  if (!G.__ltt_db) G.__ltt_db = init().catch((e) => { G.__ltt_db = undefined; throw e; });
  return G.__ltt_db;
}
