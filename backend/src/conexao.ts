/**
 * Configuração da conexão com o PostgreSQL. Com `ca` (certificado em texto PEM), a conexão é sempre
 * cifrada e o servidor é verificado; é o caso do Supabase, cuja CA não está entre as do Node.js.
 */
export function configurarConexao(url: string, ca?: string) {
  if (!ca) return { connectionString: url };
  // O driver pg dá preferência aos parâmetros ssl* da URL, que descartariam o certificado.
  const endereco = new URL(url);
  for (const nome of [...endereco.searchParams.keys()]) {
    if (nome.startsWith("ssl")) endereco.searchParams.delete(nome);
  }
  return { connectionString: endereco.href, ssl: { ca, rejectUnauthorized: true } };
}
