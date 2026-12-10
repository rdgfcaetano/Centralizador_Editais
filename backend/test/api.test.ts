// Verifica os critérios de conclusão da Sprint 6 fazendo chamadas HTTP à API, iniciada em uma
// porta livre, contra o banco de DATABASE_URL. Os editais de teste ficam em uma instituição
// própria (domínio .invalid), criada antes e removida depois; os filtros usam essa instituição
// para que os dados reais do banco não alterem os resultados.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Prisma } from "../src/generated/prisma/client.ts";
import { prisma } from "../src/db.js";
import { normalizarTitulo, normalizarUrl } from "../src/persistencia/normalizacao.js";
import { criarApp } from "../src/api/app.ts";
import { avaliarPrazo, verificacaoDesatualizada } from "../src/api/formatacao.ts";

const SIGLA = "TESTE-API";
const FONTE_URL = "https://api.teste.invalid/editais";
const BASE = "https://api.teste.invalid/chamadas/";

let servidor: Server;
let api: string;
const ids: Record<string, number> = {};

async function limpar() {
  const fonte = await prisma.fonte.findUnique({ where: { url: FONTE_URL } });
  if (fonte) {
    await prisma.edital.deleteMany({ where: { fonteId: fonte.id } }); // documentos, eventos e duplicatas em cascata
    await prisma.fonte.delete({ where: { id: fonte.id } });
  }
  await prisma.instituicao.deleteMany({ where: { sigla: SIGLA } });
}

function edital(slug: string, titulo: string, dados: Partial<Prisma.EditalUncheckedCreateInput> = {}) {
  const descricao = dados.descricao ?? null;
  return {
    titulo,
    urlOrigem: BASE + slug,
    tituloNormalizado: normalizarTitulo(titulo),
    urlOrigemNormalizada: normalizarUrl(BASE + slug)!,
    descricaoNormalizada: descricao ? normalizarTitulo(descricao) : null,
    ...dados,
  };
}

before(async () => {
  await limpar();
  const instituicao = await prisma.instituicao.create({ data: { nome: "Instituição de teste da API", sigla: SIGLA } });
  const fonte = await prisma.fonte.create({ data: { instituicaoId: instituicao.id, nome: "Fonte de teste da API", url: FONTE_URL } });

  const registros = {
    bolsas: edital("bolsas", "Chamada nº 08/2026 - Bolsas de iniciação", {
      numero: "8/2026",
      categoria: "BOLSA",
      areas: ["EDUCACAO", "HISTORIA"],
      descricao: "Bolsas para a região amazônica.",
      dataPublicacao: new Date("2026-01-05"),
      dataFimInscricoes: new Date("2099-03-31"),
      estadoValidacao: "VALIDADO",
    }),
    fomento: edital("fomento", "Chamada nº 38/2026 - Apoio à inovação", {
      numero: "38/2026",
      categoria: "FOMENTO",
      areas: ["HISTORIA"],
      situacao: "ABERTO",
      valorGlobal: "3000000.00",
      dataPublicacao: new Date("2026-02-10"),
      dataFimInscricoes: new Date("2099-01-15"),
      evidencias: { data_fim_inscricoes: { situacao: "encontrado" } },
    }),
    encerrado: edital("encerrado", "Chamada nº 3/2020 - Bolsas encerradas", {
      numero: "3/2020",
      categoria: "BOLSA",
      dataPublicacao: new Date("2020-01-02"),
      dataFimInscricoes: new Date("2020-02-01"),
      estadoValidacao: "REQUER_REVISAO",
      evidencias: { data_fim_inscricoes: { situacao: "incerto", observacao: "a página e o PDF divergem" } },
    }),
    semPrazo: edital("sem-prazo", "Programa permanente de cooperação", { estadoValidacao: "INCOMPLETO" }),
  };
  for (const [nome, dados] of Object.entries(registros)) {
    ids[nome] = (await prisma.edital.create({ data: { ...dados, fonteId: fonte.id } })).id;
  }

  await prisma.documento.createMany({
    data: [
      { editalId: ids.fomento, url: `${BASE}fomento/edital.pdf`, titulo: "Chamada", tipo: "EDITAL" },
      { editalId: ids.fomento, url: `${BASE}fomento/retificacao.pdf`, titulo: "Retificação", tipo: "RETIFICACAO" },
      { editalId: ids.fomento, url: `${BASE}fomento/antigo.pdf`, titulo: "Anexo antigo", tipo: "ANEXO", removidoEm: new Date("2026-03-01") },
    ],
  });
  await prisma.eventoEdital.createMany({
    data: [
      { editalId: ids.fomento, tipo: "CRIADO", valorNovo: { titulo: "Chamada nº 38/2026" } },
      { editalId: ids.fomento, tipo: "CAMPO_ALTERADO", campo: "dataFimInscricoes", valorAnterior: "2098-12-01", valorNovo: "2099-01-15" },
    ],
  });
  await prisma.possivelDuplicata.create({
    data: { editalId: ids.semPrazo, candidatoId: ids.fomento, criterios: ["titulo_semelhante:0.81"] },
  });

  servidor = criarApp().listen(0, "127.0.0.1");
  await once(servidor, "listening");
  api = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});

