import type { Facetas } from "../api/tipos.ts";
import { Icone } from "../componentes/Icone.tsx";
import { FILTROS_DE_LISTA, limparFiltros, mesmoValor, temFiltrosOuBusca, type Filtros } from "./filtros.ts";
import { rotuloDoValor, TITULOS } from "./grupos.ts";
import estilos from "./Filtros.module.css";

interface Props {
  filtros: Filtros;
  facetas?: Facetas;
  aoMudar: (filtros: Filtros) => void;
}

/** Busca e filtros em uso, cada um removível, e "Limpar tudo". */
export function ChipsAtivos({ filtros, facetas, aoMudar }: Props) {
  if (!temFiltrosOuBusca(filtros)) return null;
  const chips = FILTROS_DE_LISTA.flatMap((nome) =>
    (filtros[nome] as string[]).map((valor) => ({
      chave: `${nome}:${valor}`,
      titulo: TITULOS[nome],
      rotulo: rotuloDoValor(nome, valor, facetas),
      remover: () => aoMudar({ ...filtros, [nome]: (filtros[nome] as string[]).filter((atual) => !mesmoValor(atual, valor)) }),
    })),
  );
  if (filtros.q.trim()) {
    chips.unshift({ chave: "q", titulo: "Busca", rotulo: `“${filtros.q.trim()}”`, remover: () => aoMudar({ ...filtros, q: "" }) });
  }
  return (
    <div className={estilos.ativos}>
      <h2 className="visualmente-oculto">Filtros em uso</h2>
      <ul className={estilos.listaAtivos}>
        {chips.map((chip) => (
          <li key={chip.chave}>
            <button type="button" className={estilos.chipAtivo} onClick={chip.remover} aria-label={`Remover ${chip.titulo}: ${chip.rotulo}`}>
              {chip.rotulo}
              <Icone nome="fechar" tamanho={16} />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className={estilos.limpar} onClick={() => aoMudar(limparFiltros(filtros))}>
        Limpar tudo
      </button>
    </div>
  );
}
