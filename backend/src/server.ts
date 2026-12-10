// Inicia a API REST. src/db.js carrega o .env da raiz do projeto ao ser importado.
import { criarApp } from "./api/app.ts";

const port = Number.parseInt(process.env.PORT || "3000", 10);

criarApp().listen(port, "127.0.0.1", (error) => {
  if (error) {
    console.error("Não foi possível iniciar a API:", error.message);
    process.exitCode = 1;
    return;
  }
  console.log(`API disponível em http://localhost:${port}`);
});
