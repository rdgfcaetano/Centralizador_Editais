// Opções de cada filtro, montadas a partir das facetas da API (GET /editais/facetas): só aparecem
// valores que existem nos dados, com a quantidade de editais. Um valor já escolhido continua
// visível mesmo sem resultados, para que possa ser removido.
import type { Facetas } from "../api/tipos.ts";
import { AREA, CATEGORIA, SITUACAO, SITUACAO_PRAZO, VALIDACAO } from "../apresentacao/rotulos.ts";
import { estaAtivo, FILTROS_DE_LISTA, mesmoValor, type FiltroDeLista, type Filtros } from "./filtros.ts";

export interface OpcaoFiltro {
  valor: string;
  rotulo: string;
  descricao?: string;
  total: number;
  ativo: boolean;
  /** Formas do mesmo valor aceitas pela API (sigla e id da instituição). */
  equivalentes: string[];
}

export interface GrupoFiltro {
  nome: FiltroDeLista;
  titulo: string;
  opcoes: OpcaoFiltro[];
}

export const TITULOS: Record<FiltroDeLista, string> = {
  instituicao: "Instituição",
  area: "Área",
  categoria: "Categoria",
  situacaoPrazo: "Prazo",
  situacao: "Situação declarada",
  validacao: "Conferência das informações",
};

const ORDEM_VALIDACAO = Object.keys(VALIDACAO);
const ORDEM_PRAZO = Object.keys(SITUACAO_PRAZO);

/** Rótulo de um valor de filtro; usa as facetas para o nome da instituição, quando disponíveis. */
export function rotuloDoValor(nome: FiltroDeLista, valor: string, facetas?: Facetas): string {
  const chave = valor.toUpperCase();
  switch (nome) {
    case "instituicao": {
      const instituicao = facetas?.instituicao.find((item) => mesmoValor(item.valor, valor) || String(item.id) === valor);
      return instituicao?.sigla ?? instituicao?.nome ?? valor.toUpperCase();
    }
    case "categoria":
      return CATEGORIA[chave as keyof typeof CATEGORIA] ?? valor;
    case "area":
      return AREA[chave as keyof typeof AREA] ?? valor;
    case "situacao":
      return SITUACAO[chave as keyof typeof SITUACAO] ?? valor;
    case "validacao":
      return VALIDACAO[chave as keyof typeof VALIDACAO]?.rotulo ?? valor;
    case "situacaoPrazo":
      return SITUACAO_PRAZO[chave as keyof typeof SITUACAO_PRAZO] ?? valor;
  }
}

export function montarGrupos(facetas: Facetas, filtros: Filtros): GrupoFiltro[] {
  return FILTROS_DE_LISTA.map((nome) => {
    const opcoes: OpcaoFiltro[] = facetas[nome].map((item) => {
      const equivalentes = "id" in item ? [item.valor, String(item.id)] : [item.valor];
      return {
        valor: item.valor,
        rotulo: rotuloDoValor(nome, item.valor, facetas),
        descricao: "nome" in item ? item.nome : undefined,
        total: item.total,
        ativo: equivalentes.some((valor) => estaAtivo(filtros, nome, valor)),
        equivalentes,
      };
    });
    for (const valor of filtros[nome] as string[]) {
      const conhecido = opcoes.some((opcao) => opcao.equivalentes.some((equivalente) => mesmoValor(equivalente, valor)));
      if (!conhecido) {
        opcoes.push({ valor, rotulo: rotuloDoValor(nome, valor, facetas), total: 0, ativo: true, equivalentes: [valor] });
      }
    }
    if (nome === "validacao") opcoes.sort((a, b) => ORDEM_VALIDACAO.indexOf(a.valor) - ORDEM_VALIDACAO.indexOf(b.valor));
    if (nome === "situacaoPrazo") opcoes.sort((a, b) => ORDEM_PRAZO.indexOf(a.valor) - ORDEM_PRAZO.indexOf(b.valor));
    return { nome, titulo: TITULOS[nome], opcoes };
  }).filter((grupo) => grupo.opcoes.length > 0);
}

/** Liga ou desliga uma opção; ao desligar, remove também as formas equivalentes (sigla ou id). */
export function alternarOpcao(filtros: Filtros, nome: FiltroDeLista, opcao: OpcaoFiltro): Filtros {
  const atuais = filtros[nome] as string[];
  const novos = opcao.ativo
    ? atuais.filter((atual) => !opcao.equivalentes.some((equivalente) => mesmoValor(equivalente, atual)))
    : [...atuais, opcao.valor];
  return { ...filtros, [nome]: novos };
}
