// Aplicação Express, separada de server.ts para que os testes possam iniciá-la em uma porta livre.
import express from "express";
import { rotaNaoEncontrada, tratarErros } from "./erros.ts";
import { rotas } from "./rotas.ts";

export function criarApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("json spaces", 2);

  // Consulta pública e somente leitura: a interface pode estar em outra origem (porta).
  app.use((_request, response, next) => {
    response.set("Access-Control-Allow-Origin", "*");
    next();
  });

  app.use(rotas);
  app.use(rotaNaoEncontrada);
  app.use(tratarErros);
  return app;
}
