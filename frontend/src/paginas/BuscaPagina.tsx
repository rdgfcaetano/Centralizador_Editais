import { useEffect, useId, useRef } from "react";
import { useLocation } from "react-router";
import type { UseInfiniteQueryResult, InfiniteData } from "@tanstack/react-query";
import { useEditais, useFacetas } from "../api/consultas.ts";
import { ErroDaApi } from "../api/cliente.ts";
import type { ListaEditais } from "../api/tipos.ts";
import { MARCA } from "../app/marca.ts";
import { useTituloDaPagina } from "../app/useTituloDaPagina.ts";
import { plural } from "../apresentacao/formatacao.ts";
import { CampoBusca } from "../busca/CampoBusca.tsx";
import { ChipsAtivos } from "../busca/ChipsAtivos.tsx";
import { limparFiltros, ORDENACOES, temFiltrosOuBusca, type Filtros, type Ordenacao } from "../busca/filtros.ts";
import { GruposDeFiltro } from "../busca/GruposDeFiltro.tsx";
import { PainelFiltrosMobile } from "../busca/PainelFiltrosMobile.tsx";
import { useFiltrosDaUrl } from "../busca/useFiltrosDaUrl.ts";
import { EditalCard } from "../componentes/EditalCard.tsx";
import { CardEsqueleto } from "../componentes/Esqueleto.tsx";
import { EstadoMensagem } from "../componentes/EstadoMensagem.tsx";
import { Icone } from "../componentes/Icone.tsx";
import botao from "../componentes/Botao.module.css";
import estilos from "./BuscaPagina.module.css";

type ConsultaEditais = UseInfiniteQueryResult<InfiniteData<ListaEditais>>;

export function BuscaPagina() {
  const [filtros, definirFiltros] = useFiltrosDaUrl();
  const editais = useEditais(filtros);
  const facetas = useFacetas(filtros);
  const tituloFiltros = useId();
  const tituloResultados = useId();
  useTituloDaPagina(filtros.q.trim() ? `Busca: ${filtros.q.trim()}` : null);

  function buscar(q: string) {
    if (q.trim() !== filtros.q.trim()) definirFiltros({ ...filtros, q }, { substituir: true });
  }

  const total = editais.data?.pages[0].paginacao.total;
  return (
    <>
      <section className={estilos.abertura}>
        <h1 className={estilos.chamada}>{MARCA.chamada}</h1>
        <p className={estilos.subtitulo}>{MARCA.subtitulo}</p>
        <CampoBusca valor={filtros.q} aoBuscar={buscar} />
      </section>

      <div className={estilos.grade}>
        <aside className={estilos.lateral} aria-labelledby={tituloFiltros}>
          <h2 id={tituloFiltros} className={estilos.tituloLateral}>
            Filtros
          </h2>
          <GruposDeFiltro facetas={facetas} filtros={filtros} aoMudar={definirFiltros} />
        </aside>

        <section className={estilos.resultados} aria-labelledby={tituloResultados}>
          <div className={estilos.barra}>
            <h2 id={tituloResultados} className={estilos.contagem}>
              {total === undefined ? "Editais" : plural(total, "edital", "editais")}
            </h2>
            <div className={estilos.acoesBarra}>
              <PainelFiltrosMobile facetas={facetas} filtros={filtros} aoMudar={definirFiltros} />
              <SeletorOrdem filtros={filtros} aoMudar={definirFiltros} />
            </div>
          </div>
          <ChipsAtivos filtros={filtros} facetas={facetas.data} aoMudar={definirFiltros} />
          <AnuncioResultados consulta={editais} />
          <Resultados consulta={editais} filtros={filtros} aoMudar={definirFiltros} />
        </section>
      </div>
    </>
  );
}

