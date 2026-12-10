import type { EstadoValidacao } from "../api/tipos.ts";
import { VALIDACAO } from "../apresentacao/rotulos.ts";
import { Icone } from "./Icone.tsx";
import estilos from "./SeloValidacao.module.css";

/** Estado de validação do edital: cor, ícone e texto juntos (nunca só a cor). */
export function SeloValidacao({ estado, comExplicacao = false }: { estado: EstadoValidacao; comExplicacao?: boolean }) {
  const { rotulo, explicacao, tom, icone } = VALIDACAO[estado];
  return (
    <span className={estilos.envoltorio}>
      <span className={`${estilos.selo} ${estilos[tom]}`}>
        <Icone nome={icone} tamanho={16} />
        {rotulo}
      </span>
      {comExplicacao && <span className={estilos.explicacao}>{explicacao}</span>}
    </span>
  );
}
