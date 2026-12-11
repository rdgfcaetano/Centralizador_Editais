// Sprint 8: situação do prazo como filtro, faceta e ordenação (prazoProximo). Os editais de teste
// ficam numa instituição própria (domínio .invalid), criada antes e removida depois, e cobrem cada
// caso da regra de confiança na data (formatacao.ts → verificarPrazo).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Prisma } from "../src/generated/prisma/client.ts";
import { prisma } from "../src/db.ts";
import { normalizarTitulo, normalizarUrl } from "../src/persistencia/normalizacao.js";
import { criarApp } from "../src/api/app.ts";
import { avaliarPrazo, hoje, somarDias } from "../src/api/formatacao.ts";

const SIGLA = "TESTE-PRAZO";
const FONTE_URL = "https://prazo.teste.invalid/editais";
const BASE = "https://prazo.teste.invalid/chamadas/";
const AUSENTE = "campo essencial ausente: data_fim_inscricoes";

let servidor: Server;
let api: string;
const ids: Record<string, number> = {};

const encontrado = { data_fim_inscricoes: { situacao: "encontrado" } };
const incerto = { data_fim_inscricoes: { situacao: "incerto", observacao: "a página e o PDF divergem" } };

/** Editais por caso; `dias` é o fim das inscrições contado a partir de hoje (Brasília). */
const CASOS: Record<string, { dias: number | null; publicacao: string } & Partial<Prisma.EditalUncheckedCreateInput>> = {
  emBreve: { dias: 3, publicacao: "2026-01-01", evidencias: encontrado },
  aberto: { dias: 30, publicacao: "2026-01-02", evidencias: encontrado },
  encerradoPendente: { dias: -2, publicacao: "2026-01-03", evidencias: encontrado },
  encerradoAntigo: { dias: -40, publicacao: "2026-01-04", evidencias: encontrado },
  // A: a última coleta não achou o prazo; o banco guarda a data e a evidência de antes.
  naoReencontrado: { dias: 20, publicacao: "2026-01-05", evidencias: encontrado, pendencias: [AUSENTE], estadoValidacao: "INCOMPLETO" },
  // B: há data, mas nenhuma evidência (JSON nulo ou sem a chave do prazo).
  semEvidencia: { dias: 40, publicacao: "2026-01-06" },
  semChaveDoPrazo: { dias: 45, publicacao: "2026-01-07", evidencias: { titulo: { situacao: "encontrado" } } },
  // C: a validação humana prevalece sobre a evidência incerta.
  validadoIncerto: { dias: 50, publicacao: "2026-01-08", evidencias: incerto, estadoValidacao: "VALIDADO" },
  incerto: { dias: 10, publicacao: "2026-01-09", evidencias: incerto, estadoValidacao: "REQUER_REVISAO" },
  semData: { dias: null, publicacao: "2026-01-10", estadoValidacao: "INCOMPLETO" },
};

async function limpar() {
  const fonte = await prisma.fonte.findUnique({ where: { url: FONTE_URL } });
  if (fonte) {
    await prisma.edital.deleteMany({ where: { fonteId: fonte.id } });
    await prisma.fonte.delete({ where: { id: fonte.id } });
  }
  await prisma.instituicao.deleteMany({ where: { sigla: SIGLA } });
}

before(async () => {
  await limpar();
  const instituicao = await prisma.instituicao.create({ data: { nome: "Instituição de teste do prazo", sigla: SIGLA } });
  const fonte = await prisma.fonte.create({ data: { instituicaoId: instituicao.id, nome: "Fonte de teste do prazo", url: FONTE_URL } });
  for (const [nome, { dias, publicacao, ...dados }] of Object.entries(CASOS)) {
    const titulo = `Chamada de teste do prazo: ${nome}`;
    const edital = await prisma.edital.create({
      data: {
        fonteId: fonte.id,
        titulo,
        urlOrigem: BASE + nome,
        tituloNormalizado: normalizarTitulo(titulo),
        urlOrigemNormalizada: normalizarUrl(BASE + nome)!,
        dataPublicacao: new Date(publicacao),
        dataFimInscricoes: dias === null ? null : somarDias(hoje(), dias),
        ...dados,
      },
    });
    ids[nome] = edital.id;
  }
  servidor = criarApp().listen(0, "127.0.0.1");
  await once(servidor, "listening");
  api = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});

after(async () => {
  servidor?.close();
  await limpar();
  await prisma.$disconnect();
});

async function get(caminho: string) {
  const resposta = await fetch(api + caminho);
  const corpo = await resposta.json();
  assert.equal(resposta.status, 200, JSON.stringify(corpo));
  return corpo;
}

const nomeDe = (id: number) => Object.keys(ids).find((nome) => ids[nome] === id);

async function nomes(filtros: string) {
  const { dados } = await get(`/editais?instituicao=${SIGLA}&porPagina=100&${filtros}`);
  return dados.map((e: { id: number }) => nomeDe(e.id));
}

