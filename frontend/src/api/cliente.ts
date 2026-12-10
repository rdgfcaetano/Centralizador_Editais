// Acesso à API REST. Em desenvolvimento, /api é encaminhado pelo Vite (vite.config.ts).
import type { EditalDetalhe, EventoEdital, Facetas, ListaEditais } from "./tipos.ts";

const BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

/** Falha ao consultar a API. `status` 0 indica que não houve resposta (rede ou API fora do ar). */
export class ErroDaApi extends Error {
  status: number;
  codigo: string;

  constructor(status: number, codigo: string, mensagem: string) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

async function obter<T>(caminho: string, sinal?: AbortSignal): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(BASE + caminho, { signal: sinal, headers: { Accept: "application/json" } });
  } catch (erro) {
    if (erro instanceof DOMException && erro.name === "AbortError") throw erro;
    throw new ErroDaApi(0, "SEM_CONEXAO", "Não foi possível conectar à API.");
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const erro = corpo?.erro;
    throw new ErroDaApi(resposta.status, erro?.codigo ?? "ERRO_HTTP", erro?.mensagem ?? `A API respondeu ${resposta.status}.`);
  }
  return corpo as T;
}

export function listarEditais(parametros: URLSearchParams, sinal?: AbortSignal) {
  return obter<ListaEditais>(`/editais?${parametros}`, sinal);
}

export async function facetasDosEditais(parametros: URLSearchParams, sinal?: AbortSignal) {
  return (await obter<{ dados: Facetas }>(`/editais/facetas?${parametros}`, sinal)).dados;
}

export async function detalharEdital(id: number, sinal?: AbortSignal) {
  return (await obter<{ dados: EditalDetalhe }>(`/editais/${id}`, sinal)).dados;
}

export async function historicoDoEdital(id: number, sinal?: AbortSignal) {
  return (await obter<{ dados: EventoEdital[] }>(`/editais/${id}/historico`, sinal)).dados;
}
