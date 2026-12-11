import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { configurarConexao } from "./conexao.ts";
import { PrismaClient } from "./generated/prisma/client.ts";

const envPath = path.resolve(import.meta.dirname, "../../.env");
if (process.env.DATABASE_URL === undefined && fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL não definida. Configure-a no arquivo .env da raiz do projeto.");
}

export const prisma = new PrismaClient({
  adapter: new PrismaPg(configurarConexao(process.env.DATABASE_URL, process.env.DATABASE_CA)),
});
