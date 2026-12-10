// Consultas de instituições, fontes e coletas, para os filtros da interface e para acompanhar
// o estado das coletas e da validação dos editais no MVP.
import type { Coleta, EstadoValidacao, Fonte, Instituicao } from "../../generated/prisma/client.ts";
import { prisma } from "../../db.js";

export function listarInstituicoes() {
  return prisma.instituicao.findMany({
    select: { id: true, sigla: true, nome: true, uf: true, siteUrl: true },
    orderBy: { nome: "asc" },
  });
}

export async function listarFontes() {
  const fontes = await prisma.fonte.findMany({ include: { instituicao: true }, orderBy: { id: "asc" } });
  const [contagens, ultimasColetas] = await Promise.all([
    contarEditais(),
    prisma.coleta.findMany({ distinct: ["fonteId"], orderBy: [{ fonteId: "asc" }, { iniciadaEm: "desc" }] }),
  ]);
  return fontes.map((fonte) => ({
    ...resumir(fonte, contagens.get(fonte.id)),
    ultimaColeta: resumirColeta(ultimasColetas.find((coleta) => coleta.fonteId === fonte.id)),
  }));
}

/** A fonte com as últimas `coletas` execuções importadas, ou null se ela não existir. */
export async function detalharFonte(id: number, coletas = 10) {
  const fonte = await prisma.fonte.findUnique({
    where: { id },
    include: { instituicao: true, coletas: { orderBy: { iniciadaEm: "desc" }, take: coletas } },
  });
  if (!fonte) return null;
  return {
    ...resumir(fonte, (await contarEditais(id)).get(id)),
    observacoes: fonte.observacoes,
    coletas: fonte.coletas.map(resumirColeta),
  };
}

type Contagem = { total: number; porValidacao: Partial<Record<EstadoValidacao, number>> };

/** Editais de cada fonte por estado de validação. */
async function contarEditais(fonteId?: number) {
  const grupos = await prisma.edital.groupBy({
    by: ["fonteId", "estadoValidacao"],
    where: fonteId ? { fonteId } : {},
    _count: { _all: true },
  });
  const contagens = new Map<number, Contagem>();
  for (const grupo of grupos) {
    const contagem = contagens.get(grupo.fonteId) ?? { total: 0, porValidacao: {} };
    contagem.total += grupo._count._all;
    contagem.porValidacao[grupo.estadoValidacao] = grupo._count._all;
    contagens.set(grupo.fonteId, contagem);
  }
  return contagens;
}

function resumir(fonte: Fonte & { instituicao: Instituicao }, editais: Contagem = { total: 0, porValidacao: {} }) {
  return {
    id: fonte.id,
    nome: fonte.nome,
    url: fonte.url,
    tipoAcesso: fonte.tipoAcesso,
    ativa: fonte.ativa,
    ultimaVerificacaoEm: fonte.ultimaVerificacaoEm,
    instituicao: { id: fonte.instituicao.id, sigla: fonte.instituicao.sigla, nome: fonte.instituicao.nome },
    editais,
  };
}

function resumirColeta(coleta: Coleta | undefined) {
  if (!coleta) return null;
  const { fonteId: _fonteId, importadaEm: _importadaEm, ...dados } = coleta;
  return dados;
}
