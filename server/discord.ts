/** Discord : résumé des séries importées, posté dans un salon de l'équipe via un webhook. */
import { db } from "./db";
import type { SeriesIn } from "./validation";

export const DISCORD_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const frDate = (d: string) => d.split("-").reverse().join("/");

export function discordLine(s: SeriesIn, id: string, origin: string) {
  const w = s.games.filter((g) => g.win).length, l = s.games.length - w;
  const icon = w > l ? "🟢" : w < l ? "🔴" : "⚪";
  const games = s.games.map((g) => (g.win ? "V" : "D")).join(" ");
  const link = `${origin}/${s.kind === "tournoi" ? "tournois" : "scrims"}/${encodeURIComponent(id)}:0`;
  const clean = (t: string) => t.replace(/\s+/g, " ").replace(/[*_~|>`@]/g, "");
  const goal = s.goal ? "\n> Objectif : " + clean(s.goal).slice(0, 200) : "";
  return `${icon} **${s.kind === "tournoi" ? "Match" : "Scrim"} contre ${clean(s.opp)}** — ${w}–${l} (${games}) · ${frDate(s.date)} · [voir](<${link}>)${goal}`;
}

/** Poste un message sur le webhook de l'équipe. Ne bloque jamais l'import : une erreur est seulement renvoyée. */
export async function postDiscord(lines: string[], url?: string): Promise<string | null> {
  const hook = url ?? (await (await db()).query<{ h: string }>("select discord_webhook as h from team where id = 1"))[0]?.h;
  if (!hook || !lines.length) return null;
  try {
    const res = await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: lines.join("\n").slice(0, 1900), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? null : `Discord a répondu ${res.status}.`;
  } catch (e) {
    return "Discord injoignable : " + (e as Error).message;
  }
}
