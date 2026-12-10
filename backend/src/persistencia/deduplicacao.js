// Decide se um edital coletado já existe no banco, comparando-o com os editais da mesma
// instituição. Os critérios são simples e registrados em cada decisão; na dúvida, o edital é
// gravado como novo e o par é sinalizado para revisão, nunca mesclado.
import { semelhancaTitulos, titulosSemRelacao } from "./normalizacao.js";

export const LIMITE_SEMELHANCA = 0.8;

/**
 * Se a única coincidência é o número e os títulos não têm relação. A CAPES numera à parte os editais
 * conjuntos e os das suas diretorias, então "5/2026" pode ser de dois programas diferentes.
 */
export function numeroPorCoincidencia(criterios, tituloA, tituloB) {
  return criterios.length === 1 && criterios[0] === "numero" && titulosSemRelacao(tituloA, tituloB);
}

/**
 * Critérios em comum entre dois editais, cada um descrito por
 * { fonteId, urlOrigemNormalizada, tituloNormalizado, numero, hashes: string[] }.
 */
export function criteriosEmComum(a, b) {
  const criterios = [];
  if (a.urlOrigemNormalizada === b.urlOrigemNormalizada) criterios.push("url");
  if (a.hashes.some((hash) => b.hashes.includes(hash))) criterios.push("hash_documento");

  const numerosDiferentes = a.numero && b.numero && a.numero !== b.numero;
  if (a.numero && a.numero === b.numero) criterios.push("numero");
  // Títulos parecidos com números diferentes são editais diferentes de uma mesma série.
  if (!numerosDiferentes) {
    if (a.tituloNormalizado === b.tituloNormalizado) {
      criterios.push("titulo_igual");
    } else {
      const semelhanca = semelhancaTitulos(a.tituloNormalizado, b.tituloNormalizado);
      if (semelhanca >= LIMITE_SEMELHANCA) criterios.push(`titulo_semelhante:${semelhanca.toFixed(2)}`);
    }
  }
  return numeroPorCoincidencia(criterios, a.tituloNormalizado, b.tituloNormalizado) ? [] : criterios;
}

/**
 * Classifica `registro` em relação a `existentes` (editais da mesma instituição).
 *
 * - Mesma fonte e mesma URL normalizada: é o mesmo edital.
 * - Mesma fonte, mesmo número e mesmo título normalizado, com outra URL: é o mesmo edital cuja
 *   página mudou de endereço, desde que esse edital ainda não tenha sido encontrado nesta coleta
 *   em sua própria URL (`vistos`) e que só um edital atenda à regra.
 * - Qualquer outro critério em comum (número, título igual ou semelhante, hash do PDF, URL em
 *   outra fonte): edital novo, com o par sinalizado como possível duplicata.
 *
 * Retorna { existente, criterios, suspeitas: [{ edital, criterios }] }.
 */
export function classificar(registro, existentes, vistos = new Set()) {
  const mesmaUrl = existentes.find(
    (e) => e.fonteId === registro.fonteId && e.urlOrigemNormalizada === registro.urlOrigemNormalizada,
  );
  if (mesmaUrl) return { existente: mesmaUrl, criterios: ["url"], suspeitas: [] };

  const suspeitas = [];
  for (const edital of existentes) {
    const criterios = criteriosEmComum(registro, edital);
    if (criterios.length) suspeitas.push({ edital, criterios });
  }

  const mudouDeEndereco = suspeitas.filter(
    ({ edital, criterios }) =>
      edital.fonteId === registro.fonteId &&
      criterios.includes("numero") &&
      criterios.includes("titulo_igual") &&
      !vistos.has(edital.id),
  );
  if (mudouDeEndereco.length === 1) {
    return { existente: mudouDeEndereco[0].edital, criterios: mudouDeEndereco[0].criterios, suspeitas: [] };
  }
  return { existente: null, criterios: [], suspeitas };
}
