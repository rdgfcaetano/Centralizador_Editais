// Estado da pesquisa ↔ query string. A URL é a única fonte de verdade da busca: um link
// compartilhado abre a mesma pesquisa. Os parâmetros têm os mesmos nomes e valores da API
// (GET /editais), e valores inválidos de um link editado à mão são descartados, em vez de
// gerarem erro 400. Links da Sprint 7 continuam funcionando: `prazo` e `ordenar=prazo` são
// convertidos para `situacaoPrazo` e `ordenar=prazoProximo` (Sprint 8).
import type { Area, Categoria, EstadoValidacao, SituacaoEdital, SituacaoPrazo } from "../api/tipos.ts";

export const ORDENACOES = {
  "-publicacao": "Mais recentes",
  prazoProximo: "Prazo mais próximo",
  titulo: "Ordem alfabética",
} as const;

export type Ordenacao = keyof typeof ORDENACOES;
export const ORDENACAO_PADRAO: Ordenacao = "-publicacao";

/** Valores aceitos pela API em cada filtro de lista fechada. */
const VALORES = {
  categoria: ["PESQUISA", "BOLSA", "FOMENTO", "OUTRA"],
  area: [
    "ARTES",
    "DIREITO",
    "EDUCACAO",
    "EXATAS_ENGENHARIAS",
    "HISTORIA",
    "HUMANAS_SOCIAIS",
    "MEIO_AMBIENTE",
    "MILITAR",
    "SAUDE",
    "TECNOLOGIA",
    "TODAS",
  ],
  situacao: ["ABERTO", "ENCERRADO", "SUSPENSO", "CANCELADO"],
  situacaoPrazo: ["ENCERRA_EM_BREVE", "ABERTO", "ENCERRADO", "SEM_PRAZO_CONFIRMADO"],
  validacao: ["PENDENTE", "VALIDADO", "REQUER_REVISAO", "INCOMPLETO"],
} as const;

export interface Filtros {
  q: string;
  instituicao: string[]; // sigla ou id, como na API
  categoria: Categoria[];
  area: Area[];
  situacao: SituacaoEdital[];
  situacaoPrazo: SituacaoPrazo[];
  validacao: EstadoValidacao[];
  ordenar: Ordenacao;
}

/** Filtros de lista, na ordem em que aparecem na interface e na URL. */
export const FILTROS_DE_LISTA = ["instituicao", "area", "categoria", "situacaoPrazo", "situacao", "validacao"] as const;
export type FiltroDeLista = (typeof FILTROS_DE_LISTA)[number];

export const FILTROS_VAZIOS: Filtros = {
  q: "",
  instituicao: [],
  categoria: [],
  area: [],
  situacao: [],
  situacaoPrazo: [],
  validacao: [],
  ordenar: ORDENACAO_PADRAO,
};

const MINIMO_BUSCA = 2; // a API exige ao menos 2 caracteres em q
const MAXIMO_BUSCA = 200;

function valoresDe(parametros: URLSearchParams, nome: string): string[] {
  const valores = parametros
    .getAll(nome)
    .flatMap((texto) => texto.split(","))
    .map((valor) => valor.trim())
    .filter(Boolean);
  return [...new Set(valores)];
}

function aceitos<const T extends readonly string[]>(valores: string[], permitidos: T): T[number][] {
  const resultado: T[number][] = [];
  for (const valor of valores) {
    // Enums do banco em maiúsculas e prazo em minúsculas, como a API aceita (sem diferenciar caixa).
    const encontrado = permitidos.find((permitido) => permitido.toLowerCase() === valor.toLowerCase());
    if (encontrado && !resultado.includes(encontrado)) resultado.push(encontrado);
  }
  return resultado;
}

/** `prazo` da Sprint 7 → `situacaoPrazo`, com a regra nova (datas incertas não contam como abertas). */
const PRAZO_ANTIGO: Record<string, SituacaoPrazo[]> = {
  aberto: ["ENCERRA_EM_BREVE", "ABERTO"],
  encerrado: ["ENCERRADO"],
  sem_prazo: ["SEM_PRAZO_CONFIRMADO"],
};
const ORDENAR_ANTIGO: Record<string, Ordenacao> = { prazo: "prazoProximo" };

/**
 * Valor de `tabela` para a chave vinda da URL, ou undefined. Só considera chaves próprias:
 * `tabela[chave]` e `chave in tabela` também encontram "constructor", "toString", "__proto__"...
 */
