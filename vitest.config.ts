import { defineConfig } from "vitest/config";

// Tests automatiques. Pas de chargement du fichier .env : le serveur tourne sur une base PGlite en mémoire.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: { DATABASE_URL: "", PGLITE_DIR: "memory", SESSION_SECRET: "secret-de-test-uniquement-0123456789abcdef" },
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
