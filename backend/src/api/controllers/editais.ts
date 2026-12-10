// Controllers de editais: validam os parâmetros da requisição, chamam o serviço e montam a resposta.
import type { Request, Response } from "express";
import * as z from "zod";
import { AreaEdital, CategoriaEdital, EstadoValidacao, SituacaoEdital } from "../../generated/prisma/enums.ts";
import { naoEncontrado } from "../erros.ts";
import { SITUACOES_PRAZO, type SituacaoPrazo } from "../formatacao.ts";
import {
  detalharEdital,
  facetasDosEditais,
  historicoDoEdital,
  listarEditais,
  ORDENACOES,
  PRAZO_PROXIMO,
  type Ordem,
} from "../servicos/editais.ts";
import { data, enumeracao, id, lista, paginacao, validar } from "../validacao.ts";

const CAMPOS_DE_ORDENACAO = Object.keys(ORDENACOES) as (keyof typeof ORDENACOES)[];

// Filtros comuns à listagem e às facetas.
const camposDeFiltro = {
  q: z.string().trim().min(2, "informe ao menos 2 caracteres").max(200, "informe no máximo 200 caracteres").optional(),
  instituicao: lista(z.string().max(50)).optional(),
  fonte: lista(id).optional(),
  categoria: lista(enumeracao(CategoriaEdital)).optional(),
  area: lista(enumeracao(AreaEdital)).optional(),
  situacao: lista(enumeracao(SituacaoEdital)).optional(),
  prazo: lista(z.enum(["aberto", "encerrado", "sem_prazo"])).optional(),
  situacaoPrazo: lista(enumeracao(Object.fromEntries(SITUACOES_PRAZO.map((s) => [s, s])) as Record<SituacaoPrazo, SituacaoPrazo>)).optional(),
  prazoDe: data.optional(),
  prazoAte: data.optional(),
  validacao: lista(enumeracao(EstadoValidacao)).optional(),
};

function comPeriodoValido<T extends z.ZodType<{ prazoDe?: Date; prazoAte?: Date }>>(esquema: T) {
  return esquema.refine((f) => !f.prazoDe || !f.prazoAte || f.prazoDe <= f.prazoAte, {
    message: "deve ser anterior ou igual a prazoAte",
    path: ["prazoDe"],
  });
}

const esquemaListagem = comPeriodoValido(
  z.strictObject({
    ...camposDeFiltro,
    ordenar: z
      .enum([...CAMPOS_DE_ORDENACAO, ...CAMPOS_DE_ORDENACAO.map((campo) => `-${campo}` as const), PRAZO_PROXIMO])
      .default("-publicacao"),
    ...paginacao(),
  }),
);

const esquemaFacetas = comPeriodoValido(z.strictObject(camposDeFiltro));

const esquemaId = z.object({ id });

/** GET /editais */
export async function listar(request: Request, response: Response) {
  const { ordenar, pagina, porPagina, ...filtros } = validar(esquemaListagem, request.query);
  const ordem = {
    campo: ordenar.replace(/^-/, "") as Ordem["campo"],
    direcao: ordenar.startsWith("-") ? ("desc" as const) : ("asc" as const),
  };
  response.json(await listarEditais(filtros, ordem, { pagina, porPagina }));
}

/** GET /editais/facetas */
export async function facetas(request: Request, response: Response) {
  response.json({ dados: await facetasDosEditais(validar(esquemaFacetas, request.query)) });
}

/** GET /editais/:id */
export async function detalhar(request: Request, response: Response) {
  const { id } = validar(esquemaId, request.params);
  const edital = await detalharEdital(id);
  if (!edital) throw naoEncontrado("Edital", id);
  response.json({ dados: edital });
}

/** GET /editais/:id/historico */
export async function historico(request: Request, response: Response) {
  const { id } = validar(esquemaId, request.params);
  const eventos = await historicoDoEdital(id);
  if (!eventos) throw naoEncontrado("Edital", id);
  response.json({ dados: eventos });
}