after(async () => {
  servidor?.close();
  await limpar();
  await prisma.$disconnect();
});

async function get(caminho: string, init?: RequestInit) {
  const resposta = await fetch(api + caminho, init);
  return { status: resposta.status, corpo: await resposta.json() };
}

/** Ids, na ordem da resposta, dos editais de teste que atendem aos filtros. */
async function idsDe(filtros: string) {
  const { status, corpo } = await get(`/editais?instituicao=${SIGLA}&${filtros}`);
  assert.equal(status, 200, JSON.stringify(corpo));
  return corpo.dados.map((e: { id: number }) => e.id);
}

test("lista os editais persistidos com paginação", async () => {
  const primeira = await get(`/editais?instituicao=${SIGLA}&porPagina=3`);
  assert.equal(primeira.status, 200);
  assert.deepEqual(primeira.corpo.paginacao, { pagina: 1, porPagina: 3, total: 4, totalPaginas: 2 });
  assert.equal(primeira.corpo.dados.length, 3);

  const segunda = await get(`/editais?instituicao=${SIGLA}&porPagina=3&pagina=2`);
  assert.equal(segunda.corpo.dados.length, 1);
  const todos = [...primeira.corpo.dados, ...segunda.corpo.dados].map((e: { id: number }) => e.id);
  assert.equal(new Set(todos).size, 4, "as páginas não se repetem");

  const item = primeira.corpo.dados.find((e: { id: number }) => e.id === ids.fomento);
  assert.equal(item.prazo, "aberto");
  assert.equal(item.dataFimInscricoes, "2099-01-15");
  assert.equal(item.valorGlobal, "3000000.00");
  assert.deepEqual(item.instituicao.sigla, SIGLA);
});

test("ordena pelo campo pedido, com editais sem a data no fim", async () => {
  assert.deepEqual(await idsDe("ordenar=prazo"), [ids.encerrado, ids.fomento, ids.bolsas, ids.semPrazo]);
  assert.deepEqual(await idsDe("ordenar=-prazo"), [ids.bolsas, ids.fomento, ids.encerrado, ids.semPrazo]);
  assert.deepEqual(await idsDe("ordenar=-publicacao"), [ids.fomento, ids.bolsas, ids.encerrado, ids.semPrazo]);
});

test("busca por palavra-chave sem diferenciar acentos, no título, na descrição e no número", async () => {
  assert.deepEqual(await idsDe("q=INOVACAO"), [ids.fomento]);
  assert.deepEqual(await idsDe("q=amazonica"), [ids.bolsas], "palavra só na descrição");
  assert.deepEqual(await idsDe("q=bolsas&ordenar=prazo"), [ids.encerrado, ids.bolsas]);
  assert.deepEqual(await idsDe("q=8/2026"), [ids.bolsas], "8/2026 não encontra 38/2026");
  assert.deepEqual(await idsDe(`q=${encodeURIComponent("nº 08/2026")}`), [ids.bolsas]);
});

test("combina filtros de categoria, situação, prazo e validação", async () => {
  assert.deepEqual(await idsDe("categoria=bolsa&prazo=aberto"), [ids.bolsas]);
  assert.deepEqual(await idsDe("categoria=BOLSA,FOMENTO&ordenar=prazo"), [ids.encerrado, ids.fomento, ids.bolsas]);
  assert.deepEqual(await idsDe("situacao=ABERTO"), [ids.fomento]);
  assert.deepEqual(await idsDe("prazo=encerrado,sem_prazo&ordenar=prazo"), [ids.encerrado, ids.semPrazo]);
  assert.deepEqual(await idsDe("prazoDe=2099-01-01&prazoAte=2099-02-01"), [ids.fomento]);
  assert.deepEqual(await idsDe("validacao=validado,incompleto&ordenar=titulo"), [ids.bolsas, ids.semPrazo]);
  assert.deepEqual(await idsDe("q=bolsas&prazo=aberto&validacao=REQUER_REVISAO"), []);
});