test("só a data encontrada na última coleta, ou validada, tem situação e dias restantes", async () => {
  const { dados } = await get(`/editais?instituicao=${SIGLA}&porPagina=100`);
  const porNome = Object.fromEntries(
    dados.map((e: Record<string, unknown>) => [nomeDe(e.id as number), [e.situacaoPrazo, e.verificacaoPrazo, e.diasRestantes]]),
  );
  assert.deepEqual(porNome, {
    emBreve: ["ENCERRA_EM_BREVE", "NAO_REVISADO", 3],
    aberto: ["ABERTO", "NAO_REVISADO", 30],
    encerradoPendente: ["ENCERRADO", "NAO_REVISADO", -2],
    encerradoAntigo: ["ENCERRADO", "NAO_REVISADO", -40],
    naoReencontrado: ["SEM_PRAZO_CONFIRMADO", "NAO_REENCONTRADO", null], // caso A
    semEvidencia: ["SEM_PRAZO_CONFIRMADO", "SEM_EVIDENCIA", null], // caso B
    semChaveDoPrazo: ["SEM_PRAZO_CONFIRMADO", "SEM_EVIDENCIA", null], // caso B
    validadoIncerto: ["ABERTO", "CONFIRMADO", 50], // caso C
    incerto: ["SEM_PRAZO_CONFIRMADO", "INCERTO", null],
    semData: ["SEM_PRAZO_CONFIRMADO", "AUSENTE", null],
  });
});

test("o filtro situacaoPrazo segue a mesma regra dos campos da resposta", async () => {
  assert.deepEqual((await nomes("situacaoPrazo=ENCERRA_EM_BREVE")).sort(), ["emBreve"]);
  assert.deepEqual((await nomes("situacaoPrazo=aberto")).sort(), ["aberto", "validadoIncerto"]);
  assert.deepEqual((await nomes("situacaoPrazo=ENCERRADO")).sort(), ["encerradoAntigo", "encerradoPendente"]);
  assert.deepEqual(
    (await nomes("situacaoPrazo=SEM_PRAZO_CONFIRMADO")).sort(),
    ["incerto", "naoReencontrado", "semChaveDoPrazo", "semData", "semEvidencia"],
    "o complemento inclui as evidências nulas ou sem a chave do prazo",
  );
  assert.deepEqual((await nomes("situacaoPrazo=ABERTO,ENCERRA_EM_BREVE&validacao=PENDENTE")).sort(), ["aberto", "emBreve"]);
});

test("a faceta situacaoPrazo divide os editais sem sobra nem repetição", async () => {
  const { dados } = await get(`/editais/facetas?instituicao=${SIGLA}`);
  assert.deepEqual(dados.situacaoPrazo, [
    { valor: "ABERTO", total: 2 },
    { valor: "ENCERRA_EM_BREVE", total: 1 },
    { valor: "ENCERRADO", total: 2 },
    { valor: "SEM_PRAZO_CONFIRMADO", total: 5 },
  ]);
  assert.equal(dados.total, 10);

  const filtrado = (await get(`/editais/facetas?instituicao=${SIGLA}&situacaoPrazo=ENCERRA_EM_BREVE`)).dados;
  assert.equal(filtrado.total, 1);
  assert.equal(filtrado.situacaoPrazo.length, 4, "a contagem ignora o próprio filtro");
});

test("prazoProximo: abertos pelo mais próximo, depois sem prazo confirmado, por último encerrados", async () => {
  const ordem = [
    "emBreve",
    "aberto",
    "validadoIncerto",
    "semData", // sem prazo confirmado: publicados mais recentemente antes
    "incerto",
    "semChaveDoPrazo",
    "semEvidencia",
    "naoReencontrado",
    "encerradoPendente", // encerrados: o que fechou mais recentemente antes
    "encerradoAntigo",
  ];
  assert.deepEqual(await nomes("ordenar=prazoProximo"), ordem);

  // A paginação atravessa os grupos sem repetir nem pular editais.
  const paginas = [];
  for (let pagina = 1; pagina <= 4; pagina++) {
    const corpo = await get(`/editais?instituicao=${SIGLA}&ordenar=prazoProximo&porPagina=3&pagina=${pagina}`);
    assert.equal(corpo.paginacao.total, 10);
    paginas.push(...corpo.dados.map((e: { id: number }) => nomeDe(e.id)));
  }
  assert.deepEqual(paginas, ordem);
  assert.deepEqual(await nomes("ordenar=prazoProximo&situacaoPrazo=ENCERRADO"), ["encerradoPendente", "encerradoAntigo"]);
});

test("situacaoPrazo e ordenar inválidos geram erro 400", async () => {
  const resposta = await fetch(`${api}/editais?situacaoPrazo=hoje&ordenar=-prazoProximo`);
  assert.equal(resposta.status, 400);
  const { erro } = await resposta.json();
  assert.deepEqual(erro.detalhes.map((d: { parametro: string }) => d.parametro).sort(), ["ordenar", "situacaoPrazo"]);
});

test("regra do prazo, sem banco: casos A, B e C", () => {
  const referencia = new Date("2027-03-01T00:00:00Z");
  const fim = new Date("2027-03-20T00:00:00Z");
  assert.equal(avaliarPrazo(fim, "INCOMPLETO", "encontrado", [AUSENTE], referencia).verificacaoPrazo, "NAO_REENCONTRADO");
  assert.equal(avaliarPrazo(fim, "PENDENTE", "ausente", [], referencia).verificacaoPrazo, "NAO_REENCONTRADO");
  assert.deepEqual(avaliarPrazo(fim, "PENDENTE", null, [], referencia), {
    situacaoPrazo: "SEM_PRAZO_CONFIRMADO",
    verificacaoPrazo: "SEM_EVIDENCIA",
    diasRestantes: null,
  });
  assert.deepEqual(avaliarPrazo(fim, "VALIDADO", "incerto", [AUSENTE], referencia), {
    situacaoPrazo: "ABERTO",
    verificacaoPrazo: "CONFIRMADO",
    diasRestantes: 19,
  });
});
