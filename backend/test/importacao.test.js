// Verifica os critérios de conclusão da Sprint 5 importando coletas fictícias no banco de
// DATABASE_URL. O importador usa transações próprias, então os registros vão para uma fonte de
// teste (domínio .invalid), removida antes e depois dos testes.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../src/db.ts";
import { atualizarClassificacao, definirClassificacao, voltarAoAutomatico } from "../src/persistencia/classificacao.js";
import { importarColeta } from "../src/persistencia/importar.js";

const CADASTRO = {
  nome: "Fonte de teste da importação",
  url: "https://importacao.teste.invalid/editais",
  instituicao: "Instituição de teste da importação",
  sigla: "TESTE-IMPORTACAO",
  site_url: "https://importacao.teste.invalid",
};
const BASE = "https://importacao.teste.invalid/chamadas/";
const HASH_A = "a".repeat(64);
const HASH_C = "c".repeat(64); // hashes diferentes do HASH_A, que sinalizaria duplicata
const HASH_D = "d".repeat(64);

async function limpar() {
  const fonte = await prisma.fonte.findUnique({ where: { url: CADASTRO.url } });
  if (!fonte) return;
  await prisma.edital.deleteMany({ where: { fonteId: fonte.id } }); // documentos, eventos e duplicatas em cascata
  await prisma.coleta.deleteMany({ where: { fonteId: fonte.id } });
  await prisma.fonte.delete({ where: { id: fonte.id } });
  await prisma.instituicao.deleteMany({ where: { sigla: CADASTRO.sigla } });
}

before(limpar);
after(async () => {
  await limpar();
  await prisma.$disconnect();
});

const campo = (valor, situacao = valor == null ? "ausente" : "encontrado") => ({
  valor,
  situacao,
  origem: valor == null ? null : BASE,
  trecho: null,
  observacao: null,
});

/** Edital no formato do JSON do coletor. */
function editalJson(slug, { titulo, numero = null, fim = "2027-03-02", descricao = "Apoio a projetos.", documentos, hash } = {}) {
  const url = BASE + slug;
  const pdf = `${url}/edital.pdf`;
  return {
    fonte: "teste",
    url_origem: url,
    titulo: campo(titulo ?? `Chamada de teste ${slug}`),
    instituicao: campo(CADASTRO.instituicao),
    numero: campo(numero),
    descricao: campo(descricao),
    data_publicacao: campo("2026-11-26"),
    data_inicio_inscricoes: campo("2026-11-26"),
    data_fim_inscricoes: campo(fim),
    valor_global: campo("3000000.00"),
    documentos: documentos ?? [{ url: pdf, titulo: "Chamada", tipo: "EDITAL" }],
    pdf_lido: hash ? { url: pdf, sha256: hash, paginas: 10, caracteres: 30000 } : null,
    estado_validacao: "PENDENTE",
    pendencias: [],
  };
}

let segundos = 0;
/** Coleta no formato do JSON do coletor; cada chamada tem um horário diferente. */
function coleta(editais, opcoes = { detalhes: true, ler_pdf: true }) {
  segundos += 10;
  const inicio = new Date(Date.UTC(2026, 11, 1, 12, 0, segundos));
  return {
    fonte: "teste",
    cadastro: CADASTRO,
    opcoes,
    situacao: "sucesso",
    iniciada_em: inicio.toISOString(),
    concluida_em: new Date(inicio.getTime() + 5000).toISOString(),
    editais,
    erros: [],
    avisos: [],
  };
}

async function buscar(slug) {
  return prisma.edital.findFirstOrThrow({
    where: { urlOrigem: BASE + slug },
    include: { documentos: { orderBy: { id: "asc" } }, eventos: { orderBy: { id: "asc" } } },
  });
}

test("cria o edital vinculado à fonte, com documentos e evento de criação", async () => {
  const resultado = await importarColeta(prisma, coleta([editalJson("criacao", { hash: HASH_A })]));
  assert.equal(resultado.novos, 1);

  const edital = await buscar("criacao");
  const fonte = await prisma.fonte.findUnique({ where: { id: edital.fonteId }, include: { instituicao: true } });
  assert.equal(fonte.url, CADASTRO.url);
  assert.equal(fonte.instituicao.sigla, CADASTRO.sigla);
  assert.equal(edital.documentos[0].sha256, HASH_A);
  assert.equal(edital.valorGlobal.toFixed(2), "3000000.00");
  assert.equal(edital.evidencias.data_fim_inscricoes.situacao, "encontrado");
  assert.deepEqual(edital.eventos.map((e) => e.tipo), ["CRIADO"]);
});

