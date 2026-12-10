// Consultas com TanStack Query: cache, cancelamento de requisições antigas e nova tentativa.
import { keepPreviousData, QueryClient, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { parametrosDaListagem, parametrosDasFacetas, type Filtros } from "../busca/filtros.ts";
import { detalharEdital, ErroDaApi, facetasDosEditais, historicoDoEdital, listarEditais } from "./cliente.ts";

export const POR_PAGINA = 20;

export function criarQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        // Erros 4xx (edital inexistente, parâmetro inválido) não melhoram com nova tentativa.
        retry: (falhas, erro) => !(erro instanceof ErroDaApi && erro.status >= 400 && erro.status < 500) && falhas < 2,
      },
    },
  });
}

/** Páginas de GET /editais para o "carregar mais". Os resultados anteriores ficam visíveis enquanto a nova busca carrega. */
export function useEditais(filtros: Filtros) {
  return useInfiniteQuery({
    queryKey: ["editais", parametrosDaListagem(filtros, 1, POR_PAGINA).toString()],
    queryFn: ({ pageParam, signal }) => listarEditais(parametrosDaListagem(filtros, pageParam, POR_PAGINA), signal),
    initialPageParam: 1,
    getNextPageParam: ({ paginacao }) => (paginacao.pagina < paginacao.totalPaginas ? paginacao.pagina + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}

export function useFacetas(filtros: Filtros) {
  const parametros = parametrosDasFacetas(filtros);
  return useQuery({
    queryKey: ["facetas", parametros.toString()],
    queryFn: ({ signal }) => facetasDosEditais(parametros, signal),
    placeholderData: keepPreviousData,
  });
}

export function useEdital(id: number) {
  return useQuery({ queryKey: ["edital", id], queryFn: ({ signal }) => detalharEdital(id, signal) });
}

export function useHistorico(id: number) {
  return useQuery({ queryKey: ["historico", id], queryFn: ({ signal }) => historicoDoEdital(id, signal) });
}
