// As pendências chegam como texto do coletor ("campo incerto: data_fim_inscricoes (motivo)").
// Os padrões conhecidos são reescritos em linguagem simples; os demais aparecem como vieram.
import { rotuloDoCampo } from "./rotulos.ts";

export function traduzirPendencia(pendencia: string): string {
  const texto = pendencia.trim();

  const ausente = /^campo (?:essencial |obrigatório )?ausente: (\w+)$/i.exec(texto);
  if (ausente) return `${rotuloDoCampo(ausente[1])}: não encontrado na publicação.`;

  const incerto = /^campo incerto: (\w+)(?: \((.*)\))?$/is.exec(texto);
  if (incerto) return `${rotuloDoCampo(incerto[1])}: não confirmado${incerto[2] ? ` — ${incerto[2]}` : ""}.`;

  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
