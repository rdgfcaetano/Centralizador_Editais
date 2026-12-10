import { useId } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { Facetas } from "../api/tipos.ts";
import { ChipsEsqueleto } from "../componentes/Esqueleto.tsx";
import { EstadoMensagem } from "../componentes/EstadoMensagem.tsx";
import { Icone } from "../componentes/Icone.tsx";
import botao from "../componentes/Botao.module.css";
import type { Filtros } from "./filtros.ts";
import { alternarOpcao, montarGrupos, type GrupoFiltro } from "./grupos.ts";
import estilos from "./Filtros.module.css";

interface Props {
  facetas: UseQueryResult<Facetas>;
  filtros: Filtros;
  aoMudar: (filtros: Filtros) => void;
}

/** Os filtros como chips liga/desliga, agrupados; as opções e contagens vêm da API. */
export function GruposDeFiltro({ facetas, filtros, aoMudar }: Props) {
  if (facetas.isPending) {
    return (
      <div className={estilos.grupos} aria-busy="true">
        <span className="visualmente-oculto">Carregando filtros…</span>
        <ChipsEsqueleto />
        <ChipsEsqueleto />
      </div>
    );
  }
  if (facetas.isError) {
    return (
      <EstadoMensagem
        tipo="erro"
        compacto
        titulo="Não deu pra carregar os filtros."
        acao={
          <button type="button" className={botao.botao} onClick={() => facetas.refetch()}>
            <Icone nome="recarregar" tamanho={18} />
            Tentar de novo
          </button>
        }
      />
    );
  }
  return (
    <div className={estilos.grupos}>
      {montarGrupos(facetas.data, filtros).map((grupo) => (
        <Grupo key={grupo.nome} grupo={grupo} filtros={filtros} aoMudar={aoMudar} />
      ))}
    </div>
  );
}

function Grupo({ grupo, filtros, aoMudar }: { grupo: GrupoFiltro; filtros: Filtros; aoMudar: (filtros: Filtros) => void }) {
  const id = useId();
  return (
    <div className={estilos.grupo} role="group" aria-labelledby={id}>
      <h3 id={id} className={estilos.tituloGrupo}>
        {grupo.titulo}
      </h3>
      <div className={estilos.opcoes}>
        {grupo.opcoes.map((opcao) => (
          <button
            key={opcao.valor}
            type="button"
            className={estilos.chip}
            aria-pressed={opcao.ativo}
            title={opcao.descricao}
            onClick={() => aoMudar(alternarOpcao(filtros, grupo.nome, opcao))}
          >
            {opcao.ativo && <Icone nome="confirmado" tamanho={16} />}
            {opcao.rotulo}
            <span className={estilos.contagem}>
              <span aria-hidden="true">{opcao.total}</span>
              <span className="visualmente-oculto">{` (${opcao.total === 1 ? "1 edital" : `${opcao.total} editais`})`}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
