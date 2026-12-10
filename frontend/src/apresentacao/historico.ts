// Eventos do histórico (GET /editais/:id/historico) em frases curtas.
import type { EventoEdital } from "../api/tipos.ts";
import { dataCurta, dinheiro, NAO_INFORMADO } from "./formatacao.ts";
import { AREA, CATEGORIA, rotuloDoCampo, SITUACAO, TIPO_DOCUMENTO, VALIDACAO } from "./rotulos.ts";

function rotuloDe<T extends string>(mapa: Record<T, string | { rotulo: string }>, valor: string): string | null {
  if (!(valor in mapa)) return null;
  const item = mapa[valor as T];
  return typeof item === "string" ? item : item.rotulo;
}

function valorLegivel(campo: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === "") return NAO_INFORMADO.toLowerCase();
  if (campo === "areas" && Array.isArray(valor)) {
    return valor.map((area) => rotuloDe(AREA, String(area)) ?? String(area)).join(", ") || NAO_INFORMADO.toLowerCase();
  }
  if (typeof valor !== "string") return JSON.stringify(valor);
  const rotulo =
    (campo === "estadoValidacao" && rotuloDe(VALIDACAO, valor)) ||
    (campo === "categoria" && rotuloDe(CATEGORIA, valor)) ||
    (campo === "situacao" && rotuloDe(SITUACAO, valor));
  if (rotulo) return rotulo;
  if (campo === "valorGlobal" && /^\d+(\.\d+)?$/.test(valor)) return dinheiro(valor);
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return dataCurta(valor);
  return valor.length > 120 ? `${valor.slice(0, 117)}…` : valor;
}

function nomeDoDocumento(evento: EventoEdital): string {
  const dados = (evento.valorNovo ?? evento.valorAnterior) as { titulo?: string | null; tipo?: string | null } | null;
  return dados?.titulo || (dados?.tipo && rotuloDe(TIPO_DOCUMENTO, dados.tipo)) || "sem título";
}

export function descreverEvento(evento: EventoEdital): string {
  switch (evento.tipo) {
    case "CRIADO":
      return "Edital encontrado pela primeira vez na fonte oficial.";
    case "CAMPO_ALTERADO": {
      const campo = evento.campo ?? "";
      if (campo === "descricao" || campo === "titulo") return `${rotuloDoCampo(campo)} atualizado na fonte oficial.`;
      return `${rotuloDoCampo(campo)}: mudou de ${valorLegivel(campo, evento.valorAnterior)} para ${valorLegivel(campo, evento.valorNovo)}.`;
    }
    case "DOCUMENTO_ADICIONADO":
      // Com valorAnterior ({ removidoEm }), o documento tinha saído da página e voltou.
      return evento.valorAnterior
        ? `Documento “${nomeDoDocumento(evento)}” voltou à página oficial.`
        : `Novo documento: “${nomeDoDocumento(evento)}”.`;
    case "DOCUMENTO_ALTERADO":
      return "Um documento foi substituído por outra versão no mesmo endereço.";
    case "DOCUMENTO_REMOVIDO":
      return `Documento “${nomeDoDocumento(evento)}” saiu da página oficial.`;
    case "DUPLICATA_SINALIZADA":
      return "Sinalizado como possível duplicata de outro edital.";
    default:
      return "Alteração registrada.";
  }
}
