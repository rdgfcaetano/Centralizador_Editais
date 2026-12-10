// Regras de classificação por categoria e área (src/persistencia/classificacao.js), sem banco.
// A proteção do que uma pessoa definiu é testada com o importador, em importacao.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { classificarEdital } from "../src/persistencia/classificacao.js";

const areasDe = (descricao, titulo = "Programa de teste") => classificarEdital({ titulo, descricao }).areas;
const categoriaDe = (titulo, descricao = null, documentos = []) => classificarEdital({ titulo, descricao, documentos }).categoria;

test("sem indício no texto, categoria e áreas ficam vazias e sem evidência", () => {
  assert.deepEqual(classificarEdital({ titulo: "Programa de teste", descricao: null }), { categoria: null, areas: [], evidencias: {} });
});

test("expressões comuns a quase todo edital não definem a área", () => {
  for (const texto of [
    "Projetos que contribuam para a ciência, tecnologia e inovação do País.",
    "Homologado pelo ministro de Estado da Educação e pelo Conselho Nacional de Educação.",
    "Turmas oferecidas por instituições de direito público ou pessoa jurídica de direito privado.",
    "Comprovar quitação com o serviço militar e as obrigações militares.",
    "Benefícios: auxílio seguro saúde. Relevância tecnológica, cultural e social.",
    "Edição com história de sucesso desde 2005; defesa da tese até março.",
  ]) {
    assert.deepEqual(areasDe(texto), [], texto);
  }
});

test("identifica cada área, com acentos e maiúsculas, e mais de uma quando for o caso", () => {
  assert.deepEqual(areasDe("Apoio a projetos de ARTES CÊNICAS."), ["ARTES"]);
  assert.deepEqual(areasDe("Pesquisas em história e historiografia."), ["HISTORIA"]);
  assert.deepEqual(areasDe("Projetos de interesse da Defesa Nacional e das Forças Armadas."), ["MILITAR"]);
  assert.deepEqual(areasDe("Redes em inteligência artificial."), ["TECNOLOGIA"]);
  assert.deepEqual(areasDe("Superação do racismo e ensino de história na educação básica."), ["EDUCACAO", "HISTORIA", "HUMANAS_SOCIAIS"]);
});

test("todas as áreas só quando o texto diz isso e não há assunto específico", () => {
  assert.deepEqual(areasDe("Abrange todas as áreas de conhecimento."), ["TODAS"]);
  assert.deepEqual(areasDe("Todas as áreas do conhecimento ligadas à biodiversidade."), ["MEIO_AMBIENTE"]);
});

test("o tipo declarado pela fonte vale mais que o título, e os documentos são o último recurso", () => {
  assert.equal(categoriaDe("Bolsas de cooperação", "Tipo de programa Projeto conjunto de pesquisa"), "PESQUISA");
  assert.equal(categoriaDe("Programa de cooperação", null, [{ titulo: null }, { titulo: "Modelo de Projeto de Pesquisa" }]), "PESQUISA");
  assert.equal(categoriaDe("Bolsas de cooperação", null, [{ titulo: "Modelo de Projeto de Pesquisa" }]), "BOLSA");
  assert.equal(categoriaDe("Política de Novação para Bolsistas"), "OUTRA");
  assert.equal(categoriaDe("Programa", "Exigido dos beneficiários dos programas de fomento da Diretoria."), null, "aviso padrão da CAPES");
});

test("concursos não são confundidos com cursos, e a modalidade da FAPESP conta como declarada", () => {
  assert.equal(categoriaDe("Concurso de admissão ao IME - Cursos de formação"), "OUTRA");
  assert.equal(categoriaDe("Edital DP-4/321/26 – Concurso para Aluno-Soldado PM"), "OUTRA");
  assert.deepEqual(areasDe("A Diretoria de Pessoal da Polícia Militar do Estado de São Paulo torna pública"), ["MILITAR"]);

  const pesquisa = classificarEdital({ titulo: "Bolsas e projetos", descricao: "Áreas: todas. Modalidade: Auxílio à Pesquisa - Regular" });
  assert.deepEqual([pesquisa.categoria, pesquisa.areas], ["PESQUISA", ["TODAS"]]);
  assert.equal(pesquisa.evidencias.categoria.observacao, "declarado pela fonte");
  assert.equal(categoriaDe("SPRINT 2026", "Modalidade: BEPE"), "BOLSA");
});

test("a evidência traz o trecho original e diz se foi declarado ou deduzido", () => {
  const { evidencias } = classificarEdital({
    titulo: "Cooperação em Matemática",
    descricao: "Tipo de programa:\n Bolsa individual",
    urlOrigem: "https://exemplo.invalid/",
  });
  assert.deepEqual(evidencias.categoria, {
    situacao: "encontrado",
    origem: "https://exemplo.invalid/",
    trecho: "Tipo de programa: Bolsa individual",
    observacao: "declarado pela fonte",
  });
  assert.equal(evidencias.areas.trecho, "Cooperação em Matemática");
  assert.match(evidencias.areas.observacao, /automática/);
});

test("coletas reais de exemplo: classificação conferida edital a edital", () => {
  const editais = ["cnpq", "capes"].flatMap(
    (fonte) => JSON.parse(fs.readFileSync(new URL(`../../coletor/exemplos/${fonte}.json`, import.meta.url), "utf8")).editais,
  );
  const obtido = editais.map((e) => {
    const { categoria, areas } = classificarEdital({ titulo: e.titulo.valor, descricao: e.descricao.valor, documentos: e.documentos });
    return [e.titulo.valor, categoria, areas];
  });
  const de = (trecho) => obtido.find(([titulo]) => titulo.includes(trecho)).slice(1);
  assert.deepEqual(de("FEMINICÍDIO"), ["PESQUISA", ["HUMANAS_SOCIAIS"]]);
  assert.deepEqual(de("Bolsas de Produtividade"), ["BOLSA", ["TODAS"]]);
  assert.deepEqual(de("STIC-AMSUD"), ["PESQUISA", ["TECNOLOGIA"]]);
  assert.deepEqual(de("Nutricionistas"), ["FOMENTO", ["SAUDE"]]);
  assert.deepEqual(de("CAPES/CNJ"), ["PESQUISA", ["DIREITO"]]);
  assert.deepEqual(de("Caminhos Amefricanos"), ["FOMENTO", ["EDUCACAO", "HISTORIA", "HUMANAS_SOCIAIS"]]);
  assert.deepEqual(de("PCI"), ["FOMENTO", []]);
  assert.deepEqual(obtido.filter(([, categoria]) => !categoria).map(([titulo]) => titulo), ["Programa Capes/MES/Cuba - Docentes"]);
});
