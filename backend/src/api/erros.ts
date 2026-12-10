// Erros da API e o tratamento centralizado deles. Toda resposta de erro tem o formato
// { "erro": { "codigo": "...", "mensagem": "...", "detalhes": [...] } }.
import type { NextFunction, Request, Response } from "express";

export interface DetalheErro {
  parametro?: string;
  mensagem: string;
  valor?: unknown;
}

export class ErroApi extends Error {
  status: number;
  codigo: string;
  detalhes: DetalheErro[];

  constructor(status: number, codigo: string, mensagem: string, detalhes: DetalheErro[] = []) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

export function naoEncontrado(recurso: string, id: number): ErroApi {
  return new ErroApi(404, `${recurso.toUpperCase()}_NAO_ENCONTRADO`, `${recurso} #${id} não encontrado.`);
}

export function rotaNaoEncontrada(request: Request, _response: Response, next: NextFunction) {
  next(new ErroApi(404, "ROTA_NAO_ENCONTRADA", `Rota não encontrada: ${request.method} ${request.path}`));
}

/** Usado nas rotas existentes para métodos diferentes de GET: a API é somente leitura. */
export function metodoNaoPermitido(request: Request, response: Response, next: NextFunction) {
  response.set("Allow", "GET, HEAD");
  next(new ErroApi(405, "METODO_NAO_PERMITIDO", `O método ${request.method} não é aceito em ${request.path}; a API é somente leitura.`));
}

export function tratarErros(erro: unknown, _request: Request, response: Response, next: NextFunction) {
  if (response.headersSent) return next(erro);

  let resposta: ErroApi;
  if (erro instanceof ErroApi) {
    resposta = erro;
  } else if (statusDoCliente(erro)) {
    // Erros 4xx do próprio Express, como um caminho com codificação inválida ("/editais/%E0").
    resposta = new ErroApi(statusDoCliente(erro)!, "REQUISICAO_INVALIDA", "A requisição não pôde ser interpretada.");
  } else {
    console.error(erro);
    resposta = new ErroApi(500, "ERRO_INTERNO", "Erro interno ao processar a requisição.");
  }

  const { status, codigo, message: mensagem, detalhes } = resposta;
  response.status(status).json({ erro: { codigo, mensagem, ...(detalhes.length ? { detalhes } : {}) } });
}

function statusDoCliente(erro: unknown): number | null {
  const status = (erro as { status?: unknown })?.status;
  return typeof status === "number" && status >= 400 && status < 500 ? status : null;
}
