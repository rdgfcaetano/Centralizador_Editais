// Dados de teste para validar os relacionamentos do modelo inicial.
// Instituições e fontes são as fontes piloto reais da Sprint 1. Editais e documentos
// são fictícios (prefixo "[Teste]" e domínio reservado .invalid) e ilustram registros
// completos, parciais e mínimos; campos não informados permanecem ausentes.
import { prisma } from "../src/db.js";
import { normalizarTitulo, normalizarUrl } from "../src/persistencia/normalizacao.js";

const instituicoes = [
  {
    nome: "Conselho Nacional de Desenvolvimento Científico e Tecnológico",
    sigla: "CNPq",
    siteUrl: "https://www.gov.br/cnpq/pt-br",
    fontes: [
      {
        nome: "Chamadas abertas",
        url: "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas",
        observacoes: "Validar paginação, seletores e eventual API antes da coleta.",
      },
    ],
  },
  {
    nome: "Coordenação de Aperfeiçoamento de Pessoal de Nível Superior",
    sigla: "CAPES",
    siteUrl: "https://www.gov.br/capes/pt-br",
    fontes: [
      {
        nome: "Editais e resultados CAPES",
        url: "https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes/",
      },
    ],
  },
  {
    nome: "Fundação Carlos Chagas Filho de Amparo à Pesquisa do Estado do Rio de Janeiro",
    sigla: "FAPERJ",
    uf: "RJ",
    siteUrl: "https://www.faperj.br",
    fontes: [
      {
        nome: "Lista de editais",
        url: "https://www.faperj.br/?id=28.5.7",
      },
    ],
  },
];

const editais = [
  {
    fonteUrl: "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas",
    titulo: "[Teste] Chamada de apoio a projetos de pesquisa",
    descricao: "Registro completo: todos os campos e mais de um documento.",
    categoria: "FOMENTO",
    situacao: "ABERTO",
    dataPublicacao: new Date("2026-11-03"),
    dataInicioInscricoes: new Date("2026-11-10"),
    dataFimInscricoes: new Date("2027-01-31"),
    urlOrigem: "https://cnpq.exemplo.invalid/chamadas/teste-apoio-projetos",
    ultimaVerificacaoEm: new Date("2026-12-10T12:00:00Z"),
    estadoValidacao: "VALIDADO",
    documentos: [
      {
        titulo: "Texto da chamada",
        tipo: "EDITAL",
        url: "https://cnpq.exemplo.invalid/chamadas/teste-apoio-projetos/chamada.pdf",
        dataPublicacao: new Date("2026-11-03"),
      },
      {
        titulo: "Anexo I — Formulário de proposta",
        tipo: "ANEXO",
        url: "https://cnpq.exemplo.invalid/chamadas/teste-apoio-projetos/anexo-1.pdf",
        dataPublicacao: new Date("2026-11-03"),
      },
      {
        titulo: "Retificação nº 1",
        tipo: "RETIFICACAO",
        url: "https://cnpq.exemplo.invalid/chamadas/teste-apoio-projetos/retificacao-1.pdf",
        dataPublicacao: new Date("2026-11-20"),
      },
    ],
  },
  {
    fonteUrl: "https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes/",
    titulo: "[Teste] Edital de bolsas de doutorado sanduíche",
    descricao: "Registro parcial: situação e período de inscrições não identificados.",
    categoria: "BOLSA",
    dataPublicacao: new Date("2026-10-15"),
    urlOrigem: "https://capes.exemplo.invalid/editais/teste-doutorado-sanduiche",
    documentos: [
      {
        tipo: "EDITAL",
        url: "https://capes.exemplo.invalid/editais/teste-doutorado-sanduiche/edital.pdf",
      },
    ],
  },
  {
    fonteUrl: "https://www.faperj.br/?id=28.5.7",
    titulo: "[Teste] Programa estadual de apoio à pesquisa",
    urlOrigem: "https://faperj.exemplo.invalid/editais/teste-programa-estadual",
    estadoValidacao: "REQUER_REVISAO",
    documentos: [
      {
        url: "https://faperj.exemplo.invalid/editais/teste-programa-estadual/documento.pdf",
      },
    ],
  },
];

async function main() {
  for (const { fontes, ...instituicao } of instituicoes) {
    const { id: instituicaoId } = await prisma.instituicao.upsert({
      where: { nome: instituicao.nome },
      update: instituicao,
      create: instituicao,
    });

    for (const fonte of fontes) {
      await prisma.fonte.upsert({
        where: { url: fonte.url },
        update: { ...fonte, instituicaoId },
        create: { ...fonte, instituicaoId },
      });
    }
  }

  for (const { fonteUrl, documentos, ...edital } of editais) {
    const existente = await prisma.edital.findFirst({ where: { urlOrigem: edital.urlOrigem } });
    if (existente) continue;

    await prisma.edital.create({
      data: {
        ...edital,
        tituloNormalizado: normalizarTitulo(edital.titulo),
        descricaoNormalizada: edital.descricao ? normalizarTitulo(edital.descricao) : null,
        urlOrigemNormalizada: normalizarUrl(edital.urlOrigem),
        fonte: { connect: { url: fonteUrl } },
        documentos: { create: documentos },
      },
    });
  }

  const resumo = await prisma.instituicao.findMany({
    orderBy: { sigla: "asc" },
    select: {
      sigla: true,
      fontes: {
        select: {
          nome: true,
          editais: { select: { titulo: true, _count: { select: { documentos: true } } } },
        },
      },
    },
  });

  for (const { sigla, fontes } of resumo) {
    for (const fonte of fontes) {
      console.log(`${sigla} — ${fonte.nome}`);
      for (const edital of fonte.editais) {
        console.log(`  ${edital.titulo} (${edital._count.documentos} documento(s))`);
      }
    }
  }
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
