// Endereços das páginas. O detalhe usa o id do edital, que não muda entre coletas: a URL é
// estável e pode ser compartilhada, indexada ou pré-renderizada no futuro.
export const rotas = {
  busca: "/",
  edital: (id: number) => `/editais/${id}`,
} as const;
