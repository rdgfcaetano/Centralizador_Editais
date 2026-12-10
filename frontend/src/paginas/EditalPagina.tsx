import { useEffect, useId, useRef, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import { ErroDaApi } from "../api/cliente.ts";
import { idDaUrl } from "../api/limites.ts";
import { useEdital, useHistorico } from "../api/consultas.ts";
import type { EditalDetalhe } from "../api/tipos.ts";
import { rotas } from "../app/rotas.ts";
import { useTituloDaPagina } from "../app/useTituloDaPagina.ts";
import { dataCurta, dataDoInstante, dataHora, dinheiro, NAO_INFORMADO } from "../apresentacao/formatacao.ts";
import { descreverEvento } from "../apresentacao/historico.ts";
import { traduzirPendencia } from "../apresentacao/pendencias.ts";
import { MOTIVO_SEM_PRAZO } from "../apresentacao/prazo.ts";
import { CATEGORIA, nomesDasAreas, SITUACAO, TIPO_DOCUMENTO } from "../apresentacao/rotulos.ts";
import { Linha } from "../componentes/Esqueleto.tsx";
import { EstadoMensagem } from "../componentes/EstadoMensagem.tsx";
import { Icone } from "../componentes/Icone.tsx";
import { PrazoDestaque } from "../componentes/PrazoDestaque.tsx";
import { SeloValidacao } from "../componentes/SeloValidacao.tsx";
import botao from "../componentes/Botao.module.css";
import estilos from "./EditalPagina.module.css";

export const NAO_CONFIRMADO = "Não confirmado";

export function EditalPagina() {
  const { id: texto = "" } = useParams();
  const id = idDaUrl(texto);
  return id === null ? <EditalInexistente /> : <Detalhe key={id} id={id} />;
}

/** Link de volta para a busca de origem (com os mesmos filtros), quando a pessoa veio de lá. */
function Voltar() {
  const busca = (useLocation().state as { busca?: string } | null)?.busca ?? "";
  return (
    <Link to={rotas.busca + busca} className={estilos.voltar}>
      <Icone nome="voltar" tamanho={18} />
      Voltar para a busca
    </Link>
  );
}

function EditalInexistente() {
  useTituloDaPagina("Edital não encontrado");
  return (
    <>
      <Voltar />
      <h1 className="visualmente-oculto">Edital não encontrado</h1>
      <EstadoMensagem
        tipo="vazio"
        titulo="Esse edital não existe ou saiu do ar."
        acao={
          <Link to={rotas.busca} className={`${botao.botao} ${botao.primario}`}>
            Buscar outros editais
          </Link>
        }
      >
        Confira se o link está completo ou procure o edital pela busca.
      </EstadoMensagem>
    </>
  );
}

function Detalhe({ id }: { id: number }) {
  const consulta = useEdital(id);
  useTituloDaPagina(consulta.data?.titulo ?? (consulta.isError ? "Erro ao carregar o edital" : "Carregando edital"));

  if (consulta.isPending) return <DetalheEsqueleto />;
  if (consulta.isError) {
    if (consulta.error instanceof ErroDaApi && consulta.error.status === 404) return <EditalInexistente />;
    return (
      <>
        <Voltar />
        <h1 className="visualmente-oculto">Erro ao carregar o edital</h1>
        <EstadoMensagem
          tipo="erro"
          titulo="Eita, não conseguimos carregar este edital."
          acao={
            <button type="button" className={`${botao.botao} ${botao.primario}`} onClick={() => consulta.refetch()}>
              <Icone nome="recarregar" tamanho={18} />
              Tentar de novo
            </button>
          }
        >
          {consulta.error instanceof ErroDaApi && consulta.error.status === 0
            ? "Parece que a conexão caiu ou o servidor está fora do ar."
            : "O servidor teve um problema ao responder."}
        </EstadoMensagem>
      </>
    );
  }
  return <ConteudoEdital edital={consulta.data} />;
}

function DetalheEsqueleto() {
  return (
    <div className={estilos.esqueleto} aria-busy="true">
      <p className="visualmente-oculto" role="status">
        Carregando edital…
      </p>
      <Linha largura="30%" />
      <Linha largura="90%" altura="2.2em" />
      <Linha largura="60%" altura="2.2em" />
      <Linha largura="100%" altura="6em" />
      <Linha largura="100%" altura="12em" />
    </div>
  );
}

/**
 * Valor de um campo para a ficha. Um campo incerto na extração aparece como "Não confirmado"
 * (com o motivo), e um campo ausente, como "Não informado"; nunca um valor presumido.
 */
function valorDoCampo(edital: EditalDetalhe, campo: string, valor: string | null): { texto: string; motivo?: string | null } {
  const evidencia = edital.evidencias[campo];
  if (edital.estadoValidacao !== "VALIDADO" && evidencia?.situacao === "incerto") {
    return { texto: NAO_CONFIRMADO, motivo: evidencia.observacao };
  }
  return { texto: valor ?? NAO_INFORMADO };
}

/** Categoria e áreas são deduzidas do texto: mostra o trecho que as justifica, para a pessoa poder conferir. */
function valorClassificado(edital: EditalDetalhe, campo: "categoria" | "areas", valor: string | null): { texto: string; nota?: string } {
  const trecho = edital.evidencias[campo]?.trecho;
  return { texto: valor ?? NAO_INFORMADO, nota: valor && trecho ? `Com base no texto: “${trecho}”` : undefined };
}

/**
 * O fim das inscrições segue a verificação calculada pela API (verificacaoPrazo), que também
 * considera a última coleta: uma data não reencontrada ou sem evidência não aparece como fato.
 */
function valorDoPrazo(edital: EditalDetalhe): { texto: string; motivo?: string | null } {
  const { verificacaoPrazo, dataFimInscricoes } = edital;
  if (!dataFimInscricoes) return { texto: NAO_INFORMADO };
  if (verificacaoPrazo === "CONFIRMADO" || verificacaoPrazo === "NAO_REVISADO") return { texto: dataCurta(dataFimInscricoes) };
  const observacao = edital.evidencias.dataFimInscricoes?.observacao;
  return { texto: NAO_CONFIRMADO, motivo: verificacaoPrazo === "INCERTO" && observacao ? observacao : MOTIVO_SEM_PRAZO[verificacaoPrazo] };
}

function ConteudoEdital({ edital }: { edital: EditalDetalhe }) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const { key } = useLocation();
  // Ao chegar ao detalhe por um link da aplicação, o foco vai para o título, para o leitor de
  // tela começar por ele. Ao abrir a URL direto ("default"), o navegador já começa do topo.
  useEffect(() => {
    if (key !== "default") titulo.current?.focus();
  }, [key]);

  const revisado = edital.estadoValidacao === "VALIDADO";
  const ficha: [string, { texto: string; motivo?: string | null; nota?: string }][] = [
    ["Instituição", { texto: edital.instituicao.sigla ? `${edital.instituicao.nome} (${edital.instituicao.sigla})` : edital.instituicao.nome }],
    ["Número", valorDoCampo(edital, "numero", edital.numero)],
    ["Categoria", valorClassificado(edital, "categoria", edital.categoria && CATEGORIA[edital.categoria])],
    ["Áreas", valorClassificado(edital, "areas", nomesDasAreas(edital.areas))],
    ["Situação declarada", valorDoCampo(edital, "situacao", edital.situacao && SITUACAO[edital.situacao])],
    ["Publicação", valorDoCampo(edital, "dataPublicacao", edital.dataPublicacao && dataCurta(edital.dataPublicacao))],
    ["Início das inscrições", valorDoCampo(edital, "dataInicioInscricoes", edital.dataInicioInscricoes && dataCurta(edital.dataInicioInscricoes))],
    ["Fim das inscrições", valorDoPrazo(edital)],
    ["Valor global", valorDoCampo(edital, "valorGlobal", edital.valorGlobal && dinheiro(edital.valorGlobal))],
    ["Última verificação na fonte", { texto: edital.ultimaVerificacaoEm ? dataHora(edital.ultimaVerificacaoEm) : NAO_INFORMADO }],
  ];
  const duplicatas = edital.possiveisDuplicatas.filter((duplicata) => duplicata.situacao !== "DESCARTADA");
  const descricao = valorDoCampo(edital, "descricao", edital.descricao);

  return (
    <article className={estilos.pagina}>
      <Voltar />
      <header className={estilos.cabecalho}>
        <p className={estilos.meta}>
          <span className={estilos.instituicao}>{edital.instituicao.sigla ?? edital.instituicao.nome}</span>
          <span>{edital.categoria ? CATEGORIA[edital.categoria] : "Categoria não informada"}</span>
          <span aria-hidden="true">·</span>
          <span>{nomesDasAreas(edital.areas) ?? "Área não identificada"}</span>
          {edital.numero && <span>Nº {edital.numero}</span>}
        </p>
        <h1 ref={titulo} tabIndex={-1} className={estilos.titulo}>
          {edital.titulo}
        </h1>
      </header>

      <div className={estilos.grade}>
        <aside className={estilos.acao} aria-label="Prazo e publicação oficial">
          <PrazoDestaque {...edital} tamanho="pagina" />
          <SeloValidacao estado={edital.estadoValidacao} comExplicacao />
          {edital.urlOrigem ? (
            <a href={edital.urlOrigem} target="_blank" rel="noopener noreferrer" className={`${botao.botao} ${botao.primario} ${botao.grande} ${estilos.cta}`}>
              Ver publicação oficial
              <Icone nome="externo" tamanho={20} />
              <span className="visualmente-oculto">(abre em nova aba)</span>
            </a>
          ) : (
            <p className={estilos.semLink}>
              <Icone nome="alerta" tamanho={18} />
              <span>
                Este edital não tem link da publicação oficial cadastrado.{" "}
                <a href={edital.instituicao.siteUrl ?? edital.fonte.url} target="_blank" rel="noopener noreferrer">
                  Procure no site da instituição
                  <span className="visualmente-oculto"> (abre em nova aba)</span>
                </a>
                .
              </span>
            </p>
          )}
          {!revisado && <p className={estilos.aviso}>Antes de se inscrever, confira prazo, requisitos e valores na publicação oficial.</p>}
          <p className={estilos.fonte}>
            Encontrado em{" "}
            <a href={edital.fonte.url} target="_blank" rel="noopener noreferrer">
              {edital.fonte.nome} ({edital.instituicao.sigla ?? edital.instituicao.nome})
              <span className="visualmente-oculto"> (abre em nova aba)</span>
            </a>
          </p>
        </aside>

        <div className={estilos.principal}>
          {duplicatas.length > 0 && (
            <div className={estilos.duplicatas}>
              <Icone nome="info" tamanho={20} />
              <div>
                <p>Este edital pode ser o mesmo que:</p>
                <ul>
                  {duplicatas.map((duplicata) => (
                    <li key={duplicata.id}>
                      <Link to={rotas.edital(duplicata.outroEdital.id)}>{duplicata.outroEdital.titulo}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <Secao titulo="Resumo">
            {!revisado && <p className={estilos.notaSecao}>Dados extraídos automaticamente da publicação, ainda não revisados por uma pessoa.</p>}
            <dl className={estilos.ficha}>
              {ficha.map(([rotulo, { texto, motivo, nota }]) => (
                <div key={rotulo} className={estilos.linhaFicha}>
                  <dt>{rotulo}</dt>
                  <dd className={texto === NAO_INFORMADO || texto === NAO_CONFIRMADO ? estilos.semValor : undefined}>
                    {texto === NAO_CONFIRMADO && <Icone nome="alerta" tamanho={16} />}
                    {texto}
                    {motivo && <span className={estilos.motivo}>Motivo: {motivo}</span>}
                    {nota && <span className={estilos.nota}>{nota}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          </Secao>

          <Secao titulo="Sobre o edital">
            {descricao.texto === NAO_INFORMADO || descricao.texto === NAO_CONFIRMADO ? (
              <p className={estilos.semValor}>
                {descricao.texto === NAO_CONFIRMADO ? "Descrição não confirmada" : "Descrição não informada"} — confira na publicação oficial.
              </p>
            ) : (
              <div className={estilos.descricao}>
                {descricao.texto.split(/\n+/).map((paragrafo, i) => (
                  <p key={i}>{paragrafo}</p>
                ))}
              </div>
            )}
          </Secao>

          {edital.pendencias.length > 0 && (
            <Secao titulo="O que ainda precisa ser conferido">
              <ul className={estilos.pendencias}>
                {edital.pendencias.map((pendencia) => (
                  <li key={pendencia}>
                    <Icone nome="alerta" tamanho={18} />
                    <span>{traduzirPendencia(pendencia)}</span>
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          <Secao titulo="Documentos">
            {edital.documentos.length === 0 ? (
              <p className={estilos.semValor}>Nenhum documento encontrado na página oficial.</p>
            ) : (
              <ul className={estilos.documentos}>
                {edital.documentos.map((documento) => (
                  <li key={documento.id} className={documento.removidoEm ? estilos.removido : undefined}>
                    <Icone nome="documento" tamanho={22} />
                    <div>
                      <a href={documento.url} target="_blank" rel="noopener noreferrer">
                        {documento.titulo ?? "Documento sem título"}
                        <span className="visualmente-oculto"> (abre em nova aba)</span>
                      </a>
                      <p className={estilos.infoDocumento}>
                        {documento.tipo ? TIPO_DOCUMENTO[documento.tipo] : "Tipo não informado"}
                        {documento.dataPublicacao && ` · publicado em ${dataCurta(documento.dataPublicacao)}`}
                        {documento.removidoEm && ` · saiu da página oficial em ${dataDoInstante(documento.removidoEm)}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Secao>

          <Secao titulo="Histórico">
            <Historico id={edital.id} />
          </Secao>
        </div>
      </div>
    </article>
  );
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={estilos.secao} aria-labelledby={id}>
      <h2 id={id} className={estilos.tituloSecao}>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

function Historico({ id }: { id: number }) {
  const consulta = useHistorico(id);
  if (consulta.isPending) {
    return (
      <div className={estilos.esqueletoHistorico} aria-busy="true">
        <span className="visualmente-oculto">Carregando histórico…</span>
        <Linha largura="80%" />
        <Linha largura="65%" />
      </div>
    );
  }
  if (consulta.isError) {
    return (
      <EstadoMensagem
        tipo="erro"
        compacto
        titulo="Não deu pra carregar o histórico."
        acao={
          <button type="button" className={botao.botao} onClick={() => consulta.refetch()}>
            <Icone nome="recarregar" tamanho={18} />
            Tentar de novo
          </button>
        }
      />
    );
  }
  if (consulta.data.length === 0) return <p className={estilos.semValor}>Nenhuma alteração registrada ainda.</p>;
  return (
    <ol className={estilos.historico}>
      {[...consulta.data].reverse().map((evento) => (
        <li key={evento.id}>
          <time dateTime={evento.criadoEm}>{dataHora(evento.criadoEm)}</time>
          <span>{descreverEvento(evento)}</span>
        </li>
      ))}
    </ol>
  );
}
