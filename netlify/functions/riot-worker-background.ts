import { runWorker, workerKey, kickWorker, noteOrigin } from "../../server/worker";

// Fonction Netlify « background » (suffixe -background) : répond tout de suite, puis lit chez Riot
// les comptes en attente pendant près de 15 minutes. S'il en reste, elle se relance.
export default async (req: Request) => {
  if (req.headers.get("x-worker-key") !== (await workerKey())) return new Response("Accès refusé", { status: 403 });
  try { noteOrigin(new URL(req.url).origin); } catch { /* adresse illisible */ }
  const left = await runWorker(Date.now() + 14 * 60e3);
  // Il en reste : on se relance (le verrou vient d'être rendu, d'où `force` pour ne pas attendre).
  if (left > 0) await kickWorker(true);
  return new Response(null, { status: 202 });
};
