import { describe, expect, test } from "vitest";
import { editalResumo } from "../teste/auxiliar.tsx";
import { descreverEvento } from "./historico.ts";
import { traduzirPendencia } from "./pendencias.ts";
import { descreverPrazo } from "./prazo.ts";

describe("prazo: informação não confirmada nunca aparece como fato", () => {
  test("prazo ausente ou incerto não mostra data nenhuma", () => {
    const incerto = descreverPrazo(
      editalResumo({ situacaoPrazo: "SEM_PRAZO_CONFIRMADO", verificacaoPrazo: "INCERTO", diasRestantes: null, dataFimInscricoes: "2027-01-15" }),
    );
    expect(incerto).toMatchObject({ titulo: "Prazo não confirmado", tipo: "nao_confirmado", urgencia: null });
    expect(incerto.detalhe).toMatch(/confira na fonte oficial/);
    expect(JSON.stringify(incerto)).not.toMatch(/2027|15\/01/);

    const ausente = descreverPrazo(
      editalResumo({ situacaoPrazo: "SEM_PRAZO_CONFIRMADO", verificacaoPrazo: "AUSENTE", diasRestantes: null, dataFimInscricoes: null }),
    );
    expect(ausente.titulo).toBe("Prazo não confirmado");
  });

  test("casos A e B: data não reencontrada ou sem evidência também não aparece", () => {
    const semConfianca = { situacaoPrazo: "SEM_PRAZO_CONFIRMADO" as const, diasRestantes: null, dataFimInscricoes: "2027-02-20" };
    const naoReencontrado = descreverPrazo(editalResumo({ ...semConfianca, verificacaoPrazo: "NAO_REENCONTRADO" }));
    expect(naoReencontrado).toMatchObject({
      titulo: "Prazo não confirmado",
      detalhe: "A data não aparece mais na publicação; confira na fonte oficial",
      tipo: "nao_confirmado",
      urgencia: null,
    });
    const semEvidencia = descreverPrazo(editalResumo({ ...semConfianca, verificacaoPrazo: "SEM_EVIDENCIA" }));
    expect(semEvidencia.detalhe).toBe("Não há registro de onde a data foi encontrada; confira na fonte oficial");
    expect(JSON.stringify([naoReencontrado, semEvidencia])).not.toMatch(/20\/02\/2027/);
  });

  test("caso C: edital validado mostra a data como confirmada", () => {
    expect(descreverPrazo(editalResumo({ verificacaoPrazo: "CONFIRMADO", diasRestantes: 82 }))).toMatchObject({
      titulo: "Inscrições até 02/03/2027",
      detalhe: "Faltam 82 dias",
      tipo: "confirmado",
    });
  });

  test("data extraída e não revisada aparece com a data e a nota de origem", () => {
    expect(descreverPrazo(editalResumo())).toEqual({
      titulo: "Inscrições até 02/03/2027",
      detalhe: null,
      nota: "Extraído automaticamente da publicação",
      urgencia: null,
      tipo: "nao_revisado",
    });
  });

  test("perto de fechar: urgência certa só com data confirmada; condicional sem revisão", () => {
    const emBreve = { situacaoPrazo: "ENCERRA_EM_BREVE" as const, diasRestantes: 3 };
    expect(descreverPrazo(editalResumo({ ...emBreve, verificacaoPrazo: "CONFIRMADO" }))).toMatchObject({
      detalhe: "Fecha em 3 dias",
      urgencia: "certa",
      nota: null,
    });
    expect(descreverPrazo(editalResumo({ ...emBreve, verificacaoPrazo: "NAO_REVISADO" }))).toMatchObject({
      detalhe: "Pode fechar em 3 dias",
      urgencia: "condicional",
    });
    expect(descreverPrazo(editalResumo({ ...emBreve, diasRestantes: 0, verificacaoPrazo: "CONFIRMADO" })).detalhe).toBe("Fecha hoje");
    expect(descreverPrazo(editalResumo({ ...emBreve, diasRestantes: 1, verificacaoPrazo: "NAO_REVISADO" })).detalhe).toBe("Pode fechar amanhã");
  });

  test("edital não encontrado na fonte há dias avisa que o prazo pode ter mudado, mesmo validado", () => {
    const antigo = { verificacaoDesatualizada: true, ultimaVerificacaoEm: "2026-12-05T16:00:00.000Z" };
    const aviso = "Não encontrado na fonte desde 05/12/2026; confira na fonte oficial";
    expect(descreverPrazo(editalResumo(antigo)).nota).toBe(aviso);
    expect(descreverPrazo(editalResumo({ ...antigo, verificacaoPrazo: "CONFIRMADO" })).nota).toBe(aviso);
    expect(descreverPrazo(editalResumo({ ...antigo, ultimaVerificacaoEm: null })).nota).toBe(
      "Sem registro de verificação na fonte; confira na fonte oficial",
    );
  });

  test("data não revisada que já passou é 'provavelmente encerrado', nunca 'encerrado'", () => {
    const prazo = descreverPrazo(
      editalResumo({ situacaoPrazo: "ENCERRADO", verificacaoPrazo: "NAO_REVISADO", diasRestantes: -2, dataFimInscricoes: "2026-12-08" }),
    );
    expect(prazo.titulo).toBe("Provavelmente encerrado");
    expect(prazo.detalhe).toBe("A data extraída (08/12/2026) já passou — confira na fonte oficial");
    expect(
      descreverPrazo(editalResumo({ situacaoPrazo: "ENCERRADO", verificacaoPrazo: "CONFIRMADO", diasRestantes: -2, dataFimInscricoes: "2026-12-08" }))
        .titulo,
    ).toBe("Inscrições encerradas em 08/12/2026");
  });
});

describe("textos do coletor em linguagem simples", () => {
  test("pendências conhecidas são traduzidas; as demais aparecem como vieram", () => {
    expect(traduzirPendencia("campo essencial ausente: data_fim_inscricoes")).toBe("Fim das inscrições: não encontrado na publicação.");
    expect(traduzirPendencia("campo incerto: valor_global (o PDF cita valores diferentes)")).toBe(
      "Valor global: não confirmado — o PDF cita valores diferentes.",
    );
    expect(traduzirPendencia("página de programa sem edital vigente identificado")).toBe("Página de programa sem edital vigente identificado");
  });

  test("eventos do histórico viram frases", () => {
    const evento = { id: 1, coletaId: 2, criadoEm: "2026-12-10T16:15:32.798Z" };
    expect(descreverEvento({ ...evento, tipo: "CAMPO_ALTERADO", campo: "dataFimInscricoes", valorAnterior: "2026-12-08", valorNovo: "2027-01-15" })).toBe(
      "Fim das inscrições: mudou de 08/12/2026 para 15/01/2027.",
    );
    expect(descreverEvento({ ...evento, tipo: "CAMPO_ALTERADO", campo: "valorGlobal", valorAnterior: null, valorNovo: "3000000.00" })).toMatch(
      /^Valor global: mudou de não informado para R\$\s3\.000\.000,00\.$/,
    );
    expect(descreverEvento({ ...evento, tipo: "DOCUMENTO_REMOVIDO", campo: "https://x/a.pdf", valorAnterior: { titulo: "Anexo I", tipo: "ANEXO" }, valorNovo: null })).toBe(
      "Documento “Anexo I” saiu da página oficial.",
    );
  });
});
