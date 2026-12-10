// Possíveis duplicatas sinalizadas pelo importador, para a revisão humana.
import type { SituacaoDuplicata } from "../../generated/prisma/enums.ts";
import { prisma } from "../../db.js";
import type { Pagina } from "./editais.ts";

const EDITAL = { select: { id: true, titulo: true, numero: true, urlOrigem: true, fonteId: true } } as const;

export async function listarDuplicatas(situacao: SituacaoDuplicata[], { pagina, porPagina }: Pagina) {
  const where = { situacao: { in: situacao } };
  const [duplicatas, total] = await prisma.$transaction([
    prisma.possivelDuplicata.findMany({
      where,
      include: { edital: EDITAL, candidato: EDITAL },
      orderBy: { id: "asc" },
      skip: (pagina - 1) * porPagina,
      take: porPagina,
    }),
    prisma.possivelDuplicata.count({ where }),
  ]);
  return {
    dados: duplicatas.map(({ editalId: _editalId, candidatoId: _candidatoId, ...duplicata }) => duplicata),
    paginacao: { pagina, porPagina, total, totalPaginas: Math.ceil(total / porPagina) },
  };
}
