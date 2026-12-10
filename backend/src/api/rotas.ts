// Endpoints da API. Todos são somente leitura; outros métodos recebem 405.
import { Router, type RequestHandler } from "express";
import * as editais from "./controllers/editais.ts";
import * as fontes from "./controllers/fontes.ts";
import { metodoNaoPermitido } from "./erros.ts";

export const rotas = Router();

const ENDPOINTS: [string, RequestHandler, string][] = [
  ["/editais", editais.listar, "Lista editais com filtros, paginação e ordenação"],
  ["/editais/facetas", editais.facetas, "Contagem de editais por valor de cada filtro, com os filtros da listagem"],
  ["/editais/:id", editais.detalhar, "Detalhes de um edital, com documentos de origem e possíveis duplicatas"],
  ["/editais/:id/historico", editais.historico, "Alterações registradas nas coletas"],
  ["/instituicoes", fontes.instituicoes, "Instituições cadastradas"],
  ["/fontes", fontes.fontes, "Fontes, última coleta e editais por estado de validação"],
  ["/fontes/:id", fontes.fonte, "Uma fonte e suas coletas recentes"],
  ["/duplicatas", fontes.duplicatas, "Possíveis duplicatas (padrão: pendentes de revisão)"],
];

for (const [caminho, controller] of ENDPOINTS) {
  rotas.route(caminho).get(controller).all(metodoNaoPermitido);
}

rotas
  .route("/")
  .get((_request, response) => {
    response.json({
      servico: "centralizador-api",
      documentacao: "documentação/API_SPRINT_6.md",
      endpoints: ENDPOINTS.map(([caminho, , descricao]) => ({ metodo: "GET", caminho, descricao })),
    });
  })
  .all(metodoNaoPermitido);

rotas
  .route("/health")
  .get((_request, response) => {
    response.json({ status: "ok", service: "centralizador-api" });
  })
  .all(metodoNaoPermitido);
