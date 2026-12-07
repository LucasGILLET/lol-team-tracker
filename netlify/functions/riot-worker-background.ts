import { runWorker, workerKey, kickWorker } from "../../server/worker";

// Fonction Netlify « background » (suffixe -background) : répond tout de suite, puis lit chez Riot
// les comptes en attente pendant près de 15 minutes. S'il en reste, elle se relance.
export default async (req: Request) => {
  if (req.headers.get("x-worker-key") !== (await workerKey())) return new Response("Accès refusé", { status: 403 });
  const left = await runWorker(Date.now() + 14 * 60e3);
  if (left > 0) await kickWorker();
  return new Response(null, { status: 202 });
};
