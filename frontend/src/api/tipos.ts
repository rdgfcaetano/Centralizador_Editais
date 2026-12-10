// Formato das respostas da API (documentação/API_SPRINT_6.md; situacaoPrazo e facetas na Sprint 7).
// Campos ausentes chegam como null: a interface nunca deve presumir um valor.

export type Categoria = "PESQUISA" | "BOLSA" | "FOMENTO" | "OUTRA";
export type Area =
  | "ARTES"
  | "DIREITO"
  | "EDUCACAO"
  | "EXATAS_ENGENHARIAS"
  | "HISTORIA"
  | "HUMANAS_SOCIAIS"
  | "MEIO_AMBIENTE"
  | "MILITAR"
  | "SAUDE"
  | "TECNOLOGIA"
  | "TODAS";
export type SituacaoEdital = "ABERTO" | "ENCERRADO" | "SUSPENSO" | "CANCELADO";
export type EstadoValidacao = "PENDENTE" | "VALIDADO" | "REQUER_REVISAO" | "INCOMPLETO";
export type Prazo = "aberto" | "encerrado" | "sem_prazo";
export type SituacaoPrazo = "ABERTO" | "ENCERRA_EM_BREVE" | "ENCERRADO" | "SEM_PRAZO_CONFIRMADO";
export type VerificacaoPrazo = "CONFIRMADO" | "NAO_REVISADO" | "INCERTO" | "NAO_REENCONTRADO" | "SEM_EVIDENCIA" | "AUSENTE";
export type TipoDocumento = "EDITAL" | "RETIFICACAO" | "ANEXO" | "RESULTADO" | "OUTRO";
export type TipoEvento =
  | "CRIADO"
  | "CAMPO_ALTERADO"
  | "DOCUMENTO_ADICIONADO"
  | "DOCUMENTO_ALTERADO"
  | "DOCUMENTO_REMOVIDO"
  | "DUPLICATA_SINALIZADA";

export interface EditalResumo {
  id: number;
  titulo: string;
  numero: string | null;
  categoria: Categoria | null;
  areas: Area[]; // vazia: nenhuma área identificada
  situacao: SituacaoEdital | null;
  prazo: Prazo;
  situacaoPrazo: SituacaoPrazo;
  verificacaoPrazo: VerificacaoPrazo;
  diasRestantes: number | null;
  dataPublicacao: string | null; // AAAA-MM-DD
  dataInicioInscricoes: string | null;
  dataFimInscricoes: string | null;
  valorGlobal: string | null; // "3000000.00"
  urlOrigem: string | null; // obrigatória no banco; tratada como opcional por segurança
  estadoValidacao: EstadoValidacao;
  ultimaVerificacaoEm: string | null; // ISO 8601
  verificacaoDesatualizada: boolean; // não encontrado na fonte há mais de 3 dias
  instituicao: { id: number; sigla: string | null; nome: string };
  fonte: { id: number; nome: string };
}

export interface Evidencia {
  situacao: "encontrado" | "ausente" | "incerto";
  origem?: string | null;
  trecho?: string | null;
  observacao?: string | null;
}

export interface Documento {
  id: number;
  titulo: string | null;
  tipo: TipoDocumento | null;
  url: string;
  dataPublicacao: string | null;
  sha256: string | null;
  removidoEm: string | null;
}

export interface PossivelDuplicata {
  id: number;
  situacao: "PENDENTE" | "CONFIRMADA" | "DESCARTADA";
  criterios: string[];
  outroEdital: { id: number; titulo: string };
}

export interface EditalDetalhe extends EditalResumo {
  descricao: string | null;
  pendencias: string[];
  evidencias: Partial<Record<string, Evidencia>>;
  instituicao: EditalResumo["instituicao"] & { siteUrl: string | null };
  fonte: EditalResumo["fonte"] & { url: string };
  documentos: Documento[];
  possiveisDuplicatas: PossivelDuplicata[];
  criadoEm: string;
  atualizadoEm: string;
}

export interface EventoEdital {
  id: number;
  coletaId: number | null;
  tipo: TipoEvento;
  campo: string | null;
  valorAnterior: unknown;
  valorNovo: unknown;
  criadoEm: string;
}

export interface Paginacao {
  pagina: number;
  porPagina: number;
  total: number;
  totalPaginas: number;
}

export interface ListaEditais {
  dados: EditalResumo[];
  paginacao: Paginacao;
}

export interface ItemFaceta<T extends string = string> {
  valor: T;
  total: number;
}

export interface Facetas {
  total: number;
  instituicao: (ItemFaceta & { id: number; sigla: string | null; nome: string })[];
  categoria: ItemFaceta<Categoria>[];
  area: ItemFaceta<Area>[];
  situacao: ItemFaceta<SituacaoEdital>[];
  prazo: ItemFaceta<Prazo>[];
  situacaoPrazo: ItemFaceta<SituacaoPrazo>[];
  validacao: ItemFaceta<EstadoValidacao>[];
}
