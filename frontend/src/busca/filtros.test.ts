import { describe, expect, test } from "vitest";
import {
  alternarValor,
  filtrosDaUrl,
  FILTROS_VAZIOS,
  limparFiltros,
  parametrosDaListagem,
  parametrosDasFacetas,
  quantosFiltrosAtivos,
  urlDosFiltros,
} from "./filtros.ts";
import { alternarOpcao, montarGrupos } from "./grupos.ts";
import { facetas } from "../teste/auxiliar.tsx";

const ler = (query: string) => filtrosDaUrl(new URLSearchParams(query));

describe("filtros ↔ URL", () => {
  test("lê a busca, os filtros e a ordenação da query string", () => {
    expect(ler("q=inovação&instituicao=cnpq,CAPES&categoria=BOLSA&area=historia,MILITAR,xyz&situacaoPrazo=ENCERRA_EM_BREVE&validacao=PENDENTE&ordenar=prazoProximo")).toEqual({
      q: "inovação",
      instituicao: ["cnpq", "CAPES"],
      categoria: ["BOLSA"],
      area: ["HISTORIA", "MILITAR"],
      situacao: [],
      situacaoPrazo: ["ENCERRA_EM_BREVE"],
      validacao: ["PENDENTE"],
      ordenar: "prazoProximo",
    });
  });

  test("links da Sprint 7 continuam abrindo a pesquisa equivalente, com a regra nova", () => {
    const antigo = ler("prazo=aberto&ordenar=prazo");
    expect(antigo.situacaoPrazo).toEqual(["ENCERRA_EM_BREVE", "ABERTO"]); // datas incertas deixam de contar como abertas
    expect(antigo.ordenar).toBe("prazoProximo");
    expect(ler("prazo=encerrado,sem_prazo").situacaoPrazo).toEqual(["ENCERRADO", "SEM_PRAZO_CONFIRMADO"]);
    expect(decodeURIComponent(urlDosFiltros(antigo).toString())).toBe("situacaoPrazo=ENCERRA_EM_BREVE,ABERTO&ordenar=prazoProximo");
  });

  test("um link editado à mão não gera erro: valores inválidos são descartados", () => {
    const filtros = ler("categoria=bolsa,BOLSAS,fomento&situacaoPrazo=hoje,aberto&validacao=x&ordenar=preco&instituicao=cnpq;drop,1&situacao=");
    expect(filtros.categoria).toEqual(["BOLSA", "FOMENTO"]); // maiúsculas e minúsculas, como a API
    expect(filtros.situacaoPrazo).toEqual(["ABERTO"]);
    expect(filtros.validacao).toEqual([]);
    expect(filtros.situacao).toEqual([]);
    expect(filtros.instituicao).toEqual(["1"]);
    expect(filtros.ordenar).toBe("-publicacao");
  });

  test("nomes de propriedades herdadas (constructor, toString, __proto__) são descartados, não quebram a página", () => {
    for (const nome of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
      const filtros = ler(`prazo=${nome}&ordenar=${nome}`);
      expect(filtros.situacaoPrazo, nome).toEqual([]);
      expect(filtros.ordenar, nome).toBe("-publicacao");
    }
    // Um valor válido ao lado de um inválido continua valendo.
    expect(ler("prazo=constructor,encerrado").situacaoPrazo).toEqual(["ENCERRADO"]);
  });

  test("aceita o mesmo parâmetro repetido e remove valores duplicados", () => {
    expect(ler("categoria=BOLSA&categoria=FOMENTO,BOLSA").categoria).toEqual(["BOLSA", "FOMENTO"]);
  });

  test("grava só o que difere do padrão, e a leitura devolve o mesmo estado", () => {
    expect(urlDosFiltros(FILTROS_VAZIOS).toString()).toBe("");
    const filtros = {
      ...FILTROS_VAZIOS,
      q: " bolsa ",
      instituicao: ["CNPq"],
      situacaoPrazo: ["ENCERRA_EM_BREVE" as const],
      ordenar: "prazoProximo" as const,
    };
    const url = urlDosFiltros(filtros);
    expect(url.toString()).toBe("q=bolsa&instituicao=CNPq&situacaoPrazo=ENCERRA_EM_BREVE&ordenar=prazoProximo");
    expect(filtrosDaUrl(url)).toEqual({ ...filtros, q: "bolsa" });
  });

  test("envia à API só buscas com ao menos 2 caracteres, com ordenação e página na listagem", () => {
    expect(parametrosDasFacetas({ ...FILTROS_VAZIOS, q: "a", categoria: ["BOLSA"] }).toString()).toBe("categoria=BOLSA");
    expect(parametrosDaListagem({ ...FILTROS_VAZIOS, q: "ia" }, 2, 20).toString()).toBe("q=ia&ordenar=-publicacao&pagina=2&porPagina=20");
  });

  test("liga e desliga valores sem diferenciar maiúsculas, e limpa mantendo a ordenação", () => {
    const filtros = ler("instituicao=cnpq&ordenar=prazoProximo");
    expect(alternarValor(filtros, "instituicao", "CNPq").instituicao).toEqual([]);
    expect(alternarValor(filtros, "instituicao", "CAPES").instituicao).toEqual(["cnpq", "CAPES"]);
    expect(quantosFiltrosAtivos(alternarValor(filtros, "situacaoPrazo", "ABERTO"))).toBe(2);
    expect(limparFiltros(filtros)).toEqual({ ...FILTROS_VAZIOS, ordenar: "prazoProximo" });
  });
});

describe("opções dos filtros", () => {
  test("vêm das facetas da API, com contagem; filtros sem dados não aparecem", () => {
    const grupos = montarGrupos(facetas().corpo.dados, ler(""));
    expect(grupos.map((grupo) => grupo.nome)).toEqual(["instituicao", "area", "categoria", "situacaoPrazo", "validacao"]); // sem "situacao"
    const prazo = grupos.find((grupo) => grupo.nome === "situacaoPrazo")!;
    expect(prazo.opcoes.map(({ rotulo, total }) => [rotulo, total])).toEqual([
      ["Fecha em até 7 dias", 1],
      ["Fecha em mais de 7 dias", 9],
      ["Prazo não confirmado", 35],
    ]);
    expect(grupos[0].opcoes.map(({ rotulo, total }) => [rotulo, total])).toEqual([
      ["CAPES", 33],
      ["CNPq", 12],
    ]);
  });

  test("um valor escolhido continua visível mesmo sem resultados, para poder ser removido", () => {
    const grupos = montarGrupos(facetas().corpo.dados, ler("categoria=FOMENTO"));
    const categoria = grupos.find((grupo) => grupo.nome === "categoria")!;
    expect(categoria.opcoes.map(({ valor, total, ativo }) => [valor, total, ativo])).toEqual([
      ["BOLSA", 1, false],
      ["FOMENTO", 0, true],
    ]);
  });

  test("reconhece a instituição pela sigla ou pelo id, e desliga as duas formas", () => {
    const filtros = ler("instituicao=1,capes");
    const [instituicao] = montarGrupos(facetas().corpo.dados, filtros);
    expect(instituicao.opcoes.filter((opcao) => opcao.ativo).map((opcao) => opcao.valor)).toEqual(["CAPES", "CNPq"]);
    const cnpq = instituicao.opcoes.find((opcao) => opcao.valor === "CNPq")!;
    expect(alternarOpcao(filtros, "instituicao", cnpq).instituicao).toEqual(["capes"]);
  });
});
