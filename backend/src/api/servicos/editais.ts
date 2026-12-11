// Consultas de editais. Recebem parâmetros já validados pelo controller e devolvem objetos
// prontos para a resposta JSON. O Prisma já faz o papel de repositório, então não há outra camada.
import { Prisma } from "../../generated/prisma/client.ts";
import { AreaEdital, type CategoriaEdital, type EstadoValidacao, type SituacaoEdital } from "../../generated/prisma/enums.ts";
import { prisma } from "../../db.ts";
import { normalizarNumero, normalizarTitulo } from "../../persistencia/normalizacao.js";
import {
  avaliarPrazo,
  dataIso,
  DIAS_EM_BREVE,
  decimal,
  hoje,
  PENDENCIAS_PRAZO_AUSENTE,
  situacaoDoPrazo,
  SITUACOES_PRAZO,
  somarDias,
  verificacaoDesatualizada,
  type Prazo,
  type SituacaoPrazo,
} from "../formatacao.ts";

export interface FiltrosEditais {
  q?: string;
  instituicao?: string[]; // id ou sigla
  fonte?: number[];
  categoria?: CategoriaEdital[];
  area?: AreaEdital[];
  situacao?: SituacaoEdital[];
  prazo?: Prazo[];
  situacaoPrazo?: SituacaoPrazo[];
  prazoDe?: Date;
  prazoAte?: Date;
  validacao?: EstadoValidacao[];
}

// Campos aceitos em ?ordenar=; "-" antes do nome inverte a ordem.
export const ORDENACOES = {
  prazo: "dataFimInscricoes",
  publicacao: "dataPublicacao",
  verificacao: "ultimaVerificacaoEm",
  titulo: "titulo",
  cadastro: "criadoEm",
} as const;

/**
 * Ordenação que não é uma coluna: primeiro os prazos abertos (o mais próximo antes), depois os
 * sem prazo confirmado (os publicados mais recentemente antes) e por último os encerrados (o que
 * fechou mais recentemente antes). Não tem a forma invertida.
 */
export const PRAZO_PROXIMO = "prazoProximo";

export interface Ordem {
  campo: keyof typeof ORDENACOES | typeof PRAZO_PROXIMO;
  direcao: Prisma.SortOrder;
}

export interface Pagina {
  pagina: number;
  porPagina: number;
}

const COM_INSTITUICAO = { fonte: { include: { instituicao: true } } } as const;
type EditalComFonte = Prisma.EditalGetPayload<{ include: typeof COM_INSTITUICAO }>;

export async function listarEditais(filtros: FiltrosEditais, ordem: Ordem, { pagina, porPagina }: Pagina) {
  const where = montarFiltro(filtros);
  const [editais, total] =
    ordem.campo === PRAZO_PROXIMO
      ? await listarPorPrazoProximo(where, (pagina - 1) * porPagina, porPagina)
      : await prisma.$transaction([
          prisma.edital.findMany({
            where,
            include: COM_INSTITUICAO,
            orderBy: [ordenarPor(ordem), { id: ordem.direcao }], // o id desempata, para a paginação ser estável
            skip: (pagina - 1) * porPagina,
            take: porPagina,
          }),
          prisma.edital.count({ where }),
        ]);
  return {
    dados: editais.map(resumir),
    paginacao: { pagina, porPagina, total, totalPaginas: Math.ceil(total / porPagina) },
  };
}