function SeletorOrdem({ filtros, aoMudar }: { filtros: Filtros; aoMudar: (filtros: Filtros) => void }) {
  const id = useId();
  return (
    <div className={estilos.ordem}>
      <label htmlFor={id}>Ordenar por</label>
      <select id={id} value={filtros.ordenar} onChange={(evento) => aoMudar({ ...filtros, ordenar: evento.target.value as Ordenacao })}>
        {Object.entries(ORDENACOES).map(([valor, rotulo]) => (
          <option key={valor} value={valor}>
            {rotulo}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Anuncia a leitores de tela quantos resultados a busca trouxe, quando ela termina. */
function AnuncioResultados({ consulta }: { consulta: ConsultaEditais }) {
  const total = consulta.data?.pages[0].paginacao.total;
  const carregados = consulta.data?.pages.reduce((soma, pagina) => soma + pagina.dados.length, 0) ?? 0;
  let mensagem = "";
  if (consulta.isFetching && !consulta.isFetchingNextPage) mensagem = "Buscando editais…";
  else if (total === 0) mensagem = "Nenhum edital encontrado.";
  else if (total !== undefined) mensagem = `${plural(total, "edital encontrado", "editais encontrados")}. Mostrando ${carregados}.`;
  return (
    <p role="status" className="visualmente-oculto">
      {mensagem}
    </p>
  );
}

function mensagemDeErro(erro: Error | null): string {
  if (erro instanceof ErroDaApi && erro.status === 0) return "Parece que a conexão caiu ou o servidor está fora do ar.";
  if (erro instanceof ErroDaApi && erro.status === 400) return "Algum filtro do link não é válido.";
  return "O servidor teve um problema ao responder.";
}

interface PropsResultados {
  consulta: ConsultaEditais;
  filtros: Filtros;
  aoMudar: (filtros: Filtros) => void;
}

/**
 * A lista de resultados com seus estados. Recebe os editais de uma consulta: o feed "Para você"
 * poderá reutilizar o card com o espaço `destaque` para a compatibilidade com o perfil.
 */
function Resultados({ consulta, filtros, aoMudar }: PropsResultados) {
  const { search } = useLocation();
  const lista = useRef<HTMLOListElement>(null);
  const focarNoItem = useRef<number | null>(null);
  const itens = consulta.data?.pages.flatMap((pagina) => pagina.dados) ?? [];

  // Depois de "carregar mais", o foco vai para o primeiro edital novo (teclado e leitor de tela).
  useEffect(() => {
    if (focarNoItem.current === null || consulta.isFetchingNextPage) return;
    lista.current?.querySelectorAll<HTMLElement>("[data-card-link]")[focarNoItem.current]?.focus();
    focarNoItem.current = null;
  }, [itens.length, consulta.isFetchingNextPage]);

  const limpar = (
    <button type="button" className={`${botao.botao} ${botao.primario}`} onClick={() => aoMudar(limparFiltros(filtros))}>
      Limpar filtros
    </button>
  );

  if (consulta.isPending) {
    return (
      <div className={estilos.lista} aria-busy="true">
        {Array.from({ length: 6 }, (_, i) => (
          <CardEsqueleto key={i} />
        ))}
      </div>
    );
  }

  // Só a primeira página conta como falha da busca; uma falha em "carregar mais" mantém a lista.
  if (!consulta.data) {
    return (
      <EstadoMensagem
        tipo="erro"
        titulo="Eita, não conseguimos carregar os editais."
        acao={
          <>
            <button type="button" className={`${botao.botao} ${botao.primario}`} onClick={() => consulta.refetch()}>
              <Icone nome="recarregar" tamanho={18} />
              Tentar de novo
            </button>
            {temFiltrosOuBusca(filtros) && limpar}
          </>
        }
      >
        {mensagemDeErro(consulta.error)}
      </EstadoMensagem>
    );
  }

  const paginacao = consulta.data.pages[0].paginacao;
  if (paginacao.total === 0) {
    return temFiltrosOuBusca(filtros) ? (
      <EstadoMensagem tipo="vazio" titulo="Nada por aqui com esses filtros. Que tal tirar algum?" acao={limpar}>
        Dica: busque por palavras mais gerais, como “bolsa” ou “inovação”.
      </EstadoMensagem>
    ) : (
      <EstadoMensagem
        tipo="vazio"
        titulo="Ainda não tem edital por aqui."
        acao={
          <button type="button" className={botao.botao} onClick={() => consulta.refetch()}>
            <Icone nome="recarregar" tamanho={18} />
            Atualizar
          </button>
        }
      >
        As fontes oficiais são verificadas periodicamente. Volte daqui a pouco!
      </EstadoMensagem>
    );
  }

  return (
    <>
      <ol ref={lista} className={`${estilos.lista} ${consulta.isPlaceholderData ? estilos.atualizando : ""}`} aria-busy={consulta.isPlaceholderData}>
        {itens.map((edital) => (
          <li key={edital.id}>
            <EditalCard edital={edital} busca={search} />
          </li>
        ))}
        {consulta.isFetchingNextPage &&
          Array.from({ length: 2 }, (_, i) => (
            <li key={`esqueleto-${i}`} aria-hidden="true">
              <CardEsqueleto />
            </li>
          ))}
      </ol>

      <div className={estilos.mais}>
        <p className={estilos.mostrando}>
          Mostrando {itens.length} de {paginacao.total}
        </p>
        {consulta.isFetchNextPageError && (
          <EstadoMensagem tipo="erro" compacto titulo="Não deu pra carregar mais editais.">
            {mensagemDeErro(consulta.error)}
          </EstadoMensagem>
        )}
        {consulta.hasNextPage && (
          <button
            type="button"
            className={`${botao.botao} ${botao.destaque}`}
            disabled={consulta.isFetchingNextPage}
            onClick={() => {
              focarNoItem.current = itens.length;
              consulta.fetchNextPage();
            }}
          >
            {consulta.isFetchingNextPage ? "Carregando…" : consulta.isFetchNextPageError ? "Tentar de novo" : "Carregar mais"}
          </button>
        )}
      </div>
    </>
  );
}
