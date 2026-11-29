import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { db } from "./db";

export type Role = "player" | "coach" | "admin";
export interface Member {
  id: string;
  email: string;
  name: string;
  role: Role;
  player_id: string | null;
}

const RANK: Record<Role, number> = { player: 0, coach: 1, admin: 2 };
export const atLeast = (m: Member, r: Role) => RANK[m.role] >= RANK[r];

const COOKIE = "ltt_sid";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 jours

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return new TextEncoder().encode(s);
  if (process.env.DATABASE_URL) {
    throw new Error("SESSION_SECRET manquant ou trop court (32 caractères minimum).");
  }
  // Développement local avec PGlite uniquement.
  return new TextEncoder().encode("dev-only-secret-dev-only-secret-dev-only");
}

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);

export async function sessionCookie(memberId: string, req: Request): Promise<string> {
  const jwt = await new SignJWT({ sub: memberId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${jwt}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`;
}

export function clearCookie(): string {
  return `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

/** Membre connecté (relu en base à chaque requête : un changement de rôle s'applique tout de suite). */
export async function currentMember(req: Request): Promise<Member | null> {
  const raw = req.headers.get("cookie") || "";
  const m = raw.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  try {
    const { payload } = await jwtVerify(m[1], secret());
    if (!payload.sub) return null;
    const rows = await (await db()).query<Member>(
      "select id, email, name, role, player_id from members where id = $1",
      [payload.sub],
    );
    return rows[0] || null;
  } catch {
    return null;
  }
}