test("executar de novo não cria cópias nem eventos", async () => {
  const dados = coleta([editalJson("repeticao")]);
  await importarColeta(prisma, dados);
  assert.equal((await importarColeta(prisma, dados)).jaImportada, true); // o mesmo arquivo

  const nova = await importarColeta(prisma, coleta([editalJson("repeticao")])); // uma nova execução
  assert.deepEqual([nova.novos, nova.alterados, nova.inalterados], [0, 0, 1]);
  assert.equal(await prisma.edital.count({ where: { urlOrigem: BASE + "repeticao" } }), 1);
  assert.equal((await buscar("repeticao")).eventos.length, 1);
});

test("registra a alteração com o valor anterior e não apaga campos ausentes", async () => {
  await importarColeta(prisma, coleta([editalJson("prorrogacao")]));
  const resultado = await importarColeta(
    prisma,
    coleta([editalJson("prorrogacao", { fim: "2027-04-15", descricao: null })]),
  );
  assert.equal(resultado.alterados, 1);

  const edital = await buscar("prorrogacao");
  assert.equal(edital.dataFimInscricoes.toISOString().slice(0, 10), "2027-04-15");
  assert.equal(edital.descricao, "Apoio a projetos.");
  assert.equal(edital.descricaoNormalizada, "apoio a projetos", "chave de busca da API");
  const evento = edital.eventos.find((e) => e.tipo === "CAMPO_ALTERADO");
  assert.deepEqual([evento.campo, evento.valorAnterior, evento.valorNovo], ["dataFimInscricoes", "2027-03-02", "2027-04-15"]);
});

test("documentos acrescentados, substituídos e retirados ficam no histórico", async () => {
  const pdf = BASE + "documentos/edital.pdf";
  const retificacao = { url: BASE + "documentos/retificacao.pdf", titulo: "Retificação nº 1", tipo: "RETIFICACAO" };
  const anexo = { url: BASE + "documentos/anexo.pdf", titulo: "Anexo I", tipo: "ANEXO" };
  const principal = { url: pdf, titulo: "Chamada", tipo: "EDITAL" };
  await importarColeta(prisma, coleta([editalJson("documentos", { hash: HASH_C, documentos: [principal, anexo] })]));
  await importarColeta(
    prisma,
    coleta([editalJson("documentos", { hash: HASH_D, documentos: [principal, retificacao] })]),
  );

  const edital = await buscar("documentos");
  const tipos = edital.eventos.map((e) => `${e.tipo} ${e.campo ?? ""}`.trim());
  assert.deepEqual(tipos, [
    "CRIADO",
    `DOCUMENTO_ALTERADO ${pdf}`,
    `DOCUMENTO_ADICIONADO ${retificacao.url}`,
    `DOCUMENTO_REMOVIDO ${anexo.url}`,
  ]);
  assert.deepEqual(edital.eventos[1].valorAnterior, { sha256: HASH_C });
  assert.ok(edital.documentos.find((d) => d.url === anexo.url).removidoEm, "o anexo é mantido como removido");
  assert.equal(edital.documentos.find((d) => d.url === pdf).sha256, HASH_D);
});

test("um edital validado volta para revisão quando um dado relevante muda", async () => {
  await importarColeta(prisma, coleta([editalJson("validado")]));
  await prisma.edital.update({ where: { id: (await buscar("validado")).id }, data: { estadoValidacao: "VALIDADO" } });

  await importarColeta(prisma, coleta([editalJson("validado", { descricao: "Texto revisto." })]));
  assert.equal((await buscar("validado")).estadoValidacao, "VALIDADO", "a descrição não invalida a validação");
  assert.equal((await buscar("validado")).descricaoNormalizada, "texto revisto");

  await importarColeta(prisma, coleta([editalJson("validado", { descricao: "Texto revisto.", fim: "2027-05-01" })]));
  const edital = await buscar("validado");
  assert.equal(edital.estadoValidacao, "REQUER_REVISAO");
  assert.match(edital.pendencias.join(), /depois da validação/);
  assert.ok(edital.eventos.some((e) => e.campo === "estadoValidacao" && e.valorAnterior === "VALIDADO"));
});

