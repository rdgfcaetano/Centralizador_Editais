// Textos de interface para os valores da API, num lugar só, para manter os rótulos consistentes.
import type { Area, Categoria, EstadoValidacao, SituacaoEdital, SituacaoPrazo, TipoDocumento } from "../api/tipos.ts";
import type { NomeIcone } from "../componentes/Icone.tsx";

export type Tom = "confirmado" | "automatico" | "revisao" | "incerto";

/**
 * Estado de validação. Só VALIDADO (revisado por uma pessoa) é "Confirmado". PENDENTE é o caso comum,
 * sem problema detectado, e fica discreto; os que pedem atenção usam o tratamento de incerteza
 * (contorno tracejado), nunca a cor de urgência.
 */
export const VALIDACAO: Record<EstadoValidacao, { rotulo: string; explicacao: string; tom: Tom; icone: NomeIcone }> = {
  VALIDADO: {
    rotulo: "Confirmado",
    explicacao: "Uma pessoa conferiu estas informações com a publicação oficial.",
    tom: "confirmado",
    icone: "confirmado",
  },
  PENDENTE: {
    rotulo: "Coleta automática",
    explicacao: "Informações extraídas automaticamente da publicação, ainda não conferidas por uma pessoa.",
    tom: "automatico",
    icone: "info",
  },
  REQUER_REVISAO: {
    rotulo: "Requer conferência",
    explicacao: "Encontramos divergências ou trechos que não deu para ler. Confira na fonte oficial.",
    tom: "revisao",
    icone: "alerta",
  },
  INCOMPLETO: {
    rotulo: "Informação incompleta",
    explicacao: "Faltam informações essenciais, como o prazo de inscrição. Confira na fonte oficial.",
    tom: "incerto",
    icone: "incompleto",
  },
};

export const CATEGORIA: Record<Categoria, string> = {
  PESQUISA: "Pesquisa",
  BOLSA: "Bolsa",
  FOMENTO: "Fomento",
  OUTRA: "Outra",
};

export const AREA: Record<Area, string> = {
  ARTES: "Artes e Cultura",
  DIREITO: "Direito",
  EDUCACAO: "Educação",
  EXATAS_ENGENHARIAS: "Exatas e Engenharias",
  HISTORIA: "História",
  HUMANAS_SOCIAIS: "Humanas e Sociais",
  MEIO_AMBIENTE: "Meio Ambiente",
  MILITAR: "Militar e Defesa",
  SAUDE: "Saúde",
  TECNOLOGIA: "Tecnologia e Inovação",
  TODAS: "Todas as áreas",
};

/** Áreas de um edital numa linha, ou null se nenhuma foi identificada. */
export function nomesDasAreas(areas: Area[]): string | null {
  return areas.length ? areas.map((area) => AREA[area]).join(", ") : null;
}

/** Situação declarada no edital (campo `situacao`), diferente do prazo calculado. */
export const SITUACAO: Record<SituacaoEdital, string> = {
  ABERTO: "Aberto",
  ENCERRADO: "Encerrado",
  SUSPENSO: "Suspenso",
  CANCELADO: "Cancelado",
};

/**
 * Filtro `situacaoPrazo` da API. Só entram em "fecha" ou "já passou" as datas encontradas na última
 * coleta ou validadas; as demais ficam em "Prazo não confirmado". Na ordem em que aparecem.
 */
export const SITUACAO_PRAZO: Record<SituacaoPrazo, string> = {
  ENCERRA_EM_BREVE: "Fecha em até 7 dias",
  ABERTO: "Fecha em mais de 7 dias",
  ENCERRADO: "Prazo já passou",
  SEM_PRAZO_CONFIRMADO: "Prazo não confirmado",
};

export const TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  EDITAL: "Edital",
  RETIFICACAO: "Retificação",
  ANEXO: "Anexo",
  RESULTADO: "Resultado",
  OUTRO: "Documento",
};

/** Campos do edital; aceita os nomes da API (camelCase) e os do coletor (snake_case). */
const CAMPOS: Record<string, string> = {
  titulo: "Título",
  instituicao: "Instituição",
  numero: "Número",
  descricao: "Descrição",
  categoria: "Categoria",
  areas: "Áreas",
  situacao: "Situação",
  dataPublicacao: "Data de publicação",
  dataInicioInscricoes: "Início das inscrições",
  dataFimInscricoes: "Fim das inscrições",
  valorGlobal: "Valor global",
  urlOrigem: "Link da publicação oficial",
  estadoValidacao: "Estado de validação",
};

export function rotuloDoCampo(campo: string): string {
  const camel = campo.replace(/_(\w)/g, (_, letra: string) => letra.toUpperCase());
  return CAMPOS[camel] ?? campo;
}
