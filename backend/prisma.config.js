import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

// Usa o mesmo .env da raiz do projeto lido por src/server.js.
const envPath = path.resolve(import.meta.dirname, "../.env");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.js",
  },
  // Migrations precisam de conexão direta; em bancos com pooler (ex.: Neon) ela vem de DIRECT_URL.
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
  },
});
