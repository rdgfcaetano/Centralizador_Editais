import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Icone } from "../componentes/Icone.tsx";
import { buscaValida } from "./filtros.ts";
import estilos from "./CampoBusca.module.css";

export const ATRASO_DA_BUSCA = 300; // ms sem digitar antes de buscar (debounce)

interface Props {
  valor: string;
  /** Chamada após ATRASO_DA_BUSCA sem digitar, ou na hora ao apertar Enter. */
  aoBuscar: (termo: string) => void;
}

export function CampoBusca({ valor, aoBuscar }: Props) {
  const id = useId();
  const [texto, setTexto] = useState(valor);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aoBuscarAtual = useRef(aoBuscar);
  useEffect(() => {
    aoBuscarAtual.current = aoBuscar;
  });
  useEffect(() => () => clearTimeout(espera.current), []);

  // A URL mudou por fora (Voltar, link, "limpar filtros"): o campo acompanha. Espaços no fim
  // são ignorados para não apagar o que a pessoa ainda está digitando.
  const [valorAnterior, setValorAnterior] = useState(valor);
  if (valor !== valorAnterior) {
    setValorAnterior(valor);
    if (valor !== texto.trim()) setTexto(valor);
  }

  function aoDigitar(novo: string) {
    setTexto(novo);
    clearTimeout(espera.current);
    espera.current = setTimeout(() => aoBuscarAtual.current(novo), ATRASO_DA_BUSCA);
  }

  function aoEnviar(evento: FormEvent) {
    evento.preventDefault();
    clearTimeout(espera.current);
    aoBuscar(texto);
  }

  const curtoDemais = texto.trim().length > 0 && !buscaValida(texto);
  return (
    <form role="search" className={estilos.formulario} onSubmit={aoEnviar}>
      <label htmlFor={id} className={estilos.rotulo}>
        O que você procura?
      </label>
      <div className={estilos.campo}>
        <Icone nome="busca" tamanho={22} className={estilos.icone} />
        <input
          id={id}
          type="search"
          value={texto}
          onChange={(evento) => aoDigitar(evento.target.value)}
          placeholder="Ex.: bolsa de mestrado, inovação, 38/2026"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={200}
          aria-describedby={curtoDemais ? `${id}-dica` : undefined}
        />
        <button type="submit" className={estilos.enviar}>
          Buscar
        </button>
      </div>
      {curtoDemais && (
        <p id={`${id}-dica`} className={estilos.dica}>
          Digite pelo menos 2 letras para buscar.
        </p>
      )}
    </form>
  );
}