export async function detalharEdital(id: number) {
  const edital = await prisma.edital.findUnique({
    where: { id },
    include: {
      ...COM_INSTITUICAO,
      documentos: { orderBy: [{ removidoEm: { sort: "asc", nulls: "first" } }, { id: "asc" }] },
      duplicatasSuspeitas: { include: { candidato: { select: { id: true, titulo: true } } } },
      candidatoDe: { include: { edital: { select: { id: true, titulo: true } } } },
    },
  });
  if (!edital) return null;

  const { fonte } = edital;
  return {
    ...resumir(edital),
    descricao: edital.descricao,
    pendencias: edital.pendencias,
    evidencias: evidenciasPorCampo(edital.evidencias),
    instituicao: { id: fonte.instituicao.id, sigla: fonte.instituicao.sigla, nome: fonte.instituicao.nome, siteUrl: fonte.instituicao.siteUrl },
    fonte: { id: fonte.id, nome: fonte.nome, url: fonte.url },
    criadoEm: edital.criadoEm,
    atualizadoEm: edital.atualizadoEm,
    documentos: edital.documentos.map((documento) => ({
      id: documento.id,
      titulo: documento.titulo,
      tipo: documento.tipo,
      url: documento.url,
      dataPublicacao: dataIso(documento.dataPublicacao),
      sha256: documento.sha256,
      removidoEm: documento.removidoEm, // deixou de aparecer na fonte; o registro é mantido
    })),
    possiveisDuplicatas: [
      ...edital.duplicatasSuspeitas.map((d) => ({ id: d.id, situacao: d.situacao, criterios: d.criterios, outroEdital: d.candidato })),
      ...edital.candidatoDe.map((d) => ({ id: d.id, situacao: d.situacao, criterios: d.criterios, outroEdital: d.edital })),
    ],
  };
}

/** Eventos do edital em ordem cronológica, ou null se o edital não existir. */
export async function historicoDoEdital(id: number) {
  const edital = await prisma.edital.findUnique({
    where: { id },
    select: { eventos: { orderBy: [{ criadoEm: "asc" }, { id: "asc" }] } },
  });
  return edital?.eventos.map(({ editalId: _editalId, ...evento }) => evento) ?? null;
}

