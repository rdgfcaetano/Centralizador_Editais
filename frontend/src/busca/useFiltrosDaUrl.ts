import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { filtrosDaUrl, urlDosFiltros, type Filtros } from "./filtros.ts";

/**
 * Lê os filtros da URL e os grava de volta. `substituir` troca a entrada atual do histórico
 * (usado enquanto a pessoa digita), para que o botão Voltar não passe por cada letra.
 */
export function useFiltrosDaUrl() {
  const [parametros, setParametros] = useSearchParams();
  const filtros = useMemo(() => filtrosDaUrl(parametros), [parametros]);
  const definirFiltros = useCallback(
    (novos: Filtros, { substituir = false } = {}) => setParametros(urlDosFiltros(novos), { replace: substituir }),
    [setParametros],
  );
  return [filtros, definirFiltros] as const;
}
