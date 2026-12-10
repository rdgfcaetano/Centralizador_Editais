// Como o prazo de inscrição aparece na interface. Regra crítica: uma data não confirmada nunca
// aparece como fato. A API informa a situação (situacaoPrazo) e a confiabilidade da data
// (verificacaoPrazo), calculadas no servidor com o fuso de Brasília.
import type { EditalResumo } from "../api/tipos.ts";
import { dataCurta, dataDoInstante } from "./formatacao.ts";

export interface DescricaoPrazo {
  /** Texto principal. Só traz a data quando ela foi encontrada sem divergência. */
  titulo: string;
  /** Complemento: dias restantes ou orientação. */
  detalhe: string | null;
  /** Origem da data, quando ela não foi revisada por uma pessoa, ou aviso de verificação antiga. */
  nota: string | null;
  /** Prazo terminando em até 7 dias; "condicional" quando a data ainda não foi revisada. */
  urgencia: "certa" | "condicional" | null;
  /** Tratamento visual: data confirmada por uma pessoa, extraída sem revisão ou não confirmada. */
  tipo: "confirmado" | "nao_revisado" | "nao_confirmado";
}

export const CONFIRA_NA_FONTE = "confira na fonte oficial";
export const EXTRAIDO_AUTOMATICAMENTE = "Extraído automaticamente da publicação";

export type CamposDoPrazo = Pick<
  EditalResumo,
  "situacaoPrazo" | "verificacaoPrazo" | "diasRestantes" | "dataFimInscricoes" | "ultimaVerificacaoEm" | "verificacaoDesatualizada"
>;

/** Por que a data não pode ser mostrada, para cada verificação que não a confirma. */
export const MOTIVO_SEM_PRAZO: Partial<Record<EditalResumo["verificacaoPrazo"], string>> = {
  INCERTO: "As datas divergem entre as publicações",
  NAO_REENCONTRADO: "A data não aparece mais na publicação",
  SEM_EVIDENCIA: "Não há registro de onde a data foi encontrada",
  AUSENTE: "Não encontramos a data na publicação",
};

function faltam(dias: number, condicional: boolean): string {
  const verbo = condicional ? "Pode fechar" : "Fecha";
  if (dias === 0) return `${verbo} hoje`;
  if (dias === 1) return `${verbo} amanhã`;
  return `${verbo} em ${dias} dias`;
}

/**
 * Um prazo futuro só vale para o que foi lido na última verificação: se o edital saiu da listagem ou
 * a fonte está fora do ar há dias, ele pode ter sido prorrogado, suspenso ou encerrado.
 */
function avisoDeVerificacao({ ultimaVerificacaoEm, verificacaoDesatualizada }: CamposDoPrazo): string | null {
  if (!verificacaoDesatualizada) return null;
  return ultimaVerificacaoEm
    ? `Não encontrado na fonte desde ${dataDoInstante(ultimaVerificacaoEm)}; ${CONFIRA_NA_FONTE}`
    : `Sem registro de verificação na fonte; ${CONFIRA_NA_FONTE}`;
}

export function descreverPrazo(edital: CamposDoPrazo): DescricaoPrazo {
  const { situacaoPrazo, verificacaoPrazo, diasRestantes, dataFimInscricoes } = edital;
  const confiavel = verificacaoPrazo === "CONFIRMADO" || verificacaoPrazo === "NAO_REVISADO";
  if (!confiavel || !dataFimInscricoes || diasRestantes === null) {
    return {
      titulo: "Prazo não confirmado",
      detalhe: `${MOTIVO_SEM_PRAZO[verificacaoPrazo] ?? MOTIVO_SEM_PRAZO.AUSENTE}; ${CONFIRA_NA_FONTE}`,
      nota: null,
      urgencia: null,
      tipo: "nao_confirmado",
    };
  }

  const data = dataCurta(dataFimInscricoes);
  const confirmado = verificacaoPrazo === "CONFIRMADO";

  if (situacaoPrazo === "ENCERRADO") {
    return confirmado
      ? { titulo: `Inscrições encerradas em ${data}`, detalhe: null, nota: null, urgencia: null, tipo: "confirmado" }
      : {
          titulo: "Provavelmente encerrado",
          detalhe: `A data extraída (${data}) já passou — ${CONFIRA_NA_FONTE}`,
          nota: null,
          urgencia: null,
          tipo: "nao_revisado",
        };
  }

  const emBreve = situacaoPrazo === "ENCERRA_EM_BREVE";
  if (confirmado) {
    return {
      titulo: `Inscrições até ${data}`,
      detalhe: emBreve ? faltam(diasRestantes, false) : `Faltam ${diasRestantes} dias`,
      nota: avisoDeVerificacao(edital),
      urgencia: emBreve ? "certa" : null,
      tipo: "confirmado",
    };
  }
  return {
    titulo: `Inscrições até ${data}`,
    detalhe: emBreve ? faltam(diasRestantes, true) : null,
    nota: avisoDeVerificacao(edital) ?? EXTRAIDO_AUTOMATICAMENTE,
    urgencia: emBreve ? "condicional" : null,
    tipo: "nao_revisado",
  };
}