/** Pagina os três grupos de `prazoProximo` em sequência, como se fossem uma lista só. */
async function listarPorPrazoProximo(where: Prisma.EditalWhereInput, skip: number, take: number) {
  const referencia = hoje();
  const grupos: { where: Prisma.EditalWhereInput; orderBy: Prisma.EditalOrderByWithRelationInput[] }[] = [
    {
      where: { AND: [where, PRAZO_CONFIAVEL, { dataFimInscricoes: { gte: referencia } }] },
      orderBy: [{ dataFimInscricoes: "asc" }, { id: "asc" }],
    },
    {
      where: { AND: [where, SEM_PRAZO_CONFIAVEL] },
      orderBy: [{ dataPublicacao: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    },
    {
      where: { AND: [where, PRAZO_CONFIAVEL, { dataFimInscricoes: { lt: referencia } }] },
      orderBy: [{ dataFimInscricoes: "desc" }, { id: "desc" }],
    },
  ];
  const totais = await prisma.$transaction(grupos.map((grupo) => prisma.edital.count({ where: grupo.where })));
  const editais: EditalComFonte[] = [];
  let pular = skip;
  for (const [i, grupo] of grupos.entries()) {
    const faltam = take - editais.length;
    if (faltam <= 0) break;
    if (pular >= totais[i]) {
      pular -= totais[i];
      continue;
    }
    editais.push(...(await prisma.edital.findMany({ ...grupo, include: COM_INSTITUICAO, skip: pular, take: faltam })));
    pular = 0;
  }
  return [editais, totais.reduce((soma, n) => soma + n, 0)] as const;
}

function resumir(edital: EditalComFonte) {
  const { fonte } = edital;
  return {
    id: edital.id,
    titulo: edital.titulo,
    numero: edital.numero,
    categoria: edital.categoria,
    areas: edital.areas,
    situacao: edital.situacao,
    prazo: situacaoDoPrazo(edital.dataFimInscricoes),
    ...avaliarPrazo(
      edital.dataFimInscricoes,
      edital.estadoValidacao,
      situacaoDaEvidencia(edital.evidencias, "data_fim_inscricoes"),
      edital.pendencias,
    ),
    dataPublicacao: dataIso(edital.dataPublicacao),
    dataInicioInscricoes: dataIso(edital.dataInicioInscricoes),
    dataFimInscricoes: dataIso(edital.dataFimInscricoes),
    valorGlobal: decimal(edital.valorGlobal),
    urlOrigem: edital.urlOrigem,
    estadoValidacao: edital.estadoValidacao,
    ultimaVerificacaoEm: edital.ultimaVerificacaoEm,
    verificacaoDesatualizada: verificacaoDesatualizada(edital.ultimaVerificacaoEm),
    instituicao: { id: fonte.instituicao.id, sigla: fonte.instituicao.sigla, nome: fonte.instituicao.nome },
    fonte: { id: fonte.id, nome: fonte.nome },
  };
}

/** O coletor grava as evidências com os nomes do JSON ("data_fim_inscricoes"); a API usa os do edital. */
function evidenciasPorCampo(evidencias: Prisma.JsonValue) {
  if (!evidencias || typeof evidencias !== "object" || Array.isArray(evidencias)) return {};
  return Object.fromEntries(
    Object.entries(evidencias).map(([campo, evidencia]) => [campo.replace(/_(\w)/g, (_, letra: string) => letra.toUpperCase()), evidencia]),
  );
}

/** Situação ("encontrado", "incerto" ou "ausente") da evidência de um campo, com o nome usado pelo coletor. */
function situacaoDaEvidencia(evidencias: Prisma.JsonValue, campo: string): string | null {
  if (!evidencias || typeof evidencias !== "object" || Array.isArray(evidencias)) return null;
  const evidencia = evidencias[campo];
  if (!evidencia || typeof evidencia !== "object" || Array.isArray(evidencia)) return null;
  return typeof evidencia.situacao === "string" ? evidencia.situacao : null;
}

/**
 * Quantos editais há para cada valor dos filtros de instituição, categoria, área, situação, prazo,
 * situação do prazo e validação. Cada contagem aplica todos os outros filtros, mas não o próprio, para que a interface
 * mostre quantos resultados haveria ao acrescentar outro valor ao mesmo filtro. Um edital com várias
 * áreas conta em cada uma delas.
 */
export async function facetasDosEditais(filtros: FiltrosEditais, referencia = hoje()) {
  const sem = (filtro: keyof FiltrosEditais) => montarFiltro({ ...filtros, [filtro]: undefined }, referencia);
  const contar = <T>(grupos: (T & { _count: { _all: number } })[], valor: (grupo: T) => string | null) =>
    grupos
      .map((grupo) => ({ valor: valor(grupo), total: grupo._count._all }))
      .filter((item): item is { valor: string; total: number } => item.valor !== null)
      .sort((a, b) => b.total - a.total || a.valor.localeCompare(b.valor));

  const [total, porFonte, porCategoria, porSituacao, porValidacao, ...contagens] = await prisma.$transaction([
    prisma.edital.count({ where: montarFiltro(filtros, referencia) }),
    prisma.edital.groupBy({ by: ["fonteId"], where: sem("instituicao"), _count: { _all: true }, orderBy: { fonteId: "asc" } }),
    prisma.edital.groupBy({ by: ["categoria"], where: sem("categoria"), _count: { _all: true }, orderBy: { categoria: "asc" } }),
    prisma.edital.groupBy({ by: ["situacao"], where: sem("situacao"), _count: { _all: true }, orderBy: { situacao: "asc" } }),
    prisma.edital.groupBy({ by: ["estadoValidacao"], where: sem("validacao"), _count: { _all: true }, orderBy: { estadoValidacao: "asc" } }),
    ...PRAZOS.map((prazo) => prisma.edital.count({ where: montarFiltro({ ...filtros, prazo: [prazo] }, referencia) })),
    ...SITUACOES_PRAZO.map((situacaoPrazo) =>
      prisma.edital.count({ where: montarFiltro({ ...filtros, situacaoPrazo: [situacaoPrazo] }, referencia) }),
    ),
    ...AREAS.map((area) => prisma.edital.count({ where: montarFiltro({ ...filtros, area: [area] }, referencia) })),
  ]);
  const porPrazo = contagens.slice(0, PRAZOS.length);
  const porSituacaoPrazo = contagens.slice(PRAZOS.length, PRAZOS.length + SITUACOES_PRAZO.length);
  const porArea = contagens.slice(PRAZOS.length + SITUACOES_PRAZO.length);

  // A instituição vem da fonte: as contagens por fonte são somadas por instituição.
  const fontes = await prisma.fonte.findMany({
    where: { id: { in: porFonte.map((grupo) => grupo.fonteId) } },
    select: { id: true, instituicao: { select: { id: true, sigla: true, nome: true } } },
  });
  const instituicoes = new Map<number, { valor: string; id: number; sigla: string | null; nome: string; total: number }>();
  for (const grupo of porFonte) {
    const instituicao = fontes.find((fonte) => fonte.id === grupo.fonteId)!.instituicao;
    const item = instituicoes.get(instituicao.id) ?? { valor: instituicao.sigla ?? String(instituicao.id), ...instituicao, total: 0 };
    item.total += grupo._count._all;
    instituicoes.set(instituicao.id, item);
  }

  return {
    total,
    instituicao: [...instituicoes.values()].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome)),
    categoria: contar(porCategoria, (grupo) => grupo.categoria),
    area: AREAS.map((valor, i) => ({ valor, total: porArea[i] }))
      .filter((item) => item.total > 0)
      .sort((a, b) => b.total - a.total || a.valor.localeCompare(b.valor)),
    situacao: contar(porSituacao, (grupo) => grupo.situacao),
    prazo: PRAZOS.map((valor, i) => ({ valor, total: porPrazo[i] })).filter((item) => item.total > 0),
    situacaoPrazo: SITUACOES_PRAZO.map((valor, i) => ({ valor, total: porSituacaoPrazo[i] })).filter((item) => item.total > 0),
    validacao: contar(porValidacao, (grupo) => grupo.estadoValidacao),
  };
}

