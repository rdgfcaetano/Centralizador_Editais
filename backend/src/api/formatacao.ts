// Conversões dos valores do banco para o JSON das respostas.

/** Colunas DATE: "2027-03-02". */
export function dataIso(data: Date | null): string | null {
  return data ? data.toISOString().slice(0, 10) : null;
}

/** Valores monetários (Decimal do Prisma) como texto, para não perder precisão: "3000000.00". */
export function decimal(valor: { toFixed(casas: number): string } | null): string | null {
  return valor ? valor.toFixed(2) : null;
}

/** A data de hoje em Brasília, à meia-noite UTC, para comparar com colunas DATE. */
export function hoje(agora = new Date()): Date {
  const data = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
  return new Date(`${data}T00:00:00Z`);
}

export type Prazo = "aberto" | "encerrado" | "sem_prazo";

/** O edital está aberto até o fim do último dia de inscrição. */
export function situacaoDoPrazo(fimInscricoes: Date | null, referencia = hoje()): Prazo {
  if (!fimInscricoes) return "sem_prazo";
  return fimInscricoes >= referencia ? "aberto" : "encerrado";
}

// Sprint 7: situação do prazo para a interface, que nunca deve apresentar um prazo incerto como fato.
export type SituacaoPrazo = "ABERTO" | "ENCERRA_EM_BREVE" | "ENCERRADO" | "SEM_PRAZO_CONFIRMADO";
export const SITUACOES_PRAZO: SituacaoPrazo[] = ["ABERTO", "ENCERRA_EM_BREVE", "ENCERRADO", "SEM_PRAZO_CONFIRMADO"];

/**
 * De onde vem a confiança na data de fim das inscrições:
 * - CONFIRMADO: edital revisado por uma pessoa (prevalece sobre a evidência da coleta);
 * - NAO_REVISADO: data encontrada na publicação, sem divergência, ainda não revisada;
 * - INCERTO: a extração ficou ambígua (página e PDF divergem, datas repetidas);
 * - NAO_REENCONTRADO: a última coleta não achou a data, e o banco guarda a de uma coleta anterior;
 * - SEM_EVIDENCIA: há data, mas nenhum registro de onde ela foi encontrada;
 * - AUSENTE: sem data.
 * Só CONFIRMADO e NAO_REVISADO entram em ABERTO, ENCERRA_EM_BREVE e ENCERRADO.
 */
export type VerificacaoPrazo = "CONFIRMADO" | "NAO_REVISADO" | "INCERTO" | "NAO_REENCONTRADO" | "SEM_EVIDENCIA" | "AUSENTE";

/** Faltando até este número de dias (inclusive), o prazo "encerra em breve". */
export const DIAS_EM_BREVE = 7;

const DIA_EM_MS = 86_400_000;

/**
 * Dias sem encontrar o edital na fonte até avisar que os dados podem estar desatualizados. As
 * fontes são coletadas a cada 12 ou 24 horas, então 3 dias significam várias coletas sem sucesso ou
 * que o edital saiu da listagem (o que pode indicar encerramento, suspensão ou mudança de página).
 */
export const DIAS_SEM_VERIFICACAO = 3;

export function verificacaoDesatualizada(ultimaVerificacao: Date | null, agora = new Date()): boolean {
  return !ultimaVerificacao || agora.getTime() - ultimaVerificacao.getTime() > DIAS_SEM_VERIFICACAO * DIA_EM_MS;
}

/**
 * Pendência que o coletor grava quando a coleta não encontrou o prazo (coletor/validacao.py). Até
 * as pendências serem estruturadas, a comparação é pelo texto exato. Uma pendência de prazo
 * incerto não precisa de regra própria: na mesma coleta, a evidência do campo também fica incerta.
 */
export const PENDENCIAS_PRAZO_AUSENTE = ["campo essencial ausente: data_fim_inscricoes"];

export function somarDias(data: Date, dias: number): Date {
  return new Date(data.getTime() + dias * DIA_EM_MS);
}

export function verificarPrazo(
  fimInscricoes: Date | null,
  estadoValidacao: string,
  situacaoEvidencia: string | null,
  pendencias: readonly string[] = [],
): VerificacaoPrazo {
  if (!fimInscricoes) return "AUSENTE";
  if (estadoValidacao === "VALIDADO") return "CONFIRMADO";
  if (situacaoEvidencia === "incerto") return "INCERTO";
  if (situacaoEvidencia === "ausente" || pendencias.some((p) => PENDENCIAS_PRAZO_AUSENTE.includes(p))) return "NAO_REENCONTRADO";
  return situacaoEvidencia === "encontrado" ? "NAO_REVISADO" : "SEM_EVIDENCIA";
}

/**
 * Avalia o fim das inscrições. Uma data que não é confiável (incerta, não reencontrada ou sem
 * evidência) não tem situação nem dias restantes: fica SEM_PRAZO_CONFIRMADO.
 */
export function avaliarPrazo(
  fimInscricoes: Date | null,
  estadoValidacao: string,
  situacaoEvidencia: string | null,
  pendencias: readonly string[] = [],
  referencia = hoje(),
): { situacaoPrazo: SituacaoPrazo; verificacaoPrazo: VerificacaoPrazo; diasRestantes: number | null } {
  const verificacaoPrazo = verificarPrazo(fimInscricoes, estadoValidacao, situacaoEvidencia, pendencias);
  if (!fimInscricoes || (verificacaoPrazo !== "CONFIRMADO" && verificacaoPrazo !== "NAO_REVISADO")) {
    return { situacaoPrazo: "SEM_PRAZO_CONFIRMADO", verificacaoPrazo, diasRestantes: null };
  }
  const diasRestantes = Math.round((fimInscricoes.getTime() - referencia.getTime()) / DIA_EM_MS);
  const situacaoPrazo: SituacaoPrazo =
    diasRestantes < 0 ? "ENCERRADO" : diasRestantes <= DIAS_EM_BREVE ? "ENCERRA_EM_BREVE" : "ABERTO";
  return { situacaoPrazo, verificacaoPrazo, diasRestantes };
}
