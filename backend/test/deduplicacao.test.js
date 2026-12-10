// Normalização e critérios de deduplicação (funções puras, sem acesso ao banco).
import { test } from "node:test";
import assert from "node:assert/strict";
import { classificar, criteriosEmComum } from "../src/persistencia/deduplicacao.js";
import {
  normalizarNumero,
  normalizarTitulo,
  normalizarUrl,
  semelhancaTitulos,
} from "../src/persistencia/normalizacao.js";

test("normaliza URLs equivalentes para a mesma chave", () => {
  const chave = "https://www.gov.br/cnpq/chamadas/a";
  for (const url of [
    "https://www.gov.br/cnpq/chamadas/a",
    "http://WWW.GOV.BR/cnpq/chamadas/a/",
    "https://www.gov.br:443/cnpq/chamadas/a#inscricoes",
    "https://www.gov.br/cnpq/chamadas/a?utm_source=boletim",
  ]) {
    assert.equal(normalizarUrl(url), chave, url);
  }
  assert.equal(
    normalizarUrl("https://www.gov.br/capes/edital.pdf/@@display-file/file"),
    normalizarUrl("https://www.gov.br/capes/edital.pdf/@@download/file"),
  );
  assert.equal(normalizarUrl("https://x.br/busca?b=2&a=1"), "https://x.br/busca?a=1&b=2");
  assert.equal(normalizarUrl("mailto:contato@cnpq.br"), null);
  assert.equal(normalizarUrl("não é URL"), null);
});

test("mantém diferenças que mudam o endereço", () => {
  assert.notEqual(normalizarUrl("https://x.br/a?pagina=1"), normalizarUrl("https://x.br/a?pagina=2"));
  assert.notEqual(normalizarUrl("https://x.br/Chamada-38"), normalizarUrl("https://x.br/chamada-39"));
});

test("normaliza títulos e números", () => {
  assert.equal(
    normalizarTitulo("CHAMADA CNPq N° 38/2026 - Ciência,  Tecnologia e Inovação"),
    "chamada cnpq n 38/2026 ciencia tecnologia e inovacao",
  );
  assert.equal(normalizarTitulo("Chamada CNPq nº 08/2026"), normalizarTitulo("chamada cnpq No. 8/2026"));
  assert.equal(normalizarNumero("08/2026"), "8/2026");
  assert.equal(normalizarNumero(" 8 / 2026 "), "8/2026");
  assert.equal(normalizarNumero(null), null);
});

test("mede a semelhança entre títulos ignorando palavras genéricas", () => {
  const a = normalizarTitulo("Chamada Pública de Apoio a Projetos de Pesquisa em Bioeconomia");
  assert.equal(semelhancaTitulos(a, a), 1);
  assert.equal(semelhancaTitulos(a, normalizarTitulo("Edital de Apoio a Projetos de Pesquisa em Bioeconomia")), 1);
  assert.ok(semelhancaTitulos(a, normalizarTitulo("Bolsas de Produtividade em Pesquisa")) < 0.3);
});

function edital(id, dados = {}) {
  return {
    id,
    fonteId: 1,
    urlOrigemNormalizada: `https://x.br/${id}`,
    tituloNormalizado: normalizarTitulo(`Chamada ${id}`),
    numero: null,
    hashes: [],
    ...dados,
  };
}

test("mesma fonte e mesma URL: é o mesmo edital", () => {
  const existente = edital(1);
  const decisao = classificar(edital(undefined, { urlOrigemNormalizada: "https://x.br/1" }), [existente]);
  assert.equal(decisao.existente, existente);
  assert.deepEqual(decisao.criterios, ["url"]);
});

test("mesmo número e título em outra URL da mesma fonte: o edital mudou de endereço", () => {
  const existente = edital(1, { numero: "38/2026", tituloNormalizado: "chamada cnpq n 38/2026 bolsas" });
  const novo = edital(undefined, { numero: "38/2026", tituloNormalizado: "chamada cnpq n 38/2026 bolsas" });
  assert.equal(classificar(novo, [existente]).existente, existente);

  // Se o existente já foi encontrado nesta coleta em sua própria URL, são dois itens distintos.
  const decisao = classificar(novo, [existente], new Set([1]));
  assert.equal(decisao.existente, null);
  assert.deepEqual(decisao.suspeitas[0].criterios, ["numero", "titulo_igual"]);
});

test("sinais parciais geram possível duplicata em vez de mesclagem", async (t) => {
  const casos = {
    "só o número": [{ numero: "5/2026" }, { numero: "5/2026", tituloNormalizado: "outro programa" }, ["numero"]],
    "título igual sem número": [{}, { tituloNormalizado: normalizarTitulo("Chamada 1") }, ["titulo_igual"]],
    "mesmo PDF": [{ hashes: ["abc"] }, { hashes: ["abc"], tituloNormalizado: "outro" }, ["hash_documento"]],
    "mesma URL em outra fonte": [{}, { fonteId: 2, urlOrigemNormalizada: "https://x.br/1" }, ["url"]],
  };
  for (const [nome, [dadosExistente, dadosNovo, criterios]] of Object.entries(casos)) {
    await t.test(nome, () => {
      const decisao = classificar(edital(undefined, dadosNovo), [edital(1, dadosExistente)]);
      assert.equal(decisao.existente, null);
      assert.deepEqual(decisao.suspeitas[0].criterios.slice(0, criterios.length), criterios);
    });
  }
});

test("mesmo número em programas sem relação não é suspeito", () => {
  const com = (titulo, dados) => edital(titulo, { numero: "5/2026", tituloNormalizado: normalizarTitulo(titulo), ...dados });
  const obeduc = com("Observatório da Educação Especial Inclusiva (Obeduc-EI)");
  const purdue = com("Programa CAPES/PURDUE para projetos conjuntos de pesquisa");
  assert.deepEqual(criteriosEmComum(obeduc, purdue), []);
  // Outro critério, uma palavra em comum ou um título só com o número mantêm a suspeita.
  assert.deepEqual(criteriosEmComum({ ...obeduc, hashes: ["abc"] }, { ...purdue, hashes: ["abc"] }), ["hash_documento", "numero"]);
  assert.deepEqual(criteriosEmComum(obeduc, com("Programa Obeduc")), ["numero"]);
  assert.deepEqual(criteriosEmComum(obeduc, com("Edital nº 5/2026")), ["numero"]);
});

test("títulos parecidos com números diferentes não são suspeitos", () => {
  const a = edital(1, { numero: "30/2026", tituloNormalizado: "bolsas de produtividade em pesquisa pq 2026" });
  const b = edital(2, { numero: "31/2026", tituloNormalizado: "bolsas de produtividade em pesquisa pq 2026" });
  assert.deepEqual(criteriosEmComum(a, b), []);
});

test("título semelhante registra o grau de semelhança", () => {
  const a = edital(1, { tituloNormalizado: normalizarTitulo("Apoio a projetos de pesquisa em bioeconomia na Amazônia") });
  const b = edital(2, { tituloNormalizado: normalizarTitulo("Apoio a projetos de pesquisa em bioeconomia da Amazônia") });
  assert.deepEqual(criteriosEmComum(a, b), ["titulo_semelhante:1.00"]);
});
