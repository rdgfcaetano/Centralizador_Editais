// Controllers de instituições, fontes e possíveis duplicatas (acompanhamento do MVP).
import type { Request, Response } from "express";
import * as z from "zod";
import { SituacaoDuplicata } from "../../generated/prisma/enums.ts";
import { naoEncontrado } from "../erros.ts";
import { listarDuplicatas } from "../servicos/duplicatas.ts";
import { detalharFonte, listarFontes, listarInstituicoes } from "../servicos/fontes.ts";
import { enumeracao, id, lista, paginacao, validar } from "../validacao.ts";

const semParametros = z.strictObject({});

/** GET /instituicoes */
export async function instituicoes(request: Request, response: Response) {
  validar(semParametros, request.query);
  response.json({ dados: await listarInstituicoes() });
}

/** GET /fontes */
export async function fontes(request: Request, response: Response) {
  validar(semParametros, request.query);
  response.json({ dados: await listarFontes() });
}

/** GET /fontes/:id */
export async function fonte(request: Request, response: Response) {
  const { id: fonteId } = validar(z.object({ id }), request.params);
  const { coletas } = validar(
    z.strictObject({ coletas: id.refine((n) => n <= 100, "deve ser no máximo 100").default(10) }),
    request.query,
  );
  const dados = await detalharFonte(fonteId, coletas);
  if (!dados) throw naoEncontrado("Fonte", fonteId);
  response.json({ dados });
}

/** GET /duplicatas */
export async function duplicatas(request: Request, response: Response) {
  const { situacao, pagina, porPagina } = validar(
    z.strictObject({
      situacao: lista(enumeracao(SituacaoDuplicata)).default([SituacaoDuplicata.PENDENTE]),
      ...paginacao(),
    }),
    request.query,
  );
  response.json(await listarDuplicatas(situacao, { pagina, porPagina }));
}
