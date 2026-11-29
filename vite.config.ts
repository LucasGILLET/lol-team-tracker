import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * En développement, sert /api/* avec le même code que la Netlify Function (server/app.ts),
 * sans avoir besoin de netlify-cli. En production, c'est netlify/functions/api.ts qui s'en charge.
 */
function apiDev(): Plugin {
  return {
    name: "api-dev",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith("/api/")) return next();
        try {
          const { handle } = await server.ssrLoadModule("/server/app.ts");
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === "string") headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(", "));
          }
          const hasBody = req.method !== "GET" && req.method !== "HEAD" && chunks.length > 0;
          const request = new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method,
            headers,
            body: hasBody ? Buffer.concat(chunks) : undefined,
          });
          const response: Response = await handle(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => {
            if (k !== "set-cookie") res.setHeader(k, v);
          });
          const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
          if (cookies.length) res.setHeader("set-cookie", cookies);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          server.ssrFixStacktrace(e as Error);
          console.error(e);
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: "Erreur serveur" }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Rend les variables du fichier .env visibles par le code serveur (DATABASE_URL, SESSION_SECRET).
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    plugins: [react(), apiDev()],
    ssr: { external: ["@electric-sql/pglite"] },
  };
});