const PRAZOS: Prazo[] = ["aberto", "encerrado", "sem_prazo"];
const AREAS = Object.values(AreaEdital);

/**
 * Editais cuja data de fim é confiável, a mesma regra de `verificarPrazo` (formatacao.ts) em forma
 * de consulta: validados por uma pessoa, ou com a data encontrada na última coleta.
 */
const PRAZO_CONFIAVEL: Prisma.EditalWhereInput = {
  dataFimInscricoes: { not: null },
  OR: [
    { estadoValidacao: "VALIDADO" },
    {
      evidencias: { path: ["data_fim_inscricoes", "situacao"], equals: "encontrado" },
      NOT: { pendencias: { hasSome: PENDENCIAS_PRAZO_AUSENTE } },
    },
  ],
};

/**
 * O complemento de PRAZO_CONFIAVEL. Escrito por extenso, e não como NOT dele: sem a evidência
 * (JSON nulo ou sem a chave do prazo), a comparação no SQL dá NULL, NOT NULL continua NULL e o
 * edital sumiria do filtro e das contagens. Os dois testes de nulo cobrem esses casos.
 */
const SEM_PRAZO_CONFIAVEL: Prisma.EditalWhereInput = {
  OR: [
    { dataFimInscricoes: null },
    {
      estadoValidacao: { not: "VALIDADO" },
      OR: [
        { evidencias: { equals: Prisma.AnyNull } },
        { evidencias: { path: ["data_fim_inscricoes", "situacao"], equals: Prisma.AnyNull } },
        { NOT: { evidencias: { path: ["data_fim_inscricoes", "situacao"], equals: "encontrado" } } },
        { pendencias: { hasSome: PENDENCIAS_PRAZO_AUSENTE } },
      ],
    },
  ],
};