test("classifica ao importar, acompanha o texto e preserva o que uma pessoa definiu", async () => {
  const importar = (descricao) => importarColeta(prisma, coleta([editalJson("classificacao", { titulo: "Bolsas de teste", descricao })]));
  await importar("Formação em matemática.");
  let edital = await buscar("classificacao");
  assert.deepEqual([edital.categoria, edital.areas], ["BOLSA", ["EXATAS_ENGENHARIAS"]]);
  assert.equal(edital.evidencias.areas.trecho, "Formação em matemática.");
  assert.deepEqual(edital.eventos.map((e) => e.tipo), ["CRIADO"], "a primeira classificação faz parte da criação");

  await importar("Formação em biodiversidade.");
  edital = await buscar("classificacao");
  assert.deepEqual(edital.areas, ["MEIO_AMBIENTE"]);
  const evento = edital.eventos.find((e) => e.campo === "areas");
  assert.deepEqual([evento.valorAnterior, evento.valorNovo], [["EXATAS_ENGENHARIAS"], ["MEIO_AMBIENTE"]]);

  await definirClassificacao(prisma, edital.id, { areas: ["HISTORIA"] });
  await importar("Formação em enfermagem.");
  edital = await buscar("classificacao");
  assert.deepEqual([edital.categoria, edital.areas, edital.classificacaoManual], ["BOLSA", ["HISTORIA"], ["areas"]]);
  assert.equal(edital.evidencias.areas.observacao, "definido por uma pessoa");

  await voltarAoAutomatico(prisma, edital.id);
  assert.deepEqual((await buscar("classificacao")).areas, ["SAUDE"]);

  // Um edital validado não é reclassificado, e a simulação não grava.
  await prisma.edital.update({ where: { id: edital.id }, data: { areas: [], estadoValidacao: "VALIDADO" } });
  assert.deepEqual(await atualizarClassificacao(prisma, edital.id), []);
  await prisma.edital.update({ where: { id: edital.id }, data: { estadoValidacao: "PENDENTE" } });
  assert.equal((await atualizarClassificacao(prisma, edital.id, { simular: true })).length, 1);
  assert.deepEqual((await buscar("classificacao")).areas, []);
});

test("possível duplicata é sinalizada, não mesclada", async () => {
  await importarColeta(prisma, coleta([editalJson("original", { numero: "7/2026", titulo: "Chamada nº 7/2026 - Bolsas" })]));
  const resultado = await importarColeta(
    prisma,
    coleta([editalJson("copia", { numero: "07/2026", titulo: "Chamada nº 7/2026 - Bolsas de Doutorado" })]),
  );
  assert.deepEqual([resultado.novos, resultado.duplicatasSinalizadas], [1, 1]);

  const [original, copia] = [await buscar("original"), await buscar("copia")];
  const duplicata = await prisma.possivelDuplicata.findUniqueOrThrow({
    where: { editalId_candidatoId: { editalId: copia.id, candidatoId: original.id } },
  });
  assert.deepEqual(duplicata.criterios, ["numero"]);
  assert.equal(duplicata.situacao, "PENDENTE");
  assert.equal(copia.estadoValidacao, "REQUER_REVISAO");
  assert.match(copia.pendencias.join(), new RegExp(`duplicata do edital #${original.id}`));

  // Na coleta seguinte, a sinalização continua valendo e não é repetida.
  const seguinte = await importarColeta(
    prisma,
    coleta([editalJson("copia", { numero: "07/2026", titulo: "Chamada nº 7/2026 - Bolsas de Doutorado" })]),
  );
  assert.deepEqual([seguinte.inalterados, seguinte.duplicatasSinalizadas], [1, 0]);
  assert.equal((await buscar("copia")).estadoValidacao, "REQUER_REVISAO");
});

test("suspeita antiga só pelo número é descartada se os títulos não têm relação", async () => {
  const itens = [
    editalJson("sem-relacao-a", { numero: "8/2026", titulo: "Observatório da Educação Especial" }),
    editalJson("sem-relacao-b", { numero: "8/2026", titulo: "Pesquisas Judiciárias" }),
  ];
  const resultado = await importarColeta(prisma, coleta(itens));
  assert.equal(resultado.duplicatasSinalizadas, 0);

  const [a, b] = [await buscar("sem-relacao-a"), await buscar("sem-relacao-b")];
  await prisma.possivelDuplicata.create({ data: { editalId: b.id, candidatoId: a.id, criterios: ["numero"] } });
  await prisma.edital.update({ where: { id: b.id }, data: { estadoValidacao: "REQUER_REVISAO" } });
  await importarColeta(prisma, coleta(itens));

  const depois = await buscar("sem-relacao-b");
  assert.equal(depois.estadoValidacao, "PENDENTE");
  assert.deepEqual(depois.pendencias, []);
  const duplicata = await prisma.possivelDuplicata.findFirstOrThrow({ where: { editalId: b.id } });
  assert.equal(duplicata.situacao, "DESCARTADA");
  assert.ok(duplicata.resolvidoEm);
});

