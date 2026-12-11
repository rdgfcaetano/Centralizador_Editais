// Inicia a API REST. src/db.ts carrega o .env da raiz do projeto ao ser importado.
// Na Vercel, a aplicação exportada recebe as requisições e não é preciso abrir uma porta.
// A Vercel só reconhece este arquivo como entrada se ele importar "express"; o tipo é suficiente.
import type { Express } from "express";
import { criarApp } from "./api/app.ts";

const app: Express = criarApp();

if (!process.env.VERCEL) {
  const port = Number.parseInt(process.env.PORT || "3000", 10);

  app.listen(port, "127.0.0.1", (error) => {
    if (error) {
      console.error("Não foi possível iniciar a API:", error.message);
      process.exitCode = 1;
      return;
    }
    console.log(`API disponível em http://localhost:${port}`);
  });
}

export default app;
