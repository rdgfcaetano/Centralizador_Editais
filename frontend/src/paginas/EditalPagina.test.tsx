import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { editalDetalhe, editalResumo, facetas, lista, renderizarRota, simularApi } from "../teste/auxiliar.tsx";

const semHistorico = { "/editais/:id/historico": () => ({ corpo: { dados: [] } }) };

describe("página de detalhe", () => {
  test("mostra o prazo extraído como coleta automática, com o link da publicação oficial", async () => {
    simularApi({ "/editais/:id": () => ({ corpo: { dados: editalDetalhe() } }), ...semHistorico });
    renderizarRota("/editais/1");

    await screen.findByRole("heading", { level: 1, name: /Ciência para todos/ });
    const acao = screen.getByRole("complementary", { name: "Prazo e publicação oficial" });
    expect(within(acao).getByText("Inscrições até 02/03/2027")).toBeInTheDocument();
    expect(within(acao).getByText("Extraído automaticamente da publicação")).toBeInTheDocument();
    expect(within(acao).getByText("Coleta automática")).toBeInTheDocument();
    const link = within(acao).getByRole("link", { name: /Ver publicação oficial/ });
    expect(link).toHaveAttribute("href", "https://www.gov.br/cnpq/chamada-38");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  test("campo incerto aparece como 'Não confirmado' e ausente como 'Não informado', nunca vazio", async () => {
    simularApi({
      "/editais/:id": () => ({
        corpo: {
          dados: editalDetalhe({
            estadoValidacao: "REQUER_REVISAO",
            situacaoPrazo: "SEM_PRAZO_CONFIRMADO",
            verificacaoPrazo: "INCERTO",
            diasRestantes: null,
            dataFimInscricoes: "2027-01-15",
            valorGlobal: null,
            categoria: null,
            descricao: null,
            evidencias: { dataFimInscricoes: { situacao: "incerto", observacao: "a página e o PDF informam datas diferentes" } },
            pendencias: ["campo incerto: data_fim_inscricoes (a página e o PDF divergem)"],
          }),
        },
      }),
      ...semHistorico,
    });
    renderizarRota("/editais/1");

    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/15\/01\/2027/)).not.toBeInTheDocument();
    expect(screen.getByText("Prazo não confirmado")).toBeInTheDocument();
    expect(screen.getByText(/As datas divergem entre as publicações; confira na fonte oficial/)).toBeInTheDocument();

    const ficha = within(screen.getByRole("region", { name: "Resumo" }));
    const valor = (rotulo: string) => ficha.getByText(rotulo).nextElementSibling;
    expect(valor("Fim das inscrições")).toHaveTextContent("Não confirmado");
    expect(valor("Fim das inscrições")).toHaveTextContent("Motivo: a página e o PDF informam datas diferentes");
    expect(valor("Valor global")).toHaveTextContent("Não informado");
    expect(valor("Categoria")).toHaveTextContent("Não informado");
    expect(screen.getByText(/Descrição não informada/)).toBeInTheDocument();
    expect(screen.getByText("Fim das inscrições: não confirmado — a página e o PDF divergem.")).toBeInTheDocument();
  });

  test("abrir um card leva ao detalhe com o foco no título e 'Voltar' para a mesma busca", async () => {
    simularApi({
      "/editais": () => lista([editalResumo()]),
      "/editais/facetas": () => facetas(),
      "/editais/:id": () => ({ corpo: { dados: editalDetalhe() } }),
      ...semHistorico,
    });
    const { router } = renderizarRota("/?instituicao=CNPq");
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole("link", { name: /Ciência para todos/ }));
    expect(router.state.location.pathname).toBe("/editais/1");
    const titulo = await screen.findByRole("heading", { level: 1, name: /Ciência para todos/ });
    await waitFor(() => expect(titulo).toHaveFocus());
    expect(screen.getByRole("link", { name: "Voltar para a busca" })).toHaveAttribute("href", "/?instituicao=CNPq");
  });

  test("caso A no detalhe: a data guardada de outra coleta não aparece na ficha nem no destaque", async () => {
    simularApi({
      "/editais/:id": () => ({
        corpo: {
          dados: editalDetalhe({
            estadoValidacao: "INCOMPLETO",
            situacaoPrazo: "SEM_PRAZO_CONFIRMADO",
            verificacaoPrazo: "NAO_REENCONTRADO",
            diasRestantes: null,
            dataFimInscricoes: "2027-02-20",
            evidencias: { dataFimInscricoes: { situacao: "encontrado" } },
            pendencias: ["campo essencial ausente: data_fim_inscricoes"],
          }),
        },
      }),
      ...semHistorico,
    });
    renderizarRota("/editais/1");

    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/20\/02\/2027/)).not.toBeInTheDocument();
    const acao = screen.getByRole("complementary", { name: "Prazo e publicação oficial" });
    expect(within(acao).getByText("A data não aparece mais na publicação; confira na fonte oficial")).toBeInTheDocument();
    const ficha = within(screen.getByRole("region", { name: "Resumo" }));
    const fim = ficha.getByText("Fim das inscrições").nextElementSibling;
    expect(fim).toHaveTextContent("Não confirmado");
    expect(fim).toHaveTextContent("Motivo: A data não aparece mais na publicação");
  });

  test("caso C no detalhe: edital validado mostra a data mesmo com evidência incerta", async () => {
    simularApi({
      "/editais/:id": () => ({
        corpo: {
          dados: editalDetalhe({
            estadoValidacao: "VALIDADO",
            verificacaoPrazo: "CONFIRMADO",
            evidencias: { dataFimInscricoes: { situacao: "incerto", observacao: "a página e o PDF divergem" } },
          }),
        },
      }),
      ...semHistorico,
    });
    renderizarRota("/editais/1");

    await screen.findByRole("heading", { level: 1 });
    const ficha = within(screen.getByRole("region", { name: "Resumo" }));
    expect(ficha.getByText("Fim das inscrições").nextElementSibling).toHaveTextContent(/^02\/03\/2027$/);
    expect(screen.getByText("Confirmado")).toBeInTheDocument();
  });

  test("edital sem URL de origem deixa isso explícito", async () => {
    simularApi({ "/editais/:id": () => ({ corpo: { dados: editalDetalhe({ urlOrigem: null }) } }), ...semHistorico });
    renderizarRota("/editais/1");

    expect(await screen.findByText(/Este edital não tem link da publicação oficial cadastrado/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ver publicação oficial/ })).not.toBeInTheDocument();
  });

  test("lista documentos (inclusive os que saíram da página) e o histórico", async () => {
    simularApi({
      "/editais/:id": () => ({
        corpo: {
          dados: editalDetalhe({
            documentos: [
              { id: 1, titulo: "Chamada", tipo: "EDITAL", url: "https://x/chamada.pdf", dataPublicacao: null, sha256: null, removidoEm: null },
              { id: 2, titulo: null, tipo: null, url: "https://x/antigo.pdf", dataPublicacao: null, sha256: null, removidoEm: "2026-12-05T12:00:00.000Z" },
            ],
          }),
        },
      }),
      "/editais/:id/historico": () => ({
        corpo: { dados: [{ id: 1, coletaId: 1, tipo: "CRIADO", campo: null, valorAnterior: null, valorNovo: {}, criadoEm: "2026-12-10T16:15:32.798Z" }] },
      }),
    });
    renderizarRota("/editais/1");

    const documentos = within(await screen.findByRole("region", { name: "Documentos" }));
    expect(documentos.getByRole("link", { name: /^Chamada/ })).toHaveAttribute("href", "https://x/chamada.pdf");
    expect(documentos.getByRole("link", { name: /Documento sem título/ })).toBeInTheDocument();
    expect(documentos.getByText(/Tipo não informado · saiu da página oficial em 05\/12\/2026/)).toBeInTheDocument();
    expect(await screen.findByText("Edital encontrado pela primeira vez na fonte oficial.")).toBeInTheDocument();
  });

  test("edital inexistente (404) e id inválido levam de volta à busca", async () => {
    simularApi({ "/editais/:id": () => ({ status: 404, corpo: { erro: { codigo: "EDITAL_NAO_ENCONTRADO" } } }), ...semHistorico });
    renderizarRota("/editais/999");
    expect(await screen.findByText("Esse edital não existe ou saiu do ar.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buscar outros editais" })).toHaveAttribute("href", "/");
  });

  test("id fora do intervalo aceito pela API mostra 'não existe' sem consultar a API", async () => {
    for (const id of ["0", "2147483648", "9999999999"]) {
      const chamadas = simularApi({ "/editais/:id": () => ({ status: 400, corpo: { erro: { codigo: "PARAMETRO_INVALIDO" } } }) });
      renderizarRota(`/editais/${id}`);
      expect(await screen.findByText("Esse edital não existe ou saiu do ar."), id).toBeInTheDocument();
      expect(chamadas, id).toEqual([]);
      cleanup();
    }
  });

  test("falha da API: 'Tentar de novo' refaz a consulta; falha só no histórico não derruba a página", async () => {
    let falhar = true;
    simularApi({
      "/editais/:id": () => (falhar ? { status: 500, corpo: { erro: { codigo: "ERRO_INTERNO" } } } : { corpo: { dados: editalDetalhe() } }),
      "/editais/:id/historico": () => "falha-de-rede",
    });
    renderizarRota("/editais/1");
    const usuario = userEvent.setup();

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Eita, não conseguimos carregar este edital.");
    falhar = false;
    await usuario.click(within(alerta).getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { level: 1, name: /Ciência para todos/ })).toBeInTheDocument();
    expect(await screen.findByText("Não deu pra carregar o histórico.")).toBeInTheDocument();
  });
});
