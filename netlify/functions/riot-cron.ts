import { db } from "../../server/db";
import { enqueue, kickWorker, pendingCount } from "../../server/worker";
import { cacheGet, cachePut } from "../../server/riot";

// Fonction planifiée (toutes les 10 minutes) :
// - relance les lectures Riot en attente si le travailleur s'est arrêté ;
// - une fois par jour (après 5 h UTC), demande la mise à jour des comptes de l'équipe
//   (nouvelles parties et rang du jour, pour l'historique de la semaine).
export default async () => {
  if (!process.env.RIOT_API_KEY) return new Response(null, { status: 204 });
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  if (now.getUTCHours() >= 5 && !(await cacheGet(`daily:${day}`))) {
    await cachePut(`daily:${day}`, true, 2 * 86400);
    const d = await db();
    const [team] = await d.query<{ region: string }>("select region from team where id = 1");
    const pls = await d.query<{ riot_id: string | null; alts: string[] | null }>("select riot_id, alts from players where active and riot_id is not null");
    const ids = pls.flatMap((p) => [p.riot_id!, ...(p.alts || [])]).filter(Boolean);
    if (ids.length) await enqueue(ids, team?.region || "euw", "full", Date.now());
  }
  if ((await pendingCount()) > 0) await kickWorker();
  return new Response(null, { status: 204 });
};

export const config = { schedule: "*/10 * * * *" };