test("mesmo número e título em outro endereço atualiza a URL do edital", async () => {
  const titulo = "Chamada nº 9/2026 - Mudança de endereço";
  await importarColeta(prisma, coleta([editalJson("endereco-antigo", { numero: "9/2026", titulo })]));
  const resultado = await importarColeta(prisma, coleta([editalJson("endereco-novo", { numero: "9/2026", titulo })]));
  assert.deepEqual([resultado.novos, resultado.alterados], [0, 1]);

  const edital = await buscar("endereco-novo");
  const evento = edital.eventos.find((e) => e.campo === "urlOrigem");
  assert.equal(evento.valorAnterior, BASE + "endereco-antigo");
});

test("coleta sem detalhes não altera os dados gravados", async () => {
  await importarColeta(prisma, coleta([editalJson("sem-detalhes")]));
  const parcial = editalJson("sem-detalhes", { fim: null, descricao: null, documentos: [] });
  parcial.estado_validacao = "INCOMPLETO";
  const resultado = await importarColeta(prisma, coleta([parcial], { detalhes: false, ler_pdf: false }));
  assert.equal(resultado.inalterados, 1);

  const edital = await buscar("sem-detalhes");
  assert.equal(edital.estadoValidacao, "PENDENTE");
  assert.equal(edital.documentos[0].removidoEm, null);
});

/**
 * O prisma com uma falha simulada: `transacao` é o número da transação (1 = primeiro edital) que
 * falha como se a conexão caísse; com `interromper`, o processo "morre" antes de concluir a coleta.
 */
function prismaComFalha({ transacao, interromper = false }) {
  let transacoes = 0;
  return new Proxy(prisma, {
    get(alvo, nome) {
      if (nome === "$transaction") {
        return (...args) => {
          transacoes += 1;
          if (transacoes === transacao) return Promise.reject(new Error("Can't reach database server"));
          return alvo.$transaction(...args);
        };
      }
      if (nome === "coleta" && interromper) {
        const coleta = alvo.coleta;
        return new Proxy(coleta, {
          get: (modelo, metodo) =>
            metodo === "findUniqueOrThrow" ? () => Promise.reject(new Error("processo interrompido")) : modelo[metodo],
        });
      }
      return Reflect.get(alvo, nome);
    },
  });
}

async function coletaDe(dados) {
  return prisma.coleta.findFirstOrThrow({ where: { iniciadaEm: new Date(dados.iniciada_em), fonte: { url: CADASTRO.url } } });
}

const TITULOS = {
  "retomada-a": "Bolsas de mestrado em química verde",
  "retomada-b": "Apoio a eventos científicos regionais",
  "retomada-c": "Infraestrutura para laboratórios de física",
};