test("filtra por área e conta um edital em cada uma de suas áreas", async () => {
  assert.deepEqual(await idsDe("area=educacao"), [ids.bolsas]);
  assert.deepEqual(await idsDe("area=EDUCACAO,HISTORIA&ordenar=prazo"), [ids.fomento, ids.bolsas]);
  assert.deepEqual(await idsDe("area=MILITAR"), []);
  const { dados } = (await get(`/editais/facetas?instituicao=${SIGLA}&area=EDUCACAO`)).corpo;
  assert.equal(dados.total, 1);
  assert.deepEqual(dados.area, [{ valor: "HISTORIA", total: 2 }, { valor: "EDUCACAO", total: 1 }], "sem o próprio filtro e sem áreas vazias");
  assert.equal((await get("/editais?area=culinaria")).status, 400);
});

test("informa se o prazo é confirmado, não revisado, incerto ou ausente", async () => {
  const { corpo } = await get(`/editais?instituicao=${SIGLA}`);
  const porId = new Map(corpo.dados.map((e: { id: number }) => [e.id, e]));
  const prazo = (id: number) => {
    const { prazo, situacaoPrazo, verificacaoPrazo, diasRestantes } = porId.get(id) as Record<string, unknown>;
    return { prazo, situacaoPrazo, verificacaoPrazo, temDias: diasRestantes !== null };
  };
  assert.deepEqual(prazo(ids.bolsas), { prazo: "aberto", situacaoPrazo: "ABERTO", verificacaoPrazo: "CONFIRMADO", temDias: true });
  assert.deepEqual(prazo(ids.fomento), { prazo: "aberto", situacaoPrazo: "ABERTO", verificacaoPrazo: "NAO_REVISADO", temDias: true });
  assert.deepEqual(
    prazo(ids.encerrado),
    { prazo: "encerrado", situacaoPrazo: "SEM_PRAZO_CONFIRMADO", verificacaoPrazo: "INCERTO", temDias: false },
    "uma data incerta não é apresentada como encerrada",
  );
  assert.deepEqual(prazo(ids.semPrazo), { prazo: "sem_prazo", situacaoPrazo: "SEM_PRAZO_CONFIRMADO", verificacaoPrazo: "AUSENTE", temDias: false });
});

test("considera em breve o prazo que termina em até 7 dias, contados em Brasília", () => {
  const hoje = new Date("2027-03-01T00:00:00Z");
  const situacao = (fim: string) => avaliarPrazo(new Date(`${fim}T00:00:00Z`), "PENDENTE", "encontrado", [], hoje);
  assert.deepEqual(situacao("2027-03-01"), { situacaoPrazo: "ENCERRA_EM_BREVE", verificacaoPrazo: "NAO_REVISADO", diasRestantes: 0 });
  assert.equal(situacao("2027-03-08").situacaoPrazo, "ENCERRA_EM_BREVE");
  assert.equal(situacao("2027-03-09").situacaoPrazo, "ABERTO");
  assert.deepEqual(situacao("2027-02-28"), { situacaoPrazo: "ENCERRADO", verificacaoPrazo: "NAO_REVISADO", diasRestantes: -1 });
  assert.equal(avaliarPrazo(new Date("2027-03-05"), "VALIDADO", "incerto", [], hoje).verificacaoPrazo, "CONFIRMADO", "a revisão humana prevalece");
});

test("avisa quando o edital não é encontrado na fonte há mais de 3 dias", async () => {
  const agora = new Date("2027-03-10T12:00:00Z");
  assert.equal(verificacaoDesatualizada(new Date("2027-03-07T12:00:00Z"), agora), false);
  assert.equal(verificacaoDesatualizada(new Date("2027-03-07T11:59:00Z"), agora), true);
  assert.equal(verificacaoDesatualizada(null, agora), true, "nunca verificado");

  const { corpo } = await get(`/editais/${ids.fomento}`);
  assert.equal(corpo.dados.verificacaoDesatualizada, true);
});

