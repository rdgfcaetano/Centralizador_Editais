// Verifica os critérios de conclusão da Sprint 2 contra o banco configurado em DATABASE_URL.
// Cada caso roda em uma transação desfeita ao final, sem alterar os dados existentes.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../src/db.js";
import { normalizarTitulo, normalizarUrl } from "../src/persistencia/normalizacao.js";

class Desfazer extends Error {}

async function emTransacao(fn) {
  try {
    await prisma.$transaction(async (tx) => {
      await fn(tx);
      throw new Desfazer();
    });
  } catch (error) {
    if (!(error instanceof Desfazer)) throw error;
  }
}

// Chaves de comparação obrigatórias desde a Sprint 5, calculadas como no importador.
function chaves(titulo, urlOrigem) {
  return { tituloNormalizado: normalizarTitulo(titulo), urlOrigemNormalizada: normalizarUrl(urlOrigem) };
}

async function criarInstituicao(tx) {
  return tx.instituicao.create({ data: { nome: "Instituição de teste" } });
}

after(() => prisma.$disconnect());

test("cadastra uma instituição e associa fontes a ela", () =>
  emTransacao(async (tx) => {
    const instituicao = await criarInstituicao(tx);
    await tx.fonte.createMany({
      data: [
        { instituicaoId: instituicao.id, nome: "Chamadas", url: "https://teste.invalid/chamadas" },
        { instituicaoId: instituicao.id, nome: "Bolsas", url: "https://teste.invalid/bolsas" },
      ],
    });

    const fontes = await tx.fonte.findMany({ where: { instituicaoId: instituicao.id } });
    assert.equal(fontes.length, 2);
  }));

test("representa um edital com um ou mais documentos", () =>
  emTransacao(async (tx) => {
    const instituicao = await criarInstituicao(tx);
    const edital = await tx.edital.create({
      data: {
        titulo: "Edital de teste",
        urlOrigem: "https://teste.invalid/edital",
        ...chaves("Edital de teste", "https://teste.invalid/edital"),
        fonte: {
          create: { instituicaoId: instituicao.id, nome: "Fonte", url: "https://teste.invalid/fonte" },
        },
        documentos: {
          create: [
            { tipo: "EDITAL", url: "https://teste.invalid/edital.pdf" },
            { tipo: "ANEXO", url: "https://teste.invalid/anexo.pdf" },
          ],
        },
      },
      include: { documentos: true, fonte: { include: { instituicao: true } } },
    });

    assert.equal(edital.documentos.length, 2);
    assert.equal(edital.fonte.instituicao.id, instituicao.id);
  }));

test("mantém ausentes os campos desconhecidos", () =>
  emTransacao(async (tx) => {
    const instituicao = await criarInstituicao(tx);
    const edital = await tx.edital.create({
      data: {
        titulo: "Edital mínimo",
        urlOrigem: "https://teste.invalid/minimo",
        ...chaves("Edital mínimo", "https://teste.invalid/minimo"),
        fonte: {
          create: { instituicaoId: instituicao.id, nome: "Fonte", url: "https://teste.invalid/fonte" },
        },
      },
    });

    for (const campo of [
      "descricao",
      "categoria",
      "situacao",
      "dataPublicacao",
      "dataInicioInscricoes",
      "dataFimInscricoes",
      "ultimaVerificacaoEm",
    ]) {
      assert.equal(edital[campo], null, campo);
    }
    assert.equal(edital.estadoValidacao, "PENDENTE");
  }));

test("aceita os estados de validação atribuídos pelo coletor", () =>
  emTransacao(async (tx) => {
    const instituicao = await criarInstituicao(tx);
    const fonte = await tx.fonte.create({
      data: { instituicaoId: instituicao.id, nome: "Fonte", url: "https://teste.invalid/fonte" },
    });

    for (const estadoValidacao of ["PENDENTE", "INCOMPLETO", "REQUER_REVISAO"]) {
      const edital = await tx.edital.create({
        data: {
          fonteId: fonte.id,
          titulo: `Edital ${estadoValidacao}`,
          urlOrigem: `https://teste.invalid/${estadoValidacao}`,
          ...chaves(`Edital ${estadoValidacao}`, `https://teste.invalid/${estadoValidacao}`),
          estadoValidacao,
        },
      });
      assert.equal(edital.estadoValidacao, estadoValidacao);
    }
  }));

test("impede referências inválidas", async (t) => {
  await t.test("fonte de instituição inexistente", () =>
    emTransacao(async (tx) => {
      await assert.rejects(
        tx.fonte.create({ data: { instituicaoId: -1, nome: "Fonte", url: "https://teste.invalid/x" } }),
        { code: "P2003" },
      );
    }));

  await t.test("documento de edital inexistente", () =>
    emTransacao(async (tx) => {
      await assert.rejects(
        tx.documento.create({ data: { editalId: -1, url: "https://teste.invalid/x.pdf" } }),
        { code: "P2003" },
      );
    }));

  await t.test("exclusão de instituição que ainda possui fontes", () =>
    emTransacao(async (tx) => {
      const instituicao = await criarInstituicao(tx);
      await tx.fonte.create({
        data: { instituicaoId: instituicao.id, nome: "Fonte", url: "https://teste.invalid/fonte" },
      });
      await assert.rejects(tx.instituicao.delete({ where: { id: instituicao.id } }), { code: "P2003" });
    }));
});

test("restrições de valores rejeitam dados inconsistentes", async (t) => {
  async function criarEdital(tx, dados) {
    const instituicao = await criarInstituicao(tx);
    return tx.edital.create({
      data: {
        titulo: "Edital",
        urlOrigem: "https://teste.invalid/edital",
        ...chaves("Edital", "https://teste.invalid/edital"),
        ...dados,
        fonte: {
          create: { instituicaoId: instituicao.id, nome: "Fonte", url: "https://teste.invalid/fonte" },
        },
      },
    });
  }

  await t.test("fim das inscrições antes do início", () =>
    emTransacao(async (tx) => {
      await assert.rejects(
        criarEdital(tx, {
          dataInicioInscricoes: new Date("2027-02-01"),
          dataFimInscricoes: new Date("2027-01-01"),
        }),
        /editais_periodo_inscricoes_check/,
      );
    }));

  await t.test("URL de origem sem http(s)", () =>
    emTransacao(async (tx) => {
      await assert.rejects(criarEdital(tx, { urlOrigem: "ftp://teste.invalid" }), /editais_url_origem_check/);
    }));

  await t.test("título vazio", () =>
    emTransacao(async (tx) => {
      await assert.rejects(criarEdital(tx, { titulo: "   " }), /editais_titulo_check/);
    }));
});

test("excluir um edital remove seus documentos", () =>
  emTransacao(async (tx) => {
    const instituicao = await criarInstituicao(tx);
    const edital = await tx.edital.create({
      data: {
        titulo: "Edital",
        urlOrigem: "https://teste.invalid/edital",
        ...chaves("Edital", "https://teste.invalid/edital"),
        fonte: {
          create: { instituicaoId: instituicao.id, nome: "Fonte", url: "https://teste.invalid/fonte" },
        },
        documentos: { create: [{ url: "https://teste.invalid/edital.pdf" }] },
      },
    });

    await tx.edital.delete({ where: { id: edital.id } });
    assert.equal(await tx.documento.count({ where: { editalId: edital.id } }), 0);
  }));
