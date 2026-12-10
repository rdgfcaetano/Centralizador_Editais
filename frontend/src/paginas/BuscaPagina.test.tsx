import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { editalResumo, facetas, lista, renderizarRota, simularApi } from "../teste/auxiliar.tsx";

describe("página de busca", () => {
  test("a URL de um link compartilhado vira os parâmetros enviados à API", async () => {
    const chamadas = simularApi({ "/editais": () => lista([editalResumo()]), "/editais/facetas": () => facetas() });
    renderizarRota("/?q=inovação&instituicao=CNPq&situacaoPrazo=ENCERRA_EM_BREVE&ordenar=prazoProximo");

    expect(await screen.findByRole("link", { name: /Ciência para todos/ })).toBeInTheDocument();
    const listagem = chamadas.find((url) => url.pathname.endsWith("/editais"))!;
    expect(Object.fromEntries(listagem.searchParams)).toEqual({
      q: "inovação",
      instituicao: "CNPq",
      situacaoPrazo: "ENCERRA_EM_BREVE",
      ordenar: "prazoProximo",
      pagina: "1",
      porPagina: "20",
    });
    const facetasPedidas = chamadas.find((url) => url.pathname.endsWith("/facetas"))!;
    expect(facetasPedidas.searchParams.get("q")).toBe("inovação");
    expect(screen.getByRole("searchbox", { name: "O que você procura?" })).toHaveValue("inovação");
    expect(screen.getByRole("combobox", { name: "Ordenar por" })).toHaveValue("prazoProximo");
  });

  test("os filtros vêm da API, e ligar um filtro atualiza a URL e os chips em uso", async () => {
    simularApi({ "/editais": () => lista([editalResumo()]), "/editais/facetas": () => facetas() });
    const { busca } = renderizarRota("/");
    const usuario = userEvent.setup();

    const lateral = await screen.findByRole("complementary", { name: "Filtros" });
    const capes = await within(lateral).findByRole("button", { name: /CAPES.*33 editais/ });
    expect(capes).toHaveAttribute("aria-pressed", "false");
    expect(within(lateral).queryByRole("group", { name: "Situação declarada" })).not.toBeInTheDocument();

    await usuario.click(capes);
    await waitFor(() => expect(busca()).toBe("?instituicao=CAPES"));
    expect(within(lateral).getByRole("button", { name: /CAPES/ })).toHaveAttribute("aria-pressed", "true");

    await usuario.click(screen.getByRole("button", { name: "Remover Instituição: CAPES" }));
    await waitFor(() => expect(busca()).toBe(""));
  });

  test("no celular, os filtros abrem num painel com o contador de filtros ativos", async () => {
    simularApi({ "/editais": () => lista([editalResumo()]), "/editais/facetas": () => facetas({ total: 12 }) });
    const { busca } = renderizarRota("/?instituicao=CNPq&situacaoPrazo=ENCERRA_EM_BREVE");
    const usuario = userEvent.setup();

    await usuario.click(await screen.findByRole("button", { name: "Filtros, 2 ativos" }));
    const painel = screen.getByRole("dialog", { name: "Filtros" });
    await usuario.click(await within(painel).findByRole("button", { name: /Fecha em até 7 dias/ }));
    await waitFor(() => expect(busca()).toBe("?instituicao=CNPq"));
    expect(screen.getByRole("button", { name: "Filtros, 1 ativo" })).toBeInTheDocument();
    await usuario.click(within(painel).getByRole("button", { name: "Ver 12 editais" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("a busca espera a pessoa parar de digitar (debounce) e grava o termo na URL", async () => {
    const chamadas = simularApi({ "/editais": () => lista([editalResumo()]), "/editais/facetas": () => facetas() });
    const { busca } = renderizarRota("/");
    const usuario = userEvent.setup();
    await screen.findByRole("link", { name: /Ciência para todos/ });
    const antes = chamadas.length;

    await usuario.type(screen.getByRole("searchbox"), "bolsa");
    expect(busca()).toBe(""); // ainda dentro do atraso
    await waitFor(() => expect(busca()).toBe("?q=bolsa"));
    const novas = () => chamadas.slice(antes).filter((url) => url.pathname.endsWith("/editais"));
    await waitFor(() => expect(novas().map((url) => url.searchParams.get("q"))).toEqual(["bolsa"])); // uma só consulta, não uma por letra
  });

  test("sem resultados: mensagem e botão para limpar os filtros", async () => {
    simularApi({ "/editais": () => lista([]), "/editais/facetas": () => facetas({ total: 0 }) });
    const { busca } = renderizarRota("/?categoria=BOLSA&q=xyz");
    const usuario = userEvent.setup();

    expect(await screen.findByText("Nada por aqui com esses filtros. Que tal tirar algum?")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Nenhum edital encontrado.");
    await usuario.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => expect(busca()).toBe(""));
  });

  test("erro da API: mensagem e 'Tentar de novo', que refaz a consulta", async () => {
    let falhar = true;
    simularApi({
      "/editais": () => (falhar ? "falha-de-rede" : lista([editalResumo()])),
      "/editais/facetas": () => facetas(),
    });
    renderizarRota("/");
    const usuario = userEvent.setup();

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Eita, não conseguimos carregar os editais.");
    expect(alerta).toHaveTextContent("a conexão caiu ou o servidor está fora do ar");
    falhar = false;
    await usuario.click(within(alerta).getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("link", { name: /Ciência para todos/ })).toBeInTheDocument();
  });

  test("erro só nos filtros não impede a lista; os filtros oferecem 'Tentar de novo'", async () => {
    simularApi({ "/editais": () => lista([editalResumo()]), "/editais/facetas": () => ({ status: 500, corpo: { erro: { codigo: "ERRO_INTERNO" } } }) });
    renderizarRota("/");
    expect(await screen.findByRole("link", { name: /Ciência para todos/ })).toBeInTheDocument();
    const lateral = screen.getByRole("complementary", { name: "Filtros" });
    expect(await within(lateral).findByText("Não deu pra carregar os filtros.")).toBeInTheDocument();
    expect(within(lateral).getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  test("'Carregar mais' traz a próxima página e anuncia o total", async () => {
    simularApi({
      "/editais": (url) =>
        url.searchParams.get("pagina") === "2"
          ? lista([editalResumo({ id: 2, titulo: "Segunda página" })], 2, 21)
          : lista([editalResumo()], 1, 21),
      "/editais/facetas": () => facetas(),
    });
    renderizarRota("/");
    const usuario = userEvent.setup();

    await screen.findByRole("link", { name: /Ciência para todos/ });
    expect(screen.getByRole("status")).toHaveTextContent("21 editais encontrados. Mostrando 1.");
    await usuario.click(screen.getByRole("button", { name: "Carregar mais" }));
    const novo = await screen.findByRole("link", { name: "Segunda página" });
    await waitFor(() => expect(novo).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Carregar mais" })).not.toBeInTheDocument();
  });

  test("o card mostra título, instituição, categoria, prazo e estado de validação", async () => {
    simularApi({
      "/editais": () =>
        lista([
          editalResumo({ categoria: "BOLSA", areas: ["EDUCACAO", "HISTORIA"], estadoValidacao: "VALIDADO", verificacaoPrazo: "CONFIRMADO", situacaoPrazo: "ENCERRA_EM_BREVE", diasRestantes: 3 }),
          editalResumo({
            id: 2,
            titulo: "Chamada com prazo divergente",
            estadoValidacao: "REQUER_REVISAO",
            situacaoPrazo: "SEM_PRAZO_CONFIRMADO",
            verificacaoPrazo: "INCERTO",
            diasRestantes: null,
            dataFimInscricoes: "2027-01-15",
          }),
        ]),
      "/editais/facetas": () => facetas(),
    });
    renderizarRota("/");

    const [confirmado, incerto] = (await screen.findAllByRole("article")).map((card) => within(card));
    expect(confirmado.getByText("CNPq")).toBeInTheDocument();
    expect(confirmado.getByText("Bolsa")).toBeInTheDocument();
    expect(confirmado.getByText("Educação, História")).toBeInTheDocument();
    expect(confirmado.getByText("Inscrições até 02/03/2027")).toBeInTheDocument();
    expect(confirmado.getByText("Fecha em 3 dias")).toBeInTheDocument();
    expect(confirmado.getByText("Confirmado")).toBeInTheDocument();

    expect(incerto.getByText("Categoria não informada")).toBeInTheDocument();
    expect(incerto.getByText("Área não identificada")).toBeInTheDocument();
    expect(incerto.getByText("Prazo não confirmado")).toBeInTheDocument();
    expect(incerto.queryByText(/15\/01\/2027/)).not.toBeInTheDocument();
    expect(incerto.getByText("Requer conferência")).toBeInTheDocument();
  });
});
