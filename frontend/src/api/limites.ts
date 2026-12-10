// Limites que a API também valida. Repetidos aqui para o frontend recusar o mesmo que a API
// recusa; o teste limites.test.ts confere que os valores não divergem do backend.

/** Maior id aceito pela API (limite do INTEGER do PostgreSQL; MAIOR_ID em backend/src/api/validacao.ts). */
export const MAIOR_ID = 2_147_483_647;

/** Converte o id de um link no número que a API aceita, ou null se ela o recusaria. */
export function idDaUrl(texto: string): number | null {
  if (!/^\d+$/.test(texto)) return null;
  const id = Number(texto);
  return id >= 1 && id <= MAIOR_ID ? id : null;
}
