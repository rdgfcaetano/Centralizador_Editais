import { useEffect, useId, useRef, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { Facetas } from "../api/tipos.ts";
import { plural } from "../apresentacao/formatacao.ts";
import { Icone } from "../componentes/Icone.tsx";
import botao from "../componentes/Botao.module.css";
import { limparFiltros, quantosFiltrosAtivos, type Filtros } from "./filtros.ts";
import { GruposDeFiltro } from "./GruposDeFiltro.tsx";
import estilos from "./Filtros.module.css";

interface Props {
  facetas: UseQueryResult<Facetas>;
  filtros: Filtros;
  aoMudar: (filtros: Filtros) => void;
}

/**
 * No celular, os filtros ficam num painel inferior (bottom sheet). Usa <dialog> nativo: foco
 * preso no painel, Esc fecha e o foco volta ao botão que o abriu.
 */
export function PainelFiltrosMobile({ facetas, filtros, aoMudar }: Props) {
  const [aberto, setAberto] = useState(false);
  const dialogo = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const ativos = quantosFiltrosAtivos(filtros);

  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return;
    if (aberto && !elemento.open) {
      if (typeof elemento.showModal === "function") elemento.showModal();
      else elemento.setAttribute("open", "");
    } else if (!aberto && elemento.open) {
      if (typeof elemento.close === "function") elemento.close();
      else elemento.removeAttribute("open");
    }
  }, [aberto]);

  return (
    <div className={estilos.mobile}>
      <button
        type="button"
        className={`${botao.botao} ${estilos.abrirFiltros}`}
        onClick={() => setAberto(true)}
        aria-haspopup="dialog"
        aria-label={ativos ? `Filtros, ${ativos} ${ativos === 1 ? "ativo" : "ativos"}` : "Filtros"}
      >
        <Icone nome="filtro" tamanho={18} />
        Filtros
        {ativos > 0 && <span className={estilos.contador}>{ativos}</span>}
      </button>
      <dialog ref={dialogo} className={estilos.painel} aria-labelledby={tituloId} onClose={() => setAberto(false)}>
        {aberto && (
          <>
            <div className={estilos.cabecalhoPainel}>
              <h2 id={tituloId}>Filtros</h2>
              <button type="button" className={estilos.fecharPainel} onClick={() => setAberto(false)} aria-label="Fechar filtros">
                <Icone nome="fechar" tamanho={22} />
              </button>
            </div>
            <div className={estilos.corpoPainel}>
              <GruposDeFiltro facetas={facetas} filtros={filtros} aoMudar={aoMudar} />
            </div>
            <div className={estilos.rodapePainel}>
              <button type="button" className={`${botao.botao} ${botao.texto}`} onClick={() => aoMudar(limparFiltros(filtros))} disabled={ativos === 0}>
                Limpar filtros
              </button>
              <button type="button" className={`${botao.botao} ${botao.primario}`} onClick={() => setAberto(false)}>
                {facetas.data ? `Ver ${plural(facetas.data.total, "edital", "editais")}` : "Ver resultados"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