function valorDaChave<V>(tabela: Record<string, V>, chave: string | null): V | undefined {
  return chave !== null && Object.hasOwn(tabela, chave) ? tabela[chave] : undefined;
}

function ordenacaoDaUrl(ordenar: string | null): Ordenacao {
  if (valorDaChave(ORDENACOES, ordenar) !== undefined) return ordenar as Ordenacao;
  return valorDaChave(ORDENAR_ANTIGO, ordenar) ?? ORDENACAO_PADRAO;
}

export function filtrosDaUrl(parametros: URLSearchParams): Filtros {
  const situacaoPrazo = [
    ...valoresDe(parametros, "situacaoPrazo"),
    ...valoresDe(parametros, "prazo").flatMap((valor) => valorDaChave(PRAZO_ANTIGO, valor.toLowerCase()) ?? []),
  ];
  return {
    q: (parametros.get("q") ?? "").slice(0, MAXIMO_BUSCA),
    instituicao: valoresDe(parametros, "instituicao").filter((valor) => /^[\p{L}\p{N}_-]{1,50}$/u.test(valor)),
    categoria: aceitos(valoresDe(parametros, "categoria"), VALORES.categoria),
    area: aceitos(valoresDe(parametros, "area"), VALORES.area),
    situacao: aceitos(valoresDe(parametros, "situacao"), VALORES.situacao),
    situacaoPrazo: aceitos(situacaoPrazo, VALORES.situacaoPrazo),
    validacao: aceitos(valoresDe(parametros, "validacao"), VALORES.validacao),
    ordenar: ordenacaoDaUrl(parametros.get("ordenar")),
  };
}

/** Query string da página de busca: só o que difere do padrão, sempre na mesma ordem. */
export function urlDosFiltros(filtros: Filtros): URLSearchParams {
  const parametros = new URLSearchParams();
  if (filtros.q.trim()) parametros.set("q", filtros.q.trim());
  for (const nome of FILTROS_DE_LISTA) {
    if (filtros[nome].length) parametros.set(nome, filtros[nome].join(","));
  }
  if (filtros.ordenar !== ORDENACAO_PADRAO) parametros.set("ordenar", filtros.ordenar);
  return parametros;
}

/** O termo de busca só é enviado à API quando tem o mínimo de caracteres que ela aceita. */
export function buscaValida(q: string): string | null {
  const termo = q.trim();
  return termo.length >= MINIMO_BUSCA ? termo : null;
}

/** Parâmetros de GET /editais/facetas (os mesmos filtros, sem ordenação nem paginação). */
export function parametrosDasFacetas(filtros: Filtros): URLSearchParams {
  const parametros = urlDosFiltros(filtros);
  parametros.delete("ordenar");
  const q = buscaValida(filtros.q);
  if (q) parametros.set("q", q);
  else parametros.delete("q");
  return parametros;
}

/** Parâmetros de GET /editais. */
export function parametrosDaListagem(filtros: Filtros, pagina: number, porPagina: number): URLSearchParams {
  const parametros = parametrosDasFacetas(filtros);
  parametros.set("ordenar", filtros.ordenar);
  parametros.set("pagina", String(pagina));
  parametros.set("porPagina", String(porPagina));
  return parametros;
}

export function quantosFiltrosAtivos(filtros: Filtros): number {
  return FILTROS_DE_LISTA.reduce((soma, nome) => soma + filtros[nome].length, 0);
}

export function temFiltrosOuBusca(filtros: Filtros): boolean {
  return quantosFiltrosAtivos(filtros) > 0 || filtros.q.trim() !== "";
}

/** Compara valores de filtro sem diferenciar maiúsculas ("cnpq" e "CNPq"), como a API. */
export function mesmoValor(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function estaAtivo(filtros: Filtros, nome: FiltroDeLista, valor: string): boolean {
  return (filtros[nome] as string[]).some((atual) => mesmoValor(atual, valor));
}

/** Acrescenta ou retira um valor de um filtro de lista. */
export function alternarValor(filtros: Filtros, nome: FiltroDeLista, valor: string): Filtros {
  const atuais = filtros[nome] as string[];
  const novos = estaAtivo(filtros, nome, valor) ? atuais.filter((atual) => !mesmoValor(atual, valor)) : [...atuais, valor];
  return { ...filtros, [nome]: novos };
}

/** Remove os filtros e a busca, mantendo a ordenação escolhida. */
export function limparFiltros(filtros: Filtros): Filtros {
  return { ...FILTROS_VAZIOS, ordenar: filtros.ordenar };
}
