// Chaves de comparação entre coletas e entre fontes. Servem só para identificar registros:
// o banco guarda também o título e a URL como foram publicados.

// Parâmetros que não mudam o conteúdo da página.
const PARAMETROS_DE_RASTREAMENTO = /^(?:utm_\w+|fbclid|gclid|mc_cid|mc_eid)$/i;
// O Plone serve o mesmo arquivo em ".../edital.pdf", ".../edital.pdf/view",
// ".../edital.pdf/@@display-file/file" e ".../edital.pdf/@@download/file".
const SUFIXOS_PLONE = /\/(?:@@(?:display-file|download)\/file|view)$/i;
// Palavras frequentes que não distinguem um edital de outro.
const PALAVRAS_VAZIAS = new Set([
  "a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas",
  "para", "por", "com", "ao", "aos", "n", "chamada", "publica", "edital", "programa",
]);

/**
 * URL comparável: https, host em minúsculas, sem fragmento, porta padrão, barra final,
 * parâmetros de rastreamento nem sufixos do Plone, e com os parâmetros em ordem alfabética.
 * Retorna null para endereços que não sejam http(s).
 */
export function normalizarUrl(url) {
  let partes;
  try {
    partes = new URL(String(url).trim());
  } catch {
    return null;
  }
  if (partes.protocol !== "http:" && partes.protocol !== "https:") return null;

  for (const chave of [...partes.searchParams.keys()]) {
    if (PARAMETROS_DE_RASTREAMENTO.test(chave)) partes.searchParams.delete(chave);
  }
  partes.searchParams.sort();
  const caminho = partes.pathname.replace(SUFIXOS_PLONE, "").replace(/\/+$/, "") || "/";
  // partes.host já vem em minúsculas e sem a porta padrão.
  return `https://${partes.host}${caminho}${partes.search}`;
}

/**
 * Título comparável: sem acentos, minúsculo, sem pontuação e com "nº 08/2026" reduzido a "n 8/2026".
 */
export function normalizarTitulo(texto) {
  return String(texto)
    .normalize("NFKD") // separa os acentos e transforma "º" em "o"
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\bn\s*(?:o\.?|°|\.)?\s*(?=\d)/g, "n ")
    .replace(/[^a-z0-9/]+/g, " ")
    .replace(/\b0+(?=\d)/g, "")
    .trim();
}

/** Número oficial sem zeros à esquerda: "08/2026" vira "8/2026". */
export function normalizarNumero(numero) {
  if (numero == null) return null;
  const texto = String(numero).replace(/\s+/g, "");
  const partes = texto.match(/^0*(\d+)\/(\d{4})$/);
  return partes ? `${partes[1]}/${partes[2]}` : texto || null;
}

/**
 * Se os dois títulos normalizados têm palavras próprias (fora as genéricas e os números) e nenhuma em
 * comum. Um título só com o número ("Edital nº 5/2026") não permite concluir que o assunto é outro.
 */
export function titulosSemRelacao(a, b) {
  const proprias = (titulo) => titulo.split(" ").filter((p) => /[a-z]/.test(p) && !PALAVRAS_VAZIAS.has(p));
  const pa = new Set(proprias(a));
  const pb = proprias(b);
  return pa.size > 0 && pb.length > 0 && !pb.some((palavra) => pa.has(palavra));
}

/**
 * Semelhança de Jaccard entre as palavras significativas de dois títulos normalizados:
 * 1 para o mesmo conjunto de palavras, 0 para nenhuma palavra em comum.
 */
export function semelhancaTitulos(a, b) {
  const palavras = (titulo) => new Set(titulo.split(" ").filter((p) => p && !PALAVRAS_VAZIAS.has(p)));
  const pa = palavras(a);
  const pb = palavras(b);
  if (pa.size === 0 || pb.size === 0) return 0;
  let comuns = 0;
  for (const palavra of pa) if (pb.has(palavra)) comuns += 1;
  return comuns / (pa.size + pb.size - comuns);
}