test("editais que falharam são gravados ao importar de novo o mesmo JSON", async () => {
  const slugs = Object.keys(TITULOS);
  const dados = coleta(slugs.map((slug) => editalJson(slug, { titulo: TITULOS[slug] })));

  const primeira = await importarColeta(prismaComFalha({ transacao: 2 }), dados);
  assert.equal(primeira.novos, 2);
  assert.equal(primeira.falhas.length, 1);
  let registro = await coletaDe(dados);
  assert.equal(registro.situacaoImportacao, "COM_FALHAS");
  assert.match(registro.erros.join("\n"), /importação: .*retomada-b: Can't reach database server/);
  assert.equal(await prisma.edital.count({ where: { urlOrigem: BASE + "retomada-b" } }), 0);

  const segunda = await importarColeta(prisma, dados);
  assert.equal(segunda.jaImportada, false);
  assert.equal(segunda.retomada, true);
  assert.equal(segunda.coletaId, primeira.coletaId); // a mesma coleta, não uma nova
  assert.deepEqual([segunda.novos, segunda.alterados, segunda.inalterados, segunda.falhas], [1, 0, 2, []]);

  registro = await coletaDe(dados);
  assert.equal(registro.situacaoImportacao, "CONCLUIDA");
  assert.deepEqual([registro.novos, registro.alterados, registro.inalterados], [3, 0, 0]); // a coleta trouxe 3 novos
  assert.deepEqual(registro.erros, []); // a falha da primeira execução foi resolvida
  for (const slug of slugs) {
    const edital = await buscar(slug);
    assert.deepEqual(edital.eventos.map((e) => [e.tipo, e.coletaId]), [["CRIADO", registro.id]], slug);
  }

  assert.equal((await importarColeta(prisma, dados)).jaImportada, true); // agora sim, concluída
});

test("importação interrompida fica em andamento e é retomada com as contagens certas", async () => {
  const dados = coleta([editalJson("interrompida-a", { titulo: "Programa de iniciação tecnológica" }), editalJson("repeticao")]);

  await assert.rejects(importarColeta(prismaComFalha({ interromper: true }), dados), /processo interrompido/);
  let registro = await coletaDe(dados);
  assert.equal(registro.situacaoImportacao, "EM_ANDAMENTO");
  assert.equal(registro.novos, 1); // contado na transação que gravou o edital

  const retomada = await importarColeta(prisma, dados);
  assert.equal(retomada.retomada, true);
  registro = await coletaDe(dados);
  assert.equal(registro.situacaoImportacao, "CONCLUIDA");
  assert.deepEqual([registro.novos, registro.alterados, registro.inalterados], [1, 0, 1]);
  assert.equal(await prisma.edital.count({ where: { urlOrigem: BASE + "interrompida-a" } }), 1);
});

test("edital sempre inválido mantém a coleta com falhas, sem acumular a mesma mensagem", async () => {
  const semTitulo = { ...editalJson("sem-titulo"), titulo: campo(null) };
  const dados = { ...coleta([semTitulo]), erros: ["erro da coleta"] };

  await importarColeta(prisma, dados);
  const segunda = await importarColeta(prisma, dados);
  assert.equal(segunda.retomada, true);
  const registro = await coletaDe(dados);
  assert.equal(registro.situacaoImportacao, "COM_FALHAS");
  assert.deepEqual(registro.erros, ["erro da coleta", `importação: ${BASE}sem-titulo: edital sem título`]);
  assert.equal(registro.inalterados, 0);
});

test("uma coleta que falhou fica registrada, sem contar como verificação da fonte nem alterar editais", async () => {
  await importarColeta(prisma, coleta([editalJson("antes-da-falha", { titulo: "Cooperação em oceanografia polar" })]));
  const antes = await prisma.fonte.findUniqueOrThrow({ where: { url: CADASTRO.url } });
  const dados = { ...coleta([]), situacao: "falha", erros: ["HTTP 503 ao acessar a listagem"] };

  await importarColeta(prisma, dados);

  const registro = await coletaDe(dados);
  assert.deepEqual([registro.situacao, registro.total, registro.erros], ["FALHA", 0, dados.erros]);
  const depois = await prisma.fonte.findUniqueOrThrow({ where: { url: CADASTRO.url } });
  assert.deepEqual(depois.ultimaVerificacaoEm, antes.ultimaVerificacaoEm);
  assert.equal((await buscar("antes-da-falha")).eventos.length, 1);
});

test("o script do importador informa as contagens em JSON e falha com código 1", async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "importador-"));
  const executar = (nome, conteudo) => {
    const arquivo = path.join(pasta, nome);
    fs.writeFileSync(arquivo, conteudo);
    const script = path.resolve(import.meta.dirname, "../scripts/importar-coleta.js");
    return spawnSync(process.execPath, [script, "--json", arquivo], { encoding: "utf8" });
  };
  try {
    const ok = executar("ok.json", JSON.stringify(coleta([editalJson("script", { titulo: "Residência em museus de ciência" })])));
    assert.equal(ok.status, 0, ok.stderr);
    const contagens = JSON.parse(ok.stdout);
    assert.deepEqual([contagens.novos, contagens.alterados, contagens.naoImportados], [1, 0, 0]);

    const invalido = executar("invalido.json", "{");
    assert.equal(invalido.status, 1);
    assert.equal(invalido.stdout, "");
    assert.notEqual(invalido.stderr, "");
  } finally {
    fs.rmSync(pasta, { recursive: true });
  }
});