function porSituacaoDoPrazo(situacao: SituacaoPrazo, referencia: Date): Prisma.EditalWhereInput {
  const emBreveAte = somarDias(referencia, DIAS_EM_BREVE);
  switch (situacao) {
    case "ABERTO":
      return { AND: [PRAZO_CONFIAVEL, { dataFimInscricoes: { gt: emBreveAte } }] };
    case "ENCERRA_EM_BREVE":
      return { AND: [PRAZO_CONFIAVEL, { dataFimInscricoes: { gte: referencia, lte: emBreveAte } }] };
    case "ENCERRADO":
      return { AND: [PRAZO_CONFIAVEL, { dataFimInscricoes: { lt: referencia } }] };
    case "SEM_PRAZO_CONFIRMADO":
      return SEM_PRAZO_CONFIAVEL;
  }
}

/** Combina os filtros com E; os valores de um mesmo filtro são combinados com OU. */
export function montarFiltro(filtros: FiltrosEditais, referencia = hoje()): Prisma.EditalWhereInput {
  const condicoes: Prisma.EditalWhereInput[] = [];

  // Cada palavra precisa aparecer no título, na descrição ou no número. Título e descrição são
  // comparados na forma normalizada, sem acentos, maiúsculas nem pontuação.
  for (const palavra of filtros.q?.split(/\s+/) ?? []) {
    const normalizada = normalizarTitulo(palavra);
    if (normalizada.length < 2 || normalizada === "no") continue; // "nº" antes de um número e letras soltas
    // "8/2026" não deve encontrar "38/2026": no texto normalizado, o número vem depois de um espaço.
    const trecho: Prisma.StringFilter[] = /^\d+\/\d{4}$/.test(normalizada)
      ? [{ contains: ` ${normalizada}` }, { startsWith: normalizada }]
      : [{ contains: normalizada }];
    condicoes.push({
      OR: [
        ...trecho.map((filtro) => ({ tituloNormalizado: filtro })),
        ...trecho.map((filtro) => ({ descricaoNormalizada: filtro })),
        { numero: normalizarNumero(palavra) },
      ],
    });
  }

  if (filtros.instituicao) {
    const ids = filtros.instituicao.filter((valor) => /^\d+$/.test(valor)).map(Number);
    const siglas = filtros.instituicao.filter((valor) => !/^\d+$/.test(valor));
    condicoes.push({
      fonte: {
        instituicao: {
          OR: [
            ...(ids.length ? [{ id: { in: ids } }] : []),
            ...siglas.map((sigla) => ({ sigla: { equals: sigla, mode: "insensitive" as const } })),
          ],
        },
      },
    });
  }
  if (filtros.fonte) condicoes.push({ fonteId: { in: filtros.fonte } });
  if (filtros.categoria) condicoes.push({ categoria: { in: filtros.categoria } });
  if (filtros.area) condicoes.push({ areas: { hasSome: filtros.area } });
  if (filtros.situacao) condicoes.push({ situacao: { in: filtros.situacao } });
  if (filtros.validacao) condicoes.push({ estadoValidacao: { in: filtros.validacao } });

  if (filtros.prazo) {
    const porPrazo: Record<Prazo, Prisma.EditalWhereInput> = {
      aberto: { dataFimInscricoes: { gte: referencia } },
      encerrado: { dataFimInscricoes: { lt: referencia } },
      sem_prazo: { dataFimInscricoes: null },
    };
    condicoes.push({ OR: filtros.prazo.map((prazo) => porPrazo[prazo]) });
  }
  if (filtros.situacaoPrazo) {
    condicoes.push({ OR: filtros.situacaoPrazo.map((situacao) => porSituacaoDoPrazo(situacao, referencia)) });
  }
  if (filtros.prazoDe) condicoes.push({ dataFimInscricoes: { gte: filtros.prazoDe } });
  if (filtros.prazoAte) condicoes.push({ dataFimInscricoes: { lte: filtros.prazoAte } });

  return { AND: condicoes };
}

function ordenarPor({ campo, direcao }: Ordem): Prisma.EditalOrderByWithRelationInput {
  const coluna = ORDENACOES[campo as keyof typeof ORDENACOES];
  if (coluna === "titulo" || coluna === "criadoEm") return { [coluna]: direcao };
  return { [coluna]: { sort: direcao, nulls: "last" } }; // editais sem a data ficam no fim
}