test("conta os editais por valor de cada filtro, sem aplicar o próprio filtro", async () => {
  const todos = await get(`/editais/facetas?instituicao=${SIGLA}`);
  assert.equal(todos.status, 200, JSON.stringify(todos.corpo));
  const { dados } = todos.corpo;
  assert.equal(dados.total, 4);
  assert.deepEqual(dados.categoria, [{ valor: "BOLSA", total: 2 }, { valor: "FOMENTO", total: 1 }], "editais sem categoria não entram");
  assert.deepEqual(dados.situacao, [{ valor: "ABERTO", total: 1 }]);
  assert.deepEqual(dados.prazo, [{ valor: "aberto", total: 2 }, { valor: "encerrado", total: 1 }, { valor: "sem_prazo", total: 1 }]);
  assert.equal(dados.validacao.length, 4);
  const instituicao = dados.instituicao.find((i: { valor: string }) => i.valor === SIGLA);
  assert.deepEqual(instituicao, { valor: SIGLA, id: instituicao.id, sigla: SIGLA, nome: "Instituição de teste da API", total: 4 });

  const bolsas = (await get(`/editais/facetas?instituicao=${SIGLA}&categoria=BOLSA&q=bolsas`)).corpo.dados;
  assert.equal(bolsas.total, 2);
  assert.deepEqual(bolsas.categoria, [{ valor: "BOLSA", total: 2 }], "a busca vale para as outras categorias");
  assert.deepEqual(bolsas.prazo, [{ valor: "aberto", total: 1 }, { valor: "encerrado", total: 1 }]);
  // A contagem de instituições ignora o filtro de instituição, mas não os demais (outras podem ter bolsas).
  assert.equal(bolsas.instituicao.find((i: { valor: string }) => i.valor === SIGLA).total, 2);

  const invalido = await get("/editais/facetas?ordenar=prazo&prazo=hoje");
  assert.equal(invalido.status, 400);
  assert.deepEqual(invalido.corpo.erro.detalhes.map((d: { parametro: string }) => d.parametro).sort(), ["ordenar", "prazo"]);
});

test("consulta um edital com seus documentos de origem, duplicatas e histórico", async () => {
  const { status, corpo } = await get(`/editais/${ids.fomento}`);
  assert.equal(status, 200);
  const edital = corpo.dados;
  assert.equal(edital.fonte.url, FONTE_URL);
  assert.deepEqual(
    edital.documentos.map((d: { tipo: string; removidoEm: string | null }) => [d.tipo, d.removidoEm !== null]),
    [["EDITAL", false], ["RETIFICACAO", false], ["ANEXO", true]],
    "documentos removidos da fonte aparecem por último, com a data",
  );
  assert.deepEqual(edital.possiveisDuplicatas.map((d: { outroEdital: { id: number } }) => d.outroEdital.id), [ids.semPrazo]);

  const historico = await get(`/editais/${ids.fomento}/historico`);
  assert.deepEqual(historico.corpo.dados.map((e: { tipo: string }) => e.tipo), ["CRIADO", "CAMPO_ALTERADO"]);
});

test("informa a fonte com a contagem de editais por estado de validação", async () => {
  const { corpo } = await get("/fontes");
  const fonte = corpo.dados.find((f: { url: string }) => f.url === FONTE_URL);
  assert.deepEqual(fonte.editais, {
    total: 4,
    porValidacao: { VALIDADO: 1, PENDENTE: 1, REQUER_REVISAO: 1, INCOMPLETO: 1 },
  });
  assert.equal(fonte.ultimaColeta, null);

  const detalhe = await get(`/fontes/${fonte.id}`);
  assert.deepEqual(detalhe.corpo.dados.coletas, []);
});

test("responde com erros compreensíveis a parâmetros inválidos", async () => {
  const { status, corpo } = await get("/editais?categoria=bolsas&porPagina=500&prazoDe=31/12/2026&ordem=asc");
  assert.equal(status, 400);
  assert.equal(corpo.erro.codigo, "PARAMETRO_INVALIDO");
  const porParametro = Object.fromEntries(corpo.erro.detalhes.map((d: { parametro: string; mensagem: string }) => [d.parametro, d.mensagem]));
  assert.match(porParametro.categoria, /aceitos: PESQUISA, BOLSA, FOMENTO, OUTRA/);
  assert.match(porParametro.porPagina, /no máximo 100/);
  assert.match(porParametro.prazoDe, /AAAA-MM-DD/);
  assert.match(porParametro.ordem, /parâmetro desconhecido/);

  const periodo = await get("/editais?prazoDe=2027-02-01&prazoAte=2027-01-01");
  assert.equal(periodo.status, 400);
  assert.equal(periodo.corpo.erro.detalhes[0].parametro, "prazoDe");

  const repetido = await get("/editais?q=bolsa&q=fomento");
  assert.match(repetido.corpo.erro.detalhes[0].mensagem, /separe-os por vírgula/);
});

test("distingue id inválido, edital inexistente, rota inexistente e método não aceito", async () => {
  const invalido = await get("/editais/abc");
  assert.equal(invalido.status, 400);
  assert.equal(invalido.corpo.erro.detalhes[0].parametro, "id");

  const inexistente = await get("/editais/2147483647");
  assert.equal(inexistente.status, 404);
  assert.equal(inexistente.corpo.erro.codigo, "EDITAL_NAO_ENCONTRADO");
  assert.equal((await get("/editais/2147483647/historico")).status, 404);

  assert.equal((await get("/editaisx")).corpo.erro.codigo, "ROTA_NAO_ENCONTRADA");

  const post = await get("/editais", { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.corpo.erro.codigo, "METODO_NAO_PERMITIDO");
});
