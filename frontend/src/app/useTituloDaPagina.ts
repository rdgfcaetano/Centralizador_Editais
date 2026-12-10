import { useEffect } from "react";
import { MARCA } from "./marca.ts";

/** Título da aba do navegador, lido primeiro por leitores de tela ao trocar de página. */
export function useTituloDaPagina(titulo: string | null) {
  useEffect(() => {
    document.title = titulo ? `${titulo} · ${MARCA.nome}` : MARCA.nome;
  }, [titulo]);
}
