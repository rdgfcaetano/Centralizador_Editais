// Renderiza as rotas reais da aplicação com um roteador em memória e simula a API com um
// fetch falso, para testar as páginas sem servidor.
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";
import type { EditalDetalhe, EditalResumo, Facetas, ListaEditais } from "../api/tipos.ts";
import { ROTAS } from "../app/App.tsx";

export function renderizarRota(url: string) {
  const router = createMemoryRouter(ROTAS, { initialEntries: [url] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  /** Query string atual, decodificada, para comparar com o esperado. */
  const busca = () => decodeURIComponent(router.state.location.search);
  return { router, busca };
}

type Resposta = { status?: number; corpo: unknown } | "falha-de-rede";
type Manipulador = (url: URL) => Resposta | Promise<Resposta>;

/**
 * Substitui o fetch: cada chamada vai ao manipulador do caminho (/editais, /editais/facetas…).
 * Devolve a lista de URLs pedidas, para verificar os parâmetros enviados à API.
 */
export function simularApi(manipuladores: Record<string, Manipulador>) {
  const chamadas: URL[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada) => {
    const url = new URL(String(entrada), "http://localhost");
    chamadas.push(url);
    const caminho = url.pathname.replace(/^\/api/, "");
    const manipulador = manipuladores[caminho] ?? manipuladores[caminho.replace(/\d+/g, ":id")];
    if (!manipulador) return new Response(JSON.stringify({ erro: { codigo: "ROTA_NAO_ENCONTRADA" } }), { status: 404 });
    const resposta = await manipulador(url);
    if (resposta === "falha-de-rede") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(resposta.corpo), { status: resposta.status ?? 200 });
  });
  return chamadas;
}

export function editalResumo(dados: Partial<EditalResumo> = {}): EditalResumo {
  return {
    id: 1,
    titulo: "Chamada CNPq nº 38/2026 - Ciência para todos",
    numero: "38/2026",
    categoria: null,
    areas: [],
    situacao: null,
    prazo: "aberto",
    situacaoPrazo: "ABERTO",
    verificacaoPrazo: "NAO_REVISADO",
    diasRestantes: 82,
    dataPublicacao: "2026-11-26",
    dataInicioInscricoes: "2026-11-26",
    dataFimInscricoes: "2027-03-02",
    valorGlobal: "3000000.00",
    urlOrigem: "https://www.gov.br/cnpq/chamada-38",
    estadoValidacao: "PENDENTE",
    ultimaVerificacaoEm: "2026-12-10T16:39:04.000Z",
    verificacaoDesatualizada: false,
    instituicao: { id: 1, sigla: "CNPq", nome: "Conselho Nacional de Desenvolvimento Científico e Tecnológico" },
    fonte: { id: 1, nome: "Chamadas abertas" },
    ...dados,
  };
}

export function editalDetalhe(dados: Partial<EditalDetalhe> = {}): EditalDetalhe {
  const resumo = editalResumo(dados);
  return {
    descricao: "O CNPq torna pública a presente Chamada.",
    pendencias: [],
    evidencias: {},
    documentos: [],
    possiveisDuplicatas: [],
    criadoEm: "2026-12-10T16:15:32.777Z",
    atualizadoEm: "2026-12-10T16:39:05.115Z",
    ...dados,
    ...resumo,
    instituicao: { ...resumo.instituicao, siteUrl: "https://www.gov.br/cnpq", ...dados.instituicao },
    fonte: { ...resumo.fonte, url: "https://www.gov.br/cnpq/chamadas", ...dados.fonte },
  };
}

export function lista(editais: EditalResumo[], pagina = 1, total = editais.length, porPagina = 20): { corpo: ListaEditais } {
  return { corpo: { dados: editais, paginacao: { pagina, porPagina, total, totalPaginas: Math.ceil(total / porPagina) } } };
}

export function facetas(dados: Partial<Facetas> = {}): { corpo: { dados: Facetas } } {
  return {
    corpo: {
      dados: {
        total: 45,
        instituicao: [
          { valor: "CAPES", id: 2, sigla: "CAPES", nome: "Coordenação de Aperfeiçoamento de Pessoal de Nível Superior", total: 33 },
          { valor: "CNPq", id: 1, sigla: "CNPq", nome: "Conselho Nacional de Desenvolvimento Científico e Tecnológico", total: 12 },
        ],
        categoria: [{ valor: "BOLSA", total: 1 }],
        area: [{ valor: "EDUCACAO", total: 7 }],
        situacao: [],
        prazo: [
          { valor: "aberto", total: 11 },
          { valor: "sem_prazo", total: 34 },
        ],
        situacaoPrazo: [
          { valor: "ABERTO", total: 9 },
          { valor: "ENCERRA_EM_BREVE", total: 1 },
          { valor: "SEM_PRAZO_CONFIRMADO", total: 35 },
        ],
        validacao: [{ valor: "PENDENTE", total: 9 }],
        ...dados,
      },
    },
  };
}
